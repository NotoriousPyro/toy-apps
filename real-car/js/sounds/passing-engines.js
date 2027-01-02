/* Real Car — the engines of nearby road vehicles and friends' cars.
 *
 * RC.passingEngines = { start(), update(), stop(), info() }
 *
 * Three nearest running vehicles share the synth's context and master. Each
 * has one engine-acoustics host, on either playback path, with reduced
 * secondary pipe and resonance detail. Distance, stereo position and bounded
 * Doppler are eased on the audio clock. A voice already playing keeps a small
 * distance advantage, and a retired voice fades before its nodes are released.
 * The locally driven car, the car a passenger rides, and a local car left
 * idling on foot are excluded: their existing voice is the only one heard.
 * Parked trips, engine-off vehicles, wrecks and distant traffic stay silent.
 */
window.RC = window.RC || {};
RC.passingEngines = (function () {
  'use strict';

  var CAP = 3, NEAR = 5, FAR = 60, MARGIN = 4;
  var EVERY = 0.08, FADE = 0.25, DIRECT_FADE = 0.25, POOL = 0.8;
  var voices = [], retired = [], byMesh = new WeakMap(), ids = new WeakMap();
  var localStates = new WeakMap(), simpleSpecs = new WeakMap();
  var directPrevious = [], directExit = new WeakMap();
  var seq = 0, context = null, lastPass = -Infinity, timer = null;

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }
  function appState() {
    try { return RC.app && RC.app.getState ? RC.app.getState() : null; } catch (e) { return null; }
  }
  function muted() { return !!(RC.audio && RC.audio.isMuted && RC.audio.isMuted()); }
  function output() {
    var s = RC.synth;
    if (!s || typeof s.outputNode !== 'function') return null;
    var master = s.outputNode();
    return master && master.context ? { ac: master.context, master: master } : null;
  }
  function running() {
    return !RC.synth || !RC.synth.contextState || RC.synth.contextState() === 'running';
  }

  /* The camera is the listener. Its own right vector keeps pan correct while
     looking around; the player/car frame is a fallback before cameras exist. */
  function listener() {
    var camera = RC.camera && RC.camera.camera;
    if (camera && camera.position) {
      if (camera.updateWorldMatrix) camera.updateWorldMatrix(true, false);
      var e = camera.matrixWorld && camera.matrixWorld.elements;
      return { x: camera.position.x, z: camera.position.z,
        rx: e ? e[0] : 1, rz: e ? e[2] : 0 };
    }
    var ps = RC.player && RC.player.state;
    if (ps && ps.mode === 'foot' && ps.pos) {
      var heading = ps.heading || 0;
      return { x: ps.pos.x, z: ps.pos.z, rx: Math.cos(heading), rz: -Math.sin(heading) };
    }
    var ridden = RC.lanVehicles && RC.lanVehicles.ridden && RC.lanVehicles.ridden();
    var st = ridden ? ridden.mesh.position : RC.car && RC.car.state && RC.car.state.pos;
    if (!st) return null;
    var h = ridden ? ridden.mesh.rotation.y : RC.car && RC.car.state && RC.car.state.heading || 0;
    return { x: st.x, z: st.z, rx: Math.cos(h), rz: -Math.sin(h) };
  }

  function heardMeshes() {
    var list = [], ps = RC.player && RC.player.state;
    var ridden = RC.lanVehicles && RC.lanVehicles.ridden && RC.lanVehicles.ridden();
    if (RC.car && RC.car.mesh) list.push(RC.car.mesh);
    if (ps && ps.car && ps.car.mesh) list.push(ps.car.mesh);
    /* A passenger's existing voice owns the car only when its decoder has
       a running engine. Without that data the pool is his fallback. */
    if (ridden && ridden.mesh && RC.lanTuning && RC.lanTuning.read) {
      var state = RC.lanTuning.read(ridden);
      if (state && state.rpm > 0) list.push(ridden.mesh);
    }
    return list;
  }
  function ownership(heard, t) {
    directPrevious.forEach(function (mesh) {
      if (heard.indexOf(mesh) < 0) directExit.set(mesh, t + DIRECT_FADE);
    });
    heard.forEach(function (mesh) { directExit.delete(mesh); });
    directPrevious = heard.slice();
  }
  function directStarting(mesh, t) { return (directExit.get(mesh) || 0) > t; }
  function excluded(mesh, heard) { return heard.indexOf(mesh) >= 0; }
  function netKey(mesh, car) {
    var net = car && car.row && car.row[7] || mesh.userData && mesh.userData.net || 0;
    return net ? 'net:' + net : null;
  }
  function add(list, item, net) {
    item.net = net;
    /* A guest can briefly have the traffic original and its LAN copy. The
       later LAN candidate replaces the original and brings real telemetry. */
    if (net) {
      for (var i = 0; i < list.length; i++) {
        if (list[i].net === net) { list[i] = item; return; }
      }
    }
    list.push(item);
  }

  function id(mesh) {
    var value = ids.get(mesh);
    if (value === undefined) { value = ++seq; ids.set(mesh, value); }
    return value;
  }

  /* Traffic has no gearbox telemetry. This is only an acoustic mapping of
     its existing speed and acceleration, not another vehicle physics loop. */
  function localControl(mesh, speed, t) {
    speed = Math.abs(speed || 0);
    var targetRpm = 800 + Math.min(speed / 32, 1) * 2400;
    var previous = localStates.get(mesh);
    if (!previous) {
      previous = { t: t, speed: speed, rpm: targetRpm,
        load: speed < 0.2 ? 0.04 : 0.08 + Math.min(speed / 40, 1) * 0.35 };
      localStates.set(mesh, previous);
    }
    var dt = clamp(t - previous.t, 0.001, 0.5);
    var acceleration = (speed - previous.speed) / dt;
    var targetLoad = speed < 0.2 ? 0.04 : clamp(0.08 + Math.max(0, acceleration) * 0.16 +
      Math.min(speed / 40, 1) * 0.35, 0, 1);
    previous.rpm += clamp(targetRpm - previous.rpm, -3000 * dt, 3000 * dt);
    previous.load += (targetLoad - previous.load) * (1 - Math.exp(-dt / 0.15));
    previous.t = t;
    previous.speed = speed;
    return { rpm: previous.rpm, load: previous.load,
      cut: speed > 1 ? clamp(-acceleration / 8, 0, 0.8) : 0,
      gear: 1 + Math.min(5, Math.floor(speed / 8)), boost: 0, rotor: 0,
      speed: speed, line: null, state: null };
  }

  function lanControl(mesh, state, car, t) {
    if (!state) return localControl(mesh, car && car.speed, t);
    var engine = state.engine || {};
    return { rpm: state.rpm || 800, load: state.throttle || 0,
      cut: Math.abs(state.speed || 0) > 1 && !state.throttle ? 0.35 : 0,
      gear: state.gear || 1, boost: engine.boost || 0, rotor: engine.rotor || 0,
      speed: Math.abs(state.speed || 0), line: state.driveline, state: state };
  }

  function candidate(mesh, x, z, control, at) {
    var dx = x - at.x, dz = z - at.z, d = Math.hypot(dx, dz);
    if (d >= FAR) return null;
    return { mesh: mesh, x: x, z: z, d: d, relX: dx * at.rx + dz * at.rz,
      rpm: control.rpm, load: control.load, cut: control.cut, gear: control.gear,
      boost: control.boost, rotor: control.rotor, speed: control.speed, line: control.line,
      state: control.state, rank: d };
  }

  function collect(t) {
    var at = listener(), heard = heardMeshes(), list = [];
    if (!at || !RC.engineFamilies || !RC.engineAcoustics) return list;
    var traffic = RC.traffic && RC.traffic.vehicles || [];
    for (var i = 0; i < traffic.length; i++) {
      var v = traffic[i], mesh = v && v.mesh, data = mesh && mesh.userData || {};
      if (!mesh || v.dead || v.wreck || v.burning || excluded(mesh, heard) || directStarting(mesh, t) ||
          v.rpm === 0 || v.engineRunning === false || v.engineOff || data.engineOff ||
          v.trip && v.trip.phase === 'park') continue;
      var x = v.x !== undefined ? v.x : mesh.position.x;
      var z = v.z !== undefined ? v.z : mesh.position.z;
      if (Math.hypot(x - at.x, z - at.z) >= FAR) continue;
      var control = localControl(mesh, v.speed, t);
      var item = candidate(mesh, x, z, control, at);
      if (item) add(list, item, netKey(mesh));
    }
    if (RC.lanVehicles && RC.lanVehicles.engines) {
      RC.lanVehicles.engines(function (mesh, state, car) {
        if (!mesh || state && !(state.rpm > 0) || excluded(mesh, heard) || directStarting(mesh, t) ||
            mesh.userData && mesh.userData.engineOff) return;
        var x = mesh.position.x, z = mesh.position.z;
        if (Math.hypot(x - at.x, z - at.z) >= FAR) return;
        var item = candidate(mesh, x, z, lanControl(mesh, state, car, t), at);
        if (item) add(list, item, netKey(mesh, car));
      });
    }
    return list;
  }

  function select(t) {
    var list = collect(t);
    list.forEach(function (item) {
      for (var i = 0; i < voices.length; i++) {
        if (voices[i].mesh === item.mesh) { item.rank -= MARGIN; break; }
      }
    });
    list.sort(function (a, b) { return a.rank - b.rank || a.d - b.d; });
    return list.slice(0, CAP);
  }

  function simpleSpec(motor) {
    var spec = simpleSpecs.get(motor);
    if (!spec) {
      spec = Object.assign({}, motor, { simple: true });
      simpleSpecs.set(motor, spec);
    }
    return spec;
  }

  function engineFor(item) {
    var name = RC.engineFamilies.of(item.mesh);
    var family = RC.engineFamilies.FAMILIES[name] || RC.engineFamilies.FAMILIES.everyday;
    var parts = item.state && item.state.engine && item.state.engine.parts || {};
    var motor = RC.engineParts && RC.engineParts.of ? RC.engineParts.of(family.motor, parts) : family.motor;
    return { name: name, family: family, spec: simpleSpec(motor) };
  }

  function create(item, t, ac, master) {
    var out = ac.createGain(), low = ac.createBiquadFilter();
    out.gain.value = 0.0001;
    low.type = 'lowpass';
    low.frequency.value = 18000;
    low.Q.value = -3;
    low.connect(out);
    var pan = ac.createStereoPanner ? ac.createStereoPanner() : null;
    if (pan) { out.connect(pan); pan.connect(master); } else out.connect(master);
    var engine = RC.engineAcoustics.create(ac, low);
    var view = RC.enginePerspective && RC.enginePerspective.create ?
      RC.enginePerspective.create(ac, engine.buses, low) : null;
    var nodes = [out, low];
    if (pan) nodes.push(pan);
    if (view) nodes.push.apply(nodes, view.nodes);
    return { id: id(item.mesh), mesh: item.mesh, net: item.net, ac: ac, out: out, low: low, pan: pan,
      engine: engine, view: view, nodes: nodes, t: t, lastRange: item.d,
      rpm: item.rpm, load: item.load, doppler: 1, d: item.d, relX: item.relX,
      gain: 0, family: '', retiring: false, released: false };
  }

  function updateVoice(voice, item, t, count) {
    var dt = clamp(t - voice.t, 0.001, 0.5);
    var rangeRate = (item.d - voice.lastRange) / dt;
    var doppler = clamp(1 - rangeRate / 343, 0.92, 1.08);
    voice.doppler += (doppler - voice.doppler) * (1 - Math.exp(-dt / 0.08));
    voice.rpm += (item.rpm * voice.doppler - voice.rpm) * (1 - Math.exp(-dt / 0.04));
    voice.load += (item.load - voice.load) * (1 - Math.exp(-dt / 0.09));
    voice.t = t;
    voice.lastRange = item.d;
    voice.d = item.d;
    voice.relX = item.relX;

    var engine = engineFor(item);
    voice.family = engine.name;
    var controls = { rpm: voice.rpm, load: voice.load, cut: item.cut || 0,
      boost: item.boost || 0, rotor: item.rotor || 0 };
    if (RC.engineGears) Object.assign(controls, RC.engineGears.shafts(item.line, item.speed));
    voice.engine.update(engine.spec, controls);
    var r = clamp((voice.rpm - 800) / 5200, 0, 1);
    var attention = Math.pow(clamp(1 - (item.d - NEAR) / (FAR - NEAR), 0, 1), 2);
    var gain = Math.max(0.0001, (0.025 + 0.055 * r + 0.02 * voice.load) * attention *
      engine.family.level * POOL / Math.sqrt(Math.max(1, count)));
    voice.gain = gain;
    voice.out.gain.setTargetAtTime(gain, t, 0.08);
    voice.low.frequency.setTargetAtTime(1200 + 10800 * attention, t, 0.1);
    if (voice.pan) voice.pan.pan.setTargetAtTime(clamp(item.relX / 25, -0.85, 0.85), t, 0.05);
    var camera = RC.camera && RC.camera.camera;
    if (voice.view && camera) voice.view.update(RC.enginePerspective.from(camera, item.mesh), t);
  }

  function silence(voice) {
    var t = voice.ac.currentTime;
    voice.out.gain.cancelScheduledValues(t);
    voice.out.gain.setValueAtTime(0.0001, t);
    voice.engine.stop(t);
  }

  function release(voice, quiet) {
    if (voice.released) return;
    if (quiet) silence(voice);
    voice.released = true;
    voice.nodes.concat(voice.engine.nodes).forEach(function (node) {
      try { node.disconnect(); } catch (e) {}
    });
    var at = retired.indexOf(voice);
    if (at >= 0) retired.splice(at, 1);
    if (byMesh.get(voice.mesh) === voice) byMesh.delete(voice.mesh);
  }

  function retire(voice, fast, now) {
    if (voice.retiring || voice.released) return;
    voice.retiring = true;
    var t = voice.ac.currentTime, fade = now ? 0 : fast ? 0.05 : FADE;
    if (now) silence(voice);
    else {
      voice.out.gain.cancelScheduledValues(t);
      voice.out.gain.setValueAtTime(Math.max(voice.out.gain.value, 0.0001), t);
      voice.out.gain.exponentialRampToValueAtTime(0.0001, t + fade);
      voice.engine.stop(t + fade + 0.05);
    }
    var at = voices.indexOf(voice);
    if (at >= 0) voices.splice(at, 1);
    retired.push(voice);
    if (window.setTimeout) window.setTimeout(function () { release(voice); },
      now ? 50 : (fade + 0.12) * 1000);
    else release(voice);
  }

  function stop() {
    for (var i = voices.length - 1; i >= 0; i--) retire(voices[i], true);
    directPrevious = [];
    directExit = new WeakMap();
    context = null;
    lastPass = -Infinity;
  }

  function replaceNet(item) {
    if (!item.net) return;
    var i;
    for (i = voices.length - 1; i >= 0; i--) {
      if (voices[i].net === item.net && voices[i].mesh !== item.mesh) retire(voices[i], false, true);
    }
    for (i = retired.length - 1; i >= 0; i--) {
      if (retired[i].net === item.net && retired[i].mesh !== item.mesh) release(retired[i], true);
    }
  }

  function update() {
    var out = output();
    if (appState() !== 'play' || !out || !running() || muted()) { stop(); return info(); }
    var ac = out.ac, t = ac.currentTime;
    if (context !== ac) { stop(); context = ac; }
    /* Ownership is checked before the throttle: the direct voice is built
       after this pass, even inside the 80 ms control interval. */
    var heard = heardMeshes();
    ownership(heard, t);
    for (var i = retired.length - 1; i >= 0; i--) {
      if (excluded(retired[i].mesh, heard)) release(retired[i], true);
    }
    for (i = voices.length - 1; i >= 0; i--) {
      if (excluded(voices[i].mesh, heard)) retire(voices[i], false, true);
    }
    if (t >= lastPass && t - lastPass < EVERY) return info();
    lastPass = t;
    var selected = select(t);
    for (i = voices.length - 1; i >= 0; i--) {
      var keep = selected.some(function (item) { return item.mesh === voices[i].mesh; });
      if (!keep) retire(voices[i], false);
    }
    /* Retiring voices still sound. They occupy a slot until released, so a
       busy swap can never connect six engines against a cap of three. */
    selected.forEach(function (item) {
      replaceNet(item);
      var voice = byMesh.get(item.mesh);
      if (voice && voice.retiring) {
        /* Re-entry needs not wait for the old fade: silence and disconnect
           the old host before its replacement starts. */
        release(voice, true);
        voice = null;
      }
      if (voice) { updateVoice(voice, item, t, selected.length); return; }
      var room = CAP - voices.length - retired.length;
      if (room <= 0) return;
      voice = create(item, t, ac, out.master);
      byMesh.set(item.mesh, voice);
      voices.push(voice);
      updateVoice(voice, item, t, selected.length);
    });
    return info();
  }

  function start() {
    if (!timer && window.setInterval) timer = window.setInterval(update, 100);
    update();
  }

  function info() {
    return { cap: CAP, near: NEAR, far: FAR, count: voices.length, retiring: retired.length,
      connected: voices.length + retired.length,
      voices: voices.map(function (voice) {
        return { id: voice.id, name: voice.mesh.name, net: voice.net, family: voice.family,
          kind: voice.engine.kind(), d: voice.d, relX: voice.relX, rpm: voice.rpm,
          load: voice.load, doppler: voice.doppler, pan: voice.pan ? voice.pan.pan.value : 0,
          gain: voice.gain };
      }) };
  }

  return { start: start, update: update, stop: stop, info: info };
})();
