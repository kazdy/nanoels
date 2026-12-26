// The owner, 2026-12-26: hold a thing for a moment, like on a phone, and it opens: a point, a tool, a saved part, an operation, an own set
import { test, expect } from './app.mjs';
import { hands } from './hands.mjs';
const SHOTS = process.env.ZSHOTS || '', shot = async (page, n) => { if (SHOTS) { await page.waitForTimeout(200); await page.screenshot({ path: `${SHOTS}/${n}.png` }); } };
const press = async (page, loc, ms = 650, by = 0) => { const b = await loc.boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2; await page.mouse.move(x, y); await page.mouse.down(); if (by) await page.mouse.move(x, y + by, { steps: 4 }); await page.waitForTimeout(ms); await page.mouse.up(); await page.waitForTimeout(80); };
const word = async (page, w) => { for (let i = 0; i < 24; i++) await page.keyboard.press('Backspace'); await page.keyboard.type(w); await page.keyboard.press('Enter'); };
const SET = [[10, 5], [20, 15], [20, 25]];

for (const w of ['dro', 'points']) test(`a point held in the list and on the drawing opens, in ${w}`, async ({ app: page }) => {
  const H = hands(page, w); await H.open(SET, 30, 0); const row = (i) => H.side.locator(`.lpt[data-i="${i}"] .pgo`), S = page.locator('.ptsheet'), T = (k) => S.locator(`[data-pt="${k}"]`);
  await press(page, row(1)); await expect(S).toBeVisible(); expect(await page.evaluate(() => kwApp.points.sel)).toBeNull(); await shot(page, `hold-${w}`); expect(await page.evaluate(() => window.clipped())).toEqual([]);
  await T('name').click(); await word(page, 'P1'); await expect(T('name')).toContainText('P2'); await T('name').click(); await word(page, 'seat'); await expect(T('name')).toContainText('seat'); await T('d').click(); await H.type(22); await expect(T('d')).toContainText('22.000'); await S.getByRole('button', { name: 'OK' }).click(); await expect(row(1)).toContainText('seat'); await shot(page, `hold-${w}-named`);
  expect(await page.evaluate(() => kwApp.lathe.go)).toBeNull();
  // a short tap still chooses, a pull is no hold
  await row(0).click(); expect(await page.evaluate(() => kwApp.points.picked())).toBe(0); await page.evaluate(() => kwApp.points.choose(null)); await press(page, row(0), 600, 20); await expect(S).toHaveCount(0); await page.evaluate(() => kwApp.points.choose(null));
  // on the drawing, and nothing was pulled or chosen
  const v = w === 'dro' ? 'kwApp.views.dro.view' : 'kwApp.lathe.view', [x, y] = await page.evaluate((v) => { const V = new Function(`return ${v}`)(), r = V.cv.getBoundingClientRect(); V.draw(); return [r.left + V.X(25), r.top + V.Y(10)]; }, v), before = await H.pts();
  await page.mouse.move(x, y); await page.mouse.down(); await page.waitForTimeout(650); await page.mouse.up(); await expect(S).toBeVisible(); await expect(T('name')).toContainText('P3'); expect(await H.pts()).toEqual(before); expect(await page.evaluate(() => kwApp.points.sel)).toBeNull();
  await S.getByRole('button', { name: 'DELETE' }).click(); await expect(S).toHaveCount(0); expect((await H.pts()).length).toBe(2);
});
test('a new name goes along to the distances and the lines that are held to the point', async ({ app: page }) => {
  const H = hands(page, 'dro'); await H.open(SET, 30, 0); const R = await page.evaluate(() => { const P = kwApp.points; P.change(P.pts.map((p, i) => (i ? p : { ...p, t: [{ to: 'P2', f: 'z', v: 10 }], k: { kind: 'angle', a: 26.565, to: 'P2' } }))); const no = P.rename(1, 'seat'); return [no, P.pts[0].t[0].to, P.pts[0].k.to, P.pts[1].name, P.rename(0, 'SEAT')]; }); expect(R).toEqual(['', 'seat', 'seat', 'seat', 'SEAT is there already']);
  await page.evaluate(() => kwApp.points.undo()); expect(await page.evaluate(() => [kwApp.points.pts[0].t[0].to, kwApp.points.pts[1].name])).toEqual(['P2', 'P2']);
});
test('a tool, an operation and an own set held for a moment show what can be done with them', async ({ app: page }) => {
  await page.evaluate(() => kwApp.go('tools')); const id = await page.evaluate(() => kwApp.active.tool), t = page.locator('.t-post .t-tool:not(.on):not(.add)').first(); await press(page, t); await expect(page.locator('#layer')).toContainText('RENAME'); await shot(page, 'hold-tool'); expect(await page.evaluate(() => kwApp.active.tool)).toBe(id);
  await page.getByRole('button', { name: 'RENAME' }).click(); await word(page, 'my tool'); await expect(t).toContainText('my tool');
  await page.evaluate(async () => { const { TEMPLATES, fromTemplate } = await import('./templates.js'); kwApp.setProgram(fromTemplate(TEMPLATES[0])); kwApp.go('part', 'shape'); }); const o = page.locator('.p-opw'), n = await o.count(); await press(page, o.nth(1)); await expect(page.locator('#layer')).toContainText('EARLIER'); await page.locator('#layer').getByRole('button', { name: 'COPY' }).click(); await expect(o).toHaveCount(n + 1);
  await page.evaluate(async () => { const { savePresets } = await import('./editor/cutset.js'); await savePresets(kwApp, [{ name: 'fine', rpm: 900 }]); const H = [[10, 5], [20, 15]]; kwApp.points.change(H.map(([d, z], i) => ({ name: `P${i + 1}`, d, z })), '', 30, 0); kwApp.go('lathe'); await kwApp.lathe.openTab('points'); (await import('./editor/cutshape.js')).cutShape(kwApp.lathe.ed); });
  const q = page.locator('[data-preset="fine"]'); await press(page, q); await page.getByRole('button', { name: 'RENAME' }).click(); await word(page, 'finest'); await expect(page.locator('[data-preset="finest"]')).toBeVisible(); await press(page, page.locator('[data-preset="finest"]')); await page.getByRole('button', { name: 'DELETE' }).click(); await expect(page.locator('[data-preset]')).toHaveCount(0);
});
test('a saved part held in the Library, a saved shape held in My shapes', async ({ app: page }) => {
  await page.evaluate(async () => { const { TEMPLATES, fromTemplate } = await import('./templates.js'); const p = fromTemplate(TEMPLATES[0]); await kwApp.api.saveProgram('mine', { ...p, name: 'mine', title: 'Mine' }); kwApp.go('library', 'mine'); }); const c = page.locator('.l-card .l-main').first(); await expect(c).toBeVisible(); await press(page, c); await expect(page.locator('#layer')).toContainText('CHECK AND SEND'); await page.locator('#layer .x').click();
  await page.evaluate(() => { localStorage.setItem('kw-shapes', JSON.stringify({ knob: { pts: [], bar: 20, face: null, at: 1 } })); kwApp.go('dro'); kwApp.points.shapes(); }); await press(page, page.locator('.pick-item')); await page.getByRole('button', { name: 'RENAME' }).click(); await word(page, 'big knob'); await expect(page.locator('.pick-item')).toContainText('big knob');
});
