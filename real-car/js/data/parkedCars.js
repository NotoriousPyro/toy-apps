/* Real Car — deterministic parked-car spawns (pure data).
 *
 * RC.data.parkedCars = [ { edgeId, t, side, offset, x, z, rotationY,
 *                           model, variant? } ... ]
 *
 * One entry per parked car. Parked cars sit in the parking lane of
 * STREET-class edges only (map-layout.md v2 sec.4: parking lanes exist
 * only on street class; offset +/-4.75 from the centerline = the center
 * of the 2.5 m parking lane between 3.5 and 6 m). None on arterial,
 * country, highway or ramp edges. The police data raises the carTheft
 * star on 'parkedCar' and defers positions here; the world integration
 * places the cars from this list.
 *
 * Conventions (plan addenda 4/6): classic script, self-registers via
 * window.RC = window.RC || {}; RC.data = RC.data || {}; pure data,
 * no THREE, no DOM. Units meters; +Y up; north = -Z; east = +X.
 * Vehicles face -Z at rotationY 0.
 *
 * Fields:
 * - edgeId: "a-b", the sec.3 graph edge (a and b are node ids).
 * - t: fraction along the edge from a to b (0..1), rounded to 4
 *   decimals; x/z are computed from this rounded t.
 * - side: +1 = the parking lane on the right-hand side of travel a->b,
 *   -1 = the left-hand side (drive on the right).
 * - offset: 4.75 always; the signed lane offset is side * offset.
 * - x, z: world position = a + u * (t * len) + r * (side * offset),
 *   where u = unit(a->b), len = |b - a|, r = (-u.z, u.x) is the
 *   right-hand normal of a->b; rounded to 0.01 m.
 * - rotationY: the car faces its side's traffic direction (drive on
 *   the right): side +1 faces a->b, side -1 faces b->a; with models
 *   facing -Z at rotation 0, rotationY = atan2(-fx, -fz) for facing
 *   direction (fx, fz); rounded to 6 decimals.
 * - model: 'vehicles.van', 'vehicles.sedan', or for every other sedan
 *   one of the bodies of street-variants.js ('hatch', 'coupe', 'estate').
 * - variant: only on sedans — the body color as a hex number, passed
 *   straight to RC.models.vehicles.sedan(color). Vans take no color
 *   argument, so variant is omitted for them.
 *
 * Derivation rule (exact, re-derivable):
 * Iterate RC.data.graph.edges in array order; for every edge with
 * class 'street' at 0-based index i, seed rng = mulberry32(6100 + i)
 * and draw six values r1..r6 in order. Car A takes side +1 and
 * t = round(0.25 + r1 * 0.5, 4); car B takes side -1 and
 * t = round(0.25 + r2 * 0.5, 4) — the 0.25..0.75 band keeps cars mid
 * block, clear of the intersection boxes. Car A's model is
 * 'vehicles.sedan' when r3 < 0.75, else 'vehicles.van'; when sedan,
 * its variant is PALETTE[floor(r4 * 7) % 7]. Car B uses r5 and r6 the
 * same way. PALETTE mirrors the traffic palette in js/traffic.js, so a
 * parked car can wear any color a moving one can; re-derive the variant
 * hexes below if that palette ever changes:
 * [0x4f86c6, 0xb8bcc0, 0x2e3438, 0x8c3a3a, 0x3f6b4f, 0xd9d4c7, 0x6a4f8c].
 *
 * mulberry32 (the exact PRNG, standard public-domain algorithm):
 *   function mulberry32(a) {
 *     return function () {
 *       a |= 0; a = (a + 0x6D2B79F5) | 0;
 *       var t = Math.imul(a ^ (a >>> 15), 1 | a);
 *       t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
 *       return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
 *     };
 *   }
 *
 * Exactly 2 cars per street-class edge, one in each parking lane
 * (32 street edges -> 64 entries). Positions rounded to 0.01 m.
 *
 * Added on top of the list (the list and the derivation rule above are
 * unchanged; both additions only read the list):
 * - nearestTo(x, z): returns the entry nearest to (x, z) by squared
 *   distance — the entry object from the list, not a copy. Ties keep
 *   the earlier list entry, so the result is deterministic. Pure read,
 *   no side effects.
 * - nearStart: the 5 entries nearest START (-497, -150), nearest first,
 *   pinned as literal data { id, x, z } and derived by the nearestTo
 *   rule from the list above. id = edgeId + "#" + side (each street
 *   edge has exactly one car per side) and identifies the full entry
 *   in the list. Meant for testing car theft close to the start.
 *
 * Pure data, classic script, self-registers on window.RC.
 * No THREE, no DOM.
 */
