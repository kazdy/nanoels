// the cycle tabs on the one editor (U3a): Taper first. Real buttons and real fingers, the simulated lathe is the machine
import { test, expect } from './app.mjs';
import { hands } from './hands.mjs';

const tab = (page, n) => page.locator('.ltabs').getByRole('button', { name: n, exact: true }).click().then(() => expect(page.locator('.ltabs .on')).toHaveText(n)).then(() => expect.poll(() => page.evaluate(() => kwApp.lathe.busy)).toBe(false));
const type = async (page, v) => { for (const k of String(v)) await page.locator(`#layer .np-key[data-k="${k}"]`).click(); await page.locator('#layer .row.end button').last().click(); await expect(page.locator('#layer .np')).toHaveCount(0); };
const side = (page) => page.locator('.lathe .side'), num = (page, k) => side(page).locator(`button[data-size="${k}"]`);
const bar = (page, d, face = 0) => page.evaluate(([d, face]) => { kwApp.points.part.fresh(); kwApp.points.change([], '', d, face); kwApp.sim.x = -30; kwApp.sim.z = -6; }, [d, face]);
const steel = (page) => page.evaluate(() => kwApp.setMaterial('c45'));
const stops = (page) => page.evaluate(() => ['zr', 'zl', 'xo', 'xi'].map((k) => { const v = kwApp.sim.getStop(k); return v === null ? null : Math.round(v * 1000) / 1000; }));
const set = async (page, k, v) => { await num(page, k).click(); await type(page, v); };
const shot = async (page, info, name) => { await page.waitForTimeout(200); await page.screenshot({ path: info.outputPath(`${name}.png`) }); expect(await page.evaluate(() => window.clipped()), `text cut off in the picture ${name}`).toEqual([]); };
const val = (page, k) => num(page, k).locator('b').innerText();
const view = (page) => page.evaluate(() => { const V = kwApp.lathe.view; V.draw(); return { dims: V.s.dims.map((d) => [d.id, d.value, d.state, d.z, d.z0, d.z1, d.r]), final: !!(V.s.final && V.s.final.length), finalIn: !!(V.s.finalIn && V.s.finalIn.length) }; });

test('Taper on a bar Ø25: three numbers are given, the fourth is calc; the Ø5 - Ø60 - 100 of Image 66 is no 1 : 1', async ({ app: page }, info) => {
  await steel(page); await bar(page, 25); await tab(page, 'Taper'); await expect(side(page).locator('[data-cut="taper"]')).toBeVisible(); await expect.poll(async () => (await stops(page))[2]).toBe(-12.5);
  for (const k of ['near', 'far', 'len', 'ratio']) await expect(num(page, k)).toBeVisible(); await expect(page.locator('#line')).toContainText('Give 3 more numbers'); await expect(side(page).locator('.secinfo')).toHaveText('Taper outside'); await shot(page, info, 'taper-empty');
  expect((await view(page)).final).toBe(false);
  await set(page, 'near', 10); await set(page, 'far', 20); await expect(page.locator('#line')).toContainText('Give 1 more'); await expect(side(page)).toContainText('1 more'); expect((await view(page)).final).toBe(false);      // two numbers: nothing is guessed
  await set(page, 'len', 50); await expect(side(page).locator('.sz.calc')).toContainText('angle'); await expect(num(page, 'ratio')).toContainText('5.711°'); await expect.poll(() => page.evaluate(() => Math.round(kwApp.sim.cone * 1e4) / 1e4)).toBe(0.2);
  await expect.poll(async () => (await stops(page))[3]).toBe(-5); await expect.poll(async () => (await stops(page))[1]).toBe(50 + (await stops(page))[0]); await shot(page, info, 'taper-three');
  expect((await view(page)).final).toBe(true); await expect(page.locator('#line')).not.toContainText('Which taper');
  // a number that is changed stays, the calc one follows
  await set(page, 'len', 100); await expect(num(page, 'len')).toContainText('100.000'); await expect(num(page, 'ratio')).toContainText('2.862°'); await expect(num(page, 'far')).toContainText('20.000');
  // tap chooses which one is calc: now the length follows
  await side(page).locator('[data-calc="len"]').click(); await expect(side(page).locator('.sz.calc')).toContainText('length');
});

