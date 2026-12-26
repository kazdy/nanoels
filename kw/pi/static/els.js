// Connection to the H5 (protocol v2). The Pi app only exchanges signals: status in, commands out.
// START is never sent (the H5 refuses it anyway); STOP works from anywhere. Uploads happen only while the ELS is idle.
import { B } from './h5sim.js';

export { B };
const CHUNK = 1024;

export class Els {
  constructor() {
    this.st = null; this.connected = false; this.demo = false; this.url = '';
    this.handlers = { status: new Set(), conn: new Set(), key: new Set(), progs: new Set() };
    this.nextId = 1; this.waiting = new Map(); this.ws = null; this.sim = null; this.pingTimer = null;
  }

  on(ev, fn) { this.handlers[ev].add(fn); return () => this.handlers[ev].delete(fn); }
  fire(ev, v) { for (const fn of this.handlers[ev]) { try { fn(v); } catch (e) { console.error(e); } } }

  useSim(sim) {
    this.close();
    this.demo = true; this.sim = sim; this.url = 'demo';
    this.unsub = sim.onMessage((t) => this.receive(t));
    this.setConn(true); this.watch();
    sim.send(JSON.stringify({ t: 'hello', v: 2, client: 'kw-pi' }));
  }

  connect(url) {
    this.close();
    this.demo = false; this.url = url;
    const open = () => {
      let ws;
      try { ws = new WebSocket(url); } catch { this.retry = setTimeout(open, 2000); return; }
      this.ws = ws;
      ws.onopen = () => { this.setConn(true); this.raw({ t: 'hello', v: 2, client: 'kw-pi' }); };
      ws.onmessage = (e) => this.receive(e.data);
      ws.onclose = () => { this.setConn(false); this.ws = null; this.retry = setTimeout(open, 1500); };
      ws.onerror = () => ws.close();
    };
    open();
    this.watch();
  }

  // ping, and notice a dead ELS: it reports at least once a second, so silence means it is gone
  watch() {
    this.rxAt = Date.now(); clearInterval(this.pingTimer);
    this.pingTimer = setInterval(() => {
      if (this.connected && Date.now() - this.rxAt > 3500) { if (this.ws) this.ws.close(); else this.setConn(false); return; }
      this.raw({ t: 'ping' });
    }, 1000);
  }

  close() {
    clearTimeout(this.retry); clearInterval(this.pingTimer);
    if (this.ws) { this.ws.onclose = null; this.ws.close(); this.ws = null; }
    if (this.unsub) { this.unsub(); this.unsub = null; }
    this.sim = null; this.setConn(false);
  }

  setConn(v) { if (this.connected !== v) { this.connected = v; if (!v) this.st = null; this.fire('conn', v); } }

  receive(text) {
    let m;
    this.rxAt = Date.now(); if (this.sim && !this.connected) this.setConn(true);
    try { m = JSON.parse(text); } catch { return; }
    if (m.t === 'st') { this.st = m; this.fire('status', m); return; }
    if (m.t === 'key') { this.fire('key', m.k); return; }
    if ((m.t === 'ok' || m.t === 'err' || m.t === 'progs') && this.waiting.has(m.id)) {
      const w = this.waiting.get(m.id); this.waiting.delete(m.id); clearTimeout(w.timer);
      if (m.t === 'err') w.reject(new Error(m.msg)); else w.resolve(m);
    }
    if (m.t === 'progs') this.fire('progs', m);
  }

  raw(obj) {
    const s = JSON.stringify(obj);
    if (this.sim) this.sim.send(s);
    else if (this.ws && this.ws.readyState === 1) this.ws.send(s);
    else return false;
    return true;
  }

