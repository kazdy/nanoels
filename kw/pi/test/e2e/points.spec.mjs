// W2: the list of points in the order of the drawing, one place for actions under it, one and two chosen points. The same steps on the Lathe and on the DRO.
import { test, expect } from './app.mjs';
import { hands } from './hands.mjs';

// the owner's 21 points (Image 69) with their faults, and 21 points without any
const O21 = [[6.5, 21.071], [6.5, 11.607], [0, 1.478], [6.5, 7.107], [30, 2.05], [30, -3.56], [30, -8.06], [30, -15.1], [30, -21.363], [30, -32.5], [24.5, -35.3], [15.64, -39.3], [11.598, -43.998], [11.598, -49.8], [7.96, -52.5], [7.96, -60.2], [15.742, -60.2], [15.742, -64.8], [15.742, -70.3], [15.742, -75.66], [12.41, -81.734]];
const V21 = Array.from({ length: 21 }, (_, i) => [10 + i, 4 + 5 * i]);
const S7 = [[12, 5], [14, 15], [16, 25], [18, 35], [20, 45], [22, 55], [24, 65]];                                  // far enough apart for a finger (close ones: W3)
const sel = (page) => page.evaluate(() => { const s = kwApp.points.sel; return !s ? [] : (s.edge ? [s.edge] : s.edges || []).map((e) => kwApp.points.pts[e.pt].name); });
const top = (page, k) => page.locator(`.view.on [data-axis="${k}"] .rdt`);

