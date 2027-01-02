/* Real Car — js/lan/vehicle-condition.js: a vehicle of the town stays as
 * knocked about as it is when a friend takes it. Whoever has the vehicle
 * (the town, or from the first drive on its driver) says how it is (car.js
 * health.condition) whenever that changes, by the town's number for it; the
 * host passes it on, and tells whoever joins later. Everybody else puts
 * their copy into that state, whenever they come to draw one.
 *
 * On the wire 'wear' is [traffic id, condition as JSON, or '' for sound].
 *
 * RC.lanVehicleCondition = {
 *   init()
 *   update(dt)     say what has changed, dress the copies
 *   dress(mesh)    at once, as a copy is made
 *   netOf          (seat) -> the town's number of what that friend drives
 * } */
window.RC = window.RC || {};
RC.lanVehicleCondition = (function () {
  'use strict';

  var EVERY = 0.5;        /* s between looks */
  var LONGEST = 6000;     /* characters: more than any car can be knocked into */

  var said = new Map();   /* traffic id -> the condition as last heard or told */
  var since = 0;
  var wheel = null;       /* the town's vehicle this player last drove */

  var api = { init: init, update: update, dress: dress,
    netOf: function (seat) { return RC.lanVehicles.netOf(seat); } };

  function host() { return RC.lan.role === 'host'; }

  function put(mesh, text) {
    mesh.userData.wear = text;
    RC.car.health.restore(mesh, text ? JSON.parse(text) : null);
  }

  function dress(mesh) {
    var text = said.get(mesh.userData.net);
    if (text === undefined || mesh.userData.wear === text) return;
    /* a wreck keeps its own look */
    if (RC.car.health.condition(mesh) !== undefined) put(mesh, text);
  }

  /* ours to speak for: tell if it has changed */
  function tell(mesh) {
    var id = mesh.userData.net;
    if (!id) return;
    /* a copy we have only now come by is dressed before we judge it */
    if (mesh.userData.wear === undefined) dress(mesh);
    var now = RC.car.health.condition(mesh);
    if (now === undefined) return;               /* burning: told elsewhere */
    var text = now ? JSON.stringify(now) : '';
    mesh.userData.wear = text;
    if (text === (said.get(id) || '')) return;
    said.set(id, text);
    RC.lan.send('wear', [id, text]);
  }

  function update(dt) {
    if (!RC.lan || !RC.lan.id) return;
    since += dt;
    if (since < EVERY) return;
    since = 0;
    var ps = RC.player.state;
    if (ps.mode === 'driving' && ps.car && ps.car.mesh && ps.car.mesh.userData.net) wheel = ps.car.mesh;
    if (wheel && !wheel.parent) wheel = null;
    if (wheel) tell(wheel);
    RC.traffic.vehicles.forEach(function (v) {
      if (v.mesh === wheel) return;
      if (host()) tell(v.mesh);
      else dress(v.mesh);
    });
    if (RC.lanVehicles && RC.lanVehicles.meshes) RC.lanVehicles.meshes(function (mesh) {
      if (mesh !== wheel) dress(mesh);
    });
  }

  function valid(d) {
    if (!Array.isArray(d) || d.length !== 2 || !Number.isSafeInteger(d[0]) || d[0] <= 0 ||
        typeof d[1] !== 'string' || d[1].length > LONGEST) return null;
    if (!d[1]) return d;
    try { return RC.car.health.isCondition(JSON.parse(d[1])) ? d : null; }
    catch (e) { return null; }
  }

  function init() {
    var lan = RC.lan;
    /* the text, and the message round it with its quotes escaped */
    lan.define('wear', { valid: valid, long: LONGEST * 1.5 });
    lan.on('wear', function (d, from) {
      if (host()) {
        if (api.netOf(from) !== d[0]) return;    /* only its driver may say */
        said.set(d[0], d[1]);
        lan.send('wear', d);
      } else if (from === 1) said.set(d[0], d[1]);
    });
    lan.on('join', function (seat) {
      if (!host()) return;
      said.forEach(function (text, id) { if (text) lan.send('wear', [id, text], seat); });
    });
    lan.on('welcome', function () { said.clear(); wheel = null; });
  }

  return api;
})();
