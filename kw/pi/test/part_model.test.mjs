// node kw/pi/test/part_model.test.mjs : the one part (part-model.js): bar straight or with a shape, every kind of cut, a new zero, keeping it
import assert from 'node:assert/strict';
import { PartModel, taperOf } from '../static/part-model.js';
import { readProgram, Player } from '../static/stock.js';
import { passLeft } from '../static/threads.js';
const near = (a, b, e, w) => assert.ok(Math.abs(a - b) <= e, `${w}: ${a}, expected ${b}`), part = (o) => new PartModel().setBar(o);
const G = (o) => ({ mode: 4, out: true, xs: 15, xe: 12.5, zs: -2, ze: 30, D: 2.5, w: 2, left: true, face: 0, z0: -2, z1: 30, taper: 0, ...o }), st = (x, z) => ({ x: { pos: -x }, z: { pos: z } });
const run = (p, g, n = 1, fin = 0) => { p.begin(g); p.missed(n, (i) => passLeft(g.mode, i, n, g.D, fin)); p.end(); return p; };

// nobody said anything: no Ø, nothing claimed
let p = new PartModel(); assert.equal(p.at(10), 0); assert.equal(p.max(), 0); assert.equal(p.bored(), 0); assert.equal(p.faceZ(), 0); assert.equal(p.shoulder(), null); assert.equal(p.view({ R: 20 }).rAt(5), 20, 'the drawing says how thick'); assert.equal(p.view({ R: 20 }).rAt(-1), 0);
// a straight bar
p = part({ d: 30 }); assert.equal(p.at(), 30); assert.equal(p.at(-50), 30); p.setBar({ face: -4 }); assert.equal(p.faceZ(), -4); assert.equal(p.rAt(-3), 15); assert.equal(p.rAt(-5), 0);
// the owner: Ø25 x 30 on a Ø30 bar; the shoulder and both Ø are known afterwards, at the exact Z
run(p = part({ d: 30 }), G()); assert.equal(p.at(10), 25); assert.equal(p.at(30), 25); assert.equal(p.at(31), 30); assert.deepEqual(p.shoulder(), { z: 30, d0: 25, d1: 30 }); assert.equal(p.max(0, 30), 25); assert.equal(p.max(0, 31), 30);
run(p = part({ d: 30 }), G({ ze: 30.017, z1: 30.017 })); assert.equal(p.shoulder().z, 30.017, 'not rounded to a cell');
// followed by the position of the tool, pass by pass, the same result
p = part({ d: 30 }); p.begin(G()); for (const x of [14, 13, 12.5]) { for (let z = -2; z <= 30; z += 2.9) p.follow(st(x, z)); p.follow(st(x, 30)); p.follow(st(x + 0.5, 20)); p.follow(st(16, -2)); } p.end(); assert.equal(p.at(3), 25); assert.equal(p.shoulder().z, 30);
// then a groove at the shoulder: the blade shows its chuck-side edge. The end of a thread is known
run(p, G({ mode: 6, xs: 12.5, xe: 10, zs: 30, ze: 30, z0: 0, z1: 33 })); assert.deepEqual(p.grooves(), [{ z0: 28, z1: 30, d: 20, wide: 25 }]); assert.equal(p.at(27), 25); assert.equal(p.at(29), 20);
// a thread on it is drawn everywhere and goes when its Ø is turned away
p.begin(G({ mode: 7, xs: 12, xe: 10.16, ze: 29, pitch: 3, D: 1.84 })); p.missed(2, (i) => passLeft(7, i, 5, 1, 0)); assert.ok(p.run.depth > 0.4 && p.run.depth < 0.8); p.missed(5, () => 0); p.end(); assert.equal(p.liveThreads().length, 1); near(p.liveThreads()[0].root, 20.32, 1e-6, 'root'); assert.equal(p.liveThreads()[0].z0, 0);
run(p, G({ xs: 12.5, xe: 9, ze: 29, D: 3.5 })); assert.equal(p.liveThreads().length, 0);
// a left hand thread starts at the chuck side
p = part({ d: 24 }); run(p, G({ mode: 7, xs: 12, xe: 10.2, zs: 25, ze: -5, z0: -5, z1: 25, pitch: 3, hand: true, D: 1.8 })); assert.deepEqual([p.liveThreads()[0].z0, p.liveThreads()[0].z1, p.liveThreads()[0].left], [0, 25, true]);
// facing: the end is gone, the part begins there, and a bar of unknown Ø takes what the job said
p = new PartModel(); run(p, G({ mode: 5, xs: 20, xe: 0, zs: -2, ze: 1, face: -2, z1: 1, D: 3 }), 3); assert.equal(p.faceZ(), 1); assert.equal(p.at(5), 40); assert.ok(p.seen); assert.equal(p.rAt(0.5), 0);
// the operator says that the bar begins further out: he is right
p.setBar({ face: 0 }); assert.equal(p.faceZ(), 0); assert.equal(p.rAt(0.5), 20);
// a hole: unknown before Bore, then known, wider where it was bored
p = part({ d: 50 }); run(p, G({ out: false, xs: 10, xe: 14, ze: 20, z1: 20, D: 4 }), 4); assert.equal(p.wall(5), 28); assert.equal(p.wall(25), 20); assert.equal(p.bored(0, 20), 28); assert.equal(p.at(5), 50);
// taper: outside, small end at the face
p = part({ d: 40 }); run(p, G({ mode: 3, xs: 20, xe: 10, zs: 0, ze: 40, z0: 0, z1: 40, taper: 0.125, D: 10 })); near(p.at(20), 25, 0.05, 'half way'); { const t = p.taper(); near(t.cone, 0.25, 1e-3, 'cone'); near(t.d0, 20, 0.05, 'small end'); assert.ok(t.grows); }

