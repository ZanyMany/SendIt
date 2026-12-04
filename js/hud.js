// DOM UI: problem list, HUD (energy bar, per-arm pump, rest indicator), toasts, send overlay, haptics, save data.
(function (SI) {
'use strict';
const $ = id => document.getElementById(id);
const KEY = 'sendit-v2';

function Hud(game) {
  this.g = game; this.save = {};
  try { this.save = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) {}
  this.onStart = null; this.onRetry = null; this.onPick = null;
  this.pad = [...document.querySelectorAll('#pad button')];
  for (const b of this.pad) {
    b.addEventListener('pointerdown', e => e.stopPropagation());
    b.onclick = () => this.onPick && this.onPick(+b.dataset.k);
  }
  $('menuB').onclick = () => this.menu();
  $('retry').onclick = () => this.onRetry && this.onRetry();
  $('next').onclick = () => this.start(Math.min(this.g.cur + 1, SI.ROUTES.length - 1));
  $('again').onclick = () => this.start(this.g.cur);
  $('toMenu').onclick = () => this.menu();
  this.tt = 0; this.last = {};
}
const HP = Hud.prototype;
HP.store = function () { try { localStorage.setItem(KEY, JSON.stringify(this.save)); } catch (e) {} };
HP.buzz = function (p) { try { navigator.vibrate && navigator.vibrate(p); } catch (e) {} };
HP.toast = function (a, b) {
  const t = $('toast'); t.textContent = a;
  if (b) { const s = document.createElement('div'); s.style.cssText = 'font-size:15px;font-weight:500;opacity:.85'; s.textContent = b; t.append(s); }
  t.classList.add('on'); clearTimeout(this.tt); this.tt = setTimeout(() => t.classList.remove('on'), 1300);
};
const ink = c => { const n = parseInt(c.slice(1), 16); return ((n >> 16) * 0.3 + (n >> 8 & 255) * 0.59 + (n & 255) * 0.11) < 90 ? '#fff' : '#111'; };

HP.menu = function () {
  this.g.state = 'menu'; $('hud').hidden = true; $('sent').hidden = true;
  const list = $('list'); list.textContent = '';
  SI.ROUTES.forEach((pr, i) => {
    const b = document.createElement('button'); b.className = 'prob';
    const g = document.createElement('span'); g.className = 'g'; g.textContent = pr.g; g.style.background = pr.c; g.style.color = ink(pr.c);
    const n = document.createElement('span'); n.className = 'n'; n.textContent = pr.n;
    const st = document.createElement('small'); st.textContent = pr.style; n.append(st);
    const s = document.createElement('span'); s.className = 's'; const v = this.save[pr.n];
    s.textContent = v ? (v === 1 ? '⚡ Flashed' : '✔ Sent · ' + v + ' tries') : 'Project';
    b.append(g, n, s); b.onclick = () => this.start(i); list.append(b);
  });
  $('menu').hidden = false;
};
HP.start = function (i) {
  $('menu').hidden = true; $('sent').hidden = true; $('hud').hidden = false;
  this.onStart && this.onStart(i);
};
HP.title = function () {
  const pr = this.g.route, pn = $('pn'); pn.textContent = '';
  const b = document.createElement('b'); b.textContent = pr.g; b.style.background = pr.c; b.style.color = ink(pr.c); pn.append(b, pr.n);
  const v = this.save[pr.n];
  $('att').textContent = `${pr.style} · Attempt ${this.g.attempts}` + (v ? ` · Best ${v === 1 ? 'flash' : v + ' tries'}` : '');
};
HP.sent = function () {
  const g = this.g, pr = g.route, prev = this.save[pr.n];
  if (g.cur >= 0 && (!prev || g.attempts < prev)) { this.save[pr.n] = g.attempts; this.store(); }
  $('sentT').textContent = g.attempts === 1 ? 'FLASH!' : 'SENT!';
  $('sentS').textContent = `${pr.g} · ${pr.n} · ${g.attempts} attempt${g.attempts > 1 ? 's' : ''} · ${g.time.toFixed(0)}s`;
  $('next').hidden = g.cur < 0 || g.cur >= SI.ROUTES.length - 1; $('sent').hidden = false;
  this.buzz([20, 40, 20, 40, 60]);
};
// per-frame meters; only touch the DOM when something visibly changed
// limb pad: which limb is selected, which ones are hanging free
HP.setSel = function (k) { for (const b of this.pad) b.setAttribute('aria-pressed', String(+b.dataset.k === k)); };
HP.update = function () {
  const cl = this.g.cl, free = cl.L.map(l => !l.hold).join();
  if (free !== this.last.free) { this.pad.forEach((b, i) => b.classList.toggle('free', !cl.L[i].hold)); this.last.free = free; }
  const st = this.g.st, L = this.last;
  const e = Math.round(st.energy);
  if (e !== L.e) { const b = $('st'); b.style.width = e + '%'; b.style.background = e > 60 ? '#41d17f' : e > 30 ? '#f2c230' : '#ff4d4d'; L.e = e; }
  for (const i of [0, 1]) {
    const p = Math.round(st.pump[i] * 50) * 2;
    if (p !== L['p' + i]) { const b = $(i ? 'pumpR' : 'pumpL'); b.style.height = p + '%'; b.style.background = p > 70 ? '#ff4d4d' : p > 40 ? '#f2a030' : '#e8c79a'; L['p' + i] = p; }
  }
  const r = this.g.state === 'climb' && st.recovering > 0.5;
  if (r !== L.r) { $('rest').classList.toggle('on', r); L.r = r; }
};

SI.Hud = Hud;
})(globalThis.SI = globalThis.SI || {});
