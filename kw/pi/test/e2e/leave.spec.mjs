// The owner, 2026-12-26: after a touch-off the program first takes the tool off the material, goes in front of the face, and only there the spindle starts. Limits hold on the way
import { test, expect } from './app.mjs';
const SHOTS = process.env.ZSHOTS || '';
const load = (page, tail) => page.evaluate(async (tail) => {
  const { TEMPLATES, fromTemplate } = await import('./templates.js'), { generate } = await import('./gen.js'); const p = fromTemplate(TEMPLATES[0]); p.name = 'part1'; const g = generate(p, kwApp.ctx()); if (tail) { kwApp.sim.limSet(1, tail); while (kwApp.els.st.lim.tail !== tail) await new Promise((r) => setTimeout(r, 20)); }
  return [await kwApp.sendToEls('part1', g.gcode, { ask: false, program: p }), (await kwApp.programOf('part1') || {}).text || ''];
}, tail);
test('the tool leaves the material before the spindle starts', async ({ app: page }) => {
  const [ok, text] = await load(page, 0); expect(ok).toBe(true); expect(text).toMatch(/G29\.1 P1 Q1\nG0 X-16 Z-3\nG97 S\d+ M3/);
});
test('a tailstock limit brings the tool change closer, a limit at the face refuses the program', async ({ app: page }) => {
  const [ok, text] = await load(page, -20); expect(ok).toBe(true); expect(text).toContain('Z-19.5'); expect(text).not.toContain('Z-60');
  expect((await load(page, -1))[0]).toBe(false); await expect(page.locator('body')).toContainText('past the tailstock limit');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/leave-refused.png` });
});
test('the program runs that way on the machine: off the bar, in front of the face, then the spindle; the card says it', async ({ app: page }) => {
  await load(page, -20); await page.evaluate(() => kwApp.go('lathe')); const press = () => page.evaluate(() => { kwApp.sim.panel(30, true); kwApp.sim.panel(30, false); });
  for (let i = 0; i < 4 && !(await page.evaluate(() => kwApp.sim.m0)); i++) { await press(); await page.waitForTimeout(400); }
  expect(await page.evaluate(() => kwApp.sim.m0), await page.evaluate(() => kwApp.sim.st.prompt)).toBe(true);
  await page.evaluate(() => { const s = kwApp.sim; s.x = -15; s.z = 6; }); const box = page.locator('.card2'); await expect(box).toBeVisible();      // the tool touches the bar, 6 mm behind the face
  for (let i = 0; i < 8; i++) { const b = box.locator('button:not([disabled])').first(); if (!(await b.count()) || (await box.innerText()).includes('moves away')) break; await b.click(); await page.waitForTimeout(250); const n = page.locator('#layer .np'); if (await n.count()) { await page.keyboard.type('30'); await page.keyboard.press('Enter'); await page.waitForTimeout(250); } }
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/leave-card.png` });
  const way = await page.evaluate(async () => { const s = kwApp.sim, a = [s.x, s.z], out = []; s.panel(30, true); s.panel(30, false); for (let t = 0; t < 400 && out.length < 400; t++) { await new Promise((r) => setTimeout(r, 15)); out.push([s.x, s.z, s.sp.dir]); if (s.sp.dir === 3) break; } return { a, out }; });
  const at = way.out.at(-1), first = way.out.find(([x, z]) => Math.abs(x - way.a[0]) > 0.05); expect(at[2]).toBe(3); expect(first[0]).toBeLessThan(way.a[0]); expect(first[1]).toBeLessThan(way.a[1]); expect(at[0]).toBeCloseTo(-16, 1); expect(at[1]).toBeCloseTo(-3, 1); for (const [x, z] of way.out) expect(x < way.a[0] + 0.01 && z < way.a[1] + 0.01).toBe(true);
});
