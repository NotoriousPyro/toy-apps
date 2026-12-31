/* Real Car — placement list data.
 *
 * RC.data.placements = [{ model, poi?, x, z, rotationY, variant?, seed?, radius?, height? } ...]
 *
 * Every building and prop instance the world places, transcribed
 * from map-layout.md v2 sec.7/8/9. Units: meters; rotationY in
 * radians (three.js rotation.y). model is the dotted path of the
 * factory under RC.models (e.g. "buildings.hospital",
 * "nature.fence", "street.markerRing").
 *
 * POI buildings and markers carry rotationY 0 (final orientation
 * ruling: POI models author their entrance facing their canonical
 * road at rotation 0 — never rotate them). The garage, dealership
 * and cash and carry are not made for one road: their door is on
 * +z, so they are turned until it faces theirs. poi names the
 * RC.data.pois id; radius (markers) is the sec.9 trigger radius.
 *
 * Generic houses (sec.7 block rule, deterministic): block index
 * bi = row*4+col over centers x/z in {-450,-350,-250,-150};
 * blocks 3 (blue house), 6 (hospital), 12 (park) have no generic
 * houses; block 13 keeps the shop in its south-west cell. Per
 * block: count = 2 + (bi % 3) houses in 47 m-inset cells at
 * (+-23.5, +-23.5) from the block center, cell order
 * [NW,NE,SW,SE] (block 13: [NW,NE,SE,SW]), jitter
 * jx = ((bi*13 + ci*7) % 5) - 2, jz = ((bi*5 + ci*11) % 5) - 2,
 * variant = (bi*4 + ci) % 12, seed = bi*100 + ci. house doorSide
 * is "+z": west-column cells face the west avenue (rotationY
 * -PI/2), east-column cells the east avenue (+PI/2), so every
 * door faces its adjacent road.
 * Start-area override (sec.7 park note: "make the blocks around
 * the start low houses, heights 6-10"): the houses of blocks 8, 9
 * and 13 around START (-497,-150) carry an explicit height in
 * 6..10 m (6 + seed % 5); block 9 also fills its two empty canon
 * cells (SW, SE) so the blocks around the start read as a
 * neighborhood. Other blocks keep the default house() height.
 *
 * Farms (sec.8 table): barn doorSide "-z" turned toward the
 * driveway (A west PI/2, B/C south PI, D north 0); silo takes
 * the barn rotation. Fences run the field perimeter with an 8 m
 * gate gap centered on the driveway entry; for nature.fence the
 * variant field carries the segment length (the fence(length)
 * argument); Z-running sides rotationY 0, X-running sides PI/2.
 *
 * Trees: park block (sec.7) has 8 trees from mulberry32(12) —
 * tree i takes the i-th triple (rx, rz, rv): x = -490 + rx*80,
 * z = -190 + rz*80, variant = floor(rv*3); the 10 m inset keeps
 * trees clear of the street centerlines on the block edges.
 * Country clusters
 * (sec.8) have literal centers chosen clear of roads (>= half
 * width + 2 m + 12 m cluster radius), farm fields, POIs, the
 * interchange diamonds and the runway strip. Centers:
 * (-40,-280) (300,-440) (220,-100) (300,-360) (40,-120)
 * (80,-200). Within cluster ci, mulberry32(9900+ci) — tree j takes
 * the j-th triple (angle, radius, variant): x = cx + cos(angle)*radius, z = cz +
 * sin(angle)*radius, radius = 4 + r*6, variant = floor(r*3).
 * Positions are rounded to 0.01 m.
 *
 * Not placed here (no model exists yet): airport terminal,
 * control tower, prop plane, station rail tracks. Ground decals
 * needing the texture module (driveways, crop fields, runway,
 * parking lots, park paths) and sec.5/6 street furniture
 * (traffic lights, gantries, guardrails, streetlights, road
 * markings) are outside this list — the world integration
 * derives or waits for those.
 *
 * Pure data, classic script, self-registers on window.RC.
 * No THREE, no DOM.
 */
window.RC = window.RC || {};
RC.data = RC.data || {};

