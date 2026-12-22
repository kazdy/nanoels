// node kw/pi/test/stock.test.mjs : material removal model
import { generate } from '../static/gen.js';
import { simulate } from '../static/stock.js';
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
assert.equal(m.threads.length, 1); near(m.threads[0].dMinor, 16 - 2 * 0.6134 * 2, 0.05);
// partial simulation: after only facing the OD is untouched
const part = simulate(r, shaft, r.moves.findIndex((mv) => mv.op === 1));
near(part.rAt(5), 15); near(part.rAt(-0.5), 0);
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
console.log(`stock OK: ${m.n} cells, ${m2.radialHoles.length} cross holes, keyway ${m2.keyways[0].z0}-${m2.keyways[0].z1}`);
