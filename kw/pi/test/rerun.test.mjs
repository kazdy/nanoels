// node kw/pi/test/rerun.test.mjs : run an operation again with a correction (static/rerun.js)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { generate, DEFAULT_MACHINE } from '../static/gen.js';
import { TEMPLATES, fromTemplate } from '../static/templates.js';
import { readProgram, parseGcode } from '../static/stock.js';
import { dryRun, defaultSetup } from '../static/dryrun.js';
import { convertCam } from '../static/cam.js';
import { operations, buildRerun, applyTo, withWear, correctionFor, sayCorr, stateBefore } from '../static/rerun.js';

const rd = (f) => JSON.parse(readFileSync(new URL('../static/data/' + f, import.meta.url)));
const machine = { ...DEFAULT_MACHINE, ...rd('machine-default.json') }, tools = rd('tools-default.json').tools, materials = rd('materials.json').materials, ctx = { machine, tools, materials };
const near = (a, b, msg, e = 0.002) => assert.ok(Math.abs(a - b) <= e, `${msg}: ${a} instead of ${b}`);

// a step shaft with a taper, a bore, an undercut and a thread; T1 turns, T9 bores
const part = { name: 'seat', title: 'Seat', material: 'c45', stock: { d: 40, len: 60 }, ops: [
  { op: 'face', tool: 'T1', p: { depth: 1 } },
  { op: 'centredrill', tool: 'T20', p: {} }, { op: 'drill', tool: 'T24', p: { z: 34 } },
  { op: 'contour', tool: 'T1', p: {}, points: [{ d: 25, z: 0, c: 1 }, { d: 25, z: 20 }, { d: 30, z: 20 }, { d: 36, z: 35 }, { d: 40, z: 35 }] },
  { op: 'bore', tool: 'T9', p: {}, points: [{ d: 20, z: 0 }, { d: 20, z: 12 }, { d: 16, z: 12 }, { d: 16, z: 30 }] },
  { op: 'groove', tool: 'T3', p: { d: 25, dg: 21, z: 20, w: 3 } },
] };
const g = generate(part, ctx); assert.deepEqual(g.errors, []);
const src = { text: g.gcode, program: part, name: 'seat' }, O = operations(src, ctx);

// 1. operations and sizes
assert.deepEqual(O.map((o) => o.kind), ['face', 'tail', 'tail', 'turn', 'bore', 'groove']);
assert.deepEqual(O.map((o) => o.id), [0, 1, 2, 3, 4, 5]);
assert.deepEqual(O[3].sizes.filter((s) => s.type === 'dia').map((s) => s.value), [25, 30, 36]);
assert.deepEqual(O[3].sizes.filter((s) => s.type === 'len').map((s) => s.value), [20, 35]);
assert.deepEqual(O[4].sizes.map((s) => [s.type, s.value, s.inside]), [['dia', 20, true], ['len', 12, true], ['dia', 16, true]]);
assert.deepEqual(O[5].sizes.map((s) => s.value), [21, 20]);
assert.ok(O[3].hasFinish && O[4].hasFinish && O[5].hasFinish && !O[1].hasFinish);
{ const t = operations(g.gcode, ctx)[3].sizes; assert.deepEqual(t.filter((s) => s.type === 'dia').map((s) => s.value), [25], 'without the wizard program the straight Ø comes from the path'); assert.ok(t.some((s) => s.type === 'len' && s.value === 20)); }
assert.deepEqual(correctionFor(O[3].sizes[0], 25.012), { dia: -0.012 });
assert.equal(sayCorr('turn', { dia: -0.012 }), 'Ø 0.012 smaller'); assert.equal(sayCorr('bore', { dia: 0.02 }, true), 'hole Ø 0.02 bigger');

