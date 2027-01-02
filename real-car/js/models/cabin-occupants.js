/* Real Car — js/models/cabin-occupants.js: where everybody sits in a car,
 * taken from the car's own fitted cabin rather than guessed at.
 *
 * A car that carries friends gets its real interior fitted lazily, the way
 * a driver entering fits his own (js/models/fleet-cabins.js, firetruck-cabin.js,
 * fitted-cabin.js): the fire engine's cab, a road car's family cabin, or the
 * packed sedan's fitted cockpit. Ghosts are other players' cars, so no
 * first-person driver body is built into them — the friend himself is drawn
 * in the seat (js/lan/world.js).
 *
 * RC.models.cabinOccupants = {
 *   fit(root)             the car's cabin record, fitted now if it has none
 *   of(root)              the cabin record, or null
 *   eye(root, seat)       where the eyes of `seat` are, in the car root's own
 *                         frame (camera.js applies the car's pose to it);
 *                         seat 0 the driver, 1 front right, 2 rear left,
 *                         3 rear right
 *   place(root, seat)     { point, frame, rim, pedals } to pose a figure in
 *                         `seat` with js/models/drive-by-arm.js sit(); point
 *                         and rim are in frame's own coordinates
 *   side(seat)            the door to board by: -1 left, +1 right
 *   dispose(root)         give the fitted cabin back when the car goes
 * }
 * Emergency rear seats come from emergency-seats.js. Any other seat without
 * a drawn cushion has no anchor: callers keep the old offsets from the
 * driver's seat, so a host can still seat three passengers anywhere.
 */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.cabinOccupants = (function () {
  'use strict';

  var V = THREE.Vector3;
  var records = new WeakMap();
  var HEELS_AHEAD = 0.6;   /* of a back seat's cushion, to its footwell anchor */

  /* model frame -> car root frame, through whatever packs the model */
  function toRoot(root, model, v) {
    var out = v.clone();
    for (var node = model; node && node !== root; node = node.parent) {
      if (node.matrixAutoUpdate) node.updateMatrix();
      out.applyMatrix4(node.matrix);
    }
    return out;
  }

  function wrap(root, kind, model, cabin, fitted) {
    var rec = { kind: kind, root: root, model: model, cabin: cabin, fitted: fitted,
      emergency: kind === 'firetruck' ? cabin.emergency : fitted && fitted.emergency,
      gauges: kind === 'firetruck' ? cabin.gauges : fitted && fitted.gauges };
    records.set(root, rec);
    return rec;
  }

  function fit(root) {
    if (!root) return null;
    var seen = records.get(root);
    if (seen) return seen;
    var M = RC.models;
    /* a cabin somebody else fitted already (a driver entering his car) */
    if (M.firetruckCabin && M.firetruckCabin.of(root)) {
      var fc = M.firetruckCabin.of(root);
      return wrap(root, 'firetruck', fc.frame, fc, null);
    }
    if (M.fleetCabins && M.fleetCabins.of(root)) {
      var fl = M.fleetCabins.of(root);
      return wrap(root, 'fleet', fl.model, fl, fl.fitted);
    }
    if (root.name === 'fire-truck' && M.firetruckCabin) {
      var cab = M.firetruckCabin.fit(root);
      if (cab) return wrap(root, 'firetruck', cab.frame, cab, null);
    }
    /* only road cars with a known family take a family cabin; the packed
     * sedan of one's own keeps the cockpit car.js fitted into it */
    if (M.fleetCabins && root.name !== 'player_sedan' && root.name !== 'player-car' &&
        M.fleetCabins.family(root)) {
      var fleet = M.fleetCabins.fit(root);
      if (fleet) return wrap(root, 'fleet', fleet.model, fleet, fleet.fitted);
    }
    /* the starter car. One's own already carries the cockpit car.js fitted;
     * another player's gets the same one, without his first-person body —
     * he himself is drawn in the seat */
    if (RC.fittedCabin && (root.name === 'player_sedan' || root.name === 'player-car')) {
      if (root.name === 'player_sedan') {
        if (root.userData.unmerge) root.userData.unmerge();
        if (M.sedanParts) M.sedanParts.attach(root);
      }
      var door = root.getObjectByName('doorLeft');
      var model = door && door.parent;
      if (model) {
        var fitted = RC.fittedCabin.fit(model, { driver: false });
        if (fitted) return wrap(root, 'fitted', model, null, fitted);
      }
    }
    return null;
  }

  function of(root) { return (root && records.get(root)) || null; }

  /* the cushion tops drawn in a family cabin's equipment, left to right;
   * measured once — the equipment never moves inside the car */
  function benches(rec) {
    if (rec.bench) return rec.bench;
    var found = [];
    if (rec.fitted && rec.fitted.group) {
      rec.model.updateWorldMatrix(true, true);
      rec.fitted.group.traverse(function (o) {
        if (!o.isMesh || !/rear-(seat-)?cushion/.test(o.name || '')) return;
        var box = new THREE.Box3().setFromObject(o);
        var c = box.getCenter(new V());
        c.y = box.max.y;
        found.push(rec.model.worldToLocal(c));
      });
      found.sort(function (a, b) { return a.x - b.x; });
    }
    return rec.bench = found;
  }

  /* the drawn seats of a fitted cockpit, left to right: the driver's group
   * sits at x 0, the passenger's is shifted right. What a figure sits on is
   * the cushion's centre, which the seat anchors do not always name. */
  function drawnSeats(rec) {
    if (rec.seats) return rec.seats;
    var found = [];
    if (rec.fitted && rec.fitted.group) {
      rec.model.updateWorldMatrix(true, true);
      rec.fitted.group.traverse(function (o) {
        if (o.name !== 'cockpit-seat') return;
        var box = new THREE.Box3().setFromObject(o);
        var c = box.getCenter(new V());
        found.push({ gx: o.position.x, c: rec.model.worldToLocal(c) });
      });
      found.sort(function (a, b) { return a.gx - b.gx; });
    }
    return rec.seats = found;
  }

  /* a back seat's cushion: the packed starter car's own, or the one drawn
   * in a family cabin */
  function rear(rec, seat) {
    if (rec.kind === 'fitted') {
      var own = RC.models.sedanParts.rear;
      return new V(side(seat) * own.x, own.y, own.z);
    }
    var bench = benches(rec);
    if (bench.length > 1) return bench[seat === 2 ? 0 : 1].clone();
    if (!bench.length) return null;
    var c = bench[0].clone();
    c.x += side(seat) * 0.33;
    return c;
  }

  /* where the heels go, as drive-by-arm.js takes its pedals: a back seat has
   * its own footwell just before it, the front seats the driver's */
  function footwell(rec, seat, at) {
    var p = rec.fitted && rec.fitted.anchors.pedals;
    if (seat > 1) {
      var floor = rec.kind === 'fitted' ? RC.models.sedanParts.rear.floor + 0.08 : p.y;
      return new V(at.x + 0.07, floor, at.z - HEELS_AHEAD);
    }
    return rec.kind === 'fleet' && p ? new V(p.x, p.y, p.z) : null;
  }

  /* the seat's cushion, eye and rim, all in the model's frame; null when the
   * car draws no cushion for that seat */
  function anchors(rec, seat) {
    var M = RC.models, a;
    if (rec.emergency && seat > 1) return rec.emergency.anchors(rec.model, seat);
    if (rec.kind === 'firetruck') {
      if (seat > 1) return null;                     /* the cab seats two */
      var at = M.firetruckCabin.point(rec.root, rec.model, seat === 1 ? 1 : -1);
      if (!at) return null;
      var g = rec.cabin.group ? rec.cabin.group.position : new V();
      var eye = rec.cabin.eye.position.clone().add(g);
      if (seat === 1) eye.x = 2 * g.x - eye.x;       /* across the cab centre */
      return { at: at, eye: eye, rim: null };
    }
    a = rec.fitted.anchors;
    var seats = drawnSeats(rec);
    if (seat === 0) return { at: new V(a.seat.x, a.seat.y, a.seat.z),
      eye: new V(a.eye.x, a.eye.y, a.eye.z),
      rim: { x: a.rim.x, y: a.rim.y, z: a.rim.z, r: M.cockpit.rim.r, tilt: M.cockpit.rim.tilt } };
    if (seat === 1) {
      var drawn = seats.length > 1 ? seats[1].c : null;
      if (!drawn) return null;
      var dx = drawn.x - a.seat.x, dz = drawn.z - a.seat.z;
      return { at: new V(drawn.x, a.seat.y, drawn.z),
        eye: new V(a.eye.x + dx, a.eye.y, a.eye.z + dz), rim: null };
    }
    var c = rear(rec, seat);
    if (!c) return null;
    var up = a.eye.y - a.seat.y;                     /* eye above the cushion */
    return { at: c.clone(), eye: new V(c.x, c.y + up, c.z), rim: null };
  }

  /* where the eyes of `seat` are, in the car root's own frame; null when
   * the car has no cabin and no anchor for that seat */
  function eye(root, seat) {
    var rec = of(root) || fit(root);
    if (!rec) return null;
    var a = anchors(rec, seat);
    if (!a) return null;
    var e = toRoot(root, rec.model, a.eye), out = { x: e.x, y: e.y, z: e.z };
    if (a.yaw) out.yaw = -a.yaw;       /* camera yaw turns opposite Object3D yaw */
    return out;
  }

  /* the cushion and wheel of `seat` for posing a figure in it; point and rim
   * are in frame's coordinates, as drive-by-arm.js sit() takes them */
  function place(root, seat) {
    var rec = of(root) || fit(root);
    if (!rec) return null;
    var M = RC.models;
    if (seat === 0 && rec.kind === 'fleet') return M.fleetCabins.place(root);
    if (seat === 0 && rec.kind === 'firetruck') return M.firetruckCabin.place(root);
    var a = anchors(rec, seat);
    if (!a) return null;
    return { point: a.at, frame: a.frame || rec.model, rim: a.rim,
      pedals: a.pedals || footwell(rec, seat, a.at) };
  }

  function access(root, seat) {
    var rec = of(root) || fit(root);
    return rec && rec.emergency && seat > 1 ? rec.emergency.access(root, rec.model, seat) : null;
  }

  function side(seat) { return seat === 2 ? -1 : 1; }

  function dispose(root) {
    var rec = records.get(root);
    if (!rec) return;
    records.delete(root);
    var M = RC.models;
    if (rec.kind === 'firetruck' && M.firetruckCabin) M.firetruckCabin.dispose(root);
    else if (rec.kind === 'fleet' && M.fleetCabins) M.fleetCabins.dispose(root);
    else if (rec.kind === 'fitted' && RC.fittedCabin) RC.fittedCabin.dispose(rec.model);
  }

  return { fit: fit, of: of, eye: eye, place: place, access: access, side: side, dispose: dispose };
})();
