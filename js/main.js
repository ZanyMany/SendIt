// Boot + main loop: fixed-step simulation (60 Hz, physics substeps inside), camera, render, HUD.
(function (SI) {
'use strict';
const $ = id => document.getElementById(id);
const cv = $('c'), game = new SI.Game(), cam = new SI.Camera(), ren = new SI.Renderer(cv), hud = new SI.Hud(game);
const input = new SI.Input(cv, game, cam), dbg = new SI.Debug(game, ren);
SI.app = { game, cam, ren, hud, input, dbg }; // handy from the console / tests
input.onSelect = k => hud.setSel(k);
hud.onPick = k => input.select(input.sel === k ? null : k);

function resize() {
  const w = innerWidth, h = innerHeight;
  ren.resize(w, h);
  const hudH = $('hud').hidden ? 0 : $('hud').getBoundingClientRect().height;
  cam.resize(w, h, Math.max(hudH - 14, 0), 0);
}
addEventListener('resize', resize);

function start(i) {
  game.load(i); input.reset(); resize(); cam.start(game); ren.decor(game); ren.fx.length = 0; hud.title();
}
hud.onStart = start;
hud.onRetry = () => { if (game.state === 'climb' || game.state === 'fall') { game.place(); input.reset(); } };
addEventListener('keydown', e => { if ((e.key === 'r' || e.key === 'R') && !e.repeat) hud.onRetry(); });

game.on(e => {
  const cl = game.cl;
  switch (e.type) {
    case 'place': hud.title(); cam.overview && (cam.t = Math.max(cam.t, SI.CFG.camera.overview + 1.2)); break;
    case 'grab': {
      const p = cl.p[e.limb.end]; if (e.c.h) ren.chalk(p.x, p.y, e.limb.hand ? 5 : 3);
      hud.buzz(e.limb.hand ? 10 : 6); break;
    }
    case 'catch': { const p = cl.p[e.limb.end]; ren.chalk(p.x, p.y, 9); cam.kick(0, 6); hud.buzz([15, 20, 25]); ren.addFx({ x: p.x, y: p.y - 16, txt: 'caught!', col: '#7dffb0' }); break; }
    case 'throw': cam.kick(0, -3 * e.power); break;
    case 'reached': ren.addFx({ ring: true, x: e.h.x, y: e.h.y, r: e.h.r + 6, col: '#7dffb0', life: 0.5 }); break;
    case 'unreachable': {
      ren.addFx({ ring: true, cross: true, x: e.h.x, y: e.h.y, r: e.h.r + 6, col: '#ff6a55', life: 0.7 });
      ren.addFx({ x: e.h.x, y: e.h.y - e.h.r - 8, txt: e.why, col: '#ff8a70', small: true });
      ren.shake(e.limb.id); hud.buzz(25); break;
    }
    case 'cancel': ren.addFx({ x: e.h.x, y: e.h.y - e.h.r - 8, txt: 'cancelled', col: '#ffffffcc', small: true }); break;
    case 'miss': ren.addFx({ x: e.h.x, y: e.h.y - e.h.r - 8, txt: "can't reach", col: '#ffc46b', small: true }); break;
    case 'hint': ren.addFx({ x: e.x, y: e.y - 10, txt: e.txt, col: '#ffffffcc', small: true, life: 1.1 }); break;
    case 'slip': ren.addFx({ x: e.x, y: e.y - 14, txt: e.txt, col: '#ffb4a0' }); cam.kick(0, e.limb.hand ? 5 : 3); hud.buzz(30); break;
    case 'fall': input.reset(); cam.kick(0, 10); hud.toast('Off!', 'Attempt ' + (game.attempts + 1) + ' coming up'); hud.buzz([40, 30, 40]); break;
    case 'sent': input.reset(); hud.sent(); break;
  }
});

let acc = 0, last = performance.now();
const DT = SI.CFG.world.dt;
// rendering is decoupled from the fixed physics step: each frame draws the body between the last two physics states
// (by how far real time has got into the next step), so motion is smooth at any refresh rate and never stutters
const prev = [], cur = []; let prevOk = false;
const keep = into => { const p = game.cl.p; for (let i = 0; i < p.length; i++) { const q = into[i] || (into[i] = { x: 0, y: 0 }); q.x = p[i].x; q.y = p[i].y; } };
game.on(e => { if (e.type === 'place') prevOk = false; });
function lerpBody(a) {
  const p = game.cl.p; keep(cur);
  if (!prevOk) return;
  for (let i = 0; i < p.length; i++) { p[i].x = prev[i].x + (cur[i].x - prev[i].x) * a; p[i].y = prev[i].y + (cur[i].y - prev[i].y) * a; }
}
const restoreBody = () => { const p = game.cl.p; for (let i = 0; i < p.length; i++) { p[i].x = cur[i].x; p[i].y = cur[i].y; } };
function frame(t) {
  const dt = Math.min(0.05, (t - last) / 1000); last = t;
  if (game.state === 'climb' || game.state === 'fall') {
    acc += dt; let n = 0;
    while (acc >= DT && n < 4) { keep(prev); prevOk = true; game.tick(); acc -= DT; n++; }
    if (n === 4) acc = 0; // slow device: drop time rather than spiral
  }
  if (game.wall) {
    input.track(); input.updFocus();
    const live = game.state === 'climb' || game.state === 'fall';
    if (live) lerpBody(Math.min(1, acc / DT));
    cam.update(dt, game, input.focus);
    ren.frame(game, cam, input, t);
    dbg.draw();
    if (live) restoreBody();
    hud.update();
  }
  requestAnimationFrame(frame);
}

start(0); hud.menu();
const m = /[?&]p=(\d+)/.exec(location.search); if (m) hud.start(+m[1]);
resize();
requestAnimationFrame(frame);
})(globalThis.SI = globalThis.SI || {});
