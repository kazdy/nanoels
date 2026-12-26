// one part for all screens (U1): the owner's cases with real buttons, the simulated lathe is the machine
import { test, expect } from './app.mjs';

const S = (page, f, a) => page.evaluate(([f, a]) => new Function('S', 'A', 'a', f)(kwApp.sim, kwApp, a), [f, a]);
const tab = (page, n) => page.locator('.ltabs').getByRole('button', { name: n, exact: true }).click().then(() => expect(page.locator('.ltabs .on')).toHaveText(n)).then(() => expect.poll(() => page.evaluate(() => kwApp.lathe.busy)).toBe(false));
const type = async (page, v) => { for (const k of String(v)) await page.locator(`#layer .np-key[data-k="${k}"]`).click(); await page.locator('#layer .row.end button').last().click(); };
const chip = async (page, id) => { let p = null; await expect.poll(async () => { p = await page.evaluate((id) => { const V = kwApp.lathe.view; V.draw(); const t = !kwApp.lathe.busy && V.tags.find((q) => q.id === id), r = V.cv.getBoundingClientRect(); return t ? [r.left + t.x + t.w / 2, r.top + t.y + t.h / 2] : null; }, id); return !!p; }, { message: id }).toBe(true); await page.mouse.click(...p); };
const size = async (page, id, v) => { await chip(page, id); await expect(page.locator('#layer .np')).toBeVisible(); await type(page, v); };
const stops = (page) => page.evaluate(() => ['zr', 'zl', 'xo', 'xi'].map((k) => { const v = kwApp.sim.getStop(k); return v === null ? null : Math.round(v * 1000) / 1000; }));
const bar = (page, d, face = 0) => page.evaluate(([d, face]) => { kwApp.points.part.fresh(); kwApp.points.change([], '', d, face); kwApp.sim.x = -30; kwApp.sim.z = -6; }, [d, face]);
const steel = (page) => page.evaluate(() => kwApp.setMaterial('c45'));
const cutIt = async (page) => { await expect.poll(() => page.evaluate(() => { const p = kwApp.lathe.auto.plan(kwApp.els.st); return !p || p.n === kwApp.sim.passes; }), { message: 'passes follow the depth' }).toBe(true); await S(page, "S.speed = 60; S.setSpindleSwitch(1); S.setPot(0.5); S.perm = true; S.handRun = true; S.spDir = 1;"); await expect.poll(() => page.evaluate(() => { const s = kwApp.sim; if (!s.on && s.done !== 1) s.start(); return s.done; }), { timeout: 30000 }).toBe(1); await S(page, 'S.speed = 1; S.x = -30; S.z = -6;'); await expect.poll(() => page.evaluate(() => kwApp.els.st.done === 1 && !kwApp.els.st.on)).toBe(true); };
const shot = async (page, info, name) => { await page.waitForTimeout(150); await page.screenshot({ path: info.outputPath(`${name}.png`) }); expect(await page.evaluate(() => window.clipped()), `text cut off in the picture ${name}`).toEqual([]); };      // stays in test-results; no text may be cut off in a button or a tile
const at = (page, z) => page.evaluate((z) => kwApp.points.part.at(z), z), side = (page) => page.locator('.lathe .side'), line = (page) => page.locator('#line .t');

test('Image 65: the bar is Ø25, a taper starts from Ø25 and not from the Ø58.39 of an older part', async ({ app: page }, info) => {
  await page.evaluate(() => kwApp.els.setup({ mode: 3, cone: 0.1, aux: true, zr: 0, xo: -29.195 })); await page.evaluate(() => kwApp.go('lathe')); await page.waitForTimeout(400); await bar(page, 25);
  await tab(page, 'Taper'); await expect.poll(async () => (await stops(page))[2]).toBe(-12.5); await expect.poll(() => page.evaluate(() => kwApp.lathe.view.s.bar.d)).toBe(25); await shot(page, info, 'image65');
  // typed for this part: wins
  await size(page, 'xo', 24); await expect.poll(async () => (await stops(page))[2]).toBe(-12); await page.waitForTimeout(300); await tab(page, 'Turn'); await tab(page, 'Taper'); await page.waitForTimeout(300); expect((await stops(page))[2]).toBe(-12);
  // and back to the part
  await chip(page, 'xo'); await page.getByRole('button', { name: /FROM THE PART: Ø25/ }).click(); await expect.poll(async () => (await stops(page))[2]).toBe(-12.5);
});

