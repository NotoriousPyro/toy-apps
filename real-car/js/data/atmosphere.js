/* Real Car — atmosphere data: daylight preset, dusk preset, headlights.
 *
 * Sun azimuth is clockwise from north (-Z), with east (+X) at 90 degrees;
 * elevation is above the horizon. The angles are the rounded equivalent of
 * the daylight direction (70, 110, 45). Distances are meters and colors are
 * CSS hex values. Horizon and fog share a color so they join cleanly.
 * sky.clouds holds the sunny and the shaded side of the clouds and how solid
 * they are, 0 to 1 (js/clouds.js).
 *
 * The flat keys (sun, fog, ambient, sky) are the daylight preset, read as
 * they are by world.js (applyAtmosphere, buildSky). .dusk is a second
 * preset of the same shape for night driving; nothing reads it yet — the
 * join wiring applies a preset over the flat keys when it switches the
 * time of day. .headlights holds the lamp parameters the packed vehicle
 * models read: the spotlight color, intensity, distance and cone angle,
 * and the emissive color of the lamp meshes.
 *
 * Pure data, classic script, self-registers on window.RC. No THREE, no DOM.
 */
window.RC = window.RC || {};
RC.data = RC.data || {};

RC.data.atmosphere = {
  /* the renderer's exposure at this time of day. By day it is low, so that
     paving, walls and white cars keep their texture under a strong sun
     with little fill; dusk and night are lit for the higher one */
  exposure: 0.72,
  sun: {
    azimuthDeg: 122.7,
    elevationDeg: 52.9,
    intensity: 3.0,
    color: '#fff1de',
    /* 0.25 cleared the diagonal self-shadow stripes the 2048 map (0.13 m
       texels) left on the player car glass, but detached thin casters:
       menu tree trunks showed a bright gap to their shadows. At the 4096
       map (0.063 m texels, core.js) 0.10 keeps the glass clean and lets
       trunk shadows meet their trunks again (A/B'd against both). */
    shadowNormalBias: 0.10,
    shadowCamera: {
      left: -130,
      right: 130,
      top: 130,
      bottom: -130,
      near: 20,
      far: 320
    }
  },
  fog: {
    color: '#9ec4e4',
    near: 1e7,
    far: 2e7
  },
  ambient: {
    color: '#bfd4ee',
    /* hemisphere ground bounce: off grass, paving and earth together, or
       every wall turns green; the day cycle lerps this per preset
       (js/daycycle.js) */
    groundColor: '#5c5e48',
    intensity: 0.65
  },
  sky: {
    topColor: '#72a7d8',
    horizonColor: '#9ec4e4',
    clouds: { light: '#ffffff', shade: '#b4c6da', amount: 0.95 }
  }
};

/* Dusk preset, same shape as the daylight keys above: the sun stands just
 * above the western horizon, and the ambient carries the still-bright dusk
 * sky (a warm purple-grey at moderate strength) so the ground stays
 * readable under the purple sky instead of crashing to black — real dusk
 * keeps the ground lit by the sky. Fog and horizon share their color. */
RC.data.atmosphere.dusk = {
  exposure: 1.15,
  sun: {
    azimuthDeg: 256,
    elevationDeg: 3.5,
    intensity: 0.85,
    color: '#ffb26b',
    shadowNormalBias: 0.25,
    shadowCamera: {
      left: -130,
      right: 130,
      top: 130,
      bottom: -130,
      near: 20,
      far: 320
    }
  },
  fog: {
    color: '#7d6a86',
    near: 1e7,
    far: 2e7
  },
  ambient: {
    color: '#a894b8',
    groundColor: '#2e2a20',
    intensity: 1.7
  },
  sky: {
    topColor: '#2c3e63',
    horizonColor: '#7d6a86',
    clouds: { light: '#f0a982', shade: '#5d4f72', amount: 0.9 }
  }
};

/* Headlamp parameters for the packed vehicle models: the spotlight that
 * throws the light cone (color, intensity, distance in meters, cone
 * half-angle in radians) and the emissive color of the lamp meshes. */
RC.data.atmosphere.headlights = {
  color: '#fff2d0',
  intensity: 20,
  distance: 45,
  angle: 0.15,
  emissiveColor: '#fff6dd'
};

/* The weather (js/weather.js). Clear air has no fog at any time of day: the
 * fog in the presets above and below only carries the colour the weather
 * uses. Every other spell says how often it comes (weight), how far one sees
 * in it at its heaviest (fog, m), what it leaves of the sunlight, how grey
 * the sky turns and how hard the wind blows (m/s). Spells are in seconds: a
 * clear one between any two others, `first` at the start of a game. soak,
 * dry, settle and thaw are the seconds the ground takes to fill with water,
 * dry again, whiten and clear. */
RC.data.atmosphere.weather = {
  spells: { first: 200, clear: [200, 420], other: [50, 110], gathering: 25, clearing: 40 },
  ground: { soak: 40, dry: 150, settle: 60, thaw: 150 },
  kinds: {
    clear: { sun: 1, overcast: 0, wind: 2 },
    rain: { weight: 55, fog: { near: 80, far: 550 }, sun: 0.55, overcast: 0.75, wind: 6 },
    storm: { weight: 17, fog: { near: 60, far: 380 }, sun: 0.3, overcast: 1, wind: 14 },
    fog: { weight: 20, fog: { near: 20, far: 130 }, sun: 0.5, overcast: 0.5, wind: 1 },
    snow: { weight: 8, fog: { near: 40, far: 300 }, sun: 0.7, overcast: 0.7, wind: 3 }
  }
};

/* Night preset, same shape as the daylight and dusk keys above: the sun
 * is below the horizon and almost out, and the ambient is a moon floor —
 * deep blue but strong enough that the road edge, the grass and your own
 * car stay visible away from street lamps (real night is dark, not
 * blind); street lamps and headlights read on top of it. Fog and horizon
 * share their color again. The groundColor is near black: up-facing
 * grass and road keep the sky light and their measured night visibility,
 * while vertical walls lose the day-green bounce they used to get from
 * below. Read by the day cycle module (js/daycycle.js). */
RC.data.atmosphere.night = {
  exposure: 1.15,
  sun: {
    azimuthDeg: 256,
    elevationDeg: -8,
    intensity: 0.10,
    color: '#8fa8d8',
    shadowNormalBias: 0.25,
    shadowCamera: {
      left: -130,
      right: 130,
      top: 130,
      bottom: -130,
      near: 20,
      far: 320
    }
  },
  fog: {
    color: '#0e1626',
    near: 1e7,
    far: 2e7
  },
  ambient: {
    color: '#5d6f96',
    groundColor: '#05070c',
    intensity: 2.2
  },
  sky: {
    topColor: '#050a18',
    horizonColor: '#0e1626',
    clouds: { light: '#2a3550', shade: '#141c30', amount: 0.8 }
  }
};

/* Day cycle timing for the day cycle module (js/daycycle.js). The cycle
 * runs day -> evening -> night -> day; each leg holds its state for the
 * given seconds and every transition between neighbors takes
 * transition seconds, blending all channels so nothing pops. The day
 * state is the flat keys above, evening is the .dusk preset, night is
 * the .night preset. Times in seconds; the clock starts with the first
 * applied frame, so every reload plays the same timeline. */
RC.data.atmosphere.daycycle = {
  cycle: { day: 90, evening: 45, night: 60, transition: 15 }
};
