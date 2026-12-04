// Pointer + keyboard input (mouse, touch, pen; multi-touch). Turns gestures into the Game intent API.
//
// Limb control is explicit: there is always at most one SELECTED limb, and nothing but the player changes it.
//   - press a hand/foot: selects it (it keeps holding). Drag it to move it. Tap it again where limbs overlap to
//     cycle through them (matched hands, feet together). A tap on a limb only ever selects: it never moves another
//     limb, so to match onto an occupied hold you drag the selected limb onto it.
//   - Q W / A S (or 1 2 / 3 4): select left/right hand, left/right foot. Esc clears. The on-screen limb pad does the
//     same on touch.
//   - with a limb selected, tap a hold: that limb reaches for it. Press-and-drag on the wall: that limb follows.
//   - while a limb is on its way, tap another hold to redirect it, or empty wall / Esc to cancel (it goes back)
//   - drag the torso: move the hips (a tap on it, with a limb selected, aims at the hold under it instead).
// On release the target is the hold under the finger, for the limb being moved, and nothing else. If it can't be
// reached the game says so instead of moving a different limb. The physics still decides whether a move works.
(function (SI) {
'use strict';
const KEYS = { q: 0, w: 1, a: 2, s: 3, 1: 0, 2: 1, 3: 2, 4: 3 };

function Input(canvas, game, cam) {
  this.cv = canvas; this.g = game; this.cam = cam; this.ptr = new Map(); this.focus = null; this.sel = null;
  this.onSelect = null; // (k|null) => void, for the HUD
  const on = (t, f) => canvas.addEventListener(t, f, { passive: false });
  on('pointerdown', e => this.down(e));
  on('pointermove', e => this.move(e));
  on('pointerup', e => this.up(e));
  on('pointercancel', e => this.up(e, true));
  on('contextmenu', e => e.preventDefault());
  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    const k = KEYS[e.key.toLowerCase()];
    if (k != null) this.select(k);
    else if (e.key === 'Escape') { if (this.sel == null || !this.g.cancelLimb(this.sel)) this.select(null); } // cancel a move first
  });
}
const IP = Input.prototype;

IP.world = function (e) { const r = this.cv.getBoundingClientRect(); return { x: this.cam.wx(e.clientX - r.left), y: this.cam.wy(e.clientY - r.top) }; };
const segDist = (px, py, a, b) => { const dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(px - a.x - t * dx, py - a.y - t * dy); };

IP.select = function (k) {
  if (k != null && this.g.state !== 'climb') return;
  if (this.sel === k) return;
  this.sel = k;
  if (this.onSelect) this.onSelect(k);
};
// limbs whose hand/foot is under a screen point, nearest first (several when they overlap)
IP.limbsAt = function (w) {
  const cl = this.g.cl, z = this.cam.z, pickR = Math.max(34, 26 * z) / z;
  const busy = new Set([...this.ptr.values()].filter(p => p.kind === 'limb').map(p => p.k));
  return cl.L.map((l, k) => ({ k, d: Math.hypot(cl.p[l.end].x - w.x, cl.p[l.end].y - w.y) }))
    .filter(c => c.d < pickR && !busy.has(c.k)).sort((a, b) => a.d - b.d);
};

