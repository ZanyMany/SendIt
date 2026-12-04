// Send It — every tunable number lives here. Units: cm, kg, seconds. World y points DOWN (ground at y=0, wall goes negative).
(function (SI) {
'use strict';
SI.CFG = {
  world: {
    G: 981,              // gravity (cm/s^2)
    dt: 1 / 60,          // fixed game tick
    substeps: 2,         // physics substeps per tick (120 Hz)
    iters: 10,           // constraint iterations per substep
    damping: 1.1,        // linear velocity damping (1/s) — air + joint friction
    minInPlaneG: 0.45,   // on steep roofs in-plane gravity never drops below this fraction (readability)
  },

  body: {
    // masses (kg)
    head: 5, shoulder: 11, hip: 9, elbow: 2.2, hand: 1.5, knee: 7, foot: 3.5,
    // geometry (cm)
    shoulderW: 34, hipW: 22, torso: 50, neck: 25,
    upperArm: 30, forearm: 34,   // arm reach from shoulder (to the middle of the grip) = 64
    thigh: 44, shin: 43,         // leg reach from hip = 87
    armMin: 15, legMin: 30,      // fully flexed root→end distance
    armLock: 9,                  // a hand on a hold can be pulled in to this (locked off: hand at the chest, in front of the shoulder)
    lockAbove: 6,                // how far the shoulder can rise above a hand it pulls on (deep lock-off)
    elbowSplay: 900, kneeSplay: 1100, // outward accel on elbows/knees (cm/s^2) — keeps limbs readable
    splayLoaded: 0.25,           // ...much less on a loaded limb (it would lever the end off its hold)
    jointDamp: 20,               // elbow/knee damping relative to the limb (1/s)
  },

  muscle: {
    // compliance-derived stiffness of an attached limb (force per cm). Legs stiffer => good feet take load.
    armK: 15000, legK: 42000,
    armBoneK: 32000, legBoneK: 70000, // stretch at full extension (shoulder girdle / knee) — softens catches
    // strength budgets in body weights (BW), at full energy
    armPull: 0.9,        // pulling, scaled 0.7 (locked-off) .. 1.0 (straight)
    armPushLow: 0.9,     // pressing down on a hand below the shoulder (mantle)
    armPushHigh: 0.03,   // pushing on a hand above the shoulder: muscles can't push, the arm just folds
    legPushFlexed: 0.55, // high-step: foot right under the hip
    legPushMid: 1.45,
    legPushStraight: 2.3,// skeleton carries it
    legPushAbove: 0.45,  // foot above hip level
    legPull: 0.03,       // a foot below the hip barely pulls: the leg just extends (straight leg bones still yank it)
    heelHook: 0.45,      // a foot above hip level pulling (heel/toe hook)
    // contraction speeds (cm/s of root→end length change)
    armSpeed: 75, legSpeed: 100,
    relaxSpeed: 260,     // letting a muscle lengthen passively (arms) / knees fold (legs)
    explosiveSpeed: 3.4, // multiplier during throws / fast body flicks
    explosiveBoost: 1.3, // strength multiplier while explosive
    braceLeg: 0.4,       // hip abductor/adductor strength (BW): what keeps a two-foot stance from swaying sideways
    braceArm: 0.22,      // lats/shoulder: resists barn-dooring on one hand
    braceArmPush: 0.15,  // ...but they pull the arm down far better than they push it up
    leanMax: 30,         // how far a reach can drag the body after it (cm)
    core: 0.3,          // torso uprighting torque (BW * torso length) while hanging on a hand
    coreStand: 0.7,      // ...and when standing on your feet only (balancing the upper body over the hips)
  },

  drive: {
    handSpeed: 330, footSpeed: 270,   // max speed of a dragged hand/foot (cm/s)
    handAccel: 4200, footAccel: 3200, // max accel — gives limbs weight, reaction pushes the body
    toneK: 55, toneC: 11,             // free-limb muscle tone (PD toward a relaxed pose)
  },

  grip: {
    handRadius: 8,       // extra grab radius around a hold (cm)
    footRadius: 9,
    catchRadius: 5,      // a thrown hand must pass this close
    smoothing: 0.2,      // load filter per substep (~50 ms): grip fails on sustained load, not one-frame spikes
    warn: 0.85,          // ratio where the limb starts to shake
    handSlipRate: 9,     // slip meter gain per (ratio-1) per second; 1.0 = off
    footSlipRate: 11,
    slipDecay: 2.2,
    maxSlipStep: 0.3,    // slip meter can't jump more than this per tick: a one-frame spike never pops a hold      // meter drain per second when under the limit
    smearMu: 0.9,        // rubber on plywood friction
    footTouch: 0.07,     // rubber on a hold: a light foot sticks whatever the direction
    touch: 0.06,         // any hand can hold this much (BW) in any direction: skin friction
  },

  wall: {
    hipDepthMin: 12,     // hidden hip-to-wall distance (cm) when standing tall on straight legs
    hipDepthFlex: 26,    // extra distance when legs are fully bent (sitting back)
    hipDepthArmBend: -6, // bent arms pull the chest in
    leverMin: 30,        // min hand-to-feet lever for out-of-plane statics
    incutWeight: 1.25,   // out-of-plane load multiplier = incutWeight - hold.incut
    footToeN: 0.3,       // how much negative wall-normal (toe pull) feet can produce before cutting (BW)
    noHandsGrace: 0.3,   // seconds off-balance with no hands before you peel off
  },

  stamina: {
    pumpRate: 0.11,      // forearm pump per second per unit of overload above the rest threshold
    pumpExp: 1.25,
    restThreshold: 0.32, // grip ratio (vs fresh cap) below which a forearm recovers, on a perfect rest hold (less on worse holds)
    pumpRecover: 0.07,   // recovery per second at a perfect rest
    shakeOut: 0.12,      // recovery per second shaking out a free arm (if supported)
    armWork: 4.0,        // energy/s per BW of bent-arm load
    legWork: 0.8,        // energy/s per BW on bent legs
    coreWork: 6.0,       // energy/s per BW of toe-pull tension (feet pulling into steep ground)
    overhangWork: 0.2,   // ...and this fraction of it per BW the hands hold you in against an overhang
    regen: 5.0,          // energy/s at full rest
    regenThreshold: 2.4, // total work rate above which there's no regen
    moveCost: 0.45,      // each limb repositioning
    overreachCost: 3.0,  // energy/s while straining past reach
    throwCost: 4.0,      // per throw, scaled by power
    pumpGripLoss: 0.45,  // grip cap lost at full pump
    energyGripLoss: 0.22,// grip cap lost at zero energy
    energyStrengthLoss: 0.35,
    tremor: 0.6,         // fine-control tremor at zero energy (cm)
  },

  throw: {
    minFlick: 140,       // pointer speed (cm/s) that turns a hand release into a throw
    window: 0.55,        // seconds the hand flies before it gives up
    bodyPush: 0.24,      // seconds of explosive body drive
    bodyDist: 0.18,      // cm of body drive per cm/s of flick
    maxDist: 46,
    handBoost: 0.3,      // fraction of flick velocity added to the hand at release
    aimDist: 0.2,        // the hand keeps reaching along the flick: cm per cm/s of flick speed...
    aimMax: 90,          // ...up to this far. Direction only: nothing steers toward holds.
    handSpeed: 1.6,      // thrown-hand speed/accel multiplier over a normal drag
    catchStretch: 6,     // a catch can land this far past full reach (shoulder girdle stretches, the arm takes the shock)
  },

  posture: {
    // the whole body works on every move: one hip goal every tick = pose (where you put the body) + lean (the body
    // following every moving limb) + weight shift (over the standing foot). Nothing waits for anything else.
    follow: 0.14,        // how much the shoulders/hips always go with a reaching hand (fraction of its reach)
    comfort: 0.74,       // beyond this fraction of arm/leg length the body starts helping the reach...
    assist: 0.55,        // ...taking this share of the extra distance, until full reach (then all of it, up to leanMax)
    twist: 0.32,         // torso rotation into a sideways reach (rad at full reach)
    footShift: 0.45,     // share of the way the hips move over the standing foot while the other foot is off
    shiftMax: 14,        // cm
    upright: 0.2,        // share of the torso angle the posture straightens (toward the twist) per goal update
    settle: 1.0,         // after a move the body keeps going to where it was heading for up to this long (s), then holds
    tau: 0.11,           // smoothing time constant of the lean (s): continuous, never a jump
    stall: 0.4,          // a targeted limb gives up after this long without getting closer (s)...
    maxReach: 3.0,       // ...or after this long in total
  },
  input: {
    snap: 10,            // a release/tap counts as "on" a hold within its size + this (cm)
    arrive: 2.5,         // a limb takes a hold when its end is within this of the grip (cm): it travels there, never jumps
    dragStart: 8,        // px of movement before a press on a limb lets go of its hold and starts dragging
  },
  camera: {
    viewH: 430,          // vertical cm visible on a tall screen
    minViewW: 300,       // never show less wall width than this
    follow: 3.2,         // follow responsiveness (1/s)
    lookAhead: 0.3,      // fraction of drag offset to look toward (unused while dragging: the frame holds)
    reachZoomOut: 0.08,
    dragEdge: 0.12,      // while dragging, pan only when the finger is this close (fraction of screen) to an edge
    dragPan: 2.2,        // edge-pan speed
    overview: 1.6,       // seconds showing the whole problem before following
    kick: 0.6,           // camera impulse scale on catches/slips
  },
};
})(globalThis.SI = globalThis.SI || {});
