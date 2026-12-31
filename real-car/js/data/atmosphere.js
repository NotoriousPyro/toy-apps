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
  sun: {
    azimuthDeg: 122.7,
    elevationDeg: 52.9,
    intensity: 2.2,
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
    near: 90,
    far: 420
  },
  ambient: {
    color: '#cfe4ff',
    /* hemisphere ground bounce — the day green core.js starts the light
       with, so daylight stays pixel-identical; the day cycle lerps this
       per preset (js/daycycle.js) */
    groundColor: '#4a7c3a',
    intensity: 0.9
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
    near: 60,
    far: 300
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

/* Weather states for the weather module (js/weather.js). Each state carries
 * its own fog and light, and the module blends between them over the cycle
 * below. clear repeats the daylight base keys above, so the merged base look
 * is untouched. foggy is dense haze under a dimmer, flatter sun; its fog
 * color is the horizon color again, so distant geometry dissolves into the
 * sky band with no seam (horizon and fog share a color, as above). Times in
 * seconds, colors CSS hex, distances meters. */
RC.data.atmosphere.weather = {
  cycle: { clear: 45, transition: 10, foggy: 45 },
  states: {
    clear: {
      fog: { color: '#9ec4e4', near: 90, far: 420 },
      sun: { intensity: 2.2, color: '#fff1de' }
    },
    foggy: {
      fog: { color: '#9ec4e4', near: 20, far: 130 },
      sun: { intensity: 1.1, color: '#e6e6e6' }
    }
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
    near: 40,
    far: 170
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
