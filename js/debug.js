// Debug mode (key D, or ?debug in the URL): draws the physics state on top of the game and offers live tuning
// sliders for the main parameters in SI.CFG. Nothing here changes the simulation unless you move a slider.
(function (SI) {
'use strict';
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

// [section, key, min, max, step]
const TUNE = [
  ['muscle', 'armPull', 0.3, 1.6, 0.05], ['muscle', 'legPushMid', 0.5, 2.5, 0.05], ['muscle', 'braceLeg', 0, 1, 0.05],
  ['muscle', 'armSpeed', 20, 200, 5], ['muscle', 'legSpeed', 20, 250, 5], ['muscle', 'core', 0, 0.4, 0.01],
  ['grip', 'handSlipRate', 1, 30, 1], ['grip', 'footSlipRate', 1, 30, 1], ['grip', 'smearMu', 0.2, 1.5, 0.05],
  ['wall', 'incutWeight', 0.8, 2, 0.05], ['wall', 'hipDepthFlex', 0, 50, 1],
  ['stamina', 'pumpRate', 0, 0.4, 0.01], ['stamina', 'armWork', 0, 10, 0.25], ['stamina', 'regen', 0, 15, 0.5],
  ['throw', 'bodyDist', 0.05, 0.4, 0.01], ['throw', 'catchRadius', 2, 14, 1, 'grip'],
];

function Debug(game, renderer) {
  this.g = game; this.r = renderer; this.on = /[?&]debug/.test(location.search); this.panel = null;
  addEventListener('keydown', e => { if (e.key === 'd' || e.key === 'D') this.toggle(); });
  if (this.on) this.build();
}
const DP = Debug.prototype;
DP.toggle = function () { this.on = !this.on; if (this.on && !this.panel) this.build(); if (this.panel) this.panel.hidden = !this.on; };
DP.build = function () {
  const p = document.createElement('div'); p.id = 'dbg';
  p.style.cssText = 'position:fixed;right:6px;bottom:6px;width:230px;max-height:55vh;overflow:auto;background:#000c;color:#fff;font:11px/1.3 ui-monospace,monospace;padding:6px 8px;border-radius:8px;z-index:9;touch-action:pan-y';
  const h = document.createElement('div'); h.textContent = 'tuning (D to hide)'; h.style.cssText = 'font-weight:700;margin-bottom:4px'; p.append(h);
  for (const [sec0, key, lo, hi, step, sec1] of TUNE) {
    const sec = sec1 || sec0, row = document.createElement('label'); row.style.cssText = 'display:block;margin:2px 0';
    const val = document.createElement('span'), inp = document.createElement('input');
    inp.type = 'range'; inp.min = lo; inp.max = hi; inp.step = step; inp.value = SI.CFG[sec][key]; inp.style.width = '100%';
    const show = () => { val.textContent = `${sec}.${key} = ${(+inp.value).toFixed(step < 1 ? 2 : 0)}`; };
    inp.oninput = () => { SI.CFG[sec][key] = +inp.value; show(); };
    show(); row.append(val, inp); p.append(row);
  }
  const dump = document.createElement('button'); dump.textContent = 'copy CFG'; dump.onclick = () => { try { navigator.clipboard.writeText(JSON.stringify(SI.CFG, null, 1)); } catch (e) {} };
  p.append(dump); document.body.append(p); this.panel = p;
};

DP.draw = function () {
  if (!this.on) return;
  const g = this.g, cl = g.cl, R = this.r, ctx = R.ctx, c = R.cam, P = cl.p;
  if (!g.wall || g.state === 'menu') return;
  ctx.save(); ctx.lineWidth = 1.5;
  // holds: orientation (pull direction) and usable cone
  for (const h of g.holds) {
    const ax = Math.cos(h.a), ay = Math.sin(h.a), X = c.sx(h.x), Y = c.sy(h.y);
    ctx.strokeStyle = '#0ff'; ctx.beginPath(); ctx.moveTo(X, Y); ctx.lineTo(X + ax * 20 * c.z, Y + ay * 20 * c.z); ctx.stroke();
    if (h.T.cl != null) { const w = Math.acos(clamp(h.T.cl, -1, 1)); ctx.strokeStyle = '#0ff4'; ctx.beginPath(); ctx.moveTo(X, Y); ctx.arc(X, Y, 16 * c.z, h.a - w, h.a + w); ctx.closePath(); ctx.stroke(); }
  }
  // limbs: reach disks, force vectors (BW), load / cap / slip
  ctx.font = '10px ui-monospace,monospace';
  for (const l of cl.L) {
    const r = P[l.root], e = P[l.end];
    ctx.strokeStyle = l.hand ? '#f805' : '#08f5'; ctx.beginPath(); ctx.arc(c.sx(r.x), c.sy(r.y), l.hi * c.z, 0, 7); ctx.stroke();
    ctx.beginPath(); ctx.arc(c.sx(r.x), c.sy(r.y), l.lo * c.z, 0, 7); ctx.stroke();
    if (!l.hold) continue;
    const s = 60 * c.z; ctx.strokeStyle = '#ff0'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(c.sx(e.x), c.sy(e.y)); ctx.lineTo(c.sx(e.x) + l.Fs[0] * s, c.sy(e.y) + l.Fs[1] * s); ctx.stroke(); ctx.lineWidth = 1.5;
    ctx.fillStyle = l.ratio > 1 ? '#f66' : '#fff';
    ctx.fillText(`${l.load.toFixed(2)}/${l.cap.toFixed(2)} r${l.ratio.toFixed(2)}`, c.sx(e.x) + 12, c.sy(e.y) - 4);
    ctx.fillText(`slip ${l.slip.toFixed(2)} tl${l.tl.toFixed(0)}${l.sat ? ' SAT' : ''}`, c.sx(e.x) + 12, c.sy(e.y) + 8);
  }
  // centre of mass, hips goal, support polygon (between the feet) for balance
  const com = cl.com(); ctx.fillStyle = '#f0f'; ctx.beginPath(); ctx.arc(c.sx(com.x), c.sy(com.y), 5, 0, 7); ctx.fill();
  ctx.strokeStyle = '#f0f'; ctx.beginPath(); ctx.moveTo(c.sx(com.x), c.sy(com.y)); ctx.lineTo(c.sx(com.x), c.sy(com.y) + 40); ctx.stroke();
  if (g.goal) { ctx.strokeStyle = '#0f0'; ctx.strokeRect(c.sx(g.goal.x) - 4, c.sy(g.goal.y) - 4, 8, 8); }
  const ft = cl.feet(); if (ft.length) { ctx.strokeStyle = '#f0f8'; ctx.beginPath(); ft.forEach((l, i) => { const p = P[l.end]; i ? ctx.lineTo(c.sx(p.x), c.sy(p.y)) : ctx.moveTo(c.sx(p.x), c.sy(p.y)); }); ctx.stroke(); }
  ctx.restore();
  // text panel
  const op = g.ctx.op || {}, st = g.st;
  const lines = [
    `state ${g.state}  t ${g.time.toFixed(1)}s  moves ${g.moves}`,
    `wall ${(g.wall.angleAt(cl.hips().y) * 57.3).toFixed(0)}°  dHip ${(op.dHip || 0).toFixed(0)}  H ${(op.H || 0).toFixed(2)}  N ${(op.N || 0).toFixed(2)}  bal ${(op.balance || 0).toFixed(2)}`,
    `energy ${st.energy.toFixed(1)}  work ${st.work.toFixed(2)}/s  flow ${st.flow.toFixed(1)}`,
    `pump L ${st.pump[0].toFixed(2)} R ${st.pump[1].toFixed(2)}  grip× ${st.gripMul(0).toFixed(2)}/${st.gripMul(1).toFixed(2)}  tremor ${st.tremor().toFixed(2)}`,
    `overreach ${(g.ctx.overreach || 0).toFixed(0)}  explosive ${cl.explosive > 0 ? 'Y' : '-'}  throwT ${Math.max(0, g.throwT).toFixed(2)}`,
  ];
  ctx.fillStyle = '#000b'; ctx.fillRect(6, R.cam.top + 4, 330, lines.length * 13 + 8);
  ctx.fillStyle = '#fff'; ctx.font = '11px ui-monospace,monospace';
  lines.forEach((s, i) => ctx.fillText(s, 12, R.cam.top + 18 + i * 13));
};

SI.Debug = Debug;
})(globalThis.SI = globalThis.SI || {});
