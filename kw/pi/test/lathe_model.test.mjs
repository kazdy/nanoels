// node kw/pi/test/lathe_model.test.mjs : what the Lathe screen asks for (jobStep), the bar it draws while a size is missing, Shift on the joystick
import assert from 'node:assert/strict';
import { jobStep, stepWords } from '../static/views/lathe/model.js';
import { cycleScene } from '../static/views/lathe/scene.js';
import { H5Sim } from '../static/h5sim.js';
import { toolShape } from '../static/tooldraw.js';

// a status with the sizes in the ELS fields: zr = z.stopB, zl = z.stopA, xo = x.stopB, xi = x.stopA (X in radius)
const mk = (mode, aux, { zr = null, zl = null, xo = null, xi = null }, tool = [-30, 2]) => ({ mode, aux, pitch: 0.1, passes: 3, on: false, setup: 0, x: { pos: tool[0], stopA: xi, stopB: xo }, z: { pos: tool[1], stopA: zl, stopB: zr } });
const dims = (s) => Object.fromEntries(s.dims.map((d) => [d.id, d]));

// B2: only the start size that is missing is asked for
import { cycleFields } from '../static/threads.js';
for (const [mode, aux] of [[4, true], [4, false], [5, true]]) {
  const r = cycleFields(mode, 0.1, aux), V = { [r[0]]: 0, [r[1]]: mode === 5 ? -3 : 10, [r[2]]: aux ? -20 : -10, [r[3]]: aux ? -15 : -15 };
  const set = (...ks) => mk(mode, aux, Object.fromEntries(ks.map((k) => [k, V[k]])));
  let s = jobStep(set()); assert.equal(s.k, 'start', `mode ${mode}: both missing -> the corner`); assert.equal(s.n, 1);
  s = jobStep(set(r[0], r[1], r[3])); assert.equal(s.k, r[2], `mode ${mode} aux ${aux}: start Ø only`); assert.equal(s.role, 2); assert.equal(s.n, 1, 'same step number as the corner');
  s = jobStep(set(r[1], r[2], r[3])); assert.equal(s.k, r[0], 'start Z only'); assert.equal(s.role, 0); assert.equal(s.n, 1);
  s = jobStep(set(r[0], r[1], r[2])); assert.ok(s.role === 3 || s.role === 1, 'next the end');
}
let st = mk(3, true, { zr: 0, zl: 10, xi: -15 }); st.ratioSet = true; st.cone = 0.1;
assert.equal(jobStep(st).k, 'xo', 'Taper: start Ø only'); assert.equal(jobStep(st).n, 2);
st = mk(3, true, { xi: -15 }); st.ratioSet = true; assert.equal(jobStep(st).k, 'start', 'Taper: both missing');
assert.match(stepWords(mk(4, false, { zr: 0, zl: 10, xo: -20 }), { k: 'xi', role: 2 }), /wall of the hole/, 'Bore words');
assert.match(stepWords(mk(3, true, { xi: -15 }), { k: 'zr', role: 0 }), /taper starts/);