// another Ø or start of the bar: what was cut stays cut, only fresh() clears it
run(p = part({ d: 30 }), G()); p.setBar({ d: 32 }); assert.equal(p.at(10), 25); assert.equal(p.at(40), 32); p.setBar({ d: 24 }); assert.equal(p.at(10), 24, 'the bar was thinner than that'); p.setBar({ d: 30, face: -3 }); assert.equal(p.at(-2), 30);
p.fresh({ keepBar: true }); assert.equal(p.at(10), 30); assert.equal(p.touched, false); p.fresh(); assert.equal(p.d, 0);
p = new PartModel(); run(p, G()); assert.equal(p.d, 30); p.fresh({ keepBar: true }); assert.equal(p.d, 0, 'a Ø that only a job said does not outlive the part');
// a new zero: the metal stays where it is, twice and back
run(p = part({ d: 30 }), G()); p.shift(-30); assert.equal(p.shoulder().z, 0); assert.equal(p.faceZ(), -30); assert.equal(p.at(-10), 25); p.shift(100.3); near(p.shoulder().z, 100.3, 1e-6, 'shoulder'); p.shift(-70.3); near(p.shoulder().z, 30, 1e-6, 'back'); assert.equal(p.at(10), 25);
// far away from the first cells
p = part({ d: 30 }); run(p, G({ zs: 180, ze: 260, z1: 260 })); assert.equal(p.at(200), 25); assert.equal(p.at(270), 30); assert.equal(p.at(0), 30); p.shift(-300); p.setBar({ face: -400 }); assert.equal(p.at(-390), 30); assert.equal(p.at(-100), 25);

// measured Ø: the drawn cylinder follows, the raw bar too, a groove beside it does not
run(p = part({ d: 30 }), G()); assert.ok(p.measured(10, 25.04)); near(p.at(29), 25.04, 1e-3, 'measured'); assert.equal(p.at(31), 30); p.measured(40, 30.1); near(p.at(35), 30.1, 1e-3, 'bar'); near(p.at(10), 25.04, 1e-3, 'not the turned part');

// an existing taper, given by two touches: Ø20 at Z 5, Ø24 at Z 45 = 1 : 10, the line goes on to the face and up to the bar
let t = taperOf({ z: 45, d: 24 }, { z: 5, d: 20 }); near(t.cone, 0.1, 1e-9, 'cone'); near(t.half, 2.8624, 1e-3, 'half angle'); assert.ok(t.grows); assert.equal(taperOf({ z: 1, d: 20 }, { z: 9, d: 20 }), null); assert.equal(taperOf({ z: 1, d: 20 }, { z: 1, d: 25 }), null);
p = part({ d: 30, shape: { inside: false, pts: [[5, 20], [45, 24]] } }); near(p.at(0.05), 19.5, 0.02, 'at the face'); near(p.at(25), 22, 0.01, 'between'); near(p.at(85), 28, 0.01, 'goes on'); assert.equal(p.at(110), 30, 'the bar behind it'); { const q = p.taper(); near(q.cone, 0.1, 1e-9, 'exact'); near(q.d0, 19.5, 1e-6, 'exact Ø at the face'); assert.equal(q.z0, 0); near(q.z1, 105, 0.3, 'where it ends'); }
run(p, G({ mode: 3, xs: 15, xe: 9.5, zs: 0, ze: 105, z0: 0, z1: 105, taper: 0.05, D: 5.5 })); near(p.at(25), 21.5, 0.01, 'Ø 0.5 off, parallel'); p.setBar({ d: 28 }); near(p.at(25), 21.5, 0.01, 'still cut'); near(p.at(101), 28, 0.01, 'bar');
p = part({ d: 50, shape: { inside: true, pts: [[0, 30], [40, 26]] } }); near(p.wall(20), 28, 0.01, 'hole'); assert.equal(p.taper(true).grows, false); assert.equal(p.at(20), 50);

