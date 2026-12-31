/* North-up street map. Mount in a sized container after world.init.
 * draw(ctx, map) paints overlays in CSS pixels. onTap(world, screen)
 * receives the same coordinates as map.unproject and map.project. */
RC.satnavMap = (function () {
  'use strict';

  var colors = { country: '#d6b989', street: '#899fb2', arterial: '#c9d7e2',
    ramp: '#ffcb84', highway: '#ffac54' };

  function player() {
    return RC.player && RC.player.state.mode === 'foot' ? RC.player.state : RC.car.state;
  }

  function mount(host, options) {
    options = options || {};
    var root = document.createElement('div');
    root.className = 'satnav-map';
    root.innerHTML = '<style>' +
      '.satnav-map{position:relative;width:100%;height:100%;overflow:hidden;background:#102431}' +
      '.satnav-map canvas{display:block;position:absolute;inset:0;width:100%;height:100%;touch-action:none;cursor:grab}' +
      '.satnav-map canvas:active{cursor:grabbing}' +
      '.satnav-map .map-tools{position:absolute;right:10px;top:50%;transform:translateY(-50%);display:grid;gap:5px}' +
      '.satnav-map button{width:44px;height:44px;padding:0;border:1px solid #607888;border-radius:12px;' +
      'background:#0a1729;color:white;font:bold 24px system-ui;cursor:pointer;touch-action:manipulation}' +
      '.satnav-map button:hover,.satnav-map button:focus-visible{background:#204763;border-color:#7deeff}' +
      '.satnav-map button:last-child{color:#65edff}' +
      '</style><canvas aria-label="Street map, north up"></canvas><div class="map-tools"></div>';
    host.appendChild(root);
    var canvas = root.querySelector('canvas'), ctx = canvas.getContext('2d');
    var center = { x: 0, z: 0 }, minScale, overview = true;
    var map = { canvas: canvas, project: project, unproject: unproject, fit: fit,
      recenter: recenter, draw: draw, destroy: destroy };
    var roads = RC.world.roadSegments, network = [];
    var drives = (RC.data.serviceDrives || []).map(function (row) {
      return { mouth: RC.models.serviceDrive.plan(row), end: row.lot };
    });
    roads.forEach(function (s) {
      network.push({ x: s.ax, z: s.az }, { x: s.bx, z: s.bz });
    });

    function project(p) {
      return { x: map.width / 2 + (p.x - center.x) * map.scale,
        y: map.height / 2 + (p.z - center.z) * map.scale };
    }
    function unproject(p) {
      return { x: center.x + (p.x - map.width / 2) / map.scale,
        z: center.z + (p.y - map.height / 2) / map.scale };
    }
    function bounds(points) {
      var xs = points.map(function (p) { return p.x; });
      var zs = points.map(function (p) { return p.z; });
      var left = Math.min.apply(null, xs), right = Math.max.apply(null, xs);
      var top = Math.min.apply(null, zs), bottom = Math.max.apply(null, zs);
      return { x: (left + right) / 2, z: (top + bottom) / 2,
        scale: Math.min(Math.max(1, map.width - 124) / Math.max(1, right - left),
          Math.max(1, map.height - 76) / Math.max(1, bottom - top)) };
    }
    function fit(points) {
      overview = !points || !points.length;
      var box = bounds(overview ? network : points);
      center = { x: box.x, z: box.z };
      map.scale = Math.max(minScale, Math.min(4, box.scale));
      draw();
    }
    function recenter() {
      var pos = player().pos;
      center = { x: pos.x, z: pos.z };
      overview = false;
      map.scale = Math.max(map.scale, 1);
      draw();
    }
    function resize() {
      if (!root.clientWidth || !root.clientHeight) return;
      map.width = root.clientWidth;
      map.height = root.clientHeight;
      var ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(map.width * ratio);
      canvas.height = Math.round(map.height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      minScale = bounds(network).scale;
      if (overview) fit();
      else {
        map.scale = Math.max(minScale, map.scale);
        draw();
      }
    }

    // Match the named lines in satnav directions. Label one visible block
    // per street, clear of intersections and the player.
    function streetLabels() {
      if (map.scale < 0.9) return;
      var avenues = { '-500': '1st Ave', '-400': '2nd Ave', '-300': 'Central Ave',
        '-200': '4th Ave', '-100': '5th Ave' };
      var streets = { '-500': 'North St', '-300': 'Main St', '-100': 'South St' };
      var used = new Set(), car = project(player().pos);
      ctx.save();
      ctx.font = 'bold 11px system-ui';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = '#122638';
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      roads.forEach(function (s) {
        if (s.cls !== 'street' && s.cls !== 'arterial') return;
        var vertical = s.ax === s.bx;
        var name = vertical ? avenues[s.ax] : streets[s.az];
        if (!name || used.has(name)) return;
        var p = project({ x: (s.ax + s.bx) / 2, z: (s.az + s.bz) / 2 });
        if (p.x < 40 || p.x > map.width - 86 || p.y < 44 || p.y > map.height - 44 ||
            Math.hypot(p.x - car.x, p.y - car.y) < 56) return;
        used.add(name);
        ctx.save();
        ctx.translate(p.x, p.y);
        if (vertical) ctx.rotate(-Math.PI / 2);
        ctx.strokeText(name, 0, 0);
        ctx.fillText(name, 0, 0);
        ctx.restore();
      });
      ctx.restore();
    }

    function draw() {
      if (!map.width) return;
      ctx.fillStyle = '#102431';
      ctx.fillRect(0, 0, map.width, map.height);
      var origin = project({ x: 0, z: 0 });
      var metres = [10, 20, 50, 100, 200, 500, 1000].find(function (n) { return n * map.scale >= 42; }) || 1000;
      var step = metres * map.scale;
      ctx.fillStyle = '#193440';
      for (var x = origin.x % step; x < map.width; x += step) ctx.fillRect(x, 0, 1, map.height);
      for (var y = origin.y % step; y < map.height; y += step) ctx.fillRect(0, y, map.width, 1);
      ctx.lineCap = 'round';
      // Paint all borders first so they never cut across a joining ramp.
      [true, false].forEach(function (outline) {
        drives.forEach(function (drive) {
          if (!drive.mouth) return;
          var a = project(drive.mouth), b = project(drive.end);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.strokeStyle = outline ? '#081824' : colors.street;
          ctx.lineWidth = Math.max(2, drive.mouth.width * map.scale) + (outline ? 2 : 0);
          ctx.stroke();
        });
        Object.keys(colors).forEach(function (kind) {
          ctx.beginPath();
          roads.forEach(function (s) {
            if (s.cls !== kind) return;
            var a = project({ x: s.ax, z: s.az }), b = project({ x: s.bx, z: s.bz });
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
          });
          var width = Math.max(2, RC.roads.widths[kind] * Math.max(0.25, map.scale));
          ctx.lineWidth = width + (outline ? 2 : 0);
          ctx.strokeStyle = outline ? '#081824' : colors[kind];
          ctx.stroke();
        });
      });
      streetLabels();
      if (options.draw) {
        ctx.save();
        options.draw(ctx, map);
        ctx.restore();
      }
      var state = player(), at = project(state.pos);
      ctx.save();
      ctx.translate(at.x, at.y);
      ctx.rotate(-state.heading);
      ctx.beginPath();
      ctx.moveTo(0, -14);
      ctx.lineTo(10, 11);
      ctx.lineTo(0, 7);
      ctx.lineTo(-10, 11);
      ctx.closePath();
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#061629';
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.fillStyle = '#00dafb';
      ctx.fill();
      ctx.strokeStyle = 'white';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
      ctx.font = 'bold 12px system-ui';
      ctx.fillStyle = '#081824';
      ctx.fillRect(8, map.height - 36, step + 16, 30);
      ctx.fillStyle = '#e3f6ff';
      ctx.fillText(metres + ' m', 16, map.height - 19);
      ctx.fillRect(16, map.height - 14, step, 2);
      ctx.strokeStyle = '#081824';
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      ctx.strokeText('↑ N', 14, 23);
      ctx.fillText('↑ N', 14, 23);
    }

    // Keep the world point under the moving pinch midpoint or wheel cursor.
    function move(from, to, factor) {
      if (factor < 1 && map.scale * factor <= minScale) return fit();
      var anchor = unproject(from);
      overview = false;
      map.scale = Math.max(minScale, Math.min(4, map.scale * factor));
      var after = unproject(to);
      center.x += anchor.x - after.x;
      center.z += anchor.z - after.z;
      draw();
    }
    function local(e) {
      var rect = canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    }
    var fingers = new Map(), tap;
    function gesture() {
      var points = Array.from(fingers.values()), a = points[0], b = points[1];
      if (!b) return { point: a, span: 1 };
      return { point: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        span: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
    }
    canvas.onpointerdown = function (e) {
      if (e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      fingers.set(e.pointerId, local(e));
      tap = fingers.size === 1 ? local(e) : null;
    };
    canvas.onpointermove = function (e) {
      if (!fingers.has(e.pointerId)) return;
      var p = local(e);
      if (tap && Math.hypot(p.x - tap.x, p.y - tap.y) < 6) return;
      tap = null;
      var before = gesture();
      fingers.set(e.pointerId, p);
      var after = gesture();
      move(before.point, after.point, after.span / before.span);
    };
    canvas.onpointerup = canvas.onpointercancel = canvas.onlostpointercapture = function (e) {
      if (!fingers.delete(e.pointerId)) return;
      var p = local(e), start = tap;
      tap = null;
      if (start && e.type === 'pointerup' && options.onTap &&
          Math.hypot(p.x - start.x, p.y - start.y) < 6) options.onTap(unproject(p), p);
    };
    canvas.addEventListener('wheel', function (e) {
      e.preventDefault();
      var p = local(e);
      move(p, p, Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.002)));
    }, { passive: false });

    function button(label, icon, action) {
      var el = document.createElement('button');
      el.type = 'button';
      el.title = label;
      el.setAttribute('aria-label', label);
      el.textContent = icon;
      el.onclick = action;
      root.querySelector('.map-tools').appendChild(el);
    }
    function zoom(factor) {
      var mid = { x: map.width / 2, y: map.height / 2 };
      move(mid, mid, factor);
    }
    button('Zoom in', '+', function () { zoom(1.5); });
    button('Zoom out', '−', function () { zoom(1 / 1.5); });
    button('Center on player', '◎', recenter);
    var observer = new ResizeObserver(resize);
    observer.observe(root);
    resize();
    function destroy() {
      observer.disconnect();
      root.remove();
    }
    return map;
  }
  return { mount: mount };
})();
