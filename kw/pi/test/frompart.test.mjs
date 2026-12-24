// node kw/pi/test/frompart.test.mjs : depth per pass and number of passes (depth.js), what a cycle takes from the part, nothing to cut (frompart.js)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { passesFor, depthOfPasses, depthFor, deepestPass, LEVELS } from '../static/views/lathe/depth.js';
import { fromPart, nothingToCut, airAbove, groovePlace } from '../static/views/lathe/frompart.js';
import { PartModel } from '../static/part-model.js';
import { passDepths } from '../static/threads.js';
const J = (f) => JSON.parse(readFileSync(new URL(`../static/data/${f}.json`, import.meta.url))), machine = J('machine-default'), M = Object.fromEntries(J('materials').materials.map((m) => [m.id, m]));

// the owner: Ø25 to Ø22 by 0.2 = 14 passes and the last one Ø 0.2. In the ELS: per side, 15 passes, finish 0.1
assert.equal(passesFor(3, 0.2, 0.2), 15); { const D = passDepths(4, 15, 1.5, 0.1), step = D.map((d, i) => d - (D[i - 1] || 0)); assert.ok(step.every((s) => Math.abs(s - 0.1) < 2e-3), step.join()); }
// "0.2 -> 7 passes + finish"; the depth stays when the size changes; equal passes, never a thin one before the last
assert.equal(passesFor(1.6, 0.2, 0.2), 8); assert.equal(passesFor(3.23, 0.5, 0.2), 8); for (const [t, d, f] of [[3.23, 0.5, 0.2], [11, 1, 0.2], [0.35, 0.2, 0.2], [2.01, 1, 0]]) { const n = passesFor(t, d, f), D = passDepths(4, n, t / 2, f / 2), s = D.map((q, i) => 2 * (q - (D[i - 1] || 0))), body = f && t > 2 * f ? s.slice(0, -1) : s; assert.ok(Math.max(...body) <= d + 1e-3, `${t} by ${d}: ${s}`); assert.ok(Math.max(...body) - Math.min(...body) < 1e-3, `equal: ${s}`); }
assert.equal(passesFor(0, 0.2, 0.2), 1); assert.equal(passesFor(0.1, 0.2, 0.2), 1); assert.equal(passesFor(5, 1, 0), 5);
for (const [t, n, f] of [[3, 15, 0.2], [3, 3, 0.2], [11, 6, 0.2], [2.7, 7, 0]]) assert.equal(passesFor(t, depthOfPasses(t, n, f), f), n, 'set on the small screen');

// the value at the start: careful, three levels, less for a long or thin part, for a boring bar and for HSS
const D = (o) => depthFor({ mat: M.c45, machine, d: 25, ...o }).doc; assert.equal(D(), 0.6); assert.ok(D({ level: 'LIGHT' }) < 0.6 && D({ level: 'HEAVY' }) > 0.6); assert.ok(D({ kind: 'bore' }) <= 0.5); assert.ok(D({ kind: 'face' }) <= 0.3); assert.ok(D({ mat: M.pa4 }) > 1); assert.equal(D({ mat: null }), 0.6, 'no material: as steel');
for (const m of Object.values(M)) for (const d of [8, 12, 25, 60, 120]) { const [a, b, c] = LEVELS.map((level) => depthFor({ mat: m, machine, d, level }).doc); assert.ok(a < b && b < c, `${m.id} Ø${d}: ${a} ${b} ${c}`); }
{ const L = depthFor({ mat: M.c45, machine, d: 15, thin: 12, stick: 80 }); assert.ok(L.doc < 0.5); assert.match(L.why, /sticks out 7 times/); assert.ok(depthFor({ mat: M.c45, machine, d: 15, thin: 12, stick: 80, centre: true }).doc > L.doc); } assert.match(depthFor({ mat: M.c45, machine, d: 6, thin: 4, stick: 8 }).why, /thin/);
for (const m of Object.values(M)) for (const level of LEVELS) for (const kind of ['turn', 'bore', 'face', 'taper', 'groove']) for (const d of [4, 12, 60, 200]) { const q = depthFor({ mat: m, machine, level, kind, d }); assert.ok(q.doc > 0 && q.doc <= deepestPass(m, kind), `${m.id} ${kind} ${q.doc}`); assert.ok(q.feed >= 0.02 && q.feed < 0.6, `${m.id} feed ${q.feed}`); }
assert.equal(deepestPass(M.c45), 4); assert.equal(deepestPass(M.pa4), 6); assert.equal(deepestPass(null), 4);

