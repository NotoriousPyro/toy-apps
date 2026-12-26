/* Chore Chart — plan: the fair weekly plan and the chore lifecycle.
 * Classic script; defines CC.plan. Load after js/store.js, before js/app.js.
 *
 *   CC.plan.generate()   -> builds the week's instances from the chores
 *                           (each chore perWeek times, spread over the
 *                           days: occurrence i of p lands on day
 *                           1 + floor(i * 7 / p), so 7 = every day) and
 *                           assigns them fair: highest worth first,
 *                           always to the kid with the lowest running
 *                           total; ties broken by fewest instances, then
 *                           name. Among the kids, or among all members
 *                           when the family has no kids. With no members
 *                           or no chores it builds an empty week.
 *                           Returns a copy of the instances.
 *   CC.plan.rebalance()  -> re-assigns only 'open' instances (ticked and
 *                           approved stay put); their worth seeds the
 *                           running totals so the week stays fair.
 *                           Returns a copy of the instances.
 *   CC.plan.addChoreInstances(choreId)
 *                        -> mid-week setup: adds one new chore's perWeek
 *                           instances as 'open' (same day spread and ids
 *                           as generate). Every existing instance seeds
 *                           the running totals, so the new instances land
 *                           fair given what the week already holds;
 *                           existing instances are never touched. Ids that
 *                           already exist are skipped. Returns a copy of
 *                           the added instances (empty when there is
 *                           nothing to add), or null when the chore id is
 *                           invalid.
 *   CC.plan.swap(myInstanceId, toMemberId, theirInstanceId|null)
 *                        -> hands my instance to toMemberId; when
 *                           theirInstanceId is given (it must belong to
 *                           toMemberId) the two instances exchange
 *                           members. Statuses stay with the instances.
 *                           Returns the affected copies, or null when
 *                           any id is invalid (nothing changes).
 *   CC.plan.tick(id)      open -> ticked
 *   CC.plan.untick(id)    ticked -> open
 *   CC.plan.approve(id)   ticked -> approved
 *   CC.plan.unapprove(id) approved -> ticked
 *   CC.plan.reject(id)    ticked|approved -> open ("not done well")
 *                           Each returns the updated instance copy, or
 *                           null when the id is invalid or the transition
 *                           does not apply (nothing changes).
 *
 * Invalid ids are ignored and create nothing. Every change saves through
 * CC.store._mutate. All functions except generate() call CC.store.get()
 * first so a week rollover happens before they act; generate() itself
 * uses CC.store._peek() so a rollover inside get() cannot recurse.
 *
 * Fairness note: greedy "highest worth first, always to the lowest
 * running total" keeps the kids' week totals within one chore's worth of
 * each other (when the last instance lands, its member held the minimum
 * total, and totals only grow afterwards).
 */
