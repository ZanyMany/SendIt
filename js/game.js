// Game state: load a problem, run the fixed-step simulation, turn player intents into body intent, throws and catches,
// slips, falls and sends. DOM-free: the same code runs in the browser and in the Node test harness.
(function (SI) {
'use strict';
const C = () => SI.CFG;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const R = Math.PI / 180;

function Game() {
  this.cl = new SI.Climber(); this.st = new SI.Stamina();
  this.state = 'menu'; this.cur = 0; this.attempts = 0; this.time = 0;
  this.events = []; this.listeners = [];
  this.body = null; this.throwT = 0; this.ctx = {};
}
const GP = Game.prototype;
GP.on = function (fn) { this.listeners.push(fn); };
GP.emit = function (type, d) { const e = Object.assign({ type }, d || {}); for (const f of this.listeners) f(e); };

GP.load = function (i) {
  const pr = typeof i === 'object' ? i : SI.ROUTES[i]; this.cur = typeof i === 'object' ? -1 : i;
  this.route = pr; this.wall = new SI.Wall(pr.wall);
  this.holds = pr.holds.map(([x, y, t, a], k) => {
    const T = SI.HOLDS[t];
    return { i: k, x, y, t, T, r: T.r, a: (a != null ? a : (T.a != null ? T.a : 90)) * R, chalk: 0, start: k < 2, foot: k === 2 || k === 3, top: k === pr.holds.length - 1 };
  });
  this.attempts = 0; this.place();
};

GP.env = function () {
  const W = C().world, wall = this.wall, st = this.st, cl = this.cl;
  return {
    g: y => W.G * Math.max(W.minInPlaneG, Math.cos(wall.angleAt(y))),
    strength: cl.L.map(l => st.strength(l)),
    tremor: st.tremor(), speed: 0.75 + 0.25 * st.e(),
  };
};

GP.contactFor = function (h, l) {
  let x = h.x;
  if (l && l.hand) { const o = this.cl.L.find(m => m !== l && m.hand && m.hold && m.hold.h === h); if (o) { x += l.s * 7; } }
  return { kind: 'hold', h, x, y: h.y };
};

GP.place = function () {
  const pr = this.route, H = this.holds, cl = this.cl;
  const fc = (k) => H[k].y >= -1 ? { kind: 'ground', h: null, x: H[k].x, y: 0 } : this.contactFor(H[k]);
  this.st.reset();
  cl.place(this.contactFor(H[0]), Object.assign(this.contactFor(H[1]), {}), fc(2), fc(3), this.env());
  // matched start? offset
  if (H[0] === H[1]) { cl.L[1].hold.x += 7; }
  this.state = 'climb'; this.offT = 0; this.airT = 0; this.sendT = 0; this.fallT = 0; this.throwT = 0; this.body = null;
  this.time = 0; this.moves = 0; this.attempts++; this.ctx = {}; this.goal = null;
  this.pose = null; this.settleT = 0; this.lean = { x: 0, y: 0 }; this.twist = 0; cl.twist = 0;
  for (const l of cl.L) { l.drag = null; l.target = null; l.returning = false; l.thrown = 0; }
  this.emit('place');
};

// ---------------- player intents ----------------
GP.limbAt = function (k) { return this.cl.L[k]; };
GP.grabLimb = function (k) {
  if (this.state !== 'climb') return false;
  const l = this.cl.L[k], e = this.cl.p[l.end];
  if (l.hold) l.from = l.hold.h; else if (!l.target) l.from = null; // a redirect mid-move still remembers where it came from
  if (l.hold) { this.cl.detach(l); this.st.spend(C().stamina.moveCost); this.moves++; }
  l.thrown = 0; l.drag = { x: e.x, y: e.y }; l.target = null; l.returning = false;
  return true;
};
GP.moveLimb = function (k, x, y) { const l = this.cl.L[k]; if (l.drag) { l.drag.x = x; l.drag.y = y; } };
// aim (optional): the world point the player released on. The hold under it becomes this limb's target and the limb
// keeps reaching for it (physically, through its muscle) until it grabs or gives up. No other hold, no other limb.
GP.dropLimb = function (k, vx = 0, vy = 0, aim) {
  const l = this.cl.L[k]; if (!l.drag) return;
  l.drag = null;
  if (this.state !== 'climb') return;
  const sp = Math.hypot(vx, vy), T = C().throw;
  const flick = l.hand && sp > T.minFlick && this.cl.attached().length > 0;
  if (aim && !flick) {
    const h = this.holdAt(aim.x, aim.y, l);
    if (h) { this.setTarget(l, h); return; }
  }
  let c = this.findContact(l, l.hand ? C().grip.handRadius : C().grip.footRadius);
  // a fast flick only grabs straight away if the hold is ahead of the hand: flicking off a hold is a throw
  if (c && flick) { const e = this.cl.p[l.end]; if (!c.h || c.h === l.from || ((c.x - e.x) * vx + (c.y - e.y) * vy) / sp < 0) c = null; }
  // released near a hold: the limb carries on onto it (physically, no snap), unless it is already there
  if (c && c.h && !flick) { this.setTarget(l, c.h); return; }
  if (c) { this.grab(l, c); return; }
  if (flick) {
    // throw: the hand flies with its own momentum, the body drives explosively behind it
    const e = this.cl.p[l.end], h = C().world.dt / C().world.substeps;
    const ux = vx / sp, uy = vy / sp;
    e.px -= ux * sp * T.handBoost * h; e.py -= uy * sp * T.handBoost * h;
    l.thrown = T.window;
    l.aim = { x: e.x + ux * clamp(sp * T.aimDist, 25, T.aimMax), y: e.y + uy * clamp(sp * T.aimDist, 25, T.aimMax) };
    const dist = clamp((sp - T.minFlick * 0.5) * T.bodyDist, 8, T.maxDist);
    const hp = this.cl.hips();
    this.throwT = T.bodyPush; this.throwTarget = { x: hp.x + ux * dist, y: hp.y + uy * dist };
    this.cl.explosive = T.bodyPush;
    this.st.spend(C().stamina.throwCost * (0.3 + dist / T.maxDist));
    this.emit('throw', { limb: l, power: dist / T.maxDist });
  }
};
// ---------------- targeted limb moves ----------------
// the hold a player means at a screen point: the nearest one under it (within its size plus a finger's slack)
GP.holdAt = function (x, y, l, slack = C().input.snap) {
  let best = null, bd = 1e9;
  for (const h of this.holds) {
    if (l && l.hand && h.T.footOnly) continue;
    const d = Math.hypot(h.x - x, h.y - y);
    if (d < h.r + slack && d < bd) { bd = d; best = h; }
  }
  return best;
};
// can limb l get to a point at all from where the body is now (its length plus how far the body can lean after it)?
GP.canReach = function (l, x, y) {
  const r = this.cl.p[l.root], d = Math.hypot(x - r.x, y - r.y);
  if (!l.hand && (y < r.y + 4 || d < l.lo + 6)) return false; // feet need the hips above them: stand up first
  return d <= l.hi + C().muscle.leanMax * (l.hand ? 1 : 0.6) && d >= l.lo - (l.hand ? 0 : 8);
};
// tap-to-target: move limb k to hold h. Refuses (and says why) instead of letting go when it can't work.
GP.reachFor = function (k, h) {
  const l = this.cl.L[k];
  if (this.state !== 'climb' || !h) return { ok: false };
  if (l.hold && l.hold.h === h) return { ok: false, why: 'already there' };
  if (l.hand && h.T.footOnly) { this.emit('unreachable', { limb: l, h, why: 'feet only' }); return { ok: false, why: 'feet only' }; }
  if (!this.canReach(l, h.x, h.y)) {
    const r = this.cl.p[l.root], why = !l.hand && h.y < r.y + 30 && Math.hypot(h.x - r.x, h.y - r.y) < l.hi ? 'stand up first' : 'out of reach';
    this.emit('unreachable', { limb: l, h, why }); return { ok: false, why };
  }
  if (!this.grabLimb(k)) return { ok: false };
  this.setTarget(l, h);
  return { ok: true };
};
GP.setTarget = function (l, h) {
  const c = this.contactWith(l, h);
  if (c) { l.target = null; l.drag = null; this.grab(l, c); if (!l.returning) this.emit('reached', { limb: l, h }); l.returning = false; return; }
  // no fixed duration: the limb keeps reaching (its muscle and the whole body working) while it gets closer
  l.target = h; l.tgtT = 0; l.stallT = 0; l.best = 1e9; l.drag = { x: h.x, y: h.y };
  if (!l.returning) this.emit('aim', { limb: l, h });
};
// contact between limb l and one specific hold, if its end is really on it (no more than a couple of cm from where it
// grips, so taking the hold never jumps the limb there) and the limb isn't folded/stretched past its range.
// A targeted limb keeps being driven until it gets there.
GP.contactWith = function (l, h, rad = C().input.arrive - h.r * 0.5) {
  const e = this.cl.p[l.end], r = this.cl.p[l.root];
  if (l.hand && h.T.footOnly) return null;
  const dr = Math.hypot(h.x - r.x, h.y - r.y);
  if (dr <= l.lo + (l.hand ? 2 : -7) || dr >= l.hi + 1) return null;
  return Math.hypot(h.x - e.x, h.y - e.y) < h.r + rad ? this.contactFor(h, l) : null;
};
GP.updTargets = function (dt) {
  for (const l of this.cl.L) {
    if (!l.target || l.hold) { l.target = null; continue; }
    const c = this.contactWith(l, l.target);
    if (c) { const h = l.target; l.target = null; l.drag = null; this.grab(l, c); if (!l.returning) this.emit('reached', { limb: l, h }); l.returning = false; continue; }
    // give up only when the reach has stopped making progress (the body can't bring it any closer)
    const e = this.cl.p[l.end], d = Math.hypot(l.target.x - e.x, l.target.y - e.y);
    // (a body still swinging or shifting is part of the move: only a settled body that can't get closer is stuck)
    const W = C().world, v = this.cl.comVel(W.dt / W.substeps), still = Math.hypot(v.x, v.y) < 15;
    if (d < l.best - 0.4) { l.best = d; l.stallT = 0; } else if (still) l.stallT += dt;
    l.tgtT += dt;
    if (l.stallT < C().posture.stall && l.tgtT < C().posture.maxReach) continue;
    const h = l.target; l.target = null; l.drag = null;
    if (l.returning) { l.returning = false; continue; }
    this.emit('miss', { limb: l, h });
    // couldn't get there: go back to the hold it came from (if that still works), rather than hang in the air
    // (always worth a try: the body settling back from the reach usually brings it back in range)
    if (l.from && l.from !== h) { l.returning = true; this.setTarget(l, l.from); }
  }
};

// change of mind: a limb that is on its way somewhere goes back to the hold it came from (redirect = just aim again)
GP.cancelLimb = function (k) {
  const l = this.cl.L[k];
  if (this.state !== 'climb' || l.hold || !l.target || l.returning) return false;
  const h = l.target; l.target = null; l.drag = null;
  this.emit('cancel', { limb: l, h });
  if (l.from) { l.returning = true; this.setTarget(l, l.from); }
  return true;
};

GP.grabBody = function (x, y) {
  if (this.state !== 'climb' || !this.cl.attached().length) return false;
  const hp = this.cl.hips(); this.body = { x, y, ox: hp.x - x, oy: hp.y - y, vx: 0, vy: 0 }; return true;
};
GP.moveBody = function (x, y, vx = 0, vy = 0) { if (this.body) { this.body.x = x; this.body.y = y; this.body.vx = vx; this.body.vy = vy; } };
GP.dropBody = function () { this.body = null; };

GP.grab = function (l, c) {
  this.cl.attach(l, c);
  // the reach that brought this limb here is now just where the body is: keep it (no snapping back, no freezing)
  // (only once nothing else is still moving: another limb on its way keeps its own lean going)
  if (this.pose && !this.cl.L.some(m => !m.hold && (m.drag || m.target))) { this.pose.x += this.lean.x; this.pose.y += this.lean.y; this.lean.x = this.lean.y = 0; }
  if (c.h) c.h.chalk = Math.min(1, c.h.chalk + 0.35);
  this.moves++;
  this.emit('grab', { limb: l, c });
};

// nearest usable contact for a limb end within radius (holds first, then volumes / smears for feet)
GP.findContact = function (l, rad, onlyHolds, stretch = 1) {
  const e = this.cl.p[l.end], r = this.cl.p[l.root]; let best = null, bd = 1e9;
  // only contacts the limb can physically reach without folding past its joint limit
  // (feet may take a high step a little inside the fold: the leg then rocks the hips up over it)
  const reach = (x, y) => { const d = Math.hypot(x - r.x, y - r.y); return d > l.lo + (l.hand ? 2 : -7) && d < l.hi + stretch; };
  for (const h of this.holds) {
    if (l.hand && h.T.footOnly) continue;
    if (!reach(h.x, h.y)) continue;
    const d = Math.hypot(h.x - e.x, h.y - e.y);
    if (d < h.r + rad && d < bd) { bd = d; best = h; }
  }
  if (best) return this.contactFor(best, l);
  if (onlyHolds) return null;
  if (!l.hand && e.y > -8 && e.y < 8 && !this.cl.hands().length) return null;
  if (!reach(e.x, e.y)) return null;
  if (!l.hand && e.y > -6) return { kind: 'ground', x: e.x, y: 0 };
  const sm = this.wall.smearAt(e.x, e.y);
  if (sm) {
    if (l.hand) return sm.kind === 'vol' ? { kind: 'vol', face: sm.face, vol: sm.vol, x: e.x, y: e.y } : null;
    return sm.kind === 'vol' ? { kind: 'vol', face: sm.face, vol: sm.vol, x: e.x, y: e.y } : { kind: 'smear', x: e.x, y: e.y };
  }
  return null;
};

// ---------------- whole-body posture ----------------
// Whenever anything moves (a limb on its way, a body drag, a throw) and until the body has settled after it, the body
// has exactly one hip goal, recomputed every tick and tracked by every attached muscle at once:
//   base  = where the player put the body (a body drag, or the persistent pose it left behind)
//   lean  = the body following every limb that is moving (shoulder and hips go with a reaching hand; past a
//           comfortable reach they carry it), smoothed so it is continuous
//   shift = weight moving over the standing foot while the other foot is off
// plus a torso twist into sideways reaches. Input only ever changes intentions (drag points, targets, the pose);
// the muscles and constraints decide what the body actually does. Once everything has settled there is no goal and
// the muscles simply hold their lengths (the stable resting state).
GP.intent = function () {
  const cl = this.cl, M = C().muscle, P = C().posture, dt = C().world.dt;
  this.ctx.overreach = 0;
  if (!cl.attached().length) { this.pose = null; this.settleT = 0; return null; }
  if (this.throwT > 0) return this.throwTarget;
  const hp = cl.hips();
  // every free limb that is being moved pulls the body after it. The reach is measured from where its root (shoulder
  // or hip) is in the base pose, not where the lean has already taken it: the lean then settles exactly where the
  // limb can reach, instead of stopping short (a proportional lean would always leave the hand a few cm out)
  const ref = this.body ? { x: this.body.x + this.body.ox, y: this.body.y + this.body.oy } : this.pose || hp;
  let lx = 0, ly = 0, tw = 0, moving = false, handMoving = false;
  for (const l of cl.L) {
    if (l.hold || !l.drag) continue;
    moving = true;
    const r0 = cl.p[l.root], r = { x: r0.x + ref.x - hp.x, y: r0.y + ref.y - hp.y }, dx = l.drag.x - r.x, dy = l.drag.y - r.y, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
    const comf = l.hi * P.comfort, full = l.hi - 3;
    let m = clamp(d - comf, 0, full - comf) * P.assist, over = Math.max(0, d - full);
    if (d > full) this.ctx.overreach = Math.max(this.ctx.overreach, d - full);
    if (l.hand) {
      handMoving = true;
      // the shoulder goes with a hand reaching up or across, not with one being lowered (that's letting go):
      // only a reach past full length drags the body down after a hand
      m = Math.min((m + P.follow * Math.max(0, d - l.lo)) * clamp((0.3 - uy) / 1.3, 0, 1) + over, M.leanMax);
      lx += ux * m; ly += uy * m;
      tw += ux * P.twist * clamp((d - l.lo) / (l.hi - l.lo), 0, 1);
    } else {
      m = Math.min(m + over, M.leanMax * 0.6);
      // a high step inside the folded leg: the hips make room (back off, up and away from the foot) so the foot
      // can get onto it; once it is on, the leg rocks the hips back over it
      const room = l.lo + 5 - d;
      if (room > 0) m = -Math.min(room * 1.4, M.leanMax * 0.6);
      lx += ux * m; ly += uy * m * (m < 0 ? 1 : 0.6);
    }
  }
  // a foot off while the other stands: the hips go over the standing foot (weight transfer)
  const ft = cl.feet();
  if (moving && ft.length === 1 && cl.hands().length) lx += clamp((ft[0].hold.x - hp.x) * P.footShift, -P.shiftMax, P.shiftMax);
  const ll = Math.hypot(lx, ly), lm = M.leanMax * 1.2;
  if (ll > lm) { lx *= lm / ll; ly *= lm / ll; }
  const a = 1 - Math.exp(-dt / P.tau);
  this.lean.x += (lx - this.lean.x) * a; this.lean.y += (ly - this.lean.y) * a;
  this.twist += (clamp(tw, -0.5, 0.5) - this.twist) * a;
  const leaning = Math.hypot(this.lean.x, this.lean.y) > 0.3 || Math.abs(this.twist) > 0.01;

  let base;
  if (this.body) {
    const b = this.body, sp = Math.hypot(b.vx, b.vy);
    if (sp > 150 && cl.explosive <= 0) { cl.explosive = 0.12; this.st.spend(0.6); }
    base = { x: b.x + b.ox, y: b.y + b.oy };
    this.settleT = P.settle;
  } else if (!cl.hands().length && ft.length && !handMoving) {
    // standing with no hands on: you balance automatically, keeping your hips over your feet
    const fx = ft.reduce((s, l) => s + l.hold.x, 0) / ft.length, y = this.goal ? this.goal.y - (this.goal.ly || 0) : hp.y;
    this.pose = null; this.settleT = 0;
    return { x: hp.x + (fx - hp.x) * 0.5 + this.lean.x, y: y + this.lean.y, ly: this.lean.y };
  } else if (moving || leaning) {
    // the body takes part in the move from where it is (or from where the last move was taking it)
    if (!this.pose) this.pose = this.goal ? { x: this.goal.x - this.lean.x, y: this.goal.y - this.lean.y } : { x: hp.x, y: hp.y };
    base = this.pose; this.settleT = P.settle;
  } else if (this.pose && this.settleT > 0) {
    // the move is over: the body carries on to where it was going and settles, then the muscles just hold
    this.settleT -= dt; base = this.pose;
    const v = cl.comVel(dt / C().world.substeps);
    if (Math.hypot(this.pose.x - hp.x, this.pose.y - hp.y) < 1.5 && Math.hypot(v.x, v.y) < 8) this.settleT = 0;
  } else { this.pose = null; this.settleT = 0; return null; }
  return { x: base.x + this.lean.x, y: base.y + this.lean.y, base };
};
// after the goal is projected into what the limbs can do: the pose follows reality, so it never winds up asking for
// a place the body can't get to
GP.settlePose = function (it) {
  const g = this.goal;
  if (!g || !it || !it.base || this.throwT > 0) return;
  if (this.body) { this.pose = { x: g.x - this.lean.x, y: g.y - this.lean.y }; return; }
  if (!this.pose) return;
  const k = Math.min(1, C().world.dt * 4);
  this.pose.x += (g.x - this.lean.x - this.pose.x) * k; this.pose.y += (g.y - this.lean.y - this.pose.y) * k;
};

// ---------------- simulation tick ----------------
GP.tick = function () {
  if (this.state !== 'climb' && this.state !== 'fall') return;
  const W = C().world, dt = W.dt, n = W.substeps, h = dt / n, cl = this.cl;
  this.time += dt;
  // the hip goal is persistent while an intent lasts: it only advances along feasible moves
  const it = this.state === 'climb' ? this.intent() : null;
  this.goal = it ? cl.feasible(it, this.goal || cl.hips(), this.throwT > 0) : null;
  if (this.goal) this.goal.ly = it.ly || 0;
  this.settlePose(it);
  cl.bodyTarget = this.goal; cl.launch = this.throwT > 0; cl.twist = this.twist;
  if (this.throwT > 0) this.throwT -= dt;
  const env = this.env();
  for (let s = 0; s < n; s++) {
    cl.substep(h, env);
    if (this.state !== 'climb') continue;
    for (const l of cl.L) if (l.thrown > 0 && !l.hold) {
      const c = this.findContact(l, C().grip.catchRadius, true, C().throw.catchStretch);
      if (c && !(c.h === l.from && l.thrown > C().throw.window - 0.2)) { this.grab(l, c); this.throwT = 0; cl.explosive = 0; this.goal = null; this.pose = null; this.lean.x = this.lean.y = 0; this.emit('catch', { limb: l }); }
    }
  }
  if (this.state === 'fall') { this.fallT += dt; if (this.fallT > 1.3) this.place(); return; }
  this.updTargets(dt);

  // contacts → slips
  const ev = SI.Contact.evaluate(cl, this.wall, this.st, dt, this.ctx);
  for (const e of ev) if (e.limb.hold) this.slip(e.limb);
  this.st.update(cl, this.ctx, dt);

  // falling off?
  const hands = cl.hands().length, att = cl.attached().length;
  const throwing = cl.L.some(l => l.thrown > 0) || this.throwT > 0;
  if (!att) { this.airT += dt; if (this.airT > (throwing ? 0.15 : 0.2)) return this.fall(); } else this.airT = 0;
  if (!hands && att) {
    const op = this.ctx.op || SI.Contact.outOfPlane(cl, this.wall);
    const onGround = cl.feet().some(l => l.hold.kind === 'ground');
    const balanced = op.balance > 0 && !onGround;
    if (!balanced && !throwing) { this.offT += dt; if (this.offT > (onGround ? 0.45 : C().wall.noHandsGrace)) return this.fall(); }
    else this.offT = Math.max(0, this.offT - dt);
  } else this.offT = 0;
  // send: both hands matched on TOP
  const top = this.holds[this.holds.length - 1];
  if (cl.L[0].hold && cl.L[1].hold && cl.L[0].hold.h === top && cl.L[1].hold.h === top) { this.sendT += dt; if (this.sendT > 0.6) this.sent(); }
  else this.sendT = 0;
};

GP.slip = function (l) {
  const e = this.cl.p[l.end];
  const why = l.hand ? 'slip!' : 'foot!';
  this.cl.detach(l);
  this.emit('slip', { limb: l, x: e.x, y: e.y, txt: why });
};
GP.fall = function () {
  this.state = 'fall'; this.fallT = 0; this.body = null; this.throwT = 0;
  for (const l of this.cl.L) { if (l.hold) this.cl.detach(l); l.drag = null; l.thrown = 0; l.target = null; }
  this.emit('fall');
};
GP.sent = function () { this.state = 'sent'; this.body = null; for (const l of this.cl.L) { l.drag = null; l.target = null; } this.emit('sent', { attempts: this.attempts }); };

SI.Game = Game;
})(globalThis.SI = globalThis.SI || {});
