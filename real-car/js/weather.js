/* Real Car — weather: long clear spells, and now and then rain, a
 * thunderstorm, fog or snow.
 *
 * RC.weather = { stateAt(seconds), update(seconds), time(), state,
 *                choose(mode), adopt(choice), choice() }
 *
 * The weather is a pure function of the shared clock (the day cycle's, which
 * a LAN host sends round), so every machine has the same sky. It does not
 * depend on the time of day: js/daycycle.js lays it over whatever light there
 * is. A weather chosen by hand (Settings, Cheats) comes on from what there was
 * and stays; 'auto' goes back to the natural spells. The choice is its time on
 * that clock and what the sky was then, so every machine agrees on it too.
 * state is one object, changed in place:
 *   name        'clear', 'rain', 'storm', 'fog', 'snow' or 'transition'
 *   from, to    the spells it is between, blend 0..1 of the way
 *   intensity   0..1, how hard it rains, snows or how thick it lies
 *   fog         { near, far } m; NO_FOG far when the air is clear
 *   sun         share of the sunlight that gets through
 *   overcast    0..1, how grey and covered the sky is
 *   wind        { x, z } m/s
 *   wetness     0..1, water on the ground: fills in rain, dries after
 *   snow        0..1, snow lying: builds in snowfall, thaws after
 *
 * Classic script, self-registers on window.RC. */
