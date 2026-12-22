// node kw/pi/test/gen.test.mjs : testy generatora i danych skrawania
import { generate, guidePlan, expandContour, OPS } from '../static/gen.js';
import { cutting } from '../static/cutting.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const rd = (f) => JSON.parse(fs.readFileSync(new URL('../static/data/' + f, import.meta.url)));
const materials = rd('materials.json').materials, machine = rd('machine-default.json'), tools = rd('tools-default.json').tools;
const ctx = { machine, materials, tools };

// podzbiór, który wykonuje firmware KW
const OK = /^(\(.*\)|G21 G90 G18|G9[45]|G97 S\d+ M3|M[025]( \(.*\))?|G0 X-?[\d.]+ Z-?[\d.]+|G1 X-?[\d.]+ Z-?[\d.]+ F[\d.]+|G32 Z-?[\d.]+ F[\d.]+|G0 Y[\d.]+ F\d+)$/;
const check = (g) => { for (const l of g.trim().split('\n')) assert.match(l, OK, `linia spoza podzbioru H5: ${l}`); };

// 1. wałek stopniowany z fazką i promieniem
const shaft = { name: 'walek', material: 'c45', stock: { d: 30, len: 60 }, ops: [
  { op: 'face', tool: 'T1', p: { depth: 1 } },
  { op: 'contour', tool: 'T1', p: {}, points: [{ d: 16, z: 0 }, { d: 16, z: 15, r: 1 }, { d: 24, z: 15, c: 0.5 }, { d: 24, z: 40 }, { d: 30, z: 40 }] },
  { op: 'groove', tool: 'T3', p: { d: 24, dg: 21, z: 40, w: 3 } },
  { op: 'thread', tool: 'T4', p: { d: 16, p: 2, len: 13 } },
] };
let r = generate(shaft, ctx);
assert.deepEqual(r.errors, []); check(r.gcode);
assert.ok(r.gcode.includes('G95'), 'toczenie w G95');
assert.ok(/G97 S\d+ M3/.test(r.gcode));
// X zawsze <= 0 w toczeniu
for (const l of r.gcode.split('\n')) { const m = l.match(/^G[01] X(-?[\d.]+)/); if (m) assert.ok(Number(m[1]) <= 0, l); }
// najmniejsza średnica wykańczania = 16
const g1x = r.gcode.split('\n').filter((l) => l.startsWith('G1')).map((l) => -2 * Number(l.match(/X(-?[\d.]+)/)[1]));
assert.ok(Math.abs(Math.min(...g1x.filter((d) => d > 10)) - 16) < 1e-6 || g1x.includes(16));
// moc: ap przycięte do 1 kW
const cd = cutting({ material: materials.find((m) => m.id === 'c45'), kind: 'rough', dia: 125, machine });
assert.ok(cd.powerKw <= machine.spindle.powerKw * machine.spindle.efficiency * 0.75 + 0.01);
assert.ok(cd.rpm > 200 && cd.rpm < 500, `C45 Ø125 obroty ${cd.rpm}`);
// zaokrąglenie: punkty łuku między (16,15-) a (24,15)
const ex = expandContour(shaft.ops[1].points);
assert.ok(ex.length > shaft.ops[1].points.length + 2);

// 2. live tool: otwory na okręgu, ścięcia sześciokątne, rowek wpustowy, nacięcie
const live = { name: 'sruba', material: 's235', stock: { d: 19, len: 40 }, ops: [
  { op: 'flats', tool: 'T6x', p: {} },
] };
r = generate(live, { ...ctx, tools: [...tools, { id: 'T6x', name: 'frez 12', kind: 'mill', material: 'carbide', dia: 12, flutes: 3 }] });
assert.deepEqual(r.errors, []); check(r.gcode);
assert.ok(r.gcode.includes('G94'), 'live tool w G94 (wrzeciono stoi)');
assert.equal((r.gcode.match(/G0 Y/g) || []).length, 6, '6 C divisions');
// za wąski frez
r = generate(live, { ...ctx, tools: [...tools, { id: 'T6x', name: 'frez 4', kind: 'mill', material: 'carbide', dia: 4 }] });
assert.equal(r.errors.length, 1); assert.match(r.errors[0], /too narrow/);
// otwory w czole + ręczne indeksowanie (M0 z kątem)
const holes = { name: 'kolnierz', material: 'pa4', stock: { d: 60 }, ops: [{ op: 'drillFace', tool: 'T7', p: { pcd: 40, n: 4, depth: 6 } }] };
r = generate(holes, { ...ctx, machine: { ...machine, cAxis: { mode: 'manual' } } });
assert.deepEqual(r.errors, []); check(r.gcode);
assert.equal((r.gcode.match(/M0 \(KW C/g) || []).length, 4);
// wpust i nacięcie
r = generate({ name: 'w', material: 'c45', stock: { d: 20 }, ops: [{ op: 'keyway', tool: 'T6', p: {} }, { op: 'slotFace', tool: 'T6', p: { d: 10, cross: 1 } }] }, ctx);
assert.deepEqual(r.errors, []); check(r.gcode);
// błąd: podcięcie w konturze
r = generate({ name: 'x', material: 'c45', stock: { d: 30 }, ops: [{ op: 'contour', p: {}, points: [{ d: 20, z: 0 }, { d: 18, z: 10 }] }] }, ctx);
assert.match(r.errors[0], /undercut/);
// wszystkie operacje mają budowniczego
for (const k of Object.keys(OPS)) assert.ok(generate({ name: 't', material: 'c45', stock: { d: 30 }, ops: [{ op: k, tool: { turn: 'T1', groove: 'T3', thread: 'T4', drill: 'T7', mill: 'T6' }[OPS[k].toolKinds[0]], p: {}, points: [{ d: 20, z: 0 }, { d: 20, z: 10 }, { d: 30, z: 10 }] }] }, ctx).moves.length > 0, k);
// guided steps: every step that waits for the tool has one reachable target, cycles have all four stops
const steps = guidePlan(shaft, ctx), hand = guidePlan(shaft, ctx, { style: 'hand' });
for (const st of [steps, hand]) for (const s of st) {
  if (['move', 'cut', 'retract'].includes(s.phase)) assert.ok((s.axis === 'x' && s.dia >= 0) || (s.axis === 'z' && Number.isFinite(s.pos)), JSON.stringify(s));
  if (s.phase === 'cycle') for (const k of ['mode', 'pitch', 'passes', 'zr', 'zl', 'xo', 'xi']) assert.ok(Number.isFinite(s.setup[k]), `${s.text}: ${k}`);
  if (s.phase === 'cycle') assert.ok(s.setup.zr < s.setup.zl + 1e-9 && s.setup.xo < s.setup.xi, `${s.text}: stops the wrong way round`);
}
assert.ok(steps.some((s) => s.phase === 'cycle' && s.setup.xi === -8), 'finishing cycle ends at Ø16');
assert.ok(hand.some((s) => s.axis === 'x' && s.dia === 16) && hand.length > steps.length);
console.log(`OK: ${Object.keys(OPS).length} operations, shaft ${generate(shaft, ctx).stats.lines} lines ~${generate(shaft, ctx).stats.timeMin.toFixed(1)} min, guide ${steps.length} steps (by hand ${hand.length}), C45 Ø125: ${cd.rpm} rpm ap ${cd.ap}`);