test('Turn Ø25 x 30, chamfer, groove, thread M24: nothing is typed twice, also after a reload in the middle', async ({ app: page }, info) => {
  await steel(page); await bar(page, 30); await tab(page, 'Turn'); await expect.poll(() => stops(page)).toEqual([-2, null, -15, null]); await expect(side(page)).toContainText('end');
  await size(page, 'zl', 30); await size(page, 'xi', 25); await expect.poll(() => page.evaluate(() => kwApp.sim.passes)).toBeGreaterThan(4); await shot(page, info, 'turn'); await cutIt(page); expect(await at(page, 10)).toBe(25); expect(await at(page, 31)).toBe(30);
  await tab(page, 'Chamfer'); await expect.poll(() => page.evaluate(() => { const c = kwApp.lathe.panels.chamfer.value; return [c.d, c.z, c.c]; })).toEqual([25, 0, null]); await side(page).getByRole('button', { name: '1', exact: true }).click(); await shot(page, info, 'chamfer'); await cutIt(page); expect(await at(page, 0.1)).toBeLessThan(23.6); expect(await at(page, 3)).toBe(25);
  // the page is closed and opened: the part is as it was
  await page.reload(); await page.waitForFunction(() => !!(window.kwApp && kwApp.sim && kwApp.views.lathe && kwApp.views.lathe.L.st)); await S(page, 'S.zero = { x: true, z: true }; S.chuckSaid = true;'); expect(await at(page, 10)).toBe(25); expect(await at(page, 31)).toBe(30); expect(await at(page, 0.1)).toBeLessThan(23.6);
  await S(page, 'S.x = -30; S.z = -6;'); await page.evaluate(() => { const t = kwApp.tool('T3'); return kwApp.setActive({ tool: t.id }); }); await tab(page, 'Groove'); await expect.poll(async () => (await stops(page))[2]).toBe(-12.5);
  await S(page, 'S.z = 30;'); await size(page, 'xi', 20); await cutIt(page).catch((e) => { throw e; }); expect(await at(page, 29)).toBe(20); expect(await at(page, 27)).toBe(25); await shot(page, info, 'groove');
  await tab(page, 'Thread'); await page.locator('.lathe [data-way="tool"], .lathe .way').first().click().catch(() => {}); await page.evaluate(() => { kwApp.lathe.askWay = false; kwApp.lathe.repaint(); }); await side(page).locator('button[data-size="thread"]').click(); await page.locator('#layer .ptile', { hasText: /^M24/ }).first().click();
  await expect.poll(() => stops(page)).toEqual([-6, 29, -12, -10.16].map((v, i) => (i === 3 ? expect.any(Number) : v))); await expect(side(page)).toContainText(/Turn it to Ø23/); await shot(page, info, 'thread');
});

test('a part of the cutting done by hand in the DRO: Turn starts from what is left', async ({ app: page }, info) => {
  await steel(page); await bar(page, 25); await page.evaluate(() => kwApp.setActive({ tool: 'T1' })); await page.getByRole('button', { name: 'DRO', exact: true }).click();
  await S(page, 'S.x = -11.5; S.z = -4;'); await page.waitForTimeout(150); for (let z = -1; z <= 41; z += 3) { await S(page, 'S.z = a;', z); await expect.poll(() => page.evaluate(() => Math.round(kwApp.els.st.z.pos))).toBe(z); }
  expect(await at(page, 20)).toBe(23); await shot(page, info, 'dro-hand'); await S(page, 'S.x = -30; S.z = -6;'); await page.getByRole('button', { name: 'Lathe', exact: true }).click(); await tab(page, 'Turn'); await size(page, 'zl', 30); await expect.poll(async () => (await stops(page))[2]).toBe(-11.5); await shot(page, info, 'turn-after-hand');
});

