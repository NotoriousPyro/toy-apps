/* Block Golf builder: make your own hole from blocks on a 16x16 grid.
 * Implements BG.builder. Works against the real engine (three.js meshes
 * via BG.blocks factories + the scene from BG.engine.init, passed by BG.app
 * as an optional env argument to open(env)), with a DOM fallback when no
 * 3D scene is present.
 *
 * Grid convention: cells are integer coordinates
 * x,z in 0..15. place/erase/setTee/setHole take WORLD coords from
 * BG.engine.raycastGround and snap with Math.floor. The model stores cell
 * coordinates; toHoleDef() converts them to world centers (+0.5).
 * localStorage key 'block-golf-builder-v1' holds {holes: {name: model}}. */
window.BG = window.BG || {};

(function () {
  'use strict';

  var KEY = 'block-golf-builder-v1';
  var GRID = 16;
  var BLOCK_TYPES = ['grass', 'wall', 'water', 'ramp'];

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function copy(x) { return JSON.parse(JSON.stringify(x)); }

  function readHoles() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && parsed.holes && typeof parsed.holes === 'object') return parsed.holes;
      }
    } catch (e) {}
    return {};
  }

  function writeHoles(holes) {
    try { localStorage.setItem(KEY, JSON.stringify({ holes: holes })); } catch (e) {}
  }

  function slug(text) {
    var base = String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    return base || 'custom';
  }

  /* Ground runs for the auto grass base: the 16x16 field tiled with grass,
   * skipping cells that hold water (water sinks below y=0 and must stay
   * visible) or a user-placed grass block (avoids coplanar z-fighting).
   * Runs are merged horizontally to keep the mesh count low. Returns
   * [{ x: worldCenterX, z: cellZ, w: runLength }]. */
  function groundRuns(model) {
    var skip = {};
    (model.blocks || []).forEach(function (b) {
      if (b.type === 'water' || b.type === 'grass') skip[b.x + ',' + b.z] = true;
    });
    var runs = [];
    for (var gz = 0; gz < GRID; gz++) {
      var runStart = -1;
      for (var gx = 0; gx <= GRID; gx++) {
        var skipped = gx < GRID && skip[gx + ',' + gz];
        if (!skipped && runStart < 0) runStart = gx;
        if ((skipped || gx === GRID) && runStart >= 0) {
          runs.push({ x: runStart + (gx - runStart) / 2, z: gz, w: gx - runStart });
          runStart = -1;
        }
      }
    }
    return runs;
  }

  var builder = {
    model: null,
    tool: 'wall',
    rot: 0,
    isOpen: false,
    onClose: null, // assignable hook: BG.app sets it to return to the menu

    _env: null,
    _surface: null,
    _onTap: null,
    _visuals: [],
    _group: null,
    _callbacks: null,

    _ensureModel: function () {
      if (!this.model) {
        this.model = { name: '', blocks: [], tee: null, hole: null };
      }
      return this.model;
    },

    /* ---- open / close ---- */

    open: function (env) {
      this._ensureModel();
      this._env = env || this._env;
      this.isOpen = true;
      this.tool = this.tool || 'wall';
      document.body.classList.add('bg-building');
      var self = this;
      this._callbacks = {
        onTool: function (type) { self.setTool(type); },
        onRotate: function () { self.rotate(); },
        onName: function (name) { self.model.name = name; },
        onSave: function (name) { self.save(name); BG.ui.toast('Saved \u201c' + name + '\u201d'); self._refreshPanel(); },
        onLoad: function (name) { self.load(name); BG.ui.toast('Loaded \u201c' + name + '\u201d'); },
        onDelete: function (name) { self.remove(name); BG.ui.toast('Deleted \u201c' + name + '\u201d'); self._refreshPanel(); },
        onPlay: function () { self._play(); },
        onClose: function () { self.close(); }
      };
      this._attachSurface();
      this._clearRuntimeVisuals();
      if (BG.ball && BG.ball.hide) BG.ball.hide(); // no leftover ball on the grid
      this._renderVisuals();
      this._refreshPanel();
      if (BG.game && BG.game.setState) BG.game.setState('builder');
      if (BG.input && BG.input.enabled) BG.input.enabled(false);
    },

    close: function () {
      if (!this.isOpen) return;
      this.isOpen = false;
      document.body.classList.remove('bg-building');
      this._detachSurface();
      this._clearVisuals();
      if (BG.ui && BG.ui.builderPanel) BG.ui.builderPanel(null, {});
      if (BG.game && BG.game.setState) BG.game.setState('menu');
      if (typeof this.onClose === 'function') this.onClose();
    },

    _play: function () {
      var v = this.validate();
      if (!v.ok) {
        if (BG.ui && BG.ui.toast) BG.ui.toast(v.errors[0] || 'Cannot play this hole yet');
        return;
      }
      var def = this.toHoleDef();
      var self = this;
      // tear the builder down WITHOUT the onClose -> menu detour: we go
      // straight from the builder into the player setup for the custom hole
      this.isOpen = false;
      document.body.classList.remove('bg-building');
      this._detachSurface();
      this._clearVisuals();
      if (BG.ui && BG.ui.builderPanel) BG.ui.builderPanel(null, {});
      if (BG.game && BG.game.startCustom && BG.ui && BG.ui.showSetup) {
        // custom holes use the normal 1-4 player name setup, single hole,
        // hot-seat, like a normal game (Back returns to the builder)
        BG.ui.showSetup(function (names) {
          if (!names) { self.open(self._env); return; }
          BG.game.startCustom(def, names);
        });
      } else if (BG.game && BG.game.startCustom) {
        BG.game.startCustom(def, ['Player 1']);
      } else {
        if (BG.game && BG.game.setState) BG.game.setState('menu');
        if (BG.ui && BG.ui.toast) BG.ui.toast('Game module not ready');
      }
    },

    /* ---- surface taps ---- */

    _attachSurface: function () {
      this._detachSurface();
      var surface = null;
      if (this._env && this._env.renderer && this._env.renderer.domElement) {
        surface = this._env.renderer.domElement;
      } else if (BG.engine && BG.engine._greenEl) {
        surface = BG.engine._greenEl; // DOM fallback surface
      } else {
        surface = document.getElementById('scene');
      }
      if (!surface) return;
      this._surface = surface;
      var self = this;
      this._onTap = function (ev) {
        if (!self.isOpen) return;
        var p = BG.engine.raycastGround(ev.clientX, ev.clientY);
        if (!p) return;
        self._applyAt(p.x, p.z);
        ev.preventDefault();
      };
      surface.addEventListener('pointerdown', this._onTap);
    },

    _detachSurface: function () {
      if (this._surface && this._onTap) {
        this._surface.removeEventListener('pointerdown', this._onTap);
      }
      this._surface = null;
      this._onTap = null;
    },

    _applyAt: function (x, z) {
      if (this.tool === 'erase') this.erase(x, z);
      else if (this.tool === 'tee') this.setTee(x, z);
      else if (this.tool === 'hole') this.setHole(x, z);
      else this.place(x, z);
    },

    /* ---- tools (world coords in, grid-snapped cells stored) ---- */

    _cell: function (x, z) {
      return {
        x: clamp(Math.floor(Number(x) || 0), 0, GRID - 1),
        z: clamp(Math.floor(Number(z) || 0), 0, GRID - 1)
      };
    },

    setTool: function (type) {
      this.tool = type;
      this._refreshPanel();
    },

    rotate: function () {
      this.rot = (this.rot + 90) % 360;
      if (BG.ui && BG.ui.toast) BG.ui.toast('Rotation ' + this.rot + '\u00b0');
      this._refreshPanel();
    },

    place: function (x, z) {
      if (BLOCK_TYPES.indexOf(this.tool) === -1) return null;
      var cell = this._cell(x, z);
      var model = this._ensureModel();
      var existing = null;
      model.blocks.forEach(function (b) {
        if (b.x === cell.x && b.z === cell.z) existing = b;
      });
      if (existing) {
        existing.type = this.tool;
        existing.rotY = this.rot;
      } else {
        model.blocks.push({ type: this.tool, x: cell.x, z: cell.z, rotY: this.rot });
      }
      this._renderVisuals();
      this._refreshPanel();
      return copy(cell);
    },

    erase: function (x, z) {
      var cell = this._cell(x, z);
      var model = this._ensureModel();
      var before = model.blocks.length;
      model.blocks = model.blocks.filter(function (b) {
        return !(b.x === cell.x && b.z === cell.z);
      });
      if (model.tee && model.tee.x === cell.x && model.tee.z === cell.z) model.tee = null;
      if (model.hole && model.hole.x === cell.x && model.hole.z === cell.z) model.hole = null;
      if (model.blocks.length !== before || true) {
        this._renderVisuals();
        this._refreshPanel();
      }
      return copy(cell);
    },

    setTee: function (x, z) {
      var cell = this._cell(x, z);
      this._ensureModel().tee = { x: cell.x, z: cell.z };
      this._renderVisuals();
      this._refreshPanel();
      return copy(cell);
    },

    setHole: function (x, z) {
      var cell = this._cell(x, z);
      this._ensureModel().hole = { x: cell.x, z: cell.z };
      this._renderVisuals();
      this._refreshPanel();
      return copy(cell);
    },

    /* ---- validate ---- */

    validate: function () {
      var model = this._ensureModel();
      var errors = [];
      if (!model.tee) errors.push('set a tee first (Tee tool, tap the grid)');
      if (!model.hole) errors.push('set a hole first (Hole tool, tap the grid)');
      [['tee', model.tee], ['hole', model.hole]].forEach(function (pair) {
        var p = pair[1];
        if (p && (p.x < 0 || p.z < 0 || p.x >= GRID || p.z >= GRID)) {
          errors.push('The ' + pair[0] + ' is outside the 16x16 grid');
        }
      });
      if (model.hole) {
        var inWall = model.blocks.some(function (b) {
          return b.type === 'wall' && b.x === model.hole.x && b.z === model.hole.z;
        });
        if (inWall) errors.push('The hole is inside a wall');
      }
      if (model.tee && model.hole && model.tee.x === model.hole.x && model.tee.z === model.hole.z) {
        errors.push('The tee and the hole are on the same cell');
      }
      return { ok: errors.length === 0, errors: errors };
    },

    /* ---- save / load / list / remove ---- */

    save: function (name) {
      var model = this._ensureModel();
      name = String(name || '').trim() || model.name || 'My hole';
      model.name = name;
      var holes = readHoles();
      holes[name] = copy(model);
      writeHoles(holes);
      return name;
    },

    load: function (name) {
      var holes = readHoles();
      if (!holes[name]) return null;
      this.model = copy(holes[name]);
      this._renderVisuals();
      this._refreshPanel();
      return copy(this.model);
    },

    list: function () {
      return Object.keys(readHoles()).sort();
    },

    remove: function (name) {
      var holes = readHoles();
      if (!holes[name]) return false;
      delete holes[name];
      writeHoles(holes);
      return true;
    },

    /* ---- toHoleDef: turn the model into a holeDef for BG.course.custom ---- */

    toHoleDef: function () {
      var model = this._ensureModel();
      var self = this;
      var tee = model.tee || { x: 1, z: 1 };
      var hole = model.hole || { x: GRID - 2, z: GRID - 2 };
      var dist = Math.hypot(hole.x - tee.x, hole.z - tee.z);
      var par = clamp(2 + Math.round(dist / 5), 2, 6);
      return {
        id: 'custom-' + slug(model.name),
        name: model.name || 'Custom hole',
        par: par,
        difficulty: 1,
        build: function (BG) {
          var colliders = [];
          var zones = [];
          var group = null;
          if (typeof THREE !== 'undefined') {
            try { group = new THREE.Group(); } catch (e) { group = null; }
          }
          // Canonical placement (same as the shipped holes): factory results
          // are LOCAL space; BG.blocks.place(result, x, z, rotY) positions the
          // mesh and returns WORLD-space collider/zone copies. rotY is in
          // RADIANS here — the model stores degrees, hence the conversion.
          function addPlaced(res, cx, cz, rotDeg) {
            if (!res) return;
            var placed = BG.blocks.place(res, cx, cz, (rotDeg || 0) * Math.PI / 180);
            (placed.colliders || []).forEach(function (c) { colliders.push(c); });
            (placed.zones || []).forEach(function (z) { zones.push(z); });
            if (placed.mesh && group && placed.mesh.isObject3D) group.add(placed.mesh);
          }
          // auto grass base so a custom hole has visible ground like the
          // shipped holes (tiled around water cells, which sink below it)
          groundRuns(model).forEach(function (run) {
            addPlaced(BG.blocks.grass(run.w, 1), run.x, run.z + 0.5, 0);
          });
          model.blocks.forEach(function (b) {
            var res = null;
            if (b.type === 'grass') res = BG.blocks.grass(1, 1);
            else if (b.type === 'wall') res = BG.blocks.wall(1, 1, 1);
            else if (b.type === 'water') res = BG.blocks.water(1, 1);
            else if (b.type === 'ramp') res = BG.blocks.ramp(1, 1, 0.5);
            addPlaced(res, b.x + 0.5, b.z + 0.5, b.rotY || 0);
          });
          // tee marker + hole cup (same as the shipped holes' teeAndCup)
          addPlaced(BG.blocks.teeMarker ? BG.blocks.teeMarker() : null, tee.x + 0.5, tee.z + 0.5, 0);
          addPlaced(BG.blocks.holeCup ? BG.blocks.holeCup(0.6) : null, hole.x + 0.5, hole.z + 0.5, 0);
          // out-of-bounds penalty at the grid edge (half-cell margin), the
          // same bounds-zone mechanism the shipped holes use
          zones.push({ type: 'bounds', minX: -0.5, maxX: GRID + 0.5, minZ: -0.5, maxZ: GRID + 0.5 });
          return {
            group: group,
            colliders: colliders,
            zones: zones,
            tee: { x: tee.x + 0.5, z: tee.z + 0.5 },
            hole: { x: hole.x + 0.5, z: hole.z + 0.5, radius: 0.6 },
            powerupSpots: [],
            update: null
          };
        }
      };
    },
    /* ---- visuals ---- */

    _refreshPanel: function () {
      if (this.isOpen && BG.ui && BG.ui.builderPanel) {
        BG.ui.builderPanel(this.model, this._callbacks);
      }
    },

    _clearRuntimeVisuals: function () {
      // DOM fallback path: remove any loaded hole's visuals from the green
      var g = BG.engine && BG.engine._greenEl;
      if (!g) return;
      g.querySelectorAll('.bg-wall,.bg-water,.bg-hole,.bg-tee,.bg-block').forEach(function (n) { n.remove(); });
    },

    _clearVisuals: function () {
      this._visuals.forEach(function (n) { if (n.parentNode) n.parentNode.removeChild(n); });
      this._visuals = [];
      if (this._group) {
        if (this._group.parent) this._group.parent.remove(this._group);
        this._group = null;
      }
    },

    _renderVisuals: function () {
      this._clearVisuals();
      var model = this._ensureModel();
      var g = BG.engine && BG.engine._greenEl;
      if (g) {
        // DOM fallback path: DOM blocks on the green
        var self = this;
        model.blocks.forEach(function (b) {
          var el = document.createElement('div');
          el.className = 'bg-block bg-block-' + b.type;
          el.style.left = (b.x / GRID * 100) + '%';
          el.style.top = (b.z / GRID * 100) + '%';
          el.style.width = (1 / GRID * 100) + '%';
          el.style.height = (1 / GRID * 100) + '%';
          if (b.rotY) el.style.transform = 'rotate(' + b.rotY + 'deg)';
          el.setAttribute('data-cell', b.x + ',' + b.z);
          g.appendChild(el);
          self._visuals.push(el);
        });
        if (model.tee) {
          var t = document.createElement('div');
          t.className = 'bg-tee';
          t.style.left = (model.tee.x / GRID * 100) + '%';
          t.style.top = (model.tee.z / GRID * 100) + '%';
          t.style.width = (1 / GRID * 100) + '%';
          t.style.height = (1 / GRID * 100) + '%';
          g.appendChild(t);
          this._visuals.push(t);
        }
        if (model.hole) {
          var h = document.createElement('div');
          h.className = 'bg-hole';
          h.style.left = (model.hole.x / GRID * 100) + '%';
          h.style.top = (model.hole.z / GRID * 100) + '%';
          h.style.width = (1 / GRID * 100) + '%';
          h.style.height = (1 / GRID * 100) + '%';
          g.appendChild(h);
          this._visuals.push(h);
        }
        return;
      }
      // real engine path: three.js meshes via BG.blocks factories
      var env = this._env;
      if (!env || !env.scene || typeof THREE === 'undefined') return;
      var group = new THREE.Group();
      // visible grid: the same auto grass base the played hole gets, so the
      // editor shows where the cells are (water cells stay visible)
      groundRuns(this._ensureModel()).forEach(function (run) {
        var res = BG.blocks.grass(run.w, 1);
        if (res && res.mesh && res.mesh.isObject3D) {
          var placed = BG.blocks.place(res, run.x, run.z + 0.5, 0);
          group.add(placed.mesh);
        }
      });
      model.blocks.forEach(function (b) {
        var res = null;
        if (b.type === 'grass') res = BG.blocks.grass(1, 1);
        else if (b.type === 'wall') res = BG.blocks.wall(1, 1, 1);
        else if (b.type === 'water') res = BG.blocks.water(1, 1);
        else if (b.type === 'ramp') res = BG.blocks.ramp(1, 1, 0.5, (b.rotY || 0) * Math.PI / 180);
        if (res && res.mesh && res.mesh.isObject3D) {
          res.mesh.position.set(b.x + 0.5, 0, b.z + 0.5);
          if (b.rotY) res.mesh.rotation.y = b.rotY * Math.PI / 180;
          group.add(res.mesh);
        }
      });
      if (model.tee && BG.blocks.teeMarker) {
        var tm = BG.blocks.teeMarker();
        if (tm.mesh && tm.mesh.isObject3D) {
          tm.mesh.position.set(model.tee.x + 0.5, 0, model.tee.z + 0.5);
          group.add(tm.mesh);
        }
      }
      if (model.hole && BG.blocks.holeCup) {
        var cup = BG.blocks.holeCup(0.6);
        if (cup.mesh && cup.mesh.isObject3D) {
          cup.mesh.position.set(model.hole.x + 0.5, 0, model.hole.z + 0.5);
          group.add(cup.mesh);
        }
      }
      env.scene.add(group);
      this._group = group;
    }
  };

  BG.builder = builder;
})();
