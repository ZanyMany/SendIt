// Physics calibration scenarios (Phase 8). Run: node tests/scenarios.js [name]
// Each scenario builds a lab wall, plays it with the scripted Bot and reports what happened.
const { boot, Bot } = require('./harness');
const SI = boot();
const only = process.argv[2];

const lab = (profile, holds, volumes) => ({ n: 'lab', g: 'V?', c: '#fff', wall: { profile, volumes: volumes || [] }, holds });
// what each scenario must show (the calibration targets from the design: a middle ground, not easy, not brutal)
const EXPECT = {
  '01': (s) => s.state === 'sent',                          // good technique on jugs sends
  '02a': (s) => s.state === 'climb',                        // standing tall on a slab you can let go with both hands
  '02b': (s) => s.state === 'fall',                         // ... but not crouched with your hips out
  '03a': (s) => s.state === 'climb' && s.E > 85,            // 30° overhang with feet on is fine for a while
  '03b': (s) => s.state === 'climb' && s.E < 92,            // feet cut costs noticeably more
  '03c': (s, o) => o.feetHeldFor >= 5,                      // roof: feet stay on with tension
  '04': (s, o) => o.reached === true,                       // a long static reach is possible
  '05a': (s, o) => o.heldFor > 6,                           // one-arm hang on a jug: several seconds
  '05b': (s, o) => o.heldFor < 2,                           // one-arm hang on a crimp: no
  '06': (s, o) => o.heldFor >= 10,                          // one crimp + good feet: holdable
  '07a': (s) => s.state === 'climb' && s.pump[0] > 0.2,     // two crimps + feet: holdable but pumps
  '07b': (s, o) => o.heldFor > 1 && o.heldFor < 8,          // two crimps, feet cut: a few seconds
  '08a': (s) => s.state === 'climb',                        // slopers with hips under hold
  '08b': (s) => Math.max(...s.pump) > 0.4 || s.state !== 'climb', // ... swing the hips out and they fight you
  '09': (s, o) => o.caught === true,                        // a flick reaches a hold out of static reach
  '10': (s, o) => o.caught >= 1,                            // a two-hand dyno is catchable
  '11': (s, o) => s.E > +o.at0.split(' ')[0] + 5,           // resting on jugs with good feet recovers
  '11b': (s) => Math.max(...s.pump) > 0.5,                  // crimps don't let you recover
  '11c': (s) => s.pump[0] < 0.5,                            // shaking out a free arm clears pump
  '12': (s, o) => o.moves.split(',').some(m => m === 'true'), // tired, you can still move (badly)
};
let failed = 0;
const run = (name, route, fn) => {
  if (only && !name.includes(only)) return;
  const g = new SI.Game(); g.load(route); const b = new Bot(g);
  const out = fn(b, g) || {};
  const s = b.snap();
  const ex = EXPECT[name.split(' ')[0]], pass = ex ? !!ex(s, out) : true;
  if (!pass) failed++;
  name = (pass ? 'PASS ' : 'FAIL ') + name;
  if (process.env.BRIEF) { console.log(`${name.padEnd(36)} ${s.state.padEnd(5)} t=${String(s.t).padEnd(5)} E=${String(s.E).padEnd(5)} P=${s.pump.join("/").padEnd(9)} ${Object.entries(out).filter(([k]) => !/afterStand|atCatch/.test(k)).map(([k, v]) => k + '=' + (typeof v === 'object' ? JSON.stringify(v) : v)).join(' ')}`); return; }
  console.log(`\n## ${name}\n  state=${s.state} t=${s.t}s E=${s.E} pump=${s.pump} hips=${s.hips} H=${s.H} N=${s.N}\n  ${s.limbs.join(' | ')}`);
  for (const k in out) console.log(`  ${k}: ${typeof out[k] === 'object' ? JSON.stringify(out[k]) : out[k]}`);
};
const until = (b, cond, max = 20) => { let t = 0; while (t < max && b.g.state === 'climb' && !cond()) { b.tick(); t += 1 / 60; } return +t.toFixed(2); };
// let go with limb k like a player: grab it, lower it away from the hold, release
const letGo = (b, k) => { const g = b.g, l = g.cl.L[k]; g.grabLimb(k); const e = g.cl.p[l.end], x = e.x, y = e.y; for (let i = 1; i <= 15; i++) { g.moveLimb(k, x + l.s * i, y + i * 2.5); b.tick(); } g.dropLimb(k); };
const drop = (b, ...ks) => ks.forEach(k => { const l = b.g.cl.L[k]; b.g.cl.detach(l); });

