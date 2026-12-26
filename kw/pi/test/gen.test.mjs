// node kw/pi/test/gen.test.mjs : testy generatora i danych skrawania
import { generate, guidePlan, expandContour, noseShift, stepsOf, pointsOf, threadEnd, threadBar, threadHole, OPS } from '../static/gen.js';
import { cutting, evenPasses, threadDepths, undercutFor, UNDERCUT, powerAt } from '../static/cutting.js';
import { readProgram, parseTag, StockModel } from '../static/stock.js';
import { prepDia } from '../static/threads.js';
import { TEMPLATES, fromTemplate } from '../static/templates.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const rd = (f) => JSON.parse(fs.readFileSync(new URL('../static/data/' + f, import.meta.url)));
const materials = rd('materials.json').materials, machine = rd('machine-default.json'), tools = rd('tools-default.json').tools;
const ctx = { machine, materials, tools };

// podzbiór, który wykonuje firmware KW
const OK = /^(\(.*\)|G21 G90 G18|G9[45]|G97 S\d+ M3|M[025]( \(.*\))?|G0 X-?[\d.]+ Z-?[\d.]+|G0 [XZ]-?[\d.]+|G1 X-?[\d.]+ Z-?[\d.]+ F[\d.]+|G32 Z-?[\d.]+ F[\d.]+|G0 Y[\d.]+ F\d+|G29\.1 P-?[\d.]+ Q[\d.]+|G84\.1 P[\d.]+ Q[\d.]+ R[\d.]+ S\d+( K-1)?)$/;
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
// X zawsze <= 0 w toczeniu; tylko planowanie przechodzi za oś o promień płytki (R 0,4), inaczej zostaje czop
for (const l of r.gcode.split('\n')) { const m = l.match(/^G[01] X(-?[\d.]+)/); if (m) assert.ok(Number(m[1]) <= 0.4 + 1e-9, l); }
// najmniejsza średnica wykańczania = 16
const g1x = r.gcode.split('\n').filter((l) => l.startsWith('G1')).map((l) => -2 * Number(l.match(/X(-?[\d.]+)/)[1]));
assert.ok(Math.abs(Math.min(...g1x.filter((d) => d > 10)) - 16) < 1e-6 || g1x.includes(16));
// moc: ap przycięte do 1 kW
const cd = cutting({ material: materials.find((m) => m.id === 'c45'), kind: 'rough', dia: 125, machine });
assert.ok(cd.powerKw <= machine.spindle.powerKw * machine.spindle.efficiency * 0.75 + 0.01);
assert.ok(cd.rpm > 200 && cd.rpm < 500, `C45 Ø125 obroty ${cd.rpm}`);
assert.ok(cd.powerKw <= powerAt(machine, cd.rpm) + 0.011 && powerAt(machine, cd.rpm) < 0.2, 'constant torque: at 360 rpm 4.8 Nm is less than 0.2 kW');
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
assert.equal((r.gcode.match(/M0 \(Turn the chuck to C/g) || []).length, 4);
// wpust i nacięcie
r = generate({ name: 'w', material: 'c45', stock: { d: 20 }, ops: [{ op: 'keyway', tool: 'T6', p: {} }, { op: 'slotFace', tool: 'T6', p: { d: 10, cross: 1 } }] }, ctx);
assert.deepEqual(r.errors, []); check(r.gcode);
// błąd: podcięcie w konturze
r = generate({ name: 'x', material: 'c45', stock: { d: 30 }, ops: [{ op: 'contour', p: {}, points: [{ d: 20, z: 0 }, { d: 18, z: 10 }] }] }, ctx);
assert.match(r.errors[0], /undercut/);
// wszystkie operacje mają budowniczego
for (const k of Object.keys(OPS)) {
  const tool = OPS[k].tail ? { centredrill: 'T20', drill: 'T22', ream: 'T25', tap: 'T26', die: 'T30', support: 'T28' }[k] : { turn: 'T1', bore: 'T9', groove: 'T3', thread: 'T4', drill: 'T7', mill: k === 'flats' ? 'T12' : 'T6' }[OPS[k].toolKinds[0]];
  const points = k === 'bore' ? [{ d: 20, z: 0 }, { d: 20, z: 10 }] : [{ d: 20, z: 0 }, { d: 20, z: 10 }, { d: 50, z: 10 }];
  assert.ok(generate({ name: 't', material: 'c45', stock: { d: 50, bore: { bore: 15, ream: 9.8, tap: 6.8 }[k] || 0 }, ops: [...(k === 'die' ? [{ op: 'contour', tool: 'T1', p: {}, points: [{ d: 7.9, z: 0, c: 1 }, { d: 7.9, z: 20 }, { d: 50, z: 20 }] }] : []), { op: k, tool, p: {}, points }] }, { ...ctx, tools: [...tools, { id: 'T12', name: 'mill 12', kind: 'mill', material: 'carbide', dia: 12, flutes: 3 }] }).moves.length > 0, k);
}
// guided steps: every step that waits for the tool has one reachable target, cycles have all four stops
const steps = guidePlan(shaft, ctx), hand = guidePlan(shaft, ctx, { style: 'hand' });
for (const st of [steps, hand]) for (const s of st) {
  if (['move', 'cut', 'retract'].includes(s.phase)) assert.ok((s.axis === 'x' && s.dia >= 0) || (s.axis === 'z' && Number.isFinite(s.pos)), JSON.stringify(s));
  if (s.phase === 'cycle') for (const k of ['mode', 'pitch', 'passes', 'zr', 'zl', 'xo', 'xi']) assert.ok(Number.isFinite(s.setup[k]), `${s.text}: ${k}`);
  if (s.phase === 'cycle') assert.ok(s.setup.zr < s.setup.zl + 1e-9 && s.setup.xo < s.setup.xi, `${s.text}: stops the wrong way round`);
}
assert.ok(steps.some((s) => s.phase === 'cycle' && s.setup.xi === -8), 'finishing cycle ends at Ø16');
assert.ok(hand.some((s) => s.axis === 'x' && s.dia === 16) && hand.length > steps.length);

// ---------------------------------------------------------------- numbers from the machinist review (T/review/reports/machinist.md)
const near = (a, b, t = 0.002, m = '') => assert.ok(Math.abs(a - b) <= t, `${m} ${a} vs ${b}`);
// 6. thread depth: sharp 60 degree tip R 0.05 = 0.7578 P - 0.05 per side, full form 0.6134 P. Same formula as kwThreadRootDu() in h5/kw_ui.cpp;
//    the table at cgtk.co.uk/metalwork/data/threadinfeed gives 1.52 for a sharp point at P 2, minus the nose = 1.47
near((16 - threadEnd(16, 2, { sharp: true })) / 2, 1.4656, 0.001, 'M16 sharp'); near((16 - threadEnd(16, 2, { sharp: false })) / 2, 1.2269, 0.001, 'M16 full form');
near(threadEnd(10, 1.5, { sharp: true, inside: true }), threadHole(10, 1.5) + 2 * (0.6495 * 1.5 - 0.05), 0.01, 'M10 nut'); near(threadEnd(10, 1.5, { sharp: false, inside: true }), 10, 1e-6);
// bar before the thread inside 6g (Ganter technical data: M10 9.732-9.968, M16 15.682-15.962, M24 23.577-23.952; M6 5.794-5.974 from the same rule es = -(15 + 11 P) um)
for (const [d, p, lo, hi] of [[6, 1, 5.794, 5.974], [10, 1.5, 9.732, 9.968], [16, 2, 15.682, 15.962], [24, 3, 23.577, 23.952]]) assert.ok(threadBar(d, p) > lo && threadBar(d, p) < hi, `bar for M${d}: ${threadBar(d, p)}`);
near(threadBar(16, 2), 15.8); near(threadBar(16, 2), prepDia({ label: 'M16', dia: 16, pitch: 2 }, true), 1e-9, 'one rule with Lathe and the panel');
assert.ok(threadBar(3, 0.5) > 2.874 && threadBar(3, 0.5) < 2.98);
// 11. passes: get thinner, never under 0.05 mm (Sandvik, infeed method in thread turning), full depth at the end
for (const h of [0.33, 0.61, 1.09, 1.47, 2.2]) { const q = threadDepths(h, { spring: 1 }); for (let i = 1; i < q.length - 1; i++) { assert.ok(q[i] - q[i - 1] >= 0.05 - 1e-9, `h ${h} pass ${i + 1}: ${q[i] - q[i - 1]}`); assert.ok(i < 2 || q[i] - q[i - 1] <= q[i - 1] - q[i - 2] + 1e-9); } near(q[q.length - 1], h, 1e-9); near(q[q.length - 2], h, 1e-9); }
assert.deepEqual(evenPasses(1, 0.48).map((v) => Math.round(v * 1000)), [333, 667, 1000], 'no thin last facing pass');
// 12. thread speed: 600 mm/min along Z at most (M16x2 at 300 rpm: run-in 1.2 mm)
const th = (d, pitch) => cutting({ material: materials.find((m) => m.id === 'c45'), kind: 'thread', dia: d, pitch, machine }).rpm;
assert.ok(th(16, 2) <= 300 && th(24, 3) <= 200 && th(6, 1) <= 600 && th(16, 2) >= 250);
// 15. HSS and boring bars
const c45 = materials.find((m) => m.id === 'c45'), hss = cutting({ material: c45, toolMat: 'hss', kind: 'rough', dia: 30, machine }), out1 = cutting({ material: c45, kind: 'finish', dia: 30, machine }), in1 = cutting({ material: c45, kind: 'finish', dia: 30, machine, inside: true });
assert.ok(hss.rpm >= 200 && hss.rpm <= 300, `HSS ${hss.rpm}`); near(in1.f, out1.f / 2, 0.001); near(in1.ap, out1.ap / 2, 0.011);
near(cutting({ material: c45, toolMat: 'hss', kind: 'drill', dia: 10, toolDia: 10, machine }).rpm, 640, 1, 'drill 10 C45 HSS');

// 7, 8. safe moves: every pause starts with single axes, the spindle is off and the tool away before a tool change
const shaft2 = fromTemplate(TEMPLATES.find((t) => t.id === 'shaft-thread'));
for (const t of TEMPLATES) {
  const g = generate(fromTemplate(t), ctx); assert.deepEqual(g.errors, [], t.id); assert.deepEqual(g.warnings, [], t.id); check(g.gcode);
  const L = g.gcode.split('\n'); let spin = false;
  L.forEach((l, i) => {
    if (/M3$/.test(l)) spin = true; if (l === 'M5') spin = false;
    if (!l.startsWith('M0')) return;
    const text = l.slice(4, -1), tg = parseTag(L[i - 1].slice(1, -1));
    assert.ok(text.length <= 120 && new TextEncoder().encode(text).length <= 126, `${text.length}: ${text}`); assert.ok(!/KW|[()]/.test(text), text); assert.match(text, /START$/); assert.ok(tg && tg.tag === 'pause' && tg.what, L[i - 1]);
    if (['tool', 'live', 'tailtool', 'support'].includes(tg.what)) assert.equal(spin, false, `${t.id}: the spindle is off for "${text}"`);
    const mv = L.slice(i + 1).filter((q) => /^G(0|1|32) [XZ]/.test(q)).slice(0, 2);
    const stop = L.slice(i + 1).findIndex((q) => q.startsWith('M0')), first = L.slice(i + 1).findIndex((q) => /^G(0|1|32) [XZ]/.test(q));
    if (first >= 0 && (stop < 0 || first < stop)) { const live = tg.what === 'live' && tg.off !== 1 && tg.off !== '1' || tg.what === 'height' || tg.what === 'lock' || tg.what === 'turn'; if (live) for (const q of mv.slice(0, 2)) assert.match(q, /^G0 [XZ]-?[\d.]+$/, `${t.id}: after "${text}" comes ${q}`); else assert.match(mv[0], /^G0 (X-?[\d.]+ Z-[\d.]+|Z-[\d.]+|X-[\d.]+)$/, `${t.id}: after "${text}" comes ${mv[0]}`); }
    // the owner, 2026-12-26: off the material, to bar Ø + 2 and in front of the face, and only there the spindle starts
    if (tg.what === 'tool') { const after = L.slice(i + 1).filter((q) => /^[GM]/.test(q) && !/^G9[45]$/.test(q)), ins = ['bore'].includes(tg.kind) || String(tg.inside) === '1'; assert.match(after[0], ins ? /^G29\.1 P-0\.5 Q/ : /^G29\.1 P1 Q/, `${t.id}: ${after[0]}`); assert.match(after[1], ins ? /^G0 Z-/ : new RegExp(`^G0 X-${g.stock.d / 2 + 1} Z-`), `${t.id}: ${after[1]}`); assert.match(after[2], /^G97 S\d+ M3$/, `${t.id}: ${after[2]}`); }
    if (tg.kind === 'bore') assert.match(mv[0], /^G0 Z-/, 'a boring bar leaves the hole first');
  });
}
// right zero in the text: the first tool touches the raw face, later ones the finished face, a blade its left edge
const P = generate(shaft2, ctx).pauses.map((p) => p.text);
assert.match(P[0], /raw face: type Z -1\./); assert.match(P[1], /^Mount T3: grooving 2 mm\. Touch the Ø, touch the face with the chuck side of the blade, then START$/); assert.match(P[2], /Z 0\./);
// 16. the template: Ø15.8, the thread ends inside the undercut, which is wider than 2 pitches and deeper than the thread
const G2 = generate(shaft2, ctx), R2 = readProgram(G2.gcode, { tools, machine }), T0 = R2.threads[0], u = undercutFor(16, 2);
near(T0.d, 15.8, 0.01); near(T0.root, 16 - 2 * 1.4656, 0.01); assert.ok(T0.z1 > 28 - u.w + 1 && T0.z1 < 28 - 1, `thread ends at ${T0.z1}`);
// DIN 76-1 form A as printed on zencnc.com and dswerk.de (bottom Ø for the coarse threads)
for (const [d, p2, dg, w] of [[3, 0.5, 2.2, 1.8], [6, 1, 4.4, 3.5], [10, 1.5, 7.7, 5.3], [16, 2, 13, 7], [24, 3, 19.6, 10.5], [36, 4, 30.3, 14]]) { const q = undercutFor(d, p2); near(q.dg, dg, 1e-6); near(q.w, w, 1e-6); assert.ok(q.din); }
for (const [p2, x, w] of UNDERCUT) { assert.ok(w >= 2 * p2, `undercut P${p2} is wide enough`); assert.ok(x >= 1.2269 * p2, `undercut P${p2} is below a full form thread`); }
{ const q = fromTemplate(TEMPLATES.find((t) => t.id === 'shaft-thread')); q.stock.d = 40; q.ops[1].points = [{ d: 23.7, z: 0 }, { d: 23.7, z: 30 }, { d: 40, z: 30 }]; q.ops[2].p = { d: 24, p: 3, z: 30 }; q.ops[3].p = { d: 24, p: 3 }; const g = generate(q, ctx); assert.deepEqual([...g.errors, ...g.warnings], []); assert.ok(q.ops[2]._resolved.dg < threadEnd(24, 3, { sharp: true }), 'with a sharp tip the undercut goes a little deeper than the table'); }
// chamfer at the face comes out at its real size, nose radius allowed for (0.5 x 45 used to come out 0.27 with R0.4)
near(G2.moves.length ? R2.model().rAt(0.5) : 0, 15.8 / 2 - 1, 0.06, 'chamfer 1.5 at Z 0.5');
const ns = noseShift([{ d: 14, z: 0 }, { d: 16, z: 1 }, { d: 16, z: 20 }, { d: 20, z: 20 }], 0.4); near(ns[0].z, 0.4 * (1 - Math.SQRT1_2), 0.001); near(ns[2].d, 16, 1e-6); near(ns[2].z, 20, 1e-6);
// 14 / A4. parting: the same numbers as the CUTOFF mode. Blade behind the part length (Z = its chuck side), half feed under Ø5, pecks without air
const pin = generate(fromTemplate(TEMPLATES.find((t) => t.id === 'pin-ss')), ctx), offA = pin.moves.filter((m) => m.op === 2 && m.d !== undefined), off = offA.filter((m) => m.k === 'G1'), bottom = off[off.length - 1];
near(bottom.d, 0, 1e-6); near(bottom.z, 30 + 2, 1e-6, 'blade 2 mm behind a 30 mm part'); assert.ok(bottom.f <= off[0].f / 2 + 1e-9 && off[0].f <= 0.04);
{ let low = 12, air = 0, prev = null; for (const m of offA) { if (m.k === 'G1' && prev && m.d < prev.d) { air += Math.max(0, prev.d - Math.min(prev.d, low)) / 2; low = Math.min(low, m.d); } prev = m; } assert.ok(air < 1.2, `fed through ${air} mm of air`); }
{ const p = { name: 'c', material: 'c45', stock: { d: 20 }, ops: [{ op: 'cutoff', tool: 'T3', p: { d: 20, z: 15, ch: 0.5 } }] }, rd = readProgram(generate(p, ctx).gcode, { tools, machine }), m = rd.model(); near(m.rAt(16), 0); near(m.rAt(14.6), 9.9, 0.04); near(m.rAt(14.9), 9.6, 0.06, 'chamfer on the part'); near(m.rAt(14), 10); near(m.rAt(17.2), 10); }
// A3. tapers: straight passes, then one along the shape, then the finish cut; never deeper than the depth per pass
{ const p = { name: 't', material: 'c45', stock: { d: 30, len: 60 }, ops: [{ op: 'contour', tool: 'T1', p: { doc: 0.5, allow: 0.2 }, points: [{ d: 16, z: 0 }, { d: 26, z: 40 }, { d: 30, z: 40 }] }] }, g = generate(p, ctx), cuts = g.moves.filter((m) => m.k === 'G1');
  const slanted = g.moves.map((m, i) => [m, g.moves[i - 1]]).filter(([m, b]) => m.k === 'G1' && b && m.z - b.z > 20 && Math.abs(m.d - b.d) > 1); assert.equal(slanted.length, 2, 'semi-finish and finish follow the taper'); near(slanted[0][0].d - slanted[1][0].d, 0.4, 0.05); assert.ok(cuts.length > 15);
  const m = new StockModel(g.stock, { faceStock: 0 }); let deep = 0; for (const q of g.moves) { const b = m.last; if (q.k === 'G1' && b && q.z > b.z + 5) for (let z = Math.max(0.5, b.z); z < q.z - 1; z += 0.5) deep = Math.max(deep, m.rAt(z) - (b.d + (q.d - b.d) * (z - b.z) / (q.z - b.z)) / 2); m.apply(q); } assert.ok(deep <= 0.56, `deepest cut ${deep}, the 0.05 comes from the allowance in Z and the round nose`); near(m.rAt(20), 10.5, 0.03); }
// what is cut is what was drawn: tapers, edges and radii, also when an edge and a corner do not fit on a short shoulder
const shapeOk = (points, m) => { const ex = expandContour(points); for (let z = 0.3; z < ex[ex.length - 1].z - 0.6; z += 0.37) { let r = 0; for (let i = 1; i < ex.length; i++) if (z >= ex[i - 1].z && z <= ex[i].z && ex[i].z > ex[i - 1].z) r = (ex[i - 1].d + (ex[i].d - ex[i - 1].d) * (z - ex[i - 1].z) / (ex[i].z - ex[i - 1].z)) / 2; if (ex.some((e, i) => i && Math.abs(e.z - z) < 0.55 && Math.abs(e.d - ex[i - 1].d) > 0.1 && Math.abs(e.z - ex[i - 1].z) < 0.6)) continue; assert.ok(Math.abs(m.rAt(z) - r) < 0.05, `at Z ${z.toFixed(2)}: Ø${(2 * m.rAt(z)).toFixed(2)}, drawn Ø${(2 * r).toFixed(2)}`); } };
for (const points of [[{ d: 28, z: 0, c: 0.8 }, { d: 28, z: 20, r: 1 }, { d: 30, z: 20, c: 0.3 }, { d: 34, z: 50 }, { d: 34, z: 55 }, { d: 35, z: 55 }], [{ d: 10, z: 0, r: 3 }, { d: 10, z: 12, r: 2 }, { d: 20, z: 12, r: 2 }, { d: 30, z: 30 }, { d: 35, z: 30 }], [{ d: 0, z: 0 }, { d: 20, z: 10 }, { d: 20, z: 20 }, { d: 35, z: 20 }]]) {
  const g = generate({ name: 's', material: 'c45', stock: { d: 35, len: 70 }, ops: [{ op: 'contour', tool: 'T1', p: {}, points }] }, ctx); assert.deepEqual(g.errors, []); shapeOk(points, readProgram(g.gcode, { tools, machine }).model());
}
for (const t of TEMPLATES) { const p = fromTemplate(t), c = p.ops.findIndex((o) => o.op === 'contour'); p.ops = p.ops.slice(0, c + 1); shapeOk(p.ops[c].points, readProgram(generate(p, ctx).gcode, { tools, machine }).model()); }
// A2. the program runs the spindle by itself: M3 S before every cut, off at every tool change, off at the end
for (const t of TEMPLATES) { const L = generate(fromTemplate(t), ctx).gcode.trim().split('\n'); let on = false, live = false; for (const l of L) { if (/^\(@pause live/.test(l)) live = !/off=1/.test(l); if (/^G97 S\d+ M3$/.test(l)) on = true; if (l === 'M5') on = false; if (/^G(1|32) /.test(l) && !live) assert.ok(on, `${t.id}: ${l} with the spindle off`); } assert.equal(on, false); assert.deepEqual(L.slice(-2), ['M5', 'M2']); }
// bore: guards
const bore = (x) => generate({ name: 'b', material: 'c45', stock: { d: 40, len: 40 }, ops: [{ op: 'centredrill', tool: 'T20' }, { op: 'drill', tool: 'T24', p: { z: 20 } }, { op: 'bore', tool: 'T9', p: {}, points: [{ d: 20, z: 0 }, { d: 20, z: x }] }] }, ctx);
assert.deepEqual(bore(18).errors, []); assert.match(bore(25).errors[0], /only 20 deep/); assert.match(generate({ name: 'b', material: 'c45', stock: { d: 40 }, ops: [{ op: 'bore', tool: 'T9', points: [{ d: 20, z: 0 }, { d: 20, z: 5 }] }] }, ctx).errors[0], /no hole/);
{ const g = bore(18), rd2 = readProgram(g.gcode, { tools, machine }); near(rd2.model().riAt(9), 10, 0.01); near(rd2.model().riAt(19.5), 7, 0.01); }
// a centre in: facing to the centre warns
assert.ok(generate({ name: 'c', material: 'c45', stock: { d: 30 }, ops: [{ op: 'centredrill', tool: 'T20' }, { op: 'support', tool: 'T28' }, { op: 'face', tool: 'T1', p: {} }] }, ctx).warnings.some((w) => /centre is in/.test(w)));
// live tool: orientation in the tag and in the text
const fl = generate(fromTemplate(TEMPLATES.find((t) => t.id === 'keyed-shaft')), ctx), lp = fl.pauses.find((p) => p.info.what === 'live');
assert.equal(lp.info.pos, 'radial'); assert.equal(lp.info.side, 'side'); assert.match(lp.text, /^Mount the live tool from the side: 6 mm end mill, \d+ rpm\. Tip on centre, then START$/);
// steps <-> points keeps the shape
const pts = [{ d: 16, z: 0, c: 1 }, { d: 16, z: 15, r: 1 }, { d: 24, z: 15, c: 0.5 }, { d: 28, z: 40 }, { d: 30, z: 40 }]; assert.deepEqual(pointsOf(stepsOf(pts)), pts);
// a program with a warning can say how to fix it
const wr = generate({ name: 'w', material: 'c45', stock: { d: 30 }, ops: [{ op: 'contour', tool: 'T1', points: [{ d: 16, z: 0 }, { d: 16, z: 20 }, { d: 30, z: 20 }] }, { op: 'thread', tool: 'T4', p: { d: 16, p: 2, len: 12 } }] }, ctx); assert.ok(wr.fixes.some((f) => f.to === 15.8), JSON.stringify(wr.warnings));

// live tool at an angle: X and Z move together along the tool, from the entry point; the text says how to turn it
{ const p = { name: 'a', material: 'c45', stock: { d: 40, len: 50 }, ops: [{ op: 'drillAngle', tool: 'T7', p: { d: 40, z: 20, ang: 30, depth: 10, n: 1, peck: 0 } }] }, q = generate(p, ctx); assert.deepEqual(q.errors, []); check(q.gcode);
  const c = q.moves.filter((m) => m.k === 'G1'), e = c[c.length - 1]; assert.ok(Math.abs(e.z - (20 + 10 * Math.cos(Math.PI / 6))) < 1e-6 && Math.abs(e.d - (40 - 2 * 10 * Math.sin(Math.PI / 6))) < 1e-6, `${e.d} ${e.z}`); assert.match(q.gcode, /@pause live pos=angle ang=30 .*\nM0 \(Mount the live tool turned 30° between the chuck and you: 5 mm drill/);
  const rm = readProgram(q.gcode, { tools, machine }).model(); assert.equal(rm.angled.length, 1); assert.ok(rm.radius(22, 0) < 19.9 && Math.abs(rm.radius(22, 90) - 20) < 1e-6); for (const bad of [0, 90, 3]) assert.equal(generate({ ...p, ops: [{ ...p.ops[0], p: { ...p.ops[0].p, ang: bad } }] }, ctx).errors.length, 1);
  for (const pz of q.pauses) assert.ok(new TextEncoder().encode(pz.text).length <= 126, pz.text); }
// height slide: refused without it; with it one pause per height, off centre holes and flats wider than the mill
{ const on = { ...ctx, machine: { ...machine, liveTool: { ...machine.liveTool, height: 'slide' } } }, p = { name: 'h', material: 'c45', stock: { d: 30, len: 40 }, ops: [{ op: 'drillRadial', tool: 'T7', p: { d: 30, z: 10, n: 1, h: 3 } }, { op: 'flats', tool: 'T8', p: { d: 30, af: 26, n: 2, z0: 0, z1: 10 } }] };
  assert.equal(generate(p, ctx).errors.length, 2); assert.match(generate(p, ctx).errors[0], /height slide/); const q = generate(p, on); assert.deepEqual(q.errors, []); check(q.gcode); const H = q.pauses.filter((z) => z.info.what === 'height').map((z) => z.info.y); assert.equal(H[0], 3); assert.ok(H.length >= 4 && Math.abs(H[1] + H[H.length - 1]) < 1e-6, `rows ${H}`); assert.match(q.gcode, /M0 \(Set the height to \+3\.000, above the centre line, then START\)/); }
console.log(`OK: ${Object.keys(OPS).length} operations, shaft ${generate(shaft, ctx).stats.lines} lines ~${generate(shaft, ctx).stats.timeMin.toFixed(1)} min, guide ${steps.length} steps (by hand ${hand.length}), C45 Ø125: ${cd.rpm} rpm ap ${cd.ap}`);
// 18. limits: the places where the program only stands come closer, cuts and leads stay, and what does not fit is still refused
{
  const { withLimits, programInLimits } = await import('../static/views/lathe/zeros.js'), { parseGcode } = await import('../static/stock.js');
  for (const t of TEMPLATES) {
    const g = generate(fromTemplate(t), ctx), lim = { chuck: null, tail: -12, xout: -(g.stock.d / 2 + 8) }, w = withLimits(g.gcode, parseGcode(g.gcode), lim), a = parseGcode(g.gcode), b = parseGcode(w);
    if (!a.some((m) => m.live)) assert.equal(programInLimits(b, lim), '', t.id); assert.equal(a.length, b.length);
    const from = (l) => l.map((m, i) => (m.k === 'G1' || m.k === 'G32' ? [l[i - 1].x, l[i - 1].z, m.x, m.z] : null)); assert.deepEqual(from(b), from(a), `${t.id}: a cut has changed`);
  }
  const g = generate(shaft2, ctx), near = { chuck: null, tail: -1, xout: null }, w = withLimits(g.gcode, parseGcode(g.gcode), near); assert.match(programInLimits(parseGcode(w), near), /past the tailstock limit/);
  assert.equal(withLimits(g.gcode, parseGcode(g.gcode), { chuck: 40, tail: null, xout: null }), g.gcode); assert.equal(withLimits('G0 Z-60\nM2', parseGcode('G0 Z-60\nM2'), { tail: -5 }), 'G0 Z-60\nM2');
}