test('Image 66: Ø5, Ø60, length 100 on a bar Ø70 is a taper of 100 mm, and nothing is drawn before the third number', async ({ app: page }, info) => {
  await steel(page); await bar(page, 70); await tab(page, 'Taper'); await set(page, 'near', 5); await set(page, 'far', 60); await expect.poll(async () => (await stops(page))[3]).toBe(-2.5);
  expect(await page.evaluate(() => kwApp.sim.ratioSet)).toBe(false); expect(await page.evaluate(() => kwApp.sim.thick)).toBe(null); expect((await stops(page))[1]).toBe(null); expect((await view(page)).final).toBe(false);      // no thick end before the angle: the ELS would take 1 : 1
  await set(page, 'len', 100); await expect(num(page, 'ratio')).toContainText('15.376°'); await expect.poll(() => page.evaluate(() => kwApp.sim.thick)).toBe(60); await expect.poll(async () => { const s = await stops(page); return s[1] - s[0]; }).toBe(100);
  await expect.poll(async () => (await view(page)).final).toBe(true); const v = await view(page); const len = v.dims.find((d) => d[0] === 'len'); expect(len[5] - len[4]).toBe(100); await shot(page, info, 'image66');
});

test('a taper that does not fit says so at once and is not READY: Ø40 on a bar Ø25, MT2 from Ø20 to Ø40 is 400 mm', async ({ app: page }, info) => {
  await steel(page); await bar(page, 25); await tab(page, 'Taper'); await set(page, 'near', 10); await set(page, 'far', 40); await set(page, 'len', 20);
  await expect(page.locator('#line')).toContainText('more than the bar, Ø25'); expect((await page.evaluate(() => document.body.innerText)).toLowerCase().split('more than the bar').length - 1, 'the message is shown once').toBe(1); await expect(side(page)).toContainText('does not fit'); await expect(side(page).locator('.secinfo')).toHaveText('Taper outside'); await expect(page.locator('#line')).not.toContainText('READY'); expect((await stops(page))[1]).toBe(null); await shot(page, info, 'toobig');
  await bar(page, 50); await page.evaluate(() => kwApp.els.limit('chuck', { pos: 100 })); await page.waitForTimeout(200); await tab(page, 'Turn'); await tab(page, 'Taper'); await side(page).getByRole('button', { name: /CLEAR/ }).click();
  await set(page, 'near', 20); await set(page, 'far', 40); await num(page, 'ratio').click(); await page.locator('#layer .ptile', { hasText: 'MT2' }).click();
  await expect(num(page, 'len')).toContainText('400.400'); await expect(page.locator('#line')).toContainText('Does not fit: 300.4 mm too long', { timeout: 20000 }); expect((await page.evaluate(() => document.body.innerText)).toLowerCase().split('300.4 mm too long').length - 1, 'once').toBe(1); await expect(page.locator('#line')).not.toContainText('READY'); expect((await stops(page))[1]).toBe(null); await shot(page, info, 'mt2');
  await page.evaluate(() => kwApp.els.limit('chuck', { clear: true }));
});

// the same gestures as in Points and the DRO (editor.spec), on the taper tab: two fingers, two taps, a pull on a number, a tap on a size of the drawing
test('taper tab: two fingers zoom, two taps show the whole part, a number is pulled or typed on the tile and on the drawing', async ({ app: page }, info) => {
  await steel(page); await bar(page, 40); await tab(page, 'Taper'); const H = hands(page, 'taper'); await set(page, 'near', 10); await set(page, 'far', 30); await set(page, 'len', 50);
  const k0 = await H.k(), k1 = await H.fingers(60, 120); expect(k1 / k0).toBeGreaterThan(1.7); await page.waitForTimeout(100); expect(await H.k()).toBeCloseTo(k1, 3); expect(await val(page, 'far')).toBe('30.000');
  await H.fingers(100, 100, [40, 20]); const blank = await page.evaluate(() => { const r = kwApp.lathe.view.cv.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height * 0.45]; }); await page.mouse.click(...blank); await page.mouse.click(...blank);      // a place with no size on it await expect.poll(async () => Math.abs(await H.k() - k0) < 0.5).toBe(true);
  // a pull on the tile changes the number and leaves the calc one to follow; the numbers stay as they were set
  await H.drag(num(page, 'far'), 60); await expect.poll(() => val(page, 'far')).not.toBe('30.000'); const far = Number(await val(page, 'far')); expect(far).toBeGreaterThan(30); expect(await val(page, 'near')).toBe('10.000'); expect(await val(page, 'len')).toBe('50.000');
  await expect(num(page, 'ratio')).toContainText('°'); await expect(side(page).locator('.sz.calc')).toContainText('angle'); await expect(page.locator('#layer .np')).toHaveCount(0); await shot(page, info, 'pulled');
  // a tap on the size on the drawing types it, the same as the tile
  await H.size('len'); await type(page, 40); await expect(num(page, 'len')).toContainText('40.000'); await expect(num(page, 'far')).toContainText(String(far.toFixed(3)));
  await expect.poll(async () => (await stops(page))[1] - (await stops(page))[0]).toBeCloseTo(40, 2);
});

