/* Real Car — his current position as signed world coordinates.
 *
 * RC.satnavPosition = { mount(panel), update(carState), draw(ctx, view, pos),
 *                       rect(ctx, view, pos), state(), here() -> pos }
 *
 * One reading, two surfaces: a DOM pill in the radar panel (hud.js mounts
 * it) and a canvas label on the large map (minimap3d.js streetPlaces calls
 * draw from the planner's draw composition, through the draw option
 * satnav-ui passes to satnav-map's mount). Both use the world's own axes,
 * the ones the planner takes — a map tap hands over {x, z} straight from
 * satnav-map's unproject and the typed field parses the same numbers:
 * metres, +x east, +z south, so north reads negative, written the way the
 * planner's own readout writes them (X -250, Z -355). On foot it is his
 * own position; in anything he drives or flies it is the state the hud
 * already passes (car, tank, aircraft and LAN vehicles arrive through
 * their dials()).
 *
 * The pill is DOM above the round canvas, so it stays upright while the 3D
 * view turns under it and covers no health ring, badge, route strip, speed
 * readout or controls. The map label names itself "You" so it never reads
 * as the selected point, which the planner's own readout already gives.
 * Updates are throttled and touch the DOM only when the text changes.
 */
window.RC = window.RC || {};
RC.satnavPosition = (function () {
  'use strict';

  var row = null, lastText = null, lastAt = 0, seen = null;
  var EVERY = 250;   /* ms: four reads a second is plenty for whole metres */

  function current(carState) {
    var foot = RC.player && RC.player.state && RC.player.state.mode === 'foot';
    var st = foot ? RC.player.state : carState;
    return st && st.pos ? st.pos : null;
  }

  /* what carries him now, with pos and heading, for the map and the routes:
   * himself on foot, else the state the hud passed last (in a tank or as a
   * passenger that is not the car he left standing) */
  function state() {
    var p = RC.player && RC.player.state;
    if (p && p.pos && (p.mode === 'foot' || p.mode === 'bail')) return p;
    return seen || (RC.car && RC.car.state);
  }

  /* where he is now, for the large map: the same reading as the pill */
  function here() {
    var st = state();
    return st && st.pos ? st.pos : null;
  }

  /* signed metres in the planner's axes: X east, Z south (north is -Z) */
  function text(pos) {
    return 'X ' + Math.round(pos.x) + ', Z ' + Math.round(pos.z);
  }

  function mount(panel) {
    row = document.createElement('div');
    row.className = 'satnav-coords';
    row.style.cssText = 'font:bold 10px system-ui;color:#dbe9f4;text-align:right;' +
      'padding:1px 5px 2px;text-shadow:0 0 3px #000,0 0 3px #000;white-space:nowrap;' +
      'overflow:hidden;text-overflow:ellipsis;pointer-events:none;width:max-content;' +
      'max-width:100%;margin:0 2px 4px auto;background:rgba(6,18,26,0.66);border-radius:6px';
    row.textContent = '';
    return row;
  }

  function update(carState) {
    seen = carState;
    if (!row) return;
    var now = performance.now();
    if (now - lastAt < EVERY) return;
    lastAt = now;
    var pos = current(carState);
    var t = pos ? text(pos) : '';
    if (t !== lastText) {
      lastText = t;
      row.textContent = t;
    }
  }

  /* the large map's label: his position, named so it never reads as the
   * selected point, which the planner's own readout already gives */
  function draw(ctx, view, pos) {
    if (!pos) return;
    var s = 'You ' + text(pos), x = view.width - 8;
    ctx.save();
    ctx.font = 'bold 11px system-ui';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#122638';
    ctx.fillStyle = '#e3f6ff';
    ctx.strokeText(s, x, 8);
    ctx.fillText(s, x, 8);
    ctx.restore();
  }

  /* the block the label paints, in the map's collision-box shape (centre
   * x/y, half w/h), so the map's own labels keep clear of it */
  function rect(ctx, view, pos) {
    if (!pos) return null;
    ctx.save();
    ctx.font = 'bold 11px system-ui';
    var wide = ctx.measureText('You ' + text(pos)).width;
    ctx.restore();
    return { x: view.width - 8 - wide / 2, y: 15.5, w: wide / 2 + 4, h: 10.5 };
  }

  return { mount: mount, update: update, state: state, here: here, draw: draw, rect: rect, text: text };
})();
