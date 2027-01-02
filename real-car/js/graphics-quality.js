/* Graphics preferences are ceilings in Auto and exact choices in Manual.
   Only preferences persist. A slow scene never overwrites the user's choices. */
window.RC = window.RC || {};
RC.graphicsQuality = (function () {
  'use strict';

  var key = 'real-car-graphics-v1', budget = 1000 / 45;
  var names = ['shadows', 'mirrors', 'reflections', 'spill', 'particles', 'scenery', 'distance'];
  var values = ['off', 'low', 'high'];
  // Scale, then maximum detail in the order above. Trim extra passes first.
  var steps = [
    [1,    2, 2, 2, 2, 2, 2, 2],
    [1,    1, 1, 1, 2, 2, 2, 2],
    [1,    0, 1, 1, 1, 2, 2, 1],
    [1,    0, 1, 0, 1, 1, 1, 1],
    [1,    0, 0, 0, 0, 1, 1, 1],
    [1,    0, 0, 0, 0, 0, 0, 0],
    [0.85, 0, 0, 0, 0, 0, 0, 0],
    [0.7,  0, 0, 0, 0, 0, 0, 0],
    [0.5,  0, 0, 0, 0, 0, 0, 0]
  ];
  var listeners = [], level = 0, startLevel = 0, preset = null;
  var settings = defaults(), effective, fps = null;
  var last = null, elapsed = 0, frames = 0, slow = 0, fast = 0, recovery = 8, probing = false;

  var previous = 0, trial = null, rejected = 0, settle = 0;

  function defaults() {
    return { mode: 'auto', scale: 1, shadows: 'high', mirrors: 'high',
      reflections: 'high', spill: 'high', particles: 'high', scenery: 'high', distance: 'high' };
  }

  function merge(patch) {
    if (!patch) return;
    if (patch.mode === 'manual' || patch.mode === 'auto') settings.mode = patch.mode;
    if (Number.isFinite(patch.scale)) settings.scale = Math.max(0.5, Math.min(1, patch.scale));
    names.forEach(function (name) {
      if (values.indexOf(patch[name]) >= 0) settings[name] = patch[name];
    });
  }

  function apply() {
    var row = steps[settings.mode === 'manual' ? 0 : level];
    effective = { mode: settings.mode, scale: Math.min(settings.scale, row[0]) };
    names.forEach(function (name, i) {
      effective[name] = values[Math.min(values.indexOf(settings[name]), row[i + 1])];
    });
    listeners.forEach(function (fn) { fn(effective); });
  }

  function clear() {
    previous = 0;
    last = null;
    elapsed = frames = slow = fast = 0;
  }

  function init(initial, override) {
    trial = null;
    startLevel = level = initial;
    settings = defaults();
    try { merge(JSON.parse(window.localStorage.getItem(key))); } catch (e) {}
    // Legacy diagnostic links are temporary and never write to storage.
    preset = override;
    if (preset) {
      settings = defaults();
      settings.mode = 'manual';
      if (preset === 'low') {
        settings.scale = 0.5;
        names.forEach(function (name) { settings[name] = 'off'; });
      }
    }
    restart();
  }

  function restart() {
    if (trial) level = trial.from;
    trial = null;
    rejected = settle = 0;
    clear();
    apply();
  }

  function set(patch) {
    preset = null;
    merge(patch);
    try { window.localStorage.setItem(key, JSON.stringify(settings)); } catch (e) {}
    restart();
  }

  function reset() {
    level = startLevel;
    recovery = 8;
    probing = false;
    set(defaults());
  }

  function sample(now, active) {
    if (!active) { if (trial) restart(); else clear(); return; }
    var dt = now - last;
    if (last === null || dt <= 0 || dt > 500) {
      if (trial && last !== null) restart();
      clear();
      last = now;
      return;
    }
    last = now;
    if (settle > 0) { settle -= dt; return; }
    elapsed += dt;
    frames++;
    if (elapsed < 1000) return;
    var ms = elapsed / frames;
    fps = 1000 / ms;
    elapsed = frames = 0;
    if (settings.mode !== 'auto') return;
    // Compare two consecutive one-second windows on each side of a
    // scale-only change. Ignore allocation frames and abandon noisy trials.
    var stable = Math.abs(previous - ms) <= ms * 0.15;
    var mean = (previous + ms) / 2;
    previous = ms;
    if (trial) {
      trial.windows++;
      if (!stable && trial.windows < 4) return;
      if (!stable || mean > trial.before * (mean <= budget ? 0.96 : 0.92)) {
        level = trial.from;
        rejected = trial.before;
        apply();
      }
      trial = null;
      clear();
      return;
    }
    slow = ms > budget ? slow + 1 : 0;
    /* under 30 FPS something heavy is on screen: do not wait for a second look */
    var heavy = ms > budget * 1.5;
    fast = ms < 18.5 ? fast + 1 : 0;
    if ((slow >= 2 || heavy) && level < steps.length - 1) {
      var next = level + 1;
      /* two steps at once then, but never straight into the resolution */
      if (heavy && steps[next][0] === 1 && steps[next + 1][0] === 1) next++;
      if (steps[next][0] < 1) {
        // Skip scales already excluded by the user. Retry a failed cut
        // only after sustained recovery or a substantially heavier scene.
        while (next < steps.length && steps[next][0] >= effective.scale) next++;
        if (next === steps.length || !stable || mean < rejected * 1.3) return;
        trial = { from: level, before: mean, windows: 0 };
        settle = 300;
      }
      level = next;
      // A failed recovery probe should not keep repeating in the same scene.
      if (probing) recovery = Math.min(32, recovery * 2);
      probing = false;
    } else if (fast >= recovery && level > 0) {
      rejected = 0;
      level--;
      while (level && steps[level][0] < 1 && steps[level][0] >= settings.scale) level--;
      if (probing) recovery = 8;
      probing = true;
    } else return;
    clear();
    apply();
    /* the frames that put the change in place say nothing about it */
    settle = 300;
  }

  return {
    init: init, sample: sample, set: set, reset: reset,
    onChange: function (fn) {
      listeners.push(fn);
      if (effective) fn(effective);
    },
    get settings() { return settings; },
    get effective() { return effective; },
    get fps() { return fps; },
    get preset() { return preset; },
    get atFloor() { return settings.mode === 'auto' && steps[level][6] === 0 && effective.scale === 0.5; }
  };
})();
