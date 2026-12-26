// RESET / STOP / F-0-R / JOG and the spindle of a program on the simulator (firmware: kw/sim/spindle_test.cpp and fw_scenarios.txt).
// node kw/pi/test/spindle.test.mjs
import assert from 'node:assert/strict';
import { H5Sim, B } from '../static/h5sim.js';
import { passDepths, rootDia, tipDia, boreDia, threadPasses, PICKS } from '../static/threads.js';

const s = new H5Sim({ manual: true }), w = (ms) => s.step(ms);
s.setPot(0.5); s.mode = 0;
const spin = () => { w(600); return Math.round(s.rpm); }, reset = () => s.machineReset();
const near = (a, b, t, tol = 0.05) => assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${t}: ${a}, expected ${b}`);
for (const auto of [true, false]) {
  s.setSpindleAuto(auto); s.setSpindleSwitch(0); assert.equal(spin(), 0); reset(); assert.equal(spin(), 0, 'RESET at 0');
  s.setSpindleSwitch(1); assert.equal(spin(), 0, 'F alone'); s.panel(B.ON); s.keypad('#'); assert.equal(spin(), 0, 'cycle START never runs the spindle'); s.panel(B.OFF);
  reset(); assert.ok(spin() > 300); s.spindleStop(); assert.equal(spin(), 0); for (const v of [0, -1, 0, 1]) { s.setSpindleSwitch(v); assert.equal(spin(), 0, `F/0/R ${v} after stop`); }
  s.setSpindleJog(1); assert.equal(spin(), 0, 'no jog after STOP'); s.setSpindleJog(0);
  reset(); assert.ok(spin() > 300); s.setSpindleSwitch(-1); assert.equal(spin(), 0, 'reversal stops'); reset(); assert.ok(spin() < -300);
  s.setEstop(true); assert.equal(spin(), 0); reset(); assert.equal(spin(), 0, 'first RESET only arms'); reset(); assert.ok(spin() < -300);
  s.setSpindleSwitch(0); reset(); for (const d of [1, -1]) { s.setSpindleJog(d); assert.equal(spin(), auto ? 30 * d : 0, 'jog has its own direction'); s.setSpindleJog(0); assert.equal(spin(), 0, 'springs back to 0'); }
}
s.setPower(false); s.setSpindleSwitch(1); reset(); assert.ok(spin() > 300, 'BYPASS with a dead ELS');
s.setPower(true); s.setSpindleAuto(true); assert.equal(spin(), 0, 'back to ELS stops it');

// a program turns the chuck by itself; the knob scales speed and feed; nothing starts without START
const load = (g) => { s.zero = { x: true, z: true }; s.chuckSaid = true; s.stopAll(); s.x = -20; s.z = 0; s.progs.set('tt', g); s.send('{"t":"select","name":"tt"}'); };
const speed = () => { const z = s.z; w(500); return Math.abs(s.z - z) / 0.5 * 60; };
const go = (g) => { load(g); if (s.estop || !s.permitRelay()) reset(); s.panel(B.ON); assert.equal(s.on, false, 'the first START only asks'); assert.match(s.prompt().text, /^Run tt\?/); s.panel(B.ON); w(900); assert.ok(s.on && s.run, 'program runs'); };
s.setSpindleSwitch(0); reset(); assert.equal(spin(), 0, 'permit only');
load('G21 G90 G94\nG97 S600 M3\nG1 Z500 F300\nM5\nM2'); assert.equal(spin(), 0); s.panel(B.ON); assert.match(s.prompt().text, /The chuck will turn at 600/);
go('G21 G90 G94\nG97 S600 M3\nG1 Z500 F300\nM5\nM2');
near(s.rpm, 600, 'S600 with F/0/R at 0'); near(speed(), 300, 'G94 at 100 %');
s.setPot(1); w(300); near(s.rpm, 900, 'S at 150 %'); near(speed(), 450, 'G94 feed at 150 %');
s.setPot(0); w(300); near(s.rpm, 300, 'S at 50 %'); near(speed(), 150, 'G94 feed at 50 %');
s.setPot(0.5); w(200); s.spindleStop(); w(400); assert.equal(speed(), 0, 'red STOP holds the axes'); assert.ok(s.paused); assert.match(s.prompt().text, /press RESET/);
s.panel(B.ON); w(100); assert.equal(speed(), 0, 'START without the permit'); reset(); assert.equal(spin(), 0, 'RESET alone turns nothing in a program'); s.panel(B.ON); w(600); near(s.rpm, 600, 'START'); near(speed(), 300, 'goes on');
s.setSpindleSwitch(1); assert.equal(spin(), 0, 'F/0/R moved'); assert.match(s.prompt().text, /F\/0\/R was moved/); assert.equal(speed(), 0); s.panel(B.ON); w(600); near(speed(), 300, 'goes on after F/0/R');
s.panel(B.OFF); assert.equal(spin(), 0, 'F is selected, but after a program only RESET runs it'); reset(); assert.ok(spin() > 300);
go('G21 G90 G95\nG97 S600 M3\nG1 Z500 F0.2\nM2'); near(speed(), 120, 'G95 at 100 %'); s.setPot(1); w(300); near(speed(), 180, 'G95 feed follows the speed'); s.setPot(0.5); w(300);
s.feedHold(); assert.equal(speed(), 0, 'PAUSE'); near(s.rpm, 600, 'PAUSE leaves the spindle'); s.panel(B.ON); w(50); near(speed(), 120, 'START goes on');
s.setSpindleAuto(false); assert.equal(spin(), 0); assert.match(s.prompt().text, /Set SPINDLE to ELS/); s.setSpindleAuto(true); reset(); assert.equal(spin(), 0); s.panel(B.ON); w(600); near(s.rpm, 600, 'after BYPASS and back');
s.setEstop(true); assert.equal(s.on, false); assert.equal(s.end, 'estop'); w(50); reset(); w(50); reset(); assert.ok(spin() > 300);
s.spindleStop(); w(500); load('G21 G90 G94\nM5\nG1 Z500 F300\nM2'); s.panel(B.ON); s.panel(B.ON); w(300); assert.equal(s.rpm, 0); near(speed(), 300, 'live tool, no permit needed');
s.stopAll(); load('G21 G90 G95\nG1 Z500 F0.2\nM2'); s.panel(B.ON); assert.match(s.prompt().text, /Machine is off: press RESET/); reset(); s.panel(B.ON); assert.match(s.prompt().text, /No speed in the program/);

// TAP / DIE with the 20 ms steps of the demo: turns and phases (kw/sim/fw_scenarios.txt compares them with the firmware)
s.stopAll(); s.setSpindleSwitch(0); w(300); reset(); s.screenAction(290); s.screenAction(416); s.send('{"t":"setup","tapLen":7.5}');
s.panel(B.ON); assert.match(s.prompt().text, /The chuck will turn 2 forward, 0.5 back at 60/); assert.equal(spin(), 0); s.panel(B.ON);
{ const log = []; let last = ''; for (let i = 0; i < 3000 && s.on; i++) { s.step(20); const t = s.st.tap; if (t.phase !== last) log.push([last = t.phase, Math.round(t.at * 2) / 2]); }
  assert.deepEqual(log.slice(0, 8), [['in', 0], ['back', 2], ['in', 1.5], ['back', 3.5], ['in', 3], ['back', 5], ['in', 4.5], ['out', 6]]); assert.equal(s.end, 'done'); near(s.st.tap.at, -2, 'two turns past the start'); }
console.log('spindle panel and program spindle OK');

// thread table and pass law, the same numbers as in the firmware
const m8 = PICKS[16]; assert.deepEqual([rootDia(m8, true), rootDia(m8), tipDia(m8, true), boreDia(m8), threadPasses(m8)], [6.2055, 6.4664, 8.1706, 6.6468, 10]);
assert.deepEqual(passDepths(4, 4, 1.5, 0.1), [0.4667, 0.9333, 1.4, 1.5]); assert.equal(passDepths(7, 10, 0.9).length, 10);
{ const d = passDepths(7, 10, 0.9); d.forEach((v, i) => { if (i > 1) assert.ok(v - d[i - 1] <= d[i - 1] - d[i - 2] + 1e-9, 'thread passes get smaller'); }); }
console.log('thread table and pass depths OK');
process.exit(0);
