/* Real Car — off-screen target arrow for the HUD.
 * RC.hud.setTarget(x, z) selects a world target; RC.hud.clearTarget() hides it.
 * Load after js/hud.js. No mission or world queries are made here.
 * Player position and heading come from RC.car.state. Camera projection is
 * used when RC.camera.camera exists, with car-heading math as a fallback.
 * Targets within 8 m and targets inside the view are hidden.
 * Inline SVG and styles keep this file standalone and file:// safe.
 * DOM and THREE are touched only inside functions. The arrow never accepts
 * pointer input and its placement avoids the visible HUD and touch controls.
 */
window.RC = window.RC || {};
RC.hud = RC.hud || {};

(function () {
  'use strict';

  var CLOSE_DISTANCE = 8;
  var FAR_DISTANCE = 700;
  var target = null;
  var arrow = null;
  var frame = 0;
  var projected = null;
  var cameraSpace = null;
  var obstacleNodes = [];
  var obstacleRects = [];
  var obstaclesAt = 0;
  var observer = null;
  var observed = [];

  function hideArrow() {
    if (!arrow) return;
    arrow.style.display = 'none';
    arrow.setAttribute('aria-hidden', 'true');
  }

  function svgEl(tag, attrs) {
    var node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.keys(attrs).forEach(function (key) {
      node.setAttribute(key, attrs[key]);
    });
    return node;
  }

  function ensureArrow() {
    if (arrow || !document.body) return;
    arrow = document.createElement('div');
    arrow.id = 'hud-arrow';
    arrow.setAttribute('role', 'img');
    arrow.setAttribute('aria-label', 'Mission target off screen');
    arrow.setAttribute('aria-hidden', 'true');
    arrow.style.position = 'fixed';
    arrow.style.display = 'none';
    arrow.style.pointerEvents = 'none';
    arrow.style.zIndex = '11';
    arrow.style.filter = 'drop-shadow(0 3px 5px rgba(0, 0, 0, 0.45))';
    arrow.style.willChange = 'left, top, transform';

    var svg = svgEl('svg', {
      viewBox: '0 0 64 64',
      width: '100%',
      height: '100%',
      'aria-hidden': 'true'
    });
    svg.style.display = 'block';
    svg.appendChild(svgEl('circle', {
      cx: '32', cy: '32', r: '29',
      fill: 'rgba(5, 12, 20, 0.88)',
      stroke: 'rgba(255, 213, 74, 0.92)',
      'stroke-width': '2'
    }));
    svg.appendChild(svgEl('path', {
      d: 'M32 8 L51 34 L40 34 L40 54 L24 54 L24 34 L13 34 Z',
      fill: '#ffd54a',
      stroke: '#17202a',
      'stroke-width': '1.5',
      'stroke-linejoin': 'round'
    }));
    arrow.appendChild(svg);
    (document.getElementById('hud') || document.body).appendChild(arrow);
  }

  function relativeTarget(carState) {
    var dx = target.x - carState.pos.x;
    var dz = target.z - carState.pos.z;
    var heading = carState.heading || 0;
    var forward = -dx * Math.sin(heading) - dz * Math.cos(heading);
    var right = dx * Math.cos(heading) - dz * Math.sin(heading);
    return {
      distance: Math.sqrt(dx * dx + dz * dz),
      bearing: Math.atan2(right, forward)
    };
  }

  function cameraView() {
    var camera = RC.camera && RC.camera.camera;
    if (!camera || typeof camera.updateMatrixWorld !== 'function') return null;
    if (!projected) {
      projected = new THREE.Vector3();
      cameraSpace = new THREE.Vector3();
    }
    camera.updateMatrixWorld();
    projected.set(target.x, 0, target.z);
    cameraSpace.copy(projected).applyMatrix4(camera.matrixWorldInverse);
    projected.project(camera);
    var inFront = cameraSpace.z < 0;
    return {
      inFront: inFront,
      x: projected.x,
      y: projected.y,
      bearing: Math.atan2(cameraSpace.x, -cameraSpace.z),
      onScreen: inFront && projected.z >= -1 && projected.z <= 1 &&
        Math.abs(projected.x) <= 0.9 && Math.abs(projected.y) <= 0.9
    };
  }

  function fallbackOnScreen(relative) {
    var verticalFov = 62 * Math.PI / 180;
    var aspect = window.innerWidth / Math.max(1, window.innerHeight);
    var halfHorizontal = Math.atan(Math.tan(verticalFov / 2) * aspect);
    return relative.distance <= FAR_DISTANCE &&
      Math.abs(relative.bearing) <= halfHorizontal * 0.9;
  }

  function safeLayout() {
    var width = window.innerWidth;
    var height = window.innerHeight;
    var phone = width <= 760;
    /* In cockpit view the 3D wheel, hands and dials own the bottom of the
       screen at every size; a hand rides up to about 0.63 of the height in
       a turn. The arrow's box stops above that. */
    var cockpit = RC.camera && typeof RC.camera.getMode === 'function' &&
      RC.camera.getMode() === 'cockpit';
    var box = phone ? {
      left: 30,
      right: width - 30,
      top: 132,
      bottom: cockpit ? height * 0.52 : height * 0.74,
      size: 48
    } : {
      left: 36,
      right: width - 36,
      top: 90,
      bottom: cockpit ? height * 0.55 : height - 36,
      size: 52
    };
    /* A phone held sideways leaves less than that box needs between the
       buttons and the dash. The free place is the windscreen between the
       map (ends at x 212) and the button column (starts at 76%). */
    var low = phone && cockpit && width > height && box.bottom - box.top < 80;
    if (low) {
      box.left = 240;
      box.right = width * 0.76 - 28;
      box.top = 116;
      box.size = 40;
    }
    box.cx = (box.left + box.right) / 2;
    box.cy = (box.top + box.bottom) / 2;
    box.phone = phone;
    box.cockpit = cockpit;
    if (box.right - box.left < 80 || box.bottom - box.top < (low ? 24 : 80)) return null;
    return box;
  }

  function pointAtAngle(box, angle) {
    var dx = Math.sin(angle);
    var dy = -Math.cos(angle);
    var tx = Infinity;
    var ty = Infinity;
    if (dx > 0.00001) tx = (box.right - box.cx) / dx;
    else if (dx < -0.00001) tx = (box.left - box.cx) / dx;
    if (dy > 0.00001) ty = (box.bottom - box.cy) / dy;
    else if (dy < -0.00001) ty = (box.top - box.cy) / dy;
    var distance = Math.min(tx, ty);
    return { x: box.cx + dx * distance, y: box.cy + dy * distance };
  }

  function findObstacles() {
    /* #player-enter-exit is player.js's phone Exit button, #dealership-choice
       is the dealership model panel, #btn-fire and #btn-aim are weapons.js's
       Fire and Aim buttons: all use ids (Fire carries no class at all) rather than
       the class selectors below, which would miss them - the arrow used to
       land underneath Fire */
    var nodes = document.querySelectorAll(
      '.dash, .objective, #satnav-strip, .shop-msg, .top-right, .minimap, .minimap-title, .touch, .hud-btn, .ctrl, #player-enter-exit, #dealership-choice, #fence-shop, #btn-fire, #btn-aim, .combat-choice'
    );
    /* The counter beside the stars comes back a moment after a pause and
       pushes them aside, maybe after the arrow has its place for this frame.
       The observer is called before the frame is drawn, so it moves away. */
    if (!observer && window.ResizeObserver) observer = new ResizeObserver(updateArrow);
    for (var i = 0; observer && i < nodes.length; i++) {
      if (observed.indexOf(nodes[i]) >= 0) continue;
      observed.push(nodes[i]);
      observer.observe(nodes[i]);
    }
    return nodes;
  }

  /* measured anew each time: parts of the HUD move and come and go */
  function readObstacles(nodes) {
    var rects = [];
    for (var i = 0; i < nodes.length; i++) {
      var rect = nodes[i].getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      var padding = nodes[i].classList.contains('ctrl') ? 12 : 4;
      rects.push({
        left: rect.left - padding,
        right: rect.right + padding,
        top: rect.top - padding,
        bottom: rect.bottom + padding
      });
    }
    return rects;
  }

  function blocked(x, y, size) {
    var half = size / 2 + 3;
    for (var i = 0; i < obstacleRects.length; i++) {
      var rect = obstacleRects[i];
      if (x + half > rect.left && x - half < rect.right &&
          y + half > rect.top && y - half < rect.bottom) return true;
    }
    return false;
  }

  function placeArrow(dirX, dirY) {
    var box = safeLayout();
    if (!box) return false;
    var desired = Math.atan2(dirX, -dirY);
    /* On foot the player fills the lower middle between the phone controls. */
    var keepMiddleClear = window.innerHeight <= 500 && window.innerWidth > window.innerHeight &&
      RC.player && RC.player.state && RC.player.state.mode === 'foot';
    var best = null;
    var bestScore = Infinity;
    for (var i = 0; i < 72; i++) {
      var angle = i * Math.PI * 2 / 72;
      var point = pointAtAngle(box, angle);
      if (keepMiddleClear && Math.abs(point.x - box.cx) < window.innerWidth / 6) continue;
      if (blocked(point.x, point.y, box.size)) continue;
      var difference = Math.abs(Math.atan2(
        Math.sin(angle - desired), Math.cos(angle - desired)
      ));
      var score = difference;
      var side = point.x <= box.left + 0.5 || point.x >= box.right - 0.5;
      /* behind him: at a side, not over the road ahead */
      if ((box.phone || box.cockpit) && !keepMiddleClear && dirY > 0.35 && point.y > box.cy && !side) score += 1.5;
      if (score < bestScore) {
        bestScore = score;
        best = point;
      }
    }
    if (!best) return false;
    arrow.style.width = box.size + 'px';
    arrow.style.height = box.size + 'px';
    arrow.style.left = best.x + 'px';
    arrow.style.top = best.y + 'px';
    arrow.style.transform = 'translate(-50%, -50%) rotate(' + desired + 'rad)';
    return true;
  }

  function updateArrow() {
    if (!target) return;
    if (!arrow) ensureArrow();
    if (!arrow) return;
    var carState = RC.car && RC.car.state;
    if (!carState || !carState.pos) {
      hideArrow();
      return;
    }
    var relative = relativeTarget(carState);
    if (relative.distance <= CLOSE_DISTANCE) {
      hideArrow();
      return;
    }
    var view = cameraView();
    if (view ? view.onScreen : fallbackOnScreen(relative)) {
      hideArrow();
      return;
    }

    var dirX;
    var dirY;
    if (view && view.inFront && Math.abs(view.x) + Math.abs(view.y) > 0.05) {
      dirX = view.x;
      dirY = -view.y;
    } else {
      var bearing = view ? view.bearing : relative.bearing;
      dirX = Math.sin(bearing);
      dirY = -Math.cos(bearing);
    }
    var length = Math.sqrt(dirX * dirX + dirY * dirY);
    if (length < 0.001) {
      dirX = Math.sin(relative.bearing);
      dirY = -Math.cos(relative.bearing);
      length = 1;
    }
    dirX /= length;
    dirY /= length;

    var now = performance.now();
    if (now - obstaclesAt > 250) {
      obstacleNodes = findObstacles();
      obstaclesAt = now;
    }
    obstacleRects = readObstacles(obstacleNodes);
    if (!placeArrow(dirX, dirY)) {
      hideArrow();
      return;
    }
    arrow.style.display = 'block';
    arrow.setAttribute('aria-hidden', 'false');
    arrow.setAttribute(
      'aria-label',
      'Mission target off screen, ' + Math.round(relative.distance) + ' meters'
    );
  }

  function tick() {
    frame = 0;
    if (!target) return;
    updateArrow();
    if (target) frame = window.requestAnimationFrame(tick);
  }

  function setTarget(x, z) {
    x = Number(x);
    z = Number(z);
    if (!isFinite(x) || !isFinite(z)) {
      clearTarget();
      return;
    }
    target = { x: x, z: z };
    ensureArrow();
    updateArrow();
    if (!frame) frame = window.requestAnimationFrame(tick);
  }

  function clearTarget() {
    target = null;
    if (frame) window.cancelAnimationFrame(frame);
    frame = 0;
    hideArrow();
  }

  RC.hud.setTarget = setTarget;
  RC.hud.clearTarget = clearTarget;
})();
