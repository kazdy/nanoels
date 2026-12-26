// the top speed of a program: worked out by gen.js, or lowered in the text of any other G-code and raised again
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { speedsOf, capText, uncapped, rangeText } from '../static/speed.js';
import { generate } from '../static/gen.js';
const data = (f) => JSON.parse(fs.readFileSync(new URL(`../static/data/${f}.json`, import.meta.url))), list = (q) => (Array.isArray(q) ? q : q.materials || q.tools);
let n = 0; const ok = (c, t) => { n++; assert.ok(c, t); }, eq = (...q) => { n++; assert.deepEqual(...q); };
const cam = 'G21 G90 G95\nG97 S1800 M3\nG0 X30 Z2 (S9999 in a note)\nG1 Z-10 F0.1\nS600\nG1 X40\nM5\nG84.1 Z10 S150\nM2';
eq([speedsOf(cam).lo, speedsOf(cam).hi, speedsOf(cam).perMin], [600, 1800, false]); eq(rangeText(speedsOf(cam)), '600 to 1800 rpm');
const low = capText(cam, 1000); eq([speedsOf(low).lo, speedsOf(low).hi, speedsOf(low).set], [600, 1000, true]); ok(low.includes('G84.1 Z10 S150') && low.includes('(S9999 in a note)')); eq(uncapped(low), cam); eq(uncapped(capText(low, 500)), cam); eq(capText(low, 1500), capText(cam, 1500));
const css = 'G21 G95\nG96 S180 M3\nG1 X10 F0.1\nG97 S900\nM2', c2 = capText(css, 800); ok(/G50 S800 \(TOP SET\)\nG96 S180 M3/.test(c2)); ok(c2.includes('S800 (TOP WAS S900)')); eq(uncapped(c2), css);
const g50 = 'G50 S1500\nG96 S180 M3\nM2'; ok(capText(g50, 700).startsWith('G50 S700 (TOP WAS S1500)\nG96 S180')); eq(uncapped(capText(g50, 700)), g50);
ok(speedsOf('G94\nM3 S500\nG1 Z5 F100').perMin); ok(!speedsOf('G94\nM5\nG1 Z5 F100').perMin); ok(!speedsOf('G94\nM3 S500\nG0 Z5\nG95\nG1 Z8 F0.1').perMin);
// a part made here: LIGHT, HEAVY and typed numbers, spring passes
const machine = data('machine-default'), ctx = { machine, materials: list(data('materials')), tools: list(data('tools-default')) }, T = ctx.tools.find((t) => t.kind === 'turn').id;
const make = (cut, more = []) => { const p = { name: 'a', material: 'c45', cut, stock: { d: 30, len: 60 }, ops: [{ op: 'contour', tool: T, p: {}, points: [{ d: 20, z: 15 }, { d: 26, z: 30 }] }, ...more] }, r = generate(p, ctx); eq(r.errors, []); return { ...p.ops[0]._resolved, ...speedsOf(r.gcode), t: r.stats.timeMin, g: r.gcode }; };
const N = make(), Li = make({ level: 'LIGHT' }), He = make({ level: 'HEAVY' }); ok(Li.f < N.f && N.f < He.f, 'feed'); ok(Li.doc < N.doc && N.doc <= He.doc, `depth ${Li.doc} ${N.doc} ${He.doc}`); ok(Li.lo < N.lo && N.lo <= He.lo && He.hi <= machine.spindle.maxRpm, 'speed'); ok(He.doc <= 2, 'the ELS lets it through');
const own = make({ rpm: 700, f: 0.1, ff: 0.04, doc: 0.5 }); eq([own.lo, own.hi, own.f, own.ff, own.doc], [700, 700, 0.1, 0.04, 0.5]); ok(own.t > N.t); eq(make({ rpm: 1900 }).lo, 1900); eq(make({ rpm: 9000 }).hi, machine.spindle.maxRpm);
const count = (g) => (g.match(/^G1/gm) || []).length, one = make({ spring: 1 }), two = make({ spring: 2 }); ok(count(one.g) > count(N.g)); eq(count(two.g) - count(one.g), count(one.g) - count(N.g)); eq([one.f, one.doc, one.hi], [N.f, N.doc, N.hi]);
ok(/too much for the spindle/.test(generate({ name: 'a', material: 'c45', cut: { doc: 2 }, stock: { d: 30, len: 60 }, ops: [{ op: 'contour', tool: T, p: {}, points: [{ d: 20, z: 15 }, { d: 26, z: 30 }] }] }, ctx).warnings.join()));
eq(make({}).g, N.g); console.log(`${n} checks ok`);
