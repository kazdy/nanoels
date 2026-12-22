// The mockup's Nextion (kw/mockup/kwui.js) must draw exactly what the firmware (h5/kw_ui.cpp) draws.
// First: sh kw/sim/run.sh (writes states and commands to kw/sim/out). Then: node kw/pi/test/nextion.test.mjs
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as T from '../static/threads.js';

const root = new URL('../../', import.meta.url).pathname, out = root + 'sim/out/';
// kwui.js imports 'kw/threads.js' through the page's import map: resolve it here
const dir = mkdtempSync(join(tmpdir(), 'kwui-'));
writeFileSync(join(dir, 'kwui.mjs'), readFileSync(root + 'mockup/kwui.js', 'utf8').replace("'kw/threads.js'", JSON.stringify('file://' + root + 'pi/static/threads.js')));
const { KwUi } = await import('file://' + join(dir, 'kwui.mjs'));

let n = 0;
for (const f of readdirSync(out).filter((x) => x.endsWith('.json')).sort()) {
  const s = JSON.parse(readFileSync(out + f, 'utf8')), want = readFileSync(out + f.replace('.json', '.cmds'), 'utf8').trim().split('\n');
  for (const k of ['on', 'aux', 'numActive', 'piConnected', 'kbdToPi', 'spinManual']) s[k] = !!s[k];
  for (const a of [s.x, s.z]) for (const k of ['active', 'enabled', 'hasStopA', 'hasStopB', 'hasGuide']) a[k] = !!a[k];
  const got = [], ui = new KwUi((c) => got.push(c));
  const pages = { 0: 0, 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9 };
  ui.page = ui.drawnPage = pages[s.page]; ui.lastNumActive = s.numActive; ui.lastAlarm = !!s.alarm;
  ui.dro = /dro/.test(f);
  if (s.page === 7) ui.fieldId = s.field;
  if (s.page === 6) ui.pickTab = /inch/.test(f) ? 2 : /metric/.test(f) ? 1 : 0;
  ui.render(s);
  for (let i = 0; i < Math.max(got.length, want.length); i++) assert.equal(got[i], want[i], `${f} command ${i + 1}`);
  n++;
}
// thread table and formulas: same as the firmware
const cpp = readFileSync(root + '../h5/kw_ui.cpp', 'utf8');
const rows = [...cpp.matchAll(/\{"([^"]+)", "([^"]+)", (\d+), (\d+)\}/g)];
assert.equal(rows.length, T.PICKS.length);
rows.forEach((r, i) => assert.deepEqual([T.PICKS[i].label, T.PICKS[i].sub, Math.round(T.PICKS[i].pitch * 1e4), Math.round(T.PICKS[i].dia * 1e4)], [r[1], r[2], +r[3], +r[4]]));
assert.equal(T.rootDia(T.PICKS[17]), 8.1597); assert.equal(T.threadPasses(T.PICKS[17]), 12);
console.log(`nextion OK: ${n} screens identical in firmware and mockup, ${rows.length} feeds and threads`);
