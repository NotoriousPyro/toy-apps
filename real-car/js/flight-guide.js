/* Real Car — js/flight-guide.js: how to fly, in words. Each aircraft gets a
 * short tip in the notice area when it first matters (aboard, up, coming
 * down), once a visit; the Controls screen keeps the whole of it.
 *
 * RC.flightGuide = { update(craft, height), quiet(), rows(touch) } */
window.RC = window.RC || {};
RC.flightGuide = (function () {
  'use strict';

  var SHOW_MS = 8000;
  var HELI_UP = 4, PLANE_UP = 30;   /* m, where the flying tip comes */
  var told = {}, line = null;

  /* the key bound to an action, as it is printed on it */
  function key(action) {
    var code = RC.data.inputMap.keys[action][0];
    return code.replace(/^Key|^Arrow/, '');
  }

  /* what to press, on a keyboard or on the pads */
  function names(touch) {
    if (touch) {
      return { power: 'Power', slow: 'Slow', left: '\u25c0', right: '\u25b6', yaw: 'Yaw pads',
        up: 'Up', down: 'Down', flaps: 'Flaps', out: 'Step out' };
    }
    return { power: key('throttleUp'), slow: key('throttleDown'), left: key('steerLeft'), right: key('steerRight'),
      yaw: key('yawLeft') + ' ' + key('yawRight'), up: 'Space', down: 'Shift', flaps: key('flaps'),
      out: key('enterExit') };
  }

  function tip(kind, stage, k, touch) {
    var turn = k.left + ' ' + k.right;
    if (kind === 'heli') {
      if (stage === 'board') return 'Hold ' + k.up + ' to lift off; let go to hover. All flying controls: Pause, Controls.';
      if (stage === 'up') return k.power + ' forward, ' + k.slow + ' slow, ' + turn + ' bank, ' + k.yaw + ' pivot on the spot.';
      return 'To land: stop over the spot, then hold ' + k.down + ' gently.';
    }
    if (stage === 'board') {
      return k.power + (touch ? '' : ' for power') + ', ' + turn + ' to taxi; at speed hold ' + k.up +
        ' to take off. All flying controls: Pause, Controls.';
    }
    if (stage === 'up') return 'To turn back: hold ' + k.left + ' or ' + k.right + ' to bank, and ' + k.up + ' to pull round.';
    return 'To land: line up with the runway (it runs east to west), ' + k.slow + ' to slow, ' + k.flaps +
      ', then ' + k.down + ' gently, wings level.';
  }

  /* called each frame he flies, height m above the ground */
  function update(c, height) {
    var kind = c.kind === 'heli' ? 'heli' : c.mesh.userData.jet ? 'jet' : 'plane';
    /* a helicopter can hover and pivot as soon as its skids are clear */
    var up = kind === 'heli' ? HELI_UP : PLANE_UP;
    var stage = c.grounded ? (Math.abs(c.speed) < 1 ? 'board' : null) :
      height > 20 && c.climb < -1 && height < 60 ? 'down' : height > up ? 'up' : null;
    if (!stage || told[kind + stage] || !RC.hudNotices) return;
    told[kind + stage] = true;
    var touch = !window.matchMedia('(hover:hover) and (pointer:fine)').matches;
    if (!line) {
      line = document.createElement('div');
      line.className = 'shop-msg';
      line.style.display = 'none';
      /* long lines wrap in the notice area */
      line.style.whiteSpace = 'normal';
      document.body.appendChild(line);
    }
    RC.hudNotices.flash(tip(kind, stage, names(touch), touch), SHOW_MS, line);
  }

  /* he is out of the aircraft: a tip for the pilot is done with */
  function quiet() {
    if (line && RC.hudNotices && RC.hudNotices.drop) RC.hudNotices.drop(line);
  }

  /* for the Controls screen: [what, how] */
  function rows(touch) {
    var k = names(touch), turn = k.left + ' ' + k.right;
    var board = touch ? 'Walk to the ring at its door and tap Board' : 'Walk to the ring at its door and press ' + k.out;
    return [
      ['Aircraft: get in / out', board + '. Step out once it stands still'],
      ['Plane and jet: take off', k.power + (touch ? ' to go, ' : ' for power, ') + turn + ' to taxi onto the runway, hold ' + k.up + ' at speed'],
      ['Plane and jet: turn', 'Hold ' + k.left + ' or ' + k.right + ' to bank, then ' + k.up + ' to pull round the turn. ' +
        (touch ? 'The Yaw pads are' : k.yaw + ' is') + ' the rudder, for small corrections'],
      ['Plane and jet: roll', 'Let go and the wings level slowly. Upside down, hold ' + turn + ' to roll upright'],
      ['Plane and jet: throttle, flaps', k.power + ' more, ' + k.slow + ' less (it also brakes). ' + k.flaps +
        ': flaps up, half, full, to fly slower'],
      ['Plane and jet: stall', 'When warned, hold ' + k.down + ' to drop the nose, add power and ease the turn'],
      ['Plane and jet: land', 'The runway runs east to west at the airport on the map. Turn until you face along it, ' +
        'far out, slow down, set flaps, sink gently with ' + k.down + ' and touch down wings level'],
      ['Helicopter: lift and hover', 'Hold ' + k.up + ' to climb, ' + k.down + ' to sink. Let go and it hovers'],
      ['Helicopter: fly and turn', k.power + ' forward, ' + k.slow + ' brake and back, ' + turn + ' bank, ' +
        k.yaw + ' swing the nose on the spot'],
      ['Helicopter: land', 'Come to a stop over the spot, then sink gently with ' + k.down]
    ];
  }

  return { update: update, quiet: quiet, rows: rows };
})();
