// The one editor (static/editor/): the same steps with a finger on every screen that uses it. What works in Lathe Points and not in the DRO fails here.
import fs from 'node:fs';
import { test, expect } from './app.mjs';

const VIEW = `const V = w === 'dro' ? kwApp.views.dro.view : kwApp.lathe.view, r = V.cv.getBoundingClientRect();`;
// the hands of the operator: places are given as Z and Ø on the part
const hands = (page, w) => {
  const ev = (f, a) => page.evaluate(([w, f, a]) => new Function('w', 'a', f)(w, a), [w, VIEW + f, a]);
  const at = (z, d) => ev('V.draw(); return [r.left + V.X(a[0]), r.top + V.Y(a[1] / 2)];', [z, d]);
  const H = {
    side: page.locator('.view.on').locator('.side, .dlist'), pts: () => page.evaluate(() => kwApp.points.pts.map((p) => [Number(p.d), Number(p.z)])), marks: () => ev('V.draw(); return (V.s.signs || []).map((q) => q.text);'), k: () => ev('return V.k;'), says: page.locator('#line .t'),
    async open(set, bar = 30, face = 0) {
      await page.evaluate(async ([w, set, bar, face]) => { const S = kwApp.sim; S.setSpindleSwitch(0); S.guide = null; const P = kwApp.points; P.part.fresh(); P.change(set.map(([d, z], i) => ({ name: `P${i + 1}`, d, z })), '', bar, face, { lines: [] }); P.choose(null); S.x = -30; S.z = -25; if (w === 'dro') kwApp.go('dro'); else { kwApp.go('lathe'); await kwApp.lathe.openTab('points'); } }, [w, set, bar, face]);
      await expect.poll(() => ev('V.draw(); return !!V.s.marks && V.s.marks.length;')).toBe(set.length); await page.waitForTimeout(250);
    },
    async tap(z, d) { await page.mouse.click(...await at(z, d)); await page.waitForTimeout(60); }, async apart() { await page.waitForTimeout(340); },      // two taps in a row are one double tap
    async pull(z, d, dz, dd, shot) { const a = await at(z, d), b = await at(z + dz, d + dd); await page.mouse.move(...a); await page.mouse.down(); await page.mouse.move((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, { steps: 5 }); await page.mouse.move(...b, { steps: 5 }); if (shot) await shot(); await page.mouse.up(); await page.waitForTimeout(60); },
    async size(id) { const p = await ev('V.draw(); const t = V.tags.find((q) => q.id === a); return t && [r.left + t.x + t.w / 2, r.top + t.y + t.h / 2];', id); expect(p, `size ${id} on the drawing`).toBeTruthy(); await page.mouse.click(...p); },
    async drag(loc, dx) { const b = await loc.boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2; await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx, y, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(80); },
    async type(v) { for (const k of String(v)) await page.locator(`#layer .np-key[data-k="${k}"]`).click(); await page.locator('#layer .row.end button').last().click(); await expect(page.locator('#layer .np')).toHaveCount(0); },
    line: (k) => H.side.locator(`[data-line="${k}"]`).click(), num: (k) => H.side.locator(`button[data-size="${k}"]`), lock: (k) => H.side.locator(`[data-lock="${k}"]`), cut: (k) => H.side.locator(`[data-cut="${k}"]`), panel: (k) => H.side.locator(`[data-k="${k}"]`), btn: (n) => H.side.getByRole('button', { name: n, exact: true }),
    // two fingers: from one distance to another, and moved
    fingers: (from, to, move = [0, 0]) => ev(`V.draw(); const cx = r.left + V.X(20), cy = r.top + V.Y(7), f = (t, id, x, y) => V.cv.dispatchEvent(new PointerEvent(t, { pointerId: id, clientX: x, clientY: y, bubbles: true, button: 0 })), [d0, d1, m] = a; f('pointerdown', 51, cx - d0, cy); f('pointerdown', 52, cx + d0, cy);
      for (let i = 1; i <= 6; i++) { const d = d0 + (d1 - d0) * i / 6; f('pointermove', 51, cx - d + m[0] * i / 6, cy + m[1] * i / 6); f('pointermove', 52, cx + d + m[0] * i / 6, cy + m[1] * i / 6); } f('pointerup', 51, 0, 0); f('pointerup', 52, 0, 0); V.draw(); return V.k;`, [from, to, move]),
    machine: () => page.evaluate(() => { const S = kwApp.sim; return [S.x, S.z, S.mode, S.passes, JSON.stringify(S.guide || null), JSON.stringify(S.stops)]; }),
  }; return H;
};
const slope = ([d0, z0], [d1, z1]) => Math.round(Math.atan(Math.abs(d1 - d0) / 2 / Math.abs(z1 - z0)) * 1800 / Math.PI) / 10;
const IMAGE60 = [[25, 34], [19.2, 28], [15.382, 18], [14.6, 0]];

for (const where of ['points', 'dro']) test.describe(`editor in ${where}`, () => {
  const shot = (page, info, name) => async () => { await page.waitForTimeout(150); await page.screenshot({ path: info.outputPath(`${name}.png`) }); expect(await page.evaluate(() => window.clipped()), `text cut off in ${name}`).toEqual([]); };

  test('Image 60: P4 to P3 becomes a cylinder with one tap and is pulled whole, P1 to P2 gets 45° and keeps it', async ({ app: page }, info) => {
    const H = hands(page, where); await H.open(IMAGE60); const was = await H.machine();
    await H.tap(9, 7); await expect(H.panel('section')).toContainText('Slope'); await shot(page, info, 'slope')(); await H.line('flat'); let p = await H.pts(); expect(p).toEqual([[25, 34], [19.2, 28], [14.6, 18], [14.6, 0]]); expect(await H.marks()).toEqual(['═']);
    await H.apart(); await H.pull(9, 14.6, 0, 3, async () => { await shot(page, info, 'pulled')(); }); p = await H.pts(); expect(p[2][0]).toBe(p[3][0]); expect(Math.abs(p[3][0] - 17.6)).toBeLessThanOrEqual(0.5); expect(p[3][0] % 0.5).toBeCloseTo(0, 6); expect(p[3][1]).toBe(0); expect(p.slice(0, 2)).toEqual([[25, 34], [19.2, 28]]);      // the lines beside it: only their common point moves
    await H.apart(); await page.evaluate(() => kwApp.points.choose(null)); await H.tap(31, 6); await expect(H.panel('strip')).toBeVisible(); await H.line(45); p = await H.pts(); expect(p[1]).toEqual([19.2, 28]); expect(p[0]).toEqual([25, 30.9]); expect(await H.marks()).toEqual(expect.arrayContaining(['═', '45°'])); await shot(page, info, 'fortyfive')();
    await expect(H.panel('section')).toContainText('45° to the axis, whole cone 90°'); await H.btn('OTHER END STAYS').click(); p = await H.pts(); expect(p[0]).toEqual([25, 34]); expect(p[1]).toEqual([19.2, 31.1]); await H.btn('OTHER END STAYS').click(); expect((await H.pts())[0]).toEqual([25, 30.9]);
    // the neighbours move: 45° and the cylinder stay
    await H.apart(); await H.pull(28, 19.2, 0, -4); p = await H.pts(); expect(p[1][0]).toBeLessThan(18.5); expect(slope(p[0], p[1])).toBe(45); expect(p[2][0]).toBe(p[3][0]); expect(await H.marks()).toEqual(expect.arrayContaining(['═', '45°']));
    expect(await H.machine(), 'a touch never moves the machine').toEqual(was);
  });

  test('a typed Ø is locked: what is in the way is said, nothing changes, UNLOCK does it', async ({ app: page }, info) => {
    const H = hands(page, where); await H.open([[25, 34], [22, 28], [15.382, 18], [14.6, 0]]); await H.tap(9, 7); await H.line('flat'); await H.num('d0').click(); await H.type(15.382); let p = await H.pts(); expect(p[2]).toEqual([15.382, 18]); expect(p[3]).toEqual([15.382, 0]); await expect(H.lock('d0')).toHaveAttribute('aria-label', /Unlock/);
    await H.apart(); await H.pull(9, 15.382, 0, 3); expect(await H.pts()).toEqual(p); await expect(H.says).toContainText('Ø15.382 is locked'); await shot(page, info, 'locked')(); await page.locator('#line').getByRole('button', { name: /UNLOCK Ø15\.382/ }).click(); await expect(H.lock('d0')).toHaveAttribute('aria-label', /^Lock/);
    await H.pull(9, 15.382, 0, 3); expect((await H.pts())[3][0]).toBeGreaterThan(17); await H.side.locator('.secx').click(); await H.btn('UNDO').click(); expect((await H.pts())[3][0]).toBe(15.382);
  });

  test('edges: a cut there, two edges are a stretch, the next section joins, close together there is a choice', async ({ app: page }, info) => {
    const H = hands(page, where), set = [[14, 0], [14, 20], [22, 20], [22, 40]]; await H.open(set, 25); const was = await H.machine();
    await H.tap(20, 18); await expect(H.panel('edge').or(H.panel('choose'))).toBeVisible(); if (await H.panel('choose').count()) { await shot(page, info, 'choose')(); await H.panel('choose').getByRole('button', { name: /Shoulder/ }).click(); } await expect(H.panel('edge')).toContainText('Z 20'); for (const k of ['chamfer', 'groove', 'cutoff']) await expect(H.cut(k)).toBeEnabled(); await expect(H.cut('turn')).toHaveCount(0); await shot(page, info, 'edge')();
    await H.apart(); await H.tap(40, 22); await expect(H.panel('section')).toContainText('20 long'); await expect(H.cut('turn')).toBeEnabled(); await shot(page, info, 'stretch')(); await H.cut('turn').click(); await expect(page.locator('.ltabs .on')).toHaveText('Turn'); await expect.poll(() => page.evaluate(() => ['zl', 'xi'].map((k) => kwApp.sim.getStop(k)))).toEqual([40, -11]);
    await H.open(set, 25); await H.tap(10, 5); await expect(H.panel('section')).toContainText('Ø14'); await H.apart(); await H.tap(30, 5); await expect(H.panel('section')).toContainText('P1 to P4'); await expect(H.num('len')).toContainText('40.000'); await H.apart(); await H.tap(22, 5); await expect(H.panel('section')).toContainText('Ø22');
    expect((await H.machine()).slice(0, 2)).toEqual(was.slice(0, 2));
  });

  test('FACE at the face, THREAD on a cylinder with every size', async ({ app: page }) => {
    const H = hands(page, where); await H.open([[12, 0], [12, 20], [22, 20]], 25); await H.tap(10, 5); await H.cut('thread').click(); await expect(page.locator('.ltabs .on')).toHaveText('Thread'); await expect.poll(() => page.evaluate(() => [kwApp.sim.mode, kwApp.sim.pitch, kwApp.sim.getStop('zl'), kwApp.sim.getStop('xo')])).toEqual([7, 1.75, 20, -6]);
    await H.open([[12, 0], [12, 20], [22, 20]], 25); await H.tap(-0.4, 5); await expect(H.cut('face')).toBeEnabled(); await H.cut('face').click(); await expect(page.locator('.ltabs .on')).toHaveText('Face');
  });

  test('LINE: pulled to full millimetres and to an edge, typed, an edge for a cut, shared, ✕ removes it', async ({ app: page }, info) => {
    const H = hands(page, where), lines = () => page.evaluate(() => kwApp.points.lines.map(({ z, d }) => z ?? d)); await H.open([[14, 0], [14, 20], [22, 20], [22, 40]], 25); await H.btn('LINE').click(); await shot(page, info, 'line-new')(); await H.side.getByRole('button', { name: /ON Z/ }).click(); expect(await lines()).toEqual([20]);
    await H.apart(); await H.size('ln-1'); await H.type(8); expect(await lines()).toEqual([8]); await shot(page, info, 'line')(); await H.pull(8, 24.9, 4.3, 0); const v = (await lines())[0]; expect(Number.isInteger(v)).toBe(true); expect(Math.abs(v - 12)).toBeLessThanOrEqual(1); expect(await H.pts()).toEqual([[14, 0], [14, 20], [22, 20], [22, 40]]);
    // an edge like any other: from the line to the shoulder
    await page.evaluate(() => kwApp.points.choose({ edge: { ln: 1 } })); await H.apart(); await H.tap(20, 14); if (await H.panel('choose').count()) await H.panel('choose').getByRole('button').nth(1).click(); await expect(H.num('len')).toContainText((20 - v).toFixed(3)); await H.num('len').click(); await H.type(5); expect(await lines()).toEqual([15]); expect(await H.cut('groove')).toBeEnabled();
    // the other screen has it too
    await page.evaluate((w) => kwApp.go(w === 'dro' ? 'lathe' : 'dro'), where); await page.waitForTimeout(200); expect(await page.evaluate((w) => (w === 'dro' ? kwApp.lathe.ed.view : kwApp.views.dro.view).s.helpers?.length ?? 1, where)).toBe(1);
    await H.open([[14, 0], [14, 20]], 25); await H.btn('LINE').click(); await H.side.getByRole('button', { name: /Ø OF THE TOOL/ }).click(); expect(await lines()).toEqual([60]); await page.waitForTimeout(150); await H.size('lx-1'); expect(await lines()).toEqual([]); await page.locator('#line').getByRole('button', { name: 'UNDO' }).click(); expect(await lines()).toEqual([60]);
  });

  test('the list: a tap opens a point in place, GO THERE is a button, pulled aside it is gone, UNDO', async ({ app: page }, info) => {
    const H = hands(page, where); await H.open([[14, 0], [18, 20], [22, 32]], 25); const was = await H.machine(); await expect(H.side.locator('.edit')).toHaveCount(0); await H.side.locator('.lpt').nth(1).locator('.pgo').click(); await expect(H.panel('point')).toBeVisible(); await shot(page, info, 'point')(); expect(await H.machine()).toEqual(was);
    await H.num('d').click(); await H.type(19); expect((await H.pts())[1]).toEqual([19, 20]); await H.btn('GO THERE').click(); await expect.poll(() => page.evaluate(() => kwApp.lathe.point)).toBe(1); expect((await H.machine()).slice(0, 2)).toEqual(was.slice(0, 2)); await H.btn('CANCEL').click(); await expect.poll(() => page.evaluate(() => kwApp.lathe.point)).toBe(-1);
    await H.side.locator('.lpt').nth(1).locator('.pgo').click(); await expect(H.panel('point')).toHaveCount(0); await H.drag(H.side.locator('.lpt').nth(1), 40); expect((await H.pts()).length).toBe(3); await H.drag(H.side.locator('.lpt').nth(1), 190); expect(await H.pts()).toEqual([[14, 0], [22, 32]]); await page.locator('#line').getByRole('button', { name: 'UNDO' }).click(); expect((await H.pts()).length).toBe(3);
  });

  test('two fingers make it bigger and move it, two taps show the whole part, a pull after that is still true', async ({ app: page }, info) => {
    const H = hands(page, where), set = [[14, 0], [14, 20], [22, 20], [22, 40]]; await H.open(set, 25); const k0 = await H.k(), k1 = await H.fingers(60, 120); expect(k1 / k0).toBeGreaterThan(1.7); expect(await H.pts()).toEqual(set); await page.waitForTimeout(100); expect(await H.k()).toBeCloseTo(k1, 3); await shot(page, info, 'zoomed')();
    const k2 = await H.fingers(100, 100, [40, 20]); expect(k2).toBeCloseTo(k1, 3); await H.pull(10, 14, 0, 2); expect((await H.pts())[0][0]).toBeGreaterThan(15); expect((await H.pts())[1][0]).toBe((await H.pts())[0][0]); const sel = await page.evaluate(() => kwApp.points.sel);
    await H.apart(); await H.tap(16, 5); await H.tap(16, 5); await expect.poll(async () => Math.abs(await H.k() - k0) < 0.5).toBe(true); expect(await page.evaluate(() => kwApp.points.sel)).toEqual(sel);
  });

  test('a number: a pull changes it and leaves it loose, a tap types it and locks it; three of a taper are given, the fourth follows', async ({ app: page }, info) => {
    const H = hands(page, where); await H.open([[14, 0], [14, 20], [22, 32]], 25); await page.evaluate(() => kwApp.points.choose({ sec: 1 })); await H.drag(H.num('d1'), 60); let p = await H.pts(); expect(p[2][0]).toBeCloseTo(22.6, 3); await expect(page.locator('#layer .np')).toHaveCount(0); expect(await page.evaluate(() => !!kwApp.points.pts[2].ld)).toBe(false);
    await H.num('d1').click(); await H.type(26); await H.num('angle').click(); await H.type(45); p = await H.pts(); expect(p[2]).toEqual([26, 26]); expect(await H.side.locator('.sz.calc')).toContainText('length'); await H.num('len').click(); await H.type(8); expect(await H.pts()).toEqual([[10, 0], [10, 20], [26, 28]]); await expect(H.side.locator('.sz.calc')).toContainText('Ø right'); await shot(page, info, 'four')();
    await H.lock('d0').click(); await expect(H.says).toContainText('the fourth follows'); await H.lock('angle').click(); await expect(H.side.locator('.sz.calc')).toContainText('angle'); await expect(H.panel('section')).toContainText('More than the bar');
    // a Morse taper closes the angle; one that is too long for the bar says so at once
    await H.open([[20, 0], [40, 30]], 50); await page.evaluate(() => kwApp.els.limit('chuck', { pos: 100 })); await page.waitForTimeout(150); await page.evaluate(() => kwApp.points.choose({ sec: 0 })); await H.line('angle'); await page.locator('#layer .chip', { hasText: 'MT2' }).click(); expect((await H.pts())[1]).toEqual([40, 400.4]); expect(await H.marks()).toEqual(['MT2']); await expect(H.panel('section')).toContainText('Does not fit: 300.4 mm too long'); await shot(page, info, 'morse')(); await page.evaluate(() => kwApp.els.limit('chuck', { clear: true }));
  });

  test('ΔZ and ΔØ between any two points, typed and kept; lengths in a chain when they are wanted', async ({ app: page }, info) => {
    const H = hands(page, where); await H.open([[14, 0], [18, 12], [18, 24], [25, 40]], 30); await H.tap(0, 14); await H.apart(); await H.tap(24, 18); await expect(H.panel('section')).toContainText('P1 to P3'); await expect(H.num('len')).toContainText('24.000'); await expect(H.num('dd')).toContainText('4.000'); await shot(page, info, 'two')();
    await H.num('len').click(); await H.type(30); expect(await H.pts()).toEqual([[14, 0], [18, 12], [18, 30], [25, 46]]); await expect(H.lock('len')).toHaveAttribute('aria-label', /Unlock/); await H.num('dd').click(); await H.type(6); expect((await H.pts())[2][0]).toBe(20); await H.apart(); await page.evaluate(() => kwApp.points.choose(null));
    const more = where === 'dro' ? page.locator('.dcol').getByRole('button', { name: 'MORE' }) : H.btn('MORE'), ids = () => page.evaluate((w) => { const V = w === 'dro' ? kwApp.views.dro.view : kwApp.lathe.view; V.draw(); return (V.s.dims || []).map((d) => d.id); }, where);
    for (let i = 0; i < 3 && !(await ids()).some((q) => /^c/.test(q)); i++) { await more.click(); await page.locator('#layer').getByRole('button', { name: /SIZES/ }).click(); await page.waitForTimeout(120); } expect(await ids()).toEqual(expect.arrayContaining(['c0-1', 'c1-2', 'c2-3'])); await shot(page, info, 'chain')(); await H.size('c2-3'); await H.type(10); expect((await H.pts())[3]).toEqual([25, 40]);
  });

  test('a finger that pulls stops at what is in the way, and while the machine runs nothing can be pulled', async ({ app: page }) => {
    const H = hands(page, where), set = [[14, 0], [14, 20], [22, 20], [22, 32]]; await H.open(set, 25); await H.pull(20, 18, 20, 0); const p = await H.pts(); expect(p[1][1]).toBe(p[2][1]); expect(p[1][1]).toBeLessThan(32); expect(p[1][1]).toBeGreaterThan(29); expect(p[3]).toEqual([22, 32]);
    await page.evaluate((w) => { const S = kwApp.sim; S.setSpindleSwitch(0); S.x = -13; S.z = -2; return kwApp.els.setup({ mode: 4, aux: true, zr: -2, zl: 30, xo: -12.5, xi: -11 }).then(() => { S.setSpindleSwitch(1); S.setPot(0.5); S.perm = true; S.handRun = true; S.spDir = 1; }); }, where); await expect.poll(() => page.evaluate(() => { const S = kwApp.sim; if (!S.on) S.start(); return S.on && kwApp.els.st.on; })).toBeTruthy();
    if (where === 'dro') await page.evaluate(() => kwApp.go('dro')); await page.waitForTimeout(150); const now = await H.pts(); await H.pull(10, 14, 0, 4); await H.tap(10, 5); expect(await H.pts()).toEqual(now); expect(await page.evaluate(() => kwApp.sim.on || kwApp.sim.done)).toBeTruthy(); await page.evaluate(() => { kwApp.sim.stop(); kwApp.sim.setSpindleSwitch(0); });
  });
});

test('the drawing of Lathe and of the DRO is made in editor/ only; who still makes one by himself (U3)', () => {
  const root = new URL('../../static/', import.meta.url), files = fs.readdirSync(root, { recursive: true }).filter((f) => /\.js$/.test(f) && !/^vendor/.test(f)), by = files.filter((f) => /new PartView/.test(fs.readFileSync(new URL(f, root), 'utf8').replace(/^\s*\/\/.*$/gm, ''))).filter((f) => !/^editor\//.test(f)).sort();
  expect(by).toEqual(['views/create.js', 'views/dryrun.js', 'views/import.js', 'views/library.js', 'views/part.js']);
  for (const f of ['views/lathe/pointlist.js', 'views/lathe/shape.js', 'history.js']) expect(files).not.toContain(f);
});
