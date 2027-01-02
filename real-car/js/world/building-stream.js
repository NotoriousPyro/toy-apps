/* Real Car — js/world/building-stream.js: the rooms seen through a house's
 * windows are most of what it costs to make (models/distant-rooms.js). A
 * house is set down without them, with plain panes in its window openings,
 * some lit at night; js/world/streaming.js has them made a step at a time
 * before he reaches the street, and lets them go far behind him. A damaged
 * or collapsing house keeps what it has; one that is only struck waits for
 * its turn like any other.
 *
 * RC.buildingStream = { add(building, kind, plan, lofts, panes),
 *                       defer(building, detail), steps(building), finish(building) }
 * add     a placed house (models/buildings.js); its userData.rooms works at once
 * defer   any other building's detail (the shopfronts of models/city-frontages.js):
 *         detail = { build() -> generator of it, attach(it), detach(), dispose(it),
 *         reshapes  true if it takes the place of what is drawn of the walls;
 *         far(shown) optional }
 * steps   a generator that puts the detail on, for a collapse that cuts it
 * finish  puts it on at once where it reshapes the walls, for a blow that
 *         breaks them: what is broken must be what stays */
window.RC = window.RC || {};
RC.buildingStream = (function () {
  'use strict';

  var records = new WeakMap(), glass = null;

  /* a dull pane by day; by night four windows in ten are lit */
  function paneMaterial() {
    if (glass) return glass;
    glass = new THREE.MeshBasicMaterial({ color: 0x39434c });
    glass.onBeforeCompile = function (shader) {
      shader.uniforms.nightMix = RC.models.interiors.night;
      shader.vertexShader = 'varying vec3 vPane;\n' + shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\nvPane = (modelMatrix * vec4(position, 1.0)).xyz;');
      shader.fragmentShader = 'uniform float nightMix; varying vec3 vPane;\n' + shader.fragmentShader.replace(
        '#include <color_fragment>', '#include <color_fragment>\n' +
        'float lamp = step(0.6, fract(sin(dot(floor(vPane / 2.6), vec3(12.9, 78.2, 37.7))) * 43758.5));\n' +
        'diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.02, 0.025, 0.04), vec3(0.9, 0.66, 0.34), lamp), nightMix);');
    };
    return glass;
  }

  function harmed(building) {
    var damage = RC.buildingDamage;
    return !!damage && (damage.harmed(building) || damage.fallen(building));
  }

  /* the broken-wall pieces are made from the meshes drawn: make them anew */
  function reshaped(building, detail) {
    var walls = RC.models.fracturedWall;
    if (detail.reshapes && walls) walls.restore(building);
  }

  function defer(building, detail) {
    var worn = null;
    function* make() { return worn || (yield* detail.build()); }
    function attach(made) {
      if (worn) return;
      worn = made;
      reshaped(building, detail);
      detail.attach(made);
    }
    function* put() {
      var work = detail.build(), step;
      /* the camera may have had it put on meanwhile */
      while (!worn && !(step = work.next()).done) yield;
      if (worn) work.return();
      else attach(step.value);
    }
    records.set(building, { steps: put, reshapes: !!detail.reshapes });
    RC.streaming.add({
      /* it is set down after it is made */
      get x() { return building.position.x; },
      get z() { return building.position.z; },
      build: make,
      attach: attach,
      detach: function () {
        if (!worn || harmed(building)) return;
        reshaped(building, detail);
        detail.detach();
        worn = null;
      },
      dispose: function (made) {
        if (made !== worn) detail.dispose(made);      /* not the one still on */
      },
      far: detail.far || function () {}
    });
  }

  function add(building, kind, plan, lofts, panes) {
    var stand = new THREE.Mesh(panes, paneMaterial());
    stand.name = 'pane-stand-in';
    stand.raycast = function () {};
    building.add(stand);
    if (RC.windowBatches) RC.windowBatches.add(building, stand);
    var mesh = null, show = null;
    building.userData.rooms = function (ground, upper) {
      show = [ground, upper];
      if (mesh) mesh.userData.show(ground, upper);
    };
    defer(building, {
      build: function () { return RC.models.distantRooms.job(kind, plan, lofts); },
      attach: function (made) {
        mesh = made;
        building.add(mesh);
        mesh.updateMatrixWorld(true);
        if (show) mesh.userData.show(show[0], show[1]);
        stand.visible = false;
      },
      detach: function () {
        building.remove(mesh);
        mesh = null;
      },
      dispose: function (made) {
        made.geometry.dispose();
        /* a street house's shapes are its own */
        if (/^street:/.test(kind)) RC.models.distantRooms.forget(kind);
      },
      far: function () { stand.visible = !mesh; }
    });
  }

  function* steps(building) {
    var record = records.get(building);
    if (record) yield* record.steps();
  }

  function finish(building) {
    var record = records.get(building);
    if (!record || !record.reshapes) return;
    var work = record.steps();
    while (!work.next().done);
  }

  return { add: add, defer: defer, steps: steps, finish: finish };
})();
