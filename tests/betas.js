// Route betas: a scripted ascent of every problem through the player intent API (same as touch/mouse input).
// Tokens: LH6 / RH6 / LF6 / RF6 = move that limb to hold 6 (shifting the body first if needed, like a player),
//         UP[dy] = stand up / move the hips up by dy (default 40) centred over the feet,
//         TL6 / TR6 = throw left/right hand at hold 6 (flick), DY6 = dyno both hands to hold 6, W = rest 1s.
// Usage: node tests/betas.js [routeIndex] [-v]
const { boot, Bot } = require('./harness');
const SI = boot();

const BETAS = {
  'Warm Welcome': 'UP LH6 RH7 LF4 RF5 UP LH10 RH11 LF8 RF9 UP LH14 RH15 LF12 RF13 UP50 LH18 RH18 LF16 RF17 UP50 LH21 RH21',
};

function run(route, beta, verbose) {
  const g = new SI.Game(); g.load(route); const b = new Bot(g), cl = g.cl;
  let minE = 100, maxPump = 0; b.trace = () => { minE = Math.min(minE, g.st.energy); maxPump = Math.max(maxPump, ...g.st.pump); };
  const out = [], TR = process.env.TRACE != null ? +process.env.TRACE : -1;
  g.on(e => { if (verbose && e.type !== 'grab') console.log(`      ${b.t.toFixed(2)} ${e.type} ${e.limb ? ['LH', 'RH', 'LF', 'RF'][e.limb.id] : ''}`); });
  beta.split(/\s+/).forEach((tok, ti) => {
    if (g.state !== 'climb') return;
    let kk = 0;
    b.trace = () => { minE = Math.min(minE, g.st.energy); maxPump = Math.max(maxPump, ...g.st.pump);
      if (ti === TR && kk++ % 3 === 0) { const hp = cl.hips(); console.log(`      ${b.t.toFixed(2)} hips ${hp.x.toFixed(0)},${hp.y.toFixed(0)} goal ${g.goal ? g.goal.x.toFixed(0) + ',' + g.goal.y.toFixed(0) : '-'} tilt ${cl.tilt().toFixed(2)} ${cl.L.map(l => (l.drag ? 'D' : '') + cl.p[l.end].x.toFixed(0) + ',' + cl.p[l.end].y.toFixed(0)).join(' ')} | ${b.snap().limbs.join(' ')}`); } };
    const m = /^(LH|RH|LF|RF|UP|TL|TR|DY|W)(-?\d*)$/.exec(tok); if (!m) throw new Error('bad token ' + tok);
    const [, op, n] = m; let ok = true;
    if (op === 'W') b.wait(1);
    else if (op === 'UP') {
      const ft = cl.feet(), fx = ft.length ? ft.reduce((a, l) => a + l.hold.x, 0) / ft.length : cl.hips().x;
      ok = b.body(fx - cl.hips().x, -(n ? +n : 40), 0.7, 0.3);
    } else if (op === 'TL' || op === 'TR') { const k = op === 'TL' ? 0 : 1; b.body(0, 12, 0.35, 0.1); b.throwHand(k, +n, 520); b.wait(0.8); ok = !!(cl.L[k].hold && cl.L[k].hold.h && cl.L[k].hold.h.i === +n); }
    else if (op === 'DY') { b.body(0, 16, 0.4, 0.15); b.throwHand(1, +n, 650); b.throwHand(0, +n, 650); b.wait(1); ok = cl.hands().some(l => l.hold.h && l.hold.h.i === +n); }
    else { const k = ['LH', 'RH', 'LF', 'RF'].indexOf(op); ok = b.go(k, +n, 0.55); }
    if (g.state === 'climb') b.wait(0.15);
    out.push(tok + (ok ? '' : '✗'));
    if (verbose) console.log(`  ${b.t.toFixed(1).padStart(5)} ${(tok + (ok ? '' : '✗')).padEnd(6)} E=${g.st.energy.toFixed(0)} P=${g.st.pump.map(v => v.toFixed(2))} ${b.snap().limbs.join(' ')}`);
  });
  if (g.state === 'climb') b.wait(1.2);
  return { state: g.state, t: +b.t.toFixed(1), minE: +minE.toFixed(0), maxPump: +maxPump.toFixed(2), log: out.join(' ') };
}

if (require.main === module) {
  const arg = process.argv[2], verbose = process.argv.includes('-v');
  const list = arg != null && !isNaN(+arg) ? [+arg] : SI.ROUTES.map((_, i) => i);
  let all = true;
  for (const i of list) {
    const r = SI.ROUTES[i], beta = BETAS[r.n];
    if (!beta) { console.log(`${String(i).padStart(2)} ${r.g.padEnd(3)} ${r.n.padEnd(16)} (no beta)`); continue; }
    const res = run(r, beta, verbose);
    all = all && res.state === 'sent';
    console.log(`${String(i).padStart(2)} ${r.g.padEnd(3)} ${r.n.padEnd(16)} ${res.state === 'sent' ? 'SENT' : res.state.toUpperCase().padEnd(4)} t=${res.t}s minE=${res.minE} maxPump=${res.maxPump}`);
    if (verbose || res.state !== 'sent') console.log('    ' + res.log);
  }
  process.exitCode = all ? 0 : 1;
}
module.exports = { BETAS, run };
