// the mockup page (kw/mockup): it loads without errors, and the levers do what is written on them
import { test, expect } from '@playwright/test';

test('mockup: MODE and Carriage Lock levers', async ({ page }, info) => {
  const errors = []; page.on('pageerror', (e) => errors.push(String(e.stack || e).slice(0, 400)));
  await page.setViewportSize({ width: 1920, height: 1500 }); await page.goto(`http://127.0.0.1:${Number(process.env.KW_PORT) + 1}/mockup/index.html`);
  const app = page.frameLocator('iframe').first(), lever = page.locator('#modesw');
  await expect(app.locator('#modebadge')).toHaveText('AUTO', { timeout: 20000 }); await expect(app.locator('#rail button[data-v="lathe"]')).toBeVisible();
  await lever.click(); await expect(app.locator('#modebadge')).toHaveText('MANUAL'); await expect(app.locator('#rail button[data-v="dro"]')).toBeVisible(); await expect(app.locator('#rail button[data-v="lathe"]')).toBeHidden();
  await info.attach('manual', { body: await page.screenshot(), contentType: 'image/png' });
  await lever.click(); await expect(app.locator('#modebadge')).toHaveText('AUTO'); await expect(app.locator('#rail button[data-v="lathe"]')).toBeVisible();
  await page.getByRole('button', { name: 'Carriage Lock' }).click(); await expect(app.locator('#line .t')).toContainText('Carriage Lock is on');
  await info.attach('lock', { body: await page.screenshot(), contentType: 'image/png' });
  expect(errors).toEqual([]);
});

// the small screen (canvas of the mockup) in MANUAL: taps like a finger, the simulator does what the buttons say
test('mockup: MANUAL on the small screen', async ({ page }, info) => {
  const errors = []; page.on('pageerror', (e) => errors.push(String(e.stack || e).slice(0, 400)));
  await page.setViewportSize({ width: 1920, height: 1500 }); await page.goto(`http://127.0.0.1:${Number(process.env.KW_PORT) + 1}/mockup/index.html`);
  const app = page.frameLocator('iframe').first(), cv = page.locator('#nx');
  const nx = async (x, y) => { await page.waitForTimeout(160); const b = await cv.boundingBox(); await page.mouse.click(b.x + x * b.width / 800, b.y + y * b.height / 480); };
  const st = () => page.evaluate(() => { const s = window.kwMock.sim; return { on: s.on, d: 2 * Math.abs(s.x), z: s.z, sel: s.mn.sel, fz: s.mn.fz, fx: s.mn.fx, stopZ: s.mn.stop.z, stopX: s.mn.stop.x, left: s.mn.left, inside: s.mn.inside, pitch: s.mn.pitch, same: !!s.mn.hx, spin: !!s.runDir() }; });
  await expect(app.locator('#modebadge')).toHaveText('AUTO', { timeout: 20000 });
  await page.evaluate(() => { window.kwMock.sim.speed = 8; });
  await page.locator('#modesw').click(); await expect(app.locator('#modebadge')).toHaveText('MANUAL');
  await page.locator('#fr button[data-v="1"]').click(); await page.locator('#reset').click();
  await expect.poll(async () => (await st()).spin).toBe(true);
  await page.evaluate(() => { const s = window.kwMock.sim; s.x = -15; s.z = 10; });
  // FEED X, ROUGH, start IN: X goes down, STOP stops it
  await nx(400, 320); await expect.poll(async () => (await st()).sel).toBe('x');
  await nx(480, 380); await expect.poll(async () => (await st()).fx).toBe(0.1); await info.attach('feed-x', { body: await cv.screenshot(), contentType: 'image/png' });
  const d0 = (await st()).d; await nx(480, 120);
  await expect.poll(async () => (await st()).on).toBe(true); await expect.poll(async () => (await st()).d).toBeLessThan(d0 - 0.02);
  await info.attach('running', { body: await cv.screenshot(), contentType: 'image/png' });
  await nx(600, 150); await expect.poll(async () => (await st()).on).toBe(false);
  // Z: the number opens the axis page, STOP HERE, away by hand, START CHUCK ends at the stop
  await nx(200, 230); await info.attach('axis-z', { body: await cv.screenshot(), contentType: 'image/png' });
  await nx(600, 150); const z0 = (await st()).z; expect((await st()).stopZ).not.toBeNull();
  await page.evaluate(() => { window.kwMock.sim.z = window.kwMock.sim.z - 6; });
  await nx(100, 320); await nx(130, 380); await nx(480, 230);
  await expect.poll(async () => (await st()).on).toBe(true); await expect.poll(async () => (await st()).on, { timeout: 20000 }).toBe(false);
  expect(Math.abs((await st()).z - z0)).toBeLessThan(0.02);
  // THREAD, INSIDE, from the list
  await nx(650, 320); await expect.poll(async () => (await st()).sel).toBe('t');
  await nx(50, 400); await info.attach('list', { body: await cv.screenshot(), contentType: 'image/png' }); await nx(300, 160);
  await nx(500, 400); await expect.poll(async () => (await st()).inside).toBe(true);
  await info.attach('thread-inside', { body: await cv.screenshot(), contentType: 'image/png' });
  await nx(740, 400); await expect.poll(async () => (await st()).left).toBe(true);
  // START, STOP: the thread is remembered, NEW THREAD forgets it
  await nx(600, 230); await expect.poll(async () => (await st()).on).toBe(true); await nx(600, 150); await expect.poll(async () => (await st()).on).toBe(false);
  expect((await st()).same).toBe(true); await page.waitForTimeout(200); await info.attach('thread-same', { body: await cv.screenshot(), contentType: 'image/png' });
  await nx(150, 446); await expect.poll(async () => (await st()).same).toBe(false); await page.waitForTimeout(200); await info.attach('thread-new', { body: await cv.screenshot(), contentType: 'image/png' });
  expect(errors).toEqual([]);
});

