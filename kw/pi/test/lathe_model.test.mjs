// node kw/pi/test/lathe_model.test.mjs : what the Lathe screen asks for (jobStep), the bar it draws while a size is missing, Shift on the joystick
import assert from 'node:assert/strict';
import { jobStep, stepWords } from '../static/views/lathe/model.js';
import { cycleScene } from '../static/views/lathe/scene.js';
import { H5Sim } from '../static/h5sim.js';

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

// Shift: 4x on the joystick line only; limits and guide targets still catch the tool exactly
const sim = new H5Sim({ speed: 1, programs: [] }); sim.setSpindleSwitch(0);
sim.x = -15; sim.z = 5; sim.panel(22, true); sim.step(1000); const d1 = 5 - sim.z; sim.panel(22, false); assert.ok(Math.abs(d1 - 4) < 0.05, '1x: ' + d1);
sim.z = 5; sim.jogMul = 4; sim.panel(22, true); sim.step(1000); const d4 = 5 - sim.z; sim.panel(22, false); sim.step(20); assert.ok(Math.abs(d4 - 16) < 0.2, '4x: ' + d4); assert.equal(sim.jogMul, 1, 'reset on release');
sim.z = 5; sim.guide = { axis: 'z', target: 1.234 }; sim.jogMul = 4; sim.panel(22, true); sim.step(2000); assert.equal(sim.z, 1.234, 'stops on the guide target exactly at 4x'); sim.panel(22, false); sim.guide = null;
sim.mode = 0; sim.z = 5; sim.setStop('zr', 0.5); sim.jogMul = 4; sim.panel(22, true); sim.step(2000); assert.equal(sim.z, 0.5, 'and on a stop'); sim.panel(22, false);
console.log('lathe model OK'); process.exit(0);
