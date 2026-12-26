// pulls of a line by a finger that the owner's examples did not cover: a square shoulder beside a slope, and a cylinder between two slopes that both have a set angle. On Points and on the DRO.
import { test, expect } from './app.mjs';
import { hands } from './hands.mjs';

const slope = ([d0, z0], [d1, z1]) => Math.round(Math.atan(Math.abs(d1 - d0) / 2 / Math.abs(z1 - z0)) * 1800 / Math.PI) / 10;
const named = async (page, H, set, angles = {}) => {
  await H.open(set, 40, 0); if (Object.keys(angles).length) await page.evaluate((A) => { const P = kwApp.points; P.change(P.pts.map((p) => (A[p.name] ? { ...p, k: A[p.name] } : p)), '', 40, 0, { lines: [] }); P.choose(null); }, angles); await page.waitForTimeout(200);
};

for (const where of ['points', 'dro']) test.describe(`pulls in ${where}`, () => {
  test('a square shoulder beside a slope: pulled sideways it keeps its Ø and stays square, the slope and the cylinder follow with their ends only', async ({ app: page }) => {
    const H = hands(page, where); await named(page, H, [[10, 30], [10, 20], [20, 20], [30, 5]]); const p0 = await H.pts();      // P1 P2 cylinder, P2 P3 the shoulder at Z20, P3 P4 a slope
    await H.pull(20, 15, -3, 0); const p = await H.pts();
    expect(p[1][1]).toBe(p[2][1]); expect(p[1][1]).toBeCloseTo(17, 0); expect(p[1][0]).toBe(10); expect(p[2][0]).toBe(20);      // both ends of the shoulder moved the same way in Z, the Ø stays
    expect(p[0]).toEqual(p0[0]); expect(p[3]).toEqual(p0[3]);                                                                  // only the ends that touch the shoulder follow
    await H.btn('UNDO').click(); expect(await H.pts()).toEqual(p0);
    // up and down: the shoulder is as tall as before or the Ø of its ends changes, never a slope
    await H.pull(20, 15, 0, 4); const q = await H.pts(); expect(q[1][1]).toBe(q[2][1]); expect(q[1][1]).toBe(20);
  });

  test('a cylinder between two slopes that both have a set angle: pulled up and down both ends slide along their slopes and keep 45°', async ({ app: page }) => {
    const H = hands(page, where); await named(page, H, [[20, 30], [10, 25], [10, 10], [20, 5]], { P2: { to: 'P1', kind: 'angle', a: 45, s: 1 }, P4: { to: 'P3', kind: 'angle', a: 45, s: -1 } }); const p0 = await H.pts();
    expect(slope(p0[0], p0[1])).toBe(45); expect(slope(p0[2], p0[3])).toBe(45);
    await H.pull(17, 10, 0, 4); const p = await H.pts();
    expect(p[1][0]).toBe(p[2][0]); expect(p[1][0]).toBe(14); expect(p[1][1]).toBe(27); expect(p[2][1]).toBe(8); expect(slope(p[0], p[1])).toBe(45); expect(slope(p[2], p[3])).toBe(45); expect(p[0]).toEqual(p0[0]); expect(p[3]).toEqual(p0[3]);
    await H.btn('UNDO').click(); expect(await H.pts()).toEqual(p0);
    // sideways: the cylinder cannot move along Z without breaking an angle: it says so and nothing changes
    await H.pull(17, 10, 3, 0); const q = await H.pts(); expect(slope(q[0], q[1])).toBe(45); expect(slope(q[2], q[3])).toBe(45); expect(q[0]).toEqual(p0[0]); expect(q[3]).toEqual(p0[3]);
  });
});
