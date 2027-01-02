/* Real Car — a LAN game without any server: the host connects to up to
 * three friends over WebRTC data channels; the two sides swap an invite
 * code and a reply code by copy and paste. A star: guests talk to the host.
 *
 * RC.lan = {
 *   invite()         host: Promise of an invite code for one more friend
 *   accept(reply)    host: Promise; takes that friend's reply code
 *   join(invite)     guest: Promise of the reply code to give the host
 *   enter(url)       guest of a city that the host program itself runs
 *                    (lan-host/dedicated/): no player is the host there
 *   dedicated        true while in such a city
 *   capacity         players it holds: 4, or what the city says
 *   owner            true while the city's operator lets him do what a host may
 *   leave()          end it, back to playing alone
 *   define(type, { valid(data) -> clean data or null, relay: bool })
 *   send(type, data, to) reliable and in order, to everybody (guest: to the
 *                    host) or only to the player `to`
 *   on(type, fn)     fn(data, fromId); only data that passed valid()
 *   motion(data)     unreliable numbered input to host or snapshot to guests
 *   role             null, 'host' or 'guest'
 *   id               1 for the host, 2 onwards for guests (the host gives it)
 *   seed             number the host drew, the same for everybody
 *   peers            ids of the others now in the game
 * }
 * Events besides defined types: 'welcome' (guest is in), 'join' (id),
 * 'leave' (id), 'end' (reason, guest only), 'owner', 'motion' (data, id).
 *
 * Whatever comes in is untrusted: text only, short, known types, checked
 * fields, a limit per second. A guest never says who it is; the host knows
 * that from the connection. */
