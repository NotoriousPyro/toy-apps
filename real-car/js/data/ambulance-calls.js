/* Real Car — where ambulance calls are (pure data).
 *
 * RC.data.ambulanceCalls = [{ id, area: 'town'|'country', place,
 *   stop: { x, z },       where the middle of the ambulance comes to rest
 *   heading,              its rotation.y there (0 faces north, -Z)
 *   patient: { x, z },    where the patient lies: behind it and to its right,
 *                         the spot RC.models.patientStretcher takes them from
 *   approach: { x, z } }] in its driving lane, 30 m before the stop
 *
 * In town the stop is in the parking lane, in the country on the right-hand
 * verge, so traffic passes. Behind each stop nothing solid stands within
 * 7.5 m: no parked car, pole, tree or wall. */
window.RC = window.RC || {};
RC.data = RC.data || {};

RC.data.ambulanceCalls = [
    { id: 'c11-c12-60', area: 'town', place: 'North St',
      stop: { x: -440, z: -495.3 }, heading: -Math.PI / 2,
      patient: { x: -444.4, z: -494.4 }, approach: { x: -470, z: -498.3 } },
    { id: 'c13-c14-60', area: 'town', place: 'North St',
      stop: { x: -240, z: -504.8 }, heading: Math.PI / 2,
      patient: { x: -235.6, z: -505.7 }, approach: { x: -210, z: -501.8 } },
    { id: 'c21-c22-45', area: 'town', place: 'the west side',
      stop: { x: -455, z: -395.3 }, heading: -Math.PI / 2,
      patient: { x: -459.4, z: -394.4 }, approach: { x: -485, z: -398.3 } },
    { id: 'c41-c42-50', area: 'town', place: 'the west side',
      stop: { x: -450, z: -204.8 }, heading: Math.PI / 2,
      patient: { x: -445.6, z: -205.7 }, approach: { x: -420, z: -201.8 } },
    { id: 'c51-c52-45', area: 'town', place: 'South St',
      stop: { x: -455, z: -95.3 }, heading: -Math.PI / 2,
      patient: { x: -459.4, z: -94.4 }, approach: { x: -485, z: -98.3 } },
    { id: 'c24-c25-40', area: 'town', place: 'the east side',
      stop: { x: -160, z: -404.8 }, heading: Math.PI / 2,
      patient: { x: -155.6, z: -405.7 }, approach: { x: -130, z: -401.8 } },
    { id: 'c44-c54-50', area: 'town', place: '4th Ave',
      stop: { x: -204.8, z: -150 }, heading: Math.PI,
      patient: { x: -205.7, z: -154.4 }, approach: { x: -201.8, z: -180 } },
    { id: 'n1-n2-50', area: 'country', place: 'the road east out of town',
      stop: { x: 50, z: -294.4 }, heading: -Math.PI / 2,
      patient: { x: 45.6, z: -293.5 }, approach: { x: 20, z: -298.2 } },
    { id: 'c15-n5-80', area: 'country', place: 'the north road',
      stop: { x: -20, z: -505.6 }, heading: Math.PI / 2,
      patient: { x: -15.6, z: -506.5 }, approach: { x: 10, z: -501.8 } },
    { id: 'n5-n2-120', area: 'country', place: 'the farm road',
      stop: { x: 94.4, z: -380 }, heading: Math.PI,
      patient: { x: 93.5, z: -384.4 }, approach: { x: 98.2, z: -410 } },
    { id: 'n9-n10-50', area: 'country', place: 'the middle country road',
      stop: { x: -294.4, z: 50 }, heading: 0,
      patient: { x: -293.5, z: 54.4 }, approach: { x: -298.2, z: 80 } },
    { id: 'n13-n14-50', area: 'country', place: 'the south road',
      stop: { x: -150, z: 305.6 }, heading: -Math.PI / 2,
      patient: { x: -154.4, z: 306.5 }, approach: { x: -180, z: 301.8 } },
    { id: 'n23-n19-100', area: 'country', place: 'the far east road',
      stop: { x: 294.4, z: 0 }, heading: Math.PI,
      patient: { x: 293.5, z: -4.4 }, approach: { x: 298.2, z: -30 } },
    { id: 'n19-n17-100', area: 'country', place: 'the far east road',
      stop: { x: 305.6, z: 200 }, heading: 0,
      patient: { x: 306.5, z: 204.4 }, approach: { x: 301.8, z: 230 } }
];
