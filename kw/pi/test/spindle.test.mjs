// RESET / STOP / F-0-R / JOG rules of the spindle on the simulator (firmware: kw/sim/spindle_test.cpp). node kw/pi/test/spindle.test.mjs
const { H5Sim, B } = await import('../static/h5sim.js');
import assert from 'node:assert/strict';
const s = new H5Sim(); const w = (ms) => new Promise((r) => setTimeout(r, ms)); s.setPot(0.5); s.mode = 0;
const spin = async () => { await w(500); return Math.round(s.rpm); };
const reset = () => s.machineReset();
for (const auto of [true, false]) {
  s.setSpindleAuto(auto); s.setSpindleSwitch(0); s.on = false; assert.equal(await spin(), 0); reset(); assert.equal(await spin(), 0, 'RESET at 0');
  s.setSpindleSwitch(1); assert.equal(await spin(), 0, 'F alone'); s.panel(B.ON); s.keypad('#'); assert.equal(await spin(), 0, 'cycle START never runs the spindle'); s.panel(B.OFF); s.setup = 0;
  reset(); assert.ok(await spin() > 300); s.spindleStop(); assert.equal(await spin(), 0); for (const v of [0, -1, 0, 1]) { s.setSpindleSwitch(v); assert.equal(await spin(), 0, `F/0/R ${v} after stop`); }
  s.setSpindleJog(1); assert.equal(await spin(), 0, 'no jog after STOP'); s.setSpindleJog(0);
  reset(); assert.ok(await spin() > 300); s.setSpindleSwitch(-1); assert.equal(await spin(), 0, 'reversal stops'); reset(); assert.ok(await spin() < -300);
  s.setEstop(true); assert.equal(await spin(), 0); reset(); assert.equal(await spin(), 0, 'first RESET only arms'); reset(); assert.ok(await spin() < -300);
  s.setSpindleSwitch(0); reset(); for (const d of [1, -1]) { s.setSpindleJog(d); assert.equal(await spin(), auto ? 30 * d : 0, 'jog has its own direction'); s.setSpindleJog(0); assert.equal(await spin(), 0, 'springs back to 0'); }
}
s.setPower(false); s.setSpindleSwitch(1); reset(); assert.ok(await spin() > 300, 'MANUAL with a dead ELS');

// G-code: the knob scales speed and feed together, STOP holds the axes, RESET + START bring both back
s.setPower(true); s.setSpindleAuto(true); s.setSpindleSwitch(1); s.setPot(0.5); s.stopAll();
const load = (g) => { s.stopAll(); s.x = -20; s.z = 0; s.mode = 9; s.setup = 0; s.progs = new Map([['t', g]]); s.progIndex = 0; };
const speed = async () => { const z = s.z, t = performance.now(); await w(500); return Math.abs(s.z - z) / ((performance.now() - t) / 1000) * 60; };
const near = (a, b, t) => assert.ok(Math.abs(a - b) <= 0.12 * Math.abs(b), `${t}: ${a.toFixed(1)}, expected ${b}`);
const go = async (g) => { load(g); if (!s.spRun) reset(); await w(400); for (let i = 0; i < 3; i++) s.panel(B.ON); await w(500); assert.ok(s.on && s.run, 'program runs'); };
await go('G21 G90 G94\nG97 S600 M3\nG1 Z500 F300\nM5\nM2');
near(s.rpm, 600, 'S600'); near(await speed(), 300, 'G94 at 100 %');
s.setPot(1); await w(300); near(s.rpm, 900, 'S at 150 %'); near(await speed(), 450, 'G94 feed at 150 %');
s.setPot(0); await w(300); near(s.rpm, 300, 'S at 50 %'); near(await speed(), 150, 'G94 feed at 50 %');
s.setPot(0.5); await w(200); s.spindleStop(); await w(400); assert.equal(await speed(), 0, 'STOP holds the axes'); assert.ok(s.paused);
s.panel(B.ON); await w(100); assert.equal(await speed(), 0, 'START without the spindle'); reset(); await w(400); near(s.rpm, 600, 'RESET runs the spindle'); assert.equal(await speed(), 0, 'axes still wait'); s.panel(B.ON); await w(50); near(await speed(), 300, 'START goes on');
s.setSpindleSwitch(0); await w(400); assert.equal(await speed(), 0, 'F/0/R at 0 holds'); s.setSpindleSwitch(1); assert.equal(await speed(), 0); reset(); await w(300); s.panel(B.ON); await w(50); near(await speed(), 300, 'goes on after 0');
s.setPot(0.5); await go('G21 G90 G95\nG97 S600 M3\nG1 Z500 F0.2\nM2'); near(await speed(), 120, 'G95 at 100 %'); s.setPot(1); await w(300); near(await speed(), 180, 'G95 feed follows the speed');
s.setPot(0.5); load('G21'); s.spRun = false; s.setSpindleSwitch(0); await w(300);           // live tool: spindle at 0, only the feed is scaled
s.progs.set('t', 'G21 G90 G94\nM5\nG1 Z500 F300\nM2'); for (let i = 0; i < 3; i++) s.panel(B.ON); await w(300); assert.equal(s.rpm, 0); near(await speed(), 300, 'live tool 100 %'); s.setPot(1); near(await speed(), 450, 'live tool 150 %');
s.setPot(0.5); s.stopAll(); s.setSpindleSwitch(1); await go('G21 G90 G95\nG97 S600 M3\nG1 Z3 F0.3\nM5\nM2'); await w(1500); assert.equal(s.on, false); assert.equal(await spin(), 0, 'after M5 at the end only RESET runs it'); reset(); assert.ok(await spin() > 300);

