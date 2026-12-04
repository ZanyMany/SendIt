// Greedy auto-climber: climbs a route through the same intent API the player uses (via Bot.go / throwHand).
// Not a solver: it picks the next sensible move (feet up when they are far below the hands, otherwise the lower hand
// up), so routes it can send are at least climbable by straightforward technique, and the energy/pump it ends with
// is a rough, comparable difficulty number. Usage: node tests/autoclimb.js [routeIndex] [-v]
const { boot, Bot } = require('./harness');
const SI = boot();

function autoclimb(route, opts = {}) {
  const g = new SI.Game(); g.load(route); const b = new Bot(g), cl = g.cl, H = g.holds, top = H[H.length - 1];
  const log = [], verbose = opts.verbose;
  let minE = 100, maxPump = 0, fails = 0, moves = 0;
  b.trace = () => { minE = Math.min(minE, g.st.energy); maxPump = Math.max(maxPump, ...g.st.pump); };
  const at = (k) => cl.L[k].hold && cl.L[k].hold.h;
  const used = new Set();
  const handY = () => Math.min(...[0, 1].map(k => cl.p[cl.L[k].end].y));
  const footY = () => Math.max(...[2, 3].map(k => cl.p[cl.L[k].end].y));
  for (let step = 0; step < 60 && g.state === 'climb'; step++) {
    // done? match on top
    if (at(0) === top || at(1) === top) {
      const k = at(0) === top ? 1 : 0;
      const ok = b.go(k, top.i, 0.6); log.push(`${k ? 'RH' : 'LH'}→TOP${ok ? '' : '✗'}`); moves++;
      b.wait(1); if (g.state === 'sent') break;
      if (!ok) { fails++; if (fails > 4) break; }
      continue;
    }
    const hy = handY(), fy = footY();
    const feetTurn = hy - fy < -(opts.spread || 140) || cl.feet().length < 2;
    let best = null;
    const tryLimb = (k) => {
      const l = cl.L[k], cur = cl.p[l.end], other = cl.L[l.hand ? 1 - k : 5 - k], oe = cl.p[other.end];
      for (const h of H) {
        if (l.hand && h.T.footOnly) continue;
        if (at(k) === h) continue;
        if (h === top && !l.hand) continue;
        const dy = h.y - cur.y; if (dy > -8) continue;           // must go up
        if (Math.hypot(h.x - oe.x, h.y - oe.y) > (l.hand ? 95 : 85)) continue;
        if (l.hand) { if (h.y < fy - 185) continue; }           // hands no more than ~185 above the feet
        else { if (h.y < hy + 55 || h.y < cl.hips().y - 60) continue; } // feet stay well below the hands
        // no crossing: left limbs stay left of the body line, right limbs right (a little overlap allowed)
        const mid = cl.hips().x;
        if (l.s < 0 ? h.x > mid + (l.hand ? 22 : 8) : h.x < mid - (l.hand ? 22 : 8)) continue;
        const key = k + ':' + h.i;
        const score = -dy - Math.abs(h.x - (l.hand ? cur.x : oe.x + l.s * 25)) * 0.3 - (used.has(key) ? 40 : 0) + (h === top ? 200 : 0);
        if (!best || score > best.score) best = { k, h, score, key };
      }
    };
    if (feetTurn) { const lo = cl.p[cl.L[2].end].y > cl.p[cl.L[3].end].y ? 2 : 3; tryLimb(lo); if (!best) tryLimb(5 - lo); }
    if (!best) { const lo = cl.p[cl.L[0].end].y > cl.p[cl.L[1].end].y ? 0 : 1; tryLimb(lo); if (!best) tryLimb(1 - lo); }
    if (!best && !feetTurn) { tryLimb(2); tryLimb(3); }
    if (!best) { log.push('stuck'); break; }
    used.add(best.key);
    const name = ['LH', 'RH', 'LF', 'RF'][best.k];
    let ok;
    if (opts.dyno && best.k < 2 && Math.hypot(best.h.x - cl.p[cl.L[best.k].root].x, best.h.y - cl.p[cl.L[best.k].root].y) > 75) {
      b.body(0, 15, 0.4, 0.15); ok = b.throwHand(best.k, best.h.i, 600); b.throwHand(1 - best.k, best.h.i, 600); b.wait(1);
      ok = !!at(best.k) || !!at(1 - best.k);
    } else ok = b.go(best.k, best.h.i, 0.55);
    moves++;
    log.push(`${name}→${best.h.i}${ok ? '' : '✗'}`);
    if (verbose) console.log(b.t.toFixed(1), log[log.length - 1], g.state, b.snap().limbs.join(' '), 'E', g.st.energy.toFixed(0));
    if (!ok) { fails++; if (fails > 6) break; }
    b.wait(0.2);
  }
  return { sent: g.state === 'sent', state: g.state, t: +b.t.toFixed(1), moves, fails, minE: +minE.toFixed(0), maxPump: +maxPump.toFixed(2), log: log.join(' ') };
}

if (require.main === module) {
  const arg = process.argv[2], verbose = process.argv.includes('-v');
  const list = arg != null && !isNaN(+arg) ? [+arg] : SI.ROUTES.map((_, i) => i);
  for (const i of list) {
    const r = SI.ROUTES[i], res = autoclimb(r, Object.assign({ verbose }, r.bot || {}));
    console.log(`${String(i).padStart(2)} ${r.g.padEnd(3)} ${r.n.padEnd(16)} ${res.sent ? 'SENT' : res.state.toUpperCase().padEnd(4)} t=${res.t}s moves=${res.moves} fails=${res.fails} minE=${res.minE} pump=${res.maxPump}`);
    if (verbose || !res.sent) console.log('    ' + res.log);
  }
}
module.exports = { autoclimb };
