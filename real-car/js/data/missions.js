/* Real Car — mission definitions data.
 *
 * RC.data.missions = { intro: { cards, target }, quests: [...] }
 *
 * All player texts are transcribed exactly from the canonical
 * mission-texts.md (intro cards, starter quest cards, triggers).
 * Every ref names the canonical doc, section, card and field it
 * transcribes, so each text can be traced back to its source.
 * POI ids (target, giver, destination, trigger pois) match
 * RC.data.pois. Pure data, classic script, self-registers on
 * window.RC. No THREE, no DOM.
 *
 * Flow metadata transcribes the prose rules of mission-texts.md:
 * intro flow (cards 1-3 advance on input, card 4 stays in the HUD,
 * card 5 dismiss saves and unlocks the starter quests, Continue
 * skips the intro), starter quest flow (stop below 5 km/h, one
 * quest active at a time, replayable, no fail state, restart from
 * the pause menu) and the ambulance escort rules (route hospital
 * to clinic one way, 60 m follow distance with the ambulance
 * waiting at the next turn, success = player AND ambulance inside
 * the clinic marker).
 */
window.RC = window.RC || {};
RC.data = RC.data || {};

RC.data.missions = {
  intro: {
    target: "hospital",
    continueSkips: true,
    contentRules: {
      crossfireOffScreen: true,
      distantPopsSynthesized: true,
      neverShow: ["shooter", "weapon", "gore"],
      noVoiceActing: true
    },
    cards: [
      {
        ref: { doc: "mission-texts.md", section: "Intro cards", card: "1. The yard" },
        number: 1,
        title: "The yard",
        text: "You are a teenager playing ball with friends in the yard after school. The afternoon is warm and quiet.",
        scene: "Yard, ball, friends.",
        sound: "Birds and ball bounces.",
        advance: {"by":"input","inputs":["click","tap","Space","Enter"]},
      },
      {
        ref: { doc: "mission-texts.md", section: "Intro cards", card: "2. Distant pops" },
        number: 2,
        title: "Distant pops",
        text: "Far away, sharp pops roll over the yard. Your friends freeze.",
        scene: "Same yard; source hidden.",
        sound: "Distant pops only.",
        advance: {"by":"input","inputs":["click","tap","Space","Enter"]},
      },
      {
        ref: { doc: "mission-texts.md", section: "Intro cards", card: "3. Dad is hurt" },
        number: 3,
        title: "Dad is hurt",
        text: "Dad was shot in the distant crossfire. He is in the passenger seat. Get in the car.",
        scene: "Car interior; Dad slumped, blood on his shirt.",
        advance: {"by":"input","inputs":["click","tap","Space","Enter"]},
      },
      {
        ref: { doc: "mission-texts.md", section: "Intro cards", card: "4. Hospital drive" },
        number: 4,
        title: "Hospital drive",
        text: "Drive Dad to the hospital",
        scene: "Road and hospital marker.",
        advance: {"by":"auto","when":"control-passes-to-player","staysInHud":true,"withMarker":"hospital"},
      },
      {
        ref: { doc: "mission-texts.md", section: "Intro cards", card: "5. Mission passed" },
        number: 5,
        title: "Mission passed",
        text: "You reach the hospital. Dad gets help. Mission passed.",
        scene: "Hospital entrance.",
        advance: {"by":"dismiss","when":"reaching-hospital","onDismiss":["saveProgress","unlockStarterQuests","returnToFreeRoam"]}
      }
    ]
  },
  questFlow: {
    giversAppearAfter: "intro",
    stopBelowKmh: 5,
    showOnGiverStop: ["title", "giver", "objective"],
    dismissObjectiveStartsQuest: true,
    destinationMarkerOnStart: true,
    onlyOneActive: true,
    successShowsText: true,
    successSavesCompletion: true,
    successReturnsToFreeRoam: true,
    replayable: true,
    failState: null,
    restartFromPauseMenu: true
  },
  quests: [
    {
      id: "specialDelivery",
      title: "Special Delivery",
      giver: "shop",
      giverName: "Mara at the corner shop",
      destination: "blueHouse",
      objectiveTextRef: { doc: "mission-texts.md", section: "Starter quest cards", card: "Special Delivery", field: "Objective" },
      objectiveText: "Take Mara’s package to the blue house across town. Follow the marker.",
      successTextRef: { doc: "mission-texts.md", section: "Starter quest cards", card: "Special Delivery", field: "Success" },
      successText: "Package delivered. Nice driving.",
      triggers: {
        start: { type: "stop", poi: "shop", belowKmh: 5 },
        success: { type: "stop", poi: "blueHouse", belowKmh: 5 }
      },
      rules: {
        replayable: true,
        failState: null,
        restartFromPauseMenu: true
      }
    },
    {
      id: "stationFare",
      title: "Station Fare",
      giver: "station",
      giverName: "Alex at the station",
      destination: "airport",
      objectiveTextRef: { doc: "mission-texts.md", section: "Starter quest cards", card: "Station Fare", field: "Objective" },
      objectiveText: "Drive Alex to the airport. Follow the marker and take smooth turns.",
      successTextRef: { doc: "mission-texts.md", section: "Starter quest cards", card: "Station Fare", field: "Success" },
      successText: "Alex reached the airport. Fare complete.",
      triggers: {
        start: { type: "stop", poi: "station", belowKmh: 5, picksUpPassenger: "Alex" },
        success: { type: "stop", poi: "airport", belowKmh: 5 }
      },
      rules: {
        replayable: true,
        failState: null,
        restartFromPauseMenu: true
      }
    },
    {
      id: "ambulanceEscort",
      title: "Ambulance Escort",
      giver: "hospital",
      giverName: "Dispatch at the hospital",
      destination: "clinic",
      objectiveTextRef: { doc: "mission-texts.md", section: "Starter quest cards", card: "Ambulance Escort", field: "Objective" },
      objectiveText: "Follow the ambulance to the clinic. Stay close and keep its lights in sight.",
      successTextRef: { doc: "mission-texts.md", section: "Starter quest cards", card: "Ambulance Escort", field: "Success" },
      successText: "Clinic reached. Escort complete.",
      triggers: {
        start: { type: "stop", poi: "hospital", belowKmh: 5, startsAmbulanceRoute: true },
        success: { type: "reach-with-ambulance", poi: "clinic", belowKmh: 5, requires: ["player", "ambulance"], bothInsideMarker: true }
      },
      rules: {
        replayable: true,
        failState: null,
        restartFromPauseMenu: true,
        route: { from: "hospital", to: "clinic", oneWay: true, followsConnectedRoads: true },
        followDistanceM: 60,
        ambulanceWaitsAtNextTurn: true,
        successRequiresBothInside: ["player", "ambulance"]
      }
    },
    {
      id: "cornerStoreRun",
      title: "Corner Store Run",
      giver: "shop",
      giverName: "Mara at the corner shop",
      destination: "station",
      objectiveTextRef: { doc: "mission-texts.md", section: "Additional quest briefs", card: "Corner Store Run", field: "Objective" },
      objectiveText: "Pick up Mara’s parcel on foot at the shop. Deliver it on foot at the station.",
      drivingHintRef: { doc: "mission-texts.md", section: "Additional quest briefs", card: "Corner Store Run", field: "Driving hint" },
      drivingHint: "Stop and press F or tap Exit to get out.",
      afterPickupTextRef: { doc: "mission-texts.md", section: "Additional quest briefs", card: "Corner Store Run", field: "After pickup" },
      afterPickupText: "Take the parcel to the station. Deliver it on foot.",
      successTextRef: { doc: "mission-texts.md", section: "Additional quest briefs", card: "Corner Store Run", field: "Success" },
      successText: "Parcel delivered. The station crew sends its thanks.",
      triggers: {
        start: { type: "stop", poi: "shop", belowKmh: 5 },
        pickup: { type: "foot", poi: "shop" },
        success: { type: "foot", poi: "station" }
      },
      rules: { replayable: true, failState: null, restartFromPauseMenu: true }
    },
    {
      id: "prescriptionRun",
      title: "Prescription Run",
      giver: "hospital",
      giverName: "Nurse Ada at the hospital",
      destination: "hospital",
      objectiveTextRef: { doc: "mission-texts.md", section: "Additional quest briefs", card: "Prescription Run", field: "Objective" },
      objectiveText: "Stop at the corner shop for Dad's prescription, then drive it back to the hospital. Follow the marker.",
      afterPickupTextRef: { doc: "mission-texts.md", section: "Additional quest briefs", card: "Prescription Run", field: "After pickup" },
      afterPickupText: "Take Dad's prescription back to the hospital.",
      successTextRef: { doc: "mission-texts.md", section: "Additional quest briefs", card: "Prescription Run", field: "Success" },
      successText: "Prescription delivered. Dad gets his medicine.",
      triggers: {
        start: { type: "stop", poi: "hospital", belowKmh: 5 },
        pickup: { type: "stop", poi: "shop", belowKmh: 5 },
        success: { type: "stop", poi: "hospital", belowKmh: 5 }
      },
      rules: { replayable: true, failState: null, restartFromPauseMenu: true }
    },
    {
      id: "platformLunch",
      title: "Platform Lunch",
      giver: "shop",
      giverName: "Mara at the corner shop",
      destination: "station",
      objectiveTextRef: { doc: "mission-texts.md", section: "Additional quest briefs", card: "Platform Lunch", field: "Objective" },
      objectiveText: "Take Alex's lunch to the station. Follow the marker and keep it level.",
      successTextRef: { doc: "mission-texts.md", section: "Additional quest briefs", card: "Platform Lunch", field: "Success" },
      successText: "Lunch delivered. Alex catches his train.",
      triggers: {
        start: { type: "stop", poi: "shop", belowKmh: 5 },
        success: { type: "stop", poi: "station", belowKmh: 5 }
      },
      rules: { replayable: true, failState: null, restartFromPauseMenu: true }
    },
    {
      id: "airportSupplies",
      title: "Airport Supplies",
      giver: "hospital",
      giverName: "Dispatch at the hospital",
      destination: "airport",
      objectiveTextRef: { doc: "mission-texts.md", section: "Additional quest briefs", card: "Airport Supplies", field: "Objective" },
      objectiveText: "Drive the medical case to the airport cargo desk. It is fragile, so take the smooth roads. Follow the marker.",
      successTextRef: { doc: "mission-texts.md", section: "Additional quest briefs", card: "Airport Supplies", field: "Success" },
      successText: "Case delivered. The next flight is stocked.",
      triggers: {
        start: { type: "stop", poi: "hospital", belowKmh: 5 },
        success: { type: "stop", poi: "airport", belowKmh: 5 }
      },
      rules: { replayable: true, failState: null, restartFromPauseMenu: true }
    },
    {
      id: "lostAndFound",
      title: "Lost and Found",
      giver: "station",
      giverName: "Alex at the station",
      destination: "blueHouse",
      objectiveTextRef: { doc: "mission-texts.md", section: "Additional quest briefs", card: "Lost and Found", field: "Objective" },
      objectiveText: "A girl left her violin on the train. Follow the marker to the blue house and return it.",
      successTextRef: { doc: "mission-texts.md", section: "Additional quest briefs", card: "Lost and Found", field: "Success" },
      successText: "Violin returned. She plays you a tune.",
      triggers: {
        start: { type: "stop", poi: "station", belowKmh: 5 },
        success: { type: "stop", poi: "blueHouse", belowKmh: 5 }
      },
      rules: { replayable: true, failState: null, restartFromPauseMenu: true }
    },
    {
      id: "spareKey",
      title: "Spare Key",
      giver: "shop",
      giverName: "Mara at the corner shop",
      destination: "hospital",
      objectiveTextRef: { doc: "mission-texts.md", section: "Additional quest briefs", card: "Spare Key", field: "Objective" },
      objectiveText: "Mara’s brother locked his keys in the car. Follow the marker to the hospital and give him the spare key.",
      successTextRef: { doc: "mission-texts.md", section: "Additional quest briefs", card: "Spare Key", field: "Success" },
      successText: "Key delivered. He gets the door open.",
      triggers: {
        start: { type: "stop", poi: "shop", belowKmh: 5 },
        success: { type: "stop", poi: "hospital", belowKmh: 5 }
      },
      rules: { replayable: true, failState: null, restartFromPauseMenu: true }
    },
    {
      id: "endOfShift",
      title: "End of Shift",
      giver: "hospital",
      giverName: "Nurse Ada at the hospital",
      destination: "station",
      objectiveTextRef: { doc: "mission-texts.md", section: "Additional quest briefs", card: "End of Shift", field: "Objective" },
      objectiveText: "Ada’s shift is over. Follow the marker and drop her off at the station for the train home.",
      successTextRef: { doc: "mission-texts.md", section: "Additional quest briefs", card: "End of Shift", field: "Success" },
      successText: "Ada waves from the platform. Ride complete.",
      triggers: {
        start: { type: "stop", poi: "hospital", belowKmh: 5, picksUpPassenger: "Ada" },
        success: { type: "stop", poi: "station", belowKmh: 5 }
      },
      rules: { replayable: true, failState: null, restartFromPauseMenu: true }
    }
  ]
};