IP.down = function (e) {
  const g = this.g; if (g.state !== 'climb') return;
  e.preventDefault();
  const w = this.world(e), cl = g.cl;
  const cands = this.limbsAt(w), bd = cands.length ? cands[0].d : 1e9;
  const sm = cl.shoulders(), hp = cl.hips();
  const td = Math.min(segDist(w.x, w.y, sm, hp) - 10, Math.hypot(cl.p[0].x - w.x, cl.p[0].y - w.y) - 6);
  const bodyFree = ![...this.ptr.values()].some(p => p.kind === 'body') && cl.attached().length;
  const pickR = Math.max(34, 26 * this.cam.z) / this.cam.z;
  let rec = null;
  if (cands.length && (bd < 9 || !(bodyFree && td < bd * 0.6))) {
    // on a limb: the already-selected one wins among overlapping limbs; never a silent swap
    const ks = cands.map(c => c.k), k = ks.includes(this.sel) ? this.sel : ks[0];
    rec = { kind: 'press', k, ks, wasSel: this.sel === k, prev: this.sel };
    this.select(k);
  } else if (bodyFree && td < pickR) {
    rec = { kind: 'bpress', k: this.sel }; // becomes a body drag once the finger moves; a tap aims the selected limb
  } else if (this.sel != null && ![...this.ptr.values()].some(p => p.k === this.sel)) {
    rec = { kind: 'aim', k: this.sel }; // on the wall with a limb selected: that limb is the one that moves
  } else {
    this.g.emit('hint', { x: w.x, y: w.y, txt: 'pick a hand or foot' });
  }
  if (!rec) return;
  rec.s = [{ t: e.timeStamp, x: w.x, y: w.y }]; rec.cx = rec.x0 = e.clientX; rec.cy = rec.y0 = e.clientY;
  this.ptr.set(e.pointerId, rec);
  try { this.cv.setPointerCapture(e.pointerId); } catch (_) {}
  this.updFocus();
};
// a press becomes a drag once the finger has really moved: only then does the limb let go of its hold
IP.startDrag = function (p, w) {
  if (!this.g.grabLimb(p.k)) return false;
  p.kind = 'limb'; this.g.moveLimb(p.k, w.x, w.y);
  return true;
};
IP.move = function (e) {
  const p = this.ptr.get(e.pointerId); if (!p) return;
  e.preventDefault();
  const w = this.world(e); p.cx = e.clientX; p.cy = e.clientY;
  p.s.push({ t: e.timeStamp, x: w.x, y: w.y }); while (p.s.length > 2 && e.timeStamp - p.s[0].t > 90) p.s.shift();
  if (Math.hypot(p.cx - p.x0, p.cy - p.y0) > SI.CFG.input.dragStart) {
    if (p.kind === 'press' || p.kind === 'aim') this.startDrag(p, w);
    else if (p.kind === 'bpress' && this.g.grabBody(p.s[0].x, p.s[0].y)) p.kind = 'body';
  }
  const v = this.vel(p);
  if (p.kind === 'limb') this.g.moveLimb(p.k, w.x, w.y); else if (p.kind === 'body') this.g.moveBody(w.x, w.y, v.x, v.y);
  this.updFocus();
};
IP.vel = function (p) {
  const a = p.s[0], b = p.s[p.s.length - 1], dt = (b.t - a.t) / 1000;
  return dt > 0.008 ? { x: (b.x - a.x) / dt, y: (b.y - a.y) / dt } : { x: 0, y: 0 };
};
IP.up = function (e, cancel) {
  const p = this.ptr.get(e.pointerId); if (!p) return;
  this.ptr.delete(e.pointerId);
  const w = this.world(e);
  if (p.kind === 'limb') {
    // a release only counts as a flick if the finger was still moving at the end
    const last = p.s[p.s.length - 1], stale = e.timeStamp - last.t > 60;
    const v = cancel || stale ? { x: 0, y: 0 } : this.vel(p);
    this.g.dropLimb(p.k, v.x, v.y, cancel ? null : w);
  } else if (p.kind === 'body') this.g.dropBody();
  else if (!cancel && p.kind === 'press') {
    // tapped right next to the selected limb, but on a different hold (closely spaced holds): that's an aim at the hold
    const l = this.g.cl.L[p.k], e = this.g.cl.p[l.end], h = p.wasSel ? this.g.holdAt(w.x, w.y, l, 4) : null;
    if (h && (!l.hold || l.hold.h !== h) && Math.hypot(h.x - w.x, h.y - w.y) < Math.hypot(e.x - w.x, e.y - w.y)) this.g.reachFor(p.k, h);
    // tap on limbs: tapping the selected one again cycles through the limbs stacked there
    else if (p.wasSel && p.ks.length > 1) this.select(p.ks[(p.ks.indexOf(p.k) + 1) % p.ks.length]);
    // tapped a limb sitting on a hold the previously selected limb could match onto: say how to match
    else if (p.prev != null && !p.wasSel) {
      const l = this.g.cl.L[p.k], o = this.g.cl.L[p.prev];
      if (l.hold && l.hold.h && o.hand === l.hand && (!o.hold || o.hold.h !== l.hold.h)) this.g.emit('hint', { x: l.hold.h.x, y: l.hold.h.y - l.hold.h.r - 14, txt: 'drag to match' });
    }
  } else if (!cancel && (p.kind === 'aim' || (p.kind === 'bpress' && p.k != null))) {
    // tap on the wall: the selected limb reaches for the hold that was tapped
    const h = this.g.holdAt(w.x, w.y, this.g.cl.L[p.k]);
    // a new hold mid-move redirects the limb (the reach just continues toward it); empty wall cancels the move
    if (h) this.g.reachFor(p.k, h);
    else if (!this.g.cancelLimb(p.k)) this.g.emit('hint', { x: w.x, y: w.y, txt: this.g.holdAt(w.x, w.y) ? 'feet only' : 'tap a hold' });
  }
  this.updFocus();
};
IP.reset = function () { this.ptr.clear(); this.focus = null; this.select(null); };
// every frame: a finger held still keeps pointing at what is under it, even if the camera moved
IP.track = function () {
  for (const p of this.ptr.values()) {
    const w = this.world({ clientX: p.cx, clientY: p.cy });
    if (p.kind === 'limb') this.g.moveLimb(p.k, w.x, w.y); else if (p.kind === 'body') { const b = this.g.body; if (b) this.g.moveBody(w.x, w.y, b.vx, b.vy); }
  }
};
IP.updFocus = function () {
  const g = this.g, l = g.cl.L.find(l => l.drag);
  this.focus = l ? { x: l.drag.x, y: l.drag.y } : g.body ? { x: g.body.x + g.body.ox, y: g.body.y + g.body.oy } : null;
};

SI.Input = Input;
})(globalThis.SI = globalThis.SI || {});
