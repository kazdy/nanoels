// The editor of G-code marks what the ELS would stop at, and nothing of what the programs made here contain
import fs from 'node:fs'; import assert from 'node:assert';
import { checkLine, checkLines, upper } from '../static/gcodecheck.js'; import { generate } from '../static/gen.js'; import { TEMPLATES, fromTemplate } from '../static/templates.js'; import { capText } from '../static/speed.js';
const data = (n) => JSON.parse(fs.readFileSync(new URL(`../static/data/${n}.json`, import.meta.url))), list = (q) => (Array.isArray(q) ? q : q.tools || q.materials); let n = 0; const eq = (a, b, t) => { assert.deepStrictEqual(a, b, t); n++; };
const ctx = { machine: data('machine-default'), materials: list(data('materials')), tools: list(data('tools-default')) };
for (const t of TEMPLATES) { const g = generate(fromTemplate(t), ctx).gcode; eq([...checkLines(g, { maxRpm: ctx.machine.spindle.maxRpm })], [], t.id); eq([...checkLines(capText(g, 700))], [], t.id); }
for (const l of ['', '(comment)', 'G1 X-10 Z5 F0.1', 'N10 G0 X-5', 'X-3.5 Z.5', 'G97 S800 M3', 'G84.1 P2 Q0.5 R10 S60 K-1', 'g1 x-4 ; note', 'T2', 'M30', 'G96 S3000']) eq(checkLine(l, 2000), '', l);
for (const [l, w] of [['G2 X-1 Z1 R1', 'G2 is not supported'], ['G71 U1', 'G71 is not supported'], ['M8', 'M8 is not supported'], ['G1 X', 'X needs a number'], ['G1 X-1 R2', 'R is not supported'], ['G1 X--4', 'not understood: X--4'], ['M0 (stop', 'the comment is not closed: )'], ['G32 Z10', 'G32 needs F, the pitch'], ['S2500 M3', 'the lathe turns 2000 rpm at most'], ['G1 Z5 F0', 'F must be more than 0'], ['G1 X-1,5', 'not understood: ,']]) assert.ok(checkLine(l, 2000).startsWith(w.slice(0, 14)), `${l}: ${checkLine(l, 2000)}`), n++;
eq(upper('g1 x-4 (Mount t2) f.1 '), 'G1 X-4 (Mount t2) F.1'); console.log(`${n} checks ok`);
