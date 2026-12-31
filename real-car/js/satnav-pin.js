/* Real Car — satnav pin: a destination he picks himself on the map.
 *
 * var pin = RC.satnavPin.mount(host, { onChange, onStart });
 *   host        an element the pin's card is added to: what he picked, and the
 *               buttons Start and Remove. The card is as wide as the host and
 *               hidden while there is no pin
 *   onChange(pin)      the pin was dropped, moved, planned again or removed:
 *               draw the map again
 *   onStart(target)    he pressed Start. target is { x, z, name, approach? },
 *               for RC.satnav.start: hand it on whole. Without onStart the pin starts it itself.
 *               The pin stays: call clear() to take it away
 *
 * pin.tap(world)       a tap on the map, in world metres { x, z }: drops the pin
 *               there, or moves it. Fits the map's onTap(world, screen)
 * pin.draw(ctx, map)   draws it, after the roads and the route. map.project
 *               ({ x, z }) gives { x, y } on ctx
 * pin.refresh()        plans again from where he is now
 * pin.clear()          no pin
 * pin.destroy()        the card goes too
 * pin.status    'none' | 'ready' | 'unreachable'
 * pin.target    { x, z, name, approach? } or null. approach is the road beside a
 *               pin that has a fence or a house in between
 * pin.route     what RC.satnav.route answered, for the preview line, or null
 *               while there is no pin or no way to it
 * pin.arrival   { x, z } where he leaves the road for the pin, or null
 *
 * It only plans. Guidance that is running goes on until Start. */
