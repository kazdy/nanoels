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

// "The chuck yellow or some sign" (the owner): no chuck limit = yellow jaws and a sign; a tap on the sign or on the jaws leads to SET HERE of the chuck, then back
for (const view of ['dro', 'lathe']) for (const what of ['sign', 'jaws']) test(`${view}: no chuck limit is seen on the chuck, a tap on the ${what} sets it`, async ({ app: page }) => {
  const V = `(${JSON.stringify(view)} === 'dro' ? kwApp.views.dro.view : kwApp.lathe.view)`, tags = () => page.evaluate(`(() => { const V = ${V}; V.draw(); const r = V.cv.getBoundingClientRect(); return V.s.noChuck ? V.tags.filter((t) => t.id === 'stick').map((t) => [r.left + (t.x + t.w - 12) * r.width / V.w, r.top + (t.y + 14) * r.height / V.h]) : []; })()`);
  await page.evaluate((v) => { kwApp.sim.limClear(0); kwApp.go(v); }, view); await at(page, 40, -20); await expect.poll(async () => (await tags()).length).toBe(2); if (SHOTS) await page.screenshot({ path: `${SHOTS}/nochuck-${view}.png` });
  const [x, y] = (await tags())[what === 'sign' ? 0 : 1]; await page.mouse.click(x, y); await expect.poll(() => page.evaluate(() => kwApp.lathe.zerosOpen)).toBe(true); await expect(page.locator('.zr.sel')).toHaveAttribute('data-z', 'chuck'); await expect(page.locator('body')).toContainText('Drive close to the jaws, then SET HERE'); await page.waitForTimeout(400); if (SHOTS) await page.screenshot({ path: `${SHOTS}/nochuck-${view}-set.png` });
  await page.getByRole('button', { name: /SET HERE/ }).first().click(); await expect.poll(() => page.evaluate(() => kwApp.sim.lim[0] !== null)).toBe(true); await page.evaluate(() => kwApp.lathe.zeros(false));
  await expect.poll(async () => (await tags()).length).toBe(0); await page.waitForTimeout(400); if (SHOTS) await page.screenshot({ path: `${SHOTS}/nochuck-${view}-after.png` });
});
for (const pts of [false, true]) test(`the sign is always in the picture and covers no tool tip and no point${pts ? ', with points' : ''}`, async ({ app: page }) => {
  await page.evaluate((pts) => { kwApp.sim.limClear(0); if (pts) kwApp.points.set([{ d: 5, z: 0.8 }, { d: 13, z: 0.9 }, { d: 13, z: 5.8 }, { d: 19, z: 9 }], 22.879); kwApp.go('dro'); }, pts);
  for (const scale of ['FIT', '5:1', '1:1', '1:5']) { await page.getByRole('button', { name: scale, exact: true }).click(); for (const [z, x] of [[-2, -14], [5, -14], [15, -12], [15, -8], [30, -18], [60, -16], [60, -30]]) { await at(page, z, x);
    const bad = await page.evaluate(() => { const V = kwApp.views.dro.view; V.draw(); V.draw(); const t = V.tags.find((q) => q.id === 'stick'); if (!t) return 'no sign'; if (t.x < 0 || t.y < 0 || t.x + t.w > V.w || t.y + t.h > V.h) return 'outside'; const P = [['tool', V.X(V.s.tool.z), V.Y(Math.abs(V.s.tool.x))], ...(V.s.marks || []).map((m) => [m.label || 'point', V.X(m.z), V.Y(m.r)])]; return P.filter(([, X, Y]) => X > t.x && X < t.x + t.w && Y > t.y && Y < t.y + t.h).map((q) => q[0]).join(); });
    expect(bad, `${scale} Z ${z} X ${x}`).toBe(''); if (SHOTS) await page.screenshot({ path: `${SHOTS}/s${pts ? 'p' : ''}-${scale.replace(':', 'to')}-${z}${x}.png` }); } }
});