// by hand: a turning tool, a blade (its Z is the chuck-side edge), a jump is no motion, tool in the air of an unknown bar claims nothing
p = part({ d: 30 }); p.setTool({ kind: 'turn' }); p.hand(-14, -5); for (let z = -4; z <= 12; z += 1) p.hand(-14, z); assert.equal(p.at(8), 28); assert.equal(p.at(14), 30); assert.ok(p.touched); p.hand(-5, 13); p.hand(-5, 30); assert.equal(p.at(25), 30, 'a jump');
p = part({ d: 25 }); p.setTool({ kind: 'groove', width: 2 }); for (let x = 14; x >= 8; x -= 0.5) p.hand(-x, 20); near(p.grooves()[0].z0, 18, 0.11, 'blade'); near(p.grooves()[0].z1, 20, 0.11, 'blade'); assert.equal(p.grooves()[0].d, 16);
p = new PartModel(); p.setTool({ kind: 'turn' }); for (let z = 0; z < 20; z++) p.hand(-14, z); assert.equal(p.at(5), 0);
// after a new zero the next status is not a motion
p = part({ d: 30 }); p.setTool({ kind: 'turn' }); p.hand(-10, -3); p.shift(5); p.hand(-10, 2); assert.equal(p.at(3), 30); p.hand(-10, 8); assert.equal(p.at(7), 20);

// a program cuts in the same part, on top of what was there; the bar comes from it when nobody gave one
const NC = '(@part d=30 len=60 face=1 mat=c45)\n(@pause tool id=T1 kind=turn nr=0)\nM0 (T1)\nM3 S500\nG0 X-16 Z-1\nG1 X-13 F0.1\nG1 Z20\nG0 X-17\nG0 Z-2\nG0 X-11\nG1 Z10\nG0 X-18\n';
let rd = readProgram(NC); p = new PartModel(); p.program(rd); let pl = new Player(rd, () => p.ready(rd)); assert.equal(pl.model, p); pl.seek(rd.path.length - 1); assert.equal(p.at(5), 22); assert.equal(p.at(15), 26); assert.equal(p.at(25), 30); assert.equal(p.faceZ(), -1);
pl.seek(0, 0); assert.equal(p.at(5), 22, 'back to its beginning: the metal stays gone');
run(p = part({ d: 28 }), G({ xs: 14, xe: 10, ze: 6, D: 4 })); p.program(rd); pl = new Player(rd, () => p.ready(rd)); pl.seek(rd.path.length - 1); assert.equal(p.at(3), 20, 'was thinner before'); assert.equal(p.at(8), 22); assert.equal(p.at(25), 28, 'the bar that the operator gave');

