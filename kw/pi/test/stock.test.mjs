// node kw/pi/test/stock.test.mjs : material removal model
import { generate } from '../static/gen.js';
import { simulate, readProgram, Player, findPause, StockModel } from '../static/stock.js';
import { dryRun, defaultSetup } from '../static/dryrun.js';
import { convertCam } from '../static/cam.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const rd = (f) => JSON.parse(fs.readFileSync(new URL('../static/data/' + f, import.meta.url)));
const ctx = { machine: rd('machine-default.json'), materials: rd('materials.json').materials, tools: rd('tools-default.json').tools };
const shaft = { name: 'shaft', material: 'c45', stock: { d: 30, len: 60 }, ops: [
  { op: 'face', tool: 'T1', p: { depth: 1 } },
  { op: 'contour', tool: 'T1', p: {}, points: [{ d: 16, z: 0 }, { d: 16, z: 15 }, { d: 24, z: 15 }, { d: 24, z: 40 }, { d: 30, z: 40 }] },
  { op: 'groove', tool: 'T3', p: { d: 24, dg: 21, z: 35, w: 3 } },
  { op: 'thread', tool: 'T4', p: { d: 16, p: 2, len: 13 } },
] };
const r = generate(shaft, ctx);
assert.deepEqual(r.errors, []);
const m = simulate(r, shaft);
const near = (a, b, t = 0.06) => assert.ok(Math.abs(a - b) <= t, `${a} vs ${b}`);
near(m.rAt(-0.5), 0);           // faced
near(m.rAt(5), 8);              // Ø16
near(m.rAt(25), 12);            // Ø24
near(m.rAt(33.5), 10.5);        // groove bottom Ø21 (left wall at 35, width 3)
near(m.rAt(50), 15);            // stock
assert.equal(m.threads.length, 1); near(m.threads[0].dMinor, 16 - 2 * (0.7578 * 2 - 0.05), 0.02);   // T4 has a sharp tip
// partial simulation: after only facing the OD is untouched
const part = simulate(r, shaft, r.moves.findIndex((mv) => mv.op === 1));
near(part.rAt(5), 15); near(part.rAt(-0.5), 0);
// facing leaves no nub in the centre
assert.equal(part.rAt(-0.05), 0);
// live tool: hex flats, cross holes, keyway, face holes
const live = { name: 'b', material: 's235', stock: { d: 20, len: 40 }, ops: [
  { op: 'flats', tool: 'TM', p: { af: 17, n: 6, z0: 0, z1: 8 } },
  { op: 'drillRadial', tool: 'T7', p: { d: 20, z: 20, n: 2, depth: 0 } },
  { op: 'keyway', tool: 'T6', p: { d: 20, z0: 25, z1: 35, t: 2 } },
  { op: 'drillFace', tool: 'T7', p: { pcd: 0, n: 1, depth: 5 } },
] };
const tools = [...ctx.tools, { id: 'TM', name: 'mill 12', kind: 'mill', material: 'carbide', dia: 12, flutes: 3 }];
const r2 = generate(live, { ...ctx, tools });
assert.deepEqual(r2.errors, [], r2.errors.join());
const m2 = simulate(r2, live);
near(m2.radius(4, r2.flats.a0), 8.5);                    // across flats 17
near(m2.radius(4, r2.flats.a0 + 30), 8.5 / Math.cos(Math.PI / 6), 0.01); // hex corner (across corners 19.6)
assert.equal(m2.radialHoles.length, 2, JSON.stringify(m2.radialHoles));
assert.ok(m2.radius(20, m2.radialHoles[0].c) < 1);        // through hole
assert.equal(m2.keyways.length, 1); near(m2.radius(30, m2.keyways[0].c), 8);
assert.equal(m2.faceHoles.length, 1); assert.ok(m2.faceMark(0.5, 0));

// ---------------------------------------------------------------- reading a program for the live drawing
const rd1 = readProgram(r.gcode, { machine: ctx.machine });              // without the tool library: everything is in the tags
near(rd1.model().rAt(33.5), 10.5); near(rd1.model().rAt(5), 8); assert.equal(rd1.threads.length, 1);
assert.deepEqual([rd1.bar.d, rd1.bar.len, rd1.bar.face], [30, 60, 1]);
assert.deepEqual(rd1.ops.map((o) => o.name), ['Face', 'Turn', 'Groove', 'Thread']);
assert.ok(rd1.final.length < 24, `simple contour: ${rd1.final.length} points`);
near(rd1.time, r.stats.time, 1e-6); near(dryRun(r.gcode, { ...defaultSetup({ d: 30, len: 60 }, { needZ: 60 }), allowance: 1 }, ctx).stats.time, r.stats.time, 1e-6);   // one time everywhere
// following the machine: positions along the real path, only a few of them, with gaps
const pl = new Player(rd1), full = rd1.path; let k0 = 0;
for (let i = 0; i < full.length; i++) { const s = full[i]; if (i % 3 === 1 && s.kind === 'rapid') continue; const f = 0.5 + (i % 5) / 10; pl.follow({ x: -(s.x0 + (s.x1 - s.x0) * f), z: s.z0 + (s.z1 - s.z0) * f, progress: s.line / rd1.lines }); assert.ok(pl.at >= k0, 'never back'); assert.ok(Math.abs(pl.at - i) <= 2, `at ${pl.at}, real ${i}`); k0 = pl.at; }
near(pl.model.rAt(5), 8); near(pl.model.rAt(33.5), 10.5);
pl.seek(0); near(pl.model.rAt(5), 15); pl.time(rd1.time); near(pl.model.rAt(5), 8);
assert.equal(findPause(rd1, `Pause: ${rd1.pauses[1].text.slice(0, 40)}...`).id, 'T3'); assert.equal(findPause(rd1, 'Ready'), null);
// a CAM file, tools only known from the comments
const cam = convertCam('G21 G18 G99\nT0101 (OD ROUGH)\nG97 S800 M3\nG0 X32. Z2.\nG1 X24. F0.2\nZ-20.\nX32.\nG0 X40. Z5.\nT0505 (BORING BAR)\nG97 S600 M3\nG0 X10. Z2.\nG1 Z-10. F0.1\nX8.\nG0 Z2.\nM30'), rc = readProgram(cam.gcode);
assert.ok(rc.guessed); near(rc.bar.d, 25, 8); near(rc.model().rAt(10), 12); near(rc.model().riAt(5), 5);
// speed: 10 000 lines
let big = 'G21 G90 G18\nG95\nG97 S900 M3\nG0 X-31 Z-2\n'; for (let i = 0; i < 5000; i++) big += `G1 X-${(30 - i * 0.004).toFixed(3)} Z${(i % 2 ? 0 : 60)} F0.2\nG0 X-31 Z-2\n`;
const t0 = performance.now(), rb = readProgram(big); assert.ok(performance.now() - t0 < 2500 && rb.path.length > 9000, `${performance.now() - t0} ms`);
// tailstock: drill with its point, centre drill cone
const h1 = new StockModel({ d: 30, len: 60 }); h1.hole({ kind: 'drill', d: 10, z: 20 }); near(h1.riAt(10), 5); near(h1.riAt(21.5), 2.5, 0.2); near(h1.riAt(24), 0);
console.log(`stock OK: ${m.n} cells, ${m2.radialHoles.length} cross holes, keyway ${m2.keyways[0].z0}-${m2.keyways[0].z1}`);
