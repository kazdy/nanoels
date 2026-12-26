// W3: a clean drawing of the points and a finger that hits them. The same steps on the Lathe (Points) and on the DRO.
import { test, expect } from './app.mjs';
import { hands } from './hands.mjs';

const O21 = [[6.5, 21.071], [6.5, 11.607], [0, 1.478], [6.5, 7.107], [30, 2.05], [30, -3.56], [30, -8.06], [30, -15.1], [30, -21.363], [30, -32.5], [24.5, -35.3], [15.64, -39.3], [11.598, -43.998], [11.598, -49.8], [7.96, -52.5], [7.96, -60.2], [15.742, -60.2], [15.742, -64.8], [15.742, -70.3], [15.742, -75.66], [12.41, -81.734]];
const S4 = [[12, 5], [16, 20], [20, 35], [24, 50]], S7 = [[12, 5], [14, 15], [16, 25], [18, 35], [20, 45], [22, 55], [24, 65]];
const S60 = Array.from({ length: 60 }, (_, i) => [+(20 + 5 * Math.sin(i / 4)).toFixed(3), -1.2 * i]);
const VIEW = `const V = w === 'dro' ? kwApp.views.dro.view : kwApp.lathe.view, r = V.cv.getBoundingClientRect();`;
const overlap = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

