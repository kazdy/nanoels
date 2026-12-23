// the owner's cases, as he does them: real clicks on the real buttons, the simulated lathe is the machine. No fixed waits: every step waits for what it expects.
import { test, expect } from './app.mjs';

const drive = (page, x, z) => page.evaluate(([x, z]) => { const s = kwApp.sim; if (x !== null) s.x = -x / 2; if (z !== null) s.z = z; }, [x, z]);
const here = (page, z) => expect.poll(() => page.evaluate(() => Math.round(kwApp.els.st.z.pos * 1000) / 1000)).toBe(z);
const bar = (page) => page.evaluate(() => { const P = kwApp.points; return { face: P.faceZ(), given: P.face, d: P.bar, pts: P.pts.map((p) => Number(p.z)), turned: P.turned.map((t) => t.z) }; });
const quiet = (page) => page.evaluate(() => { kwApp.sim.setSpindleSwitch(0); kwApp.sim.guide = null; kwApp.points.change([], '', 0, null); });

test('points to the right with ADD POINT HERE: all names, all tags, each at its own point', async ({ app: page }, testInfo) => {
  await quiet(page); await page.getByRole('button', { name: 'Points', exact: true }).click(); await drive(page, 57.359, 0); await here(page, 0);
  const steps = [-5, -10, -16, -21, -25.916, -29.516, -34.312];
  for (const [i, z] of steps.entries()) {
    await drive(page, null, z); await here(page, z);
    await page.getByRole('button', { name: /ADD POINT HERE/ }).click();
    await expect.poll(() => page.evaluate(() => kwApp.points.pts.length)).toBe(i + 1);
  }
  const v = await page.evaluate(() => { const V = kwApp.views.lathe.L.view; V.key = ''; V.draw(); return { names: V.nameBoxes.map((n) => n.label), z0: V.s.bar.z0, top: V.s.dims.filter((d) => d.type === 'dia').map((d) => d.label), bad: [] }; });
  expect(v.names).toEqual(['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7']);
  expect(v.z0).toBe(-34.312);                                    // the bar reaches to the first point you can see
  expect(v.top).toContain('P1 to P7');
  await expect(page.locator('.lathe .barbtn')).toContainText('from Z −34.312');
  await testInfo.attach('points-owner', { body: await page.screenshot(), contentType: 'image/png' });
});

test('blade in the DRO: T3 plunged in a bar of Ø25 leaves its slot under the drawn blade', async ({ app: page }, testInfo) => {
  await quiet(page); await page.evaluate(async () => { kwApp.points.change([], '', 25, null); await kwApp.setActive({ tool: 'T3' }); });
  await page.getByRole('button', { name: 'DRO', exact: true }).click();
  await drive(page, 17, 40); await here(page, 40); await drive(page, null, 28.862); await here(page, 28.862);
  for (let d = 17; d > 6.3; d -= 1.5) { await drive(page, d, null); }
  await drive(page, 6.224, null); await expect.poll(() => page.evaluate(() => Math.round(Math.abs(kwApp.els.st.x.pos) * 2 * 1000) / 1000)).toBe(6.224);
  await expect(page.locator('.dro')).toContainText('6.224');
  // the metal that is gone lies between Z 26.862 and 28.862: the width of the blade, from its chuck-side edge towards the tailstock
  const slot = await page.evaluate(() => { const F = kwApp.views.dro.stock, cut = []; for (let i = 0; i < F.n; i++) if (F.r[i] < 12.5 - 1e-3 && F.zAt(i) > 0) cut.push(F.zAt(i)); return [Math.min(...cut), Math.max(...cut)]; });
  expect(slot[0]).toBeCloseTo(26.862, 0); expect(slot[1]).toBeCloseTo(28.862, 0);
  await testInfo.attach('dro-blade', { body: await page.screenshot(), contentType: 'image/png' });
});

