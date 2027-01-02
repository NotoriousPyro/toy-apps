/* Real Car — audio: the RC.audio interface, backed by the
 * synthesized WebAudio module RC.synth (js/sounds/synth.js). The engine is
 * worked out as it runs (js/sounds/engine-cycle.js).
 *
 * Interface (kept from the skeleton): RC.audio = { init(), engine(rpm),
 * siren(type), crash(), click(), arrest(name), updateSkid(state), horn(down),
 * setMuted(bool), isMuted(), engineInfo(), sirenInfo(), skidInfo() }.
 *
 * init() binds a one-time autoplay unlock: on the first pointer/key
 * gesture the AudioContext is created here and handed to RC.synth via
 * attach(), resumed, and the engine voice starts. synth's own
 * unlockOnGesture helper stays retired (see the note at the bottom of
 * this file): its permanent window listener played a UI click on every
 * auto-repeat keydown whose target was a button, so holding a steering
 * key after using a HUD button clicked constantly. Calling init() again
 * after the unlock (later button taps) starts anything pending
 * immediately. Before the first gesture every function is a silent
 * no-op.
 *
 * engine(rpm): the engine and road audio. app.js calls
 * it every frame while driving; each call reads the car state — rpm
 * (clamped 800..6500), speed, gear, pedal, through js/sounds/engine-state.js
 * — and drives ONE continuous
 * voice built on the synth foundation (context and master come from
 * RC.synth.outputNode()): the live engine (js/sounds/engine-acoustics.js),
 * given the revs, load, overrun, fitted parts and the car's motor
 * (js/sounds/engine-families.js), weighed and filtered by where the camera is
 * (js/sounds/engine-perspective.js), through a 30 Hz high-pass, then tire
 * (low-pass 250 Hz, gain 0.018*v) and wind (high-pass 700 Hz, gain
 * 0.035*v*v) layers from one reused 2 s noise buffer — silent fallbacks
 * once the recorded road layers (js/sounds/road-audio.js, assets/audio/road)
 * have decoded — with
 * v = clamp(speedKmh/140, 0, 1) and
 * r = clamp((rpm-800)/5200, 0, 1); engine gain = 0.035 + 0.085*r +
 * 0.025*load (overrun down to *0.80, braking *0.85). Gain smoothing 0.05 s,
 * tire/wind smoothing 0.10/0.15 s; sources are never recreated
 * per frame. The revs are the gearbox's own; at idle they carry a slow
 * 4 Hz +/-15 rpm modulation. At standstill there is no wind layer. Gear changes (physics
 * supplies the shift points) apply audio envelopes on a trim
 * gain and, once the road sounds have decoded, a short recorded
 * mechanical clunk (more insulated in the cockpit): upshift torque cut
 * to 70%, downshift rev-match blip +10%, kickdown (full throttle
 * below 2200 rpm) +15%, each as long as the box takes for a change — frequency always follows the
 * physical rpm, never swept artificially, and the trim never drops
 * below 0.70 so there is no silent gap. rpm <= 0 fades the engine out
 * over 0.20 s (menu / round end / pause); driving again fades in over
 * 0.25 s. A 200 ms watch on RC.app.getState() stops the voice whenever
 * the game is paused — including synthetic setState pauses that bypass
 * the hud button — so the per-frame engine calls after unpause always
 * rebuild it and the level recovers. On foot the voice fades with the
 * player's distance from the car — full level beside it, silent beyond
 * 45 m, the attenuation shape — so a car left idling stays
 * audible nearby and fades as he walks away; driving is unchanged.
 * siren(type): the siren manager beneath the kept
 * wrapper name. The wrapper keeps its call shapes for current callers
 * (a type string, or no argument); every call runs an immediate manager
 * pass, and a 10 Hz watch keeps positions fresh. The manager discovers
 * active siren vehicles from the merged modules as they exist: police
 * cruisers in RC.traffic.vehicles while RC.police.state.wanted > 0 (an
 * active pursuit), and ambulance/firetruck vehicles whose
 * mesh.userData.sirenActive is set (the dispatch module's active
 * emergency run; RC.emergency.active() reports how many). Each active
 * vehicle gets one RC.synth.siren(type, id) handle — the synth owns the
 * patterns (police wail 700-1400 Hz over a 4.8 s cycle,
 * ambulance two-tone 950/650 Hz over 1.0 s, fire wail 330-855 Hz over
 * 7.1 s with an occasional junction horn), the absolute audio-clock scheduling, the
 * fixed phase offset derived from the vehicle id, the 0.08 s fade-in
 * and 0.25 s fade-out, the distance attenuation (full level at 5 m,
 * silent at 150 m), the 8000->1200 Hz distance low-pass and the pan
 * clamp(relX/30,-1,1)*0.8 — and the manager feeds each handle the
 * vehicle's distance and its relative X to the right of the listener
 * (the player's own pos/heading on foot, the car's while driving)
 * about 10 times per second. The
 * cap of four simultaneous sirens is applied here, preferring an
 * active pursuit and a responding ambulance, then the nearest vehicles; excess voices
 * and voices beyond 150 m fade out through handle.stop(). All voices
 * stop when the game leaves the play state (pause, busted, menu),
 * matching the engine. sirenInfo() returns a per-voice snapshot
 * (type, id, distance, relX, frequency, waveform, gains, pan, filters)
 * for probes. crash(intensity?) and click() forward to the synth
 * unchanged; setMuted ramps the synth master and the flag is remembered
 * so a context created later starts muted.
 *
 * exhaustPop(mesh, intensity, rpm): one ignition pulse at a tailpipe,
 * called by js/models/exhaust-flames.js at each pulse onset, for the driven
 * car and for a friend's car on a LAN (there without rpm). The voices are
 * shaped by js/sounds/exhaust-pop.js (a broadband crack, a low-mid pipe
 * resonance that follows the revs when they are known, and a short tail);
 * this wrapper localises the pop at the tailpipe — the outlets
 * js/models/exhaust-tips.js marks, attenuated with the listener's distance
 * (full within 3 m, silent at 40 m, the crackle shape), panned to its side
 * (clamp(relX/30,-1,1)*0.8, the siren pan) through one StereoPanner per pop
 * that is released when the pop ends — and muffles it by where the listener
 * is: inside a car the cabin filter of js/sounds/engine-perspective.js
 * applies (in chase the camera is outside and the pop stays bright). Voices
 * are bounded (two dozen live one-shots, the oldest stopped first), stop
 * with every other sound when the game leaves play or is muted, and nothing
 * is scheduled outside the play state, so no stale pop sounds on joining,
 * switching cars or resuming. Silent no-op before the unlock.
 *
 * Section 3 (crash, skid, horn, click): the synth voices carry the
 * numbers (crash intensity mapping, skid gain vs slip, horn
 * envelope, click sweep) — verified by node-level probes on a scratch
 * page, since a headless VM cannot audition by ear. updateSkid(state)
 * drives ONE synth skid handle per the formula: band-pass
 * 900 + 900*clamp(speedKmh/120, 0, 1) Hz Q 0.9, gain 0.11 *
 * clamp((speedKmh-12)/70, 0, 1) * clamp((slip-0.20)/0.80, 0, 1) capped
 * at 0.11, triggered above 12 km/h with slip above 0.25 or the
 * handbrake. engine() runs the skid pass on every call (app.js calls
 * it each frame while driving) and reads RC.car.state. At launch the
 * driven wheels can spin even at rest, so their excess speed drives
 * the gain above the synth threshold. updateSkid({ speedKmh, slip,
 * wheelSlip, handbrake }) takes the
 * values explicitly for callers and probes. horn(down) forwards to the
 * synth's horn (392/494 Hz triangles, low-pass 2200 Hz, gain
 * 0.12, attack 0.010 s, release 0.080 s, minimum 0.12 s, maximum 1.5 s
 * per press); the merged input map has no horn control yet, so nothing
 * calls it in game — a seam left for input code.
 *
 * Button clicks follow one rule: one click per button
 * activation, every button except Fire, sounded on PRESS (pointerdown)
 * — hold buttons activate on press and their click event only comes at
 * release, which made the sound late and dropped second-finger presses
 * on phones. The release click a press produces is consumed, so nothing
 * sounds on release; explicit RC.audio.click() calls in handlers are
 * deduplicated against the press, and a deferred post-dispatch check
 * supplies the clicks no handler made (including the intro's Skip
 * button, which stops propagation). Disabled controls, auto-repeat keys
 * and the Fire button (its feedback is the gun sound) never click. An
 * activation while the context is suspended — the first unlock or a
 * tab switch — plays its click once the resume resolves, per the
 * unlock rule; before the unlock everything stays silent.
 *
 * Diagnostic: skidInfo() returns the last skid pass values for probes.
 * engineInfo() returns a snapshot of the voice (engine host,
 * gains, trim, gear, app state) for probes, or null when silent.
 *
 * Classic script, self-registers on window.RC, touches WebAudio only
 * inside function bodies (through RC.synth).
 */