// B4: the bar follows the tool while start Ø is missing (the owner: end Ø 35, start Z 0, end Z 55, tool Ø60.88 Z 2)
let sc = cycleScene(mk(4, true, { zr: 0, zl: 55, xi: -17.5 }, [-30.44, 2]), {});
assert.ok(Math.abs(sc.bar.d - 60.88) < 1e-9, 'bar is the tool Ø, not the finished Ø: ' + sc.bar.d);
let D = dims(sc); assert.equal(D.xi.r, 17.5, 'end Ø arrow inside the bar'); assert.ok(sc.bar.d / 2 > D.xi.r);
assert.ok(Math.abs(D.xo.r - 30.44) < 1e-9, 'start Ø? arrow at the bar edge: ' + D.xo.r); assert.equal(D.xo.state, 'ask');
sc = cycleScene(mk(4, true, { zr: 0, zl: 55, xi: -17.5 }, [-10, 2]), {}); assert.equal(sc.bar.d, 35, 'tool inside the finished Ø: the finished size is the least bar');
sc = cycleScene(mk(5, true, { zr: 0, zl: -3, xi: -5 }, [-40, 2]), {}); assert.equal(sc.bar.d, 80, 'Face: the same');
sc = cycleScene(mk(6, true, { xi: -10 }, [-25, 2]), {}); assert.equal(sc.bar.d, 50, 'Groove: bar follows the tool');
// Bore: the hole is not drawn at the finished size while the hole Ø is missing
sc = cycleScene(mk(4, false, { zr: 0, zl: 30, xo: -17.5 }, [-6, 2]), {});
assert.equal(sc.bar.bore, 12, 'Bore: the hole follows the tool, not Ø35: ' + sc.bar.bore); assert.ok(sc.bar.d > 35);
sc = cycleScene(mk(3, false, { zr: 0, zl: 30, xo: -17.5 }, [-6, 2]), { }); sc.bar && assert.ok(sc.bar.bore < 35, 'inside Taper: hole not at the finished size');

