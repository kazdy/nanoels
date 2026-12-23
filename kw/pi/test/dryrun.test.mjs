// Dry run: ready programs run clean in a sensible setup, and the classic crashes are caught.
// node test/dryrun.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TEMPLATES, fromTemplate } from '../static/templates.js';
import { generate, DEFAULT_MACHINE } from '../static/gen.js';
import { dryRun, defaultSetup, parseGcode, checkLimits, carriageBodies, prepareBodies, resolveSetup } from '../static/dryrun.js';

const dir = new URL('../static/data/', import.meta.url);
const machine = { ...DEFAULT_MACHINE, ...JSON.parse(readFileSync(new URL('machine-default.json', dir))) };
const tools = JSON.parse(readFileSync(new URL('tools-default.json', dir))).tools;
const materials = JSON.parse(readFileSync(new URL('materials.json', dir))).materials;
const ctx = { machine, tools, materials };

const crashes = (r) => r.events.filter((e) => e.level === 'crash');
let n = 0;
for (const t of TEMPLATES) {
  const p = fromTemplate(t);
  const g = generate(p, ctx);
  assert.equal(g.errors.length, 0, `${t.id}: ${g.errors[0]}`);
  const needZ = Math.max(...g.moves.filter((m) => m.z !== undefined && m.k === 'G1').map((m) => m.z));
  const setup = defaultSetup(p.stock, { needZ, allowance: g.stock.face });
  if (p.stock.d > 60) setup.hold = '4jaw';
  const r = dryRun(g.gcode, setup, { machine, tools });
  assert.deepEqual(crashes(r).map((e) => `${e.text} (line ${e.line})`), [], `${t.id} should run clean`);
  assert.ok(Math.abs(r.stats.time - g.stats.time) < 1e-6, `${t.id}: Part says ${g.stats.time}, Check says ${r.stats.time}`);
  n++;
}

// 1. too little out of the jaws: the program reaches into the chuck
const shaft = generate(fromTemplate(TEMPLATES.find((t) => t.id === 'shaft-thread')), ctx);
let r = dryRun(shaft.gcode, { hold: '3jaw', stockD: 30, stockLen: 60, stickOut: 30, allowance: 1 }, { machine, tools });
const jaw = crashes(r).find((e) => /jaws|chuck/.test(e.text));
assert.ok(jaw, 'short stick-out must hit the jaws');
assert.ok(crashes(r).some((e) => e.code === 'reach'));

// 2. rapid into the bar
r = dryRun('G21 G90 G95\nG97 S500 M3\nG0 X-20 Z-2\nG0 X-10 Z5\nM5\n', { hold: '3jaw', stockD: 30, stockLen: 80, stickOut: 50, allowance: 0 }, { machine, tools });
assert.ok(crashes(r).some((e) => e.code === 'rapid'), 'G0 into the bar');

// 3. facing to the centre between centres: the tool meets the tailstock centre
r = dryRun('G21 G90 G95\nG97 S500 M3\nG0 X-16 Z0\nG1 X0 Z0 F0.1\nG0 X-16 Z-2\nM5\n', { hold: 'centers', stockD: 30, stockLen: 150, stickOut: 0, allowance: 0 }, { machine, tools });
assert.ok(crashes(r).some((e) => /tailstock|centre/.test(e.text)), 'facing into the tailstock centre: ' + JSON.stringify(r.events));

// 4. turning right up to the jaws on a big bar: the tip is fine, but going 1 mm into the jaw face is not
r = dryRun('G21 G90 G95\nG97 S300 M3\nG0 X-31 Z-2\nG1 X-29 Z39 F0.1\nG0 X-31 Z39\nM5\n', { hold: '3jaw', stockD: 60, stockLen: 80, stickOut: 40, allowance: 0 }, { machine, tools });
assert.equal(crashes(r).length, 0, 'turning to 1 mm before the jaws is fine: ' + JSON.stringify(crashes(r)));
r = dryRun('G21 G90 G95\nG97 S300 M3\nG0 X-31 Z-2\nG1 X-29 Z41 F0.1\nG0 X-31 Z41\nM5\n', { hold: '3jaw', stockD: 60, stockLen: 80, stickOut: 40, allowance: 0 }, { machine, tools });
assert.ok(crashes(r).some((e) => /jaws/.test(e.text)), 'into the jaws');

