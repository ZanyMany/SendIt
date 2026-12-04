// Contacts: out-of-plane statics, directional grip and progressive slipping.
//
// The game plane is the wall surface. The wall angle θ adds a hidden axis: on an overhang part of your weight pulls
// you OFF the wall and must be held by the hands (only incut holds resist that). Feet need wall-normal pressure to
// stick, which on steep ground means pulling with your toes (core tension). On slabs the wall carries you: in-plane
// weight drops, smears work, and you can balance hands-free.
//
// Side-view statics about the feet:  H = W·[(s_com − s_feet)·sinθ + d_hip·cosθ] / (s_hands − s_feet)
//   H = out-of-plane pull the hands must supply, N = H − W·sinθ = wall-normal force on the feet.
//   d_hip (hidden hip distance from the wall) grows when the legs are bent and shrinks when you stand tall.
(function (SI) {
'use strict';
const C = () => SI.CFG;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// contact capability description for a limb on a contact
function profile(c, hand) {
  const HD = SI.HOLDS;
  if (c.kind === 'hold') {
    const T = c.h.T;
    return { cap: T.cap, cl: T.cl, dir: [Math.cos(c.h.a), Math.sin(c.h.a)], incut: T.incut, rest: T.rest, pump: T.pump, fc: T.fc, cone: T.cone };
  }
  if (c.kind === 'ground') return { cap: 0, cl: 1, dir: [0, 1], incut: 0, rest: 0, pump: 1, fc: 4, cone: 100, ground: true };
  if (c.kind === 'vol') {
    const f = c.face;
    // hands palm/slope a volume face; feet edge on it if it points up, smear otherwise
    return { cap: 0.22 + 0.3 * f.tilt, cl: 0.6, dir: f.press, incut: 0, rest: 0.15, pump: 1.4, fc: 0.35 + 1.25 * f.tilt * smooth(0, 0.6, f.ledge + 0.25), cone: 45 + 40 * f.tilt, smear: f.n[2] };
  }
  // bare wall smear
  return { cap: 0, cl: 1, dir: [0, 1], incut: 0, rest: 0, pump: 1, fc: 0, cone: 70, smear: 1 };
}

// statics in the hidden axis
function outOfPlane(cl, wall) {
  const Wc = C().wall, hands = cl.hands(), feet = cl.feet();
  const com = cl.com(), th = wall.angleAt(com.y), s = Math.sin(th), c = Math.cos(th);
  let flex = 0; for (const f of feet) flex += 1 - cl.ext(f); flex = feet.length ? flex / feet.length : 0.4;
  let bend = 0; for (const h of hands) bend += 1 - cl.ext(h); bend = hands.length ? bend / hands.length : 0;
  const dHip = Math.max(6, Wc.hipDepthMin + Wc.hipDepthFlex * flex + Wc.hipDepthArmBend * bend);
  const mean = (arr) => arr.reduce((a, l) => a - cl.p[l.end].y, 0) / arr.length;
  let H = 0, N = 0, balance = 1;
  if (hands.length && feet.length) {
    const sh = mean(hands), sf = mean(feet), sc = -com.y;
    const lever = Math.max(Wc.leverMin, sh - sf);
    H = ((sc - sf) * s + dHip * c) / lever;
    if (H < 0) H = 0;
    N = H - s;
  } else if (hands.length) {
    H = Math.max(0, s); N = 0;
  } else if (feet.length) {
    const sf = mean(feet), sc = -com.y;
    balance = -((sc - sf) * s + dHip * c); // >0: the wall holds you on (slab)
    N = -s;
  }
  return { th, s, c, dHip, H, N, balance };
}

// evaluate every attached limb: load, capacity, ratio, slip; returns events
function evaluate(cl, wall, st, h, ctx) {
  const G = C().grip, Wc = C().wall, ev = [];
  const op = outOfPlane(cl, wall);
  ctx.op = op;
  const hands = cl.hands(), feet = cl.feet();
  // out-of-plane share per hand: half equal, half by in-plane load
  let sumIn = 0; for (const l of hands) sumIn += Math.hypot(l.Fs[0], l.Fs[1]);
  for (const l of hands) {
    const m = Math.hypot(l.Fs[0], l.Fs[1]);
    l.z = op.H * (0.5 / hands.length + 0.5 * (sumIn > 1e-3 ? m / sumIn : 1 / hands.length));
  }
  const Neach = feet.length ? op.N / feet.length : 0;
  for (const l of cl.L) {
    if (!l.hold) { l.ratio = 0; l.r0 = 0; l.load = 0; l.cap = 0; continue; }
    const pr = profile(l.hold, l.hand);
    const F = l.Fs, m = Math.hypot(F[0], F[1]);
    let cap, load = m, base;
    if (l.hand) {
      const dot = m > 0.02 ? (F[0] * pr.dir[0] + F[1] * pr.dir[1]) / m : 1;
      const q = Math.pow(smooth(pr.cl, Math.min(1, pr.cl + (1 - pr.cl) * 0.75), dot), 0.6);
      load = Math.hypot(m, l.z * Math.max(0, Wc.incutWeight - pr.incut));
      base = pr.cap * Math.max(q, 0.04);
      cap = (base + G.touch) * st.gripMul(l.id) * (0.94 + 0.06 * (l.hold.h ? l.hold.h.chalk : 0));
      base += G.touch;
      l.qdir = q;
    } else {
      // feet: push into the support inside its cone; wall-normal pressure needed
      let capIn = 0;
      if (pr.fc > 0) {
        const dot = m > 0.02 ? (F[0] * pr.dir[0] + F[1] * pr.dir[1]) / m : 1;
        const cc = Math.cos(pr.cone * Math.PI / 180);
        const q = dot >= cc ? 1 : Math.pow(clamp((dot + 0.35) / (cc + 0.35), 0, 1), 1.5);
        capIn = pr.fc * q; l.qdir = q;
      } else l.qdir = 1;
      // smearing friction from wall-normal force (slab = lots, vertical = little)
      const pullOff = m > 0.02 ? (F[0] * 0 + F[1] * 1) / m : 1; // smears hate being pulled up
      const smear = pr.smear ? G.smearMu * Math.max(0, Neach) * pr.smear * smooth(-0.3, 0.3, pullOff) : 0;
      // on steep walls the feet need toe-pull to stay on: past footToeN they cut loose
      const toe = pr.ground ? 1 : Neach >= 0 ? 1 : clamp(1 + Neach / (Wc.footToeN / Math.max(1, feet.length)), 0, 1);
      base = capIn + smear;
      cap = (capIn * (0.25 + 0.75 * toe) + smear + G.footTouch * toe) * st.footMul();
      base += G.footTouch;
    }
    cap = Math.max(cap, 0.03);
    l.cap = cap; l.load = load; l.ratio = load / cap; l.r0 = load / Math.max(base, 0.03);
    // progressive slip
    const rate = l.hand ? G.handSlipRate : G.footSlipRate;
    if (l.ratio > 1) l.slip += Math.min((l.ratio - 1) * rate * h + 0.4 * h, G.maxSlipStep);
    else l.slip = Math.max(0, l.slip - G.slipDecay * h * (1.2 - Math.min(1, l.ratio)));
    // a foot that is being lifted has nothing to grip: it just comes off (no progressive slip)
    if (!l.hand && m > G.footTouch * 2.5 && (F[0] * pr.dir[0] + F[1] * pr.dir[1]) / m < -0.5) l.slip = 1;
    if (l.slip >= 1) ev.push({ type: 'slip', limb: l });
  }
  return ev;
}

SI.Contact = { evaluate, outOfPlane, profile };
})(globalThis.SI = globalThis.SI || {});
