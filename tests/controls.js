// Limb-control test in a real browser (Playwright + Chromium): every action is a real mouse / touch / key event on
// the page, exactly what a player does. Checks that the limb the player picks is the one that moves, to the hold the
// player aimed at, and that nothing else is ever substituted.
// Usage: node tests/controls.js        (exit code 1 on any failure)
const { chromium } = require('playwright');
const path = require('path');
const URL = 'file://' + path.resolve(__dirname, '..', 'index.html');
const sleep = ms => new Promise(r => setTimeout(r, ms));

// lab wall: start hands on a jug (L) and a crimp (R)
const LAB = { n: 'Controls lab', g: 'V?', c: '#4ec5d6', style: 'test', wall: { profile: [[460, 0]] }, holds: [
  [180, -150, 'J'], [222, -152, 'C'], [185, -40, 'F'], [220, -42, 'F'],
  [250, -205, 'J'],  // 4 up-right
  [160, -205, 'J'],  // 5 up-left
  [156, -64, 'F'],   // 6 left foot chip
  [248, -66, 'F'],   // 7 right foot chip
  [292, -172, 'J'],  // 8 far right: right hand only
  [200, -335, 'J'],  // 9 far above: nobody
  [201, -420, 'J']] };

let fails = 0;
const check = (name, cond, info) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${cond ? '' : '  ' + JSON.stringify(info)}`); if (!cond) fails++; };

async function setup(p) {
  await p.evaluate(lab => {
    const i = SI.ROUTES.findIndex(r => r.n === lab.n); const k = i >= 0 ? i : SI.ROUTES.push(lab) - 1;
    SI.app.hud.start(k); SI.app.cam.t = 99; // skip the overview pan
    const g = SI.app.game; g._ev = []; if (!g._hooked) { g._hooked = 1; g.on(e => g._ev && g._ev.push(e.type + (e.limb ? ':' + e.limb.id : '') + (e.h ? '@' + e.h.i : ''))); }
  }, LAB);
  await sleep(700);
}
const state = p => p.evaluate(() => { const g = SI.app.game; return { holds: g.cl.L.map(l => l.hold ? (l.hold.h ? l.hold.h.i : l.hold.kind) : null), sel: SI.app.input.sel, ev: g._ev.splice(0), st: g.state, reach: g.cl.L.map(l => [8, 9].map(i => g.canReach(l, g.holds[i].x, g.holds[i].y))) }; });
const at = (p, what) => p.evaluate(what => {
  const { game, cam } = SI.app, cl = game.cl, r = document.getElementById('c').getBoundingClientRect();
  const pt = typeof what === 'number' ? game.holds[what] : cl.p[cl.L[+what.slice(1)].end];
  return { x: r.left + cam.sx(pt.x), y: r.top + cam.sy(pt.y) };
}, what);
async function tap(p, xy, touch) { if (touch) await p.touchscreen.tap(xy.x, xy.y); else { await p.mouse.move(xy.x, xy.y); await p.mouse.down(); await sleep(40); await p.mouse.up(); } await sleep(60); }
// a press-move-release; on the phone as a real touch stream (CDP), elsewhere with the mouse
async function drag(p, a, b, mid, touch) {
  if (touch) {
    const cdp = await p.context().newCDPSession(p), T = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
    await T('touchStart', a.x, a.y);
    for (let i = 1; i <= 25; i++) { await T('touchMove', a.x + (b.x - a.x) * i / 25, a.y + (b.y - a.y) * i / 25); await sleep(16); if (mid && i === 12) await mid(); }
    await sleep(120); await T('touchEnd'); await cdp.detach(); return;
  }
  await p.mouse.move(a.x, a.y); await p.mouse.down();
  for (let i = 1; i <= 25; i++) { await p.mouse.move(a.x + (b.x - a.x) * i / 25, a.y + (b.y - a.y) * i / 25); await sleep(16); if (mid && i === 12) await mid(); }
  await sleep(120); await p.mouse.up();
}
const pad = (p, k) => p.click(`#pad button[data-k="${k}"]`);

