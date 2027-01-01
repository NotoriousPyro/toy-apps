/* Finding the launcher: a name tag over its stand, and a short line near it
   until he has picked it up and taken it in his hands. */
window.RC = window.RC || {};
RC.launcherGuide = (function () {
  'use strict';

  var NEAR = 30, SHOW = 20;      /* metres; seconds after picking it up */
  var line, since = 0, used = false;

  /* s: near (metres), carried, held, foot, touch, since (seconds), enterKey */
  function hint(s) {
    /* a passenger: the key or button would only take him out of the car */
    if (s.held || s.passenger || s.tank) return '';
    if (!s.carried) {
      if (s.near > NEAR) return '';
      if (s.foot) return 'Rocket launcher on the pavement: walk onto it';
      return 'Rocket launcher beside you: ' +
        (s.touch ? 'tap Exit' : 'press ' + s.enterKey) + ' and walk onto it';
    }
    if (s.since > SHOW) return '';
    if (!s.foot) return 'Launcher collected. Get out to use it';
    return s.touch ? 'Launcher collected: hold the weapon button to choose it'
      : 'Launcher collected: press 3, or hold Q to choose it';
  }

  function tag(stand, text) {
    var c = document.createElement('canvas');
    c.width = 512;
    c.height = 128;
    var g = c.getContext('2d');
    g.fillStyle = '#ffb02e';
    g.fillRect(4, 4, 504, 84);
    g.beginPath();
    g.moveTo(226, 88);
    g.lineTo(286, 88);
    g.lineTo(256, 124);
    g.fill();
    g.fillStyle = '#10151c';
    g.font = 'bold 46px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text || 'ROCKET LAUNCHER', 256, 48);
    var map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    /* a sign, so neither haze nor exposure washes it out */
    var sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: map, fog: false, toneMapped: false }));
    sprite.name = 'launcher-tag';
    sprite.scale.set(2.2, 0.55, 1);
    sprite.position.y = 1.6;
    /* from close by it stays as big on the screen as from 9 m, not bigger */
    sprite.onBeforeRender = function (renderer, scene, camera) {
      var a = sprite.matrixWorld.elements, b = camera.matrixWorld.elements;
      var k = Math.min(1, Math.hypot(a[12] - b[12], a[13] - b[13], a[14] - b[14]) / 9);
      sprite.scale.set(2.2 * k, 0.55 * k, 1);
      sprite.updateMatrixWorld();
    };
    stand.add(sprite);             /* goes and comes back with the stand */
  }

  function show(text) {
    if (!line) {
      if (!text) return;
      line = document.createElement('div');
      line.className = 'shop-msg burglary-msg';
      line.id = 'launcher-line';
      line.setAttribute('role', 'status');
      document.body.appendChild(line);
    }
    if (line.textContent !== text) line.textContent = text;
    line.style.display = text ? '' : 'none';
  }

  function update(dt, stand, carried) {
    if (!stand.getObjectByName('launcher-tag')) tag(stand);
    var p = RC.player.state, foot = p.mode === 'foot';
    var at = foot ? p.pos : RC.car.state.pos;
    var held = RC.combatInput.heavy === 'launcher';
    used = !!carried && (used || held);
    since = carried ? since + dt : 0;
    var card = document.getElementById('quest-card');
    var other = document.getElementById('job-line');
    var busy = !RC.combatInput.available() || card && card.style.display !== 'none' ||
      other && other.style.display !== 'none';
    show(busy || used ? '' : hint({
      near: Math.hypot(at.x - stand.position.x, (at.y || 0) - stand.position.y,
        at.z - stand.position.z),
      carried: carried, held: held || p.mode === 'bail', foot: foot, since: since,
      passenger: p.mode === 'passenger',
      tank: p.mode === 'tank',
      touch: RC.player.touch() && !document.body.classList.contains('keys-play'),
      enterKey: RC.data.inputMap.keys.enterExit[0].replace('Key', '')
    }));
  }

  return { hint: hint, tag: tag, update: update, hide: function () { show(''); } };
})();
