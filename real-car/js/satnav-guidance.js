/* Real Car — satnav guidance strip: the next turn, how far it is, and what
 * is left of the trip, under the mission text while he drives.
 *
 * RC.satnavGuidance = {
 *   update()     every frame after RC.satnav.update. Reads the state of the
 *                route that RC.missionGuide.guided() names
 *                and shows itself while there is something to say; on arrival
 *                and when no road leads there it says so and goes by itself
 *   dismiss()    hides an arrival or a 'no road' message at once
 *   onCancel     null, or a function called after its button ended the
 *                guidance (it has called RC.missionGuide.stop() by then)
 *   bottom()     the lower edge in CSS px, 0 while hidden, for what is placed
 *                below it
 * }
 *
 * Its element is #satnav-strip in the hud, so it hides with the hud. */
window.RC = window.RC || {};
RC.satnavGuidance = (function () {
  'use strict';

  var MESSAGE = 8000;       /* ms an arrival stays */
  var CHANGED = 4000;       /* ms it tells that the route is a new one */
  var EVERY = 100;          /* ms between two looks at the numbers */
  var LOW = 64;             /* px, a strip of two lines and its gaps */
  var TALL = 66;            /* px, a strip of three lines and a gap */
  /* short enough for a 360 px phone */
  var ACTIONS = {
    left: 'Turn left', right: 'Turn right', straight: 'Straight on',
    'slight-left': 'Bear left', 'slight-right': 'Bear right',
    'ramp-left': 'Ramp on the left', 'ramp-right': 'Ramp on the right',
    'u-turn': 'Turn around when safe'
  };
  var CSS =
    '#satnav-strip{position:absolute;left:50%;transform:translateX(-50%);top:58px;width:300px;' +
      'box-sizing:border-box;display:flex;align-items:center;gap:10px;padding:7px 4px 7px 8px;' +
      'color:#fff;line-height:1.2;background:rgba(5,12,20,.92)}' +
    '#satnav-strip[hidden]{display:none}' +
    '#satnav-strip canvas{flex:none}' +
    '#satnav-strip .satnav-text{flex:1;min-width:0}' +
    '#satnav-strip .satnav-text div{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '#satnav-strip .satnav-far{font-size:20px;font-weight:700;font-variant-numeric:tabular-nums}' +
    '#satnav-strip .satnav-far:empty{display:none}' +
    '#satnav-strip .satnav-do{font-size:14px;font-weight:600}' +
    '#satnav-strip .satnav-trip{font-size:12px;color:#b9cbd8;margin-top:2px}' +
    '#satnav-strip.satnav-changed .satnav-trip{color:#ffd54a}' +
    '#satnav-strip button{flex:none;width:44px;height:44px;border:0;border-radius:8px;background:none;' +
      'color:#d5e7f2;font:400 24px/1 sans-serif;pointer-events:auto;cursor:pointer;touch-action:manipulation}' +
    '@media (hover:hover){#satnav-strip button:hover{background:rgba(255,255,255,.12)}}' +
    '@media (max-width:760px),(pointer:coarse){' +
      '#satnav-strip{left:8px;transform:none;width:calc(74% - 8px);max-width:300px;gap:8px;padding:4px 0 4px 6px}' +
      '#satnav-strip .satnav-far{font-size:18px}' +
      '#satnav-strip .satnav-do{font-size:13px}' +
      '#satnav-strip .satnav-trip{font-size:11px;margin-top:1px}}' +
    /* where it is tight: two lines instead of three */
    '#satnav-strip.satnav-low .satnav-text{display:flex;flex-wrap:wrap;column-gap:6px;align-items:baseline}' +
    '#satnav-strip.satnav-low .satnav-far{font-size:15px}' +
    '#satnav-strip.satnav-low .satnav-do{font-size:12px}' +
    '#satnav-strip.satnav-low .satnav-trip{width:100%;font-size:10px;margin:0}' +
    '.objective.satnav-short{display:-webkit-box;-webkit-box-orient:vertical;overflow:hidden;' +
      '-webkit-line-clamp:var(--satnav-lines);' +
      /* the edge hides what the padding would show of the next line */
      'padding-bottom:0!important;border-bottom:6px solid transparent!important}' +
    /* the lot's car list needs that place on a phone */
    '@media (max-width:760px),(pointer:coarse){body.dealership-open #satnav-strip{display:none}}' +
    /* a phone held sideways: the road ahead is right below, so two lines */
    '@media (max-height:500px) and (max-width:760px),(max-height:500px) and (pointer:coarse){' +
      '#satnav-strip{left:8px;right:calc(24vw + 8px);width:auto;max-width:270px;margin-inline:auto;padding:0 0 0 6px}}';

  var tight = false;        /* the buttons are right below it */
  var strip = null, icon, far, act, trip, cross, say;
  var seen = '';            /* the message he has had, or sent away */
  var since = 0, looked = -1e9, version = -1, target = null, changed = -1e9, edge = 0, spoken = '';

  function build() {
    var hud = document.querySelector('.hud');
    if (!hud) return false;
    var style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    function part(name, parent, tag) {
      var node = document.createElement(tag || 'div');
      if (name) node.className = name;
      parent.appendChild(node);
      return node;
    }
    strip = part('panel', hud);
    strip.id = 'satnav-strip';
    strip.hidden = true;
    icon = part('', strip, 'canvas');
    var text = part('satnav-text', strip);
    far = part('satnav-far', text);
    act = part('satnav-do', text);
    trip = part('satnav-trip', text);
    cross = part('', strip, 'button');
    cross.id = 'satnav-stop';
    cross.type = 'button';
    cross.textContent = '\u00d7';
    cross.addEventListener('click', function () {
      cross.blur();         /* the keys are for driving */
      if (RC.missionGuide.guided().state.status !== 'driving') return api.dismiss();
      RC.missionGuide.stop();
      looked = -1e9;
      api.update();
      if (api.onCancel) api.onCancel();
    });
    /* read out only when the action changes, not with every metre */
    say = part('', strip);
    say.setAttribute('role', 'status');
    say.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)';
    return true;
  }

  function put(node, text) { if (node.textContent !== text) node.textContent = text; }

  /* as a satnav tells it: finer the nearer it is */
  function metres(m) {
    if (m >= 9950) return Math.round(m / 1000) + ' km';
    if (m >= 975) return (m / 1000).toFixed(1) + ' km';
    var step = m > 200 ? 50 : 10;
    return Math.max(10, Math.round(m / step) * step) + ' m';
  }

  function action(next) {
    if (next.type === 'arrive') {
      return next.side === 'left' || next.side === 'right' ? 'Ahead on the ' + next.side : 'Straight ahead';
    }
    return (ACTIONS[next.type] || ACTIONS.straight) + (next.road && next.type !== 'u-turn' ? ', ' + next.road : '');
  }

  function show(picture, distance, words, below, button) {
    var short = window.innerHeight <= 500 && (window.innerWidth <= 760 || matchMedia('(pointer: coarse)').matches);
    icon.style.display = picture ? '' : 'none';
    RC.satnavIcons.show(icon, picture, short || tight ? 32 : 44);
    strip.classList.toggle('satnav-low', short || tight);
    put(far, distance);
    put(act, words);
    put(trip, below);
    cross.setAttribute('aria-label', button);
    cross.title = button;
    if (spoken !== words) put(say, spoken = words);
    strip.hidden = false;
    strip.style.visibility = document.body.classList.contains('map-open') ? 'hidden' : '';
    /* the mission text above it can be one line or three, or none */
    var pill = document.getElementById('objective');
    if (pill) shorten(pill, short);
    var box = pill && pill.getBoundingClientRect();
    var top = box && box.height ? Math.round(box.bottom + 6) : 0;
    // The mission pill can disappear. Reserve the wanted/build row
    // independently of the mission text.
    if (!short && matchMedia('(max-width:760px),(pointer:coarse)').matches) {
      var stars = document.querySelector('.stars');
      top = Math.max(top, Math.ceil(stars.getBoundingClientRect().bottom + 6));
    }
    /* speed and gear stand under the mission on some phones */
    var dash = document.querySelector('.dash').getBoundingClientRect();
    var own = strip.getBoundingClientRect();
    if (top && dash.height && dash.left < own.right && dash.right > own.left &&
        dash.top < top + own.height && dash.bottom > top) top = Math.ceil(dash.bottom + 6);
    strip.style.left = '';
    strip.style.top = top ? top + 'px' : '';
    if (!short) {
      var hand = document.getElementById('btn-handbrake').getBoundingClientRect();
      var was = tight;
      tight = hand.height > 0 && top + TALL > hand.top;
      if (tight !== was) return show(picture, distance, words, below, button);
    }
    edge = strip.getBoundingClientRect().bottom;
  }

  /* a long mission text would push the strip onto the buttons of a low
     phone: while he is guided it keeps only the lines there is room for */
  function shorten(pill, short) {
    var hand = document.getElementById('btn-handbrake').getBoundingClientRect();
    var room = hand.top - LOW - pill.getBoundingClientRect().top - 14;
    var lines = !short && hand.height ? Math.max(1, Math.floor(room / 16.2)) : 9;
    pill.classList.toggle('satnav-short', lines < 4);
    pill.style.setProperty('--satnav-lines', lines);
  }

  function hide() {
    var pill = document.getElementById('objective');
    if (pill) pill.classList.remove('satnav-short');
    if (!strip.hidden) strip.hidden = true;
    edge = 0;
    spoken = '';
  }

  /* tells one arrival or dead end from another, of either route */
  function message(s) { return s.status + s.version + (s.target && s.target.name); }

  var api = {
    onCancel: null,
    bottom: function () { return edge; },
    dismiss: function () {
      seen = message(RC.missionGuide.guided().state);
      if (strip) hide();
    },
    update: function () {
      var s = RC.missionGuide && RC.missionGuide.guided().state, now = performance.now();
      if (!s || (!strip && (s.status === 'idle' || !build()))) return;
      if (now - looked < EVERY) return;
      looked = now;
      if (s.version !== version || s.target !== target) {
        /* a new route to the same place: he missed a turn */
        changed = s.status === 'driving' && s.target === target && target ? now : -1e9;
        version = s.version;
        target = s.target;
      }
      var name = s.target && s.target.name || 'your destination';
      if (s.status === 'driving' && s.next) {
        seen = '';
        var fresh = now - changed < CHANGED;
        strip.classList.toggle('satnav-changed', fresh);
        var turn = s.next.type === 'u-turn' && s.next.distance < 30;
        show(s.next, turn ? 'Now' : metres(s.next.distance), action(s.next),
          (fresh ? 'New route \u00b7 ' + metres(s.remaining) : s.next.type === 'arrive' ? name : metres(s.remaining) + ' to ' + name), 'Stop navigation');
      } else if (s.status === 'arrived' || s.status === 'unreachable') {
        var said = message(s);
        strip.classList.remove('satnav-changed');
        if (seen === said) return hide();
        if (strip.dataset.message !== said) {
          strip.dataset.message = said;
          since = now;
        }
        if (now - since > MESSAGE) return api.dismiss();
        if (s.status === 'arrived') show('arrive', '', 'You have arrived', s.target && s.target.name || '', 'Close');
        else show(null, '', 'No road leads there', s.target && s.target.name || 'Choose another place', 'Close');
      } else hide();
    }
  };
  return api;
})();
