// the owner's cases, as he does them: real clicks on the real buttons, the simulated lathe is the machine. No fixed waits: every step waits for what it expects.
import { test, expect } from './app.mjs';

const drive = (page, x, z) => page.evaluate(([x, z]) => { const s = kwApp.sim; if (x !== null) s.x = -x / 2; if (z !== null) s.z = z; }, [x, z]);
const here = (page, z) => expect.poll(() => page.evaluate(() => Math.round(kwApp.els.st.z.pos * 1000) / 1000)).toBe(z);
const bar = (page) => page.evaluate(() => { const P = kwApp.points; return { face: P.faceZ(), given: P.face, d: P.bar, pts: P.pts.map((p) => Number(p.z)), turned: P.part.steps().map((t) => t.z) }; });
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
  const slot = await page.evaluate(() => { const F = kwApp.points.part, cut = []; for (let i = 0; i < F.n; i++) if (F.r[i] < 12.5 - 1e-3 && F.zAt(i) > 0) cut.push(F.zAt(i)); return [Math.min(...cut), Math.max(...cut)]; });
  expect(slot[0]).toBeCloseTo(26.862, 0); expect(slot[1]).toBeCloseTo(28.862, 0);
  await testInfo.attach('dro-blade', { body: await page.screenshot(), contentType: 'image/png' });
});

