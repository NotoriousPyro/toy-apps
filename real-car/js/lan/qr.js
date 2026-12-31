/* Offline LAN exchange. show(container, text, onError) and
   scan(container, onText, onError) return a close function immediately.
   Close when hiding the lobby, even while camera permission is pending. */
window.RC = window.RC || {};
RC.lanQR = (function () {
  'use strict';

  // Local browser builds of qrcode-generator 2.0.4 and jsQR 1.4.0.
  var vendor = new URL('../vendor/', document.currentScript.src);
  var loading = {};
  var maxParts = 256, chunk = 256; // base64, 192 bytes per frame

  function load(name) {
    if (!loading[name]) loading[name] = new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = new URL(name + '.js', vendor).href;
      script.onload = function () { resolve(window[name]); };
      script.onerror = function () { delete loading[name]; reject(); };
      document.head.appendChild(script);
    });
    return loading[name];
  }

  function frames(text) {
    if (!text || text.length > maxParts * 192) throw new Error();
    var bytes = new TextEncoder().encode(text);
    if (bytes.length > maxParts * 192) throw new Error();
    var id = crypto.getRandomValues(new Uint8Array(12));
    var prefix = 'RC1:' + btoa(String.fromCharCode.apply(null, id)) + ':';
    var parts = [];
    for (var i = 0; i < bytes.length; i += 192) {
      parts.push(prefix + Math.ceil(bytes.length / 192) + ':' + parts.length + ':' +
        btoa(String.fromCharCode.apply(null, bytes.subarray(i, i + 192))));
    }
    return parts;
  }

  function receiver(status) {
    var id, parts, count = 0;
    return function (data) {
      if (data.length > chunk + 28) return;
      var m = /^RC1:([A-Za-z0-9+/]{16}):([1-9]\d{0,2}):(0|[1-9]\d{0,2}):([A-Za-z0-9+/]+={0,2})$/.exec(data);
      if (!m) return;
      var total = +m[2], index = +m[3], part = m[4];
      if (total > maxParts || index >= total || part.length > chunk || part.length % 4) return;
      if (index < total - 1 && (part.length !== chunk || part.includes('='))) return;
      if (!id) { id = m[1]; parts = new Array(total); }
      if (id !== m[1] || total !== parts.length || (parts[index] && parts[index] !== part)) {
        throw new Error('Mixed invitations. Restart the scan.');
      }
      if (parts[index]) return;
      parts[index] = part;
      status.textContent = 'Scanned ' + (++count) + ' of ' + total;
      if (count === total) {
        var bytes = Uint8Array.from(atob(parts.join('')), function (ch) { return ch.charCodeAt(0); });
        return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
      }
    };
  }

  function panel(container, tag, onError) {
    var view = document.createElement(tag), status = document.createElement('div');
    if (tag === 'video') status.setAttribute('role', 'status');
    view.style.cssText = 'display:block;width:min(100%,320px,50vh);aspect-ratio:1;margin:auto;object-fit:cover;image-rendering:pixelated';
    status.textContent = 'Preparing…';
    container.append(view, status);
    var job = { view: view, status: status, close: close, fail: fail };
    window.addEventListener('pagehide', close);
    function close() {
      if (job.closed) return;
      job.closed = true;
      window.removeEventListener('pagehide', close);
      clearTimeout(job.timer);
      if (view.srcObject) {
        stop(view.srcObject);
        view.srcObject = null;
      }
      view.remove();
      status.remove();
    }
    function fail(message) {
      if (job.closed) return;
      close();
      if (onError) onError(message);
    }
    return job;
  }

  function show(container, text, onError) {
    var job = panel(container, 'canvas', onError);
    load('qrcode').then(function (encode) {
      if (job.closed) return;
      var list = frames(text), index = 0, canvas = job.view;
      function draw() {
        if (!canvas.isConnected) return job.close();
        var qr = encode(0, 'M');
        qr.addData(list[index], 'Byte');
        qr.make();
        var n = qr.getModuleCount(), ctx = canvas.getContext('2d');
        canvas.width = canvas.height = (n + 8) * 6;
        ctx.fillStyle = 'white';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = 'black';
        for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) {
          if (qr.isDark(y, x)) ctx.fillRect((x + 4) * 6, (y + 4) * 6, 6, 6);
        }
        job.status.textContent = 'Code ' + (index + 1) + ' of ' + list.length;
        index = (index + 1) % list.length;
        if (list.length > 1) job.timer = setTimeout(draw, 520);
      }
      draw();
    }).catch(function () { job.fail('Cannot display this invitation. Copy the text instead.'); });
    return job.close;
  }

  function stop(stream) {
    stream.getTracks().forEach(function (track) { track.stop(); });
  }

  function scan(container, onText, onError) {
    var job = panel(container, 'video', onError), video = job.view;
    video.muted = video.playsInline = true;
    var accept = receiver(job.status);
    load('jsQR').then(async function (decode) {
      if (job.closed) return;
      var stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 960 } }, audio: false
      });
      if (job.closed || !video.isConnected) { stop(stream); return job.close(); }
      stream.getVideoTracks()[0].onended = function () { job.fail('Camera stopped. Restart the scan.'); };
      video.srcObject = stream;
      await video.play();
      if (job.closed) return;
      job.status.textContent = 'Keep the whole code in view';
      var canvas = document.createElement('canvas'), size = 512;
      canvas.width = canvas.height = size;
      var ctx = canvas.getContext('2d', { willReadFrequently: true });
      function read() {
        if (!video.isConnected) return job.close();
        var w = video.videoWidth, h = video.videoHeight, side = Math.min(w, h);
        var text;
        if (side && video.readyState >= 2) {
          ctx.drawImage(video, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size);
          var code;
          try {
            code = decode(ctx.getImageData(0, 0, size, size).data, size, size, { inversionAttempts: 'dontInvert' });
          } catch (err) {
            return job.fail('Cannot read the camera. Restart the scan or paste the text.');
          }
          if (code) {
            try { text = accept(code.data); }
            catch (err) { return job.fail(err.message); }
          }
        }
        if (text) { job.close(); onText(text); }
        else job.timer = setTimeout(read, 160);
      }
      read();
    }).catch(function () { job.fail('Camera unavailable. Allow camera access or paste the text.'); });
    return job.close;
  }

  return { show: show, scan: scan };
})();