// what the rerun changes on the finished surface: run it with Check on the material that is there
const setup = { ...defaultSetup(part.stock, { needZ: 35, allowance: 1 }), stickOut: 61, stockLen: 100 };
function play(r, done) {
  const start = r.before(done), run = dryRun(r.text, setup, { machine, tools, model: start.clone() });
  assert.deepEqual(run.events.filter((e) => e.level === 'crash').map((e) => `${e.text} line ${e.line}`), [], r.note); return { start, end: run.model, run };
}
const lines = (r) => r.text.trim().split('\n').filter((l) => l[0] !== '(');

// 2. one more cut of the turned seat: 0.012 smaller, one pass, no tool pause, nothing else touched
let r = buildRerun(src, { ...ctx, op: 3, scope: 'finish', corr: { dia: -0.012 }, mounted: 'T1' });
assert.equal(r.error, null); assert.equal(r.name, 'seat_op4'); assert.match(r.note, /last pass of Turn, Ø 0.012 smaller/);
assert.ok(!/^M0/m.test(r.text)); assert.deepEqual(lines(r).slice(-2), ['M5', 'M2']);
const starts = (r, x, ins = false) => { const L = lines(r).filter((l) => !/^G(9[45]|21)/.test(l) || /M3$/.test(l)).filter((l) => l !== 'M5'), i = L.findIndex((l) => /^G29/.test(l)); assert.ok(i >= 0, 'away first'); assert.match(L[i], ins ? /^G29\.1 P-0\.5 Q1$/ : /^G29\.1 P1 Q1$/); assert.match(L[i + 1], ins ? /^G0 Z-2$/ : new RegExp(`^G0 X-${x} Z-`)); assert.match(L[i + 2], /^G97 S\d+ M3$/, 'the spindle starts away from the material'); };
starts(r, 21);
{ const { start, end } = play(r, 5); near(2 * end.rAt(10), 24.988, 'the seat'); near(2 * (start.rAt(27.5) - end.rAt(27.5)), 0.012, 'the taper'); near(2 * end.rAt(50), 40, 'the bar'); near(end.riAt(5), start.riAt(5), 'the bore'); near(end.rAt(18.5), start.rAt(18.5), 'the groove'); }
// 3. the bore gets bigger with + and the tool leaves the hole along Z
r = buildRerun(src, { ...ctx, op: 4, scope: 'finish', corr: { dia: 0.02 }, mounted: 'T9' });
{ const { start, end } = play(r, 5); near(2 * end.riAt(6), 20.02, 'bore'); near(2 * end.riAt(20), 16.02, 'bore, second step'); for (const z of [3, 10, 27, 45]) near(end.rAt(z), start.rAt(z), 'outside untouched'); const L = lines(r).filter((l) => /^G0/.test(l)); assert.match(L[0], /^G0 Z-2$/); assert.match(L[1], /^G0 X-/); assert.equal(L.at(-2), 'G0 Z-60'); }
// 4. groove: every plunge once, straight to the bottom; and 0.05 closer to the chuck
r = buildRerun(src, { ...ctx, op: 5, scope: 'finish', corr: { dia: -0.05 }, mounted: 'T3' }); assert.equal(lines(r).filter((l) => /^G1/.test(l)).length, 3 > 2 ? new Set(lines(r).filter((l) => /^G1/.test(l)).map((l) => l.match(/Z\S+/)[0])).size : 0);
{ const { end } = play(r); near(2 * end.rAt(18.5), 20.95, 'groove bottom'); near(2 * end.rAt(10), 25, 'beside the groove'); }
r = buildRerun(src, { ...ctx, op: 5, scope: 'only', corr: { len: 0.1 }, mounted: 'T3' }); { const { end } = play(r); near(2 * end.rAt(20.05), 21, 'groove wall'); near(2 * end.rAt(16.9), 25, 'other side stays'); }
// 5. face: 0.1 more off; Ø refused
r = buildRerun(src, { ...ctx, op: 0, scope: 'finish', corr: { len: 0.1 }, mounted: 'T1' }); { const { end } = play(r); assert.equal(end.rAt(0.05), 0); assert.ok(end.rAt(0.2) > 0); }
assert.match(buildRerun(src, { ...ctx, op: 0, corr: { dia: -0.1 } }).error, /no Ø/);
// 6. another tool is mounted: its own pause, with the face at 0 now; unknown tool: also asked
r = buildRerun(src, { ...ctx, op: 3, scope: 'only', mounted: 'T3' }); assert.match(r.text, /\(@pause tool id=T1[^)]*\)\nM0 \(Mount T1: [^)]*touch the face, then START\)/i); assert.ok(!/raw face| z=/.test(r.text)); assert.equal((r.text.match(/^M0/gm) || []).length, 1); play(r);
// 7. go on after a STOP: this operation and everything after it, the correction only in the first
r = buildRerun(src, { ...ctx, op: 3, scope: 'from', corr: { dia: -0.02 }, mounted: 'T1' }); assert.equal(r.name, 'seat_from4');
{ const { end } = play(r); const full = readProgram(g.gcode, ctx).model(); near(2 * end.rAt(10), 24.98, 'seat'); for (const z of [5, 20, 28]) near(end.riAt(z), full.riAt(z), 'bore as in the program'); near(end.rAt(18.5), full.rAt(18.5), 'groove as in the program'); assert.equal((r.text.match(/^M0/gm) || []).length, 2); }
// drilling again: the same pauses
r = buildRerun(src, { ...ctx, op: 2, scope: 'only', mounted: 'T1' }); assert.equal((r.text.match(/^M0/gm) || []).length, 2); play(r);
// 8. limits of a correction
assert.match(buildRerun(src, { ...ctx, op: 3, corr: { dia: -0.6 } }).error, /At most 0.5/); assert.equal(buildRerun(src, { ...ctx, op: 3, corr: { dia: -0.3 } }).ask, 'big'); assert.match(buildRerun(src, { ...ctx, op: 3, corr: { dia: 0.1 } }).warnings.join(), /cannot get bigger/);
assert.ok(buildRerun({ ...src, name: 'a-very-long-name-of-a-program-here-1' }, { ...ctx, op: 5 }).name.length <= 31);

