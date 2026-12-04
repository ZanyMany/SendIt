// Beta finder: a small beam search over the same move tokens tests/betas.js uses (LH6, RF9, UP, ...).
// Every candidate is actually climbed through the player intent API on a snapshot of the game, so a beta it finds
// is a real ascent under the current physics. Used to check that every route goes and to suggest betas.
// Usage: node tests/solve.js <routeIndex> [beamWidth=4] [-v]     (PREFIX='tokens' to start from a known opening)
const { boot, Bot } = require('./harness');
const SI = boot();
const { step, run } = require('./betas');

// deep copy that keeps prototypes and shared references (the game graph has cycles: contacts point at holds)
function clone(o, seen = new Map()) {
  if (o === null || typeof o !== 'object') return o;
  if (seen.has(o)) return seen.get(o);
  if (ArrayBuffer.isView(o)) { const c = o.slice(); seen.set(o, c); return c; }
  const c = Array.isArray(o) ? [] : Object.create(Object.getPrototypeOf(o));
  seen.set(o, c);
  for (const k of Object.keys(o)) c[k] = clone(o[k], seen);
  return c;
}

const NAMES = ['LH', 'RH', 'LF', 'RF'];
function candidates(g) {
  const cl = g.cl, H = g.holds, top = H[H.length - 1], out = [];
  const at = k => cl.L[k].hold && cl.L[k].hold.h;
  const onTop = at(0) === top || at(1) === top;
  if (onTop) out.push(at(0) === top ? 'RH' + top.i : 'LH' + top.i);
  out.push('UP', 'UP20', 'UV');
  const hp = cl.hips();
  for (let k = onTop ? 2 : 0; k < 4; k++) {
    const l = cl.L[k], e = cl.p[l.end], r = cl.p[l.root];
    for (const h of H) {
      if (l.hand && h.T.footOnly) continue;
      if (!l.hand && h === top) continue;
      if (at(k) === h) continue;
      if (h.y > e.y + (l.hand ? 5 : 12)) continue;                 // no going down (feet may shuffle a bit)
      if (Math.hypot(h.x - r.x, h.y - r.y) > l.hi + 45) continue; // reachable after a body shift
      if (l.hand ? h.y > hp.y - 40 : h.y < hp.y - 25) continue;     // hands above the hips, feet below them
      // no crossing far over the body line
      if (l.s < 0 ? h.x > hp.x + (l.hand ? 30 : 15) : h.x < hp.x - (l.hand ? 30 : 15)) continue;
      out.push(NAMES[k] + h.i);
    }
  }
  // dynamic moves: throw a hand (or both) at a hold beyond a static reach
  if (!process.env.NOTHROW && cl.feet().length && cl.hands().length) for (const h of H) {
    if (h.T.footOnly) continue;
    const sh = cl.shoulders(), d = Math.hypot(h.x - sh.x, h.y - sh.y);
    if (d < 70 || d > 150 || h.y > sh.y - 20) continue;
    out.push('DY' + h.i);
    for (let k = 0; k < 2; k++) if (!at(k) || at(k) !== h) out.push((k ? 'TR' : 'TL') + h.i);
  }
  return out;
}

function score(g, seq) {
  const cl = g.cl, H = g.holds, top = H[H.length - 1];
  if (g.state === 'sent') return 1e9;
  if (g.state !== 'climb') return -1e9;
  const hy = cl.hands().map(l => -l.hold.y), fy = cl.feet().map(l => -l.hold.y);
  let s = (hy.length ? Math.max(...hy) + 0.6 * Math.min(...hy) : 0) + 0.8 * (fy.length ? fy.reduce((a, b) => a + b, 0) / fy.length : 0);
  s += cl.hands().length * 15 + cl.feet().length * 25;
  s += g.st.energy * 0.4 - Math.max(...g.st.pump) * 30;
  s -= cl.L.reduce((a, l) => a + (l.slip || 0) * 40 + Math.max(0, (l.ratio || 0) - 0.7) * 40, 0);
  s -= seq.length * 1.5 + seq.filter(t => /^(TL|TR|DY)/.test(t)).length * 12; // static climbing first, throws when needed
  return s;
}

function solve(route, W = 4, verbose = false, maxDepth = 45) {
  const g0 = new SI.Game(); g0.load(route);
  // PREFIX='LH6 RF5 ...': climb a known opening first, then search from there
  const pre = (process.env.PREFIX || '').split(/\s+/).filter(Boolean), b0 = new Bot(g0);
  for (const tok of pre) { step(g0, b0, tok); if (g0.state === 'climb') b0.wait(0.15); }
  if (g0.state !== 'climb') return { sent: false, seq: pre };
  let beam = [{ g: g0, seq: pre, s: 0 }]; const visited = new Map();
  for (let depth = 0; depth < maxDepth; depth++) {
    const next = [];
    for (const node of beam) {
      const last = node.seq[node.seq.length - 1] || '';
      for (const tok of candidates(node.g)) {
        if (tok[0] === 'U' && last[0] === 'U' && tok[1] !== 'H' && last[1] !== 'H') continue;
        if (tok.slice(0, 2) === last.slice(0, 2)) continue; // moving the same limb twice in a row is never needed
        const g = clone(node.g); g.listeners = [];
        const b = new Bot(g);
        const ok = step(g, b, tok);
        if (g.state === 'climb') b.wait(0.15);
        if (g.state === 'sent') return { sent: true, seq: node.seq.concat(tok), g };
        if (!ok || g.state !== 'climb') continue;
        const seq = node.seq.concat(tok);
        next.push({ g, seq, s: score(g, seq) });
      }
    }
    if (!next.length) return { sent: false, seq: beam[0].seq };
    const prev = beam;
    // keep the best distinct positions (same set of holds = same node)
    next.sort((a, b) => b.s - a.s);
    beam = [];
    for (const n of next) {
      // a position (set of holds) already explored at an earlier depth is a loop: skip it
      const key = n.g.cl.L.map(l => l.hold ? (l.hold.h ? l.hold.h.i : l.hold.kind) : '-').join(',') + (n.seq[n.seq.length - 1][0] === 'U' && n.seq[n.seq.length - 1][1] !== 'H' ? 'u' : '');
      const nv = (visited.get(key) || 0) + 1; if (nv > 2) continue; visited.set(key, nv); beam.push(n);
      if (beam.length >= W) break;
    }
    if (!beam.length) return { sent: false, seq: prev[0].seq };
    if (verbose) console.log(depth, beam.map(n => n.s.toFixed(0) + ' ' + n.seq.slice(-4).join(' ')).join(' | '));
  }
  return { sent: false, seq: beam[0].seq };
}

if (require.main === module) {
  const i = +process.argv[2], W = +(process.argv[3] || 4), v = process.argv.includes('-v');
  const list = process.argv[2] === 'all' ? SI.ROUTES.map((_, k) => k) : [i];
  for (const k of list) {
    const r = SI.ROUTES[k], t0 = Date.now(), res = solve(r, W, v);
    const m = res.sent ? run(r, res.seq.join(' ')) : null;
    console.log(`${k} ${r.g} ${r.n}: ${res.sent ? 'SENT' : 'no send'} in ${((Date.now() - t0) / 1000).toFixed(1)}s` +
      (m ? ` replay=${m.state} t=${m.t}s minE=${m.minE} maxPump=${m.maxPump} strain=${m.strain} moves=${res.seq.length}` : '') + `\n  '${r.n}': '${res.seq.join(' ')}',`);
  }
}
module.exports = { solve, clone };
