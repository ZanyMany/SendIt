// Pointer input (mouse, touch, pen; multi-touch). Converts screen gestures into the Game intent API:
// grab a hand/foot and drag it, or grab the body and move the hips. Release speed is measured so a fast
// flick of a hand turns into a throw (the physics decides whether it lands).
(function (SI) {
'use strict';

function Input(canvas, game, cam) {
  this.cv = canvas; this.g = game; this.cam = cam; this.ptr = new Map(); this.focus = null;
  const on = (t, f) => canvas.addEventListener(t, f, { passive: false });
  on('pointerdown', e => this.down(e));
  on('pointermove', e => this.move(e));
  on('pointerup', e => this.up(e));
  on('pointercancel', e => this.up(e, true));
  on('contextmenu', e => e.preventDefault());
}
const IP = Input.prototype;

IP.world = function (e) { const r = this.cv.getBoundingClientRect(); return { x: this.cam.wx(e.clientX - r.left), y: this.cam.wy(e.clientY - r.top) }; };
const segDist = (px, py, a, b) => { const dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(px - a.x - t * dx, py - a.y - t * dy); };

IP.down = function (e) {
  const g = this.g; if (g.state !== 'climb') return;
  e.preventDefault();
  const w = this.world(e), cl = g.cl, z = this.cam.z;
  const pickR = Math.max(34, 26 * z) / z;            // ~34 px finger radius, in world cm
  const busy = new Set([...this.ptr.values()].filter(p => p.kind === 'limb').map(p => p.k));
  let best = -1, bd = pickR;
  cl.L.forEach((l, k) => { if (busy.has(k)) return; const p = cl.p[l.end], d = Math.hypot(p.x - w.x, p.y - w.y); if (d < bd) { bd = d; best = k; } });
  const sm = cl.shoulders(), hp = cl.hips();
  const td = Math.min(segDist(w.x, w.y, sm, hp) - 10, Math.hypot(cl.p[0].x - w.x, cl.p[0].y - w.y) - 6);
  const bodyFree = ![...this.ptr.values()].some(p => p.kind === 'body') && cl.attached().length;
  let rec = null;
  // a touch right on a hand/foot always takes the limb (hands matched above the head sit inside the torso zone)
  if (best >= 0 && (bd < 9 || !(bodyFree && td < bd * 0.6))) { if (g.grabLimb(best)) { rec = { kind: 'limb', k: best }; g.moveLimb(best, w.x, w.y); } }
  else if (bodyFree && td < pickR) { if (g.grabBody(w.x, w.y)) rec = { kind: 'body' }; }
  if (!rec) return;
  rec.s = [{ t: e.timeStamp, x: w.x, y: w.y }]; rec.cx = e.clientX; rec.cy = e.clientY;
  this.ptr.set(e.pointerId, rec);
  try { this.cv.setPointerCapture(e.pointerId); } catch (_) {}
  this.updFocus();
};
IP.move = function (e) {
  const p = this.ptr.get(e.pointerId); if (!p) return;
  e.preventDefault();
  const w = this.world(e); p.cx = e.clientX; p.cy = e.clientY;
  p.s.push({ t: e.timeStamp, x: w.x, y: w.y }); while (p.s.length > 2 && e.timeStamp - p.s[0].t > 90) p.s.shift();
  const v = this.vel(p);
  if (p.kind === 'limb') this.g.moveLimb(p.k, w.x, w.y); else this.g.moveBody(w.x, w.y, v.x, v.y);
  this.updFocus();
};
IP.vel = function (p) {
  const a = p.s[0], b = p.s[p.s.length - 1], dt = (b.t - a.t) / 1000;
  return dt > 0.008 ? { x: (b.x - a.x) / dt, y: (b.y - a.y) / dt } : { x: 0, y: 0 };
};
IP.up = function (e, cancel) {
  const p = this.ptr.get(e.pointerId); if (!p) return;
  this.ptr.delete(e.pointerId);
  // a release only counts as a flick if the finger was still moving at the end
  const last = p.s[p.s.length - 1], stale = e.timeStamp - last.t > 60;
  const v = cancel || stale ? { x: 0, y: 0 } : this.vel(p);
  if (p.kind === 'limb') this.g.dropLimb(p.k, v.x, v.y); else this.g.dropBody();
  this.updFocus();
};
IP.reset = function () { this.ptr.clear(); this.focus = null; };
// every frame: a finger held still keeps pointing at what is under it, even if the camera moved
IP.track = function () {
  for (const p of this.ptr.values()) {
    const w = this.world({ clientX: p.cx, clientY: p.cy });
    if (p.kind === 'limb') this.g.moveLimb(p.k, w.x, w.y); else { const b = this.g.body; if (b) this.g.moveBody(w.x, w.y, b.vx, b.vy); }
  }
};
IP.updFocus = function () {
  const g = this.g, l = g.cl.L.find(l => l.drag);
  this.focus = l ? { x: l.drag.x, y: l.drag.y } : g.body ? { x: g.body.x + g.body.ox, y: g.body.y + g.body.oy } : null;
};

SI.Input = Input;
})(globalThis.SI = globalThis.SI || {});