for (const where of ['points', 'dro']) test.describe(`points in ${where}`, () => {
  const row = (H, n) => H.side.locator('.lpt').filter({ has: H.side.page().locator(`i:text-is("${n}")`) });
  const tapRow = async (H, n) => { await row(H, n).locator('.pgo').click(); await H.side.page().waitForTimeout(80); };
  const list = (page) => page.evaluate(() => { const L = document.querySelector('.view.on .lpts'), l = L.getBoundingClientRect(), a = document.querySelector('.view.on .lpact'); return { top: L.scrollTop, h: l.height, area: a ? Math.round(a.getBoundingClientRect().height) : 0, rows: [...L.querySelectorAll('.lpt')].map((e) => { const q = e.getBoundingClientRect(); return { n: e.querySelector('i').textContent, y: q.top - l.top, h: q.height, whole: q.top >= l.top - 1 && q.bottom <= l.bottom + 1, cls: e.className }; }) }; });
  const y = (s, n) => s.rows.find((r) => r.n === n).y, whole = (s) => s.rows.filter((r) => r.whole).map((r) => r.n);
  const shot = async (page, info, name) => { await page.waitForTimeout(120); await page.screenshot({ path: info.outputPath(`${name}-${where}.png`) }); expect(await page.evaluate(() => [...window.clipped(), ...window.hiddenParts()]), `cut or hidden in ${name}`).toEqual([]); };
  const open = async (page, set = V21, bar = 40, face = 0) => { const H = hands(page, where); await H.open(set, bar, face); await page.evaluate(() => { kwApp.sim.x = -30; }); await page.waitForTimeout(150); return H; };
  const wheel = async (page, H, to) => { await page.evaluate((t) => { document.querySelector('.view.on .lpts').scrollTop = t; }, to); await page.waitForTimeout(60); };
  const cancel = (page) => page.locator('.view.on [data-axis="z"] .kgo');
  const more = async (page, H) => { await (where === 'dro' ? page.locator('.dcol').getByRole('button', { name: 'MORE' }) : H.btn('MORE')).click(); };

  test('the order of the drawing: the chuck side on top, what misses a number last; names and saved order stay; rows of 52 px that never grow; the place for actions is always 152 px', async ({ app: page }, info) => {
    const H = await open(page, O21, 25.516, 1.478); let s = await list(page); expect(s.rows.map((r) => r.n)).toEqual(['P1', 'P2', 'P4', 'P5', 'P3', 'P6', 'P7', 'P8', 'P9', 'P10', 'P11', 'P12', 'P13', 'P14', 'P15', 'P16', 'P17', 'P18', 'P19', 'P20', 'P21']); expect(await H.pts()).toEqual(O21); expect(new Set(s.rows.map((r) => r.h))).toEqual(new Set([52])); expect(s.area).toBe(where === 'dro' ? 0 : 152);
    await tapRow(H, 'P2'); s = await list(page); expect(new Set(s.rows.map((r) => r.h))).toEqual(new Set([52])); expect(s.area).toBe(152);
    await page.evaluate(() => { kwApp.points.choose(null); kwApp.points.change([{ name: 'P1', d: 12, z: 5 }, { name: 'P2', d: 14, z: null }, { name: 'P3', d: 20, z: 30 }, { name: 'P4', d: null, z: 12 }], '', 40, 0); }); s = await list(page); expect(s.rows.map((r) => r.n)).toEqual(['P3', 'P1', 'P2', 'P4']);
    await expect(row(H, 'P2').getByRole('button', { name: 'add Z' })).toBeVisible(); await expect(row(H, 'P4').getByRole('button', { name: 'add Ø' })).toBeVisible(); await tapRow(H, 'P2'); expect((await list(page)).area).toBe(152); await shot(page, info, 'loose');
    await H.num('z').click(); await H.type(18); expect((await list(page)).rows.map((r) => r.n)).toEqual(['P3', 'P2', 'P1', 'P4']);
  });

  test('a second tap lets the point go, on the dot and on the row; both readouts are plain again', async ({ app: page }) => {
    const H = await open(page, S7);
    await H.tap(35, 18); expect(await sel(page)).toEqual(['P4']); await expect(top(page, 'z')).toContainText('to go to P4'); await H.apart(); await H.tap(35, 18); expect(await sel(page)).toEqual([]); await expect(top(page, 'z')).toHaveText('');
    await tapRow(H, 'P2'); expect(await sel(page)).toEqual(['P2']); await tapRow(H, 'P2'); expect(await sel(page)).toEqual([]);
    // chosen in one place, let go in the other
    await H.tap(35, 18); await tapRow(H, 'P4'); expect(await sel(page)).toEqual([]); await H.apart();
    // a point that stands on a shoulder: its second tap is not the shoulder
    await H.open([[14, 0], [14, 20], [22, 20], [22, 40]], 25); await page.evaluate(() => kwApp.points.choose({ edge: { pt: 2 } })); await page.waitForTimeout(100); await H.tap(20, 22); expect(await page.evaluate(() => kwApp.points.sel)).toBeNull();
  });

  test('two chosen, one of them tapped again: only that one goes, the other one is the target', async ({ app: page }) => {
    const H = await open(page, S7);
    await H.tap(35, 18); await H.tap(55, 22); expect(await sel(page)).toEqual(['P4', 'P6']); await H.apart(); await H.tap(55, 22); expect(await sel(page)).toEqual(['P4']); await expect(top(page, 'z')).toContainText('to go to P4');
    await tapRow(H, 'P7'); expect(await sel(page)).toEqual(['P4', 'P7']); await tapRow(H, 'P4'); expect(await sel(page)).toEqual(['P7']); await expect(top(page, 'x')).toContainText('to go to P7'); await tapRow(H, 'P7'); expect(await sel(page)).toEqual([]);
  });

  test('P18 of 21 tapped on the drawing: its row and both neighbours are there, letting go scrolls nothing', async ({ app: page }, info) => {
    const H = await open(page, O21, 25.516, 1.478); await H.tap(-64.8, 15.742); expect(await sel(page)).toEqual(['P18']); let s = await list(page); expect(whole(s)).toEqual(expect.arrayContaining(['P17', 'P18', 'P19'])); expect(s.rows.find((r) => r.n === 'P18').cls).toContain('sel'); await expect(H.panel('faults')).toBeVisible(); await shot(page, info, 'P18');
    const y0 = y(s, 'P18'); await tapRow(H, 'P18'); expect(await sel(page)).toEqual([]); s = await list(page); expect(y(s, 'P18')).toBeCloseTo(y0, 0);
    await H.apart(); await H.tap(-64.8, 15.742); await cancel(page).click(); expect(await sel(page)).toEqual([]); expect(y(await list(page), 'P18')).toBeCloseTo(y0, 0);
    // the last rows: the list gets taller when P21 is let go, the rows stay
    await H.tap(-81.734, 12.41); const a = await list(page); expect(whole(a)).toEqual(expect.arrayContaining(['P20', 'P21'])); await tapRow(H, 'P21'); expect(y(await list(page), 'P21')).toBeCloseTo(y(a, 'P21'), 0);
    // ✕ of a section: the list is where it was
    await page.evaluate(() => kwApp.points.light(3)); await expect(H.panel('section')).toBeVisible(); await H.side.locator('.secx').click(); expect(y(await list(page), 'P21')).toBeCloseTo(y(a, 'P21'), 0);
  });

  test('the row under the finger stays; only a row that is cut off is moved, by the part that was missing', async ({ app: page }) => {
    const H = await open(page); await wheel(page, H, 208); const s = await list(page); expect(s.top).toBe(208);
    await tapRow(H, 'P16'); expect(y(await list(page), 'P16')).toBeCloseTo(y(s, 'P16'), 0); await tapRow(H, 'P15'); expect(y(await list(page), 'P15')).toBeCloseTo(y(s, 'P15'), 0); await cancel(page).click(); expect((await list(page)).top).toBe(208);
    // 20 px of the row are above the list
    await wheel(page, H, 228); await H.side.locator('.lpts').click({ position: { x: 60, y: 14 } }); expect(await sel(page)).toEqual(['P17']); const t = await list(page); expect(t.top).toBe(208); expect(y(t, 'P17')).toBeCloseTo(0, 0);
  });

  test('a new point comes into view and is lit, not chosen; the next one can be added at once', async ({ app: page }, info) => {
    const H = await open(page), add = where === 'dro' ? page.locator('.dcol .dadd') : page.getByRole('button', { name: /ADD POINT HERE/ });
    for (const [z, n, near] of [[11.5, 'P22', ['P3', 'P2']], [86.5, 'P23', ['P18', 'P17']]]) {
      await page.evaluate((q) => { kwApp.sim.x = -10; kwApp.sim.z = q; }, z); await expect.poll(() => page.evaluate(() => kwApp.els.st.z.pos)).toBe(z); await add.click(); const s = await list(page); expect(whole(s)).toEqual(expect.arrayContaining([near[0], n, near[1]])); expect(s.rows.find((r) => r.n === n).cls).toContain('fresh'); expect(await sel(page)).toEqual([]);
    }
    await shot(page, info, 'new'); await page.waitForTimeout(1700); expect((await list(page)).rows.filter((r) => r.cls.includes('fresh'))).toEqual([]);
    // UNDO of a deleted point shows it again
    await page.evaluate(() => kwApp.points.remove(0)); await wheel(page, H, 0); await H.btn('UNDO').click(); expect(whole(await list(page))).toContain('P1');
  });

  test('P18, then P12: 25.5 on the drawing, "from P18" over the actions, P12 is the target; the strip opens the section; a third point is measured from P12', async ({ app: page }, info) => {
    const H = await open(page, O21, 25.516, 1.478); await H.tap(-64.8, 15.742); await H.tap(-39.3, 15.64); expect(await sel(page)).toEqual(['P18', 'P12']);
    await expect(H.panel('pair')).toContainText('from P18: ΔZ 25.500, ΔØ −0.102'); await expect(top(page, 'z')).toContainText('to go to P12'); const s = await list(page); expect(whole(s)).toEqual(expect.arrayContaining(['P11', 'P12', 'P13'])); expect(s.rows.find((r) => r.n === 'P12').cls).toContain('sel'); expect(s.rows.find((r) => r.n === 'P18').cls).toContain('from'); await expect(H.num('z')).toContainText('−39.300'); await expect(H.num('z')).toContainText('P12');
    expect(await page.evaluate((w) => { const V = w === 'dro' ? kwApp.views.dro.view : kwApp.lathe.view; V.draw(); return [V.s.lit.z1 - V.s.lit.z0, V.tags.some((t) => t.id === 'sec-len'), V.s.marks.filter((m) => m.on).map((m) => m.label)]; }, where)).toEqual([expect.closeTo(25.5, 6), true, ['P12', 'P18']]); await shot(page, info, 'pair');
    await H.panel('pair').click(); await expect(H.panel('section')).toContainText('P18 to P12'); await expect(H.num('len')).toContainText('25.500'); await expect(H.num('dd')).toContainText('−0.102'); for (const k of ['turn', 'taper', 'thread', 'groove', 'cutoff']) await expect(H.cut(k)).toBeVisible(); await expect(H.side.getByRole('button', { name: 'ADD BETWEEN' })).toBeVisible(); await shot(page, info, 'pair-open');
    await H.side.locator('.secx').click(); await expect(H.panel('pair')).toBeVisible(); expect(await sel(page)).toEqual(['P18', 'P12']);      // closed again: both are still chosen
    await H.tap(-3.56, 30); expect(await sel(page)).toEqual(['P12', 'P6']); await expect(H.panel('pair')).toContainText('from P12: ΔZ 35.740, ΔØ 14.360'); await expect(top(page, 'z')).toContainText('to go to P6');
    await expect(cancel(page)).toHaveText('CANCEL'); await cancel(page).click(); expect(await sel(page)).toEqual([]); await expect(top(page, 'z')).toHaveText(''); await expect(cancel(page)).toHaveText('GO TO');
  });

  test('the readout follows a tap at once, not with the next message of the ELS: list, strip, actions and readout never disagree', async ({ app: page }) => {
    await open(page, S7); const says = (sel) => page.evaluate((q) => { kwApp.points.choose(q); const v = document.querySelector('.view.on'), t = (s) => (v.querySelector(s) || { textContent: '' }).textContent; return [t('[data-axis="z"] .rdt').match(/P\d+|$/)[0], t('[data-axis="x"] .rdt').match(/P\d+|$/)[0], t('.lpt.sel i'), (t('.lpact .secsizes').match(/P\d+/) || [''])[0], t('[data-axis="z"] .kgo')]; }, sel);
    expect(await says({ edge: { pt: 1 } })).toEqual(['P2', 'P2', 'P2', 'P2', 'CANCEL']); expect(await says({ edges: [{ pt: 1 }, { pt: 4 }] })).toEqual(['P5', 'P5', 'P5', 'P5', 'CANCEL']); expect(await says(null)).toEqual(['', '', '', '', 'GO TO']);
  });

  test('measured towards the face the signs are those of the way: the strip and the section say the same, typed it is right', async ({ app: page }) => {
    const H = await open(page, [[14, 0], [18, 12], [18, 24], [25, 40]], 30); await tapRow(H, 'P3'); await tapRow(H, 'P1'); await expect(H.panel('pair')).toContainText('from P3: ΔZ −24.000, ΔØ −4.000'); await H.panel('pair').click(); await expect(H.panel('section')).toContainText('P3 to P1'); await expect(H.num('len')).toContainText('−24.000'); await expect(H.num('dd')).toContainText('−4.000');
    await H.num('dd').click(); await expect(page.locator('#layer .np')).toContainText('has P1 than P3'); await page.locator('#layer .np-sign').click(); await H.type(6); const p = await H.pts(); expect(p[0][0] - p[2][0]).toBeCloseTo(-6, 6); await expect(H.num('dd')).toContainText('−6.000');
  });

  test('a refresh does not move the list and does not build it anew', async ({ app: page }) => {
    const H = await open(page); await wheel(page, H, 317); await page.evaluate(() => { const L = document.querySelector('.view.on .lpts'); L.mark = 1; L.children[7].mark = 7; window.moves = 0; L.addEventListener('scroll', () => window.moves++); });
    await page.evaluate((w) => { for (let i = 0; i < 5; i++) { if (w === 'dro') kwApp.views.dro.active(); else kwApp.lathe.repaint(); kwApp.points.tell(); } }, where); await page.evaluate(() => { kwApp.sim.x = -22; kwApp.sim.z = 7; kwApp.points.setLine(null, { z: 12 }); }); await page.waitForTimeout(300); await page.evaluate(() => kwApp.points.put(3, { d: 13.5 }));      // another number in another row
    expect(await page.evaluate(() => { const L = document.querySelector('.view.on .lpts'); return [L.scrollTop, L.mark, L.children[7].mark, window.moves]; })).toEqual([317, 1, 7, 0]);
    // to the other screen and back
    await page.evaluate((w) => kwApp.go(w === 'dro' ? 'lathe' : 'dro'), where); await page.waitForTimeout(150); await page.evaluate((w) => kwApp.go(w === 'dro' ? 'dro' : 'lathe'), where); await page.waitForTimeout(150); expect((await list(page)).top).toBe(317);
  });

  test('the lock of a cylinder with a typed Ø opens with one tap, and of a point too', async ({ app: page }) => {
    const H = await open(page, [[25, 34], [19.2, 28], [15.382, 18], [14.6, 0]], 30); await H.tap(9, 7); await H.num('d1').click(); await H.type(14.6); await expect(H.lock('d0')).toHaveAttribute('aria-label', /^Unlock/); await H.lock('d0').click(); await expect(H.lock('d0')).toHaveAttribute('aria-label', /^Lock/); expect(await page.evaluate(() => kwApp.points.pts.some((p) => p.ld))).toBe(false);
    await H.side.locator('.secx').click(); await tapRow(H, 'P2'); await H.num('d').click(); await H.type(20); await expect(H.lock('d')).toHaveAttribute('aria-label', /^Unlock/); await H.lock('d').click(); await expect(H.lock('d')).toHaveAttribute('aria-label', /^Lock/);
  });

  test('DELETE P18 in MORE, a row pulled aside, UNDO: nothing else gets chosen, what was chosen stays', async ({ app: page }, info) => {
    const H = await open(page); await more(page, H); await expect(page.locator('#layer').getByRole('button', { name: /^DELETE/ })).toBeDisabled(); await page.keyboard.press('Escape'); await page.locator('#layer .x').click().catch(() => null);
    await tapRow(H, 'P18'); await more(page, H); await shot(page, info, 'more'); await page.locator('#layer').getByRole('button', { name: 'DELETE P18' }).click(); expect((await H.pts()).length).toBe(20); expect(await sel(page)).toEqual([]); await expect(H.says).toContainText('P18 is deleted'); await page.locator('#line').getByRole('button', { name: 'UNDO' }).click(); expect(await H.pts()).toEqual(V21);
    await page.evaluate(() => kwApp.points.choose({ edge: { pt: 9 } })); await H.drag(row(H, 'P11'), 200); expect((await H.pts()).length).toBe(20); expect(await sel(page)).toEqual(['P10']); await H.drag(row(H, 'P9'), 200); expect(await sel(page)).toEqual(['P10']); await expect(top(page, 'z')).toContainText('to go to P10');
  });

  test('one CHAMFER: how big, then in the shape or cut now', async ({ app: page }, info) => {
    const H = await open(page, [[14, 0], [14, 20], [22, 20], [22, 40]], 25); await expect(H.side.getByText(/sharp/)).toHaveCount(0); await tapRow(H, 'P1'); await expect(H.cut('chamfer')).toHaveCount(1); await H.cut('chamfer').click(); await page.locator('#layer .chip', { hasText: '0.5' }).click(); await expect(page.locator('#layer [data-way]')).toHaveCount(2); await shot(page, info, 'chamfer');
    await page.locator('#layer [data-way="keep"]').click(); expect(await page.evaluate(() => kwApp.points.pts[0].c)).toBe(0.5); expect(await page.evaluate(() => kwApp.points.shape.nodes[0].c)).toBe(0.5); await expect(H.cut('chamfer')).toContainText('0.5 × 45°'); await H.cut('chamfer').click(); await page.locator('#layer .chip', { hasText: 'none' }).click(); expect(await page.evaluate(() => kwApp.points.pts[0].c)).toBe(0);
    await H.cut('chamfer').click(); await page.locator('#layer .chip', { hasText: '1' }).first().click(); await page.locator('#layer [data-way="now"]').click(); await expect(page.locator('.ltabs .on')).toHaveText('Chamfer'); await expect.poll(() => page.evaluate(() => { const C = kwApp.lathe.panels.chamfer.value; return [C.d, C.z, C.c]; })).toEqual([14, 0, 1]); expect(await page.evaluate(() => kwApp.points.pts[0].c)).toBe(0);
  });

  test('ADD BETWEEN: only a Z between the two, the Ø of the line on offer; the new point is lit and in its place', async ({ app: page }) => {
    const H = await open(page, [[14, 0], [18, 12], [22, 32]], 30); await tapRow(H, 'P2'); await tapRow(H, 'P3'); await H.panel('pair').click(); await H.side.getByRole('button', { name: 'ADD BETWEEN' }).click(); await page.locator('#layer .np-key[data-k="5"]').click(); await expect(page.locator('#layer .np-warn')).toContainText('Between Z 12.000 and 32.000'); await page.locator('#layer .chip', { hasText: 'middle 22.000' }).click(); await page.locator('#layer .chip', { hasText: 'on the line Ø20.000' }).click();
    expect(await H.pts()).toEqual([[14, 0], [18, 12], [22, 32], [20, 22]]); const s = await list(page); expect(s.rows.map((r) => r.n)).toEqual(['P3', 'P4', 'P2', 'P1']); expect(s.rows[1].cls).toContain('fresh'); expect(await sel(page)).toEqual([]);
  });

  test('while the machine runs: choosing and reading, no change', async ({ app: page }, info) => {
    test.skip(where !== 'dro', 'the Lathe shows the running cut there, not the points');
    const H = await open(page, O21.slice(5).map(([d, z]) => [d, z + 90]), 32); await page.evaluate(() => { const S = kwApp.sim; S.setSpindleSwitch(0); S.x = -13; S.z = -2; return kwApp.els.setup({ mode: 4, aux: true, zr: -2, zl: 30, xo: -12.5, xi: -11 }).then(() => { S.setSpindleSwitch(1); S.setPot(0.5); S.perm = true; S.handRun = true; S.spDir = 1; }); }); await expect.poll(() => page.evaluate(() => { const S = kwApp.sim; if (!S.on) S.start(); return S.on && kwApp.els.st.on; })).toBeTruthy(); await page.evaluate(() => kwApp.go('dro')); await page.waitForTimeout(150);
    const was = await H.pts(); await tapRow(H, 'P2'); expect(await sel(page)).toEqual(['P2']); await expect(H.num('d')).toContainText('P2 Ø'); await tapRow(H, 'P3'); await expect(H.panel('pair')).toBeEnabled(); expect(await sel(page)).toEqual(['P2', 'P3']); for (const b of [H.num('d'), H.lock('z'), H.btn('GO THERE'), H.btn('UNDO'), H.btn('TYPE'), H.btn('LINE'), H.cut('groove'), page.locator('.dadd')]) await expect(b).toBeDisabled(); await H.drag(row(H, 'P3'), 200); expect(await H.pts()).toEqual(was); await shot(page, info, 'running');
    await page.evaluate(() => { kwApp.sim.stop(); kwApp.sim.setSpindleSwitch(0); }); await expect(H.btn('TYPE')).toBeEnabled(); await expect(page.locator('.dadd')).toBeEnabled();
  });
});

