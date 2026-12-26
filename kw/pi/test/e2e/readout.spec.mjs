// ONE readout for DRO and Lathe: a tapped point is the target of both axes (nothing armed, nothing sent), GO THERE adds the stop, no target = no bar.
// The owner's numbers: P1 Ø6.5 Z21.071, P2 Ø6.5 Z11.607, P3 Ø0 Z1.478, P4 Ø6.5 Z7.107, bar Ø25.516, tool Ø13.194 Z11.506. Pictures: SHOTS=<dir>
import { test, expect } from './app.mjs';
import { hands } from './hands.mjs';
import fs from 'node:fs';

const SET = [[6.5, 21.071], [6.5, 11.607], [0, 1.478], [6.5, 7.107]], SHOTS = process.env.SHOTS;
const tile = (page, k) => page.locator(`.view.on [data-axis="${k}"] .rdn`), top = (page, k) => page.locator(`.view.on [data-axis="${k}"] .rdt`), rd = (page, k) => page.locator(`.view.on [data-axis="${k}"] .rd`);
const at = (page, dia, z) => page.evaluate(([d, z]) => { const S = kwApp.sim; S.x = -d / 2; S.z = z; }, [dia, z]);
const row = (H, i) => H.side.locator(`.lpt[data-i="${i}"] .pgo`);
const state = async (page, k) => ({ n: await tile(page, k).textContent(), t: await top(page, k).textContent(), cls: await rd(page, k).getAttribute('class'), bar: await page.locator(`.view.on [data-axis="${k}"] .rdb i`).evaluate((e) => [e.style.width, getComputedStyle(e.parentElement).display]) });
const shot = async (page, name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await page.waitForTimeout(250); await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
const wait = (page, k, v) => expect(tile(page, k)).toHaveText(v.replace('-', '−'));

for (const where of ['dro', 'points']) {
  const open = async (page, set = SET) => { const H = hands(page, where); await H.open(set, 25.516, 0); await at(page, 13.194, 11.506); await wait(page, 'x', '13.194'); await wait(page, 'z', '11.506'); return H; };
  test(`a tap on P2 shows what is left, on both axes, and sends nothing, in ${where}`, async ({ app: page }) => {
    const H = await open(page), was = await H.machine(); await shot(page, `${where}-nothing-dark`);
    await row(H, 1).click(); await wait(page, 'z', '0.101'); await wait(page, 'x', '-6.694');
    await expect(top(page, 'z')).toContainText('to go to P2'); if (where === 'dro') await expect(top(page, 'z')).toContainText('· Z 11.607'); await expect(top(page, 'z')).toContainText('now Z 11.506');      // the big size has room for the place of the point as well
    await expect(top(page, 'x')).toContainText('to go to P2'); await expect(top(page, 'x')).toContainText('now Ø13.194');
    expect(await page.evaluate(() => kwApp.sim.guide)).toBeNull(); expect(await page.evaluate(() => kwApp.lathe.go)).toBeNull(); expect(await H.machine()).toEqual(was);
    await expect(page.locator('.view.on [data-axis="z"] .rdb i')).toBeVisible(); await shot(page, `${where}-chosen-near-dark`);
    await at(page, 13.194, 11.607); await wait(page, 'z', '0.000'); await expect(rd(page, 'z')).toHaveClass(/here/); await shot(page, `${where}-arrived-dark`);
    await at(page, 13.194, 11.506); await wait(page, 'z', '0.101');
    await at(page, 13.194, -20); await wait(page, 'z', '31.607'); await shot(page, `${where}-chosen-far-dark`);
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; kwApp.setTheme('light'); }); await shot(page, `${where}-chosen-far-light`);
    await at(page, 13.194, 11.506); await shot(page, `${where}-chosen-near-light`); await page.evaluate(() => kwApp.setTheme('dark'));
  });

  test(`a tap on the drawing chooses the point the same way, in ${where}`, async ({ app: page }) => {
    const H = await open(page); await at(page, 13.194, -20); await wait(page, 'z', '-20.000'); await H.tap(1.478, 0); await expect(top(page, 'x')).toContainText('to go to P3'); await expect(top(page, 'z')).toContainText('to go to P3');
    await wait(page, 'z', '21.478'); expect(await page.evaluate(() => kwApp.sim.guide)).toBeNull();
  });

  test(`no target: driving Z changes nothing under X and the other way round, no ruler anywhere, in ${where}`, async ({ app: page }) => {
    const H = await open(page, [[6.5, 21.071], [6.5, 11.607], [0, 1.478], [6.5, 7.107]]); void H;
    await at(page, 13.194, 25); await wait(page, 'z', '25.000'); const x0 = await state(page, 'x'); expect(x0.bar[1]).toBe('none'); expect(x0.t).toBe('');
    for (const z of [20, 15, 11.6, 9, 7.1, 5, 3, 1.5, 0, -4]) { await at(page, 13.194, z); await wait(page, 'z', z.toFixed(3)); expect(await state(page, 'x')).toEqual(x0); }       // over the cylinder, the 30° slope, the shoulder
    await at(page, 13.194, 11.506); await wait(page, 'z', '11.506'); const z0 = await state(page, 'z'); expect(z0.bar[1]).toBe('none'); expect(z0.t).toBe('');
    for (const d of [20, 13.194, 10, 8, 6.5, 5, 3, 1]) { await at(page, d, 11.506); await wait(page, 'x', d.toFixed(3)); const z = await state(page, 'z'); expect(z).toEqual(z0); }
    expect(await page.locator('.view.on').first().innerText()).not.toContain('to the line'); await expect(page.locator('.dbar, .dsay, .dval u, .daxl ~ .dval .dbar')).toHaveCount(0);
  });

  test(`a second point is a new target at once, an only-Z point drives only Z, CANCEL, deleting and START OVER let go, in ${where}`, async ({ app: page }) => {
    const H = await open(page, [...SET.slice(0, 3), [6.5, 7.107]]); await at(page, 13.194, 11.506);
    await row(H, 2).click(); await expect(top(page, 'x')).toContainText('to go to P3'); await wait(page, 'z', '-10.028'); await wait(page, 'x', '-13.194');
    await H.side.locator('.lpt[data-i="0"] .pgo').click(); await expect(top(page, 'z')).toContainText('to go to P1'); await wait(page, 'z', '9.565'); await wait(page, 'x', '-6.694');
    // CANCEL / letting go: plain positions
    if (where === 'dro') await page.locator('.view.on .secx').click(); else await page.locator('.view.on [data-axis="z"] .axk button').nth(1).click();
    await wait(page, 'z', '11.506'); await wait(page, 'x', '13.194'); expect((await state(page, 'z')).t).toBe(''); expect(await page.evaluate(() => kwApp.points.sel)).toBeNull();
    // only Z: the other axis stays a plain position
    await page.evaluate(() => kwApp.points.change([{ name: 'P1', d: 6.5, z: 21.071 }, { name: 'P2', d: null, z: 5 }], '', 25.516, 0)); await row(H, 1).click();
    await wait(page, 'z', '-6.506'); await expect(top(page, 'z')).toContainText('to go to P2'); await wait(page, 'x', '13.194'); expect((await state(page, 'x')).t).toBe('');
    // the chosen point is deleted / START OVER
    await page.evaluate(() => kwApp.points.remove(1)); await wait(page, 'z', '11.506'); expect((await state(page, 'z')).t).toBe('');
    await row(H, 0).click(); await expect(top(page, 'x')).toContainText('to go to P1'); await page.evaluate(() => kwApp.points.clear()); await wait(page, 'z', '11.506'); expect((await state(page, 'x')).t).toBe('');
  });

  test(`the target is kept between DRO and Lathe; a section or an edge is no target, in ${where}`, async ({ app: page }) => {
    const H = await open(page); await row(H, 1).click(); await expect(top(page, 'z')).toContainText('to go to P2');
    await page.evaluate(async () => { kwApp.go('lathe'); await kwApp.lathe.openTab('points'); }); await expect(top(page, 'z')).toContainText('to go to P2'); await wait(page, 'z', '0.101'); await expect(top(page, 'x')).toContainText('to go to P2');
    await page.evaluate(() => kwApp.go('dro')); await expect(top(page, 'z')).toContainText('to go to P2'); await wait(page, 'x', '-6.694');
    await page.evaluate(() => { kwApp.points.light(0); }); await wait(page, 'z', '11.506'); await wait(page, 'x', '13.194'); expect((await state(page, 'z')).bar[1]).toBe('none');
    await page.evaluate(() => kwApp.points.choose({ edge: { ln: 99 } })); await wait(page, 'z', '11.506');
  });

  test(`GO THERE arms the stop and says so, a plain tap on another point lets it go, CANCEL disarms and lets go, in ${where}`, async ({ app: page }) => {
    const H = await open(page); await at(page, 13.194, 20); await row(H, 1).click(); await expect(H.btn('GO THERE')).toBeVisible(); expect(await page.evaluate(() => kwApp.sim.guide)).toBeNull(); await expect(page.locator('#line')).not.toContainText('stops by itself');
    await H.btn('GO THERE').click(); await expect.poll(() => page.evaluate(() => kwApp.sim.guide)).not.toBeNull(); await expect(H.btn('CANCEL')).toBeVisible(); await expect(page.locator('#line')).toContainText('it stops by itself at'); await expect(top(page, 'z')).toContainText('to go to P2'); await shot(page, `${where}-gothere-dark`);
    await row(H, 2).click(); await expect(top(page, 'z')).toContainText('to go to P3'); await expect.poll(() => page.evaluate(() => kwApp.sim.guide)).toBeNull(); expect(await page.evaluate(() => kwApp.lathe.go)).toBeNull();
    await page.evaluate(() => kwApp.points.choose(null)); await row(H, 2).click();      // the second tap of the list is a stretch for the editor: GO THERE needs the point alone
    await H.btn('GO THERE').click(); await expect.poll(() => page.evaluate(() => kwApp.sim.guide)).not.toBeNull(); await H.btn('CANCEL').click();
    await expect.poll(() => page.evaluate(() => kwApp.sim.guide)).toBeNull(); await wait(page, 'z', '20.000'); expect((await state(page, 'z')).t).toBe(''); expect(await page.evaluate(() => kwApp.points.sel)).toBeNull();
  });

  test(`a typed GO TO uses the same readout and arms, in ${where}`, async ({ app: page }) => {
    await open(page); await page.evaluate(() => kwApp.lathe.goTo({ z: 5, one: true })); await expect(top(page, 'z')).toContainText('to go to Z 5.000'); await wait(page, 'z', '-6.506'); await expect.poll(() => page.evaluate(() => kwApp.sim.guide)).not.toBeNull(); expect((await state(page, 'x')).t).toBe('');
    await page.evaluate(() => kwApp.lathe.cancelGo()); await expect.poll(() => page.evaluate(() => kwApp.sim.guide)).toBeNull(); await wait(page, 'z', '11.506');
  });

  test(`while a cycle runs nothing counts down to a chosen point, in ${where}`, async ({ app: page }) => {
    const H = await open(page); await row(H, 1).click(); await wait(page, 'z', '0.101');
    await page.evaluate(() => { const S = kwApp.sim; S.setSpindleSwitch(0); S.x = -13; S.z = -2; return kwApp.els.setup({ mode: 4, aux: true, zr: -2, zl: 30, xo: -12.5, xi: -11 }).then(() => { S.setSpindleSwitch(1); S.setPot(0.5); S.perm = true; S.handRun = true; S.spDir = 1; }); });
    await expect.poll(() => page.evaluate(() => { const S = kwApp.sim; if (!S.on) S.start(); return S.on && kwApp.els.st.on; })).toBeTruthy();
    await expect(top(page, 'z')).toHaveText(''); await expect(top(page, 'x')).toHaveText(''); expect((await state(page, 'z')).bar[1]).toBe('none');
    await page.evaluate(() => { kwApp.sim.stop(); kwApp.sim.setSpindleSwitch(0); });
  });

  test(`long numbers and E-STOP leave the three texts clear of each other, in ${where}`, async ({ app: page }) => {
    const H = await open(page); await at(page, 125.516, 11.506); await row(H, 0).click(); await at(page, 125.516, 200.5); await wait(page, 'z', '-179.429'); await expect(top(page, 'x')).toContainText('to go to P1');
    expect(await page.evaluate(() => (window.clipped ? window.clipped() : []))).toEqual([]); await shot(page, `${where}-long-dark`);
    await page.evaluate(() => kwApp.sim.setEstop(true)); await page.waitForTimeout(400); await shot(page, `${where}-estop-dark`); await page.evaluate(() => kwApp.sim.setEstop(false));
  });
}

