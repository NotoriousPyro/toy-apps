# Brick Racer

A top-down browser racing game built from colorful studded bricks (LEGO-like).
Drive a brick car around a brick-plate circuit for 3 laps, collect powerups,
hit walls, and beat your best lap. Made for desktop and phone.

## Open it

Double-click `index.html`, or open it in any modern browser. It works
straight from disk (`file://`): classic scripts, no ES modules, no packages,
no build, no server.

## Controls

- **Arrow keys** or **WASD** — accelerate, brake/reverse, steer
- **Phone** — on-screen touch buttons in a bar below the track (steering on the left, pedals on the right)
- **R** or the **Restart** button — restart the race
- **Enter/Space** or the **Start** button — start from the start screen

## The race

- Start screen with the controls, then a **3-2-1-GO countdown**.
- **3 laps** around the brick circuit; checkpoint gates count laps only when
  crossed in order, so cutting the infield does not count.
- The **HUD** shows race time, speed, lap x/3, best lap, and the active
  powerup with its remaining time.
- **Finish screen** with every lap time and the best lap; restart with R or
  the button.

## Powerups

Brick pickups sit on the track and respawn a few seconds after being taken:

- **Boost** (yellow B) — speed surge for 6 seconds
- **Shield** (blue S) — absorbs one wall hit (lasts 8 seconds or until used)
- **Grip** (green G) — sharper steering and less off-road penalty for 6 seconds

## The track

Brick plates with studs, colorful brick walls on both sides, a checkered
start/finish line and dashed checkpoint lines. Off the road (the grass
runoff) the car slows down; the walls bounce it back. The geometry scales
for small screens, so the road stays wide enough and the curves gentle
enough to drive comfortably on a phone.

## Files

- `index.html`, `css/style.css` — page, start/finish screens, touch controls
- `js/core.js` — canvas, game loop, input, race flow, placeholder road, HUD
- `js/car.js` — driving physics and the studded-brick car
- `js/track.js` — track geometry, brick walls, checkpoints, lap counting
- `js/powerups.js` — Boost/Shield/Grip pickups, timed effects, respawn

All scripts are classic scripts (no ES modules) sharing one global
namespace, `window.BR`, loaded in the order core, car, track, powerups.