// ---------------------------------------------------------------- the bar: where it starts and how thick it is (task 1c)
import { geometry, CycleStock, NOBAR } from '../static/views/lathe/scene.js';
import { pointList } from '../static/views/lathe/pointlist.js';
const Bar = (z0, d = 0, given = true, turned = []) => ({ z0, given, d, at: (z) => turned.reduce((m, t) => (z <= t.z + 1e-6 && (!m || t.d < m) ? t.d : m), 0) || d });
// a thread from Z -30.9 to Z -6 on a Ø70 bar that starts at Z -34: the bar is drawn from there, Ø70, with the part to turn off first
const th = mk(7, true, { zr: -30.9, zl: -6, xo: -12, xi: -11.5 }, [-40, -40]); th.pitch = 3;
sc = cycleScene(th, { bar: Bar(-34, 70) }); assert.equal(sc.bar.z0, -34); assert.equal(sc.bar.d, 70); assert.deepEqual(sc.final.map((p) => [p.z, p.r]), [[-34, 12], [-6, 12]], 'the part that must be turned off first');
sc = cycleScene(th, { bar: NOBAR }); assert.equal(sc.bar.z0, 0); assert.equal(sc.bar.d, 24); assert.equal(sc.final, null, 'no thicker bar known: as before');
// a bar that starts at a positive Z (12): nothing is drawn in front of it
sc = cycleScene(mk(4, true, { zr: 15, zl: 40, xo: -30, xi: -20 }, [-35, 14]), { bar: Bar(12, 0, true) }); assert.equal(sc.bar.z0, 12); assert.deepEqual(sc.final.slice(0, 2).map((p) => p.z), [12, 15], 'from the start of the bar, the cut starts inside it');
sc = cycleScene(mk(4, true, { zr: 15, zl: 40, xo: -30, xi: -20 }, [-35, 14]), { bar: Bar(0, 0, false) }); assert.deepEqual(sc.final.slice(0, 2).map((p) => [p.z, p.r]), [[0, 30], [15, 30]], 'start inside the bar: the untouched piece is drawn from the bar start');
sc = cycleScene(mk(4, true, { zr: 15, zl: 40, xo: -30, xi: -20 }, [-35, 14]), { bar: Bar(-5, 0, true) }); assert.deepEqual(sc.final.slice(0, 2).map((p) => [p.z, p.r]), [[-5, 30], [15, 30]]);
for (const [d, k] of Object.entries({ 80: 2, 40: 2 })) { const t = cycleScene(mk(4, true, { zr: 0, zl: 40, xo: -30, xi: -20 }, [-35, 3]), { bar: Bar(0, Number(d)) }); assert.ok(t.bar.d >= 60, `the bar is never thinner than the job (${d}): ${t.bar.d}`); if (d === '80') assert.equal(t.bar.d, 80); }
// the bar before it is known to be thicker at the place of the job: what was turned
const turnedBar = Bar(0, 70, true, [{ z: 20, d: 50 }]); assert.equal(turnedBar.at(10), 50); assert.equal(turnedBar.at(25), 70);
sc = cycleScene(mk(4, true, { zr: 0, zl: 15, xo: -25, xi: -20 }, [-30, 2]), { bar: turnedBar }); assert.equal(sc.bar.d, 50, 'the job lies in the turned part');
// Face: the raw face is the given start of the bar, or the start Z when that is further out and the start is not given
sc = cycleScene(mk(5, true, { zr: -2, zl: 3, xo: -30, xi: 0 }, [-35, -2]), { bar: Bar(0, 0, false) }); assert.equal(sc.bar.z0, -2);
sc = cycleScene(mk(5, true, { zr: -2, zl: 3, xo: -30, xi: 0 }, [-35, -2]), { bar: Bar(-1, 0, true) }); assert.equal(sc.bar.z0, -1);
sc = cycleScene(mk(5, true, { zr: -2, zl: 3, xo: -30, xi: 0 }, [-35, -2]), { bar: Bar(-34, 0, false) }); assert.equal(sc.bar.z0, -34);
// CycleStock cuts right with a bar that starts at a negative and at a positive Z
for (const z0 of [-30.9, 12]) {
  const s1 = mk(4, true, { zr: z0 + 5, zl: z0 + 20, xo: -30, xi: -20 }, [-35, z0 + 4]), g1 = geometry(s1, { kind: 'turn' }, Bar(z0, 0, true)), k = new CycleStock(s1, g1);
  assert.equal(k.rAt(z0 - 1), 0, 'nothing in front of the bar'); assert.equal(k.rAt(z0 + 1), 30); k.cut(z0 + 10, 25); assert.equal(k.rAt(z0 + 10), 25); assert.equal(k.rAt(z0 + 3), 30); assert.equal(k.rAt(z0 - 3), 0);
}
// Groove and Cutoff take the metal under the drawn blade: the blade shows its chuck-side edge, 2 mm towards the tailstock
for (const cutoff of [false, true]) {
  const s2 = { ...mk(6, true, { xo: -30, xi: -20 }, [-35, 10]), cutoff, blade: 2 }, T = { kind: 'groove', width: 2, reach: 14 }, sc2 = cycleScene(s2, { tool: T, bar: NOBAR }), g2 = geometry(s2, T, NOBAR), k2 = new CycleStock(s2, g2); k2.cut(10, 20);
  const cells = []; for (let z = 5; z <= 15; z += 0.1) if (k2.rAt(z) < 30 - 1e-6) cells.push(z); const I = toolShape(sc2.tool.shape).insert, lo = sc2.tool.z - Math.max(...I.map((p) => p[0])), hi = sc2.tool.z - Math.min(...I.map((p) => p[0]));
  assert.ok(Math.abs(Math.min(...cells) - lo) < 0.15 && Math.abs(Math.max(...cells) - hi) < 0.15, `cutoff ${cutoff}: removed ${Math.min(...cells).toFixed(2)}..${Math.max(...cells).toFixed(2)}, drawn ${lo.toFixed(2)}..${hi.toFixed(2)}`);
}

