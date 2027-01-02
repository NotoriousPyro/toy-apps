/* Real Car — js/graphics-lost.js: the panel shown when the driver drops the
 * GL context and may never give it back (a watchdog loss fires no restore
 * event). RC.graphicsLost = { show(delayMs), hide() }.
 * core.js calls show() on webglcontextlost and hide() on
 * webglcontextrestored. The panel says what happened and offers a reload;
 * it is plain DOM, so it works while the context is dead and the canvas
 * stays white. Nothing here touches WebGL. */
window.RC = window.RC || {};
RC.graphicsLost = (function () {
  'use strict';

  var panel = null, timer = null;

  function build() {
    var div = document.createElement('div');
    div.id = 'graphics-lost';
    div.style.cssText = 'position:fixed;left:0;top:0;right:0;bottom:0;z-index:99999;' +
      'display:flex;align-items:center;justify-content:center;' +
      'background:rgba(8,12,18,0.85);color:#e8eef4;' +
      'font:16px/1.5 system-ui,-system-ui,sans-serif;text-align:center';
    var box = document.createElement('div');
    box.style.cssText = 'max-width:340px;padding:24px';
    var head = document.createElement('div');
    head.textContent = 'The graphics stopped responding.';
    head.style.cssText = 'font-size:20px;font-weight:600;margin-bottom:8px';
    var body = document.createElement('div');
    body.textContent = 'The 3D view went white. Reload the page to get the world back.';
    body.style.cssText = 'margin-bottom:16px;opacity:0.85';
    var button = document.createElement('button');
    button.id = 'graphics-lost-reload';
    button.type = 'button';
    button.textContent = 'Reload';
    button.style.cssText = 'font:inherit;padding:10px 28px;border:0;border-radius:8px;' +
      'background:#3b82f6;color:#fff;cursor:pointer';
    button.addEventListener('click', function () { window.location.reload(); });
    box.appendChild(head);
    box.appendChild(body);
    box.appendChild(button);
    div.appendChild(box);
    return div;
  }

  /* show() waits a moment: a loss the driver recovers from quickly should
     not flash a panel at the player */
  function show(delayMs) {
    if (panel || timer) return;
    timer = setTimeout(function () {
      timer = null;
      if (!panel) {
        panel = build();
        document.body.appendChild(panel);
      }
    }, delayMs || 0);
  }

  function hide() {
    if (timer) { clearTimeout(timer); timer = null; }
    if (panel) {
      if (panel.parentNode) panel.parentNode.removeChild(panel);
      panel = null;
    }
  }

  return { show: show, hide: hide };
})();