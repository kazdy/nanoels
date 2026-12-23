// The points list as a drawing (views/lathe/shape.js), with the list from the owner's screenshot. node kw/pi/test/shape.test.mjs
import assert from 'node:assert';
import { shapeOf, makeEven, programOf, problem } from '../static/views/lathe/shape.js';
import { generate } from '../static/gen.js';
const P = [{ d: 30, z: 2 }, { d: 3, z: null }, { d: 37.422, z: 28.751 }, { d: 30.02, z: 8.841 }, { d: 30.002, z: 17.966 }, { d: 34, z: 17.966 }, { d: 34, z: 25 }].map((p, i) => ({ name: `P${i + 1}`, ...p }));
let S = shapeOf(P, 40);
assert.deepEqual(S.order, [0, 3, 4, 5, 6, 2]);                       // along the part, not in the order of the list
assert.deepEqual(S.loose, [1]);                                       // Ø3 has no Z: a dashed line, not part of the shape
assert.deepEqual(S.segs.map((s) => s.kind), ['flat', 'taper', 'taper', 'shoulder', 'flat', 'taper']);
assert.deepEqual(S.nodes.map((n) => [n.z, n.d]), [[0, 30], [2, 30], [8.841, 30.02], [17.966, 30.002], [17.966, 34], [25, 34], [28.751, 37.422]]);
assert.equal(S.even.to, 30); assert.deepEqual(S.even.points, [0, 3, 4]);
assert.equal(problem(S).fix, 'even');                                 // 0.018 smaller towards the chuck: asked, never changed silently
const Q = makeEven(P, S.even); assert.equal(P[3].d, 30.02); S = shapeOf(Q, 40); assert.equal(S.even, null); assert.equal(problem(S), null);
assert.deepEqual(S.segs.map((s) => s.kind), ['flat', 'flat', 'flat', 'shoulder', 'flat', 'taper']);
assert.deepEqual(shapeOf(Q.map((p, i) => (i === 6 ? { ...p, join: 'step' } : p)), 40).nodes.slice(-3).map((n) => [n.z, n.d]), [[25, 34], [28.751, 34], [28.751, 37.422]]);      // one tap: a step
// points are joined by straight lines: a right angle only where two points have the same Z, a cylinder only where they have the same Ø
const N = [{ d: 30, z: 2 }, { d: 36.708, z: 7.602 }, { d: 36.708, z: 14.638 }, { d: 19.271, z: 14.638 }, { d: 34, z: 20.955 }], T = shapeOf(N, 40);
assert.deepEqual(T.segs.map((s) => s.kind), ['flat', 'taper', 'flat', 'shoulder', 'taper']);
assert.deepEqual(T.nodes.map((n) => [n.z, n.d]), [[0, 30], [2, 30], [7.602, 36.708], [14.638, 36.708], [14.638, 19.271], [20.955, 34]]);
assert.equal(problem(T).fix, 'part'); assert.deepEqual(programOf(N, 40).ops[0].points.at(-1), { d: 40, z: 20.955 });      // behind the last point: a shoulder up to the bar
// the same list in any order gives the same line
for (const o of [[6, 5, 4, 3, 2, 1, 0], [2, 0, 5, 6, 1, 4, 3]]) assert.deepEqual(shapeOf(o.map((i) => Q[i]), 40).nodes.map((n) => [n.z, n.d]), S.nodes.map((n) => [n.z, n.d]));
// two Ø at one Z: the nearer one first, also when the bigger one was added first
assert.deepEqual(shapeOf([{ d: 20, z: 10 }, { d: 34, z: 20.03 }, { d: 20, z: 20 }]).nodes.map((n) => n.d), [20, 20, 20, 34]);
assert.equal(problem(shapeOf([{ d: 30, z: 10 }, { d: 20, z: 20 }], 40)).fix, 'part');
assert.match(problem(shapeOf([{ d: 50, z: 10 }], 40)).text, /bar only/);
const r = generate(programOf(Q, 40, { tool: 'T1' }), { materials: [], tools: [] }); assert.deepEqual(r.errors, []); assert.ok(r.moves.length > 10);
const c = generate(programOf([{ d: 16, z: 22, join: 'here', c: 1 }, { d: 24, z: 48, c: 0.5 }], 30), {}); assert.deepEqual(c.errors, []);
// Z can be negative: nothing is squeezed to Z 0. The owner's six points, all Ø57.359 at Z -20 .. -34.312
const six = [-20, -24, -28, -30, -32, -34.312].map((z, i) => ({ name: `P${i + 1}`, d: 57.359, z })), N6 = shapeOf(six, 0);
assert.equal(N6.start, -34.312); assert.equal(N6.end, -20); assert.deepEqual(N6.nodes.map((n) => [n.z, n.d]), [[-34.312, 57.359], [-32, 57.359], [-30, 57.359], [-28, 57.359], [-24, 57.359], [-20, 57.359]]);
assert.deepEqual(N6.outline[0], { z: -34.312, r: 57.359 / 2 }); assert.match(problem(N6).text, /^The shape starts at Z −34\.312\. Touch its front with the tool, press Z = 0 and add the points from there$/);
// the bar start: given, further out than the first point = a flat piece in front of it; nearer = points in front of the bar
assert.deepEqual(shapeOf(six, 0, -40).nodes[0], { d: 57.359, z: -40, i: undefined }); assert.equal(shapeOf(six, 0, -40).start, -40);
const F = shapeOf(six, 0, -30); assert.deepEqual(F.ahead.map((q) => q.name), ['P6', 'P5']); assert.equal(problem(F).text, 'P6 is in front of the bar, it starts at Z −30');
// Z >= 0 as before, with and without a given start 0
const pos = [{ d: 30, z: 5 }, { d: 40, z: 20 }]; assert.deepEqual(shapeOf(pos, 50).nodes, shapeOf(pos, 50, 0).nodes); assert.deepEqual(shapeOf(pos, 50).nodes.map((n) => [n.z, n.d]), [[0, 30], [5, 30], [20, 40]]);
assert.deepEqual(shapeOf(pos, 50, 3).nodes.map((n) => [n.z, n.d]), [[3, 30], [5, 30], [20, 40]]);
const mix = shapeOf([{ d: 30, z: -12 }, { d: 36, z: -3 }, { d: 40, z: 8 }], 0); assert.equal(mix.start, -12); assert.deepEqual(mix.segs.map((q) => q.kind), ['taper', 'taper']);
console.log('shape OK');
