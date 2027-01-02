/* Real Car — diagnostics block in the Settings panel: the version and a
 * Copy diagnostics button. The button gathers a plain-text report
 * (version, the frames of play lately, fps paused over ~2 s, draw calls, triangles,
 * GPU renderer string, weak-mode flag, viewport, protocol, user agent,
 * timestamp, car and camera pose) and copies it, so a report from any
 * machine names exactly what ran and where the player was. Own DOM, own
 * rAF only while a measurement runs, file:// safe: the clipboard falls
 * back to a selectable textarea. */
window.addEventListener('DOMContentLoaded', function () {
  'use strict';

  var RC = window.RC || {};
  var panel = document.getElementById('settings-panel');
  if (!panel) return;
  var back = document.getElementById('btn-settings-back');

  var block = document.createElement('div');
  block.id = 'diagnostics-block';
  panel.style.maxHeight = '92vh';
  panel.style.overflowY = 'auto';

  var version = document.createElement('div');
  version.style.cssText = 'font:14px sans-serif;opacity:0.85;margin:2px 0 8px';
  version.textContent = (RC.version || 'unknown') + ' · build ' + (RC.build || 'dev');
  block.appendChild(version);

  var gpu = RC.core && RC.core.renderer ? gpuName(RC.core.renderer) : 'n/a';
  var quality = RC.core && RC.core.quality || 'n/a';
  var graphics = document.createElement('div');
  graphics.style.cssText = 'font:14px/1.35 sans-serif;overflow-wrap:anywhere;margin-bottom:8px;white-space:pre-line';
  // Keep the complete ANGLE driver string in the copied report.
  var displayName = /swiftshader/i.test(gpu) ? 'SwiftShader' : gpu.replace(/^ANGLE \([^,]+, (.+), [^,]+\)$/, '$1')
    .replace(/\s+\(0x[\da-f]+\).*|\s+Direct3D.*/i, '');
  function showQuality() {
    quality = RC.core.quality;
    graphics.textContent = 'Quality: ' + quality + '\nGPU: ' + displayName +
      '\nOverride in URL: ?quality=low or ?quality=high';
    if (RC.core && RC.core.softwareRenderer(gpu)) {
      graphics.textContent += '\nSoftware rendering detected. Check hardware acceleration in your browser settings.';
    }
  }
  RC.graphicsQuality.onChange(showQuality);
  block.appendChild(graphics);

  var button = document.createElement('button');
  button.type = 'button';
  button.className = 'big-btn secondary';
  button.id = 'btn-copy-diagnostics';
  button.textContent = 'Copy diagnostics';
  block.appendChild(button);

  var status = document.createElement('div');
  status.style.cssText = 'font:12px sans-serif;opacity:0.8;min-height:1em;margin:4px 0';
  block.appendChild(status);

  var out = document.createElement('textarea');
  out.readOnly = true;
  out.rows = window.innerHeight < 500 ? 4 : 12;
  out.style.cssText = 'display:none;width:100%;box-sizing:border-box;font:11px monospace;margin-top:6px';
  block.appendChild(out);

  if (back && back.parentNode === panel) panel.insertBefore(block, back);
  else panel.appendChild(block);

  /* Version + live FPS on the main menu, so a fresh session shows both
     at a glance without opening Settings. The FPS part
     follows the same Show FPS flag as the in-play counter; the menu
     renders the live scene, so its frame rate is the real one for what
     is on screen. */
  var menuBox = document.querySelector('#menu .menu-box');
  if (menuBox) {
    var menuLine = document.createElement('div');
    menuLine.id = 'menu-version';
    menuLine.style.cssText = 'font:12px monospace;opacity:0.75;margin-top:10px;text-align:center';
    menuLine.textContent = (RC.version || 'unknown') + ' · build ' + (RC.build || 'dev');
    menuBox.appendChild(menuLine);
    if (RC.core && RC.core.softwareRenderer(gpu)) {
      var slow = document.createElement('div');
      slow.id = 'menu-software';
      slow.style.cssText = 'position:fixed;right:8px;top:8px;max-width:216px;box-sizing:border-box;' +
        'padding:8px 10px;border-radius:8px;background:#ffd36b;' +
        'color:#0a0e14;font:13px/1.3 sans-serif';
      slow.textContent = 'Software rendering is slow. Search browser settings for ' +
        '“acceleration”, turn it on and restart the browser.';
      menuBox.parentNode.appendChild(slow);   /* beside the box: it is full on a small phone */
    }
    var mStart = null, mFrames = 0;
    (function menuTick(now) {
      if (!RC.app || RC.app.getState() !== 'menu' || document.hidden) {
        mStart = null;
      } else if (mStart === null) {
        mStart = now;
        mFrames = 0;
      } else {
        mFrames++;
        if (now - mStart >= 500) {
          var showFps = !!(RC.save && typeof RC.save.load === 'function' &&
            RC.save.load().showFPS);
          menuLine.textContent = (RC.version || 'unknown') + ' · build ' + (RC.build || 'dev') +
            (showFps ? ' · ' + Math.round(mFrames * 1000 / (now - mStart)) + ' FPS' : '');
          mStart = now;
          mFrames = 0;
        }
      }
      requestAnimationFrame(menuTick);
    })(performance.now());
  }

  var measuring = false;

  function setStatus(text) { status.textContent = text; }

  function gpuName(renderer) {
    try {
      var gl = renderer.getContext();
      var ext = gl.getExtension('WEBGL_debug_renderer_info');
      return String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) :
        gl.getParameter(gl.RENDERER));
    } catch (e) {
      return 'unavailable';
    }
  }

  function poseLines() {
    var lines = [];
    var car = RC.car && RC.car.state;
    if (car && car.pos) {
      lines.push('car: x=' + car.pos.x.toFixed(1) + ' z=' + car.pos.z.toFixed(1) +
        ' heading=' + (car.heading || 0).toFixed(2));
    }
    var cam = RC.camera && RC.camera.camera;
    if (cam && cam.position) {
      lines.push('camera: x=' + cam.position.x.toFixed(1) +
        ' y=' + cam.position.y.toFixed(1) + ' z=' + cam.position.z.toFixed(1));
    }
    return lines;
  }

  /* The frames of real play, kept by frame-budget.js: the pause menu
     stands still and would flatter them. */
  function playLines() {
    var s = RC.frameBudget && RC.frameBudget.stats();
    if (!s || !s.frames) return ['fps driving: not measured, drive first'];
    var lines = [
      'fps driving: ' + (1000 / s.mean).toFixed(1) + ' avg, ' + s.mean.toFixed(1) +
        ' ms/frame over the last ' + s.seconds.toFixed(1) + ' s of play',
      'frame ms: median ' + s.median.toFixed(1) + ', 95th percentile ' + s.p95.toFixed(1),
      'time in frames below 30 fps: ' + s.under30.toFixed(1) + ' s, below 45 fps: ' +
        s.under45.toFixed(1) + ' s',
      'background work: ' + s.shared.toFixed(1) + ' ms/frame'
    ];
    return lines.concat(s.worst.map(function (w) {
      return 'stall: ' + Math.round(w.gap) + ' ms' +
        (w.x === undefined ? '' : ' at x=' + w.x.toFixed(0) + ' z=' + w.z.toFixed(0)) +
        ', ' + Math.round((Date.now() - w.at) / 1000) + ' s ago, background ' +
        w.shared.toFixed(0) + ' ms';
    }));
  }

  /* Unique materials currently in the scene: per-draw state cost
     (program switches, texture binds) shows up here, not in triangles. */
  function countMaterials() {
    var seen = [];
    var scene = RC.core && RC.core.scene;
    if (!scene) return 'n/a';
    scene.traverse(function (o) {
      if (!o.material) return;
      var list = Array.isArray(o.material) ? o.material : [o.material];
      for (var i = 0; i < list.length; i++) {
        if (list[i] && seen.indexOf(list[i]) === -1) seen.push(list[i]);
      }
    });
    return seen.length;
  }

  function compose(fps, frameMs, seconds) {
    var renderer = RC.core && RC.core.renderer;
    var info = renderer && renderer.info && renderer.info.render;
    var programs = renderer && renderer.info && renderer.info.programs;
    var lines = [
      'Real Car diagnostics',
      'version: ' + (RC.version || 'unknown'),
      'build: ' + (RC.build || 'dev'),
    ].concat(playLines(), [
      'fps paused: ' + fps.toFixed(1) + ' avg, ' + frameMs.toFixed(1) + ' ms/frame over ' +
        seconds.toFixed(1) + ' s',
      'draw calls: ' + (info ? info.calls : 'n/a'),
      'triangles: ' + (info ? info.triangles : 'n/a'),
      'programs: ' + (programs ? programs.length : 'n/a'),
      'materials: ' + countMaterials(),
      'gpu: ' + gpu,
      'quality: ' + quality,
      'weak mode: ' + (RC.core.weak ? 'yes' : 'no'),
      'viewport: ' + window.innerWidth + 'x' + window.innerHeight +
        ' @' + (window.devicePixelRatio || 1),
      'protocol: ' + window.location.protocol,
      'user agent: ' + navigator.userAgent,
      'time: ' + new Date().toISOString()
    ]);
    return lines.concat(poseLines()).join('\n');
  }

  function fallback(text) {
    out.value = text;
    out.style.display = 'block';
    out.focus();
    out.select();
    out.scrollTop = 0;
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) {}
    setStatus(ok ? 'Copied' : 'Select the text above and copy it');
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        setStatus('Copied');
      }, function () {
        fallback(text);
      });
    } else {
      fallback(text);
    }
  }

  /* ~2 s of frame times on our own rAF, only while a measurement runs
     and the panel is still open; closing the panel cancels it. */
  function measure(done) {
    var started = false, start = 0, frames = 0;
    function step(now) {
      if (panel.style.display === 'none') {
        measuring = false;
        setStatus('');
        return;
      }
      if (!started) { started = true; start = now; frames = 0; }
      else frames++;
      var elapsed = now - start;
      if (elapsed >= 2000 && frames > 0) {
        measuring = false;
        done(frames * 1000 / elapsed, elapsed / frames, elapsed / 1000);
        return;
      }
      requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  button.addEventListener('click', function () {
    if (RC.audio) { RC.audio.init(); RC.audio.click(); }
    if (measuring) return;
    measuring = true;
    out.style.display = 'none';
    setStatus('Measuring for 2 s...');
    measure(function (fps, frameMs, seconds) {
      var text = compose(fps, frameMs, seconds);
      setStatus('');
      copyText(text);
    });
  });
});
