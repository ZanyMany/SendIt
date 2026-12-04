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
npm run controls       # optional: limb-control checks in a real browser (desktop + phone)
npm run movement       # optional: whole-body movement checks in a real browser (desktop + phone)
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

Grades are set from what the physics measures on each route's beta, not from the hold labels. The figures below are for the betas re-solved under the whole-body movement model (`docs/MOVEMENT.md`); Leap of Faith's jug was raised 6 cm so it still needs a dyno. The rough difficulty is
D = strain + 2 · peak pump + (100 − lowest energy) / 15:

| Grade | Route | Style | D |
|---|---|---|---|
| V0 | Warm Welcome | vertical jugs | 1.7 |
| V1 | Pinch Me | pinches | 3.0 |
| V1 | Glass Slab | −16° slab, volumes, smears | 1.4 |
| V2 | The Bulge | bulge with volumes | 2.8 |
| V2 | Sidewinder | sidepulls, body position | 4.7 |
| V3 | Crimp Line | crimps | 5.5 |
| V3 | Cave Jugs | 35° power endurance | 4.8 (energy-bound) |
| V4 | Underworld | 15° underclings | 7.3 |
| V5 | Roof Rat | 60° roof and lip | 8.0 |
| V5 | Slopes | slopers, hips under | 8.6 |
| V6 | Leap of Faith | needs a dyno (no static beta exists) | skill, not D |
| V7 | The Crux | slab into a 26° overhang, poor holds | 9.2 |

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

## 5. Limb control: `tests/controls.js`

This runs in a real browser, with real mouse, keyboard and touch events on a desktop and a phone viewport, against a
lab wall where the left hand starts on a jug and the right hand on a crimp. Every check confirms that the limb the
player picked is the one that moved, to the hold the player aimed at, and that no other limb was substituted.

| # | Situation | Checked |
|---|---|---|
| 1 | Both hands on; pick the right hand, aim up-right | The right hand moves; the left hand and both feet stay. Tapping a hand selects it without letting go. |
| 2 | Both hands on the same hold | Tapping the other hand only selects it (with a "drag to match" hint). Dragging the selected hand onto the occupied hold matches. Tapping the stack cycles left ↔ right. The right hand leaves for its target while the left stays. |
| 3 | Both feet on; move the left foot, then the right | A step above the hips is refused ("stand up first"). After a body drag, the left foot steps and then the right, each without disturbing the others. |
| 4 | One hand on a crimp, the other on a jug | Each hand moves on purpose while the other keeps holding. |
| 5 | A hold only the right hand can reach | The left hand refuses with "out of reach" and nothing lets go. The right hand takes it. |
| 6 | A hold nobody can reach | Four refusals, no move started, every limb where it was. |
| 7 | Rapid switching | The last key or pad tap wins. A key pressed during a left-hand drag doesn't hand the move to another limb. |

How the controls resolve intent (`js/input.js`, `GP.reachFor` / `GP.dropLimb` in `js/game.js`):

- **The selection is explicit and sticky.** Tapping a limb selects it. So do Q, W, A and S (or 1–4) and the limb pad. Esc clears the selection. A tap on a limb never moves another limb.
- **The release point decides the hold.** It's the hold under your finger, not one the hand happens to pass.
- **The target is held.** The limb keeps reaching for it through its muscle, with the body helping, for as long as it gets closer or the body is still moving. If a settled body can't bring it any closer, it reports "can't reach" and returns to the hold it came from.
- **Clearly unreachable targets are refused up front** (with "out of reach", "stand up first" or "feet only"), so nothing lets go.

## 6. Whole-body movement: `tests/movement.js`

This runs in a real browser on a desktop and a phone viewport, with real key, mouse and touch input. The page records
every physics tick: hips, shoulders, torso angle, every hand and foot, and every hold. The checks are computed from that
record, so they measure what the body actually did. See `docs/MOVEMENT.md` for the model.

Every move is checked for:

- **No freeze:** while a hand or foot travels, the torso is never still (under 3 cm/s) for more than 6 ticks.
- **No dead stop:** the body never goes from moving to still in the ticks around a grab.
- **No teleport:** no hand or foot moves further in one tick than a limb can travel (7 cm).
- **Follow:** where it matters, the torso moves with the limb (torso cm per hand/foot cm).

| # | Scenario | Checked |
|---|---|---|
| 1 | Right hand moves, three limbs attached | Lands on the target, others hold, follow ≥ 0.3 |
| 2 | Left hand moves while hanging feet-off on an overhang | Lands while the body hangs and swings off the right arm |
| 3 | A foot moves with both hands on | Lands, hips shift over the standing foot (follow ≥ 0.2) |
| 4 | Target changed mid-move | Ends on the new hold, never touched the first, one continuous motion |
| 5 | Move cancelled (Esc, or a tap on empty wall) | Returns to its hold, nothing else moves |
| 6 | Two holds 15 cm apart | Travels there (no snap) in under 0.9 s |
| 7 | Long reach, beyond arm length | Caught, with the hips travelling more than 8 cm into the lean |
| 8 | Hand and foot sent one right after the other | Both moving at once (no queue), both land |
| 9 | Hips dragged | Hips move more than 10 cm, all four limbs keep their holds |
| 10 | Six moves, each started as soon as the last lands | Climbs through; no freeze, stop or jump; no frame gap over 60 ms |

Run against the previous movement code, the same test catches what was wrong:

- hands and feet snapping 8–12 cm onto holds in a single tick
- the torso barely moving during a foot move (follow 0.14 against 0.30 now)
- taps on a hold right next to the selected hand being ignored
- no redirect or cancel
- a second limb queued instead of moving with the first
