// The points list as a drawing (editor/shape.js), with the list from the owner's screenshot. node kw/pi/test/shape.test.mjs
import assert from 'node:assert';
import { shapeOf, makeEven, programOf, faults, leftOf, cleanMarks, bladePlace } from '../static/editor/shape.js';
import { generate } from '../static/gen.js';
const P = [{ d: 30, z: 2 }, { d: 3, z: null }, { d: 37.422, z: 28.751 }, { d: 30.02, z: 8.841 }, { d: 30.002, z: 17.966 }, { d: 34, z: 17.966 }, { d: 34, z: 25 }].map((p, i) => ({ name: `P${i + 1}`, ...p }));
let S = shapeOf(P, 40);
assert.deepEqual(S.order, [0, 3, 4, 5, 6, 2]);                       // along the part, not in the order of the list
assert.deepEqual(S.loose, [1]);                                       // Ø3 has no Z: a dashed line, not part of the shape
assert.deepEqual(S.segs.map((s) => s.kind), ['flat', 'taper', 'taper', 'shoulder', 'flat', 'taper']);
assert.deepEqual(S.nodes.map((n) => [n.z, n.d]), [[0, 30], [2, 30], [8.841, 30.02], [17.966, 30.002], [17.966, 34], [25, 34], [28.751, 37.422]]);
assert.equal(S.even.to, 30); assert.deepEqual(S.even.points, [0, 3, 4]);
const kinds = (S, points, o = {}) => faults(S, { points, ...o }).map((f) => f.kind);
assert.deepEqual(kinds(S, P), ['even']); assert.equal(faults(S, { points: P })[0].fixes[0].id, 'even');                                 // 0.018 smaller towards the chuck: asked, never changed silently
const Q = makeEven(P, S.even); assert.equal(P[3].d, 30.02); S = shapeOf(Q, 40); assert.equal(S.even, null); assert.deepEqual(faults(S, { points: Q }), []);
assert.deepEqual(S.segs.map((s) => s.kind), ['flat', 'flat', 'flat', 'shoulder', 'flat', 'taper']);
assert.deepEqual(shapeOf(Q.map((p, i) => (i === 6 ? { ...p, join: 'step' } : p)), 40).nodes.slice(-3).map((n) => [n.z, n.d]), [[25, 34], [28.751, 34], [28.751, 37.422]]);      // one tap: a step
// points are joined by straight lines: a right angle only where two points have the same Z, a cylinder only where they have the same Ø
const N = [{ d: 30, z: 2 }, { d: 36.708, z: 7.602 }, { d: 36.708, z: 14.638 }, { d: 19.271, z: 14.638 }, { d: 34, z: 20.955 }], T = shapeOf(N, 40);
assert.deepEqual(T.segs.map((s) => s.kind), ['flat', 'taper', 'flat', 'shoulder', 'taper']);
assert.deepEqual(T.nodes.map((n) => [n.z, n.d]), [[0, 30], [2, 30], [7.602, 36.708], [14.638, 36.708], [14.638, 19.271], [20.955, 34]]);
assert.deepEqual(kinds(T, N), ['dip']); assert.equal(faults(T, { points: N })[0].text, 'After P3 the Ø is smaller and does not come back. A turning tool cannot get in.'); assert.deepEqual(programOf(N, 40).ops[0].points.at(-1), { d: 40, z: 20.955 });      // behind the last point: a shoulder up to the bar
// the same list in any order gives the same line
for (const o of [[6, 5, 4, 3, 2, 1, 0], [2, 0, 5, 6, 1, 4, 3]]) assert.deepEqual(shapeOf(o.map((i) => Q[i]), 40).nodes.map((n) => [n.z, n.d]), S.nodes.map((n) => [n.z, n.d]));
// two Ø at one Z: the nearer one first, also when the bigger one was added first
assert.deepEqual(shapeOf([{ d: 20, z: 10 }, { d: 34, z: 20.03 }, { d: 20, z: 20 }]).nodes.map((n) => n.d), [20, 20, 20, 34]);
{ const A = [{ d: 30, z: 10 }, { d: 20, z: 20 }], B = [{ d: 50, z: 10 }]; assert.deepEqual(kinds(shapeOf(A, 40), A), ['dip']); assert.equal(faults(shapeOf(B, 40), { points: B })[0].text, 'P1 is Ø50, the bar is Ø40.'); assert.deepEqual(kinds(shapeOf(B, 0), B), [], 'a bar of unknown Ø is no fault'); }
const r = generate(programOf(Q, 40, { tool: 'T1' }), { materials: [], tools: [] }); assert.deepEqual(r.errors, []); assert.ok(r.moves.length > 10);
const c = generate(programOf([{ d: 16, z: 22, join: 'here', c: 1 }, { d: 24, z: 48, c: 0.5 }], 30), {}); assert.deepEqual(c.errors, []);
// Z can be negative: nothing is squeezed to Z 0. The owner's six points, all Ø57.359 at Z -20 .. -34.312
const six = [-20, -24, -28, -30, -32, -34.312].map((z, i) => ({ name: `P${i + 1}`, d: 57.359, z })), N6 = shapeOf(six, 0);
assert.equal(N6.start, -34.312); assert.equal(N6.end, -20); assert.deepEqual(N6.nodes.map((n) => [n.z, n.d]), [[-34.312, 57.359], [-32, 57.359], [-30, 57.359], [-28, 57.359], [-24, 57.359], [-20, 57.359]]);
assert.deepEqual(N6.outline[0], { z: -34.312, r: 57.359 / 2 }); assert.match(faults(N6, { points: six })[0].text, /^The shape starts at Z −34\.312\. Touch its front with the tool and press Z = 0, the points go with it\.$/);
assert.deepEqual(kinds(shapeOf(six, 0, -40), six, { front: -40 }), ['zero'], 'also with a known front: a program begins at Z 0, CUT must not be green');
// the bar start: given, further out than the first point = a flat piece in front of it; nearer = points in front of the bar
assert.deepEqual(shapeOf(six, 0, -40).nodes[0], { d: 57.359, z: -40, i: undefined }); assert.equal(shapeOf(six, 0, -40).start, -40);
assert.equal(faults(shapeOf(six, 0, -30), { points: six, front: -30 })[0].text, 'P5 and P6 are in front of the metal, it begins at Z −30.');
// Z >= 0 as before, with and without a given start 0
const pos = [{ d: 30, z: 5 }, { d: 40, z: 20 }]; assert.deepEqual(shapeOf(pos, 50).nodes, shapeOf(pos, 50, 0).nodes); assert.deepEqual(shapeOf(pos, 50).nodes.map((n) => [n.z, n.d]), [[0, 30], [5, 30], [20, 40]]);
assert.deepEqual(shapeOf(pos, 50, 3).nodes.map((n) => [n.z, n.d]), [[3, 30], [5, 30], [20, 40]]);
const mix = shapeOf([{ d: 30, z: -12 }, { d: 36, z: -3 }, { d: 40, z: 8 }], 0); assert.equal(mix.start, -12); assert.deepEqual(mix.segs.map((q) => q.kind), ['taper', 'taper']);
// ONE list of faults, in order along the part (the owner's 21 points on a bar Ø25.516, the pin Ø6.5 already turned: metal begins at Z 1.478)
const O21 = [[6.5, 21.071], [6.5, 11.607], [0, 1.478], [6.5, 7.107], [30, 2.05], [30, -3.56], [30, -8.06], [30, -15.1], [30, -21.363], [30, -32.5], [24.5, -35.3], [15.64, -39.3], [11.598, -43.998], [11.598, -49.8], [7.96, -52.5], [7.96, -60.2], [15.742, -60.2], [15.742, -64.8], [15.742, -70.3], [15.742, -75.66], [12.41, -81.734]].map(([d, z], i) => ({ name: `P${i + 1}`, d, z }));
{
  const S21 = shapeOf(O21, 25.516), L = faults(S21, { points: O21, front: 1.478 });
  assert.deepEqual(L.map((f) => f.kind), ['ahead', 'dip', 'big', 'dip', 'dip']);      // exactly three dips, one per dip and not one per falling line
  assert.deepEqual(L.map((f) => f.z0), [...L.map((f) => f.z0)].sort((a, b) => a - b), 'in order along the part');
  assert.equal(L[0].text, 'P6 to P21 are in front of the metal, it begins at Z 1.478.'); assert.equal(L[2].text, 'P5 to P10 are Ø30, the bar is Ø25.516.');
  assert.equal(L[1].text, 'Between P17 and P11 the Ø is smaller. A turning tool cannot get in.'); assert.deepEqual(L[1].points, [16, 15, 14, 13, 12, 11, 10]);
  assert.equal(L[4].text, 'After P5 the Ø is smaller and does not come back. A turning tool cannot get in.');
  // DELETE only where it really takes the dip away: P12 to P16 do, nothing does for the last dip (P4 stays Ø6.5 behind Ø30)
  assert.deepEqual(L[1].fixes.find((x) => x.id === 'delete').points, [11, 12, 13, 14, 15]); assert.equal(L[4].fixes.some((x) => x.id === 'delete'), false);
  assert.deepEqual(L.filter((f) => f.kind === 'dip').map((f) => f.fixes.map((x) => x.id)), [['leave', 'delete'], ['leave', 'delete'], ['leave']]);
  assert.deepEqual(L.map((f) => f.fixes.map((x) => x.id)), [['fresh', 'delete'], ['leave', 'delete'], ['cap', 'bar', 'delete'], ['leave', 'delete'], ['leave']]);      // W4: every fault says how to repair it, as data
  assert.equal(L[2].fixes[0].label, 'MAKE THEM Ø25.516'); assert.deepEqual(L[2].fixes[0].points, [4, 5, 6, 7, 8, 9]); assert.equal(L[1].fixes[0].point, 16, 'LEAVE is stored with the lip');
  // without a known front: no ahead; the same list again without the points that were deleted
  assert.deepEqual(kinds(S21, O21).filter((k) => k === 'ahead'), []); assert.ok(kinds(S21, O21, { front: null }).includes('big'));
  // a chuck limit that is set: the shape ends behind it; not set (null) = nothing is claimed
  const R = [{ d: 20, z: 5 }, { d: 20, z: 40 }]; assert.deepEqual(kinds(shapeOf(R, 25), R, { chuck: 35 }), ['chuck']); assert.equal(faults(shapeOf(R, 25), { points: R, chuck: 35 })[0].text, 'It ends 5 mm behind the chuck limit.'); assert.deepEqual(kinds(shapeOf(R, 25), R, { chuck: null }), []);
}
// ---------------------------------------------------------------- W4: LEAVE IT FOR GROOVE. The mark sits on the lip, the program goes over the dip at the Ø of the lip
{
  const mk = (A) => A.map(([d, z], i) => ({ name: `P${i + 1}`, d, z })), mark = (A, ...is) => A.map((p, i) => (is.includes(i) ? { ...p, leave: true } : p)), cfg = { materials: [], tools: [] };
  const go = (A, bar = 40) => { const S = shapeOf(A, bar); return { S, F: faults(S, { points: A }), L: leftOf(S, A), prog: programOf(A, bar) }; };
  // the tool path, sampled along every move: inside the dip (z0, z1) the Ø never goes below D
  const low = (A, z0, z1, D, bar = 40) => { const r = generate(programOf(A, bar), cfg); assert.deepEqual(r.errors, []); let n = 0, min = Infinity; r.moves.forEach((m, i) => { const p = r.moves[i - 1]; if (!p || m.tk !== 'turn') return; for (let k = 0; k <= 40; k++) { const z = p.z + (m.z - p.z) * k / 40, d = p.d + (m.d - p.d) * k / 40; if (z > z0 + 1e-6 && z < z1 - 1e-6) { n++; min = Math.min(min, d); } } }); assert.ok(n > 20, 'the path goes over the dip'); return min >= D - 1e-6; };
  const back = mk([[30, 0], [30, 10], [20, 10], [20, 20], [36, 30], [36, 40]]);      // the dip comes back on a slope: Ø30 again at Z 26.25
  assert.deepEqual(kinds(shapeOf(back, 40), back), ['dip']); assert.equal(generate(programOf(back, 40), cfg).errors.length, 1, 'not left: the old error of the undercut');
  let q = mark(back, 1), r = go(q); assert.deepEqual(r.F, []); assert.deepEqual(r.L.map((x) => [x.lip, x.z0, x.z1, x.d, x.bottom, x.text]), [[1, 10, 26.25, 30, 20, 'Left for GROOVE: P2 to P5']]);
  assert.deepEqual(r.prog.ops[0].points, [{ d: 30, z: 0 }, { d: 30, z: 10 }, { d: 30, z: 26.25 }, { d: 36, z: 30 }, { d: 36, z: 40 }, { d: 40, z: 40 }]); assert.ok(low(q, 10, 26.25, 30), 'the program never goes below the lip Ø in the dip');
  assert.ok(r.S.nodes.some((n) => n.d === 20), 'the plan keeps the dip'); assert.equal(r.S.outline.some((p) => p.r === 10), true);
  // a dip that never comes back: to the end of the shape
  const never = mk([[30, 0], [30, 10], [20, 10], [20, 30]]); q = mark(never, 1); r = go(q); assert.deepEqual(r.F, []); assert.deepEqual(r.prog.ops[0].points, [{ d: 30, z: 0 }, { d: 30, z: 10 }, { d: 30, z: 30 }, { d: 40, z: 30 }]); assert.equal(r.L[0].text, 'Left for GROOVE: after P2'); assert.ok(low(q, 10, 30, 30));
  // two dips: left one by one; the other one stays a fault
  const two = mk([[30, 0], [30, 10], [20, 10], [20, 20], [30, 20], [30, 30], [24, 30], [24, 40], [30, 40], [30, 50]]); assert.deepEqual(kinds(shapeOf(two, 40), two), ['dip', 'dip']);
  q = mark(two, 1); r = go(q); assert.deepEqual(r.F.map((f) => f.kind), ['dip']); assert.equal(r.F[0].points[0], 5, 'the second one is asked about'); q = mark(two, 1, 5); r = go(q); assert.deepEqual(r.F, []); assert.equal(r.L.length, 2); assert.ok(low(q, 10, 20, 30) && low(q, 30, 40, 30));
  // one dip inside another: only the outer lip is asked; a mark on the inner lip is no mark (stale)
  const inner = mk([[30, 0], [30, 10], [20, 10], [20, 15], [25, 15], [25, 20], [30, 20], [30, 40]]); assert.deepEqual(kinds(shapeOf(inner, 40), inner), ['dip']);
  assert.deepEqual(cleanMarks(shapeOf(mark(inner, 4), 40), mark(inner, 4)).map((p) => !!p.leave), inner.map(() => false), 'the mark of an inner lip goes away'); q = mark(inner, 1); r = go(q); assert.deepEqual(r.F, []); assert.deepEqual(r.L.map((x) => [x.z0, x.z1]), [[10, 20]]); assert.ok(low(q, 10, 20, 30));
  // when the lip no longer begins a dip the mark goes away: the shape changes so that P2 is no lip, and a dip that comes later is asked again
  const flat = q.map((p, i) => (i === 2 || i === 3 ? { ...p, d: 30 } : p)), ch = cleanMarks(shapeOf(flat, 40), flat); assert.equal(ch[1].leave, undefined); assert.equal(ch.some((p) => p.leave), false);
  assert.equal(cleanMarks(shapeOf(q, 40), q), q, 'nothing stale: the same list');
  // the blade goes to the line, never into a wall: a vertical wall, two slopes, a V, a dip narrower than the blade
  assert.deepEqual(bladePlace(shapeOf(back, 40), 10, 26.25, 2), { z: 10, d: 20 });
  const V = mk([[30, 0], [30, 10], [20, 20], [20, 26], [30, 36], [30, 40]]); assert.deepEqual(bladePlace(shapeOf(V, 40), 10, 36, 2), { z: 20, d: 20 }); assert.equal(bladePlace(shapeOf(V, 40), 10, 36, 8).d, 21);
  assert.deepEqual(bladePlace(shapeOf(mk([[30, 0], [30, 10], [20, 20], [30, 30], [30, 40]]), 40), 10, 30, 2), { z: 19, d: 21 }); assert.equal(bladePlace(shapeOf(back, 40), 10, 11, 2), null);
  // a chamfer and a join of the lip stay
  const cham = mark(back.map((p, i) => (i === 0 ? { ...p, c: 1 } : p)), 1); assert.equal(programOf(cham, 40).ops[0].points[0].c, 1);
}
console.log('shape OK');
