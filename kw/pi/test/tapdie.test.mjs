// Taps and dies: sizes, speeds, the G84.1 line of a program, the thread in the stock model and in Check, running such an operation again.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { THREADS, drillFor, barFor, dieSize, tapRpm, tapSeconds, turnsFor, labelOf, tapTool } from '../static/tapdie.js';
import { generate, threadHole, threadBar, guidePlan, OPS } from '../static/gen.js';
import { readProgram, Player, simulate } from '../static/stock.js';
import { dryRun } from '../static/dryrun.js';
import { buildRerun, operations } from '../static/rerun.js';

const J = (f) => JSON.parse(fs.readFileSync(new URL(`../static/data/${f}`, import.meta.url))), tools = J('tools-default.json').tools, materials = J('materials.json').materials, machine = J('machine-default.json'), ctx = { tools, materials, machine };
const near = (a, b, t, m) => assert.ok(Math.abs(a - b) <= t, `${m}: ${a} vs ${b}`), mat = (id) => materials.find((m) => m.id === id);

for (const t of THREADS) { near(drillFor(t.d, t.pitch), threadHole(t.d, t.pitch), 0.12 + 0.05 * t.pitch, `drill ${t.label}`); near(barFor(t.d, t.pitch), threadBar(t.d, t.pitch), 0.0501, `bar ${t.label}`); }
assert.deepEqual([drillFor(8, 1.25), barFor(8, 1.25), dieSize(8, 1.25).od, dieSize(12, 1.75).h, dieSize(12, 1.5).h], [6.8, 7.9, 25, 14, 10]);
assert.deepEqual([3, 4, 5, 6, 8, 10, 12].map((d) => tapRpm(d)), [160, 120, 95, 80, 60, 50, 40]); assert.ok(tapRpm(8, mat('304')) < 40 && tapRpm(8, mat('pa4')) === 100 && tapRpm(3, mat('pom')) === 200 && tapRpm(8, mat('40hm')) < 60);
assert.equal(turnsFor(12, 1.25), 9.6); assert.equal(turnsFor(12, -1.25), 9.6); assert.equal(turnsFor(null, 1), null); assert.equal(labelOf(8, 1), 'M8×1'); assert.equal(labelOf(9, 1.25), 'M9×1.25');
assert.ok(tapSeconds({ turns: 9.6, rpm: 60 }) > 25 && tapSeconds({ turns: 9.6, rpm: 60 }) < 40); assert.equal(tapSeconds({ fwd: 1, back: 1, turns: 5 }), 0);
assert.deepEqual([tapTool('die', 8, 1.25, { left: true }).name, tapTool('tap', 10, 1).name], ['Die M8 left', 'Tap M10×1']);

