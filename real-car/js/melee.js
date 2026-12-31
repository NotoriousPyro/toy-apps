/* Real Car — fist fights on foot: the player's punches, kicks and guard
 * against people in the street and officers on foot, and theirs against him.
 *
 * RC.melee.restore()    before anybody walks this frame
 * RC.melee.update(dt)   after everybody has walked and the weapons have run
 * RC.melee.reset()      a new round
 * RC.melee.attack(who, 'punch'|'kick') and RC.melee.guard(who, on): the same
 *   actions for anybody fighting; who is RC.melee.player or an opponent
 *   from RC.melee.opponents.
 *
 * A blow is judged once, in the frame it is fully out: the reach of the limb,
 * the way the striker faces and whether anything solid stands between. */
window.RC = window.RC || {};
RC.melee = (function () {
  'use strict';

  var DAMAGE = { punch: 18, kick: 34 };     /* on the player: see HURTS */
  var HURTS = 0.55;           /* a passer-by hits less hard than the player */
  var STAGGER = { punch: 0.35, kick: 0.7 };
  var COOLDOWN = { punch: 0.45, kick: 0.95 };
  var HEALTH = { pedestrian: 80, officer: 130, player: 100 };
  var GUARDED = 0.25;         /* what a raised guard lets through */
  var GIVE_UP = 7;            /* m away, or SPENT s without landing a blow */
  var SPENT = 14;
  var UNSTEADY = 0.35;       /* fraction of balance left */
  var WINDED = 2;            /* seconds after standing, not during the fall */

  /* who struck, for the sounds: the player is 0, opponents take numbers from
     a small round, so that the sound module never remembers more than these */
  var IDS = 16, lastId = 0;

  var player = null;          /* { rig, root, poses, health, ... } */
  var opponents = [];
  var clock = 0;

  function random(a, b) { return a + Math.random() * (b - a); }
  function angle(a) { return Math.atan2(Math.sin(a), Math.cos(a)); }
  /* figures face -Z at rotation 0 */
  function yawTo(a, b) { return Math.atan2(a.x - b.x, a.z - b.z); }

  function fighter(rig, root, health) {
    var poses = rig && RC.fightPoses.make(rig, root);
    if (!poses) return null;
    return { id: 0, root: root, poses: poses, health: health, max: health, ready: 0,
      recent: [], guardSince: null, stagger: 0, winded: 0, lastHit: -Infinity };
  }

  function playerFighter() {
    var body = RC.player && RC.player.body;
    if (!body) return null;
    if (!player || player.root !== body.figure) {
      player = fighter(body.rig, body.figure, HEALTH.player);
    }
    return player;
  }

  function standing() {
    return !!(RC.player && RC.player.state.mode === 'foot' && !RC.player.down && !RC.arrest.active);
  }

  /* fights stay out of doors */
  function onFoot() {
    return standing() && !(RC.homes && (RC.homes.active || RC.homes.busy));
  }

  function attack(who, kind) {
    if (!who || who.stagger > 0 || clock < who.ready) return false;
    if (!(kind === 'kick' ? who.poses.kick() : who.poses.punch())) return false;
    /* blow after blow tires: the fourth in quick turn comes slower */
    who.recent = who.recent.filter(function (t) { return clock - t < 2.2; });
    who.recent.push(clock);
    who.ready = clock + COOLDOWN[kind] * (who.recent.length > 3 ? 2.2 : 1);
    sound('swing', who, kind);
    return true;
  }

  function guard(who, on) {
    if (!who) return;
    /* A tired fighter drops his hands on impact, then raises them again
       if still guarding. The block and the pose must lapse together. */
    if (who.health <= who.max * UNSTEADY && who.stagger > 0) on = false;
    if (!on) who.guardSince = null;
    else if (who.guardSince === null) who.guardSince = clock;
    who.poses.guard(on);
  }

  function sound(event, who, kind) {
    if (!RC.synth || !RC.synth.melee) return;
    var me = RC.player.state.pos, p = who.root.position;
    var relX = 0;
    if (RC.camera.camera) {
      var right = new THREE.Vector3(1, 0, 0).applyQuaternion(RC.camera.camera.quaternion);
      relX = (p.x - me.x) * right.x + (p.z - me.z) * right.z;
    }
    RC.synth.melee(event, { kick: kind === 'kick', distance: Math.hypot(p.x - me.x, p.z - me.z),
      relX: relX, by: who.id });
  }

  /* A wall, a car or a post between the two. */
  function blocked(a, b) {
    var solids = RC.car.solidsNear((a.x + b.x) / 2, (a.z + b.z) / 2, 4);
    for (var k = 1; k < 8; k++) {
      var x = a.x + (b.x - a.x) * k / 8, z = a.z + (b.z - a.z) * k / 8;
      for (var i = 0; i < solids.length; i++) {
        var s = solids[i], dx = x - s.x, dz = z - s.z;
        var u = dx * s.cos - dz * s.sin, v = dx * s.sin + dz * s.cos;
        if (s.round ? Math.hypot(dx, dz) < s.hx : Math.abs(u) < s.hx && Math.abs(v) < s.hz) return true;
      }
    }
    return false;
  }

  /* Is b where a blow of this kind from a lands? Returns the distance. */
  function inReach(a, b, kind) {
    var from = a.root.position, to = b.root.position;
    var d = Math.hypot(to.x - from.x, to.z - from.z);
    /* half a body beyond the fist or boot */
    if (d > a.poses.reach[kind] + 0.3 || Math.abs(to.y - from.y) > 0.6) return null;
    if (d > 0.25 && Math.abs(angle(yawTo(from, to) - a.root.rotation.y)) > 0.75) return null;
    return blocked(from, to) ? null : d;
  }

  /* A blow from another player, as the host of a LAN game judged it. */
  function suffer(d) {
    var me = playerFighter();
    if (!me || (RC.cheats && RC.cheats.invincible)) return;
    var limit = me.max * UNSTEADY, steady = me.health > limit;
    me.health = d.health;
    me.lastHit = clock;
    me.stagger = d.stagger;
    if (d.health <= limit) guard(me, false);
    if (RC.satnavHealth) RC.satnavHealth.hurt(d.kind === 'kick' ? 7 : 4);
    if (d.down) {
      me.health = 0;
      me.guardSince = null;
      me.poses.stop();
      RC.player.knockDown(d.push.x, d.push.z, 0.3);
      return;
    }
    me.poses.hit(d.push, d.recoil);
    if (d.health <= limit && steady) RC.hud.flash('Losing balance — step back');
  }

  /* One blow that has landed on b. */
  function land(a, b, kind) {
    var from = a.root.position, to = b.root.position;
    var d = Math.hypot(to.x - from.x, to.z - from.z) || 1;
    var push = { x: (to.x - from.x) / d, z: (to.z - from.z) / d };
    if (b === player && RC.cheats && RC.cheats.invincible) return push;
    var guarded = b.guardSince !== null && clock - b.guardSince >= 0.12 &&
      Math.abs(angle(yawTo(to, from) - b.root.rotation.y)) < 1.1;
    var harm = DAMAGE[kind] * random(0.75, 1.25) * (guarded ? GUARDED : 1) *
      (b === player ? HURTS : 1);
    var limit = b.max * UNSTEADY;
    var steady = b.health > limit;
    b.lastHit = clock;
    b.health = Math.max(b.winded > 0 ? 1 : 0, b.health - harm);
    b.stagger = guarded ? 0.12 : STAGGER[kind] * random(0.8, 1.2);
    var recoil = guarded ? 0.5 : kind === 'kick' ? 1 : 0.65;
    if (b.health > 0 && b.health <= limit) {
      b.stagger += 0.2;
      guard(b, false);
      recoil = 1;
      if (b === player && steady) RC.hud.flash('Losing balance — step back');
    }
    b.poses.hit(push, recoil);
    sound(guarded ? 'block' : 'hit', a, kind);
    return push;
  }

  /* ---- who can be fought ---- */

  function opponentFor(who, officer) {
    for (var i = 0; i < opponents.length; i++) if (opponents[i].who === who) return opponents[i];
    var o = fighter(who.rig, who.root,
      officer ? HEALTH.officer : HEALTH.pedestrian);
    if (!o) return null;
    o.who = who;
    o.officer = officer;
    return o;
  }

  function candidates(at) {
    var list = [];
    opponents.forEach(function (o) { list.push(o); });
    RC.pedestrians.fighters(at.x, at.z, 3.5).forEach(function (w) {
      var o = opponentFor(w, w.root.userData.victimType === 'officer');
      if (o && list.indexOf(o) < 0) list.push(o);
    });
    RC.police.footOfficers.forEach(function (f) {
      if (!f.rig || f.arresting || Math.hypot(f.x - at.x, f.z - at.z) > 3.5) return;
      var o = opponentFor(f, true);
      if (o) { o.cop = true; if (list.indexOf(o) < 0) list.push(o); }
    });
    return list;
  }

  /* The nearest one the blow can reach. */
  function struck(kind) {
    var best = null, bestD = Infinity;
    candidates(player.root.position).forEach(function (o) {
      var d = inReach(player, o, kind);
      if (d !== null && d < bestD) { best = o; bestD = d; }
    });
    return best;
  }

  /* He turns to whoever stands before him as the blow starts. */
  function faceNearest() {
    var from = player.root.position, best = null, bestD = 1.8;
    candidates(from).concat(RC.lanFoot ? RC.lanFoot.friends() : []).forEach(function (o) {
      var to = o.root.position, d = Math.hypot(to.x - from.x, to.z - from.z);
      if (d < bestD && Math.abs(angle(yawTo(from, to) - player.root.rotation.y)) < 1.2 &&
          !blocked(from, to)) { best = o; bestD = d; }
    });
    if (!best) return;
    RC.player.state.heading = player.root.rotation.y = yawTo(from, best.root.position);
    return best;
  }

  /* the next number round that nobody in the fight holds */
  function takeId() {
    for (var i = 0; i < IDS; i++) {
      lastId = lastId % IDS + 1;
      if (!opponents.some(function (o) { return o.id === lastId; })) break;
    }
    return lastId;
  }

  function provoke(o, event) {
    if (opponents.indexOf(o) < 0) {
      o.id = takeId();
      opponents.push(o);
      o.ready = clock + random(0.5, 0.9);
      if (o.cop) o.who.melee = step;
      else RC.pedestrians.engage(o.who, step);
    }
    o.since = clock;
    o.provocation = event;
    if (event === 'hit' && !o.reported) {
      RC.weapons.reportPersonHarm(o.root, o.root.position);
      o.reported = true;
    }
  }

  function release(o) {
    var i = opponents.indexOf(o);
    if (i >= 0) opponents.splice(i, 1);
    o.poses.stop();
    o.guardSince = null;
    if (o.cop) o.who.melee = null;
    else RC.pedestrians.disengage(o.who);
  }

  function knockOut(o, push) {
    var i = opponents.indexOf(o);
    if (i >= 0) opponents.splice(i, 1);
    o.poses.stop();
    if (o.cop) {
      o.who.melee = null;
      RC.police.strikeOfficer(o.who, push.x, push.z);
    } else RC.pedestrians.knockOut(o.who, push.x, push.z);
  }

  /* What an opponent does this frame, called from his own module in place
     of his walk: close up, keep facing the player, strike, cover. */
  function step(who, dt) {
    var o = null;
    for (var i = 0; i < opponents.length; i++) if (opponents[i].who === who) o = opponents[i];
    if (!o) return;
    var at = o.root.position, me = RC.player.state.pos;
    var x = who.x, z = who.z, d = Math.hypot(me.x - x, me.z - z);
    var yaw = o.root.rotation.y;
    if (o.stagger <= 0) {
      var turn = angle(yawTo(at, me) - yaw);
      yaw += Math.max(-6 * dt, Math.min(6 * dt, turn));
      var near = o.poses.reach.punch;
      if (o.officer && d > near && !o.poses.busy) {
        var pace = Math.min(1.6 * dt, d - near);
        var next = { x: x + (me.x - x) / d * pace, z: z + (me.z - z) / d * pace };
        if (!blocked({ x: x, z: z }, next)) { x = next.x; z = next.z; }
      }
    }
    if (o.cop) {
      who.x = x;
      who.z = z;
      who.v = who.vx = who.vz = 0;
      o.root.rotation.y = yaw;
    } else RC.pedestrians.stand(who, x, z, yaw, dt);
  }

  function think(o) {
    var me = RC.player.state.pos, at = o.root.position;
    var d = Math.hypot(me.x - at.x, me.z - at.z);
    if (!o.officer) {
      var facing = Math.abs(angle(yawTo(at, me) - o.root.rotation.y));
      var ready = !o.poses.busy && !o.stagger && clock >= o.ready && facing < 0.5 &&
        !opponents.some(function (other) { return other !== o && other.swingUntil > clock; });
      var action = RC.pedestrians.defend(o.who, {
        provocation: o.provocation, distance: d, reach: o.poses.reach.punch + 0.3,
        visible: Math.abs(at.y - me.y) < 0.6 && !blocked(at, me) && RC.crewCover.reachable(at, me),
        armed: !RC.combatInput.unarmed, ready: ready, reeling: o.stagger > 0
      });
      o.provocation = null;
      if (action === 'disengage') { release(o); return; }
      if (action === 'counter' && attack(o, 'punch')) o.swingUntil = clock + 1;
      guard(o, action === 'guard' && !o.poses.busy && clock - o.since >= 0.2);
      return;
    }
    if (d > GIVE_UP || clock - o.since > SPENT) { release(o); return; }
    var coming = player.poses.busy && d < 1.6;
    if (coming && !o.wasComing) o.covers = Math.random() < 0.35;
    o.wasComing = coming;
    guard(o, coming && o.covers && !o.poses.contact);
    if (o.guardSince !== null || clock < o.ready || d > o.poses.reach.punch + 0.2) return;
    var kind = Math.random() < 0.25 ? 'kick' : 'punch';
    if (attack(o, kind)) o.ready = clock + random(1.1, 2.1);
  }

  /* ---- the frame ---- */

  function restore() {
    if (player) {
      if (player.lean) {
        player.lean.spine.rotation.x -= player.lean.bend;
        player.lean = null;
      }
      player.poses.restore();
    }
    opponents.forEach(function (o) { o.poses.restore(); });
  }

  function update(dt) {
    clock += dt;
    var me = playerFighter();
    if (!me) return;
    var input = RC.combatInput.consume();
    if (!onFoot()) {
      me.challenge = null;
      me.guardSince = null;
      while (opponents.length) release(opponents[0]);
      /* indoors there is nobody to fight, but a held guard still shows */
      if (RC.lanFoot) RC.lanFoot.guard(false);
      if (standing() && input.guard) {
        me.poses.guard(true);
        me.poses.update(dt);
      } else me.poses.stop();
      return;
    }
    /* Only a melee knockout drains balance to zero. Leave other falls
       and hospital treatment to the player and weapons systems. */
    if (me.health === 0) {
      me.health = me.max * 0.4;
      me.winded = WINDED;
      me.stagger = 0.65;
      me.recent.length = 0;
      RC.hud.flash('Winded — catch your breath');
    } else {
      me.winded = Math.max(0, me.winded - dt);
      /* Repeated punches should wear him down, not let him recover
         between blows and cross the warning threshold repeatedly. */
      var rate = me.winded > 0 ? 2 : opponents.length ? 4 : 10;
      if (clock - me.lastHit < 2) rate = 0;
      me.health = Math.min(me.max, me.health + rate * dt);
    }
    me.stagger = Math.max(0, me.stagger - dt);
    guard(me, input.guard);
    if (RC.lanFoot) RC.lanFoot.guard(me.guardSince !== null);
    if ((input.punch || input.kick) && !input.guard) {
      var nearest = faceNearest();
      var kind = input.kick ? 'kick' : 'punch';
      if (attack(me, kind)) {
        me.challenge = nearest && nearest.who ? nearest : null;
        if (RC.lanFoot) RC.lanFoot.swung(kind);
      }
    }
    me.poses.update(dt);
    if (me.winded > 0) {
      /* Catch his breath over bent hips, easing out as he steadies.
         Restore before the next gait pass even when no fists are up. */
      var spine = RC.player.body.rig.spine;
      var bend = -0.38 * Math.min(1, (WINDED - me.winded) * 5) * me.winded / WINDED;
      spine.rotation.x += bend;
      me.lean = { spine: spine, bend: bend };
    }
    var blow = me.poses.contact;
    if (blow) {
      var target = struck(blow.kind);
      if (target) {
        provoke(target, 'hit');
        var push = land(me, target, blow.kind);
        if (target.health <= 0) knockOut(target, push);
      } else if (me.challenge && !me.challenge.officer) {
        var w = me.challenge.who, at = me.root.position;
        if (!w.down && !w.dead && w.root.parent && !w.task &&
            Math.hypot(w.x - at.x, w.z - at.z) <= 1.8 && !blocked(at, w) &&
            Math.abs(angle(yawTo(w, at) - w.root.rotation.y)) < 1.5) {
          provoke(me.challenge, 'challenge');
        }
      }
      me.challenge = null;
    }
    opponents.slice().forEach(function (o) {
      if (!me.health) return;  /* another blow already ended this fight */
      /* run down, shot or gone meanwhile */
      var gone = o.cop ? RC.police.footOfficers.indexOf(o.who) < 0 || o.who.arresting :
        o.who.down || o.who.dead || !o.root.parent;
      if (gone) {
        o.poses.stop();
        o.who.melee = null;
        opponents.splice(opponents.indexOf(o), 1);
        return;
      }
      o.stagger = Math.max(0, o.stagger - dt);
      think(o);
      if (opponents.indexOf(o) < 0) return;
      o.poses.update(dt, me.root.position.clone().setY(me.root.position.y + 1));
      var hit = o.poses.contact;
      if (!hit || inReach(o, me, hit.kind) === null) return;
      if (!o.officer && Math.hypot(hit.point.x - me.root.position.x,
          hit.point.z - me.root.position.z) > 0.4) return;
      var away = land(o, me, hit.kind);
      o.since = clock;
      if (RC.satnavHealth) RC.satnavHealth.hurt(hit.kind === 'kick' ? 7 : 4);
      if (me.health <= 0) {
        me.guardSince = null;
        me.poses.stop();
        RC.player.knockDown(away.x, away.z, 0.3);
        while (opponents.length) release(opponents[0]);
      }
    });
  }

  function reset() {
    restore();
    if (player) player.poses.stop();
    opponents.forEach(function (o) {
      o.poses.stop();
      o.who.melee = null;
    });
    opponents = [];
    player = null;
  }

  return {
    restore: restore, update: update, reset: reset, attack: attack, guard: guard,
    inReach: inReach, suffer: suffer,
    sound: function (event, root, kind, id) { sound(event, { root: root, id: id }, kind); },
    rules: { damage: DAMAGE, hurts: HURTS, guarded: GUARDED, stagger: STAGGER, cooldown: COOLDOWN },
    get player() { return player; },
    get opponents() { return opponents; }
  };
})();