test('a cut that is opened from the DRO has BACK TO DRO; from its own tab it has none', async ({ app: page }, info) => {
  await steel(page); await page.evaluate(() => { const P = kwApp.points; P.part.fresh(); P.change([[14, 0], [14, 20], [22, 32]].map(([d, z], i) => ({ name: `P${i + 1}`, d, z })), '', 25, 0, { lines: [] }); P.choose(null); kwApp.sim.x = -30; kwApp.sim.z = -25; kwApp.go('dro'); });
  await expect(page.locator('.view.on .dlist')).toBeVisible(); await page.evaluate(() => kwApp.points.choose({ sec: 1 })); await page.locator('.view.on .dlist [data-cut="taper"]').click(); await expect(page.locator('.ltabs .on')).toHaveText('Taper');
  const back = page.locator('.lathe .backbtn'); await expect(back).toBeVisible(); await shot(page, info, 'back'); await back.click(); expect(await page.evaluate(() => kwApp.current)).toBe('dro'); await page.evaluate(() => kwApp.go('lathe')); await expect(back).toBeHidden();
  await tab(page, 'Turn'); await expect(back).toBeHidden(); await page.evaluate(() => kwApp.go('dro')); await page.evaluate(() => kwApp.points.choose({ sec: 1 })); await page.locator('.view.on .dlist [data-cut="taper"]').click(); await expect(back).toBeVisible(); await tab(page, 'Face'); await expect(back).toBeHidden();
});

// a tool that stands far away must not shrink the part: it is an arrow at the edge with its distance
for (const where of ['points', 'dro', 'taper']) test(`FIT favours the part: a tool far away is an arrow with its distance, in ${where}`, async ({ app: page }, info) => {
  await steel(page); const V = (w) => (w === 'dro' ? 'kwApp.views.dro.view' : 'kwApp.lathe.view');
  await page.evaluate(async (w) => { const P = kwApp.points; P.part.fresh(); P.change([[14, 0], [14, 20], [22, 32]].map(([d, z], i) => ({ name: `P${i + 1}`, d, z })), '', 25, 0, { lines: [] }); P.choose(null); kwApp.sim.setSpindleSwitch(0); kwApp.sim.x = -14; kwApp.sim.z = -4; if (w === 'dro') kwApp.go('dro'); else { kwApp.go('lathe'); await kwApp.lathe.openTab(w); } }, where);
  if (where === 'taper') { await set(page, 'near', 10); await set(page, 'far', 20); await set(page, 'len', 30); }
  const k = () => page.evaluate((v) => { const w = eval(v); w.draw(); return [w.k, w.toolAway]; }, V(where)); await page.waitForTimeout(300); const [near] = await k();
  await page.evaluate(() => { kwApp.sim.x = -150; kwApp.sim.z = -260; }); await page.waitForTimeout(500); const [far, away] = await k();
  expect(far / near, `the part keeps its size (${near} -> ${far})`).toBeGreaterThan(0.8); expect(away, 'the distance of the tool is known').toBeGreaterThan(100); const over = await page.evaluate((v) => { const w = eval(v); w.draw(); const B = w.badgeBox; if (!B) return ['no badge']; return w.tags.filter((t) => B[0] < t.x + t.w + 2 && B[0] + B[2] > t.x - 2 && B[1] < t.y + t.h + 2 && B[1] + B[3] > t.y - 2).map((t) => t.id); }, V(where)); expect(over, 'the distance badge lies on no size tag').toEqual([]); await shot(page, info, `far-${where}`);
});

test('Ø5 to Ø60, 100 long: the time is in hours, over an hour the column says what to change, the depth looks at the metal where the pass cuts', async ({ app: page }, info) => {
  await steel(page); await bar(page, 70); await tab(page, 'Taper'); await set(page, 'near', 5); await set(page, 'far', 60); await set(page, 'len', 100);
  await expect(side(page).locator('.lsay .time')).toContainText(/about [\d.]+ h$/, { timeout: 15000 }); await expect(side(page).locator('.lsay')).toContainText('deeper pass or bigger feed'); await shot(page, info, 'long');
  const why = await page.evaluate(() => kwApp.lathe.auto.plan(kwApp.lathe.st).hint.why); expect(why, 'the thin tip alone is not the reason for a shallow pass').not.toContain('thin');      // the 0.3 here is what the spindle can turn at Ø70, not the Ø5 tip
  expect(await page.evaluate(() => document.body.innerText)).not.toMatch(/Ø\s*Ø/);
});
