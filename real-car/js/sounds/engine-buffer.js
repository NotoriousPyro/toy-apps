/* Real Car — js/sounds/engine-buffer.js: engine-cycle.js where there is no
 * audio worklet (a friend's plain http LAN address, a page opened from
 * disk). The page renders short blocks a little ahead of the audio clock,
 * on a timer of its own so a slow frame does not starve it. Little is queued,
 * so the engine answers the pedal soon; a machine that stalls for longer
 * gets a longer queue, up to a limit, and gives it up again once it keeps up.
 *
 * RC.engineBuffer = { create(ac, first) } -> a host, as engine-acoustics.js
 * has them: { output (tail pipe, intake, block), post(msg), stop(when),
 * underruns() }; first is the message it starts with. */
window.RC = window.RC || {};
RC.engineBuffer = (function () {
  'use strict';

  var BLOCK = 1024;                 /* samples, some 23 ms */
  /* s rendered before it is heard: at least, at most, what one gap in the
     sound adds, and what CALM seconds without one take back */
  var LEAST = 0.14, MOST = 0.36, LONGER = 0.08, SHORTER = 0.04, CALM = 10;
  var EVERY = 20;                   /* ms between looks at the clock */

  function create(ac, first) {
    var engine = RC.engineCycle.create(ac.sampleRate);
    engine.receive(first);
    var output = ac.createChannelSplitter(3);
    var pool = [], next = 0, late = 0, stopAt = Infinity, timer = null;
    var ahead = LEAST, calmSince = ac.currentTime;

    /* a block that has been heard is written over, not made anew */
    function block() {
      for (var i = 0; i < pool.length; i++) if (pool[i].free <= ac.currentTime) return pool[i];
      var made = { buffer: ac.createBuffer(3, BLOCK, ac.sampleRate), free: 0 };
      pool.push(made);
      return made;
    }

    function pump() {
      var now = ac.currentTime;
      if (now >= stopAt) return end();
      if (next < now) {
        if (next) {
          late++;
          ahead = Math.min(MOST, ahead + LONGER);
          calmSince = now;
        }
        next = now + 0.01;
      } else if (now - calmSince >= CALM) {
        ahead = Math.max(LEAST, ahead - SHORTER);
        calmSince = now;
      }
      while (next < now + ahead && next < stopAt) {
        var b = block(), buffer = b.buffer;
        engine.render(buffer.getChannelData(0), buffer.getChannelData(1), buffer.getChannelData(2), BLOCK);
        var source = ac.createBufferSource();
        source.buffer = buffer;
        source.connect(output);
        source.start(next);
        next += BLOCK / ac.sampleRate;
        b.free = next;
      }
    }

    function end() {
      if (timer !== null) window.clearInterval(timer);
      timer = null;
    }

    if (window.setInterval) timer = window.setInterval(pump, EVERY);
    pump();
    return {
      output: output,
      post: function (msg) { engine.receive(msg); pump(); },
      stop: function (when) { stopAt = when; },
      underruns: function () { return late; }
    };
  }

  return { create: create };
})();
