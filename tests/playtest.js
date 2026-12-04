// Browser playtest (optional, needs Playwright + Chromium): plays Warm Welcome with real mouse drags on a desktop and a
// phone viewport, exactly like a player (grab a limb, drag it onto a hold, drag the body to stand up), checks it sends
// with no console errors, and screenshots the slab / bulge / roof / cave / crux walls.
// Usage: node tests/playtest.js [outDir]   (env: DESK=1 desktop only, WALLS=0 skip wall shots, PICK=1 log picks)
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
const OUT = path.resolve(process.argv[2] || 'shots') + '/'; fs.mkdirSync(OUT, { recursive: true });
const URL = 'file://' + path.resolve(__dirname, '..', 'index.html');
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function scr(p, k, idx) {
  return p.evaluate(([k, idx]) => {
    const { game, cam } = SI.app, cl = game.cl;
    const pt = k === 'hips' ? cl.hips() : k === 'hold' ? game.holds[idx] : cl.p[cl.L[k].end];
    const r = document.getElementById('c').getBoundingClientRect();
    return { x: r.left + cam.sx(pt.x), y: r.top + cam.sy(pt.y) };
  }, [k, idx]);
}
async function drag(p, from, to, ms = 500) {
  await p.mouse.move(from.x, from.y); await p.mouse.down();
  if (process.env.PICK) console.log('  pick', JSON.stringify([...(await p.evaluate(() => [...SI.app.input.ptr.values()].map(v => v.kind + (v.k ?? ''))))]), from, to);
  const n = Math.max(6, Math.round(ms / 16));
  for (let i = 1; i <= n; i++) { await p.mouse.move(from.x + (to.x - from.x) * i / n, from.y + (to.y - from.y) * i / n); await sleep(16); }
  await sleep(120); await p.mouse.up(); await sleep(250);
}
async function token(p, tok) {
  const m = /^(LH|RH|LF|RF|UP)(\d*)$/.exec(tok); const [, op, n] = m;
  if (op === 'UP') {
    const h = await scr(p, 'hips'); const z = await p.evaluate(() => SI.app.cam.z);
    await drag(p, h, { x: h.x, y: h.y - (n ? +n : 40) * z }, 700); return;
  }
  const k = ['LH', 'RH', 'LF', 'RF'].indexOf(op);
  // like a player: if the hold is far, shift the body toward it first
  const far = await p.evaluate(([k, i]) => { const cl = SI.app.game.cl, l = cl.L[k], r = cl.p[l.root], h = SI.app.game.holds[i]; return Math.hypot(h.x - r.x, h.y - r.y) - l.hi * 0.9; }, [k, +n]);
  if (far > 0) { const h = await scr(p, 'hips'), t = await scr(p, 'hold', +n), z = await p.evaluate(() => SI.app.cam.z), d = Math.hypot(t.x - h.x, t.y - h.y), s = Math.min(far * z + 8, 40 * z) / d; await drag(p, h, { x: h.x + (t.x - h.x) * s, y: h.y + (t.y - h.y) * s }, 600); }
  await drag(p, await scr(p, k), await scr(p, 'hold', +n), 550);
}
(async () => {
  const b = await chromium.launch();
  const beta = process.env.B ? process.env.B.split(' ') : 'UP LH6 RH7 LF4 RF5 UP LH10 RH11 LF8 RF9 UP LH14 RH15 LF12 RF13 UP50 LH18 RH18 LF16 RF17 UP50 LH21 RH21'.split(' ');
  for (const [name, vp] of (process.env.DESK ? [['desk', { viewport: { width: 1280, height: 800 } }]] : null) || [['desk', { viewport: { width: 1280, height: 800 } }], ['phone', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 }]]) {
    const p = await b.newPage(vp);
    const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
    await p.goto(URL + '?p=0');
    await p.evaluate(() => { const g = SI.app.game; g._log = []; g.on(e => { if (e.type !== 'grab') g._log.push(e.type + (e.limb ? e.limb.id : '')); }); });
    await sleep(4500); // overview pan
    let i = 0;
    for (const t of beta) {
      await token(p, t);
      const st = await p.evaluate(() => SI.app.game.state);
      if (process.env.VERBOSE) console.log(name, t, await p.evaluate(() => { const g = SI.app.game; return g.state + ' ' + g.cl.L.map(l => l.hold ? (l.hold.h ? l.hold.h.i : l.hold.kind) : '-').join(',') + ' ' + (g._log || []).splice(0).join(' '); }));
      if (++i % 6 === 0) await p.screenshot({ path: `${OUT}${name}-play-${i}.png` });
      if (st !== 'climb') { if (st !== 'sent') console.log(name, 'state', st, 'after', t); break; }
    }
    await sleep(1500);
    await p.screenshot({ path: `${OUT}${name}-play-end.png` });
    const fin = await p.evaluate(() => SI.app.game.state); if (fin !== 'sent' || errs.length) process.exitCode = 1;
    console.log(name, 'final', await p.evaluate(() => [SI.app.game.state, SI.app.game.st.energy.toFixed(0)]), 'errors', errs);
    // other walls
    for (const [ri, tag] of (process.env.WALLS !== '0' ? [[2, 'slab'], [3, 'bulge'], [8, 'roof'], [6, 'cave'], [11, 'crux']] : [])) {
      await p.goto(`${URL}?p=${ri}`); await sleep(5200);
      await p.screenshot({ path: `${OUT}${name}-${tag}.png` });
    }
    console.log(name, 'errors after walls', errs);
  }
  await b.close();
})();