window.RC = window.RC || {};
RC.lan = (function () {
  'use strict';

  var MAX = 4;                 /* players, the host among them */
  var LIMIT = 600;             /* characters in one message, unless its type asks for more */
  var PER_SECOND = 200;        /* messages taken from one connection */
  var GATHER = 4000;           /* ms at most for the addresses */

  var role = null, id = 0, seed = 0, seq = 0;
  var links = [];              /* { pc, ev, mv, id, open, seen, count, since } */
  var pending = null;          /* the invite still waiting for its reply */
  var types = {}, listeners = {};
  var served = false;          /* guest of a dedicated city: seat 1 is nobody */
  var capacity = MAX;          /* its own number, once it has said */
  var owner = false;
  /* A city is the server of this very page: it may say more, and more often,
     than a friend, as a whole crowd is in one message. */
  var CITY_LIMIT = 16384, CITY_PER_SECOND = 2000, CITY_MOST = 64;
  /* this page, to a city: joining again takes its own place back */
  var ticket = '';
  var mates = {};              /* guest: the other guests, by id: which joining of that id */
  var joinings = 0;            /* host: counts them, so a late packet of one who left is known */

  function on(type, fn) { (listeners[type] = listeners[type] || []).push(fn); }
  function emit(type, a, b) { (listeners[type] || []).forEach(function (fn) { fn(a, b); }); }
  function define(type, spec) { types[type] = spec; }

  function number(v, limit) { return typeof v === 'number' && isFinite(v) && Math.abs(v) <= limit; }

  /* Bind snapshot seats to the reliable roster even when the unordered
     channel delivers an old frame after a guest has been replaced. */
  function generation(seat) {
    if (seat === 1) return 0;
    if (role !== 'host') return mates[seat];
    var l = links.find(function (link) { return link.id === seat && link.open; });
    return l && l.g;
  }

  /* ---- connections ---- */

  function connection(link) {
    var pc = link.pc = new RTCPeerConnection({ iceServers: [] });
    pc.onconnectionstatechange = function () {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') drop(link);
      if (pc.connectionState === 'disconnected') {
        setTimeout(function () { if (pc.connectionState !== 'connected') drop(link); }, 5000);
      }
    };
    function channel(label, number_, options) {
      options.negotiated = true;
      options.id = number_;
      var c = pc.createDataChannel(label, options);
      c.onmessage = function (e) { receive(link, label, e.data); };
      c.onclose = function () { drop(link); };
      c.onopen = function () {
        if (link.ev.readyState === 'open' && link.mv.readyState === 'open') opened(link);
      };
      return c;
    }
    link.ev = channel('ev', 0, {});
    link.mv = channel('mv', 1, { ordered: false, maxRetransmits: 0 });
    return pc;
  }

  function opened(link) {
    if (link.open || links.indexOf(link) < 0) return;
    link.open = true;
    if (role === 'host') clearTimeout(link.timer);
    if (role !== 'host') return;
    if (pending === link) pending = null;
    link.g = ++joinings;
    post(link.ev, { t: 'welcome', id: link.id, seed: seed, g: link.g });
    links.forEach(function (o) {
      if (o === link || !o.open) return;
      post(o.ev, { t: 'join', id: link.id, g: link.g });
      post(link.ev, { t: 'join', id: o.id, g: o.g });
    });
    emit('join', link.id);
  }

  function drop(link, reason) {
    var at = links.indexOf(link);
    if (at < 0) return;
    clearTimeout(link.timer);
    links.splice(at, 1);
    if (pending === link) pending = null;
    link.pc.close();
    if (role === 'host') {
      if (!link.open) return emit('inviteFailed', reason || ISOLATED);
      links.forEach(function (o) { if (o.open) post(o.ev, { t: 'leave', id: link.id }); });
      emit('leave', link.id);
    } else if (role === 'guest') {
      end(reason || (id ? 'Lost the connection to the host' : ISOLATED));
    }
  }

  function end(reason) {
    var was = role;
    role = null;
    served = false;
    owner = false;
    capacity = MAX;
    id = 0;
    var old = links;
    links = [];
    mates = {};
    pending = null;
    old.forEach(function (l) { clearTimeout(l.timer); l.pc.close(); });
    if (was) emit('end', reason);
  }

  function leave() {
    links.forEach(function (l) { if (l.open) post(l.ev, { t: 'bye' }); });
    var old = links.slice();
    /* closing at once could lose the goodbye */
    setTimeout(function () { old.forEach(function (l) { l.pc.close(); }); }, 200);
    old.forEach(function (l) { clearTimeout(l.timer); });
    links = [];
    end('You left the game');
  }

  /* ---- messages ---- */

  function post(channel, message) {
    if (channel.readyState !== 'open' || channel.bufferedAmount > 65536) return;
    channel.send(JSON.stringify(message));
  }

  function others(except) {
    return links.filter(function (l) { return l.open && l !== except; });
  }

  function send(type, data, to) {
    others().forEach(function (l) { if (!to || l.id === to) post(l.ev, { t: type, d: data }); });
  }

  function motion(data) {
    if (!role) return;
    seq++;
    others().forEach(function (l) { if (l.mv.bufferedAmount < 2048) post(l.mv, { t: 'm', n: seq, d: data }); });
  }

  function receive(link, label, text) {
    if (typeof text !== 'string' || text.length > CITY_LIMIT || links.indexOf(link) < 0) return;
    var now = performance.now();
    if (now - link.since > 1000) { link.since = now; link.count = 0; }
    if (++link.count > (served ? CITY_PER_SECOND : PER_SECOND)) return;
    var m;
    try { m = JSON.parse(text); } catch (e) { return; }
    if (!m || typeof m !== 'object') return;
    var spec = Object.prototype.hasOwnProperty.call(types, m.t) && types[m.t];
    if (!served && text.length > (spec && spec.long || LIMIT)) return;
    var host = role === 'host';
    /* who sent it: the host knows its connection, a guest trusts the host */
    var from = host ? link.id : m.id;
    if (served && m.t === 'welcome' && !id && Number.isInteger(m.capacity) &&
        m.capacity >= 1 && m.capacity <= CITY_MOST) capacity = m.capacity;
    /* seat 1 is the host's or the city's, the players of a city follow it */
    var top = served ? capacity + 1 : MAX;
    var known = Number.isInteger(from) && from >= 1 && from <= top;

    if (label === 'mv') {
      /* Only the host publishes positions. Never relay a guest's input. */
      if (!id || m.t !== 'm' || !Number.isSafeInteger(m.n) || m.n <= (link.lastMotion || 0)) return;
      var d = RC.lanMotion.clean(m.d, host, top);
      if (!d) return;
      link.lastMotion = m.n;
      emit('motion', d, host ? link.id : 1);
      return;
    }
    if (m.t === 'bye') return drop(link, host ? undefined : LEFT);
    if (served && m.t === 'denied') return drop(link, String(m.why).slice(0, 60));
    if (served && m.t === 'kicked') return drop(link, 'The server owner disconnected you');
    if (served && m.t === 'stopped') return drop(link, 'The server was stopped');
    if (served && m.t === 'owner') {
      owner = m.d === true;
      return emit('owner');
    }
    if (served && m.t === 'full') return drop(link, 'The city is full' +
      (Number.isInteger(m.capacity) ? ': ' + m.capacity + ' of ' + m.capacity + ' players' : ''));
    if (!host && m.t === 'welcome' && !id && known && m.id > 1 && number(m.seed, 4294967296)) {
      clearTimeout(link.timer);
      id = m.id;
      seed = m.seed;
      mates[id] = m.g;
      return emit('welcome');
    }
    if (!host && (m.t === 'join' || m.t === 'leave') && known && m.id > 1 && m.id !== id) {
      if (m.t === 'join') mates[m.id] = m.g; else delete mates[m.id];
      return emit(m.t, m.id);
    }
    if (!spec) return;
    var clean = spec.valid(m.d), who = host ? link.id : (known ? m.id : 1);
    if (clean === null || clean === undefined) return;
    if (host && spec.relay) others(link).forEach(function (o) { post(o.ev, { t: m.t, id: who, d: clean }); });
    emit(m.t, clean, who);
  }

  /* ---- the codes ---- */

  /* Each seat has its own exchange. A late answer must never be
     applied to another peer's connection, even when a seat is reused. */
  var EXPIRED = 'Invite expired. Ask the host for a new invite.';
  var LEFT = 'The host has left the game';
  var ISOLATED = 'Could not connect. Use the same Wi-Fi without guest isolation, then try a new invite.';

  function deadline(link, ms, reason) {
    clearTimeout(link.timer);
    link.timer = setTimeout(function () { drop(link, reason); }, ms);
  }

  function encode(pc, ticket) {
    return btoa(JSON.stringify({ game: 'real-car', ticket: ticket, type: pc.localDescription.type, sdp: pc.localDescription.sdp }));
  }

  function decode(code, type) {
    var o = null;
    try {
      code = String(code).replace(/\s+/g, '');
      if (code.length <= 131072) o = JSON.parse(atob(code));
    } catch (e) { /* not a code */ }
    if (!o || o.game !== 'real-car' || o.type !== type || typeof o.sdp !== 'string') {
      throw new Error(type === 'offer' ? 'That is not an invite code' : 'That is not a reply code');
    }
    if (!o.ticket || typeof o.ticket.id !== 'string' || o.ticket.id.length > 64 ||
        !number(o.ticket.until, 1e14) || o.ticket.until <= Date.now()) throw new Error(EXPIRED);
    return o;
  }

  /* all addresses in the code, so that one paste each way is enough */
  function gathered(pc) {
    return new Promise(function (done, failed) {
      if (pc.iceGatheringState === 'complete') return done();
      /* half a code would look fine and then not connect */
      var timer = setTimeout(function () {
        failed(new Error('Making the code took too long. Please try again.'));
      }, GATHER);
      pc.addEventListener('icegatheringstatechange', function () {
        if (pc.iceGatheringState !== 'complete') return;
        clearTimeout(timer);
        done();
      });
    });
  }

  function supported() {
    if (typeof RTCPeerConnection !== 'function') throw new Error('This browser cannot connect to friends');
  }

  function freeId() {
    for (var i = 2; i <= MAX; i++) {
      if (!links.some(function (l) { return l.id === i; })) return i;
    }
    return 0;
  }

  function invite() {
    return new Promise(function (done) { done(supported()); }).then(function () {
      if (role === 'guest') throw new Error('Only the host can invite');
      if (pending) drop(pending, 'replaced');
      var free = freeId();
      if (!free) throw new Error('The game is full: four players');
      if (!role) {
        role = 'host';
        id = 1;
        seed = Math.floor(Math.random() * 4294967296);
      }
      var link = pending = { id: free, open: false, since: 0, count: 0 };
      links.push(link);
      var pc = connection(link);
      link.ticket = { id: crypto.getRandomValues(new Uint32Array(4)).join('-'), until: Date.now() + 300000 };
      deadline(link, 300000, 'Invite expired. Make a new invite.');
      return pc.createOffer().then(function (o) { return pc.setLocalDescription(o); })
        .then(function () { return gathered(pc); }).then(function () { return encode(pc, link.ticket); })
        .catch(function (e) { drop(link); throw e; });
    });
  }

  function accept(reply) {
    return new Promise(function (done) { done(decode(reply, 'answer')); }).then(function (answer) {
      if (role !== 'host' || !pending || pending.pc.signalingState !== 'have-local-offer') {
        throw new Error('Make an invite code first');
      }
      if (answer.ticket.id !== pending.ticket.id) {
        throw new Error('That reply belongs to a different invite. Scan or paste the current reply.');
      }
      var link = pending;
      return link.pc.setRemoteDescription(answer).then(function () {
        if (pending === link) deadline(link, 20000, ISOLATED);
      });
    });
  }

  function join(code) {
    return new Promise(function (done) { supported(); done(decode(code, 'offer')); }).then(function (offer) {
      if (role) leave();
      role = 'guest';
      var link = { id: 1, open: false, since: 0, count: 0 };
      links.push(link);
      var pc = connection(link);
      deadline(link, Math.min(300000, offer.ticket.until - Date.now()) + 20000, ISOLATED);
      link.ticket = offer.ticket;
      return pc.setRemoteDescription(offer).then(function () { return pc.createAnswer(); })
        .then(function (a) { return pc.setLocalDescription(a); })
        .then(function () { return gathered(pc); }).then(function () { return encode(pc, offer.ticket); })
        .catch(function (e) { drop(link); throw e; });
    });
  }

  /* One socket carries both channels; the server marks positions with 'm'. */
  function enter(url, password) {
    socketSupported();
    if (role) leave();
    role = 'guest';
    served = true;
    var link = { id: 1, open: false, since: 0, count: 0 };
    links.push(link);
    var socket = new WebSocket(url);
    var channel = {
      get readyState() { return socket.readyState === 1 ? 'open' : 'closed'; },
      get bufferedAmount() { return socket.bufferedAmount; },
      send: function (text) { socket.send(text); }
    };
    link.ev = link.mv = channel;
    link.pc = { close: function () { socket.close(); } };
    socket.onopen = function () {
      if (links.indexOf(link) < 0) return;
      link.open = true;
      ticket = ticket || Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
      post(link.ev, { t: 'hello', k: ticket, p: password || undefined });
    };
    socket.onmessage = function (e) {
      receive(link, typeof e.data === 'string' && e.data.indexOf('{"t":"m"') === 0 ? 'mv' : 'ev', e.data);
    };
    socket.onclose = function () { drop(link, id ? 'The city server has stopped or cannot be reached' : GONE); };
    deadline(link, 10000, GONE);
  }

  var GONE = 'The city server does not answer. Is its window still open?';

  function socketSupported() {
    if (typeof WebSocket !== 'function') throw new Error('This browser cannot connect to the city');
  }

  return {
    enter: enter,
    invite: invite, accept: accept, join: join, leave: leave, define: define, send: send, on: on,
    motion: motion, generation: generation,
    get expires() {
      var link = role === 'host' ? pending : links[0];
      return link && link.ticket ? link.ticket.until : 0;
    },
    get role() { return role; },
    get dedicated() { return served; },
    get capacity() { return capacity; },
    get owner() { return owner; },
    get id() { return id; },
    get seed() { return seed; },
    get peers() {
      if (role === 'host') return others().map(function (l) { return l.id; });
      if (role !== 'guest' || !id) return [];
      var rest = Object.keys(mates).map(Number).filter(function (seat) { return seat !== id; });
      return served ? rest : [1].concat(rest);
    }
  };
})();