// 5. faceplate Ø200: the saddle wings (101 mm under the axis) pass under, but a big part close to the plate: the
// toolpost base / cross slide reach the plate
r = dryRun('G21 G90 G95\nG97 S200 M3\nG0 X-45 Z-2\nG1 X-44 Z18 F0.1\nG0 X-46 Z18\nM5\n', { hold: 'faceplate', stockD: 90, stockLen: 25, stickOut: 25, allowance: 0 }, { machine, tools });
const fp = crashes(r).find((e) => /faceplate|clamps/.test(e.text));
assert.ok(fp, 'faceplate/clamps reached: ' + JSON.stringify(r.events));

// 6. a real 5 mm deep pass is reported, the ready programs' finishing passes are not
r = dryRun('G21 G90 G95\nG97 S500 M3\nG0 X-10 Z-2\nG1 X-10 Z20 F0.1\nG0 X-17 Z20\nM5\n', { hold: '3jaw', stockD: 30, stockLen: 80, stickOut: 50, allowance: 0 }, { machine, tools });
assert.ok(r.events.some((e) => e.code === 'ap'), 'deep cut reported');
r = dryRun(shaft.gcode, defaultSetup({ d: 30, len: 60 }, { needZ: 60 }), { machine, tools });
assert.ok(!r.events.some((e) => e.code === 'ap'), 'finishing to a shoulder is not a heavy cut');

// 7. quill barely out between centres: the toolpost base reaches the tailstock block; clear with no tailstock
const cen = (o) => dryRun('G21 G90 G95\nG97 S500 M3\nG0 X-16 Z5\nG1 X-14 Z30 F0.1\nG0 X-16 Z30\nM5\n', { hold: 'centers', stockD: 30, stockLen: 200, stickOut: 0, allowance: 0, start: { x: -20, z: 5 }, ...o }, { machine, tools });
assert.ok(crashes(cen({ quillOut: 5 })).some((e) => /tailstock/.test(e.text)), 'short quill');
assert.equal(crashes(cen({ quillOut: 90 })).length, 0, 'long quill is clear: ' + JSON.stringify(crashes(cen({ quillOut: 90 }))));

// 8. tailstock tools and boring bars
const two = (gc, x = {}) => dryRun(gc, { hold: '3jaw', stockD: 40, stockLen: 90, stickOut: 50, allowance: 0, ...x }, { machine, tools });
const boreG = (d, z) => `G21 G90 G95\n(@pause tail id=T24 kind=drill d=14 z=30 out=120)\nM0 (Drill)\n(@pause tool id=T9 kind=bore d=10 nr=0.4)\nM0 (Mount T9)\nG97 S800 M3\nG0 Z-2\nG0 X-6.5\nG0 X-${d / 2}\nG1 X-${d / 2} Z${z} F0.05\nG0 X-6.5 Z${z}\nG0 Z-2\nM5\n`;
assert.deepEqual(crashes(two(boreG(16, 25))), [], 'the bar fits into the drilled hole');
assert.ok(crashes(two(boreG(16, 40))).length, 'deeper than the hole: the bar hits the bottom');
r = two('G21 G90 G95\n(@pause support id=T28 kind=livecentre)\nM0 (Put the centre in)\nG97 S500 M3\nG0 X-21 Z0\nG1 X-1 Z0 F0.1\nG0 X-21 Z0\nM5\n'); assert.ok(crashes(r).some((e) => /centre/.test(e.text)), 'facing into the centre that was put in during the program');
// 9. the live tool has a body: from the side it must not reach into a big shoulder, from the front not into the bar
r = two('G21 G90 G94\n(@pause live pos=axial side=front id=T6 kind=mill d=4)\nM0 (Mount the live tool from the front)\nG0 X-10 Z-2\nG1 X-10 Z25 F100\nG0 X-10 Z-2\n'); assert.ok(crashes(r).some((e) => /Live spindle hits the part/.test(e.text)), 'live spindle into the face: ' + JSON.stringify(r.events));
r = two('G21 G90 G94\n(@pause live pos=radial side=side id=T8 kind=mill d=6)\nM0 (Mount the live tool from the side)\nG0 X-22 Z45\nG1 X-17 Z45 F100\nG0 X-22 Z45\n'); assert.ok(crashes(r).some((e) => /jaws|chuck/.test(e.text)), 'live spindle beside the jaws');

