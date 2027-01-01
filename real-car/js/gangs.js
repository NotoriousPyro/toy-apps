/* One gathering per nearby lawn. Only incoming shots start a fight.
 * Crew roots carry crewId so a shooter from another encounter can join in. */
window.RC = window.RC || {};
RC.gangs = (function () {
  'use strict';

  var groups = new Map();

  function makeMember(crew, look, at, yaw, armed, stopPose) {
    var root = RC.models.characters.pedestrian(look.model);
    RC.pedestrians.dress(root, look);
    var rig = RC.pedestrians.rigWalker(root);
    root.position.set(at.x, RC.car.groundHeight(at.x, at.z), at.z);
    root.rotation.y = yaw;
    root.userData.weaponTarget = 'person';
    root.userData.crewId = crew.id;
    var shadow = RC.player.makeContactShadow(0.95);
    shadow.name = 'crew-contact-shadow';
    RC.core.scene.add(root, shadow);
    var m = { root: root, rig: rig, gait: RC.gait.make(rig, root),
      weapon: armed ? RC.models.crewWeapon(root, rig) : null, shadow: shadow };
    m.unregister = RC.pedestrians.registerActor(root, rig, m.gait, function () {
      if (stopPose) stopPose();
      if (m.weapon) m.weapon.stop();
    });
    return m;
  }

  function updateShadow(m) {
    var feet = m.gait.feet, p = m.root.position;
    if (m.root.userData.shotDown) {
      m.shadow.position.set(p.x, RC.car.groundHeight(p.x, p.z) + 0.015, p.z);
    } else {
      m.shadow.position.set((feet[0].x + feet[1].x) / 2, p.y + 0.015,
        (feet[0].z + feet[1].z) / 2);
    }
  }

  function removeMember(m) {
    m.unregister();
    RC.pedestrians.disposeWalker(m.root);
    RC.core.scene.remove(m.shadow);
    m.shadow.geometry.dispose();
    m.shadow.material.dispose();
  }

  function spawn(crew, spot, index) {
    var members = [];
    function stopPose() { group.idle.stop(); }
    for (var i = 0; i < 3; i++) {
      var look = crew.looks[(index * 3 + i) % crew.looks.length];
      var yaw = spot.heading + i * 2 * Math.PI / 3;
      var at = { x: spot.x + Math.sin(yaw) * 1.25, z: spot.z + Math.cos(yaw) * 1.25 };
      var m = makeMember(crew, look, at, yaw, i < 2, stopPose);
      m.home = m.root.position.clone();
      m.path = [];
      members.push(m);
    }
    var group = { crew: crew, members: members, idle: RC.crewIdle.make(members),
      cursor: RC.crewThreats.latest, target: null, quiet: 0, returning: false };
    return group;
  }

  function remove(group) {
    group.idle.stop();
    group.members.forEach(removeMember);
  }

  function reset() {
    groups.forEach(remove);
    groups.clear();
  }

  function chest(target) {
    var player = target === RC.player;
    if (player ? RC.player.down || RC.homes.active || RC.arrest.active :
        !target.parent || !target.visible || target.userData.shotDown) return null;
    if (player && RC.player.state.mode === 'foot') return RC.player.crouch().chest(new THREE.Vector3());
    var p = player ? RC.player.state.pos.clone() : target.getWorldPosition(new THREE.Vector3());
    p.y += player && RC.player.state.mode === 'driving' ? 0.85 : 1.15;
    return p;
  }

  function incoming(group) {
    var latest = RC.crewThreats.latest, last = null;
    if (group.cursor === latest) return;
    group.members.forEach(function (m) {
      if (m.down) return;
      RC.crewThreats.query(m.root, group.cursor).forEach(function (shot) {
        var who = shot.shooter;
        if (!who || (last && last.id >= shot.id)) return;
        if (who !== RC.player && (!who.userData || who.userData.crewId === group.crew.id)) return;
        last = shot;
      });
    });
    group.cursor = latest;
    if (!last) return;
    var aim = chest(last.shooter);
    if (!aim) return;
    group.quiet = 0;
    if (last.shooter === group.target) return;
    group.idle.stop();
    group.target = last.shooter;
    group.lastSeen = last.from.clone();
    group.returning = false;
    var defending = false;
    group.members.forEach(function (m) {
      if (m.root.userData.shotDown) return;
      m.sightDelay = 0;
      m.searching = false;
      var at = m.root.position;
      // Keep one defender in place even if the first hit felled a gunman.
      var flank = m.weapon && defending;
      if (m.weapon) defending = true;
      m.refuge = flank ? RC.crewCover.choose(at, aim, m.root) : null;
      if (m.refuge) {
        var leg = m.refuge.path[0].clone().sub(at);
        var toShooter = aim.clone().sub(at);
        toShooter.y = 0;
        // A distant refuge leaves no time to peek. Never run through the attacker.
        if (at.distanceTo(m.refuge.cover) > 12 ||
            leg.dot(toShooter) > 0.9 * toShooter.length() * leg.length()) m.refuge = null;
      }
      m.path = m.refuge ? m.refuge.path.slice() : [];
      m.timer = 0.6;
      m.peeking = false;
      if (!m.weapon || (flank && !m.refuge)) {
        var away = at.clone().sub(aim);
        away.y = 0;
        if (m.weapon) away.set(-away.z, 0, away.x);
        var end = at.clone().add(away.setLength(m.weapon ? 2 : 9));
        if (RC.crewCover.reachable(at, end)) m.path.push(end);
      }
    });
  }

  function disengage(group) {
    group.target = null;
    group.returning = true;
    group.members.forEach(function (m) {
      m.path = [];
      if (m.refuge && !RC.crewCover.reachable(m.root.position, m.home)) {
        m.path.push(m.refuge.peek);
      }
      if (m.root.position.distanceTo(m.home) > 0.05) m.path.push(m.home);
      m.refuge = null;
    });
  }

  function move(m, dt, aim) {
    var root = m.root, at = root.position;
    if (m.refuge && !m.path.length) {
      m.timer -= dt;
      if (m.timer <= 0) {
        if (RC.crewCover.hidden(m.refuge.cover, aim)) {
          m.peeking = !m.peeking;
          m.path.push(m.peeking ? m.refuge.peek : m.refuge.cover);
          m.timer = m.peeking ? 2.1 : 0.75;
        } else m.refuge = null;
      }
    }
    var goal = m.path[0];
    if (goal && !RC.crewCover.reachable(at, goal)) {
      m.path.length = 0;
      m.refuge = goal = null;
    }
    var face = goal || aim;
    var delta = face ? Math.atan2(at.x - face.x, at.z - face.z) - root.rotation.y : 0;
    delta = Math.atan2(Math.sin(delta), Math.cos(delta));
    root.rotation.y += Math.max(-6 * dt, Math.min(6 * dt, delta));
    if (goal && Math.abs(delta) < 0.6) {
      var step = (aim ? 3.6 : 1.55) * (RC.npcWounds ? RC.npcWounds.slow(root) : 1) * dt;
      var dist = Math.hypot(at.x - goal.x, at.z - goal.z);
      at.lerp(goal, Math.min(1, step / Math.max(0.001, dist)));
      at.y = RC.car.groundHeight(at.x, at.z);
      if (dist <= step) m.path.shift();
    }
    m.gait.step(dt, at.x, at.y, at.z, root.rotation.y, RC.car.groundHeight);
    return aim && !goal && (!m.refuge || m.peeking) && Math.abs(delta) < 0.22;
  }

  function step(group, dt) {
    var aim = group.target && chest(group.target);
    group.quiet += dt;
    if (group.target && (!aim || group.quiet >= 8 ||
        aim.distanceTo(group.members[0].home) > 55)) {
      disengage(group);
      aim = null;
    }
    var changed = false;
    group.members.forEach(function (m) {
      if (m.weapon) m.weapon.restore();
      if (!m.down && m.root.userData.shotDown) {
        m.down = changed = true;
      }
      if (m.down) updateShadow(m);
    });
    var live = group.members.filter(function (m) { return !m.down; });
    if (group.returning && live.every(function (m) { return !m.path.length; })) {
      group.returning = false;
      changed = true;
    }
    if (changed) group.idle = RC.crewIdle.make(live);
    var talking = !aim && !group.returning && live.length > 1;
    if (talking) group.idle.update(dt);
    live.forEach(function (m) {
      var point = aim;
      /* once hit, he gets behind something if there is anything near */
      if (aim && !m.covered && RC.npcWounds && RC.npcWounds.hurt(m.root)) {
        m.covered = true;
        var refuge = !m.refuge && RC.crewCover.choose(m.root.position, aim, m.root);
        if (refuge && m.root.position.distanceTo(refuge.cover) <= 12) {
          m.refuge = refuge;
          m.path = refuge.path.slice();
          m.timer = 0.6;
          m.peeking = false;
        }
      }
      if (aim && group.target === RC.player && RC.player.state.mode === 'foot') {
        m.sightDelay -= dt;
        if (m.sightDelay <= 0) {
          var eye = m.root.position.clone();
          eye.y += 1.55;
          m.seen = RC.weapons.exposed(eye, m.root);
          m.sightDelay = 0.16;
          if (m.seen) group.lastSeen.copy(m.seen);
          if (!m.seen && !m.searching && m.weapon && !m.refuge &&
              RC.crewCover.reachable(m.root.position, group.lastSeen)) {
            m.path = [group.lastSeen.clone()];
            m.searching = true;
          } else if (m.seen && m.searching) {
            m.path.length = 0;
            m.searching = false;
          }
        }
        point = m.seen;
      }
      var firing = !talking && move(m, dt, point || (aim && group.lastSeen)) && !!point;
      if (m.weapon) {
        m.weapon.update(dt, firing ? 'aim' : aim ? 'ready' : 'holster', firing ? point : null);
        RC.crewFire.update(dt, m.root, m.weapon, firing ? group.target : null, point);
      }
      updateShadow(m);
    });
  }

  function update(dt) {
    var pos = RC.player.state.pos;
    RC.data.gangTerritories.crews.forEach(function (crew) {
      crew.spots.forEach(function (spot, index) {
        var distance = Math.hypot(pos.x - spot.x, pos.z - spot.z);
        if (distance < 95 && !groups.has(spot)) groups.set(spot, spawn(crew, spot, index));
        if (distance > 120 && groups.has(spot)) {
          remove(groups.get(spot));
          groups.delete(spot);
        }
      });
    });
    // Snapshot all threats before any group can fire this frame.
    groups.forEach(incoming);
    groups.forEach(function (group) { step(group, dt); });
  }

  return { reset: reset, update: update, makeMember: makeMember,
    removeMember: removeMember, updateShadow: updateShadow };
})();
