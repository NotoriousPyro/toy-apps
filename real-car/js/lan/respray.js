/* Real Car — resprays in a LAN game. The host alone has the police, so it
 * watches every guest's car go into the garage (js/garage-sighting.js) and
 * says what a new colour does about his stars. A guest only asks: he cannot
 * clear them himself. The paint travels with his car (lan/vehicles.js), and
 * a colour he only tries on does not.
 *
 * RC.lanRespray = {
 *   init()
 *   follow(step)   host: step(seat, who) for every guest, each frame
 *   visit()        guest: his visit, as the host last told it, or null
 *   ask(colour)    guest: he has paid for this colour
 * } */
window.RC = window.RC || {};
RC.lanRespray = (function () {
  'use strict';

  var FACTORY = 28;        /* paint codes, as garage-paint.js writes them */
  var told = {};           /* host: by seat, what he last heard of his visit */
  var heard = 0;           /* guest: 0 none, 1 unseen, 2 seen, 3 used up */

  function host() { return !!RC.lan && RC.lan.role === 'host'; }

  function status(visit) {
    return !visit ? 0 : visit.witnessed ? 2 : visit.used ? 3 : 1;
  }

  function who(seat) {
    var car = RC.lanVehicles.driven(seat);
    if (car) return car;
    var walker = RC.lanMotion.player(seat);
    return { foot: walker && { x: walker.x, y: walker.y, z: walker.z } };
  }

  function tell(seat) {
    var now = status(RC.garageSighting.visit(seat));
    if (now === (told[seat] || 0)) return;
    told[seat] = now;
    RC.lan.send('garage', now, seat);
  }

  function follow(step) {
    if (!host()) return;
    RC.lan.peers.forEach(function (seat) {
      step(seat, who(seat));
      tell(seat);
    });
  }

  /* host: a guest says he bought swatch number `paint` */
  function decide(paint, seat) {
    var car = RC.lanVehicles.driven(seat), visit = RC.garageSighting.visit(seat);
    if (!car || !visit || visit.car !== car.car) return;
    /* the colour it has already is none: a factory sedan is the first, red */
    var old = Math.floor(car.colour / FACTORY) - 1;
    if (paint === (car.own && old < 0 ? 0 : old)) return;
    var cleared = RC.garageSighting.grant(seat);
    RC.lan.send('resprayed', [cleared ? 1 : 0, RC.police.wantedOf(seat) ? 1 : 0], seat);
    tell(seat);
  }

  function visit() {
    var ps = RC.player.state;
    if (!heard || ps.mode !== 'driving') return null;
    return { car: ps.car && ps.car.mesh || RC.car.mesh, witnessed: heard === 2, used: heard === 3 };
  }

  function ask(colour) {
    var paint = RC.garagePaint.SWATCHES.findIndex(function (s) { return s.colour === colour; });
    /* a dedicated city has no police */
    if (paint >= 0 && !RC.lan.dedicated) RC.lan.send('respray', paint);
  }

  function clear() { told = {}; heard = 0; }

  function init() {
    var net = RC.lan;
    function small(most) {
      return function (d) { return Number.isInteger(d) && d >= 0 && d <= most ? d : null; };
    }
    net.define('respray', { valid: small(15) });
    net.define('garage', { valid: small(3) });
    net.define('resprayed', { valid: function (d) {
      return Array.isArray(d) && d.length === 2 && d.every(function (v) { return v === 0 || v === 1; }) ? d : null;
    } });
    net.on('respray', function (paint, from) { if (host()) decide(paint, from); });
    net.on('garage', function (now, from) {
      if (host() || from !== 1) return;
      heard = now;
      if (RC.garagePaint) RC.garagePaint.refresh();
    });
    net.on('resprayed', function (d, from) {
      if (host() || from !== 1 || !d[0] && !d[1]) return;
      var text = d[0] ? 'Resprayed - the police lost you' : 'Resprayed - the police still want you';
      /* the garage's panel covers the middle of the screen */
      if (RC.garage && RC.garage.say) RC.garage.say(text);
      RC.hud.flash(text);
    });
    net.on('welcome', clear);
    net.on('end', clear);
    net.on('leave', function (id) { delete told[id]; });
  }

  return { init: init, follow: follow, visit: visit, ask: ask };
})();
