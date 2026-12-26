/* Meal Planner — store: the family's state, saved in the browser.
 * Classic script; defines MP.store.
 * localStorage key: 'meal-planner-v1'. Every change is saved.
 *
 *   state: { likes: [],
 *            schedule: { days: [1..7], types: ['breakfast','lunch','dinner'] },
 *            slots: { slotId: { status: 'suggested'|'chosen'|'skipped',
 *                               mealId, rejected: [mealId] } } }
 *   Slot id: 'd<day>-<type>', day 1=Mon .. 7=Sun, e.g. 'd3-dinner'.
 *
 *   MP.store.get()            -> state (default when none saved yet)
 *   MP.store.setLikes(likes)
 *   MP.store.setSchedule({days, types})  drops slots that no longer exist,
 *                              keeps the chosen meals of the slots that do
 *   MP.store.suggestion(slotId)  -> the meal object currently suggested for
 *                              the slot (picked via MP.meals.suggest with the
 *                              slot's type, the family likes and the slot's
 *                              rejected ids; remembered in the slot)
 *   MP.store.choose(slotId)   marks the current suggestion chosen
 *   MP.store.newIdea(slotId)  rejects the current suggestion and picks the
 *                              next; returns the new meal object, or null
 *                              when none is left
 *   MP.store.skip(slotId) / MP.store.unskip(slotId)
 *   MP.store.chosenMeals()    -> the meal objects of all chosen slots
 *
 * Notes on judgment calls:
 * - Like matching is whole-word (see js/data.js), so "pea" does not
 *   match "peanut".
 * - A CHOSEN slot is an approved meal: newIdea, skip and unskip leave it
 *   untouched (newIdea returns the chosen meal). Approvals are only
 *   changed by choose() itself.
 * - newIdea at exhaustion (no unused meal left) returns null and changes
 *   NOTHING: the slot keeps its current meal so the page can say
 *   "no more ideas" while still showing it.
 * - newIdea on a skipped or fresh slot picks a suggestion (status becomes
 *   'suggested'); on a suggested slot it rejects the current meal and
 *   picks the next.
 * - skip keeps the slot's current meal, so unskip restores the same
 *   suggestion; unskip picks a fresh suggestion when the slot has none.
 * - choose picks a suggestion first when the slot has none yet.
 * - get() returns a deep copy: callers cannot mutate state behind the
 *   store's back. Invalid slot ids (not 'd<1-7>-<breakfast|lunch|dinner>')
 *   are ignored: no slot entry is created or saved for them.
 * - unchoose(slotId) undoes an approval: a chosen slot goes back to
 *   'suggested' with the same meal, so a mis-tapped Yes can be taken
 *   back. On a slot that is not chosen it does nothing, returns null.
 * - If localStorage is unavailable (private mode, disabled), the store
 *   keeps working in memory for the page's lifetime.
 */