// 1. vertical jugs: a full climb with good technique (feet up, stand, hands up)
run('01 vertical jugs climb', lab([[460, 0]], [[180, -180, 'J'], [222, -180, 'J'], [185, 0, 'F'], [218, 0, 'F'],
  [182, -40, 'F'], [220, -40, 'F'], [180, -225, 'J'], [222, -225, 'J'], [182, -85, 'F'], [220, -85, 'F'], [180, -270, 'J'], [222, -270, 'J'], [182, -130, 'F'], [220, -130, 'F'], [201, -320, 'J']]), (b, g) => {
  const seq = [];
  const step = (fn, what) => { const ok = fn(); seq.push(what + (ok ? '✓' : '✗')); return ok; };
  for (let r = 0; r < 3; r++) {
    step(() => b.go(2, 4 + r * 4), 'LF'); step(() => b.go(3, 5 + r * 4), 'RF');
    step(() => b.body(0, -45, 0.8, 0.3), 'up');
    if (r < 2) { step(() => b.go(0, 6 + r * 4), 'LH'); step(() => b.go(1, 7 + r * 4), 'RH'); }
  }
  step(() => b.go(0, 14), 'LH'); step(() => b.go(1, 14), 'RH');
  b.wait(1);
  return { seq: seq.join(' '), moves: g.moves, time: b.t.toFixed(1) };
});

// 2. slab: stand tall over your feet and you can let go with both hands; crouched you can't
const slab = () => lab([[460, -15]], [[180, -150, 'E'], [222, -150, 'E'], [185, -40, 'F'], [218, -40, 'F'], [200, -220, 'C'], [200, -300, 'J']]);
run('02a slab: stand tall, hands off', slab(), (b, g) => {
  b.wait(0.5); b.body(201 - g.cl.hips().x, -35, 0.8, 0.5); const loads = b.snap().limbs.join(' ');
  letGo(b, 0); letGo(b, 1); b.wait(3);
  return { handsFreeState: g.state, standingLoads: loads };
});
run('02b slab: crouched, hands off', slab(), (b, g) => {
  b.wait(0.5); letGo(b, 0); letGo(b, 1); b.wait(3);
  return { handsFreeState: g.state };
});

// 3. overhang hang: 30° jugs, feet on vs feet cut
run('03a overhang 30 with feet', lab([[40, 0], [420, 30]], [[180, -150, 'J'], [222, -150, 'J'], [185, -40, 'F'], [218, -40, 'F'], [201, -300, 'J']]), (b) => { b.wait(5); });
run('03b overhang 30 feet cut', lab([[40, 0], [420, 30]], [[180, -150, 'J'], [222, -150, 'J'], [185, -40, 'F'], [218, -40, 'F'], [201, -300, 'J']]), (b) => { drop(b, 2, 3); b.wait(5); });
run('03c roof 70 feet on', lab([[40, 0], [60, 40], [360, 70]], [[180, -170, 'J'], [222, -170, 'J'], [185, -60, 'F'], [218, -60, 'F'], [201, -300, 'J']]), (b) => { const t = until(b, () => b.g.cl.feet().length < 2, 5); return { feetHeldFor: t }; });

// 4. distant reach
run('04 distant reach (75cm)', lab([[460, 0]], [[180, -150, 'J'], [222, -150, 'J'], [185, -40, 'F'], [218, -40, 'F'], [145, -222, 'J'], [201, -300, 'J']]), (b, g) => {
  const ok = b.go(0, 4, 1.0);
  return { reached: ok };
});

