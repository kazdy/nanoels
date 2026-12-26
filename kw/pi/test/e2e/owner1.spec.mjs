// The owner's remarks of 2026-12-25 on the editor, each one on Points and on the DRO. His shape: bar Ø25, P1 Ø6.5 Z19.693, P2 Ø6.5 Z10.229, P4 Ø6.5 Z5.729, P3 Ø0 Z0.1, the slope P4 to P3 is 30°
import { test, expect } from './app.mjs';
import { hands } from './hands.mjs';

export const SHAPE = [[6.5, 19.693], [6.5, 10.229], [0, 0.1], [6.5, 5.729]];      // P1 P2 P3 P4 in his order
export const open = async (page, H, { angle = true } = {}) => {
  await H.open(SHAPE, 25, 0);
  if (angle) await page.evaluate(() => { const P = kwApp.points; P.change(P.pts.map((p) => (p.name === 'P3' ? { ...p, k: { to: 'P4', kind: 'angle', a: 30, s: 1 } } : p)), '', 25, 0, { lines: [] }); P.choose(null); });
  await page.waitForTimeout(200);
};
const shot = (page, info, name) => async () => { await page.waitForTimeout(150); await page.screenshot({ path: info.outputPath(`${name}.png`) }); expect(await page.evaluate(() => window.clipped()), `text cut off in ${name}`).toEqual([]); };
const by = (pts) => Object.fromEntries(pts.map((p, i) => [`P${i + 1}`, p]));

for (const where of ['points', 'dro']) test.describe(`owner remarks in ${where}`, () => {
  test('A: a line follows the finger up / down and sideways, free neighbours follow, a set angle is kept, a clean up / down pull keeps Z', async ({ app: page }, info) => {
    const H = hands(page, where); await open(page, H); const p0 = by(await H.pts());
    // up and down only: Ø changes, Z stays
    await H.pull(8, 6.5, 0, 2); let p = by(await H.pts()); expect(p.P2[0]).toBeCloseTo(8.5, 0); expect(p.P4[0]).toBe(p.P2[0]); expect(p.P2[1]).toBe(p0.P2[1]); expect(p.P3).toEqual(p0.P3);      // the end next to the SET 30° slides along it (Z follows), P3 stays
    await H.btn('UNDO').click(); expect(by(await H.pts())).toEqual(p0);
    // diagonal: both change at once
    await H.pull(8, 6.5, 1.5, 2, async () => { await shot(page, info, `diag-${where}`)(); }); p = by(await H.pts()); expect(p.P2[0]).toBeGreaterThan(7.5); expect(p.P4[0]).toBe(p.P2[0]); expect(Math.abs(p.P2[1] - p0.P2[1])).toBeGreaterThan(0.9); expect(p.P3).toEqual(p0.P3);
    expect(p.P1).toEqual(p0.P1);                                             // a free neighbour: only its inner end follows
    const a = Math.atan(Math.abs(p.P4[0] - p.P3[0]) / 2 / Math.abs(p.P4[1] - p.P3[1])) * 180 / Math.PI; expect(a).toBeCloseTo(30, 0);      // the set 30° stays
    await H.btn('UNDO').click(); expect(by(await H.pts())).toEqual(p0);
    // sideways only
    await H.pull(8, 6.5, 1.5, 0); p = by(await H.pts()); expect(p.P2[0]).toBe(6.5); expect(Math.abs(p.P2[1] - p0.P2[1])).toBeGreaterThan(0.9);
  });

  test('A: without any set angle the corners do not slide along the slopes: a free line goes where the finger goes', async ({ app: page }, info) => {
    const H = hands(page, where); await open(page, H, { angle: false }); const p0 = by(await H.pts());
    await H.pull(8, 6.5, 0, 2); const p = by(await H.pts()); expect(p.P2[0]).toBe(p.P4[0]); expect(p.P2[0]).toBeGreaterThan(7.9); expect(p.P2[1]).toBe(p0.P2[1]); expect(p.P4[1]).toBe(p0.P4[1]); expect(p.P3).toEqual(p0.P3); expect(p.P1).toEqual(p0.P1);
  });
});

