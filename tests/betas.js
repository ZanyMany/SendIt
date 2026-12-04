// Route betas: a scripted ascent of every problem through the player intent API (same as touch/mouse input).
// Tokens: LH6 / RH6 / LF6 / RF6 = move that limb to hold 6 (shifting the body first if needed, like a player),
//         UP[dy] = stand up / move the hips up by dy (default 40) centred over the feet, UV[dy] = straight up,
//         TL6 / TR6 = throw left/right hand at hold 6 (flick), DY6 = dyno both hands to hold 6, W = rest 1s.
// Usage: node tests/betas.js [routeIndex] [-v]
const { boot, Bot } = require('./harness');
const SI = boot();

const BETAS = {
  'Warm Welcome': 'LF4 LH6 RF9 LH10 RH11 TL14 LF6 RH15 RF7 LH18 DY21',
  'Glass Slab': 'RH7 RF5 LF4 LH10 LF8 TL13 RF1 LF6 RH13 RF7 TL19 LF10 TR19',
  'Pinch Me': 'LF4 LH6 RF5 LH10 RH11 LF0 RF1 RH15 LH15 RF7 LF17 LH18 DY21',
  'The Bulge': 'RF5 RH7 LF8 LH10 RF1 RH13 LF15 TL17 RF16 LH20 RH20 UP',
  'Crimp Line': 'LH6 RH7 RF5 LF4 LH11 LF0 RH11 RF1 LF6 RH15 UP LH12 RF7 LH16 DY19',
  'Sidewinder': 'RF5 RH7 TL6 LF8 RF8 LH11 LF9 RH12 RF10 LH15 LF13 RH15 RF14 UV DY18',
  'Cave Jugs': 'LF4 LH6 TR10 LH10 LF0 RH14 RF6 TR17 LF15 LH17 RF10 DY20',
  'Slopes': 'TR7 RF5 LF4 LH6 UV LH7 UV LF8 TR11 RF0 LH12 LF9 UP RH12 LF6 RF6 LF14 RF14 DY18',
  'Underworld': 'LF4 LH6 RF5 RH6 RF8 LF9 RF1 LH11 RH11 LF14 RF13 RH16 LF18 RF19 LH20 RH20 UP',
  'Roof Rat': 'LF4 LH7 LF9 LH10 RH10 RF12 LH14 LF6 RH17 RF15 DY20 TL20',
  'Leap of Faith': 'LH1 RH0 UP DY4 RF1 LF5 DY9 RF8 UP RF7 LF1 RF8 UP20 TR10 RF4 LF4 UV LH10 UP',
  'The Crux': 'LH6 LF4 TR7 RF8 LH11 LF0 RF9 UP LF6 RH18 LH18 RF14 RH15 LF13 LH15 UP20 DY19',
};

// perform one beta token through the player intent API; returns whether it did what it says
function step(g, b, tok) {
  const cl = g.cl;
  const m = /^(LH|RH|LF|RF|UP|UV|TL|TR|DY|W)(-?\d*)$/.exec(tok); if (!m) throw new Error('bad token ' + tok);
  const [, op, n] = m; let ok = true;
  if (op === 'W') b.wait(1);
  else if (op === 'UP' || op === 'UV') {
    const ft = cl.feet(), fx = ft.length ? ft.reduce((a, l) => a + l.hold.x, 0) / ft.length : cl.hips().x;
    // stand up, but not so far that the shoulders pass the hands (that is a mantle, not a stand-up)
    const hy = cl.hands().length ? Math.max(...cl.hands().map(l => l.hold.y)) : -1e3, hp = cl.hips();
    const dy = Math.min(n ? +n : 40, Math.max(0, hp.y - (hy + 62)));
    ok = b.body(op === 'UV' ? 0 : fx - hp.x, -dy, 0.7, 0.3);
  } else if (op === 'TL' || op === 'TR') { const k = op === 'TL' ? 0 : 1; b.body(0, 12, 0.35, 0.1); b.throwHand(k, +n, 520); b.wait(0.8); ok = !!(cl.L[k].hold && cl.L[k].hold.h && cl.L[k].hold.h.i === +n); }
  else if (op === 'DY') { b.body(0, 16, 0.4, 0.15); b.throwHand(1, +n, 650); b.throwHand(0, +n, 650); b.wait(1); ok = cl.hands().some(l => l.hold.h && l.hold.h.i === +n); }
  else { const k = ['LH', 'RH', 'LF', 'RF'].indexOf(op); b.go(k, +n, 0.55); const c = cl.L[k].hold; ok = !!(c && c.h && c.h.i === +n); }
  return ok && g.state !== 'fall';
}

