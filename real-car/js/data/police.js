/* Real Car — police tuning data.
 *
 * RC.data.police = { maxStars, triggers, pursuitOverLimitKmh,
 *   escapeDistance, escapeTime, bustedFine, respawnPolicy }
 *
 * Pure data, classic script, self-registers on window.RC. No THREE, no DOM.
 * Units: distances in meters, times in seconds, speeds in km/h where a
 * field name says Kmh, money in in-game dollars.
 *
 * Trigger thresholds define eligible events. Minor offences also need
 * visual evidence. Gunfire heard without a sighting records a scene only.
 * Serious assaults keep their separate response thresholds.
 *
 * pursuitOverLimitKmh: cruiser target speed = the road class limit plus
 * this many km/h, an array indexed by stars minus one, so pursuit is
 * proportionate to the wanted level: at 1 star the margin is 0
 * (containment — cruisers hold the limit, so a legal-limit driver is
 * followed but not closed on, and a speeder opens the escape distance),
 * at higher stars the margin grows so cruisers close on a legal-limit
 * driver; driving faster than limit plus margin still escapes.
 * response.escapeSeconds: one star goes after this long with nobody
 * recognising the player, by stars, however near the patrols are.
 * escapeDistance: how near a cruiser counts as having reached the scene.
 * bustedFine: in-game dollars charged when the player is Busted.
 * Busted = fine + respawn, non-graphic.
 * respawnPolicy: on Busted, place the car at the nearest respawn spot
 * from RC.data.pois.respawns to where the chase ended, stationary, with
 * the wanted level cleared (map POI table).
 */
window.RC = window.RC || {};
RC.data = RC.data || {};

RC.data.police = {
  maxStars: 5,
  ordinaryStars: 3,
  response: {
    tactical: 4, air: 4, military: 5,
    assaults: 3, assaultWindow: 35,
    escapeSeconds: [15, 25, 35, 50, 65]
  },
  speedLimitsKmh: {
    street: 50,
    arterial: 50,
    country: 80,
    highway: 100,
    ramp: 40
  },
  evidence: {
    policeM: 48, civilianM: 24, hearingM: 55,
    repeatM: 42, memorySeconds: 24, duplicateSeconds: 0.18,
    speedingSuspicion: 0.45, callDelay: 3.5, minimumDelay: 1.8
  },
  triggers: [
    { event: 'speeding', threshold: { overLimitKmh: 20 } },
    { event: 'collision', threshold: { impactKmh: 25 } },
    { event: 'burglary', threshold: {} },
    { event: 'carTheft', threshold: { parkedCar: true } },
    { event: 'personHarm', threshold: {
      confirmedHit: true,
      officerVictimInstant: true, officerVictimStars: 2,
      policeNearInstant: true, policeNearRadiusM: 25,
      manyWitnesses: 3, manyWitnessesStars: 2
    } },
    { event: 'carJacking', threshold: { movingCar: true } },
    { event: 'shooting', threshold: {
      witnessRadiusM: 25,
      lingerRadiusM: 30, lingerSeconds: 20,
      continuedShots: 3, continuedSeconds: 12
    } }
  ],
  pursuitOverLimitKmh: [0, 15, 30, 35, 40],
  escapeDistance: 150,
  escapeTime: 15,
  bustedFine: 100,
  respawnPolicy: {
    strategy: 'nearest',
    source: 'RC.data.pois.respawns',
    stationary: true,
    wantedLevelCleared: true
  }
};
