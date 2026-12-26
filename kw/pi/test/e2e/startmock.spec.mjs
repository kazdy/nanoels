// the mockup page: the big screen (the real app) and the Nextion (kwui.js) say the same about the next START, in the three cases of a program
import { test, expect } from '@playwright/test';
const SHOTS = process.env.ZSHOTS || '';

test('mockup: the first pause: pause first, tool in, and a program without a pause, on both screens', async ({ page }, info) => {
  const errors = []; page.on('pageerror', (e) => errors.push(String(e.stack || e).slice(0, 400)));
  await page.setViewportSize({ width: 1920, height: 1500 }); await page.goto(`http://127.0.0.1:${Number(process.env.KW_PORT) + 1}/mockup/index.html`);
  const app = page.frameLocator('iframe').first(); await expect(app.locator('#modebadge')).toHaveText('AUTO', { timeout: 20000 });
  const fr = () => page.frames().find((f) => f !== page.mainFrame() && /index\.html/.test(f.url())) || page.frames()[1];
  await page.evaluate(() => { kwMock.sim.zero = { x: true, z: true }; kwMock.sim.chuckSaid = true; });
  const shot = async (n) => {      // the Nextion of the mockup draws a little later than the big screen
    await page.waitForTimeout(2500); const fs = await import('node:fs');
    for (const [k, loc] of [['', page], ['-nextion', page.locator('#nx')], ['-program', page.locator('iframe').first()]]) { const b = await loc.screenshot(); await info.attach(n + k, { body: b, contentType: 'image/png' }); if (SHOTS) fs.writeFileSync(`${SHOTS}/${n}${k}.png`, b); }
  };
  const said = () => fr().evaluate(() => kwApp.els.st.prompt);
  const prog = await fr().evaluate(async () => {
    const { TEMPLATES, fromTemplate } = await import('./templates.js'), { generate } = await import('./gen.js'), { firstPauseTag } = await import('./toolin.js');
    const p = fromTemplate(TEMPLATES[0]); kwApp.setProgram(p); const g = generate(p, kwApp.ctx()).gcode;
    await kwApp.sendToEls('part1', g, { ask: false, program: p }); kwApp.go('lathe', 'program'); const t = firstPauseTag(g); return { id: t.id, z: Number(t.z || 0) };
  });
  await expect(app.locator('#line .t')).toContainText(`START asks for ${prog.id}, the chuck stays off`, { timeout: 9000 }); expect(await said()).toBe(`START asks for ${prog.id}, the chuck stays off`); await shot('mock-1-pause-first');
  await fr().evaluate(async ([id, z]) => { await kwApp.setActive({ tool: id }); await kwApp.touchOff('x', 20, { quiet: true, scope: 'all' }); await kwApp.touchOff('z', z, { quiet: true, scope: 'all' }); }, [prog.id, prog.z]);
  await expect(app.locator('#line .t')).toContainText(`${prog.id} is in: START cuts now.`, { timeout: 9000 }); expect(await said()).toContain(`${prog.id} is in: START cuts now. The chuck will turn at`); await shot('mock-2-tool-in');
  await fr().evaluate(async () => { await kwApp.sendToEls('cam1', 'G21 G90 G95\nG97 S900 M3\nG0 X40 Z-5\nG0 X30\nG1 Z10 F0.1\nG0 X40\nM5\nM2\n', { ask: false }); kwApp.go('lathe', 'program'); });
  await expect(app.locator('#line .t')).toContainText('START asks first, the second START runs cam1', { timeout: 9000 }); expect(await said()).toBe('Ready'); await shot('mock-3-other');
  expect(errors).toEqual([]);
});
