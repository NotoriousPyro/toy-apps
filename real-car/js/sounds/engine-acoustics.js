/* Real Car — js/sounds/engine-acoustics.js: hosts the live engine
 * (engine-cycle.js) in the Web Audio graph: on the audio thread where the
 * page may have a worklet, else in blocks from engine-buffer.js.
 *
 * RC.engineAcoustics = { load(ac), create(ac, dest) }
 * load    asks for the worklet's modules, once a context
 * create  a voice on dest, silent until the first update:
 *         update(spec, controls)  both as engine-cycle.js takes them
 *         buses    { outlet, intake, block } gains, to be placed or filtered
 *         nodes    its nodes, for the caller to disconnect
 *         stop(when)
 *         kind()   'worklet', 'buffer', or null while loading */
window.RC = window.RC || {};
RC.engineAcoustics = (function () {
  'use strict';

  var FILES = ['js/sounds/engine-geometry.js', 'js/sounds/engine-pipes.js',
    'js/sounds/engine-resonance.js', 'js/sounds/engine-boost.js',
    'js/sounds/engine-gears.js', 'js/sounds/engine-cycle.js', 'js/sounds/engine-worklet.js'];
  var BUSES = ['outlet', 'intake', 'block'];
  var LEVEL = { outlet: 4.8, intake: 2.7, block: 1.5 };
  var asked = null;                 /* { ac, state: null | 'worklet' | 'buffer' } */

  function load(ac) {
    if (asked && asked.ac === ac) return asked;
    var now = asked = { ac: ac, state: null };
    if (!ac.audioWorklet || !window.AudioWorkletNode) {
      now.state = 'buffer';
      return now;
    }
    /* one after the other: each needs the one before it */
    FILES.reduce(function (before, file) {
      return before.then(function () { return ac.audioWorklet.addModule(file); });
    }, Promise.resolve())
      .then(function () { now.state = 'worklet'; },
        function (error) {
          console.warn('engine sound: no worklet, rendering on the page', error);
          now.state = 'buffer';
        });
    return now;
  }

  function worklet(ac, first) {
    var node = new window.AudioWorkletNode(ac, 'rc-engine', { numberOfInputs: 0,
      numberOfOutputs: 3, outputChannelCount: [1, 1, 1], processorOptions: first });
    return {
      output: node,
      post: function (msg) { node.port.postMessage(msg); },
      /* the caller has faded it by then */
      stop: function (when) {
        window.setTimeout(function () { node.port.postMessage({ stop: true }); },
          Math.max(0, when - ac.currentTime) * 1000);
      }
    };
  }

  function create(ac, dest) {
    var loading = load(ac), host = null, motor = null, buses = {}, nodes = [];
    BUSES.forEach(function (name) {
      var gain = buses[name] = ac.createGain();
      gain.gain.value = LEVEL[name];
      gain.connect(dest);
      nodes.push(gain);
    });

    function update(spec, controls) {
      var msg = { controls: controls };
      if (spec !== motor) msg.spec = motor = spec;
      if (host) return host.post(msg);
      if (!loading.state) { motor = null; return; }
      host = loading.state === 'worklet' ? worklet(ac, msg) : RC.engineBuffer.create(ac, msg);
      BUSES.forEach(function (name, i) { host.output.connect(buses[name], i); });
      nodes.push(host.output);
    }

    return { update: update, buses: buses, nodes: nodes,
      stop: function (when) { if (host) host.stop(when); },
      kind: function () { return host ? loading.state : null; } };
  }

  return { load: load, create: create };
})();
