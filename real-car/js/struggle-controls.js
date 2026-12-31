/* The arrest owns grip strength and escape. Only a new press adds effort. */
window.RC = window.RC || {};
RC.struggleControls = (function () {
  'use strict';

  var panel, fill, count, effort, presses;

  function button(label, color, action) {
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.style.cssText = 'background:' + color + ';border:1px solid #ffffff60;border-radius:9px;' +
      'color:white;font:600 14px sans-serif;min-height:44px;touch-action:manipulation;cursor:pointer';
    b.onclick = function () {
      if (RC.app.getState() === 'play') action();
    };
    b.style.gridColumn = '1 / -1';
    panel.appendChild(b);
  }

  function build() {
    panel = document.createElement('div');
    panel.id = 'struggle';
    var style = document.createElement('style');
    style.textContent = '#hud > :not(.top-right):not(#struggle), #hud .stars, #btn-camera, #btn-mute, #player-enter-exit { display:none !important }';
    panel.appendChild(style);
    panel.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:max(3%,env(safe-area-inset-bottom));z-index:35;' +
      'width:min(340px,94vw);box-sizing:border-box;display:grid;grid-template-columns:3fr 2fr;' +
      'gap:6px;padding:8px;background:#08121d;color:white;border-radius:13px;' +
      'pointer-events:auto;font:600 13px sans-serif;text-align:center';
    count = document.createElement('span');
    panel.appendChild(count);
    var track = document.createElement('div');
    track.style.cssText = 'align-self:center;height:9px;border-radius:5px;background:#45566a;overflow:hidden';
    fill = document.createElement('div');
    fill.style.cssText = 'height:100%;background:#70e6bb';
    track.appendChild(fill);
    panel.appendChild(track);
    button('Struggle · Space', '#215db1', press);
  }

  function press() {
    count.textContent = (++presses) + (presses === 1 ? ' press' : ' presses') + ' · Keep going';
    effort();
  }

  function key(e) {
    if (RC.app.getState() !== 'play' || e.code !== 'Space') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    press();
  }

  function pointer(e) {
    if (e.button !== 0 || e.target !== RC.core.renderer.domElement || RC.app.getState() !== 'play') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    press();
  }

  function show(onEffort) {
    if (!panel) build();
    effort = onEffort;
    presses = 0;
    count.textContent = 'Tap or click to break free';
    update(0);
    document.getElementById('hud').appendChild(panel);
    RC.weapons.cancelFire();
    window.addEventListener('keydown', key, true);
    window.addEventListener('pointerdown', pointer, true);
  }

  function update(fraction) {
    if (effort) fill.style.width = Math.max(0, Math.min(1, fraction)) * 100 + '%';
  }

  function hide() {
    if (!effort) return;
    window.removeEventListener('keydown', key, true);
    window.removeEventListener('pointerdown', pointer, true);
    panel.remove();
    effort = null;
    RC.weapons.cancelFire();
  }

  return { show: show, update: update, hide: hide, get active() { return !!effort; } };
})();
