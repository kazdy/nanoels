// START / STOP / F-0-R / JOG rules of the spindle on the simulator (firmware: kw/sim/spindle_test.cpp). node kw/pi/test/spindle.test.mjs
const { H5Sim, B } = await import('../static/h5sim.js');
import assert from 'node:assert/strict';
const s = new H5Sim(); const w = (ms) => new Promise((r) => setTimeout(r, ms)); s.setPot(0.5); s.mode = 0;
const spin = async () => { await w(500); return Math.round(s.rpm); };
for (const auto of [true, false]) {
  s.setSpindleAuto(auto); s.setSpindleSwitch(0); s.on = false; assert.equal(await spin(), 0);
  s.setSpindleSwitch(1); assert.equal(await spin(), 0, 'F alone'); s.panel(B.ON); assert.ok(await spin() > 300); assert.equal(s.on, false, 'first START is the spindle only');
  s.spindleStop(); assert.equal(await spin(), 0); for (const v of [0, -1, 0, 1]) { s.setSpindleSwitch(v); assert.equal(await spin(), 0, `F/0/R ${v} after stop`); }
  s.keypad('#'); assert.equal(await spin(), 0, '# never starts'); s.panel(B.ON); assert.ok(await spin() > 300); s.setSpindleSwitch(-1); assert.equal(await spin(), 0, 'reversal stops'); s.panel(B.ON); assert.ok(await spin() < -300);
  s.setEstop(true); assert.equal(await spin(), 0); s.panel(B.ON); s.setEstop(false); assert.equal(await spin(), 0, 'RESET alone'); s.panel(B.ON); assert.ok(await spin() < -300);
  s.spindleStop(); await spin(); s.setSpindleSwitch(0); s.setSpindleJog(true); assert.equal(await spin(), 0, 'jog at 0'); s.setSpindleJog(false);
  for (const d of [1, -1]) { s.setSpindleSwitch(d); s.setSpindleJog(true); assert.equal(await spin(), auto ? 30 * d : 0, 'jog'); s.setSpindleJog(false); assert.equal(await spin(), 0); }
}
s.setPower(false); s.setSpindleSwitch(1); s.panel(B.ON); assert.ok(await spin() > 300, 'MANUAL with a dead ELS'); 
// G-code: the knob scales speed and feed together, STOP holds the axes, START brings both back
s.setPower(true); s.setSpindleAuto(true); s.setSpindleSwitch(1); s.setPot(0.5); s.stopAll();
const load = (g) => { s.stopAll(); s.x = -20; s.z = 0; s.mode = 9; s.setup = 0; s.progs = new Map([['t', g]]); s.progIndex = 0; };
const speed = async () => { const z = s.z, t = performance.now(); await w(500); return Math.abs(s.z - z) / ((performance.now() - t) / 1000) * 60; };
const near = (a, b, t) => assert.ok(Math.abs(a - b) <= 0.12 * Math.abs(b), `${t}: ${a.toFixed(1)}, expected ${b}`);
const go = async (g) => { load(g); if (!s.spRun) s.panel(B.ON); await w(400); for (let i = 0; i < 3; i++) s.panel(B.ON); await w(500); assert.ok(s.on && s.run, 'program runs'); };
await go('G21 G90 G94\nG97 S600 M3\nG1 Z500 F300\nM5\nM2');
near(s.rpm, 600, 'S600'); near(await speed(), 300, 'G94 at 100 %');
s.setPot(1); await w(300); near(s.rpm, 900, 'S at 150 %'); near(await speed(), 450, 'G94 feed at 150 %');
s.setPot(0); await w(300); near(s.rpm, 300, 'S at 50 %'); near(await speed(), 150, 'G94 feed at 50 %');
s.setPot(0.5); await w(200); s.spindleStop(); await w(400); assert.equal(await speed(), 0, 'STOP holds the axes'); assert.ok(s.paused);
s.panel(B.ON); await w(400); near(s.rpm, 600, 'START runs the spindle'); assert.equal(await speed(), 0, 'axes still wait'); s.panel(B.ON); await w(50); near(await speed(), 300, 'second START goes on');
s.setSpindleSwitch(0); await w(400); assert.equal(await speed(), 0, 'F/0/R at 0 holds'); s.setSpindleSwitch(1); assert.equal(await speed(), 0); s.panel(B.ON); await w(300); s.panel(B.ON); await w(50); near(await speed(), 300, 'goes on after 0');
s.setPot(0.5); await go('G21 G90 G95\nG97 S600 M3\nG1 Z500 F0.2\nM2'); near(await speed(), 120, 'G95 at 100 %'); s.setPot(1); await w(300); near(await speed(), 180, 'G95 feed follows the speed');
s.setPot(0.5); load('G21'); s.spRun = false; s.setSpindleSwitch(0); await w(300);           // live tool: spindle at 0, only the feed is scaled
s.progs.set('t', 'G21 G90 G94\nM5\nG1 Z500 F300\nM2'); for (let i = 0; i < 3; i++) s.panel(B.ON); await w(300); assert.equal(s.rpm, 0); near(await speed(), 300, 'live tool 100 %'); s.setPot(1); near(await speed(), 450, 'live tool 150 %');
s.setPot(0.5); s.stopAll(); s.setSpindleSwitch(1); await go('G21 G90 G95\nG97 S600 M3\nG1 Z3 F0.3\nM5\nM2'); await w(1500); assert.equal(s.on, false); assert.equal(await spin(), 0, 'after M5 at the end only START runs it'); s.panel(B.ON); assert.ok(await spin() > 300);
console.log('program knob OK (speed and feed, STOP holds the axes)'); console.log('spindle panel OK (AUTO, MANUAL, dead ELS)'); process.exit(0);
