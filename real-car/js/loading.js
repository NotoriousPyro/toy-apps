/* Real Car — the loading screen. index.html paints it before anything heavy is
 * fetched and lists the game's scripts as <script type="rc/part" data-src>.
 * This fetches them all at once, runs them in that order, starts the game and
 * lets DOMContentLoaded reach them only then.
 *
 * RC.loading.progress(stage, done, total, note): `done` of `total` pieces of a
 *   stage are finished. The bar moves only for finished work and never back.
 * RC.loading.game(steps): steps are [what it says, work, weight] rows, run one
 *   a frame; weight, 1 if left out, is its share of the bar. Work may return an
 *   iterator of { note, part } (js/startup-work.js), taken one piece a frame.
 * RC.loading.done(): the game is on screen.
 * RC.loading.fail(what): says what went wrong and offers to try again. */
window.RC = window.RC || {};
RC.loading = (function () {
  'use strict';

  /* where each stage starts and ends on the bar; only done() reaches 100 */
  var STAGES = {
    files: [0, 55, 'Loading game files'],
    world: [55, 70, 'Building the town'],
    textures: [70, 72, 'Preparing textures'],
    shaders: [72, 90, 'Preparing graphics'],
    link: [90, 93, 'Finishing graphics'],
    draw: [93, 97, 'Drawing the town'],
    views: [97, 99, 'Preparing the driving view']
  };
  var SLOW_MS = 20000;

  var shown = 0, over = false, failed = false, current = '', slow = null;

  function node(id) { return document.getElementById(id); }

  function waitAgain() {
    clearTimeout(slow);
    slow = setTimeout(function () {
      if (over || failed) return;
      node('loading-problem').textContent = 'This is taking longer than usual' +
        (current ? ' (' + current + ')' : '') + '. You can keep waiting or try again.';
      node('loading-retry').hidden = false;
    }, SLOW_MS);
  }

  function progress(stage, done, total, note) {
    var s = STAGES[stage];
    if (!s || over || failed) return;
    var part = total > 0 ? Math.max(0, Math.min(1, done / total)) : 0;
    var value = Math.max(shown, Math.floor(s[0] + (s[1] - s[0]) * part));
    var text = note || s[2] + (total > 1 ? ' \u2013 ' + Math.floor(done) + ' of ' + total : '');
    if (value > shown || text !== current) {
      node('loading-problem').textContent = '';
      node('loading-retry').hidden = true;
      waitAgain();
    }
    shown = value;
    current = text;
    show(value);
    node('loading-stage').textContent = text;
  }

  function show(value) {
    node('loading-percent').textContent = value + '%';
    node('loading-fill').style.width = value + '%';
    node('loading-bar').setAttribute('aria-valuenow', value);
  }

  function fail(what) {
    if (over || failed) return;
    failed = true;
    clearTimeout(slow);
    node('loading-problem').textContent = what;
    var retry = node('loading-retry');
    retry.hidden = false;
    retry.focus();
  }

  /* also for a game that stops with its own message, such as no 3D graphics */
  function dismiss() {
    over = true;
    clearTimeout(slow);
    var screen = node('loading');
    if (screen) screen.remove();
  }

  function done() {
    if (over || failed) return;
    show(100);
    dismiss();
  }

  /* after the next picture is on screen; a hidden tab draws none */
  function painted(fn) {
    var went = false;
    function go() {
      if (went) return;
      went = true;
      fn();
    }
    requestAnimationFrame(function () { setTimeout(go, 0); });
    setTimeout(go, 200);
  }

  var steps = null;
  function game(list) { steps = list; }

  function start() {
    var parts = [].slice.call(document.querySelectorAll('script[type="rc/part"]'));
    var total = 0, loaded = 0, count = 0, running = true;
    var sizes = parts.map(function (p) {
      var kb = Number(p.getAttribute('data-kb')) || 15;
      total += kb;
      return kb;
    });

    /* so that each file leaves its start for the DOMContentLoaded below */
    Object.defineProperty(document, 'readyState', { configurable: true,
      get: function () { return 'loading'; } });

    function file(i) { return parts[i].getAttribute('data-src'); }

    function report() {
      if (count === parts.length) return;
      var what = /assets\/models/.test(file(count)) ? 'Loading 3D models' :
        /assets\/sounds/.test(file(count)) ? 'Loading sounds' : 'Loading game files';
      progress('files', loaded, total, what + ' \u2013 current file ' + (count + 1) + ' of ' + parts.length);
    }

    window.addEventListener('error', function (e) {
      /* a file opened from disk gives no name: it is the one that is running */
      if (!e.message) return;
      fail('The game could not start: ' + e.message +
        (running && count < parts.length ? ' in ' + file(count) : ''));
    });

    function run() {
      var left = steps ? steps.slice() : null;
      running = false;
      if (!left) { fail('The game could not start.'); return; }
      var all = left.reduce(function (sum, s) { return sum + (s[2] || 1); }, 0), ran = 0;
      (function next() {
        if (failed) return;
        var step = left.shift(), weight = step[2] || 1, doing = step[0];
        progress('world', ran, all, doing);
        function guard(fn) {
          try { return fn(); } catch (e) {
            fail('The game could not start while ' + doing.charAt(0).toLowerCase() +
              doing.slice(1) + ': ' + e.message);
            throw e;
          }
        }
        function finish(stop) {
          ran += weight;
          if (!stop && left.length) { next(); return; }
          delete document.readyState;
          document.dispatchEvent(new Event('DOMContentLoaded', { bubbles: true }));
          if (stop) dismiss();
        }
        /* one piece, then a picture, so its description is read before it */
        function piece(work) {
          if (failed) return;
          var at = guard(function () { return work.next(); });
          if (at.done) { finish(false); return; }
          doing = at.value.note;
          progress('world', ran + weight * at.value.part, all, doing);
          painted(function () { piece(work); });
        }
        painted(function () {
          var made = guard(step[1]);
          if (made && made.next) piece(made);
          else finish(made === false);
        });
      })();
    }

    report();
    parts.forEach(function (part, i) {
      var script = document.createElement('script');
      script.async = false;          /* fetched together, run in this order */
      script.src = file(i);
      script.onload = function () {
        if (failed) return;
        loaded += sizes[i];
        count++;
        report();
        if (count === parts.length) {
          progress('files', total, total);
          run();
        }
      };
      script.onerror = function () {
        fail('Could not load ' + file(i) + '. Check your connection, then try again.');
      };
      document.body.appendChild(script);
    });
  }

  function open() {
    node('loading-retry').addEventListener('click', function () { window.location.reload(); });
    waitAgain();
    document.addEventListener('DOMContentLoaded', function () { painted(start); }, { once: true });
  }

  if (node('loading')) open();

  return { progress: progress, game: game, done: done, fail: fail };
})();
