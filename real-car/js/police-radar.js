/* Real Car — what the police can see, on the maps and in the stars.
 *
 * RC.policeRadar = { phase(), draw(ctx, project) }
 *
 * draw() lays every officer's view on a 2D map, cut off where walls and
 * vehicles cut it off (the rays of js/police-sight.js). project({x, z})
 * gives the map pixel, or null where the point is off the map's world.
 * phase() says what the police are doing about him: '' nothing,
 * 'investigate' on their way but not yet seen him, 'chase' in sight,
 * 'search' lost him. The stars show it. */
window.RC = window.RC || {};
RC.policeRadar = (function () {
  'use strict';

  var REFRESH = 400;     /* ms a clipped view is kept before it is cast again */
  var LOST = 700;        /* ms out of every view before it counts as lost */
  var NEAR = 320;        /* m: no view further off is cast */
  var views = new WeakMap(), seen = false, lastSeenAt = -Infinity;
  var told = { mood: '', views: [] };   /* what a guest has from the host */

  /* fill, edge: looking for him; sees him; not yet seen */
  var COLOURS = {
    search: ['rgba(255,190,50,0.28)', 'rgba(255,205,90,0.85)'],
    chase: ['rgba(255,55,70,0.34)', 'rgba(255,100,110,0.95)'],
    investigate: ['rgba(90,170,255,0.26)', 'rgba(140,200,255,0.85)']
  };

  function guest() { return !!(RC.lanPopulation && RC.lanPopulation.guest()); }

  function phase() {
    var police = RC.police;
    if (!police || !police.state.wanted) {
      seen = false;
      return '';
    }
    /* a guest has the host's stars but casts no rays of its own */
    if (guest()) return told.mood || 'investigate';
    /* with friends, the force may be after one of them */
    if (RC.lan && RC.lan.role === 'host') {
      return RC.arrest && RC.arrest.active ? 'chase' : police.mood(1);
    }
    var now = performance.now();
    if ((RC.policeSight.visible && !police.state.searching) || (RC.arrest && RC.arrest.active)) {
      seen = true;
      lastSeenAt = now;
    }
    if (!seen) return 'investigate';
    return now - lastSeenAt < LOST ? 'chase' : 'search';
  }

  /* has the officer moved or turned away from the view last cast */
  function outdated(c, view) {
    var turn = Math.atan2(Math.sin(c.yaw - view.yaw), Math.cos(c.yaw - view.yaw));
    return Math.abs(turn) > 0.2 || Math.hypot(c.eye.x - view.eye.x, c.eye.z - view.eye.z) > 2;
  }

  /* Cast the view that has waited longest, one a call: the rays are the
     dear part, and a phone draws this map many times a second. */
  function refresh(cones, from, now) {
    var due = null, oldest = now - REFRESH;
    for (var i = 0; i < cones.length; i++) {
      var c = cones[i];
      if (c.unit && c.unit.air) continue;
      if (Math.hypot(c.eye.x - from.x, c.eye.z - from.z) > NEAR) continue;
      var view = views.get(c);
      var at = !view ? -Infinity : outdated(c, view) ? view.at - REFRESH : view.at;
      if (at < oldest) { oldest = at; due = c; }
    }
    if (!due) return;
    /* Eye and outline stay where they were cast: moved or turned with the
       car, the wall's cut-off would move too and show sight through it. */
    views.set(due, {
      at: now, yaw: due.yaw, eye: { x: due.eye.x, z: due.eye.z },
      arc: RC.policeSight.outline(due).map(function (p) { return { x: p.x, z: p.z }; })
    });
  }

  /* the helicopter: where its light falls */
  function spot(ctx, at, visible, mood) {
    if (!at) return;
    var colours = COLOURS[visible ? 'chase' : mood === 'chase' ? 'search' : mood];
    ctx.beginPath();
    ctx.arc(at.x, at.y, 9, 0, Math.PI * 2);
    ctx.fillStyle = colours[0];
    ctx.strokeStyle = colours[1];
    ctx.fill();
    ctx.stroke();
  }

  function distanceTo(at, x, z) { return Math.hypot(x - at.x, z - at.z); }

  /* The host: the views round a friend, for his maps. Rows of decimetres,
     [flags, eye x, eye z, outline x, z, ...]; flags 1 sees him, 2 the
     helicopter's light, which has only its place. */
  function share(at, far, chased) {
    var sight = RC.policeSight, rows = [];
    refresh(sight.cones, at, performance.now());
    function dm(v) { return Math.round(v * 10); }
    sight.cones.forEach(function (c) {
      var flags = chased && c.visible ? 1 : 0;
      if (c.unit && c.unit.air) {
        if (c.unit.aim) rows.push([flags | 2, dm(c.unit.aim.x), dm(c.unit.aim.z)]);
        return;
      }
      var view = views.get(c);
      if (!view || distanceTo(at, view.eye.x, view.eye.z) > far) return;
      var row = [flags, dm(view.eye.x), dm(view.eye.z)];
      view.arc.forEach(function (p, i) {
        if (i % 3 === 0 || i === view.arc.length - 1) row.push(dm(p.x), dm(p.z));
      });
      rows.push(row);
    });
    return rows;
  }

  /* a guest: what the host last sent */
  function remote(rows, mood) {
    told = { mood: mood, views: rows.map(function (r) {
      var arc = [];
      for (var i = 3; i + 1 < r.length; i += 2) arc.push({ x: r[i] / 10, z: r[i + 1] / 10 });
      return { visible: !!(r[0] & 1), air: !!(r[0] & 2), eye: { x: r[1] / 10, z: r[2] / 10 }, arc: arc };
    }) };
  }

  function paint(ctx, project, view, visible, mood) {
    var eye = view && project(view.eye);
    if (!eye) return;
    ctx.beginPath();
    ctx.moveTo(eye.x, eye.y);
    view.arc.forEach(function (p) {
      var q = project(p);
      if (q) ctx.lineTo(q.x, q.y);
    });
    ctx.closePath();
    var colours = COLOURS[visible ? 'chase' : mood === 'chase' ? 'search' : mood];
    ctx.fillStyle = colours[0];
    ctx.strokeStyle = colours[1];
    ctx.fill();
    ctx.stroke();
  }

  function draw(ctx, project) {
    if (guest()) {
      if (!told.views.length) return;
      var theirs = phase() || 'investigate';
      ctx.save();
      ctx.lineWidth = 1;
      ctx.lineJoin = 'round';
      told.views.forEach(function (v) {
        if (v.air) return spot(ctx, project(v.eye), v.visible, theirs);
        paint(ctx, project, v, v.visible, theirs);
      });
      ctx.restore();
      return;
    }
    var sight = RC.policeSight;
    if (!sight || !sight.cones.length) return;
    var ps = RC.player && RC.player.state;
    var from = ps && ps.mode !== 'driving' && ps.pos ? ps.pos : RC.car.state.pos;
    refresh(sight.cones, from, performance.now());
    var mood = phase() || 'investigate';
    ctx.save();
    ctx.lineWidth = 1;
    ctx.lineJoin = 'round';
    /* with friends the one in view may be a friend, not the player here */
    var mine = !(RC.lan && RC.lan.role === 'host' && RC.police.response().seat > 1);
    sight.cones.forEach(function (c) {
      var visible = mine && c.visible;
      if (c.unit && c.unit.air) return spot(ctx, project(c.unit.aim), visible, mood);
      paint(ctx, project, views.get(c), visible, mood);
    });
    ctx.restore();
  }

  return { phase: phase, draw: draw, share: share, remote: remote };
})();
