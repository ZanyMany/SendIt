// Camera: frames the wall around the climber. Starts on an overview of the whole problem, then follows the
// climber's centre of mass. While you drag a limb it holds still (edge-panning only), so holds stay where you aim.
// Small impulses on catches and slips. Never violent.
(function (SI) {
'use strict';
const C = () => SI.CFG.camera;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

function Camera() { this.x = 200; this.y = -200; this.z = 1; this.kx = 0; this.ky = 0; this.vx = 0; this.vy = 0; this.t = 0; this.w = 1; this.h = 1; this.top = 0; }
const CP = Camera.prototype;

CP.resize = function (w, h, hudTop, hudBottom) { this.w = w; this.h = h; this.top = hudTop || 0; this.bottom = hudBottom || 0; };
CP.baseZoom = function () {
  const c = C(), vh = this.h - this.top - this.bottom;
  let z = vh / c.viewH;
  if (this.w / z < c.minViewW) z = this.w / c.minViewW;
  return z;
};
// fit a world rect
CP.fitZoom = function (x0, y0, x1, y1) {
  const vh = this.h - this.top - this.bottom;
  return Math.min(this.w / (x1 - x0), vh / (y1 - y0));
};
CP.start = function (game) {
  const r = game.route, top = Math.min(...game.holds.map(h => h.y)) - 50;
  this.t = 0; this.overview = { x: 200, y: (top + 30) / 2, z: Math.min(this.baseZoom(), this.fitZoom(40, top, 360, 40)) };
  this.x = this.overview.x; this.y = this.overview.y; this.z = this.overview.z; this.kx = this.ky = 0;
};
CP.kick = function (x, y) { this.vx += x * C().kick; this.vy += y * C().kick; };

CP.update = function (dt, game, focus) {
  const c = C(); this.t += dt;
  const cl = game.cl, com = cl.com();
  let tz = this.baseZoom(), tx = com.x, ty = com.y - 25;
  // while a limb or the body is being dragged the frame holds still, so the hold you are aiming at doesn't slide
  // away under your finger; it only pans if the drag runs toward the edge of the screen
  const ov0 = this.overview && this.t < c.overview + 1.2;
  if (focus && !ov0) {
    const ex = this.sx(focus.x) / this.w, ey = (this.sy(focus.y) - this.top) / Math.max(1, this.h - this.top - this.bottom);
    const m = c.dragEdge, px = ex < m ? ex - m : ex > 1 - m ? ex - 1 + m : 0, py = ey < m ? ey - m : ey > 1 - m ? ey - 1 + m : 0;
    const sp = c.dragPan * dt / this.z;
    this.x += px * sp * this.w; this.y += py * sp * this.h;
    this.vx += -this.kx * 120 * dt - this.vx * 14 * dt; this.vy += -this.ky * 120 * dt - this.vy * 14 * dt;
    this.kx += this.vx * dt; this.ky += this.vy * dt;
    return;
  }
  if (focus) { tx += (focus.x - com.x) * c.lookAhead; ty += (focus.y - com.y) * c.lookAhead; tz *= 1 - c.reachZoomOut; }
  // keep the wall horizontally centred unless the screen is narrow
  const viewW = this.w / tz;
  tx = viewW > 420 ? 200 + (tx - 200) * 0.25 : clamp(tx, 200 - (420 - viewW) / 2, 200 + (420 - viewW) / 2);
  // don't show much below the mat or above the wall
  const vh = (this.h - this.top - this.bottom) / tz;
  const wallTop = -game.wall.height - 40;
  ty = clamp(ty, Math.min(wallTop + vh / 2, 40 - vh / 2), 40 - vh / 2 + 10);
  // overview → follow blend
  const ov = this.overview, b = ov ? clamp((this.t - c.overview) / 1.2, 0, 1) : 1, e = b * b * (3 - 2 * b);
  if (ov && b < 1) { tx = ov.x + (tx - ov.x) * e; ty = ov.y + (ty - ov.y) * e; tz = ov.z + (tz - ov.z) * e; }
  const k = b < 1 ? 1 : 1 - Math.exp(-c.follow * dt);
  this.x += (tx - this.x) * k; this.y += (ty - this.y) * k; this.z += (tz - this.z) * (b < 1 ? 1 : 1 - Math.exp(-2 * dt));
  // spring impulse
  this.vx += -this.kx * 120 * dt - this.vx * 14 * dt; this.vy += -this.ky * 120 * dt - this.vy * 14 * dt;
  this.kx += this.vx * dt; this.ky += this.vy * dt;
};
// world → screen (CSS px)
CP.sx = function (x) { return this.w / 2 + (x - this.x - this.kx) * this.z; };
CP.sy = function (y) { return this.top + (this.h - this.top - this.bottom) / 2 + (y - this.y - this.ky) * this.z; };
CP.wx = function (sx) { return (sx - this.w / 2) / this.z + this.x + this.kx; };
CP.wy = function (sy) { return (sy - this.top - (this.h - this.top - this.bottom) / 2) / this.z + this.y + this.ky; };

SI.Camera = Camera;
})(globalThis.SI = globalThis.SI || {});
