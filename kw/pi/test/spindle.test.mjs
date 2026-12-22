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
s.setPower(false); s.setSpindleSwitch(1); s.panel(B.ON); assert.ok(await spin() > 300, 'MANUAL with a dead ELS'); console.log('spindle panel OK (AUTO, MANUAL, dead ELS)'); process.exit(0);
