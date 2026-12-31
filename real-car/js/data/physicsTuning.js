/* Real Car — realistic physics tuning data for a family sedan.
 *
 * RC.data.physicsTuning = { vehicle, weightTransfer, grip, brakes, steering }
 *
 * Pure data, classic script, self-registers on window.RC. No THREE, no DOM.
 * Units: mass in kg, lengths in m, forces in N, accelerations in m/s^2,
 * times in s, angles in degrees (field names carry the unit suffix);
 * friction coefficients and shares are unitless fractions. g = 9.81 m/s^2.
 *
 * The reference car is a mid-size front-engine family sedan (Passat /
 * Camry class) on all-season tires — not a sports car, not a truck.
 * Every value carries its reasoning inline. Nothing reads this file
 * yet: the driving-physics rewrite consumes it later, so loading it
 * changes no current behavior.
 */
window.RC = window.RC || {};
RC.data = RC.data || {};

RC.data.physicsTuning = {
  /* Reference-car geometry — the numbers the transfer and steering
     math below derives from. */
  vehicle: {
    massKg: 1500,          /* curb weight, mid-size family sedan class (1400-1700 kg) */
    wheelbaseM: 2.7,       /* front to rear axle; family sedans sit at 2.65-2.85 m */
    cgHeightM: 0.55,       /* center-of-gravity height; measured sedans: 0.50-0.60 m */
    staticFrontShare: 0.6  /* share of the weight on the front axle, engine up
                             front (real sedans: 0.58-0.62) */
  },

  /* Weight transfer front/rear. Braking or accelerating shifts load
     between the axles by dF = m * a * h / L newtons (h = CG height,
     L = wheelbase): the harder the decel, the more load the front
     axle gains and the rear loses. */
  weightTransfer: {
    staticFrontLoadN: 8829,     /* 0.6 * 1500 * 9.81 — front axle at rest */
    staticRearLoadN: 5886,      /* 0.4 * 1500 * 9.81 — rear axle at rest */
    loadTransferNPerMps2: 306   /* m*h/L = 1500*0.55/2.7 newtons moved between
                                   the axles per 1 m/s^2 of longitudinal accel.
                                   Full braking at 8.6 m/s^2 moves ~2.6 kN
                                   forward, about 30% of the static front load
                                   — why the front tires and front brakes do
                                   most of the work, the rear axle lightens,
                                   and rear brakes are smaller */
  },

  /* Grip limits per surface: the friction coefficient mu of a family
     all-season tire on each surface. The most horizontal force a tire
     transmits is mu * load, so mu * 9.81 is the best acceleration or
     deceleration (m/s^2) the surface allows before the tire slides. */
  grip: {
    asphaltDry: 0.9,    /* clean dry asphalt, good road tire (0.8-0.95); 8.8 m/s^2 */
    asphaltWet: 0.55,   /* rain water film — wet stops take ~1.6x the dry distance */
    concrete: 0.85,     /* sidewalk pavers and kerb stone, near asphalt */
    gravel: 0.6,        /* loose shoulder gravel (0.4-0.7 by depth); stones roll */
    grass: 0.55,        /* firm dry grass; wet or long grass falls toward 0.3 */
    snow: 0.25,         /* packed snow on all-season tires (winter tires ~0.35) */
    ice: 0.12           /* glare ice; studded tires reach ~0.2 */
  },

  /* Service brake (foot pedal). pedalCurve gives the deceleration as a
     fraction of maxDecelMps2 per pedal position, linear between knots —
     the same knot style as the acceleration curve in js/data/tuning.js. */
  brakes: {
    maxDecelMps2: 8.6,   /* the decel at which the FRONT tires reach their grip
                            limit first with the 0.8 bias below (a locking front
                            axle understeers, which is stable); about 0.88 g on
                            dry asphalt, inside the 0.85-0.95 g of instrumented
                            ABS stops. Not simply mu*g: the bias and the load
                            transfer decide which axle slides first */
    frontBias: 0.8,      /* share of brake force on the front axle. With the
                            load transfer under braking (see weightTransfer)
                            this makes the front axle reach its limit first on
                            dry, wet and snow — a lower bias such as 0.65 would
                            lock the unloaded rear axle first (~6.6 m/s^2 dry,
                            ~4.7 wet) and spin the car */
    pedalCurve: [        /* [pedal 0..1, fraction of maxDecelMps2] */
      [0, 0],
      [0.25, 0.3],       /* light pedal: ~2.6 m/s^2, gentle traffic slowing */
      [0.5, 0.6],        /* half pedal: ~5.2 m/s^2, brisk but controlled */
      [0.75, 0.85],
      [1, 1]             /* full pedal: the tire limit, ABS cycling */
    ],
    applyLagS: 0.2       /* pressure build-up and booster response; real
                            hydraulics reach full force in ~0.1-0.3 s */
  },

  /* Steering response, all angles at the road wheel (the tire), not the
     steering wheel. A family sedan turns ~2.8 turns lock to lock through
     a ~16:1 rack, which puts full lock at about +/-32 degrees. */
  steering: {
    maxAngleDeg: 32,         /* full lock at parking speed (30-35 typical) */
    lockToLockTurns: 2.8,    /* steering wheel turns, lock to lock (2.5-3.2) */
    ratio: 16,               /* steering-wheel degrees per road-wheel degree (14-18) */
    maxRateDegPerSec: 40,    /* road-wheel rate; a fast emergency hand input is
                                ~600-700 deg/s at the steering wheel, divided
                                by the rack ratio */
    /* Usable road-wheel angle falls with speed: [speedMps, maxAngleDeg],
       linear between knots. Each value is the kinematic limit
       atan(mu*g*L / v^2) plus the slip angle real tires need at the
       limit (understeer) — at 30 m/s the kinematic part alone is ~1.5
       degrees, which is why highway steering inputs are small. */
    angleBySpeed: [
      [0, 32],             /* parking: full lock */
      [5, 28],             /* 18 km/h: tight turns near lock */
      [10, 14],            /* 36 km/h: kinematic ~13 degrees at the limit */
      [20, 6],             /* 72 km/h: kinematic ~3.4 degrees */
      [30, 3.5],           /* 108 km/h: kinematic ~1.5 degrees */
      [50, 1.5]            /* 180 km/h: kinematic ~0.6 degrees */
    ]
  }
};