// ---------------------------------------------------------------- B: the planned shape is on every screen that draws the part; the cutoff and the groove at a point
const planOn = (page) => page.evaluate(() => { const V = kwApp.lathe.view; V.draw(); return !!(V.s.plan && V.s.plan.outline && V.s.plan.outline.length) || !!(V.s.front && V.s.final && V.s.final.length); });
for (const where of ['points', 'dro']) test(`B: ${where}: a point, then CUTOFF: the plan stays on the Cutoff screen, the point stays, the blade is beside it on the chuck side, with either reference edge`, async ({ app: page }, info) => {
  const H = hands(page, where); await open(page, H); const p0 = await H.pts();
  await H.tap(19.693, 6.5); await H.cut('cutoff').click(); await expect(page.locator('.ltabs .on')).toHaveText('Cutoff'); await page.waitForTimeout(400);
  expect(await planOn(page), 'the planned shape is drawn on the Cutoff screen').toBe(true); await shot(page, info, `cutoff-${where}`)();
  const len = () => page.evaluate(() => kwApp.sim.len), blade = () => page.evaluate(() => kwApp.sim.blade);
  expect(await len()).toBeCloseTo(19.693, 3); expect(await H.pts()).toEqual(p0);                       // the point stays
  const span = () => page.evaluate(() => { const f = kwApp.lathe.view.s.final; return f ? [f[1].z, f[3].z] : null; });
  let sp = await span(); expect(sp[0]).toBeCloseTo(19.693, 3); expect(sp[1]).toBeCloseTo(19.693 + (await blade()), 3);                  // 19.693 to 21.693: the chuck side
  await page.evaluate(() => kwApp.els.code(384)); await page.waitForTimeout(300); expect(await len()).toBeCloseTo(19.693, 3); sp = await span(); expect(sp[0]).toBeCloseTo(19.693, 3); expect(sp[1]).toBeCloseTo(19.693 + (await blade()), 3);   // the other reference edge: the same cut
  await expect(page.locator('.lathe .side')).toContainText('not turned yet');                           // not turned yet: one line
});

for (const where of ['points', 'dro']) test(`B: ${where}: an edge and a helper line give the same cutoff; GROOVE at a point says which side it takes`, async ({ app: page }, info) => {
  const H = hands(page, where); await open(page, H); await page.evaluate(() => { const P = kwApp.points; P.setLine(null, { z: 12 }); P.choose({ edge: { ln: P.lines[0].id } }); }); await page.waitForTimeout(250);
  await H.cut('cutoff').click(); await page.waitForTimeout(400); expect(await page.evaluate(() => kwApp.sim.len)).toBeCloseTo(12, 3); expect(await planOn(page)).toBe(true);
  const H2 = hands(page, where); await open(page, H2); await H2.tap(10.229, 6.5); await H2.cut('groove').click(); await expect(page.locator('.ltabs .on')).toHaveText('Groove'); await page.waitForTimeout(400);
  expect(await planOn(page)).toBe(true); await expect(page.locator('.lathe .side')).toContainText('chuck side'); await expect(page.locator('.lathe .side')).toContainText('P2'); await expect(page.locator('.lathe').getByText(/start Ø\s*25/).first(), 'the groove starts at the real bar, not at the planned diameter').toBeVisible(); await shot(page, info, `groove-${where}`)();
});

