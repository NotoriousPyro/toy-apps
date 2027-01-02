/* Real Car — js/world/building-stream.js: the rooms seen through a house's
 * windows are most of what it costs to make (models/distant-rooms.js). A
 * house is set down without them, with plain panes in its window openings,
 * some lit at night; js/world/streaming.js has them made a step at a time
 * before he reaches the street, and lets them go far behind him. A damaged
 * or collapsing house keeps what it has.
 *
 * RC.buildingStream = { add(building, kind, plan, lofts, panes), ensure(building) }
 * add     a placed house (models/buildings.js); its userData.rooms works at once
 * ensure  the rooms now, for a blow that cuts them */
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

  function hang(record, mesh) {
    record.mesh = mesh;
    record.building.add(mesh);
    mesh.updateMatrixWorld(true);
    if (record.show) mesh.userData.show(record.show[0], record.show[1]);
    record.stand.visible = false;
  }

  function* make(record) {
    return record.mesh || (yield* RC.models.distantRooms.job(record.kind, record.plan, record.lofts));
  }

  function add(building, kind, plan, lofts, panes) {
    var stand = new THREE.Mesh(panes, paneMaterial());
    stand.name = 'pane-stand-in';
    stand.raycast = function () {};
    building.add(stand);
    var record = { building: building, kind: kind, plan: plan, lofts: lofts, mesh: null, stand: stand, show: null };
    records.set(building, record);
    building.userData.rooms = function (ground, upper) {
      record.show = [ground, upper];
      if (record.mesh) record.mesh.userData.show(ground, upper);
    };
    RC.streaming.add({
      /* it is set down after it is made */
      get x() { return building.position.x; },
      get z() { return building.position.z; },
      build: function () { return make(record); },
      attach: function (mesh) { if (!record.mesh) hang(record, mesh); },
      detach: function () {
        if (!record.mesh || harmed(building)) return;
        building.remove(record.mesh);
        record.mesh = null;
      },
      dispose: function (mesh) {
        if (record.mesh === mesh) return;        /* still on the house */
        mesh.geometry.dispose();
        /* a street house's shapes are its own */
        if (/^street:/.test(record.kind)) RC.models.distantRooms.forget(record.kind);
      },
      far: function () { record.stand.visible = !record.mesh; }
    });
  }

  function ensure(building) {
    var record = records.get(building);
    if (!record || record.mesh) return;
    var work = make(record), step;
    do step = work.next(); while (!step.done);
    hang(record, step.value);
  }

  return { add: add, ensure: ensure };
})();
