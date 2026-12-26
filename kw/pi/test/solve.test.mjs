// The lines of a shape with what the operator gave them (editor/solve.js): FLAT, SQUARE, angles, locks, pulling. node kw/pi/test/solve.test.mjs
import assert from 'node:assert/strict';
import { setD, setZ, setLen, setDD, setLine, pullLine, pullPoint, locksOf, lineOf, tieOf, tidy, lineMark, addPoint, adopt, movedText } from '../static/editor/solve.js';
import { shapeOf, programOf, faults } from '../static/editor/shape.js';
import { generate } from '../static/gen.js';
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

// W1b: STEP (default) and SLOPE. A shape never moves a point; new points join as a step with the wall at the point nearer the face
const zd = (S) => S.nodes.map((n) => [n.z, n.d]), dz = (pts) => pts.map((p) => [Number(p.d), Number(p.z)]);
{
  // the owner's two points (Image 72): the tool stands at Ø23.612 Z 12.869, P1 is Ø16.250 Z 6.167
  let o = addPoint([], { name: 'P1', d: 16.25, z: 6.167 }); o = addPoint(o, { name: 'P2', d: 23.612, z: 12.869 });
  assert.deepEqual(dz(o), [[16.25, 6.167], [23.612, 12.869]]); assert.equal(o[0].join, 'here'); assert.equal(o[1].join, 'here'); assert(!o.some((p) => 'pend' in p));
  assert.deepEqual(zd(shapeOf(o, 25.516)), [[0, 16.25], [6.167, 16.25], [6.167, 23.612], [12.869, 23.612]]);
  assert.deepEqual(programOf(o, 25.516).ops[0].points, [{ d: 16.25, z: 0 }, { d: 16.25, z: 6.167 }, { d: 23.612, z: 6.167 }, { d: 23.612, z: 12.869 }, { d: 25.516, z: 12.869 }]);      // CUT THIS SHAPE
  assert.deepEqual(generate(programOf(o, 25.516, { tool: 'T1' }), { materials: [], tools: [] }).errors, []); assert.deepEqual(faults(shapeOf(o, 25.516), { points: o }), []);
  // no shape changes any Ø or Z, in either direction, twice over
  for (const set of [o, P([16.25, 6.167], [23.612, 12.869]), P([30, 5], [20, 15], [20, 30], [34, 40]).map((p, i) => ({ ...p, ...(i === 1 ? { ld: true, lz: true } : {}) }))]) for (const a of [0, 1, 2].filter((i) => i < set.length - 1)) { let q = set; for (const how of ['here', 'step', 'step', 'free', 'here', 'free', 'free', 'step']) { const r = setLine(q, a, how); assert(r.pts, how); assert.deepEqual(dz(r.pts), dz(set), `${how} moves nothing`); q = r.pts; } }
  assert.equal(setLine(o, 0, 'step').pts[0].join, 'step'); assert.deepEqual(zd(shapeOf(setLine(o, 0, 'step').pts, 25.516)), [[0, 16.25], [6.167, 16.25], [12.869, 16.25], [12.869, 23.612]]);      // the wall goes to the other point
  assert.deepEqual(zd(shapeOf(setLine(o, 0, 'free').pts, 25.516)), [[0, 16.25], [6.167, 16.25], [12.869, 23.612]]);
  // two points of one Ø: two points and a cylinder, nothing merged
  let c = addPoint(addPoint([], { name: 'P1', d: 20, z: 5 }), { name: 'P2', d: 20, z: 10 }); assert.equal(c.length, 2); assert.deepEqual(zd(shapeOf(c, 25)), [[0, 20], [5, 20], [10, 20]]); assert.deepEqual(shapeOf(c, 25).segs.map((s) => s.kind), ['flat', 'flat']);
  // 30° on a slope says which point moved and by how much; the angle is the size of a SLOPE
  const s30 = setLine(o, 0, 'free').pts, r30 = setLine(s30, 0, 30); assert.deepEqual(dz(r30.pts)[0], [16.25, 6.167]); assert.equal(movedText(s30, r30.pts), 'P2 moved: Z 12.869 to 12.543'); assert.equal(movedText(s30, s30), '');
  assert.equal(movedText(s30, setLine(s30, 0, 30, { other: true }).pts), 'P1 moved: Z 6.167 to 6.493');
  // old saves keep their outline: flat, square, an angle, nothing, 'step', 'here'
  const old = (extra, ...b) => zd(shapeOf(P(...b).map((p, i) => (i === 0 ? { ...p, ...extra } : p)), 40));
  assert.deepEqual(old({ k: { to: 'P2', kind: 'flat' } }, [20, 5], [20, 12]), [[0, 20], [5, 20], [12, 20]]); assert.deepEqual(old({ k: { to: 'P2', kind: 'square' } }, [20, 5], [30, 5]), [[0, 20], [5, 20], [5, 30]]);
  assert.deepEqual(old({ k: { to: 'P2', kind: 'angle', a: 45, s: 1 } }, [20, 5], [30, 10]), [[0, 20], [5, 20], [10, 30]]); assert.deepEqual(old({}, [20, 5], [30, 10]), [[0, 20], [5, 20], [10, 30]]);
  assert.deepEqual(old({ join: 'step' }, [20, 5], [30, 10]), [[0, 20], [5, 20], [10, 20], [10, 30]]); assert.deepEqual(old({ join: 'here' }, [20, 5], [30, 10]), [[0, 20], [5, 20], [5, 30], [10, 30]]);
  assert.equal(lineMark(lineOf(old2(), 0)), '45°'); function old2() { return P([20, 5, { k: { to: 'P2', kind: 'angle', a: 45, s: 1 } }], [30, 10]); }
  // a new point behind, before and between
  const base = P([20, 5], [30, 10]);      // an old save: no join at all
  let b = addPoint(base, { name: 'P3', d: 36, z: 20 }); assert.equal(b[1].join, 'here'); assert.equal(b[0].join, undefined); assert.equal(b[2].join, 'here'); 
  assert.deepEqual(zd(shapeOf(b, 40)).slice(-3), [[10, 30], [10, 36], [20, 36]]);
  b = addPoint(base, { name: 'P3', d: 14, z: 2 }); assert.equal(b[2].join, 'here'); assert.deepEqual(dz(b), [[20, 5], [30, 10], [14, 2]]); assert.deepEqual(zd(shapeOf(b, 40)).slice(0, 4), [[0, 14], [2, 14], [2, 20], [5, 20]]);
  const st = P([20, 5, { join: 'here' }], [30, 10, { join: 'here' }], [36, 20]), sl = P([20, 5], [30, 10], [36, 20]);
  b = addPoint(st, { name: 'P4', d: 25, z: 7 }); assert.equal(b[3].join, 'here'); assert.deepEqual(dz(b).slice(0, 3), dz(st)); b = addPoint(sl, { name: 'P4', d: 25, z: 7 }); assert.equal(b[3].join, undefined); assert.equal(b[0].join, undefined);
  b = addPoint(setLine(st, 0, 'step').pts, { name: 'P4', d: 25, z: 7 }); assert.equal(b[3].join, 'step');
  // a held angle keeps working as tidy() does
  const held = setLine(P([14, 0], [22, 20]), 0, 45).pts; b = tidy(addPoint(held, { name: 'P3', d: 18, z: 2 })).pts; assert.equal(b[0].k.to, 'P3'); assert.equal(b[2].k.to, 'P2'); assert.equal(b[2].join, undefined);
  // an incomplete point is joined once it is complete, where it then lies
  b = addPoint(base, { name: 'P3', d: 36, z: null }); assert.equal(b[2].pend, true); assert.equal(b[1].join, undefined);
  let done = adopt(setZ(b, [2], 20).pts); assert.equal(done[1].join, 'here'); assert(!('pend' in done[2])); assert.deepEqual(zd(shapeOf(done, 40)).slice(-3), [[10, 30], [10, 36], [20, 36]]);
  done = adopt(setZ(addPoint(st, { name: 'P4', d: 25, z: null }), [3], 7).pts); assert.equal(done[3].join, 'here'); assert(!('pend' in done[3])); done = adopt(setZ(addPoint(sl, { name: 'P4', d: 25, z: null }), [3], 7).pts); assert.equal(done[3].join, undefined);
  // a point that changes its place by Z or Ø does not merge with or move another
  const three = addPoint(addPoint(addPoint([], { name: 'P1', d: 16, z: 5 }), { name: 'P2', d: 22, z: 10 }), { name: 'P3', d: 28, z: 20 });
  for (const [i, z] of [[0, 15], [0, 25], [2, 1], [1, 4]]) { const r = setZ(three, [i], z); assert(r.pts, `Z ${z}`); r.pts.forEach((p, n) => { assert.equal(p.d, three[n].d); if (n !== i) assert.equal(p.z, three[n].z); }); assert.equal(shapeOf(r.pts, 30).order.length, 3); }
  const pulled = pullPoint(three, 0, { d: 16, z: 15 }); assert(pulled.pts); pulled.pts.forEach((p, n) => { if (n) assert.deepEqual([p.d, p.z], [three[n].d, three[n].z]); });
}
console.log('solve OK');
