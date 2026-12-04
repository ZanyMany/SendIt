// Whole-body movement test in a real browser (Playwright + Chromium). Every action is a real key / mouse / touch
// event. The page records every physics tick (hips, shoulders, limb ends, holds) and the checks read that record:
//   - no freeze: while a limb is travelling the torso never stands still (it follows, shifts, counterbalances)
//   - no abrupt stop: the body never goes from moving to dead still in the instant a limb grabs
//   - no teleport: no hand or foot ever moves further in one physics tick than a limb can travel
//   - the limb that was asked to move is the one that moved, to the hold asked for, and the others kept holding
// Usage: node tests/movement.js [desktop|phone]     (exit code 1 on any failure)
const { chromium } = require('playwright');
const path = require('path');
const URL = 'file://' + path.resolve(__dirname, '..', 'index.html');
const sleep = ms => new Promise(r => setTimeout(r, ms));

const VERT = { n: 'Movement lab', g: 'V?', c: '#4ec5d6', style: 'test', wall: { profile: [[460, 0]] }, holds: [
  [180, -150, 'J'], [222, -152, 'J'], [185, -40, 'F'], [220, -42, 'F'],
  [250, -205, 'J'],  // 4 up-right
  [160, -205, 'J'],  // 5 up-left
  [150, -48, 'F'],   // 6 left foot, out to the side
  [237, -153, 'J'],  // 7 right next to the right hand's start hold
  [258, -188, 'J'],  // 8 a long reach for the right hand (beyond arm length: the body has to lean)
  [244, -52, 'F'],   // 9 right foot, a little higher and out
  [201, -420, 'J']] };
const ROOF = { n: 'Overhang lab', g: 'V?', c: '#d68a4e', style: 'test', wall: { profile: [[40, 0], [420, 30]] }, holds: [
  [180, -150, 'J'], [222, -150, 'J'], [185, -40, 'F'], [218, -40, 'F'],
  [154, -158, 'J'],  // 4 out left, within reach of a straight-arm hang
  [201, -400, 'J']] };

let fails = 0;
const check = (name, cond, info) => { console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${cond ? '' : '  ' + JSON.stringify(info)}`); if (!cond) fails++; };

async function setup(p, lab) {
  await p.evaluate(lab => {
    const i = SI.ROUTES.findIndex(r => r.n === lab.n); const k = i >= 0 ? i : SI.ROUTES.push(lab) - 1;
    SI.app.hud.start(k); SI.app.cam.t = 99; // skip the overview pan
    const g = SI.app.game;
    g._ev = []; g._rec = null;
    if (!g._hooked) {
      g._hooked = 1;
      g.on(e => g._ev && g._ev.push(e.type + (e.limb ? ':' + e.limb.id : '') + (e.h ? '@' + e.h.i : '')));
      // record every physics tick
      const tick = g.tick.bind(g);
      g.tick = function () {
        tick();
        if (!g._rec) return;
        const cl = g.cl, hp = cl.hips(), sm = cl.shoulders();
        g._rec.push({ t: g.time, hp: [hp.x, hp.y], sm: [sm.x, sm.y], tilt: cl.tilt(),
          e: cl.L.map(l => [cl.p[l.end].x, cl.p[l.end].y]), busy: cl.L.map(l => !l.hold && !!(l.drag || l.target)),
          h: cl.L.map(l => l.hold ? (l.hold.h ? l.hold.h.i : l.hold.kind) : null) });
      };
    }
  }, lab);
  await sleep(600);
  await p.evaluate(() => { SI.app.game._rec = []; SI.app.game._ev = []; });
}
const holds = p => p.evaluate(() => SI.app.game.cl.L.map(l => l.hold ? (l.hold.h ? l.hold.h.i : l.hold.kind) : null));
const take = p => p.evaluate(() => { const g = SI.app.game, r = { rec: g._rec.splice(0), ev: g._ev.splice(0), st: g.state }; return r; });
const at = (p, what) => p.evaluate(what => {
  const { game, cam } = SI.app, cl = game.cl, r = document.getElementById('c').getBoundingClientRect();
  const pt = typeof what === 'number' ? game.holds[what] : what === 'hips' ? cl.hips() : cl.p[cl.L[+what.slice(1)].end];
  return { x: r.left + cam.sx(pt.x), y: r.top + cam.sy(pt.y), z: cam.z };
}, what);
async function tap(p, xy, touch) { if (touch) await p.touchscreen.tap(xy.x, xy.y); else { await p.mouse.move(xy.x, xy.y); await p.mouse.down(); await sleep(30); await p.mouse.up(); } }
async function drag(p, a, b, touch, steps = 20) {
  if (touch) {
    const cdp = await p.context().newCDPSession(p), T = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
    await T('touchStart', a.x, a.y);
    for (let i = 1; i <= steps; i++) { await T('touchMove', a.x + (b.x - a.x) * i / steps, a.y + (b.y - a.y) * i / steps); await sleep(16); }
    await sleep(100); await T('touchEnd'); await cdp.detach(); return;
  }
  await p.mouse.move(a.x, a.y); await p.mouse.down();
  for (let i = 1; i <= steps; i++) { await p.mouse.move(a.x + (b.x - a.x) * i / steps, a.y + (b.y - a.y) * i / steps); await sleep(16); }
  await sleep(100); await p.mouse.up();
}
const pick = (p, k, touch) => touch ? p.click(`#pad button[data-k="${k}"]`) : p.keyboard.press('qwas'[k]);
// wait until a condition on the limbs' holds is true (or time out); returns ms waited
async function until(p, fn, ms = 3000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn(await holds(p))) return Date.now() - t0; await sleep(40); } return -1; }

