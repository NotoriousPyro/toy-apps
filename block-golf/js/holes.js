/* Block Golf — the 9 course holes.
 *
 * Classic script, window.BG namespace, no modules, no build step.
 * Load order: after js/course.js (BG.course reads BG.holes at call time),
 * after js/vendor/three.min.js and js/blocks.js (every block is built
 * through the pinned palette API below).
 *
 * Every hole lives on a 16x16 field: x and z within [-8, 8], ground top
 * y=0, ball radius 0.35, cup radius 0.6. Easiest first; every hole has a
 * tee-to-cup path around or over its obstacles (verified with a grid
 * search and a real-physics shot simulation).
 *
 * Pinned palette conventions (js/blocks.js + js/physics.js headers — these
 * are the conventions the whole game codes against; this file follows
 * them exactly):
 *   - Every factory returns {mesh, colliders, zones} built at the ORIGIN
 *     in LOCAL space. BG.blocks.place(result, x, z, rotY) positions the
 *     mesh and returns WORLD-space collider/zones copies; for moving
 *     colliders the returned update(t) re-applies the world offset on
 *     every call, so movers and windmills stay in sync with their
 *     visuals. All blocks below are placed through place() — never
 *     position meshes or colliders by hand.
 *   - Collider pos.y is the BASE (bottom); the collider occupies
 *     [pos.y, pos.y + size.h]. Cylinders carry their height in size.h.
 *   - mover(w, h, d, path, speed): path is LOCAL waypoints; the factory
 *     turns the block to face along the path (local +z is the travel
 *     direction), so d is the block's extent ALONG travel and w is the
 *     extent perpendicular to it. place() moves it into world space.
 *   - windmill(radius, speed): one bar collider centred on the post,
 *     rotY spins at `speed` rad/s; place() keeps it world-space.
 *   - ramp(w, d, h, rotY) rises toward local +z; with the default camera
 *     on the +z side, a ramp along the shooting direction (toward -z)
 *     uses rotY=PI.
 *   - bridge(w, d, h): deck top at y=h (deck 0.3 thick), rails on the
 *     deck's +/-x edges running the full depth — so a bridge is crossed
 *     along Z (rotate with place(..., rotY=PI/2) to cross along x).
 *     Decks here are 0.25 high: mountable from the grass (physics
 *     STEP_UP is 0.3) and dry to roll on (water only flags balls whose
 *     bottom is at ground level, <= 0.05).
 *   - water(w, d) sinks its slab below y=0 on purpose, so grass must
 *     never be laid under water: holes with water tile the field from
 *     grass pieces around the water tiles (see ground() below).
 */
