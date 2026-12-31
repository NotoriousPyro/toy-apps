/* Real Car — driving and camera tuning data.
 *
 * RC.data.tuning = { car: {...}, camera: {...}, weapons: {...} }
 *
 * Pure data, classic script, self-registers on window.RC. No THREE, no DOM.
 * Units: speeds in m/s unless a field name says Kmh; angles in radians
 * unless a field name says Deg; distances in meters; mass in kg.
 *
 * Feel targets (project plan): 0-50 km/h in about 6 s, straight-line
 * braking with visible distance, visibly tighter steering at low speed,
 * automatic gearbox, engine note rising with speed, smooth chase camera
 * with look-around that recenters. Realistic but forgiving.
 *
 * accelCurve: [speedMps, accelMps2] knots with linear interpolation
 * between them. Full throttle follows this curve; the driving module
 * caps speed at maxSpeed (the curve still accelerates at maxSpeed — the
 * cap is the limiter). Coasting and drag belong to the driving module.
 * Steering: turn rate (rad/s) interpolates linearly from steerLowSpeed
 * at 0 m/s to steerHighSpeed at maxSpeed.
 * gears: automatic 5-speed. upAt = speed (m/s) to shift up; shift down
 * 2 m/s below upAt (hysteresis). ratio = gear ratio; suggested engine
 * rpm = 700 + speedMps * ratio * 140 (redline about 6500), so the note
 * rises with speed within a gear and drops on each upshift.
 * bodyRoll: maximum visual body roll in degrees towards the outside of
 * a turn, reached at full steering at maxSpeed, scaling with lateral
 * acceleration.
 * camera.lookAroundLimit: radians the chase look offset may reach per
 * side. camera.recenterSpeed: rad/s the offset returns to zero at when
 * the look input is released. camera.cockpitEye: driver-eye position in
 * the cockpit interior (the interior model puts the eye at the driver
 * seat, (-0.28, 1.2, 0), looking -Z; the driver sits on the left side of
 * the cabin).
 */
window.RC = window.RC || {};
RC.data = RC.data || {};

RC.data.tuning = {
  car: {
    mass: 1400,
    maxSpeed: 50,
    accelCurve: [
      [0, 2.75],
      [5, 2.47],
      [10, 2.19],
      [13.89, 1.9],
      [20, 1.52],
      [30, 1.05],
      [40, 0.9],
      [50, 0.5]
    ],
    brakeDecel: 8.5,
    steerLowSpeed: 1.8,
    steerHighSpeed: 0.55,
    gears: [
      { upAt: 5.6, ratio: 3.2 },
      { upAt: 11.1, ratio: 2.0 },
      { upAt: 18.1, ratio: 1.4 },
      { upAt: 26.4, ratio: 1.0 },
      { upAt: 50, ratio: 0.78 }
    ],
    bodyRoll: 4
  },
  camera: {
    chaseDistance: 8,
    chaseHeight: 3.2,
    lookAroundLimit: 2.6,
    recenterSpeed: 4,
    cockpitEye: { x: -0.28, y: 1.2, z: 0 }
  },
  weapons: {
    /* Limited ammo per weapon (leader directive: GTA-style magazine +
       reserve, R reload, world pickups, corner-shop restock with a
       wallet, no buying with an active wanted level — this overrules the
       old unlimited-ammo choice). Maker choices are documented per field. */
    pistol: {
      magSize: 12,           /* rounds per magazine */
      reserveCap: 60,        /* max spare rounds carried */
      startReserve: 24,      /* spare rounds when a session starts */
      reloadTime: 1.5,       /* s the reload on R takes */
      pickupAmount: 12,      /* rounds one world pickup adds to reserve */
      pickupRadius: 4,       /* m — collect by driving/walking within this */
      pickupRespawnSec: 60,  /* s before a collected spot offers ammo again */
      /* Fixed pickup spots: road edge, mid-block, never inside an
         intersection box (map-layout sec.9 marker conventions). */
      pickups: [
        { x: -492, z: -180, notes: '1st Ave east edge next to the park, mid-block between South St and Main St' },
        { x: -408, z: -250, notes: '2nd Ave west sidewalk verge, mid-block between Main St and the z=-200 cross street' },
        { x: -150, z: -308, notes: 'Main St north edge, mid-block east of the hospital marker' },
        { x: -250, z: -492, notes: 'North St south edge, mid-block west of the blue-house marker' }
      ],
      shop: {
        poi: 'shop',   /* restock at the corner-shop marker (RC.data.pois.shop) */
        price: 50     /* wallet dollars per restock; fills reserve to reserveCap */
      }
    }
  }
};
