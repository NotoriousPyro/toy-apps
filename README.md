# Toy apps

Small web apps that run in the browser, one per folder. The site is at https://notoriouspyro.github.io/toy-apps/

## The apps

- **Brick Racer** (`brick-racer/`) — a top-down racing game built from studded toy bricks: 3 laps, powerups, best lap. Arrow keys or on-screen touch buttons.
- **Meal Planner** (`meal-planner/`) — plan the week's meals around the family's likes and get one combined shopping list.
- **Chore Chart** (`chore-chart/`) — share the week's chores fairly, tick them off, and let a parent approve them so pocket money counts.
- **Block Golf** (`block-golf/`) — mini golf on holes built of toy blocks.
- **Real Car** (`real-car/`) — drive and walk in a city, alone or up to four on one home network (`real-car/play-together/` has the host program). Credits: `real-car/ASSETS.md`.

Each app is a plain web page: classic scripts, no build, no server, no login. Everything saves in the browser (localStorage).

## Adding another app

1. Copy the app's folder next to the others (its `index.html` must use relative paths).
2. Put a screenshot in `img/`.
3. Add one entry to the `APPS` list in `index.html` (folder, name, picture, one line).

## Version

The number at the foot of the start page is in `version.js`. Run its test with `node --test`.

## Local check

Serve the folder and open the paths, e.g. `python3 -m http.server` then http://localhost:8000/brick-racer/

## Tests

`node --test` checks the start page, its links and the scripts. GitHub runs it for every pull request.

## Updating Real Car

`real-car/` is a copy of the game from [fair-share-example](https://github.com/NotoriousPyro/fair-share-example/tree/e63f02c24960298fcbb3d9ff6162ae70137640e6/real-car). The zips in `real-car/downloads/` are built from the same copy with `node lan-host/package.js` (the Mac ones on a Mac, which signs them), each with `QUICKSTART.md`, `ASSETS.md` and Node's licence. `real-car/play-together/` shows that quick start: change them together.
