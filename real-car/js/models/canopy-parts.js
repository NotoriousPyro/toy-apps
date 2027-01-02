/* Real Car — js/models/canopy-parts.js: the canopies of the civic buildings
 * — the hospital's emergency entrance and the station's platform — as one
 * structure each, driven by the frame js/models/civic-structure.js registers
 * on the building (userData.structure.canopy). Its columns break one by one,
 * what a broken column carried goes to the columns still standing, and a
 * roof span comes down locally once no column carries its outer edge; what
 * hangs from the spans (the emergency sign and lamps) goes with the first
 * span that falls. The rest of the building, the deck and the entrance stay
 * as they are.
 *
 * The parts themselves — the columns, the spans, the joints between them
 * and the box each one owns of the drawn canopy — are built by
 * RC.buildingParts.canopy from the same frame, so whatever breaks a canopy
 * works on the geometry that is really drawn. Both canopies run through
 * this one engine; js/models/landmark-damage.js keeps only the painted
 * windows of the big landmarks.
 *
 * RC.models.canopyParts.owns(body)     a body with a canopy frame
 * .posts(body) -> [{ x, z, r, joules, gone }] the columns, in its own frame
 * .gone(body, i)      .resist(body, i)   the J needed to break it now
 * .strike(body, i, joules, dir) -> the J it took, or 0; dir is the world
 *   direction of the blow
 * .blast(body, point, radius, joules)    .reaches(body, point, radius)
 * .standing(body, name)  a column, span or extra piece name
 * .update(dt)  what is falling         .clear(body)  stands it up again */
