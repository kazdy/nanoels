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
