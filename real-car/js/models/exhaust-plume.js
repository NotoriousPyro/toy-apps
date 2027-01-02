/* Real Car — js/models/exhaust-plume.js: one ignition pulse at a tailpipe,
 * drawn from the outlet's own axis and bore. A pooled set of soft puffs, torn
 * by noise, flies out in a few tongues: each curls its own way, grows, thins
 * and breaks into wisps, so the outline changes all through the pulse. A hot
 * pale core and a flickering blue root stay at the mouth. The puffs are placed
 * by the vertex shader, so a pulse only sets uniforms, and each tip is one
 * draw call. The warm pulse on the road and the bumper is painted, not lit:
 * no scene light is added.
 *
 * RC.models.exhaustPlume = { mount(mesh) -> handle }
 * handle  light(t, intensity, deflect)  t 0..1 through one pulse
 *         hide(), burning() -> outlets showing, clear() (car change) */
window.RC = window.RC || {};
RC.models = RC.models || {};

RC.models.exhaustPlume = (function () {
  'use strict';

  var LENGTH = 0.65;        /* m, as far as a full-strength tongue flies */
  var TONGUES = 5, PER_TONGUE = 7, CORE = 4, ROOT = 3;

  /* a small deterministic generator, so each tip keeps its own shape */
  function rng(seed) {
    var s = seed % 2147483647;
    if (s <= 0) s += 2147483646;
    return function () { s = s * 16807 % 2147483647; return (s - 1) / 2147483646; };
  }

  function paint() {
    return new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0,
      depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      fog: false, toneMapped: false });
  }

  /* kind 0 a tongue's puff, 1 the core, 2 the blue root */
  var VERTEX = [
    'attribute vec4 puff;',           /* kind, tongue, place along it 0..1, own random */
    'uniform float uT, uPower, uBore, uSeed, uLength;',
    'varying vec2 vUv;',
    'varying float vAge, vKind, vRandom;',
    'float hash( float n ) { return fract( sin( n ) * 43758.5453 ); }',
    'void main() {',
    '  vKind = puff.x; vRandom = fract( puff.w + uSeed * 0.37 );',
    '  float lane = hash( puff.y * 17.3 + uSeed );',
    '  float born = puff.z * 0.35;',  /* the tail of a tongue leaves later */
    '  vAge = clamp( ( uT - born * puff.z ) / ( 1.0 - born ), 0.0, 1.0 );',
    '  float reach = uLength * uPower * ( 0.55 + 0.6 * lane );',
    '  float along = reach * sqrt( clamp( uT * 1.6, 0.0, 1.0 ) ) * ( 1.0 - 0.85 * puff.z );',
    '  float turn = puff.y * 2.4 + uSeed * 5.1 + ( lane - 0.5 ) * 9.0 * ( uT + puff.z );',
    '  float wide = uBore * ( 0.3 + 2.6 * lane * along / uLength + uT * ( 1.0 - puff.z ) );',
    '  vec3 at = vec3( cos( turn ) * wide, sin( turn ) * wide * 0.7, along );',
    '  at.y += 0.16 * uT * uT;',      /* hot gas rises */
    '  float size = uBore * ( 0.6 + 1.2 * along / uLength + 1.2 * uT ) * ( 0.7 + 0.6 * vRandom );',
    '  if ( vKind > 0.5 ) {',
    '    float k = puff.z;',
    '    float beat = 0.75 + 0.5 * hash( floor( uT * 14.0 ) + puff.w * 31.0 );',
    '    at = vec3( 0.0, 0.0, uBore * ( vKind > 1.5 ? 0.9 + 1.6 * k : 1.2 + 2.6 * k * uPower ) * beat );',
    '    size = uBore * ( vKind > 1.5 ? 1.0 : 0.55 - 0.25 * k ) * beat;',
    '  }',
    '  vec4 view = modelViewMatrix * vec4( at, 1.0 );',
    '  vec3 axis = normalize( ( modelViewMatrix * vec4( 0.0, 0.0, 1.0, 0.0 ) ).xyz );',
    '  vec2 ahead = axis.xy;',        /* drawn out along the flight, as far as it shows */
    '  float flat_ = length( ahead );',
    '  ahead = flat_ > 0.001 ? ahead / flat_ : vec2( 0.0, 1.0 );',
    '  vec2 across = vec2( ahead.y, -ahead.x );',
    '  view.xy += size * ( position.x * across * 0.65 + position.y * ahead * ( 1.0 + 1.6 * flat_ ) );',
    '  vUv = position.xy;',
    '  gl_Position = projectionMatrix * view;',
    '}'
  ].join('\n');

  /* premultiplied: the orange covers what is behind it, so it shows by day,
     and the pale centre adds light on top */
  var FRAGMENT = [
    'uniform float uT, uPower;',
    'varying vec2 vUv;',
    'varying float vAge, vKind, vRandom;',
    'float hash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }',
    'float noise( vec2 p ) {',
    '  vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );',
    '  return mix( mix( hash( i ), hash( i + vec2( 1.0, 0.0 ) ), f.x ),',
    '    mix( hash( i + vec2( 0.0, 1.0 ) ), hash( i + vec2( 1.0 ) ), f.x ), f.y );',
    '}',
    'void main() {',
    '  vec2 q = vUv * 2.2 + vRandom * 19.0 - vec2( 0.0, uT * 5.0 );',
    '  float n = noise( q ) * 0.65 + noise( q * 2.3 ) * 0.35;',
    '  float body = 1.0 - length( vUv ) + ( n - 0.5 ) * 1.5;',
    '  float torn = vKind > 0.5 ? 0.2 : 0.15 + 0.6 * vAge;',   /* eats the puff into wisps */
    '  float a = smoothstep( torn, torn + 0.35, body ) * ( 1.0 - smoothstep( 0.8, 1.0, length( vUv ) ) );',
    '  float fade = uPower * ( 1.0 - smoothstep( 0.45, 1.0, uT ) );',
    '  vec3 colour; float glow = 0.35;',
    '  if ( vKind > 1.5 ) {',
    '    colour = vec3( 0.25, 0.45, 1.0 ); fade *= 1.0 - smoothstep( 0.35, 0.75, uT ); glow = 0.75;',
    '  } else if ( vKind > 0.5 ) {',
    '    colour = vec3( 1.0, 0.8, 0.35 ); glow = 0.5; fade *= 0.55 * ( 1.0 - smoothstep( 0.25, 0.7, uT ) );',
    '  } else {',
    '    float heat = clamp( body * 0.9 - vAge * 0.9 + 0.25, 0.0, 1.0 );',
    '    colour = mix( vec3( 1.0, 0.33, 0.03 ), vec3( 1.0, 0.5, 0.06 ), smoothstep( 0.0, 0.45, heat ) );',
    '    colour = mix( colour, vec3( 1.0, 0.84, 0.36 ), smoothstep( 0.45, 0.9, heat ) );',
    '    fade *= 1.0 - 0.85 * vAge;',
    '  }',
    '  a *= fade;',
    '  if ( a < 0.01 ) discard;',
    '  gl_FragColor = vec4( colour * a, a * ( 1.0 - glow ) );',
    '}'
  ].join('\n');

  function flame(radius, seed) {
    var rand = rng(seed), data = [];
    function add(kind, tongue, place) { data.push(kind, tongue, place, rand()); }
    var i, j;
    for (i = 0; i < TONGUES; i++) {
      for (j = 0; j < PER_TONGUE; j++) add(0, i, j / PER_TONGUE);
    }
    for (i = 0; i < CORE; i++) add(1, 0, i / CORE);
    for (i = 0; i < ROOT; i++) add(2, 0, i / ROOT);    /* drawn over the core */
    var quad = new THREE.PlaneGeometry(2, 2), geo = new THREE.InstancedBufferGeometry();
    geo.index = quad.index;
    geo.setAttribute('position', quad.attributes.position);
    geo.setAttribute('puff', new THREE.InstancedBufferAttribute(new Float32Array(data), 4));
    geo.instanceCount = data.length / 4;
    var mat = new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uPower: { value: 0 }, uSeed: { value: 0 },
        uBore: { value: radius }, uLength: { value: LENGTH } },
      vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor
    });
    var m = mesh(geo, mat, 3);
    m.name = 'exhaust-flame';
    m.frustumCulled = false;      /* the puffs are placed on the graphics card */
    return m;
  }

  function mesh(geo, mat, order) {
    var m = new THREE.Mesh(geo, mat);
    m.renderOrder = order;
    m.raycast = function () {};
    m.userData.weaponEffect = true;
    return m;
  }

  /* a warm glow painted on a disc in the XY plane: the first vertex of the
     circle is its centre, so the middle is bright and the rim nothing */
  function glowDisc(radius, colour, solid) {
    var g = new THREE.CircleGeometry(radius, 18);
    var c = new THREE.Color(colour), rgba = [];
    for (var i = 0; i < g.attributes.position.count; i++) {
      rgba.push(c.r, c.g, c.b, i ? 0 : solid);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(rgba, 4));
    return g;
  }

  /* laid on the road under the pipe */
  function roadGlow(radius, drop) {
    var m = mesh(glowDisc(radius, 0xff8a30, 0.28).rotateX(-Math.PI / 2), paint(), 1);
    m.name = 'exhaust-glow';
    m.position.set(0, 0.1 - drop, 0.3);
    return m;
  }

  /* one outlet: its own axis (the node it hangs on) and bore (its radius) */
  function outlet(node, road, index) {
    var radius = node.userData.radius || 0.058;
    var seed = 101 + index * 77 + Math.round(radius * 10000);
    var rand = rng(seed);
    var jet = flame(radius, seed);
    /* the bumper's warm pulse sits on the mouth plane */
    var bumper = mesh(glowDisc(radius * 3.5, 0xff9a40, 0.5), paint(), 1);
    bumper.position.z = 0.012;
    var glow = roadGlow(radius * 9, node.getWorldPosition(new THREE.Vector3()).y - road);
    jet.visible = bumper.visible = glow.visible = false;
    node.add(jet, bumper, glow);
    return { jet: jet, bumper: bumper, glow: glow, seed: rand() * 10, reach: 0.75 + rand() * 0.5,
      pulses: 0, t: 1 };
  }

  function mount(mesh) {
    mesh.updateWorldMatrix(true, true);
    var road = mesh.getWorldPosition(new THREE.Vector3()).y, list = [];
    mesh.traverse(function (o) {
      if (o.name === 'exhaust-outlet') list.push(outlet(o, road, list.length));
    });
    var shown = false;
    function hide() {
      list.forEach(function (o) {
        o.jet.visible = o.bumper.visible = o.glow.visible = false;
        o.t = 1;
      });
      shown = false;
    }
    return {
      /* t 0..1 through the pulse, intensity 0..1, deflect radians of airflow */
      light: function (t, intensity, deflect) {
        var fade = Math.pow(1 - t, 1.5);
        list.forEach(function (o) {
          if (t < o.t) o.pulses++;                  /* a new pulse, a new shape */
          o.t = t;
          o.jet.visible = o.bumper.visible = o.glow.visible = true;
          o.jet.rotation.x = -deflect;              /* the airflow leans on it */
          var u = o.jet.material.uniforms;
          u.uT.value = t;
          u.uPower.value = intensity;
          u.uLength.value = LENGTH * o.reach;
          u.uSeed.value = (o.seed + o.pulses * 0.618) % 10;
          o.bumper.material.opacity = intensity * fade * 0.8;
          o.bumper.scale.setScalar(1 + 0.25 * Math.sin(t * Math.PI));
          o.glow.material.opacity = intensity * fade;
        });
        shown = true;
      },
      hide: hide,
      burning: function () { return shown ? list.length : 0; },
      clear: function () {
        list.forEach(function (o) {
          [o.jet, o.bumper, o.glow].forEach(function (m) {
            if (m.parent) m.parent.remove(m);
            m.geometry.dispose();
            m.material.dispose();
          });
        });
        list = [];
        shown = false;
      }
    };
  }

  return { mount: mount };
})();