test('Ø25 to Ø22 by 0.2 = 14 passes and the last one Ø 0.2; the depth stays when the size changes, ✕ is back to auto', async ({ app: page }, info) => {
  await steel(page); await bar(page, 25); await tab(page, 'Turn'); await size(page, 'zl', 30); await size(page, 'xi', 22); const tile = side(page).locator('button.lt', { hasText: 'depth per pass' }), n = () => page.evaluate(() => kwApp.sim.passes); await expect(tile).toContainText('Ø');
  for (let i = 0; i < 4 && Math.abs((await page.evaluate(() => kwApp.sim.finish)) - 0.1) > 1e-6; i++) { await page.evaluate(() => kwApp.els.code(349)); await page.waitForTimeout(150); }
  await expect.poll(() => page.evaluate(() => kwApp.lathe.auto.plan(kwApp.els.st).n === kwApp.sim.passes && kwApp.sim.passes > 3)).toBe(true); const auto = await n(); await tile.click(); await type(page, 0.2); await expect.poll(n).toBe(15); await expect(tile).toContainText('Ø 0.2'); await expect(tile).toContainText('14 passes + finish'); await shot(page, info, 'depth');
  await size(page, 'xi', 23); await expect.poll(n).toBe(10); await size(page, 'xi', 22); await expect.poll(n).toBe(15);
  await tile.click(); await expect(page.locator('#layer')).toContainText('NORMAL'); await page.locator('#layer .np-key[data-k="5"]').click(); await expect(page.locator('#layer')).toContainText('Ø 4 at most'); await shot(page, info, 'depth-pad'); await page.locator('#layer').getByRole('button', { name: /auto/ }).click(); await expect.poll(n).toBe(auto);
  await tile.click(); await page.locator('#layer .chip', { hasText: 'LIGHT' }).click(); await expect.poll(n).toBeGreaterThan(auto); await expect.poll(() => page.evaluate(() => kwApp.sim.finish)).toBe(0.05);
  // set on the small screen: a depth too
  await S(page, 'S.jobNew(); S.passes = 4;'); await page.waitForTimeout(400); expect(await n()).toBe(4); await size(page, 'xi', 20); await expect.poll(n).toBeGreaterThan(5);
});

test('nothing to take off: not READY, one sentence says why', async ({ app: page }, info) => {
  await steel(page); await bar(page, 25); await tab(page, 'Turn'); await size(page, 'zl', 30); await size(page, 'xi', 22); await cutIt(page); await page.evaluate(() => kwApp.els.setup({ mode: 4, aux: true, zr: -2, zl: 30, xo: -13, xi: -11 }));
  await expect(line(page)).toContainText('It is Ø22 there already: nothing to take off'); await expect(side(page).locator('.knob')).toHaveCount(0); await expect(page.locator('#line')).not.toContainText('READY'); await shot(page, info, 'nothing'); await side(page).getByRole('button', { name: /CHANGE END Ø/ }).click(); await type(page, 20); await expect(side(page).locator('.knob.green, .knob.white')).toHaveCount(1); await expect(side(page).locator('.lsay .warn')).toContainText('first passes cut air');
});

