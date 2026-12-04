// Renderer. Gameplay is a flat 2D plane; the look is 2.5D. The climbable face is drawn straight-on (so hands
// always line up with holds), and depth is carried by: per-panel lighting from the wall angle, fold shadows and
// lip highlights, perspective side cheeks that show the wall's real profile, lit volume faces with cast shadows,
// hold shading/shadows, the climber's shadow (offset by how far the hips hang off the wall) and the mats.
(function (SI) {
'use strict';
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const R = Math.PI / 180;

const MAT = {
  wood: { h: 33, s: 42, l: 63 }, grey: { h: 210, s: 8, l: 62 }, dark: { h: 215, s: 12, l: 30 },
  blue: { h: 205, s: 32, l: 48 }, sand: { h: 38, s: 30, l: 70 },
};
const LIGHT = norm([-0.25, 0.6, 0.76]); // (x right, y up, z toward viewer): from above, a bit left, in front
function norm(v) { const l = Math.hypot(...v); return v.map(a => a / l); }
function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16); let r = n >> 16, g = n >> 8 & 255, b = n & 255;
  if (k > 1) { r += (255 - r) * (k - 1); g += (255 - g) * (k - 1); b += (255 - b) * (k - 1); } else { r *= k; g *= k; b *= k; }
  return `rgb(${r | 0},${g | 0},${b | 0})`;
}
// panel normal for wall angle th (+ overhang): in (x, y-up, z-out)
const wallN = th => [0, -Math.sin(th), Math.cos(th)];
const bright = n => 0.36 + 0.64 * Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]);

function Renderer(canvas) {
  this.cv = canvas; this.ctx = canvas.getContext('2d'); this.dpr = 1; this.fx = [];
  this.noise = makeNoise();
}
const RP = Renderer.prototype;

function makeNoise() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = c.height = 96;
  const x = c.getContext('2d'), d = x.createImageData(96, 96);
  let s = 12345; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < d.data.length; i += 4) { const v = rnd() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 18 + rnd() * 18; }
  x.putImageData(d, 0, 0);
  return c;
}

RP.resize = function (w, h) {
  this.dpr = Math.min(globalThis.devicePixelRatio || 1, 2.5);
  this.cv.width = Math.round(w * this.dpr); this.cv.height = Math.round(h * this.dpr);
  this.w = w; this.h = h;
  this.pat = this.noise ? this.ctx.createPattern(this.noise, 'repeat') : null;
};

// background decor holds for the wall (other "problems" in grey-ish tones), seeded per route
RP.decor = function (game) {
  let s = (game.cur + 3) * 977 + 13; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const out = [], H = game.wall.height, types = 'JCSPEKF';
  for (let k = 0; out.length < 34 && k < 600; k++) {
    const x = 12 + rnd() * 376, y = -20 - rnd() * (H - 40), t = types[Math.floor(rnd() * types.length)];
    if (game.holds.some(h => Math.hypot(h.x - x, h.y - y) < 42) || out.some(h => Math.hypot(h.x - x, h.y - y) < 32)) continue;
    if (game.wall.faceAt(x, y)) continue;
    out.push({ x, y, t, T: SI.HOLDS[t], r: SI.HOLDS[t].r, a: (rnd() < 0.7 ? 90 + (rnd() - 0.5) * 70 : rnd() * 360) * R, hue: Math.floor(rnd() * 6), chalk: rnd() * 0.5 });
  }
  this.bg = out;
};

RP.frame = function (game, cam, ui, t) {
  const ctx = this.ctx;
  ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  this.cam = cam; this.game = game; this.t = t;
  this.drawRoom();
  this.drawWall();
  this.drawVolumes();
  const bgc = ['#8fa3ad', '#b0a48f', '#a58f9e', '#8f9ea5', '#9aa88a', '#b39a86'];
  if (this.bg) for (const h of this.bg) this.drawHold(h, bgc[h.hue], 0.55);
  const col = game.route.c;
  for (const h of game.holds) this.drawHold(h, col, 1);
  for (const h of game.holds) if (h.start && !h.foot) this.tape(h, 'S');
  this.tape(game.holds[game.holds.length - 1], 'TOP');
  this.drawMat();
  this.drawClimber(ui);
  this.drawOverlays(ui);
  this.drawFx();
  this.drawProfile();
  const st = game.st;
  if (st.energy < 35 && game.state === 'climb') {
    const a = (35 - st.energy) / 35 * 0.45, g = ctx.createRadialGradient(this.w / 2, this.h / 2, Math.min(this.w, this.h) * 0.3, this.w / 2, this.h / 2, Math.max(this.w, this.h) * 0.75);
    g.addColorStop(0, 'rgba(150,10,10,0)'); g.addColorStop(1, `rgba(150,10,10,${a})`); ctx.fillStyle = g; ctx.fillRect(0, 0, this.w, this.h);
  }
};

// ---------------- room ----------------
RP.drawRoom = function () {
  const ctx = this.ctx, c = this.cam;
  const g = ctx.createLinearGradient(0, 0, 0, this.h);
  g.addColorStop(0, '#15110e'); g.addColorStop(0.6, '#221a14'); g.addColorStop(1, '#1a1410');
  ctx.fillStyle = g; ctx.fillRect(0, 0, this.w, this.h);
  // distant structure: steel uprights and a light strip far behind
  ctx.fillStyle = '#ffffff08';
  for (let x = -600; x <= 1000; x += 260) { const X = c.w / 2 + (x - c.x) * c.z * 0.55; ctx.fillRect(X, 0, 10 * c.z * 0.55, this.h); }
  const ly = c.sy(-560) * 0.5 + c.h * 0.02;
  ctx.fillStyle = '#ffe9c41a'; ctx.fillRect(0, ly, this.w, 6);
};

