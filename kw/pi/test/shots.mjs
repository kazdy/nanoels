// node kw/pi/test/shots.mjs <base-url> <out-dir> : drives the app in headless Chrome (DevTools protocol, no extra
// packages) through a scripted tour and saves 1280x720 screenshots. Fails on any page error.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.argv[2] || 'http://127.0.0.1:8099';
const OUT = process.argv[3] || './shots';
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const VW = +(process.env.VW || 1280), VH = +(process.env.VH || 720);
const PORT = 9300 + Math.floor(Math.random() * 500);
fs.mkdirSync(OUT, { recursive: true });

const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--hide-scrollbars', `--window-size=${VW},${VH}`,
  `--user-data-dir=${fs.mkdtempSync(path.join(OUT, '.profile-'))}`, 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ver;
for (let i = 0; i < 50 && !ver; i++) { try { ver = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); } catch { await sleep(200); } }
const page = ver.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const pending = new Map(); const errors = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
});
const send = (method, params = {}) => new Promise((r, j) => { const i = ++id; const t = setTimeout(() => { pending.delete(i); j(new Error(`${method} timed out`)); }, +(process.env.TMO || 20000)); pending.set(i, (m) => { clearTimeout(t); r(m); }); ws.send(JSON.stringify({ id: i, method, params })); });
await send('Runtime.enable'); await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: VW, height: VH, deviceScaleFactor: 1, mobile: false });

const evalJs = async (expr) => { const r = await send('Runtime.evaluate', { expression: `(async()=>{${expr}})()`, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(`${expr}\n${r.result.exceptionDetails.exception?.description}`); return r.result.result.value; };
const shot = async (name) => { const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: !!process.env.FULL }); fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(r.result.data, 'base64')); console.log('shot', name); };
const go = async (url) => { await send('Page.navigate', { url: BASE + url }); await sleep(1800); };

// real keys: "down ArrowLeft", "up ArrowLeft", "press 4" (a digit or a letter key), "press Escape"; Shift/Control are remembered as modifiers
const VK = { ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Shift: 16, Control: 17, Escape: 27, Enter: 13, Backspace: 8 }, mods = { Shift: 8, Control: 2 };
let modState = 0;
const key = async (spec) => {
  const [act, k] = spec.split(' '), vk = VK[k] || k.toUpperCase().charCodeAt(0), one = k.length === 1, base = { key: k, code: one ? (/\d/.test(k) ? 'Digit' + k : 'Key' + k.toUpperCase()) : k, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
  if (act === 'down' && mods[k]) modState |= mods[k];
  if (act === 'down' || act === 'press') await send('Input.dispatchKeyEvent', { type: one ? 'keyDown' : 'rawKeyDown', ...base, ...(one ? { text: k } : {}), modifiers: modState });
  if (act === 'up' || act === 'press') await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base, modifiers: act === 'up' && mods[k] ? modState & ~mods[k] : modState });
  if (act === 'up' && mods[k]) modState &= ~mods[k];
};
const steps = JSON.parse(fs.readFileSync(process.argv[4] || new URL('./tour.json', import.meta.url)));
if (steps.some((s) => s.key || s.clickJs)) { await send('Emulation.setFocusEmulationEnabled', { enabled: true }); await send('Page.bringToFront'); }      // a headless page counts as hidden: keys and focus need a visible one
try {
  for (const s of steps) {
    if (s.url) await go(s.url);
    if (s.js) { const v = await evalJs(s.js); if (v !== undefined) console.log(JSON.stringify(v)); }
    if (s.click) for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: s.click[0], y: s.click[1], button: 'left', clickCount: 1 });      // a real click, also inside a frame
    if (s.clickJs) { const [x, y] = await evalJs(s.clickJs); for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }); }       // where to click comes from the page
    if (s.key) for (const k of [].concat(s.key)) await key(k);
    if (s.wait) await sleep(s.wait);
    if (s.shot) await shot(s.shot);
  }
} finally { ws.close(); chrome.kill(); }
setTimeout(() => process.exit(errors.length ? 1 : 0), 200);
if (errors.length) { console.error('PAGE ERRORS:\n' + errors.join('\n')); process.exit(1); }
console.log('no page errors');