for (const where of ['points', 'dro']) test.describe(`marks in ${where}`, () => {
  test.setTimeout(150000);
  const W = where === 'dro' ? 'dro' : 'lathe';
  const ev = (page, f, a) => page.evaluate(([w, f, a]) => new Function('w', 'a', f)(w, a), [W, VIEW + f, a]);
  // what the drawing shows now: the names with their boxes, the dots, the sizes, how small the dots are
  const look = (page) => ev(page, `V.key = ''; V.draw(); const W = V.w - V.right; return { W, top: V.oy, bottom: V.h, names: V.nameBoxes.map((b) => ({ label: b.label, x: b.x, y: b.y, w: b.w, h: b.h, id: b.id, leader: b.leader })), dots: V.s.marks.map((m) => ({ id: m.id, x: V.X(m.z), y: V.Y(m.r), on: m.on })), tags: V.tags.map((t) => ({ id: t.id, x: t.x, y: t.y, w: t.w, h: t.h })), scale: V.dotScale, dims: (V.s.dims || []).length };`);
  const sel = (page) => page.evaluate(() => { const s = kwApp.points.sel; return !s ? [] : (s.edge ? [s.edge] : s.edges || []).map((e) => e.pt === undefined ? 'x' : kwApp.points.pts[e.pt].name); });
  const open = async (page, set, bar = 30, face = 0) => { const H = hands(page, where); await H.open(set, bar, face); await page.evaluate(() => { kwApp.sim.x = -30; }); await page.waitForTimeout(150); return H; };
  const choose = (page, ...i) => page.evaluate((i) => kwApp.points.choose(i.length === 1 ? { edge: { pt: i[0] } } : { edges: i.map((n) => ({ pt: n })) }), i);
  const clean = (L) => {      // nothing outside the drawing, no name over a name, a dot, a size
    const bad = [];
    for (const [a, n] of L.names.entries()) {
      if (n.leader) bad.push(`${n.label} has a leader line`); if (n.x < 0 || n.x + n.w > L.W || n.y < L.top || n.y + n.h > L.bottom) bad.push(`${n.label} is outside the drawing`);
      for (const m of L.names.slice(a + 1)) if (overlap(n, m)) bad.push(`${n.label} and ${m.label} are over each other`);
      for (const d of L.dots) if (d.id !== n.id && overlap(n, { x: d.x - 3, y: d.y - 3, w: 6, h: 6 })) bad.push(`${n.label} covers a point`);
      for (const t of L.tags) if (overlap(n, t)) bad.push(`${n.label} covers the size ${t.id}`);
    } return bad;
  };
  const at = (page, i, dx = 0, dy = 0) => ev(page, 'V.draw(); const p = kwApp.points.pts[a[0]]; return [r.left + V.X(Number(p.z)) + a[1], r.top + V.Y(Number(p.d) / 2) + a[2]];', [i, dx, dy]);
  const nameOf = async (page, label) => { const L = await look(page), n = L.names.find((b) => b.label === label); expect(n, `the name ${label} is drawn`).toBeTruthy(); return ev(page, 'return [r.left + a.x + a.w / 2, r.top + a.y + a.h / 2];', n); };

  test('21 points: no leader lines, nothing outside the drawing, no names over each other; P1, P21 and the chosen P18 are named', async ({ app: page }, info) => {
    await open(page, O21, 25.516, 1.478); let L = await look(page);
    expect(clean(L)).toEqual([]); expect(L.names.map((n) => n.label).sort()).toEqual(['P1', 'P21']);
    await choose(page, 17); L = await look(page); expect(clean(L)).toEqual([]); expect(L.names.map((n) => n.label).sort()).toEqual(['P1', 'P18', 'P21']);
    await page.screenshot({ path: info.outputPath(`p18-${where}.png`) }); expect(await page.evaluate(() => window.clipped())).toEqual([]);
    for (const i of [0, 20]) { await choose(page, i); L = await look(page); expect(clean(L)).toEqual([]); expect(L.names.map((n) => n.label).sort()).toEqual(['P1', 'P21']); }
    // at the very edge the chosen name stays whole: the points on a zoomed picture, one chosen near its edge
    await page.evaluate(() => kwApp.points.choose(null)); expect((await look(page)).dims, 'the size blocks are off').toBe(0);
  });

  test('4 and 7 points: every name is shown, none touches another', async ({ app: page }) => {
    for (const [set, n] of [[S4, 4], [S7, 7]]) { await open(page, set); const L = await look(page); expect(L.names.map((b) => b.label)).toEqual(set.map((_, i) => `P${i + 1}`)); expect(L.names.length).toBe(n); expect(clean(L)).toEqual([]); expect(L.scale).toBe(1); }
    await open(page, [[12, 5]]); expect((await look(page)).names.map((b) => b.label)).toEqual(['P1']); await open(page, []); expect((await look(page)).names).toEqual([]);
  });

  test('two points chosen: no name over a size, no size over a point', async ({ app: page }, info) => {
    for (const [set, a, b] of [[S7, 1, 6], [S60, 29, 31], [S4, 1, 3]]) {
      await open(page, set); await choose(page, a, b); const L = await look(page); expect(clean(L).filter((t) => /size|over each other/.test(t)), `${set.length} points`).toEqual([]); for (const n of L.names) for (const d of L.dots) if (d.on && d.id !== n.id) expect(overlap(n, { x: d.x - 6, y: d.y - 6, w: 12, h: 12 }), `${n.label} covers a chosen point`).toBe(false);
      const over = await ev(page, "return [...V.tags.filter((t) => /^sec-d/.test(t.id)), ...(V.angle && V.angleBox ? [{ id: 'angle', ...V.angleBox }] : [])].flatMap((t) => V.s.marks.filter((m) => V.X(m.z) > t.x - 4 && V.X(m.z) < t.x + t.w + 4 && V.Y(m.r) > t.y - 4 && V.Y(m.r) < t.y + t.h + 4).map((m) => `${t.id} covers ${m.label}`));"); expect(over).toEqual([]);
      await page.screenshot({ path: info.outputPath(`pair-${set.length}-${where}.png`) });
    }
  });

  test('a helper line under the finger is chosen, also with a point 30 px away', async ({ app: page }) => {
    await open(page, S4); await page.evaluate(() => { const P = kwApp.points; P.change(P.pts, '', P.bar, P.face, { lines: [{ id: 1, z: 28 }] }); P.choose(null); }); await page.waitForTimeout(100);
    const p = await ev(page, `V.draw(); const x = V.X(28), D = (y) => Math.min(...V.s.marks.map((m) => Math.hypot(V.X(m.z) - x, V.Y(m.r) - y)), ...V.nameBoxes.map((b) => Math.hypot(Math.max(b.x - x, 0, x - b.x - b.w), Math.max(b.y - y, 0, y - b.y - b.h))));
      for (let y = V.oy + 4; y < V.h - V.botBand - 60; y++) if (D(y) > 25 && D(y) < 35) return [r.left + x, r.top + y]; return null;`); expect(p, 'a place 25 to 35 px from a point').toBeTruthy(); await page.mouse.click(p[0], p[1]); await page.waitForTimeout(60); expect(await page.evaluate(() => kwApp.points.sel)).toEqual({ edge: { ln: 1 } });
  });

  test('zooming in brings the names back', async ({ app: page }) => {
    const H = await open(page, O21, 25.516, 1.478); const was = (await look(page)).names.length; expect(was).toBe(2);
    await H.fingers(60, 150); await page.waitForTimeout(100); const L = await look(page), seen = L.dots.filter((d) => d.x >= 0 && d.x <= L.W).length;
    expect(L.names.length).toBeGreaterThan(2); expect(L.names.length).toBe(seen); expect(clean(L)).toEqual([]);
  });

  test('a tap on a name chooses its point', async ({ app: page }) => {
    await open(page, O21, 25.516, 1.478);
    for (const n of ['P21', 'P1']) { await page.evaluate(() => kwApp.points.choose(null)); await page.waitForTimeout(340); await page.mouse.click(...await nameOf(page, n)); await page.waitForTimeout(60); expect(await sel(page)).toEqual([n]); }
    await open(page, S7); await page.mouse.click(...await nameOf(page, 'P4')); expect(await sel(page)).toEqual(['P4']);
  });

  test('taps 12 px off choose the point or its neighbour every time, 20 px off nearly always, and never ask', async ({ app: page }) => {
    await open(page, O21, 25.516, 1.478); const order = await page.evaluate(() => kwApp.points.shape.order), n = order.length;
    const dirs = (r) => [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [Math.round(r * Math.cos(k * Math.PI / 4)), Math.round(r * Math.sin(k * Math.PI / 4))]);
    for (const [R, need] of [[12, 1], [20, 0.9]]) {
      let tried = 0, ok = 0, was = null; const wrong = [];
      for (const [dx, dy] of dirs(R)) for (const i of Array.from({ length: n }, (_, j) => (j * 10) % n)) {      // far apart one after the other
        const [x, y] = await at(page, i, dx, dy), box = await ev(page, 'return [r.left, r.top, r.right, r.bottom];'); if (x < box[0] + 3 || x > box[2] - 3 || y < box[1] + 3 || y > box[3] - 3) continue;
        if (was && Math.hypot(was[0] - x, was[1] - y) < 40) await page.waitForTimeout(335);      // two taps near each other are one double tap
        await page.evaluate(() => kwApp.points.choose(null)); await page.mouse.click(x, y); was = [x, y]; tried++;
        const s = await sel(page), asked = await page.evaluate(() => !!kwApp.lathe.ed.asking || !!(kwApp.views.dro.ed && kwApp.views.dro.ed.asking)), at0 = order.indexOf(i), names = order.slice(Math.max(0, at0 - 1), at0 + 2).map((q) => `P${q + 1}`);
        expect(asked, `no question for a point (P${i + 1} ${dx},${dy})`).toBe(false);
        // the point or its neighbour in the list; or a point that lies as near to the finger as the one aimed at (two dots 24 px apart: 12 px off is the middle of them)
        const tie = s.length === 1 && (await page.evaluate(([x, y, i, n]) => { const V = (kwApp.current === 'dro' ? kwApp.views.dro.view : kwApp.lathe.view), r = V.cv.getBoundingClientRect(), d = (p) => Math.hypot(r.left + V.X(Number(p.z)) - x, r.top + V.Y(Number(p.d) / 2) - y), P = kwApp.points.pts; return d(P[n]) <= d(P[i]) + 1.5; }, [x, y, i, Number(s[0].slice(1)) - 1]));
        if (s.length === 1 && (names.includes(s[0]) || tie)) ok++; else wrong.push(`P${i + 1} ${dx},${dy}: ${s}`);
      }
      expect(tried).toBeGreaterThan(100); expect(ok / tried, `${R} px off: ${wrong.slice(0, 6).join(' | ')}`).toBeGreaterThanOrEqual(need);
    }
  });

  test('two points 0.2 mm apart: one is chosen, the other is the next row of the list', async ({ app: page }) => {
    const H = await open(page, [[12, 5], [14, 15], [14, 15.2], [18, 40]]); await page.mouse.click(...await at(page, 1)); await page.waitForTimeout(60); const s = await sel(page);
    expect(s.length).toBe(1); expect(['P2', 'P3']).toContain(s[0]); const rows = await H.side.locator('.lpt i').allTextContents(); expect(Math.abs(rows.indexOf('P2') - rows.indexOf('P3'))).toBe(1);
    await H.side.locator('.lpt').filter({ has: page.locator(`i:text-is("${s[0] === 'P2' ? 'P3' : 'P2'}")`) }).locator('.pgo').first().click(); await page.waitForTimeout(60); expect((await sel(page)).length).toBeGreaterThan(0);
  });

  test('60 points: small dots, only the first, the last and the chosen are named, and pulling the chosen one moves that one', async ({ app: page }, info) => {
    const H = await open(page, S60, 30, 0); let L = await look(page);
    expect(L.scale).toBeLessThan(1); expect(L.scale).toBeGreaterThanOrEqual(0.5); expect(L.names.map((n) => n.label).sort()).toEqual(['P1', 'P60']); expect(clean(L)).toEqual([]);
    await choose(page, 29); L = await look(page); const set = L.names.map((n) => n.label).sort(); expect(set).toEqual(['P1', 'P30', 'P60']); expect(clean(L)).toEqual([]);
    await page.screenshot({ path: info.outputPath(`crowd-${where}.png`) });
    // the finger lands on the neighbour (15 px away), the chosen one comes with it
    const was = await H.pts(), [x, y] = await at(page, 30); await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x, y + 15, { steps: 3 }); await page.mouse.move(x, y + 45, { steps: 4 });
    expect((await look(page)).names.map((n) => n.label).sort(), 'the names do not change while it is pulled').toEqual(set); await page.mouse.up(); await page.waitForTimeout(80);
    const now = await H.pts(), moved = now.map((p, i) => (p[0] !== was[i][0] || p[1] !== was[i][1] ? i : -1)).filter((i) => i >= 0); expect(moved).toEqual([29]); expect(now[29][0]).toBeGreaterThan(was[29][0]);
  });

  test('"Which one?" stays for lines without a point: two helper lines that cross', async ({ app: page }) => {
    const H = await open(page, [[12, 5], [14, 40]]); await page.evaluate(() => { kwApp.points.setLine(null, { z: 20 }); kwApp.points.setLine(null, { d: 20 }); }); await page.waitForTimeout(150);
    await page.mouse.click(...await ev(page, 'V.draw(); return [r.left + V.X(20), r.top + V.Y(10)];')); await expect(H.panel('choose')).toBeVisible(); await expect(H.panel('choose')).toContainText('Helper line');
    await page.mouse.click(...await at(page, 0)); await page.waitForTimeout(60); await expect(H.panel('choose')).toHaveCount(0);      // a point beside it: no question
  });

  test('a section can still be chosen in the metal, away from the line', async ({ app: page }) => {
    await open(page, [[14, 0], [14, 30], [22, 30], [22, 60]], 30); await page.waitForTimeout(100);
    await page.mouse.click(...await ev(page, 'V.draw(); return [r.left + V.X(15), r.top + V.Y(0.25)];')); await page.waitForTimeout(60);
    expect(await page.evaluate(() => { const s = kwApp.points.sel; return s && s.sec !== undefined; })).toBe(true);
  });

  test('the size blocks of the points are off, SIZES switches them on, what is chosen shows its size; an old saved choice is not read', async ({ app: page }, info) => {
    const H = await open(page, S7); expect((await look(page)).dims).toBe(0);
    await choose(page, 1, 2); await expect.poll(async () => (await look(page)).tags.length).toBeGreaterThan(0);      // the distance of two points
    await page.evaluate(() => kwApp.points.choose(null)); await page.waitForTimeout(100); expect((await look(page)).dims).toBe(0);
    await (where === 'dro' ? page.locator('.dcol').getByRole('button', { name: 'MORE' }) : H.btn('MORE')).click(); await page.getByRole('button', { name: /^SIZES/ }).click(); await page.keyboard.press('Escape');
    await expect.poll(async () => (await look(page)).dims).toBeGreaterThan(0);
    // pressed on purpose it stays after a new start; the choice that the old usual (face) left behind in the old place is not read
    const start = async () => { await page.reload(); await page.waitForFunction(() => !!(window.kwApp && kwApp.sim && kwApp.views.lathe && kwApp.views.lathe.L.st)); await open(page, S7); };
    await start(); expect((await look(page)).dims, 'a choice made on purpose stays').toBeGreaterThan(0);
    await page.evaluate(() => { localStorage.clear(); localStorage.setItem('kw-sizes-job', 'face'); }); await start(); expect((await look(page)).dims, 'the old saved face is not read').toBe(0);
  });
});