test('DRO: no BACK, NEXT or END; the list takes the whole height until something is chosen; hidden, a tap on a point opens it; CANCEL ends AUTO', async ({ app: page }) => {
  const H = hands(page, 'dro'); await H.open(S7, 40, 0); await page.evaluate(() => { kwApp.sim.x = -30; }); await expect(page.locator('.dro').getByRole('button', { name: /^(BACK|NEXT|END)$/ })).toHaveCount(0); await expect(page.locator('.dlist .lpact')).toHaveCount(0); const full = await page.locator('.dlist .lpts').boundingBox(); expect(full.y + full.height).toBeCloseTo(712, 0); await expect(H.btn('TYPE')).toBeVisible();
  await page.locator('.dcol').getByRole('button', { name: 'POINTS' }).click(); await expect(page.locator('.dlist')).toBeHidden(); await page.waitForTimeout(150); await H.tap(35, 18); await expect(page.locator('.dlist .lpt.sel i')).toHaveText('P4'); const r = await page.locator('.dlist .lpt.sel').boundingBox(), l = await page.locator('.dlist .lpts').boundingBox(); expect(r.y).toBeGreaterThanOrEqual(l.y - 1); expect(r.y + r.height).toBeLessThanOrEqual(l.y + l.height + 1);
  await page.locator('.dro .dauto').click(); await expect(page.locator('.dro .dauto')).toHaveClass(/on/); await page.locator('.dro [data-axis="z"] .kgo').click(); await expect(page.locator('.dro .dauto')).not.toHaveClass(/on/); await page.waitForTimeout(300); expect(await sel(page)).toEqual([]);
});
