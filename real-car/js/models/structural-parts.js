/* Real Car — js/models/structural-parts.js: the porch posts and piers of
 * the homes, and the supports of a street house's entrance (its userData.porch,
 * from js/models/buildings.js), one by one, and what they carry. A timber post splinters and
 * leaves a jagged stump; a brick pier cracks off a course or two up and
 * comes down in bricks. What the post carried goes to the others, which
 * then break more easily; with enough of them gone the porch roof (or the
 * beam) tips and falls.
 *
 * RC.structuralParts.posts(home) -> [{ x, z, r, hung, joules, gone }] in the
 *   house's own frame: what stands, for whatever collides with it
 * .walls(home)            what stops a car there, if not one box, or null
 * .gone(home, i)          true once post i is broken
 * .resist(home, i)        J needed to break it now
 * .strike(home, i, joules, dir)  breaks it if joules is enough; returns
 *   the J it took, or 0. dir is the world direction of the blow
 * .blast(home, point, radius, joules)  an explosion at a world point
 * .update(dt)  what is falling       .clear()  forgets all (building-damage
 *   puts the drawn geometry back itself) */
window.RC = window.RC || {};
RC.structuralParts = (function () {
  'use strict';

  var TIMBER_J = 14000, MASONRY_J = 60000, GRAVITY = 9.8;
  var homes = new Map(), loose = [];

  /* posts as js/models/buildings.js puts them up, and the box of what
     tips when they go: [x0, x1, y0, y1, z0, z1]. */
  function plan(home) {
    var porch = home.userData.porch;
    if (porch) {
      return { posts: porch.posts, roof: porch.roof, hinge: porch.hinge, tip: porch.tip, sink: porch.sink };
    }
    var p = home.userData.plan, x = p.front.x, z = p.front.z;
    var F = home.userData.floorY, top = F + 2.9;
    function row(xs, at, r, y1, brick) {
      return xs.map(function (px) {
        return { x: px, z: at, r: r, y0: brick ? 0 : F, y1: y1, brick: !!brick };
      });
    }
    switch (home.userData.kind) {
      case 'cottage':
        return { posts: row([x - 1.2, x + 1.2], z + 1.45, 0.13, F + 2.6),
          roof: [x - 1.7, x + 1.7, F + 2.55, F + 4.4, z - 1.1, z + 2], hinge: z,
          /* its ridge runs back into the main roof, so it sinks more than tips */
          tip: 0.4, sink: 1.9 };
      case 'farmhouse':
        return { posts: row([-0.95, 1.5, 3.7, 5.95], 3.95, 0.13, F + 2.24),
          roof: [-1.2, 6.5, F + 2.15, top + 0.25, 2.09, 4.5], hinge: 2.12 };
      case 'bungalow':
        return { posts: row([-5.1, -2.1, 2.1, 5.1], z + 1.65, 0.37, top - 0.26, true),
          roof: [-5.51, 5.51, top - 0.28, top + 0.01, z + 1.4, z + 1.9], hinge: z + 1.65 };
      case 'ranch':
        return { posts: row([x - 1.05, x + 1.05], z + 0.5, 0.12, top - 0.12), roof: null };
    }
    return { posts: [], roof: null };
  }

  /* What stops a car at a house whose outline one box would not fit, as
     [{ x, z, hx, hz }] in its own frame, or null. The farmhouse is an L: a
     box round all of it would cover its porch and posts. */
  function walls(home) {
    if (!usable(home) || home.userData.kind !== 'farmhouse') return null;
    var line = home.userData.plan.outline;
    return [[line[0], line[1], line[5]], [line[2], line[3], line[4]]].map(function (c) {
      var x0 = c[0][0], x1 = c[1][0], z0 = c[2][1], z1 = c[0][1];
      return { x: (x0 + x1) / 2, z: (z0 + z1) / 2, hx: (x1 - x0) / 2, hz: (z1 - z0) / 2 };
    });
  }

  function stateOf(home) {
    var s = homes.get(home);
    if (!s) {
      s = plan(home);
      s.home = home;
      s.gone = [];
      s.span = null;
      homes.set(home, s);
    }
    return s;
  }

  function usable(home) {
    return home && (home.name === 'home' && home.userData.plan || home.name === 'house' && home.userData.porch);
  }

  /* how much of the porch each standing post carries, 1 as built */
  function loads(s) {
    var load = s.posts.map(function () { return 1; });
    s.posts.forEach(function (post, i) {
      if (!s.gone[i]) return;
      var heirs = [];
      [-1, 1].forEach(function (side) {
        for (var k = i + side; k >= 0 && k < s.posts.length; k += side) {
          if (!s.gone[k]) { heirs.push(k); break; }
        }
      });
      heirs.forEach(function (k) { load[k] += 0.6 / heirs.length; });
    });
    return load;
  }

  function resist(home, i) {
    var s = stateOf(home), post = s.posts[i];
    if (!post || s.gone[i]) return 0;
    return (post.brick ? MASONRY_J : TIMBER_J) / loads(s)[i];
  }

  function world(home, x, y, z) {
    home.updateWorldMatrix(true, false);
    return home.localToWorld(new THREE.Vector3(x, y, z));
  }

  function mesh(geo, material, parent) {
    var m = new THREE.Mesh(geo, material);
    m.castShadow = m.receiveShadow = true;
    m.userData.weaponEffect = true;
    parent.add(m);
    return m;
  }

  /* A length of squared timber or brickwork from y0 to y1, its broken ends
     ragged: the corners of an end stop at different heights. */
  function length(w, y0, y1, ragged0, ragged1) {
    var geo = new THREE.BoxGeometry(w, y1 - y0, w, 3, 1, 3);
    var at = geo.attributes.position, half = (y1 - y0) / 2;
    for (var i = 0; i < at.count; i++) {
      var x = at.getX(i), y = at.getY(i), z = at.getZ(i);
      var tooth = Math.abs(Math.sin(x * 91.7 + z * 47.3));
      if (y > 0 && ragged1) at.setY(i, half - tooth * ragged1);
      if (y < 0 && ragged0) at.setY(i, -half + tooth * ragged0);
    }
    geo.computeVertexNormals();
    return geo;
  }

  /* the merged house carries its paint in the corners: give a new piece the
     colour of the one it replaces */
  function paint(geo, like) {
    var from = like.getAttribute('color');
    if (!from) return geo;
    var n = geo.getAttribute('position').count, size = from.itemSize;
    var out = new from.array.constructor(n * size);
    for (var i = 0; i < n * size; i++) out[i] = from.array[i % size];
    geo.setAttribute('color', new THREE.BufferAttribute(out, size, from.normalized));
    return geo;
  }

  function fling(obj, v, spin, rest) {
    loose.push({ obj: obj, v: v, spin: spin, rest: rest, t: 0 });
  }

  function breakPost(s, i, dir) {
    var home = s.home, post = s.posts[i];
    var taken = RC.buildingDamage.fold(home, 'post' + i, post.box ||
      [post.x - post.r - 0.06, post.x + post.r + 0.06, post.y0 - 0.02, post.y1 + 0.02,
        post.z - post.r - 0.06, post.z + post.r + 0.06]);
    if (!taken) return false;
    s.gone[i] = true;
    /* the timber is the last material met going up: trim, not pier */
    var high = taken.meshes.reduce(function (a, b) { return b.top > a.top ? b : a; });
    var low = taken.meshes.reduce(function (a, b) { return b.bottom < a.bottom ? b : a; });
    /* one hung on the wall comes off whole and leaves no stump */
    var stump = post.hung ? 0 : post.brick ? 0.42 : 0.3, cut = post.y0 + stump;
    var w = post.w || (post.brick ? 0.62 : 0.17);
    s.scraps = s.scraps || [];
    if (!post.hung) {
      var top = cut + (post.brick ? 0 : 0.18);
      var foot = mesh(paint(length(w, post.y0, top, 0, post.brick ? 0.09 : 0.3), low.geometry), low.material, home);
      foot.position.set(post.x, (post.y0 + top) / 2, post.z);
      s.scraps.push(foot);
    }
    home.updateWorldMatrix(true, false);
    var push = new THREE.Vector3(dir.x, 0, dir.z);
    if (push.lengthSq() < 1e-6) push.set(0, 0, -1);
    push.normalize();
    /* a street house's support has the wall right behind it: it falls outwards */
    if (post.box) {
      var out = new THREE.Vector3(0, 0, 1).applyQuaternion(home.getWorldQuaternion(new THREE.Quaternion()));
      if (push.dot(out) < 0) push.addScaledVector(out, -2 * push.dot(out));
    }
    var from = post.brick ? post.y0 + 1.14 : cut;
    var shaft = mesh(paint(length(post.brick && !post.w ? 0.34 : w, from, post.y1, 0.26, 0), high.geometry),
      high.material, RC.core.scene);
    taken.meshes.forEach(function (m) { m.geometry.dispose(); });
    shaft.position.copy(world(home, post.x, (from + post.y1) / 2, post.z));
    shaft.quaternion.copy(home.getWorldQuaternion(new THREE.Quaternion()));
    var spin = new THREE.Vector3(push.z, 0, -push.x).multiplyScalar(2.2);
    fling(shaft, push.clone().multiplyScalar(2.5), spin, w / 2 + 0.02);
    s.scraps.push(shaft);
    var at = world(home, post.x, cut + 0.2, post.z);
    if (RC.impactDebris) {
      RC.impactDebris.emit(post.brick ? 'masonry' : 'timber', at, push, 17);
      if (post.brick) RC.impactDebris.emit('masonry', world(home, post.x, 0.95, post.z), push, 12);
    }
    support(s, i);
    return true;
  }

  /* What is over the porch settles to what still holds it. */
  function support(s, broke) {
    if (!s.roof) return;
    var n = s.posts.length, left = 0, pair = false, side = 0;
    s.posts.forEach(function (post, i) {
      if (!s.gone[i]) { left++; return; }
      side += i < n / 2 ? -1 : 1;
      if (s.gone[i + 1]) pair = true;
    });
    var fall = left === 0 || n > 2 && left <= 1;
    if (!s.span) {
      var taken = RC.buildingDamage.fold(s.home, 'roof', s.roof);
      if (!taken) return;
      var b = s.roof, hinge = new THREE.Group();
      hinge.position.set((b[0] + b[1]) / 2, b[3], s.hinge);
      if (s.home.userData.kind !== 'bungalow') hinge.position.y = b[2] + 0.1;
      taken.meshes.forEach(function (m) {
        var part = mesh(m.geometry, m.material, hinge);
        part.position.copy(hinge.position).negate();
      });
      s.home.add(hinge);
      s.span = { group: hinge, tip: 0, roll: 0, v: 0, rv: 0, to: 0, roll1: 0,
        rest: hinge.position.clone() };
      s.scraps.push(hinge);
    }
    var beam = s.home.userData.kind === 'bungalow';
    var drop = s.span.rest.y - s.home.userData.floorY - 0.2;
    var width = s.roof[1] - s.roof[0];
    /* the front edge comes down; a beam has none and only drops and slants */
    s.span.to = beam ? 0 : fall ? s.tip || 1.05 : pair ? 0.45 : 0.07;
    s.span.low = beam ? (fall ? drop : pair ? 0.5 : 0.06) : fall && s.sink || 0;
    s.span.roll1 = fall ? (beam ? side * 0.03 : 0) :
      Math.sign(side) * (pair ? Math.min(0.3, 1.4 / width) : 0.035);
  }

  function strike(home, i, joules, dir) {
    if (!usable(home) || !RC.buildingDamage || RC.buildingDamage.fallen(home)) return 0;
    var need = resist(home, i);
    if (!need || joules < need) return 0;
    return breakPost(stateOf(home), i, dir) ? need : 0;
  }

  function blast(home, point, radius, joules) {
    if (!usable(home)) return false;
    var s = stateOf(home), broke = false;
    s.posts.forEach(function (post, i) {
      var at = world(home, post.x, (post.y0 + post.y1) / 2, post.z);
      var away = at.clone().sub(point), near = Math.max(0, 1 - away.length() / radius);
      if (strike(home, i, joules * near * near, away)) broke = true;
    });
    return broke;
  }

  function update(dt) {
    homes.forEach(function (s) {
      var span = s.span;
      if (!span) return;
      var g = span.group;
      if (span.tip !== span.to) {
        span.v += dt * 2.6;
        span.tip = Math.min(span.to, span.tip + span.v * dt);
      }
      span.roll += (span.roll1 - span.roll) * Math.min(1, dt * 5);
      var down = span.rest.y - g.position.y;
      if (down < span.low) {
        span.rv += dt * GRAVITY;
        g.position.y -= Math.min(span.low - down, span.rv * dt);
      }
      g.rotation.set(span.tip, 0, -span.roll);
    });
    for (var i = loose.length - 1; i >= 0; i--) {
      var p = loose[i], o = p.obj;
      p.t += dt;
      p.v.y -= GRAVITY * dt;
      o.position.addScaledVector(p.v, dt);
      var turn = p.spin.length();
      var up = new THREE.Vector3(0, 1, 0).applyQuaternion(o.quaternion);
      /* it topples until it lies flat, and no further */
      if (turn > 0 && Math.abs(up.y) > 0.05) {
        o.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(
          p.spin.clone().divideScalar(turn), turn * dt));
      }
      var half = o.geometry.parameters.height / 2;
      var floor = RC.car.groundHeight(o.position.x, o.position.z) + p.rest + Math.abs(up.y) * half;
      if (o.position.y < floor) {
        o.position.y = floor;
        p.v.set(p.v.x * 0.6, 0, p.v.z * 0.6);
      }
      if (p.t > 3) loose.splice(i, 1);
    }
  }

  function clear(only) {
    homes.forEach(function (s, home) {
      if (only && home !== only) return;
      homes.delete(home);
      (s.scraps || []).forEach(function (o) {
        if (o.parent) o.parent.remove(o);
        o.traverse(function (m) { if (m.geometry) m.geometry.dispose(); });
      });
    });
    loose = loose.filter(function (p) { return p.obj.parent; });
  }

  return {
    posts: function (home) {
      if (!usable(home)) return [];
      var s = stateOf(home);
      return s.posts.map(function (p, i) {
        return { x: p.x, z: p.z, r: p.r, hung: !!p.hung, joules: resist(home, i), gone: !!s.gone[i] };
      });
    },
    walls: walls,
    gone: function (home, i) { var s = homes.get(home); return !!(s && s.gone[i]); },
    resist: resist, strike: strike, blast: blast, update: update, clear: clear
  };
})();
