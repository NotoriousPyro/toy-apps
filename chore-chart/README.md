# Chore Chart

A web page where a family shares out the week's chores and the kids earn
pocket money for them.

## How to open

Double-click `index.html`. It opens in your browser straight from the file
(file://) — no server, no build, no install, no login.

## What it does

Four big tabs, made for phones but fine on a desktop:

- **Setup** — add the family members (kids and a parent) and the chores with
  how often they are needed per week and what each is worth; pick the money
  symbol.
- **Week** — the app makes a fair plan for the current week (Monday to
  Sunday): every chore appears as many times as its frequency says, spread
  over the days, and the chores are shared out so the kids' totals stay
  even. Tick a chore when it is done, swap a chore you do not want with
  another member, or tap **New plan** to re-share the open chores.
- **Earnings** — what each kid has earned this week. Money counts only once
  a parent has approved the chore.
- **Parent** — approve a ticked chore ("Done well") so the money counts, say
  "Not done well" to send it back, un-approve a mis-tap, and mark a kid's
  week as paid.

Everything is saved in the browser (localStorage), so the family, the chores,
the week's plan, ticks, approvals and paid marks are still there on the next
visit. A new week starts a fresh plan.

The family's state lives in `js/store.js`, the fair plan and chore lifecycle
in `js/plan.js`, and the page itself in `js/app.js`.
