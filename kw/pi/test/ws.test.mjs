// End-to-end over a real WebSocket: Els (the app's client) <-> ws_h5.mjs (H5Sim). Upload while idle, refuse while
// running, START only from the machine, guide target, spindle override.
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { Els } from '../static/els.js';

const PORT = 8300 + Math.floor(Math.random() * 400);
const h5 = spawn(process.execPath, [new URL('./ws_h5.mjs', import.meta.url).pathname, String(PORT)], { stdio: ['pipe', 'pipe', 'inherit'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 4000) => { const t = Date.now(); while (!fn()) { if (Date.now() - t > ms) throw new Error('timeout'); await sleep(20); } };
try {
  await new Promise((r) => h5.stdout.once('data', r));
  const els = new Els();
  els.connect(`ws://127.0.0.1:${PORT}`);
  await until(() => els.connected && els.st);
  assert.equal(els.idle, true);
  const g = ['G21 G18 G95', 'S600 M3', 'G0 X-12 Z1', 'G1 Z-20 F0.1', 'G0 X-15', 'Z1', 'M30'].join('\n') + '\n' + '(pad)\n'.repeat(400);
  await els.upload('ws-test', g);
  const list = await els.progs();
  assert.ok(list.list.some((p) => p.name === 'ws-test'), 'program stored on the ELS');
  await assert.rejects(els.act(30), /START/i, 'START is refused from the app');
  await els.select('ws-test');
  // program mode asks to confirm the program first: START until it runs (same as the real panel)
  for (let i = 0; i < 4 && !els.st.on; i++) { h5.stdin.write('start\n'); await sleep(250); }
  assert.ok(els.st.on, 'runs after START on the machine');
  await assert.rejects(els.upload('nope', 'G0 X0\n'), /idle|stopped|running/i, 'no upload while running');
  await until(() => els.st.sp && els.st.sp.prog && els.st.sp.cmd === 600, 3000);
  h5.stdin.write('stop\n');
  await until(() => !els.st.on);
  await els.guideX(20);
  await until(() => els.st.guide && els.st.guide.axis === 'x');
  console.log(`ws OK: upload ${g.length} chars in chunks, START refused from app, upload refused while running, S600 override, guide ${JSON.stringify(els.st.guide)}`);
  els.close();
} finally { h5.kill(); }
