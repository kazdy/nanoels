// The simulator (static/h5sim.js) against the firmware: plays kw/sim/fw_scenarios.txt on H5Sim, checks every "expect" and compares
// the state after every command with what the real firmware said (kw/sim/fw_test.cpp, built by kw/sim/fw_test.sh).
//   node kw/pi/test/fw.test.mjs [-v] [part of a title]        the firmware side is skipped when there is no C++ compiler
import { readFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { H5Sim, B } from '../static/h5sim.js';

const SIM = new URL('../../sim/', import.meta.url).pathname, args = process.argv.slice(2), verbose = args.includes('-v'), only = args.find((a) => a !== '-v') || '';
const all = [];
readFileSync(SIM + 'fw_scenarios.txt', 'utf8').split('\n').forEach((l, i) => { l = l.trimEnd(); if (!l || l[0] === '#') return; if (l.startsWith('== ')) all.push({ title: l.slice(3), cmds: [] }); else all.at(-1).cmds.push([i + 1, l]); });

// what the firmware said
const fw = new Map();
{
  const b = spawnSync('sh', [SIM + 'fw_test.sh'], { env: { ...process.env, FW_BUILD_ONLY: '1' }, encoding: 'utf8' });
  if (b.status === 0 && existsSync(SIM + 'out/fw_test')) {
    const r = spawnSync(SIM + 'out/fw_test', [SIM + 'fw_scenarios.txt', '--trace', ...(only ? ['-k', only] : [])], { encoding: 'utf8', maxBuffer: 1 << 28 });
    for (const l of r.stdout.split('\n')) if (l[0] === '{') { const o = JSON.parse(l); fw.set(`${o.sc}|${o.line}`, o); } else if (l) console.log('firmware:', l);
  } else console.log('no firmware to compare with (c++ is missing or the build failed)');
}

let bad = 0, checks = 0, compared = 0;
const JOY = { in: B.UP, out: B.DOWN, left: B.LEFT, right: B.RIGHT };

async function play(sc) {
  const s = new H5Sim({ manual: true }), out = []; s.trace = [];
  let line = 0, fails = 0, loose = false;
  const fail = (t) => { fails++; if (fails <= 4 || verbose) console.log(`FAIL ${sc.title}, line ${line}: ${t}`); };
  // the part as the tool leaves it (stock): outer and inner radius along Z. Only a feed may take metal off, every other move has to stay in the air. The same in fw_test.cpp
  let part = null; const C = 0.05;
  s.watch = (x0, z0, m, r) => {
    const cut = !r.trip && (['cut', 'feed', 'g'].includes(m.kind) || (m.kind === 'out' && s.mode === 7)), n = Math.max(1, Math.ceil(Math.hypot(s.x - x0, s.z - z0) / 0.04)), t = [s.limShown(0), s.limShown(1), s.limShown(2)];
    const noLim = s.nutFree();      // the half nut: the screw may turn past a limit, the carriage (cz) is what the scenarios check
    if ((!noLim && ((t[0] !== null && s.z > t[0] + 0.006 && s.z > z0) || (t[1] !== null && s.z < t[1] - 0.006 && s.z < z0))) || (t[2] !== null && s.x < t[2] - 0.006 && s.x < x0)) fail(`past a limit: Ø ${(-2 * s.x).toFixed(3)} Z ${s.z.toFixed(3)}`);
    for (let i = 1; part && i <= n; i++) {
      const rr = Math.abs(x0 + (s.x - x0) * i / n), z = z0 + (s.z - z0) * i / n, k = Math.floor((z - part.z0) / C);
      if (k < 0 || k >= part.o.length || rr >= part.o[k] - 0.025 || rr <= part.i[k] + 0.025) continue;
      if (!cut) { fail(`the tool is in the metal: Ø ${(rr * 2).toFixed(2)} Z ${z.toFixed(2)}, the part there is Ø ${(part.o[k] * 2).toFixed(2)} / ${(part.i[k] * 2).toFixed(2)}`); part = null; return; }
      for (let q = s.mode === 5 ? 0 : Math.max(0, k - 1); q <= Math.min(part.o.length - 1, k + 1); q++) if (part.in) part.i[q] = Math.max(part.i[q], rr); else part.o[q] = Math.min(part.o[q], rr);
    }
  };
  let status = null; s.onMessage((t) => { const m = JSON.parse(t); if (m.t !== 'st') out.push(m); });
  const step = (ms) => { let n = 0; for (let left = ms; left > 0; left -= 5) { s.step(Math.min(5, left)); n++; } status = s.st; return n; };
  const ws = async (t) => { out.length = 0; s.send(t); await null; };
  let mz = 0, mt = 0, mm = 0;                                   // "mark": where the tool and the spindle were
  const dia = (v) => (v === null || v === undefined ? null : -2 * v);
  const pathText = () => thin(s.trace.concat([[s.x, s.z]])).map(([x, z]) => `${(-2 * x + 0).toFixed(2)}/${(z + 0).toFixed(2)}`).join(' ');
  const get = (k) => {
    const st = status, tr = s.trace.length ? s.trace.concat([[s.x, s.z]]) : [[s.x, s.z]];
    switch (k) {
      case 'cd': return -2 * (s.x + s.sl.x.dev); case 'cz': return s.z + s.sl.z.dev;
      case 'd': return -2 * s.x; case 'z': return s.z; case 'xo': return dia(st.x.stopB); case 'xi': return dia(st.x.stopA); case 'zr': return st.z.stopB; case 'zl': return st.z.stopA;
      case 'dmin': return Math.min(...tr.map((p) => -2 * p[0])); case 'dmax': return Math.max(...tr.map((p) => -2 * p[0])); case 'zmin': return Math.min(...tr.map((p) => p[1])); case 'zmax': return Math.max(...tr.map((p) => p[1]));
      case 'zturn': return (s.z - mz) - st.pitch * (s.spun - mt);
      case 'zphase': case 'zoff': { const p = Math.abs(st.pitch), v = (s.z + s.org.z) - mm - st.pitch * (s.spun - mt), r = v - Math.round(v / p) * p; return k === 'zoff' ? Math.abs(r) : r; }
      case 'path': return pathText(); case 'err': { const e = out.filter((m) => m.t === 'err').at(-1); return e ? e.msg : null; }
      default: { const v = k.split('.').reduce((o, q) => (o === null || o === undefined ? null : o[q]), st); return v === undefined ? null : v; }
    }
  };
  const num = (v) => v !== '' && v !== null && typeof v !== 'boolean' && Number.isFinite(Number(v));
  const expect = (e) => {
    checks++;
    let [, k, op, want] = e.match(/^([\w.]+)(=|~|!~|>|<)(.*)$/) || fail(`bad expect ${e}`), got = get(k), ok, tol = 0.0111;
    const t = want.match(/^(.*)\+-(.*)$/); if (t && op === '=') { want = t[1]; tol = Number(t[2]); }
    if (op === '=') ok = num(want) && num(got) ? Math.abs(want - got) <= tol + 1e-9 : String(got) === want;
    else if (op === '~') ok = k === 'path' ? pathHas(String(got), want) : String(got).includes(want); else if (op === '!~') ok = !String(got).includes(want); else ok = num(got) && (op === '>' ? got > Number(want) : got < Number(want));
    if (!ok) fail(`${k}${op}${want} but it is: ${got}`);
  };
  const until = (fn, max = 240000) => { for (let t = 0; t < max; t += 5) { if (!s.on || fn()) return true; step(5); } return false; };
  const zero = (d, z) => { s.shiftOrigin('x', -d / 2); s.shiftOrigin('z', z); };
  const tap = (fn, ms = 120) => { fn(); step(ms); };

  async function command(l) {
    const i = l.indexOf(' '), c = i < 0 ? l : l.slice(0, i), a = i < 0 ? '' : l.slice(i + 1).trim(), v = parseFloat(a) || 0;
    if (c === 'expect') { a.split(' ; ').forEach((e) => e && expect(e)); return false; }
    switch (c) {
      case 'spin': s.spinScale = v; break;
      case 'phase': if (!until(() => (s.st.tap || {}).phase === a, 60000)) fail(`tapping never got to ${a}`); status = s.st; return true;
      case 'start': if (!s.locked) s.trace = [[s.x, s.z]]; tap(() => s.panel(B.ON)); break;
      case 'stop': s.panel(B.OFF); step(60); s.panel(B.OFF, false); step(60); if (s.awayOn) loose = true; break;
      case 'pause': tap(() => s.feedHold()); break;
      case 'reset': tap(() => s.machineReset(), 200); break;
      case 'redstop': tap(() => s.spindleStop()); break;
      case 'hold': s.panel(B.OFF); s.offHeld = true; step(v); s.offHeld = false; step(60); break;
      case 'estop': if (v) s.setEstop(true); else s.releaseEstop(); break;
      case 'alarm': s.setAlarm(!!v); break;
      case 'carriage': s.setCarriage(!!v); step(60); break;
      case 'mode': s.setMode(a); step(100); break;
      case 'mark': mz = s.z; mm = s.z + s.org.z; mt = s.spun; return true;
      case 'lock': tap(() => s.setSpindleLock(!s.spLock)); break;
      case 'dir': s.setSpindleSwitch(a === 'F' ? 1 : a === 'R' ? -1 : 0); break;
      case 'auto': s.setSpindleAuto(!!v); break;
      case 'pot': s.setPot(v); break;
      case 'key': for (const k of a) tap(() => s.keypad(k), 80); break;
      case 'nx': for (const k of a.split(' ')) tap(() => s.screenAction(+k), 60); break;
      case 'ws': await ws(a); break;
      case 'prog': { const m = a.match(/^(\S+) (.*)$/); await ws(JSON.stringify({ t: 'prog', id: 7, name: m[1], gcode: m[2].replace(/\\n/g, '\n') })); break; }
      case 'go': step(60); { const [d, z] = a.split(' ').map(Number); s.x = -d / 2; s.z = z; for (const k of ['x', 'z']) { s.sl[k].dev = 0; s.scaleFresh(k); } loose = false; } break;
      case 'zero': { const [d, z] = a.split(' ').map(Number); zero(d, z); break; }
      case 'stock': { const [w, ...q] = a.split(' '), v = q.map(Number), od = w === 'in' ? v.splice(1, 1)[0] : v[0], n = Math.ceil((v[2] - v[1]) / C); part = { in: w === 'in', z0: v[1], o: Array(n).fill(od / 2), i: Array(n).fill(w === 'in' ? v[0] / 2 : 0) }; return true; }
      case 'joy': { const [w, ms, keep] = a.split(' '); s.panel(JOY[w], true); step(+ms || 100); loose = true; if (keep) return true; s.panel(JOY[w], false); step(150); break; }
      case 'crank': {                                              // 5 mm/s, like in fw_test.cpp
        const ax = a[0], d = parseFloat(a.slice(1)) * (ax === 'x' ? -0.5 : 1); let ok = true;
        for (let left = Math.abs(d); left > 1e-9; left -= 0.025) { ok = s.hand(ax, Math.sign(d) * Math.min(0.025, left)) && ok; step(5); }
        if (!ok) fail(`the crank of ${ax} is blocked: the servo holds it`);
        step(60); break;
      }
      case 'nut': s.setNut(a === 'open'); break;
      case 'glass': { const [w, n] = a.split(' '); s.setGlass(w, +n); break; }
      case 'slip': s.slips[a[0]] = !!parseFloat(a.slice(1)); break;
      case 'joy0': if (s.held) s.panel(s.held, false); break;
      case 'wait': step(v); break;
      case 'chuck': s.chuckSaid = !!v; break;
      case 'zerook': s.zero = { x: !!v, z: !!v }; s.skip = false; break;
      case 'jog': s.setSpindleJog(a === 'F' ? 1 : a === 'R' ? -1 : 0); break;
      case 'quietsay': case 'quietself': s.q = { by: c === 'quietself' ? s.task : 'display', lvl: '', cond: null, text: '' }; s.say(a); s.q = null; break;      // a message while the Nextion task asks "what would START say?": another task's is said, the asker's own is not
      case 'still': { const x = s.x, z = s.z; step(v); if (Math.abs(x - s.x) + Math.abs(z - s.z) > 1e-6) fail(`moves (Ø ${-2 * s.x} Z ${s.z}) but should stand`); return true; }
      case 'moves': { const x = s.x, z = s.z; step(v); if (Math.abs(x - s.x) + Math.abs(z - s.z) < 1e-6) fail('stands but should move'); return true; }
      case 'run': if (!until(() => s.holdState() === 2, (v || 240) * 1000)) fail('still runs'); break;
      case 'cut': { const [op, p] = a.split(' ').map(Number); const at = () => { const q = s.run && s.run.seg; return q && q.op === op && q.kind === 'cut' && ([5, 6].includes(s.mode) ? -2 * s.x <= p : s.pitch > 0 ? s.z >= p : s.z <= p); }; if (!until(at) || !s.on) fail(`never reached pass ${op} at ${p}`); status = s.st; return true; }
      case 'zabove': if (!until(() => s.z >= v) || !s.on) fail(`never reached Z ${v}`); status = s.st; return true;
      default: fail(`unknown command ${l}`);
    }
    step(220); return true;
  }
  s.x = -30; s.z = 5; s.setPot(0.5); s.setMode('auto'); step(600); await command('zero 60 5'); s.chuckSaid = true;
  s.zero = { x: true, z: true };
  for (const [n, l] of sc.cmds) {
    line = n;
    const done = await command(l), f = fw.get(`${sc.title}|${n}`);
    if (done && f && !/^(cut|zabove|phase)/.test(l)) { compared++; for (const d of compare(f, status, pathText(), loose, l)) fail(`after "${l}" ${d}`); }
  }
  return fails;
}

// corners of a path: points further than 0.02 mm from the straight line
function thin(p) {
  p = p.filter((q, i) => !i || Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) > 1e-6); if (p.length < 3) return p;
  const keep = new Set([0, p.length - 1]), st = [[0, p.length - 1]];
  while (st.length) {
    const [i, j] = st.pop(), [x0, z0] = p[i], dx = -2 * (p[j][0] - x0), dz = p[j][1] - z0, L = dx * dx + dz * dz; let best = 0.021, k = 0;
    for (let q = i + 1; q < j; q++) { const ax = -2 * (p[q][0] - x0), az = p[q][1] - z0, t = L ? Math.max(0, Math.min(1, (ax * dx + az * dz) / L)) : 0, e = Math.hypot(ax - t * dx, az - t * dz); if (e > best) { best = e; k = q; } }
    if (k) { keep.add(k); st.push([i, k], [k, j]); }
  }
  return [...keep].sort((a, b) => a - b).map((i) => p[i]);
}
const pts = (t) => (t ? t.split(' ').map((q) => q.split('/').map(Number)) : []), close = (a, b, d) => Math.abs(a[0] - b[0]) <= d && Math.abs(a[1] - b[1]) <= d;
const pathHas = (got, want) => { const g = pts(got), w = pts(want); return g.some((_, i) => w.every((q, k) => g[i + k] && close(g[i + k], q, 0.03))); };