RC.data.placements = [
  { model: "buildings.hospital", poi: "hospital", x: -250, z: -355, rotationY: 0 },
  { model: "buildings.shop", poi: "shop", x: -380, z: -120, rotationY: 0 },
  { model: "buildings.blueHouse", poi: "blueHouse", x: -150, z: -450, rotationY: 0 },
  { model: "buildings.station", poi: "station", x: -535, z: -450, rotationY: 0 },
  { model: "buildings.clinic", poi: "clinic", x: 60, z: -450, rotationY: 0 },
  { model: "buildings.townGarage", poi: "garage", x: -279, z: -22, rotationY: -1.570796 },
  { model: "buildings.airportHangar", poi: "airport", x: -55, z: 435, rotationY: 0 },
  { model: "townDealer.showroom", poi: "dealership", x: -256, z: -66, rotationY: -1.570796 },
  { model: "bank.create", poi: "bank", x: -182, z: -126, rotationY: -1.570796 },
  { model: "shops.cashAndCarry", poi: "cashAndCarry", x: -317, z: -150, rotationY: 1.570796 },
  { model: "buildings.house", x: -475.5, z: -475.5, rotationY: -1.570796, variant: 0, seed: 0 },
  { model: "buildings.house", x: -426.5, z: -474.5, rotationY: 1.570796, variant: 1, seed: 1 },
  { model: "buildings.house", x: -372.5, z: -475.5, rotationY: -1.570796, variant: 4, seed: 100 },
  { model: "buildings.house", x: -328.5, z: -474.5, rotationY: 1.570796, variant: 5, seed: 101 },
  { model: "buildings.house", x: -373.5, z: -426.5, rotationY: -1.570796, variant: 6, seed: 102 },
  { model: "buildings.house", x: -274.5, z: -475.5, rotationY: -1.570796, variant: 8, seed: 200 },
  { model: "buildings.house", x: -225.5, z: -474.5, rotationY: 1.570796, variant: 9, seed: 201 },
  { model: "buildings.house", x: -275.5, z: -426.5, rotationY: -1.570796, variant: 10, seed: 202 },
  { model: "buildings.house", x: -226.5, z: -425.5, rotationY: 1.570796, variant: 11, seed: 203 },
  { model: "buildings.house", x: -473.5, z: -375.5, rotationY: -1.570796, variant: 4, seed: 400 },
  { model: "buildings.house", x: -424.5, z: -374.5, rotationY: 1.570796, variant: 5, seed: 401 },
  { model: "buildings.house", x: -474.5, z: -326.5, rotationY: -1.570796, variant: 6, seed: 402 },
  { model: "buildings.house", x: -375.5, z: -375.5, rotationY: -1.570796, variant: 8, seed: 500 },
  { model: "buildings.home", x: -326.5, z: -374.5, rotationY: 1.570796, variant: "bungalow", paint: 0 },
  { model: "buildings.house", x: -371.5, z: -326.5, rotationY: -1.570796, variant: 10, seed: 502 },
  { model: "buildings.house", x: -327.5, z: -325.5, rotationY: 1.570796, variant: 11, seed: 503 },
  { model: "buildings.house", x: -174.5, z: -375.5, rotationY: -1.570796, variant: 4, seed: 700 },
  { model: "buildings.house", x: -125.5, z: -374.5, rotationY: 1.570796, variant: 5, seed: 701 },
  { model: "buildings.house", x: -175.5, z: -326.5, rotationY: -1.570796, variant: 6, seed: 702 },
  { model: "buildings.house", x: -471.5, z: -275.5, rotationY: -1.570796, variant: 8, seed: 800, height: 6 },
  { model: "buildings.home", x: -427.5, z: -274.5, rotationY: 1.570796, variant: "ranch", paint: 1 },
  { model: "buildings.home", x: -472.5, z: -226.5, rotationY: -1.570796, variant: "cottage", paint: 0 },
  { model: "buildings.house", x: -428.5, z: -225.5, rotationY: 1.570796, variant: 11, seed: 803, height: 9 },
  { model: "buildings.house", x: -373.5, z: -275.5, rotationY: -1.570796, variant: 0, seed: 900, height: 6 },
  { model: "buildings.house", x: -324.5, z: -274.5, rotationY: 1.570796, variant: 1, seed: 901, height: 7 },
  { model: "buildings.house", x: -374.5, z: -226.5, rotationY: -1.570796, variant: 2, seed: 902, height: 8 },
  { model: "buildings.house", x: -325.5, z: -225.5, rotationY: 1.570796, variant: 3, seed: 903, height: 9 },
  { model: "buildings.house", x: -275.5, z: -275.5, rotationY: -1.570796, variant: 4, seed: 1000 },
  { model: "buildings.house", x: -226.5, z: -274.5, rotationY: 1.570796, variant: 5, seed: 1001 },
  { model: "buildings.house", x: -271.5, z: -226.5, rotationY: -1.570796, variant: 6, seed: 1002 },
  { model: "buildings.house", x: -172.5, z: -275.5, rotationY: -1.570796, variant: 8, seed: 1100 },
  { model: "buildings.house", x: -128.5, z: -274.5, rotationY: 1.570796, variant: 9, seed: 1101 },
  { model: "buildings.house", x: -173.5, z: -226.5, rotationY: -1.570796, variant: 10, seed: 1102 },
  { model: "buildings.house", x: -124.5, z: -225.5, rotationY: 1.570796, variant: 11, seed: 1103 },
  { model: "buildings.house", x: -371.5, z: -175.5, rotationY: -1.570796, variant: 4, seed: 1300, height: 6 },
  { model: "buildings.house", x: -327.5, z: -174.5, rotationY: 1.570796, variant: 5, seed: 1301, height: 7 },
  { model: "buildings.house", x: -325.5, z: -126.5, rotationY: 1.570796, variant: 6, seed: 1302, height: 8 },
  { model: "buildings.house", x: -273.5, z: -175.5, rotationY: -1.570796, variant: 8, seed: 1400 },
  { model: "buildings.home", x: -224.5, z: -174.5, rotationY: 1.570796, variant: "farmhouse", paint: 1 },
  { model: "buildings.house", x: -274.5, z: -126.5, rotationY: -1.570796, variant: 10, seed: 1402 },
  { model: "buildings.house", x: -225.5, z: -125.5, rotationY: 1.570796, variant: 11, seed: 1403 },
  { model: "buildings.house", x: -175.5, z: -175.5, rotationY: -1.570796, variant: 0, seed: 1500 },
  { model: "buildings.house", x: -126.5, z: -174.5, rotationY: 1.570796, variant: 1, seed: 1501 },
  { model: "nature.barn", x: 150, z: -430, rotationY: 1.570796, seed: 0 },
  { model: "nature.silo", x: 172, z: -430, rotationY: 1.570796, seed: 0 },
  { model: "nature.fence", x: 110, z: -457, rotationY: 0, variant: 46, seed: 0 },
  { model: "nature.fence", x: 110, z: -403, rotationY: 0, variant: 46, seed: 1 },
  { model: "nature.fence", x: 230, z: -430, rotationY: 0, variant: 100, seed: 2 },
  { model: "nature.fence", x: 170, z: -480, rotationY: 1.570796, variant: 120, seed: 3 },
  { model: "nature.fence", x: 170, z: -380, rotationY: 1.570796, variant: 120, seed: 4 },
  { model: "nature.barn", x: 250, z: 60, rotationY: 3.141593, seed: 1 },
  { model: "nature.silo", x: 272, z: 60, rotationY: 3.141593, seed: 1 },
  { model: "nature.fence", x: 140, z: -10, rotationY: 0, variant: 100, seed: 10 },
  { model: "nature.fence", x: 290, z: -10, rotationY: 0, variant: 100, seed: 11 },
  { model: "nature.fence", x: 215, z: -60, rotationY: 1.570796, variant: 150, seed: 12 },
  { model: "nature.fence", x: 193, z: 40, rotationY: 1.570796, variant: 106, seed: 13 },
  { model: "nature.fence", x: 272, z: 40, rotationY: 1.570796, variant: 36, seed: 14 },
  { model: "nature.barn", x: -150, z: 260, rotationY: 3.141593, seed: 2 },
  { model: "nature.silo", x: -172, z: 260, rotationY: 3.141593, seed: 2 },
  { model: "nature.fence", x: -250, z: 200, rotationY: 0, variant: 160, seed: 20 },
  { model: "nature.fence", x: -50, z: 200, rotationY: 0, variant: 160, seed: 21 },
  { model: "nature.fence", x: -150, z: 120, rotationY: 1.570796, variant: 200, seed: 22 },
  { model: "nature.fence", x: -202, z: 280, rotationY: 1.570796, variant: 96, seed: 23 },
  { model: "nature.fence", x: -98, z: 280, rotationY: 1.570796, variant: 96, seed: 24 },
  { model: "nature.barn", x: 250, z: 450, rotationY: 0, seed: 3 },
  { model: "nature.silo", x: 272, z: 450, rotationY: 0, seed: 3 },
  { model: "nature.fence", x: 150, z: 450, rotationY: 0, variant: 140, seed: 30 },
  { model: "nature.fence", x: 340, z: 450, rotationY: 0, variant: 140, seed: 31 },
  { model: "nature.fence", x: 198, z: 380, rotationY: 1.570796, variant: 96, seed: 32 },
  { model: "nature.fence", x: 297, z: 380, rotationY: 1.570796, variant: 86, seed: 33 },
  { model: "nature.fence", x: 245, z: 520, rotationY: 1.570796, variant: 190, seed: 34 },
  { model: "nature.pond", x: -50, z: -430, rotationY: 0, seed: 0 },
  { model: "nature.tree", x: -466.95, z: -183.95, rotationY: 0, variant: 1, seed: 1200 },
  { model: "nature.tree", x: -414.69, z: -177.78, rotationY: 0, variant: 0, seed: 1201 },
  { model: "nature.tree", x: -434.32, z: -138.79, rotationY: 0, variant: 1, seed: 1202 },
  { model: "nature.tree", x: -431.08, z: -187.56, rotationY: 0, variant: 2, seed: 1203 },
  { model: "nature.tree", x: -463.88, z: -148.78, rotationY: 0, variant: 2, seed: 1204 },
  { model: "nature.tree", x: -437.8, z: -147.49, rotationY: 0, variant: 2, seed: 1205 },
  { model: "nature.tree", x: -410.2, z: -170.72, rotationY: 0, variant: 0, seed: 1206 },
  { model: "nature.tree", x: -418.66, z: -158.98, rotationY: 0, variant: 1, seed: 1207 },
  { model: "nature.tree", x: -34.26, z: -283.8, rotationY: 0, variant: 2, seed: 9900 },
  { model: "nature.tree", x: -31.14, z: -283.48, rotationY: 0, variant: 0, seed: 9900 },
  { model: "nature.tree", x: -36.21, z: -286.28, rotationY: 0, variant: 0, seed: 9900 },
  { model: "nature.tree", x: -37.23, z: -284.35, rotationY: 0, variant: 0, seed: 9900 },
  { model: "nature.tree", x: 306.26, z: -444.86, rotationY: 0, variant: 1, seed: 9901 },
  { model: "nature.tree", x: 303.53, z: -434.77, rotationY: 0, variant: 2, seed: 9901 },
  { model: "nature.tree", x: 304.38, z: -435.56, rotationY: 0, variant: 2, seed: 9901 },
  { model: "nature.tree", x: 296.59, z: -436.56, rotationY: 0, variant: 0, seed: 9901 },
  { model: "nature.tree", x: 214.66, z: -98.71, rotationY: 0, variant: 2, seed: 9902 },
  { model: "nature.tree", x: 220.05, z: -106.81, rotationY: 0, variant: 2, seed: 9902 },
  { model: "nature.tree", x: 223.36, z: -104.63, rotationY: 0, variant: 1, seed: 9902 },
  { model: "nature.tree", x: 219.81, z: -92.73, rotationY: 0, variant: 1, seed: 9902 },
  { model: "nature.tree", x: 305.09, z: -362.89, rotationY: 0, variant: 0, seed: 9903 },
  { model: "nature.tree", x: 299.82, z: -364.43, rotationY: 0, variant: 1, seed: 9903 },
  { model: "nature.tree", x: 304.63, z: -365.06, rotationY: 0, variant: 0, seed: 9903 },
  { model: "nature.tree", x: 306.16, z: -352.71, rotationY: 0, variant: 1, seed: 9903 },
  { model: "nature.tree", x: 39.77, z: -111.57, rotationY: 0, variant: 0, seed: 9904 },
  { model: "nature.tree", x: 37.4, z: -115.15, rotationY: 0, variant: 1, seed: 9904 },
  { model: "nature.tree", x: 36.76, z: -115.82, rotationY: 0, variant: 0, seed: 9904 },
  { model: "nature.tree", x: 43.24, z: -117.23, rotationY: 0, variant: 0, seed: 9904 },
  { model: "nature.tree", x: 78.49, z: -208.62, rotationY: 0, variant: 0, seed: 9905 },
  { model: "nature.tree", x: 87.77, z: -195.23, rotationY: 0, variant: 0, seed: 9905 },
  { model: "nature.tree", x: 88.33, z: -203.28, rotationY: 0, variant: 1, seed: 9905 },
  { model: "nature.tree", x: 80.74, z: -208.98, rotationY: 0, variant: 0, seed: 9905 }
];

/* Paved drives from a street to a forecourt, one row each:
   { lot: { x, z }, width, lotY }, see models/service-drive.js. */
RC.data.serviceDrives = [
  { lot: { x: -290, z: -66 }, width: 7, lotY: 0.04 },   /* dealership */
  { lot: { x: -290, z: -22 }, width: 7, lotY: 0.03 }    /* garage */
];
