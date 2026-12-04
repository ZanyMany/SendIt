# Movement: why the body froze, and how it moves now

## 1. Diagnosis

The climber is an XPBD ragdoll. A limb on a hold has a muscle, a root-to-hold distance constraint. Its rest length `tl`
changes at a limited speed and its force is capped by a strength budget. The only thing that ever changes those rest
lengths is the **body goal** (`Game.intent()` → `Climber.bodyTarget`): each tick every attached muscle moves toward the
length that puts the hips at the goal. With no goal, `tl` stays where it is, and the attached limbs become fixed-length
struts.

The code had no awaited animations, input locks, blocking calls or a paused simulation, and physics and rendering never
stopped. The freezes came from the body goal. `intent()` returned a goal in only three situations:

- a body drag was in progress
- a throw was in progress
- a reached-for point was past full reach (`d > hi − 3`, the overreach lean)

Everything else returned `null`. That caused the following.

| What the player saw | Cause in the code |
|---|---|
| Moving a hand or foot to a hold within reach: the body hangs still while the limb moves alone | No goal, so every `tl` is frozen. Only the drive force's reaction nudges the body. |
| Body stops dead the moment a reaching hand grabs | `grab` → no limb past reach → `intent()` returns `null` → the goal is dropped mid-motion and the muscles freeze wherever they are. |
| Releasing a body drag stops the body short of where it was dragged | `dropBody` → `goal = null` the same tick. |
| A lean switching on or off with a jolt | The overreach lean was all-or-nothing at a hard threshold (`d > hi − 3`). |
| A limb "snapping" onto a hold, then everything stopping | A grab was accepted up to `hold size + 8 cm` away, and `attach` pinned the end to the hold in one tick: jumps of 8–12 cm (measured). |
| A targeted reach giving up after a fixed time | A fixed 1.1 s timeout, then return. |
| A foot slipping the instant it landed during a body move | At attach the knee kept its swing momentum and yanked the pinned foot off through the shin. |
| Visible hitching at refresh rates other than 60 Hz | Render drew the last 60 Hz physics state, with no interpolation. |

## 2. The movement model now

One continuous simulation, one place that decides what the body wants. Input only ever sets intentions: a drag
point, a target hold, a body drag. Nothing positions a body part directly.

**Body goal, every tick, while anything is moving** (`Game.intent`):

```
goal = base + lean
  base  = the body drag point, or the persistent pose (where the body was or was last heading)
  lean  = Σ over every limb that is moving:
            hand: follow·(reach) for any reach up or across (the shoulder goes with the hand)
                  + assist·(part of the reach beyond a comfortable 74 %)
                  + everything past full reach (up to leanMax)
            foot: assist + past-full-reach part
          + weight shift over the standing foot while the other foot is off
  twist = torso rotation into a sideways reach
```

- The reach is measured from where the limb's root is in the **base pose**, not where the lean has already taken it. The
  lean therefore converges exactly on the position where the limb can reach, instead of always stopping a few cm short.
- The lean is low-pass filtered (τ = 0.11 s), so it never jumps.
- `feasible()` still projects the goal into what the attached limbs can physically do.
- **No abrupt end.** When a limb lands, the body position the move produced becomes the pose, so the body doesn't snap
  back and keeps its momentum. It only does this once no other limb is still moving, so two limbs can move together
  without stealing each other's lean. After any move the goal persists until the body has arrived and slowed
  (≤ `posture.settle` s). Only then are the muscles left holding their lengths, which is the stable resting state the
  routes were calibrated on.
- **Several limbs at once.** Every moving limb adds its own lean, and every attached muscle tracks the one goal. There's no
  queue or lock. A second limb can be sent while the first is still travelling.

**Limb motion** stays physics-driven: a speed- and acceleration-limited muscle drive pulls the end toward the drag point
or target hold, and its reaction acts on the root.

- **Arrive, don't snap.** A limb takes a hold only when its end is within 2.5 cm of the grip (`input.arrive`). Released
  near a hold, it carries on onto it under its own drive.
- **Landing absorbs the swing.** The knee or elbow ends up moving with the rest of the limb. A shin pulling on a foot
  only lifts it once the leg is nearly straight.
- **No fixed durations.** A targeted reach keeps going while it makes progress, or while the body is still swinging or
  shifting. It gives up only once a settled body has stopped getting closer for 0.4 s (3 s at most). It then goes back
  to its previous hold.
- **Redirect:** tap another hold mid-move. **Cancel:** tap empty wall or press Esc; the limb returns to its hold.
  **Release:** drag the limb off and let go in empty space.

**Rendering is decoupled:** the 60 Hz physics state is interpolated between the last two ticks for every rendered
frame.

## 3. What emerges

None of these are animations. They come from the goal, the muscles and the constraints together:

- **Shoulder and hips follow a reach.** At full arm's length the hips go with the hand; a long reach is a lean.
- **Weight transfer.** A foot coming off moves the hips over the other foot. When it lands, the stance it produced is
  kept.
- **Torso rotation.** The torso turns into sideways reaches, and the core uprights it under load.
- **Swing.** Letting go with one hand on an overhang drops the body into a straight-arm hang, and it swings. A one-arm
  lock-off is beyond an arm's 0.9 BW budget, so the physics refuses it.
- **High steps, flags, drop-knees and heel hooks** work as before: the leg budgets decide what a foot above or below the
  hip can push or pull.
- **Stamina:** leaning past full reach costs energy (`overreachCost`), every repositioning costs `moveCost`, and pump
  and strength follow the measured loads. None of it pauses the body.

## 4. Tuning

All values are in `SI.CFG.posture` (`js/config.js`): `follow`, `comfort`, `assist`, `twist`, `footShift`, `shiftMax`,
`tau`, `settle`, `upright`, `stall` and `maxReach`, plus `input.arrive`.
