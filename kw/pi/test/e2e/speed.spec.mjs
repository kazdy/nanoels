// Image 77: "will turn at 2000 rpm but I do not see where I can set it". The top speed of a program, on the Program tab and before "ELS cuts it".
import { test, expect } from './app.mjs';
const SHOTS = process.env.ZSHOTS || '', shot = async (page, n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${n}.png` }); };
const type = async (page, v) => { for (const k of String(v)) await page.locator(`#layer .np-key[data-k="${k}"]`).click(); await page.locator('#layer .row.end button').last().click(); await expect(page.locator('#layer .np')).toHaveCount(0); };
const word = async (page, w) => { for (const k of w) await page.locator('#layer .kbd-key').getByText(k, { exact: true }).click(); await page.locator('#layer .kbd').getByRole('button', { name: 'OK' }).click(); };
const text = (page) => page.evaluate(() => kwApp.sim.progs.get(kwApp.sim.wanted)), tile = (page) => page.locator('.side [data-set="speed"]'), top = async (page) => Math.max(...[...(await text(page)).replace(/\([^)]*\)/g, '').matchAll(/S(\d+)/g)].map((m) => +m[1]));

test('a shape cut by the ELS: the speed is said with its reason, a tap changes it, the program on the lathe has it, auto brings it back', async ({ app: page }) => {
  await page.evaluate(() => { kwApp.points.change([[7, 1], [11.5, 1], [11.5, 6], [18, 9]].map(([d, z], i) => ({ name: `P${i + 1}`, d, z })), '', 22.879, 0); kwApp.lathe.cutShape ? kwApp.lathe.cutShape() : 0; });
  await page.evaluate(async () => { const { cutShape } = await import('./editor/cutshape.js'); if (!document.querySelector('.cutshape')) cutShape(kwApp.lathe.ed); });
  const C = page.locator('#layer .cutown'), T = (k) => C.locator(`[data-set="${k}"]`); await expect(T('speed')).toContainText('2000'); await expect(C.locator('.on')).toContainText('NORMAL'); const f0 = await T('feed').locator('b').innerText(), d0 = await T('depth').locator('b').innerText();
  await C.getByRole('button', { name: /LIGHT/ }).click(); await expect(T('feed').locator('b')).not.toHaveText(f0); await expect(T('depth').locator('b')).not.toHaveText(d0); await C.getByRole('button', { name: /NORMAL/ }).click(); await expect(T('feed').locator('b')).toHaveText(f0);
  await T('speed').click(); await type(page, 1200); await expect(T('speed')).toContainText('1200'); await expect(T('speed')).toContainText('typed'); await T('feed').click(); await type(page, 0.1); await T('depth').click(); await type(page, 0.8); await expect(T('depth')).toContainText('Ø 0.8'); await T('spring').click(); await expect(T('spring')).toContainText('1');
  // kept under an own name, beside the ready ones
  await C.getByRole('button', { name: /SAVE THESE/ }).click(); await word(page, 'mysteel'); await expect(C.locator('[data-preset="mysteel"]')).toHaveClass(/on/); await shot(page, 'speed-sheet'); expect(await page.evaluate(() => window.clipped())).toEqual([]);
  await C.getByRole('button', { name: /HEAVY/ }).click(); await expect(T('speed')).toContainText('auto'); await C.locator('[data-preset="mysteel"]').click(); await expect(T('speed')).toContainText('1200'); await expect(T('feed')).toContainText('0.1');
  await page.getByRole('button', { name: /ELS cuts it/ }).click(); await expect(tile(page)).toContainText('1200 rpm'); await expect(tile(page)).toContainText('mysteel'); expect(await top(page)).toBe(1200); await page.waitForTimeout(4200); await shot(page, 'speed-program'); expect(await page.evaluate(() => window.clipped())).toEqual([]);
  // the first stop is the tool: START says that the chuck stands
  await expect(page.locator('#line .t')).toContainText('the chuck stays off'); await expect(page.locator('.side .lact')).toContainText('the chuck stays off');
  // the stored program: the same settings, before START
  await tile(page).click(); await expect(C.locator('.on')).toContainText('mysteel'); await T('speed').click(); await type(page, 800); await shot(page, 'speed-stored'); await page.getByRole('button', { name: 'USE THESE' }).click(); await expect(tile(page)).toContainText('800 rpm'); expect(await top(page)).toBe(800); expect(await text(page)).toContain('F0.1');
  await tile(page).click(); await C.getByRole('button', { name: /NORMAL/ }).click(); await page.getByRole('button', { name: 'Cancel' }).click(); expect(await top(page)).toBe(800);
  await tile(page).click(); await C.getByRole('button', { name: /NORMAL/ }).click(); await page.getByRole('button', { name: 'USE THESE' }).click(); await expect(tile(page)).toContainText('2000 rpm'); expect(await top(page)).toBe(2000);
  // finished, START pressed once more: it asks, so the screen does not say DONE
  await page.evaluate(() => { kwApp.sim.end = 'done'; }); await expect(page.locator('#state')).toHaveText('DONE'); await page.evaluate(() => { kwApp.sim.setup = 2; }); await expect(page.locator('#state')).toHaveText('READY');
});
test('own sets on their page in Settings: new, change, rename, delete', async ({ app: page }) => {
  const name = (v) => word(page, v), sets = () => page.evaluate(() => kwApp.machine.presets);
  await page.evaluate(() => kwApp.go('settings')); await page.locator('.s-nav [data-k="cuts"]').click(); await page.getByRole('button', { name: '+ NEW SET' }).click(); await name('fine'); const card = page.locator('[data-set="fine"]'); await expect(card).toBeVisible();
  await card.locator('[data-k="rpm"]').click(); await type(page, 900); await card.locator('[data-k="f"]').click(); await type(page, 0.05); await card.locator('[data-k="doc"]').click(); await type(page, 0.4); await card.locator('[data-k="spring"]').click(); await expect(card).toContainText('900 rpm, feed 0.05, Ø 0.4, 1 spring'); await shot(page, 'speed-settings');
  expect(await sets()).toEqual([{ name: 'fine', rpm: 900, f: 0.05, doc: 0.2, spring: 1 }]);
  await page.getByRole('button', { name: 'RENAME' }).click(); await name('st'); await expect(page.locator('[data-set="finest"]')).toBeVisible(); await page.getByRole('button', { name: 'DELETE' }).click(); await page.locator('#layer').getByRole('button', { name: 'DELETE' }).click(); await expect(page.locator('[data-set="finest"]')).toHaveCount(0); expect(await sets()).toEqual([]);
});
test('a program from CAM: lowered in the text and raised again; one that feeds per minute is left alone', async ({ app: page }) => {
  const cam = 'G21 G90 G95\nG97 S1800 M3\nG0 X40 Z-5\nG0 X30\nG1 Z10 F0.1\nG0 X40\nM5\nM2\n';
  await page.evaluate(async (t) => { await kwApp.sendToEls('cam1', t, { ask: false }); await new Promise((r) => setTimeout(r, 400)); kwApp.go('lathe', 'program'); }, cam); await expect(tile(page)).toContainText('1800 rpm'); await tile(page).click(); await type(page, 900); await expect(tile(page)).toContainText('900 rpm'); expect(await top(page)).toBe(900);
  await tile(page).click(); await page.locator('#layer').getByRole('button', { name: 'auto', exact: true }).click(); await expect(tile(page)).toContainText('1800 rpm'); expect(await top(page)).toBe(1800);
  await page.evaluate((t) => kwApp.sendToEls('cam2', t.replace('G95', 'G94').replace('F0.1', 'F100'), { ask: false }), cam); await expect(tile(page)).toContainText('per minute'); await expect(tile(page)).toBeDisabled();
});
test('the G-code of a program: seen, a line changed by hand, a wrong line is not sent, and back to the program as it was made', async ({ app: page }) => {
  await page.evaluate(() => { kwApp.points.change([[7, 1], [11.5, 1], [11.5, 6], [18, 9]].map(([d, z], i) => ({ name: `P${i + 1}`, d, z })), '', 22.879, 0); kwApp.lathe.cutShape ? kwApp.lathe.cutShape() : 0; });
  await page.evaluate(async () => { const { cutShape } = await import('./editor/cutshape.js'); if (!document.querySelector('.cutshape')) cutShape(kwApp.lathe.ed); }); await page.getByRole('button', { name: /ELS cuts it/ }).click(); await expect(tile(page)).toContainText('rpm');
  const open = () => page.locator('.side [data-k="gcode"]').click(), G = page.locator('.gc'), before = await text(page), send = page.getByRole('button', { name: 'SEND TO THE LATHE' }), line = async (re) => page.evaluate((s) => kwApp.sim.progs.get(kwApp.sim.wanted).split('\n').findIndex((l) => new RegExp(s).test(l)) + 1, re);
  await open(); await expect(send).toBeDisabled(); await expect(G.locator('[data-line="1"]')).toBeVisible(); await shot(page, 'gcode'); const B = await send.boundingBox(), D = await page.locator('.gcs').boundingBox(); expect(B.y + B.height).toBeLessThanOrEqual(D.y + D.height - 8); expect(D.y + D.height).toBeLessThanOrEqual(720); expect(await page.evaluate(() => window.clipped())).toEqual([]);
  const n = await line('^G97 S'), L = G.locator(`[data-line="${n}"]`), edit = async (t) => { if (!/ on/.test(await L.getAttribute('class'))) await L.click(); await page.getByRole('button', { name: 'CHANGE LINE' }).click(); for (let i = 0; i < 40; i++) await page.keyboard.press('Backspace'); await page.keyboard.type(t); await page.keyboard.press('Enter'); };
  await G.evaluate((e, y) => { e.scrollTop = y; }, (n - 3) * 44); await edit('g97 s700 m8'); await expect(page.locator('.gc-say')).toContainText('M8 is not supported'); await expect(send).toBeDisabled(); await shot(page, 'gcode-bad');
  await page.getByRole('button', { name: 'UNDO' }).click(); await expect(page.locator('.gc-say')).not.toContainText('M8'); await edit('g97 s700 m3'); await expect(L).toContainText('G97 S700 M3'); await send.click(); await expect(page.locator('.gc')).toHaveCount(0);
  expect((await text(page)).split('\n')[n - 1]).toBe('G97 S700 M3'); await expect(page.locator('.side .lprog')).toContainText('changed by hand'); await page.waitForTimeout(4200); await shot(page, 'gcode-hand');
  // lines added and taken away
  await open(); await G.locator('[data-line="2"]').click(); await page.getByRole('button', { name: '+ LINE BELOW' }).click(); for (const k of 'G1 X') await page.locator('#layer .kbd-key').getByText(k === ' ' ? 'space' : k, { exact: true }).click(); await shot(page, 'gcode-keys'); await page.keyboard.press('Enter'); await expect(page.locator('.gc-say')).toContainText('X needs a number'); await page.getByRole('button', { name: 'DELETE LINE' }).click(); await expect(send).toBeDisabled();
  await page.getByRole('button', { name: 'WITHOUT MY CHANGES' }).click(); await page.getByRole('button', { name: 'BACK', exact: true }).click(); await expect(page.locator('.gc')).toHaveCount(0); expect(await text(page)).toBe(before); await expect(page.locator('.side .lprog')).not.toContainText('changed by hand');
});
test('G-code of a part in Part: changed by hand it goes to Check, and Shape makes it new', async ({ app: page }) => {
  await page.evaluate(async () => { const { TEMPLATES, fromTemplate } = await import('./templates.js'); kwApp.setProgram(fromTemplate(TEMPLATES[0])); kwApp.go('part', 'shape'); }); await page.locator('.p-dots').click(); await page.getByRole('button', { name: 'SHOW G-CODE' }).click();
  await page.locator('.gc [data-line="2"]').click(); await page.getByRole('button', { name: '+ LINE BELOW' }).click(); await page.keyboard.type('(my note)'); await page.keyboard.press('Enter'); await page.getByRole('button', { name: 'USE IT' }).click(); await expect(page.locator('.p-steps .on')).toContainText('Check');
  await page.locator('.p-dots').click(); await page.getByRole('button', { name: 'SHOW G-CODE' }).click(); await expect(page.locator('.gc')).toContainText('(my note)'); await page.locator('#layer .x').click();
  await page.locator('.p-steps [data-n="1"]').click(); await page.getByRole('button', { name: 'BACK', exact: true }).click(); await expect(page.locator('.p-steps .on')).toContainText('Shape');
});