function run(route, beta, verbose) {
  const g = new SI.Game(); g.load(route); const b = new Bot(g), cl = g.cl;
  let minE = 100, maxPump = 0, hard = 0; b.trace = () => { minE = Math.min(minE, g.st.energy); maxPump = Math.max(maxPump, ...g.st.pump); };
  const out = [], TR = process.env.TRACE != null ? +process.env.TRACE : -1;
  g.on(e => { if (verbose && e.type !== 'grab') console.log(`      ${b.t.toFixed(2)} ${e.type} ${e.limb ? ['LH', 'RH', 'LF', 'RF'][e.limb.id] : ''}`); });
  beta.split(/\s+/).forEach((tok, ti) => {
    if (g.state !== 'climb') return;
    let kk = 0;
    b.trace = () => { minE = Math.min(minE, g.st.energy); maxPump = Math.max(maxPump, ...g.st.pump);
      for (const l of cl.hands()) hard += Math.max(0, l.ratio - 0.5) / 60; // seconds-weighted grip strain
      if (ti === TR && kk++ % 3 === 0) { const hp = cl.hips(); console.log(`      ${b.t.toFixed(2)} hips ${hp.x.toFixed(0)},${hp.y.toFixed(0)} goal ${g.goal ? g.goal.x.toFixed(0) + ',' + g.goal.y.toFixed(0) : '-'} tilt ${cl.tilt().toFixed(2)} ${cl.L.map(l => (l.drag ? 'D' : '') + cl.p[l.end].x.toFixed(0) + ',' + cl.p[l.end].y.toFixed(0)).join(' ')} | ${b.snap().limbs.join(' ')}`); } };
    const ok = step(g, b, tok);
    if (g.state === 'climb') b.wait(0.15);
    out.push(tok + (ok ? '' : '✗'));
    if (verbose) console.log(`  ${b.t.toFixed(1).padStart(5)} ${(tok + (ok ? '' : '✗')).padEnd(6)} E=${g.st.energy.toFixed(0)} P=${g.st.pump.map(v => v.toFixed(2))} ${b.snap().limbs.join(' ')}`);
  });
  if (g.state === 'climb') b.wait(1.2);
  return { state: g.state, t: +b.t.toFixed(1), minE: +minE.toFixed(0), maxPump: +maxPump.toFixed(2), strain: +hard.toFixed(2), log: out.join(' ') };
}

if (require.main === module) {
  const arg = process.argv[2], verbose = process.argv.includes('-v');
  const list = arg != null && !isNaN(+arg) ? [+arg] : SI.ROUTES.map((_, i) => i);
  let all = true;
  for (const i of list) {
    const r = SI.ROUTES[i], beta = process.env.BETA || BETAS[r.n];
    if (!beta) { console.log(`${String(i).padStart(2)} ${r.g.padEnd(3)} ${r.n.padEnd(16)} (no beta)`); continue; }
    const res = run(r, beta, verbose);
    all = all && res.state === 'sent';
    console.log(`${String(i).padStart(2)} ${r.g.padEnd(3)} ${r.n.padEnd(16)} ${res.state === 'sent' ? 'SENT' : res.state.toUpperCase().padEnd(4)} t=${res.t}s minE=${res.minE} maxPump=${res.maxPump} strain=${res.strain}`);
    if (verbose || res.state !== 'sent') console.log('    ' + res.log);
  }
  process.exitCode = all ? 0 : 1;
}
module.exports = { BETAS, run, step };
