// Stairs for a slope cut by hand: every corner lies on the line, the biggest Ø first, never into the part
import assert from 'node:assert'; import { stairs, autoSize, setStairs, stairsOf, stairScene } from '../static/editor/handsteps.js'; import { shapeOf } from '../static/editor/shape.js';
let n = 0; const eq = (a, b, t) => { assert.deepStrictEqual(a, b, t); n++; }, ok = (c, t) => { assert.ok(c, t); n++; };
eq(stairs({ d: 10, z: 0 }, { d: 20, z: 10 }, 2), [{ d: 18, z: 8 }, { d: 16, z: 6 }, { d: 14, z: 4 }, { d: 12, z: 2 }]);
eq(stairs({ d: 20, z: 0 }, { d: 10, z: 10 }, 5), [{ d: 15, z: 5 }]); eq(stairs({ d: 10, z: 0 }, { d: 10, z: 10 }, 1), []); eq(stairs({ d: 10, z: 0 }, { d: 11, z: 5 }, 2), []);
eq([autoSize(2), autoSize(6.5), autoSize(11), autoSize(20), autoSize(60)], [0.2, 1, 1, 2, 2]); ok(stairs({ d: 0, z: 0 }, { d: 200, z: 50 }, 0.05).length <= 80);
for (const [p, q] of [[{ d: 11.5, z: 6 }, { d: 18, z: 9 }], [{ d: 3.3, z: -2 }, { d: 41.7, z: 33.1 }]]) for (const c of stairs(p, q, autoSize(q.d - p.d))) ok(Math.abs(c.d - (p.d + (q.d - p.d) * (c.z - p.z) / (q.z - p.z))) < 0.02, 'on the line');
const P = { pts: [{ name: 'P1', d: 10, z: 5 }, { name: 'P2', d: 20, z: 15 }, { name: 'P3', d: 20, z: 25 }], sel: null, lines: [], part: { known: false, at: () => 0, bored: () => false, liveThreads: () => [] }, faceZ: () => 0, change(p) { P.pts = p; P.shape = shapeOf(p, 30); }, tell() {} }; P.change(P.pts);
eq(stairsOf(P, 0), null); setStairs(P, 0, 2.5); eq(stairsOf(P, 0).list.map((c) => c.d), [17.5, 15, 12.5]); setStairs(P, 0, true); eq(stairsOf(P, 0).size, 1); P.change(P.pts.map((p, i) => (i === 1 ? { ...p, d: 12 } : p))); eq(stairsOf(P, 0).size, 0.2);
for (const q of stairScene(P)[0].path) ok(q.r >= 5 + (q.z - 5) * 0.1 - 1e-6, 'the stairs leave metal'); P.change(P.pts.map((p, i) => (i ? p : { ...p, join: 'here' }))); eq(stairsOf(P, 0), null); setStairs(P, 0, false); ok(!('hs' in P.pts[0]));
console.log(`${n} checks ok`);
