// W1b: STEP (the default) and SLOPE between points. The owner's two points (Image 72): P1 Ø16.250 Z 6.167, the tool at Ø23.612 Z 12.869. Real buttons on the Lathe and on the DRO.
import { test, expect } from './app.mjs';
import { hands } from './hands.mjs';

const drive = (page, x, z) => page.evaluate(([x, z]) => { const s = kwApp.sim; s.x = -x / 2; s.z = z; }, [x, z]);
const here = (page, z) => expect.poll(() => page.evaluate(() => Math.round(kwApp.els.st.z.pos * 1000) / 1000)).toBe(z);
const nodes = (page) => page.evaluate(() => kwApp.points.shape.nodes.map((n) => [n.z, n.d]));
const joins = (page) => page.evaluate(() => kwApp.points.pts.map((p) => p.join || null));

for (const where of ['points', 'dro']) test.describe(`steps in ${where}`, () => {
  const shot = (page, info, name) => async () => { await page.waitForTimeout(150); await page.screenshot({ path: info.outputPath(`${name}.png`) }); expect(await page.evaluate(() => window.clipped()), `text cut off in ${name}`).toEqual([]); };
  const add = async (page, d, z) => { await drive(page, d, z); await here(page, z); await (where === 'dro' ? page.locator('.dcol .dadd') : page.getByRole('button', { name: /ADD POINT HERE/ })).click(); };
  const start = async (page) => {
    await page.evaluate(() => { kwApp.sim.setSpindleSwitch(0); kwApp.sim.guide = null; kwApp.points.part.fresh(); kwApp.points.change([], '', 30, 0, { lines: [] }); kwApp.points.choose(null); });
    if (where === 'dro') await page.evaluate(() => kwApp.go('dro')); else await page.getByRole('button', { name: 'Points', exact: true }).click();
    return hands(page, where);
  };
  const owner = async (page) => { const H = await start(page); await add(page, 16.25, 6.167); await add(page, 23.612, 12.869); await page.waitForTimeout(250); return H; };

  test('the owner\'s two points: P2 stays where the tool was, Ø16.250 to Z 6.167, then Ø23.612 to Z 12.869', async ({ app: page }, info) => {
    const H = await owner(page); expect(await H.pts()).toEqual([[16.25, 6.167], [23.612, 12.869]]); expect(await nodes(page)).toEqual([[0, 16.25], [6.167, 16.25], [6.167, 23.612], [12.869, 23.612]]); expect(await joins(page)).toEqual(['here', 'here']);
    await shot(page, info, 'owner')();
  });

  test('two points of one Ø stay two points and a cylinder, and no STEP / SLOPE is offered', async ({ app: page }, info) => {
    const H = await start(page); await add(page, 20, 5); await add(page, 20, 12); await page.waitForTimeout(250); expect(await H.pts()).toEqual([[20, 5], [20, 12]]); expect(await nodes(page)).toEqual([[0, 20], [5, 20], [12, 20]]);
    await H.tap(8, 8); await expect(H.panel('section')).toBeVisible(); await expect(H.panel('strip')).toHaveCount(0); await shot(page, info, 'cylinder')();
  });

  test('STEP and SLOPE move no point; a second tap on STEP moves the wall to the other point and back; one UNDO takes back one tap', async ({ app: page }, info) => {
    const H = await owner(page), was = [[16.25, 6.167], [23.612, 12.869]]; await H.tap(9, 12); await expect(H.panel('section')).toBeVisible(); await expect(H.panel('strip')).toBeVisible(); await expect(H.side.locator('[data-line]')).toHaveCount(2); await expect(H.side.locator('[data-line="step"]')).toHaveClass(/on/); await expect(H.side.getByText(/FLAT|SQUARE|FREE|ANGLE/)).toHaveCount(0);
    await H.side.locator('[data-line="step"]').click(); expect(await H.pts()).toEqual(was); expect(await joins(page)).toEqual(['step', 'here']); expect(await nodes(page)).toEqual([[0, 16.25], [6.167, 16.25], [12.869, 16.25], [12.869, 23.612]]); await shot(page, info, 'flipped')();
    await H.side.locator('[data-line="step"]').click(); expect(await joins(page)).toEqual(['here', 'here']); expect(await H.pts()).toEqual(was);
    await H.side.locator('[data-line="slope"]').click(); expect(await H.pts()).toEqual(was); expect(await joins(page)).toEqual([null, 'here']); expect(await nodes(page)).toEqual([[0, 16.25], [6.167, 16.25], [12.869, 23.612]]); await expect(H.side.locator('[data-line="slope"]')).toHaveClass(/on/);
    await H.side.locator('[data-line="step"]').click(); expect(await joins(page)).toEqual(['here', 'here']);
    await H.side.locator('.secx').click(); await H.btn('UNDO').click(); expect(await joins(page)).toEqual([null, 'here']); expect(await H.pts()).toEqual(was);      // one tap back
    await H.btn('UNDO').click(); expect(await joins(page)).toEqual(['here', 'here']);
  });

  test('a SLOPE has an angle: 30° says which point moved and by how much, OTHER END STAYS swaps, the lock stays', async ({ app: page }, info) => {
    const H = await owner(page); await H.tap(9, 12); await H.side.locator('[data-line="slope"]').click(); await expect(H.num('angle')).toBeVisible(); await expect(H.side.locator('[data-line="step"]')).not.toHaveClass(/on/);
    await H.num('angle').click(); await expect(page.locator('#layer .chip', { hasText: '15°' })).toBeVisible(); await expect(page.locator('#layer .chip', { hasText: 'MT2' })).toBeVisible(); await H.type(30);
    expect(await H.pts()).toEqual([[16.25, 6.167], [23.612, 12.543]]); await expect(H.says).toContainText('P2 moved: Z 12.869 to 12.543'); await expect(H.lock('angle')).toHaveAttribute('aria-label', /Unlock/); await shot(page, info, 'slope30')();
    await H.btn('OTHER END STAYS').click(); expect((await H.pts())[1]).toEqual([23.612, 12.869]); await expect(H.says).toContainText(/P1 moved: Z 6\.167 to 6\.493/);
    await H.side.locator('[data-line="step"]').click(); expect(await H.pts()).toEqual([[16.25, 6.493], [23.612, 12.869]]);      // a step takes the slope away and moves nothing
  });

  test('a new point before the first, between two, and behind the last joins as a step', async ({ app: page }, info) => {
    const H = await start(page); await add(page, 20, 10); await add(page, 28, 20); await page.waitForTimeout(150); expect(await joins(page)).toEqual(['here', 'here']);
    await add(page, 14, 3); expect(await joins(page)).toEqual(['here', 'here', 'here']); expect(await nodes(page)).toEqual([[0, 14], [3, 14], [3, 20], [10, 20], [10, 28], [20, 28]]);
    await add(page, 24, 15); expect(await joins(page)).toEqual(['here', 'here', 'here', 'here']); expect(await H.pts()).toEqual([[20, 10], [28, 20], [14, 3], [24, 15]]); await page.waitForTimeout(250); await shot(page, info, 'between')();
    await add(page, 30, 30); expect(await joins(page)).toEqual(['here', 'here', 'here', 'here', 'here']); expect(await nodes(page)).toEqual([[0, 14], [3, 14], [3, 20], [10, 20], [10, 24], [15, 24], [15, 28], [20, 28], [20, 30], [30, 30]]);
    await H.btn('UNDO').click(); expect((await H.pts()).length).toBe(4);
  });

  test('between two points of a deliberate slope the new point is on a slope too', async ({ app: page }) => {
    const H = await owner(page); await H.tap(9, 12); await H.side.locator('[data-line="slope"]').click(); await H.side.locator('.secx').click(); await add(page, 20, 9); expect(await joins(page)).toEqual([null, 'here', null]); expect(await H.pts()).toEqual([[16.25, 6.167], [23.612, 12.869], [20, 9]]);
  });

  test('the last point moved in front of the other one stays a step, both keep their places', async ({ app: page }) => {
    const H = await owner(page); await page.evaluate(() => kwApp.points.put(1, { z: 3 })); expect(await H.pts()).toEqual([[16.25, 6.167], [23.612, 3]]); expect(await nodes(page)).toEqual([[0, 23.612], [3, 23.612], [3, 16.25], [6.167, 16.25]]);
  });

  test('the drawing on STEP has the wall on the side where the part has it', async ({ app: page }) => {
    const H = await owner(page); await H.tap(9, 12); const wall = () => H.side.locator('[data-line="step"] path').evaluate((p) => { const n = p.getTotalLength(), a = p.getPointAtLength(0), b = p.getPointAtLength(n); return a.y === p.getPointAtLength(5).y ? Math.max(a.x, b.x) : Math.min(a.x, b.x); });
    expect(await wall()).toBe(25); await H.side.locator('[data-line="step"]').click(); expect(await wall()).toBe(3);      // the face is on the right: P1 right, P2 left
  });
});
