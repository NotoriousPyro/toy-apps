/* What a bullet does to a body, the same for the player and everyone else.
 *
 * RC.wounds.create()                     an unhurt body's state
 * RC.wounds.locate(root, point, dir)     { part, side, joint } the bullet struck
 * RC.wounds.resolve(state, hit, random)  one confirmed hit; call once, where
 *                                        the shot is decided
 * RC.wounds.advance(state, dt)           bleeding; returns 'down' or 'dead' the
 *                                        moment it brings him to that
 * RC.wounds.stop(state)                  aid: the bleeding ends
 *
 * outcome: 'unhurt' | 'wounded' | 'down' (bleeding out) | 'dead'
 * part: 'head' | 'heart' | 'torso' | 'arm' | 'leg'; side: 'L' | 'R' | null
 * state.bleed runs from 0 to 1: down at DOWN, dead at 1. */
window.RC = window.RC || {};
RC.wounds = (function () {
  'use strict';

  var DOWN = 0.55;
  var RANK = { unhurt: 0, wounded: 1, down: 2, dead: 3 };
  /* chances of a square pistol hit on an unhurt body; harm is health points */
  var PARTS = {
    head: { dead: 0.9, down: 0.1, harm: 65, rate: 0.05, blood: 1 },
    heart: { dead: 0.8, down: 0.2, harm: 65, rate: 0.06, blood: 1 },
    torso: { dead: 0.1, down: 0.4, harm: 34, rate: 0.014, blood: 0.7 },
    arm: { dead: 0, down: 0.04, harm: 14, rate: 0.006, blood: 0.22 },
    leg: { dead: 0, down: 0.08, harm: 18, rate: 0.008, blood: 0.26 }
  };

  function create() {
    return { outcome: 'unhurt', wounds: [], bleed: 0 };
  }

  function worse(state, outcome) {
    if (RANK[outcome] <= RANK[state.outcome]) return false;
    state.outcome = outcome;
    return true;
  }

  /* hit: { part, side, direct (1 square on, 0 grazing), power (1 a pistol
     bullet), armoured } */
  function resolve(state, hit, random) {
    var spec = PARTS[hit.part] || PARTS.torso;
    var direct = hit.direct === undefined ? 1 : Math.max(0, Math.min(1, hit.direct));
    var power = hit.power === undefined ? 1 : hit.power;
    /* a helmet or a vest takes most of it */
    var severity = (0.25 + 0.75 * direct) * power * (hit.armoured ? 0.2 : 1);
    /* a body already hurt stands less */
    var before = state.wounds.reduce(function (sum, w) { return sum + w.harm; }, 0);
    var frail = 1 + before / 40;
    var roll = (random || Math.random)();
    var dead = hit.armoured ? 0 : Math.min(0.97, spec.dead * severity * severity * frail);
    var down = Math.min(1 - dead, spec.down * severity * frail);
    var outcome = roll < dead ? 'dead' : roll < dead + down ? 'down' : 'wounded';
    var harm = spec.harm * severity;
    if (before + harm >= 100) outcome = 'dead';
    else if (before + harm >= 70 && outcome === 'wounded') outcome = 'down';
    var wound = {
      part: hit.part, side: hit.side || null, severity: Math.min(1, severity),
      armoured: !!hit.armoured, harm: harm,
      rate: hit.armoured ? 0 : spec.rate * severity,
      blood: hit.armoured ? 0 : spec.blood * Math.min(1, severity)
    };
    state.wounds.push(wound);
    worse(state, outcome);
    return wound;
  }

  /* a wound rolled elsewhere (lan/wounds.js), taken over as it is */
  function add(state, wound, outcome) {
    state.wounds.push(wound);
    worse(state, outcome);
  }

  function advance(state, dt) {
    if (state.outcome === 'dead' || !(dt > 0)) return null;
    state.wounds.forEach(function (w) {
      var lost = Math.min(w.blood, w.rate * dt);
      w.blood -= lost;
      state.bleed = Math.min(1, state.bleed + lost);
    });
    var now = state.bleed >= 1 ? 'dead' : state.bleed >= DOWN ? 'down' : null;
    return now && worse(state, now) ? now : null;
  }

  function stop(state) {
    state.wounds.forEach(function (w) { w.blood = 0; });
  }

  /* ---- where the bullet struck ---- */

  function bonesOf(root) {
    var bones = null;
    root.traverse(function (o) {
      if (o.isBone) (bones || (bones = {}))[o.name] = o;
    });
    return bones && bones.spine && bones['arm-l'] && bones['arm-r'] ? bones : null;
  }

  function distance(point, a, b) {
    var ab = b.clone().sub(a), t = point.clone().sub(a).dot(ab) / (ab.lengthSq() || 1);
    return point.distanceTo(a.clone().addScaledVector(ab, Math.max(0, Math.min(1, t))));
  }

  /* The nearest of the posed body's parts to the point on its skin. dir, the
     bullet's way, tells whether it goes on through the heart. */
  function locate(root, point, dir) {
    root.updateMatrixWorld(true);
    var bones = bonesOf(root);
    if (!bones) return byHeight(root, point);
    var spine = bones.spine;
    /* u: hips to shoulders, in the spine's own units */
    var u = bones['arm-l'].position.y;
    var unit = u * spine.getWorldScale(new THREE.Vector3()).y;
    function on(x, y, z) { return spine.localToWorld(new THREE.Vector3(x * u, y * u, z * u)); }
    var best = null;
    function part(name, side, joint, a, b, radius) {
      var d = distance(point, a, b) - radius * unit;
      if (!best || d < best.d) best = { part: name, side: side, joint: joint, d: d };
    }
    part('torso', null, spine, on(0, 0, 0), on(0, 0.95, 0), 0.32);
    part('head', null, spine, on(0, 1.32, 0), on(0, 1.5, 0), 0.23);
    [['l', 'L'], ['r', 'R']].forEach(function (s) {
      var arm = bones['arm-' + s[0]], elbow = bones['elbow-' + s[0]];
      var leg = bones['leg-' + s[0]], knee = bones['knee-' + s[0]], foot = bones['foot-' + s[0]];
      var shoulder = arm.getWorldPosition(new THREE.Vector3());
      if (elbow) {
        var bend = elbow.getWorldPosition(new THREE.Vector3());
        var hand = elbow.localToWorld(new THREE.Vector3(0, -elbow.position.length(), 0));
        part('arm', s[1], arm, shoulder, bend, 0.11);
        part('arm', s[1], elbow, bend, hand, 0.09);
      }
      if (leg && knee) {
        var hip = leg.getWorldPosition(new THREE.Vector3());
        var mid = knee.getWorldPosition(new THREE.Vector3());
        var ankle = foot ? foot.getWorldPosition(new THREE.Vector3()) :
          knee.localToWorld(knee.position.clone());
        part('leg', s[1], leg, hip, mid, 0.17);
        part('leg', s[1], knee, mid, ankle, 0.12);
      }
    });
    if (best.part === 'torso' && dir) {
      /* a small mark left of the breastbone, as far as the bullet's line goes */
      var heart = on(-0.07, 0.68, -0.03), way = dir.clone().normalize();
      var along = Math.max(0, heart.clone().sub(point).dot(way));
      if (heart.distanceTo(point.clone().addScaledVector(way, along)) < 0.13 * unit) {
        best.part = 'heart';
      }
    }
    return { part: best.part, side: best.side, joint: best.joint };
  }

  /* A figure without bones: upright, by how high and how far to one side. */
  function byHeight(root, point) {
    var p = root.worldToLocal(point.clone());
    var side = p.x < 0 ? 'L' : 'R';
    var name = p.y > 1.48 ? 'head' : p.y < 0.86 ? 'leg' : Math.abs(p.x) > 0.23 ? 'arm' : 'torso';
    return { part: name, side: name === 'arm' || name === 'leg' ? side : null, joint: root };
  }

  return {
    create: create, resolve: resolve, add: add, advance: advance, stop: stop, locate: locate,
    DOWN: DOWN
  };
})();