// ---------------------------------------------------------------- C: two points, or an edge and a point, give the distance at once
const sel = (page) => page.evaluate(() => JSON.stringify(kwApp.points.sel));
for (const where of ['points', 'dro']) test(`C: ${where}: tap P1 then P3 gives the distance, from the drawing and from the list, in any order, and the face with a point`, async ({ app: page }, info) => {
  const H = hands(page, where); await open(page, H);
  const both = async (a, b, why) => { const s = JSON.parse(await sel(page) || 'null'); expect(s && s.edges, why).toBeTruthy(); expect(page.locator('.view.on').locator('.side, .dlist')).toBeTruthy(); };
  await H.tap(19.693, 6.5); await expect.poll(async () => (await sel(page)).includes('"pt"')).toBe(true);
  await H.tap(0.1, 0); await page.waitForTimeout(250);
  if ((await sel(page)).includes('edges') === false) { await shot(page, info, `C-which-${where}`)(); }
  await both(0, 0, 'first the point P1, then P3 (0.1 from the face): one tap each');
  await shot(page, info, `C-${where}`)(); await expect(H.side).toContainText('P1'); await expect(H.side).toContainText('P3'); await expect(H.side).toContainText('19.593');      // length 19.693 - 0.1
  await expect.poll(() => page.evaluate(() => { const V = (kwApp.current === 'dro' ? kwApp.views.dro.view : kwApp.lathe.view); V.draw(); return !!(V.s.lit && V.s.lit.z1 !== undefined); })).toBe(true);
  // another order: P3 first, then P1
  await page.evaluate(() => kwApp.points.choose(null)); await H.tap(0.1, 0); await page.waitForTimeout(200);
  const first = await sel(page); await H.tap(19.693, 6.5); await page.waitForTimeout(250); await both(0, 0, 'P3 first, then P1'); expect(first).toContain('edge');
  // from the list
  await page.evaluate(() => kwApp.points.choose(null)); await page.waitForTimeout(150);
  await H.side.locator('.lpt').nth(0).locator('.pgo').click(); await page.waitForTimeout(150); await H.side.locator('.lpt').nth(2).locator('.pgo').click().catch(() => null); await page.waitForTimeout(250);
  await both(0, 0, 'two rows of the list'); await shot(page, info, `C-list-${where}`)();
  // a third tap measures from the point before it: P1, P4, then P3
  await H.tap(0.1, 0); await page.waitForTimeout(200); expect(JSON.parse(await sel(page))).toEqual({ edges: [{ pt: 3 }, { pt: 2 }] }); await expect(H.panel('pair')).toContainText('from P4: ΔZ −5.629, ΔØ −6.500');
});

// ---------------------------------------------------------------- D: the chosen point is whole in the list, its numbers and buttons stand whole under the list
for (const where of ['points', 'dro']) test(`D: ${where}: the chosen row is whole in the list, the place for actions is whole under it and speaks of the same point, for every point`, async ({ app: page }, info) => {
  const H = hands(page, where); await open(page, H);
  for (const n of [0, 1, 2, 3]) {
    await page.evaluate(() => kwApp.points.choose(null)); await page.waitForTimeout(120); if (n % 2) await H.side.locator(`.lpt[data-i="${n}"] .pgo`).click(); else await H.tap(...[[19.693, 6.5], [10.229, 6.5], [0.1, 0], [5.729, 6.5]][n]); await page.waitForTimeout(350);
    const r = await page.evaluate(() => { const L = document.querySelector('.view.on .lpts'), e = L.querySelector('.lpt.sel'), b = document.querySelector('.view.on .lpact'), R = (q) => q.getBoundingClientRect(), l = R(L); return { head: [R(e).top - l.top, l.bottom - R(e).bottom], box: [R(b).top - l.bottom, 720 - R(b).bottom], name: e.querySelector('i').textContent, says: b.textContent }; });
    expect(r.head[0], `the name row of ${r.name} is not above the list`).toBeGreaterThanOrEqual(-1); expect(r.head[1], `the name row of ${r.name} is not below the list`).toBeGreaterThanOrEqual(-1); expect(r.box[0], `the box of ${r.name} is under the list`).toBeGreaterThanOrEqual(0); expect(r.box[1], `the box of ${r.name} is whole`).toBeGreaterThanOrEqual(0); expect(r.name).toBe(`P${n + 1}`); expect(r.says).toContain(`${r.name} Ø`);
    if (n === 1) await shot(page, info, `D-${where}`)();
  }
});