// every corner of one path lies on the other one: speeding up and slowing down bends the moves of the real motors a little
function off(a, b) {
  return Math.max(...a.map((p) => Math.min(...(b.length > 1 ? b.slice(1) : b).map((q, i) => { const o = b[i], dx = q[0] - o[0], dz = q[1] - o[1], L = dx * dx + dz * dz, t = L ? Math.max(0, Math.min(1, ((p[0] - o[0]) * dx + (p[1] - o[1]) * dz) / L)) : 0; return Math.hypot(p[0] - o[0] - t * dx, p[1] - o[1] - t * dz); }))));
}

const running0 = (a, st) => a.on && st.on && !a.hold && !st.hold;
function compare(f, st, path, loose, cmd) {
  const o = [], a = f.st, dif = (k, x, y) => o.push(`${k}: firmware ${JSON.stringify(x)}, simulator ${JSON.stringify(y)}`), near = (x, y, t = 0.0111) => (x === null || y === null || x === undefined || y === undefined ? (x ?? null) === (y ?? null) : Math.abs(x - y) <= t);
  for (const k of ['on', 'mode', 'measure', 'starts', 'passes', 'pick', 'aux', 'setup', 'lastSetup', ...(a.on && st.on && !a.hold && !st.hold && (a.away?.trip || st.away?.trip) ? [] : ['end']), 'done', 'left', 'sharp', 'ratioSet', 'hold', 'paused', 'idle', 'alarm', 'rough', 'cutoff', 'edge', 'reset', 'kbd', 'estop', 'modeName']) if ((a[k] ?? null) !== (st[k] ?? null)) dif(k, a[k], st[k]);
  if (!(a.on && st.on && !a.hold && !st.hold)) for (const k of ['phase', 'state']) if ((a[k] ?? null) !== (st[k] ?? null)) dif(k, a[k], st[k]);
  if (!(a.on && st.on && !a.hold && !st.hold)) { const p = a.away || {}, q = st.away || {}; for (const k of ['on', 'trip', 'ask', 'can', 'op']) if (p[k] !== q[k]) dif(`away.${k}`, p[k], q[k]); if (!near(p.cut, q.cut, a.mode === 6 ? 0.1 : 0.0111)) dif('away.cut', p.cut, q.cut); if (!near(p.park?.[0], q.park?.[0]) || !near(p.park?.[1], q.park?.[1])) dif('away.park', p.park, q.park); }
  if (!!a.pbp !== !!st.pbp) dif('pbp', a.pbp, st.pbp);
  else if (a.pbp) for (const k of Object.keys(a.pbp)) if (typeof a.pbp[k] === 'boolean' || k === 'n' ? a.pbp[k] !== st.pbp[k] : !near(a.pbp[k], st.pbp[k], 0.0111)) dif(`pbp.${k}`, a.pbp[k], st.pbp[k]);
  if ((a.md ?? null) !== (st.md ?? null)) dif('md', a.md, st.md);
  if ((a.mdNow ?? null) !== (st.mdNow ?? null)) dif('mdNow', a.mdNow, st.mdNow);
  if ((a.cl ?? null) !== (st.cl ?? null)) dif('cl', a.cl, st.cl);
  if (a.stage !== st.stage) dif('stage', a.stage, st.stage);
  if ((a.startNo ?? null) !== (st.startNo ?? null) && !running0(a, st)) dif('startNo', a.startNo, st.startNo);
  if ((a.danger ?? null) !== (st.danger ?? null) && !running0(a, st)) dif('danger', a.danger, st.danger);
  if (!!a.man !== !!st.man) dif('man', a.man, st.man);
  else if (a.man) {
    const m = a.man, q = st.man;
    for (const k of ['sel', 'pick', 'left', 'in', 'dir', 'same']) if (m[k] !== q[k]) dif(`man.${k}`, m[k], q[k]);
    for (const k of ['fz', 'fx', 'pitch', 'sx', 'sz']) if (!near(m[k], q[k], 0.0111)) dif(`man.${k}`, m[k], q[k]);
    if (!(a.on && st.on) && (m.togo === null) !== (q.togo === null)) dif('man.togo', m.togo, q.togo);
  }
  for (const k of ['pitch', 'cone']) if (!near(a[k], st[k], 0.00011)) dif(k, a[k], st[k]);
  for (const k of ['take', 'finish', 'maxRpm', 'thick', 'blade', 'peck', 'len']) if (!near(a[k], st[k], k === 'maxRpm' ? 1 : 0.0111)) dif(k, a[k], st[k]);
  const running = a.on && st.on && !a.hold && !st.hold;            // the clocks of the two are not in step while something moves
  if (!running && a.promptKind !== st.promptKind) dif('promptKind', a.promptKind, st.promptKind);
  if (!loose && !['stopped', 'estop', ...(a.sc ? ['error'] : [])].includes(a.end)) for (const [n, x, y] of [['x.pos', a.x.pos, st.x.pos], ['z.pos', a.z.pos, st.z.pos]]) if (!a.on && !near(x, y)) dif(n, x, y);
  for (const ax of ['x', 'z']) { if ((a[ax].scale === null) !== (st[ax].scale === null) || (a[ax].scale !== null && !loose && !a.on && !['stopped', 'estop', 'error'].includes(a.end) && !near(a[ax].scale, st[ax].scale))) dif(`${ax}.scale`, a[ax].scale, st[ax].scale); if ((a[ax].free ?? null) !== (st[ax].free ?? null)) dif(`${ax}.free`, a[ax].free, st[ax].free); }
  if (!!a.sc !== !!st.sc) dif('sc', a.sc, st.sc); else if (a.sc) for (const k of Object.keys(a.sc)) if (typeof a.sc[k] === 'number' ? !near(a.sc[k], st.sc[k], 0.0051) : a.sc[k] !== st.sc[k]) dif(`sc.${k}`, a.sc[k], st.sc[k]);
  for (const [ax, k] of [['x', 'stopA'], ['x', 'stopB'], ['z', 'stopA'], ['z', 'stopB']]) if (!near(a[ax][k], st[ax][k], loose ? 60 : 0.0111)) dif(`${ax}.${k}`, a[ax][k], st[ax][k]);
  for (const k of ['active', 'text', 'raw']) if (a.num[k] !== st.num[k]) dif(`num.${k}`, a.num[k], st.num[k]);
  for (const k of ['chuck', 'tail', 'xout', 'ok']) if (typeof a.lim[k] === 'boolean' ? a.lim[k] !== st.lim[k] : !near(a.lim[k], st.lim[k], 0.0111)) dif(`lim.${k}`, a.lim[k], st.lim[k]);
  if ((a.material ?? null) !== (st.material ?? null)) dif('material', a.material, st.material);
  for (const k of ['steel', 'alu']) if (!near(a.passLim?.[k], st.passLim?.[k], 0.00011)) dif(`passLim.${k}`, a.passLim?.[k], st.passLim?.[k]);
  if (!near(a.still ?? 0, st.still ?? 0, 0.00011)) dif('still', a.still, st.still);
  if (!!a.deep !== !!st.deep) dif('deep', a.deep, st.deep);
  else if (a.deep) { for (const k of ['once', 'face', 'need', 'ask']) if (a.deep[k] !== st.deep[k]) dif(`deep.${k}`, a.deep[k], st.deep[k]); for (const k of ['each', 'limit', 'peck']) if (!near(a.deep[k], st.deep[k], 0.00011)) dif(`deep.${k}`, a.deep[k], st.deep[k]); }
  for (const k of ['x', 'z']) if (a.zero[k] !== st.zero[k]) dif(`zero.${k}`, a.zero[k], st.zero[k]);
  if (!!a.zero.skip !== !!st.zero.skip) dif('zero.skip', a.zero.skip, st.zero.skip);
  if (JSON.stringify(a.latch ?? null) !== JSON.stringify(st.latch ?? null)) dif('latch', a.latch, st.latch);
  for (const k of ['spindle', 'rpm', 'pause', 'id', 'toolIn', 'chuck']) if (a.prg[k] !== st.prg[k]) dif(`prg.${k}`, a.prg[k], st.prg[k]);
  for (const k of ['auto', 'run', 'perm', 'wait']) if (a.sp[k] !== st.sp[k]) dif(`sp.${k}`, a.sp[k], st.sp[k]);
  if (!!a.tap !== !!st.tap) dif('tap', a.tap, st.tap); else if (a.tap) { for (const k of ['fwd', 'back', 'rpm', 'left', 'stuck', 'ask']) if (a.tap[k] !== st.tap[k]) dif(`tap.${k}`, a.tap[k], st.tap[k]); for (const k of ['len', 'turns']) if (!near(a.tap[k], st.tap[k])) dif(`tap.${k}`, a.tap[k], st.tap[k]); if (!near(a.tap.at, st.tap.at, running ? 0.6 : 0.35)) dif('tap.at', a.tap.at, st.tap.at); if (!running) for (const k of ['phase', 'go']) if (a.tap[k] !== st.tap[k]) dif(`tap.${k}`, a.tap[k], st.tap[k]); }
  if (!!a.gc !== !!st.gc || (a.gc && (a.gc.prog !== st.gc.prog || a.gc.count !== st.gc.count))) dif('gc', a.gc, st.gc);
  if (!!a.guide !== !!st.guide || (a.guide && !near(a.guide.target, st.guide.target))) dif('guide', a.guide, st.guide);
  if (/^wait [6-9]/.test(cmd) && Math.abs(a.rpm - st.rpm) > 45) dif('rpm', a.rpm, st.rpm);
  // prompt: the same words; in the middle of a run the command line or the pass may be one ahead
  if (a.prompt !== st.prompt && !running) dif('prompt', a.prompt, st.prompt);
  if (cmd.startsWith('run') && a.end === 'done' && st.end === 'done' && f.path) { const g = pts(f.path), w = pts(path); if (Math.max(off(g, w), off(w, g)) > (a.gc ? 0.16 : 0.035)) dif('path', f.path, path); }
  return o;
}

let n = 0;
for (const sc of all) if (sc.title.includes(only) && !sc.title.startsWith('fw:')) { n++; if (await play(sc)) bad++; }
console.log(`${bad ? 'SIMULATOR DIFFERS' : 'simulator = firmware'}: ${n} scenarios, ${checks} checks, ${compared} states compared, ${bad} bad`);
process.exit(bad ? 1 : 0);
