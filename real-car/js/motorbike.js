/* Real Car — one parked motorbike using the existing vehicle flow.
 * The entry is added before the world is built. Public update seams add
 * a temporary riding profile, the player astride it, lean and wheel steering.
 * Ordinary cars keep their own tuning before and after every update.
 * Re-check the seams if the driving, player or camera interface changes.
 */
window.RC = window.RC || {};

RC.motorbike = (function () {
  'use strict';

  var ENTRY = {
    edgeId: 'C41-C51', t: 0.3000, side: 1, offset: 4.75,
    x: -504.75, z: -170, rotationY: -3.141593,
    model: 'vehicles.motorbike'
  };

  var PROFILE = {
    mass: 250,
    maxSpeed: 55,
    accelCurve: [
      [0, 4.2], [5, 3.8], [10, 3.1], [20, 2.0],
      [30, 1.3], [40, 0.9], [55, 0.45]
    ],
    brakeDecel: 10.5,
    steerLowSpeed: 2.0,
    steerHighSpeed: 0.75,
    gears: [
      { upAt: 7, ratio: 3.4 },
      { upAt: 14, ratio: 2.3 },
      { upAt: 22, ratio: 1.7 },
      { upAt: 30, ratio: 1.3 },
      { upAt: 40, ratio: 1.0 },
      { upAt: 55, ratio: 0.82 }
    ],
    bodyRoll: 0
  };

  var PROFILE_KEYS = [
    'mass', 'maxSpeed', 'accelCurve', 'brakeDecel',
    'steerLowSpeed', 'steerHighSpeed', 'gears', 'bodyRoll'
  ];

  var installed = false;
  var activeMesh = null;
  var leanAngle = 0;

  function installEntry() {
    if (!RC.data || !RC.data.parkedCars || !RC.models || !RC.models.motorbike) return;
    RC.models.vehicles = RC.models.vehicles || {};
    RC.models.vehicles.motorbike = RC.models.motorbike.vehicle;
    var list = RC.data.parkedCars;
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].model === ENTRY.model) return;
    }
    list.push(ENTRY);
  }

  function riding() {
    var player = RC.player && RC.player.state;
    var car = player && player.mode === 'driving' && player.car;
    return !!(car && car.kind === 'parked' && car.entry &&
      car.entry.model === ENTRY.model && car.mesh);
  }

  function applyProfile() {
    var tuning = RC.data && RC.data.tuning && RC.data.tuning.car;
    if (!tuning) return null;
    var saved = { tuning: tuning, values: {} };
    for (var i = 0; i < PROFILE_KEYS.length; i++) {
      var key = PROFILE_KEYS[i];
      saved.values[key] = tuning[key];
      tuning[key] = PROFILE[key];
    }
    return saved;
  }

  function restoreProfile(saved) {
    if (!saved) return;
    for (var i = 0; i < PROFILE_KEYS.length; i++) {
      var key = PROFILE_KEYS[i];
      saved.tuning[key] = saved.values[key];
    }
  }

  function wrapCarUpdate() {
    var original = RC.car.update;
    RC.car.update = function (dt, input) {
      var active = riding();
      var saved = active ? applyProfile() : null;
      var state = RC.car.state;
      var stopReverse = !!(active && state && state.speed <= 0.2 && input &&
        input.brake);
      var mapped = input;
      if (stopReverse) {
        mapped = { steer: input.steer || 0, throttle: 0, brake: 0 };
      }
      if (active && RC.camera && typeof RC.camera.getMode === 'function' &&
          RC.camera.getMode() === 'cockpit' && typeof RC.camera.setMode === 'function') {
        RC.camera.setMode('chase');
      }
      try {
        original(dt, mapped);
        if (active && input && input.brake && state && state.speed < 0) state.speed = 0;
        /* A contact can cancel the speed that normally produces yaw. */
        if (active && state && state.contact && input && input.throttle &&
            input.steer && !input.brake) {
          state.heading -= input.steer * PROFILE.steerLowSpeed * dt;
        }
      } finally {
        restoreProfile(saved);
      }
    };
  }

  function leanOf(mesh) {
    return mesh && mesh.userData && mesh.userData.lean ? mesh.userData.lean : mesh;
  }

  function resetMesh(mesh) {
    if (!mesh) return;
    var lean = leanOf(mesh);
    if (lean) lean.rotation.z = 0;
    if (mesh.userData && mesh.userData.kickstand) {
      mesh.userData.kickstand.visible = true;
    }
    var wheels = mesh.userData && mesh.userData.wheels || [];
    for (var i = 0; i < wheels.length; i++) wheels[i].rotation.y = 0;
  }

  function updateVisuals(dt) {
    var mesh = riding() ? RC.player.state.car.mesh : null;
    if (mesh !== activeMesh) {
      resetMesh(activeMesh);
      activeMesh = mesh;
      leanAngle = 0;
      if (mesh && !mesh.parent && RC.core && RC.core.scene) {
        RC.core.scene.add(mesh);
      }
    }
    if (!mesh) return;
    if (!mesh.parent && RC.core && RC.core.scene) RC.core.scene.add(mesh);
    var lean = leanOf(mesh);
    if (mesh.userData && mesh.userData.kickstand) {
      mesh.userData.kickstand.visible = false;
    }

    var state = RC.car.state || {};
    mesh.rotation.x = 0;
    mesh.rotation.z = 0;
    mesh.rotation.y = state.heading;
    var speed = state.speed || 0;
    var steer = state.steer || 0;
    var amount = Math.min(1, Math.abs(speed) / 8);
    var target = -steer * 0.32 * amount * (speed < 0 ? -1 : 1);
    leanAngle += (target - leanAngle) * Math.min(1, Math.max(0, dt) * 6);
    lean.rotation.z = leanAngle;
    RC.player.poseRide(lean);

    var wheels = mesh.userData && mesh.userData.wheels || [];
    var steerVisual = -steer * 0.38 *
      (1 - 0.55 * Math.min(1, Math.abs(speed) / PROFILE.maxSpeed));
    for (var i = 0; i < wheels.length; i++) {
      wheels[i].rotation.y = wheels[i].userData.front ? steerVisual : 0;
    }
  }

  function wrapPlayerUpdate() {
    var original = RC.player.update;
    RC.player.update = function (dt) {
      original(dt);
      updateVisuals(dt);
    };
  }

  function withoutActiveMesh(fn) {
    var mesh = riding() ? RC.player.state.car.mesh : null;
    var parent = mesh && mesh.parent;
    if (!parent) return fn();
    parent.remove(mesh);
    try {
      return fn();
    } finally {
      parent.add(mesh);
    }
  }

  function wrapCamera() {
    var update = RC.camera.update;
    var snap = RC.camera.snap;
    RC.camera.update = function (dt, state) {
      return withoutActiveMesh(function () { return update(dt, state); });
    };
    RC.camera.snap = function (state) {
      return withoutActiveMesh(function () { return snap(state); });
    };
  }

  function install() {
    if (installed) return;
    installEntry();
    if (!RC.car || !RC.player || typeof RC.car.update !== 'function' ||
        typeof RC.player.update !== 'function') return;
    wrapCarUpdate();
    wrapPlayerUpdate();
    if (RC.camera && typeof RC.camera.update === 'function' &&
        typeof RC.camera.snap === 'function') wrapCamera();
    installed = true;
  }

  var api = {
    install: install,
    entry: ENTRY,
    profile: PROFILE,
    isRiding: riding,
    updateVisuals: updateVisuals,
    installed: function () { return installed; }
  };

  install();
  return api;
})();
