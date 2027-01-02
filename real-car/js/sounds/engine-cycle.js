/* Real Car — js/sounds/engine-cycle.js: a four-stroke engine worked out
 * sample by sample. The crank turns at the revs; every cylinder fills,
 * compresses, burns, expands and blows down at its own crank angle. Nothing
 * is recorded or looped, so the note is the firing itself.
 *
 * The pipes are engine-pipes.js's, the ringing metal engine-resonance.js's,
 * a turbo's sounds engine-boost.js's and the gearbox's engine-gears.js's.
 *
 * It runs both inside the audio worklet (engine-worklet.js) and on the page
 * (engine-buffer.js), so it touches neither, and allocates nothing while
 * it runs.
 *
 * RC.engineCycle = { create(rate) }
 * create  an engine, silent until it has its motor:
 *         layout(spec)    changes the motor; the crank keeps its angle
 *         controls(c)     { rpm, load: 0..1, cut: 0..1 fuel off, and what
 *                           engine-boost.js takes of a turbo and
 *                           engine-gears.js of the shafts }
 *         receive(msg)    { spec } and/or { controls }, as a host gets them
 *         render(outlet, intake, block, n)  writes n samples of each
 *         fired           firings so far, by cylinder
 *         onFire          if set, (cylinder, bank, sample) at each firing
 * spec    what engine-geometry.js reads, and
 *         { fire: crank angle (0..720) at which each cylinder fires,
 *           bank: the exhaust bank of each, runner: m, each bank's pipe,
 *           diesel, muffle: Hz the silencer lets through,
 *           leak: share that gets past it,
 *           loud: of the tail pipe, draw: how freely it breathes,
 *           rough: how unlike one firing is to the next,
 *           lope: how much more so at idle,
 *           respond: s the load takes to follow the pedal,
 *           simple: omit secondary pipe, resonance and stationary-driveline
 *                   detail for a nearby voice } */