async function suite(p, touch, tag) {
  const T = s => `[${tag}] ${s}`;
  // 1. both hands on holds; pick the right hand, aim up-right: the right hand moves, the left stays
  await setup(p);
  if (touch) await pad(p, 1); else await tap(p, await at(p, 'L1'));
  let s = await state(p); check(T('1 tapping a hand selects it without letting go'), s.sel === 1 && s.holds[1] === 1, s);
  await tap(p, await at(p, 4), touch); await sleep(1300);
  s = await state(p); check(T('1 the selected right hand moves to the hold aimed at; left hand untouched'), s.holds[1] === 4 && s.holds[0] === 0 && s.holds[2] === 2 && s.holds[3] === 3, s);

  // 2. both hands on the same hold: match, then pick the right hand out of the stack and move it
  // (a tap on the right hand would select it, so matching is a drag of the selected hand onto the occupied hold)
  if (touch) await pad(p, 0); else await p.keyboard.press('q');
  await tap(p, await at(p, 'L1'), touch);
  s = await state(p); check(T('2 tapping the other hand selects it (no move) and hints how to match'), s.sel === 1 && s.ev.includes('hint') && String(s.holds) === '0,4,2,3', s);
  if (touch) await pad(p, 0); else await p.keyboard.press('q');
  await drag(p, await at(p, 'L0'), await at(p, 4), null, touch); await sleep(1300);
  s = await state(p); check(T('2 left hand dragged onto the right hand\'s hold matches it'), s.holds[0] === 4 && s.holds[1] === 4, s);
  s = await state(p); check(T('2 the dragged left hand is the selected one'), s.sel === 0, s);
  await tap(p, await at(p, 'L0'), touch); // tapping the selected hand on a stack cycles to the next limb there
  s = await state(p); check(T('2 tapping the stack switches to the right hand, nothing moves'), s.sel === 1 && s.holds[0] === 4 && s.holds[1] === 4, s);
  await tap(p, await at(p, 'L0'), touch);
  s = await state(p); check(T('2 tapping again cycles back to the left hand'), s.sel === 0, s);
  await tap(p, await at(p, 'L0'), touch);
  await tap(p, await at(p, 8), touch); await sleep(1500);
  s = await state(p); check(T('2 the right hand leaves the matched hold for the one aimed at; the left stays on it'), s.ev.includes('reached:1@8') && s.holds[0] === 4 && !s.ev.some(x => /^(aim|reached):0/.test(x)), s);

  // 3. both feet on: drag the left foot to a chip; the right foot doesn't move
  await setup(p);
  if (touch) await pad(p, 2); else await p.keyboard.press('a');
  await tap(p, await at(p, 6), touch); await sleep(400);
  s = await state(p); check(T('3 a foot step above the hips is refused ("stand up first"), nothing moves'), s.ev.includes('unreachable:2@6') && String(s.holds) === '0,1,2,3', s);
  const hp = await p.evaluate(() => { const { game, cam } = SI.app, h = game.cl.hips(), r = document.getElementById('c').getBoundingClientRect(); return { x: r.left + cam.sx(h.x), y: r.top + cam.sy(h.y), z: cam.z }; });
  await drag(p, hp, { x: hp.x, y: hp.y - 34 * hp.z }, null, touch); await sleep(500);
  await drag(p, await at(p, 'L2'), await at(p, 6), null, touch);
  await sleep(1200);
  s = await state(p); check(T('3 the left foot moves to its chip; right foot and hands stay'), s.holds[2] === 6 && s.holds[3] === 3 && s.holds[0] === 0 && s.holds[1] === 1, s);

  if (touch) await pad(p, 3); else await p.keyboard.press('s');
  await tap(p, await at(p, 7), touch); await sleep(1200);
  s = await state(p); check(T('3 then the right foot (selected) goes to its chip; left foot stays'), s.holds[3] === 7 && s.holds[2] === 6, s);

  // 4. one hand on a crimp, the other on a jug: move each one on purpose
  await setup(p);
  if (touch) await pad(p, 0); else await p.keyboard.press('q');
  await tap(p, await at(p, 5), touch); await sleep(1300);
  s = await state(p); check(T('4 the jug hand moves while the other stays on the crimp'), s.holds[0] === 5 && s.holds[1] === 1, s);
  if (touch) await pad(p, 1); else await p.keyboard.press('w');
  await tap(p, await at(p, 4), touch); await sleep(1300);
  s = await state(p); check(T('4 then the crimp hand moves; the other hand stays'), s.holds[1] === 4 && s.holds[0] === 5, s);

  // 5. a hold only the right hand can reach: the left hand refuses (and says so), the right one takes it
  await setup(p);
  s = await state(p); check(T('5 hold 8 is reachable by the right hand only'), s.reach[1][0] && !s.reach[0][0], s.reach);
  if (touch) await pad(p, 0); else await p.keyboard.press('q');
  await tap(p, await at(p, 8), touch); await sleep(500);
  s = await state(p); check(T('5 left hand: "out of reach", nothing lets go, nothing else moves'), s.ev.includes('unreachable:0@8') && String(s.holds) === '0,1,2,3' && s.sel === 0, s);
  if (touch) await pad(p, 1); else await p.keyboard.press('w');
  await tap(p, await at(p, 8), touch); await sleep(1400);
  s = await state(p); check(T('5 right hand reaches it'), s.holds[1] === 8 && s.holds[0] === 0, s);

  // 6. an impossible move: no limb is substituted, nobody lets go
  await setup(p);
  for (const k of [0, 1, 2, 3]) { if (touch) await pad(p, k); else await p.keyboard.press('qwas'[k]); await tap(p, await at(p, 9), touch); await sleep(150); }
  await sleep(500);
  s = await state(p); check(T('6 unreachable for every limb: four refusals, every limb still where it was'), String(s.holds) === '0,1,2,3' && ['unreachable:0@9', 'unreachable:1@9', 'unreachable:2@9', 'unreachable:3@9'].every(x => s.ev.includes(x)) && !s.ev.some(x => /aim|grab|reached/.test(x)), s);

  // 7. rapid switching
  await setup(p);
  if (!touch) {
    for (const c of 'qwaswqa') await p.keyboard.press(c);
    s = await state(p); check(T('7 rapid keys: the last key wins'), s.sel === 2, s);
  }
  for (const k of [1, 2, 1, 3, 0]) await pad(p, k);
  s = await state(p); check(T('7 rapid pad taps: the last tap wins, nothing moved'), s.sel === 0 && String(s.holds) === '0,1,2,3', s);
  if (!touch) {
    // switching selection DURING a drag never hands the move to another limb
    await drag(p, await at(p, 'L0'), await at(p, 5), () => p.keyboard.press('s'));
    await sleep(1200);
    s = await state(p); check(T('7 key during a left-hand drag: the left hand still lands; right foot untouched; next selection = right foot'), s.holds[0] === 5 && s.holds[3] === 3 && s.sel === 3, s);
  }
}

(async () => {
  const b = await chromium.launch();
  for (const [tag, opts, touch] of [['desktop', { viewport: { width: 1280, height: 800 } }, false], ['phone', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, true]]) {
    const p = await b.newPage(opts);
    const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
    await p.goto(URL); await sleep(300);
    await suite(p, touch, tag);
    check(`[${tag}] no page errors`, !errs.length, errs);
    await p.close();
  }
  await b.close();
  console.log(fails ? `\n${fails} check(s) FAILED` : '\nall control checks pass');
  process.exitCode = fails ? 1 : 0;
})();
