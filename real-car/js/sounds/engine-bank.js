/* Real Car — js/sounds/engine-bank.js: recorded engine loops, crossfaded by
 * revs and load.
 *
 * RC.engineBank = { load(ac, set), buffers(ac, set), player(ac, loops, dest),
 *   weights(hz, list), firing(rpm) }
 *
 * load     fetches assets/audio/engines/<set>/loops.js once and decodes its
 *          WAVs; nothing waits for it.
 * buffers  { name: { buffer, hz } } once every loop of the set is decoded for
 *          this context, else null.
 * player   starts any set of loops silent on dest. { set(hz, load, level, t),
 *          sources, nodes, weights }. Names: idle, low, mid, high pull; idle,
 *          low, coastLow, coastHigh are heard on the overrun. A layer on its
 *          own may leave names out.
 * weights  equal-power shares of the two loops in list (ascending hz) either
 *          side of hz.
 * Classic script, self-registers on window.RC; WebAudio only inside calls. */
window.RC = window.RC || {};
RC.engineBank = (function () {
  'use strict';

  var PULL = ['idle', 'low', 'mid', 'high'];
  var COAST = ['idle', 'low', 'coastLow', 'coastHigh'];
  var OPEN = 11000, SHUT = 1600;   /* Hz, the muffler */
  var asked = {};           /* set: its script has been asked for */
  var decoded = {};         /* set: { ac, loops, left } */

  /* a four-cylinder four-stroke fires twice a revolution */
  function firing(rpm) { return rpm / 30; }

  function bytes(text) {
    var raw = atob(text), out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out.buffer;
  }

  function decode(ac, set) {
    var packed = RC.engineLoops && RC.engineLoops[set];
    if (!packed || decoded[set] && decoded[set].ac === ac) return;
    var names = Object.keys(packed);
    var job = decoded[set] = { ac: ac, loops: {}, left: names.length };
    names.forEach(function (name) {
      /* one at a turn, so that no frame pays for all of them */
      setTimeout(function () {
        ac.decodeAudioData(bytes(packed[name].wav), function (buffer) {
          job.loops[name] = { buffer: buffer, hz: packed[name].hz };
          job.left--;
        }, function () {});
      }, 0);
    });
  }

  function load(ac, set) {
    set = set || 'stock';
    if (!ac || !ac.decodeAudioData) return;
    if (RC.engineLoops && RC.engineLoops[set]) return decode(ac, set);
    if (asked[set] || typeof document === 'undefined' || !document.createElement) return;
    asked[set] = true;
    var script = document.createElement('script');
    script.src = 'assets/audio/engines/' + set + '/loops.js';
    script.onload = function () { decode(ac, set); };
    script.onerror = function () { asked[set] = false; script.remove(); };
    (document.head || document.body).appendChild(script);
  }

  function buffers(ac, set) {
    var job = decoded[set || 'stock'];
    if (!job || job.ac !== ac) { load(ac, set); return null; }
    return job.left ? null : job.loops;
  }

  function weights(hz, list) {
    var out = list.map(function () { return 0; });
    var i = 0;
    while (i < list.length - 1 && hz >= list[i + 1]) i++;
    if (hz <= list[0] || i === list.length - 1) { out[i] = 1; return out; }
    var k = Math.log(hz / list[i]) / Math.log(list[i + 1] / list[i]);
    out[i] = Math.cos(k * Math.PI / 2);
    out[i + 1] = Math.sin(k * Math.PI / 2);
    return out;
  }

  var BINS = 64;

  /* What mixing needs to know of one recording: where in it a firing starts,
     its one average firing cycle (what repeats, and so can add up or cancel
     against another), and how loud it is. */
  function study(loop) {
    if (loop.study) return loop.study;
    var buffer = loop.buffer;
    if (!buffer || !buffer.getChannelData) {
      return (loop.study = { offset: 0, cycle: null, rms: 0, peak: 0 });
    }
    var x = buffer.getChannelData(0), rate = buffer.sampleRate, hz = loop.hz;
    var turn = 2 * Math.PI * hz / rate, c = 0, s = 0, square = 0, peak = 0, i;
    for (i = 0; i < x.length; i++) {
      c += x[i] * Math.cos(turn * i);
      s += x[i] * Math.sin(turn * i);
      square += x[i] * x[i];
      peak = Math.max(peak, Math.abs(x[i]));
    }
    var offset = ((Math.atan2(s, c) / (2 * Math.PI)) % 1 + 1) % 1 / hz;
    var cycle = new Float64Array(BINS), count = new Float64Array(BINS);
    for (i = 0; i < x.length; i++) {
      var at = (i / rate - offset) * hz;
      var bin = Math.floor((at - Math.floor(at)) * BINS) % BINS;
      cycle[bin] += x[i];
      count[bin]++;
    }
    for (i = 0; i < BINS; i++) cycle[i] /= count[i] || 1;
    return (loop.study = { offset: offset, cycle: cycle, rms: Math.sqrt(square / x.length), peak: peak });
  }

  /* how alike two recordings are once in step: 0 unrelated, 1 the same */
  function alike(a, b) {
    if (!a.cycle || !b.cycle || !a.rms || !b.rms) return 0;
    var sum = 0;
    for (var i = 0; i < BINS; i++) sum += a.cycle[i] * b.cycle[i];
    return Math.max(-0.5, Math.min(1, sum / BINS / (a.rms * b.rms)));
  }

  /* Every loop has one path: source, its own muffler, its own level. A
     second, filtered copy of the same recording would comb against the first. */
  function player(ac, loops, dest) {
    var names = Object.keys(loops), facts = {}, mean = 0;
    names.forEach(function (n) { facts[n] = study(loops[n]); mean += facts[n].rms / names.length; });
    var likeness = {};
    names.forEach(function (a) {
      likeness[a] = {};
      names.forEach(function (b) { likeness[a][b] = a === b ? 1 : alike(facts[a], facts[b]); });
    });
    var sources = [], nodes = [], layers = {}, now = {}, started = false;
    var when = ac.currentTime + 0.02;         /* one moment for all */
    names.forEach(function (name) {
      var fact = facts[name], source = ac.createBufferSource();
      var muffler = ac.createBiquadFilter(), gain = ac.createGain();
      source.buffer = loops[name].buffer;
      source.loop = true;
      /* whole firings only, or the loops creep apart over a long drive */
      if (loops[name].buffer && loops[name].buffer.duration) {
        source.loopEnd = Math.round(loops[name].buffer.duration * loops[name].hz) / loops[name].hz;
      }
      muffler.type = 'lowpass';
      muffler.frequency.value = OPEN;
      gain.gain.value = 0.0001;
      source.connect(muffler);
      muffler.connect(gain);
      gain.connect(dest);
      /* recordings of unequal loudness are brought together, short of clipping */
      var trim = fact.rms ? Math.max(0.6, Math.min(1.6, mean / fact.rms)) : 1;
      if (fact.peak) trim = Math.min(trim, 0.98 / fact.peak);
      layers[name] = { source: source, muffler: muffler, gain: gain, hz: loops[name].hz, trim: trim };
      source.start(when, fact.offset);
      sources.push(source);
      nodes.push(gain, muffler, source);
    });

    function share(group, hz) {
      var have = group.filter(function (n) { return layers[n]; });
      var w = weights(hz, have.map(function (n) { return layers[n].hz; })), out = {};
      have.forEach(function (n, i) { out[n] = w[i]; });
      return out;
    }

    function set(hz, load, level, t) {
      var pull = share(PULL, hz), coast = share(COAST, hz), raw = {}, power = 0;
      names.forEach(function (n) { raw[n] = load * (pull[n] || 0) + (1 - load) * (coast[n] || 0); });
      names.forEach(function (a) {
        names.forEach(function (b) { power += raw[a] * raw[b] * likeness[a][b]; });
      });
      /* as loud between two recordings, or at half throttle, as on one */
      var even = power > 0 ? level / Math.sqrt(power) : 0;
      names.forEach(function (name) {
        var layer = layers[name];
        /* no tighter: a loop held back while silent would fall out of step */
        var rate = Math.max(0.1, Math.min(8, hz / layer.hz));
        /* at once the first time: a glide from 1 would put them out of step */
        if (!started && layer.source.playbackRate.setValueAtTime) {
          layer.source.playbackRate.setValueAtTime(rate, when);
        } else layer.source.playbackRate.setTargetAtTime(rate, t, 0.04);
        /* a shut throttle takes the edge off */
        var shut = raw[name] ? (1 - load) * (coast[name] || 0) / raw[name] : coast[name] === undefined ? 0 : 1 - load;
        layer.muffler.frequency.setTargetAtTime(OPEN * Math.pow(SHUT / OPEN, shut), t, 0.05);
        layer.gain.gain.setTargetAtTime(Math.max(raw[name] * even * layer.trim, 0.0001), t, 0.05);
        layer.level = raw[name] * even * layer.trim;
      });
      started = true;
      now.pull = pull;
      now.coast = coast;
      now.load = load;
      now.level = level;
    }

    return { set: set, sources: sources, nodes: nodes, layers: layers, weights: now };
  }

  return { load: load, buffers: buffers, player: player, weights: weights, firing: firing };
})();
