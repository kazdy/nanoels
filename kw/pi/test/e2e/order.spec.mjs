// The owner's own order of the points (Image 73): a row pulled by its grip, the readouts go to the next one. And metal goes from the drawing only while the spindle turns.
import { test, expect } from './app.mjs';
import { hands } from './hands.mjs';

const O4 = [[18, 12], [11.5, 3.757], [11.5, 8.711], [3.5, 3.757]];       // his numbers, 10 mm further from the face
const V21 = Array.from({ length: 21 }, (_, i) => [10 + i, 4 + 5 * i]);
const names = (page) => page.evaluate(() => [...document.querySelectorAll('.view.on .lpt')].map((e) => e.querySelector('i').textContent));
const picked = (page) => page.evaluate(() => kwApp.points.pts[kwApp.points.picked()]?.name ?? null);
const nodes = (page) => page.evaluate(() => JSON.stringify(kwApp.points.shape.nodes));
const place = async (page, d, z) => { await page.evaluate(([d, z]) => { kwApp.sim.x = -d / 2; kwApp.sim.z = z; }, [d, z]); await expect.poll(() => page.evaluate(() => kwApp.els.st.z.pos)).toBeCloseTo(z, 3); };

for (const where of ['points', 'dro']) test.describe(`own order in ${where}`, () => {
  const row = (page, n) => page.locator('.view.on .lpt').filter({ has: page.locator(`i:text-is("${n}")`) });
  const open = async (page, set = O4, bar = 25, face = 0) => { const H = hands(page, where); await H.open(set, bar, face); await page.evaluate(() => { kwApp.sim.x = -30; kwApp.sim.z = -25; kwApp.points.hist.clear(); }); await page.waitForTimeout(120); return H; };
  const pull = async (page, a, b, hold = 0) => {
    const g = await row(page, a).locator('.grip').boundingBox(), t = await row(page, b).boundingBox(), x = g.x + g.width / 2, y1 = t.y + t.height / 2; await page.mouse.move(x, g.y + g.height / 2); await page.mouse.down(); await page.mouse.move(x, (g.y + y1) / 2, { steps: 4 }); await page.mouse.move(x, y1, { steps: 4 });
    if (hold) await page.waitForTimeout(hold); await page.mouse.up(); await page.waitForTimeout(80);
  };
  const more = (page) => (where === 'dro' ? page.locator('.dcol') : page.locator('.view.on .side')).getByRole('button', { name: 'MORE' }).click();

  test('a row pulled by its grip: the list and the next point change, the shape and the numbers do not; UNDO and ORDER put it back', async ({ app: page }, info) => {
    const H = await open(page), was = await nodes(page), pts = await H.pts(); expect(await names(page)).toEqual(['P1', 'P3', 'P2', 'P4']);
    await pull(page, 'P4', 'P1'); expect(await names(page)).toEqual(['P4', 'P1', 'P3', 'P2']); expect(await nodes(page)).toBe(was); expect(await H.pts()).toEqual(pts); expect(await picked(page), 'pulling chooses nothing').toBeNull();
    await page.screenshot({ path: info.outputPath(`own-${where}.png`) }); expect(await page.evaluate(() => [...window.clipped(), ...window.hiddenParts()])).toEqual([]);
    await H.btn('UNDO').click(); expect(await names(page)).toEqual(['P1', 'P3', 'P2', 'P4']);
    await pull(page, 'P1', 'P4'); expect(await names(page)).toEqual(['P3', 'P2', 'P4', 'P1']);
    // a new point goes to the end of the own order; it stays after a reload
    await page.evaluate(() => { kwApp.points.change([...kwApp.points.pts, { name: 'P5', d: 15, z: 10 }]); }); expect(await names(page)).toEqual(['P3', 'P2', 'P4', 'P1', 'P5']); expect(await page.evaluate(() => JSON.parse(localStorage.getItem('kw-dro-points')).map((p) => p.o))).toEqual([3, 1, 0, 2, undefined]);
    await more(page); await page.screenshot({ path: info.outputPath(`more-${where}.png`) }); expect(await page.evaluate(() => window.clipped())).toEqual([]); await page.locator('#layer').getByRole('button', { name: /^ORDER/ }).click(); expect(await names(page)).toEqual(['P1', 'P5', 'P3', 'P2', 'P4']);
  });

  test('driven to the chosen point: both readouts go on to the next one of the own order, and stay at the last', async ({ app: page }) => {
    await open(page); await pull(page, 'P4', 'P1'); await row(page, 'P4').locator('.pgo').click(); expect(await picked(page)).toBe('P4'); await page.waitForTimeout(200);
    await place(page, 3.5, 3.757); await expect.poll(() => picked(page)).toBe('P1'); await place(page, 18, 12); await expect.poll(() => picked(page)).toBe('P3'); await place(page, 11.5, 8.711); await expect.poll(() => picked(page)).toBe('P2');
    await place(page, 11.5, 3.757); await page.waitForTimeout(1000); expect(await picked(page)).toBe('P2');
    // tapped where the tool already stands: it stays, so that it can be changed
    await place(page, 18, 12); await row(page, 'P1').locator('.pgo').click(); await row(page, 'P2').locator('.pgo').click(); await page.waitForTimeout(1000); expect(await picked(page)).toBe('P1');
  });

  test('GO THERE holds the stop: nothing goes on by itself while the ELS keeps the tool at the point; without an own order nothing goes on either', async ({ app: page }) => {
    const H = await open(page); await row(page, 'P1').locator('.pgo').click(); await place(page, 18, 12); await page.waitForTimeout(1000); expect(await picked(page), 'order of the drawing').toBe('P1');
    await place(page, 40, -20); await row(page, 'P1').locator('.pgo').click(); await pull(page, 'P4', 'P1'); await row(page, 'P4').locator('.pgo').click(); await page.waitForTimeout(300); await H.btn('GO THERE').click(); await expect.poll(() => page.evaluate(() => !!kwApp.sim.guide)).toBe(true);
    await place(page, 3.5, 3.757); await page.waitForTimeout(1100); expect(await picked(page)).toBe('P4'); expect(await page.evaluate(() => !!kwApp.sim.guide)).toBe(true);
  });

  test('21 points: a row pulled to the edge scrolls the list; while the machine runs nothing can be pulled', async ({ app: page }) => {
    await open(page, V21, 40, 0); await page.evaluate(() => { document.querySelector('.view.on .lpts').scrollTop = 0; }); const L = await page.locator('.view.on .lpts').boundingBox(), g = await row(page, 'P20').locator('.grip').boundingBox();
    await page.mouse.move(g.x + 9, g.y + 20); await page.mouse.down(); await page.mouse.move(g.x + 9, L.y + L.height - 4, { steps: 6 }); await expect.poll(() => page.evaluate(() => document.querySelector('.view.on .lpts').scrollTop)).toBeGreaterThan(300); await page.mouse.up(); await page.waitForTimeout(80);
    expect((await names(page)).indexOf('P20')).toBeGreaterThan(6);
    const now = await names(page); await page.evaluate(() => { const S = kwApp.sim; S.setSpindleSwitch(0); S.x = -13; S.z = -2; return kwApp.els.setup({ mode: 4, aux: true, zr: -2, zl: 30, xo: -12.5, xi: -11 }).then(() => { S.setSpindleSwitch(1); S.setPot(0.5); S.perm = true; S.handRun = true; S.spDir = 1; S.start(); }); });
    if (where === 'dro') await page.evaluate(() => kwApp.go('dro')); if (await page.evaluate(() => kwApp.els.st.on) && await page.locator('.view.on .grip').count()) { const v = page.locator('.view.on .lpt').first(); await expect(v.locator('.grip')).toHaveClass(/off/); } expect(await page.evaluate(() => kwApp.points.order().map((i) => kwApp.points.pts[i].name))).toEqual(now);
  });

  test('driving by hand takes metal off the drawing only while the spindle turns', async ({ app: page }) => {
    await open(page, [], 25, 0).catch(() => {}); const at = () => page.evaluate(() => kwApp.points.part.at(5)), jog = async () => { for (let z = -4; z <= 10; z += 0.5) { await page.evaluate((z) => { kwApp.sim.x = -10; kwApp.sim.z = z; }, z); await page.waitForTimeout(45); } };
    await page.evaluate(() => { kwApp.points.part.fresh(); kwApp.points.change([], '', 25, 0); kwApp.sim.setSpindleSwitch(0); }); await expect.poll(() => page.evaluate(() => kwApp.els.st.rpm)).toBe(0); await jog(); expect(await at()).toBeCloseTo(25, 2);
    await place(page, 30, -5); await page.evaluate(() => { const S = kwApp.sim; S.setSpindleSwitch(1); S.setPot(0.5); S.perm = true; S.handRun = true; S.spDir = 1; }); await expect.poll(() => page.evaluate(() => kwApp.els.st.rpm)).toBeGreaterThan(100); await jog(); expect(await at()).toBeCloseTo(20, 1);
  });
});

