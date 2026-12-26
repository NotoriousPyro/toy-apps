/* Block Golf app: boots engine, ui and game; owns the render loop; wires
 * BG.input -> BG.game.onShot; owns the menus and the mute persistence.
 * The only file that knows all modules. Classic script, window.BG.app.
 *
 * index.html loads all real modules (three, engine, blocks, input, sound,
 * physics, ball, course, holes, powerups, score, game, builder, ui) before
 * this file, so BG.ui / BG.builder / BG.game already exist at boot. The
 * dynamic loadScript fallback below is kept as a harmless safety net
 * in case a module ever fails to load. */
window.BG = window.BG || {};

(function () {
  'use strict';

  var MUTE_KEY = 'block-golf-muted';

  function loadScript(src, done) {
    var s = document.createElement('script');
    s.src = src;
    s.onload = function () { done(); };
    s.onerror = function () { done(); };
    document.body.appendChild(s);
  }

  var app = {
    _env: null,
    _muted: false,
    _started: false,
    _hudKey: null,
    _hudShown: false,
    _lastPower: 0,
    _camHole: null,

    start: function () {
      if (this._started) return;
      var self = this;
      // safety net only: index.html normally loads ui.js and builder.js
      if (!BG.ui) {
        loadScript('js/ui.js', function () {
          if (!BG.builder) loadScript('js/builder.js', function () { self._boot(); });
          else self._boot();
        });
      } else if (!BG.builder) {
        loadScript('js/builder.js', function () { self._boot(); });
      } else {
        this._boot();
      }
    },

    _boot: function () {
      if (this._started) return;
      this._started = true;

      var sceneEl = document.getElementById('scene');
      var uiEl = document.getElementById('ui');

      this._env = null;
      if (BG.engine && BG.engine.init) {
        try { this._env = BG.engine.init(sceneEl); } catch (e) { this._env = null; }
      }
      if (BG.ui && BG.ui.init) BG.ui.init(uiEl);

      // the real game needs the scene for course groups and the ball mesh
      if (BG.game && BG.game.setScene && this._env && this._env.scene) {
        BG.game.setScene(this._env.scene);
      }

      // mute persists across reloads; owned here so every mode keeps it
      try { this._muted = localStorage.getItem(MUTE_KEY) === '1'; } catch (e) { this._muted = false; }
      if (BG.sound && BG.sound.setMuted) BG.sound.setMuted(this._muted);
      if (BG.ui && BG.ui.setMuted) BG.ui.setMuted(this._muted);

      // the real game calls BG.ui.showWinner(data, noop): wrap the callback
      // so "Back to menu" actually returns to the menu (setState fires the
      // app's own state handler below)
      if (BG.ui && BG.ui.showWinner && BG.game && BG.game.setState) {
        var origShowWinner = BG.ui.showWinner;
        BG.ui.showWinner = function (data, cb) {
          origShowWinner.call(BG.ui, data, function () {
            if (typeof cb === 'function') cb();
            BG.game.setState('menu');
          });
        };
      }

      // render loop: the engine owns it and renders after updateFn, so the
      // callback must NOT call BG.engine.render() again (double render)
      var self = this;
      var update = function (dt) {
        if (BG.game && BG.game.update) BG.game.update(dt);
        self._followCamera();
        self._syncHUD();
      };
      if (BG.engine && BG.engine.startLoop) {
        BG.engine.startLoop(update);
      } else {
        var last = performance.now();
        var frame = function (now) {
          var dt = Math.min(0.05, (now - last) / 1000);
          last = now;
          update(dt);
          requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      }

      // input -> game
      if (BG.input && BG.input.attach) {
        BG.input.attach(sceneEl);
        if (BG.input.onShot) {
          BG.input.onShot(function (shot) {
            self._lastPower = shot && shot.power != null ? shot.power : 0;
            if (BG.game && BG.game.onShot) BG.game.onShot(shot);
          });
        }
      }

      // game -> menus (+ a one-time how-to-shoot hint per game).
      // The real game fires {state, previous} objects, not plain strings.
      var hinted = false;
      if (BG.game && BG.game.onStateChange) {
        BG.game.onStateChange(function (ev) {
          var state = (ev && typeof ev === 'object') ? ev.state : ev;
          if (state === 'menu') {
            hinted = false;
            self.showMenu();
          } else if ((state === 'aim' || state === 'custom') && !hinted) {
            hinted = true;
            if (BG.ui && BG.ui.toast) {
              BG.ui.toast('Press anywhere, drag back, release to shoot');
            }
          }
        });
      }
      if (BG.builder) {
        BG.builder.onClose = function () {
          if (BG.game && BG.game.setState) BG.game.setState('menu');
          self.showMenu();
        };
      }

      this.showMenu();
    },

    /* Camera: while aiming, frame BOTH the ball and the cup (engine.frame)
     * so the player sees where the hole is before every shot; while the
     * ball rolls, follow the ball with a slight zoom-out on drag power.
     * While the builder is open, center the 16x16 grid instead (the ball
     * is hidden then, and the grid spans world 0..16). */
    _followCamera: function () {
      if (!BG.engine || !BG.engine.follow) return;
      if (BG.builder && BG.builder.isOpen) {
        BG.engine.follow({ x: 8, y: 0, z: 8 }, 1);
        this._camHole = null;
        return;
      }
      if (!BG.ball || !BG.ball.position) return;
      var state = BG.game ? BG.game.state : null;
      var rt = (state === 'aim' && BG.game.currentHole) ? BG.game.currentHole() : null;
      if (rt && rt.hole && typeof BG.engine.frame === 'function') {
        var bp = BG.ball.position();
        var power = (BG.input && typeof BG.input.power === 'function') ? BG.input.power() : 0;
        /* snap when a different hole runtime takes over (new hole, new
         * game, custom hole): the cup must be visible at once at tee-off */
        var snap = rt !== this._camHole;
        this._camHole = rt;
        /* keep the cup clear of the HUD bar: the bar can grow taller on
         * narrow screens (long hole names wrap), so measure it */
        var topMargin;
        var hud = document.getElementById('bg-hud');
        if (hud) {
          var hr = hud.getBoundingClientRect();
          if (hr.height > 0) {
            var hudBottomNdc = 1 - 2 * (hr.bottom / window.innerHeight);
            topMargin = Math.min(0.72, hudBottomNdc - 0.06);
          }
        }
        BG.engine.frame(
          { x: bp.x, y: bp.y, z: bp.z },
          { x: rt.hole.x, y: 0, z: rt.hole.z },
          {
            snap: snap,
            power: power,
            topMargin: topMargin,
            ballRadius: (BG.ball.state && BG.ball.state.radius) || 0.35
          }
        );
        return;
      }
      this._camHole = null;
      var power = 0;
      if (BG.input && typeof BG.input.power === 'function') power = BG.input.power();
      else if (BG.game && BG.game.state === 'rolling') power = this._lastPower;
      BG.engine.follow(BG.ball.position(), power);
    },

    /* HUD: poll the real game/Score/powerups shapes and call showHUD.
     * Rebuilds only when a value changed (showHUD rebuilds its DOM). */
    _syncHUD: function () {
      if (!BG.ui || !BG.ui.showHUD || !BG.game) return;
      var s = BG.game.state;
      var playing = (s === 'aim' || s === 'rolling' || s === 'holed');
      if (!playing) {
        if (this._hudShown) {
          this._hudShown = false;
          this._hudKey = null;
          BG.ui.showHUD(null);
        }
        return;
      }
      var rt = BG.game.currentHole ? BG.game.currentHole() : null;
      var pIdx = BG.game.currentPlayer ? BG.game.currentPlayer() : 0;
      var players = (BG.score && BG.score.players) || [];
      var p = players[pIdx] || {};
      var pu = (BG.powerups && BG.powerups.activeEffect) ? BG.powerups.activeEffect() : null;
      var info = {
        holeName: rt ? (rt.name || '') : '',
        par: rt ? rt.par : null,
        player: p.name || '',
        strokes: BG.game.strokes ? BG.game.strokes() : 0,
        powerup: pu
      };
      var key = info.holeName + '|' + info.par + '|' + info.player + '|' +
        info.strokes + '|' + (pu ? pu.id : '');
      if (key !== this._hudKey) {
        this._hudKey = key;
        this._hudShown = true;
        BG.ui.showHUD(info);
      }
    },

    showMenu: function () {
      var self = this;
      if (!BG.ui || !BG.ui.showMenu) return;
      if (BG.input && BG.input.enabled) BG.input.enabled(false);
      BG.ui.showMenu(function (action) {
        if (action === 'play') {
          BG.ui.showSetup(function (names) {
            if (!names) { self.showMenu(); return; }
            if (BG.game && BG.game.start) BG.game.start(names);
          });
        } else if (action === 'builder') {
          if (BG.builder && BG.builder.open) BG.builder.open(self._env);
        } else if (action === 'sound') {
          self.setMuted(!self._muted);
          self.showMenu();
        }
      });
    },

    setMuted: function (b) {
      this._muted = !!b;
      try { localStorage.setItem(MUTE_KEY, this._muted ? '1' : '0'); } catch (e) {}
      if (BG.sound && BG.sound.setMuted) BG.sound.setMuted(this._muted);
      if (BG.ui && BG.ui.setMuted) BG.ui.setMuted(this._muted);
    }
  };

  BG.app = app;

  // index.html loads all modules before this file, so the app starts itself.
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { BG.app.start(); });
  } else {
    BG.app.start();
  }
})();
