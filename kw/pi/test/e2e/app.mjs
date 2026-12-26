// the app in demo mode (simulated lathe) in a fresh page; a page error fails the test
import { test as base, expect } from '@playwright/test';
import fs from 'node:fs';
export { expect };
// One page per worker, used by all its tests: a new Chrome context for every test hung now and then. Every test loads the app anew with empty storage.
export const test = base.extend({
  one: [async ({ browser }, use) => { const c = await browser.newContext({ viewport: { width: 1280, height: 720 } }); c.setDefaultTimeout(5000); const page = await c.newPage(); await use({ page, cdp: await c.newCDPSession(page) }); await c.close(); }, { scope: 'worker' }],
  app: async ({ one, baseURL }, use, info) => {
    const { page, cdp } = one, errors = [], on = (e) => errors.push(String(e.stack || e).slice(0, 400)); page.on('pageerror', on);
    await page.addInitScript(CLIP_JS);      // window.clipped(): the texts that are cut off in a button or a tile
    await page.goto('about:blank'); await cdp.send('Storage.clearDataForOrigin', { origin: new URL(baseURL).origin, storageTypes: 'all' });
    await page.goto(`${baseURL}/index.html?demo=1&view=lathe`, { timeout: 15000 });
    await page.waitForFunction(() => !!(window.kwApp && kwApp.sim && kwApp.views.lathe && kwApp.views.lathe.L.st), null, { timeout: 15000 });
    await page.evaluate(() => { kwApp.sim.zero = { x: true, z: true }; kwApp.sim.chuckSaid = true; });      // a lathe where the bar and the face are touched: START in AUTO asks for them (1h2), the zero tests set their own
    await use(page); page.off('pageerror', on);
    if (info.status !== info.expectedStatus) await info.attach('failed', { body: await page.screenshot(), contentType: 'image/png' });
    expect(errors, 'page errors').toEqual([]);
  },
});
export const CLIP_JS = fs.readFileSync(new URL('../clip.js', import.meta.url), 'utf8');
export const PAGE_JS = fs.readFileSync(new URL('../sweep.page.js', import.meta.url), 'utf8');
export const load = (page) => page.evaluate(`(async()=>{${PAGE_JS}})()`);
