/* Real Car — js/sounds/engine-pipes.js: the pressure waves in the pipes, as
 * delay lines. Each exhaust bank has its own runner into a shared collector;
 * then come the tail pipe, a silencer chamber and the open end, which sends
 * the low waves back up and lets the high ones out. The intake has one short
 * runner. A wave takes its time by the gas: hot gas under load is faster, so
 * the pipes' notes climb a little.
 *
 * Every path back loses part of the wave, so nothing can build up.
 * It runs where engine-cycle.js runs, and allocates nothing while it does.
 *
 * RC.enginePipes = { exhaust(rate, lengths, simple), intake(rate), delay(rate, most) }
 * lengths  m, each bank's runner (the engine's spec.runner)
 * simple   keeps the primary bank runners but omits tail, chamber and cross-
 *          bank echoes; the simple intake omits its runner reflection too
 * exhaust  -> { tune(load, muffle, leak), run(flows) -> the sample outside }
 *             flows: the pressure each bank's open valves push in
 * intake   -> { run(flow) -> the sample at the mouth }
 * delay    -> { read(samples) (a fraction counts), write(x) } */
(function (root) {
  'use strict';
  var RC = root.RC = root.RC || {};

  /* metres */
  var TAIL = 1.5, CHAMBER = 0.45, INTAKE = 0.35;
  var COLD = 420, HOT = 600;        /* m/s in the exhaust, idling and pulling */
  var AIR = 343;                    /* m/s in the intake */
  var VALVE = 0.35;                 /* back off a runner's shut valve end */
  var CROSS = 0.15;                 /* from one bank's runner into another's */
  var OPEN = 0.55;                  /* back off the open end, low waves most */
  var WALL = 0.4;                   /* back and forth inside the silencer */
  var RADIATES = 90;                /* Hz under which the open end gives little */

  function pole(hz, rate) { return 1 - Math.exp(-2 * Math.PI * hz / rate); }

  function delay(rate, most) {
    var line = new Float32Array(Math.ceil(most * rate) + 2), at = 0;
    return {
      read: function (samples) {
        var from = at - samples;
        if (from < 0) from += line.length;
        var i = from | 0, next = i + 1 === line.length ? 0 : i + 1;
        return line[i] + (line[next] - line[i]) * (from - i);
      },
      write: function (x) {
        line[at] = x;
        at = at + 1 === line.length ? 0 : at + 1;
      }
    };
  }

  /* a pipe's there-and-back, in samples */
  function trip(metres, speed, rate) { return 2 * metres / speed * rate; }

  function exhaust(rate, lengths, simple) {
    var banks = lengths.length;
    var runners = [], spans = new Float32Array(banks), out = new Float32Array(banks);
    for (var b = 0; b < banks; b++) runners.push(delay(rate, 2 * lengths[b] / COLD));
    var tail = simple ? null : delay(rate, 2 * TAIL / COLD),
      chamber = simple ? null : delay(rate, 2 * CHAMBER / COLD);
    var tailSpan = 0, chamberSpan = 0, speed = 0, hz = 0, share = 0, leak = 0;
    var glide = pole(8, rate), endShare = pole(1200, rate), wallShare = pole(1800, rate);
    var end = 0, wall = 0, s1 = 0, s2 = 0, keep = 1 - pole(RADIATES, rate), x1 = 0, y1 = 0;
    var target = COLD;

    function tune(load, muffle, past) {
      target = COLD + (HOT - COLD) * load;
      if (!speed) speed = target;
      if (muffle !== hz) { hz = muffle; share = pole(hz, rate); }
      leak = past;                  /* what gets past the silencer */
    }

    if (simple) return { tune: tune, run: function (flows) {
      var i, sum = 0;
      speed += glide * (target - speed);
      for (i = 0; i < banks; i++) {
        spans[i] = lengths[i] / speed * rate;
        out[i] = runners[i].read(spans[i]);
        sum += out[i];
      }
      for (i = 0; i < banks; i++) runners[i].write(flows[i] - VALVE * out[i]);
      s1 += share * (sum - s1);
      s2 += share * (s1 - s2);
      var mix = s2 + leak * (sum - s2);
      y1 = keep * (y1 + mix - x1);
      x1 = mix;
      return y1;
    } };

    return { tune: tune, run: function (flows) {
      var i, mean = 0, sum = 0;
      speed += glide * (target - speed);
      for (i = 0; i < banks; i++) {
        /* crossed once: longer loops ring so low that a V engine's banks
           drown its firing */
        spans[i] = lengths[i] / speed * rate;
        out[i] = runners[i].read(spans[i]);
        mean += out[i] / banks;
        sum += out[i];
      }
      for (i = 0; i < banks; i++) runners[i].write(flows[i] - VALVE * out[i] + CROSS * (mean - out[i]));
      tailSpan = trip(TAIL, speed, rate);
      chamberSpan = trip(CHAMBER, speed, rate);
      var back = tail.read(tailSpan);
      end += endShare * (back - end);
      tail.write(sum - OPEN * end);
      wall += wallShare * (chamber.read(chamberSpan) - wall);
      var held = back + WALL * wall;
      chamber.write(held);
      s1 += share * (held - s1);
      s2 += share * (s1 - s2);
      var mix = s2 + leak * (held - s2);
      y1 = keep * (y1 + mix - x1);
      x1 = mix;
      return y1;
    } };
  }

  function intake(rate, simple) {
    var span = trip(INTAKE, AIR, rate), runner = simple ? null : delay(rate, 2 * INTAKE / AIR);
    var lost = pole(2500, rate), soft = 0, keep = 1 - pole(25, rate), x1 = 0, y1 = 0;
    if (simple) return { run: function (flow) {
      soft += lost * (flow - soft);
      y1 = keep * (y1 + soft - x1);
      x1 = soft;
      return y1;
    } };
    return { run: function (flow) {
      var back = runner.read(span);
      soft += lost * (back - soft);
      runner.write(flow - 0.5 * soft);
      y1 = keep * (y1 + back - x1);
      x1 = back;
      return y1;
    } };
  }

  RC.enginePipes = { exhaust: exhaust, intake: intake, delay: delay };
})(typeof window !== 'undefined' ? window : globalThis);
