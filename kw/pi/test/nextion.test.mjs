// The mockup's Nextion (kw/mockup/kwui.js) must draw exactly what the firmware (h5/kw_ui.cpp) draws, in every state of the simulator.
// First: sh kw/sim/run.sh (writes states and commands to kw/sim/out). Then: node kw/pi/test/nextion.test.mjs
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as T from '../static/threads.js';

const root = new URL('../../', import.meta.url).pathname, out = root + 'sim/out/';
// kwui.js imports 'kw/threads.js' through the page's import map: resolve it here
const dir = mkdtempSync(join(tmpdir(), 'kwui-'));
writeFileSync(join(dir, 'kwui.mjs'), readFileSync(root + 'mockup/kwui.js', 'utf8').replace("'kw/threads.js'", JSON.stringify('file://' + root + 'pi/static/threads.js')));
const { KwUi, kwTextW, stateFromStatus } = await import('file://' + join(dir, 'kwui.mjs'));

const names = [...new Set(readFileSync(out + 'list.txt', 'utf8').trim().split('\n'))];
const cmds = (name) => readFileSync(`${out}${name}.cmds`, 'utf8').trim().split('\n').filter(Boolean);
const bool = (o, keys) => { for (const k of keys) o[k] = !!o[k]; };
function load(name) {
  const s = JSON.parse(readFileSync(`${out}${name}.json`, 'utf8'));
  bool(s, ['on', 'aux', 'numActive', 'piConnected', 'kbdToPi', 'spinManual', 'note', 'ratioSet', 'pickLeft', 'sharp', 'limitsOk', 'zeroXOk', 'zeroZOk', 'taperSteps', 'cutoff', 'edgeTail', 'progNeedsSpindle', 'progPause', 'progToolIn', 'progChuck', 'needReset', 'alu', 'scSep', 'tapHold', 'tapLeft', 'tapAsk', 'pbp', 'pbpHasNext', 'pbpLast', 'awayCan', 'awayTrip', 'awayOn', 'parkOwn', 'latch', 'zeroSkip']);
  for (const a of [s.x, s.z]) bool(a, ['active', 'enabled', 'hasStopA', 'hasStopB', 'hasGuide', 'scale', 'free']);
  s.scRev = s.scRev.map(Boolean);
  bool(s.mem, ['pickLeft', 'more', 'dro', 'light', 'again', 'back', 'skip', 'neg']);
  bool(s.man, ['on', 'left', 'inside', 'hasSx', 'hasSz', 'run', 'hasTogo', 'carLock', 'same']);
  return s;
}
// a screen that remembers what the firmware's screen remembered when it drew this state
function screen(s, got) {
  const ui = new KwUi((c) => got.push(c));
  Object.assign(ui.m_, s.mem);
  Object.assign(ui, { page_: s.page, drawnPage_: s.page, lastNumActive_: s.numActive, lastOn_: s.on, lastPark_: s.parkStage, lastLim_: s.zeroXOk | s.zeroZOk << 1 | s.hasLim[0] << 2 | s.hasLim[1] << 3 | s.hasLim[2] << 4, msgHash_: (s.alarm || s.prompt || '').replace(/[0-9]/g, '') });
  return ui;
}
const same = (got, want, name) => { for (let i = 0; i < Math.max(got.length, want.length); i++) assert.equal(got[i], want[i], `${name} command ${i + 1}`); };
let n = 0, changes = 0;
for (const name of names) {
  const got = [];
  if (name.startsWith('inc-')) {       // only the changed parts are drawn
    const ui = screen(load(`${name}-before`), got);
    ui.render(load(`${name}-before`)); got.length = 0; ui.render(load(`${name}-after`));
    same(got, cmds(name), name); changes++;
    continue;
  }
  const s = load(name), ui = screen(s, got);
  ui.render(s);
  same(got, cmds(name), name);
  got.length = 0; ui.render(s);
  assert.deepEqual(got, [], `${name}: an unchanged state must not redraw`);
  n++;
}

// thread table and formulas: same as the firmware
const cpp = readFileSync(root + '../h5/kw_ui.cpp', 'utf8');
const rows = [...cpp.matchAll(/\{"([^"]+)", "([^"]+)", (\d+), (\d+)\}/g)];
assert.equal(rows.length, T.PICKS.length);
rows.forEach((r, i) => assert.deepEqual([T.PICKS[i].label, T.PICKS[i].sub, Math.round(T.PICKS[i].pitch * 1e4), Math.round(T.PICKS[i].dia * 1e4)], [r[1], r[2], +r[3], +r[4]]));
assert.equal(T.rootDia(T.PICKS[17]), 8.1597);

// a status of an old simulator (fields missing) still draws, without null or NaN
{
  const got = [], ui = new KwUi((c) => got.push(c));
  const ax = { act: true, ena: true, pos: -15.3, stopA: null, stopB: null };
  for (let mode = 0; mode <= 13; mode++) {
    const st = { on: false, mode, measure: 0, pitch: 0.1, passes: 3, x: ax, z: { ...ax, pos: -1 }, prompt: '' };
    ui.render(stateFromStatus(st));
    ui.render(stateFromStatus({ ...st, zero: { x: false, z: false }, lim: { chuck: 40, tail: null, xout: null, ok: true }, z: { ...st.z, stopA: 48 } }));
  }
  for (const c of got) assert.ok(!/null|undefined|NaN/.test(c), c);
}
// Face counts in mm: the big button says so (the owner: "1.45 each" had no unit), Turn says Ø
assert.ok(cmds('11-face-deep').some((c) => c.includes('"3 PASSES"')) && cmds('11-face-deep').some((c) => c.includes('"1.45 mm each, then START"')), 'Face: 3 PASSES, 1.45 mm each');
assert.ok(cmds('04-turn-ready-deep').some((c) => c.includes('"Ø 3.2 each, then START"')), 'Turn: Ø 3.2 each');
// the cone that is there already: Ø 2 is still on, so the first passes are not too deep (04-turn-ready-still draws the ready screen)
assert.ok(!cmds('04-turn-ready-still').some((c) => /PASSES"|too much/.test(c)), 'still: no depth question');
assert.equal(kwTextW(1, 'START Ø'), 102);
console.log(`nextion OK: ${n} screens and ${changes} changes identical in firmware and mockup, ${rows.length} feeds and threads`);