test('short bar, drive away, Z = 0: nothing moves against the tool', async ({ app: page }) => {
  await quiet(page); await page.evaluate(() => kwApp.points.change([{ name: 'P1', d: 30, z: -10 }], '', 60, 0));
  await drive(page, 40, -30); await here(page, -30);
  const before = await bar(page); expect(before.face - -30).toBe(30);
  await page.getByRole('button', { name: 'Z = 0', exact: true }).click();
  await here(page, 0);
  const after = await bar(page);
  expect(after.face - 0).toBe(30);                               // the bar is as far from the tool as before
  expect(after.pts[0]).toBe(20);                                 // so is the point
  await expect(page.locator('.lathe .barbtn')).toContainText('from Z 30');
  await page.locator('#line').getByRole('button', { name: 'UNDO', exact: true }).click();     // and undo puts all back
  await here(page, -30); expect((await bar(page)).pts[0]).toBe(-10);
});

for (const where of ['dro', 'turn']) test(`BAR STARTS HERE in ${where}`, async ({ app: page }) => {
  await quiet(page);
  if (where === 'dro') await page.getByRole('button', { name: 'DRO', exact: true }).click(); else await page.getByRole('button', { name: 'Turn', exact: true }).click();
  await drive(page, 40, -4.5); await here(page, -4.5);
  await page.locator(`.${where === 'dro' ? 'dro' : 'lathe'} .barbtn`).click();
  await expect(page.getByText('The bar', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: /BAR STARTS HERE/ }).click();
  await expect.poll(async () => (await bar(page)).face).toBe(-4.5);
  await drive(page, null, 3); await here(page, 3);                                   // the sheet stays open and follows the tool
  await expect(page.getByRole('button', { name: /BAR STARTS HERE/ })).toContainText('3');
  await page.getByRole('button', { name: /BAR STARTS HERE/ }).click();
  await expect.poll(async () => (await bar(page)).face).toBe(3);
  await expect(page.locator(`.${where === 'dro' ? 'dro' : 'lathe'} .barbtn`)).toContainText('from Z 3');
});

test('cut by hand in the DRO, then a new zero: the cut stays where it is', async ({ app: page }) => {
  await quiet(page); await page.evaluate(async () => { kwApp.points.change([], '', 25, 0); await kwApp.setActive({ tool: 'T3' }); });
  await page.getByRole('button', { name: 'DRO', exact: true }).click();
  await drive(page, 26, 10); await here(page, 10); for (let d = 26; d >= 14; d -= 2) { await drive(page, d, null); await expect.poll(() => page.evaluate(() => Math.round(-kwApp.els.st.x.pos * 2))).toBe(d); }
  // where the slot lies against the tool, and how much metal is gone altogether
  const look = () => page.evaluate(() => { const F = kwApp.views.dro.stock, z = kwApp.els.st.z.pos, cut = []; for (let i = 0; i < F.n; i++) if (F.r[i] > 0 && F.r[i] < 12.4) cut.push(F.zAt(i) - z); return cut.length ? [+Math.min(...cut).toFixed(1), +Math.max(...cut).toFixed(1), cut.length] : null; });
  const was = await look(); expect(was).not.toBeNull();
  await page.evaluate(() => kwApp.touchOff('z', 4, { scope: 'all' })); await here(page, 4);      // 6 mm: less than a jump, it must not count as a motion either
  await expect.poll(look).toEqual(was);
  await page.evaluate(() => kwApp.touchOff('x', 12)); await expect.poll(() => page.evaluate(() => Math.round(-kwApp.els.st.x.pos * 2))).toBe(12);
  await page.waitForTimeout(200); expect(await look()).toEqual(was);                          // a measured Ø is not a cut
  await page.evaluate(() => kwApp.touchOff('z', 0, { scope: 'all' })); await here(page, 0); await expect.poll(look).toEqual(was);
});

test('a tap on Chamfer opens Chamfer, also when a status of the old mode comes in between', async ({ app: page }) => {
  await quiet(page);
  for (const from of ['Turn', 'Thread', 'Face', 'Turn']) {
    await page.getByRole('button', { name: from, exact: true }).click();
    await page.evaluate(() => { const L = kwApp.lathe, keep = L.until; L.until = (f, ms) => { kwApp.views.lathe.status(L.st); return keep(f, ms); }; [...document.querySelectorAll('.ltabs button')].find((b) => b.textContent === 'Chamfer').click(); });      // the old status once more, in the middle of the change
    await expect.poll(() => page.evaluate(() => [kwApp.lathe.busy, kwApp.lathe.tab, kwApp.lathe.chamfer].join())).toBe('false,chamfer,true');
  }
});

