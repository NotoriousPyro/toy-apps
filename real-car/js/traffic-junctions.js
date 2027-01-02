/* Real Car — js/traffic-junctions.js: drivers show their intentions and
 * yield before turns. A driver with a planned turn signals it on the
 * approach to a junction, waits for oncoming traffic when turning left
 * across it, and gives way to people on the crossing. Works alongside
 * the lights, queue and exit-space checks in js/traffic.js; emergency
 * vehicles keep their priority and nobody waits for a car that is
 * stopped, so two drivers never hold each other for good.
 *
 * RC.trafficJunctions = {
 *   approach(v, distToNode, endNode, f, others)
 *     once a frame on the way to a junction: signals the planned turn
 *     through the working indicators and returns { hold: true } when
 *     the driver must wait, else null
 *   plannedSide(v)
 *     'left', 'right' or null: the turn the trip plan takes at the next
 *     node, read from the road graph
 * }
 */
window.RC = window.RC || {};
RC.trafficJunctions = (function () {
  'use strict';

  var SIGNAL_DIST = 30;   /* m before the node to begin signalling */
  var CORNER = 0.6;       /* rad: less of a change of course is a bend */
  var LEFT_LOOK = 35;     /* m along the opposing approach to watch */
  var LEFT_GAP = 2.2;     /* s an oncoming car needs before we turn across it */

  function angle(a) { return Math.atan2(Math.sin(a), Math.cos(a)); }

  function graphNodes() {
    return (RC.data && RC.data.graph && RC.data.graph.nodes) || {};
  }

  /* The side the planned turn at the end of this edge goes to, from the
     trip path and the road graph: 'left', 'right' or null (straight on,
     no plan, or no trip). Same heading convention as the indicators:
     forward is -z, so the left of the car is -x. */
  function plannedSide(v) {
    var t = v.trip;
    if (!t || !t.path || !t.path.length || !v.edge) return null;
    var next = t.path[0];
    var nodes = graphNodes();
    var endId = v.dir > 0 ? v.edge.b : v.edge.a;
    var nd = nodes[endId];
    if (!nd) return null;
    /* the far end of the road the plan turns into */
    var farId = next.dir > 0 ? next.e.b : next.e.a;
    var fd = nodes[farId];
    if (!fd) return null;
    var outX = fd.x - nd.x, outZ = fd.z - nd.z;
    var ol = Math.sqrt(outX * outX + outZ * outZ);
    if (ol < 0.01) return null;
    outX /= ol; outZ /= ol;
    /* heading change from the car's current course to the new road */
    var turned = angle(Math.atan2(-outX, -outZ) - Math.atan2(-v.fx, -v.fz));
    if (Math.abs(turned) > 2.6) return 'left';   /* a U-turn signals left */
    return turned > CORNER ? 'left' : turned < -CORNER ? 'right' : null;
  }

  /* An oncoming car close enough that turning left across it now would
     cut it off. A car already signalling its own left turn from the
     opposite side crosses nothing of ours; a stopped or crawling car is
     no hazard, and waiting for one would deadlock the junction. */
  function oncomingClose(v, endNode, others) {
    var nodes = graphNodes();
    var nd = nodes[endNode];
    if (!nd) return false;
    for (var i = 0; i < others.length; i++) {
      var o = others[i];
      if (o === v || o.dead || o.wreck || !o.edge || o.turn) continue;
      /* approaching the same node from another road */
      var oEnd = o.dir > 0 ? o.edge.b : o.edge.a;
      if (oEnd !== endNode) continue;
      /* roughly head-on: the opposite approach */
      if (o.fx * v.fx + o.fz * v.fz > -0.3) continue;
      var dx = o.x - nd.x, dz = o.z - nd.z;
      var dist = Math.sqrt(dx * dx + dz * dz);
      if (dist > LEFT_LOOK) continue;
      /* an oncoming car also turning left crosses nothing of ours */
      if (o.indicatorIntent === 'left' || o.junctionSignal === 'left') continue;
      /* stopped or crawling: no hazard */
      if (o.speed < 2) continue;
      /* time for it to reach the node: too soon to turn across */
      if (dist / o.speed < LEFT_GAP) return true;
    }
    return false;
  }

  /* Once a frame on the way to a junction. Signals the planned turn and
     says whether the driver must hold. The indicators cancel the signal
     themselves when the turn curve ends (intentCurve); we only call
     intend() when our side changes, so the flash phase is not reset and
     a parking signal on the same lamps is never cleared from under it. */
  function approach(v, distToNode, endNode, f, others) {
    /* siren units and police keep their priority: no early signal, no yield */
    if (v.mesh && v.mesh.userData && v.mesh.userData.sirenActive) return null;
    if (v.emergency || v.type === 'cruiser' || v.directPursuit) return null;
    var side = plannedSide(v);
    var indicators = RC.models && RC.models.trafficIndicators;
    if (indicators) {
      if (v.turn) {
        /* in the turn: the indicator system owns the lamps via intentCurve */
        v.junctionSignal = null;
      } else if (side && distToNode < SIGNAL_DIST) {
        /* approaching a planned turn: signal it, once per side */
        if (v.junctionSignal !== side) {
          v.junctionSignal = side;
          indicators.intend(v, side);
        }
      } else if (v.junctionSignal) {
        /* plan changed or out of range: cancel, unless parking owns the lamps */
        if (!v.parkSignal) indicators.intend(v, null);
        v.junctionSignal = null;
      }
    }
    /* a left turn crosses the oncoming lane: wait for a gap */
    if (side === 'left' && !v.turn && distToNode < LEFT_LOOK &&
        oncomingClose(v, endNode, others)) {
      return { hold: true };
    }
    return null;
  }

  return { approach: approach, plannedSide: plannedSide };
})();