// ---------------------------------------------------------------- A, next to a SET angle: the far point of that neighbour stays, the pulled end slides along it, the other end follows the finger
const ang = (p) => Math.atan(Math.abs(p.P4[0] - p.P3[0]) / 2 / Math.abs(p.P4[1] - p.P3[1])) * 180 / Math.PI;
for (const where of ['points', 'dro']) for (const set of [true, false]) test(`A: ${where}: his shape, 30° ${set ? 'set' : 'free'}: P2-P4 pulled up, down, left, right and diagonally: P3 stays at Ø0 Z0.1${set ? ', the angle is 30°' : ', P4 and P2 move both ways'}`, async ({ app: page }, info) => {
  const H = hands(page, where); await open(page, H, { angle: set }); const p0 = by(await H.pts()); const moves = { up: [0, -2], down: [0, 2], left: [-2.5, 0], right: [2.5, 0], diagonal: [2, 2] }; const seen = {};
  for (const [name, [dz, dd]] of Object.entries(moves)) {
    await H.pull(8, 6.5, dz, dd, name === 'diagonal' ? async () => { await shot(page, info, `A30-${set ? 'set' : 'free'}-${where}`)(); } : null); const p = by(await H.pts()); seen[name] = p;
    expect(p.P3, `${name}: P3 stays`).toEqual(p0.P3); expect(p.P1, `${name}: P1 stays`).toEqual(p0.P1); for (const q of Object.values(p)) expect(q[1], `${name}: nothing in front of the face (Z 0)`).toBeGreaterThanOrEqual(0);
    if (set) expect(ang(p), `${name}: 30°`).toBeCloseTo(30, 0); await H.btn('UNDO').click().catch(() => null); await page.waitForTimeout(100); if (JSON.stringify(by(await H.pts())) !== JSON.stringify(p0)) await page.evaluate(() => kwApp.points.undo && kwApp.points.undo());
  }
  if (set) { expect(seen.right.P4[1], 'sideways: the pulled end stays on its slope, only the free end moves').toBeCloseTo(p0.P4[1], 3); expect(seen.right.P2[1]).not.toBeCloseTo(p0.P2[1], 1); expect(seen.up.P4[0]).toBeLessThan(p0.P4[0]); }
  else { expect(seen.left.P4[1]).not.toBeCloseTo(p0.P4[1], 1); expect(seen.right.P4[1]).not.toBeCloseTo(p0.P4[1], 1); expect(seen.up.P4[0]).not.toBeCloseTo(p0.P4[0], 1); expect(seen.down.P4[0]).not.toBeCloseTo(p0.P4[0], 1); }
});

// ---------------------------------------------------------------- B again: the plan must be readable on every tab, on the light and on the dark of the bar
for (const tabName of ['Cutoff', 'Groove', 'Turn', 'Thread', 'Chamfer', 'Taper', 'Face', 'Bore']) test(`B: the planned shape is clearly readable on ${tabName}`, async ({ app: page }, info) => {
  const H = hands(page, 'points'); await open(page, H); await page.evaluate(() => { kwApp.sim.x = -14; kwApp.sim.z = -3; }); await page.locator('.ltabs').getByRole('button', { name: tabName, exact: true }).click(); await page.waitForTimeout(600);
  await expect.poll(() => page.evaluate(() => { kwApp.lathe.draw(); return !!kwApp.lathe.view.s.plan; })).toBe(true); const n = await page.evaluate(() => { const V = kwApp.lathe.view; V.draw(); const c = V.cv, x = c.getContext('2d'), d = x.getImageData(0, 0, c.width, c.height).data; let y = 0, dark = 0; for (let i = 0; i < d.length; i += 4) { if (d[i] > 235 && d[i + 1] > 190 && d[i + 1] < 230 && d[i + 2] < 110) y++; if (d[i] < 20 && d[i + 1] < 25 && d[i + 2] < 35 && d[i + 3] > 200) dark++; } return { y: y / (c.width / V.w), dark, plan: !!(V.s.plan && V.s.plan.outline) }; });
  expect(n.plan, 'the plan is on the scene ' + await page.evaluate(() => JSON.stringify([kwApp.lathe.tab, !!kwApp.lathe.view.s.front, Object.keys(kwApp.lathe.view.s).join()]))).toBe(true); expect(n.y, 'plan-yellow pixels on the drawing').toBeGreaterThan(120); await shot(page, info, `plan-${tabName}`)();
});