  cmd(obj, timeout = 3000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.waiting.delete(id); reject(new Error('no answer from ELS')); }, timeout);
      this.waiting.set(id, { resolve, reject, timer });
      if (!this.raw({ ...obj, id })) { clearTimeout(timer); this.waiting.delete(id); reject(new Error('ELS not connected')); }
    });
  }

  // commands
  act(code, press = true) { if (code === B.ON) return Promise.reject(new Error('START only on the machine')); return this.cmd({ t: 'act', code, press }); }
  tap(code) { return this.act(code, true).then(() => this.act(code, false)); }
  stop() { return this.cmd({ t: 'stop' }); }
  num(value) { return this.cmd({ t: 'num', value }); }
  numRaw(raw) { return this.cmd({ t: 'num', raw }); }
  guideX(dia) { return this.cmd({ t: 'guide', axis: 'x', dia }); }
  guideXPos(pos) { return this.cmd({ t: 'guide', axis: 'x', pos }); }
  guideZ(pos) { return this.cmd({ t: 'guide', axis: 'z', pos }); }
  clearGuide() { return this.cmd({ t: 'guide', axis: null }); }
  stopSet(axis, side, pos, here = false) { return this.cmd(pos === null || pos === undefined ? { t: 'stopset', axis, side } : { t: 'stopset', axis, side, pos, ...(here ? { here: true } : {}) }); }   // here: the tool stands there, the place stays after a new zero; typed: the number stays
  code(n) { return this.cmd({ t: 'act', code: n, press: true }); }   // buttons of the KW screens (342 new part, 343 one more pass, ...)
  pos(axis, pos) { return this.cmd({ t: 'pos', axis, pos }); }   // this place has this position; X: radius with sign
  setup(o) { return this.cmd({ t: 'setup', ...(this.material ? { material: this.material() } : {}), ...o }); }   // whole cycle: mode, pitch, starts, passes, aux, pick, zr, zl, xo, xi; the material (steel | alu) goes with it for the depth guard, still = Ø that is still on a cone
  pbp(o) { return this.cmd({ t: 'pbp', ...o }); }                                      // PASS BY PASS: { on } and / or { take } (Ø of the next pass, Face: mm, Thread: 0 = the ELS suggests)
  away() { return this.code(1291); }                                                   // TOOL AWAY / BACK TO CUT: while it cuts it goes at once, standing it only asks (START answers)
  deepOk() { return this.cmd({ t: 'deepok' }); }                                       // after "too deep": the passes (CUTOFF: the peck) that the ELS asked for
  passLimit(o) { return this.cmd({ t: 'passlimit', ...o }); }                          // { steel, alu }: most Ø per pass, 0.2 to 20
  limit(which, o = { here: true }) { return this.cmd({ t: 'limit', which, ...o }); }   // chuck | tail | xout: { here:true } | { pos } | { clear:true }
  limitOk() { return this.cmd({ t: 'limitok' }); }                                    // after switching on: the limits are still right
  czero() { return this.cmd({ t: 'czero' }); }
  select(name) { return this.cmd({ t: 'select', name }); }
  toolIn(name, tool) { return this.cmd({ t: 'toolin', name, tool }); }                  // the tool of the first pause of this program is in and touched ('' = no). The ELS checks it and drops it itself
  progs() { return this.cmd({ t: 'progs' }); }
  progDel(name) { return this.cmd({ t: 'progdel', name }); }
  kbd(capture) { return this.cmd({ t: 'kbd', capture }); }
  screen(ui) { return this.cmd({ t: 'ui', screen: ui }); }

  get idle() { return !!(this.st && this.st.idle && !this.st.on); }

  // program upload in chunks, refused unless the ELS is idle; aborts if it starts working meanwhile
  async upload(name, gcode, onProgress = () => {}) {
    if (!this.connected) throw new Error('ELS not connected');
    if (!this.idle) throw new Error('ELS is working: programs are sent only while it is stopped');
    const enc = new TextEncoder();
    const parts = [];
    for (let i = 0; i < gcode.length; i += CHUNK) parts.push(gcode.slice(i, i + CHUNK));
    await this.cmd({ t: 'prog', name, part: 'begin', size: enc.encode(gcode).length });
    for (let i = 0; i < parts.length; i++) {
      if (!this.st || this.st.on) throw new Error('ELS started working: upload stopped');
      await this.cmd({ t: 'prog', part: 'data', gcode: parts[i] }, 5000);
      onProgress((i + 1) / parts.length);
    }
    await this.cmd({ t: 'prog', part: 'end' }, 8000);
    return true;
  }
}
