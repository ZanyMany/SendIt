// Wall model: an unfolded climbing surface. Physics runs in the unfolded plane (x across, y along the surface,
// y down, ground at 0). The wall's real shape lives in a hidden depth axis z (toward the viewer):
// each profile segment has an angle (deg, + overhang, - slab). Volumes are 3D solids bolted on the surface.
(function (SI) {
'use strict';
const R = Math.PI / 180;

function Wall(def) {
  def = def || {};
  this.width = def.width || 400;
  // segments from the ground up
  const prof = def.profile || [[460, 0]];
  this.segs = [];
  let s = 0, z = 0, hgt = 0;
  for (const [len, deg] of prof) {
    const th = deg * R;
    this.segs.push({ s0: s, s1: s + len, deg, th, z0: z, h0: hgt });
    s += len; z += Math.sin(th) * len; hgt += Math.cos(th) * len;
  }
  this.height = s;           // along-surface length
  this.zTop = z;
  this.volumes = (def.volumes || []).map(v => buildVolume(v));
  this.blend = 7;            // cm over which folds blend for physics
}

Wall.prototype.seg = function (y) {
  const s = -y;
  for (const g of this.segs) if (s < g.s1) return g;
  return this.segs[this.segs.length - 1];
};
// wall angle (radians) at a height, softly blended across folds
Wall.prototype.angleAt = function (y) {
  const s = -y, b = this.blend;
  for (let i = 0; i < this.segs.length; i++) {
    const g = this.segs[i];
    if (s < g.s1 || i === this.segs.length - 1) {
      if (i > 0 && s < g.s0 + b) { const p = this.segs[i - 1], t = (s - g.s0 + b) / (2 * b); return p.th + (g.th - p.th) * Math.max(0, Math.min(1, t)); }
      const n = this.segs[i + 1];
      if (n && s > g.s1 - b) { const t = (s - g.s1 + b) / (2 * b); return g.th + (n.th - g.th) * Math.max(0, Math.min(1, t)); }
      return g.th;
    }
  }
  return 0;
};
// depth of the surface toward the viewer at height y
Wall.prototype.depthAt = function (y) {
  const g = this.seg(y), s = Math.min(-y, g.s1);
  return g.z0 + Math.sin(g.th) * Math.max(0, s - g.s0);
};
// real (vertical) height of a surface point — used by the profile gauge
Wall.prototype.realHeight = function (y) {
  const g = this.seg(y), s = Math.min(-y, g.s1);
  return g.h0 + Math.cos(g.th) * Math.max(0, s - g.s0);
};

// ---------- volumes ----------
// kinds: 'pyr' (rectangular pyramid), 'tri' (triangular pyramid), 'prism' (horizontal ridge), 'box' (frustum with a front face), 'wedge' (shelf)
function buildVolume(v) {
  const { x, y, w = 80, h = 60, d = 30, kind = 'pyr', rot = 0 } = v;
  let base = [], top = [], faces = [];
  const hw = w / 2, hh = h / 2;
  if (kind === 'tri') {
    const up = v.down ? 1 : -1; // apex direction of the triangle footprint
    base = [[0, up * hh * 1.15], [hw, -up * hh * 0.85], [-hw, -up * hh * 0.85]];
    top = [[0, 0, d]];
    faces = [[0, 1, 3], [1, 2, 3], [2, 0, 3]];
  } else if (kind === 'prism') {
    const rt = v.ridge != null ? v.ridge : 0.5, ry = -hh + h * rt;
    base = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]];
    top = [[-hw * 0.92, ry, d], [hw * 0.92, ry, d]];
    faces = [[0, 1, 5, 4], [3, 2, 5, 4].reverse(), [0, 4, 3], [1, 2, 5]];
  } else if (kind === 'box' || kind === 'wedge') {
    const it = kind === 'wedge' ? 0.55 : 0.6;
    base = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]];
    if (kind === 'wedge') top = [[-hw * 0.85, -hh * 0.2, d], [hw * 0.85, -hh * 0.2, d], [hw * 0.9, hh * 0.9, d * 0.5], [-hw * 0.9, hh * 0.9, d * 0.5]];
    else top = [[-hw * it, -hh * it, d], [hw * it, -hh * it, d], [hw * it, hh * it, d], [-hw * it, hh * it, d]];
    faces = [[0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7], [4, 5, 6, 7]];
  } else { // pyr
    base = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]];
    const ax = (v.ax || 0) * hw, ay = (v.ay || 0) * hh;
    top = [[ax, ay, d]];
    faces = [[0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4]];
  }
  const c = Math.cos(rot * R), s = Math.sin(rot * R);
  const P = [...base.map(p => [p[0], p[1], 0]), ...top].map(([px, py, pz]) => [x + px * c - py * s, y + px * s + py * c, pz]);
  const F = faces.map(ix => {
    const pts = ix.map(i => P[i]);
    // newell normal
    let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]);
    }
    let l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    if (nz < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const il = Math.hypot(nx, ny);
    return {
      pts, n: [nx, ny, nz],
      // in-plane direction a foot/hand presses INTO this face, and how much the face points "up" (a ledge)
      press: il > 1e-3 ? [-nx / il, -ny / il] : [0, 1],
      tilt: il,                     // 0 = parallel to wall (pure smear), 1 = perpendicular (a step)
      ledge: Math.max(0, -ny),      // faces up
    };
  });
  const xs = P.map(p => p[0]), ys = P.map(p => p[1]);
  return { def: v, color: v.color || '#4a5560', P, faces: F, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
}

function inPoly(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}
// which volume face (if any) is under an in-plane point
Wall.prototype.faceAt = function (x, y) {
  for (const v of this.volumes) {
    const [x0, y0, x1, y1] = v.box;
    if (x < x0 || x > x1 || y < y0 || y > y1) continue;
    for (const f of v.faces) if (inPoly(x, y, f.pts)) return { vol: v, face: f };
  }
  return null;
};
// a surface a foot can smear on (no hold): a volume face, or bare wall that isn't overhanging
Wall.prototype.smearAt = function (x, y) {
  if (x < 4 || x > this.width - 4 || y > -2 || -y > this.height) return null;
  const vf = this.faceAt(x, y);
  if (vf) return { kind: 'vol', face: vf.face, vol: vf.vol };
  if (this.angleAt(y) > 6 * R) return null;
  return { kind: 'wall' };
};

SI.Wall = Wall;
SI.inPoly = inPoly;
})(globalThis.SI = globalThis.SI || {});
