// The owner, 2026-12-26: a slope cut by hand in the DRO; a tap on the slope, and the ELS says step by step where to drive to
import { test, expect } from './app.mjs';
import { hands } from './hands.mjs';
const SHOTS = process.env.ZSHOTS || '', shot = async (page, n) => { if (SHOTS) { await page.waitForTimeout(200); await page.screenshot({ path: `${SHOTS}/${n}.png` }); } };
const SET = [[10, 5], [20, 15], [20, 25]], at = (page, d, z) => page.evaluate(([d, z]) => { kwApp.sim.x = -d / 2; kwApp.sim.z = z; }, [d, z]), top = (page, k) => page.locator(`.view.on [data-axis="${k}"] .rdt`), tile = (page, k) => page.locator(`.view.on [data-axis="${k}"] .rdn`);
const open = async (page) => { const H = hands(page, 'dro'); await H.open(SET, 30, 0); await at(page, 32, -2); await expect(tile(page, 'z')).toHaveText('−2.000'); await H.tap(10, 14); await expect(H.panel('section')).toBeVisible(); return H; };
const box = (page) => page.locator('.dlist .stairhead');

test('stairs on a slope: made with one tap, the readouts go from step to step, and they can go away', async ({ app: page }) => {
  const H = await open(page), before = await H.pts(); await shot(page, 'stairs-off'); expect(await page.evaluate(() => window.clipped())).toEqual([]); await H.panel('stairs').click(); await expect(box(page)).toContainText('Step 1 of 9'); await expect(box(page)).toContainText('Ø19.000'); await expect(box(page)).toContainText('Z 14.000');
  await expect(top(page, 'x')).toContainText('step 1/9'); await expect(tile(page, 'z')).toHaveText('16.000'); expect(await page.evaluate(() => [kwApp.sim.guide || null, kwApp.lathe.go])).toEqual([null, null]); await shot(page, 'stairs'); expect(await page.evaluate(() => window.clipped())).toEqual([]);
  await at(page, 19, 14); await expect(box(page)).toContainText('Step 2 of 9'); await expect(box(page)).toContainText('Ø18.000'); await H.panel('stepnext').click(); await expect(box(page)).toContainText('Step 3 of 9'); await H.panel('stepback').click(); await expect(box(page)).toContainText('Step 2 of 9'); await shot(page, 'stairs-2');
  // let go of and taken again: it goes on where it was
  await H.side.locator('.secx').click(); await expect(top(page, 'x')).toHaveText(''); await H.apart(); await H.tap(10, 14); await expect(box(page)).toContainText('Step 2 of 9');
  await H.panel('stepsize').click(); await H.type(2.5); await expect(box(page)).toContainText('Step 1 of 3'); for (const [d, z] of [[17.5, 12.5], [15, 10], [12.5, 7.5]]) { await expect(box(page)).toContainText(`Ø${d.toFixed(3)}`); await at(page, d, z); await page.waitForTimeout(900); } await expect(box(page)).toContainText('All 3 steps are done'); await expect(top(page, 'x')).toHaveText(''); await shot(page, 'stairs-end');
  await H.panel('stairsoff').click(); await expect(H.panel('stairs')).toContainText('STAIRS BY HAND'); expect(await H.pts()).toEqual(before); expect(await page.evaluate(() => kwApp.points.pts.some((p) => 'hs' in p))).toBe(false);
});
test('GO THERE on a step: the stop stays until the tool is back past the next corner', async ({ app: page }) => {
  const H = await open(page); await H.panel('stairs').click(); await H.panel('stepgo').click(); await expect(H.panel('stepgo')).toHaveText('CANCEL'); await expect.poll(() => page.evaluate(() => !!kwApp.sim.guide)).toBe(true);
  await at(page, 19, 10); await at(page, 19, 14); await page.waitForTimeout(1200); await expect(box(page)).toContainText('Step 1 of 9'); await at(page, 19, 13.5); await page.waitForTimeout(500); await expect(box(page)).toContainText('Step 1 of 9');
  await at(page, 19, 2); await expect(box(page)).toContainText('Step 2 of 9'); await expect(H.panel('stepgo')).toHaveText('CANCEL'); await expect.poll(() => page.evaluate(() => kwApp.lathe.go && kwApp.lathe.go.z)).toBe(13);
  await H.panel('stepgo').click(); await expect.poll(() => page.evaluate(() => [kwApp.lathe.go, kwApp.sim.guide || null])).toEqual([null, null]); await H.panel('stepgo').click(); await page.evaluate(() => kwApp.points.choose(null)); await expect.poll(() => page.evaluate(() => [kwApp.lathe.go, kwApp.sim.guide || null])).toEqual([null, null]);
});
test('in Points, where the ELS cuts the slope itself, there are no stairs', async ({ app: page }) => { const H = hands(page, 'points'); await H.open(SET, 30, 0); await H.tap(10, 14); await expect(H.panel('section')).toBeVisible(); await expect(H.panel('stairs')).toHaveCount(0); });
