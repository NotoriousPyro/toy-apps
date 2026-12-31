(function () {
  'use strict';

  window.RC = window.RC || {};
  window.RC.data = window.RC.data || {};

  /* Coordinates are meters on X/Z. North is -Z; east is +X.
   * A null radius marks a spawn/respawn point, not a trigger area. */
  window.RC.data.pois = {
    start: {
      id: 'start',
      x: -497,
      z: -150,
      radius: null,
      road: '1st Ave',
      lane: 'right',
      heading: 'north',
      headingVector: { x: 0, z: -1 },
      notes: 'right lane of 1st Ave (x=-500), heading north (-z), next to the park; intro plays here'
    },

    hospital: {
      id: 'hospital',
      x: -250,
      z: -308,
      radius: 14,
      road: 'Main St',
      side: 'north',
      blockCenter: { x: -250, z: -350 },
      building: { x: -250, z: -355 },
      roles: ['intro target', 'Ambulance Escort giver "Dispatch"'],
      notes: 'Main St NORTH edge at the hospital driveway (x=-250); building at (-250,-355) NORTH of Main St, canopy on the Main St side'
    },

    bank: {
      id: 'bank',
      x: -195,
      z: -126,
      radius: 8,
      road: 'x=-200',
      side: 'east',
      building: { x: -182, z: -126 },
      notes: 'town bank; its door faces west, to the road'
    },

    shop: {
      id: 'shop',
      x: -394,
      z: -120,
      radius: 10,
      road: '2nd Ave',
      side: 'east',
      building: { x: -380, z: -120 },
      notes: '2nd Ave east edge; shop building at (-380,-120), corner of 2nd Ave & South St'
    },

    blueHouse: {
      id: 'blueHouse',
      x: -150,
      z: -494,
      radius: 10,
      road: 'North St',
      side: 'south',
      building: { x: -150, z: -450 },
      notes: 'North St south edge; blue house at (-150,-450), across town from the corner shop'
    },

    station: {
      id: 'station',
      x: -506,
      z: -450,
      radius: 10,
      road: '1st Ave',
      side: 'west',
      building: { x: -535, z: -450 },
      notes: '1st Ave west edge; station building at (-535,-450) with tracks, west edge outside the grid'
    },

    airport: {
      id: 'airport',
      x: 4,
      z: 400,
      radius: 12,
      road: 'N15-N24',
      side: 'east',
      building: { x: 30, z: 400 },
      notes: 'east edge of the airport access road (edge N15-N24); terminal at (30,400), runway at z=468..492'
    },

    clinic: {
      id: 'clinic',
      x: 96,
      z: -450,
      radius: 10,
      road: 'x=100',
      side: 'west',
      building: { x: 60, z: -450 },
      notes: 'x=100 road west edge; clinic building at (60,-450)'
    },

    dealership: {
      id: 'dealership',
      x: -288,
      z: -66,
      radius: 10,
      road: 'Central Ave',
      side: 'east',
      building: { x: -256, z: -66 },
      notes: 'just south of town, east of the road that carries on from Central Ave; showroom at (-256,-66) behind the forecourt, paved drive from the road'
    },

    garage: {
      id: 'garage',
      x: -290,
      z: -22,
      radius: 10,
      road: 'Central Ave',
      side: 'east',
      building: { x: -279, z: -22 },
      notes: 'next to the dealership lot, on the same road; garage at (-279,-22), paved drive from the road'
    },

    cashAndCarry: {
      id: 'cashAndCarry',
      x: -306,
      z: -153,
      radius: 10,
      road: 'Central Ave',
      side: 'west',
      building: { x: -317, z: -150 },
      notes: 'Central Ave west edge, between two houses; the corrupt shop that buys stolen goods, its door at (-312.9,-153.3) inside the radius'
    },

    questMarkers: {
      trigger: 'stop',
      belowKmh: 5,
      onlyOneActive: true,
      initialTiming: 'after intro',
      initialGivers: ['shop', 'station', 'hospital'],
      destinationTiming: 'when its quest starts',

      quests: {
        specialDelivery: {
          title: 'Special Delivery',
          giver: 'shop',
          giverName: 'Mara at the corner shop',
          destination: 'blueHouse'
        },
        stationFare: {
          title: 'Station Fare',
          giver: 'station',
          giverName: 'Alex at the station',
          destination: 'airport'
        },
        ambulanceEscort: {
          title: 'Ambulance Escort',
          giver: 'hospital',
          giverName: 'Dispatch at the hospital',
          destination: 'clinic'
        }
      },

      markers: [
        {
          quest: 'specialDelivery',
          role: 'giver',
          poi: 'shop',
          x: -394,
          z: -120,
          radius: 10,
          notes: '2nd Ave east edge; shop building at (-380,-120), corner of 2nd Ave & South St'
        },
        {
          quest: 'specialDelivery',
          role: 'destination',
          poi: 'blueHouse',
          x: -150,
          z: -494,
          radius: 10,
          notes: 'North St south edge; blue house at (-150,-450), across town from the corner shop'
        },
        {
          quest: 'stationFare',
          role: 'giver',
          poi: 'station',
          x: -506,
          z: -450,
          radius: 10,
          notes: '1st Ave west edge; station building at (-535,-450) with tracks, west edge outside the grid'
        },
        {
          quest: 'stationFare',
          role: 'destination',
          poi: 'airport',
          x: 4,
          z: 400,
          radius: 12,
          notes: 'east edge of the airport access road (edge N15-N24); terminal at (30,400), runway at z=468..492'
        },
        {
          quest: 'ambulanceEscort',
          role: 'giver',
          poi: 'hospital',
          x: -250,
          z: -308,
          radius: 14,
          notes: 'same marker as the HOSPITAL intro target'
        },
        {
          quest: 'ambulanceEscort',
          role: 'destination',
          poi: 'clinic',
          x: 96,
          z: -450,
          radius: 10,
          notes: 'x=100 road west edge; clinic building at (60,-450)'
        }
      ]
    },

    respawns: [
      {
        id: 'respawn1',
        x: -497,
        z: -250,
        radius: null,
        placement: 'stationary, wanted level cleared',
        notes: 'parked in the right lane of 1st Ave, quiet residential street'
      },
      {
        id: 'respawn2',
        x: 103,
        z: 0,
        radius: null,
        placement: 'stationary, wanted level cleared',
        notes: 'right lane of the x=100 country road, empty farmland'
      }
    ],

    onFootQuest: {
      title: 'Corner Store Run',
      onFootOnly: true,
      store: {
        poi: 'shop',
        role: 'pickup',
        radius: 6,
        notes: 'pickup marker references the existing shop POI (-394,-120, 2nd Ave east edge, corner of 2nd Ave & South St); radius 6 m chosen on foot: the driving quest markers are 10-14 m car-sized stop targets, while on foot the player walks up to the shop, so the trigger sits inside the POI radius (10 m) but stays forgiving'
      },
      dropOff: {
        poi: 'station',
        role: 'dropOff',
        radius: 6,
        notes: 'drop-off marker references the existing station POI (-506,-450, 1st Ave west edge); same 6 m on-foot derivation as the store pickup, inside the POI radius (10 m)'
      }
    }
  };
}());
