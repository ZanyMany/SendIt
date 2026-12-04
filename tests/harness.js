// Headless harness: loads the game modules into Node and drives them through the same intent API the input layer uses.
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..');
const FILES = ['config', 'holds', 'wall', 'routes', 'climber', 'contact', 'stamina', 'game'];

function boot() {
  globalThis.SI = {};
  for (const f of FILES) vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'js', f + '.js'), 'utf8'), { filename: f + '.js' });
  return globalThis.SI;
}

// A scripted player. Every action goes through Game.grab/move/drop exactly like pointer input.
class Bot {
  constructor(game) { this.g = game; this.log = []; this.t = 0; this.trace = null; }
  tick(n = 1) { for (let i = 0; i < n; i++) { this.g.tick(); this.t += 1 / 60; if (this.trace) this.trace(this); if (this.g.state !== 'climb') return false; } return true; }
  wait(s) { return this.tick(Math.round(s * 60)); }
  pos(target) {
    if (typeof target === 'number') { const h = this.g.holds[target]; return { x: h.x, y: h.y }; }
    return target;
  }
  // drag limb k to a hold (index) or point over `dur` seconds, then release
  limb(k, target, dur = 0.5, hold = 0.1) {
    const g = this.g, l = g.cl.L[k];
    if (!g.grabLimb(k)) return false;
    const e = g.cl.p[l.end], sx = e.x, sy = e.y, T = this.pos(target), n = Math.max(1, Math.round(dur * 60));
    for (let i = 1; i <= n; i++) {
      const t = i / n, s = t * t * (3 - 2 * t);
      g.moveLimb(k, sx + (T.x - sx) * s, sy + (T.y - sy) * s);
      if (!this.tick()) return false;
    }
    if (!this.tick(Math.round(hold * 60))) return false;
    // released over the target, exactly like the pointer input: the limb keeps reaching for the hold under it
    g.dropLimb(k, 0, 0, T);
    for (let i = 0; i < 240 && l.target && !l.hold; i++) if (!this.tick()) return false;
    return !!l.hold;
  }
  // like a player: first put the body where limb k can comfortably reach the target, then move the limb
  go(k, target, dur = 0.5) {
    const g = this.g, cl = g.cl, l = cl.L[k], T = this.pos(target), hp = cl.hips(), r = cl.p[l.root];
    const off = { x: r.x - hp.x, y: r.y - hp.y };
    // desired root: for feet ~ 0.72 leg length above the foot, for hands within 0.9 arm length
    // minimal shift of the root along the line to the target so the distance lands in a comfortable band
    const dx = r.x - T.x, dy = r.y - T.y, d = Math.hypot(dx, dy) || 1;
    const lo = l.hand ? l.lo + 12 : l.hi * 0.5, hi = l.hand ? l.hi * 0.94 : l.hi * 0.88;
    const ideal = clamp(d, lo, hi);
    let want = { x: T.x + dx / d * ideal, y: T.y + dy / d * ideal };
    if (!l.hand && T.y < r.y + 15) want = { x: r.x + (T.x - r.x) * 0.3, y: T.y - l.hi * 0.45 }; // high step: get the hips up a bit
    let mx = want.x - r.x, my = want.y - r.y; const ml = Math.hypot(mx, my), cap = l.hand ? 45 : 30;
    if (ml > cap) { mx *= cap / ml; my *= cap / ml; }
    if (Math.hypot(mx, my) > 4) this.body(mx, my, 0.6, 0.25);
    return this.limb(k, target, dur);
  }
  // fling hand k toward a point at a given pointer speed
  throwHand(k, target, speed = 400) {
    const g = this.g, l = g.cl.L[k];
    if (!g.grabLimb(k)) return false;
    const e = g.cl.p[l.end], T = this.pos(target), dx = T.x - e.x, dy = T.y - e.y, d = Math.hypot(dx, dy);
    const steps = Math.max(2, Math.round(d / speed * 60 * 0.5));
    for (let i = 1; i <= steps; i++) { g.moveLimb(k, e.x + dx * i / steps * 0.5, e.y + dy * i / steps * 0.5); if (!this.tick()) return false; }
    g.dropLimb(k, dx / d * speed, dy / d * speed);
    return true;
  }
  // drag the body by (dx,dy) relative to the hips over dur seconds, keep holding for `hold` seconds
  body(dx, dy, dur = 0.6, hold = 0.3) {
    const g = this.g, hp = g.cl.hips();
    if (!g.grabBody(hp.x, hp.y)) return false;
    const n = Math.max(1, Math.round(dur * 60));
    for (let i = 1; i <= n; i++) {
      const t = i / n, s = t * t * (3 - 2 * t), sp = 1 / dur * 1.5;
      g.moveBody(hp.x + dx * s, hp.y + dy * s, dx * sp * (1 - Math.abs(2 * t - 1)), dy * sp * (1 - Math.abs(2 * t - 1)));
      if (!this.tick()) return false;
    }
    g.moveBody(hp.x + dx, hp.y + dy, 0, 0);
    const ok = this.tick(Math.round(hold * 60));
    g.dropBody();
    return ok;
  }
  snap() {
    const g = this.g, cl = g.cl, op = g.ctx.op || {};
    return {
      t: +this.t.toFixed(2), state: g.state, E: +g.st.energy.toFixed(1), pump: g.st.pump.map(v => +v.toFixed(2)),
      hips: (({ x, y }) => [+x.toFixed(0), +y.toFixed(0)])(cl.hips()),
      limbs: cl.L.map(l => l.hold ? `${l.hand ? 'H' : 'F'}${l.id}:${l.load.toFixed(2)}/${l.cap.toFixed(2)} r${l.ratio.toFixed(2)} s${l.slip.toFixed(2)}` : `${l.hand ? 'H' : 'F'}${l.id}:-`),
      H: op.H != null ? +op.H.toFixed(2) : null, N: op.N != null ? +op.N.toFixed(2) : null,
    };
  }
}

module.exports = { boot, Bot };
