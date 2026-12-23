// node kw/pi/test/cam.test.mjs : CAM import
import { convertCam } from '../static/cam.js';
import assert from 'node:assert/strict';

// Fusion-like Fanuc turning output (diameter mode, G99, arc, tool change, coolant, G28, cycle)
const fusion = `%
O1001 (WALEK)
N10 G21 G18 G99
N20 G50 S2000
N30 T0101 (CNMG)
N40 G96 S180 M3
N50 M8
N60 G0 X32. Z2.
N70 G1 X24. F0.2
N80 Z-20.
N90 G2 X28. Z-22. I2. K0.
N100 G1 X30. Z-23.
N110 G0 X40.
N120 G28 U0. W0.
N130 T0303
N140 G97 S500 M3
N150 G0 X20. Z2.
N160 G33 Z-15. K1.5
N170 G76 P010060 Q50 R0.02
N180 M5
N190 M30
%`;
const r = convertCam(fusion);
const g = r.gcode.split('\n');
assert.ok(g.includes('G95'), 'G99 -> G95');
assert.ok(g.includes('G50 S2000') && g.some((l) => l.startsWith('G96 S180')));
// X dia 32 -> radius -16, Z+2 (CAM) -> -2 (ELS, zSign +1); after the tool change single axes: X out, Z, X in
{ const i = g.findIndex((l) => l.startsWith('M0 (Mount T1')), mv = g.slice(i).filter((l) => l.startsWith('G0')); assert.deepEqual(mv.slice(0, 3), ['G0 X-21', 'G0 Z-2', 'G0 X-16']); }
assert.ok(g.includes('G1 X-12 Z-2 F0.2'));
assert.ok(g.includes('G1 X-12 Z20 F0.2'), 'Z-20 CAM -> +20 ELS');
const arcLines = r.moves.filter((m) => m.line === 11);
assert.ok(arcLines.length > 3, 'arc linearized');
const end = arcLines[arcLines.length - 1];
assert.ok(Math.abs(end.d - 28) < 1e-6 && Math.abs(end.z - 22) < 1e-6);
// arc stays within radius 2 of center (Z-20, X r14)
for (const m of arcLines) { const dz = m.z - 20, dx = m.d / 2 - 14; assert.ok(Math.abs(Math.hypot(dz, dx) - 2) < 0.01, `${m.z} ${m.d}`); }
assert.ok(g.some((l) => l.startsWith('M0 (Mount T1')) && g.some((l) => l.startsWith('M0 (Mount T3')));
for (const l of g.filter((q) => q.startsWith('M0'))) assert.ok(l.length < 126 && /START\)$/.test(l), l);
{ const i = g.findIndex((l) => l.startsWith('M0 (Mount T3')); assert.deepEqual(g.slice(i - 4, i - 1), ['M5', 'G0 X-60', 'G0 Z-60'], 'spindle off and away before a tool change'); }
// boring: Z in front of the face first, only then X, only then into the hole; leaving: Z out before X
{ const b = convertCam('G21 G18 G99\nT0505 (BORING BAR)\nG97 S500 M3\nG0 X10. Z-3.\nG1 Z-10. F0.1\nX8.\nG0 Z2.\nT0101 (OD)\nG0 X30. Z2.\nG1 Z-5.').gcode.split('\n'), i = b.findIndex((l) => l.startsWith('M0 (Mount T5')), j = b.findIndex((l) => l.startsWith('M0 (Mount T1')); assert.deepEqual(b.slice(i).filter((l) => l.startsWith('G0')).slice(0, 3), ['G0 Z-2', 'G0 X-5', 'G0 Z3']); assert.match(b[j - 3], /^G0 Z-60/); assert.match(b[j - 2], /^G0 X-/); }
assert.ok(g.includes('G32 Z15 F1.5'), 'G33 K -> G32 F');
assert.equal(r.report.ok, false, 'G28 and G76 block');
assert.ok(r.report.blocking.some((b) => /G28/.test(b.text)) && r.report.blocking.some((b) => /G76/.test(b.text)));
assert.ok(Object.keys(r.report.dropped).some((k) => k.startsWith('M8')));
// A2: in PROGRAM the ELS turns the spindle on M3 only, so an import says when it is missing
{ const no = convertCam('G21 G18 G95\nG0 X30 Z2\nG1 X28 Z-10 F0.1\nM30').report.warnings.map((w) => w.text).join(); assert.match(no, /never starts the spindle/); assert.ok(!/never starts/.test(r.report.warnings.map((w) => w.text).join()));
  const late = convertCam('G21 G18 G95\nG97 S500 M3\nG0 X30 Z2\nG1 X28 Z-10 F0.1\nM5\nG0 X30 Z2\nG1 X26 Z-10 F0.1\nM30').report.warnings.find((w) => w.code === 'spindle'); assert.equal(late.line, 7); assert.ok(convertCam('G96 S180 M4\nG50 S1500\nM5').gcode.includes('M4')); }
// LinuxCNC radius mode G8 + R arcs, G83 peck, C axis
const lcnc = `G21 G18 G8 G94
G0 X10 Z1
G1 X10 Z-5 F100
G3 X12 Z-7 R2
G0 X0 Z5
G83 X0 Z-10 R1 Q3 F50
G0 C90
M2`;
const r2 = convertCam(lcnc);
assert.equal(r2.report.ok, true, JSON.stringify(r2.report.blocking));
assert.ok(r2.gcode.includes('G0 X-10 Z-1'));
assert.ok(r2.gcode.includes('G0 Y90 F1800'));
const peck = r2.gcode.split('\n').filter((l) => l.startsWith('G1 X0 '));
assert.ok(peck.length >= 3, 'G83 pecks expanded');
const arc2 = r2.moves.filter((m) => m.line === 4);
for (const m of arc2) { const dz = m.z - 7, dx = m.d / 2 - 10; assert.ok(Math.abs(Math.hypot(dz, dx) - 2) < 0.01 || Math.abs(Math.hypot(m.z - 5, m.d / 2 - 12) - 2) < 0.01); }
console.log(`OK: fusion ${r.gcode.split('\n').length} lines, ${r.report.blocking.length} blocking, ${Object.keys(r.report.converted).length} converted kinds; linuxcnc ok`);