// 10. A1: limits set on the machine, in the coordinates of its display
const okG = 'G21 G90 G95\nG97 S500 M3\nG0 X-21 Z-2\nG0 X-19\nG1 X-19 Z40 F0.1\nG0 X-21\nG0 Z-2\nM5\n';
r = dryRun(okG, { hold: '3jaw', stockD: 40, stockLen: 90, stickOut: 50, allowance: 0 }, { machine, tools, limits: { chuck: 36.8, tail: -60, xout: -70, ok: true } });
assert.deepEqual(crashes(r).map((e) => e.text), ['Goes 3.2 mm behind the chuck limit at line 5']);
assert.deepEqual(checkLimits(parseGcode(okG), { chuck: 45, tail: null, xout: null }), []); assert.match(checkLimits(parseGcode(okG), { chuck: 45, tail: 0, xout: -20 }).map((e) => e.text).join('|'), /2 mm past the tailstock limit at line 3\|Goes 1 mm past the X limit at line 3/);
// 11. A2: the program must run the spindle
r = two('G21 G90 G95\nG0 X-21 Z-2\nG0 X-19\nG1 X-19 Z10 F0.1\n'); assert.ok(crashes(r).some((e) => /never starts it with M3 S/.test(e.text)));
r = two('G21 G90 G95\nG97 S500 M3\nG0 X-21 Z-2\nG0 X-19\nG1 X-19 Z10 F0.1\nM5\nG0 X-21\nG0 Z-2\nG0 X-18.5\nG1 X-18.5 Z10 F0.1\n'); assert.ok(crashes(r).some((e) => /spindle off \(after M5\)/.test(e.text)));

// parser and bodies
const mv = parseGcode('G20 G90\nG0 X-0.5 Z0.1\nM0 (KW T3 Grooving: mount)\nG1 X-0.4 F0.004\n');
assert.equal(mv[0].x, -12.7); assert.equal(mv[2].tool, 'T3'); assert.ok(Math.abs(mv[2].f - 0.1016) < 1e-9);
assert.equal(parseGcode('M0 (KW T01 OD ROUGH: mount tool)')[0].tool, 'T1', 'older programs: CAM T01 is library T1');
assert.equal(parseGcode('(@pause tool id=T3 kind=groove w=2)\nM0 (Mount T3: grooving 2 mm)')[0].info.w, 2);
const b = prepareBodies(carriageBodies(tools[0]));
const slide = b.find((x) => x.id === 'slide');
assert.equal(slide.a1, -1, 'cross slide edge 1.6 mm behind the tip');
const S = resolveSetup({ hold: '3jaw', stockD: 30, stockLen: 80, stickOut: 50, allowance: 1 }, machine);
assert.equal(S.holdFace, 258, 'jaw face at the Fusion chuck front (x 258)');

console.log(`dryrun OK: ${n} ready programs clean, jaws / rapid / tailstock / faceplate crashes caught, shaft ${Math.round(dryRun(shaft.gcode, defaultSetup({ d: 30, len: 50 }), { machine, tools }).stats.time)} s`);
