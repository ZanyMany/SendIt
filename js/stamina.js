// Stamina = whole-body ENERGY (muscle work, body tension, wasted moves, dynos) + per-arm forearm PUMP
// (how hard each hand is gripping relative to what the hold allows). Nothing drains with time alone.
// Good feet, straight arms and hips in keep loads low → you recover. Crimps and lock-offs burn you out.
(function (SI) {
'use strict';
const C = () => SI.CFG.stamina;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

function Stamina() { this.reset(); }
const SP = Stamina.prototype;
SP.reset = function () {
  this.energy = 100; this.pump = [0, 0]; this.work = 0; this.resting = 0; this.recovering = 0; this.flow = 0;
};
SP.e = function () { return this.energy / 100; };
SP.gripMul = function (id) {
  const S = C(); return (1 - S.pumpGripLoss * Math.pow(this.pump[id] || 0, 1.3)) * (1 - S.energyGripLoss * (1 - this.e()));
};
SP.footMul = function () { return 1 - 0.12 * (1 - this.e()); };
SP.strength = function (l) {
  const S = C(); let k = 1 - S.energyStrengthLoss * (1 - this.e());
  if (l.hand) k *= 1 - 0.25 * Math.pow(this.pump[l.id], 1.5);
  return k;
};
SP.tremor = function () { const e = this.e(); return e < 0.5 ? C().tremor * (0.5 - e) * 2 : 0; };
SP.spend = function (x) { this.energy = clamp(this.energy - x, 0, 100); };

// h: seconds. ctx.op from Contact.outOfPlane. ctx.overreach: cm past reach while dragging.
SP.update = function (cl, ctx, h) {
  const S = C(), before = this.energy, pumpBefore = this.pump[0] + this.pump[1];
  let work = 0;
  const anyHand = cl.hands().length > 0, supported = cl.attached().length >= 2;
  for (const l of cl.L) {
    if (l.hand) {
      const i = l.id;
      if (l.hold) {
        const pr = SI.Contact.profile(l.hold, true);
        // the load you can recover under depends on the hold: you rest on a jug, never on a crimp
        const thr = S.restThreshold * (0.35 + 0.65 * pr.rest), over = l.r0 - thr;
        if (over > 0) this.pump[i] += S.pumpRate * pr.pump * Math.pow(over / (1 - thr), S.pumpExp) * 2.2 * h;
        else this.pump[i] -= S.pumpRecover * pr.rest * (-over / thr) * (0.4 + 0.6 * this.e()) * h;
        // arm muscle work: load on a bent arm costs; a straight-arm hang rides the skeleton
        const bend = 1 - cl.ext(l);
        work += l.load * (0.25 + 0.75 * bend) * S.armWork;
      } else if (!l.drag && l.thrown <= 0 && supported) {
        this.pump[i] -= S.shakeOut * (0.5 + 0.5 * this.e()) * h; // shaking out
      }
      this.pump[i] = clamp(this.pump[i], 0, 1);
    } else if (l.hold) {
      const flex = 1 - cl.ext(l);
      work += Math.hypot(l.Fs[0], l.Fs[1]) * (0.15 + 0.85 * flex) * S.legWork;
    }
  }
  const op = ctx.op;
  // body tension: toes pulling in on steep ground, and holding yourself in against the overhang
  if (op && cl.feet().length && anyHand) work += Math.max(0, -op.N) * S.coreWork + op.H * S.coreWork * S.overhangWork;
  if (ctx.overreach > 0) work += S.overreachCost * clamp(ctx.overreach / 20, 0, 1.5);
  this.work += (work - this.work) * Math.min(1, h * 4);
  // energy: drain by work, regen when work is low
  const regen = S.regen * clamp(1 - this.work / S.regenThreshold, 0, 1);
  this.energy = clamp(this.energy + (regen - this.work) * h, 0, 100);
  this.flow = (this.energy - before) / h;
  const dPump = this.pump[0] + this.pump[1] - pumpBefore;
  this.recovering = (this.flow > 0.2 || dPump < -0.002 * h * 60) && this.work < S.regenThreshold * 0.6 ? Math.min(1, this.recovering + h * 3) : Math.max(0, this.recovering - h * 3);
};

SI.Stamina = Stamina;
})(globalThis.SI = globalThis.SI || {});