// kept as text and back: every cut, thread and the bar; as a snapshot for UNDO, also moved
run(p = part({ d: 30, face: -1 }), G()); run(p, G({ mode: 7, xs: 12, xe: 10.2, ze: 25, pitch: 3, D: 1.8 })); const text = p.pack(), q = new PartModel(); assert.ok(q.unpack(text)); assert.ok(text.length < 1500, `short: ${text.length}`); assert.equal(q.at(10), 25); assert.equal(q.shoulder().z, 30); assert.equal(q.face, -1); assert.deepEqual(q.liveThreads(), p.liveThreads()); assert.equal(q.unpack('{'), false); assert.equal(q.unpack(null), false);
const S = p.snap(); p.fresh(); assert.equal(p.touched, false); PartModel.moved(S, 10); p.restore(S); assert.equal(p.shoulder().z, 40); assert.equal(p.face, 9); assert.equal(p.liveThreads()[0].z1, 35);
// one drawing object for one question, its rev follows the part
{ const v = p.view({ R: 20 }), rev = v.rev; assert.equal(p.view({ R: 20 }), v); run(p, G({ xs: 12.5, xe: 11, ze: 20, D: 1.5 })); assert.ok(v.rev > rev); assert.equal(v.rAt(15), 11); assert.ok(p.view({ len: 60 }).zAt(p.view({ len: 60 }).n - 1) <= 60.06); }
// measured by the operator: the metal follows the Ø that is right. The bar, a turned place, a hole; an edge or another place stays
p = part({ d: 30 }); assert.equal(p.measured(10, 29.9), true); assert.equal(p.at(10), 29.9); run(p, G({ xs: 15, xe: 12, ze: 30, z1: 30, D: 3 }), 3); assert.equal(p.at(10), 24); assert.equal(p.measured(10, 24.06), true); assert.ok(Math.abs(p.at(1) - 24.06) < 2e-3 && Math.abs(p.at(29) - 24.06) < 2e-3); assert.equal(p.at(31), 29.9); assert.equal(p.measured(10, 20), false);
assert.equal(p.corrected(-3, 24.06, 24), true); assert.equal(p.at(10), 24); assert.equal(p.corrected(-3, 27, 26.5), false); assert.equal(p.at(10), 24);      // the tool stands in front of the part: what was cut at this readout
// a tap and a die: the thread grows with every turn and stays one thread, the hole goes with it
p = part({ d: 30 }); for (const z of [1, 4, 12]) p.tapped({ kind: 'tap', d: 8, p: 1.25, z, drill: 6.8 }); assert.equal(p.threads.length, 1); assert.equal(p.threads[0].zEnd, 12); assert.ok(Math.abs(p.wall(5) - 6.8) < 1e-3); assert.equal(p.wall(20), 0); assert.equal(p.liveThreads().length, 1);
p = new PartModel(); p.tapped({ kind: 'die', d: 10, p: 1.5, z: 9, drill: 9.8 }); assert.ok(Math.abs(p.at(3) - 9.8) < 1e-3); assert.equal(p.liveThreads().length, 1); assert.equal(p.liveThreads()[0].inside, false);
// a part that was cut never gets metal by itself: points far out (reachTo) move the start of an uncut bar only. The owner's pin Ø6.5, turned by driving
p = part({ d: 25.516 }); assert.equal(p.reachTo([-34.312, -20]), true); assert.equal(p.faceZ(), -34.312); near(p.rAt(-30), 25.516 / 2, 1e-4, 'metal'); assert.equal(p.reachTo([-5]), true); assert.equal(p.faceZ(), -5, 'an uncut bar follows its points'); assert.equal(p.reachTo([-5]), false); assert.equal(p.metalFront(), null, 'nobody knows where the metal begins');
p = part({ d: 25.516, face: -2 }); assert.equal(p.reachTo([-9]), false); assert.equal(p.faceZ(), -2, 'a start that the operator gave stays'); assert.equal(p.metalFront(), -2);
p = part({ d: 25.516 }); p.setTool({ kind: 'turn' }); p.hand(-14, -4); for (let x = 13; x >= 3.25; x -= 1) p.hand(-x, -4); p.hand(-3.25, -4); for (let z = -3; z <= 21; z += 1) p.hand(-3.25, z); p.hand(-3.25, 21.071); for (let x = 4.25; x >= 0; x -= 1) p.hand(-Math.max(0, x - 1), 21.071); for (let x = 12; x >= 0; x -= 2) p.hand(-x, -4); for (let z = -3; z <= 1.478; z += 0.5) p.hand(0, z); p.hand(0, 1.478);
assert.ok(p.touched); near(p.faceZ(), 1.478, 0.06, 'the pin was faced'); const was = p.faceZ(), meta = p.at(10);
assert.equal(p.reachTo([-3.56, -81.734]), false); assert.equal(p.faceZ(), was, 'metal still begins where it did'); assert.equal(p.rAt(-3), 0, 'no new metal in front of the pin'); assert.equal(p.at(10), meta); assert.equal(p.metalFront(), was);
p.setBar({ face: -3.56 }); assert.equal(p.faceZ(), -3.56, 'a start that the operator types still works on a part that was cut'); near(p.rAt(-3), 25.516 / 2, 1e-4, 'metal');
console.log('part model OK');
