/* Resprays in the garage's bay (js/garage.js shows the buttons).
 *
 * Paint is the colour of a car's 'body-paint' materials, which the panels
 * that can come off share; glass, trim, lamps, plate, dents and tuned parts
 * have their own. A swatch is tried on the car itself and stays only once
 * it is paid for. Whether that throws the police off is decided by
 * js/garage-sighting.js.
 *
 * Saved: his own sedan's colour in data.garage.paint, a bought car's as its
 * variant (js/dealership.js). Other machines in a LAN game get the swatch in
 * mesh.userData.colour: the body and factory paint (0-27) plus 28 for each
 * place in SWATCHES.
 */
window.RC = window.RC || {};
RC.garagePaint = (function () {
  'use strict';

  var PRICE = 60;
  var FACTORY = 28;   /* body and paint codes of js/models/vehicles.js */
  var OWN = 0x9e2a2b;
  /* Only add at the end: the place in the list goes over the network. */
  var SWATCHES = [
    { name: 'Signal red', colour: OWN },
    { name: 'Midnight blue', colour: 0x1f3a68 },
    { name: 'Racing green', colour: 0x1f5c3a },
    { name: 'Sunflower', colour: 0xd9a514 },
    { name: 'Pearl white', colour: 0xe6e4dc },
    { name: 'Silver', colour: 0xaeb4bb },
    { name: 'Graphite', colour: 0x33383e },
    { name: 'Plum', colour: 0x5b3a78 }
  ];

  var view = null;     /* the swatches in the garage panel */
  var trial = null;    /* { mesh, from, to } while he is choosing */
  var shownOwn = null; /* { mesh, colour } last given to his own car */

  function materials(mesh) {
    var found = [];
    if (!mesh || !mesh.traverse) return found;
    mesh.traverse(function (o) {
      if (o.isMesh && /(^|-)body-paint$/.test(o.name) && o.material && o.material.color &&
          found.indexOf(o.material) < 0) found.push(o.material);
    });
    return found;
  }

  function paintable(mesh) { return materials(mesh).length > 0; }

  function colourOf(mesh) {
    var m = materials(mesh)[0];
    return m ? m.color.getHex() : null;
  }

  function tint(mesh, colour) {
    materials(mesh).forEach(function (m) { m.color.setHex(colour); });
  }

  function place(colour) {
    for (var i = 0; i < SWATCHES.length; i++) {
      if (SWATCHES[i].colour === colour) return i;
    }
    return -1;
  }

  /* for good */
  function paint(mesh, colour) {
    if (!paintable(mesh)) return;
    tint(mesh, colour);
    mesh.userData.colour = (mesh.userData.colour || 0) % FACTORY + FACTORY * (place(colour) + 1);
    /* the simple copy seen from afar takes its colour from here */
    if (mesh.userData.paint) {
      var c = new THREE.Color(colour);
      mesh.userData.paint = [c.r, c.g, c.b];
    }
    if (RC.carLod && RC.carLod.repaint) RC.carLod.repaint(mesh);
  }

  /* a colour code from another machine, on the car built from its rest */
  function decode(mesh, code) {
    var swatch = SWATCHES[Math.floor(code / FACTORY) - 1];
    if (swatch) paint(mesh, swatch.colour);
  }

  function saved() {
    var data = RC.save && RC.save.load && RC.save.load();
    return data && data.garage;
  }

  /* his own sedan, also the copy left standing while he drives another */
  function keepOwn(mesh) {
    var g = saved();
    if (!mesh || trial && trial.mesh === mesh) return;
    var colour = g && typeof g.paint === 'number' ? g.paint : OWN;
    if (shownOwn && shownOwn.mesh === mesh && shownOwn.colour === colour) return;
    if (!paintable(mesh)) return;
    shownOwn = { mesh: mesh, colour: colour };
    if (colourOf(mesh) !== colour) paint(mesh, colour);
  }

  function keep(mesh, colour) {
    var ps = RC.player && RC.player.state;
    var car = ps && ps.mode === 'driving' ? ps.car : null;
    if (mesh === RC.car.mesh) {
      var g = saved();
      if (g) {
        g.paint = colour;
        shownOwn = { mesh: mesh, colour: colour };
        RC.save.save();
      }
    } else if (car && car.entry && car.entry.owned && RC.dealership && RC.dealership.repainted) {
      RC.dealership.repainted(car.entry, colour);
    }
  }

  function wanted() {
    var police = RC.police && RC.police.state;
    return police ? police.wanted : 0;
  }

  /* what a new colour would do about the police, before he pays for it */
  function outcome(mesh) {
    if (!wanted()) return { spotted: false, text: 'The police are not looking for you.' };
    var visit = RC.garageSighting && RC.garageSighting.visit();
    if (!visit || visit.car !== mesh) {
      return { spotted: true, text: 'Paint will not clear your stars here.' };
    }
    if (visit.witnessed) {
      return { spotted: true, text: 'SPOTTED driving in: new paint will not clear your stars.' };
    }
    if (visit.used) {
      return { spotted: true, text: 'Already resprayed this visit: your stars stay.' };
    }
    return { spotted: false, text: 'UNSEEN: a new colour clears your stars.' };
  }

  function cancel() {
    if (trial) tint(trial.mesh, trial.from);
    trial = null;
    if (view) view.root.style.display = 'none';
  }

  function choose(colour) {
    if (!trial) return;
    trial.to = colour;
    tint(trial.mesh, colour);
    refresh();
  }

  /* true when he paid for it */
  function buy(say) {
    if (!trial) return false;
    var mesh = trial.mesh, from = trial.from, to = trial.to;
    if (to === from) {
      say('Pick a different colour');
      return false;
    }
    if (!RC.save.spendWallet(PRICE)) {
      say('Need $' + PRICE);
      return false;
    }
    trial = null;
    paint(mesh, to);
    keep(mesh, to);
    var cleared = !!RC.garageSighting && RC.garageSighting.respray(from, to);
    /* null: a guest of a LAN game, the host says what came of it */
    say(cleared ? 'Resprayed - the police lost you' : cleared === null ? 'Resprayed' :
      wanted() ? 'Resprayed - the police still want you' : 'Resprayed');
    cancel();
    return true;
  }

  function refresh() {
    if (!view || !trial) return;
    var chosen = SWATCHES[place(trial.to)];
    view.name.textContent = trial.to === trial.from ? 'Pick a new colour' :
      'Trying: ' + chosen.name;
    view.buttons.forEach(function (b, i) {
      b.style.outline = SWATCHES[i].colour === trial.to ? '3px solid #ffd479' : 'none';
    });
    if (RC.workshopService && RC.workshopService.markSwatches) {
      RC.workshopService.markSwatches(trial.from, trial.to);
    }
    var said = outcome(trial.mesh);
    view.outcome.textContent = said.text;
    view.outcome.style.color = said.spotted ? '#ff8f7a' : '#8fe39a';
    var money = RC.save.wallet(), short = money < PRICE;
    view.price.textContent = 'Price $' + PRICE + ' - wallet $' + money.toLocaleString('en-US');
    var payText = short ? 'Not enough money' : 'Respray - $' + PRICE;
    if (hooks && hooks.label) hooks.label(view.pay, payText);
    else view.pay.textContent = payText;
    view.pay.style.opacity = short || trial.to === trial.from ? '0.55' : '1';
  }

  /* makeButton, toast, label and done come from the garage's panel */
  var hooks = null;
  function build(panel, before, given) {
    hooks = given;
    function line(parent) {
      var d = document.createElement('div');
      d.style.margin = '6px 0';
      parent.appendChild(d);
      return d;
    }
    var root = document.createElement('div');
    root.id = 'garage-paint';
    root.style.display = 'none';
    var name = line(root);
    var grid = line(root);
    grid.style.display = 'grid';
    grid.style.gridTemplateColumns = 'repeat(4, 1fr)';
    grid.style.gap = '4px';
    var buttons = SWATCHES.map(function (s, i) {
      var b = hooks.makeButton('garage-swatch-' + i, s.name, true);
      var hex = '#' + ('00000' + s.colour.toString(16)).slice(-6);
      b.className = 'ws-btn ws-swatch';
      b.style.borderTopColor = hex;
      /* the illustrated painted panel, when the service module is loaded */
      if (RC.workshopService && RC.workshopService.swatch) {
        RC.workshopService.swatch(b, s.colour, s.name);
      }
      b.addEventListener('click', function () { choose(s.colour); });
      grid.appendChild(b);
      return b;
    });
    var out = line(root);
    out.id = 'garage-paint-outcome';
    out.style.fontWeight = 'bold';
    var price = line(root);
    var row = line(root);
    row.style.display = 'flex';
    row.style.gap = '6px';
    var pay = hooks.makeButton('garage-paint-buy', 'Respray');
    pay.addEventListener('click', function () {
      if (buy(hooks.toast)) hooks.done();
      else refresh();
    });
    row.appendChild(pay);
    var back = hooks.makeButton('garage-paint-cancel', 'Cancel', true);
    back.addEventListener('click', function () { cancel(); hooks.done(); });
    row.appendChild(back);
    pay.style.margin = back.style.margin = '0';
    panel.insertBefore(root, before);
    view = { root: root, name: name, buttons: buttons, outcome: out, price: price, pay: pay };
  }

  function open(mesh) {
    if (!view || !paintable(mesh)) return false;
    var from = colourOf(mesh);
    trial = { mesh: mesh, from: from, to: from };
    view.root.style.display = 'block';
    refresh();
    return true;
  }

  return {
    PRICE: PRICE, SWATCHES: SWATCHES, paintable: paintable, colourOf: colourOf,
    paint: paint, decode: decode, keepOwn: keepOwn, outcome: outcome,
    build: build, open: open, choose: choose, buy: buy, cancel: cancel, refresh: refresh,
    trying: function () { return trial ? trial.mesh : null; }
  };
})();