// the hands on the lathe: the X crank turns only when X is free, the half nut lever lets Z feed on without a stop when "I use the half nut" is on
test('mockup: cranks and the half nut', async ({ page }, info) => {
  const errors = []; page.on('pageerror', (e) => errors.push(String(e.stack || e).slice(0, 400)));
  await page.setViewportSize({ width: 1920, height: 1500 }); await page.goto(`http://127.0.0.1:${Number(process.env.KW_PORT) + 1}/mockup/index.html`);
  const app = page.frameLocator('iframe').first(), cv = page.locator('#nx');
  const nx = async (x, y) => { await page.waitForTimeout(160); const b = await cv.boundingBox(); await page.mouse.click(b.x + x * b.width / 800, b.y + y * b.height / 480); };
  const st = () => page.evaluate(() => { const s = window.kwMock.sim; return { on: s.on, x: s.x, z: s.z, zs: s.scaleAt('z'), xs: s.scaleAt('x'), end: s.end, xFree: s.sl.x.free, nut: s.nutOpen, err: s.sl.z.bad }; });
  const hold = async (id, ms) => { const b = await page.locator(id).boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.waitForTimeout(ms); await page.mouse.up(); };
  await expect(app.locator('#modebadge')).toHaveText('AUTO', { timeout: 20000 });
  await page.evaluate(() => { const s = window.kwMock.sim; s.speed = 1; s.x = -15; s.z = 10; });
  await page.locator('#modesw').click(); await expect(app.locator('#modebadge')).toHaveText('MANUAL');
  await page.locator('#fr button[data-v="1"]').click(); await page.locator('#reset').click();
  await page.waitForTimeout(1200);
  await info.attach('panel-idle', { body: await page.locator('#panel').screenshot(), contentType: 'image/png' });
  // X is free (servo off in MANUAL): the crank turns it
  const a = await st(); await hold('#crankXp', 700); const b = await st();
  expect(b.xs).toBeGreaterThan(a.xs + 0.05); await expect.poll(async () => { const q = await st(); return Math.abs(q.x - q.xs); }).toBeLessThan(0.01);      // the screen follows the scale
  // X feeding: the servo holds it, the crank says so and does not move it
  await nx(480, 120); await expect.poll(async () => (await st()).on).toBe(true);
  const c = await st(); await hold('#crankXm', 500); await expect(page.locator('#crankXs')).toContainText('held'); await info.attach('panel-held', { body: await page.locator('#panel').screenshot(), contentType: 'image/png' });
  await nx(600, 150); await expect.poll(async () => (await st()).on).toBe(false);
  // the half nut: setting off, the screw stops the cut as before (off its scale)
  await page.evaluate(() => { const s = window.kwMock.sim; s.x = -15; s.z = 10; });
  await page.waitForTimeout(900);
  // the setting on (the Nextion SCALES page has the same key): Z feeds with the nut open, the scale does not move, the hand moves it
  await page.evaluate(() => { window.kwMock.sim.send(JSON.stringify({ t: 'scales', nut: true })); });
  await nx(480, 230); await expect.poll(async () => (await st()).on).toBe(true);
  await page.locator('#nutLever').click(); await expect(page.locator('#nutS')).toHaveText('open');
  const d0 = await st(); await page.waitForTimeout(1500); const d1 = await st();
  expect(d1.on).toBe(true); expect(d1.z).toBeGreaterThan(d0.z + 0.2); expect(Math.abs(d1.zs - d0.zs)).toBeLessThan(0.05);
  await hold('#crankZp', 600); const d2 = await st(); expect(d2.zs).toBeGreaterThan(d1.zs + 0.5); expect(d2.on).toBe(true);
  await info.attach('nut-open-feeding', { body: await page.screenshot(), contentType: 'image/png' });
  await nx(600, 150); await expect.poll(async () => (await st()).on).toBe(false);
  expect(errors).toEqual([]);
});