// 9. thread: only in depth, only when the phase is known
const bolt = fromTemplate(TEMPLATES.find((t) => t.id === 'shaft-thread')), bg = generate(bolt, ctx), bo = operations({ text: bg.gcode, program: bolt }, ctx), th = bo.find((o) => o.kind === 'thread');
assert.equal(buildRerun(bg.gcode, { ...ctx, op: th.id, scope: 'finish', corr: { dia: -0.05 }, mounted: th.tool }).ask, 'phase');
assert.match(buildRerun(bg.gcode, { ...ctx, op: th.id, corr: { len: 0.05 }, phase: true }).error, /only in depth/);
r = buildRerun(bg.gcode, { ...ctx, op: th.id, scope: 'finish', corr: { dia: -0.05 }, mounted: th.tool, phase: true });
{ const a = parseGcode(bg.gcode).filter((m) => m.k === 'G32').pop(), all = parseGcode(r.text), b = all.filter((m) => m.k === 'G32'); assert.equal(b.length, 1); near(b[0].x - a.x, 0.025, 'deeper', 1e-6); assert.equal(b[0].z, a.z); assert.equal(b[0].f, a.f); const z0 = (M) => { const i = M.findIndex((m) => m.k === 'G32'); return M[i - 1].z; }; assert.equal(z0(all), z0(parseGcode(bg.gcode)), 'starts at the same Z'); }