test('short bar, drive away, Z = 0: nothing moves against the tool', async ({ app: page }) => {
  await quiet(page); await page.evaluate(() => kwApp.points.change([{ name: 'P1', d: 30, z: -10 }], '', 60, 0));
  await drive(page, 40, -30); await here(page, -30);
  const before = await bar(page); expect(before.face - -30).toBe(30);
  await page.getByRole('button', { name: 'SET Z', exact: true }).click(); await page.locator('.side .zt').click(); for (const k of ['0']) await page.locator(`#layer .np-key[data-k="${k}"]`).click(); await page.locator('#layer .row.end button').last().click();      // TYPE: this place is Z 0, the tool does not touch the face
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
  const look = () => page.evaluate(() => { const F = kwApp.points.part, z = kwApp.els.st.z.pos, cut = []; for (let i = 0; i < F.n; i++) if (F.r[i] > 0 && F.r[i] < 12.4) cut.push(F.zAt(i) - z); return cut.length ? [+Math.min(...cut).toFixed(1), +Math.max(...cut).toFixed(1), cut.length] : null; });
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
  await lever('auto'); await expect(rail('Lathe')).toBeVisible(); await expect(rail('DRO')).toBeVisible(); await expect(page.locator('#modebadge')).toHaveText('AUTO');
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

test('MANUAL: the small screen cannot choose a cycle, a program or a thread cycle, AUTO cannot feed; nothing is changed by trying', async ({ app: page }) => {
  await quiet(page); const run = (f, ...a) => page.evaluate(([f, a]) => new Function('S', 'a', f)(kwApp.sim, a), [f, a]), st = () => page.evaluate(() => { const S = kwApp.sim; return [S.mode, S.pitch, S.cone, S.cutoff, S.passes, JSON.stringify(S.stops)]; });
  await run("S.setMode('auto'); S.setMode('manual')"); const was = await st(); expect(was[0]).toBe(0);
  for (const code of [98, 99, 101, 102, 100, 105, 290, 380]) { await run('S.panel(a[0], true); S.panel(a[0], false)', code); expect(await st(), `code ${code}`).toEqual(was); await expect.poll(() => page.evaluate(() => kwApp.sim.prompt().text)).toBe('Turn MODE to AUTO for this'); }
  expect(await page.evaluate(() => kwApp.els.setup({ mode: 7, pitch: 1.5 }).then(() => 'ok', (e) => e.message))).toContain('Turn MODE to AUTO'); expect(await st()).toEqual(was);
  await page.evaluate(() => kwApp.go('lathe')); await expect(page.locator('.view.on')).toHaveAttribute('data-v', 'dro');
  await page.locator('.dro').getByRole('button', { name: 'MORE' }).click(); await page.getByRole('button', { name: /ZEROS & LIMITS/ }).last().click(); await expect(page.locator('.side .zp')).toContainText('Limits · optional'); await expect(page.locator('.side .zr.sel')).toHaveCount(1); await page.getByRole('button', { name: 'DONE', exact: true }).click(); await expect(page.locator('.view.on')).toHaveAttribute('data-v', 'dro');
  await run("S.setMode('auto')"); await expect(page.locator('.view.on')).toHaveAttribute('data-v', 'lathe'); await expect(page.locator('.ltabs [data-t="feed"]')).toBeHidden(); await run('S.panel(97, true)'); expect((await st())[0]).toBe(4);
  await run('S.setMode(null)');
});

test('Part: every cut and every step has its own delete button, UNDO brings it back', async ({ app: page }, info) => {
  await quiet(page); const n = () => page.evaluate(() => kwApp.program ? kwApp.program.ops.map((o) => o.op).join() : '');
  await page.evaluate(() => { kwApp.setProgram({ name: 'x', title: 'New part', kind: 'wizard', material: 'c45', stock: { d: 30, len: 60 }, ops: [{ op: 'face', p: {} }, { op: 'contour', tool: 'T1', p: {}, points: [{ d: 22, z: 0 }, { d: 22, z: 10 }, { d: 26, z: 10 }, { d: 26, z: 20 }, { d: 30, z: 20 }] }] }); kwApp.go('part', 'shape'); });
  await expect(page.locator('.p-opw')).toHaveCount(2); await page.locator('.p-op').nth(1).click(); await expect(page.locator('.p-stepx')).toHaveCount(2);
  await info.attach('part', { body: await page.screenshot(), contentType: 'image/png' });
  await page.getByRole('button', { name: 'Delete step 1' }).click(); await expect(page.locator('.p-step:not(.add)')).toHaveCount(1); await expect(page.locator('.p-stepx')).toHaveCount(0);
  await page.locator('#line').getByRole('button', { name: 'UNDO' }).click(); await expect(page.locator('.p-step:not(.add)')).toHaveCount(2);
  await page.getByRole('button', { name: 'Delete Face' }).click(); await expect(page.locator('.p-opw')).toHaveCount(1); expect(await n()).toBe('contour');
  await page.locator('#line').getByRole('button', { name: 'UNDO' }).click(); await expect(page.locator('.p-opw')).toHaveCount(2); expect(await n()).toBe('face,contour');
});

test('Points: a finger takes a whole line along; a cylinder changes its Ø, the free lines beside it just follow with their ends (owner 2026-12-25: only a SET angle is kept), UNDO brings it back', async ({ app: page }, info) => {
  await quiet(page); await page.getByRole('button', { name: 'Points', exact: true }).click(); const set = [[18.5, 32.3], [9.5, 11.6], [0, 0], [9.542, 20.136]];
  await page.evaluate((s) => { kwApp.points.change(s.map(([d, z], i) => ({ name: `P${i + 1}`, d, z })), '', 25, null); kwApp.sim.x = -30; kwApp.sim.z = -20; }, set);
  const at = (z, d) => page.evaluate(([z, d]) => { const V = kwApp.lathe.view, r = V.cv.getBoundingClientRect(); return { x: r.left + V.X(z), y: r.top + V.Y(d / 2), k: V.k }; }, [z, d]), pts = () => page.evaluate(() => kwApp.points.pts.map((p) => [p.d, p.z]));
  await expect.poll(() => page.evaluate(() => kwApp.lathe.view.s.marks && kwApp.lathe.view.s.marks.length)).toBe(4); await page.waitForTimeout(200);
  const pull = async (z, d, dd, dz, shot) => { const a = await at(z, d), b = await at(z + dz, d + dd); await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 }); await page.mouse.move(b.x, b.y, { steps: 4 }); if (shot) { await page.waitForTimeout(150); await info.attach(shot, { body: await page.screenshot(), contentType: 'image/png' }); } await page.mouse.up(); await page.waitForTimeout(150); };
  await pull(17.5, 9.52, 4, 0, 'line');                                                  // between P4 and P2, beside the points
  let p = await pts(); expect(p[1][0]).toBe(p[3][0]); expect(Math.abs(p[1][0] - 13.5)).toBeLessThanOrEqual(0.5); expect(p[0]).toEqual(set[0]); expect(p[2]).toEqual(set[2]); const dir = (a, b) => (b[0] - a[0]) / (b[1] - a[1]); expect(p[1][1]).toBe(set[1][1]); expect(p[3][1]).toBe(set[3][1]);      // a clean up / down pull keeps Z; the slopes on both sides are free: their inner ends follow, the outer ends stay (this replaced "they keep their direction")
  await page.locator('.lathe .side').getByRole('button', { name: 'UNDO' }).click(); expect(await pts()).toEqual(set);
  await page.waitForTimeout(150); await pull(29.2, 16.2, 3, 0); p = await pts();                 // the slope P4 to P1, not on its button in the middle
  expect(dir(p[3], p[0])).toBeCloseTo(dir(set[3], set[0]), 2); expect(p[0][0]).toBeGreaterThan(20); expect(p[1]).toEqual(set[1]); expect(p[3][0]).toBeCloseTo(set[3][0] + 3, 1); expect(p[3][1]).toBe(set[3][1]);      // the slope keeps its angle; the free line in front of it (P2 to P4) just follows with its end, it is no longer held level (owner 2026-12-25)
});

