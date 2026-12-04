# Send It

A physics bouldering game for phone and desktop browsers. Puppet a ragdoll climber up twelve graded problems (V0–V7) on a gym wall with slabs, overhangs, a roof and bolt-on volumes.

## Play

Open `index.html` in any browser. There's no build step and no dependencies, and it works from `file://` and on GitHub Pages. It's made for touch, multi-touch included, and a mouse works too.

- **Pick a limb:** tap a hand or foot (it keeps holding), tap the limb pad in the corner, or press Q / W for the left / right hand and A / S for the left / right foot (Esc clears). The selected limb glows yellow. Where limbs overlap, such as matched hands, tap again to cycle between them.
- **Move it:** tap a hold and the selected limb reaches for it, or drag the limb and release on a hold. Only the limb you picked moves, toward the hold you aimed at. If it can't get there you see "out of reach" and nothing lets go. Reach, balance, grip and stamina still decide whether the move works.
- **Change your mind:** while a limb is on its way, tap another hold to redirect it, or tap empty wall (or press Esc) to cancel; it goes back to its hold. To let go of a hold on purpose, drag the limb off and release in empty space.
- **Move your body:** drag the torso. Standing up on your feet is how you gain height, because legs are far stronger than arms.
- **Throw:** flick a hand and let go to throw it. Push with the body as you flick to dyno. Nothing homes in, so aim.
- **Send:** match both hands on the TOP hold.
- **Keys:** R restarts, D toggles the physics debug overlay. `?p=N` opens problem N.

## What the physics models

- **Load rings.** Every hand and foot measures the force going through it, and the ring shows how close it is to slipping. Slipping is progressive: the ring shakes before the hand goes.
- **Hold direction.** Every hold has a pull direction:
  - Jugs hold almost any way.
  - Crimps and slopers want you to pull down, with your hips under them.
  - Underclings want your body above them.
  - Sidepulls want you to lean away.
- **The whole body moves.** While a limb travels the shoulders, torso and hips go with it, weight shifts over the standing foot, and the body settles into the new stance when the limb lands. Several limbs can move at once. Nothing teleports or plays a canned animation (see `docs/MOVEMENT.md`).
- **Wall angle.** It changes everything. On overhangs part of your weight pulls you off the wall, so you need incut holds and core tension to keep your feet on. On slabs the wall carries you: smear, stand tall, and you can let go with your hands.
- **Stamina.** Energy drains with hard work and comes back on good rests. Pump builds in each forearm on small holds, and you clear it by shaking out a free arm or hanging on straight arms on a jug. When you're tired your limbs tremble and get weaker.

## Code

| Path | What it is |
|---|---|
| `js/config.js` | Every tunable number |
| `js/holds.js` | Hold types |
| `js/wall.js` | Wall profile and volumes |
| `js/routes.js` | Problems |
| `js/climber.js` | XPBD ragdoll with force-budgeted muscles |
| `js/contact.js` | Grip, slipping and the hidden wall-normal statics |
| `js/stamina.js` | Energy and pump |
| `js/game.js` | State machine and the player-intent API |
| `js/camera.js`, `js/render.js`, `js/input.js`, `js/hud.js`, `js/debug.js`, `js/main.js` | Camera, rendering, input, HUD, debug overlay and main loop |
| `docs/AUDIT.md` | Audit of the original build and the design |
| `docs/MOVEMENT.md` | The movement model: why the body used to freeze, and how it moves now |
| `docs/TESTING.md` | How the physics and routes are tested |

## Tests

`npm test` runs the physics scenario suite and replays a sending beta for every route, headless in Node with no dependencies. See `docs/TESTING.md`.

Best attempts and flashes are saved in the browser's localStorage.