// what a job starts from. status with the sizes in the ELS fields
const mk = (mode, { zr = null, zl = null, xo = null, xi = null } = {}, o = {}, tool = [-30, 2]) => ({ mode, aux: true, pitch: 0.1, passes: 3, on: false, x: { pos: tool[0], stopA: xi, stopB: xo }, z: { pos: tool[1], stopA: zl, stopB: zr }, ...o });
const cut = (p, o) => { const g = { mode: 4, out: true, face: p.faceZ(), z0: -2, z1: 30, w: 2, left: true, taper: 0, zs: -2, ze: 30, ...o }; g.D = Math.abs(g.xs - g.xe); p.begin(g); p.missed(1, () => 0); p.end(); };
let p = new PartModel(); assert.deepEqual(fromPart(p, mk(4)), {}, 'nothing known, nothing claimed'); p.setBar({ d: 30 });
assert.deepEqual(fromPart(p, mk(4)), { xo: -15, zr: -2 }); cut(p, { xs: 15, xe: 12.5 });
assert.equal(fromPart(p, mk(4)).xo, -15, 'end not known: the thickest place'); assert.equal(fromPart(p, mk(4, { zl: 20 })).xo, -12.5, 'only over the turned piece'); assert.equal(fromPart(p, mk(4, { zl: 35 })).xo, -15);
// Image 65: the taper starts at the bar, Ø25, not at Ø58.39
{ const q = new PartModel().setBar({ d: 25 }), t = mk(3, { zr: 0, xo: -29.195, xi: -10 }, { cone: 0.1 }); assert.deepEqual(fromPart(q, t), { xo: -12.5, zr: 0 }); }
// groove: the Ø under the blade, or the Ø in front of the shoulder while the blade is not there yet
assert.equal(fromPart(p, mk(6)).xo, -12.5); assert.equal(fromPart(p, mk(6, {}, {}, [-20, 40])).xo, -15); assert.equal(groovePlace(p, mk(6)).z, 30); cut(p, { mode: 6, xs: 12.5, xe: 10, zs: 30, ze: 30 }); assert.equal(groovePlace(p, mk(6)), null, 'it is there already');
// thread M24: 6 mm in front of the face, ends in the groove (28 to 30). Left hand: the same places
assert.deepEqual(fromPart(p, mk(7, { xo: -12, xi: -10.16 }, { pitch: 3 })), { zr: -6, zl: 29 }); assert.deepEqual(fromPart(p, mk(7, { xo: -12, xi: -10.16 }, { pitch: -3 })), { zr: -6, zl: 29 }); assert.deepEqual(fromPart(p, mk(7, {}, { pitch: 0.1 })), {}, 'no thread chosen yet');
// cutoff: the Ø at the length; bore: the hole that is known
assert.equal(fromPart(p, mk(6, {}, { cutoff: true, len: 50, blade: 2 })).xo, -15); assert.equal(fromPart(p, mk(6, {}, { cutoff: true, len: 20, blade: 2 })).xo, -12.5);
assert.deepEqual(fromPart(p, mk(4, {}, { aux: false })), {}, 'no hole known'); p.setBar({ bore: 8 }); assert.deepEqual(fromPart(p, mk(4, {}, { aux: false })), { xi: -4, zr: -2 }); assert.deepEqual(fromPart(p, mk(5)), { xo: -12.5 }, 'face not given: no start'); p.setBar({ face: -1 }); assert.equal(fromPart(p, mk(5), { given: true }).zr, -1);

// nothing to take off: not ready, one sentence
p = new PartModel().setBar({ d: 25 }); const turn = (d0, d1, ze = 20) => mk(4, { zr: -2, zl: ze, xo: -d0 / 2, xi: -d1 / 2 });
assert.equal(nothingToCut(p, turn(25, 22)), ''); assert.match(nothingToCut(p, turn(30, 25)), /It is Ø25 there already/); assert.match(nothingToCut(p, turn(40, 30)), /only Ø25 there, thinner than Ø30/); assert.equal(nothingToCut(new PartModel(), turn(40, 30)), '', 'not known: nothing said');
{ const g = (z, q = p) => nothingToCut(q, { ...mk(6, { xo: -12.5, xi: -10 }), z: { pos: z } }); assert.match(g(-3), /in front of the face/); assert.equal(g(8), ''); assert.equal(g(-3, new PartModel()), '', 'no bar known'); }
cut(p, { xs: 12.5, xe: 11, ze: 20, z1: 20 }); assert.match(nothingToCut(p, turn(25, 22)), /already/); assert.equal(nothingToCut(p, turn(25, 22, 30)), '', 'further to the chuck there is metal'); assert.match(airAbove(p, turn(30, 20)), /The bar is Ø22: from Ø30/); assert.equal(airAbove(p, turn(22, 20)), '');
assert.match(nothingToCut(p, mk(3, { zr: 0, zl: 10, xo: -20, xi: -15 }, { cone: 0.1 })), /thinner than this taper/); assert.equal(nothingToCut(p, mk(3, { zr: 0, zl: 40, xo: -12.5, xi: -9 }, { cone: 0.1 })), ''); assert.match(nothingToCut(p, mk(7, { zr: -4, zl: 15, xo: -15, xi: -13 }, { pitch: 3 })), /too thin/); assert.match(nothingToCut(p, mk(6, { xo: -15, xi: -11 }, {}, [-20, 10])), /already/);
console.log('from part OK');
