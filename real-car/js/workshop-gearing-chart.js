/* Real Car — engine speed against road speed, gear by gear: the box as it is
 * on the car and as he has it selected, where each changes up at full
 * throttle and what the revs drop to.
 *
 * RC.workshopGearingChart = {
 *   shifts(box, radius)    [{ from, to (gears), kmh, rpm, lands }]
 *   at(box, radius, kmh)   { gear, rpm } there, flat out; a cvt's gear is 'D'
 *   draw(host, current, selected, radius) -> canvas; move or tap over it to
 *                          read both at that speed. A cvt is drawn as the
 *                          range it can work in, and its flat-out line
 * } */
window.RC = window.RC || {};
RC.workshopGearingChart = (function () {
  'use strict';

  var NOW = '#6fc3ff', NEXT = '#ffc54d', KMH = 3.6;
  /* lower on a short screen, to leave room for the rows under it; still
     tall enough to read the trace and its labels */
  var HEIGHT = 190, SHORT = 118, SHORT_SCREEN = 700;
  var pointed = null;          /* km/h he last pointed at */

  function kmhAt(box, gear, rpm, radius) {
    return RC.transmission.speed(box, gear, rpm, radius) * KMH;
  }

  function rpmAt(box, gear, kmh, radius) {
    return RC.transmission.rpm(box, gear, kmh / KMH, radius);
  }

  function shifts(box, radius) {
    if (box.cvt) return [];
    return box.ratios.slice(1).map(function (r, i) {
      var kmh = kmhAt(box, i + 1, box.upRpm, radius);
      return { from: i + 1, to: i + 2, kmh: kmh, rpm: box.upRpm, lands: rpmAt(box, i + 2, kmh, radius) };
    });
  }

  function at(box, radius, kmh) {
    if (box.cvt) {
      var held = Math.max(rpmAt(box, 2, kmh, radius), Math.min(box.upRpm, rpmAt(box, 1, kmh, radius)));
      return { gear: 'D', rpm: Math.min(RC.transmission.REDLINE, held) };
    }
    var next = shifts(box, radius).filter(function (s) { return kmh < s.kmh; })[0];
    var gear = next ? next.from : box.ratios.length;
    return { gear: gear, rpm: Math.min(RC.transmission.REDLINE, rpmAt(box, gear, kmh, radius)) };
  }

  function draw(host, current, selected, radius) {
    var canvas = document.createElement('canvas');
    canvas.id = 'gearing-chart';
    canvas.className = 'wt-chart';
    host.appendChild(canvas);
    var key = document.createElement('div');
    key.className = 'wt-key';
    [['wg-now', 'Blue: as the car is'], ['wg-next', 'Amber: as selected']].forEach(function (k) {
      var label = document.createElement('span');
      label.className = k[0];
      label.textContent = k[1];
      key.appendChild(label);
    });
    host.appendChild(key);
    var read = document.createElement('div');
    read.id = 'gearing-read';
    read.className = 'wg-read';
    host.appendChild(read);

    var w = Math.max(200, host.clientWidth || 300), dpr = window.devicePixelRatio || 1;
    var h = window.innerHeight <= SHORT_SCREEN ? SHORT : HEIGHT;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    var redline = RC.transmission.REDLINE, top = redline * 1.1;
    var far = Math.max.apply(null, [current, selected].map(function (box) {
      return kmhAt(box, box.ratios.length, redline, radius);
    }));
    var tick = far > 240 ? 80 : 40, most = Math.ceil(far / tick) * tick;
    var left = 32, right = w - 10, floor = h - 18;
    function px(kmh) { return left + kmh / most * (right - left); }
    function py(rpm) { return floor - rpm / top * (floor - 4); }

    function line(g, points) {
      g.beginPath();
      points.forEach(function (p, i) {
        if (i) g.lineTo(px(p[0]), py(p[1]));
        else g.moveTo(px(p[0]), py(p[1]));
      });
      g.stroke();
    }

    /* each gear from where it is taken up to where it is left */
    function gears(g, box) {
      if (box.cvt) return envelope(g, box);
      var changes = shifts(box, radius);
      box.ratios.forEach(function (r, i) {
        var from = i ? changes[i - 1] : null, to = changes[i];
        var end = to ? [to.kmh, to.rpm] : [kmhAt(box, i + 1, redline, radius), redline];
        line(g, [from ? [from.kmh, from.lands] : [0, 0], end]);
      });
      changes.forEach(function (s) {
        g.setLineDash([2, 3]);
        line(g, [[s.kmh, s.rpm], [s.kmh, s.lands]]);
        g.setLineDash([]);
        g.beginPath(); g.arc(px(s.kmh), py(s.rpm), 2.5, 0, 2 * Math.PI); g.stroke();
      });
    }

    /* everywhere between the two ratios, and the way up it flat out */
    function envelope(g, box) {
      var short = [kmhAt(box, 1, redline, radius), redline];
      var tall = [kmhAt(box, 2, redline, radius), redline];
      g.beginPath();
      g.moveTo(px(0), py(0));
      g.lineTo(px(short[0]), py(redline));
      g.lineTo(px(tall[0]), py(redline));
      g.globalAlpha = 0.18;
      g.fillStyle = g.strokeStyle;
      g.fill();
      g.globalAlpha = 1;
      g.stroke();
      line(g, [[0, 0], [kmhAt(box, 1, box.upRpm, radius), box.upRpm],
        [kmhAt(box, 2, box.upRpm, radius), box.upRpm], tall]);
    }

    function paint() {
      var g = canvas.getContext('2d');
      if (g.setTransform) g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      g.lineWidth = 1;
      g.strokeStyle = '#6a737f';
      line(g, [[0, top], [0, 0], [most, 0]]);
      g.strokeStyle = '#3aa9c9';
      line(g, [[0, redline], [most, redline]]);
      g.font = '11px sans-serif';
      g.fillStyle = '#6fd8f0';
      g.textAlign = 'left';
      g.fillText(redline.toLocaleString('en-US') + ' rpm', left + 5, py(redline) + 13);
      g.fillStyle = '#aab2bd';
      g.textAlign = 'right';
      /* fewer figures on a low plot, or they run into each other */
      for (var revs = 0; revs < redline; revs += h < HEIGHT ? 4000 : 2000) g.fillText(String(revs), left - 4, py(revs) + 4);
      g.fillText('rpm', left - 4, 12);
      g.textAlign = 'center';
      for (var t = tick; t <= most; t += tick) g.fillText(String(t), Math.min(px(t), right - 12), h - 4);
      g.fillText('km/h', left + 16, h - 4);
      g.lineWidth = 2;
      g.strokeStyle = NOW;
      gears(g, current);
      g.setLineDash([]);
      g.lineWidth = 1.5;
      g.strokeStyle = NEXT;
      gears(g, selected);
      var kmh = Math.min(most, pointed === null ? most / 2 : pointed);
      g.strokeStyle = '#ffffff';
      g.lineWidth = 1;
      line(g, [[kmh, 0], [kmh, top]]);
      var said = [current, selected].map(function (box) {
        var now = at(box, radius, kmh);
        return (box.cvt ? now.gear : 'gear ' + now.gear) + ', ' + Math.round(now.rpm) + ' rpm';
      });
      read.textContent = 'At ' + Math.round(kmh) + ' km/h \u2014 car: ' + said[0] + (said[1] === said[0] ?
        '' : ' \u00b7 selected: ' + said[1]);
    }

    function point(e) {
      var box = canvas.getBoundingClientRect();
      var x = (e.clientX - box.left) * w / box.width;
      pointed = Math.max(0, Math.min(most, Math.round((x - left) / (right - left) * most)));
      paint();
    }
    canvas.addEventListener('pointerdown', point);
    canvas.addEventListener('pointermove', point);
    paint();
    return canvas;
  }

  return { shifts: shifts, at: at, draw: draw };
})();