(function () {
  'use strict';

  window.MP = window.MP || {};

  var KEY = 'meal-planner-v1';
  var DEFAULT_SCHEDULE = {
    days: [1, 2, 3, 4, 5, 6, 7],
    types: ['breakfast', 'lunch', 'dinner']
  };

  function defaultState() {
    return {
      likes: [],
      schedule: { days: DEFAULT_SCHEDULE.days.slice(), types: DEFAULT_SCHEDULE.types.slice() },
      slots: {}
    };
  }

  function load() {
    var state = defaultState();
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) {
        var saved = JSON.parse(raw);
        if (saved && typeof saved === 'object') {
          if (Array.isArray(saved.likes)) state.likes = saved.likes;
          if (saved.schedule && Array.isArray(saved.schedule.days) &&
              Array.isArray(saved.schedule.types)) {
            state.schedule = {
              days: saved.schedule.days.slice(),
              types: saved.schedule.types.slice()
            };
          }
          if (saved.slots && typeof saved.slots === 'object') state.slots = saved.slots;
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

  function slotParts(slotId) {
    var match = /^d(\d+)-([a-z]+)$/.exec(String(slotId));
    if (!match) return null;
    return { day: parseInt(match[1], 10), type: match[2] };
  }

  var TYPES = ['breakfast', 'lunch', 'dinner'];

  /* Only real slot ids: day 1..7 and a known meal type. Anything else is
   * ignored by every store function (no slot entry is created). */
  function validSlot(slotId) {
    var parts = slotParts(slotId);
    return parts && parts.day >= 1 && parts.day <= 7 && TYPES.indexOf(parts.type) !== -1
      ? parts : null;
  }

  function getSlot(slotId) {
    if (!state.slots[slotId] || typeof state.slots[slotId] !== 'object') {
      state.slots[slotId] = { status: 'suggested', mealId: null, rejected: [] };
    }
    var slot = state.slots[slotId];
    if (!Array.isArray(slot.rejected)) slot.rejected = [];
    if (typeof slot.status !== 'string') slot.status = 'suggested';
    return slot;
  }

  function findMeal(id) {
    var meals = MP.meals || [];
    for (var i = 0; i < meals.length; i++) {
      if (meals[i].id === id) return meals[i];
    }
    return null;
  }

  var store = {
    /* Deep copy: mutating the returned object changes nothing. */
    get: function () {
      return JSON.parse(JSON.stringify(state));
    },

    setLikes: function (likes) {
      state.likes = Array.isArray(likes) ? likes.slice() : [];
      save();
    },

    setSchedule: function (schedule) {
      var days = schedule && Array.isArray(schedule.days) ? schedule.days : state.schedule.days;
      var types = schedule && Array.isArray(schedule.types) ? schedule.types : state.schedule.types;
      state.schedule = { days: days.slice(), types: types.slice() };
      Object.keys(state.slots).forEach(function (slotId) {
        var parts = slotParts(slotId);
        if (!parts || days.indexOf(parts.day) === -1 || types.indexOf(parts.type) === -1) {
          delete state.slots[slotId];
        }
      });
      save();
    },

    suggestion: function (slotId) {
      var parts = validSlot(slotId);
      if (!parts) return null;
      var slot = getSlot(slotId);
      if (slot.mealId) {
        var current = findMeal(slot.mealId);
        if (current) return current;
      }
      var pick = MP.meals.suggest(state.likes, parts.type, 1, slot.rejected)[0] || null;
      if (pick) {
        slot.status = 'suggested';
        slot.mealId = pick.id;
        save();
      }
      return pick;
    },

    choose: function (slotId) {
      if (!validSlot(slotId)) return null;
      var slot = getSlot(slotId);
      if (slot.status === 'chosen' && slot.mealId) return findMeal(slot.mealId);
      if (!slot.mealId && !store.suggestion(slotId)) return null;
      slot.status = 'chosen';
      save();
      return findMeal(slot.mealId);
    },

    /* Undo an approval: back to 'suggested' with the same meal. */
    unchoose: function (slotId) {
      if (!validSlot(slotId)) return null;
      var slot = getSlot(slotId);
      if (slot.status !== 'chosen') return null;
      slot.status = 'suggested';
      save();
      return findMeal(slot.mealId);
    },

    /* Rejects the current suggestion and picks the next. A chosen slot is
     * an approved meal: it is left untouched and its meal returned. When
     * no unused meal is left, returns null and changes nothing, so the
     * slot keeps its current meal. */
    newIdea: function (slotId) {
      var parts = validSlot(slotId);
      if (!parts) return null;
      var slot = getSlot(slotId);
      if (slot.status === 'chosen') return findMeal(slot.mealId);
      var exclude = slot.rejected.slice();
      if (slot.mealId && exclude.indexOf(slot.mealId) === -1) exclude.push(slot.mealId);
      var pick = MP.meals.suggest(state.likes, parts.type, 1, exclude)[0] || null;
      if (!pick) return null;
      if (slot.mealId && slot.rejected.indexOf(slot.mealId) === -1) {
        slot.rejected.push(slot.mealId);
      }
      slot.status = 'suggested';
      slot.mealId = pick.id;
      save();
      return pick;
    },

    /* A chosen slot keeps its approval; skipping it does nothing. */
    skip: function (slotId) {
      if (!validSlot(slotId)) return;
      var slot = getSlot(slotId);
      if (slot.status === 'chosen') return;
      slot.status = 'skipped';
      save();
    },

    unskip: function (slotId) {
      if (!validSlot(slotId)) return;
      var slot = getSlot(slotId);
      if (slot.status !== 'skipped') return;
      slot.status = 'suggested';
      if (!slot.mealId) store.suggestion(slotId);
      save();
    },

    chosenMeals: function () {
      var chosen = [];
      Object.keys(state.slots).forEach(function (slotId) {
        var slot = state.slots[slotId];
        if (slot && slot.status === 'chosen' && slot.mealId) {
          var meal = findMeal(slot.mealId);
          if (meal) chosen.push(meal);
        }
      });
      return chosen;
    }
  };

  MP.store = store;
})();
