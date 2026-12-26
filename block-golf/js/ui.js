/* Block Golf UI: menus, HUD, power meter, scorecard, winner screen, confetti
 * party, toasts and the builder panel. One overlay manager: every screen
 * function clears the previous screens and hides the HUD. Classic script,
 * window.BG.ui. */
window.BG = window.BG || {};

(function () {
  'use strict';

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function button(label, className, onClick, id) {
    var b = el('button', className, label);
    b.type = 'button';
    if (id) b.id = id;
    b.addEventListener('click', function (ev) {
      if (BG.sound && BG.sound.click) BG.sound.click();
      onClick(ev);
    });
    return b;
  }

  function fmtAmount(a) {
    return String(Math.round(a * 100) / 100);
  }

  function toParText(toPar) {
    if (toPar === 0) return 'even par';
    if (toPar > 0) return fmtAmount(toPar) + ' over par';
    return fmtAmount(-toPar) + ' under par';
  }

  var ui = {
    _root: null,
    _hud: null,
    _power: null,
    _powerFill: null,
    _screen: null,
    _toastEl: null,
    _toastTimer: null,
    _confetti: null,
    muted: false,

    init: function (root) {
      this._root = root;
      root.innerHTML = '';

      this._hud = el('div', 'bg-hud');
      this._hud.id = 'bg-hud';
      this._hud.style.display = 'none';
      root.appendChild(this._hud);

      this._power = el('div', 'bg-power');
      this._power.id = 'bg-power';
      this._power.style.display = 'none';
      this._powerFill = el('div', 'bg-power-fill');
      this._power.appendChild(this._powerFill);
      root.appendChild(this._power);

      this._screen = el('div', 'bg-screen');
      this._screen.id = 'bg-screen';
      this._screen.style.display = 'none';
      root.appendChild(this._screen);

      this._toastEl = el('div', 'bg-toast');
      this._toastEl.id = 'bg-toast';
      this._toastEl.style.display = 'none';
      root.appendChild(this._toastEl);
    },

    _clear: function () {
      this._screen.innerHTML = '';
      this._screen.style.display = 'none';
      this.showHUD(null);
      this.setPower(0);
    },

    _card: function (titleText) {
      this._clear();
      this._screen.style.display = 'flex';
      var card = el('div', 'bg-card');
      if (titleText) card.appendChild(el('h2', 'bg-card-title', titleText));
      this._screen.appendChild(card);
      return card;
    },

    /* ---- HUD ---- */

    showHUD: function (info) {
      if (!this._hud) return;
      if (!info) {
        this._hud.style.display = 'none';
        this.setPower(0);
        return;
      }
      var powerup = info.powerup;
      var powerupName = typeof powerup === 'string' ? powerup : (powerup && powerup.name) || null;
      this._hud.innerHTML = '';
      var hole = el('div', 'bg-hud-chip bg-hud-hole');
      hole.appendChild(el('span', 'bg-hud-label', info.holeName || ''));
      hole.appendChild(el('span', 'bg-hud-sub', 'Par ' + (info.par != null ? info.par : '-')));
      var player = el('div', 'bg-hud-chip');
      player.appendChild(el('span', 'bg-hud-label', info.player || ''));
      player.appendChild(el('span', 'bg-hud-sub', 'Strokes ' + (info.strokes != null ? info.strokes : 0)));
      var pu = el('div', 'bg-hud-chip bg-hud-powerup');
      pu.appendChild(el('span', 'bg-hud-label', powerupName || 'None'));
      pu.appendChild(el('span', 'bg-hud-sub', 'Powerup'));
      this._hud.appendChild(hole);
      this._hud.appendChild(player);
      this._hud.appendChild(pu);
      this._hud.style.display = 'flex';
      this._hud.id = 'bg-hud';
      hole.id = 'bg-hud-hole';
      player.id = 'bg-hud-player';
      pu.id = 'bg-hud-powerup';
    },

    setPower: function (p) {
      if (!this._power) return;
      p = Math.max(0, Math.min(1, Number(p) || 0));
      if (p <= 0) {
        this._power.style.display = 'none';
        return;
      }
      this._power.style.display = 'block';
      this._powerFill.style.width = (p * 100) + '%';
      this._powerFill.style.background = p > 0.66 ? '#e53935' : (p > 0.33 ? '#fb8c00' : '#43a047');
    },

    /* ---- menus ---- */

    showMenu: function (cb) {
      var self = this;
      var card = this._card('Block Golf');
      card.appendChild(el('p', 'bg-card-sub', 'Mini golf built of toy blocks'));
      card.appendChild(button('Play', 'bg-btn bg-btn-green bg-btn-big', function () { cb('play'); }, 'bg-menu-play'));
      card.appendChild(button('Builder', 'bg-btn bg-btn-blue bg-btn-big', function () { cb('builder'); }, 'bg-menu-builder'));
      card.appendChild(button(
        'Sound: ' + (this.muted ? 'off' : 'on'),
        'bg-btn bg-btn-purple bg-btn-big', function () { cb('sound'); }, 'bg-menu-sound'));
    },

    showSetup: function (cb) {
      var card = this._card('Players');
      card.appendChild(el('p', 'bg-card-sub', '1-4 players, hot-seat. Names optional beyond the first.'));
      var inputs = [];
      for (var i = 0; i < 4; i++) {
        var inp = el('input', 'bg-input');
        inp.type = 'text';
        inp.id = 'bg-setup-name-' + (i + 1);
        inp.placeholder = 'Player ' + (i + 1) + (i === 0 ? ' (required)' : ' (optional)');
        inp.setAttribute('autocomplete', 'off');
        inp.maxLength = 12;
        card.appendChild(inp);
        inputs.push(inp);
      }
      var self = this;
      card.appendChild(button('Start', 'bg-btn bg-btn-green bg-btn-big', function () {
        var names = inputs.map(function (x) { return x.value.trim(); }).filter(function (n) { return n; });
        if (!names.length) { self.toast('Add at least one player name'); return; }
        self._clear(); // hand the screen over to the game (HUD comes from the game)
        cb(names);
      }, 'bg-setup-start'));
      card.appendChild(button('Back', 'bg-btn bg-btn-grey', function () { cb(null); }, 'bg-setup-back'));
    },

    /* ---- scorecard / winner ---- */

    _normalizeScorecard: function (data) {
      // accept {title, holes, rows} or a plain array of rows
      if (Array.isArray(data)) return { title: 'Scorecard', holes: [], rows: data };
      data = data || {};
      return {
        title: data.title || 'Scorecard',
        holes: data.holes || [],
        rows: data.rows || []
      };
    },

    showScorecard: function (data, cb) {
      var self = this;
      var d = this._normalizeScorecard(data);
      var card = this._card(d.title);
      var wrap = el('div', 'bg-table-wrap');
      var table = el('table', 'bg-table');
      table.id = 'bg-scorecard';
      var head = el('tr');
      head.appendChild(el('th', null, 'Player'));
      d.holes.forEach(function (h) {
        head.appendChild(el('th', null, h.name || h.id || ''));
      });
      head.appendChild(el('th', null, 'Total'));
      head.appendChild(el('th', null, '+/-'));
      table.appendChild(head);
      d.rows.forEach(function (row) {
        var tr = el('tr');
        var nameCell = el('td', 'bg-td-name', row.name);
        if (row.color) nameCell.style.color = row.color;
        tr.appendChild(nameCell);
        var cells = row.cells || [];
        var holes = d.holes.length ? d.holes : cells.map(function (c, i) { return { id: i }; });
        holes.forEach(function (h, i) {
          var c = row.cells ? row.cells[i] : null;
          var v;
          if (c && typeof c === 'object') {
            // real score.js cells: {holeId, played, strokes, toPar}
            v = c.played ? c.strokes : null;
          } else {
            // simpler shape: plain numbers, or a strokes map keyed by holeId
            v = c != null ? c : (row.strokes && row.strokes[h.id] != null ? row.strokes[h.id] : null);
          }
          tr.appendChild(el('td', null, v == null ? '\u2013' : String(v)));
        });
        tr.appendChild(el('td', 'bg-td-total', fmtAmount(row.total != null ? row.total : 0)));
        tr.appendChild(el('td', null, row.toPar != null ? toParText(row.toPar) : ''));
        table.appendChild(tr);
      });
      wrap.appendChild(table);
      card.appendChild(wrap);
      var hint = el('p', 'bg-card-sub', 'Swipe the table to see all holes \u2192');
      hint.id = 'bg-scorecard-hint';
      hint.style.display = 'none';
      card.appendChild(hint);
      requestAnimationFrame(function () {
        if (wrap.scrollWidth > wrap.clientWidth + 1) hint.style.display = '';
      });
      card.appendChild(button('Continue', 'bg-btn bg-btn-green bg-btn-big', function () { self._clear(); cb(); }, 'bg-scorecard-continue'));
    },

    showWinner: function (data, cb) {
      var self = this;
      data = data || {};
      // Shape reconciliation: the real game.js passes
      // {mode, winner: <playerIdx|null>, totals: [{name,color,total,toPar}],
      //  players, scorecard}; the older shape was
      // {name, winner: {name,total,toPar}, rows: [...]}. Accept both: rows
      // come from data.rows or data.totals, and a numeric winner indexes
      // into them. score.js returns a null winner on a tie, and the tie
      // announcement below works off the rows.
      var rows = data.rows || data.totals || [];
      var w = (typeof data.winner === 'number') ? rows[data.winner] : data.winner;
      var name = data.name || (w && w.name) || null;
      // Tie: an explicit flag, or no single winner while several rows share
      // the best (lowest) total - the real score.js returns a null winner on
      // ties and expects the UI to announce it.
      var tie = data.tie === true;
      var tied = [];
      var best = null;
      if (!tie && name == null && rows.length > 1) {
        var totals = rows.map(function (r) { return r.total || 0; });
        best = Math.min.apply(null, totals);
        tied = rows.filter(function (r) { return (r.total || 0) === best; });
        if (tied.length > 1) {
          tie = true;
          name = tied.map(function (r) { return r.name; }).join(' \u0026 ');
        }
      }
      if (name == null) name = 'Nobody';
      var card = this._card(tie ? 'Tie!' : 'Winner!');
      var total = data.total != null ? data.total : (w && w.total);
      var toPar = data.toPar != null ? data.toPar : (w && w.toPar);
      var big = el('div', 'bg-winner-name', name);
      if (!tie && rows.length) {
        var w = rows.filter(function (r) { return r.name === name; })[0];
        if (w && w.color) big.style.color = w.color;
      }
      big.id = 'bg-winner-name';
      card.appendChild(big);
      var sub;
      if (tie) {
        var t0 = tied[0] || {};
        sub = (t0.total != null ? fmtAmount(t0.total) + (t0.total === 1 ? ' stroke' : ' strokes') + ' each' : 'Dead heat') +
          (t0.toPar != null ? ' \u00b7 ' + toParText(t0.toPar) : '');
      } else {
        sub = fmtAmount(total || 0) + (total === 1 ? ' stroke \u00b7 ' : ' strokes \u00b7 ') + toParText(toPar || 0);
      }
      card.appendChild(el('p', 'bg-card-sub', sub));
      this.party();
      card.appendChild(button('Back to menu', 'bg-btn bg-btn-green bg-btn-big', function () { self._clear(); cb(); }, 'bg-winner-menu'));
    },

    /* ---- party / toast ---- */

    party: function () {
      if (this._confetti) this._confetti.remove();
      var canvas = document.createElement('canvas');
      canvas.className = 'bg-confetti';
      canvas.id = 'bg-confetti';
      var dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
      canvas.style.width = window.innerWidth + 'px';
      canvas.style.height = window.innerHeight + 'px';
      document.body.appendChild(canvas);
      this._confetti = canvas;
      var ctx = canvas.getContext('2d');
      ctx.scale(dpr, dpr);
      var colors = ['#e91e63', '#2196f3', '#43a047', '#ff9800', '#9c27b0', '#ffd54f'];
      var parts = [];
      for (var i = 0; i < 90; i++) {
        parts.push({
          x: window.innerWidth / 2 + (Math.random() - 0.5) * 120,
          y: window.innerHeight * 0.35 + (Math.random() - 0.5) * 60,
          vx: (Math.random() - 0.5) * 9,
          vy: -Math.random() * 9 - 3,
          w: 6 + Math.random() * 6,
          h: 4 + Math.random() * 5,
          rot: Math.random() * Math.PI,
          vr: (Math.random() - 0.5) * 0.3,
          color: colors[i % colors.length]
        });
      }
      var self = this;
      var start = performance.now();
      function frame(now) {
        var t = (now - start) / 1000;
        ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
        parts.forEach(function (p) {
          p.vy += 0.35;
          p.x += p.vx;
          p.y += p.vy;
          p.rot += p.vr;
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.globalAlpha = Math.max(0, 1 - t / 2.2);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          ctx.restore();
        });
        if (t < 2.2) {
          requestAnimationFrame(frame);
        } else {
          canvas.remove();
          if (self._confetti === canvas) self._confetti = null;
        }
      }
      requestAnimationFrame(frame);
    },

    toast: function (msg) {
      if (!this._toastEl) return;
      var t = this._toastEl;
      t.textContent = msg;
      t.style.display = 'block';
      t.id = 'bg-toast';
      clearTimeout(this._toastTimer);
      var self = this;
      this._toastTimer = setTimeout(function () { t.style.display = 'none'; }, 2400);
    },

    setMuted: function (b) {
      this.muted = !!b;
      var btn = document.getElementById('bg-menu-sound');
      if (btn) btn.textContent = 'Sound: ' + (this.muted ? 'off' : 'on');
    },

    /* ---- builder panel ---- */

    _builderTool: 'wall',

    /* callbacks: onTool(type), onRotate(), onName(name), onSave(name),
     * onLoad(name), onDelete(name), onPlay(), onClose() */
    builderPanel: function (model, callbacks) {
      callbacks = callbacks || {};
      if (!model) { this._clear(); return; }
      var self = this;
      var card = this._card('Hole builder');
      card.classList.add('bg-builder-card');
      card.id = 'bg-builder-panel';

      var nameRow = el('div', 'bg-builder-row');
      var nameInput = el('input', 'bg-input');
      nameInput.type = 'text';
      nameInput.id = 'bg-builder-name';
      nameInput.placeholder = 'Hole name';
      nameInput.value = model.name || '';
      nameInput.maxLength = 24;
      nameInput.setAttribute('aria-label', 'Hole name');
      nameInput.addEventListener('input', function () {
        if (callbacks.onName) callbacks.onName(nameInput.value);
      });
      nameRow.appendChild(nameInput);
      nameRow.appendChild(button('Close', 'bg-btn bg-btn-grey', function () {
        if (callbacks.onClose) callbacks.onClose();
      }, 'bg-builder-close'));
      card.appendChild(nameRow);

      card.appendChild(el('div', 'bg-builder-label', 'Blocks'));
      var palette = el('div', 'bg-palette');
      [['grass', 'Grass'], ['wall', 'Wall'], ['water', 'Water'], ['ramp', 'Ramp']].forEach(function (p) {
        var b = button(p[1], 'bg-btn bg-btn-tool bg-tool-' + p[0] +
          (self._builderTool === p[0] ? ' active' : ''), function () {
            self._builderTool = p[0];
            if (callbacks.onTool) callbacks.onTool(p[0]);
          }, 'bg-tool-' + p[0]);
        b.setAttribute('data-tool', p[0]);
        palette.appendChild(b);
      });
      card.appendChild(palette);

      card.appendChild(el('div', 'bg-builder-label', 'Tools'));
      var tools = el('div', 'bg-palette');
      [['erase', 'Erase'], ['tee', 'Tee'], ['hole', 'Hole']].forEach(function (t) {
        var b = button(t[1], 'bg-btn bg-btn-tool' + (self._builderTool === t[0] ? ' active' : ''), function () {
          self._builderTool = t[0];
          if (callbacks.onTool) callbacks.onTool(t[0]);
        }, 'bg-tool-' + t[0]);
        b.setAttribute('data-tool', t[0]);
        tools.appendChild(b);
      });
      tools.appendChild(button('Rotate', 'bg-btn bg-btn-tool', function () {
        if (callbacks.onRotate) callbacks.onRotate();
      }, 'bg-tool-rotate'));
      card.appendChild(tools);

      var info = el('p', 'bg-builder-info');
      info.id = 'bg-builder-info';
      var v = null;
      try { v = BG.builder.validate(); } catch (e) {}
      var TOOL_NAMES = { grass: 'Grass', wall: 'Wall', water: 'Water', ramp: 'Ramp', erase: 'Erase', tee: 'Tee', hole: 'Hole' };
      info.textContent = 'Tool: ' + (TOOL_NAMES[self._builderTool] || self._builderTool) + ' \u00b7 ' +
        model.blocks.length + ' blocks \u00b7 tee ' +
        (model.tee ? 'set' : 'not set') + ' \u00b7 hole ' + (model.hole ? 'set' : 'not set') +
        (v && !v.ok && v.errors.length ? ' \u00b7 To play: ' + v.errors[0] : '');
      card.appendChild(info);

      var saveRow = el('div', 'bg-builder-row');
      saveRow.appendChild(button('Save', 'bg-btn bg-btn-green', function () {
        if (callbacks.onSave) callbacks.onSave(nameInput.value.trim() || model.name || 'My hole');
      }, 'bg-builder-save'));
      var playBtn = button('Play', 'bg-btn bg-btn-orange', function () {
        if (callbacks.onPlay) callbacks.onPlay();
      }, 'bg-builder-play');
      if (v && !v.ok) playBtn.disabled = true; // nothing valid to play yet
      saveRow.appendChild(playBtn);
      card.appendChild(saveRow);

      var names = [];
      try { names = BG.builder.list(); } catch (e) {}
      var loadRow = el('div', 'bg-builder-row');
      var select = el('select', 'bg-select');
      select.id = 'bg-builder-list';
      select.setAttribute('aria-label', 'Saved holes');
      var opt0 = el('option', null, names.length ? 'Load a saved hole\u2026' : 'No saved holes yet');
      opt0.value = '';
      select.appendChild(opt0);
      names.forEach(function (n) {
        var o = el('option', null, n);
        o.value = n;
        select.appendChild(o);
      });
      // keep the select on the loaded/saved hole so Delete acts on it at once
      if (model.name && names.indexOf(model.name) !== -1) select.value = model.name;
      select.addEventListener('change', function () {
        if (select.value && callbacks.onLoad) callbacks.onLoad(select.value);
      });
      loadRow.appendChild(select);
      var delBtn = button('Delete', 'bg-btn bg-btn-grey', function () {
        if (select.value && callbacks.onDelete) callbacks.onDelete(select.value);
      }, 'bg-builder-delete');
      var syncDelete = function () { delBtn.disabled = !select.value; };
      select.addEventListener('change', syncDelete);
      syncDelete();
      loadRow.appendChild(delBtn);
      card.appendChild(loadRow);

      card.appendChild(el('p', 'bg-card-sub', 'Tap the grid to use the selected tool. Rotate turns walls and ramps.'));
    }
  };

  BG.ui = ui;
})();
