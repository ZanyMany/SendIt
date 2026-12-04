# Send It — Audit of the original build (commit 5c616c2) and the plan

## 1. What the original game is

One file: `index.html`, 322 lines. Rendering is Canvas 2D, input is Pointer Events (touch and mouse), and there are no dependencies or build step.

| System | How it worked |
|---|---|
| Rendering | Flat plywood rectangle, T-nut dots, blue mat. The scale fit the whole problem on screen, with black bars on desktop. Holds were 2D blobs (ellipse, rounded rects) rotated to their pull angle. |
| Physics | Verlet ragdoll with 11 points: head, chest, pelvis, elbows, hands, knees, feet. Distance constraints with 12 iterations at 60 Hz. Both arms rooted at a single chest point and both legs at a single pelvis point. |
| "Muscles" | One root→hand/foot distance constraint per limb, with a **per-step force budget** for tension and compression. The correction it applies is measured as the limb's force. *This is the best idea in the codebase and it is kept.* |
| Holds | Types J/C/S/P/U/F with a pull direction, a usable-angle cosine, a grip quality and a pump cost. Feet have a friction cone. |
| Grip | ratio = load / cap. A hand released when ratio > 1 for 0.12 s, a foot when its smoothed ratio > 1 for 0.10 s. |
| Stamina | `stamina += (5 − 8·Σ hand-load·pump) · dt`. One number. |
| Routes | 8 hand-authored problems (V0–V7) on one vertical wall. |
| Camera | Static fit-to-problem. |

## 2. Measured baseline (instrumented headless runs of the original)

| Probe | Result |
|---|---|
| Hang two jugs, feet off, 5 s | stamina 100 → 95, hand ratio 0.27 |
| Hang **one** jug, feet off, 5 s | stamina 97, ratio 0.49, no slip |
| Hang **one crimp**, feet off, 10 s | **held the whole time**, stamina 57 |
| Idle on the start holds, 10 s | stamina pinned at 100 |
| Torso drag 60 cm up | pelvis moved 32 cm (capped by a reach clamp) and stopped dead when the drag ended |

## 3. Why it felt too easy

1. **The body was moved kinematically.** A torso drag, the reach lean and the auto stand-up wrote the pelvis and chest positions *and* their previous positions directly, up to 7–14 cm per frame. Afterwards `relax()` reset every tendon to its new length. Limb strength never decided whether the body could get somewhere. It only decided whether you stayed there.
2. **Auto stand-up.** Placing a foot drove the pelvis to stand on it for 1 s, with no effort from the player.
3. **Dragged limbs were weightless and instant.** IK snapped the hand to the pointer. A dragged limb had infinite mass (`w()=0`), so moving it cost nothing and could yank the body.
4. **Grip was generous.** A jug held 1.42 BW on one hand and a crimp 0.93 BW. Because arm tension was capped at 0.95 BW, a hand could almost never overload.
5. **Stamina mostly ignored technique.** It recovered at 5 %/s regardless of hold, posture or how bad the position was. Moving limbs cost nothing.
6. **A torso-uprighting hack.** `chest.x ← pelvis.x` was applied every iteration, so the torso stayed upright regardless of the forces on it.
7. **Grab radius of r + 15 cm.** Holds were "magnetic".
8. **No wall angle.** Slab, overhang and roof didn't exist, so footwork versus body tension never mattered.

## 4. Why earlier versions felt too heavy

The same architecture with higher budgets turns sluggish when you remove the kinematic shortcuts: low arm and leg budgets plus heavy Verlet damping (0.992/frame, plus a 0.12 lerp on free limbs) and no momentum. The fix isn't "more drag" or "less gravity". It is **velocity-limited muscles with realistic force caps**: you can move as fast as a person can extend their legs, but only if the limbs are strong enough to carry the load.

## 5. What works and is kept

* The force-budgeted limb constraint and the force measurement from constraint corrections.
* Directional holds: pull direction, usable cone, foot friction cone.
* The control scheme: drag hands and feet, drag the body, flick to throw, match the TOP to send.
* Route format conventions (2 start hands, 2 start feet, last hold = TOP), attempts and flash tracking, haptics, and the toast and sent overlays.
* One page that opens from `file://` and on GitHub Pages, mobile-first.

## 6. The plan

The code is split into modules (classic scripts on a shared `SI` namespace, so `file://` still works) and the physics is DOM-free, so a Node test harness can run it.

