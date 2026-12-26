/* Block Golf — input: drag back from the ball, release to shoot.
 * Classic script; defines window.BG.input. Mouse, touch and pen all come
 * through Pointer Events. Works standalone; uses BG.engine.raycastGround
 * when present to turn the drag into a world-space direction, and
 * BG.ui.setPower when present to drive the HUD power meter.
 *
 *   BG.input.attach(domElement) — listen on the game canvas/container.
 *   BG.input.detach() — remove listeners and the aim overlay.
 *   BG.input.enabled(bool) — false while the ball rolls; also cancels any
 *     drag in progress.
 *   BG.input.onShot(cb) — cb({dir: {x, z}, power: 0..1}) on release.
 *     dir is a unit vector in world x/z pointing where the ball should
 *     go (opposite the drag, slingshot style); power is the drag length
 *     relative to ~35% of the smaller screen side.
 *
 * While dragging, an overlay shows the pull band (finger to ball), a
 * dashed forward line where the ball will go, and a power bar that goes
 * green -> red with power. A tap without a drag never shoots.
 */
(function () {
  'use strict';

  window.BG = window.BG || {};

  var MIN_POWER = 0.06;

  var el = null;
  var enabledFlag = true;
  var shotCb = null;
  var drag = null; /* {pointerId, startX, startY, curX, curY} */

  var overlay = null;
  var bandEl = null;
  var fwdEl = null;
  var meterEl = null;
  var meterFillEl = null;

  function maxDragPx() {
    var w = el ? el.clientWidth : window.innerWidth;
    var h = el ? el.clientHeight : window.innerHeight;
    return Math.max(120, Math.min(w, h) * 0.35);
  }

  function buildOverlay() {
    overlay = document.createElement('div');
    overlay.id = 'bg-aim-overlay';
    overlay.style.cssText = 'position:fixed;left:0;top:0;right:0;bottom:0;' +
      'pointer-events:none;z-index:40;display:none;';

    bandEl = document.createElement('div');
    bandEl.style.cssText = 'position:absolute;height:6px;border-radius:3px;' +
      'background:rgba(255,255,255,0.85);box-shadow:0 1px 3px rgba(0,0,0,0.4);' +
      'transform-origin:0 50%;';
    overlay.appendChild(bandEl);

    fwdEl = document.createElement('div');
    fwdEl.style.cssText = 'position:absolute;height:4px;' +
      'background:repeating-linear-gradient(90deg,rgba(255,255,255,0.9) 0 8px,' +
      'rgba(255,255,255,0) 8px 14px);transform-origin:0 50%;';
    overlay.appendChild(fwdEl);

    meterEl = document.createElement('div');
    meterEl.style.cssText = 'position:absolute;width:140px;height:16px;' +
      'border-radius:8px;background:rgba(0,0,0,0.35);border:2px solid rgba(255,255,255,0.9);' +
      'overflow:hidden;';
    meterFillEl = document.createElement('div');
    meterFillEl.style.cssText = 'height:100%;width:0%;background:#37c26e;';
    meterEl.appendChild(meterFillEl);
    overlay.appendChild(meterEl);

    document.body.appendChild(overlay);
  }

  function placeLine(node, x1, y1, x2, y2) {
    var dx = x2 - x1;
    var dy = y2 - y1;
    var len = Math.sqrt(dx * dx + dy * dy);
    node.style.left = x1 + 'px';
    node.style.top = (y1 - 3) + 'px';
    node.style.width = len + 'px';
    node.style.transform = 'rotate(' + Math.atan2(dy, dx) + 'rad)';
    return len;
  }

  function drawOverlay() {
    if (!drag || !overlay) return;
    var dx = drag.curX - drag.startX;
    var dy = drag.curY - drag.startY;
    var dist = Math.sqrt(dx * dx + dy * dy);
    var power = Math.min(1, dist / maxDragPx());

    overlay.style.display = 'block';
    placeLine(bandEl, drag.startX, drag.startY, drag.curX, drag.curY);
    /* forward hint: opposite the pull, length grows with power */
    var fwdLen = 40 + power * maxDragPx() * 0.8;
    var len = dist || 1;
    placeLine(fwdEl,
      drag.startX, drag.startY,
      drag.startX - (dx / len) * fwdLen,
      drag.startY - (dy / len) * fwdLen);

    var mx = Math.max(4, Math.min(window.innerWidth - 148, drag.startX - 70));
    var my = Math.max(4, Math.min(window.innerHeight - 24, drag.startY + 24));
    meterEl.style.left = mx + 'px';
    meterEl.style.top = my + 'px';
    meterFillEl.style.width = (power * 100) + '%';
    meterFillEl.style.background = 'hsl(' + Math.round(120 * (1 - power)) + ',75%,45%)';

    if (window.BG && BG.ui && typeof BG.ui.setPower === 'function') {
      BG.ui.setPower(power);
    }
  }

  function hideOverlay() {
    if (overlay) overlay.style.display = 'none';
    if (window.BG && BG.ui && typeof BG.ui.setPower === 'function') {
      BG.ui.setPower(0);
    }
  }

  /* World-space shot direction from a drag, opposite the pull. */
  function shotDir(d) {
    var dx = d.curX - d.startX;
    var dy = d.curY - d.startY;
    if (window.BG && BG.engine && typeof BG.engine.raycastGround === 'function') {
      var a = BG.engine.raycastGround(d.startX, d.startY);
      var b = BG.engine.raycastGround(d.curX, d.curY);
      if (a && b) {
        var wx = a.x - b.x;
        var wz = a.z - b.z;
        var wl = Math.sqrt(wx * wx + wz * wz);
        if (wl > 0.0001) return { x: wx / wl, z: wz / wl };
      }
    }
    /* fallback: screen down is +z, screen right is +x */
    var l = Math.sqrt(dx * dx + dy * dy) || 1;
    return { x: -dx / l, z: -dy / l };
  }

  function onDown(ev) {
    if (!enabledFlag || drag) return;
    if (ev.button !== undefined && ev.button !== 0 && ev.pointerType === 'mouse') return;
    drag = {
      pointerId: ev.pointerId,
      startX: ev.clientX,
      startY: ev.clientY,
      curX: ev.clientX,
      curY: ev.clientY
    };
    if (el.setPointerCapture) {
      try { el.setPointerCapture(ev.pointerId); } catch (e) {}
    }
    if (ev.cancelable) ev.preventDefault();
    drawOverlay();
  }

  function onMove(ev) {
    if (!drag || ev.pointerId !== drag.pointerId) return;
    drag.curX = ev.clientX;
    drag.curY = ev.clientY;
    if (ev.cancelable) ev.preventDefault();
    drawOverlay();
  }

  function onUp(ev) {
    if (!drag || ev.pointerId !== drag.pointerId) return;
    drag.curX = ev.clientX;
    drag.curY = ev.clientY;
    var dx = drag.curX - drag.startX;
    var dy = drag.curY - drag.startY;
    var dist = Math.sqrt(dx * dx + dy * dy);
    var power = Math.min(1, dist / maxDragPx());
    var wasDrag = drag;
    drag = null;
    hideOverlay();
    if (power >= MIN_POWER && shotCb) {
      shotCb({ dir: shotDir(wasDrag), power: power });
    }
  }

  function onCancel(ev) {
    if (!drag || ev.pointerId !== drag.pointerId) return;
    drag = null;
    hideOverlay();
  }

  var input = {
    attach: function (domElement) {
      input.detach();
      el = domElement;
      el.style.touchAction = 'none';
      el.addEventListener('pointerdown', onDown);
      el.addEventListener('pointermove', onMove);
      el.addEventListener('pointerup', onUp);
      el.addEventListener('pointercancel', onCancel);
      buildOverlay();
    },

    detach: function () {
      if (el) {
        el.removeEventListener('pointerdown', onDown);
        el.removeEventListener('pointermove', onMove);
        el.removeEventListener('pointerup', onUp);
        el.removeEventListener('pointercancel', onCancel);
        el.style.touchAction = '';
      }
      el = null;
      drag = null;
      if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
      overlay = null;
      bandEl = fwdEl = meterEl = meterFillEl = null;
    },

    enabled: function (flag) {
      enabledFlag = !!flag;
      if (!enabledFlag && drag) {
        drag = null;
        hideOverlay();
      }
    },

    onShot: function (cb) {
      shotCb = cb;
    },

    /* current drag state, for tests and the HUD */
    dragging: function () { return !!drag; },

    /* current drag power 0..1 (0 when not dragging) — the app uses it for
     * the camera zoom-out while aiming */
    power: function () {
      if (!drag) return 0;
      var dx = drag.curX - drag.startX;
      var dy = drag.curY - drag.startY;
      return Math.min(1, Math.sqrt(dx * dx + dy * dy) / maxDragPx());
    }
  };

  BG.input = input;
})();
