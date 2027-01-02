/* Real Car — js/models/station-rooms.js: the station he can walk into from
 * its platform: ticket hall, offices, and the staff's floor at the top.
 * Load after clinic-rooms.js, which has what the two share. */
(function () {
  'use strict';
  var civic = window.RC && RC.models && RC.models.civicRooms;
  if (!civic) return;

  function bench(room, x, z, back) {
    room.put(1.8, 0.08, 0.5, '#7a5230', x, 0.42, z, false);
    room.put(1.8, 0.45, 0.08, '#7a5230', x, 0.55, z + back * 0.22);
    [-0.75, 0.75].forEach(function (d) { room.put(0.1, 0.42, 0.45, '#2a2d30', x + d, 0, z, true); });
    room.put(1.4, 0.4, 0.4, '#3a2a1a', x, 0, z, true);
  }
  function chair(room, x, z, back) {
    room.put(0.45, 0.45, 0.45, '#2a2d30', x, 0, z, true);
    room.put(0.46, 0.08, 0.46, '#7a2e2e', x, 0.45, z);
    room.put(0.46, 0.45, 0.07, '#7a2e2e', x, 0.53, z + back * 0.2);
  }
  function desk(room, x, z, facing) {
    room.put(1.6, 0.05, 0.8, '#8a6440', x, 0.74, z);
    room.put(1.5, 0.74, 0.7, '#5a3f2c', x, 0, z, true);
    room.put(0.55, 0.36, 0.05, '#1d2226', x, 0.88, z + facing * 0.2);
    room.put(0.3, 0.03, 0.22, '#f0ece0', x + 0.5, 0.79, z);
    room.put(0.12, 0.3, 0.12, '#c9a13b', x - 0.6, 0.79, z);
    chair(room, x, z - facing * 0.8, -facing);
  }
  /* cabinets against the +x wall, from z = a, each with its drawers */
  function cabinets(room, a, n) {
    for (var i = 0; i < n; i++) {
      var z = a + i * 0.62;
      room.put(0.5, 1.35, 0.58, '#5f7466', room.x1 - 0.3, 0, z, true);
      [0.3, 0.75, 1.15].forEach(function (y) { room.put(0.03, 0.05, 0.2, '#e4ded2', room.x1 - 0.56, y, z); });
    }
  }
  function plant(room, x, z) {
    room.put(0.4, 0.45, 0.4, '#8a4b32', x, 0, z, true);
    room.put(0.65, 0.4, 0.65, '#3f7a3a', x, 0.45, z);
    room.put(0.4, 0.4, 0.4, '#4f8f45', x, 0.85, z);
  }

  civic.landmark({
    name: 'station', storey: 3, floorY: 0.3, wall: '#d8c8a8', leaf: '#2f4a3a', door: 2.2,
    floors: ['#857768', '#6f5a45', '#7a6248'], paint: ['#dccba4', '#c9d0ba', '#dcc3a8'],
    furnish: [function (room) {
      /* the ticket counter across the back, its glass and two windows */
      room.put(7, 1.05, 0.7, '#6b4a30', 2.5, 0, room.z0 + 2.4, true);
      room.put(7.1, 0.06, 0.82, '#c9b896', 2.5, 1.05, room.z0 + 2.4);
      [-1, 1.25, 3.5, 5.75].forEach(function (x) {
        room.put(0.08, 1.15, 0.08, '#6b4a30', x + 0.1, 1.11, room.z0 + 2.4);
      });
      room.put(7, 0.35, 0.12, '#6b4a30', 2.5, 2.26, room.z0 + 2.4);
      [0.2, 4.6].forEach(function (x) {
        room.put(0.4, 0.28, 0.3, '#2a2d30', x, 1.11, room.z0 + 2.25);
        chair(room, x, room.z0 + 1.35, -1);
      });
      room.sign('TICKETS', 2.4, '#2f3a5a', 2.5, 2.44, room.z0 + 2.47);
      /* departures on the back wall */
      room.sign('DEPARTURES', 3, '#1d2226', 2.5, 2.35, room.z0 + 0.04);
      [0, 1, 2].forEach(function (i) {
        room.put(2.9, 0.14, 0.03, '#1d2226', 2.5, 1.5 + i * 0.2, room.z0 + 0.04);
        room.put(0.4, 0.05, 0.01, '#e0a030', 1.4, 1.55 + i * 0.2, room.z0 + 0.065);
        room.put(1.5 - i * 0.2, 0.05, 0.01, '#f0ece0', 2.8, 1.55 + i * 0.2, room.z0 + 0.065);
      });
      [-3, 0.5, 4].forEach(function (z) {
        bench(room, -4.4, z, -1);
        bench(room, -4.4, z + 0.75, 1);
        bench(room, 5, z, -1);
        bench(room, 5, z + 0.75, 1);
      });
      /* two rows of columns, ticket machines, drinks and posters */
      [-1.8, 2.6].forEach(function (x) {
        [-6, 1.5, 7].forEach(function (z) {
          room.put(0.4, room.height, 0.4, '#d9cfb4', x, 0, z, true);
          room.put(0.52, 0.25, 0.52, '#5a3f2c', x, 0, z);
        });
      });
      [-6.5, -5.4].forEach(function (z) {
        room.put(0.5, 1.7, 0.8, '#2f3a5a', room.x1 - 0.3, 0, z, true);
        room.put(0.02, 0.35, 0.5, '#9fd0e8', room.x1 - 0.56, 1.05, z);
        room.put(0.02, 0.12, 0.3, '#e0a030', room.x1 - 0.56, 0.75, z);
      });
      room.put(0.8, 1.9, 1, '#b3262a', room.x0 + 0.45, 0, 2, true);
      room.put(0.02, 1.2, 0.7, '#cfe4ee', room.x0 + 0.86, 0.55, 2);
      [['#2f5d8a', -3], ['#3f7a46', 5], ['#b3262a', 9]].forEach(function (p) {
        room.put(0.03, 1.4, 1, '#f0ece0', room.x0 + 0.04, 0.85, p[1]);
        room.put(0.02, 0.9, 0.86, p[0], room.x0 + 0.06, 1.25, p[1]);
      });
      /* the way to the platform, marked on the floor */
      room.put(1.8, 0.008, 2.2, '#5a3f2c', 0, 0, room.z1 - 1.2);
      room.sign('PLATFORM', 1.5, '#2f3a5a', 0, 2.5, room.z1 - 0.04, Math.PI);
      /* kiosk and luggage trolley */
      room.put(1.2, 1.1, 2.2, '#2f5d3a', room.x1 - 0.65, 0, 8, true);
      for (var i = 0; i < 12; i++) {
        room.put(0.25, 0.3, 0.12, ['#b3262a', '#2f5d8a', '#c9a13b', '#e4ded2'][i % 4],
          room.x1 - 0.65, 1.1, 7.05 + i * 0.17);
      }
      room.put(0.9, 0.2, 0.6, '#55595c', -5.5, 0.2, 10, true);
      room.put(0.6, 0.4, 0.4, '#6b3a2a', -5.6, 0.4, 10);
      room.put(0.45, 0.3, 0.35, '#2a3a5a', -5.4, 0.8, 10);
      plant(room, room.x1 - 0.5, room.z1 - 0.6);
      plant(room, room.x0 + 0.5, room.z1 - 0.6);
    }, function (room) {
      /* the offices: three rooms, each through the last */
      room.divide(-3.5, '#dfe0d2');
      room.divide(7, '#dfe0d2');
      [-5, 0, 5].forEach(function (z) {
        desk(room, -2.5, z, 1);
        desk(room, 3.5, z, 1);
        room.put(0.08, 1.4, 2.4, '#9aa68f', 0.5, 0, z, true);
      });
      cabinets(room, -11, 8);
      cabinets(room, 3, 6);
      room.put(3.5, 0.05, 1.4, '#6b4a30', 2, 0.74, 10, false);
      room.put(2.8, 0.74, 0.5, '#5a3f2c', 2, 0, 10, true);
      [0.8, 2, 3.2].forEach(function (x) { chair(room, x, 9, -1); chair(room, x, 11, 1); });
      [-8, 2].forEach(function (x) {
        room.put(1.1, 1.9, 0.35, '#5a3f2c', x, 0, -3.25, true);
        [0.5, 1.0, 1.5].forEach(function (y, i) {
          room.put(0.9, 0.28, 0.03, ['#b3262a', '#2f5d8a', '#3f7a46'][i], x, y, -3.06);
        });
      });
      room.sign('OFFICES', 2, '#2f3a5a', 1, 2.3, room.z0 + 0.04);
      plant(room, room.x0 + 0.5, room.z1 - 0.6);
    }, function (room) {
      /* the staff's own floor: kitchen, sofas, lockers and the line map */
      room.divide(-3.5, '#e6d6c4');
      room.divide(7, '#e6d6c4');
      [-5, 4].forEach(function (x) {
        room.put(1.4, 0.06, 1, '#b9976c', x, 0.72, -6.5);
        room.put(0.2, 0.72, 0.2, '#2a2d30', x, 0, -6.5, true);
        chair(room, x, -7.4, -1);
        chair(room, x, -5.6, 1);
      });
      room.put(4, 0.9, 0.65, '#c9c4b8', 2, 0, room.z0 + 0.35, true);
      room.put(4.06, 0.05, 0.7, '#3c3a37', 2, 0.9, room.z0 + 0.35);
      room.put(0.5, 0.02, 0.4, '#b9bec2', 1, 0.95, room.z0 + 0.35);
      room.put(0.25, 0.3, 0.2, '#b3262a', 3, 0.95, room.z0 + 0.3);
      room.put(4, 0.7, 0.35, '#c9c4b8', 2, 1.55, room.z0 + 0.2);
      [-4, 2].forEach(function (x) {
        room.put(2.2, 0.45, 0.9, '#3d5a73', x, 0, 2, true);
        room.put(2.2, 0.5, 0.25, '#33485c', x, 0.45, 2.33, true);
        [-1.2, 1.2].forEach(function (d) { room.put(0.22, 0.65, 0.9, '#33485c', x + d, 0, 2, true); });
        room.put(1.1, 0.05, 0.6, '#8a6440', x, 0.4, 0.6);
        room.put(0.9, 0.4, 0.4, '#5a3f2c', x, 0, 0.6, true);
      });
      for (var l = 0; l < 9; l++) {
        room.put(0.5, 1.8, 0.5, '#4c6a7d', room.x1 - 0.3, 0, 4 + l * 0.52, true);
        room.put(0.02, 0.16, 0.04, '#d8dcdf', room.x1 - 0.56, 1.1, 4.12 + l * 0.52);
      }
      room.put(0.04, 1.3, 4, '#f0ece0', room.x0 + 0.05, 0.9, 7);
      room.put(0.02, 0.06, 3.4, '#b3262a', room.x0 + 0.08, 1.5, 7);
      [5.6, 6.6, 7.9, 8.6].forEach(function (z) { room.put(0.02, 0.18, 0.18, '#2f3a5a', room.x0 + 0.09, 1.44, z); });
      desk(room, -5, 10, 1);
      desk(room, 3, 10, 1);
      room.sign('STAFF ROOM', 2.2, '#7a2e2e', 2, 2.4, room.z0 + 0.04);
      plant(room, room.x1 - 0.5, room.z1 - 0.6);
    }]
  });
})();