test('DRO: AUTO chooses the nearest point by itself (with STOP THERE the ELS stops at it too); the drawing keeps its scale while driving', async ({ app: page }) => {
  const H = hands(page, 'dro'); await H.open(SET, 25.516, 0); const ks = async () => { const o = []; for (const z of [30, 15, 5, -3, 11.506]) { await at(page, 13.194, z); await expect.poll(() => page.evaluate(() => kwApp.els.st.z.pos)).toBeCloseTo(z, 2); await page.waitForTimeout(250); o.push(await H.k()); } return o; };
  await at(page, 13.194, 11.506); await ks(); const plain = await ks(); await row(H, 1).click(); expect(await ks()).toEqual(plain); await page.evaluate(() => kwApp.points.choose(null));      // the chosen point does not change the scale of FIT
  await at(page, 13.194, 11.5); await page.locator('.dro .dauto').click(); await expect(top(page, 'z')).toContainText('to go to P2'); await expect.poll(() => page.evaluate(() => kwApp.sim.guide)).not.toBeNull();
  await at(page, 13.194, 7.2); await expect(top(page, 'z')).toContainText('to go to P4'); await page.evaluate(() => kwApp.views.dro.options.stop = false); await at(page, 13.194, 21); await expect(top(page, 'z')).toContainText('to go to P1'); await expect.poll(() => page.evaluate(() => kwApp.sim.guide)).toBeNull();
  await page.locator('.dro .dend').click(); await wait(page, 'z', '21.000'); expect((await state(page, 'z')).t).toBe('');
});