// ---- analysis of a recorded tick stream ----
const sp = (a, b, dt) => Math.hypot(a[0] - b[0], a[1] - b[1]) / dt;
function motion(rec) {
  let streak = 0, worst = 0, travel = 0, stops = 0, torsoPath = 0, jump = 0, limbPath = 0, withLimb = 0;
  for (let i = 1; i < rec.length; i++) {
    const a = rec[i - 1], b = rec[i], dt = (b.t - a.t) || 1 / 60;
    const torso = (sp(a.hp, b.hp, dt) + sp(a.sm, b.sm, dt)) / 2 + Math.abs(b.tilt - a.tilt) / dt * 25;
    torsoPath += torso * dt;
    const moving = b.busy.some((x, k) => x && sp(a.e[k], b.e[k], dt) > 15);
    // biggest single-tick jump of any hand/foot (a limb at top speed covers ~5.5 cm per tick; more is a teleport)
    for (let k = 0; k < 4; k++) jump = Math.max(jump, Math.hypot(b.e[k][0] - a.e[k][0], b.e[k][1] - a.e[k][1]));
    // frozen: a limb travelling while the torso just hangs there (only reaction forces nudging it)
    if (moving) {
      // how much the torso moves along with a travelling limb (cm of torso per cm of hand/foot)
      withLimb += torso * dt; limbPath += Math.max(...b.busy.map((x, k) => x ? sp(a.e[k], b.e[k], dt) : 0)) * dt;
      travel++; if (torso < 3) { streak++; worst = Math.max(worst, streak); } else streak = 0; } else streak = 0;
    // a limb grabbed this tick: was the body moving just before, and dead still just after?
    if (b.h.some((x, k) => x != null && a.h[k] == null) && i >= 3 && i + 3 < rec.length) {
      const before = (sp(rec[i - 3].hp, rec[i].hp, 3 / 60) + sp(rec[i - 3].sm, rec[i].sm, 3 / 60)) / 2;
      const after = (sp(rec[i].hp, rec[i + 3].hp, 3 / 60) + sp(rec[i].sm, rec[i + 3].sm, 3 / 60)) / 2;
      if (before > 6 && after < 0.8) stops++;
    }
  }
  return { freezeTicks: worst, travelTicks: travel, abruptStops: stops, torsoPath: +torsoPath.toFixed(1), jump: +jump.toFixed(1),
    follow: +(withLimb / (limbPath || 1)).toFixed(2) };
}
const disp = (rec, key) => rec.length ? Math.hypot(rec[rec.length - 1][key][0] - rec[0][key][0], rec[rec.length - 1][key][1] - rec[0][key][1]) : 0;
const smooth = m => m.freezeTicks <= 6 && m.abruptStops === 0 && m.jump < 7;

