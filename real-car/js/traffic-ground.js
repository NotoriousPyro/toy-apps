/* Real Car — js/traffic-ground.js: the road surface under AI wheels.
 *
 * RC.trafficGround = { heightAt, contacts, sample, apply }
 *
 * AI vehicles used to be posed at y=0 with a kerb-only height query, so
 * on a country crest (up to 1.5 m over RC.roadProfile) they sank into
 * the drawn road. This module samples the shared surface profile at
 * each wheel contact and poses the car on the plane through the four
 * samples: signed height, pitch from front/rear, roll (camber) from
 * left/right. The profile is deterministic, so host and LAN guest
 * compute the same pose from the same x, z and heading without sending
 * heights over the wire.
 *
 * contacts(mesh)   wheel contact offsets in vehicle space, cached on the
 *                  mesh (front left/right, then rear left/right; the
 *                  footprint fallback when the model lists no pivots).
 * sample(list, x, z, yaw, heightFn)  -> { h:[4], y, pitch, roll }.
 *                  heightFn defaults to RC.roadProfile.heightAt; a kerb
 *                  query can be passed to lift single wheels. The last
 *                  pose is cached on the list, so repeated applies at an
 *                  unmoved pose cost no new height queries.
 * apply(v, heightFn)  poses v.mesh at (v.x, v.z, mesh.rotation.y): body
 *                  height and tilt, per-wheel residuals (damage-aware)
 *                  and the contact shadow. Returns the sample, or null
 *                  when there is nothing to pose (no mesh, or a car
 *                  vehicle-roll.js has laid over).
 *
 * js/road-contact.js (per-wheel suspension) builds on contacts+sample.
 * Classic script, self-registers on window.RC; THREE is only needed for
 * reading wheel pivots, and only when a model exposes them.
 */
window.RC = window.RC || {};
RC.trafficGround = (function () {
  'use strict';

  function heightAt(x, z) {
    var P = RC.roadProfile;
    return P && P.ready ? P.heightAt(x, z) : 0;
  }

  function contacts(mesh) {
    var data = mesh.userData || (mesh.userData = {});
    if (data.groundContacts) return data.groundContacts;
    var wheels = data.wheels || [];
    var size = data.size || { x: 1.9, z: 4.4 };
    var list = [];
    for (var i = 0; i < 4; i++) {
      var node = wheels[i] || null;
      var p = null;
      if (node && typeof THREE !== 'undefined' && mesh.worldToLocal) {
        /* local offset through the world transform: exact whatever the
           mesh's own pose is, and stable while the wheels only steer */
        mesh.updateMatrixWorld(true);
        p = mesh.worldToLocal(node.getWorldPosition(new THREE.Vector3()));
      }
      if (!p) {
        p = { x: (i % 2 ? 1 : -1) * size.x * 0.4, z: (i < 2 ? -1 : 1) * size.z * 0.3 };
      }
      list.push({ x: p.x, z: p.z, node: node, rest: node ? node.position.y : 0 });
    }
    data.groundContacts = list;
    return list;
  }

  function sample(list, x, z, yaw, heightFn) {
    var fn = heightFn || heightAt;
    var key = list._pose;
    if (key && key.x === x && key.z === z && key.yaw === yaw && key.fn === fn) {
      return key.result;
    }
    var c = Math.cos(yaw), s = Math.sin(yaw);
    var h = [];
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      /* vehicle space (x right, z back) through the heading, as car.js
         sampleGround maps it: right is (cos h, -sin h), back (sin h, cos h) */
      h.push(fn(x + c * p.x + s * p.z, z - s * p.x + c * p.z));
    }
    var front = (h[0] + h[1]) / 2, rear = (h[2] + h[3]) / 2;
    var left = (h[0] + h[2]) / 2, right = (h[1] + h[3]) / 2;
    var result = {
      h: h,
      y: (front + rear) / 2,
      roll: Math.atan2(right - left, list[1].x - list[0].x),
      pitch: Math.atan2(front - rear, list[2].z - list[0].z)
    };
    list._pose = { x: x, z: z, yaw: yaw, fn: fn, result: result };
    return result;
  }

  function apply(v, heightFn) {
    var mesh = v && v.mesh;
    if (!mesh || !mesh.rotation) return null;
    /* a car vehicle-roll.js has laid over keeps its pose */
    if (RC.vehicleRoll && RC.vehicleRoll.lie && RC.vehicleRoll.lie(mesh)) return null;
    var list = contacts(mesh);
    var yaw = mesh.rotation.y;
    var s = sample(list, v.x, v.z, yaw, heightFn);
    mesh.position.y = s.y;
    mesh.rotation.set(s.pitch, yaw, s.roll, 'YXZ');
    /* each wheel keeps the residual between its own ground height and
       the body plane, so no wheel floats or sinks, even mid-crest or
       with one wheel on a kerb; a damaged wheel keeps its own rest */
    var damage = mesh.userData && mesh.userData.wheelDamage;
    var effects = damage && damage.effects;
    for (var i = 0; i < list.length; i++) {
      var w = list[i];
      if (!w.node) continue;
      var rest = w.rest;
      var hurt = damage && damage.wheels && damage.wheels[i];
      if (hurt && hurt.node === w.node && RC.models && RC.models.wheelDamage) {
        rest = RC.models.wheelDamage.wheelHeight(hurt, effects);
      }
      w.node.position.y = rest + s.h[i] - s.y - s.roll * w.x + s.pitch * w.z;
    }
    /* the flat shadow lies on the lowest wheel's ground */
    if (v.shadow === undefined) {
      v.shadow = mesh.getObjectByName ? mesh.getObjectByName('contact-shadow') : null;
    }
    if (v.shadow) {
      v.shadow.position.y = Math.min(s.h[0], s.h[1], s.h[2], s.h[3]) - s.y + 0.04;
      v.shadow.rotation.set(-Math.PI / 2 - s.pitch, 0, -s.roll, 'ZXY');
    }
    return s;
  }

  return { heightAt: heightAt, contacts: contacts, sample: sample, apply: apply };
})();