// ---------------- wall ----------------
RP.wallSegs = function () {
  const w = this.game.wall, mats = this.game.route.wall.mats || [];
  return w.segs.map((g, i) => Object.assign({ mat: MAT[mats[i] || this.game.route.wall.mat || 'wood'] || MAT.wood }, g));
};
RP.drawWall = function () {
  const ctx = this.ctx, c = this.cam, wall = this.game.wall, W = wall.width;
  const x0 = c.sx(0), x1 = c.sx(W), segs = this.wallSegs();
  const vpX = c.w / 2, vpY = c.h * 0.62, F = 700, back = 34;
  // side cheeks first (behind the face edge)
  for (const side of [0, 1]) {
    const ex = side ? x1 : x0;
    for (const g of segs) {
      const ya = c.sy(-g.s0), yb = c.sy(-g.s1);
      const za = g.z0 + back, zb = g.z0 + Math.sin(g.th) * (g.s1 - g.s0) + back;
      const oa = za / F, ob = zb / F;
      const pa = [ex + (ex - vpX) * oa, ya + (ya - vpY) * oa], pb = [ex + (ex - vpX) * ob, yb + (yb - vpY) * ob];
      ctx.beginPath(); ctx.moveTo(ex, ya); ctx.lineTo(ex, yb); ctx.lineTo(pb[0], pb[1]); ctx.lineTo(pa[0], pa[1]); ctx.closePath();
      const lt = bright([side ? 1 : -1, 0.1, 0.15]) * 0.55;
      ctx.fillStyle = `hsl(30,22%,${18 + lt * 22}%)`; ctx.fill();
      // framing: front edge (plywood edge) + a stud line in the middle of the cheek
      ctx.strokeStyle = '#d9b98a55'; ctx.lineWidth = Math.max(1, 1.6 * c.z); ctx.beginPath(); ctx.moveTo(ex, ya); ctx.lineTo(ex, yb); ctx.stroke();
      ctx.strokeStyle = '#00000040'; ctx.lineWidth = Math.max(1, 3 * c.z);
      ctx.beginPath(); ctx.moveTo((ex + pa[0]) / 2, (ya + pa[1]) / 2); ctx.lineTo((ex + pb[0]) / 2, (yb + pb[1]) / 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(ex, ya); ctx.lineTo(pa[0], pa[1]); ctx.stroke();
    }
  }
  // the face, panel by panel, lit by its angle
  for (let i = 0; i < segs.length; i++) {
    const g = segs[i], ya = c.sy(-g.s0), yb = c.sy(-g.s1);
    if (ya < -20 || yb > this.h + 20) continue;
    const b = bright(wallN(g.th)), m = g.mat;
    const grad = ctx.createLinearGradient(0, yb, 0, ya);
    // overhangs get darker toward their top (further from the light), slabs brighter
    const top = clamp(b - Math.max(0, g.th) * 0.18, 0.2, 1), bot = clamp(b + Math.max(0, g.th) * 0.06, 0.2, 1.05);
    grad.addColorStop(0, `hsl(${m.h},${m.s}%,${m.l * top}%)`); grad.addColorStop(1, `hsl(${m.h},${m.s}%,${m.l * bot}%)`);
    ctx.fillStyle = grad; ctx.fillRect(x0, yb, x1 - x0, ya - yb + 0.5);
    if (this.pat) { ctx.fillStyle = this.pat; ctx.save(); ctx.translate(-c.x * c.z % 96, -c.y * c.z % 96); ctx.fillRect(x0 + c.x * c.z % 96, yb + c.y * c.z % 96, x1 - x0, ya - yb); ctx.restore(); }
  }
  // panel seams (plywood sheets 122 x 244) and T-nut grid
  ctx.lineWidth = Math.max(1, 0.8 * c.z);
  for (const sx of [78, 200, 322]) { const X = c.sx(sx); ctx.strokeStyle = '#00000030'; ctx.beginPath(); ctx.moveTo(X, c.sy(0)); ctx.lineTo(X, c.sy(-wall.height)); ctx.stroke(); ctx.strokeStyle = '#ffffff18'; ctx.beginPath(); ctx.moveTo(X + 1, c.sy(0)); ctx.lineTo(X + 1, c.sy(-wall.height)); ctx.stroke(); }
  for (let s = 122; s < wall.height; s += 122) { const Y = c.sy(-s); ctx.strokeStyle = '#00000030'; ctx.beginPath(); ctx.moveTo(x0, Y); ctx.lineTo(x1, Y); ctx.stroke(); }
  const r = Math.max(0.8, 1.1 * c.z), y0s = Math.max(0, -c.wy(this.h)), y1s = Math.min(wall.height, -c.wy(0));
  ctx.fillStyle = '#2a1c1060';
  for (let s = Math.ceil(y0s / 20) * 20 + 10; s < y1s; s += 20) for (let x = 9; x < W; x += 20) { ctx.fillRect(c.sx(x) - r, c.sy(-s) - r, r * 2, r * 2); }
  // folds: inside corners shadowed, lips highlighted
  for (let i = 1; i < segs.length; i++) {
    const d = segs[i].th - segs[i - 1].th, Y = c.sy(-segs[i].s0);
    if (Math.abs(d) < 0.02) continue;
    if (d > 0) { // concave: soft shadow both ways
      const k = clamp(d, 0, 1.2) * 0.6, hh = 16 * c.z;
      let gr = ctx.createLinearGradient(0, Y - hh, 0, Y); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, `rgba(0,0,0,${k})`); ctx.fillStyle = gr; ctx.fillRect(x0, Y - hh, x1 - x0, hh);
      gr = ctx.createLinearGradient(0, Y, 0, Y + hh); gr.addColorStop(0, `rgba(0,0,0,${k * 0.8})`); gr.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = gr; ctx.fillRect(x0, Y, x1 - x0, hh);
    } else { // convex lip: bright edge, shadow tucked under it
      ctx.strokeStyle = `rgba(255,240,215,${clamp(-d, 0, 1) * 0.7})`; ctx.lineWidth = Math.max(1.5, 2.5 * c.z); ctx.beginPath(); ctx.moveTo(x0, Y); ctx.lineTo(x1, Y); ctx.stroke();
      const hh = 22 * c.z, gr = ctx.createLinearGradient(0, Y, 0, Y + hh); gr.addColorStop(0, `rgba(0,0,0,${clamp(-d, 0, 1) * 0.35})`); gr.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = gr; ctx.fillRect(x0, Y + 2, x1 - x0, hh);
    }
  }
  // kicker board and top cap
  const ky = c.sy(-22); ctx.fillStyle = '#00000038'; ctx.fillRect(x0, ky, x1 - x0, c.sy(0) - ky);
  ctx.fillStyle = '#ffffff22'; ctx.fillRect(x0, ky, x1 - x0, Math.max(1, c.z));
  const ty = c.sy(-wall.height); ctx.fillStyle = '#3a2a1c'; ctx.fillRect(x0 - 2 * c.z, ty - 6 * c.z, x1 - x0 + 4 * c.z, 6 * c.z);
  ctx.fillStyle = '#e8c79a55'; ctx.fillRect(x0 - 2 * c.z, ty - 6 * c.z, x1 - x0 + 4 * c.z, 1.5 * c.z);
};