// Image 74: AUTO was switched off, but its point and its stop stayed until CANCEL
for (const [how, own] of [['the nearest point', false], ['his own order', true]]) test(`AUTO of the DRO, ${how}: a second tap takes away all that it switched on; so does another screen`, async ({ app: page }) => {
  const H = hands(page, 'dro'), auto = page.locator('.dauto'), state = () => page.evaluate(() => [kwApp.points.picked() >= 0, !!kwApp.lathe.go, !!kwApp.sim.guide]); await H.open(O4, 25, 0); if (own) await page.evaluate(() => kwApp.points.reorder(3, 0));
  const off = async () => { await expect.poll(state).toEqual([false, false, false]); for (const k of ['x', 'z']) await expect(page.locator(`.dro [data-axis="${k}"] .kgo`)).toHaveText('GO TO'); };
  await auto.click(); await expect(auto).toHaveClass(/on/); await expect.poll(state).toEqual([true, true, true]); await auto.click(); await expect(auto).not.toHaveClass(/on/); await off();
  await page.waitForTimeout(500); expect(await state(), 'it does not come back').toEqual([false, false, false]);
  await auto.click(); await expect.poll(state).toEqual([true, true, true]); await page.evaluate(() => kwApp.go('lathe')); await expect.poll(state).toEqual([false, false, false]); await page.evaluate(() => kwApp.go('dro')); await expect(auto).not.toHaveClass(/on/); await off();
  // a point chosen by hand is his: AUTO ends, the point stays
  await auto.click(); await expect.poll(state).toEqual([true, true, true]); await page.evaluate(() => kwApp.points.choose({ edge: { pt: (kwApp.points.picked() + 1) % 4 } })); await expect(auto).not.toHaveClass(/on/); await expect.poll(state).toEqual([true, false, false]);
});