window.RC = window.RC || {};
RC.data = RC.data || {};

RC.data.parkedCars = [
  { edgeId: "C11-C12", t: 0.4018, side: 1, offset: 4.75, x: -459.82, z: -495.25, rotationY: -1.570796, model: "vehicles.van" },
  { edgeId: "C11-C12", t: 0.3537, side: -1, offset: 4.75, x: -464.63, z: -504.75, rotationY: 1.570796, model: "vehicles.sedan", variant: 0x4f86c6 },
  { edgeId: "C12-C13", t: 0.5044, side: 1, offset: 4.75, x: -349.56, z: -495.25, rotationY: -1.570796, model: "vehicles.coupe", variant: 0x3f6b4f },
  { edgeId: "C12-C13", t: 0.4132, side: -1, offset: 4.75, x: -358.68, z: -504.75, rotationY: 1.570796, model: "vehicles.sedan", variant: 0x6a4f8c },
  { edgeId: "C13-C14", t: 0.4391, side: 1, offset: 4.75, x: -256.09, z: -495.25, rotationY: -1.570796, model: "vehicles.estate", variant: 0x8c3a3a },
  { edgeId: "C13-C14", t: 0.423, side: -1, offset: 4.75, x: -257.7, z: -504.75, rotationY: 1.570796, model: "vehicles.sedan", variant: 0x4f86c6 },
  { edgeId: "C14-C15", t: 0.589, side: 1, offset: 4.75, x: -141.1, z: -495.25, rotationY: -1.570796, model: "vehicles.van" },
  { edgeId: "C14-C15", t: 0.2622, side: -1, offset: 4.75, x: -173.78, z: -504.75, rotationY: 1.570796, model: "vehicles.hatch", variant: 0x2e3438 },
  { edgeId: "C21-C22", t: 0.5261, side: 1, offset: 4.75, x: -447.39, z: -395.25, rotationY: -1.570796, model: "vehicles.sedan", variant: 0x6a4f8c },
  { edgeId: "C21-C22", t: 0.5469, side: -1, offset: 4.75, x: -445.31, z: -404.75, rotationY: 1.570796, model: "vehicles.coupe", variant: 0xb8bcc0 },
  { edgeId: "C22-C23", t: 0.454, side: 1, offset: 4.75, x: -354.6, z: -395.25, rotationY: -1.570796, model: "vehicles.sedan", variant: 0xb8bcc0 },
  { edgeId: "C22-C23", t: 0.3723, side: -1, offset: 4.75, x: -362.77, z: -404.75, rotationY: 1.570796, model: "vehicles.estate", variant: 0xb8bcc0 },
  { edgeId: "C23-C24", t: 0.2722, side: 1, offset: 4.75, x: -272.78, z: -395.25, rotationY: -1.570796, model: "vehicles.sedan", variant: 0x4f86c6 },
  { edgeId: "C23-C24", t: 0.5374, side: -1, offset: 4.75, x: -246.26, z: -404.75, rotationY: 1.570796, model: "vehicles.hatch", variant: 0x6a4f8c },
  { edgeId: "C24-C25", t: 0.3201, side: 1, offset: 4.75, x: -167.99, z: -395.25, rotationY: -1.570796, model: "vehicles.van" },
  { edgeId: "C24-C25", t: 0.5236, side: -1, offset: 4.75, x: -147.64, z: -404.75, rotationY: 1.570796, model: "vehicles.sedan", variant: 0xb8bcc0 },
  { edgeId: "C41-C42", t: 0.6215, side: 1, offset: 4.75, x: -437.85, z: -195.25, rotationY: -1.570796, model: "vehicles.coupe", variant: 0x4f86c6 },
  { edgeId: "C41-C42", t: 0.6225, side: -1, offset: 4.75, x: -437.75, z: -204.75, rotationY: 1.570796, model: "vehicles.sedan", variant: 0x6a4f8c },
  { edgeId: "C42-C43", t: 0.465, side: 1, offset: 4.75, x: -353.5, z: -195.25, rotationY: -1.570796, model: "vehicles.estate", variant: 0x3f6b4f },
  { edgeId: "C42-C43", t: 0.6149, side: -1, offset: 4.75, x: -338.51, z: -204.75, rotationY: 1.570796, model: "vehicles.sedan", variant: 0x2e3438 },
  { edgeId: "C43-C44", t: 0.3403, side: 1, offset: 4.75, x: -265.97, z: -195.25, rotationY: -1.570796, model: "vehicles.hatch", variant: 0x6a4f8c },
  { edgeId: "C43-C44", t: 0.7468, side: -1, offset: 4.75, x: -225.32, z: -204.75, rotationY: 1.570796, model: "vehicles.sedan", variant: 0x3f6b4f },
  { edgeId: "C44-C45", t: 0.2835, side: 1, offset: 4.75, x: -171.65, z: -195.25, rotationY: -1.570796, model: "vehicles.coupe", variant: 0x2e3438 },
  { edgeId: "C44-C45", t: 0.478, side: -1, offset: 4.75, x: -152.2, z: -204.75, rotationY: 1.570796, model: "vehicles.sedan", variant: 0xb8bcc0 },
  { edgeId: "C51-C52", t: 0.5598, side: 1, offset: 4.75, x: -444.02, z: -95.25, rotationY: -1.570796, model: "vehicles.estate", variant: 0xb8bcc0 },
  { edgeId: "C51-C52", t: 0.393, side: -1, offset: 4.75, x: -460.7, z: -104.75, rotationY: 1.570796, model: "vehicles.sedan", variant: 0x2e3438 },
  { edgeId: "C52-C53", t: 0.4472, side: 1, offset: 4.75, x: -355.28, z: -95.25, rotationY: -1.570796, model: "vehicles.van" },
  { edgeId: "C52-C53", t: 0.6532, side: -1, offset: 4.75, x: -334.68, z: -104.75, rotationY: 1.570796, model: "vehicles.hatch", variant: 0x3f6b4f },
  { edgeId: "C53-C54", t: 0.4609, side: 1, offset: 4.75, x: -253.91, z: -95.25, rotationY: -1.570796, model: "vehicles.sedan", variant: 0xb8bcc0 },
  { edgeId: "C53-C54", t: 0.4977, side: -1, offset: 4.75, x: -250.23, z: -104.75, rotationY: 1.570796, model: "vehicles.coupe", variant: 0x2e3438 },
  { edgeId: "C54-C55", t: 0.391, side: 1, offset: 4.75, x: -160.9, z: -95.25, rotationY: -1.570796, model: "vehicles.sedan", variant: 0x8c3a3a },
  { edgeId: "C54-C55", t: 0.5821, side: -1, offset: 4.75, x: -141.79, z: -104.75, rotationY: 1.570796, model: "vehicles.estate", variant: 0x2e3438 },
  { edgeId: "C11-C21", t: 0.6272, side: 1, offset: 4.75, x: -504.75, z: -437.28, rotationY: -3.141593, model: "vehicles.sedan", variant: 0xb8bcc0 },
  { edgeId: "C11-C21", t: 0.4221, side: -1, offset: 4.75, x: -495.25, z: -457.79, rotationY: 0, model: "vehicles.hatch", variant: 0x4f86c6 },
  { edgeId: "C21-C31", t: 0.4534, side: 1, offset: 4.75, x: -504.75, z: -354.66, rotationY: -3.141593, model: "vehicles.sedan", variant: 0x4f86c6 },
  { edgeId: "C21-C31", t: 0.6752, side: -1, offset: 4.75, x: -495.25, z: -332.48, rotationY: 0, model: "vehicles.van" },
  { edgeId: "C31-C41", t: 0.4616, side: 1, offset: 4.75, x: -504.75, z: -253.84, rotationY: -3.141593, model: "vehicles.van" },
  { edgeId: "C31-C41", t: 0.5435, side: -1, offset: 4.75, x: -495.25, z: -245.65, rotationY: 0, model: "vehicles.van" },
  { edgeId: "C41-C51", t: 0.4113, side: 1, offset: 4.75, x: -504.75, z: -158.87, rotationY: -3.141593, model: "vehicles.coupe", variant: 0xb8bcc0 },
  { edgeId: "C41-C51", t: 0.5193, side: -1, offset: 4.75, x: -495.25, z: -148.07, rotationY: 0, model: "vehicles.sedan", variant: 0xd9d4c7 },
  { edgeId: "C12-C22", t: 0.2741, side: 1, offset: 4.75, x: -404.75, z: -472.59, rotationY: -3.141593, model: "vehicles.van" },
  { edgeId: "C12-C22", t: 0.461, side: -1, offset: 4.75, x: -395.25, z: -453.9, rotationY: 0, model: "vehicles.van" },
  { edgeId: "C22-C32", t: 0.6707, side: 1, offset: 4.75, x: -404.75, z: -332.93, rotationY: -3.141593, model: "vehicles.estate", variant: 0x2e3438 },
  { edgeId: "C22-C32", t: 0.2843, side: -1, offset: 4.75, x: -395.25, z: -371.57, rotationY: 0, model: "vehicles.van" },
  { edgeId: "C32-C42", t: 0.5049, side: 1, offset: 4.75, x: -404.75, z: -249.51, rotationY: -3.141593, model: "vehicles.van" },
  { edgeId: "C32-C42", t: 0.6293, side: -1, offset: 4.75, x: -395.25, z: -237.07, rotationY: 0, model: "vehicles.sedan", variant: 0x3f6b4f },
  { edgeId: "C42-C52", t: 0.5993, side: 1, offset: 4.75, x: -404.75, z: -140.07, rotationY: -3.141593, model: "vehicles.hatch", variant: 0x8c3a3a },
  { edgeId: "C42-C52", t: 0.2741, side: -1, offset: 4.75, x: -395.25, z: -172.59, rotationY: 0, model: "vehicles.van" },
  { edgeId: "C14-C24", t: 0.2556, side: 1, offset: 4.75, x: -204.75, z: -474.44, rotationY: -3.141593, model: "vehicles.van" },
  { edgeId: "C14-C24", t: 0.5926, side: -1, offset: 4.75, x: -195.25, z: -440.74, rotationY: 0, model: "vehicles.van" },
  { edgeId: "C24-C34", t: 0.731, side: 1, offset: 4.75, x: -204.75, z: -326.9, rotationY: -3.141593, model: "vehicles.sedan", variant: 0x6a4f8c },
  { edgeId: "C24-C34", t: 0.2913, side: -1, offset: 4.75, x: -195.25, z: -370.87, rotationY: 0, model: "vehicles.coupe", variant: 0x4f86c6 },
  { edgeId: "C34-C44", t: 0.6717, side: 1, offset: 4.75, x: -204.75, z: -232.83, rotationY: -3.141593, model: "vehicles.sedan", variant: 0x2e3438 },
  { edgeId: "C34-C44", t: 0.7146, side: -1, offset: 4.75, x: -195.25, z: -228.54, rotationY: 0, model: "vehicles.estate", variant: 0xb8bcc0 },
  { edgeId: "C44-C54", t: 0.3946, side: 1, offset: 4.75, x: -204.75, z: -160.54, rotationY: -3.141593, model: "vehicles.sedan", variant: 0x3f6b4f },
  { edgeId: "C44-C54", t: 0.2961, side: -1, offset: 4.75, x: -195.25, z: -170.39, rotationY: 0, model: "vehicles.hatch", variant: 0x4f86c6 },
  { edgeId: "C15-C25", t: 0.5749, side: 1, offset: 4.75, x: -104.75, z: -442.51, rotationY: -3.141593, model: "vehicles.sedan", variant: 0xb8bcc0 },
  { edgeId: "C15-C25", t: 0.6766, side: -1, offset: 4.75, x: -95.25, z: -432.34, rotationY: 0, model: "vehicles.coupe", variant: 0x8c3a3a },
  { edgeId: "C25-C35", t: 0.273, side: 1, offset: 4.75, x: -104.75, z: -372.7, rotationY: -3.141593, model: "vehicles.sedan", variant: 0xb8bcc0 },
  { edgeId: "C25-C35", t: 0.3981, side: -1, offset: 4.75, x: -95.25, z: -360.19, rotationY: 0, model: "vehicles.estate", variant: 0x4f86c6 },
  { edgeId: "C35-C45", t: 0.7406, side: 1, offset: 4.75, x: -104.75, z: -225.94, rotationY: -3.141593, model: "vehicles.sedan", variant: 0x2e3438 },
  { edgeId: "C35-C45", t: 0.5001, side: -1, offset: 4.75, x: -95.25, z: -249.99, rotationY: 0, model: "vehicles.hatch", variant: 0x2e3438 },
  { edgeId: "C45-C55", t: 0.7198, side: 1, offset: 4.75, x: -104.75, z: -128.02, rotationY: -3.141593, model: "vehicles.van" },
  { edgeId: "C45-C55", t: 0.3893, side: -1, offset: 4.75, x: -95.25, z: -161.07, rotationY: 0, model: "vehicles.van" },
  /* Off the streets: the hospital keeps one ambulance standing on its
     forecourt, west of the walk to the door, so a rescue call never waits
     for one to drive by. He may take it: no theft. It faces west, so the
     camera behind it is clear of the canopy, and stands outside the job
     marker's 14 m, so entering it raises no card. */
  { x: -261.5, z: -317, rotationY: 1.570796, model: "vehicles.ambulance", standby: true }
];

/* Nearest-entry helper and the pinned near-START shortlist, added on top
 * of the list above (see the header). The list itself is unchanged. */
RC.data.parkedCars.nearestTo = function (x, z) {
  var list = RC.data.parkedCars;
  var best = null;
  var bestD = Infinity;
  for (var i = 0; i < list.length; i++) {
    var p = list[i];
    var dx = p.x - x;
    var dz = p.z - z;
    var d = dx * dx + dz * dz;
    if (d < bestD) { bestD = d; best = p; }
  }
  return best;
};

/* The 5 entries nearest START (-497, -150), nearest first, by the
 * nearestTo rule (ties keep list order). id = edgeId + "#" + side. */
RC.data.parkedCars.nearStart = [
  { id: "C41-C51#-1", x: -495.25, z: -148.07 },
  { id: "C41-C51#1", x: -504.75, z: -158.87 },
  { id: "C51-C52#-1", x: -460.7, z: -104.75 },
  { id: "C41-C42#1", x: -437.85, z: -195.25 },
  { id: "C51-C52#1", x: -444.02, z: -95.25 }
];