window.RC = window.RC || {};
RC.satnavPin = (function () {
  'use strict';

  var ON_ROAD = 8;            /* m: this near to the route's end is at the road */
  var BESIDE = 60;            /* m: behind a fence, but the road is this near */
  var WHY = {
    outside: 'This is outside the map.',
    'no-access': 'You can’t get here from the road.',
    'no-road': 'No road leads here.'
  };
  var CSS =
    '.satnav-pin{box-sizing:border-box;width:100%;padding:10px 12px;border-radius:10px;' +
      'background:#0e1b28;color:#fff;font:14px/1.35 sans-serif;pointer-events:auto;touch-action:manipulation}' +
    '.satnav-pin[hidden]{display:none}' +
    '.satnav-pin-title{font-size:16px;font-weight:700}' +
    '.satnav-pin-text{color:#c7d6e2;margin-top:2px}' +
    '.satnav-pin.is-unreachable .satnav-pin-title{color:#ffa79c}' +
    '.satnav-pin-buttons{display:flex;gap:8px;margin-top:8px}' +
    '.satnav-pin button{flex:1;min-height:44px;border:1px solid #ffffff40;border-radius:8px;' +
      'background:#22384b;color:#fff;font:700 15px sans-serif;cursor:pointer}' +
    '.satnav-pin button.satnav-pin-start{flex:2;background:#0b63d6}' +
    '.satnav-pin button[hidden]{display:none}';

  function style() {
    if (document.getElementById('satnav-pin-style')) return;
    var el = document.createElement('style');
    el.id = 'satnav-pin-style';
    el.textContent = CSS;
    document.head.appendChild(el);
  }

  function add(parent, tag, cls, text) {
    var el = document.createElement(tag);
    el.className = cls;
    if (text) el.textContent = text;
    parent.appendChild(el);
    return el;
  }

  function metres(m) {
    if (m >= 995) return (m / 1000).toFixed(1) + ' km';
    return (m < 100 ? Math.round(m) : Math.round(m / 10) * 10) + ' m';
  }

  /* Where he is; on foot he has no direction the route must keep to. */
  function here() {
    var p = RC.player && RC.player.state, car = RC.car && RC.car.state;
    if (p && p.mode === 'foot' && p.pos) return { x: p.pos.x, z: p.pos.z };
    return car && car.pos ? { x: car.pos.x, z: car.pos.z, heading: car.heading } : null;
  }

  function drawPin(ctx, at, reachable) {
    ctx.save();
    ctx.translate(at.x, at.y);
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.beginPath();
    ctx.ellipse(0, 0, 7, 3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, -24, 13, Math.PI * 0.85, Math.PI * 0.15);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.fillStyle = reachable ? '#e8452c' : '#56616c';
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'round';
    ctx.fill();
    ctx.stroke();
    if (reachable) {
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(0, -24, 5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-5, -29); ctx.lineTo(5, -19);
      ctx.moveTo(5, -29); ctx.lineTo(-5, -19);
      ctx.stroke();
    }
    ctx.restore();
  }

  /* The way on from the road, and the spot where he stops. */
  function drawArrival(ctx, at, pin) {
    ctx.save();
    if (Math.hypot(at.x - pin.x, at.y - pin.y) > 14) {
      [['#06121a', 5], ['#fff', 2.5]].forEach(function (s) {
        ctx.strokeStyle = s[0];
        ctx.lineWidth = s[1];
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.moveTo(at.x, at.y);
        ctx.lineTo(pin.x, pin.y);
        ctx.stroke();
      });
      ctx.setLineDash([]);
    }
    [['#06121a', 9], ['#fff', 7.5], ['#0b63d6', 4.5]].forEach(function (c) {
      ctx.fillStyle = c[0];
      ctx.beginPath();
      ctx.arc(at.x, at.y, c[1], 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();
  }

  function mount(host, options) {
    var opts = options || {};
    style();
    var card = add(host, 'div', 'satnav-pin');
    card.hidden = true;
    card.setAttribute('role', 'status');
    var title = add(card, 'div', 'satnav-pin-title');
    var text = add(card, 'div', 'satnav-pin-text');
    var buttons = add(card, 'div', 'satnav-pin-buttons');
    var start = add(buttons, 'button', 'satnav-pin-start', 'Start');
    var remove = add(buttons, 'button', 'satnav-pin-remove', 'Remove pin');
    start.type = remove.type = 'button';

    var pin = { status: 'none', target: null, route: null, arrival: null };

    function show() {
      card.hidden = !pin.target;
      card.classList.toggle('is-unreachable', pin.status === 'unreachable');
      start.hidden = pin.status !== 'ready';
      if (opts.onChange) opts.onChange(pin);
    }

    function place(x, z) {
      var from = here(), target = { x: x, z: z, name: 'Dropped pin' };
      var route = from ? RC.satnav.route(from, target) : { ok: false, reason: 'no-road' };
      var beside = !route.ok && route.reason === 'no-access' && RC.world.nearestRoad(target);
      if (beside && beside.dist <= BESIDE) {
        target.approach = { x: beside.point.x, z: beside.point.z };
        route = RC.satnav.route(from, target);
      }
      pin.target = target;
      pin.route = route.ok ? route : null;
      pin.status = route.ok ? 'ready' : 'unreachable';
      pin.arrival = null;
      if (route.ok) {
        var end = route.points[route.points.length - 1];
        var road = route.manoeuvres[route.manoeuvres.length - 1].road;
        pin.arrival = { x: end.x, z: end.z };
        if (road) target.name = 'Pin near ' + road;
        title.textContent = target.name;
        text.textContent = metres(route.length + route.join) + ' to drive' +
          (route.gap > ON_ROAD ? ', then ' + metres(route.gap) + ' from the road' : '') +
          (target.approach ? ', with something in the way' : '');
      } else {
        title.textContent = 'Can’t drive here';
        text.textContent = (WHY[route.reason] || WHY['no-road']) + ' Tap another place.';
      }
      show();
      return pin;
    }

    pin.tap = function (world) { return place(world.x, world.z); };
    pin.refresh = function () { return pin.target ? place(pin.target.x, pin.target.z) : pin; };
    pin.clear = function () {
      if (!pin.target) return;
      pin.status = 'none';
      pin.target = pin.route = pin.arrival = null;
      show();
    };
    pin.draw = function (ctx, map) {
      if (!pin.target) return;
      var at = map.project(pin.target);
      if (pin.arrival) drawArrival(ctx, map.project(pin.arrival), at);
      drawPin(ctx, at, pin.status === 'ready');
    };
    pin.destroy = function () {
      pin.status = 'none';
      pin.target = pin.route = pin.arrival = null;
      card.remove();
    };

    start.onclick = function () {
      start.blur();               /* the next key press drives again */
      /* he may have driven on since he dropped it */
      if (pin.refresh().status !== 'ready') return;
      if (opts.onStart) opts.onStart(pin.target);
      else RC.satnav.start(pin.target);
    };
    remove.onclick = function () {
      remove.blur();
      pin.clear();
    };
    return pin;
  }

  return { mount: mount };
})();