// 5. one hand only
run('05a one jug no feet', lab([[460, 0]], [[200, -170, 'J'], [222, -150, 'J'], [185, -40, 'F'], [218, -40, 'F'], [201, -300, 'J']]), (b) => {
  drop(b, 1, 2, 3); const t = until(b, () => !b.g.cl.L[0].hold, 30); return { heldFor: t };
});
run('05b one crimp no feet', lab([[460, 0]], [[200, -170, 'C'], [222, -150, 'J'], [185, -40, 'F'], [218, -40, 'F'], [201, -300, 'J']]), (b) => {
  drop(b, 1, 2, 3); const t = until(b, () => !b.g.cl.L[0].hold, 30); return { heldFor: t };
});
// 6. one hand + two feet
run('06 one crimp + two feet', lab([[460, 0]], [[200, -160, 'C'], [222, -150, 'J'], [185, -40, 'F'], [218, -40, 'F'], [201, -300, 'J']]), (b) => {
  drop(b, 1); const t = until(b, () => !b.g.cl.L[0].hold, 15); return { heldFor: t };
});
// 7. crimps
run('07a two crimps + feet 15s', lab([[460, 0]], [[180, -150, 'C'], [222, -150, 'C'], [185, -40, 'F'], [218, -40, 'F'], [201, -300, 'J']]), (b) => { b.wait(15); });
run('07b two crimps no feet', lab([[460, 0]], [[180, -160, 'C'], [222, -160, 'C'], [185, -40, 'F'], [218, -40, 'F'], [201, -300, 'J']]), (b) => {
  drop(b, 2, 3); const t = until(b, () => b.g.cl.hands().length < 2, 30); return { heldFor: t };
});
// 8. slopers: hips under vs hips off to the side
run('08a slopers hips under', lab([[460, 0]], [[185, -150, 'S'], [217, -150, 'S'], [185, -40, 'F'], [218, -40, 'F'], [201, -300, 'J']]), (b) => { b.wait(4); });
run('08b slopers hips swung out', lab([[460, 0]], [[185, -150, 'S'], [217, -150, 'S'], [130, -40, 'F'], [150, -40, 'F'], [201, -300, 'J']]), (b) => { b.body(-35, 0, 0.6, 2); });
// 9. controlled dynamic reach
run('09 dynamic reach (flick)', lab([[460, 0]], [[180, -150, 'J'], [222, -150, 'J'], [185, -40, 'F'], [218, -40, 'F'], [180, -238, 'J'], [201, -300, 'J']]), (b, g) => {
  b.throwHand(0, 4, 420); const t = until(b, () => g.cl.L[0].hold || g.cl.L[0].thrown <= 0, 1.5); const s1 = b.snap();
  b.wait(1);
  return { caught: !!(g.cl.L[0].hold && g.cl.L[0].hold.h && g.cl.L[0].hold.h.i === 4), atCatch: s1.limbs.join(" ") };
});
// 10. dyno: crouch then throw both hands' worth of body
run('10 dyno (90cm, both hands)', lab([[460, 0]], [[180, -170, 'J'], [222, -170, 'J'], [185, -60, 'F'], [218, -60, 'F'], [201, -260, 'J'], [201, -330, 'J']]), (b, g) => {
  b.body(0, 18, 0.5, 0.2); // coil
  b.throwHand(1, 4, 650); b.throwHand(0, 4, 650); // both hands go: a real dyno
  const t = until(b, () => g.cl.L[1].hold || g.cl.L[0].hold || (g.cl.L[1].thrown <= 0 && g.cl.L[0].thrown <= 0), 1.5);
  b.wait(1.5);
  return { caught: g.cl.L.filter(l => l.hold && l.hold.h && l.hold.h.i === 4).length, state: g.state };
});
// 11. recovery
run('11 recover on jugs with good feet', lab([[460, 0]], [[180, -150, 'J'], [222, -150, 'J'], [185, -40, 'F'], [218, -40, 'F'], [201, -300, 'J']]), (b, g) => {
  g.st.energy = 40; g.st.pump = [0.7, 0.7]; b.body(0, -25, 0.5, 0.2); const a = b.snap(); b.wait(10); return { at0: a.E + ' ' + a.pump };
});
run('11b no recovery on crimps', lab([[460, 0]], [[180, -150, 'C'], [222, -150, 'C'], [185, -40, 'F'], [218, -40, 'F'], [201, -300, 'J']]), (b, g) => {
  g.st.energy = 40; g.st.pump = [0.7, 0.7]; b.body(0, -25, 0.5, 0.2); b.wait(10);
});
run('11c shake out one arm on a jug', lab([[460, 0]], [[200, -150, 'J'], [222, -150, 'J'], [185, -40, 'F'], [218, -40, 'F'], [201, -300, 'J']]), (b, g) => {
  g.st.pump = [0.7, 0.7]; b.body(0, -20, 0.5, 0.2); letGo(b, 1); b.wait(6);
});
// 12. fatigued climbing
run('12 fatigued moves', lab([[460, 0]], [[180, -150, 'E'], [222, -150, 'E'], [185, -40, 'F'], [218, -40, 'F'], [180, -200, 'E'], [222, -200, 'E'], [201, -300, 'J']]), (b, g) => {
  g.st.energy = 12; g.st.pump = [0.8, 0.8];
  const r = [b.limb(0, 4, 0.6), b.limb(1, 5, 0.6)];
  b.wait(2);
  return { moves: r.join(','), tremor: g.st.tremor().toFixed(2) };
});

console.log(failed ? `\n${failed} scenario(s) FAILED` : '\nall scenarios pass');
process.exitCode = failed ? 1 : 0;
