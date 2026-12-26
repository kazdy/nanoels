// The owner, 2026-12-27 (Image 81): in the DRO the tool drove into the chuck as if there were no limits, and zoomed out in Lathe the tool grew against the part.
import { test, expect } from './app.mjs';
const SHOTS = process.env.ZSHOTS || '';
const at = (page, z, x = -14) => page.evaluate(([x, z]) => { const s = kwApp.sim; s.x = x; s.z = z; }, [x, z]).then(() => page.waitForTimeout(350));
// where the picture has the tool, the break line and the jaws (px from the left)
const look = (page) => page.evaluate(() => { const V = (kwApp.view === 'dro' || document.querySelector('.dro')?.offsetParent ? kwApp.views.dro.view : kwApp.lathe.view); V.draw(); const t = V.s.tool; return { tool: V.X(t.z), brk: V.broken && V.brk ? V.brk.x : null, jaw: V.broken ? V.jawX ?? null : V.jawZ === null ? null : V.X(V.jawZ), broken: V.broken, k: V.k, ins: V.toolK }; });

for (const view of ['dro', 'lathe']) for (const scale of view === 'dro' ? ['FIT', '5:1', '1:1', '1:5'] : ['FIT']) for (const lim of [null, 90]) test(`${view} ${scale}, chuck limit ${lim ?? 'not set'}: the tool is never drawn behind the break line or in the jaws`, async ({ app: page }) => {
  await page.evaluate(([view, lim]) => { if (lim !== null) kwApp.sim.limSet(0, lim); else kwApp.sim.limClear(0); kwApp.points.set([{ d: 5, z: 0.8 }, { d: 13, z: 0.9 }, { d: 13, z: 5.8 }, { d: 19, z: 9 }], 22.879); kwApp.go(view); }, [view, lim]);
  if (view === 'dro') await page.getByRole('button', { name: scale, exact: true }).click();
  for (const z of [-5, 5, 20, 40, 62, 88]) { await at(page, z); const q = await look(page); if (q.brk !== null) expect(q.brk, `Z ${z}`).toBeLessThan(q.tool); if (q.jaw !== null) expect(q.jaw, `jaws, Z ${z}`).toBeLessThanOrEqual(q.tool + 0.5); if (SHOTS && [5, 62, 88].includes(z)) await page.screenshot({ path: `${SHOTS}/${view}-${scale.replace(':', 'to')}-${lim}-${z}.png` }); }
});
test('zoomed out the tool gets smaller with the part, zoomed in bigger', async ({ app: page }) => {
  for (const view of ['dro', 'lathe']) {
    await page.evaluate((v) => kwApp.go(v), view); await at(page, -2);
    const a = await look(page), z = async (f) => { await page.evaluate((f) => { const V = (kwApp.view === 'dro' || document.querySelector('.dro')?.offsetParent ? kwApp.views.dro.view : kwApp.lathe.view); V.whole(); V.draw(); V.zoomBy(f, V.X(V.s.tool.z), V.Y(Math.abs(V.s.tool.x))); }, f); return look(page); };
    const out = await z(0.6), inn = await z(2.5); expect(out.ins / a.ins, `${view} out`).toBeCloseTo(out.k / a.k, 2); expect(inn.ins / a.ins, `${view} in`).toBeCloseTo(inn.k / a.k, 2);
    if (SHOTS) { await z(0.6); await page.screenshot({ path: `${SHOTS}/${view}-out.png` }); }
  }
});
test('with a chuck limit the joystick stops at it, in the DRO too', async ({ app: page }) => {
  await page.evaluate(() => { kwApp.go('dro'); const s = kwApp.sim; s.limSet(0, 30); s.x = -14; s.z = 20; s.jogMul = 5; });
  const z = await page.evaluate(async () => { const { B } = await import('./h5sim.js'), s = kwApp.sim; s.panel(B.LEFT, true); s.step(20000); const z = s.z; s.panel(B.LEFT, false); return z; }); expect(z).toBeGreaterThan(29.9); expect(z).toBeLessThanOrEqual(30.01);
});