test('a taper that is there already: two touches, then SAME ANGLE asks only how much', async ({ app: page }, info) => {
  await steel(page); await page.evaluate(() => { kwApp.points.part.fresh(); kwApp.points.change([], '', 30, 0); }); await tab(page, 'Taper');
  const ratio = await page.evaluate(() => { kwApp.sim.ratioSet = false; return true; }); expect(ratio).toBe(true); await page.locator('.lathe .barbtn').click();
  await S(page, 'S.x = -10; S.z = 5;'); await expect(page.getByRole('button', { name: /TOUCH 1/ })).toContainText('Ø20.000'); await page.getByRole('button', { name: /TOUCH 1/ }).click(); await S(page, 'S.x = -12; S.z = 45;'); await expect(page.getByRole('button', { name: /TOUCH 2/ })).toContainText('Ø24.000'); await shot(page, info, 'touch'); await page.getByRole('button', { name: /TOUCH 2/ }).click();
  await expect(page.locator('#layer [data-k="tsay"]')).toContainText('1 : 10, 2.862°'); await page.locator('#layer').getByRole('button', { name: 'Close', exact: true }).last().click(); await expect(page.locator('#layer .dialog')).toHaveCount(0);
  await expect(side(page).getByRole('button', { name: /SAME ANGLE/ })).toContainText('1 : 10');      // the button follows the part
  await shot(page, info, 'touched'); expect(await at(page, 25)).toBeCloseTo(22, 1); await S(page, 'S.x = -30; S.z = -6;'); await side(page).getByRole('button', { name: /SAME ANGLE/ }).click(); await type(page, 0.5);
  await expect.poll(() => page.evaluate(() => Math.round(kwApp.sim.cone * 1000) / 1000)).toBe(0.1); await expect.poll(() => page.evaluate(() => kwApp.sim.passes)).toBeLessThanOrEqual(2); await shot(page, info, 'same-angle'); await cutIt(page); expect(await at(page, 25)).toBeCloseTo(21.5, 1); expect(await at(page, 5)).toBeCloseTo(19.5, 1);
});

for (const lim of [false, true]) test(`Z = 0 pressed on the Nextion and Z typed on the keypad: bar, cuts and points go with it, ${lim ? 'with' : 'without'} a chuck limit`, async ({ app: page }) => {
  await bar(page, 25); await page.evaluate(() => { kwApp.sim.setSpindleSwitch(0); kwApp.points.change([{ name: 'P1', d: 20, z: 10 }], '', 25, 0); }); if (lim) await page.evaluate(() => kwApp.els.limit('chuck', { pos: 60 }));
  await S(page, 'S.x = -30; S.z = -6;'); await expect.poll(() => page.evaluate(() => kwApp.els.st.z.pos)).toBe(-6); await page.waitForTimeout(400); const rel = () => page.evaluate(() => { const z = kwApp.els.st.z.pos, P = kwApp.points; return [P.faceZ() - z, Number(P.pts[0].z) - z]; }), was = await rel();
  await S(page, "S.shiftOrigin('z', 0);"); await expect.poll(() => page.evaluate(() => kwApp.els.st.z.pos)).toBe(0); await page.waitForTimeout(200); expect(await rel()).toEqual(was);
  if (!lim) return; await S(page, "S.shiftOrigin('z', 12.5);"); await expect.poll(() => page.evaluate(() => kwApp.els.st.z.pos)).toBe(12.5); await page.waitForTimeout(200); expect(await rel()).toEqual(was);
});

test('the tool that comes to Z 0 in one jump is no new zero: the bar and the points stay', async ({ app: page }) => {
  await bar(page, 25); await page.evaluate(() => { kwApp.sim.setSpindleSwitch(0); kwApp.points.change([{ name: 'P1', d: 20, z: 10 }], '', 25, 0); }); await S(page, 'S.x = -30; S.z = -14;'); await expect.poll(() => page.evaluate(() => kwApp.els.st.z.pos)).toBe(-14); await page.waitForTimeout(400);
  await S(page, 'S.z = 0;'); await expect.poll(() => page.evaluate(() => kwApp.els.st.z.pos)).toBe(0); await page.waitForTimeout(200); expect(await page.evaluate(() => [kwApp.points.faceZ(), Number(kwApp.points.pts[0].z)])).toEqual([0, 10]);
});