// cycle START / PAUSE / STOP on a pass cycle; with F/0/R at 0 the screen says what to do
s.stopAll(); s.mode = 4; s.pitch = 0.5; s.passes = 3; s.x = -16; s.z = -1; s.setStop('zr', -1); s.setStop('zl', 6); s.setStop('xo', -15); s.setStop('xi', -13.5); s.setPot(0.9);
s.setSpindleSwitch(0); await w(200); assert.match(s.prompt().text, /Set F or R, then RESET/); s.panel(B.ON); s.panel(B.ON); assert.equal(s.on, false, 'no cycle without the spindle');
s.setSpindleSwitch(1); assert.match(s.prompt().text, /Spindle off: press RESET/); reset(); await w(600); assert.match(s.prompt().text, /Ready/); s.panel(B.ON); s.panel(B.ON); await w(200); assert.ok(s.on);
s.feedHold(); assert.ok(s.paused && s.on, 'PAUSE at once'); assert.match(s.prompt().text, /START = continue/);
{ const z = s.z, op = s.op; await w(300); assert.equal(s.z, z); s.panel(B.ON); await w(400); assert.ok(!s.paused && s.on && s.op === op && s.z !== z, 'START goes on in the same pass'); }
for (let i = 0; i < 120 && s.on; i++) await w(100); assert.equal(s.on, false, 'cycle finishes');
s.mode = 7; s.pitch = 1; s.panel(B.ON); s.panel(B.ON); await w(300); s.feedHold(); assert.match(s.prompt().text, /Pausing after this pass/); for (let i = 0; i < 80 && !s.paused; i++) await w(100); assert.ok(s.paused && s.on, 'a thread pauses between passes'); { const op = s.op; s.panel(B.ON); await w(300); assert.equal(s.op, op + 1); }
await go('G21 G90 G94\nG97 S600 M3\nG1 Z500 F300\nM2'); s.feedHold(); await w(50); assert.equal(await speed(), 0, 'PAUSE in a program'); s.panel(B.ON); await w(50); near(await speed(), 300, 'START goes on after PAUSE');
s.stopAll(); s.spindleStop(); s.setSpindleSwitch(0); load('G21 G90 G94\nG97 S600 M3\nG1 Z500 F300\nM2'); for (let i = 0; i < 3; i++) s.panel(B.ON); await w(200); assert.ok(s.paused); assert.match(s.prompt().text, /Set F or R/); s.setSpindleSwitch(1); reset(); await w(400); assert.equal(await speed(), 0); s.panel(B.ON); await w(50); near(await speed(), 300, 'program after RESET and START');
console.log('cycle buttons OK (pause and resume, spindle off is explained)');
console.log('program knob OK (speed and feed, STOP holds the axes)'); console.log('spindle panel OK (AUTO, MANUAL, dead ELS)');

// TAPER: only the piece between start Z and end Z, in passes
{
  const t = new H5Sim(); t.setPot(0.5); t.setSpindleSwitch(1); t.machineReset(); await w(400); t.speed = 40;
  Object.assign(t, { mode: 3, cone: 0.1, aux: true, passes: 3, pitch: 0.2, x: -16, z: 8 });
  t.setStop('zr', 10); t.setStop('zl', 30); t.setStop('xo', -15); t.setStop('xi', -10);
  t.panel(B.ON); await w(60); assert.ok(!t.on && t.setup, 'first START shows the approach'); t.panel(B.ON); await w(60); assert.ok(t.on, 'taper runs');
  let end = 0, zmax = 0; for (let i = 0; i < 400 && t.on; i++) { await w(20); if (t.op === 3 && t.z > zmax) { zmax = t.z; end = 2 * Math.abs(t.x); } }
  assert.ok(!t.on, 'taper ends'); near(zmax, 30, 'end Z'); assert.ok(end >= 21 && end <= 31.1, `Ø at the end ${end}`);
  // both Ø given: the length comes out, and follows the angle; end Z typed by hand ends that
  t.stopAll(); t.setStop('zr', 0); t.setStop('zl', null); t.setStop('xo', -15); t.setStop('xi', 0); assert.equal(t.tryThick(30), null); near(t.getStop('zl'), 300, 'a point up to the bar');
  t.cone = 1; t.thickFollow(); near(t.getStop('zl'), 30, 'the length follows the angle'); assert.ok(t.tryThick(31), 'thicker than the bar'); t.tryStop('zl', 20); assert.equal(t.thick, null);
  console.log('taper cycle OK');
}
process.exit(0);
