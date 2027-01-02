/* Real Car — js/frame-budget.js: one allowance a frame for work that can
 * wait, and what the frames of play have really taken. core.js opens and
 * closes each frame; whoever has such work takes a deadline from here, so
 * the queues share what input, the game and drawing leave over.
 *
 * RC.frameBudget = {
 *   begin(now, playing), end(),  core.js, around each browser frame
 *   live(),                      true inside a frame of play
 *   run(most, work),             calls work(until) with a performance.now()
 *                                deadline at most `most` ms ahead and charges
 *                                the time it took; outside a frame of play
 *                                nothing is shared or charged
 *   stats(),                     the frames of play lately, and the worst
 *   forget() }                   the next interval is not one of play
 * work does one step at least, however late it is, so no queue starves. */
window.RC = window.RC || {};
RC.frameBudget = (function () {
  'use strict';

  var TARGET = 1000 / 45;   /* ms a frame that Auto aims for */
  var HEADROOM = 4;         /* ms left for the browser and the card */
  var LEAST = 2, MOST = 8;  /* ms the queues share, however the frame goes */
  var SETTLE = 0.1;         /* how fast the measured cost of a frame follows */
  var BREAK = 10000;        /* ms: the clock jumped, that was no frame */
  var KEPT = 900, WORST = 5;

  var live = false, depth = 0, start = 0, left = 0, spent = 0;
  var base = 0;             /* ms of a frame without the queues, smoothed */
  var last = null, gaps = [], next = 0, worst = [];

  function clock() { return performance.now(); }

  function note(gap) {
    gaps[next] = { gap: gap, shared: spent };
    next = (next + 1) % KEPT;
    if (worst.length < WORST || gap > worst[worst.length - 1].gap) {
      var car = RC.car && RC.car.state;
      worst.push({ gap: gap, at: Date.now(), x: car && car.pos.x, z: car && car.pos.z, shared: spent });
      worst.sort(function (a, b) { return b.gap - a.gap; });
      if (worst.length > WORST) worst.pop();
    }
  }

  function begin(now, playing) {
    /* the interval that ends here is the last frame's work and showing */
    if (playing && last !== null && now > last && now - last < BREAK) note(now - last);
    last = playing ? now : null;
    live = !!playing;
    spent = 0;
    if (!live) return;
    start = clock();
    left = Math.max(LEAST, Math.min(MOST, TARGET - HEADROOM - base));
  }

  function end() {
    if (!live) return;
    live = false;
    /* one long stall must not take the queues' share for long after */
    var own = Math.min(TARGET * 2, Math.max(0, clock() - start - spent));
    base += (own - base) * SETTLE;
  }

  function run(most, work) {
    if (!live) return work(clock() + most);
    var from = clock(), until = from + Math.max(0, Math.min(most, left - spent));
    depth++;
    try {
      return work(until);
    } finally {
      /* work inside other work is part of its time already */
      if (!--depth) spent += clock() - from;
    }
  }

  function stats() {
    var sorted = gaps.map(function (f) { return f.gap; }).sort(function (a, b) { return a - b; });
    var total = 0, under30 = 0, under45 = 0, shared = 0;
    gaps.forEach(function (f) {
      total += f.gap;
      shared += f.shared;
      if (f.gap > 1000 / 30) under30 += f.gap;
      if (f.gap > TARGET) under45 += f.gap;
    });
    function at(q) { return sorted.length ? sorted[Math.round(q * (sorted.length - 1))] : 0; }
    return {
      frames: sorted.length, seconds: total / 1000,
      mean: sorted.length ? total / sorted.length : 0, median: at(0.5), p95: at(0.95),
      under30: under30 / 1000, under45: under45 / 1000,
      shared: sorted.length ? shared / sorted.length : 0,
      worst: worst.slice()
    };
  }

  function forget() { last = null; }

  /* a hidden tab gets no frames: the wait is not a stall */
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('visibilitychange', forget);
  }

  return {
    begin: begin, end: end, run: run, stats: stats, forget: forget,
    live: function () { return live; }
  };
})();
