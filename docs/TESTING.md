# Testing Send It

The physics is DOM-free, so the game modules load straight into Node. Everything below drives the game through the same
intent API the pointer input uses: `grabLimb / moveLimb / dropLimb` for a hand or foot, and `grabBody / moveBody /
dropBody` for the hips. Nothing teleports the climber. Nothing needs installing.

```
npm test               # scenarios + route betas (exit code 1 on any failure)
npm run scenarios      # one line per scenario
npm run betas          # replay the stored beta of every route
npm run solve          # search for betas from scratch (slow-ish, ~1 min)
npm run playtest       # optional: real browser playtest (needs Playwright + Chromium)
```

## 1. Physics scenarios: `tests/scenarios.js`

Twenty lab walls, each with an expected outcome (`EXPECT` in the file). These are the calibration targets for the
"middle ground" difficulty: easy terrain feels easy, bad positions are punished gradually, and nothing is a coin flip.

| # | Scenario | Expected |
|---|---|---|
| 01 | Vertical jugs, a full climb with good footwork | sends |
| 02a / 02b | Slab, both hands off: standing tall / crouched with the hips out | stays on / falls |
| 03a / 03b / 03c | 30° overhang with feet / feet cut, and a 70° roof with feet on | holds; feet-cut costs clearly more energy; roof feet stay on through tension |
| 04 | 75 cm static reach | possible |
| 05a / 05b | One-arm hang, no feet, on a jug / on a crimp | several seconds / under 2 s |
| 06 | One crimp plus two good feet | holdable (≥ 10 s) |
| 07a / 07b | Two crimps with feet for 15 s / with the feet cut | holds but pumps / a few seconds |
| 08a / 08b | Slopers with the hips under / swung out | holds / fights you (pump or slip) |
| 09 | Flick a hand to a hold beyond static reach | caught |
| 10 | 90 cm two-hand dyno | caught |
| 11 / 11b / 11c | Rest on jugs with good feet / on crimps / shake out one arm | energy recovers / pump stays high / that arm's pump clears |
| 12 | Moves when exhausted | still possible, with tremor |

`node tests/scenarios.js 07` runs one scenario with full detail: per-limb load/cap, ratio and slip meter, and the
hidden out-of-plane forces H and N.

## 2. Routes: `tests/betas.js` and `tests/solve.js`

Every problem in `js/routes.js` has a stored beta, a list of moves, that **sends** under the current physics:

```
LH6 / RH6 / LF6 / RF6   move that limb to hold 6 (the bot first shifts the body like a player would)
UP[dy] / UV[dy]          stand up dy cm (default 40), centred over the feet / straight up
TL6 / TR6 / DY6          throw the left / right hand, or both (a dyno), at hold 6
W                        wait a second
```

`node tests/betas.js [i] [-v]` replays the betas and prints the time, the lowest energy, the peak pump and the **strain**
(seconds a hand spent above half its grip capacity). `BETA='UP LH6 ...' node tests/betas.js 3 -v` tries your own
sequence. `TRACE=<token index>` prints every few ticks of one move.

`tests/solve.js` finds betas from scratch: a beam search over those move tokens, where each candidate is actually climbed
on a snapshot of the game. Static moves are preferred, and throws are used only when needed.
`NOTHROW=1 node tests/solve.js 10` proves Leap of Faith can't be done statically.

### Grades

Grades are set from what the physics measures on each route's beta, not from the hold labels. The rough difficulty is
D = strain + 2 · peak pump + (100 − lowest energy) / 15:

| Grade | Route | Style | D |
|---|---|---|---|
| V0 | Warm Welcome | vertical jugs | 0.2 |
| V1 | Pinch Me | pinches | 2.4 |
| V1 | Glass Slab | −16° slab, volumes, smears | 3.5 |
| V2 | The Bulge | bulge with volumes | 3.5 |
| V2 | Sidewinder | sidepulls, body position | 4.3 |
| V3 | Crimp Line | crimps | 5.6 |
| V3 | Cave Jugs | 35° power endurance | 4.5 (energy-bound) |
| V4 | Underworld | 15° underclings | 6.1 |
| V5 | Roof Rat | 60° roof and lip | 6.7 |
| V5 | Slopes | slopers, hips under | 8.4 |
| V6 | Leap of Faith | needs a dyno (no static beta exists) | skill, not D |
| V7 | The Crux | slab into a 26° overhang, poor holds | 15 |

When you change the physics, run `npm test`. If a beta breaks, `node tests/solve.js <i> 10` usually finds a new one.
If it can't, the route has become impossible, so fix the layout rather than the test.

## 3. Debug mode

Press **D** or open `index.html?debug`. It shows:

- hold pull direction and usable cone, limb reach disks
- contact forces, with load / cap / ratio / slip per limb
- centre of mass, body goal and foot line
- out-of-plane H and N

A side panel has sliders for the important parameters in `js/config.js` (`SI.CFG`), applied live, plus a button
that copies the tuned values. `?p=N` opens problem N directly.

## 4. Browser playtest: `tests/playtest.js`

This uses the Playwright and Chromium preinstalled in the dev container; they aren't a game dependency. It runs on a
1280×800 desktop and a 390×844 touch phone. On each it:

1. plays Warm Welcome with real mouse drags, picking each limb on screen, dragging it onto the hold and dragging the
   torso to stand up
2. requires a send with no console errors
3. screenshots the slab, bulge, roof, cave and crux walls

Two input bugs were found this way that the headless tests couldn't see:

- The follow camera slid the wall under the pointer mid-drag. The frame now holds still while you drag.
- Hands matched above the head couldn't be picked, because the torso won the pick.
