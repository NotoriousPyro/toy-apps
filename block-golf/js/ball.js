/* Block Golf — the ball (BG.ball)
 *
 * Classic script, attaches to window.BG. Uses global THREE (vendored
 * js/vendor/three.min.js) for the mesh and BG.engine.blobShadow for the
 * soft shadow; both are only needed when a mesh is actually created, so the
 * state functions work headless too.
 *
 * The module is a singleton holding the mesh + the physics state
 * (BG.physics). The game drives it:
 *   BG.ball.init(scene)            optional; spawn() adds the mesh to it
 *   BG.ball.spawn(tee)             place at tee {x,z} (tee.color optional),
 *                                  fresh state, visible
 *   BG.ball.shoot({dir, power})    dir {x,z} (normalized here), power 0..1
 *   BG.ball.update(dt, colliders, zones)  physics step + mesh sync
 *   BG.ball.isMoving()             false when resting, holed or in water
 *   BG.ball.hide() / BG.ball.show()
 * Read-only views for camera and game flow:
 *   BG.ball.state                  the physics ball descriptor
 *   BG.ball.position()             {x,y,z} of the ball center
 * Bounce events for sound (the game polls these): state.impactCount
 * increments on every bounce; state.lastImpact = {strength, tag}.
 * When the ball is holed the mesh visibly sinks into the cup.
 */
(function () {
  var BG = (window.BG = window.BG || {});

  var RADIUS = 0.35;
  var MIN_SPEED = 3.5;   // shot power 0
  var MAX_SPEED = 14;    // shot power 1
  var SINK_DEPTH = 0.7;  // how far the mesh drops into the cup when holed
  var SINK_SPEED = 2.5;  // u/s of the sinking animation

  var ball = {
    state: null,
    mesh: null,
    scene: null,
    _sink: 0,

    init: function (scene) {
      ball.scene = scene || null;
      if (ball.mesh && ball.scene) ball.scene.add(ball.mesh);
    },

    _ensureMesh: function () {
      if (ball.mesh) return;
      var THREE = window.THREE;
      if (!THREE) return; // headless: state only, no mesh
      var geo = new THREE.SphereGeometry(RADIUS, 24, 16);
      var mat = new THREE.MeshPhongMaterial({ color: 0xffffff, shininess: 70 });
      ball.mesh = new THREE.Mesh(geo, mat);
      ball.mesh.position.set(0, RADIUS, 0);
      if (BG.engine && BG.engine.blobShadow) BG.engine.blobShadow(ball.mesh);
      if (ball.scene) ball.scene.add(ball.mesh);
    },

    spawn: function (tee) {
      ball._ensureMesh();
      if (!ball.state) {
        ball.state = BG.physics.createBall({ x: tee.x, z: tee.z });
      } else {
        BG.physics.reset(ball.state, { x: tee.x, z: tee.z });
      }
      if (tee.color != null && ball.mesh && ball.mesh.material &&
          ball.mesh.material.color) {
        ball.mesh.material.color.set(tee.color);
      }
      ball._sink = 0;
      ball.show();
      ball._syncMesh(0);
    },

    shoot: function (shot) {
      if (!ball.state) return;
      shot = shot || {};
      var dir = shot.dir || { x: 0, z: -1 };
      var len = Math.sqrt(dir.x * dir.x + dir.z * dir.z) || 1;
      var power = shot.power != null ? shot.power : 0.5;
      power = Math.max(0, Math.min(1, power));
      var speed = MIN_SPEED + (MAX_SPEED - MIN_SPEED) * power;
      ball.state.vel.x = (dir.x / len) * speed;
      ball.state.vel.z = (dir.z / len) * speed;
      ball.state.vel.y = 0;
      ball.state.resting = false;
    },

    update: function (dt, colliders, zones) {
      if (!ball.state) return;
      BG.physics.step(ball.state, colliders, zones, dt);
      if (ball.state.holed && ball._sink < 1) {
        ball._sink = Math.min(1, ball._sink + dt * SINK_SPEED);
      }
      ball._syncMesh(dt);
    },

    _syncMesh: function (dt) {
      if (!ball.mesh || !ball.state) return;
      var THREE = window.THREE;
      var p = ball.state.pos;
      ball.mesh.position.set(p.x, p.y - ball._sink * SINK_DEPTH, p.z);
      // visual roll: spin around the axis perpendicular to the motion
      var v = ball.state.vel;
      var speed = Math.sqrt(v.x * v.x + v.z * v.z);
      if (speed > 0.01 && dt > 0 && THREE) {
        var axis = new THREE.Vector3(v.z, 0, -v.x).normalize();
        ball.mesh.rotateOnWorldAxis(axis, (speed * dt) / RADIUS);
      }
    },

    isMoving: function () {
      if (!ball.state) return false;
      if (ball.state.holed || ball.state.inWater) return false;
      return !ball.state.resting;
    },

    hide: function () {
      if (ball.mesh) ball.mesh.visible = false;
    },

    show: function () {
      if (ball.mesh) ball.mesh.visible = true;
    },

    position: function () {
      if (!ball.state) return { x: 0, y: RADIUS, z: 0 };
      var p = ball.state.pos;
      return { x: p.x, y: p.y, z: p.z };
    }
  };

  BG.ball = ball;
})();
