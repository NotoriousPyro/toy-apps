/* Real Car — the running gear the workshop shows on the car while it looks
 * at the tyres, the suspension or the exhaust: tread and sidewall on each
 * wheel, a spring and damper behind each wheel, the ride height a kit
 * stands at, and the exhaust hardware at the tail. Everything is built for
 * the visit only, on the driven car's own nodes, and taken off when the
 * visit ends, the slot changes or another car drives in; a rejected pick
 * or a cancellation therefore restores the original appearance at once.
 * What is hidden behind bodywork is revealed with a local cutaway: the
 * panels round it turn to glass, with the car's own materials cloned so
 * nothing shared is changed.
 *
 * RC.models.workshopRunningGear.update(dt, mesh, state)   every frame
 *   mesh   the driven car, or null
 *   state  RC.workshop.state(): open, slot, fitted, proposed, settings, car
 * RC.models.workshopRunningGear.close()
 * Also shared with js/models/workshop-drivetrain.js: wheels, shell,
 * outlets, shown, tunes and builder.
 *
 * The ride height a candidate kit stands at is laid on top of what the
 * driving code (js/car.js) already does with the fitted one: the body
 * drops and the wheels stay on the floor, the same heave car.js applies,
 * added after its per-frame write so nothing accumulates.
 */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.workshopRunningGear = (function () {
  'use strict';

  var STOCK = { x: 1.8, z: 4.5, height: 1.45 };
  /* tread and sidewall per tyre: rim as a share of the radius (a bigger
     rim is a shorter sidewall), block rows across the tread and columns
     around it, how deep they stand, and how wide the tyre grows */
  var TREAD = {
    stock: { rim: 0.50, rows: 2, cols: 20, depth: 0.008, wide: 1.00 },
    road: { rim: 0.62, rows: 4, cols: 24, depth: 0.012, wide: 1.04 },
    sports: { rim: 0.70, rows: 3, cols: 16, depth: 0.018, wide: 1.10 },
    /* nearly no tread: a slick with one centre groove */
    race: { rim: 0.76, rows: 0, cols: 0, depth: 0, wide: 1.16 }
  };
  var SPRING = { stock: 'steel', 'suspension-sports': 'yellow', 'suspension-race': 'red' };
  var EXHAUST = {
    stock: { tip: 1.0, tipLen: 0.07, pipe: 0.030, can: 0.055, canLen: 0.22 },
    sports: { tip: 1.3, tipLen: 0.11, pipe: 0.038, can: 0.085, canLen: 0.34 },
    /* a straight pipe: no can, and a heat-blued mouth */
    race: { tip: 1.5, tipLen: 0.15, pipe: 0.046, can: 0, canLen: 0 }
  };
  /* what turns to glass for each slot, to show what is behind it */
  var CUTAWAY = { suspension: 'body+wheel', transmission: 'body+wheel', exhaust: 'body',
    flywheel: 'body+wheel', clutch: 'body+wheel', differential: 'body+wheel', pads: 'body+wheel', brakes: 'body+wheel' };

  /* the disc and caliper a brake level hangs on one wheel: the disc as a
     share of the tyre radius and its width, the caliper's material, and
     the venting and drilling that read at part-view distance */
  var BRAKE = {
    stock: { disc: 0.52, wide: 0.020, caliper: 'cast', vents: false, drilled: false },
    sports: { disc: 0.60, wide: 0.026, caliper: 'red', vents: true, drilled: false },
    race: { disc: 0.66, wide: 0.032, caliper: 'brass', vents: true, drilled: true }
  };

  /* how much of that glass is left to see: what stands in front of the
     hardware is several panels deep */
  var BODY_GLASS = 0.12, WHEEL_GLASS = 0.22;
  /* the lamp under the car, on this hardware only: no daylight gets there */
  var UNDER_LAMP = 2.4;

  var now = null;

  function material(name) {
    return RC.models.workshopEngine.material(name);
  }

  /* ---- the car's own anatomy, in its own metres (-Z ahead, y up) ---- */

  function localOf(mesh, node) {
    mesh.updateWorldMatrix(true, true);
    return mesh.worldToLocal(node.getWorldPosition(new THREE.Vector3()));
  }

  /* Packed cars mark a separate spinning group; road-car pivots spin themselves. */
  function wheels(mesh) {
    var out = [];
    if (!mesh || !mesh.traverse) return out;
    mesh.traverse(function (n) {
      if (!n.userData || !n.userData.radius ||
          !n.userData.spin && n.userData.front === undefined) return;
      var p = localOf(mesh, n);
      out.push({ node: n, spin: n.userData.spin || n, radius: n.userData.radius,
        axle: n.userData.axle, side: n.userData.side, x: p.x, y: p.y, z: p.z });
    });
    return out;
  }

  /* the body node the driving code lowers and tilts: his own car's tilt
     group, or a taken car's painted shell (the same condition js/car.js
     uses, so the preview moves exactly what the road moves) */
  function shell(mesh) {
    if (!mesh) return null;
    var ext = mesh.getObjectByName && mesh.getObjectByName('car-exterior');
    if (ext && ext.parent) return ext.parent;
    var list = wheels(mesh);
    if (list.length === 4 && list[0].node.parent && list[0].node.parent.userData.paint) {
      return list[0].node.parent;
    }
    return null;
  }

  /* the tailpipe mouths the model marks, in the car's metres */
  function outlets(mesh) {
    var out = [];
    if (!mesh || !mesh.traverse) return out;
    mesh.traverse(function (n) {
      if (n.name !== 'exhaust-outlet') return;
      var p = localOf(mesh, n);
      out.push({ x: p.x, y: p.y, z: p.z, radius: n.userData.radius || 0.045 });
    });
    if (!out.length) {
      var size = mesh.userData && mesh.userData.size || STOCK;
      [-1, 1].forEach(function (s) {
        out.push({ x: s * size.x * 0.22, y: 0.26, z: size.z * 0.46, radius: 0.045 });
      });
    }
    return out;
  }

  /* the parts on trial: the proposed map while a candidate is picked,
     otherwise what is fitted */
  function shown(state) {
    var p = state && state.proposed, f = state && state.fitted || {};
    return p && Object.keys(p).length ? p : f;
  }

  /* what the fitted parts and the parts on trial do to the ride height */
  function tunes(state) {
    var tc = RC.tuningChassis;
    if (!tc) return null;
    var settings = state.settings || {};
    return { fitted: tc.of(state.fitted, settings), shown: tc.of(shown(state), settings) };
  }

  /* ---- geometry, binned per material and merged, as the engine bay does ---- */

  function builder(resolve) {
    var bins = {};
    function put(name, geometry, x, y, z, rx, ry, rz) {
      var g = geometry.index ? geometry.toNonIndexed() : geometry;
      g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x || 0, y || 0, z || 0),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(rx || 0, ry || 0, rz || 0)),
        new THREE.Vector3(1, 1, 1)));
      (bins[name] = bins[name] || []).push(g);
    }
    function box(name, w, h, d, x, y, z, rx, ry, rz) {
      put(name, new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz);
    }
    function can(name, r, h, x, y, z, rx, rz, sides, r2) {
      put(name, new THREE.CylinderGeometry(r2 === undefined ? r : r2, r, h, sides || 18),
        x, y, z, rx, 0, rz);
    }
    function pipe(name, r, points) {
      var curve = new THREE.CatmullRomCurve3(points.map(function (p) {
        return new THREE.Vector3(p[0], p[1], p[2]);
      }));
      put(name, new THREE.TubeGeometry(curve, points.length * 8, r, 8, false));
    }
    function group(name, meshPrefix) {
      var g = new THREE.Group();
      g.name = name;
      Object.keys(bins).forEach(function (key) {
        var positions = [], normals = [];
        bins[key].forEach(function (geo) {
          Array.prototype.push.apply(positions, geo.attributes.position.array);
          Array.prototype.push.apply(normals, geo.attributes.normal.array);
          geo.dispose();
        });
        var merged = new THREE.BufferGeometry();
        merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        merged.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
        /* Light only this visit's hardware, never the shared bay or paint. */
        var source = resolve(key), local = source.clone();
        local.emissiveIntensity = (source.emissiveIntensity === undefined ? 1 : source.emissiveIntensity) * UNDER_LAMP;
        var mesh = new THREE.Mesh(merged, local);
        mesh.name = (meshPrefix || name) + '-' + key;
        mesh.userData.workshopHardware = true;
        mesh.userData.ownMaterial = true;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        g.add(mesh);
      });
      return g;
    }
    return { put: put, box: box, can: can, pipe: pipe, group: group };
  }

  /* ---- the hardware itself ---- */

  function tyreLevel(partId) {
    return { 'tyres-road': 'road', 'tyres-sports': 'sports', 'tyres-race': 'race' }[partId] || 'stock';
  }

  function brakeLevel(partId) {
    return { 'brakes-sports': 'sports', 'brakes-race': 'race' }[partId] || 'stock';
  }

  function padLevel(partId) {
    return { 'pads-sports': 'sports', 'pads-race': 'race' }[partId] || 'stock';
  }

  /* the disc on the wheel's spinning part and the caliper on its pivot, so
     the disc turns and the caliper stays; the pads' compound colours the
     caliper, the kit sizes the disc */
  function brakeHardware(w, discLevel, pads) {
    var B = BRAKE[discLevel] || BRAKE.stock, P = BRAKE[pads] || BRAKE.stock;
    var R = w.radius, Rd = R * B.disc, wide = B.wide;
    var b = builder(material);
    /* two faces with the dark of the vents between them */
    [-1, 1].forEach(function (s) {
      b.can('steel', Rd, wide * 0.34, s * wide * 0.33, 0, 0, 0, Math.PI / 2, 24);
    });
    b.can(B.vents ? 'black' : 'cast', Rd * 0.86, wide * 0.4, 0, 0, 0, 0, Math.PI / 2, 20);
    b.can('cast', Rd * 0.2, wide * 1.3, 0, 0, 0, 0, Math.PI / 2, 12);
    if (B.drilled) {
      for (var i = 0; i < 10; i++) {
        var a = i / 10 * Math.PI * 2;
        b.can('black', 0.006, wide * 1.1, 0, Math.cos(a) * Rd * 0.78, Math.sin(a) * Rd * 0.78,
          0, Math.PI / 2, 6);
      }
    }
    var disc = b.group('workshop-brake-disc');
    w.spin.add(disc);
    /* the caliper straddles the disc's edge at the top rear; like the
       springs it stands in the car's own metres, so any wheel model takes
       it, and it does not spin with the disc */
    var c = builder(material);
    var reach = Rd * 0.97, cw = Math.max(wide * 2.4, 0.05);
    c.box(P.caliper, cw, Rd * 0.30, Rd * 0.20, 0, reach * 0.80, reach * 0.52, 0.55, 0, 0);
    c.box('black', cw * 0.7, Rd * 0.16, Rd * 0.10, 0, reach * 0.86, reach * 0.40, 0.55, 0, 0);
    c.can('steel', 0.008, cw * 1.1, 0, reach * 0.72, reach * 0.60, 0, Math.PI / 2, 6);
    var caliper = c.group('workshop-brake-caliper');
    caliper.position.set(w.x, w.y, w.z);
    now.mesh.add(caliper);
    return [disc, caliper];
  }

  /* tread band, blocks and a bigger rim on one wheel's spinning part */
  function tread(w, level) {
    var t = TREAD[level] || TREAD.stock;
    var b = builder(material);
    var R = w.radius, band = R * 0.65 * t.wide, rimR = R * t.rim;
    var face = R * 0.325;                 /* the tyre's own half width */
    /* the rim face: an alloy ring from under the hub out to the rim
       radius, so a bigger rim reads as a shorter sidewall and the
       wheel's own hub stays visible in the middle */
    var hubR = R * 0.5;
    if (rimR > hubR + 0.004) {
      [-1, 1].forEach(function (s) {
        b.put('alloy', new THREE.RingGeometry(hubR, rimR, 24, 1),
          s * (face + 0.004), 0, 0, 0, s * Math.PI / 2, 0);
      });
    }
    if (level === 'race') {
      /* a slick: two half bands with the centre groove between them */
      [-1, 1].forEach(function (s) {
        b.put('rubber', new THREE.CylinderGeometry(R + 0.004, R + 0.004, band * 0.44, 24, 1, true),
          s * band * 0.27, 0, 0, 0, 0, Math.PI / 2);
      });
    } else {
      b.put('rubber', new THREE.CylinderGeometry(R + 0.004, R + 0.004, band, 24, 1, true),
        0, 0, 0, 0, 0, Math.PI / 2);
      var rowW = band / t.rows, circ = 2 * Math.PI * (R + 0.004);
      for (var r = 0; r < t.rows; r++) {
        for (var c = 0; c < t.cols; c++) {
          var a = (c + (r % 2) * 0.5) / t.cols * Math.PI * 2;
          var out = R + 0.004 + t.depth * 0.25;
          b.box('rubber', rowW * 0.62, t.depth, circ / t.cols * 0.55,
            -band / 2 + rowW * (r + 0.5), Math.cos(a) * out, Math.sin(a) * out,
            a, 0, 0);
        }
      }
    }
    var g = b.group('workshop-tread');
    w.spin.add(g);
    return g;
  }

  /* a coil-over behind one wheel: spring round the damper, standing on
     the hub and reaching up under the arch; the group grows upward from
     its origin so a per-frame scale.y compresses it against the body */
  function spring(w, tune, level) {
    var b = builder(material);
    var L0 = 0.60 - w.radius * 0.92, coilR = 0.05;
    var wire = 0.010 * Math.sqrt(tune.spring || 1);
    var coils = Math.max(4, Math.round(6 / (tune.spring || 1)));
    var pts = [], steps = coils * 12;
    for (var i = 0; i <= steps; i++) {
      var t = i / steps, a = t * coils * Math.PI * 2;
      pts.push([Math.cos(a) * coilR, t * L0, Math.sin(a) * coilR]);
    }
    b.pipe(SPRING[level] || SPRING.stock, wire, pts);
    /* the damper inside the coil */
    b.can('cast', 0.026 * (tune.damping || 1), L0 * 0.5, 0, L0 * 0.25, 0, 0, 0, 14);
    b.can('steel', 0.011, L0 * 0.55, 0, L0 * 0.72, 0, 0, 0, 10);
    b.can('black', 0.034, 0.02, 0, 0.01, 0, 0, 0, 12);
    var g = b.group('workshop-spring');
    g.position.set(w.x * 0.62, w.radius * 0.92, w.z);
    g.userData.workshopHardware = true;
    g.userData.length = L0;
    now.mesh.add(g);
    return g;
  }

  /* the exhaust from the mouths forward under the floor */
  function exhaust(level) {
    var e = EXHAUST[level] || EXHAUST.stock;
    var b = builder(material);
    var size = now.mesh.userData && now.mesh.userData.size || STOCK;
    outlets(now.mesh).forEach(function (o) {
      var tipR = o.radius * e.tip;
      b.can('steel', tipR, e.tipLen, o.x, o.y, o.z - e.tipLen / 2 + 0.02, Math.PI / 2, 0, 18);
      /* the dark of the pipe inside the tip's rim, or it reads as a plug */
      b.put('black', new THREE.CircleGeometry(tipR * 0.82, 18), o.x, o.y, o.z + 0.021);
      if (level === 'race') {
        b.put('heat', new THREE.TorusGeometry(tipR, 0.008, 8, 20), o.x, o.y, o.z + 0.015);
      }
      b.pipe('cast', e.pipe, [
        [o.x, o.y - 0.01, o.z - e.tipLen],
        [o.x * 0.8, 0.24, o.z - e.tipLen - 0.25],
        [o.x * 0.4, 0.23, size.z * 0.1],
        [0, 0.23, -size.z * 0.1]
      ]);
    });
    if (e.canLen) {
      b.can('cast', e.can, e.canLen, 0, 0.22, size.z * 0.2, Math.PI / 2, 0, 16);
      b.can('steel', e.pipe, 0.06, 0, 0.22, size.z * 0.2 - e.canLen / 2 - 0.03, Math.PI / 2, 0, 10);
    }
    var g = b.group('workshop-exhaust');
    now.mesh.add(g);
    return g;
  }

  /* ---- the local cutaway: bodywork to glass, materials cloned ---- */

  function glassify(mesh, opacity) {
    var entry = { mesh: mesh, material: mesh.material, shadow: mesh.castShadow, clones: [] };
    var fade = function (m) {
      var c = m.clone();
      c.transparent = true;
      c.opacity = opacity;
      c.depthWrite = false;
      entry.clones.push(c);
      return c;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(fade) : fade(mesh.material);
    mesh.castShadow = false;
    return entry;
  }

  function clearFade() {
    if (!now || !now.faded) return;
    now.faded.forEach(function (e) {
      e.mesh.material = e.material;
      e.mesh.castShadow = e.shadow;
      e.clones.forEach(function (c) { c.dispose(); });
    });
    now.faded = [];
    now.fadedWheel = null;
  }

  /* mode: null, 'body', or 'body+wheel' (the wheel nearest the camera) */
  function cutaway(mode) {
    if (!now) return;
    var want = mode || null;
    var cam = RC.camera && RC.camera.camera;
    var near = null;
    if (want === 'body+wheel' && cam) {
      var best = Infinity;
      now.wheels.forEach(function (w) {
        var p = w.node.getWorldPosition(new THREE.Vector3());
        var d = p.distanceToSquared(cam.position);
        if (d < best) { best = d; near = w; }
      });
    }
    if (now.fadeMode === want && now.fadedWheel === near) return;
    clearFade();
    now.fadeMode = want;
    now.fadedWheel = near;
    if (!want || !now.shell) return;
    var pivots = now.wheels.map(function (w) { return w.node; });
    function underWheel(o) {
      for (var p = o.parent; p; p = p.parent) {
        if (pivots.indexOf(p) >= 0) return true;
        if (p === now.shell) return false;
      }
      return false;
    }
    now.shell.traverse(function (o) {
      if (!o.isMesh || o.userData.workshopHardware || o.name === 'contact-shadow') return;
      if (underWheel(o)) return;
      now.faded.push(glassify(o, BODY_GLASS));
    });
    if (near) {
      near.spin.traverse(function (o) {
        if (o.isMesh && !o.userData.workshopHardware) now.faded.push(glassify(o, WHEEL_GLASS));
      });
    }
  }

  /* ---- the visit ---- */

  function remove(group) {
    if (!group) return;
    if (group.parent) group.parent.remove(group);
    group.traverse(function (o) {
      if (!o.isMesh) return;
      o.geometry.dispose();
      if (o.userData.ownMaterial) o.material.dispose();
    });
  }

  function clearHardware() {
    if (!now) return;
    now.groups.forEach(remove);
    now.groups = [];
    now.springs = [];
    now.stood.forEach(function (s) { s.node.rotation.copy(s.was); });
    now.stood = [];
    now.hidden.forEach(function (o) { o.visible = true; });
    now.hidden = [];
    clearFade();
    now.fadeMode = null;
    now.key = null;
  }

  function close() {
    if (!now) return;
    clearHardware();
    now = null;
  }

  function springKey(state, parts) {
    var t = tunes(state);
    if (!t) return '';
    return (parts.suspension || '') + ':' + t.shown.spring.toFixed(2) + ':' + t.shown.damping.toFixed(2);
  }

  function rebuild(state, parts, key) {
    clearHardware();
    now.key = key;
    var slot = state.slot;
    if (slot === 'tyres') {
      var level = tyreLevel(parts.tyres);
      now.wheels.forEach(function (w) { now.groups.push(tread(w, level)); });
    } else if (slot === 'suspension') {
      var t = tunes(state);
      var tune = t ? t.shown : { spring: 1, damping: 1 };
      now.wheels.forEach(function (w) {
        var g = spring(w, tune, parts.suspension || 'stock');
        now.groups.push(g);
        now.springs.push(g);
      });
    } else if (slot === 'exhaust') {
      now.mesh.traverse(function (o) {
        if (o.name === 'exhaust-tips' && o.visible) { o.visible = false; now.hidden.push(o); }
      });
      var exLevel = { 'exhaust-sports': 'sports', 'exhaust-race': 'race' }[parts.exhaust] || 'stock';
      now.groups.push(exhaust(exLevel));
    } else if (slot === 'pads' || slot === 'brakes') {
      var discLevel = brakeLevel(parts.brakes);
      var pads = padLevel(parts.pads) === 'stock' ? discLevel : padLevel(parts.pads);
      now.wheels.forEach(function (w) {
        /* the model's own disc and caliper make way for the visit's */
        var own = [];
        w.node.traverse(function (o) {
          if (o.name === 'wheel-disc' || o.name === 'wheel-caliper') own.push(o);
        });
        own.forEach(function (o) { if (o.visible) { o.visible = false; now.hidden.push(o); } });
        brakeHardware(w, discLevel, pads).forEach(function (g) { now.groups.push(g); });
      });
    }
    var family = RC.tuningParts && RC.tuningParts.family(slot);
    if (family && family.hardware && parts[slot]) {
      /* parts: the candidate map, so a family with levels knows which
       * one to draw (js/parts/cage.js); older families ignore it */
      var fitted = family.hardware(state.settings || {}, builder(material), now, parts);
      now.mesh.add(fitted);
      now.groups.push(fitted);
    }
    if (family && family.stance && parts[slot]) {
      var setup = RC.tuningChassis.of(parts, state.settings || {}).setup;
      now.wheels.forEach(function (w) { stand(w.node, family.stance(setup, w)); });
    }
    cutaway(cutawayOf(slot));
  }

  /* lean and turn a wheel, whatever angle it stopped spinning at */
  function stand(node, stance) {
    now.stood.push({ node: node, was: node.rotation.clone() });
    node.rotation.reorder('YXZ');
    node.rotation.z = stance.lean;
    node.rotation.y += stance.turn;
  }

  function cutawayOf(slot) {
    var family = RC.tuningParts && RC.tuningParts.family(slot);
    return CUTAWAY[slot] || family && family.cutaway || null;
  }

  /* per frame: the candidate's ride height on top of the fitted one, the
     springs compressed to it, and the cutaway following the camera */
  function pose(state) {
    var t = tunes(state);
    if (t && now.shell) {
      /* heave, as js/car.js means it: positive lowers the body */
      var d = ((t.fitted.front + t.fitted.rear) - (t.shown.front + t.shown.rear)) / 2;
      if (Math.abs(d) > 0.0005) {
        now.shell.position.y -= d;
        var interior = now.mesh.getObjectByName('car-interior');
        if (interior) interior.position.y -= d;
        now.wheels.forEach(function (w) { w.node.position.y += d; });
      }
      var drop = -(t.shown.front + t.shown.rear) / 2;
      now.springs.forEach(function (g) {
        var L0 = g.userData.length;
        var len = Math.max(L0 * 0.45, Math.min(L0 * 1.15, L0 - drop));
        g.scale.y = len / L0;
      });
    }
    cutaway(cutawayOf(state.slot));
  }

  function update(dt, mesh, state) {
    var car = state && state.mesh || mesh;
    if (!state || !state.open || !car || !RC.models.workshopEngine || !RC.tuningChassis) {
      if (now) close();
      return;
    }
    if (now && now.mesh !== car) close();
    if (!now) {
      now = { mesh: car, wheels: wheels(car), shell: shell(car), groups: [], springs: [],
        stood: [], hidden: [], faded: [], fadedWheel: null, fadeMode: null, key: null };
    }
    var parts = shown(state);
    var key = state.slot + '|' + (parts.tyres || '') + '|' + springKey(state, parts) + '|' +
      (parts.exhaust || '') + '|' + (parts.pads || '') + '|' + (parts.brakes || '');
    var family = RC.tuningParts && RC.tuningParts.family(state.slot);
    if (family) key += '|' + (parts[state.slot] || '') + '|' + JSON.stringify(state.settings);
    if (key !== now.key) rebuild(state, parts, key);
    pose(state);
  }

  return { update: update, close: close, wheels: wheels, shell: shell, outlets: outlets,
    shown: shown, tunes: tunes, builder: builder, material: material };
})();