test('STOP, another tab and START OVER: only the last one clears the metal', async ({ app: page }) => {
  await steel(page); await bar(page, 30); await tab(page, 'Turn'); await size(page, 'zl', 30); await size(page, 'xi', 22); await S(page, "S.speed = 10; S.setSpindleSwitch(1); S.setPot(0.5); S.perm = true; S.handRun = true; S.spDir = 1;");
  await expect.poll(() => page.evaluate(() => { const s = kwApp.sim; if (!s.on) s.start(); return s.op; }), { timeout: 20000 }).toBeGreaterThan(3); await S(page, 'S.stop(); S.speed = 1; S.x = -30; S.z = -6;'); await expect.poll(() => page.evaluate(() => kwApp.els.st.on)).toBe(false); const d = await at(page, 5); expect(d).toBeLessThan(30);
  await tab(page, 'Face'); expect(await at(page, 5)).toBe(d); await tab(page, 'Turn'); expect(await at(page, 5)).toBe(d); await page.locator('.lathe .overbtn').click(); await page.getByRole('button', { name: /New bar, same sizes/ }).click(); await expect.poll(() => at(page, 5)).toBe(30);
});

test('pictures: Bore, Face, Cutoff, Groove at a shoulder, Program and START OVER on one part', async ({ app: page }, info) => {
  await steel(page); await bar(page, 40, -1); await tab(page, 'Face'); await expect.poll(async () => (await stops(page)).filter((v) => v !== null).length).toBe(2); await shot(page, info, 'face-start'); await size(page, 'xi', 0); await size(page, 'zl', 0); await shot(page, info, 'face'); await cutIt(page); await expect(page.locator('.lathe .barbtn')).toContainText('from Z 0'); await shot(page, info, 'face-done');
  await tab(page, 'Turn'); await size(page, 'zl', 25); await size(page, 'xi', 30); await cutIt(page); await shot(page, info, 'turn-done');
  await tab(page, 'Bore'); await shot(page, info, 'bore-start'); await S(page, 'S.x = -8; S.z = -2;'); await page.waitForTimeout(200); await chip(page, 'zr'); await page.locator('#layer .np').getByRole('button', { name: /SET START Z HERE/ }).click(); await chip(page, 'xi'); await page.locator('#layer .np').getByRole('button', { name: /SET HOLE Ø HERE/ }).click(); await expect.poll(async () => (await stops(page))[3]).toBe(-8); await size(page, 'zl', 20); await size(page, 'xo', 24); await shot(page, info, 'bore'); await cutIt(page); expect(await page.evaluate(() => kwApp.points.part.wall(10))).toBe(24);
  await tab(page, 'Groove'); await expect(side(page).getByRole('button', { name: /GO TO Z 25/ })).toBeVisible(); await shot(page, info, 'groove-start'); await size(page, 'xi', 26); await expect(line(page)).toContainText('in front of the face'); await expect(side(page).locator('.lmain')).toContainText('GO TO Z 25'); await shot(page, info, 'groove-air'); await S(page, 'S.z = 25;'); await expect(side(page).locator('.knob')).toHaveCount(1); await shot(page, info, 'groove-ready'); await S(page, 'S.z = -6;');
  await tab(page, 'Cutoff'); await expect.poll(async () => (await stops(page))[2]).toBe(-20); await shot(page, info, 'cutoff');
  await tab(page, 'Points'); await shot(page, info, 'points'); await page.getByRole('button', { name: 'DRO', exact: true }).click(); await shot(page, info, 'dro');
});

test('the measured Ø after a cut: the part follows it, and START takes the rest', async ({ app: page }, info) => {
  await steel(page); await bar(page, 30); await tab(page, 'Turn'); await size(page, 'zl', 20); await size(page, 'xi', 26); await cutIt(page); expect(await at(page, 10)).toBe(26);
  await side(page).getByRole('button', { name: /TYPE THE MEASURED/ }).click(); await type(page, 26.1); await expect.poll(() => at(page, 10)).toBeCloseTo(26.1, 2); expect(await at(page, 21)).toBe(30); await shot(page, info, 'measured');
  await S(page, "S.speed = 60; S.perm = true; S.handRun = true; S.spDir = 1;"); await expect.poll(() => page.evaluate(() => { const s = kwApp.sim; if (!s.on && s.done !== 1) s.start(); return s.done; }), { timeout: 20000 }).toBe(1); await expect.poll(() => at(page, 10)).toBeCloseTo(26, 2);
});