async function suite(p, touch, tag) {
  const T = s => `[${tag}] ${s}`;
  const log = m => process.env.V && console.log('      ' + JSON.stringify(m));
  let h, r, m;

  // 1. right hand moves while the other three limbs hold
  await setup(p, VERT);
  await pick(p, 1, touch); await tap(p, await at(p, 4), touch);
  const t1 = await until(p, h => h[1] === 4);
  await sleep(500); r = await take(p); m = motion(r.rec); log(m); h = await holds(p);
  check(T('1 right hand reaches its hold, the other three stay on'), t1 >= 0 && String(h) === '0,4,2,3', { h, t1 });
  check(T('1 the body moves with the reach the whole time (no freeze, no dead stop at the grab)'), smooth(m) && m.follow >= 0.3, m);
  console.log(`      right hand: ${t1} ms, torso path ${m.torsoPath} cm, longest still spell ${m.freezeTicks} ticks`);

  // 2. left hand moves while hanging on an overhang (feet cut first, by dragging them off)
  await setup(p, ROOF);
  for (const k of [2, 3]) { const f = await at(p, 'L' + k); await drag(p, f, { x: f.x + (k === 2 ? -30 : 30), y: f.y + 40 }, touch, 8); await sleep(150); }
  await sleep(700); await take(p);
  h = await holds(p);
  check(T('2 hanging: feet off, both hands on'), h[0] === 0 && h[1] === 1 && h[2] == null && h[3] == null, h);
  await pick(p, 0, touch); await tap(p, await at(p, 4), touch);
  const t2 = await until(p, h => h[0] === 4);
  await sleep(600); r = await take(p); m = motion(r.rec); log(m); h = await holds(p);
  check(T('2 on the overhang the left hand reaches while the body hangs off the right'), t2 >= 0 && h[0] === 4 && h[1] === 1 && r.st === 'climb', { h, t2, st: r.st, ev: r.ev });
  check(T('2 the hanging body swings and follows, never frozen'), smooth(m) && m.torsoPath > 4, m);

  // 3. a foot moves with both hands on
  await setup(p, VERT);
  await pick(p, 2, touch); await tap(p, await at(p, 6), touch);
  const t3 = await until(p, h => h[2] === 6);
  await sleep(500); r = await take(p); m = motion(r.rec); log(m); h = await holds(p);
  check(T('3 left foot steps to its hold, hands and the other foot stay'), t3 >= 0 && String(h) === '0,1,6,3', { h, t3 });
  check(T('3 the hips shift over the standing foot while the foot moves'), smooth(m) && m.follow >= 0.2, m);

  // 4. target changed mid-move
  await setup(p, VERT);
  await pick(p, 1, touch); await tap(p, await at(p, 4), touch); await sleep(140);
  await tap(p, await at(p, 8), touch);
  const t4 = await until(p, h => h[1] === 8);
  await sleep(400); r = await take(p); m = motion(r.rec); log(m); h = await holds(p);
  check(T('4 redirected mid-move: the right hand ends on the new hold, never grabbed the first'), t4 >= 0 && h[1] === 8 && !r.ev.includes('reached:1@4') && r.rec.every(x => x.h[1] !== 4) && (r.ev.includes('aim:1@8') || r.ev.includes('reached:1@8')), { h, ev: r.ev });
  check(T('4 the redirect is one continuous motion'), smooth(m), m);

  // 5. movement cancelled
  await setup(p, VERT);
  await pick(p, 1, touch); await tap(p, await at(p, 4), touch); await sleep(140);
  if (touch) { const xy = await at(p, 4); await tap(p, { x: xy.x + 90, y: xy.y - 60 }, touch); } else await p.keyboard.press('Escape');
  const t5 = await until(p, h => h[1] === 1);
  await sleep(400); r = await take(p); m = motion(r.rec); log(m); h = await holds(p);
  check(T('5 cancelled: the right hand goes back to its hold, nothing else moved'), t5 >= 0 && String(h) === '0,1,2,3' && r.ev.includes('cancel:1@4') && !r.ev.includes('reached:1@4'), { h, ev: r.ev });
  check(T('5 the cancel turns the motion around without stopping'), smooth(m), m);

  // 6. moving between two holds right next to each other
  await setup(p, VERT);
  await pick(p, 1, touch); await tap(p, await at(p, 7), touch);
  const t6 = await until(p, h => h[1] === 7);
  await sleep(300); r = await take(p); m = motion(r.rec); log(m); h = await holds(p);
  check(T('6 a 15 cm move lands on the neighbouring hold quickly'), t6 >= 0 && t6 < 900 && String(h) === '0,7,2,3', { h, t6 });
  check(T('6 even a small move keeps the body alive'), smooth(m), m);

  // 7. distant reach: the body has to go with it
  await setup(p, VERT);
  const hp0 = (await p.evaluate(() => SI.app.game.cl.hips()));
  await pick(p, 1, touch); await tap(p, await at(p, 8), touch);
  const t7 = await until(p, h => h[1] === 8);
  await sleep(500); r = await take(p); m = motion(r.rec); log(m); h = await holds(p);
  const hp1 = await p.evaluate(() => SI.app.game.cl.hips()), shift = Math.hypot(hp1.x - hp0.x, hp1.y - hp0.y);
  check(T('7 a long reach (beyond arm length) is caught'), t7 >= 0 && h[1] === 8 && h[0] === 0, { h, t7 });
  check(T('7 the hips travel with it (lean into the reach), smoothly'), smooth(m) && shift > 8, { shift: +shift.toFixed(1), ...m });

  // 8. two limbs one right after the other, no waiting in between
  await setup(p, VERT);
  await pick(p, 1, touch); await tap(p, await at(p, 4), touch); await sleep(60);
  await pick(p, 3, touch); await tap(p, await at(p, 9), touch);
  const t8 = await until(p, h => h[1] === 4 && h[3] === 9);
  await sleep(400); r = await take(p); m = motion(r.rec); log(m); h = await holds(p);
  const both = r.rec.some(x => x.busy[1] && x.busy[3]);
  check(T('8 right hand and right foot both arrive; left hand and foot hold'), t8 >= 0 && String(h) === '0,4,2,9', { h, t8 });
  check(T('8 the second limb started while the first was still moving (no queue, no wait)'), both, { both });
  check(T('8 one continuous motion'), smooth(m), m);

  // 9. reposition the hips while every limb keeps its hold
  await setup(p, VERT);
  const hp = await at(p, 'hips');
  await drag(p, hp, { x: hp.x - 22 * hp.z, y: hp.y - 14 * hp.z }, touch, 25);
  await sleep(700); r = await take(p); h = await holds(p);
  const hmove = disp(r.rec, 'hp');
  check(T('9 hips moved by the drag and all four limbs stayed on'), String(h) === '0,1,2,3' && hmove > 10, { h, hmove: +hmove.toFixed(1) });

  // 10. a sequence of moves, each started as soon as the last one landed
  await setup(p, VERT);
  const seq = [[1, 4], [0, 5], [2, 6], [3, 9], [1, 8], [0, 1]];
  const t0 = Date.now(); let okSeq = true;
  for (const [k, i] of seq) {
    await pick(p, k, touch); await tap(p, await at(p, i), touch);
    if (await until(p, h => h[k] === i) < 0) { okSeq = false; console.log('      sequence stuck at', k, i, await holds(p)); break; }
  }
  const total = Date.now() - t0;
  await sleep(400); r = await take(p); m = motion(r.rec); log(m);
  const frames = await p.evaluate(() => new Promise(res => { const ts = []; const f = t => { ts.push(t); if (ts.length < 40) requestAnimationFrame(f); else res(ts); }; requestAnimationFrame(f); }));
  const gap = Math.max(...frames.slice(1).map((t, i) => t - frames[i]));
  check(T('10 six-move sequence climbs through without falling'), okSeq && r.st === 'climb', { okSeq, st: r.st });
  check(T('10 no freeze or dead stop anywhere in the sequence'), smooth(m), { ...m, totalMs: total });
  check(T('10 rendering never stalls (longest frame gap < 60 ms)'), gap < 60, { gap });
  console.log(`      sequence: ${seq.length} moves in ${total} ms, longest still spell ${m.freezeTicks} ticks, ${m.travelTicks} ticks of limb travel`);
}

(async () => {
  const b = await chromium.launch();
  const only = process.argv[2];
  for (const [tag, opts, touch] of [['desktop', { viewport: { width: 1280, height: 800 } }, false], ['phone', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, true]]) {
    if (only && only !== tag) continue;
    const p = await b.newPage(opts);
    const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
    await p.goto(URL); await sleep(300);
    await suite(p, touch, tag);
    check(`[${tag}] no page errors`, !errs.length, errs);
    await p.close();
  }
  await b.close();
  console.log(fails ? `\n${fails} check(s) FAILED` : '\nall movement checks pass');
  process.exitCode = fails ? 1 : 0;
})();
