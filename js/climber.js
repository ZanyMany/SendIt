// The climber: an XPBD ragdoll. Rigid torso box (two shoulders, two hips, head) + four 2-bone limbs.
// Each limb on a hold has a "muscle": a root→end distance constraint whose rest length moves at a limited
// contraction speed and whose force is capped by a posture-dependent strength budget. The body only goes where
// the limbs can push/pull it — no kinematic shortcuts. Forces through each end are measured from the constraint
// multipliers (lambda), so grip, stamina and debug all read the same real numbers.
(function (SI) {
'use strict';
const C = () => SI.CFG;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const HEAD = 0, LS = 1, RS = 2, LH = 3, RH = 4;

function Climber() { this.build(); }
const CP = Climber.prototype;

CP.build = function () {
  const B = C().body, Mu = C().muscle;
  const mk = m => ({ x: 0, y: 0, px: 0, py: 0, m, inv: 1 / m, fx: 0, fy: 0 });
  // 0 head, 1 LS, 2 RS, 3 LH, 4 RH, 5 Lelbow, 6 Lhand, 7 Relbow, 8 Rhand, 9 Lknee, 10 Lfoot, 11 Rknee, 12 Rfoot
  this.p = [mk(B.head), mk(B.shoulder), mk(B.shoulder), mk(B.hip), mk(B.hip),
    mk(B.elbow), mk(B.hand), mk(B.elbow), mk(B.hand), mk(B.knee), mk(B.foot), mk(B.knee), mk(B.foot)];
  this.M = this.p.reduce((s, q) => s + q.m, 0);
  const sw = B.shoulderW, hw = B.hipW, T = B.torso, side = (hw - sw) / 2;
  const d = (a, b) => Math.hypot(a, b);
  const rig = (a, b, len, alpha = 0) => ({ a, b, len, alpha, lam: 0 });
  this.torso = [
    rig(LS, RS, sw), rig(LH, RH, hw), rig(LS, LH, d(T, side)), rig(RS, RH, d(T, side)),
    rig(LS, RH, d(T, sw / 2 + hw / 2), 1 / 400000), rig(RS, LH, d(T, sw / 2 + hw / 2), 1 / 400000),
    rig(HEAD, LS, d(B.neck, sw / 2)), rig(HEAD, RS, d(B.neck, sw / 2)),
  ];
  const limb = (id, hand, s, root, mid, end) => {
    const b1 = hand ? B.upperArm : B.thigh, b2 = hand ? B.forearm : B.shin, bk = hand ? Mu.armBoneK : Mu.legBoneK;
    return {
      id, hand, s, root, mid, end, b1, b2, lo: hand ? B.armMin : B.legMin, min: hand ? B.armLock : B.legMin, hi: b1 + b2,
      bone1: rig(root, mid, b1, 1 / bk), bone2: rig(mid, end, b2, 1 / bk),
      limit: rig(root, end, hand ? B.armMin : B.legMin), tendon: rig(root, end, 0, 1 / (hand ? Mu.armK : Mu.legK)),
      // brace: hip abductors (opposite hip → foot) / lats (same-side hip → hand). Turns the stance into a truss
      brace: rig(hand ? (s < 0 ? LH : RH) : (s < 0 ? RH : LH), end, 0, 1 / (hand ? Mu.armK * 0.5 : Mu.legK * 0.5)), tl2: 0, bb: 0,
      hold: null, tl: 0, lam: 0, lamLo: 0, tb: 0, cb: 0,
      drag: null, thrown: 0, F: [0, 0], Fs: [0, 0], load: 0, ratio: 0, r0: 0, slip: 0, cap: 0, z: 0, sat: 0,
    };
  };
  this.L = [limb(0, true, -1, LS, 5, 6), limb(1, true, 1, RS, 7, 8), limb(2, false, -1, LH, 9, 10), limb(3, false, 1, RH, 11, 12)];
  this.bodyTarget = null; this.explosive = 0; this.reach = null; this.twist = 0;
};

// ---- geometry helpers ----
CP.mid = function (a, b) { const p = this.p; return { x: (p[a].x + p[b].x) / 2, y: (p[a].y + p[b].y) / 2 }; };
CP.hips = function () { return this.mid(LH, RH); };
CP.shoulders = function () { return this.mid(LS, RS); };
CP.com = function () {
  let x = 0, y = 0; for (const q of this.p) { x += q.x * q.m; y += q.y * q.m; }
  return { x: x / this.M, y: y / this.M };
};
CP.comVel = function (h) {
  let x = 0, y = 0; for (const q of this.p) { x += (q.x - q.px) * q.m; y += (q.y - q.py) * q.m; }
  return { x: x / this.M / h, y: y / this.M / h };
};
CP.dist = function (l) { const a = this.p[l.root], b = this.p[l.end]; return Math.hypot(b.x - a.x, b.y - a.y); };
CP.dist2 = function (l) { const a = this.p[l.brace.a], b = this.p[l.end]; return Math.hypot(b.x - a.x, b.y - a.y); };
CP.ext = function (l) { return clamp((this.dist(l) - l.lo) / (l.hi - l.lo), 0, 1); };
CP.attached = function () { return this.L.filter(l => l.hold); };
CP.hands = function () { return this.L.filter(l => l.hand && l.hold); };
CP.feet = function () { return this.L.filter(l => !l.hand && l.hold); };

// ---- set up a static start pose: hands on h[0],h[1], feet on f[0],f[1] ----
CP.place = function (h0, h1, f0, f1, env) {
  const B = C().body, p = this.p;
  const set = (i, x, y) => { p[i].x = p[i].px = x; p[i].y = p[i].py = y; };
  const ends = [h0, h1, f0, f1];
  // search for the most comfortable feasible hip position: arms long, legs mid-range, upright
  const T = B.torso, sw = B.shoulderW / 2, hw = B.hipW / 2;
  const roots = (hx, hy) => [[hx - sw, hy - T], [hx + sw, hy - T], [hx - hw, hy], [hx + hw, hy]];
  const cxm = ends.reduce((a, e) => a + e.x, 0) / 4;
  let best = null, bc = 1e9;
  for (let hx = cxm - 40; hx <= cxm + 40; hx += 2) for (let hy = Math.min(h0.y, h1.y); hy <= Math.max(f0.y, f1.y) - 10; hy += 2) {
    const rs = roots(hx, hy); let c = (hx - cxm) * (hx - cxm) * 0.03;
    for (let k = 0; k < 4; k++) {
      const l = this.L[k], d = Math.hypot(rs[k][0] - ends[k].x, rs[k][1] - ends[k].y), e = (d - l.lo) / (l.hi - l.lo);
      if (e > 0.97) c += 50 + (e - 0.97) * 500; else if (e < 0.05) c += 20 + (0.05 - e) * 200;
      c += l.hand ? (e - 0.88) * (e - 0.88) * 3 : (e - 0.5) * (e - 0.5) * 3;
      if (!l.hand && ends[k].y < hy) c += (hy - ends[k].y) * 0.05; // feet above hips
    }
    if (c < bc) { bc = c; best = [hx, hy]; }
  }
  const [hx, hipY] = best, sY = hipY - T;
  set(LS, hx - sw, sY); set(RS, hx + sw, sY);
  set(LH, hx - hw, hipY); set(RH, hx + hw, hipY);
  set(HEAD, hx, sY - B.neck);
  this.L.forEach((l, k) => {
    const r = p[l.root], e = ends[k];
    set(l.end, e.x, e.y); set(l.mid, (r.x + e.x) / 2 + l.s * 12, (r.y + e.y) / 2);
    l.drag = null; l.thrown = 0; l.slip = 0; l.hold = null;
  });
  this.L.forEach((l, k) => this.attach(l, ends[k]));
  this.bodyTarget = null; this.explosive = 0;
  // settle: let the body hang into a natural position, muscles yielding into it, then zero velocities
  for (let i = 0; i < 240; i++) {
    this.substep(1 / 120, env, true);
    for (const q of p) { q.px += (q.x - q.px) * 0.25; q.py += (q.y - q.py) * 0.25; }
  }
  for (const q of p) { q.px = q.x; q.py = q.y; }
  for (const l of this.L) { l.Fs = l.F.slice(); l.slip = 0; }
};

// pin a limb end to a contact {x,y,...}
CP.attach = function (l, c) {
  const e = this.p[l.end];
  // grab the hold where the hand/foot actually lands on it (within its rim), don't teleport the limb onto its centre:
  // a snap of a few cm stretches the bones instantly and kicks the whole body
  if (c.h) {
    const dx = e.x - c.x, dy = e.y - c.y, d = Math.hypot(dx, dy), k = d > 1e-6 ? Math.min(d, c.h.r * 0.5) / d : 0;
    c.x += dx * k; c.y += dy * k;
  }
  l.hold = c; e.x = e.px = c.x; e.y = e.py = c.y;
  // the limb's own muscles brake its swing as it lands: the knee/elbow ends up moving with the limb (halfway between a
  // still end and the root), instead of flying on and yanking the freshly placed end off with its momentum
  const m = this.p[l.mid], r = this.p[l.root];
  m.px = m.x - (r.x - r.px) * 0.5; m.py = m.y - (r.y - r.py) * 0.5;
  l.tl = clamp(this.dist(l), l.min + 0.5, l.hi - 0.3);
  l.tl2 = this.dist2(l);
  l.lam = l.lamLo = 0; l.slip = 0; l.thrown = 0; l.drag = null;
  l.Fs = [0, 0];
};
CP.detach = function (l) {
  l.hold = null; l.slip = 0; l.ratio = 0; l.load = 0; l.F = [0, 0]; l.Fs = [0, 0];
  const e = this.p[l.end]; e.px = e.x; e.py = e.y;
};

// torso tilt (rad, + = shoulders right of hips)
CP.tilt = function () { const s = this.shoulders(), h = this.hips(); return Math.atan2(s.x - h.x, h.y - s.y); };
// root (shoulder/hip) positions of a rigid upright-ish torso with the hips at t
// torso angle the posture aims for: eased toward upright, turned into a sideways reach (twist)
CP.poseAng = function () { const u = C().posture.upright; return clamp(this.tilt(), -0.5, 0.5) * (1 - u) + (this.twist || 0) * u; };
CP.poseRoots = function (t, ang) {
  const B = C().body;
  if (ang == null) ang = this.poseAng();
  const c = Math.cos(ang), s = Math.sin(ang), T = B.torso;
  const at = (ox, oy) => ({ x: t.x + ox * c - oy * s, y: t.y + ox * s + oy * c });
  const r = [];
  r[LS] = at(-B.shoulderW / 2, -T); r[RS] = at(B.shoulderW / 2, -T);
  r[LH] = at(-B.hipW / 2, 0); r[RH] = at(B.hipW / 2, 0);
  return r;
};

// project a desired hip position into the region every attached limb can actually reach
CP.feasible = function (t, from, loose) {
  const att = this.L.filter(l => l.hold), hp = this.hips();
  from = from || hp;
  const ang = this.poseAng();
  const rootAt = (l, x, y) => this.poseRoots({ x, y }, ang)[l.root];
  let tx = t.x, ty = t.y;
  // a launch (throw/dyno) aims past what the limbs can hold: they extend at full speed and momentum does the rest
  if (loose) return { x: t.x, y: t.y };
  // outer reach: intersection of disks is convex, so iterative projection is safe
  for (let it = 0; it < 12; it++) {
    let moved = false;
    for (const l of att) {
      const r = rootAt(l, tx, ty), vx = r.x - l.hold.x, vy = r.y - l.hold.y, d = Math.hypot(vx, vy) || 1, hi = l.hi - (l.hand ? 1.5 : 4);
      if (d > hi) { tx += vx * (hi / d - 1); ty += vy * (hi / d - 1); moved = true; }
    }
    if (!moved) break;
  }
  // inner limits (fully flexed limb; a shoulder can't rise through a hand it hangs from): back off along the move,
  // checked for the full move and for each axis alone (the body rarely follows a target in a straight line)
  // explosive moves (throws): momentum may carry the shoulder past a lock-off, but never through a fully folded limb
  const okAt = (x, y) => att.every(l => {
    const r0 = rootAt(l, from.x, from.y), r = rootAt(l, x, y);
    const d0 = Math.hypot(r0.x - l.hold.x, r0.y - l.hold.y), d = Math.hypot(r.x - l.hold.x, r.y - l.hold.y);
    // a hand can pass in front of the chest (mantle), so only its out-of-plane pass limit applies
    if (!l.hand && d < l.min + (loose ? 1 : 4) && d < d0 - 0.01) return false;
    return true;
  });
  const mx = tx - from.x, my = ty - from.y;
  const ok = s => okAt(from.x + mx * s, from.y + my * s) && okAt(from.x, from.y + my * s) && okAt(from.x + mx * s, from.y);
  let s = 1;
  if (!ok(1)) { let a = 0, b = 1; for (let i = 0; i < 10; i++) { const m = (a + b) / 2; if (ok(m)) a = m; else b = m; } s = a; }
  return { x: from.x + mx * s, y: from.y + my * s };
};

// ---- strength budgets (BW) for an attached limb, from posture ----
CP.budgets = function (l, strength) {
  const Mu = C().muscle, r = this.p[l.root], e = this.p[l.end];
  const ext = this.ext(l), below = e.y - r.y; // >0: end below its root
  let tb, cb;
  if (l.hand) {
    tb = Mu.armPull * (0.7 + 0.3 * ext);
    // you don't actively pull a hold in a direction that rips it off (pulling UP on a jug below your shoulder);
    // passive loads (gravity on a straight arm) still count in full
    const d = l.hold && l.hold.h ? [Math.cos(l.hold.h.a), Math.sin(l.hold.h.a)] : l.hold && l.hold.face ? l.hold.face.press : null;
    cb = below > 4 ? Mu.armPushLow * clamp((below - 4) / 20, 0.2, 1) : Mu.armPushHigh;
    l.bp = 1;
    if (d) {
      const cl = l.hold.h ? l.hold.h.T.cl : 0.6;
      // how well a force on the hand along (ux,uy) is held by this hold: 0.04 (rips it off) .. 1
      const ok = (ux, uy) => { const n = Math.hypot(ux, uy) || 1, t = clamp(((ux * d[0] + uy * d[1]) / n - cl + 0.25) / 0.45, 0, 1); return 0.04 + 0.96 * t * t * (3 - 2 * t); };
      tb *= ok(r.x - e.x, r.y - e.y);
      // pushing works the same way: pressing a jug from above is a mantle, shoving it upward just pops the hand off
      cb *= ok(e.x - r.x, e.y - r.y);
      const hp = this.p[l.brace.a]; l.bp = ok(e.x - hp.x, e.y - hp.y);
    }
  } else {
    if (below > 0) {
      const flexed = clamp(below / (l.hi * 0.55), 0, 1);
      // weak in a deep high-step, strong mid-range, skeleton when straight
      cb = ext < 0.5 ? Mu.legPushFlexed + (Mu.legPushMid - Mu.legPushFlexed) * (ext / 0.5)
        : Mu.legPushMid + (Mu.legPushStraight - Mu.legPushMid) * ((ext - 0.5) / 0.5);
      cb = Mu.legPushAbove + (cb - Mu.legPushAbove) * flexed;
      tb = Mu.legPull;
    } else { cb = Mu.legPushAbove; tb = Mu.heelHook; }
  }
  const k = strength * (this.explosive > 0 ? Mu.explosiveBoost : 1);
  return [tb * k, cb * k];
};

// ---- one physics substep ----
// env: { g(y) in-plane gravity, strength[4] multipliers, tremor (cm), speed multiplier }
CP.substep = function (h, env, settling) {
  const cfg = C(), W = cfg.world, Mu = cfg.muscle, Dv = cfg.drive, B = cfg.body, p = this.p, h2 = h * h;
  const BW = this.M * W.G, damp = Math.exp(-W.damping * h);
  const hipsNow = this.hips();
  if (this.explosive > 0) this.explosive -= h;

  // 1) muscles: budgets + contraction toward the body intent
  // the desired pose is absolute: hips at the goal, torso eased toward upright. Each muscle aims for the
  // root-to-hold length that pose needs, so holding a goal is a stable position controller (no drift).
  let roots = null;
  if (this.bodyTarget && !settling) roots = this.poseRoots(this.bodyTarget);
  const spdMul = (env.speed || 1) * (this.explosive > 0 ? Mu.explosiveSpeed : 1);
  // all muscles change length in sync so the hips travel straight toward the goal (no limb finishing early and
  // shoving the body sideways). Concentric work (arms shortening, legs extending) is speed-limited; the opposite
  // direction is just relaxing and is fast.
  let T = 0;
  const wants = [];
  for (const l of this.L) {
    if (!l.hold) continue;
    const str = env.strength ? env.strength[l.id] : 1;
    const [tb, cb] = this.budgets(l, str);
    l.tb = tb; l.cb = cb; l.bb = (l.hand ? Mu.braceArm : Mu.braceLeg) * str;
    if (!roots) continue;
    const r = roots[l.root], e = l.hold;
    const want = clamp(Math.hypot(r.x - e.x, r.y - e.y), l.min + 0.5, l.hi - 0.3);
    const dlen = want - l.tl, active = l.hand ? dlen < 0 : dlen > 0;
    const v = active ? (l.hand ? Mu.armSpeed : Mu.legSpeed) * spdMul : Mu.relaxSpeed;
    const r2 = roots[l.brace.a], dlen2 = Math.hypot(r2.x - e.x, r2.y - e.y) - l.tl2;
    T = Math.max(T, Math.abs(dlen) / v, Math.abs(dlen2) / (Mu.relaxSpeed * spdMul));
    wants.push([l, dlen, dlen2]);
  }
  const k = T > h ? h / T : 1;
  for (const [l, dlen, dlen2] of wants) {
    if (this.launch) { // explosive: every muscle at its own top speed, no waiting for the others
      const v = (l.hand ? dlen < 0 : dlen > 0) ? (l.hand ? Mu.armSpeed : Mu.legSpeed) * spdMul : Mu.relaxSpeed;
      l.tl += clamp(dlen, -v * h, v * h); l.tl2 += dlen2 * Math.min(1, Mu.relaxSpeed * spdMul * h / (Math.abs(dlen2) || 1));
    } else { l.tl += dlen * k; l.tl2 += dlen2 * k; }
  }

  // 2) external + internal drive forces
  for (const q of p) { q.fx = 0; q.fy = 0; }
  for (let i = 0; i < p.length; i++) p[i].fy += p[i].m * env.g(p[i].y);
  const sm = this.shoulders(), ax = sm.x - hipsNow.x, ay = sm.y - hipsNow.y, al = Math.hypot(ax, ay) || 1;
  const ux = ax / al, uy = ay / al; // torso axis (hips → shoulders)
  for (const l of this.L) {
    const r = p[l.root], m = p[l.mid], e = p[l.end];
    // elbows / knees splay outward (sideways relative to torso)
    const sp = (l.hand ? B.elbowSplay : B.kneeSplay) * m.m * l.s * (l.hold ? B.splayLoaded : 1);
    m.fx += -uy * sp; m.fy += ux * sp; r.fx -= -uy * sp; r.fy -= ux * sp;
    // joint friction on a loaded limb: the elbow/knee doesn't flail relative to the limb it belongs to
    if (l.hold) { const jd = B.jointDamp * m.m, vx = (m.x - m.px - 0.5 * (r.x - r.px + e.x - e.px)) / h, vy = (m.y - m.py - 0.5 * (r.y - r.py + e.y - e.py)) / h;
      m.fx -= jd * vx; m.fy -= jd * vy; r.fx += jd * vx; r.fy += jd * vy; }
    if (l.hold) continue;
    let tx, ty, K, Cd, amax, vmax;
    // a dragged limb follows the finger; a thrown hand keeps extending along the line it was flicked
    const aim = l.drag || (l.thrown > 0 ? l.aim : null);
    if (aim) {
      tx = aim.x; ty = aim.y;
      vmax = l.hand ? Dv.handSpeed : Dv.footSpeed; amax = l.hand ? Dv.handAccel : Dv.footAccel;
      if (!l.drag) { vmax *= C().throw.handSpeed; amax *= C().throw.handSpeed; }
      if (env.tremor) { tx += (Math.random() - 0.5) * env.tremor * 2; ty += (Math.random() - 0.5) * env.tremor * 2; }
      const vx = (e.x - e.px) / h, vy = (e.y - e.py) / h;
      let dvx = (tx - e.x) * 14, dvy = (ty - e.y) * 14; const dl = Math.hypot(dvx, dvy);
      if (dl > vmax) { dvx *= vmax / dl; dvy *= vmax / dl; }
      let ax2 = (dvx - vx) / h, ay2 = (dvy - vy) / h; const al2 = Math.hypot(ax2, ay2);
      if (al2 > amax) { ax2 *= amax / al2; ay2 *= amax / al2; }
      // muscle force = m*a - weight (gravity is already applied); the body feels the opposite
      const g = env.g(e.y), mx = ax2 * e.m, my = ay2 * e.m - e.m * g;
      e.fx += mx; e.fy += my; r.fx -= mx; r.fy -= my;
      continue;
    }
    // muscle tone: free limbs drift toward a relaxed pose relative to the torso
    if (l.hand) { tx = r.x + l.s * 10 - ux * 46; ty = r.y - uy * 46 + 4; }
    else { tx = r.x + l.s * 10 - ux * 78; ty = r.y - uy * 78; }
    K = Dv.toneK; Cd = Dv.toneC;
    const vx = (e.x - e.px) / h, vy = (e.y - e.py) / h;
    const fx = e.m * (K * (tx - e.x) - Cd * vx), fy = e.m * (K * (ty - e.y) - Cd * vy);
    e.fx += fx; e.fy += fy; r.fx -= fx; r.fy -= fy;
  }
  // core: an uprighting torque when supported, as a force pair perpendicular to the torso (full lever at any tilt)
  if (this.L.some(l => l.hold)) {
    const ang = Math.atan2(ax, -ay); // 0 = upright, + = shoulders right of hips
    const nx = -uy, ny = ux;          // perpendicular to the torso, pointing to its right
    const svx = (p[LS].x - p[LS].px + p[RS].x - p[RS].px) / 2 / h, svy = (p[LS].y - p[LS].py + p[RS].y - p[RS].py) / 2 / h;
    const hvx = (p[LH].x - p[LH].px + p[RH].x - p[RH].px) / 2 / h, hvy = (p[LH].y - p[LH].py + p[RH].y - p[RH].py) / 2 / h;
    const om = ((svx - hvx) * nx + (svy - hvy) * ny) / al;     // angular velocity
    // standing on your feet alone the hip extensors/core carry the whole upper body
    const lim = (this.L[0].hold || this.L[1].hold ? Mu.core : Mu.coreStand) * BW;
    const f = clamp(-(ang * 2.2 + om * 0.25) * lim, -lim, lim) / 2;
    p[LS].fx += nx * f / 2; p[LS].fy += ny * f / 2; p[RS].fx += nx * f / 2; p[RS].fy += ny * f / 2;
    p[LH].fx -= nx * f / 2; p[LH].fy -= ny * f / 2; p[RH].fx -= nx * f / 2; p[RH].fy -= ny * f / 2;
  }

  // 3) integrate
  for (const l of this.L) { const e = p[l.end]; e.inv = l.hold ? 0 : 1 / e.m; }
  for (const q of p) {
    if (!q.inv) continue;
    const vx = (q.x - q.px) * damp, vy = (q.y - q.py) * damp;
    q.px = q.x; q.py = q.y;
    q.x += vx + q.fx * q.inv * h2; q.y += vy + q.fy * q.inv * h2;
  }
  for (const l of this.L) if (l.hold) { const e = p[l.end]; e.x = e.px = l.hold.x; e.y = e.py = l.hold.y; }

  // 4) constraints
  for (const c of this.torso) c.lam = 0;
  for (const l of this.L) {
    l.bone1.lam = l.bone2.lam = l.limit.lam = l.tendon.lam = l.brace.lam = 0;
    l.brace.alpha = 1 / ((l.hand ? Mu.armK : Mu.legK) * 0.5);
    l.tendon.alpha = 1 / (l.hand ? Mu.armK : Mu.legK);
    l.bone1.alpha = l.bone2.alpha = 1 / (l.hand ? Mu.armBoneK : Mu.legBoneK);
  }
  const iters = W.iters;
  for (let it = 0; it < iters; it++) {
    for (const c of this.torso) this.solve(c, h2, -Infinity, Infinity);
    for (const l of this.L) {
      this.solve(l.bone1, h2, -Infinity, Infinity);
      this.solve(l.bone2, h2, -Infinity, Infinity);
      // min flex limit (knee fully bent). Arms have none in the plane: a hand passes in front of the chest
      // (reaching across, lock-off, then pressing down = mantle); their muscle budgets still apply.
      if (!l.hand) this.solve(l.limit, h2, 0, Infinity);
      if (l.hold) {
        l.tendon.len = l.tl; this.solve(l.tendon, h2, -l.tb * BW * h2, l.cb * BW * h2);
        l.brace.len = l.tl2; this.solve(l.brace, h2, -l.bb * (l.hand ? 1 : 0) * BW * h2, l.bb * (l.hand ? Mu.braceArmPush * l.bp : 1) * BW * h2);
      }
    }
  }
  // floor
  for (const q of p) if (q.y > 0) { q.y = 0; q.px += (q.x - q.px) * 0.5; }

  for (const l of this.L) { l.lam = l.tendon.lam; l.lamLo = l.limit.lam; }
  // 5) measure: force each limb puts on its hold (BW). Muscles that hit their limit yield.
  for (const l of this.L) {
    if (!l.hold) { l.F[0] = l.F[1] = 0; l.sat = 0; continue; }
    const r = p[l.root], m = p[l.mid], e = p[l.end];
    let fx = 0, fy = 0;
    const add = (a, lam) => { const dx = e.x - a.x, dy = e.y - a.y, dd = Math.hypot(dx, dy) || 1; fx += lam * dx / dd; fy += lam * dy / dd; };
    add(r, l.lam + l.lamLo); add(p[l.brace.a], l.brace.lam);
    if (l.hand) {
      // a hand's forearm: only the part along the shoulder-hand line reaches the hold; sideways elbow swing would
      // rotate out of the plane in 3D. Compression is the wrist rolling over the hold, not a push off it.
      const ex = e.x - m.x, ey = e.y - m.y, el = Math.hypot(ex, ey) || 1, rx = e.x - r.x, ry = e.y - r.y, rl = Math.hypot(rx, ry) || 1;
      let lam = Math.min(0, l.bone2.lam) * Math.max(0, (ex * rx + ey * ry) / (el * rl));
      // hand below the shoulder (mantle / just passed the hold): a flung elbow doesn't lift the hold, unless it is an undercling
      if (!(l.hold.h && Math.sin(l.hold.h.a) < -0.3)) lam *= clamp(1 - (e.y - r.y) / 15, 0, 1);
      // folded past the in-plane minimum the elbow is out of the plane: its swing doesn't load the hold
      lam *= clamp((rl - 4) / (B.armMin + 2), 0, 1);
      fx += lam * rx / rl; fy += lam * ry / rl;
    } else {
      // a foot: the shin pressing down loads the hold in full, but a shin PULLING on it only lifts the foot once the leg
      // is nearly straight. With a bent knee, the knee swinging (body rising, leg carried along) rotates the leg
      // instead: its inertia doesn't peel a freshly placed foot off
      let lam = l.bone2.lam;
      if (lam < 0) lam *= clamp((this.dist(l) - (l.hi - 14)) / 10, 0, 1);
      add(m, lam);
    }
    // force ON the hold = force the limb pulls the end with (tension pulls the hold toward the root)
    l.F[0] = fx / h2 / BW; l.F[1] = fy / h2 / BW;
    const d = this.dist(l);
    l.sat = 0;
    if (l.lam <= -l.tb * BW * h2 * 0.985 && d > l.tl) { l.tl = Math.min(d, l.hi - 0.3); l.sat = -1; }
    else if (l.lam >= l.cb * BW * h2 * 0.985 && d < l.tl) { l.tl = Math.max(d, l.min + 0.5); l.sat = 1; }
    // brace yields too
    const d2 = this.dist2(l), bl = l.bb * BW * h2 * 0.985;
    if (l.brace.lam >= bl * (l.hand ? Mu.braceArmPush * l.bp : 1) || l.brace.lam <= -bl * (l.hand ? 1 : 0) - 1e-9) l.tl2 = d2;
    const a = C().grip.smoothing;
    l.Fs[0] += (l.F[0] - l.Fs[0]) * a; l.Fs[1] += (l.F[1] - l.Fs[1]) * a;
  }
  for (const l of this.L) if (l.thrown > 0) l.thrown -= h;
};

// XPBD distance constraint with lambda clamped to [lo, hi] (force budget)
CP.solve = function (c, h2, lo, hi) {
  const A = this.p[c.a], Bp = this.p[c.b];
  const wa = A.inv, wb = Bp.inv, ws = wa + wb;
  if (!ws) return;
  let dx = Bp.x - A.x, dy = Bp.y - A.y; const d = Math.hypot(dx, dy) || 1e-6;
  const C0 = d - c.len;
  if (lo === 0 && C0 >= 0 && c.lam === 0) return; // inactive inequality
  const at = c.alpha / h2;
  let dl = (-C0 - at * c.lam) / (ws + at);
  const nl = clamp(c.lam + dl, lo, hi); dl = nl - c.lam; c.lam = nl;
  if (!dl) return;
  dx /= d; dy /= d;
  A.x -= wa * dl * dx; A.y -= wa * dl * dy;
  Bp.x += wb * dl * dx; Bp.y += wb * dl * dy;
};

SI.Climber = Climber;
SI.IDX = { HEAD, LS, RS, LH, RH };
})(globalThis.SI = globalThis.SI || {});
