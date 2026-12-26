/* Brick Racer — car: driving physics and the studded-brick car drawing.
 * Classic script; defines BR.car = { x, y, angle, speed, update, draw,
 * reset }.
 *
 * Defensive reads (hooks, read only if present):
 * - BR.game.state: input only drives while it is 'racing' (core.js owns
 *   the race flow); without BR.game the car always drives.
 * - BR.powerups.speedFactor() and BR.powerups.gripFactor(): optional
 *   powerup effects, 1 when absent.
 * - BR.track.onRoad(x, y): optional; preferred over the placeholder
 *   BR.road rectangle when deciding whether the car is on the road
 *   (off road means extra drag). Wall collision belongs to track.js.
 */
(function () {
  'use strict';

  window.BR = window.BR || {};

  var CAR = {
    length: 48,        // px, nose to tail
    width: 26,         // px, side to side
    maxSpeed: 430,     // px/s forward
    maxReverse: 150,   // px/s backward
    accel: 480,        // px/s^2
    brake: 950,        // px/s^2
    reverseAccel: 420, // px/s^2; must clearly exceed offRoadRoll (300) so
                       // reverse always works off-road and out of walls
    drag: 1.1,         // exponential drag per second, on road
    offRoadDrag: 2.6,  // extra drag per second, off road
    rollResistance: 70,   // px/s^2 constant slowdown, on road
    offRoadRoll: 300,     // px/s^2 constant slowdown, off road
    steerRate: 3.1     // rad/s at full lock
  };

  function isOnRoad() {
    if (BR.track && BR.track.onRoad) return BR.track.onRoad(BR.car.x, BR.car.y);
    var road = BR.road;
    if (road && road.w > 0) {
      return BR.car.x >= road.x && BR.car.x <= road.x + road.w &&
             BR.car.y >= road.y && BR.car.y <= road.y + road.h;
    }
    return true;
  }

  BR.car = {
    x: 0,
    y: 0,
    angle: -Math.PI / 2, // facing up the road
    speed: 0,            // px/s, negative is reverse

    reset: function () {
      var road = BR.road;
      var w = window.innerWidth;
      var h = window.innerHeight;
      this.x = road && road.w > 0 ? road.x + road.w / 2 : w / 2;
      this.y = road && road.h > 0 ? road.y + road.h * 0.8 : h * 0.8;
      this.angle = -Math.PI / 2;
      this.speed = 0;
    },

    update: function (dt, input) {
      var canDrive = !BR.game || BR.game.state === 'racing';
      var speedFactor = (BR.powerups && BR.powerups.speedFactor)
        ? BR.powerups.speedFactor() : 1;
      var gripFactor = (BR.powerups && BR.powerups.gripFactor)
        ? BR.powerups.gripFactor() : 1;

      var maxSpeed = CAR.maxSpeed * speedFactor;

      if (canDrive) {
        if (input.up) {
          this.speed += CAR.accel * speedFactor * dt;
        }
        if (input.down) {
          if (this.speed > 0) {
            this.speed -= CAR.brake * dt;
          } else {
            this.speed -= CAR.reverseAccel * dt;
          }
        }
        var steer = (input.left ? -1 : 0) + (input.right ? 1 : 0);
        if (steer !== 0 && Math.abs(this.speed) > 8) {
          // steering bites more the faster you go, and reverses in reverse
          var bite = Math.min(1, Math.abs(this.speed) / 140);
          var direction = this.speed < 0 ? -1 : 1;
          this.angle += steer * CAR.steerRate * gripFactor * bite * direction * dt;
        }
      }

      // drag and rolling resistance; off the road is much slower.
      // Grip (gripFactor() > 1) softens the off-road penalty too.
      var onRoad = isOnRoad();
      var drag = onRoad ? CAR.drag : CAR.drag + CAR.offRoadDrag / gripFactor;
      this.speed *= Math.exp(-drag * dt);
      var roll = (onRoad ? CAR.rollResistance : CAR.offRoadRoll / gripFactor) * dt;
      if (this.speed > 0) this.speed = Math.max(0, this.speed - roll);
      else if (this.speed < 0) this.speed = Math.min(0, this.speed + roll);

      if (this.speed > maxSpeed) this.speed = maxSpeed;
      if (this.speed < -CAR.maxReverse) this.speed = -CAR.maxReverse;

      this.x += Math.cos(this.angle) * this.speed * dt;
      this.y += Math.sin(this.angle) * this.speed * dt;

      // Soft canvas edges only while no track walls exist: once track.js is
      // built its brick walls contain the car (and a window-based clamp would
      // sit inside the wall line on small screens, swallowing wall hits).
      if (!BR.track || !BR.track.built) {
        var margin = CAR.length / 2;
        var cvs = document.getElementById('game');
        var w = cvs ? cvs.clientWidth : window.innerWidth;
        var h = cvs ? cvs.clientHeight : window.innerHeight;
        if (this.x < margin) { this.x = margin; this.speed *= 0.5; }
        if (this.x > w - margin) { this.x = w - margin; this.speed *= 0.5; }
        if (this.y < margin) { this.y = margin; this.speed *= 0.5; }
        if (this.y > h - margin) { this.y = h - margin; this.speed *= 0.5; }
      }
    },

    draw: function (ctx) {
      var L = CAR.length;
      var W = CAR.width;
      ctx.save();
      ctx.translate(this.x, this.y);
      ctx.rotate(this.angle);

      // shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
      ctx.fillRect(-L / 2 + 3, -W / 2 + 4, L, W);

      // wheels (dark bricks sticking out at the sides)
      ctx.fillStyle = '#2b2b33';
      var wheelL = 12;
      var wheelW = 6;
      ctx.fillRect(L / 2 - wheelL - 4, -W / 2 - wheelW + 1, wheelL, wheelW);
      ctx.fillRect(L / 2 - wheelL - 4, W / 2 - 1, wheelL, wheelW);
      ctx.fillRect(-L / 2 + 4, -W / 2 - wheelW + 1, wheelL, wheelW);
      ctx.fillRect(-L / 2 + 4, W / 2 - 1, wheelL, wheelW);

      // body: one bright red brick with a dark outline
      ctx.fillStyle = '#e03b3b';
      ctx.strokeStyle = '#9c2626';
      ctx.lineWidth = 2;
      ctx.fillRect(-L / 2, -W / 2, L, W);
      ctx.strokeRect(-L / 2, -W / 2, L, W);

      // studs: 3 along, 2 across, lighter with a dark ring
      var studR = 4.5;
      for (var i = 0; i < 3; i += 1) {
        for (var j = 0; j < 2; j += 1) {
          var sx = -L / 2 + 10 + i * 14;
          var sy = -W / 2 + 7 + j * 12;
          ctx.beginPath();
          ctx.arc(sx, sy, studR, 0, Math.PI * 2);
          ctx.fillStyle = '#ff7a7a';
          ctx.fill();
          ctx.strokeStyle = '#b83232';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }

      // windshield near the nose
      ctx.fillStyle = '#2e3a4e';
      ctx.fillRect(L / 2 - 14, -W / 2 + 4, 8, W - 8);

      // headlights at the nose
      ctx.fillStyle = '#ffd23f';
      ctx.fillRect(L / 2 - 3, -W / 2 + 3, 3, 5);
      ctx.fillRect(L / 2 - 3, W / 2 - 8, 3, 5);

      ctx.restore();
    }
  };

  BR.car.reset();
})();
