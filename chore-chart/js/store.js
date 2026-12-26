/* Chore Chart — store: family setup and week state, saved in the browser.
 * Classic script; defines CC.store. Every mutator saves.
 * localStorage key: 'chore-chart-v1'.
 *
 *   State: {members: [{id, name, role: 'kid'|'parent'}],
 *           chores: [{id, name, perWeek: 1-7, worth: number}],
 *           currency: '$',
 *           weekStart: 'YYYY-MM-DD' (the Monday of the active week),
 *           instances: [{id, choreId, day: 1-7, memberId, status}],
 *           paid: {memberId: true}}
 *
 *   CC.store.get()          -> a copy of the state. When the current
 *                             Monday differs from weekStart, rolls over
 *                             first: weekStart updated, instances
 *                             regenerated via CC.plan.generate(), paid
 *                             cleared.
 *   CC.store.addMember(name, role)     -> the new member (copy), or null
 *   CC.store.removeMember(id)
 *   CC.store.addChore(name, perWeek, worth) -> the new chore (copy), or null
 *   CC.store.removeChore(id)
 *   CC.store.setCurrency(symbol)
 *   CC.store.setPaid(memberId, paid)
 *   CC.store.earnings()     -> {memberId: total} for every member, summed
 *                             over approved instances of the current week
 *                             (members with nothing approved show 0)
 *
 * Setup edits never reset existing instances: addMember
 * keeps every instance and lets the new member receive open ones via
 * CC.plan.rebalance (open instances only); addChore keeps every instance and
 * adds the new chore's perWeek instances as open via
 * CC.plan.addChoreInstances, fair-assigned given the current totals;
 * setCurrency only saves; removeMember/removeChore remove only that member's
 * or chore's OWN instances (ticked and approved included - the page's two-tap
 * confirm says when ticks/approvals are lost). CC.plan.generate() builds the
 * plan when it is first built (get() sees chores and members but no
 * instances) and on week rollover; it is not called on setup edits.
 * Removing a member also clears their paid mark.
 *
 * Normalization (clumsy input never crashes): names are trimmed and
 * empty names are ignored; perWeek is clamped to a whole number 1-7;
 * worth is coerced to a number >= 0 (NaN becomes 0); role is 'kid'
 * unless 'parent' is passed. Ids are url-friendly slugs of the name,
 * made unique with -2, -3, ... when the name repeats.
 *
 * Internal hooks for js/plan.js (documented so the page part knows they
 * are not public API):
 *   CC.store._peek()         -> a copy of the state WITHOUT the rollover
 *                               check (plan.js generate() must not
 *                               recurse into get())
 *   CC.store._mutate(fn)     -> runs fn(liveState); saves unless fn
 *                               returns false (invalid calls change and
 *                               save nothing)
 *
 * If localStorage is unavailable the store keeps working in memory for
 * the page's lifetime.
 */
