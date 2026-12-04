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
  for (const l of cl.L) { l.drag = null; l.target = null; l.returning = false; l.thrown = 0; }
  this.emit('place');
};

// ---------------- player intents ----------------
GP.limbAt = function (k) { return this.cl.L[k]; };
GP.grabLimb = function (k) {
  if (this.state !== 'climb') return false;
  const l = this.cl.L[k], e = this.cl.p[l.end];
  l.from = l.hold && l.hold.h;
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
  if (c) { this.grab(l, c); return; }
  l.target = h; l.tgtT = C().input.targetTime; l.drag = { x: h.x, y: h.y };
  if (!l.returning) this.emit('aim', { limb: l, h });
};
// contact between limb l and one specific hold, if its end is on it and the limb isn't folded/stretched past its range
// (a targeted limb keeps reaching until it is properly on the hold, so its grab slack is half the usual)
GP.contactWith = function (l, h, rad = (l.hand ? C().grip.handRadius : C().grip.footRadius) * 0.5) {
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
    l.tgtT -= dt;
    if (l.tgtT > 0) continue;
    const h = l.target; l.target = null; l.drag = null;
    if (l.returning) { l.returning = false; continue; }
    this.emit('miss', { limb: l, h });
    // couldn't get there: go back to the hold it came from (if that still works), rather than hang in the air
    if (l.from && l.from !== h && this.canReach(l, l.from.x, l.from.y)) { l.returning = true; this.setTarget(l, l.from); }
  }
};

GP.grabBody = function (x, y) {
  if (this.state !== 'climb' || !this.cl.attached().length) return false;
  const hp = this.cl.hips(); this.body = { x, y, ox: hp.x - x, oy: hp.y - y, vx: 0, vy: 0 }; return true;
};
GP.moveBody = function (x, y, vx = 0, vy = 0) { if (this.body) { this.body.x = x; this.body.y = y; this.body.vx = vx; this.body.vy = vy; } };
GP.dropBody = function () { this.body = null; };

GP.grab = function (l, c) {
  this.cl.attach(l, c);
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

// what the hips are being asked to do this tick
GP.intent = function () {
  const cl = this.cl, M = C().muscle;
  this.ctx.overreach = 0;
  if (this.throwT > 0) return this.throwTarget;
  if (this.body) {
    const b = this.body, sp = Math.hypot(b.vx, b.vy);
    if (sp > 150 && cl.explosive <= 0) { cl.explosive = 0.12; this.st.spend(0.6); }
    return { x: b.x + b.ox, y: b.y + b.oy };
  }
  const dl = cl.L.find(l => l.drag);
  // standing with no hands on: you balance automatically, keeping your hips over your feet
  if (!cl.hands().length && cl.feet().length) {
    const ft = cl.feet(), fx = ft.reduce((a, l) => a + l.hold.x, 0) / ft.length, hp = cl.hips();
    const g = this.goal || hp;
    if (!dl || !dl.hand) return { x: hp.x + (fx - hp.x) * 0.5, y: g.y };
  }
  if (dl) {
    const r = cl.p[dl.root], dx = dl.drag.x - r.x, dy = dl.drag.y - r.y, d = Math.hypot(dx, dy) || 1, reach = dl.hi - 3;
    if (d > reach) {
      const over = Math.min(d - reach, M.leanMax);
      this.ctx.overreach = d - reach;
      const hp = cl.hips();
      return { x: hp.x + dx / d * over, y: hp.y + dy / d * over * (dl.hand ? 1 : 0.6) };
    }
  }
  return null;
};

// ---------------- simulation tick ----------------
GP.tick = function () {
  if (this.state !== 'climb' && this.state !== 'fall') return;
  const W = C().world, dt = W.dt, n = W.substeps, h = dt / n, cl = this.cl;
  this.time += dt;
  // the hip goal is persistent while an intent lasts: it only advances along feasible moves
  const it = this.state === 'climb' ? this.intent() : null;
  this.goal = it ? cl.feasible(it, this.goal || cl.hips(), this.throwT > 0) : null;
  cl.bodyTarget = this.goal; cl.launch = this.throwT > 0;
  if (this.throwT > 0) this.throwT -= dt;
  const env = this.env();
  for (let s = 0; s < n; s++) {
    cl.substep(h, env);
    if (this.state !== 'climb') continue;
    for (const l of cl.L) if (l.thrown > 0 && !l.hold) {
      const c = this.findContact(l, C().grip.catchRadius, true, C().throw.catchStretch);
      if (c && !(c.h === l.from && l.thrown > C().throw.window - 0.2)) { this.grab(l, c); this.throwT = 0; cl.explosive = 0; this.goal = null; this.emit('catch', { limb: l }); }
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
