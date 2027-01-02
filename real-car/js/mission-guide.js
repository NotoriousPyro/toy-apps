/* Real Car — mission guide: the satnav's second route, to the tracked
 * mission's current objective, beside any route of his own.
 *
 * RC.missionGuide = {
 *   update()     every frame of play, before RC.satnav.update. Follows the
 *                objective of the tracked mission, from
 *                RC.missions.objectiveTarget()
 *   reset()      at the start of a round
 *   guided()     which of the two gives the turn instructions: RC.satnav
 *                (his own) or RC.satnav.mission
 *   stop()       the cross on those instructions: ends his own route, or
 *                quietens the mission's, whose line stays on the map
 *   resume()     turn instructions for the running mission again, at its
 *                current step, also beside a route of his own
 *   canResume()  whether resume() would change anything
 *   track(id)    track a mission from the Missions list or the map: a
 *                running one at its current step, an available one to its
 *                giver without starting it. False when there is nothing
 *                to lead to
 *   untrack()    stop tracking: route, compass, marker, HUD line and turn
 *                instructions clear at once; the mission itself runs on,
 *                and his own route and the map's icons stay
 *   off()        whether he has switched tracking off
 *   tracked()    the stable id of the tracked mission, or null
 *   follow()     a new mission starts (js/missions.js): track it whatever
 *                was switched off
 *   draw(ctx, project, width, height, round)   the labelled objective marker
 *                on a map; on the round radar it waits on the rim when the
 *                objective is farther than the map shows
 * }
 *
 * One stable mission id (RC.missions.objectiveTarget().mission) names the
 * tracked mission across its steps, for the route, the compass, the
 * marker, the HUD and the turn guidance alike. Switching tracking off
 * stays off through that mission's own step changes, a reopened map and
 * Continue, until he tracks again or a new mission starts. His own route
 * (pin, list, coordinates) has the instructions until it ends or he
 * clears it; then the mission has them again. */