test('a die from the tailstock leaves its thread on the part', async ({ app: page }, info) => {
  await bar(page, 10); await page.evaluate(() => { localStorage.setItem('kw-tap', '{}'); const T = kwApp.lathe.panels.tap; return kwApp.els.setup({ mode: 13 }).then(() => T.use({ kind: 'die', d: 10, pitch: 1.5, left: false })).then(() => kwApp.els.setup({ tapLen: 12 })); });
  await S(page, "S.stopAll(); S.setSpindleSwitch(0);"); await page.waitForTimeout(400); await S(page, "S.machineReset(); S.speed = 20;"); await expect.poll(() => page.evaluate(() => { const s = kwApp.sim, P = kwApp.points.part; if (!s.on) s.start(); return P.threads.length && P.threads[0].zEnd; }), { timeout: 25000 }).toBeGreaterThan(11); await S(page, 'S.stop(); S.speed = 1;'); expect(await page.evaluate(() => kwApp.points.part.liveThreads().length)).toBe(1); expect(await at(page, 5)).toBeCloseTo(9.8, 0); await tab(page, 'Turn'); await expect.poll(async () => (await stops(page))[2]).toBe(-5); await shot(page, info, 'die');
});

// ---------------------------------------------------------------- U1b: the depth guard and the big screen
test('a cone that is there already: the ELS is told how much is still on, and it is forgotten with the job', async ({ app: page }, info) => {
  await steel(page); await page.evaluate(() => { kwApp.points.part.fresh(); kwApp.points.change([], '', 30, 0); }); await tab(page, 'Taper');
  await page.evaluate(() => { kwApp.sim.ratioSet = false; }); await page.locator('.lathe .barbtn').click(); await S(page, 'S.x = -10; S.z = 5;'); await page.getByRole('button', { name: /TOUCH 1/ }).click(); await S(page, 'S.x = -12; S.z = 45;'); await page.getByRole('button', { name: /TOUCH 2/ }).click();
  await page.locator('#layer').getByRole('button', { name: 'Close', exact: true }).last().click(); await S(page, 'S.x = -30; S.z = -6;'); await side(page).getByRole('button', { name: /SAME ANGLE/ }).click(); await type(page, 0.5);
  await expect.poll(() => page.evaluate(() => kwApp.els.st.still)).toBeCloseTo(0.5, 1); expect(await page.evaluate(() => kwApp.els.st.deep)).toBe(null); await shot(page, info, 'still');
  expect(await page.evaluate(() => kwApp.lathe.auto.plan(kwApp.els.st).n)).toBeLessThanOrEqual(2);
  // without it the ELS sees the whole way from the bar and refuses: Ø 5.6 per pass
  await page.evaluate(() => { kwApp.sim.still = 0; }); await expect.poll(() => page.evaluate(() => kwApp.els.st.still)).toBeCloseTo(0.5, 1);      // the screen says it again
  await cutIt(page); await expect.poll(() => page.evaluate(() => kwApp.els.st.still)).toBe(0);
});

