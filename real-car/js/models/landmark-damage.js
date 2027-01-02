/* Real Car — js/models/landmark-damage.js: the glass of the hospital and the
 * airport, and the canopy over the hospital's emergency entrance. The canopy
 * stands on its own: its columns break one by one, a half of the roof comes
 * down when both its columns are gone or a burst is strong enough, and the
 * sign and lamps go with either half.
 *
 * RC.models.landmarkDamage.windows(name)  glazing modelled as its own parts,
 *     in the building's frame (painted windows are read off the walls)
 * For a hospital (building-damage.js, car.js):
 * .posts(body) -> [{ x, z, r, joules, gone }] the columns, in its own frame
 * .gone(body, i)   .strike(body, i, joules, dir) -> the J it took, or 0
 * .blast(body, point, radius, joules)  .reaches(body, point, radius)
 * .standing(body, name)  'roofL', 'roofR', 'sign', 'lamps' or 'column0'-'3'
 * .update(dt)  what is falling       .clear(body)  stands it up again */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.landmarkDamage = (function () {
  'use strict';

  function pane(x, y, z, nx, nz, w, h) {
    return { x: x, y: y, z: z, nx: nx, nz: nz, w: w, h: h, clear: false };
  }

  function windows(name) {
    var list = [], i;
    if (name === 'hospital') {
      /* the ground floor either side of the emergency entrance */
      [-1, 1].forEach(function (s) {
        for (var bay = 0; bay < 5; bay++) list.push(pane(s * (11 + bay * 4), 2.03, 25.09, 0, 1, 2.65, 2.06));
        for (var n = 0; n < 3; n++) list.push(pane(s * (4.74 + n * 1.6), 1.85, 24.9, 0, 1, 1.5, 2.2));
      });
    } else if (name === 'airport-terminal') {
      [-5, 5].forEach(function (z) { list.push(pane(-10.21, 2, z, -1, 0, 2.4, 1.6)); });
    } else if (name === 'control-tower') {
      for (i = 0; i < 8; i++) {
        var a = (i + 0.5) / 8 * Math.PI * 2, x = Math.cos(a), z = Math.sin(a);
        list.push(pane(x * 3.1, 10.25, z * 3.1, x, z, 2.3, 1.9));
      }
    }
    return list;
  }

  /* ---- the emergency canopy ---- */

  var COLUMN_J = 90000, ROOF_J = 220000, SIGN_J = 15000, GRAVITY = 9.8;
  var broken = new Map(), loose = [];       /* body -> { gone, scraps } */

  /* where the columns and the middles of the other parts are, in the
     hospital's own frame; null for anything without this canopy */
  function layout(body) {
    if (!body || body.name !== 'hospital' || !body.userData.canopy) return null;
    var face = body.userData.size.z / 2, depth = body.userData.canopy.depth;
    var at = {};
    [-11, 11].forEach(function (x, side) {
      [1, depth - 1].forEach(function (z, k) {
        at['column' + (side * 2 + k)] = { x: x, y: 2.75, z: face + z };
      });
    });
    at.roofL = { x: -6.5, y: 5.75, z: face + depth / 2 };
    at.roofR = { x: 6.5, y: 5.75, z: face + depth / 2 };
    at.sign = { x: 0, y: 6.1, z: face + depth };
    return { at: at, face: face, depth: depth };
  }

  function standing(body, name) {
    var s = broken.get(body);
    return !(s && s.gone[name]);
  }

  function world(body, p) {
    body.updateWorldMatrix(true, false);
    return body.localToWorld(new THREE.Vector3(p.x, p.y, p.z));
  }

  function posts(body) {
    var plan = layout(body);
    if (!plan) return [];
    return [0, 1, 2, 3].map(function (i) {
      var p = plan.at['column' + i];
      return { x: p.x, z: p.z, r: 0.36, joules: COLUMN_J, gone: !standing(body, 'column' + i) };
    });
  }

  /* Take a part out of the drawn building, every level of detail of it. */
  function hide(body, name) {
    var s = broken.get(body);
    if (!s) broken.set(body, s = { gone: {}, scraps: [], hidden: [] });
    if (s.gone[name]) return null;
    s.gone[name] = true;
    body.traverse(function (o) {
      if (o.userData.canopyPart !== name) return;
      o.visible = false;
      s.hidden.push(o);
    });
    return s;
  }

  /* A lump of it in the open, falling. */
  function rubble(body, s, size, colour, at, push) {
    var m = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]),
      new THREE.MeshStandardMaterial({ color: colour, roughness: 0.9 }));
    m.position.copy(world(body, at));
    m.quaternion.copy(body.getWorldQuaternion(new THREE.Quaternion()));
    m.castShadow = m.receiveShadow = true;
    m.userData.weaponEffect = true;
    RC.core.scene.add(m);
    s.scraps.push(m);
    var v = new THREE.Vector3(push.x + (Math.random() - 0.5) * 1.5, 0, push.z + (Math.random() - 0.5) * 1.5);
    var spin = new THREE.Vector3(Math.random() - 0.5, (Math.random() - 0.5) * 0.4, Math.random() - 0.5);
    loose.push({ mesh: m, half: size[1] / 2, of: body, v: v, spin: spin,
      body: RC.structuralDebris && RC.structuralDebris.body(m, { v: v, w: spin }) });
  }

  function dust(body, at, kind) {
    if (RC.impactDebris) RC.impactDebris.emit(kind, world(body, at), new THREE.Vector3(0, 1, 0), 14);
  }

  /* A half of the roof, in slabs and lengths of red fascia. */
  function dropRoof(body, name) {
    var plan = layout(body), s = hide(body, name);
    if (!s) return false;
    var side = name === 'roofL' ? -1 : 1, deep = plan.depth / 3, still = { x: 0, z: 0 };
    for (var i = 0; i < 3; i++) {
      for (var k = 0; k < 3; k++) {
        rubble(body, s, [3.9, 0.45, deep - 0.4], i === k ? '#dfded7' : '#b4b8b6',
          { x: side * (2.2 + i * 4.3), y: 5.75, z: plan.face + deep * (k + 0.5) }, still);
      }
      rubble(body, s, [4.2, 0.24, 1.2], '#a9202b',
        { x: side * (2.2 + i * 4.3), y: 6.1, z: plan.face + plan.depth - 0.1 }, { x: 0, z: 1.5 });
    }
    dust(body, plan.at[name], 'masonry');
    dropSign(body);
    var lamps = hide(body, 'lamps');
    if (lamps) dust(body, { x: 0, y: 5.4, z: plan.at[name].z }, 'glass');
    if (RC.audio && RC.audio.crash) RC.audio.crash(0.8);
    return true;
  }

  function dropSign(body) {
    var plan = layout(body), s = hide(body, 'sign');
    if (!s) return false;
    [-1, 1].forEach(function (side) {
      rubble(body, s, [3.9, 0.1, 1.2], '#b21727',
        { x: side * 2.05, y: 6.1, z: plan.face + plan.depth + 0.1 }, { x: 0, z: 1.2 });
    });
    return true;
  }

  function dropColumn(body, i, dir) {
    var plan = layout(body), name = 'column' + i, s = hide(body, name);
    if (!s) return false;
    var at = plan.at[name];
    /* its stump, and the shaft in two lengths */
    rubble(body, s, [0.55, 0.5, 0.55], '#dfded7', { x: at.x, y: 0.25, z: at.z }, { x: 0, z: 0 });
    var turn = body.getWorldQuaternion(new THREE.Quaternion()).invert();
    var push = new THREE.Vector3(dir.x, 0, dir.z).applyQuaternion(turn).setY(0).normalize();
    push.applyQuaternion(turn.invert()).multiplyScalar(2.5);
    [1.7, 4.1].forEach(function (y) {
      rubble(body, s, [0.55, 2.2, 0.55], '#dfded7', { x: at.x, y: y, z: at.z }, push);
    });
    dust(body, { x: at.x, y: 1, z: at.z }, 'masonry');
    var other = i ^ 1;
    if (!standing(body, 'column' + other)) dropRoof(body, i < 2 ? 'roofL' : 'roofR');
    return true;
  }

  function gone(body, i) { return !standing(body, 'column' + i); }

  function strike(body, i, joules, dir) {
    if (!layout(body) || gone(body, i) || joules < COLUMN_J) return 0;
    return dropColumn(body, i, dir) ? COLUMN_J : 0;
  }

  /* how much of a burst arrives at p, and from where */
  function from(body, p, point, radius) {
    var away = world(body, p).sub(point);
    return { away: away, near: Math.max(0, 1 - away.length() / radius) };
  }

  function reaches(body, point, radius) {
    var plan = layout(body);
    return !!plan && Object.keys(plan.at).some(function (name) {
      return standing(body, name) && from(body, plan.at[name], point, radius).near > 0;
    });
  }

  function blast(body, point, radius, joules) {
    var plan = layout(body), any = false;
    if (!plan) return false;
    Object.keys(plan.at).forEach(function (name) {
      var hit = from(body, plan.at[name], point, radius), load = joules * hit.near * hit.near;
      if (name === 'sign') any = load >= SIGN_J && dropSign(body) || any;
      else if (name.indexOf('roof') === 0) any = load >= ROOF_J && dropRoof(body, name) || any;
      else any = strike(body, +name.slice(6), load, hit.away) > 0 || any;
    });
    return any;
  }

  function update(dt) {
    for (var i = loose.length - 1; i >= 0; i--) {
      var p = loose[i], m = p.mesh;
      if (p.body) {
        if (!p.body.asleep) continue;
        RC.structuralDebris.settle(p.body, p.of);
        RC.structuralDebris.block(p.of, [m], p.of.position.y);
        loose.splice(i, 1);
        continue;
      }
      p.v.y -= GRAVITY * dt;
      m.position.addScaledVector(p.v, dt);
      m.rotateX(p.spin.x * dt);
      m.rotateY(p.spin.y * dt);
      m.rotateZ(p.spin.z * dt);
      var up = new THREE.Vector3(0, 1, 0).applyQuaternion(m.quaternion);
      var ground = RC.car.groundHeight(m.position.x, m.position.z);
      if (m.position.y > ground + p.half) continue;
      /* it lands, and lies propped on what is under it */
      var flat = new THREE.Quaternion().setFromUnitVectors(up, new THREE.Vector3(0, 1, 0));
      m.quaternion.premultiply(flat);
      m.position.y = ground + Math.min(p.half, 0.28) + Math.random() * 0.35;
      if (p.half > 0.5) {             /* a length of column topples over */
        m.rotateZ(Math.PI / 2);
        m.position.y = ground + 0.28;
      } else if (p.half > 0.2) {
        m.rotateX((Math.random() - 0.5) * 0.5);
        m.rotateZ((Math.random() - 0.5) * 0.4);
      }
      loose.splice(i, 1);
    }
  }

  function clear(only) {
    broken.forEach(function (s, body) {
      if (only && body !== only) return;
      broken.delete(body);
      s.hidden.forEach(function (o) { o.visible = true; });
      s.scraps.forEach(function (m) {
        if (m.parent) m.parent.remove(m);
        m.geometry.dispose();
        m.material.dispose();
      });
    });
    loose = loose.filter(function (p) { return p.mesh.parent; });
  }

  return { posts: posts, gone: gone, strike: strike, blast: blast, reaches: reaches,
    standing: standing, update: update, clear: clear, windows: windows };
})();