test('MODE lever: MANUAL shows the DRO and feeding, AUTO the cycles; nothing changes while it cuts', async ({ app: page }) => {
  await quiet(page); const lever = (v) => page.evaluate((v) => kwApp.sim.setMode(v), v), rail = (n) => page.locator('#rail').getByRole('button', { name: n, exact: true }), mode = () => page.evaluate(() => kwApp.els.st.mode);
  await lever('auto'); await expect(rail('Lathe')).toBeVisible(); await expect(rail('DRO')).toBeHidden(); await expect(page.locator('#modebadge')).toHaveText('AUTO');
  await page.getByRole('button', { name: 'Turn', exact: true }).click(); await page.evaluate(() => { const S = kwApp.sim; S.x = -31; S.z = -2; for (const [k, v] of [['zr', 0], ['zl', 25], ['xo', -30], ['xi', -29]]) S.setStop(k, v); });
  await lever('manual'); await expect(rail('DRO')).toBeVisible(); await expect(rail('Lathe')).toBeHidden(); await expect(rail('Part')).toBeHidden(); await expect(page.locator('.view.on')).toHaveAttribute('data-v', 'dro'); await expect.poll(mode).toBe(0);
  // feeding along Z: the screen stays, the lever has to wait for STOP
  await page.evaluate(() => { const S = kwApp.sim; S.pitch = 0.1; S.setSpindleSwitch(1); S.setPot(0.5); S.permit?.(); S.perm = true; S.handRun = true; S.spDir = 1; });
  await expect.poll(() => page.evaluate(() => { const S = kwApp.sim; if (!S.on) S.start(); return S.on; })).toBe(true);
  await expect(page.locator('.view.on')).toHaveAttribute('data-v', 'dro'); await lever('auto'); await expect(page.locator('#line .t')).toContainText('MODE goes to AUTO'); expect(await mode()).toBe(0); await expect(page.locator('.view.on')).toHaveAttribute('data-v', 'dro');
  await page.evaluate(() => kwApp.sim.stop()); await expect(page.locator('.view.on')).toHaveAttribute('data-v', 'lathe'); await expect.poll(mode).toBe(4);
  expect(await page.evaluate(() => [kwApp.sim.getStop('zl'), kwApp.sim.getStop('xi')])).toEqual([25, -29]);                 // the sizes of Turn are still there
  await lever(null); await expect(rail('DRO')).toBeVisible(); await expect(rail('Lathe')).toBeVisible();
});

test('Carriage Lock: a program does not start, thrown while it cuts everything stands and the screen says why', async ({ app: page }) => {
  await quiet(page); await page.getByRole('button', { name: 'Turn', exact: true }).click();
  await page.evaluate(() => { const S = kwApp.sim; S.x = -31; S.z = -2; for (const [k, v] of [['zr', 0], ['zl', 25], ['xo', -30], ['xi', -29]]) S.setStop(k, v); S.setSpindleSwitch(1); S.setPot(0.5); S.perm = true; S.handRun = true; S.spDir = 1; S.setCarriage(true); });
  await expect(page.locator('#line .t')).toContainText('Carriage Lock is on'); await page.evaluate(() => kwApp.sim.start()); expect(await page.evaluate(() => kwApp.sim.on || kwApp.sim.setup)).toBeFalsy();
  await page.evaluate(() => kwApp.sim.setCarriage(false)); await expect.poll(() => page.evaluate(() => { const S = kwApp.sim; if (!S.on) S.start(); return S.on; })).toBe(true); await expect.poll(() => page.evaluate(() => kwApp.sim.z > 1)).toBe(true);
  await page.evaluate(() => kwApp.sim.setCarriage(true)); await expect(page.locator('#line .t')).toContainText('Release it, then START'); const z = await page.evaluate(() => kwApp.sim.z); await page.waitForTimeout(300); expect(await page.evaluate(() => kwApp.sim.z)).toBe(z);
  await page.evaluate(() => { kwApp.sim.setCarriage(false); kwApp.sim.stop(); });
});