window.BG = window.BG || {};
(function () {
  'use strict';

  var FIELD = 8;      // holes live within x,z in [-FIELD, FIELD]
  var CUP = 0.6;      // hole cup radius
  var DECK = 0.25;    // bridge deck height (mountable, dry)

  // ---------------------------------------------------------------- helpers

  function makeGroup() {
    if (typeof THREE !== 'undefined' && THREE.Group) return new THREE.Group();
    // Fallback for headless checks without three.js: a minimal group object.
    return {
      children: [],
      add: function (m) { if (m) this.children.push(m); },
      remove: function (m) {
        var i = this.children.indexOf(m);
        if (i >= 0) this.children.splice(i, 1);
      }
    };
  }

  function HoleBuilder(BG) {
    this.BG = BG;
    this.group = makeGroup();
    this.colliders = [];
    this.zones = [];
  }

  /* Place a factory result through the pinned BG.blocks.place(): the mesh
   * is positioned and the returned colliders/zones are world-space copies
   * (moving colliders keep working through the wrapped update). */
  HoleBuilder.prototype.add = function (block, x, z, rotY) {
    var placed = this.BG.blocks.place(block, x, z, rotY || 0);
    this.group.add(placed.mesh);
    var i;
    for (i = 0; i < placed.colliders.length; i++) this.colliders.push(placed.colliders[i]);
    for (i = 0; i < placed.zones.length; i++) this.zones.push(placed.zones[i]);
    return placed;
  };

  HoleBuilder.prototype.finish = function (extra) {
    var out = {
      group: this.group,
      colliders: this.colliders,
      zones: this.zones,
      tee: extra.tee,
      hole: extra.hole,
      powerupSpots: extra.powerupSpots || []
    };
    if (extra.update) out.update = extra.update;
    return out;
  };

  /* Full-field grass base for holes without water (water sinks below y=0
   * and would be hidden under an opaque grass slab). */
  function base(b) {
    b.add(b.BG.blocks.grass(2 * FIELD, 2 * FIELD), 0, 0);
    b.zones.push({ type: 'bounds', minX: -FIELD, maxX: FIELD, minZ: -FIELD, maxZ: FIELD });
  }

  /* Out-of-bounds penalty zone (physics.js 'bounds'): the field edge. */
  function bounds(b) {
    b.zones.push({ type: 'bounds', minX: -FIELD, maxX: FIELD, minZ: -FIELD, maxZ: FIELD });
  }

  function teeAndCup(b, tee, hole) {
    b.add(b.BG.blocks.teeMarker(), tee.x, tee.z);
    b.add(b.BG.blocks.holeCup(hole.radius || CUP), hole.x, hole.z);
  }

  // ------------------------------------------------------------- the holes

  var holes = [
    {
      id: 'hole-1',
      name: 'First Putt',
      par: 2,
      difficulty: 1,
      // Straight dogleg: one wall bends the direct line; wide ways around.
      build: function (BG) {
        var b = new HoleBuilder(BG);
        base(b);
        b.add(BG.blocks.wall(1, 1, 7), -1, 1.5);          // x -1.5..-0.5, z -2..5
        var tee = { x: -5, z: 6 };
        var hole = { x: 5, z: -6, radius: CUP };
        teeAndCup(b, tee, hole);
        return b.finish({
          tee: tee,
          hole: hole,
          powerupSpots: [{ x: -5, z: 0 }]
        });
      }
    },
    {
      id: 'hole-2',
      name: 'Windmill',
      par: 3,
      difficulty: 2,
      // A turning windmill in the middle; side walls narrow the way through.
      build: function (BG) {
        var b = new HoleBuilder(BG);
        base(b);
        b.add(BG.blocks.windmill(2.2, 1), 0, 0);
        b.add(BG.blocks.wall(3, 1, 1), -6, 0);            // x -7.5..-4.5, z -0.5..0.5
        b.add(BG.blocks.wall(3, 1, 1), 6, 0);             // x 4.5..7.5, z -0.5..0.5
        var tee = { x: 0, z: 6.5 };
        var hole = { x: 0, z: -6.5, radius: CUP };
        teeAndCup(b, tee, hole);
        return b.finish({
          tee: tee,
          hole: hole,
          powerupSpots: [{ x: 3.3, z: 3 }, { x: -3.3, z: -3 }]
        });
      }
    },
    {
      id: 'hole-3',
      name: 'Bridge over Water',
      par: 3,
      difficulty: 2,
      // A water strip across the middle, crossed on a bridge along z (the
      // palette's rails run along the deck's x-edges) or around either side.
      // The field is tiled from grass pieces around the water tile so the
      // sunken water slab stays visible.
      build: function (BG) {
        var b = new HoleBuilder(BG);
        // ground tiles: water strip x -5..5, z -2.5..2.5; grass around it
        b.add(BG.blocks.grass(16, 5.5), 0, 5.25);          // z 2.5..8
        b.add(BG.blocks.grass(16, 5.5), 0, -5.25);         // z -8..-2.5
        b.add(BG.blocks.grass(3, 5), -6.5, 0);             // x -8..-5, z -2.5..2.5
        b.add(BG.blocks.grass(3, 5), 6.5, 0);              // x 5..8, z -2.5..2.5
        b.add(BG.blocks.water(10, 5), 0, 0);               // the strip
        bounds(b);
        b.add(BG.blocks.bridge(3, 6, DECK), 0, 0);         // deck z -3..3, crossed along z
        var tee = { x: 0, z: 6 };
        var hole = { x: 0, z: -6, radius: CUP };
        teeAndCup(b, tee, hole);
        return b.finish({
          tee: tee,
          hole: hole,
          powerupSpots: [{ x: -3, z: 4 }, { x: 3, z: -4 }]
        });
      }
    },
    {
      id: 'hole-4',
      name: 'Sliding Blocks',
      par: 3,
      difficulty: 3,
      // Two blocks slide across a narrow walled corridor; time your run past.
      // Mover paths are local waypoints; the factory turns the block to face
      // along the path, so d (3) is the extent along travel (world x here)
      // and w (1) is the extent across it.
      build: function (BG) {
        var b = new HoleBuilder(BG);
        base(b);
        b.add(BG.blocks.wall(1, 1, 8), -3, 0);             // x -3.5..-2.5, z -4..4
        b.add(BG.blocks.wall(1, 1, 8), 3, 0);              // x 2.5..3.5, z -4..4
        // 5-wide corridor, 3-wide sliders: at the path ends a ~1.8-wide gap
        // opens on one side, mid-path the gaps shrink to ~1 — dodge or time it.
        b.add(BG.blocks.mover(1, 1, 3, [{ x: -0.8, z: 0 }, { x: 0.8, z: 0 }], 1), 0, 1.5);
        b.add(BG.blocks.mover(1, 1, 3, [{ x: 0.8, z: 0 }, { x: -0.8, z: 0 }], 1.4), 0, -1.5);
        var tee = { x: 0, z: 6.5 };
        var hole = { x: 0, z: -6.5, radius: CUP };
        teeAndCup(b, tee, hole);
        return b.finish({
          tee: tee,
          hole: hole,
          powerupSpots: [{ x: -2, z: 4.5 }, { x: 2, z: -4.5 }]
        });
      }
    },
    {
      id: 'hole-5',
      name: 'Ramp Jump',
      par: 3,
      difficulty: 3,
      // A wall across the field: jump it on the ramps or roll around the right.
      // Ramps rise toward local +z; the ball travels toward -z, so the
      // up-ramp has rotY=PI (rises toward -z) and the down-ramp rotY=0.
      // The up-ramp's cap must reach full height before the ball's leading
      // edge (center - radius) touches the wall face, so the ramps sit at
      // z=+/-2.4 (cap edge z=0.9 vs wall face 0.5 + radius 0.35 = 0.85).
      build: function (BG) {
        var b = new HoleBuilder(BG);
        base(b);
        b.add(BG.blocks.wall(11, 1.2, 1), -2.5, 0);        // x -8..3, z -0.5..0.5
        b.add(BG.blocks.ramp(3, 3, 1.2, Math.PI), 0, 2.4);   // up-ramp, z 0.9..3.9
        b.add(BG.blocks.ramp(3, 3, 1.2, 0), 0, -2.4);        // down-ramp, z -3.9..-0.9
        var tee = { x: 0, z: 6.5 };
        var hole = { x: 0, z: -6.5, radius: CUP };
        teeAndCup(b, tee, hole);
        return b.finish({
          tee: tee,
          hole: hole,
          powerupSpots: [{ x: 5.5, z: 3 }, { x: -5, z: -3 }]
        });
      }
    },
    {
      id: 'hole-6',
      name: 'Water Island',
      par: 4,
      difficulty: 3,
      // The cup sits on an island in a square water moat; bridges lead in
      // from the tee side and the far side (both crossed along z). The field
      // is tiled from grass pieces around the moat tiles so the water shows.
      build: function (BG) {
        var b = new HoleBuilder(BG);
        // island
        b.add(BG.blocks.grass(7, 7), 0, 0);                 // x,z -3.5..3.5
        // moat ring (outer square x,z -5.5..5.5)
        b.add(BG.blocks.water(11, 2), 0, 4.5);              // near moat, z 3.5..5.5
        b.add(BG.blocks.water(11, 2), 0, -4.5);             // far moat, z -5.5..-3.5
        b.add(BG.blocks.water(2, 7), -4.5, 0);              // left moat, x -5.5..-3.5
        b.add(BG.blocks.water(2, 7), 4.5, 0);               // right moat, x 3.5..5.5
        // outer grass
        b.add(BG.blocks.grass(16, 2.5), 0, 6.75);           // z 5.5..8
        b.add(BG.blocks.grass(16, 2.5), 0, -6.75);          // z -8..-5.5
        b.add(BG.blocks.grass(2.5, 11), -6.75, 0);          // x -8..-5.5, z -5.5..5.5
        b.add(BG.blocks.grass(2.5, 11), 6.75, 0);           // x 5.5..8, z -5.5..5.5
        bounds(b);
        b.add(BG.blocks.bridge(3, 3.5, DECK), 0, 4.5);      // tee-side bridge, deck z 2.75..6.25
        b.add(BG.blocks.bridge(3, 3.5, DECK), 0, -4.5);     // far bridge, deck z -6.25..-2.75
        var tee = { x: 0, z: 7 };
        var hole = { x: 0, z: 0, radius: CUP };
        teeAndCup(b, tee, hole);
        return b.finish({
          tee: tee,
          hole: hole,
          powerupSpots: [{ x: -2.5, z: 6.5 }, { x: 2, z: -2 }]
        });
      }
    },
    {
      id: 'hole-7',
      name: 'Windmill Alley',
      par: 4,
      difficulty: 4,
      // A gated wall down the middle: windmill in the left alley, a slider in
      // the right one. Pick a side, time your run, cross at the gate.
      build: function (BG) {
        var b = new HoleBuilder(BG);
        base(b);
        b.add(BG.blocks.wall(1, 1, 5), 0, 3.5);             // central wall, z 1..6
        b.add(BG.blocks.wall(1, 1, 5), 0, -3.5);            // central wall, z -6..-1 (gate z -1..1)
        b.add(BG.blocks.wall(1, 1, 6), -5, 0);              // left alley wall, x -5.5..-4.5, z -3..3
        b.add(BG.blocks.windmill(1.6, 1.2), -2.5, 0);       // guards the left alley
        // slider across the right alley: local path, placed at its centre
        b.add(BG.blocks.mover(1, 1, 2, [{ x: -2, z: 0 }, { x: 2, z: 0 }], 1.3), 4, 0);
        var tee = { x: 0, z: 7 };
        var hole = { x: 0, z: -7, radius: CUP };
        teeAndCup(b, tee, hole);
        return b.finish({
          tee: tee,
          hole: hole,
          powerupSpots: [{ x: 2.5, z: 4 }, { x: -2.5, z: -4 }]
        });
      }
    },
    {
      id: 'hole-8',
      name: 'Zigzag',
      par: 4,
      difficulty: 4,
      // Three alternating walls; weave right, left, right between them.
      build: function (BG) {
        var b = new HoleBuilder(BG);
        base(b);
        b.add(BG.blocks.wall(10, 1, 1), -3, 3);             // from the left, z 2.5..3.5
        b.add(BG.blocks.wall(10, 1, 1), 3, 0);              // from the right, z -0.5..0.5
        b.add(BG.blocks.wall(10, 1, 1), -3, -3);            // from the left, z -3.5..-2.5
        var tee = { x: -6.5, z: 6.5 };
        var hole = { x: 6.5, z: -6.5, radius: CUP };
        teeAndCup(b, tee, hole);
        return b.finish({
          tee: tee,
          hole: hole,
          powerupSpots: [{ x: 5, z: 1.5 }, { x: -5, z: -1.5 }]
        });
      }
    },
    {
      id: 'hole-9',
      name: 'Grand Finale',
      par: 5,
      difficulty: 5,
      // Everything at once: a slider, a windmill, a water band with two
      // bridges (crossed along z), and a ramp jump over the last wall (or
      // around its right end). Ground is tiled so the water band shows.
      build: function (BG) {
        var b = new HoleBuilder(BG);
        // ground tiles: water band z -2.5..-0.5 full width; grass around it
        b.add(BG.blocks.grass(16, 8.5), 0, 3.75);           // z -0.5..8
        b.add(BG.blocks.grass(16, 5.5), 0, -5.25);          // z -8..-2.5
        b.add(BG.blocks.water(16, 2), 0, -1.5);             // the band
        bounds(b);
        // slider across the near field (local path, placed at its centre)
        b.add(BG.blocks.mover(1, 1, 2, [{ x: -6, z: 0 }, { x: 6, z: 0 }], 1.1), 0, 5);
        b.add(BG.blocks.windmill(2, 1.5), 0, 2);
        b.add(BG.blocks.bridge(3, 3.5, DECK), -4, -1.5);    // west bridge = jump lane, deck z -3.25..0.25
        b.add(BG.blocks.bridge(3, 3.5, DECK), 4, -1.5);     // east bridge = around route
        b.add(BG.blocks.wall(12, 1.2, 1), -2, -5);          // last wall, x -8..4, z -5.5..-4.5
        // Jump lane aligned with the west bridge: the ball rolls off the deck
        // straight onto the up-ramp (the ramp rises through deck level, so
        // surfaceAt hands the ball over smoothly). The up-ramp is short
        // (d=1.5) so its cap reaches full height exactly as the ball's
        // leading edge reaches the wall face (cap edge z=-4.15 = face -4.5
        // + radius 0.35). Ramps rise toward local +z; travelling -z means
        // up-ramp rotY=PI, down-ramp rotY=0 (see hole 5).
        b.add(BG.blocks.ramp(3, 1.5, 1.2, Math.PI), -4, -3.4); // up-ramp, z -4.15..-2.65
        b.add(BG.blocks.ramp(3, 2.4, 1.2, 0), -4, -6.4);       // down-ramp, z -7.6..-5.2
        var tee = { x: 0, z: 7 };
        var hole = { x: 3.5, z: -7, radius: CUP };
        teeAndCup(b, tee, hole);
        return b.finish({
          tee: tee,
          hole: hole,
          powerupSpots: [{ x: -6, z: 6.5 }, { x: 6, z: -3.5 }, { x: 0, z: -7 }]
        });
      }
    }
  ];

  BG.holes = holes;
})();