// the point list: start of the bar, what was turned, a new zero
const app = { els: { st: null } }, P = pointList(app); P.set([{ d: 57.359, z: -20 }, { d: 57.359, z: -34.312 }, { d: 30, z: null }], 0);
assert.equal(P.faceZ(), -34.312, 'not given: Z 0 or the first point'); P.change(P.pts, '', 60, -40); assert.equal(P.faceZ(), -40); P.change(P.pts, '', 60, null); assert.equal(P.faceZ(), -34.312);
P.set([{ d: 30, z: 5 }], 0); assert.equal(P.faceZ(), 0);
P.set([{ d: 30, z: -10 }], 60); P.addTurned(20, 50); P.addTurned(10, 40); assert.equal(P.barAt(5), 40); assert.equal(P.barAt(15), 50); assert.equal(P.barAt(30), 60); P.addTurned(10, 40); assert.equal(P.turned.length, 2, 'the same cut twice is one');
P.change(P.pts, '', 61); assert.deepEqual(P.turned, [], 'a new bar Ø: not known any more'); P.addTurned(10, 40); P.change(P.pts, '', 61, 3); assert.deepEqual(P.turned, [], 'a new start: not known any more');
// the owner's case: bar from 0, tool at Z -30, Z = 0 -> the bar starts at Z 30, a point at Z -10 is at Z 20; undo puts it all back
P.change([{ name: 'P1', d: 30, z: -10 }], '', 60, 0); P.addTurned(5, 40); const back = P.shiftZero(30); assert.equal(P.faceZ(), 30); assert.equal(P.face, 30); assert.equal(Number(P.pts[0].z), 20); assert.deepEqual(P.turned, [{ z: 35, d: 40 }]);
back(); assert.equal(P.face, 0); assert.equal(P.faceZ(), 0); assert.equal(Number(P.pts[0].z), -10); assert.deepEqual(P.turned, [{ z: 5, d: 40 }]);
// a start that was not given moves too (and is not given again after the undo)
P.change(P.pts, '', 60, null); const u0 = P.shiftZero(3); assert.equal(P.face, -7); u0(); assert.equal(P.face, null); assert.equal(P.faceZ(), -10);
// twice in a row, undone in the other order
P.change(P.pts, '', 60, 0); const u1 = P.shiftZero(30), u2 = P.shiftZero(-5); assert.equal(P.face, 25); assert.equal(Number(P.pts[0].z), 15); u2(); assert.equal(P.face, 30); u1(); assert.equal(P.face, 0); assert.equal(Number(P.pts[0].z), -10);
// the tool touches the face: the bar starts there, undo puts the old start back
P.change(P.pts, '', 60, 7); const f1 = P.setFace(0); assert.equal(P.face, 0); f1(); assert.equal(P.face, 7);
// START OVER: new bar keeps the Ø and clears the start and what was turned; its undo brings both back
P.change(P.pts, '', 60, 4); P.addTurned(2, 50); const undoNew = P.fresh(true); assert.equal(P.face, null); assert.deepEqual(P.turned, []); assert.equal(P.bar, 60); undoNew(); assert.equal(P.face, 4); assert.equal(P.turned.length, 1);
const keepFace = P.fresh(false); assert.equal(P.face, 4, 'only what was turned goes'); assert.deepEqual(P.turned, []); keepFace(); assert.equal(P.turned.length, 1);
// saved ones are not touched by a zero: they are a file of their own
// Shift: 4x on the joystick line only; limits and guide targets still catch the tool exactly
const sim = new H5Sim({ speed: 1, programs: [] }); sim.setSpindleSwitch(0);
sim.x = -15; sim.z = 5; sim.panel(22, true); sim.step(1000); const d1 = 5 - sim.z; sim.panel(22, false); assert.ok(Math.abs(d1 - 4) < 0.05, '1x: ' + d1);
sim.z = 5; sim.jogMul = 4; sim.panel(22, true); sim.step(1000); const d4 = 5 - sim.z; sim.panel(22, false); sim.step(20); assert.ok(Math.abs(d4 - 16) < 0.2, '4x: ' + d4); assert.equal(sim.jogMul, 1, 'reset on release');
sim.z = 5; sim.guide = { axis: 'z', target: 1.234 }; sim.jogMul = 4; sim.panel(22, true); sim.step(2000); assert.equal(sim.z, 1.234, 'stops on the guide target exactly at 4x'); sim.panel(22, false); sim.guide = null;
sim.mode = 0; sim.z = 5; sim.setStop('zr', 0.5); sim.jogMul = 4; sim.panel(22, true); sim.step(2000); assert.equal(sim.z, 0.5, 'and on a stop'); sim.panel(22, false);
console.log('lathe model OK'); process.exit(0);