test('Part and Tools: blocks change their order by pulling them, a short tap still chooses', async ({ app: page }, info) => {
  await quiet(page); await page.evaluate(() => { kwApp.setProgram({ name: 'x', title: 'New part', kind: 'wizard', material: 'c45', stock: { d: 30, len: 60 }, ops: [{ op: 'face', p: {} }, { op: 'contour', tool: 'T1', p: {}, points: [{ d: 24, z: 0 }, { d: 24, z: 40 }] }, { op: 'groove', p: { z: 20, w: 3, d: 24, dg: 20 } }] }); kwApp.go('part', 'shape'); });
  const ops = () => page.evaluate(() => kwApp.program.ops.map((o) => o.op).join()), box = (i) => page.locator('.p-opw').nth(i).boundingBox(); await expect(page.locator('.p-opw')).toHaveCount(3);
  const pull = async (A, B, shot) => { await page.mouse.move(A.x + 60, A.y + A.height / 2); await page.mouse.down(); await page.mouse.move(A.x + 62, A.y + A.height / 2 + 20, { steps: 3 }); await page.mouse.move(B.x + 62, B.y + B.height / 2 + (B.y > A.y ? 6 : -6), { steps: 8 }); if (shot) { await page.waitForTimeout(220); await info.attach(shot, { body: await page.screenshot(), contentType: 'image/png' }); } await page.mouse.up(); await page.waitForTimeout(80); };
  await pull(await box(2), await box(1), 'pull'); await expect.poll(ops).toBe('face,groove,contour'); await pull(await box(0), await box(2)); await expect.poll(ops).toBe('groove,contour,face');
  await page.locator('#line').getByRole('button', { name: 'UNDO' }).click(); await expect.poll(ops).toBe('face,groove,contour');
  await page.locator('.p-op').nth(1).click(); await expect(page.locator('.p-op').nth(1)).toHaveClass(/\bon\b/); expect(await ops()).toBe('face,groove,contour');
  await page.evaluate(() => kwApp.go('tools')); const ids = () => page.locator('.t-tool:not(.add)').evaluateAll((q) => q.map((b) => b.dataset.id)); const T = page.locator('.t-tool:not(.add)'); await expect(T.nth(1)).toBeVisible(); const was = await ids(), a = await T.nth(0).boundingBox(), b = await T.nth(1).boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + 60); await page.mouse.down(); await page.waitForTimeout(320); await page.mouse.move(b.x + b.width / 2 + 8, a.y + 60, { steps: 8 }); await page.mouse.up(); await expect.poll(ids).toEqual([was[1], was[0], ...was.slice(2)]);
});

