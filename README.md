# Toy apps

Small web apps that run in the browser, one per folder. The site is at https://notoriouspyro.github.io/toy-apps/

## The apps

- **Brick Racer** (`brick-racer/`) — a top-down racing game built from studded toy bricks: 3 laps, powerups, best lap. Arrow keys or on-screen touch buttons.
- **Meal Planner** (`meal-planner/`) — plan the week's meals around the family's likes and get one combined shopping list.
- **Chore Chart** (`chore-chart/`) — share the week's chores fairly, tick them off, and let a parent approve them so pocket money counts.

Each app is a plain web page: classic scripts, no build, no server, no login. Everything saves in the browser (localStorage).

## Adding another app

1. Copy the app's folder next to the others (its `index.html` must use relative paths).
2. Put a screenshot in `img/`.
3. Add one entry to the `APPS` list in `index.html` (folder, name, picture, one line).

## Local check

Serve the folder and open the paths, e.g. `python3 -m http.server` then http://localhost:8000/brick-racer/

## Tests

`node --test` checks the start page, its links and the scripts. GitHub runs it for every pull request.
