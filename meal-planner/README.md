# Meal Planner

A web page where a family plans the week's meals and gets one shopping list out of it.

## How to open

Double-click `index.html`. It opens in your browser straight from the file
(file://) — no server, no build, no install, no login.

## What it does

Four big tabs, made for phones but fine on a desktop:

- **Likes** — add the words your family likes to eat (e.g. "chicken", "peas");
  they show as chips you can remove.
- **Schedule** — tick the days and the meals (breakfast, lunch, dinner) you want
  to plan.
- **Plan** — each slot shows a meal idea that matches your likes. Tap **Yes** to
  approve it, **Undo** to take an approval back, **New idea** for a different one
  (when no unused meal is left, it says so), or **Skip**; skipped slots can be put back.
- **Shopping list** — one combined list for all approved meals, with amounts
  added up (2 onions + 1 onion = 3 onions). Tick things off as you shop.

Everything is saved in the browser (localStorage), so your likes, schedule,
chosen meals and ticked-off items are still there on the next visit.

The meal ideas come from a collection of 35 real meals (15 breakfasts, 10
lunches, 10 dinners) in `js/data.js`; the family's state lives in `js/store.js`;
the page itself is `js/app.js`.