```
js/config.js   every tunable number (physics, strength, grip, stamina, camera)
js/holds.js    hold types: grip cap, direction cone, incut (out-of-plane), rest quality, visuals
js/wall.js     wall profile (angle per segment), depth, volumes, smear surfaces
js/routes.js   problems: wall profile, volumes, holds, grade, style
js/climber.js  XPBD ragdoll with a rigid torso box (shoulders/hips/head), velocity-limited
               muscles with force budgets, pins, contact forces, progressive slip
js/stamina.js  energy and per-arm forearm pump, rest detection, fatigue multipliers
js/game.js     state machine: place, step, throw/catch, fall, send
js/input.js    pointer → intents (limb drag, body drag, flick throw)
js/camera.js   follow, look-ahead, zoom-out while reaching, impulses
js/render.js   2.5D wall, volumes, holds, climber, FX
js/hud.js      HUD and menus     js/debug.js  overlay and tuning panel     js/main.js  loop
tests/         headless scenario suite and route-beta validation (Node), Playwright playtests
```

Key physics changes:

* **The body moves only through limb forces.** Player intent sets a desired hip position. Each attached limb's muscle length moves toward it at a limited contraction speed, and its force is capped by limb strength, which depends on posture: high steps are weak and a straight leg is strong. Momentum comes from that, so flicks and dynos are physical.
* **Rigid torso box** (two shoulders, two hips, head). Reaching rotates the body, and barn-doors and one-arm swings emerge.
* **XPBD compliant limbs**, so load sharing is deterministic. Legs are stiffer than arms, so good feet take weight.
* **Hidden out-of-plane axis from the wall angle.** In-plane gravity scales with cos θ. On overhangs the hands carry an outward load that only incut holds resist, and feet need core tension. On slabs feet smear and can hold you hands-free.
* **Progressive slip.** Overload builds a slip meter that drains when the load drops. The hand creeps and shakes before it lets go.
* **Stamina** = global energy (muscle work, overreach, fiddling, dynos, core tension) plus per-arm forearm pump (grip ratio relative to the hold). Recovery depends on the hold and the posture, and is fastest when shaking out a free arm.
* **Throw** = flicking a hand: the legs fire explosively in the flick direction and the hand flies ballistically. The catch is physical, with no homing.

## 7. Where it ended up

* **Wall.** The wall is built from a per-route profile of slab, vertical, overhang and roof segments. It's drawn in 2.5D: lit panels per angle, fold shadows and lip highlights, perspective side cheeks, and a kicker. Bolt-on volumes (triangle, pyramid, prism, box, wedge) have lit faces and cast shadows, and they are real contacts: feet edge on up-facing faces and smear on the others, and hands can palm them. A side-view gauge shows the angle under the climber.
* **Holds.** Each type has a recognisable shape: jug, edge, crimp, sloper, pinch, pocket, undercling and foot chip. A bolt and a chalk mark show the pull direction. Sidepulls and gastons are holds with a rotated pull angle.
* **Physics balance.** Grip is directional with a progressive slip meter. Arm pull **and push** budgets are direction-aware: you don't actively pull or shove a hold in the direction that rips it off. Legs carry the weight. Overhangs add a hidden out-of-plane load that incut holds and core tension must take. Slabs let you balance hands-free when you stand tall.
* **Stamina.** Energy covers work, core tension and fiddling. Pump is per arm and driven by grip ratio and hold type. Recovery depends on the hold and posture, and shaking out a free arm clears pump fastest.
* **Dynos.** A flick throws the hand along the flick direction, and the legs fire explosively behind it. The catch is a physical contact test with a slightly larger grab radius. There is no homing toward the hold.
* **Routes.** There are 12 problems, V0–V7, each with a style. Every one has a stored beta that sends in the simulator. Grades come from the measured strain, pump and energy on that beta (see `docs/TESTING.md`).
* **Fixes found by testing.**
  * Placing a limb teleported it onto the hold centre, which kicked the body. The limb now grabs where it lands on the hold.
  * Standing up past a jug shoved the hand off it, because the lats pushed the hand upward.
  * Feet couldn't take a normal high step.
  * The camera slid the wall under the finger during a drag.
  * Matched hands above the head couldn't be picked.
* **Testing.**
  * `npm test` runs 20 physics scenarios with expectations, plus 12 route betas.
  * `tests/solve.js` is a beta finder.
  * `tests/playtest.js` plays the game in a browser on desktop and phone.
  * Debug mode is on **D** or `?debug`, with a live tuning panel. Every number lives in `js/config.js`.
