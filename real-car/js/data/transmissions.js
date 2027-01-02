/* Real Car — the stock transmission of each kind of vehicle.
 *
 * RC.data.transmissions[kind] = { ratios (first to top), final, upRpm: engine
 * speed it shifts up at on full throttle, shiftTime: s a change takes }
 * kind: a profile of js/vehicle-handling.js.
 * RC.data.gearboxes: the ones the workshop sells, each made for one kind,
 * with a road and a race set of ratios, each at its price in US dollars
 * installed;
 * only a race one can be set up. Pure data.
 * A cvt box has no gears: its ratios are the two ends it moves between
 * (shortest first), cruiseRpm is what it holds under a light foot and upRpm
 * floored, and pullLimit the most of the engine's pull its belt carries. */
window.RC = window.RC || {};
RC.data = RC.data || {};
RC.data.transmissions = {
  compact: { ratios: [4.68, 2.77, 1.92, 1.44, 1.08], final: 5.0, upRpm: 5500, shiftTime: 0.25 },
  sedan: { ratios: [4.23, 2.72, 1.9, 1.41, 0.98], final: 5.0, upRpm: 5600, shiftTime: 0.25 },
  sports: { ratios: [4.48, 2.98, 2.17, 1.67, 1.33, 1.08, 0.82], final: 5.5, upRpm: 5800, shiftTime: 0.12 },
  van: { ratios: [3.62, 2.17, 1.48, 1.08], final: 4.8, upRpm: 4600, shiftTime: 0.4 },
  police: { ratios: [4.85, 2.98, 2.15, 1.62, 1.29, 0.96], final: 5.0, upRpm: 5700, shiftTime: 0.18 },
  truck: { ratios: [4.74, 2.84, 2.03, 1.58, 1.23, 0.98], final: 5.5, upRpm: 4600, shiftTime: 0.5 },
  bike: { ratios: [5.0, 2.8, 1.88, 1.41, 1.07, 0.88], final: 4.5, upRpm: 6000, shiftTime: 0.15 }
};
RC.data.gearboxes = {
  'gearbox-road-5': { kind: 'van', name: 'Road 5-speed', price: 3200,
    ratios: [3.9, 2.5, 1.8, 1.39, 1.02], final: 4.8, upRpm: 4600, shiftTime: 0.32 },
  'gearbox-race-5': { kind: 'van', name: 'Race 5-speed', price: 12500, race: true,
    ratios: [3.3, 2.43, 1.92, 1.59, 1.27], final: 5.1, upRpm: 5600, shiftTime: 0.14 },
  'gearbox-road-8': { kind: 'sports', name: 'Road 8-speed', price: 5200,
    ratios: [4.7, 3.21, 2.41, 1.91, 1.57, 1.31, 1.07, 0.86], final: 5.4, upRpm: 5800, shiftTime: 0.11 },
  'gearbox-race-8': { kind: 'sports', name: 'Race 8-speed', price: 17500, race: true,
    ratios: [4.0, 2.9, 2.25, 1.82, 1.52, 1.3, 1.12, 0.96], final: 5.7, upRpm: 6200, shiftTime: 0.06 },
  'gearbox-road-6': { kind: 'sedan', name: 'Road 6-speed', price: 3500,
    ratios: [4.3, 2.92, 2.16, 1.7, 1.36, 1.06], final: 4.9, upRpm: 5600, shiftTime: 0.22 },
  'gearbox-race-6': { kind: 'sedan', name: 'Race 6-speed', price: 15350, race: true,
    ratios: [3.6, 2.63, 2.06, 1.67, 1.4, 1.15], final: 5.3, upRpm: 6200, shiftTime: 0.1 },
  'gearbox-cvt': { kind: 'sedan', name: 'CVT automatic', price: 4500, cvt: true,
    ratios: [4.5, 0.8], final: 5.0, cruiseRpm: 2000, upRpm: 5600, shiftTime: 0, pullLimit: 0.98 },
  'gearbox-road-hatch': { kind: 'compact', name: 'Road hatch 6-speed', price: 3300,
    ratios: [4.7, 2.97, 2.15, 1.68, 1.36, 1.08], final: 5.0, upRpm: 5500, shiftTime: 0.22 },
  'gearbox-race-hatch': { kind: 'compact', name: 'Race hatch 6-speed', price: 13500, race: true,
    ratios: [3.9, 2.77, 2.14, 1.73, 1.42, 1.17], final: 5.4, upRpm: 6200, shiftTime: 0.1 }
};
