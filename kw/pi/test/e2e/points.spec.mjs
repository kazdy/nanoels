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

  // ---------------------------------------------------------------- W4: repairs with one tap. The same steps on the Lathe and on the DRO
  const DIP = [[30, 0], [30, 10], [20, 10], [20, 20], [36, 30], [36, 40]];      // one dip at P2, it comes back on a slope at Z 26.25
  const state = (page) => page.evaluate(() => { const P = kwApp.points, M = P.part; return { pts: JSON.stringify(P.pts), n: P.pts.length, hist: 0, bar: P.bar, face: P.face, r: [-70, -10, 5, 15].map((z) => M.rAt(z)), kinds: P.faults().map((f) => f.kind), texts: P.faults().map((f) => f.text), past: +P.hist.size.split('/')[0] }; });
  const cutSome = (page, z0 = 4, z1 = 15, r = 3) => page.evaluate(([a, b, q]) => { const M = kwApp.points.part; M.cutCells(a, b, q); M.touched = true; M.applied++; }, [z0, z1, r]);
  const place = async (H, n) => { await H.panel('faults').click(); for (let i = 0; i < n; i++) await H.panel('fixnext').click(); await expect(H.panel('fixof')).toContainText(`${n + 1} of`); };
  const bads = (page) => page.evaluate(() => [...document.querySelectorAll('.view.on .lpt.bad i')].map((e) => e.textContent));

  test('O21: the strip is a button; a tap opens the first place; ‹ 2 of 5 › walks through all five; rows, drawing and the sentence tell the same; ✕, a point or a row leaves it', async ({ app: page }, info) => {
    const H = await open(page, O21, 25.516, 1.478); const F = await page.evaluate(() => kwApp.points.faults().map((f) => ({ k: f.kind, text: f.text, pts: f.points.map((i) => kwApp.points.pts[i].name).sort(), z0: f.z0, z1: f.z1 })));
    await expect(H.panel('faults')).toHaveText(/! 5 places to repair/); await expect(H.panel('fix')).toHaveCount(0); expect(await bads(page)).toEqual([]); expect((await list(page)).area).toBe(where === 'dro' ? 0 : 152);
    const V = (f) => page.evaluate(([w, f]) => { const v = w === 'dro' ? kwApp.views.dro.view : kwApp.lathe.view; v.draw(); return new Function('v', f)(v); }, [where, f]);
    expect(await V('return v.s.bad.map((b) => b.open)')).toEqual([false, false, false, false, false]);                  // every fault is on the drawing, calm
    await H.panel('faults').click(); const areaH = async () => (await list(page)).area; expect(await areaH()).toBe(152);
    for (let n = 0; n < 5; n++) {
      await expect(H.panel('fixof')).toHaveText(`${n + 1} of 5`); await expect(H.panel('faulttext')).toHaveText(F[n].text); await expect(H.panel('fix')).toHaveAttribute('data-kind', F[n].k);
      expect((await bads(page)).sort()).toEqual(F[n].pts.sort((a, b) => a.localeCompare(b)).sort()); expect(await areaH()).toBe(152);
      expect(await V('return v.s.bad.map((b) => b.open)')).toEqual([0, 1, 2, 3, 4].map((i) => i === n)); expect(await V('return v.s.marks.filter((m) => m.bad).length')).toBe(F[n].pts.length);
      const z = await V(`const b = v.s.bad[${n}]; return [Math.min(...b.segs.flat().map((q) => q.z)), Math.max(...b.segs.flat().map((q) => q.z))]`); expect(z[0]).toBeCloseTo(F[n].z0, 2); expect(z[1]).toBeCloseTo(F[n].z1, 2);
      const s = await list(page); const r = s.rows.filter((q) => q.cls.includes('bad')); expect(r.some((q) => q.whole), `a red row of place ${n + 1} is in view`).toBe(true);
      if (n) await expect(H.panel('fixback')).toBeEnabled(); else await expect(H.panel('fixback')).toBeDisabled(); if (n < 4) await expect(H.panel('fixnext')).toBeEnabled(); else await expect(H.panel('fixnext')).toBeDisabled();
      if (n === 1) await shot(page, info, 'fault-open'); if (n < 4) await H.panel('fixnext').click();
    }
    await H.panel('fixclose').click(); await expect(H.panel('fix')).toHaveCount(0); expect(await bads(page)).toEqual([]); expect(await V('return v.s.bad.map((b) => b.open)')).toEqual([false, false, false, false, false]); expect(await V('return v.s.marks.filter((m) => m.bad).length')).toBe(0);
    await H.panel('faults').click(); await H.tap(11.607, 6.5); await expect(H.panel('fix')).toHaveCount(0); expect(await sel(page)).toEqual(['P2']);       // a tap on a point
    await H.panel('faults').click(); await expect(H.panel('fix')).toHaveCount(1); expect(await sel(page)).toEqual([]); await tapRow(H, 'P3'); await expect(H.panel('fix')).toHaveCount(0); expect(await bads(page)).toEqual([]);      // a row
    await tapRow(H, 'P4'); await expect(H.panel('pair')).toBeVisible(); await H.side.locator('button.nbad').click(); await expect(H.panel('fixof')).toHaveText('1 of 5'); expect(await sel(page)).toEqual([]);      // with two points chosen the same
  });

  const FIXES = [[0, 'delete'], [0, 'fresh'], [1, 'leave'], [1, 'delete'], [2, 'cap'], [2, 'delete'], [3, 'leave'], [3, 'delete'], [4, 'leave']];
  for (const [n, id] of FIXES) test(`O21, place ${n + 1}: ${id} is ONE step, the next place shows, UNDO takes it back`, async ({ app: page }) => {
    const H = await open(page, O21, 25.516, 1.478); await cutSome(page); const was = await state(page); expect(was.r[2]).toBe(3); expect(was.kinds).toEqual(['ahead', 'dip', 'big', 'dip', 'dip']);
    await place(H, n); await H.panel('fix').locator(`[data-fix="${id}"]`).click(); await page.waitForTimeout(60); const now = await state(page); expect(now.past, 'one step of UNDO').toBe(was.past + 1); if (id === 'fresh') expect(now.kinds[0]).toBe('zero'); else expect(now.kinds.length).toBeLessThan(5);
    if (id === 'fresh') { expect(now.pts).toBe(was.pts); expect(now.r[2]).toBeGreaterThan(12); expect(now.kinds).toEqual(['zero', 'dip', 'big', 'dip', 'dip']); expect(now.face).toBe(-81.734); } if (id === 'leave') expect(await page.evaluate(() => kwApp.points.pts.filter((p) => p.leave).length)).toBe(1);
    if (id === 'cap') expect(await page.evaluate(() => kwApp.points.pts.slice(4, 10).map((p) => p.d))).toEqual([25.516, 25.516, 25.516, 25.516, 25.516, 25.516]); if (id === 'delete') expect(now.n).toBeLessThan(21);
    if (now.kinds.length) await expect(H.panel('fixof')).toHaveText(`${Math.min(n, now.kinds.length - 1) + 1} of ${now.kinds.length}`); else await expect(H.panel('fix')).toHaveCount(0);      // the next one, or closed
    await H.btn('UNDO').click(); await page.waitForTimeout(60); const back = await state(page); expect({ ...back, past: 0 }).toEqual({ ...was, past: 0 }); expect(back.past).toBe(was.past); expect(back.r[2]).toBe(3);      // the metal that was cut is back too
  });

  test('O21: BAR Ø and ZEROS & LIMITS lead to their sheets and change nothing; a locked point is never overridden by MAKE THEM', async ({ app: page }) => {
    const H = await open(page, O21, 25.516, 1.478); const was = await state(page); await place(H, 2); await H.panel('fix').locator('[data-fix="bar"]').click(); await expect(page.locator('[data-k="barsheet"]')).toBeVisible(); await page.keyboard.press('Escape'); await page.locator('#layer .x').click().catch(() => null);
    expect(await state(page)).toEqual(was); await page.evaluate(() => { const P = kwApp.points; P.change(P.pts.map((p, i) => (i === 6 ? { ...p, ld: true } : p))); }); const locked = await state(page);
    await H.panel('fix').locator('[data-fix="cap"]').click(); await page.waitForTimeout(80); expect(await state(page), 'nothing changed silently').toEqual(locked); await expect(H.says).toContainText('locked'); await page.locator('#line').getByRole('button', { name: /UNLOCK/ }).first().click(); await page.waitForTimeout(80);
    expect(await page.evaluate(() => kwApp.points.pts[6].d)).toBe(25.516);
  });

  test('a chuck limit that is passed: the place says it and ZEROS & LIMITS opens the limits', async ({ app: page }) => {
    const H = await open(page, [[20, 5], [20, 40]], 25, 0); await page.evaluate(() => kwApp.els.limit('chuck', { pos: 35 })); await expect(H.panel('faults')).toHaveText(/! 1 place to repair/); await H.panel('faults').click(); await expect(H.panel('faulttext')).toHaveText('It ends 5 mm behind the chuck limit.');
    await H.panel('fix').locator('[data-fix="limits"]').click(); await expect.poll(() => page.evaluate(() => !!kwApp.lathe.zerosOpen || kwApp.current === 'lathe' && !!document.querySelector('.zeros, [data-k="zeros"], .lzeros'))).toBe(true);
  });

  test('LEAVE: a dip with the mark is no fault, the strip is quiet and says so; GROOVE opens there when the metal is cut; TAKE BACK and UNDO', async ({ app: page }, info) => {
    const H = await open(page, DIP, 40, 0); await expect(H.panel('faults')).toHaveText(/! 1 place to repair/); await H.panel('faults').click(); await expect(H.panel('faulttext')).toHaveText('Between P2 and P5 the Ø is smaller. A turning tool cannot get in.'); await expect(H.panel('fixof')).toHaveText('1 of 1'); await expect(H.panel('fixback')).toBeDisabled(); await expect(H.panel('fixnext')).toBeDisabled();
    await expect(H.panel('fix').locator('[data-fix]')).toHaveText(['LEAVE IT FOR GROOVE', 'DELETE P3 and P4']); await expect(page.getByText('OPEN IN PART')).toHaveCount(0);
    const was = await state(page); await H.panel('fix').locator('[data-fix="leave"]').click(); await expect(H.panel('fix')).toHaveCount(0); await expect(H.panel('faults')).toHaveCount(0); expect((await state(page)).past).toBe(was.past + 1); expect(await page.evaluate(() => kwApp.points.pts[1].leave)).toBe(true);
    const q = H.panel('left'); await expect(q).toBeVisible(); await expect(q.locator('.leftgo')).toHaveText('Cut first, then GROOVE: P2 to P5›'); await shot(page, info, 'left-thick');
    if (where === 'points') await expect(page.locator('.lathe .side .cutit')).toHaveClass(/\bgo\b/); await q.locator('.leftgo').click(); await expect(H.says).toContainText('Cut the shape first'); if (where === 'dro') await expect(page.locator('.dro')).toBeVisible(); else expect(await page.evaluate(() => kwApp.lathe.tab)).toBe('points');
    await cutSome(page, 5, 28, 15); await expect(q.locator('.leftgo')).toHaveText('Left for GROOVE: P2 to P5›'); await shot(page, info, 'left');
    await q.locator('.leftgo').click(); await expect(page.locator('.ltabs .on')).toHaveText('Groove'); await expect.poll(() => page.evaluate(() => [kwApp.els.st.mode, kwApp.els.st.x.stopA, kwApp.lathe.grooveAt && kwApp.lathe.grooveAt.z, kwApp.lathe.grooveAt && kwApp.lathe.grooveAt.name])).toEqual([6, -10, 10, 'P2 to P5']);
    await page.evaluate(async () => { kwApp.go(kwApp.current === 'lathe' ? 'lathe' : 'dro'); await kwApp.lathe.openTab('points'); }); if (where === 'dro') await page.evaluate(() => kwApp.go('dro')); await page.waitForTimeout(150);
    await H.panel('takeback').click(); await expect(H.panel('left')).toHaveCount(0); await expect(H.panel('faults')).toHaveText(/! 1 place/); expect(await page.evaluate(() => kwApp.points.pts[1].leave)).toBeUndefined();
    await H.btn('UNDO').click(); await expect(H.panel('left')).toBeVisible(); expect(await page.evaluate(() => kwApp.points.pts[1].leave)).toBe(true); await H.btn('UNDO').click(); await expect(H.panel('faults')).toBeVisible(); expect(await page.evaluate(() => kwApp.points.pts[1].leave)).toBeUndefined();      // UNDO of LEAVE takes the mark
  });

  test('LEAVE: the mark is saved with the points, survives a reload; a lip that begins no dip any more loses it, and a dip that comes later is asked again', async ({ app: page }) => {
    const H = await open(page, DIP, 40, 0); await place(H, 0); await H.panel('fix').locator('[data-fix="leave"]').click(); await expect(H.panel('left')).toBeVisible();
    await page.reload(); await page.waitForFunction(() => !!(window.kwApp && kwApp.sim && kwApp.lathe && kwApp.lathe.st && kwApp.points.pts.length)); expect(await page.evaluate(() => [kwApp.points.pts[1].leave, kwApp.points.faults().length, kwApp.points.left().length])).toEqual([true, 0, 1]);
    const prog = await page.evaluate(async () => { const m = await import('./editor/shape.js'); return m.programOf(kwApp.points.pts, 40).ops[0].points.map((p) => [p.d, p.z]); }); expect(prog).toEqual([[30, 0], [30, 10], [30, 26.25], [36, 30], [36, 40], [40, 40]]);
    await page.evaluate(() => { const P = kwApp.points; P.change(P.pts.map((p, i) => (i === 2 || i === 3 ? { ...p, d: 30 } : p))); }); expect(await page.evaluate(() => [kwApp.points.pts[1].leave, kwApp.points.faults().length, kwApp.points.left().length])).toEqual([undefined, 0, 0]);
    await page.evaluate(() => { const P = kwApp.points; P.change(P.pts.map((p, i) => (i === 2 || i === 3 ? { ...p, d: 20 } : p))); }); expect(await page.evaluate(() => [kwApp.points.pts[1].leave, kwApp.points.faults().map((f) => f.kind), kwApp.points.left().length])).toEqual([undefined, ['dip'], 0]);
  });

  test('O21 repaired one by one: after the fifth the area closes, CUT is green; the three dips are left and the strip lists them; the program stays over each dip', async ({ app: page }, info) => {
    const H = await open(page, O21, 25.516, 1.478); await cutSome(page); await H.panel('faults').click(); await H.panel('fix').locator('[data-fix="fresh"]').click(); await expect(H.panel('faulttext')).toHaveText('The shape starts at Z −81.734. Touch its front with the tool and press Z = 0, the points go with it.');
    // the generator takes no negative Z: not green before the new zero. The front is touched, the points go with it
    if (where === 'points') await expect(page.locator('.lathe .side .cutit.go')).toHaveCount(0); await page.evaluate(() => { kwApp.sim.z = -81.734; }); await expect.poll(() => page.evaluate(() => kwApp.els.st.z.pos)).toBe(-81.734); await page.evaluate(() => kwApp.touchOff('z', 0, { scope: 'all' })); await expect.poll(() => page.evaluate(() => kwApp.points.faults().map((f) => f.kind))).toEqual(['dip', 'big', 'dip', 'dip']); await expect(H.panel('fixof')).toHaveText('1 of 4');
    for (const [id, left] of [['leave', 3], ['cap', 2], ['leave', 1]]) { await H.panel('fix').locator(`[data-fix="${id}"]`).click(); await expect(H.panel('fixof')).toHaveText(`1 of ${left}`); }
    await H.panel('fix').locator('[data-fix="leave"]').click(); await expect(H.panel('fix')).toHaveCount(0); await expect(H.panel('faults')).toHaveCount(0); expect(await page.evaluate(() => kwApp.points.faults())).toEqual([]);
    await expect(H.panel('left').locator('.leftgo')).toContainText('P17 to P11'); await expect(H.panel('leftnext')).toHaveText('1/3'); await H.panel('leftnext').click(); await expect(H.panel('leftnext')).toHaveText('2/3'); await expect(H.panel('left').locator('.leftgo')).toContainText('P'); await shot(page, info, 'repaired');
    if (where === 'points') { const cut = page.locator('.lathe .side .cutit'); await expect(cut).toHaveClass(/\bgo\b/); }
    expect(await page.evaluate(async () => { const m = await import('./editor/shape.js'), g = await import('./gen.js'), P = kwApp.points; return g.generate(m.programOf(P.pts, P.bar), kwApp.ctx()).errors; }), 'green = the program can be made').toEqual([]);
    const low = await page.evaluate(async () => { const m = await import('./editor/shape.js'), P = kwApp.points, L = m.leftOf(P.shape, P.pts), pts = m.programOf(P.pts, 25.516).ops[0].points; return L.map((q) => ({ D: q.d, min: Math.min(...pts.filter((p) => p.z > q.z0 + 1e-6 && p.z < q.z1 - 1e-6).map((p) => p.d), 1e9), at: pts.filter((p) => p.z > q.z0 + 1e-6 && p.z < q.z1 - 1e-6).length })); });
    expect(low.length).toBe(3); for (const q of low) expect(q.min).toBeGreaterThanOrEqual(q.D - 1e-6);
  });

  test('the fault and the drawing: calm red stretches on the Points drawing, none on a cycle tab, none without a shape', async ({ app: page }) => {
    test.skip(where !== 'points', 'cycle tabs are in the Lathe');
    const H = await open(page, O21, 25.516, 1.478); expect(await page.evaluate(() => { const v = kwApp.lathe.view; v.draw(); return v.s.bad.length; })).toBe(5);
    await page.evaluate(() => kwApp.lathe.openTab('turn')); await page.waitForTimeout(150); expect(await page.evaluate(() => { const v = kwApp.lathe.view; v.draw(); return !!(v.s.bad && v.s.bad.length); })).toBe(false);
  });

  test('4 points without a fault: no strip, no area of repairs, CUT green; a bar that is too thin turns them into faults', async ({ app: page }, info) => {
    const H = await open(page, [[14, 0], [14, 20], [22, 20], [22, 40]], 25, 0); await expect(H.panel('faults')).toHaveCount(0); await expect(H.panel('left')).toHaveCount(0); await expect(H.panel('fix')).toHaveCount(0); if (where === 'points') await expect(page.locator('.lathe .side .cutit')).toHaveClass(/\bgo\b/); await shot(page, info, 'four');
    await page.evaluate(() => { const P = kwApp.points; P.change(P.pts, '', 18, 0); }); await expect(H.panel('faults')).toHaveText(/! 1 place to repair/); if (where === 'points') await expect(page.locator('.lathe .side .cutit')).not.toHaveClass(/\bgo\b/);
  });

  test('60 points with faults: the strip and the area stay where they are, nothing is cut off', async ({ app: page }, info) => {
    const set = Array.from({ length: 60 }, (_, i) => [i % 7 === 3 ? 12 : 24 + (i % 5), 2 + 3 * i]); const H = await open(page, set, 40, 0); const n = await page.evaluate(() => kwApp.points.faults().length); expect(n).toBeGreaterThan(2);
    const a = await list(page); await H.panel('faults').click(); const b = await list(page); expect(b.area).toBe(152); if (where === 'points') expect(b.h).toBeCloseTo(a.h, 0); await shot(page, info, 'sixty');
    await H.panel('fixnext').click(); await expect(H.panel('fixof')).toHaveText(`2 of ${n}`); expect((await list(page)).h).toBeCloseTo(b.h, 0);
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