RP.drawMat = function () {
  const ctx = this.ctx, c = this.cam, Y = c.sy(0);
  if (Y > this.h) return;
  const vpX = c.w / 2, x0 = c.sx(-60), x1 = c.sx(460), d = 60 * c.z;
  // top of the mat receding toward the viewer
  ctx.beginPath(); ctx.moveTo(x0, Y); ctx.lineTo(x1, Y); ctx.lineTo(x1 + (x1 - vpX) * 0.25, Y + d); ctx.lineTo(x0 + (x0 - vpX) * 0.25, Y + d); ctx.closePath();
  const g = ctx.createLinearGradient(0, Y, 0, Y + d); g.addColorStop(0, '#24467e'); g.addColorStop(1, '#3567b8'); ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = '#1b3561'; ctx.lineWidth = Math.max(1, 1.5 * c.z);
  for (let x = -60; x <= 460; x += 130) { const X = c.sx(x); ctx.beginPath(); ctx.moveTo(X, Y); ctx.lineTo(X + (X - vpX) * 0.25, Y + d); ctx.stroke(); }
  // front edge of the mat (its thickness)
  const fx0 = x0 + (x0 - vpX) * 0.25, fx1 = x1 + (x1 - vpX) * 0.25;
  ctx.fillStyle = '#1d3966'; ctx.fillRect(fx0, Y + d, fx1 - fx0, 26 * c.z);
  ctx.fillStyle = '#5b8ee0'; ctx.fillRect(fx0, Y + d, fx1 - fx0, Math.max(1, 1.5 * c.z));
  ctx.fillStyle = '#ffffff26'; ctx.fillRect(x0, Y, x1 - x0, Math.max(1, 2 * c.z));
};

