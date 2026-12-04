// Hold types. a = default pull direction (deg, 90 = pulling DOWN on the hold, -90 = pulling up / undercling).
// cap: max sustainable hand load (body weights) when pulled in the ideal direction, fresh.
// cl: cosine of the widest usable pull angle (1 = only perfectly in line, -1 = any angle).
// incut: how well it resists being pulled OUT of the wall (matters on overhangs). 1 = bucket, 0 = smooth.
// rest: how well a forearm recovers on it. pump: forearm cost multiplier.
// fc / cone: foot capacity (BW) and usable foot cone (deg from straight down).
(function (SI) {
'use strict';
SI.HOLDS = {
  J: { name: 'Jug',        r: 13, cap: 1.12, cl: -0.45, incut: 1.0, rest: 1.0, pump: 0.8, fc: 1.8, cone: 95, depth: 9 },
  E: { name: 'Edge',       r: 12, cap: 0.86, cl: 0.25,  incut: 0.7, rest: 0.6, pump: 1.0, fc: 1.6, cone: 85, depth: 6 },
  C: { name: 'Crimp',      r: 9,  cap: 0.6,  cl: 0.45,  incut: 0.55,rest: 0.12,pump: 1.6, fc: 1.25,cone: 75, depth: 4 },
  S: { name: 'Sloper',     r: 16, cap: 0.56, cl: 0.78,  incut: 0.1, rest: 0.35,pump: 1.3, fc: 0.9, cone: 55, depth: 10 },
  P: { name: 'Pinch',      r: 10, cap: 0.64, cl: 0.0,   incut: 0.5, rest: 0.3, pump: 1.4, fc: 1.0, cone: 70, depth: 9 },
  K: { name: 'Pocket',     r: 9,  cap: 0.6,  cl: 0.35,  incut: 0.8, rest: 0.25,pump: 1.5, fc: 1.0, cone: 60, depth: 6 },
  U: { name: 'Undercling', r: 13, cap: 0.92, cl: 0.2,   incut: 0.7, rest: 0.4, pump: 1.15,fc: 0.5, cone: 30, depth: 8, a: -90 },
  F: { name: 'Foot chip',  r: 6,  cap: 0,    cl: 1,     incut: 0,   rest: 0,   pump: 0,   fc: 1.35,cone: 80, depth: 4, footOnly: true },
};
SI.HOLD_HINT = {
  J: 'Bucket. Holds from almost any angle, even out of a roof. Rest here.',
  E: 'Flat edge. Pull down. Decent rest.',
  C: 'Crimp. Pull straight down. Pumps you fast, no rest.',
  S: 'Sloper. Only works pulling in line with it. Keep your hips under it.',
  P: 'Pinch. Squeeze. Works off-axis but never great.',
  K: 'Pocket. Pull in line, decent out of steep walls.',
  U: 'Undercling. Pull UP. Keep your body above it.',
  F: 'Foot chip. Feet only.',
};
})(globalThis.SI = globalThis.SI || {});
