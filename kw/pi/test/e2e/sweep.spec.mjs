// every tab x every mix of sizes x tool places x bar cases, with the rules of sweep.page.js. Plain bar: all states. The other four cases: every 4th state, shifted, so that together they cover all (FULL=1: all of them).
import fs from 'node:fs';
import { test, expect, load } from './app.mjs';
const TABS = ['turn', 'bore', 'face', 'groove', 'cutoff', 'thread', 'threadIn', 'threadLeft', 'taper', 'taperIn', 'taperAsk'];
const CFGS = [{}, { face: -30.9, d: 70 }, { face: 12, d: 0 }, { face: -30.9, d: 0 }, { face: 12, d: 70 }];
const OPT = (i) => ({ every: i === 0 || process.env.FULL ? 1 : 4, off: i === 0 || process.env.FULL ? 0 : i - 1, all: process.env.SHEETS === 'all' });
const report = async (rows, sheets, name, testInfo) => {
  sheets.forEach((s, i) => { const f = testInfo.outputPath(`${name}-${i}.png`); fs.writeFileSync(f, Buffer.from(s.split(',')[1], 'base64')); });
  const by = {}; for (const r of rows) for (const b of r.bad) (by[`${r.tab.replace(/\[.*\]/, '')}: ${b.replace(/−?-?\d+(\.\d+)?/g, '#')}`] ||= []).push(`${r.name}: ${b}`);
  const lines = Object.entries(by).slice(0, 15).map(([k, l]) => `${String(l.length).padStart(3)}  ${k}   e.g. ${l[0]}`);
  testInfo.annotations.push({ type: 'states', description: String(rows.length) });
  expect(lines.length ? `${rows.filter((r) => r.bad.length).length} of ${rows.length} states wrong, sheets in ${testInfo.outputDir}\n${lines.join('\n')}` : '').toBe('');
};
for (const tab of TABS) for (const [i, cfg] of CFGS.entries()) test(`${tab} bar case ${i}`, async ({ app: page }, testInfo) => {
  await load(page); await page.evaluate((o) => window.sweepOpt(o), OPT(i));
  const r = await page.evaluate(([t, c]) => window.sweep(t, c), [tab, cfg]); await report(r.rows, r.sheets, `${tab}-c${i}`, testInfo);
});
for (const where of ['lathe', 'dro']) test(`points in ${where}`, async ({ app: page }, testInfo) => {
  await load(page); await page.evaluate((o) => window.sweepOpt(o), { every: process.env.FULL ? 1 : 2, all: process.env.SHEETS === 'all' });
  const r = await page.evaluate((w) => window.sweepPoints(w), where); await report(r.rows, r.sheets, `points-${where}`, testInfo);
});
test('chamfer', async ({ app: page }, testInfo) => {
  await load(page); await page.evaluate((o) => window.sweepOpt(o), { every: process.env.FULL ? 1 : 2, all: process.env.SHEETS === 'all' });
  const r = await page.evaluate(() => window.sweepChamfer()); await report(r.rows, r.sheets, 'chamfer', testInfo);
});
for (const [k, st] of Object.entries({ right5: undefined, mm1: [-1, -2, -3, -4, -5, -6, -7], left: [5, 10, 16, 21, 25.916, 29.516, 34.312] })) test(`owner steps ${k}`, async ({ app: page }) => {
  await load(page); const r = await page.evaluate((s) => window.sweepOwner(s), st); expect(r.bad).toEqual([]);
});
test('zero rule', async ({ app: page }) => { await load(page); const r = await page.evaluate(() => window.sweepZero()); expect(r.bad).toEqual([]); });
test('dialogs: no text is cut off', async ({ app: page }, testInfo) => {
  await load(page); const r = await page.evaluate(() => window.sweepDialogs()); const opened = r.rows.filter((q) => q.shown).length; testInfo.annotations.push({ type: 'dialogs opened', description: `${opened} of ${r.rows.length}` }); expect(opened, 'the dialogs really open').toBeGreaterThan(r.rows.length / 2); await report(r.rows, r.sheets, 'dialogs', testInfo);
});
test('pages: no text is cut off', async ({ app: page }, testInfo) => {
  await load(page); const r = await page.evaluate(() => window.sweepPages()); await report(r.rows, r.sheets, 'pages', testInfo);
});