for (const where of ['dro', 'points']) test(`INC: from here without a target, the way to go with one, in ${where}`, async ({ app: page }) => {
  const H = hands(page, where); await H.open(SET, 25.516, 0); await at(page, 13.194, 11.506); await wait(page, 'z', '11.506'); await page.evaluate(() => kwApp.lathe.toggleInc('z')); await wait(page, 'z', '0.000'); await expect(top(page, 'z')).toContainText('from here');
  await at(page, 13.194, 10.506); await wait(page, 'z', '-1.000'); await expect(top(page, 'z')).toContainText('now Z 10.506'); await row(H, 1).click(); await wait(page, 'z', '1.101'); await expect(top(page, 'z')).toContainText('to go to P2');
  await page.evaluate(() => kwApp.points.choose(null)); await wait(page, 'z', '-1.000'); await expect(rd(page, 'z')).not.toHaveClass(/aim/);
});

test('back to Points at once after a cut was opened: the late answers of the ELS do not pull the screen to the other tab', async ({ app: page }) => {
  await page.evaluate(() => { kwApp.points.change([[14, 0], [14, 20], [22, 32]].map(([d, z], i) => ({ name: `P${i + 1}`, d, z })), '', 25, 0); });
  for (const wait of [0, 5, 15, 30, 60]) {
    await page.evaluate(async (ms) => { kwApp.go('lathe'); await kwApp.lathe.openTab('points'); kwApp.points.light(0); await new Promise((r) => setTimeout(r, 60)); document.querySelector('.view.on [data-cut="turn"]').click(); await new Promise((r) => setTimeout(r, ms)); await kwApp.lathe.openTab('points'); }, wait);
    await page.waitForTimeout(500); expect(await page.evaluate(() => kwApp.lathe.tab), `after ${wait} ms`).toBe('points');
    await page.evaluate(() => { kwApp.sim.setStop('xi', null); kwApp.sim.setStop('zl', null); });
    await page.waitForTimeout(1300);
  }
});