(function () {
  'use strict';

  window.CC = window.CC || {};

  function copy(obj) { return JSON.parse(JSON.stringify(obj)); }

  function findMember(state, id) {
    for (var i = 0; i < state.members.length; i++) {
      if (state.members[i].id === id) return state.members[i];
    }
    return null;
  }

  function findChore(state, id) {
    for (var i = 0; i < state.chores.length; i++) {
      if (state.chores[i].id === id) return state.chores[i];
    }
    return null;
  }

  function findInstance(state, id) {
    for (var i = 0; i < state.instances.length; i++) {
      if (state.instances[i].id === id) return state.instances[i];
    }
    return null;
  }

  function worthOf(state, choreId) {
    var chore = findChore(state, choreId);
    return chore ? chore.worth : 0;
  }

  function nameOf(state, choreId) {
    var chore = findChore(state, choreId);
    return chore ? chore.name : '';
  }

  /* Kids get the chores; when the family has no kids, all members do. */
  function eligible(state) {
    var kids = state.members.filter(function (m) { return m.role === 'kid'; });
    return kids.length ? kids : state.members.slice();
  }

  /* Greedy fair assignment: highest worth first, always to the member
   * with the lowest running total; ties by fewest instances, then name.
   * `seed` (rebalance) lists the instances that stay put; their worth
   * and count seed the running totals. */
  function assignFair(state, instances, seed) {
    var assignees = eligible(state);
    if (!assignees.length) return;
    var totals = {};
    var counts = {};
    assignees.forEach(function (m) { totals[m.id] = 0; counts[m.id] = 0; });
    (seed || []).forEach(function (inst) {
      if (totals[inst.memberId] === undefined) return;
      totals[inst.memberId] += worthOf(state, inst.choreId);
      counts[inst.memberId] += 1;
    });
    var order = instances.slice().sort(function (a, b) {
      var wa = worthOf(state, a.choreId);
      var wb = worthOf(state, b.choreId);
      if (wb !== wa) return wb - wa;
      var na = nameOf(state, a.choreId);
      var nb = nameOf(state, b.choreId);
      if (na !== nb) return na < nb ? -1 : 1;
      return a.day - b.day;
    });
    order.forEach(function (inst) {
      var best = null;
      assignees.forEach(function (m) {
        if (!best) { best = m; return; }
        if (totals[m.id] < totals[best.id]) { best = m; return; }
        if (totals[m.id] === totals[best.id]) {
          if (counts[m.id] < counts[best.id]) { best = m; return; }
          if (counts[m.id] === counts[best.id] && m.name < best.name) best = m;
        }
      });
      inst.memberId = best.id;
      totals[best.id] += worthOf(state, inst.choreId);
      counts[best.id] += 1;
    });
  }

  /* Status transitions: [from, to]; anything else is a no-op. */
  var TRANSITIONS = {
    tick: [['open', 'ticked']],
    untick: [['ticked', 'open']],
    approve: [['ticked', 'approved']],
    unapprove: [['approved', 'ticked']],
    reject: [['ticked', 'open'], ['approved', 'open']]
  };

  function transition(action, id) {
    CC.store.get(); /* week rollover check before acting */
    var updated = null;
    CC.store._mutate(function (state) {
      var inst = findInstance(state, id);
      if (!inst) return false;
      var pair = null;
      TRANSITIONS[action].forEach(function (p) {
        if (inst.status === p[0]) pair = p;
      });
      if (!pair) return false;
      inst.status = pair[1];
      updated = copy(inst);
    });
    return updated;
  }

  var plan = {
    generate: function () {
      var built = null;
      CC.store._mutate(function (state) {
        var instances = [];
        var assignees = eligible(state);
        if (assignees.length && state.chores.length) {
          state.chores.forEach(function (chore) {
            var perWeek = Math.min(7, Math.max(1, Math.round(Number(chore.perWeek) || 1)));
            for (var i = 0; i < perWeek; i++) {
              var day = 1 + Math.floor(i * 7 / perWeek);
              instances.push({
                id: chore.id + '-d' + day,
                choreId: chore.id,
                day: day,
                memberId: null,
                status: 'open'
              });
            }
          });
          assignFair(state, instances, null);
        }
        state.instances = instances;
        built = copy(instances);
      });
      return built;
    },

    /* Mid-week setup: one new chore's instances; existing ones untouched. */
    addChoreInstances: function (choreId) {
      CC.store.get(); /* week rollover check before acting */
      var added = null;
      CC.store._mutate(function (state) {
        var chore = findChore(state, choreId);
        if (!chore) return false;
        if (!eligible(state).length) { added = []; return false; }
        var perWeek = Math.min(7, Math.max(1, Math.round(Number(chore.perWeek) || 1)));
        var fresh = [];
        for (var i = 0; i < perWeek; i++) {
          var day = 1 + Math.floor(i * 7 / perWeek);
          var id = chore.id + '-d' + day;
          if (findInstance(state, id)) continue; /* already planned */
          fresh.push({
            id: id,
            choreId: chore.id,
            day: day,
            memberId: null,
            status: 'open'
          });
        }
        if (!fresh.length) { added = []; return false; }
        /* Every existing instance seeds the totals, so the new instances
         * are assigned fair given what the week already holds. */
        assignFair(state, fresh, state.instances);
        state.instances = state.instances.concat(fresh);
        added = copy(fresh);
      });
      return added;
    },

    rebalance: function () {
      CC.store.get(); /* week rollover check before acting */
      var out = null;
      CC.store._mutate(function (state) {
        var stuck = [];
        var open = [];
        state.instances.forEach(function (inst) {
          if (inst.status === 'open') open.push(inst);
          else stuck.push(inst);
        });
        if (!open.length) {
          out = copy(state.instances);
          return false; /* nothing to re-assign: change and save nothing */
        }
        assignFair(state, open, stuck);
        out = copy(state.instances);
      });
      return out;
    },

    swap: function (myInstanceId, toMemberId, theirInstanceId) {
      CC.store.get(); /* week rollover check before acting */
      var result = null;
      CC.store._mutate(function (state) {
        var mine = findInstance(state, myInstanceId);
        var to = findMember(state, toMemberId);
        if (!mine || !to) return false;
        var theirs = null;
        if (theirInstanceId !== null && theirInstanceId !== undefined) {
          theirs = findInstance(state, theirInstanceId);
          if (!theirs || theirs.memberId !== toMemberId) return false;
        }
        var fromMemberId = mine.memberId;
        mine.memberId = toMemberId;
        if (theirs) theirs.memberId = fromMemberId;
        result = [copy(mine), theirs ? copy(theirs) : null];
      });
      return result;
    },

    tick: function (id) { return transition('tick', id); },
    untick: function (id) { return transition('untick', id); },
    approve: function (id) { return transition('approve', id); },
    unapprove: function (id) { return transition('unapprove', id); },
    reject: function (id) { return transition('reject', id); }
  };

  CC.plan = plan;
})();
