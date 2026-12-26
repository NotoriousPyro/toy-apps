# Block Golf

Mini golf in the browser where everything is built of toy blocks: bright studded
blocks, a ball that rolls and bounces like a real one, and a camera that follows
the action. No login, no server, no install — it runs offline.

## How to open it

- **Double-click `index.html`** (works straight from the file system, on a phone
  or a computer), or
- serve the folder with any static file server and open the address it gives you.

Everything the game needs is inside this folder, including the 3D library, so it
works offline. Sound starts on the first tap (browsers require a tap before
audio may play).

## What it does

- **9 holes**, easiest first, each a different idea: a dogleg, a turning
  windmill, a bridge over water, sliding blocks, a ramp jump over a wall, a
  water island, windmill alley, zigzag walls, and a grand finale with
  windmill, movers and water. Every hole can be finished.
- **1-4 players, hot-seat** on one screen: players take turns, each playing
  until their ball drops. Enter names on the setup screen (only the first is
  required).
- **Press anywhere, drag back, and release to shoot** — mouse or finger.
  The further you pull, the harder the hit; a power meter shows the
  strength. (Pressing higher up the screen leaves more room to pull back
  for a full-power shot.)
- **Scoring**: fewest strokes wins. Par is shown per hole, the scorecard
  appears after every hole, and the winner (or a tie) is announced at the end
  with a little confetti party. To-par is shown next to each total.
- **Stroke cap 10** per player per hole: at 10 the ball is picked up and the
  hole counts as 10, so a round always moves on.
- **Water and out of bounds** cost **+1 penalty stroke** and the ball goes back
  to its last dry spot. Bridges keep you dry over water.
- **Powerups** lie on the course — roll over one to collect it. Five types
  rotate across the holes so all of them appear: **Magnet** (pulls the ball
  toward the cup), **Ghost** (pass through the next wall once), **Second Try**
  (one stroke back), **Wide Hole** (a bigger cup for a while) and **Spring**
  (extra-bouncy next wall). The HUD shows the active powerup; pickups come
  back for each player's turn.
- **Sound** for hits, bounces, water, the hole and a party jingle, synthesized
  live (no audio files). The **Sound on/off** toggle on the menu is remembered
  across reloads.
- **Hole builder**: build your own hole on a 16x16 grid from grass, wall,
  water and ramp blocks — place, rotate, erase, set the tee and the hole, name
  it, save it. Saved holes are kept in the browser and survive reloads; load
  one back, play it with 1-4 players like a normal hole, or delete it. Custom
  holes get the same water and out-of-bounds penalties as the shipped ones.

## Tips

- Putts that arrive too fast lip out of the cup — soften the pull near the hole.
- The camera zooms out slightly while you drag, so long shots stay in view.
- On a phone, turn the device sideways for a wider view of the course.