test('UNDO and REDO: Points and Part, buttons and keyboard; a new zero in between keeps the old states true', async ({ app: page }, info) => {
  await quiet(page); await page.getByRole('button', { name: 'Points', exact: true }).click(); await page.evaluate(() => { kwApp.points.hist.clear(); kwApp.sim.x = -15; kwApp.sim.z = 5; }); await here(page, 5);
  const side = page.locator('.lathe .side'), U = side.getByRole('button', { name: 'UNDO', exact: true }), R = side.getByRole('button', { name: 'REDO', exact: true }), z = () => page.evaluate(() => kwApp.points.pts.map((p) => p.z).join()); await expect(R).toBeDisabled();
  await page.getByRole('button', { name: /ADD POINT HERE/ }).click(); await drive(page, null, 12); await here(page, 12); await page.getByRole('button', { name: /ADD POINT HERE/ }).click(); expect(await z()).toBe('5,12');
  await U.click(); expect(await z()).toBe('5'); await R.click(); expect(await z()).toBe('5,12'); await U.click();
  await page.evaluate(() => kwApp.touchOff('z', 2, { scope: 'all' })); await here(page, 2); expect(await z()).toBe('-5');       // Z 12 is Z 2 now
  await R.click(); expect(await z()).toBe('-5,2'); await page.keyboard.press('Control+z'); expect(await z()).toBe('-5'); await page.keyboard.press('Control+Shift+z'); expect(await z()).toBe('-5,2');
  await U.click(); await page.getByRole('button', { name: /ADD POINT HERE/ }).click(); await expect(R).toBeDisabled();                    // a new change: nothing to do again
  await page.evaluate(() => { kwApp.setProgram({ name: 'x', title: 'New part', kind: 'wizard', material: 'c45', stock: { d: 30, len: 60 }, ops: [{ op: 'face', p: {} }, { op: 'contour', tool: 'T1', p: {}, points: [{ d: 24, z: 0 }, { d: 24, z: 40 }] }] }); kwApp.go('part', 'shape'); });
  const ops = () => page.evaluate(() => kwApp.program.ops.map((o) => o.op).join()), pu = page.locator('.p-undo').getByRole('button', { name: 'UNDO' }), pr = page.locator('.p-undo').getByRole('button', { name: 'REDO' }); await expect(page.locator('.p-opw')).toHaveCount(2); await expect(pu).toBeDisabled();
  await page.getByRole('button', { name: 'Delete Turn' }).click(); expect(await ops()).toBe('face'); await page.getByRole('button', { name: 'Delete Face' }).click(); expect(await ops()).toBe('');
  await pu.click(); expect(await ops()).toBe('face'); await pu.click(); expect(await ops()).toBe('face,contour'); await expect(pu).toBeDisabled(); await pr.click(); expect(await ops()).toBe('face'); await expect(page.locator('.p-opw')).toHaveCount(1);
  await info.attach('undo', { body: await page.screenshot(), contentType: 'image/png' });
});