window.RC = window.RC || {};
RC.audio = (function () {
  'use strict';

  var bound = false;
  var lastRpm = 0;
  var heardCar = null;      /* the friend's car he rides in, or none */
  var muted = false;
  var warned = false;

  /* siren manager state */
  var PLAIN = { level: 1, motor: undefined };
  var SIREN_CAP = 4;          /* simultaneous sirens, the cap */
  var SIREN_MARGIN = 4;       /* m advantage for a voice already playing */
  var SIREN_FAR = 150;        /* m — the attenuation is silent here */
  /* On foot the car is heard from where the player stands: full
     level beside it, silent beyond ENGINE_FAR — the
     attenuation shape with the engine's own far line. */
  var ENGINE_NEAR = 5;        /* m — full level beside the car */
  var ENGINE_FAR = 45;        /* m — silent beyond here on foot */
  var sirenVoices = [];       /* { id, type, handle, d, relX } */
  var sirenSeq = 0;
  var sirenIds = (typeof WeakMap === 'function') ? new WeakMap() : null;
  var sirenTimer = null;
  var lastSirenCall = null;

  /* engine voice state */
  var voice = null;         /* node set of the running engine voice */
  var voiceCtx = null;
  var noiseBuf = null;      /* one reused 2 s white-noise buffer per context */
  var noiseCtx = null;
  var lastGear = 1;
  var pollTimer = null;
  var lastAppState = null;

  /* ambient city bed state (distant traffic hum) */
  var amb = null;             /* node set of the running ambient bed */
  var ambCtx = null;
  var ambTimer = null;        /* 250 ms ambient pass timer */
  var ambOn = false;          /* bed currently faded in */
  var ambStats = { state: null };

  /* section-3 state: one skid handle, and the click-mapping delegate */
  var skidHandle = null;
  var skidLast = { active: false, speedKmh: 0, slip: 0, handbrake: false };
  var currentEvent = null;    /* the click event being dispatched */
  var playedFor = null;       /* event whose click already sounded */
  var pendingClick = null;    /* activation waiting for a resume */
  var repeatFlag = false;     /* the last keydown was an auto-repeat */

  function synth() {
    var s = (window.RC && RC.synth) || null;
    if (!s && !warned && window.console) {
      console.error('RC.audio: RC.synth is not loaded');
      warned = true;
    }
    return s;
  }

  function contextReady(s) {
    return s && s.contextState && s.contextState() !== 'none';
  }

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  /* The live context behind the synth master gain (null before unlock). */
  function audioCtx() {
    var s = synth();
    if (!s || typeof s.outputNode !== 'function') return null;
    var m = s.outputNode();
    return m && m.context ? m.context : null;
  }

  function buildNoise(ac) {
    if (noiseBuf && noiseCtx === ac) return noiseBuf;
    var len = Math.floor(ac.sampleRate * 2);
    noiseBuf = ac.createBuffer(1, len, ac.sampleRate);
    var d = noiseBuf.getChannelData(0);
    for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    noiseCtx = ac;
    return noiseBuf;
  }

  /* One continuous engine voice for the car, connected to the
     synth master gain. Built once per start, never per frame. */
  function buildVoice(ac) {
    var master = RC.synth.outputNode();
    var buf = buildNoise(ac);
    var out = ac.createGain(); out.gain.value = 0.0001;
    var away = ac.createGain();                       /* the whole car, on foot */
    var trim = ac.createGain(); trim.gain.value = 1;   /* shift envelopes */
    var eg = ac.createGain(); eg.gain.value = 0.0001;
    var hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 30;
    hp.connect(eg); eg.connect(trim); trim.connect(away); away.connect(out); out.connect(master);
    var engine = RC.engineAcoustics.create(ac, hp);
    var view = RC.enginePerspective && RC.enginePerspective.create(ac, engine.buses, hp);
    var tire = ac.createBufferSource(); tire.buffer = buf; tire.loop = true;
    var tlp = ac.createBiquadFilter(); tlp.type = 'lowpass'; tlp.frequency.value = 250;
    var tg = ac.createGain(); tg.gain.value = 0.0001;
    tire.connect(tlp); tlp.connect(tg); tg.connect(away);
    var wind = ac.createBufferSource(); wind.buffer = buf; wind.loop = true;
    var whp = ac.createBiquadFilter(); whp.type = 'highpass'; whp.frequency.value = 700;
    var wg = ac.createGain(); wg.gain.value = 0.0001;
    wind.connect(whp); whp.connect(wg); wg.connect(away);
    var t = ac.currentTime;
    tire.start(t); wind.start(t);
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(1, t + 0.25);   /* fade in 0.25 s */
    voiceCtx = ac;
    return { out: out, away: away, view: view, trim: trim, eg: eg, hp: hp,
             engine: engine, road: null,
             tire: tire, tlp: tlp, tg: tg, wind: wind, whp: whp, wg: wg,
             sources: [tire, wind],
             nodes: [out, away, trim, eg, hp, tire, tlp, tg, wind, whp, wg]
               .concat(view ? view.nodes : []) };
  }

  function stopVoice() {
    if (!voice || !voiceCtx) { voice = null; voiceCtx = null; return; }
    var v = voice, ac = voiceCtx, t = ac.currentTime;
    voice = null;
    voiceCtx = null;
    v.out.gain.cancelScheduledValues(t);
    v.out.gain.setValueAtTime(Math.max(v.out.gain.value, 0.0001), t);
    v.out.gain.exponentialRampToValueAtTime(0.0001, t + 0.20);   /* fade out 0.20 s */
    v.engine.stop(t + 0.25);
    /* stop every live source; ones already stopped (or never started)
       throw and are left out, so the anchor below is a real live source */
    var live = [];
    v.sources.forEach(function (s) {
      try { s.stop(t + 0.25); live.push(s); } catch (e) {}
    });
    /* release the nodes once, when a real source has actually ended —
       after the bank conversion there is no v.o1 any more. The noise
       source always exists, but a voice built without any source still
       releases after the fade, and a repeated stop is safe. */
    var released = false;
    function release() {
      if (released) return;
      released = true;
      v.nodes.concat(v.engine.nodes).forEach(function (n) { try { n.disconnect(); } catch (e) {} });
    }
    var anchor = live.length ? live[live.length - 1] : null;
    if (anchor) anchor.onended = release;
    else if (typeof setTimeout === 'function') setTimeout(release, 300);
    else release();
  }

  function ensureVoice() {
    var ac = audioCtx();
    if (!ac) return null;
    if (!voice || voiceCtx !== ac) {
      if (voice) stopVoice();
      voice = buildVoice(ac);
      lastGear = null;
    }
    return voice;
  }

  /* Shift audio envelopes only — the physics gearbox owns the gears. */
  function shiftEnvelope(v, t, up, kick, shiftTime) {
    var g = v.trim.gain;
    var peak = up ? 0.70 : (kick ? 1.15 : 1.10);
    var hold = (shiftTime || 0.25) / 2, restore = hold;     /* as long as the box takes */
    g.cancelScheduledValues(t);
    g.setValueAtTime(Math.max(g.value, 0.0001), t);
    g.linearRampToValueAtTime(peak, t + 0.02);                 /* click-free */
    g.setValueAtTime(peak, t + 0.02 + hold);
    g.linearRampToValueAtTime(1, t + 0.02 + hold + restore);
  }

  /* Distance fade for the engine and road voice while the player is on foot:
     the attenuation shape (full at 5 m, squared falloff) with the
     engine's own far line. Driving, or no readable player state, keeps
     the full level — nothing changes there. */
  function engineFade() {
    var ps = null;
    try { ps = RC.player && RC.player.state; } catch (e) {}
    if (!ps || ps.mode !== 'foot' || !ps.pos) return 1;
    var cp = (RC.car && RC.car.state && RC.car.state.pos) || null;
    if (!cp) return 1;
    var dx = ps.pos.x - cp.x, dz = ps.pos.z - cp.z;
    var d = Math.sqrt(dx * dx + dz * dz);
    return Math.pow(clamp(1 - (d - ENGINE_NEAR) / (ENGINE_FAR - ENGINE_NEAR), 0, 1), 2);
  }

  /* The model of the car being heard: the friend's he rides in, else his
     own, and on foot the one he left. */
  function heardMesh(ridden) {
    var ps = RC.player && RC.player.state;
    return ridden ? ridden.mesh : ps && ps.car && ps.car.mesh || RC.car && RC.car.mesh;
  }

  /* The engine of the car being heard; on foot it stays that of the car he
     left. */
  function engineFamily(v, rode) {
    var families = RC.engineFamilies;
    if (!families) return PLAIN;
    var ps = RC.player && RC.player.state, ridden = rode && RC.lanVehicles.ridden();
    var mesh = heardMesh(ridden);
    if (!v.family || ridden || !ps || ps.mode === 'driving') {
      var parts = rode && rode.engine ? rode.engine.parts : RC.tuningEngine && RC.tuningEngine.state.parts;
      v.family = families.of(mesh, parts);
    }
    return families.FAMILIES[v.family];
  }

  /* Another car is heard from now on: nothing of the last one carries over,
     not its voice, its gear, its revs nor the pressure it held. */
  function changeCar(ridden) {
    heardCar = ridden;
    stopVoice();
    RC.engineState.reset();
    if (RC.tuningAudio) RC.tuningAudio.turbo(null, { driving: false });
  }

  /* Per-frame mapping from the car state onto the voice. */
  function updateVoice(rpmArg) {
    /* a passenger on a LAN hears the car he sits in, never his own: one
       that nobody drives is silent */
    var ridden = RC.lanVehicles && RC.lanVehicles.ridden() || null;
    var rode = ridden && RC.lanTuning ? RC.lanTuning.heard(ridden) : null;
    if (ridden !== heardCar) changeCar(ridden);
    if (ridden && (!rode || !(rode.rpm > 0))) { stopVoice(); return; }
    var v = ensureVoice();
    if (!v) return;
    var ac = voiceCtx, t = ac.currentTime;
    var st = rode || (RC.car && RC.car.state) || {};
    if (rode) rpmArg = rode.rpm;
    var speed = Math.abs(st.speed || 0);                 /* m/s */
    var speedKmh = speed * 3.6;
    var brake = 0;
    try { brake = (!rode && RC.core && RC.core.input && RC.core.input.state().brake) ? 1 : 0; } catch (e) {}
    /* the pedal the gearbox has, friends' cars by their own word; the brake
       key drives the car backwards */
    var drivetrain = !rode && RC.tuningEngine && RC.tuningEngine.state;
    var pedal = drivetrain ? drivetrain.load : st.throttle ? 1 : 0;
    if (brake && (st.speed || 0) < -0.2) { pedal = 1; brake = 0; }
    var line = st.driveline;
    var engine = RC.engineState.read({ t: t, pedal: pedal, gear: st.gear, speed: speed,
      shiftTime: line && line.shiftTime,
      rpm: rpmArg === undefined ? st.rpm : rpmArg });
    var rpm = engine.rpm, load = engine.load;
    var r = clamp((rpm - 800) / 5200, 0, 1);
    var gain = 0.035 + 0.085 * r + 0.025 * load;
    gain *= 1 - 0.2 * engine.overrun;                     /* closed-throttle overrun */
    if (brake) gain *= 0.85;                              /* braking load cue */
    var family = engineFamily(v, rode);
    var parts = (rode ? rode.engine && rode.engine.parts : drivetrain && drivetrain.parts) || {};
    var ps = RC.player && RC.player.state;
    var driving = !!rode || !ps || ps.mode === 'driving';
    /* the turbo as it turns (js/tuning-audio.js) */
    var turbo = RC.tuningAudio && RC.tuningAudio.turbo(rode ? rode.engine : drivetrain,
      { t: t, rpm: rpm, load: load, driving: driving });
    v.engine.update(RC.engineParts.of(family.motor, parts),
      Object.assign({ rpm: rpm, load: load, cut: engine.overrun }, turbo,
        RC.engineGears.shafts(line, speed)));
    var fade = rode ? 1 : engineFade();
    v.eg.gain.setTargetAtTime(Math.max(gain * family.level, 0.0001), t, 0.05);
    v.away.gain.setTargetAtTime(fade, t, 0.05);
    var camera = RC.camera && RC.camera.camera, mesh = heardMesh(ridden);
    var heard = v.view && camera && mesh ? RC.enginePerspective.from(camera, mesh) : null;
    if (heard) v.view.update(heard, t);
    var vv = clamp(speedKmh / 140, 0, 1);
    if (!v.road && RC.roadAudio) {
      var rloops = RC.roadAudio.buffers(ac);
      if (rloops) {
        v.road = RC.roadAudio.create(ac, rloops, v.away);
        v.sources.push.apply(v.sources, v.road.sources);
        v.nodes.push.apply(v.nodes, v.road.nodes);
      }
    }
    if (v.road) {
      /* the recorded road layers replace the synthesized tyre and wind
         noise; the skid stays the synth's own, slip only raises the tyres */
      var wet = 0, cockpit = false, slip = 0;
      try { wet = (RC.weather && RC.weather.state && RC.weather.state.wetness) || 0; } catch (e) {}
      try { cockpit = !!(RC.camera && RC.camera.getMode && RC.camera.getMode() === 'cockpit'); } catch (e) {}
      if (heard) cockpit = heard.cabin > 0.5;           /* a passenger too */
      slip = typeof st.slip === 'number' ? st.slip : (st.lateralSlip || 0);
      var falling = RC.precipitation && RC.precipitation.falling();
      v.road.update(RC.roadAudio.map({ kmh: speedKmh, surface: st.surface, grassFraction: st.grassFraction,
        rain: falling ? falling.rain : 0,
        wetness: wet, slip: slip }), t, cockpit);
      v.tg.gain.setTargetAtTime(0.0001, t, 0.10);
      v.wg.gain.setTargetAtTime(0.0001, t, 0.15);
    } else {
      v.tg.gain.setTargetAtTime(Math.max(0.018 * vv, 0.0001), t, 0.10);
      v.wg.gain.setTargetAtTime(Math.max(0.035 * vv * vv, 0.0001), t, 0.15);
    }
    var gear = st.gear || 1;
    if (lastGear === null) lastGear = gear;
    if (gear !== lastGear) {
      var up = gear > lastGear;
      var kick = !up && pedal > 0.85 && rpm < 2200;
      shiftEnvelope(v, t, up, kick, line && line.shiftTime);
      if (v.road) v.road.shift(up ? 'shiftUp' : 'shiftDown', t);
      lastGear = gear;
    }
  }

  function ensureEngine(s) {
    if (!contextReady(s)) return;
    if (lastRpm > 0) updateVoice(lastRpm);
  }

  function appState() {
    try { return RC.app && RC.app.getState ? RC.app.getState() : null; } catch (e) { return null; }
  }

  /* Pause watch: stop the voice whenever the game reports 'pause' —
     including synthetic setState pauses that bypass the hud button — so
     the per-frame engine calls after unpause rebuild it and the level
     always recovers (fade-in 0.25 s). */
  function watchAppState() {
    if (pollTimer || !window.setInterval) return;
    pollTimer = window.setInterval(function () {
      var st = appState();
      if (st === lastAppState) return;
      lastAppState = st;
      if (st !== 'play') {
        stopPlayerSounds();
        stopPopSounds();
        if (RC.passingEngines) RC.passingEngines.stop();
      }
      if (st === 'pause') stopArrestSounds();
      if (st === 'pause' && voice) {
        lastRpm = 0;
        stopVoice();
      }
    }, 200);
  }

  /* ---- ambient city bed (distant traffic hum) ----
   * Mixed under the engine audio. The bed plays in the play state
   * whatever the engine voice is doing, so standing still with the
   * engine off still carries a faint city hum. The hum reuses the
   * shared 2 s noise buffer through a low-pass (white noise loops
   * without a perceptible seam) plus two detuned low sines for body;
   * the filter target random-walks each pass so the bed never repeats
   * audibly. Everything runs through the synth master gain, so
   * mute silences the bed with everything else; pause, menu and the
   * other non-play states fade it out (pause silences loops).
   */
  /* Pre-master. Measured at the master, A-weighted: about 4 dB under the
   * idling engine, so it is heard beside it (at 0.010 through 240 Hz it
   * was lost under it). Driving covers it. */
  var HUM_LEVEL = 0.025;

  function buildAmbient(ac) {
    var master = RC.synth.outputNode();
    var src = ac.createBufferSource();
    src.buffer = buildNoise(ac);
    src.loop = true;
    var lp = ac.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 400; lp.Q.value = 0.5;
    var hum = ac.createGain(); hum.gain.value = 0.0001;
    src.connect(lp); lp.connect(hum); hum.connect(master);
    var o1 = ac.createOscillator(); o1.type = 'sine'; o1.frequency.value = 55;
    var o2 = ac.createOscillator(); o2.type = 'sine'; o2.frequency.value = 82.4;
    var mix = ac.createGain(); mix.gain.value = 0.35;
    var drone = ac.createGain(); drone.gain.value = 0.0001;
    o1.connect(mix); o2.connect(mix); mix.connect(drone); drone.connect(master);
    src.start(); o1.start(); o2.start();
    amb = { src: src, lp: lp, hum: hum, drone: drone,
            nodes: [src, lp, hum, o1, o2, mix, drone] };
    ambCtx = ac;
  }

  function ensureAmbient() {
    var s = synth();
    if (!contextReady(s)) return null;
    var ac = audioCtx();
    if (!ac) return null;
    if (!amb || ambCtx !== ac) buildAmbient(ac);
    return amb;
  }

  function ambientPass() {
    var a = ensureAmbient();
    if (!a) return;
    var ac = ambCtx, t = ac.currentTime;
    var st = appState();
    var on = st === 'play';
    ambStats.state = st;
    if (on !== ambOn) {
      ambOn = on;
      /* fade in 0.25 s / out 0.20 s, same shape as the engine voice */
      [[a.hum.gain, on ? HUM_LEVEL : 0.0001],
       [a.drone.gain, on ? HUM_LEVEL * 0.35 : 0.0001]].forEach(function (r) {
        var g = r[0];
        g.cancelScheduledValues(t);
        g.setValueAtTime(Math.max(g.value, 0.0001), t);
        g.linearRampToValueAtTime(r[1], t + (on ? 0.25 : 0.20));
      });
    }
    /* random-walk filter drift: the bed never repeats audibly */
    a.lp.frequency.setTargetAtTime(340 + Math.random() * 120, t, 0.6);
  }

  function startAmbientWatch() {
    if (ambTimer || !window.setInterval) return;
    ambTimer = window.setInterval(ambientPass, 250);
  }

  /* Diagnostic snapshot of the ambient bed for probes. */
  function ambientInfo() {
    return {
      built: !!amb,
      humGain: amb ? Math.round(amb.hum.gain.value * 10000) / 10000 : 0,
      droneGain: amb ? Math.round(amb.drone.gain.value * 10000) / 10000 : 0,
      appState: ambStats.state
    };
  }

  /* ---- siren manager ---- */

  /* Stable numeric id per vehicle object, for the phase offset. */
  function vehicleId(v) {
    if (!sirenIds) return 0;
    var id = sirenIds.get(v);
    if (id === undefined) { id = ++sirenSeq; sirenIds.set(v, id); }
    return id;
  }

  function playerFrame() {
    /* On foot the sirens are heard from where the player stands, not
       from where the car is parked; driving, from the car. */
    var ps = null;
    try { ps = RC.player && RC.player.state; } catch (e) {}
    if (ps && ps.mode === 'foot' && ps.pos) {
      return { x: ps.pos.x, z: ps.pos.z, h: ps.heading || 0 };
    }
    /* in a friend's car he hears from there, not from his own, parked */
    var rides = ps && ps.mode === 'passenger' && RC.lanVehicles;
    var st = rides ? RC.lanVehicles.dials(null) : (RC.car && RC.car.state) || null;
    if (!st || !st.pos) return null;
    return { x: st.pos.x, z: st.pos.z, h: st.heading || 0 };
  }

  /* Active siren vehicles from the merged modules as they exist:
     police cruisers while a pursuit is on (RC.police.state.wanted > 0)
     and ambulance/fire vehicles on an active emergency run (the dispatch
     module sets mesh.userData.sirenActive). Positions come from
     RC.traffic.vehicles; the listener frame from the player on foot,
     the car while driving. */
  function activeSirenList() {
    var out = [];
    var pf = playerFrame();
    if (!pf) return out;
    var vs = (RC.traffic && RC.traffic.vehicles) || [];
    /* The driven emergency vehicle left traffic. Keep its existing voice and phase
       through the handoff, even when the pursuit ends. */
    var driven = RC.police && RC.police.playerSirenSource && RC.police.playerSirenSource();
    if (driven) {
      var name = (driven.mesh || driven).name;
      var voice = name === 'fire-truck' ? 'fire' : name === 'ambulance' ? 'ambulance' : 'police';
      out.push({ v: driven, type: voice, d: 0, relX: 0, driven: true });
    }
    var wanted = 0;
    try {
      wanted = (RC.police && RC.police.state && RC.police.state.wanted) || 0;
    } catch (e) {}
    for (var i = 0; i < vs.length; i++) {
      var v = vs[i];
      if (!v || v === driven || v.dead || !v.mesh) continue;
      var type = null;
      if (v.type === 'cruiser') {
        if (wanted > 0) type = 'police';
      } else if (v.type === 'ambulance' || v.type === 'firetruck') {
        if (v.mesh.userData && v.mesh.userData.sirenActive) {
          type = v.type === 'firetruck' ? 'fire' : 'ambulance';
        }
      }
      if (!type) continue;
      var dx = v.x - pf.x, dz = v.z - pf.z;
      var d = Math.sqrt(dx * dx + dz * dz);
      if (d > SIREN_FAR) continue;         /* silent beyond the range */
      /* relative X to the right of the player; heading convention:
         forward (-sin h, -cos h), so right is (cos h, -sin h) */
      var relX = dx * Math.cos(pf.h) - dz * Math.sin(pf.h);
      out.push({ v: v, type: type, d: d, relX: relX });
    }
    /* friends' cars are drawn apart from the traffic */
    if (RC.lanVehicles && RC.lan && RC.lan.id) {
      RC.lanVehicles.meshes(function (mesh) {
        if (!mesh.userData.sirenActive) return;
        var at = mesh.position, far = Math.hypot(at.x - pf.x, at.z - pf.z);
        if (far > SIREN_FAR) return;
        out.push({ v: mesh, d: far,
          type: mesh.name === 'fire-truck' ? 'fire' : mesh.name === 'ambulance' ? 'ambulance' : 'police',
          relX: (at.x - pf.x) * Math.cos(pf.h) - (at.z - pf.z) * Math.sin(pf.h) });
      });
    }
    return out;
  }

  function fireApproach(v) {
    var w = RC.world;
    if (!v.edge || v.turn || v.speed < 2 || !w || !w.graph || !w.stopLineDist) return null;
    var ahead = v.dir > 0 ? v.edge.b : v.edge.a;
    var node = w.graph.nodes[ahead];
    if (!node) return null;
    var distance = Math.hypot(node.x - v.x, node.z - v.z);
    if (distance > 40) return null;
    var line = w.stopLineDist(ahead, v.dir > 0 ? v.edge.a : v.edge.b);
    return line != null && distance > line && distance <= line + 22 ? ahead : null;
  }

  function stopAllSirens() {
    for (var i = 0; i < sirenVoices.length; i++) {
      try { sirenVoices[i].handle.stop(); } catch (e) {}
    }
    sirenVoices = [];
  }

  /* Reserve one voice per priority service in a crowded mix. Otherwise
     four distant cruisers can silence an ambulance right beside the player.
     Move only the nearest of each to the front, keeping distance order
     for the remaining slots. A driven cruiser has distance zero. */
  function preferNearest(list, type) {
    for (var i = 0; i < list.length; i++) {
      if (list[i].type !== type) continue;
      if (i) list.unshift(list.splice(i, 1)[0]);
      return;
    }
  }

  function sirenPass() {
    if (appState() !== 'play') { stopAllSirens(); return; }
    var list = activeSirenList();
    if (list.length > SIREN_CAP) {
      /* Keep the current mix through close overtakes. Bias only selection,
         never the distance used for attenuation, pan or Doppler. */
      for (var k = 0; k < list.length; k++) {
        var candidate = list[k];
        candidate.rank = candidate.driven ? -Infinity : candidate.d;
        for (var m = 0; m < sirenVoices.length; m++) {
          if (sirenVoices[m].id === vehicleId(candidate.v)) {
            candidate.rank -= SIREN_MARGIN;
            break;
          }
        }
      }
      list.sort(function (a, b) { return a.rank - b.rank; });
      preferNearest(list, 'police');
      preferNearest(list, 'ambulance');
    }
    var keep = {};
    var i, it, id;
    for (i = 0; i < list.length && i < SIREN_CAP; i++) {
      keep[vehicleId(list[i].v)] = true;
    }
    for (i = sirenVoices.length - 1; i >= 0; i--) {
      if (!keep[sirenVoices[i].id]) {
        try { sirenVoices[i].handle.stop(); } catch (e) {}
        sirenVoices.splice(i, 1);
      }
    }
    for (i = 0; i < list.length && i < SIREN_CAP; i++) {
      it = list[i];
      id = vehicleId(it.v);
      var sv = null;
      for (var j = 0; j < sirenVoices.length; j++) {
        if (sirenVoices[j].id === id) { sv = sirenVoices[j]; break; }
      }
      if (!sv) {
        var s = synth();
        if (!s || typeof s.siren !== 'function') continue;
        sv = { id: id, type: it.type, handle: s.siren(it.type, id), d: it.d, relX: it.relX };
        sirenVoices.push(sv);
      }
      sv.d = it.d;
      sv.relX = it.relX;
      try { sv.handle.setPosition(it.d, it.relX, it.type === 'fire' ? fireApproach(it.v) : null); } catch (e) {}
    }
  }

  function startSirenWatch() {
    if (sirenTimer || !window.setInterval) return;
    sirenTimer = window.setInterval(sirenPass, 100);   /* ~10x per second */
  }

  function init() {
    var s = synth();
    if (!s) return;
    watchAppState();
    startAmbientWatch();
    startSirenWatch();
    if (RC.passingEngines) RC.passingEngines.start();
    if (!bound) {
      bound = true;
      /* One-time gesture unlock, owned here instead of synth's
         unlockOnGesture (retired below): that helper binds a permanent
         window listener which played a UI click on every auto-repeat
         keydown whose target was a button — holding a steering key after
         using a HUD button clicked constantly. We create and attach the
         context ourselves on the first gesture. The 'click' listener is
         bound during a click handler still receives that same click as
         it bubbles to window, so the very first button press unlocks. */
      var unlock = function () {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC || typeof s.attach !== 'function') return;
        var ac;
        try { ac = new AC(); } catch (e) { return; }  /* retry on the next gesture */
        s.attach(ac);
        if (RC.engineAcoustics) RC.engineAcoustics.load(ac);   /* ready before the first drive */
        window.removeEventListener('pointerdown', unlock);
        window.removeEventListener('touchstart', unlock);
        window.removeEventListener('keydown', unlock);
        window.removeEventListener('click', unlock);
        var p = ac.state === 'running' ? Promise.resolve() : ac.resume();
        p.then(function () {
          ensureEngine(s);
          sirenPass();
          if (RC.passingEngines) RC.passingEngines.update();
          /* An activation that was pended before the context existed
             (the first tap's click sounds after resume). */
          if (pendingClick) {
            var pe = pendingClick;
            pendingClick = null;
            playClickFor(pe);
          }
        });
      };
      window.addEventListener('pointerdown', unlock);
      window.addEventListener('touchstart', unlock);
      window.addEventListener('keydown', unlock);
      window.addEventListener('click', unlock);
      /* Bound after the unlock listeners so that on the first tap the
         unlock runs first at the window and the delegate already sees
         a context when it decides how to play the click. */
      bindClickMapping();
    }
    if (contextReady(s)) {
      ensureEngine(s);
      sirenPass();
    }
  }

  /* The player has already moved when the shell calls engine each frame.
     Listen for successful transitions, not key or button presses. */
  var lastMode = null;
  var stepPhase = 0.7;
  var lastStep = 0;
  var lastFootTime = 0;
  var playerVoices = [];

  function fadePlayerVoices() {
    while (playerVoices.length) playerVoices.pop().stop(0.01);
  }

  function stopPlayerSounds() {
    lastMode = null;
    stepPhase = 0.7;
    fadePlayerVoices();
  }

  function playerSounds(s) {
    var player = RC.player && RC.player.state;
    var mode = player && player.mode;
    if ((mode !== 'foot' && mode !== 'driving') || muted ||
        s.contextState() !== 'running' || appState() !== 'play') {
      stopPlayerSounds();
      return;
    }
    var changed = lastMode && mode !== lastMode;
    lastMode = mode;
    /* An arrest plays its own door: getting pulled out is no second one. */
    if (changed && audioCtx().currentTime - arrestAt > ARREST_DOOR_GAP) {
      /* Latch, low door-panel impact and a short muffled rattle. */
      var t = audioCtx().currentTime;
      fadePlayerVoices();
      playerVoices.push(s.noiseVoice({ dur: 0.04, peak: 0.16, release: 0.03,
        filter: { type: 'bandpass', freq: 1850, q: 1.1 } }));
      playerVoices.push(s.oscVoice({ when: t + 0.022, freq: 142, freqEnd: 58,
        dur: 0.19, peak: 0.16, release: 0.16 }));
      playerVoices.push(s.noiseVoice({ when: t + 0.022, dur: 0.16, peak: 0.32, release: 0.13,
        filter: { type: 'lowpass', freq: 720, freqEnd: 180, q: 1.3 } }));
    }
    var speed = Math.abs(player.speed || 0);
    if (mode !== 'foot' || speed < 0.1 || changed) {
      stepPhase = 0.7;
      return;
    }

    /* Start with a short first step. A longer running stride keeps
       the cadence near two steps/s walking and three/s running. */
    var now = audioCtx().currentTime;
    var pace = clamp(speed / 4.2, 0, 1);
    var stride = 0.55 + 0.75 * pace;
    if (player.steps !== undefined) {      /* heard when a foot comes down */
      if (player.steps === lastStep) return;
      lastStep = player.steps;
    } else {
      stepPhase += Math.min(0.05, now - lastFootTime) * speed / stride;
      lastFootTime = now;
      if (stepPhase < 1) return;
      stepPhase -= 1;
    }
    var variation = 0.94 + Math.random() * 0.12;
    fadePlayerVoices();
    playerVoices.push(s.noiseVoice({ dur: 0.115, peak: 0.12 + pace * 0.08, release: 0.095,
      rate: variation, filter: { type: 'lowpass', freq: 540 * variation, q: 1.5 } }));
    playerVoices.push(s.noiseVoice({ when: now + 0.026, dur: 0.085,
      peak: 0.035 + pace * 0.025, release: 0.065, rate: variation,
      filter: { type: 'bandpass', freq: 1650 * variation, q: 0.85 } }));
  }

  function engine(rpm) {
    var s = synth();
    if (!s) return;
    watchAppState();
    startAmbientWatch();
    if (RC.passingEngines) RC.passingEngines.update();
    skidPass();          /* the skid loop rides this per-frame call */
    lastRpm = rpm || 0;
    if (lastRpm > 0) playerSounds(s);
    else stopPlayerSounds();
    if (appState() === 'pause') {
      /* paused: loops stay silent even for synthetic engine calls */
      stopVoice();
      return;
    }
    if (lastRpm > 0) {
      if (contextReady(s)) updateVoice(lastRpm);
    } else {
      stopVoice();
    }
  }

  /* The kept wrapper: same name and call shapes as the skeleton (a type
     string, or no argument). Every call runs an immediate manager pass —
     the state of the merged modules decides what sounds, so a
     caller's request takes effect at once and a stop call fades the
     voices whose vehicles went inactive. */
  function siren(type) {
    if (!synth()) return;
    lastSirenCall = type || null;
    startSirenWatch();
    sirenPass();
  }

  function crash(intensity) {
    var s = synth();
    if (s) s.crash(intensity);
  }

  /* Explosion: a deeper, longer crash for a burning car's boom — low
   * thump, body noise sweeping down, and a short debris crackle, all
   * composed from the synth's one-shot voices so the synth module
   * itself stays untouched. Same master and mute as every other sound. */
  /* size: 1 a car. A bigger one carries further, lasts longer and rumbles;
     from far off it arrives late. */
  /* One snap of a burning car; the caller repeats it while it burns. */
  function crackle(distance) {
    var s = synth();
    if (!s) return;
    var att = Math.pow(clamp(1 - (Math.max(0, Number(distance) || 0) - 3) / 37, 0, 1), 2);
    if (att <= 0 || !contextReady(s)) return;
    var t = audioCtx().currentTime;
    s.noiseVoice({ when: t, dur: 0.03 + Math.random() * 0.05, peak: (0.08 + Math.random() * 0.2) * att,
      release: 0.03, filter: { type: 'bandpass', freq: 1200 + Math.random() * 3000, q: 1.5 } });
    s.noiseVoice({ when: t, dur: 0.25, peak: 0.07 * att, release: 0.15,
      filter: { type: 'lowpass', freq: 500, q: 0.7 } });
  }

  function explosion(distance, size) {
    var s = synth();
    if (!s) return;
    var d = Math.max(0, Number(distance) || 0);
    size = size || 1;
    var far = 300 * Math.sqrt(size), long = Math.sqrt(size);
    var att = Math.pow(clamp(1 - (d - 5) / (far - 5), 0, 1), 2);
    if (att <= 0 || !contextReady(s)) return;
    var t = audioCtx().currentTime + Math.min(1.5, Math.max(0, d - 20) / 340);
    s.oscVoice({ when: t, type: 'triangle', freq: 90 / long, freqEnd: 28 / long,
      dur: 0.9 * long, peak: 0.5 * att, release: 0.7 * long });
    if (size > 1.5) s.noiseVoice({ when: t + 0.3, dur: 1.6 * long, peak: 0.3 * att, release: 1.2 * long,
      filter: { type: 'lowpass', freq: 220, freqEnd: 45, q: 0.7 } });
    s.noiseVoice({ when: t, dur: 1.4 * long, peak: 0.45 * att, release: 1.0 * long,
      filter: { type: 'lowpass', freq: 1400, freqEnd: 60, q: 0.7 } });
    s.noiseVoice({ when: t + 0.12, dur: 0.5, peak: 0.12 * att, release: 0.4,
      filter: { type: 'bandpass', freq: 2600, q: 0.8 } });
  }

  /* The warhead, heard when its sound gets here: a crack, then a long roll
     off the city. Further away it is duller and fainter, never lost. */
  function roar(distance) {
    var s = synth();
    if (!s || !contextReady(s)) return;
    var d = Math.max(0, Number(distance) || 0);
    var near = clamp(1 - d / 1500, 0.2, 1), t = audioCtx().currentTime;
    s.oscVoice({ when: t, type: 'triangle', freq: 46, freqEnd: 18, dur: 5, peak: 0.6 * near, release: 4 });
    s.noiseVoice({ when: t, dur: 2.5, peak: 0.6 * near, release: 2,
      filter: { type: 'lowpass', freq: 300 + 1800 * near * near, freqEnd: 60, q: 0.7 } });
    [1.1, 2.6, 4.4].forEach(function (later, i) {
      s.noiseVoice({ when: t + later, dur: 3, peak: (0.36 - i * 0.09) * near, release: 2.4,
        filter: { type: 'lowpass', freq: 240, freqEnd: 45, q: 0.7 } });
    });
  }

  /* ---- exhaust pops: one ignition pulse at a tailpipe ---- */

  var popVoices = [];       /* live one-shot voices of the pops */
  var POP_CAP = 24;         /* about eight pops at three voices each */

  function stopPopSounds() {
    while (popVoices.length) popVoices.pop().stop(0.03);
  }

  /* the tailpipe's world position and mean bore: the outlets
     js/models/exhaust-tips.js marks, or the mesh's own origin */
  function tailpipe(mesh) {
    var list = RC.models && RC.models.exhaustTips &&
      typeof RC.models.exhaustTips.outlets === 'function'
      ? RC.models.exhaustTips.outlets(mesh) : [];
    if (list.length) {
      var x = 0, y = 0, z = 0, bore = 0;
      list.forEach(function (o) {
        x += o.position.x; y += o.position.y; z += o.position.z;
        bore += o.radius > 0 ? o.radius : 0.058;
      });
      return { x: x / list.length, y: y / list.length, z: z / list.length,
        bore: bore / list.length };
    }
    if (mesh && mesh.updateWorldMatrix) mesh.updateWorldMatrix(true, false);
    var e = mesh && mesh.matrixWorld && mesh.matrixWorld.elements;
    return e ? { x: e[12], y: e[13], z: e[14], bore: 0 } : null;
  }

  /* how much the listener sits inside a cabin: the camera's own perspective
     on the car he is in (bright in chase, muffled from the seat), none on
     foot */
  function listenerCabin() {
    var ps = RC.player && RC.player.state;
    var riding = RC.lanVehicles && typeof RC.lanVehicles.ridden === 'function'
      ? RC.lanVehicles.ridden() : null;
    var own = riding || (ps && ps.mode === 'driving'
      ? (ps.car && ps.car.mesh || (RC.car && RC.car.mesh)) : null);
    if (!own) return 0;
    var cam = RC.camera && RC.camera.camera;
    if (cam && RC.enginePerspective && typeof RC.enginePerspective.from === 'function') {
      try { return RC.enginePerspective.from(cam, own).cabin || 0; } catch (e) {}
    }
    try {
      return RC.camera && typeof RC.camera.getMode === 'function' &&
        RC.camera.getMode() === 'cockpit' ? 1 : 0;
    } catch (e) {}
    return 0;
  }

  /* One pop, localised at the tailpipe and shaped by exhaust-pop.js. Silent
     before the unlock, outside play, when muted, and when the pulse is too
     weak or too far away to hear. */
  function exhaustPop(mesh, intensity, rpm) {
    var s = synth();
    if (!s || !contextReady(s) || muted || appState() !== 'play') return;
    var shape = RC.exhaustPop && RC.exhaustPop.shape;
    if (typeof shape !== 'function') return;
    var ac = audioCtx();
    if (!ac) return;
    var pipe = tailpipe(mesh), pf = playerFrame();
    var d = 0, relX = 0;
    if (pipe && pf) {
      var dx = pipe.x - pf.x, dz = pipe.z - pf.z;
      d = Math.hypot(dx, dz);
      relX = dx * Math.cos(pf.h) - dz * Math.sin(pf.h);
    }
    var specs = shape(intensity, rpm, { distance: d, cabin: listenerCabin(),
      bore: pipe ? pipe.bore : 0 }, 0.92 + Math.random() * 0.16);
    if (!specs.length) return;
    var t = ac.currentTime, pan = null;
    if (pipe && pf && typeof ac.createStereoPanner === 'function') {
      pan = ac.createStereoPanner();
      pan.pan.value = clamp(relX / 30, -1, 1) * 0.8;
      pan.connect(s.punchNode());
    }
    popVoices = popVoices.filter(function (v) { return !v.stopped; });
    while (popVoices.length > POP_CAP - specs.length) popVoices.shift().stop(0.02);
    var longest = 0;
    specs.forEach(function (sp) {
      var o = { when: t, dur: sp.dur, peak: sp.peak, attack: sp.attack,
        release: sp.release, filter: sp.filter };
      if (sp.kind === 'osc') { o.type = sp.type; o.freq = sp.freq; o.freqEnd = sp.freqEnd; }
      o.dest = pan || s.punchNode();
      popVoices.push(sp.kind === 'osc' ? s.oscVoice(o) : s.noiseVoice(o));
      longest = Math.max(longest, sp.dur);
    });
    if (pan && typeof setTimeout === 'function') {
      /* the panner outlives its voices: release it when the pop has ended */
      setTimeout(function () { try { pan.disconnect(); } catch (e) {} },
        (longest + 0.1) * 1000);
    }
  }

  /* The sounds of an arrest beside the car, by name:
   *   'doorOpen'  0.7 s — handle, latch, the door swings to its stop
   *   'doorClose' 0.4 s — the door swings shut, panel thump and latch
   *   'pullOut'   1.4 s — clothes against the seat, then shoes on asphalt
   *   'cuffs'     1.2 s — two ratchets, each ending in a lock snap
   * One call plays one sound; other names do nothing. They are heard over
   * the idling engine, about as strong as the ordinary car door, and stay
   * below a siren close by. */
  var ARREST_LEVEL = 4;       /* on every peak below */
  var ARREST_DOOR_GAP = 4;    /* s without the ordinary door sound */
  var arrestVoices = [];
  var arrestAt = -Infinity;

  function stopArrestSounds() {
    while (arrestVoices.length) arrestVoices.pop().stop(0.03);
    arrestAt = -Infinity;
  }

  var ARREST = {
    doorOpen: function (noise, tone) {
      noise(0, 0.035, 0.07, 'bandpass', 2300, 1500, 1.4);
      noise(0.09, 0.05, 0.11, 'bandpass', 1500, 900, 1.2);
      tone(0.09, 0.09, 0.02, 'triangle', 210, 120);
      noise(0.16, 0.38, 0.022, 'bandpass', 420, 800, 0.8, 0.16);   /* swing */
      noise(0.54, 0.13, 0.065, 'lowpass', 900, 350, 1);            /* stop */
      tone(0.54, 0.13, 0.02, 'sine', 125, 70);
    },
    doorClose: function (noise, tone) {
      noise(0, 0.22, 0.03, 'bandpass', 500, 1000, 0.8, 0.17);
      tone(0.2, 0.22, 0.022, 'sine', 135, 55);
      noise(0.2, 0.17, 0.075, 'lowpass', 950, 300, 1.2);
      noise(0.215, 0.04, 0.08, 'bandpass', 1900, 1300, 1.2);
      noise(0.29, 0.12, 0.025, 'bandpass', 950, 700, 2);           /* rattle */
    },
    pullOut: function (noise, tone) {
      /* start, length, peak, pitch of each rub of cloth */
      [[0, 0.20, 0.035, 1500], [0.17, 0.26, 0.045, 2100],
       [0.40, 0.18, 0.045, 1300], [0.54, 0.32, 0.05, 1900],
       [0.82, 0.24, 0.04, 1500]].forEach(function (c) {
        noise(c[0], c[1], c[2], 'bandpass', c[3], c[3] * 0.65, 0.7, c[1] * 0.4);
      });
      tone(0.3, 0.14, 0.03, 'sine', 95, 65);                       /* seat */
      [0.78, 1.0, 1.24].forEach(function (at, i) {
        noise(at, 0.11, 0.075 - i * 0.01, 'lowpass', 560, 300, 1.4);
        noise(at + 0.02, 0.10, 0.03, 'bandpass', 1700, 1200, 0.8, 0.03);
      });
    },
    cuffs: function (noise, tone) {
      [0, 0.68].forEach(function (at) {
        for (var i = 0; i < 7; i++) {                              /* ratchet */
          var t = at + i * 0.05 - i * i * 0.0018;
          noise(t, 0.022, 0.05 + i * 0.004, 'bandpass', 3400 + i * 90, 0, 3);
          tone(t, 0.028, 0.010, 'triangle', 2650 + i * 45, 0);
        }
        var snap = at + 0.33;
        noise(snap, 0.05, 0.12, 'bandpass', 2500, 1700, 1.5);
        tone(snap, 0.20, 0.012, 'sine', 3130, 0);                  /* steel ring */
        tone(snap, 0.15, 0.008, 'sine', 4720, 0);
        tone(snap, 0.05, 0.05, 'triangle', 420, 240);
      });
    }
  };

  function arrest(name) {
    var s = synth();
    if (!contextReady(s) || muted || !ARREST.hasOwnProperty(name)) return;
    var t0 = audioCtx().currentTime;
    var vary = 0.95 + Math.random() * 0.1;    /* never twice the same */
    arrestVoices = arrestVoices.filter(function (v) { return !v.stopped; });
    arrestAt = t0;
    function opts(at, dur, peak, attack) {
      attack = attack || 0.005;
      return { when: t0 + at, dur: dur, peak: peak * ARREST_LEVEL, attack: attack,
        release: Math.max(0.005, (dur - attack) * 0.85) };
    }
    ARREST[name](function (at, dur, peak, type, freq, freqEnd, q, attack) {
      var o = opts(at, dur, peak, attack);
      o.rate = vary;
      o.filter = { type: type, freq: freq * vary, freqEnd: freqEnd * vary, q: q };
      arrestVoices.push(s.noiseVoice(o));
    }, function (at, dur, peak, type, freq, freqEnd) {
      var o = opts(at, dur, peak);
      o.type = type;
      o.freq = freq * vary;
      o.freqEnd = freqEnd * vary;
      arrestVoices.push(s.oscVoice(o));
    });
  }

  function click() {
    var s = synth();
    if (!s) return;
    /* Before the unlock there is no context: stay silent and unmarked,
       so the delegate can still play this activation's click once the
       resume resolves (the first tap's click sounds after
       resume, and nothing sounds before the unlock). */
    if (s.contextState && s.contextState() === 'none') return;
    /* A keyboard activation caused by an auto-repeat keydown is a held
       button, not a new activation: it never clicks.
       Outside an event dispatch currentEvent is null, so programmatic
       calls (round complete, empty magazine) always sound. */
    if (currentEvent && currentEvent.detail === 0 && repeatFlag) return;
    /* The press already sounded for this activation (pointerdown plays
       it); a handler's own call on release must not double it. The flag
       is consumed by the deferred click check, not here. */
    if (currentEvent) {
      var b = buttonOf(currentEvent);
      if (b && b.__t175Press) return;
    }
    s.click();
    playedFor = currentEvent;
  }

  function setMuted(m) {
    muted = !!m;
    if (muted) {
      stopPlayerSounds();
      stopPopSounds();
      stopArrestSounds();
      if (RC.passingEngines) RC.passingEngines.stop();
    }
    var s = synth();
    if (s) s.setMuted(muted);
  }

  function isMuted() { return muted; }

  /* Diagnostic snapshot of the engine voice for probes (null when
     silent): engine host, gains, trim, gear and the app state. */
  function engineInfo() {
    if (!voice || !voiceCtx) return null;
    var st = (RC.car && RC.car.state) || {};
    return {
      family: voice.family,
      kind: voice.engine.kind(),
      engineGain: Math.round(voice.eg.gain.value * 10000) / 10000,
      tireGain: Math.round(voice.tg.gain.value * 10000) / 10000,
      windGain: Math.round(voice.wg.gain.value * 10000) / 10000,
      outGain: Math.round(voice.out.gain.value * 10000) / 10000,
      trim: Math.round(voice.trim.gain.value * 1000) / 1000,
      gear: st.gear || 1,
      rpm: Math.round((st.rpm || 0) * 10) / 10,
      speedKmh: Math.round(Math.abs(st.speed || 0) * 3.6 * 10) / 10,
      appState: appState()
    };
  }

  /* Diagnostic snapshot of the siren manager for probes: per-voice type,
     id, distance, relative X, current oscillator frequency and waveform,
     gains, pan and filters, plus the cap and the last wrapper call. */
  function sirenInfo() {
    var voices = [];
    for (var i = 0; i < sirenVoices.length; i++) {
      var sv = sirenVoices[i];
      var n = (sv.handle && sv.handle.n) || null;
      voices.push({
        type: sv.type,
        id: sv.id,
        d: Math.round(sv.d * 10) / 10,
        relX: Math.round(sv.relX * 10) / 10,
        level: Math.round((sv.handle.level || 0) * 10000) / 10000,
        freq: n && n.osc ? Math.round(n.osc.frequency.value * 10) / 10 : null,
        wave: n && n.osc ? n.osc.type : null,
        gain: n ? Math.round(n.gain.gain.value * 10000) / 10000 : null,
        gate: n ? Math.round(n.gate.gain.value * 10000) / 10000 : null,
        pan: n && n.pan ? Math.round(n.pan.pan.value * 1000) / 1000 : null,
        distLp: n ? Math.round(n.distLp.frequency.value) : null,
        srcLp: n ? Math.round(n.srcLp.frequency.value) : null
      });
    }
    var s = synth();
    var emergencies = null;
    try {
      emergencies = (RC.emergency && typeof RC.emergency.active === 'function')
        ? RC.emergency.active() : null;
    } catch (e) {}
    return {
      appState: appState(),
      context: s && s.contextState ? s.contextState() : 'none',
      cap: SIREN_CAP,
      far: SIREN_FAR,
      lastCall: lastSirenCall,
      emergencies: emergencies,
      candidates: activeSirenList().length,
      count: voices.length,
      voices: voices
    };
  }

  /* ---- section 3: skid, horn and the button-click mapping ---- */

  /* Car state for the skid pass, from the merged modules as they
     exist. car.js supplies slip, handbrake and groundSpeed (speed over
     the ground, slide included — forward speed alone collapses once
     the car is sideways, which would cut the loop mid-slide). The
     loop starts above 12 km/h on slip above 0.25 OR the
     handbrake; the synth re-gates on slip, so the handbrake alternative
     is fed as a slip floor just over the gate — the gain stays
     slip-driven, so a handbrake-only pull stays quiet. */
  function skidStateFromGame() {
    var st = (RC.car && RC.car.state) || {};
    var slip = 0;
    if (typeof st.slip === 'number') slip = st.slip;
    else if (typeof st.lateralSlip === 'number') slip = st.lateralSlip;
    var handbrake = st.handbrake === true;
    if (!handbrake) {
      try {
        var inp = RC.core && RC.core.input && RC.core.input.state
          ? RC.core.input.state() : null;
        handbrake = !!(inp && inp.handbrake);
      } catch (e) {}
    }
    return {
      speedKmh: Math.abs(typeof st.groundSpeed === 'number'
        ? st.groundSpeed : (st.speed || 0)) * 3.6,
      wheelSlip: st.wheelSlip,
      slip: handbrake ? Math.max(slip, 0.26) : slip,
      handbrake: handbrake,
      /* turf does not squeal: the rustle there is road-audio.js's */
      squeal: RC.roadAudio ? 1 - RC.roadAudio.grass(st) : 1
    };
  }

  /* One pass of the skid loop onto the single synth handle. An
     explicit state (updateSkid) is fed as given; the internal pass
     from engine() reads the car and stays silent outside play. The
     synth applies the trigger (above 12 km/h, slip above 0.25)
     and the gain formula itself. */
  function skidPass(state) {
    var s = synth();
    if (!s || typeof s.skid !== 'function') return;
    if (!skidHandle) skidHandle = s.skid();
    var st = state || skidStateFromGame();
    var live = !!state || appState() === 'play';
    var speedKmh = live ? Math.max(0, st.speedKmh || 0) : 0;
    var slip = live ? Math.max(0, st.slip || 0) : 0;
    var tyreKmh = speedKmh;
    /* Spinning wheels at launch: loud enough to stand out from the engine
       at full throttle, fading out from 12 to 22 km/h, not cut off. */
    var launch = live && st.wheelSlip > 0.2
      ? Math.min(1, Math.max(0, (22 - speedKmh) / 10)) : 0;
    if (launch > 0) {
      tyreKmh = Math.max(speedKmh, 12 + 70 * launch);
      slip = Math.max(slip, st.wheelSlip * 1.7);
    }
    var active = live && (st.active !== undefined ? !!st.active
      : (slip > 0.25 || !!st.handbrake));
    try { skidHandle.set(active, tyreKmh, slip, st.squeal); } catch (e) {}
    skidLast = { active: active, speedKmh: speedKmh, slip: slip,
      handbrake: !!st.handbrake };
  }

  function updateSkid(state) { skidPass(state); }

  /* Diagnostic snapshot of the skid loop for probes: the last values
     fed to the synth handle, whether the handle exists, and the app
     state. The synth keeps its own nodes private, so the numbers
     themselves are verified on a scratch page with a node-log harness. */
  function skidInfo() {
    var s = synth();
    return {
      built: !!skidHandle,
      active: skidLast.active,
      speedKmh: Math.round(skidLast.speedKmh * 10) / 10,
      slip: Math.round(skidLast.slip * 100) / 100,
      handbrake: skidLast.handbrake,
      appState: appState(),
      context: s && s.contextState ? s.contextState() : 'none'
    };
  }

  var honking = null;

  function horn(down) {
    var s = synth();
    if (s && typeof s.horn === 'function') s.horn(down);
    if (honking) { clearInterval(honking); honking = null; }
    if (!down || !RC.lan || !RC.lan.id) return;
    /* the others are told again while it is held, as long as it can sound */
    var left = 3;
    function tell() {
      var at = RC.car.state.pos;
      RC.lan.send('horn', [Math.round(at.x * 10), Math.round(at.z * 10)]);
      if (!--left && honking) { clearInterval(honking); honking = null; }
    }
    tell();
    honking = setInterval(tell, 450);
  }

  /* a friend's horn, heard from where he is */
  function farHorn(x, z) {
    var s = synth(), pf = playerFrame();
    if (!s || !s.trafficHorn || !pf || appState() !== 'play') return;
    s.trafficHorn(Math.hypot(x - pf.x, z - pf.z),
      (x - pf.x) * Math.cos(pf.h) - (z - pf.z) * Math.sin(pf.h), 0.5);
  }

  /* ---- button-click mapping ---- */

  function buttonOf(ev) {
    var t = ev && ev.target;
    while (t && t !== document) {
      if (t.tagName === 'BUTTON') return t;
      t = t.parentNode;
    }
    return null;
  }

  function clickDisabled(b) {
    return !!(b.disabled || b.getAttribute('aria-disabled') === 'true' ||
      (b.classList && b.classList.contains('disabled')));
  }

  function fireButton(b) { return /fire/i.test(b.id || ''); }

  function playClickFor(ev) {
    var s = synth();
    if (!s) return false;
    s.click();
    playedFor = ev;
    return true;
  }

  /* Play the click for one activation now, or once the context resumes
     (first unlock, tab switch). Before the unlock there is no context:
     remember the activation so the unlock plays it when the resume
     resolves (unlock rule). Returns true when the click was
     played or pended. */
  function playOrPend(ev) {
    var s = synth();
    if (!s) return false;
    var st = s.contextState ? s.contextState() : 'none';
    if (st === 'none') { pendingClick = ev; return true; }
    if (st === 'running') return playClickFor(ev);
    var ac = audioCtx();
    if (!ac || typeof ac.resume !== 'function') return false;
    pendingClick = ev;
    var p = ac.resume();
    if (p && typeof p.then === 'function') {
      p.then(function () {
        if (pendingClick === ev) { pendingClick = null; playClickFor(ev); }
      });
    } else {
      pendingClick = null;
      playClickFor(ev);
    }
    return true;
  }

  /* Press feedback: a button clicks when it is PRESSED, not when it is
     released. Hold buttons (gas, brake, steering) activate on
     pointerdown and their click event only arrives at release — waiting
     for click made the sound late and dropped second-finger presses on
     phones, which produce no click event at all. The press marks the
     button; the release click it produces is consumed below, so nothing
     sounds on release. Bound in the capture phase so a handler that
     stops propagation cannot hide the press. */
  function onButtonPress(ev) {
    var b = buttonOf(ev);
    if (!b || clickDisabled(b) || fireButton(b)) return;
    if (playOrPend(ev)) b.__t175Press = true;
  }

  /* One click per activation, decided AFTER the dispatch: button
     handlers may call RC.audio.click() themselves (marked through
     playedFor), and the intro's Skip button stops propagation, which a
     bubble-only listener would never see. Bound in both phases so the
     very first tap — whose listeners are bound during its own
     dispatch — is still caught at the window bubble. */
  function onButtonClick(ev) {
    if (ev.__t175Scheduled) return;
    ev.__t175Scheduled = true;
    var b = buttonOf(ev);
    var heldKey = ev.detail === 0 && repeatFlag;
    window.setTimeout(function () {
      if (!b || clickDisabled(b) || fireButton(b)) return;
      if (heldKey) return;                          /* held key: no repeat */
      if (playedFor === ev) return;                 /* handler already clicked */
      if (ev.detail > 0 && b.__t175Press) {         /* this click is a press's release */
        b.__t175Press = false;
        return;
      }
      playOrPend(ev);
    }, 0);
  }

  function bindClickMapping() {
    if (!window.addEventListener) return;
    /* Capture listeners run before the button's own handlers, so
       currentEvent is set when an explicit click() marks its event,
       and repeatFlag is fresh when a keyboard activation clicks. */
    window.addEventListener('click', function (ev) { currentEvent = ev; }, true);
    window.addEventListener('keydown', function (ev) { repeatFlag = !!ev.repeat; }, true);
    window.addEventListener('keyup', function () { repeatFlag = false; }, true);
    window.addEventListener('pointerdown', onButtonPress, true);
    window.addEventListener('click', onButtonClick, true);
    window.addEventListener('click', onButtonClick);
    /* Registered after the delegate: once the dispatch has bubbled
       through, no click() call belongs to that event any more. */
    window.addEventListener('click', function () { currentEvent = null; });
  }

  /* Retire synth's unlockOnGesture for good: its permanent window
     listener is the steering-noise source described in the header, and
     no later module may bind it (intro.js calls it when the intro
     starts). Button clicks keep their sound through the explicit
     RC.audio.click() calls in their own handlers. */
  var synthApi = (window.RC && RC.synth) || null;
  if (synthApi && typeof synthApi.unlockOnGesture === 'function') {
    synthApi.unlockOnGesture = function () {};
  }

  return {
    init: init,
    engine: engine,
    siren: siren,
    crash: crash,
    explosion: explosion,
    roar: roar,
    crackle: crackle,
    exhaustPop: exhaustPop,
    click: click,
    arrest: arrest,
    updateSkid: updateSkid,
    skidInfo: skidInfo,
    horn: horn, farHorn: farHorn,
    setMuted: setMuted,
    isMuted: isMuted,
    engineInfo: engineInfo,
    ambientInfo: ambientInfo,
    sirenInfo: sirenInfo
  };
})();
