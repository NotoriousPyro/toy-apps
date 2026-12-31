/* Real Car — deterministic pedestrian clothing palettes (pure data).
 *
 * RC.data.pedestrianPalettes = [ { coat, trousers, skin }, ... ]
 * RC.data.pedestrianPalettes.assignPalette(seed) -> palette index
 *
 * One entry per clothing palette: muted coat / trousers / skin-tone
 * triples, no bright neon, so a street of pedestrians varies visually
 * without looking like a toy box. Colors are hex NUMBERS, the format
 * the character models take straight into their materials (same
 * convention as js/models/characters.js and js/models/nature.js).
 * The pedestrians module reads this list and assignPalette; nothing
 * else does.
 *
 * assignPalette is a property on the array (the same pattern as
 * RC.data.parkedCars.nearestTo): the list itself stays a plain array,
 * so index and length iteration keep working.
 *
 * Derivation rule for assignPalette(seed) (exact, re-derivable):
 * - seed may be a number or a string (a pedestrian id). A string is
 *   hashed first: h = 0, and per character h = (h * 31 + charCode) | 0;
 *   the hash is the seed. A number is used as-is (| 0). undefined or
 *   null counts as 0.
 * - rng = mulberry32(seed) and the result is
 *   floor(rng() * RC.data.pedestrianPalettes.length) — one draw, so
 *   the same seed always gives the same palette, on every load, with
 *   no runtime randomness anywhere.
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
 * Conventions (plan addenda 4/6): classic script, self-registers via
 * window.RC = window.RC || {}; RC.data = RC.data || {}; pure data and
 * pure functions only — no THREE, no DOM, no Math.random. Script
 * order never matters: nothing here touches other modules at load.
 */
window.RC = window.RC || {};
RC.data = RC.data || {};

RC.data.pedestrianPalettes = [
  { coat: 0x5b6b7a, trousers: 0x38465a, skin: 0xe8b98a },
  { coat: 0x6b5b4a, trousers: 0x2e3438, skin: 0xf2c9a0 },
  { coat: 0x4a5a4a, trousers: 0x3a3f4a, skin: 0xc98e62 },
  { coat: 0x7a6a5a, trousers: 0x4a4038, skin: 0x8d5a3b },
  { coat: 0x3f4a5a, trousers: 0x54483c, skin: 0xd9a066 },
  { coat: 0x8a7a6a, trousers: 0x2f3a45, skin: 0xf0d0b0 },
  { coat: 0x5a4a4a, trousers: 0x453e36, skin: 0xa9714b },
  { coat: 0x4f5f6f, trousers: 0x3c4048, skin: 0x6f4a2f },
  { coat: 0x6a6a5a, trousers: 0x4e4438, skin: 0x7a4f33 },
  { coat: 0x6a5a4a, trousers: 0x4a5560, skin: 0xe0ac7e },
  { coat: 0x4a4a42, trousers: 0x6a5a48, skin: 0xc98e62 },
  { coat: 0x5a4a5a, trousers: 0x3a3a42, skin: 0xf0d0b0 },
  { coat: 0x3f5a4a, trousers: 0x5a4a3a, skin: 0x8d5a3b }
];

(function () {
  /* mulberry32, the exact PRNG documented in the header. */
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* Deterministic seed -> palette index, by the exact rule in the
   * header. Pure function: same seed, same index, every load. */
  RC.data.pedestrianPalettes.assignPalette = function (seed) {
    var list = RC.data.pedestrianPalettes;
    var s = 0;
    if (typeof seed === 'string') {
      for (var i = 0; i < seed.length; i++) s = (s * 31 + seed.charCodeAt(i)) | 0;
    } else if (typeof seed === 'number') {
      s = seed | 0;
    }
    return Math.floor(mulberry32(s)() * list.length);
  };
})();