(function (root) {
  'use strict';
  var RC = root.RC = root.RC || {};

  var CYCLE = 720;                  /* crank degrees in four strokes */
  var GLIDE = 0.03;                 /* s the revs take to follow */
  var FILL = 0.04;                  /* s the intake manifold takes to fill */

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  /* a one-pole low-pass's share of the new sample */
  function pole(hz, rate) { return 1 - Math.exp(-2 * Math.PI * hz / rate); }

  /* takes the standing pressure out of a signal */
  function blocker(rate) {
    var keep = 1 - pole(25, rate), x1 = 0, y1 = 0;
    return function (x) {
      y1 = keep * (y1 + x - x1);
      x1 = x;
      return y1;
    };
  }

  function create(rate) {
    var spec, table, banks, exhaust, metal, last, charge, flow;
    var manifold = 0.3, filling = pole(1 / (2 * Math.PI * FILL), rate);
    var theta = 0, rpm = 800, load = 0, seed = 22222, pedal;
    var want = { rpm: 800, load: 0, cut: 0, boost: 0, rotor: 0, flow: 0, stage: 0, vents: 0, vented: 0,
      shaft: 0, ratio: 0, final: 0, cvt: false, race: false };
    var gears = RC.engineGears.create(rate);
    var turbo = RC.engineBoost.create(rate);
    var glide = pole(1 / (2 * Math.PI * GLIDE), rate);
    var breath = pole(900, rate), air = 0;
    var blockDc = blocker(rate), mouth;
    var engine = { fired: null, onFire: null, layout: layout, controls: controls,
      receive: receive, render: render };

    function random() {                      /* -1..1, the same every run */
      seed = (seed * 16807) % 2147483647;
      return seed / 1073741823.5 - 1;
    }

    function layout(next) {
      spec = next;
      var n = spec.fire.length;
      table = RC.engineGeometry.tables(spec);
      metal = RC.engineResonance.create(rate, RC.engineGeometry.ring(spec), spec.simple);
      pedal = pole(1 / (2 * Math.PI * spec.respond), rate);
      banks = spec.runner.length;
      exhaust = RC.enginePipes.exhaust(rate, spec.runner, spec.simple);
      mouth = RC.enginePipes.intake(rate, spec.simple);
      flow = new Float32Array(banks);
      last = new Float32Array(n);
      charge = new Float32Array(n);
      engine.fired = new Int32Array(n);
      for (var i = 0; i < n; i++) last[i] = (theta - spec.fire[i] + CYCLE) % CYCLE;
    }

    function controls(c) { for (var k in c) if (k in want) want[k] = c[k]; }

    function receive(msg) {
      if (msg.spec) layout(msg.spec);
      if (msg.controls) controls(msg.controls);
    }

    function render(outlet, intake, block, n) {
      if (!spec) return;
      var fire = spec.fire, bank = spec.bank, count = fire.length;
      /* many cylinders share the work of one: no louder, only smoother */
      var share = 2 / Math.sqrt(count);
      var idle = clamp((1600 - want.rpm) / 800, 0, 1);
      var rough = spec.rough * (1 + spec.lope * idle);
      exhaust.tune(want.load, spec.muffle * (0.6 + 0.9 * want.load), spec.leak);
      turbo.tune(want);
      gears.tune(want);
      /* with no fuel burning a diesel's full pumping would ring the pipes */
      var pumping = spec.diesel ? 1 - 0.5 * want.cut : 1;
      for (var s = 0; s < n; s++) {
        rpm += glide * (want.rpm - rpm);
        load += pedal * (want.load - load);
        theta += rpm * 6 / rate;
        if (theta >= CYCLE) theta -= CYCLE;
        /* a petrol engine is throttled; a diesel always draws its fill */
        var throttled = (spec.diesel ? 1 : 0.3 + 0.7 * load) + 0.8 * want.boost;
        /* the manifold takes a moment to fill */
        manifold += filling * (throttled - manifold);
        var fuel = (spec.diesel ? 0.3 + 0.7 * load : manifold) * (1 - 0.92 * want.cut);
        var drawn = 0, knock = 0, tick = 0, i, b;
        for (b = 0; b < banks; b++) flow[b] = 0;
        for (i = 0; i < count; i++) {
          var a = theta - fire[i];
          if (a < 0) a += CYCLE;
          if (a < last[i] - CYCLE / 2) {             /* top dead centre: spark */
            charge[i] = fuel * (1 + rough * random());
            engine.fired[i]++;
            if (engine.onFire) engine.onFire(i, bank[i], s);
          }
          last[i] = a;
          var d = a | 0, f = a - d;
          /* squeezed gas pushes back and out again even with no fuel */
          var gas = 0.12 * manifold + charge[i];
          flow[bank[i]] += share * (gas * (table.blow[d] + (table.blow[d + 1] - table.blow[d]) * f) +
            pumping * (0.06 + 0.12 * manifold) * (table.push[d] + (table.push[d + 1] - table.push[d]) * f));
          drawn += table.suck[d] + (table.suck[d + 1] - table.suck[d]) * f;
          knock += charge[i] * (table.rise[d] + (table.rise[d + 1] - table.rise[d]) * f) *
            (spec.diesel ? 2.5 : 1);
          tick += table.tick[d] + (table.tick[d + 1] - table.tick[d]) * f;
        }
        /* air through the open valves: the faster it goes, the more it hisses */
        air += breath * (random() - air);
        var pull = drawn * share * manifold * spec.draw;
        var out = exhaust.run(flow) * 1.5 * spec.loud;
        var boost = spec.simple && !want.rotor && !want.boost ? 0 : turbo.run(random());
        var suction = mouth.run(pull * (0.35 + 1.4 * air * (0.2 + load) * rpm / 3000)) * 0.35 + boost;
        var body = metal(knock + 0.08 * tick, tick) * share;
        outlet[s] = out / (1 + Math.abs(out));
        intake[s] = suction / (1 + Math.abs(suction));
        /* the limit bends a lopsided knock: its standing part goes after */
        var transmission = spec.simple && !want.shaft ? 0 : gears.run();
        block[s] = blockDc(body / (1 + Math.abs(body))) + transmission;
      }
    }

    return engine;
  }

  RC.engineCycle = { create: create };
})(typeof window !== 'undefined' ? window : globalThis);
