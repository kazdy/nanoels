// node sweep.mjs <base-url of kw/pi/static> <out> : every job tab x every mix of set / missing sizes x tool places. Rules + contact sheets.
import { spawn } from 'node:child_process'; import fs from 'node:fs'; import path from 'node:path';
const BASE = process.argv[2], OUT = process.argv[3]; fs.mkdirSync(OUT, { recursive: true });
const PORT = 9400 + Math.floor(Math.random() * 400), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ch = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', `--remote-debugging-port=${PORT}`, '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=1280,720', `--user-data-dir=${fs.mkdtempSync(path.join(OUT, '.p-'))}`, 'about:blank'], { stdio: 'ignore' });
let v; for (let i = 0; i < 60 && !v; i++) { try { v = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); } catch { await sleep(200); } }
const ws = new WebSocket(v.find((t) => t.type === 'page').webSocketDebuggerUrl); await new Promise((r) => ws.addEventListener('open', r));
let id = 0; const P = new Map(); ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (P.has(m.id)) { P.get(m.id)(m); P.delete(m.id); } if (m.method === 'Runtime.exceptionThrown') console.log('PAGE ERROR', m.params.exceptionDetails.exception?.description?.slice(0, 300)); });
const send = (method, params = {}) => new Promise((r) => { const i = ++id; P.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await send('Runtime.enable'); await send('Page.enable'); await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: `${BASE}/index.html?demo=1&view=lathe` }); await sleep(2500);
const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: `(async()=>{${x}})()`, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description); return r.result.result.value; };
for (let i = 0; i < 60 && !(await ev('return !!(window.kwApp && kwApp.sim && kwApp.views.lathe && kwApp.views.lathe.L.st)')); i++) await sleep(300);
await ev(fs.readFileSync(new URL('./sweep.page.js', import.meta.url), 'utf8'));
const all = [];
for (const tab of (process.argv[4] || 'turn,bore,face,groove,cutoff,thread,threadIn,threadLeft,taper,taperIn').split(',')) {
  const r = await ev(`return await window.sweep(${JSON.stringify(tab)})`); all.push(...r.rows);
  r.sheets.forEach((s, i) => fs.writeFileSync(path.join(OUT, `${tab}-${i}.png`), Buffer.from(s.split(',')[1], 'base64')));
}
fs.writeFileSync(path.join(OUT, 'rows.json'), JSON.stringify(all, null, 1));
const by = {}; for (const r of all) for (const b of r.bad) { const k = `${r.tab}: ${b.replace(/−?-?\d+(\.\d+)?/g, '#')}`; (by[k] ||= []).push(`${r.name}: ${b}`); }
console.log(`${all.length} states, ${all.filter((r) => r.bad.length).length} with something wrong`); for (const [k, l] of Object.entries(by)) console.log(`${String(l.length).padStart(3)}  ${k}   e.g. ${l[0]}`);
ws.close(); ch.kill(); setTimeout(() => process.exit(0), 200);