window.RC = window.RC || {};
RC.models = RC.models || {};
RC.models.canopyParts = (function () {
  'use strict';

  var GRAVITY = 9.8;
  var broken = new Map(), loose = [];       /* body -> { gone, scraps, hidden } */

  /* the canopy frame of a body, in its own frame; null for the rest */
  function frame(body) {
    var s = body && body.userData && body.userData.structure;
    return s && s.canopy || null;
  }

  function owns(body) { return !!frame(body); }

  function parts(body) {
    return RC.buildingParts ? RC.buildingParts.canopy(body) : null;
  }

  function stateOf(body) {
    var s = broken.get(body);
    if (!s) broken.set(body, s = { gone: {}, scraps: [], hidden: [] });
    return s;
  }

  function standing(body, name) {
    var s = broken.get(body);
    return !(s && s.gone[name]);
  }

  function gone(body, i) { return !standing(body, 'column' + i); }

  function world(body, p) {
    body.updateWorldMatrix(true, false);
    return body.localToWorld(new THREE.Vector3(p.x, p.y, p.z));
  }

  /* the way out from the wall the canopy roots in: the axis of its side
     and the sign along it — where the outer edge and the weather lie */
  function outward(f) {
    return { axis: f.side.charAt(1) === 'z' ? 'z' : 'x',
      sign: f.side.charAt(0) === '+' ? 1 : -1 };
  }

  /* the columns, the middles of the spans and the extras that a blast can
     bring down on their own, with the names of their drawn pieces */
  function spots(body) {
    var f = frame(body), list = [];
    f.columns.forEach(function (c, i) {
      list.push({ name: 'column' + i, index: i, kind: 'column', j: f.columnJ,
        at: { x: c.x, y: (c.y0 + c.y1) / 2, z: c.z } });
    });
    f.roof.forEach(function (span, j) {
      var b = span.box;
      list.push({ name: span.id || 'roof' + j, index: j, kind: 'roof', j: f.roofJ,
        at: { x: (b[0] + b[1]) / 2, y: (b[2] + b[3]) / 2, z: (b[4] + b[5]) / 2 } });
    });
    (f.extras || []).forEach(function (extra, k) {
      if (!extra.j) return;                 /* the lamps are not blasted directly */
      list.push({ name: extra.id, index: k, kind: 'extra', j: extra.j,
        at: { x: extra.x, y: extra.y, z: extra.z } });
    });
    return list;
  }

  /* how much of the canopy each standing column carries, 1 as built: a
     broken column's share goes to the nearest columns still standing on
     either side of it along the span */
  function loads(body) {
    var f = frame(body), s = broken.get(body);
    var load = f.columns.map(function () { return 1; });
    f.columns.forEach(function (c, i) {
      if (!s || !s.gone['column' + i]) return;
      var heirs = [];
      [-1, 1].forEach(function (side) {
        for (var k = i + side; k >= 0 && k < f.columns.length; k += side) {
          if (!s.gone['column' + k]) { heirs.push(k); break; }
        }
      });
      heirs.forEach(function (k) { load[k] += 0.6 / heirs.length; });
    });
    return load;
  }

  /* the J that breaks column i now: what the frame says one column takes,
     shared out over what still stands */
  function resist(body, i) {
    if (gone(body, i)) return 0;
    return (frame(body).columnJ || 60000) / loads(body)[i];
  }

  function posts(body) {
    if (!owns(body)) return [];
    return frame(body).columns.map(function (c, i) {
      return { x: c.x, z: c.z, r: c.r, joules: resist(body, i), gone: gone(body, i) };
    });
  }

  /* Take a piece out of the drawn building, every level of detail of it. */
  function hide(body, name) {
    var s = stateOf(body);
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

  /* A column: its stump, and the shaft in two lengths. */
  function breakColumn(body, i, dir) {
    var f = frame(body), c = f.columns[i], name = 'column' + i, s = hide(body, name);
    if (!s) return false;
    var colour = f.colours && f.colours.column || '#8a8a8a';
    rubble(body, s, [0.55, 0.5, 0.55], colour, { x: c.x, y: c.y0 + 0.25, z: c.z }, { x: 0, z: 0 });
    var turn = body.getWorldQuaternion(new THREE.Quaternion()).invert();
    var push = new THREE.Vector3(dir.x, 0, dir.z).applyQuaternion(turn).setY(0).normalize();
    push.applyQuaternion(turn.invert()).multiplyScalar(2.5);
    var stump = 0.5, len = (c.y1 - c.y0 - stump) / 2;
    [c.y0 + stump + len / 2, c.y0 + stump + len * 1.5].forEach(function (y) {
      rubble(body, s, [0.55, len, 0.55], colour, { x: c.x, y: y, z: c.z }, push);
    });
    dust(body, { x: c.x, y: c.y0 + Math.min(1, (c.y1 - c.y0) / 2), z: c.z }, f.debris || 'masonry');
    support(body);
    return true;
  }

  /* A roof span, in slabs that come down where it stands, its outer trim
     in strips, and whatever hangs from the spans with it. */
  function dropSpan(body, j) {
    var f = frame(body), span = f.roof[j], name = span.id || 'roof' + j;
    var s = hide(body, name);
    if (!s) return false;
    var b = span.box;
    var colours = f.colours && f.colours.span || ['#8a8a8a', '#9a9a9a'];
    var nx = Math.max(1, Math.round((b[1] - b[0]) / 3));
    var nz = Math.max(1, Math.round((b[5] - b[4]) / 3));
    var thick = Math.max(0.2, b[3] - b[2] - 0.05);
    for (var i = 0; i < nx; i++) {
      for (var k = 0; k < nz; k++) {
        rubble(body, s, [(b[1] - b[0]) / nx - 0.15, thick, (b[5] - b[4]) / nz - 0.15],
          colours[(i + k) % colours.length],
          { x: b[0] + (b[1] - b[0]) * (i + 0.5) / nx,
            y: (b[2] + b[3]) / 2,
            z: b[4] + (b[5] - b[4]) * (k + 0.5) / nz },
          { x: 0, z: 0 });
      }
    }
    if (span.trim && f.colours && f.colours.trim) {
      var out = outward(f), along = out.axis === 'z' ? 'x' : 'z';
      var lo = along === 'x' ? b[0] : b[4], hi = along === 'x' ? b[1] : b[5];
      var edge = out.axis === 'z' ? (out.sign > 0 ? b[5] : b[4]) : (out.sign > 0 ? b[1] : b[0]);
      var n = Math.max(1, Math.round((hi - lo) / 4.3));
      for (var t = 0; t < n; t++) {
        var mid = lo + (hi - lo) * (t + 0.5) / n, len = (hi - lo) / n - 0.1;
        var size = along === 'x' ? [len, 0.24, 1.2] : [1.2, 0.24, len];
        var at = along === 'x'
          ? { x: mid, y: b[3] + 0.1, z: edge - out.sign * 0.1 }
          : { x: edge - out.sign * 0.1, y: b[3] + 0.1, z: mid };
        var push = out.axis === 'z' ? { x: 0, z: out.sign * 1.5 } : { x: out.sign * 1.5, z: 0 };
        rubble(body, s, size, f.colours.trim, at, push);
      }
    }
    dust(body, { x: (b[0] + b[1]) / 2, y: (b[2] + b[3]) / 2, z: (b[4] + b[5]) / 2 }, f.debris || 'masonry');
    (f.extras || []).forEach(function (extra, k) { dropExtra(body, k); });
    if (RC.audio && RC.audio.crash) RC.audio.crash(0.8);
    return true;
  }

  /* What hangs from the spans: the sign breaks across its middle, the lamps
     only raise their glass dust — both are hidden with their piece. */
  function dropExtra(body, k) {
    var f = frame(body), extra = f.extras[k], s = hide(body, extra.id);
    if (!s) return false;
    if (extra.kind === 'sign') {
      var out = outward(f), w = extra.w || 8;
      [-1, 1].forEach(function (side) {
        var at = { x: extra.x, y: extra.y, z: extra.z };
        at[out.axis] += out.sign * 0.1;
        at[out.axis === 'z' ? 'x' : 'z'] += side * w / 4;
        var push = { x: 0, z: 0 };
        push[out.axis] = out.sign * 1.2;
        var size = out.axis === 'z' ? [w / 2 - 0.15, 0.1, 1.2] : [1.2, 0.1, w / 2 - 0.15];
        rubble(body, s, size, extra.colour || '#b21727', at, push);
      });
    } else {
      dust(body, { x: extra.x, y: extra.y, z: extra.z }, extra.debris || 'glass');
    }
    return true;
  }

  /* What each span still has holding it. The shared parts graph says which
     parts reach the ground through a standing column; a span that no longer
     does comes down where it stands. */
  function support(body) {
    var f = frame(body), s = broken.get(body);
    if (!s) return;
    var graph = parts(body);
    var held = graph ? RC.buildingParts.canopySupported(body, new Set(Object.keys(s.gone))) : null;
    f.roof.forEach(function (span, j) {
      var name = span.id || 'roof' + j;
      if (!standing(body, name)) return;
      var carried = held ? held.has(name) :
        (span.columns || []).some(function (i) { return standing(body, 'column' + i); });
      if (!carried) dropSpan(body, j);
    });
  }

  function strike(body, i, joules, dir) {
    if (!owns(body) || gone(body, i)) return 0;
    var need = resist(body, i);
    if (joules < need) return 0;
    return breakColumn(body, i, dir) ? need : 0;
  }

  /* how much of a burst arrives at p, and from where */
  function from(body, p, point, radius) {
    var away = world(body, p).sub(point);
    return { away: away, near: Math.max(0, 1 - away.length() / radius) };
  }

  function reaches(body, point, radius) {
    if (!owns(body)) return false;
    return spots(body).some(function (p) {
      return standing(body, p.name) && from(body, p.at, point, radius).near > 0;
    });
  }

  function blast(body, point, radius, joules) {
    if (!owns(body)) return false;
    var any = false;
    spots(body).forEach(function (p) {
      if (!standing(body, p.name)) return;
      var hit = from(body, p.at, point, radius), load = joules * hit.near * hit.near;
      if (p.kind === 'column') {
        if (strike(body, p.index, load, hit.away)) any = true;
      } else if (load >= p.j &&
          (p.kind === 'roof' ? dropSpan(body, p.index) : dropExtra(body, p.index))) any = true;
    });
    return any;
  }

  function update(dt) {
    for (var i = loose.length - 1; i >= 0; i--) {
      var p = loose[i], m = p.mesh;
      if (p.body) {
        if (!p.body.asleep) continue;
        RC.structuralDebris.settle(p.body, p.of, { block: p.of.position.y });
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

  return { owns: owns, posts: posts, gone: gone, resist: resist, strike: strike,
    blast: blast, reaches: reaches, standing: standing, update: update, clear: clear };
})();