for (const where of ['points', 'dro']) test(`a tap lights a section up and its cut opens with the sizes, in ${where}`, async ({ app: page }, info) => {
  await quiet(page); await page.evaluate(() => { kwApp.points.change([[14, 0], [14, 20], [22, 32]].map(([d, z], i) => ({ name: `P${i + 1}`, d, z })), '', 25, 0); kwApp.sim.x = -30; kwApp.sim.z = -25; });
  const open = async () => { if (where === 'dro') await page.evaluate(() => kwApp.go('dro')); else await page.evaluate(async () => { kwApp.go('lathe'); await kwApp.lathe.openTab('points'); }); await page.waitForTimeout(250); };
  const tap = async (z, d) => { const p = await page.evaluate(([z, d, w]) => { const V = w === 'dro' ? kwApp.views.dro.view : kwApp.lathe.view, r = V.cv.getBoundingClientRect(); return [r.left + V.X(z), r.top + V.Y(d / 2)]; }, [z, d, where]); await page.mouse.click(...p); }, panel = page.locator('.view.on [data-k="section"]'), sizes = () => page.evaluate(() => { const S = kwApp.sim, r = (v) => v === null ? null : Math.round(v * 1000) / 1000; return ['zr', 'zl', 'xo', 'xi'].map((k) => r(S.getStop(k))); });
  await open(); await tap(10, 6); await expect(panel).toContainText('Ø14'); await expect(panel).toContainText('20 long'); await expect(panel.locator('[data-cut="taper"]')).toBeDisabled(); await info.attach('lit', { body: await page.screenshot(), contentType: 'image/png' });
  await tap(2, 5); await expect(panel).toHaveCount(0); await page.waitForTimeout(200); await tap(10, 6);
  await panel.locator('[data-cut="turn"]').click(); await expect(page.locator('.ltabs .on')).toHaveText('Turn'); await expect.poll(sizes).toEqual([-2, 20, -12.5, -7]); await expect.poll(() => page.evaluate(() => { const p = kwApp.lathe.auto.plan(kwApp.els.st); return kwApp.sim.passes === p.n && p.n === Math.ceil((11 - p.fin) / p.doc - 1e-6) + (p.fin ? 1 : 0); })).toBe(true);      // the depth of one pass says how many
  await open(); await tap(26, 8); await expect(panel).toContainText('Slope'); await panel.locator('[data-cut="taper"]').click(); await expect(page.locator('.ltabs .on')).toHaveText('Taper'); await expect.poll(sizes).toEqual([20, 32, -12.5, -7]); expect(await page.evaluate(() => kwApp.sim.cone)).toBeCloseTo(8 / 12, 3);
  await open(); await tap(10, 6); await panel.locator('[data-cut="chamfer"]').click(); await expect(page.locator('.ltabs .on')).toHaveText('Chamfer'); await expect.poll(() => page.evaluate(() => { const c = kwApp.lathe.panels.chamfer.value; return [c.d, c.z, c.c]; })).toEqual([14, 0, null]);
});

for (const where of ['points', 'dro']) test(`the sizes of a lit section are on the drawing and can be changed, in ${where}`, async ({ app: page }, info) => {
  await quiet(page); await page.evaluate(async (w) => { kwApp.points.change([[14, 0], [14, 20], [22, 32], [22, 40]].map(([d, z], i) => ({ name: `P${i + 1}`, d, z })), '', 25, 0); kwApp.sim.x = -30; kwApp.sim.z = -25; if (w === 'dro') kwApp.go('dro'); else await kwApp.lathe.openTab('points'); kwApp.points.light(0); }, where); await page.waitForTimeout(250);
  const pts = () => page.evaluate(() => kwApp.points.pts.map((p) => [p.d, p.z])), type = async (v) => { for (const k of String(v)) await page.locator(`#layer .np-key[data-k="${k}"]`).click(); await page.locator('#layer .row.end button').last().click(); }, panel = page.locator('.view.on [data-k="section"]');
  const chip = async (id) => { const p = await page.evaluate(([id, w]) => { const V = w === 'dro' ? kwApp.views.dro.view : kwApp.lathe.view; V.draw(); const t = V.tags.find((q) => q.id === id), r = V.cv.getBoundingClientRect(); return t && [r.left + t.x + t.w / 2, r.top + t.y + t.h / 2]; }, [id, where]); expect(p, id).toBeTruthy(); await page.mouse.click(...p); };
  await info.attach('sizes', { body: await page.screenshot(), contentType: 'image/png' });
  await chip('sec-len'); await type(25); expect(await pts()).toEqual([[14, 0], [14, 25], [22, 37], [22, 45]]);           // longer: all behind it moves along
  await chip('sec-d0'); await type(16); expect(await pts()).toEqual([[16, 0], [16, 25], [22, 37], [22, 45]]);
  await page.evaluate(() => kwApp.points.light(1)); await panel.locator('[data-size="angle"]').click(); await type(45); expect(await pts()).toEqual([[16, 0], [16, 25], [22, 28], [22, 36]]);
  await panel.locator('[data-size="d1"]').click(); await type(24); expect(await pts()).toEqual([[16, 0], [16, 25], [24, 29], [24, 37]]);      // the angle was typed: it stays, the length follows; the cylinder behind stays a cylinder
  await expect(panel).toContainText('Slope');
});

