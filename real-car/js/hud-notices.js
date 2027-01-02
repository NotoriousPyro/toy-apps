/* Real Car — one compact edge area for routine prompts and warnings.
 *
 * RC.hudNotices = {
 *   flash(text, ms, element)  a short notice; repeats do not extend it
 *   update()                  choose the current prompt after gameplay updates
 *   show(boolean)             follow the HUD and its story cards
 * }
 *
 * Existing .shop-msg owners keep their elements, display state and actions.
 * The coordinator only adds position/standby classes and aria-hidden, so an
 * owner can show, hide or rewrite its prompt on the next frame as usual.
 * Interactive prompts are left alone. Danger and disconnects outrank routine
 * prompts; actionable prompts are ordered by their real distance when the
 * owning module exposes a target. Tutorials are shown once per page session.
 */
window.RC = window.RC || {};
RC.hudNotices = (function () {
  'use strict';

  /* the garage's own toast is not among them: it answers its panel */
  var SELECTOR = '.shop-msg, #car-fire-warning, #warhead-line, #fly-edge';
  var records = [], known = [], recent = {}, tutorials = {}, tutorialActive = {};
  var sequence = 0, visible = true;

  function clock() {
    return window.performance && typeof window.performance.now === 'function' ?
      window.performance.now() : Date.now();
  }
  function clean(text) { return String(text === null || text === undefined ? '' : text).replace(/\s+/g, ' ').trim(); }
  function norm(text) { return clean(text).toLowerCase(); }
  function plain(text) { return norm(text).replace(/[^a-z0-9]+/g, ' ').trim(); }
  function attr(el, name) { return el.getAttribute ? el.getAttribute(name) : null; }
  function setAttr(el, name, value) { if (el.setAttribute) el.setAttribute(name, value); }
  function removeAttr(el, name) { if (el.removeAttribute) el.removeAttribute(name); }
  function bodyClass(name) {
    return !!(document.body && document.body.classList && document.body.classList.contains(name));
  }
  function meta(el) {
    for (var i = 0; i < known.length; i++) if (known[i].el === el) return known[i];
    var m = { el: el, order: ++sequence, announceKey: '', lastText: '' };
    known.push(m);
    return m;
  }
  function recordFor(el, create) {
    for (var i = 0; i < records.length; i++) if (records[i].el === el) return records[i];
    if (!create) return null;
    var record = { el: el, parts: [] };
    records.push(record);
    return record;
  }
  function read(fn, arg, fallback) {
    if (typeof fn !== 'function') return fallback;
    try { return fn(arg); } catch (e) { return fallback; }
  }
  function playing() {
    return !RC.app || typeof RC.app.getState !== 'function' || RC.app.getState() === 'play';
  }
  function computed(el) {
    return window.getComputedStyle ? window.getComputedStyle(el) : el.style || {};
  }
  function ownerHidden(el) {
    if (!el || el.hidden || el.isConnected === false) return true;
    var inline = el.style || {};
    if (inline.display === 'none' || inline.visibility === 'hidden' || String(inline.opacity) === '0') return true;
    var c = computed(el);
    if (c.display === 'none' || String(c.opacity) === '0') return true;
    return c.visibility === 'hidden' && !(el.classList && el.classList.contains('hud-notice-standby'));
  }
  function interactive(el) {
    return !!(el.querySelector && el.querySelector('button, input, select, textarea, a'));
  }
  function panel(id) {
    var el = document.getElementById ? document.getElementById(id) : null;
    return !!el && !ownerHidden(el);
  }
  function fullMenu() {
    if (!visible || !playing() || bodyClass('map-open')) return true;
    if (panel('quest-card') || panel('intro-card') || panel('mission-card5')) return true;
    var overlays = document.querySelectorAll ? document.querySelectorAll('.overlay') : [];
    for (var i = 0; i < overlays.length; i++) if (!ownerHidden(overlays[i])) return true;
    return false;
  }
  function sidePanel() { return panel('dealership-choice') || panel('garage-panel') || panel('fence-shop'); }

  function tutorialKey(el, text) {
    var id = el.id || '', n = norm(text), match;
    if (id === 'launcher-line') {
      if (n.indexOf('rocket launcher') === 0) return 'launcher-approach';
      if (n.indexOf('launcher collected. get out') === 0) return 'launcher-exit';
      if (n.indexOf('launcher collected') === 0) return 'launcher-equip';
    }
    if (n === 'press esc to free the mouse') return 'mouse-free';
    if (n.indexOf('hold right mouse to aim from the car') === 0) return 'drive-by-aim';
    if (n.indexOf('hold aim to lean out') === 0) return 'drive-by-aim-touch';
    if (n === 'press h twice for the siren' || n === 'siren: more, then horn twice') return 'siren';
    if (n.indexOf('front door ·') === 0 || n.indexOf('front door -') === 0) return 'front-door';
    if (n === 'walk closer to a car') return 'walk-closer';
    if (n.indexOf('tank: ') === 0) return 'tank-controls';
    if (n.indexOf('key card:') === 0) return 'key-card';
    if (n.indexOf('riding along.') === 0 || n === 'wait until it has landed.') return 'passenger-landing';
    if (/^(press f|tap exit) to get out\.?$/.test(n)) return 'passenger-exit';
    match = n.match(/^([a-z]+) collected:/);
    return match ? 'weapon-' + match[1] : '';
  }

  function danger(text) {
    var n = norm(text);
    return /alarm!|alarm rings? in|the alarm|tank taking aim|get out of the red ring|get clear|on fire|catching fire|will explode|warhead armed|get far away|arm the warhead|live warhead|army is coming|police: get out|badly hurt|losing balance|winded|halt!|restricted area|host has left|host left|disconnected|disconnect|connection lost|lost connection|connection failed|leaving the flight area/.test(n);
  }

  function dealerHint() {
    return RC.dealership ? read(RC.dealership.hint, undefined, null) : null;
  }
  function fenceHint() {
    return RC.fenceShop ? read(RC.fenceShop.hint, undefined, null) : null;
  }
  function garageHint() {
    return RC.garage ? read(RC.garage.hint, undefined, null) : null;
  }
  function named(hint, text) { return !!hint && !!hint.name && norm(text).indexOf(norm(hint.name)) === 0; }

  function priorityFor(el, text, managed) {
    if (danger(text)) return 0;
    if (tutorialKey(el, text)) return 4;
    if (managed) return 2;
    var n = norm(text), id = el.id || '';
    if (id === 'warhead-line' && n === 'stolen warhead with you') return 3;
    if (id === 'warhead-line' && /take|pick up/.test(n)) return 1;
    if (id === 'car-fire-warning' || id === 'fly-edge' ||
        el.classList.contains('bag-msg')) return 2;
    if (el.classList.contains('dealership-msg')) {
      return named(dealerHint(), text) || named(fenceHint(), text) ? 1 : 2;
    }
    if (id === 'job-line') {
      var shown = RC.jobs ? read(RC.jobs.prompt, undefined, null) : null;
      return shown && n.indexOf(norm(shown.text)) >= 0 ? 1 : 2;
    }
    if (n.indexOf('garage') === 0 && garageHint()) return 1;
    return 1;
  }

  function playerPos() {
    var p = RC.player && RC.player.state;
    if (p && p.mode === 'foot' && p.pos) return p.pos;
    return RC.car && RC.car.state && RC.car.state.pos || p && p.pos || null;
  }
  function distanceTo(point) {
    var at = playerPos();
    if (!at || !point) return Infinity;
    if (Array.isArray(point)) {
      return typeof point[0] === 'number' && typeof point[2] === 'number' ?
        Math.hypot(at.x - point[0], at.z - point[2]) : Infinity;
    }
    var p = point.pos || point.position || point;
    return typeof p.x === 'number' && typeof p.z === 'number' ?
      Math.hypot(at.x - p.x, at.z - p.z) : Infinity;
  }
  function distanceFor(el, text, priority, managed) {
    if (managed) return Infinity;
    var id = el.id || '', n = norm(text), point = null;
    if (id === 'launcher-line' && RC.weapons) {
      point = read(RC.weapons.stand, 'launcher', null);
      return distanceTo(point);
    }
    if (id === 'job-line' && RC.jobs) {
      point = read(RC.jobs.target, undefined, null) || read(RC.jobs.pickup, undefined, null);
      return distanceTo(point);
    }
    if (id === 'warhead-line' && /take|pick up/.test(n) && RC.warhead && RC.warhead.cases) {
      var best = Infinity;
      RC.warhead.cases.forEach(function (c) { best = Math.min(best, distanceTo(c.at)); });
      return best;
    }
    if (el.classList.contains('dealership-msg')) {
      var d = dealerHint();
      if (named(d, text) && RC.dealership.stock) return distanceTo(RC.dealership.stock[d.index]);
      var f = fenceHint();
      if (named(f, text) && RC.data && RC.data.pois) return distanceTo(RC.data.pois.cashAndCarry);
    }
    if (n.indexOf('garage') === 0 && garageHint() && RC.data && RC.data.pois) {
      return distanceTo(RC.data.pois.garage);
    }
    return priority === 1 ? 0 : Infinity;
  }

  function buttonDuplicate(el, text, priority) {
    if (priority === 0 || !bodyClass('touch-ui') || bodyClass('keys-play')) return false;
    var candidate = plain(text);
    var ids = ['player-enter-exit', 'btn-buy', 'btn-reload'];
    for (var i = 0; i < ids.length; i++) {
      var button = document.getElementById ? document.getElementById(ids[i]) : null;
      if (!button || ownerHidden(button)) continue;
      var label = plain(button.textContent);
      if (label && (candidate === label || candidate === label + ' tap ' + label)) return true;
    }
    return false;
  }

  function restore(el, interactiveToo) {
    el.classList.remove('hud-notice-standby', 'hud-notice-danger', 'hud-notice-aside');
    if (interactiveToo) el.classList.remove('hud-notice');
    removeAttr(el, 'aria-hidden');
    meta(el).announceKey = '';
  }
  function candidate(el, text, priority, managed, parts) {
    var tutorial = tutorialKey(el, text);
    return { el: el, text: text, norm: norm(text), priority: priority, managed: !!managed,
      tutorial: tutorial, distance: distanceFor(el, text, priority, managed),
      order: managed && parts ? Math.max.apply(null, parts.map(function (p) { return p.seq; })) : meta(el).order,
      parts: parts || [], announceKey: tutorial || norm(text).replace(/\d+/g, '#'),
      suppressed: false };
  }
  function compare(a, b) {
    if (a.priority !== b.priority) return a.priority - b.priority;
    if (a.priority === 0 || a.priority === 1 || a.priority === 4) {
      if (a.distance !== b.distance) return a.distance - b.distance;
    }
    return b.order - a.order;
  }
  function selectA11y(c) {
    var el = c.el, m = meta(el);
    removeAttr(el, 'aria-hidden');
    if (!attr(el, 'role')) setAttr(el, 'role', c.priority === 0 ? 'alert' : 'status');
    if (m.announceKey !== c.announceKey) {
      m.announceKey = c.announceKey;
      setAttr(el, 'aria-live', c.priority === 0 ? 'assertive' : 'polite');
    } else if (m.lastText !== c.text) {
      /* A countdown or distance is one announcement, not a new alert per frame. */
      setAttr(el, 'aria-live', 'off');
    }
    m.lastText = c.text;
  }
  function hideA11y(c) {
    setAttr(c.el, 'aria-hidden', 'true');
    meta(c.el).announceKey = '';
  }

  function flash(text, ms, el) {
    text = clean(text);
    if (!text) return;
    if (!el) {
      el = document.createElement('div');
      el.className = 'shop-msg';
      el.style.display = 'none';
      document.body.appendChild(el);
    }
    var time = clock(), n = norm(text), record = recordFor(el, true);
    var priority = danger(text) ? 0 : tutorialKey(el, text) ? 4 : 2;
    var tutorial = tutorialKey(el, text);
    if (tutorial && tutorials[tutorial]) return;
    var active = record.parts.some(function (p) { return p.norm === n && p.until > time; });
    if (active) return;
    var last = recent[n], wait = priority === 0 ? 1500 : 4000;
    if (last !== undefined && time - last < wait) return;
    record.parts.push({ text: text, norm: n, priority: priority, tutorial: tutorial,
      until: time + (typeof ms === 'number' && ms > 0 ? ms : 1600), seq: ++sequence });
  }

  /* what an owner flashed no longer holds: take it down now */
  function drop(el) {
    records.forEach(function (record) { if (record.el === el) record.parts = []; });
    if (el) el.style.display = 'none';
  }

  function update() {
    var time = clock(), play = visible && playing(), full = fullMenu(), side = sidePanel();
    var candidates = [];
    records.forEach(function (record) {
      var el = record.el;
      record.parts = record.parts.filter(function (part) {
        return part.until > time || part.priority === 0 && !play;
      });
      if (!record.parts.length) {
        el.style.display = 'none';
        restore(el, false);
        return;
      }
      var byText = {};
      record.parts.forEach(function (part) {
        var old = byText[part.norm];
        if (!old || part.priority < old.priority || part.priority === old.priority && part.seq > old.seq) {
          byText[part.norm] = part;
        }
      });
      var parts = Object.keys(byText).map(function (key) { return byText[key]; });
      parts.sort(function (a, b) { return a.priority - b.priority || b.seq - a.seq; });
      parts = parts.slice(0, 2).sort(function (a, b) { return a.seq - b.seq; });
      var text = parts.map(function (part) { return part.text; }).join('\n');
      if (el.textContent !== text) el.textContent = text;
      el.style.display = '';
      el.classList.toggle('notice', parts.length > 1);
      if (!interactive(el)) {
        var priority = Math.min.apply(null, parts.map(function (part) { return part.priority; }));
        candidates.push(candidate(el, text, priority, true, parts));
      } else restore(el, true);
    });

    var nodes = document.querySelectorAll ? document.querySelectorAll(SELECTOR) : [];
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (recordFor(el, false)) continue;
      if (interactive(el)) { restore(el, true); continue; }
      if (ownerHidden(el)) { restore(el, false); continue; }
      var text = clean(el.textContent);
      if (!text) { restore(el, false); continue; }
      candidates.push(candidate(el, text, priorityFor(el, text, false), false, null));
    }

    var continuingTutorials = {};
    candidates.forEach(function (c) {
      if (c.managed || !c.tutorial) return;
      var active = tutorialActive[c.tutorial];
      if (active && active.el === c.el && active.norm === c.norm) {
        continuingTutorials[c.tutorial] = active;
      }
    });
    tutorialActive = continuingTutorials;

    candidates.forEach(function (c) {
      var active = c.tutorial && tutorialActive[c.tutorial];
      var continuing = active && active.el === c.el && active.norm === c.norm;
      c.el.classList.add('hud-notice');
      c.el.classList.toggle('hud-notice-danger', c.priority === 0);
      c.el.classList.toggle('hud-notice-aside', panel('dealership-choice') || panel('fence-shop'));
      c.suppressed = !!(c.tutorial && !c.managed && tutorials[c.tutorial] && !continuing) ||
        buttonDuplicate(c.el, c.text, c.priority) || full ||
        /* the shop's own line belongs with its list: price, key, refusals */
        side && c.priority !== 0 && !c.el.classList.contains('dealership-msg') ||
        c.el.id === 'warhead-line' && c.norm === 'stolen warhead with you';
    });
    var unique = {};
    candidates.forEach(function (c) {
      if (c.suppressed) return;
      var old = unique[c.norm];
      if (!old || compare(c, old) < 0) unique[c.norm] = c;
    });
    var available = candidates.filter(function (c) { return !c.suppressed && unique[c.norm] === c; });
    available.sort(compare);
    var selected = available[0] || null;
    candidates.forEach(function (c) {
      var on = c === selected;
      c.el.classList.toggle('hud-notice-standby', !on);
      if (on) selectA11y(c); else hideA11y(c);
    });
    if (selected) {
      if (selected.tutorial) {
        tutorials[selected.tutorial] = true;
        if (!selected.managed) {
          tutorialActive[selected.tutorial] = { el: selected.el, norm: selected.norm };
        }
      }
      if (selected.managed) selected.parts.forEach(function (part) { recent[part.norm] = time; });
    }
  }

  function show(v) {
    visible = !!v;
    update();
  }

  return { flash: flash, drop: drop, update: update, show: show };
})();
