// The lines of a shape with what the operator gave them (editor/solve.js): FLAT, SQUARE, angles, locks, pulling. node kw/pi/test/solve.test.mjs
import assert from 'node:assert/strict';
import { setD, setZ, setLen, setDD, setLine, pullLine, pullPoint, locksOf, lineOf, tieOf, tidy, lineMark } from '../static/editor/solve.js';
const P = (...a) => a.map(([d, z, o], i) => ({ name: `P${i + 1}`, d, z, ...o })), v = (r) => { assert(r.pts, r.text); return r.pts.map((p) => [p.d, p.z]); };
// Image 60: P4 to P3 becomes a cylinder, P1 to P2 gets 45° and keeps it when the neighbours move
let q = P([25, 34], [19.2, 30.4], [15.382, 22], [14.6, 0]);
let r = setLine(q, 3, 'flat'); assert.deepEqual(v(r), [[25, 34], [19.2, 30.4], [14.6, 22], [14.6, 0]]); r = setLine(q, 3, 'flat', { other: true }); assert.deepEqual(v(r), [[25, 34], [19.2, 30.4], [15.382, 22], [15.382, 0]]);
q = r.pts; assert.equal(lineMark(lineOf(q, 3)), '═'); r = setLine(q, 1, 45); assert.deepEqual(v(r), [[25, 33.3], [19.2, 30.4], [15.382, 22], [15.382, 0]]); q = r.pts;
r = pullPoint(q, 1, { d: 21, z: 30.4 }); assert.deepEqual(v(r)[1], [21, 30.4]); assert.deepEqual(v(r)[0], [25, 32.4]);                          // P2 moves, 45° stays
r = pullLine(q, { kind: 'flat', ids: [3, 2] }, { dd: 2, dz: 0 }); assert.equal(r.pts[3].d, 17.382); assert.equal(r.pts[2].d, 17.382); assert.deepEqual(v(r).slice(0, 2), v({ pts: q }).slice(0, 2));      // the free slope beside it just follows with its end (owner 2026-12-25), the far points stay
// a typed Ø is locked: nothing changes, the text says what is in the way, letting it go works
q = setD(P([25, 34], [19.2, 30.4], [15.382, 22], [15.382, 0]), [2, 3], 15.382).pts; r = pullLine(q, { kind: 'flat', ids: [3, 2] }, { dd: 2, dz: 0 }); assert(!r.pts); assert.match(r.text, /^Ø15\.382/); assert.match(r.text, /locked$/);
let f = q; for (const b of r.bad) f = b.free(f); while ((r = pullLine(f, { kind: 'flat', ids: [3, 2] }, { dd: 2, dz: 0 })).bad) for (const b of r.bad) f = b.free(f); assert.equal(r.pts[2].d, 17.382);
r = setLine(setD(q, [0], 25).pts, 2, 'flat'); assert(r.pts); r = setLine(setD(setD(P([14, 0], [22, 20]), [0], 14).pts, [1], 22).pts, 0, 'flat'); assert(!r.pts); assert.equal(r.text, 'Ø14 and Ø22 are locked');
// four numbers of a taper: the angle is given, both Ø stay, the length follows; Z of the end locked: the Ø follows
q = P([20, 0], [40, 30]); r = setLine(q, 0, Math.atan(1 / 20.020 / 2) * 180 / Math.PI); assert.equal(r.pts[1].z, 400.4); assert.equal(lineMark(lineOf(r.pts, 0)), 'MT2'); assert.deepEqual(locksOf(r.pts, 0, 1), { d0: false, d1: false, len: false, angle: true, calc: 'len' });
r = setLine(setZ(q, [1], 30).pts, 0, 45); assert.deepEqual(v(r), [[20, 0], [80, 30]]);
r = setLen(setLine(q, 0, 45).pts, 0, 1, 15); assert.deepEqual(v(r), [[20, 0], [50, 15]]); assert.deepEqual(tieOf(r.pts, 0, 1), { v: 15 }); r = setD(r.pts, [1], 44); assert.deepEqual(v(r), [[14, 0], [44, 15]]); assert.equal(locksOf(r.pts, 0, 1).calc, 'd0');
r = setLen(r.pts, 0, 1, 20); assert.deepEqual(v(r), [[4, 0], [44, 20]]); assert(!setD(setD(r.pts, [0], 4).pts, [1], 46).pts);
// the other end stays; a cylinder that becomes a slope keeps its length
assert.deepEqual(v(setLine(P([14, 0], [22, 20], [22, 30]), 0, 45, { other: true })), [[14, 16], [22, 20], [22, 30]]); assert.deepEqual(v(setLine(P([14, 0], [14, 10]), 0, 45)), [[14, 0], [34, 10]]); assert.deepEqual(v(setLine(P([14, 0], [22, 20], [22, 30]), 0, 'square')), [[14, 0], [22, 0], [22, 10]]);
// a new length pushes what is behind it, a line falls to the chuck, distances between any two points
assert.deepEqual(v(setLen(P([14, 0], [14, 20], [22, 32], [22, 40]), 0, 1, 25)), [[14, 0], [14, 25], [22, 37], [22, 45]]); assert.deepEqual(v(setLine(P([22, 0], [14, 20]), 0, 45)), [[22, 0], [14, 4]]);
r = setLen(P([14, 0], [14, 20], [22, 32], [22, 40]), 0, 3, 50); assert.deepEqual(v(r), [[14, 0], [14, 20], [22, 32], [22, 50]]); assert(!setZ(setZ(r.pts, [0], 0).pts, [3], 51).pts); assert.deepEqual(v(setDD(P([14, 0], [18, 20], [22, 32]), 0, 2, 10)), [[14, 0], [18, 20], [24, 32]]);
// pulling: a shoulder takes both its ends, slides along the lines beside it, does not pass a neighbour; one cylinder of many points is one cylinder
assert.deepEqual(v(pullLine(P([14, 0], [14, 20], [22, 20], [22, 32]), { kind: 'square', ids: [1, 2] }, { dd: 0, dz: 5 })), [[14, 0], [14, 25], [22, 25], [22, 32]]); assert.match(pullLine(P([14, 0], [14, 20], [22, 20], [22, 32]), { kind: 'square', ids: [1, 2] }, { dd: 0, dz: 15 }).text, /P3 would meet P4/);
assert.deepEqual(v(pullLine(P([14, 0], [14, 10], [14, 20], [22, 20]), { kind: 'flat', ids: [0, 1] }, { dd: 2, dz: 0 })), [[16, 0], [16, 10], [14, 20], [22, 20]]);      // the free line behind it follows with its end only assert.deepEqual(v(pullLine(P([14, 0], [14, 10], [20, 20], [20, 40]), { kind: 'slope', ids: [1, 2] }, { dd: 0, dz: 3 })), [[14, 0], [14, 13], [20, 23], [20, 40]]);
// a new point on a line that is held: both halves keep it; beside the line: it is gone and that is said
q = setLine(P([14, 0], [22, 20]), 0, 45).pts; r = tidy([...q, { name: 'P3', d: 18, z: 2 }]); assert.equal(r.gone.length, 0); assert.equal(r.pts[0].k.to, 'P3'); assert.equal(r.pts[2].k.to, 'P2'); r = tidy([...q, { name: 'P3', d: 14, z: 2 }]); assert.deepEqual(r.gone, ['45° from P1 to P2']); assert(!r.pts[0].k);
{ const t0 = Date.now(), big = P(...Array.from({ length: 40 }, (_, i) => [10 + i, 5 * i])); for (let i = 0; i < 50; i++) pullLine(big, { kind: 'slope', ids: [20, 21] }, { dd: 0.5, dz: 0 }); assert((Date.now() - t0) / 50 < 15, `40 points take ${(Date.now() - t0) / 50} ms`); }
console.log('solve OK');