window.RC = window.RC || {};
RC.weather = (function () {
  'use strict';

  var spells = [], random = 0x2f6b1d;
  var MODES = ['auto', 'clear', 'rain', 'storm', 'fog', 'snow'];
  var CHANGE = 8;          /* s of play for a chosen weather to come on */
  var HARD = 0.85;         /* how hard a chosen weather comes down */
  var SKEW = 10;           /* s a friend's clock may lag behind the host's */
  var chosen = null;       /* { mode, at, from: { kind and the numbers } } */
  var state = {};

  function data() { return RC.data.atmosphere.weather; }

  /* the same numbers on every machine */
  function draw() {
    random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
    return random / 4294967296;
  }

  function between(range) { return range[0] + (range[1] - range[0]) * draw(); }

  function pick() {
    var kinds = data().kinds, total = 0, name;
    for (name in kinds) total += kinds[name].weight || 0;
    var at = draw() * total;
    for (name in kinds) {
      at -= kinds[name].weight || 0;
      if (at < 0) return name;
    }
    return 'rain';
  }

  function clamp(v) { return Math.max(0, Math.min(1, v)); }

  /* wetness and snow after t seconds of a spell */
  function ground(s, t) {
    var w = data().ground;
    var falling = s.intensity * Math.min(t, s.hold + s.change);
    var wet = s.wet, snow = s.snow;
    if (s.kind === 'snow') snow = clamp(snow + falling / w.settle);
    else snow = clamp(snow - t / w.thaw);
    if (s.kind === 'rain' || s.kind === 'storm') wet = clamp(wet + falling / w.soak);
    else wet = clamp(wet - t / w.dry);
    /* thawing snow leaves water */
    if (s.snow > snow) {
      wet = Math.max(wet, Math.min(0.6, s.snow - snow) - Math.max(0, t - s.snow * w.thaw) / w.dry);
    }
    return { wetness: wet, snow: snow };
  }

  /* Spells follow one another for ever: clear, something else, clear. */
  function next() {
    var last = spells[spells.length - 1];
    var c = data().spells;
    var kind = !last || last.kind !== 'clear' ? 'clear' : pick();
    var s = {
      kind: kind,
      start: last ? last.start + last.change + last.hold : 0,
      change: !last ? 0 : kind === 'clear' ? c.clearing : c.gathering,
      hold: !last ? c.first : between(kind === 'clear' ? c.clear : c.other),
      intensity: kind === 'clear' ? 0 : between([0.5, 1]),
      bearing: draw() * Math.PI * 2,
      wet: 0, snow: 0
    };
    if (last) {
      var on = ground(last, last.change + last.hold);
      s.wet = on.wetness;
      s.snow = on.snow;
    }
    spells.push(s);
  }

  function spellAt(t) {
    while (!spells.length || spells[spells.length - 1].start + spells[spells.length - 1].change +
        spells[spells.length - 1].hold <= t) next();
    for (var i = spells.length - 1; i > 0; i--) if (spells[i].start <= t) return i;
    return 0;
  }

  function values(s) {
    var k = data().kinds[s.kind];
    var wind = k.wind * (0.6 + 0.4 * s.intensity);
    /* heavier weather closes in further */
    var thick = s.kind === 'clear' ? 0 : 0.6 + 0.4 * s.intensity;
    return {
      near: k.fog ? k.fog.near : NO_FOG / 2,
      /* blended as 1/far, so that haze comes on evenly from none at all */
      haze: k.fog ? thick / k.fog.far : 0,
      sun: 1 - (1 - k.sun) * thick,
      overcast: k.overcast * thick,
      x: Math.sin(s.bearing) * wind,
      z: Math.cos(s.bearing) * wind
    };
  }

  function natural(t) {
    t = Math.max(0, t);
    var i = spellAt(t), s = spells[i], p = spells[i - 1] || s;
    var since = t - s.start;
    var blend = s.change ? clamp(since / s.change) : 1;
    var a = values(p), b = values(s), v = {};
    for (var key in b) v[key] = a[key] + (b[key] - a[key]) * blend;
    var far = v.haze > 1 / NO_FOG ? 1 / v.haze : NO_FOG;
    var on = ground(s, since);
    return {
      name: blend < 1 ? 'transition' : s.kind,
      from: blend < 1 ? p.kind : s.kind,
      to: s.kind,
      blend: blend < 1 ? blend : 0,
      intensity: p.intensity + (s.intensity - p.intensity) * blend,
      fog: { near: far === NO_FOG ? NO_FOG / 2 : Math.min(v.near, far * 0.3), far: far },
      sun: v.sun,
      overcast: v.overcast,
      wind: { x: v.x, z: v.z },
      wetness: on.wetness,
      snow: on.snow
    };
  }

  var NO_FOG = 2e7, clock = 0;

  var NUMBERS = ['near', 'haze', 'sun', 'overcast', 'x', 'z', 'intensity'];

  function numbers(s) {
    return { near: s.fog.near, haze: s.fog.far >= NO_FOG ? 0 : 1 / s.fog.far, sun: s.sun,
      overcast: s.overcast, x: s.wind.x, z: s.wind.z, intensity: s.intensity };
  }

  function stateAt(t) {
    if (!chosen) return natural(t);
    var w = data().ground, from = chosen.from, mode = chosen.mode;
    var since = Math.max(0, t - chosen.at), k = clamp(since / CHANGE);
    var own = natural(t), to, kind, on;
    if (mode === 'auto') {
      kind = own.to;
      to = numbers(own);
      /* what lies or stands on the ground goes away by degrees */
      var snow = Math.max(own.snow, from.snow - since / w.thaw);
      var melt = Math.min(0.6, from.snow - snow) - Math.max(0, since - from.snow * w.thaw) / w.dry;
      on = { snow: snow, wetness: Math.max(own.wetness, from.wet - since / w.dry, melt) };
    } else {
      kind = mode;
      var s = { kind: mode, intensity: mode === 'clear' ? 0 : HARD, bearing: 0.9,
        wet: from.wet, snow: from.snow, hold: Infinity, change: 0 };
      to = values(s);
      to.intensity = s.intensity;
      on = ground(s, since);
    }
    var v = {};
    NUMBERS.forEach(function (key) { v[key] = from[key] + (to[key] - from[key]) * k; });
    var far = v.haze > 1 / NO_FOG ? 1 / v.haze : NO_FOG;
    var done = k >= 1;
    return {
      name: !done ? 'transition' : mode === 'auto' ? own.name : mode,
      from: !done ? from.kind : mode === 'auto' ? own.from : mode,
      to: kind,
      blend: !done ? k : mode === 'auto' ? own.blend : 0,
      intensity: done && mode === 'auto' ? own.intensity : v.intensity,
      fog: done && mode === 'auto' ? own.fog :
        { near: far === NO_FOG ? NO_FOG / 2 : Math.min(v.near, far * 0.3), far: far },
      sun: done && mode === 'auto' ? own.sun : v.sun,
      overcast: done && mode === 'auto' ? own.overcast : v.overcast,
      wind: done && mode === 'auto' ? own.wind : { x: v.x, z: v.z },
      wetness: on.wetness,
      snow: on.snow
    };
  }

  function adopt(choice) {
    chosen = choice;
    update(clock);
  }

  /* from whatever the sky is doing now */
  function choose(mode) {
    if (MODES.indexOf(mode) < 0 || mode === (chosen ? chosen.mode : 'auto')) return;
    var now = stateAt(clock), from = numbers(now);
    from.kind = now.blend < 0.5 ? now.from : now.to;
    from.wet = now.wetness;
    from.snow = now.snow;
    adopt({ mode: mode, at: clock, from: from });
  }

  function update(t) {
    clock = t;
    /* a new round starts the clock again: what was chosen is already there */
    if (chosen && t < chosen.at - SKEW) chosen.at = t - CHANGE;
    return Object.assign(state, stateAt(t));
  }

  update(0);

  return { stateAt: stateAt, update: update, time: function () { return clock; }, state: state,
    choose: choose, adopt: adopt, choice: function () { return chosen; }, modes: MODES };
})();