// ---------------- volumes ----------------
RP.drawVolumes = function () {
  const ctx = this.ctx, c = this.cam, wall = this.game.wall;
  for (const v of wall.volumes) {
    const th = wall.angleAt((v.box[1] + v.box[3]) / 2), ct = Math.cos(th), st = Math.sin(th);
    const dmax = Math.max(...v.P.map(p => p[2]));
    // cast shadow (light from upper left): offset footprint
    const base = v.P.filter(p => p[2] === 0);
    ctx.beginPath();
    const so = dmax * (0.45 + Math.max(0, st) * 0.4);
    v.P.forEach((p, i) => { const X = c.sx(p[0] + p[2] * 0.35), Y = c.sy(p[1] + p[2] * (0.5 + Math.max(0, st) * 0.4)); i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); });
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    // convex hull of footprint + shifted tops
    const pts = [...base.map(p => [p[0], p[1]]), ...v.P.map(p => [p[0] + p[2] * 0.35, p[1] + p[2] * (0.5 + Math.max(0, st) * 0.4)])];
    const hull = convexHull(pts); ctx.beginPath(); hull.forEach((p, i) => i ? ctx.lineTo(c.sx(p[0]), c.sy(p[1])) : ctx.moveTo(c.sx(p[0]), c.sy(p[1]))); ctx.closePath(); ctx.fill();
    // faces, lit
    for (const f of v.faces) {
      const [nx, ny, nz] = f.n, nyUp = -ny;
      const n = [nx, nyUp * ct - nz * st, nyUp * st + nz * ct];
      const b = bright(n);
      ctx.beginPath(); f.pts.forEach((p, i) => i ? ctx.lineTo(c.sx(p[0]), c.sy(p[1])) : ctx.moveTo(c.sx(p[0]), c.sy(p[1]))); ctx.closePath();
      ctx.fillStyle = shade(v.color, 0.45 + b * 0.75); ctx.fill();
      ctx.strokeStyle = shade(v.color, 0.35 + b * 0.5); ctx.lineWidth = Math.max(1, 1.2 * c.z); ctx.stroke();
      if (this.pat) { ctx.fillStyle = this.pat; ctx.fill(); }
    }
    // ridge highlights on the top edges
    ctx.strokeStyle = '#ffffff30'; ctx.lineWidth = Math.max(1, 1.4 * c.z);
    for (const f of v.faces) if (f.ledge > 0.3) { ctx.beginPath(); const p = f.pts; for (let i = 0; i < p.length; i++) { const a = p[i], b2 = p[(i + 1) % p.length]; if (a[2] > 0 && b2[2] > 0) { ctx.moveTo(c.sx(a[0]), c.sy(a[1])); ctx.lineTo(c.sx(b2[0]), c.sy(b2[1])); } } ctx.stroke(); }
    // bolts
    ctx.fillStyle = '#00000055';
    for (const p of v.P) if (p[2] === 0) { ctx.beginPath(); ctx.arc(c.sx(p[0] + (v.def.x - p[0]) * 0.15), c.sy(p[1] + (v.def.y - p[1]) * 0.15), Math.max(1, 1.4 * c.z), 0, 7); ctx.fill(); }
  }
};
function convexHull(pts) {
  pts = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (const p of pts.reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

// ---------------- holds ----------------
// local frame: +y = the direction you pull (into the hold), -y = the grip side / lip
RP.holdPath = function (t, s) {
  const ctx = this.ctx; ctx.beginPath();
  switch (t) {
    case 'J': case 'U': // bucket: wide rounded body, flattened at the lip
      ctx.moveTo(-15 * s, -4 * s); ctx.quadraticCurveTo(-16 * s, 11 * s, 0, 12 * s); ctx.quadraticCurveTo(16 * s, 11 * s, 15 * s, -4 * s);
      ctx.quadraticCurveTo(13 * s, -10 * s, 0, -10 * s); ctx.quadraticCurveTo(-13 * s, -10 * s, -15 * s, -4 * s); break;
    case 'C': ctx.roundRect(-13 * s, -4 * s, 26 * s, 8 * s, 2.5 * s); break;
    case 'E': ctx.roundRect(-14 * s, -6 * s, 28 * s, 12 * s, 4 * s); break;
    case 'S': ctx.ellipse(0, 1 * s, 17 * s, 14 * s, 0, 0, 7); break;
    case 'P': ctx.roundRect(-5.5 * s, -13 * s, 11 * s, 26 * s, 5 * s); break;
    case 'K': ctx.ellipse(0, 0, 11 * s, 10 * s, 0, 0, 7); break;
    default: ctx.moveTo(-6 * s, 1 * s); ctx.quadraticCurveTo(-6 * s, -6 * s, 0, -6 * s); ctx.quadraticCurveTo(7 * s, -5 * s, 6.5 * s, 2 * s); ctx.quadraticCurveTo(5 * s, 6 * s, 0, 6 * s); ctx.quadraticCurveTo(-6 * s, 6 * s, -6 * s, 1 * s);
  }
};
RP.drawHold = function (h, col, alpha) {
  const ctx = this.ctx, c = this.cam, s = c.z, X = c.sx(h.x), Y = c.sy(h.y);
  if (X < -40 || X > this.w + 40 || Y < -40 || Y > this.h + 40) return;
  const T = h.T, wall = this.game.wall, th = wall.angleAt(h.y);
  ctx.save(); ctx.globalAlpha = alpha; ctx.translate(X, Y);
  // cast shadow: longer on overhangs (light from above, hold sticks out further from the surface you see)
  const dep = T.depth * (1 + Math.max(0, th) * 0.8);
  ctx.save(); ctx.translate(dep * 0.3 * s, dep * 0.45 * s); ctx.rotate(h.a - Math.PI / 2); this.holdPath(h.t, s); ctx.fillStyle = 'rgba(0,0,0,0.33)'; ctx.fill(); ctx.restore();
  ctx.rotate(h.a - Math.PI / 2);
  // body with directional lighting: rotate the light into the hold's local frame
  const la = Math.atan2(-LIGHT[1], LIGHT[0]) - (h.a - Math.PI / 2);
  const lx = Math.cos(la), ly = Math.sin(la);
  const g = ctx.createLinearGradient(lx * 14 * s, ly * 14 * s, -lx * 14 * s, -ly * 14 * s);
  g.addColorStop(0, shade(col, 1.28)); g.addColorStop(0.45, col); g.addColorStop(1, shade(col, 0.55));
  this.holdPath(h.t, s); ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = shade(col, 0.45); ctx.lineWidth = Math.max(0.8, 0.9 * s); ctx.stroke();
  // type-specific features that tell you how to use it
  switch (h.t) {
    case 'J': case 'U': // deep incut cavity right behind the lip
      ctx.fillStyle = shade(col, 0.3); ctx.beginPath(); ctx.ellipse(0, -3.5 * s, 10.5 * s, 4.6 * s, 0, Math.PI, 0); ctx.quadraticCurveTo(10.5 * s, -1 * s, 0, 0); ctx.quadraticCurveTo(-10.5 * s, -1 * s, -10.5 * s, -3.5 * s); ctx.fill();
      ctx.strokeStyle = shade(col, 1.45); ctx.lineWidth = 1.6 * s; ctx.beginPath(); ctx.moveTo(-12 * s, -7 * s); ctx.quadraticCurveTo(0, -11 * s, 12 * s, -7 * s); ctx.stroke(); break;
    case 'C': ctx.fillStyle = shade(col, 1.5); ctx.fillRect(-12 * s, -4 * s, 24 * s, 2 * s); ctx.fillStyle = shade(col, 0.35); ctx.fillRect(-12 * s, -2 * s, 24 * s, 0.9 * s); break;
    case 'E': ctx.fillStyle = shade(col, 1.45); ctx.beginPath(); ctx.roundRect(-13 * s, -6 * s, 26 * s, 4 * s, 2 * s); ctx.fill(); ctx.fillStyle = shade(col, 0.4); ctx.fillRect(-12 * s, -2 * s, 24 * s, 1 * s); break;
    case 'S': { const rg = ctx.createRadialGradient(-4 * s, -6 * s, 1, 0, 0, 17 * s); rg.addColorStop(0, 'rgba(255,255,255,0.45)'); rg.addColorStop(0.5, 'rgba(255,255,255,0.08)'); rg.addColorStop(1, 'rgba(0,0,0,0.25)'); ctx.fillStyle = rg; ctx.beginPath(); ctx.ellipse(0, 1 * s, 17 * s, 14 * s, 0, 0, 7); ctx.fill(); break; }
    case 'P': ctx.fillStyle = shade(col, 1.4); ctx.fillRect(-5 * s, -11 * s, 2.2 * s, 22 * s); ctx.fillStyle = shade(col, 0.45); ctx.fillRect(2.8 * s, -11 * s, 2.2 * s, 22 * s); ctx.strokeStyle = shade(col, 0.7); ctx.lineWidth = 0.8 * s; ctx.beginPath(); ctx.moveTo(0, -12 * s); ctx.lineTo(0, 12 * s); ctx.stroke(); break;
    case 'K': ctx.fillStyle = shade(col, 0.22); ctx.beginPath(); ctx.ellipse(0, -1.5 * s, 5.5 * s, 4 * s, 0, 0, 7); ctx.fill(); ctx.strokeStyle = shade(col, 1.4); ctx.lineWidth = 1.2 * s; ctx.beginPath(); ctx.ellipse(0, -1.5 * s, 6 * s, 4.6 * s, 0, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke(); break;
    default: ctx.fillStyle = shade(col, 1.4); ctx.beginPath(); ctx.ellipse(-0.5 * s, -3.5 * s, 4 * s, 1.6 * s, 0, 0, 7); ctx.fill();
  }
  // chalk on the grip side
  if (h.chalk > 0.02 && h.t !== 'F') { ctx.fillStyle = `rgba(255,255,255,${h.chalk * 0.55})`; ctx.beginPath(); ctx.ellipse(0, -4 * s, (h.r - 2) * s, 3.5 * s, 0, 0, 7); ctx.fill(); }
  // bolt
  if (h.t !== 'P' && h.t !== 'K') { ctx.fillStyle = '#2a2a2a'; ctx.beginPath(); ctx.arc(0, h.t === 'C' || h.t === 'E' ? 1.5 * s : 3 * s, 1.5 * s, 0, 7); ctx.fill(); }
  ctx.restore();
};
RP.tape = function (h, txt) {
  const ctx = this.ctx, c = this.cam, s = c.z, x = c.sx(h.x), y = c.sy(h.y) + (h.r + 9) * s;
  ctx.font = `900 ${9 * s}px Rubik,system-ui,sans-serif`; const w = ctx.measureText(txt).width + 8 * s;
  ctx.save(); ctx.translate(x, y); ctx.rotate(-0.04);
  ctx.fillStyle = '#f4f1e8'; ctx.fillRect(-w / 2, -6.5 * s, w, 12 * s); ctx.fillStyle = '#222'; ctx.textAlign = 'center'; ctx.fillText(txt, 0, 3.2 * s);
  ctx.restore();
};

// ---------------- climber ----------------
RP.limbPath = function (a, b, w0, w1) {
  const ctx = this.ctx, c = this.cam, dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, nx = -dy / d, ny = dx / d;
  ctx.beginPath();
  ctx.moveTo(c.sx(a.x + nx * w0 / 2), c.sy(a.y + ny * w0 / 2)); ctx.lineTo(c.sx(b.x + nx * w1 / 2), c.sy(b.y + ny * w1 / 2));
  ctx.arc(c.sx(b.x), c.sy(b.y), w1 / 2 * c.z, Math.atan2(ny, nx), Math.atan2(ny, nx) + Math.PI);
  ctx.lineTo(c.sx(a.x - nx * w0 / 2), c.sy(a.y - ny * w0 / 2));
  ctx.arc(c.sx(a.x), c.sy(a.y), w0 / 2 * c.z, Math.atan2(-ny, -nx), Math.atan2(-ny, -nx) + Math.PI);
  ctx.closePath();
};
RP.drawClimber = function (ui) {
  const ctx = this.ctx, c = this.cam, g = this.game, cl = g.cl, P = cl.p, st = g.st, t = this.t;
  const op = g.ctx.op || {};
  // render-only tremor tied to how close each limb is to letting go
  const jit = (l) => { const k = clamp(l.slip * 1.6 + Math.max(0, l.ratio - 0.85) * 2, 0, 1.6); return k ? { x: Math.sin(t * 0.09 + l.id) * k, y: Math.cos(t * 0.11 + l.id * 2) * k } : { x: 0, y: 0 }; };
  const J = cl.L.map(jit);
  const pos = i => { const q = P[i]; for (const l of cl.L) if (l.end === i || l.mid === i) { return { x: q.x + J[l.id].x, y: q.y + J[l.id].y }; } return q; };
  // shadow on the wall: offset grows with the hidden hip distance and with steepness
  const dh = op.dHip != null ? op.dHip : 16, th = g.wall.angleAt(cl.hips().y);
  const ox = dh * 0.22 + 2 + Math.max(0, th) * 8, oy = dh * 0.32 + 3 + Math.max(0, th) * 14;
  ctx.save(); ctx.globalAlpha = 0.16 + (g.state === 'fall' ? -0.08 : 0); ctx.fillStyle = '#000'; ctx.strokeStyle = '#000'; ctx.lineCap = 'round';
  const sh = (a, b, w) => { ctx.lineWidth = w * c.z; ctx.beginPath(); ctx.moveTo(c.sx(a.x + ox), c.sy(a.y + oy)); ctx.lineTo(c.sx(b.x + ox), c.sy(b.y + oy)); ctx.stroke(); };
  for (const l of cl.L) { sh(P[l.root], P[l.mid], l.hand ? 10 : 14); sh(P[l.mid], P[l.end], l.hand ? 8 : 11); }
  sh(cl.mid(1, 2), cl.mid(3, 4), 30); ctx.beginPath(); ctx.arc(c.sx(P[0].x + ox), c.sy(P[0].y + oy), 11 * c.z, 0, 7); ctx.fill();
  ctx.restore();

  const shirt = '#ff7a3d', shirtD = '#c9551f', pants = '#2b3a55', pantsL = '#3c4f73';
  const pumpTint = i => { const p = st.pump[i]; return `rgb(${238},${(196 - p * 95) | 0},${(160 - p * 100) | 0})`; };
  // legs (behind torso)
  for (const l of cl.L.filter(l => !l.hand)) {
    const r = P[l.root], m = pos(l.mid), e = pos(l.end);
    this.limbPath(r, m, 15, 12); ctx.fillStyle = pants; ctx.fill();
    this.limbPath(m, e, 12, 9); ctx.fillStyle = pantsL; ctx.fill();
    // shoe: points along the shin, toe out to the side
    const a = Math.atan2(e.y - m.y, e.x - m.x);
    ctx.save(); ctx.translate(c.sx(e.x), c.sy(e.y)); ctx.rotate(a - Math.PI / 2 + l.s * 1.25);
    ctx.fillStyle = '#1d1d22'; ctx.beginPath(); ctx.ellipse(0, 2 * c.z, 5.2 * c.z, 10 * c.z, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#e03a3a'; ctx.fillRect(-5 * c.z, -1 * c.z, 10 * c.z, 2.2 * c.z);
    ctx.fillStyle = '#5a5a60'; ctx.beginPath(); ctx.ellipse(0, 8.5 * c.z, 4.2 * c.z, 3 * c.z, 0, 0, Math.PI); ctx.fill();
    ctx.restore();
  }
  // torso: a box from the four corners, shirt seen from behind
  const ls = P[1], rs = P[2], lh = P[3], rh = P[4];
  const tor = [[ls.x - 3, ls.y - 1], [rs.x + 3, rs.y - 1], [rh.x + 4, rh.y + 4], [lh.x - 4, lh.y + 4]];
  ctx.beginPath(); tor.forEach(([x, y], i) => i ? ctx.lineTo(c.sx(x), c.sy(y)) : ctx.moveTo(c.sx(x), c.sy(y))); ctx.closePath();
  const sm = cl.shoulders(), hm = cl.hips();
  const tg = ctx.createLinearGradient(c.sx(ls.x), 0, c.sx(rs.x), 0); tg.addColorStop(0, shade(shirt, 1.1)); tg.addColorStop(0.6, shirt); tg.addColorStop(1, shirtD);
  ctx.fillStyle = tg; ctx.lineJoin = 'round'; ctx.lineWidth = 7 * c.z; ctx.strokeStyle = shirt; ctx.stroke(); ctx.fill();
  // spine shading + waistband + chalk bag
  ctx.strokeStyle = '#00000022'; ctx.lineWidth = 2 * c.z; ctx.beginPath(); ctx.moveTo(c.sx(sm.x), c.sy(sm.y + 4)); ctx.lineTo(c.sx(hm.x), c.sy(hm.y - 2)); ctx.stroke();
  this.limbPath({ x: lh.x - 4, y: lh.y + 2 }, { x: rh.x + 4, y: rh.y + 2 }, 7, 7); ctx.fillStyle = pants; ctx.fill();
  ctx.fillStyle = '#ffd23f'; ctx.beginPath(); ctx.ellipse(c.sx(hm.x + 2), c.sy(hm.y + 1), 5 * c.z, 5.5 * c.z, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#fff8'; ctx.beginPath(); ctx.ellipse(c.sx(hm.x + 2), c.sy(hm.y - 3), 4 * c.z, 1.3 * c.z, 0, 0, 7); ctx.fill();
  // arms
  for (const l of cl.L.filter(l => l.hand)) {
    const r = P[l.root], m = pos(l.mid), e = pos(l.end);
    this.limbPath(r, m, 11, 9); ctx.fillStyle = '#e9b48d'; ctx.fill();
    this.limbPath(r, { x: r.x + (m.x - r.x) * 0.45, y: r.y + (m.y - r.y) * 0.45 }, 13, 11.5); ctx.fillStyle = shirt; ctx.fill();
    this.limbPath(m, e, 9, 7.5); ctx.fillStyle = pumpTint(l.id); ctx.fill();
    // hand: a fist wrapped on the hold, or an open hand
    ctx.fillStyle = '#efc09a';
    const a = Math.atan2(e.y - m.y, e.x - m.x);
    ctx.save(); ctx.translate(c.sx(e.x), c.sy(e.y)); ctx.rotate(a);
    if (l.hold) { ctx.beginPath(); ctx.ellipse(0.5 * c.z, 0, 5 * c.z, 5.8 * c.z, 0, 0, 7); ctx.fill(); ctx.strokeStyle = '#c99872'; ctx.lineWidth = 0.9 * c.z; for (let k = -1; k <= 1; k++) { ctx.beginPath(); ctx.moveTo(2 * c.z, k * 2.2 * c.z); ctx.lineTo(5 * c.z, k * 2.2 * c.z); ctx.stroke(); } }
    else { ctx.beginPath(); ctx.ellipse(1 * c.z, 0, 5.5 * c.z, 4.5 * c.z, 0, 0, 7); ctx.fill(); ctx.strokeStyle = '#efc09a'; ctx.lineCap = 'round'; ctx.lineWidth = 2 * c.z; for (let k = -1; k <= 1; k++) { ctx.beginPath(); ctx.moveTo(4 * c.z, k * 2 * c.z); ctx.lineTo(8.5 * c.z, k * 2.6 * c.z); ctx.stroke(); } }
    ctx.restore();
  }
  // head from behind: neck, ears, hair; turns toward what you're reaching for
  const hd = P[0], hx = c.sx(hd.x), hy = c.sy(hd.y);
  const look = ui && ui.focus ? clamp((ui.focus.x - hd.x) / 60, -1, 1) : 0;
  this.limbPath(sm, hd, 9, 9); ctx.fillStyle = '#e2ab84'; ctx.fill();
  ctx.fillStyle = '#efc09a'; ctx.beginPath(); ctx.arc(hx, hy, 11.5 * c.z, 0, 7); ctx.fill();
  ctx.beginPath(); ctx.ellipse(hx - (11 - look * 2) * c.z, hy + 1 * c.z, 2.5 * c.z, 3.5 * c.z, 0, 0, 7); ctx.ellipse(hx + (11 + look * 2) * c.z, hy + 1 * c.z, 2.5 * c.z, 3.5 * c.z, 0, 0, 7); ctx.fill();
  ctx.fillStyle = '#3b2a1e'; ctx.beginPath(); ctx.arc(hx + look * 1.5 * c.z, hy - 1 * c.z, 11.8 * c.z, Math.PI * 0.92, Math.PI * 2.08); ctx.quadraticCurveTo(hx, hy + 13 * c.z, hx - 11 * c.z, hy + 2 * c.z); ctx.fill();
  ctx.strokeStyle = '#ffffff22'; ctx.lineWidth = 1.5 * c.z; ctx.beginPath(); ctx.arc(hx - 2 * c.z, hy - 2 * c.z, 8 * c.z, Math.PI * 1.15, Math.PI * 1.5); ctx.stroke();

  if (g.state !== 'climb') return;
  // load rings at each contact: green → amber → red, pulsing when slipping
  for (const l of cl.L) {
    if (!l.hold) continue;
    const e = pos(l.end), v = clamp(Math.max(l.ratio, l.slip), 0, 1.2);
    const R0 = (l.hand ? 10 : 11) * c.z;
    ctx.lineWidth = 3.2 * c.z; ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.arc(c.sx(e.x), c.sy(e.y), R0, 0, 7); ctx.stroke();
    ctx.strokeStyle = `hsl(${(1 - clamp(v, 0, 1)) * 120},92%,${55 + (l.slip > 0.05 ? Math.sin(t / 50) * 12 : 0)}%)`;
    ctx.beginPath(); ctx.arc(c.sx(e.x), c.sy(e.y), R0, -Math.PI / 2, -Math.PI / 2 + Math.max(0.12, clamp(v, 0, 1)) * Math.PI * 2); ctx.stroke();
    if (l.slip > 0.05) { ctx.strokeStyle = `rgba(255,60,40,${clamp(l.slip, 0, 1) * 0.8})`; ctx.lineWidth = 2 * c.z; ctx.beginPath(); ctx.arc(c.sx(e.x), c.sy(e.y), R0 + 4 * c.z + l.slip * 3 * c.z, 0, 7); ctx.stroke(); }
  }
};

// reach circle, holds in reach, intent arrows, throw trail
RP.drawOverlays = function (ui) {
  const ctx = this.ctx, c = this.cam, g = this.game, cl = g.cl, t = this.t;
  if (g.state !== 'climb') return;
  for (const l of cl.L) {
    const e = cl.p[l.end];
    if (l.drag) {
      const r = cl.p[l.root];
      ctx.setLineDash([5 * c.z, 6 * c.z]); ctx.strokeStyle = '#ffffff70'; ctx.lineWidth = 1.6 * c.z;
      ctx.beginPath(); ctx.arc(c.sx(r.x), c.sy(r.y), l.hi * c.z, 0, 7); ctx.stroke(); ctx.setLineDash([]);
      // holds this limb could take, with a tick showing the way you'd pull them
      for (const h of g.holds) {
        if (l.hand && h.T.footOnly) continue;
        const d = Math.hypot(h.x - r.x, h.y - r.y); if (d > l.hi + 6 || d < l.lo) continue;
        ctx.strokeStyle = '#ffffffb0'; ctx.lineWidth = 1.6 * c.z; ctx.beginPath(); ctx.arc(c.sx(h.x), c.sy(h.y), (h.r + 4) * c.z, 0, 7); ctx.stroke();
        if (l.hand) { const ax = Math.cos(h.a), ay = Math.sin(h.a); ctx.beginPath(); ctx.moveTo(c.sx(h.x - ax * (h.r + 4)), c.sy(h.y - ay * (h.r + 4))); ctx.lineTo(c.sx(h.x - ax * (h.r + 10)), c.sy(h.y - ay * (h.r + 10))); ctx.stroke(); }
      }
      const tgt = l.target || g.holdAt(l.drag.x, l.drag.y, l);
      if (tgt) {
        // where THIS limb is going: green if it can get there from here, red if not
        const ok = g.canReach(l, tgt.x, tgt.y), col = l.returning ? '#ffffff90' : ok ? '#7dffb0' : '#ff6a55', X = c.sx(tgt.x), Y = c.sy(tgt.y), R = (tgt.r + 7) * c.z;
        ctx.strokeStyle = col; ctx.lineWidth = 2.6 * c.z; ctx.beginPath(); ctx.arc(X, Y, R, 0, 7); ctx.stroke();
        for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + t / 600; ctx.beginPath(); ctx.moveTo(X + Math.cos(a) * R, Y + Math.sin(a) * R); ctx.lineTo(X + Math.cos(a) * (R + 6 * c.z), Y + Math.sin(a) * (R + 6 * c.z)); ctx.stroke(); }
        if (l.target) { ctx.strokeStyle = col + ''; ctx.globalAlpha = 0.6; ctx.lineWidth = 1.6 * c.z; ctx.setLineDash([4 * c.z, 4 * c.z]); ctx.beginPath(); ctx.moveTo(c.sx(e.x), c.sy(e.y)); ctx.lineTo(X, Y); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1; }
        if (!ok && !l.returning) { ctx.fillStyle = col; ctx.font = `800 ${Math.max(11, 9 * c.z)}px Rubik,sans-serif`; ctx.textAlign = 'center'; ctx.fillText('out of reach', X, Y - R - 8 * c.z); ctx.textAlign = 'left'; }
      }
      const cand = !tgt && g.findContact(l, l.hand ? SI.CFG.grip.handRadius : SI.CFG.grip.footRadius);
      if (cand) {
        ctx.strokeStyle = '#7dffb0'; ctx.lineWidth = 2.6 * c.z; ctx.beginPath();
        if (cand.h) ctx.arc(c.sx(cand.h.x), c.sy(cand.h.y), (cand.h.r + 6) * c.z, 0, 7); else ctx.arc(c.sx(cand.x), c.sy(cand.y), 9 * c.z, 0, 7);
        ctx.stroke();
        if (!cand.h) { ctx.fillStyle = '#7dffb0'; ctx.font = `700 ${9 * c.z}px Rubik,sans-serif`; ctx.textAlign = 'center'; ctx.fillText(cand.kind === 'vol' ? 'volume' : 'smear', c.sx(cand.x), c.sy(cand.y) - 12 * c.z); ctx.textAlign = 'left'; }
      }
      // out of reach: show the strain line from the hand to the finger
      const dd = Math.hypot(l.drag.x - e.x, l.drag.y - e.y);
      if (dd > 8 && !l.target) { ctx.strokeStyle = `rgba(255,${g.ctx.overreach > 0 ? 120 : 255},${g.ctx.overreach > 0 ? 80 : 255},0.55)`; ctx.lineWidth = 1.5 * c.z; ctx.setLineDash([3 * c.z, 4 * c.z]); ctx.beginPath(); ctx.moveTo(c.sx(e.x), c.sy(e.y)); ctx.lineTo(c.sx(l.drag.x), c.sy(l.drag.y)); ctx.stroke(); ctx.setLineDash([]); }
    } else if (!l.hold && l.thrown <= 0) {
      ctx.strokeStyle = `rgba(255,255,255,${0.45 + 0.35 * Math.sin(t / 180)})`; ctx.lineWidth = 2.2 * c.z; ctx.beginPath(); ctx.arc(c.sx(e.x), c.sy(e.y), 13 * c.z, 0, 7); ctx.stroke();
    }
    if (l.thrown > 0 && !l.hold) { ctx.fillStyle = '#ffffff55'; ctx.beginPath(); ctx.arc(c.sx(e.x), c.sy(e.y), 7 * c.z, 0, 7); ctx.fill(); }
  }
  // the selected limb: highlighted along its length, a ring + tag at the hand/foot, its reachable holds dotted
  const k = ui && ui.sel;
  if (k != null && cl.L[k]) {
    const l = cl.L[k], p = cl.p, e = p[l.end], Y = '#ffd84d';
    let jx = 0; if (this.shakeT > 0 && this.shakeK === k) { this.shakeT -= 1 / 60; jx = Math.sin(this.shakeT * 70) * 4 * this.shakeT / 0.4; }
    ctx.save(); ctx.translate(jx * c.z, 0);
    ctx.strokeStyle = Y + '66'; ctx.lineWidth = 7 * c.z; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(c.sx(p[l.root].x), c.sy(p[l.root].y)); ctx.lineTo(c.sx(p[l.mid].x), c.sy(p[l.mid].y)); ctx.lineTo(c.sx(e.x), c.sy(e.y)); ctx.stroke();
    const pulse = 1 + 0.08 * Math.sin(t / 160);
    ctx.strokeStyle = Y; ctx.lineWidth = Math.max(2, 2.6 * c.z); ctx.beginPath(); ctx.arc(c.sx(e.x), c.sy(e.y), 15 * c.z * pulse, 0, 7); ctx.stroke();
    const tag = (l.s < 0 ? 'L ' : 'R ') + (l.hand ? 'hand' : 'foot'), fs = Math.max(11, 9 * c.z);
    ctx.font = `800 ${fs}px Rubik,sans-serif`; ctx.textAlign = 'center';
    const ty = c.sy(e.y) + (l.hand ? -1 : 1) * (15 * c.z + fs * 0.9), tw = ctx.measureText(tag).width + 10;
    ctx.fillStyle = '#000000a0'; ctx.fillRect(c.sx(e.x) - tw / 2, ty - fs * 0.85, tw, fs * 1.25);
    ctx.fillStyle = Y; ctx.fillText(tag, c.sx(e.x), ty); ctx.textAlign = 'left';
    ctx.restore();
    if (!l.drag) {
      const r = p[l.root];
      for (const h of g.holds) {
        if (l.hand && h.T.footOnly) continue;
        if (l.hold && l.hold.h === h) continue;
        const d = Math.hypot(h.x - r.x, h.y - r.y); if (d > l.hi + 6 || d < l.lo) continue;
        ctx.strokeStyle = Y + '80'; ctx.lineWidth = 1.4 * c.z; ctx.setLineDash([2.5 * c.z, 3.5 * c.z]);
        ctx.beginPath(); ctx.arc(c.sx(h.x), c.sy(h.y), (h.r + 4) * c.z, 0, 7); ctx.stroke(); ctx.setLineDash([]);
      }
    }
  }
  // body drag: where you're asking the hips to go vs where they can go
  if (g.body && g.goal) {
    const hp = cl.hips(), it = { x: g.body.x + g.body.ox, y: g.body.y + g.body.oy };
    ctx.strokeStyle = '#ffffff55'; ctx.lineWidth = 1.5 * c.z; ctx.setLineDash([4 * c.z, 4 * c.z]);
    ctx.beginPath(); ctx.moveTo(c.sx(hp.x), c.sy(hp.y)); ctx.lineTo(c.sx(it.x), c.sy(it.y)); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = '#ffffffaa'; ctx.beginPath(); ctx.arc(c.sx(g.goal.x), c.sy(g.goal.y), 4 * c.z, 0, 7); ctx.fill();
  }
};

RP.addFx = function (f) { this.fx.push(Object.assign({ t: 0 }, f)); };
RP.shake = function (k) { this.shakeK = k; this.shakeT = 0.4; }; // "no" wobble on the selected limb
RP.drawFx = function () {
  const ctx = this.ctx, c = this.cam;
  ctx.textAlign = 'center';
  for (let i = this.fx.length - 1; i >= 0; i--) {
    const f = this.fx[i]; f.t += 1 / 60; const life = f.life || 0.9;
    if (f.t > life) { this.fx.splice(i, 1); continue; }
    const k = f.t / life;
    if (f.ring) {
      const R = (f.r + k * 8) * c.z, X = c.sx(f.x), Y = c.sy(f.y);
      ctx.globalAlpha = 1 - k; ctx.strokeStyle = f.col; ctx.lineWidth = Math.max(2, 3 * c.z);
      ctx.beginPath(); ctx.arc(X, Y, R, 0, 7); ctx.stroke();
      if (f.cross) { const q = R * 0.55; ctx.beginPath(); ctx.moveTo(X - q, Y - q); ctx.lineTo(X + q, Y + q); ctx.moveTo(X + q, Y - q); ctx.lineTo(X - q, Y + q); ctx.stroke(); }
    } else if (f.txt) { ctx.globalAlpha = 1 - k; ctx.fillStyle = f.col || '#fff'; ctx.font = `900 ${Math.max(f.small ? 12 : 14, (f.small ? 10 : 13) * c.z)}px Rubik,sans-serif`; ctx.fillText(f.txt, c.sx(f.x), c.sy(f.y - k * (f.small ? 12 : 26))); }
    else { ctx.globalAlpha = (1 - k) * 0.7; ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(c.sx(f.x + f.dx * k), c.sy(f.y + f.dy * k), (2 + k * 6) * c.z, 0, 7); ctx.fill(); }
  }
  ctx.globalAlpha = 1; ctx.textAlign = 'left';
};
RP.chalk = function (x, y, n = 6) { for (let k = 0; k < n; k++) this.addFx({ x, y, dx: (Math.random() - 0.5) * 26, dy: -Math.random() * 20 - 2, life: 0.8 }); };

// side-view profile gauge: the wall's real shape and where you are on it
RP.drawProfile = function () {
  const ctx = this.ctx, g = this.game, wall = g.wall, c = this.cam;
  if (g.state === 'menu') return;
  const H = 104, x0 = 12, y0 = this.h - 18, segs = wall.segs;
  let zmin = 0, zmax = 0, hmax = 0; for (const s of segs) { const z1 = s.z0 + Math.sin(s.th) * (s.s1 - s.s0); zmin = Math.min(zmin, s.z0, z1); zmax = Math.max(zmax, s.z0, z1); hmax = Math.max(hmax, s.h0 + Math.cos(s.th) * (s.s1 - s.s0)); }
  const sc = H / Math.max(hmax, 300), w = (zmax - zmin) * sc + 26;
  ctx.fillStyle = '#0000006a'; ctx.beginPath(); ctx.roundRect(x0 - 6, y0 - H - 10, w + 12, H + 18, 8); ctx.fill();
  const px = z => x0 + 6 + (z - zmin) * sc, py = hgt => y0 - hgt * sc;
  ctx.strokeStyle = '#e8c79a'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(px(0), py(0));
  for (const s of segs) { const z1 = s.z0 + Math.sin(s.th) * (s.s1 - s.s0), h1 = s.h0 + Math.cos(s.th) * (s.s1 - s.s0); ctx.lineTo(px(z1), py(h1)); }
  ctx.stroke();
  ctx.strokeStyle = '#3567b8'; ctx.beginPath(); ctx.moveTo(x0 - 2, y0); ctx.lineTo(x0 + w + 2, y0); ctx.stroke();
  // climber dot: hips at their hidden distance off the wall
  const hp = g.cl.hips(), z = wall.depthAt(hp.y), hg = wall.realHeight(hp.y), th = wall.angleAt(hp.y), dh = (g.ctx.op && g.ctx.op.dHip) || 16;
  const zx = z + Math.cos(th) * dh, hy = hg - Math.sin(th) * dh;
  ctx.fillStyle = '#ff7a3d'; ctx.beginPath(); ctx.arc(px(zx), py(hy), 4, 0, 7); ctx.fill();
  const top = g.holds[g.holds.length - 1];
  ctx.fillStyle = '#ffd23f'; ctx.beginPath(); ctx.arc(px(wall.depthAt(top.y)), py(wall.realHeight(top.y)), 3, 0, 7); ctx.fill();
  ctx.fillStyle = '#fff9'; ctx.font = '700 10px Rubik,sans-serif'; ctx.fillText(Math.round(th / R) + '°', x0, y0 - H - 14 + 12);
};

SI.Renderer = Renderer;
SI.shade = shade;
})(globalThis.SI = globalThis.SI || {});