// a hole and a tap: the ELS turns the chuck
const nut = (p = {}, tl = tools) => generate({ name: 'nut', material: 'c45', stock: { d: 20, len: 30 }, ops: [{ op: 'centredrill', tool: 'T20', p: {} }, { op: 'drill', tool: 'T22', p: { z: 20 } }, { op: 'tap', tool: 'T26', p: { z: 15, ...p } }] }, { ...ctx, tools: tl });
let r = nut(); assert.deepEqual([r.errors, r.warnings], [[], []]); const L = r.gcode.split('\n'), i = L.findIndex((l) => l.startsWith('G84.1'));
assert.equal(L[i], 'G84.1 P2 Q0.5 R12 S60'); assert.match(L[i - 1], /^M0 \(Put T26 in the tailstock: tap M8\. .*after START\)$/); assert.match(L[i - 2], /@pause tail .*kind=tap .*els=1/); assert.match(L[i + 2], /^M0 \(The tap is off the thread/);
assert.ok(!L.slice(L.lastIndexOf('M5', i), i).some((l) => /M3/.test(l)), 'the program has stopped the spindle before');
for (const l of L) if (/^M0/.test(l)) assert.ok(Buffer.byteLength(l) <= 125, l);
let rd = readProgram(r.gcode, ctx); assert.equal(rd.threads.length, 1); assert.deepEqual([rd.threads[0].inside, rd.threads[0].z1, rd.threads[0].d], [true, 15, 8]); assert.equal(simulate(r, { ops: [] }).threads.length, 1);
const seg = rd.path.findIndex((s) => s.kind === 'tap'); assert.ok(seg >= 0 && rd.path[seg].t1 - rd.path[seg].t0 > 20, 'the turns take their time'); near(r.stats.time, rd.time, 0.01, 'one clock');
const pl = new Player(rd); pl.seek(seg, 0); assert.equal(pl.model.threads.length, 0, 'no thread before the chuck turns'); pl.seek(seg, 0.5); near(pl.model.threads[0].zEnd, 7.5, 1e-6, 'half way'); pl.seek(seg, 0.6); assert.equal(pl.model.threads.length, 1); pl.seek(seg + 1, 1); near(pl.model.threads[0].zEnd, 15, 1e-6, 'done');
r = nut({ els: 0 }); assert.ok(!/G84/.test(r.gcode) && /by hand, 15 deep, spindle off/.test(r.gcode)); assert.equal(readProgram(r.gcode, ctx).threads.length, 1);
assert.match(nut({ fwd: 1, back: 1 }).errors[0], /more than turns back/); assert.match(nut({ rpm: 400 }).errors[0], /10 to 200/);
assert.match(nut({}, tools.map((t) => (t.id === 'T26' ? { ...t, left: true } : t))).gcode, /G84\.1 .* K-1/);

// a die needs a step of the right Ø with a chamfer
const pin = (d, z = 15, extra = {}) => ({ name: 'pin', material: 'c45', stock: { d: 16, len: 40 }, ops: [{ op: 'contour', tool: 'T1', p: {}, points: [{ d, z: 0, c: 1 }, { d, z: 20 }, { d: 16, z: 20 }] }, { op: 'die', tool: 'T30', p: { z, ...extra } }] });
r = generate(pin(7.9), ctx); assert.deepEqual([r.errors, r.warnings], [[], []]); assert.match(r.gcode, /G84\.1 P2 Q0\.5 R12 S60/); assert.deepEqual(OPS.die.toolKinds, ['die']);
rd = readProgram(r.gcode, ctx); assert.deepEqual([rd.threads[0].inside, rd.threads[0].z1, Math.round(rd.threads[0].d * 10) / 10], [false, 15, 7.9]); assert.ok(rd.threads[0].root < 6.6);
r = generate(pin(8.3), ctx); assert.match(r.warnings[0], /turn the step to Ø7\.9/); assert.deepEqual([r.fixes[0].from, r.fixes[0].to], [8.3, 7.9]); assert.match(generate(pin(7.9, 19), ctx).warnings[0], /room in front of the shoulder/); assert.match(generate(pin(7.9, 25), ctx).errors[0], /step ends at Z 20/);
assert.match(generate({ ...pin(7.9), ops: [pin(7.9).ops[1]] }, ctx).errors[0], /turn a step to Ø7\.9/);

// Check, and once more only this operation
for (const p of [pin(7.9)]) { const g = generate(p, ctx), run = dryRun(g.gcode, { hold: '3jaw', stockD: 16, stockLen: 80, stickOut: 45, allowance: 0 }, { machine, tools }); assert.equal(run.stats.crashes, 0, JSON.stringify(run.events)); assert.ok(run.segs.some((s) => s.k === 'TAP' && s.tailTool && s.tailTool.kind === 'die')); assert.equal(run.model.threads.length, 1); }
r = generate(pin(7.9), ctx); const src = { text: r.gcode, name: 'pin' }, ops = operations(src, ctx), o = ops.find((q) => q.kind === 'tail'), again = buildRerun(src, { op: o.id, scope: 'only', tools, machine, mounted: null }); assert.equal(again.error, null); assert.match(again.text, /G84\.1 P2 Q0\.5 R12 S60/); assert.equal(readProgram(again.text, ctx).threads.length, 1);
assert.ok(guidePlan(pin(7.9), ctx).some((s) => s.phase === 'tail' && /Die M8/.test(s.text)));
console.log('tapdie OK: sizes, speeds, G84.1, stock, Check, run again');