// 10. a CAM program with G96 and a finishing pass
const cam = convertCam(`%\nO1001 (SHAFT)\nG21 G18 G99\nG50 S1500\n(FACE1)\nT0101 (CNMG)\nG96 S180 M3\nG0 X34. Z1.\nG1 Z0. F0.15\nX-1.\nG0 Z2.\n(PROFILE1)\nG0 X28. Z2.\nG1 Z-20. F0.2\nX31.\nG0 Z2.\nX26.\nG1 Z-20.\nX31.\nG0 Z2.\n(PROFILE2)\nG96 S220\nG0 X25. Z2.\nG1 Z-20. F0.08\nX31.\nG0 Z2.\nT0303 (GROOVE 2MM)\nG97 S500 M3\nG0 X30. Z-15.\nG1 X20. F0.05\nG0 X32.\nM30\n%`, { tools }).gcode;
const co = operations(cam, ctx); assert.deepEqual(co.map((o) => o.name), ['Face1', 'Profile1', 'Profile2', 'Groove 2mm']); assert.deepEqual(co.map((o) => o.kind), ['turn', 'turn', 'turn', 'groove']);
assert.deepEqual(co[2].sizes.map((s) => s.value), [25, 20]);
r = buildRerun({ text: cam, name: 'shaft' }, { ...ctx, op: 2, corr: { dia: -0.03 }, mounted: 'T1' }); assert.match(r.text, /G50 S1500\nG96 S220 M3/); assert.match(r.text, /G1 X-12.485 Z20 F0.08/); assert.ok(!/^M0/m.test(r.text));
{ const run = readProgram(r.text, { tools, before: stateBefore(cam, 2, { tools }) }).model(); near(2 * run.rAt(10), 24.97, 'CAM seat'); }
r = buildRerun({ text: cam, name: 'shaft' }, { ...ctx, op: 3, mounted: 'T1' }); assert.match(r.text, /M0 \(Mount T3: groove 2mm/i); assert.match(r.text, /G97 S500 M3/);

// 11. tool wear and saved corrections when a program is sent: applied once, changed by the difference, taken back
const worn = tools.map((t) => (t.id === 'T1' ? { ...t, wearX: -0.02, wearZ: 0.01 } : t)), w1 = withWear(g.gcode, worn, machine), wm = readProgram(w1, ctx).model();
near(2 * wm.rAt(10), 24.98, 'wear on the seat'); near(2 * wm.riAt(20), 16, 'other tools stay'); assert.equal(withWear(w1, worn, machine), w1); assert.match(w1, /\(@wear T1 x=-0.02 z=0.01\)/);
const back = withWear(w1, tools, machine); assert.deepEqual(parseGcode(back).map((m) => [m.k, m.x && m.x.toFixed(3), m.z && m.z.toFixed(3)]), parseGcode(g.gcode).map((m) => [m.k, m.x && m.x.toFixed(3), m.z && m.z.toFixed(3)]), 'back to the original');
assert.equal(withWear(g.gcode, tools, machine), g.gcode, 'no wear: not one character changes');
const c1 = applyTo(g.gcode, { corr: { 3: { dia: -0.012, len: 0 } }, machine }).text; near(2 * readProgram(c1, ctx).model().rAt(10), 24.988, 'saved correction'); assert.equal(operations(c1, ctx)[3].corr.dia, -0.012); assert.equal(operations({ text: c1 }, ctx)[3].sizes[0].value, 25, 'the wanted size stays the size of the drawing');
r = buildRerun({ text: c1, name: 'seat' }, { ...ctx, tools: worn, op: 3, scope: 'finish', corr: { dia: -0.01 }, mounted: 'T1' }); { const m = readProgram(r.text, { ...ctx, before: r.before() }).model(); near(2 * m.rAt(10), 25 - 0.012 - 0.02 - 0.01, 'saved + wear + new'); assert.equal(withWear(r.text, worn, machine), r.text, 'sending adds no wear twice'); }

{ const q = generate({ ...part, ops: part.ops.map((o, i) => (i === 3 ? { ...o, corr: { dia: -0.012, len: 0 } } : o)) }, ctx); assert.equal(q.gcode, c1, 'generate() uses the correction saved in the operation'); assert.ok(q.moves.some((m) => m.k === 'G1' && Math.abs(m.d - 24.988) < 1e-6)); }

// 12. every ready program, every operation, all three scopes: no crash, and without a correction the finished part stays the same
// live tool: at an angle and off the centre line; the same drill in two positions is asked for again, the height is set before the cut
{ const m2 = { ...machine, liveTool: { ...machine.liveTool, height: 'slide' } }, c2 = { ...ctx, machine: m2 }, p = { name: 'lv', material: 'c45', stock: { d: 30, len: 40 }, ops: [{ op: 'drillAngle', tool: 'T7', p: { d: 30, z: 20, ang: 45, depth: 8, n: 2 } }, { op: 'drillRadial', tool: 'T7', p: { d: 30, z: 8, n: 1, h: 6, depth: 5 } }, { op: 'keyway', tool: 'T8', p: { d: 30, z0: 20, z1: 32, t: 3, w: 9 } }] }, q = generate(p, c2); assert.deepEqual(q.errors, []);
  const s2 = { text: q.gcode, program: p, name: 'lv' }; let e = buildRerun(s2, { ...c2, op: 1, mounted: 'T7' }); assert.match(e.text, /from the side/); assert.match(e.text, /@pause height y=6\)\nM0 \(Set the height to \+6\.000, above/); assert.equal(readProgram(e.text, { tools, machine: m2 }).model().radialHoles[0].y, 6);
  e = buildRerun(s2, { ...c2, op: 2, mounted: 'T8', corr: { dia: -0.05 } }); assert.ok(!/Mount the live/.test(e.text)); assert.match(e.text, /@mounted live pos=radial/); const k = readProgram(e.text, { tools, machine: m2 }).model().keyways; assert.equal(k.length, 2); near(k[0].dBottom, 23.95, 'keyway 0.05 deeper on the Ø'); assert.ok(buildRerun(s2, { ...c2, op: 0, corr: { dia: -0.05 } }).error); }
let n = 0;
for (const t of TEMPLATES) {
  const p = fromTemplate(t), q = generate(p, ctx), full = readProgram(q.gcode, { tools, machine }), st = { ...defaultSetup(p.stock, { needZ: p.stock.len, allowance: q.stock.face }), ...(p.stock.d > 60 ? { hold: '4jaw' } : {}) };
  for (const o of operations({ text: q.gcode, program: p }, ctx)) for (const scope of ['only', 'finish', 'from']) {
    const e = buildRerun({ text: q.gcode, program: p, name: t.id }, { ...ctx, op: o.id, scope, mounted: scope === 'only' ? 'T99' : o.kind === 'tail' ? 'T1' : o.tool, phase: true }); assert.equal(e.error, null, `${t.id} ${o.name}: ${e.error}`);
    const run = dryRun(e.text, st, { machine, tools, model: e.before() }), bad = run.events.filter((v) => v.level === 'crash').map((v) => `${v.text} (line ${v.line})`);
    assert.deepEqual(bad, [], `${t.id}, ${o.name}, ${scope}\n${e.text}`); n++;
    if (scope !== 'from') continue; const m = run.model; for (let z = 0.5; z < p.stock.len; z += 0.7) if (o.kind !== 'tail' || true) near(m.rAt(z), full.model().rAt(z), `${t.id} from ${o.name}, Z ${z}`, 0.03);
  }
}
console.log(`rerun OK: corrections outside, inside, groove, face, thread, CAM and wear; ${n} reruns of ready programs without a hit`);
for (const op of [0, 3, 5]) for (const scope of ['only', 'from', 'finish']) for (const mounted of ['T1', null]) { const q = buildRerun(src, { ...ctx, op, scope, mounted }); assert.equal(q.error, null); starts(q, 21); }
starts(buildRerun(src, { ...ctx, op: 4, mounted: 'T9' }), 21, true);
{ const L = lines(buildRerun(src, { ...ctx, op: 1, mounted: 'T1' })), i = L.findIndex((l) => /^M0/.test(l)); assert.ok(L.slice(0, i).some((l) => /^G29/.test(l))); assert.ok(!L.slice(0, i).some((l) => /M3$/.test(l)), 'the spindle stays off until the drill is in'); }
