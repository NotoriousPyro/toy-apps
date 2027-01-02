/* Real Car — the one workshop visit: what is being looked at, shared with
 * every module that shows or adds something to it.
 *
 * RC.workshop = {
 *   register(category)  one more entry on the left rail:
 *     { id, name, icon            svg markup for the rail
 *       setup(host, state)        its choices and controls, along the bottom
 *       pane(host, state)         its comparison, on the right
 *       camera(state) -> { forward, side, up, at: {forward, side, up}, fov }
 *                                 where to look from, metres from the car
 *       preview(state) -> undo }  shows a choice on the car, without buying it
 *   categories(), category(id)
 *   state() -> { open, system, slot, candidate, fitted, proposed, settings,
 *                car, mesh }
 *   set(changes)        tells the subscribers if something changed
 *   subscribe(fn) -> unsubscribe      fn(state)
 *   redraw()            have a category's setup and pane drawn again
 *   close()             leaves the workshop
 * }
 * setup, pane and preview run when the category is chosen and after redraw()
 * or a change of slot or candidate; undo runs before that and on leaving. */
window.RC = window.RC || {};
RC.workshop = (function () {
  'use strict';

  var registered = [], listeners = [], closer = null;
  var state = {}, version = 0;

  function reset() {
    state = { open: false, system: 'service', slot: null, candidate: null,
      fitted: {}, proposed: {}, settings: {}, car: null, mesh: null };
  }
  reset();

  function register(category) {
    registered = registered.filter(function (c) { return c.id !== category.id; });
    registered.push(category);
    version++;
  }

  function category(id) {
    return registered.filter(function (c) { return c.id === id; })[0] || null;
  }

  function same(a, b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || a.isObject3D) return false;
    /* a car is itself and its mesh, which is not to be written out */
    if ('mesh' in a) return a.id === b.id && a.mesh === b.mesh;
    return JSON.stringify(a) === JSON.stringify(b);
  }

  function set(changes) {
    var changed = false;
    Object.keys(changes).forEach(function (key) {
      if (!same(state[key], changes[key])) changed = true;
      state[key] = changes[key];
    });
    if (changed) listeners.slice().forEach(function (fn) { fn(state); });
  }

  return {
    register: register,
    categories: function () { return registered.slice(); },
    category: category,
    state: function () { return state; },
    set: set,
    subscribe: function (fn) {
      listeners.push(fn);
      return function () { listeners = listeners.filter(function (f) { return f !== fn; }); };
    },
    redraw: function () { version++; },
    version: function () { return version; },
    /* the garage owns the visit */
    owner: function (close) { closer = close; },
    close: function () { if (closer) closer(); },
    reset: reset
  };
})();
