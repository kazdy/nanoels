// npx playwright test : the browser tests of the ELS app (kw/pi/static, plain files). Uses the installed Chrome, downloads nothing.
import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';
process.env.KW_PORT ||= String(20000 + Math.floor(Math.random() * 20000));   // the workers read this file again: the port is fixed in the environment
const PORT = Number(process.env.KW_PORT), STATIC = fileURLToPath(new URL('../static', import.meta.url));
export default defineConfig({
  testDir: './e2e',
  fullyParallel: true, workers: 5, retries: 0, timeout: 60000, expect: { timeout: 5000 },
  reporter: [['./e2e/short.mjs']],
  use: { actionTimeout: 5000, baseURL: `http://127.0.0.1:${PORT}`, channel: 'chrome', viewport: { width: 1280, height: 720 } },
  webServer: { command: `python3 -m http.server ${PORT} --bind 127.0.0.1 --directory "${STATIC}"`, url: `http://127.0.0.1:${PORT}/index.html`, reuseExistingServer: false, stdout: 'ignore', stderr: 'ignore' },
});