for (const where of ['points', 'dro']) test(`how far the bar stands out shows only when the chuck limit is set, in ${where}`, async ({ app: page }, info) => {
  await quiet(page); await page.evaluate(async (w) => { kwApp.points.change([[14, 0], [14, 20], [22, 32]].map(([d, z], i) => ({ name: `P${i + 1}`, d, z })), '', 25, 0); kwApp.sim.x = -30; kwApp.sim.z = -25; if (w === 'dro') kwApp.go('dro'); else await kwApp.lathe.openTab('points'); }, where);
  const stick = () => page.evaluate((w) => { const V = w === 'dro' ? kwApp.views.dro.view : kwApp.lathe.view; V.draw(); const t = V.tags.find((q) => q.id === 'stick'); return V.s.stick && t ? V.s.stick.z1 - V.s.stick.z0 : null; }, where);
  await page.waitForTimeout(200); expect(await stick()).toBeNull(); await page.evaluate(() => kwApp.els.limit('chuck', { pos: 45 })); await expect.poll(stick).toBe(45); await info.attach('stick', { body: await page.screenshot(), contentType: 'image/png' });
  await page.evaluate(() => { kwApp.sim.limitsOk = false; }); await expect.poll(stick).toBeNull(); await page.evaluate(() => { kwApp.sim.limitsOk = true; if (kwApp.lathe.zerosOpen) kwApp.lathe.zeros(false); }); await expect.poll(stick).toBe(45);      // Lathe asks by itself whether the limits still fit
  await page.evaluate(() => kwApp.els.limit('chuck', { clear: true })); await expect.poll(stick).toBeNull();
});

test('Points: CUT THIS SHAPE is the last button and green once there is a shape; TYPE and ADD POINT HERE stand above it', async ({ app: page }, testInfo) => {
  await quiet(page); await page.getByRole('button', { name: 'Points', exact: true }).click(); const cut = page.locator('.lathe .side .cutit'), add = page.getByRole('button', { name: /ADD POINT HERE/ }), type = page.locator('.lathe .side .ltype');
  await expect(cut).toBeDisabled(); await expect(cut).not.toHaveClass(/\bgo\b/); await testInfo.attach('points-foot-empty', { body: await page.screenshot(), contentType: 'image/png' });
  await page.evaluate(() => kwApp.points.change([{ d: 6.5, z: 21.071 }, { d: 6.5, z: 11.607 }, { d: 0, z: 1.478 }, { d: 6.5, z: 7.107 }], '', 25.516, null));
  await expect(cut).toBeEnabled(); await expect(cut).toHaveClass(/\bgo\b/); const c = await cut.boundingBox(), a = await add.boundingBox(), t = await type.boundingBox();
  expect(a.y + a.height).toBeLessThanOrEqual(c.y); expect(t.y + t.height).toBeLessThanOrEqual(c.y); expect(c.height).toBeGreaterThan(80); expect(c.y + c.height).toBeLessThanOrEqual(720); expect(await page.evaluate(() => window.clipped ? window.clipped() : [])).toEqual([]);
  await testInfo.attach('points-foot', { body: await page.screenshot(), contentType: 'image/png' });
});