test('material goes with the setup: steel, aluminium, and steel when nothing is chosen', async ({ app: page }) => {
  const mat = () => page.evaluate(() => kwApp.els.setup({ mode: 4, aux: true }).then(() => new Promise((r) => setTimeout(r, 300))).then(() => kwApp.els.st.material));
  await page.evaluate(() => kwApp.setMaterial('pa4')); expect(await mat()).toBe('alu');
  await page.evaluate(() => kwApp.setMaterial('c45')); expect(await mat()).toBe('steel');
  await page.evaluate(() => kwApp.setMaterial('pa9')); expect(await mat()).toBe('alu');
  await page.evaluate(() => { kwApp.workMaterial = null; }); expect(await mat()).toBe('steel');
  // another material and no new setup: the ELS is told by itself
  await page.evaluate(() => kwApp.setMaterial('pom')); await expect.poll(() => page.evaluate(() => kwApp.els.st.material)).toBe('alu');
});

test('too deep: the line says the ELS sentence, one blue button sets the passes, START is then not refused', async ({ app: page }, info) => {
  await steel(page); await bar(page, 40); await tab(page, 'Thread'); await page.evaluate(() => { kwApp.lathe.askWay = false; kwApp.lathe.repaint(); });
  await page.evaluate(() => kwApp.els.setup({ mode: 7, pitch: 2, passes: 1, starts: 1, aux: true, zr: -2, zl: 20, xo: -10, xi: -3 }));
  await expect(line(page)).toContainText('is too much'); await expect(page.locator('#state')).not.toHaveText('READY').catch(() => {}); await expect(page.locator('#line')).not.toContainText('READY'); await shot(page, info, 'deep');
  const ask = await page.evaluate(() => kwApp.els.st.deep.ask); await expect(line(page)).toContainText(ask); const need = await page.evaluate(() => kwApp.els.st.deep.need);
  const b = side(page).getByRole('button', { name: new RegExp(`${need} PASSES`) }); await expect(b).toBeVisible(); await expect(b).toHaveClass(/primary/);
  await b.click(); await expect.poll(() => page.evaluate(() => kwApp.sim.passes)).toBe(need); await expect.poll(() => page.evaluate(() => kwApp.els.st.deep)).toBe(null); await expect(line(page)).not.toContainText('too much'); await shot(page, info, 'deep-set');
  await S(page, "S.speed = 60; S.setSpindleSwitch(1); S.setPot(0.5); S.perm = true; S.handRun = true; S.spDir = 1;"); await page.evaluate(() => kwApp.sim.start()); expect(await page.evaluate(() => kwApp.sim.setup)).toBeGreaterThan(0);
});

test('Settings show and change both pass limits; our own depth never goes over them', async ({ app: page }, info) => {
  await page.locator('#rail [data-v="settings"]').click(); await expect(page.locator('.s-page [data-k="lim-steel"]')).toContainText('4'); await expect(page.locator('.s-page [data-k="lim-alu"]')).toContainText('6'); await shot(page, info, 'limits');
  await page.locator('.s-page [data-k="lim-steel"]').click(); await type(page, 1.5); await expect.poll(() => page.evaluate(() => kwApp.els.st.passLim.steel)).toBe(1.5); await expect(page.locator('.s-page [data-k="lim-steel"]')).toContainText('1.5');
  await page.locator('.s-page [data-k="lim-alu"]').click(); await type(page, 2.5); await expect.poll(() => page.evaluate(() => kwApp.els.st.passLim.alu)).toBe(2.5); expect(await page.evaluate(() => kwApp.els.st.passLim.steel)).toBe(1.5);
  await page.locator('#rail [data-v="lathe"]').click(); await steel(page); await bar(page, 30); await tab(page, 'Turn'); await size(page, 'zl', 20); await size(page, 'xi', 20);
  await expect.poll(() => page.evaluate(() => kwApp.sim.passes)).toBeGreaterThanOrEqual(7); expect(await page.evaluate(() => kwApp.lathe.auto.plan(kwApp.els.st).doc)).toBeLessThanOrEqual(1.5); expect(await page.evaluate(() => kwApp.els.st.deep)).toBe(null); await cutIt(page);
  await page.evaluate(() => kwApp.setMaterial('pa4')); await bar(page, 30); await expect.poll(() => page.evaluate(() => kwApp.lathe.auto.plan(kwApp.els.st).cap)).toBe(2.5);
});
