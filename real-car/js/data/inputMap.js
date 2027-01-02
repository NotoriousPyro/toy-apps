/* Real Car — keyboard and phone touch input map.
 *
 * Key values are KeyboardEvent.code strings. PointerDrag is the road-view
 * drag gesture for a mouse or touch pointer, not a keyboard code.
 * PointerClick is a click or tap on the road view, not a keyboard code.
 * reload (R) and interact (E) are keyboard actions of the ammo and shop
 * mechanics; they have no touch rects here — the HUD creates one button
 * per action it renders, so their phone buttons belong to that HUD.
 * handbrake (Space or Shift) and horn (H) are polled straight from the raw key
 * map by the car module (js/car.js) — core.js input.state() only
 * produces steer/throttle/brake, so these never reach it. Their phone
 * buttons (handbrakeButton/hornButton below) press those same key codes
 * through the HUD, the same seam the Reload/Buy buttons use.
 * Touch rects are {x, y, w, h} normalized to the 390x844 portrait viewport
 * and measured from its top-left corner. The zones are disjoint and large
 * enough for fingers; the road view between them remains draggable.
 *
 * Pure data, classic script, self-registers on window.RC. No THREE, no DOM.
 */
window.RC = window.RC || {};
RC.data = RC.data || {};

RC.data.inputMap = {
  keys: {
    accelerate: ['KeyW', 'ArrowUp'],
    brake: ['KeyS', 'ArrowDown'],
    steerLeft: ['KeyA', 'ArrowLeft'],
    steerRight: ['KeyD', 'ArrowRight'],
    throttleUp: ['KeyW', 'ArrowUp'],      /* aircraft */
    throttleDown: ['KeyS', 'ArrowDown'],
    yawLeft: ['KeyQ'],                    /* aircraft rudder */
    yawRight: ['KeyE'],
    flaps: ['KeyG'],                      /* aircraft: up, half, full */
    camera: ['KeyZ'],
    cameraDistance: ['KeyV'],   /* near or far chase view; wheel or pinch between */
    lookAround: ['PointerDrag'],
    enterExit: ['KeyF'],
    crouch: ['KeyC'],
    fists: ['Digit1'],
    pistol: ['Digit2'],
    wheel: ['KeyQ'],          /* held: the weapon wheel */
    fire: ['Space', 'PointerClick'],
    aim: ['PointerRight'],
    reload: ['KeyR'],
    interact: ['KeyE'],
    handbrake: ['ShiftLeft', 'ShiftRight', 'Space'],
    horn: ['KeyH'],
    recover: ['KeyT'],
    pause: ['Escape'],
    mute: ['KeyM']
  },

  touch: {
    steeringLeft: { x: 0.04, y: 0.78, w: 0.20, h: 0.18 },
    steeringRight: { x: 0.28, y: 0.78, w: 0.20, h: 0.18 },
    gas: { x: 0.76, y: 0.86, w: 0.20, h: 0.10 },
    brake: { x: 0.52, y: 0.86, w: 0.20, h: 0.10 },
    cameraButton: { x: 0.76, y: 0.02, w: 0.20, h: 0.12 },
    pauseButton: { x: 0.76, y: 0.30, w: 0.20, h: 0.12 },
    enterExitButton: { x: 0.76, y: 0.44, w: 0.20, h: 0.12 },
    fireButton: { x: 0.76, y: 0.58, w: 0.20, h: 0.12 },
    muteButton: { x: 0.76, y: 0.16, w: 0.20, h: 0.12 },
    /* Left edge above the steering buttons: below the Reload/Buy stack
       and the mission pill, above the dash, clear of the map — disjoint
       from every rect above on the 390x844 reference viewport. */
    handbrakeButton: { x: 0.04, y: 0.51, w: 0.22, h: 0.07 },
    hornButton: { x: 0.28, y: 0.51, w: 0.18, h: 0.07 },
    /* On-foot movement stick zone, bottom left: outside a car one
       thumbstick replaces the four pedals (hud.js builds the stick,
       style.css shows it only on foot). The circle is sized from the
       smaller axis of this zone, so it stays round at any viewport. */
    walkStick: { x: 0.03, y: 0.78, w: 0.40, h: 0.20 },
    /* On-foot aim button, bottom right (phone): tap toggles the
       over-the-shoulder aim (weapons.js builds it). Hidden while
       driving; disjoint from fireButton (y 0.58-0.70) and the gas
       pedal (y 0.86-0.96), which never show together with it. */
    aimButton: { x: 0.76, y: 0.74, w: 0.20, h: 0.10 }
  },

  landscapeNote: 'In landscape, keep steering at bottom left, pedals at bottom right and Camera/Mute/Pause at top right. Do not rotate these portrait rects; preserve disjoint touch zones and leave the center road view draggable. Handbrake and Horn sit mid-left, above the steering zone.'
};