window.RC = window.RC || {};
RC.missionGuide = (function () {
  'use strict';

  var MOVED = 25;          /* m a moving objective goes before a new route */
  var BACK = 30;           /* m away again after arriving: guide him back */
  var ARRIVAL = 3000;      /* ms his own route's arrival is left standing */
  /* violet: no shop ring, place badge or landmark wears it */
  var COLOR = '#b388ff', DARK = '#101820';

  var current = null;      /* key of the objective being followed */
  var quiet = false;       /* he stopped its instructions */
  var aside = null;        /* target of his own route, passed over for the mission */
  var ended = { version: -1, at: 0 };   /* when his own route stopped driving */
  var trackedId = null;    /* stable id of the tracked mission */
  var deselected = false;  /* he switched tracking off */
  var offId = null;        /* the mission switched off: its own steps stay off */
  var giverRoute = null;   /* id of an available mission tracked to its giver */

  function objective() {
    return (RC.missions && RC.missions.objectiveTarget && RC.missions.objectiveTarget()) || null;
  }

  function me() {
    var p = RC.player && RC.player.state;
    return p && p.pos ? p.pos : RC.car.state.pos;
  }

  function start(t) {
    RC.satnav.mission.start({ x: t.x, z: t.z, name: t.name, radius: t.radius,
      mission: t.mission || t.key });
  }

  function stopped() {
    if (RC.satnav.mission.state.target) RC.satnav.mission.stop();
  }

  /* the markers, arrow and line follow the selection at once, also while
     the map dialog has the game paused */
  function refreshed() {
    if (RC.missions && typeof RC.missions.refresh === 'function') RC.missions.refresh();
  }

  /* switched off, and for which mission (null: on again), kept in the save
     so that it is still off after Continue */
  function switched(off, id) {
    deselected = off;
    offId = (off && id) || null;
    if (!RC.save) return;
    var data = RC.save.load(), value = off ? offId || '' : null;
    if (data.trackingOff === value) return;
    data.trackingOff = value;
    RC.save.save();
  }

  /* a new round: only what the save holds stays */
  function forget() {
    current = aside = null;
    quiet = false;
    trackedId = giverRoute = null;
    var saved = RC.save ? RC.save.load().trackingOff : null;
    deselected = typeof saved === 'string';
    offId = saved || null;
    stopped();
  }

  function update() {
    var t = objective(), s = RC.satnav.mission.state;
    if (!t) {
      /* nothing running: an available mission tracked to its giver keeps
         its route; anything else stops */
      if (giverRoute && !deselected && s.target && s.target.mission === giverRoute) return;
      stopped();
      current = null;
      if (!deselected) trackedId = giverRoute = null;
      return;
    }
    var id = t.mission || t.key;
    if (deselected) {
      /* off through this mission's own step changes; a different mission
         starting lifts it (missions.begin also calls follow()) */
      if (id === offId) { stopped(); current = null; return; }
      switched(false);
    }
    if (giverRoute === id) giverRoute = null;   /* it started: follow its steps */
    if (id !== trackedId || t.key !== current) {
      trackedId = id;
      current = t.key;
      quiet = false;
      start(t);
    } else if (!s.target || Math.hypot(s.target.x - t.x, s.target.z - t.z) > MOVED ||
        s.status === 'arrived' && Math.hypot(me().x - t.x, me().z - t.z) > BACK) start(t);
  }

  function ownHasWord() {
    var s = RC.satnav.state;
    if (!s.target || s.target === aside) return false;
    if (s.status === 'driving') return true;
    if (ended.version !== s.version) ended = { version: s.version, at: performance.now() };
    return performance.now() - ended.at < ARRIVAL;
  }

  function guided() {
    return ownHasWord() || quiet || deselected || !RC.satnav.mission.state.target ?
      RC.satnav : RC.satnav.mission;
  }

  function stop() {
    if (guided() === RC.satnav.mission) quiet = true;
    else RC.satnav.stop();
  }

  function canResume() {
    return !!objective() && guided() !== RC.satnav.mission;
  }

  function resume() {
    var t = objective();
    if (!t) return;
    switched(false);
    giverRoute = null;
    trackedId = t.mission || t.key;
    current = t.key;
    quiet = false;
    aside = RC.satnav.state.target;
    start(t);
    refreshed();
  }

  function track(id) {
    var t = RC.missions && typeof RC.missions.trackTarget === 'function' ?
      RC.missions.trackTarget(id) : null;
    if (!t) return false;
    switched(false);
    trackedId = id;
    giverRoute = t.giver ? id : null;
    current = t.key;
    quiet = false;
    aside = RC.satnav.state.target;
    start(t);
    refreshed();
    return true;
  }

  function untrack() {
    var s = RC.satnav.mission.state, t = objective();
    switched(true, trackedId || (s.target && s.target.mission) || (t && (t.mission || t.key)));
    trackedId = giverRoute = null;
    current = null;
    quiet = true;
    aside = null;
    stopped();
    refreshed();
  }

  /* a new mission starts: track it whatever was switched off */
  function follow() {
    switched(false);
    giverRoute = null;
  }

  function draw(ctx, project, width, height, round) {
    if (deselected) return;
    var s = RC.satnav.mission.state;
    var t = s.target ? { x: s.target.x, z: s.target.z, name: s.target.name || '' } : objective();
    if (!t) return;
    var at = project(t);
    if (!at) return;
    var x = at.x, y = at.y, off = false;
    if (round) {
      var dx = x - width / 2, dy = y - height / 2, d = Math.hypot(dx, dy), rim = width / 2 - 11;
      if (d > rim) {
        off = true;
        x = width / 2 + dx / d * rim;
        y = height / 2 + dy / d * rim;
      }
    }
    var r = height < 120 ? 5 : 7;
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.translate(x, y);
    ctx.beginPath();
    ctx.moveTo(0, -r); ctx.lineTo(r, 0); ctx.lineTo(0, r); ctx.lineTo(-r, 0);
    ctx.closePath();
    /* a white halo keeps the mark legible where a route crosses it */
    ctx.lineWidth = 6.5;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.lineWidth = 4;
    ctx.strokeStyle = DARK;
    ctx.stroke();
    ctx.fillStyle = COLOR;
    ctx.fill();
    if (off) {
      /* points on, past the rim */
      ctx.rotate(Math.atan2(dy, dx));
      ctx.beginPath();
      ctx.moveTo(r + 6, 0); ctx.lineTo(r + 1, -4); ctx.lineTo(r + 1, 4);
      ctx.closePath();
      ctx.stroke();
      ctx.fill();
      ctx.rotate(-Math.atan2(dy, dx));
    }
    ctx.font = 'bold ' + (height < 120 ? 9 : 11) + 'px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    var half = ctx.measureText(t.name).width / 2 + 2;
    /* below the mark, or above it near the foot of the map; inside the sides */
    var ty = y > height * 0.65 ? -r - 8 : r + 8;
    var room = width / 2 - 4;
    if (round) {
      var up = y + ty - height / 2;
      room = Math.sqrt(Math.max(0, (width / 2 - 5) * (width / 2 - 5) - up * up));
    }
    room = Math.max(0, room - half);
    var tx = Math.max(width / 2 - room, Math.min(width / 2 + room, x)) - x;
    ctx.lineWidth = 3.5;
    ctx.strokeText(t.name, tx, ty);
    ctx.fillStyle = COLOR;
    ctx.fillText(t.name, tx, ty);
    ctx.restore();
  }

  return { reset: forget, update: update, guided: guided, stop: stop, resume: resume,
    canResume: canResume, track: track, untrack: untrack, follow: follow,
    off: function () { return deselected; },
    tracked: function () { return deselected ? null : trackedId; },
    draw: draw };
})();