(function () {
  'use strict';

  window.CC = window.CC || {};

  var KEY = 'chore-chart-v1';

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  /* The Monday of the week containing `date`, as 'YYYY-MM-DD' (local). */
  function mondayString(date) {
    var d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    var dow = d.getDay(); /* 0 = Sunday .. 6 = Saturday */
    d.setDate(d.getDate() + (dow === 0 ? -6 : 1 - dow));
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function copy(obj) { return JSON.parse(JSON.stringify(obj)); }

  function defaultState() {
    return {
      members: [],
      chores: [],
      currency: '$',
      weekStart: mondayString(new Date()),
      instances: [],
      paid: {}
    };
  }

  function load() {
    var state = defaultState();
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) {
        var saved = JSON.parse(raw);
        if (saved && typeof saved === 'object') {
          if (Array.isArray(saved.members)) state.members = saved.members;
          if (Array.isArray(saved.chores)) state.chores = saved.chores;
          if (typeof saved.currency === 'string' && saved.currency) state.currency = saved.currency;
          if (typeof saved.weekStart === 'string' && saved.weekStart) state.weekStart = saved.weekStart;
          if (Array.isArray(saved.instances)) state.instances = saved.instances;
          if (saved.paid && typeof saved.paid === 'object') state.paid = saved.paid;
        }
      }
    } catch (e) { /* unusable save or no localStorage: start from default */ }
    return state;
  }

  var state = load();

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch (e) { /* keep the in-memory state when saving is impossible */ }
  }

  function slug(text) {
    var base = String(text).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    return base || 'x';
  }

  function uniqueId(list, name) {
    var base = slug(name);
    var id = base;
    var n = 2;
    while (list.some(function (item) { return item.id === id; })) {
      id = base + '-' + n;
      n++;
    }
    return id;
  }

  function findMember(id) {
    for (var i = 0; i < state.members.length; i++) {
      if (state.members[i].id === id) return state.members[i];
    }
    return null;
  }

  function findChore(id) {
    for (var i = 0; i < state.chores.length; i++) {
      if (state.chores[i].id === id) return state.chores[i];
    }
    return null;
  }

  /* The plan is built on week rollover (in get()) and when it is first
   * built: chores and members exist but no instances yet. */
  function ensurePlan() {
    if (window.CC && CC.plan && typeof CC.plan.generate === 'function' &&
        state.chores.length && state.members.length && !state.instances.length) {
      CC.plan.generate();
    }
  }

  function clampPerWeek(perWeek) {
    var n = Math.round(Number(perWeek));
    if (!isFinite(n)) n = 1;
    return Math.min(7, Math.max(1, n));
  }

  function clampWorth(worth) {
    var n = Number(worth);
    if (!isFinite(n) || n < 0) n = 0;
    return n;
  }

  var store = {
    /* Deep copy; also performs the week rollover when the Monday moved,
     * and builds the plan when it is first built (chores + members but
     * no instances yet). */
    get: function () {
      var monday = mondayString(new Date());
      if (state.weekStart !== monday) {
        state.weekStart = monday;
        state.paid = {};
        if (window.CC && CC.plan && typeof CC.plan.generate === 'function') {
          CC.plan.generate(); /* regenerates instances and saves */
        } else {
          state.instances = [];
          save();
        }
      } else {
        ensurePlan();
      }
      return copy(state);
    },

    addMember: function (name, role) {
      var trimmed = String(name == null ? '' : name).trim();
      if (!trimmed) return null;
      var member = {
        id: uniqueId(state.members, trimmed),
        name: trimmed,
        role: role === 'parent' ? 'parent' : 'kid'
      };
      state.members.push(member);
      save();
      /* Existing instances are untouched; the new member receives open
       * instances via a rebalance of the open ones only (ticked and
       * approved stay put). Only re-balance when the new member can
       * actually receive chores: kids always, anyone when there are no
       * kids. A parent added to a family that has kids changes no assignments. */
      var kidsExist = state.members.some(function (m) { return m.role === 'kid'; });
      var canReceive = member.role === 'kid' || !kidsExist;
      if (canReceive && window.CC && CC.plan && typeof CC.plan.rebalance === 'function') {
        CC.plan.rebalance();
      }
      return copy(member);
    },

    removeMember: function (id) {
      var at = -1;
      state.members.forEach(function (m, i) { if (m.id === id) at = i; });
      if (at === -1) return null;
      var removed = state.members.splice(at, 1)[0];
      delete state.paid[id];
      /* Remove only this member's own instances, statuses included. */
      state.instances = state.instances.filter(function (inst) {
        return inst.memberId !== id;
      });
      save();
      return copy(removed);
    },

    addChore: function (name, perWeek, worth) {
      var trimmed = String(name == null ? '' : name).trim();
      if (!trimmed) return null;
      var chore = {
        id: uniqueId(state.chores, trimmed),
        name: trimmed,
        perWeek: clampPerWeek(perWeek),
        worth: clampWorth(worth)
      };
      state.chores.push(chore);
      save();
      /* Existing instances are untouched; the new chore's instances
       * appear open, fair-assigned given the current totals. */
      if (window.CC && CC.plan && typeof CC.plan.addChoreInstances === 'function') {
        CC.plan.addChoreInstances(chore.id);
      }
      return copy(chore);
    },

    removeChore: function (id) {
      var at = -1;
      state.chores.forEach(function (c, i) { if (c.id === id) at = i; });
      if (at === -1) return null;
      var removed = state.chores.splice(at, 1)[0];
      /* Remove only this chore's own instances, statuses included. */
      state.instances = state.instances.filter(function (inst) {
        return inst.choreId !== id;
      });
      save();
      return copy(removed);
    },

    setCurrency: function (symbol) {
      var s = String(symbol == null ? '' : symbol).trim();
      if (!s) return null;
      state.currency = s;
      save();
      return s;
    },

    setPaid: function (memberId, paid) {
      if (!findMember(memberId)) return null;
      if (paid) state.paid[memberId] = true;
      else delete state.paid[memberId];
      save();
      return copy(state.paid);
    },

    /* {memberId: total} for every member, summed over approved instances
     * of the current week. Members with nothing approved show 0. */
    earnings: function () {
      var snapshot = store.get(); /* includes the rollover check */
      var totals = {};
      snapshot.members.forEach(function (m) { totals[m.id] = 0; });
      snapshot.instances.forEach(function (inst) {
        if (inst.status !== 'approved') return;
        if (totals[inst.memberId] === undefined) return;
        var chore = null;
        snapshot.chores.forEach(function (c) { if (c.id === inst.choreId) chore = c; });
        if (chore) totals[inst.memberId] += chore.worth;
      });
      return totals;
    },

    /* ---- internal hooks for js/plan.js (not public API) ---- */

    _peek: function () {
      return copy(state);
    },

    _mutate: function (fn) {
      if (fn(state) !== false) save();
    }
  };

  CC.store = store;
})();
