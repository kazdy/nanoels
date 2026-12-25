// KW ELS mockup: one simulated H5 drives the Nextion (JS port of the firmware UI), the physical panel, the Pi app
// (in an iframe, talking protocol v2 over postMessage like over the WebSocket) and a 3D lathe.
import { H5Sim, B } from 'kw/h5sim.js';
import { KwUi, NextionCanvas, stateFromStatus, KW } from './kwui.js';
import { Machine3D } from 'kw/machine3d.js';
import { StockModel } from 'kw/stock.js';
import { watchKeys, joyKeys } from 'kw/keyjoy.js';

{
  const $ = (s) => document.querySelector(s);
  let levers = { auto: true, carriage: false };      // the levers keep their place when the lathe is started again
  let sim, last = null, lastText = '', piOn = true, piReady = false;

  // ---------------------------------------------------------------- Pi app (iframe) and its link to the H5
  const frame = $('#piFrame'), scr = $('#piScr');
  const fit = () => { frame.style.transform = `scale(${scr.clientWidth / 1280})`; };
  const roFit = new ResizeObserver(fit); roFit.observe(scr);
  window.addEventListener('message', (e) => {
    if (e.source !== frame.contentWindow || !e.data) return;
    if (e.data.kwReady) { piReady = true; if (lastText) frame.contentWindow.postMessage({ kwH5: lastText }, '*'); flushPi(); }
    if (e.data.kwPi && piOn) sim.send(e.data.kwPi);
    if (e.data.kwKey) keyJoy(e.data.kwKey);                       // an arrow or Shift seen inside the Pi app
  });
  let piQueue = [];
  const piCmd = (cmd, args = {}) => { piQueue.push({ kwCmd: cmd, ...args }); flushPi(); };
  function flushPi() { if (!piReady) return; for (const m of piQueue) frame.contentWindow.postMessage(m, '*'); piQueue = []; }
  function loadPi() { piReady = false; frame.src = `${document.body.dataset.app}?embed=1&view=run`; }

  // ---------------------------------------------------------------- Nextion
  const nxCv = $('#nx'), painter = new NextionCanvas(nxCv);
  const ui = new KwUi((cmd) => painter.run(cmd));
  const nxState = () => last && stateFromStatus(last, { piConnected: piOn });
  const nxDraw = () => { const s = nxState(); $('#nxBox').classList.toggle('dead', !sim.power); if (s && sim.power) { ui.render(s); if (ui.takeAction) for (let c; (c = ui.takeAction());) nxAct({ code: c, press: true }); } };
  const nxXY = (e) => { const r = nxCv.getBoundingClientRect(); return [(e.clientX - r.left) * 800 / r.width, (e.clientY - r.top) * 480 / r.height]; };
  function nxAct(r) {
    if (!r.code) return;
    if (r.code <= 255 || r.code === KW.NUM_CANCEL || r.code === KW.GUIDE_CLEAR) sim.panel(r.code, r.press);
    else if ((r.code >= KW.FIELD_SET && r.code < 1000) || (r.code > 1200 && r.code <= 1274) || [297, 299, 300, 309].includes(r.code)) { if (r.press) sim.screenAction(r.code); }
    else if (r.code === KW.UI_CLASSIC && r.press) toastNx('Classic h5.tft screen: on the real Nextion only');
  }
  nxCv.addEventListener('pointerdown', (e) => { nxCv.setPointerCapture(e.pointerId); nxAct(ui.touch(...nxXY(e), true)); nxDraw(); });
  nxCv.addEventListener('pointerup', (e) => { nxAct(ui.touch(...nxXY(e), false)); nxDraw(); });
  function toastNx(t) { painter.run(`xstr 8,410,784,62,1,65535,${0x3166},1,1,1,"${t}"`); setTimeout(() => { ui.full = true; nxDraw(); }, 1800); }

  // ---------------------------------------------------------------- 3D lathe
  // the same model the Pi app's Dry run uses: Fusion lathe, Foremka toolpost base, Multifix
  const m3 = new Machine3D($('#c3d'), { panel: true });
  const TOOLS = { 3: { kind: 'groove', width: 2, reach: 20 }, 4: { kind: 'thread' }, 6: { kind: 'mill', dia: 4 }, 7: { kind: 'drill', dia: 5 }, 8: { kind: 'mill', dia: 6 } };
  const lathe = {
    ok: m3.ok, model: null, tool: {}, key: '', meshAt: 0, cut: false,
    frame: (v) => m3.frame(v),
    stock({ d, len }) {
      const setup = { hold: '3jaw', stockD: d, stockLen: len + 30, stickOut: len, allowance: 1 };
      m3.setSetup(setup); this.model = new StockModel({ d, len: m3.S ? m3.S.stockModelLen : len }, { faceStock: 1 });
      if (!this.key) { this.key = 'turn'; m3.setTool({ kind: 'turn' }); }
      m3.setStock(this.model);
    },
    update(st) {
      if (!this.model) return;
      const tm = /\bT(\d+)\b/.exec(st.paused ? sim.pauseMsg || '' : ''); if (tm) this.tool = TOOLS[tm[1]] || { kind: 'turn' };
      const lm = /live tool (axial|radial)/i.exec(st.paused ? sim.pauseMsg || '' : ''); if (lm) this.liveDir = lm[1].toLowerCase();
      const live = st.sim && st.sim.live ? this.liveDir || 'radial' : null, key = `${this.tool.kind}|${live}`;
      if (key !== this.key) { this.key = key; m3.setTool(this.tool, live); }
      const cuts = st.rpm > 5 || live, d = 2 * Math.abs(st.x.pos);
      const L = this.model.last;
      if (!L || Math.abs(L.d - d) > 1e-4 || Math.abs(L.z - st.z.pos) > 1e-4) {
        this.model.apply({ k: cuts ? 'G1' : 'G0', d, z: st.z.pos, live, c: st.c || 0, tk: this.tool.kind === 'groove' ? 'groove' : 'turn', tw: this.tool.width, td: this.tool.dia });
        this.cut = this.cut || cuts;
      }
      const now = performance.now();
      if (this.cut && now - this.meshAt > 150) { this.cut = false; this.meshAt = now; m3.setStock(this.model); }
      m3.setPose({ x: st.x.pos, z: st.z.pos, angle: st.angle });
    },
  };
  if (!lathe.ok) $('#view3d').append(Object.assign(document.createElement('div'), { className: 'nogl', textContent: '3D needs WebGL' }));
  document.querySelectorAll('.bar [data-v]').forEach((b) => b.addEventListener('click', () => lathe.frame(b.dataset.v)));
  const setStock = (v) => { const [d, len] = v.split('x').map(Number); lathe.stock({ d, len }); $('#stockSel').value = v; };
  $('#stockSel').addEventListener('change', (e) => setStock(e.target.value));
  $('#speedSel').addEventListener('change', (e) => { sim.speed = +e.target.value; });
  const ro = $('#ro');
  function readout(st) {
    const sp = st.sp || {};
    ro.innerHTML = '';
    for (const [k, v] of [['Ø', (2 * Math.abs(st.x.pos)).toFixed(3)], ['Z', st.z.pos.toFixed(3)], ['rpm', String(st.rpm)], ['C', `${(st.c ?? 0).toFixed(1)}°`]].concat(sp.prog ? [['override', `${sp.ov}%`]] : [])) {
      const s = document.createElement('span'), i = document.createElement('i'); i.textContent = k; s.append(i, v); ro.append(s);
    }
  }

  // ---------------------------------------------------------------- simulator
  function boot() {
    if (sim) sim.close();
    keyJoy({ release: true });
    sim = new H5Sim({ speed: +$('#speedSel').value, programs: [] });
    sim.setMode(levers.auto ? 'auto' : 'manual'); sim.setCarriage(levers.carriage);
    sim.send(JSON.stringify({ t: 'scales', x: 200, z: 200, sep: true }));      // glass scales on both slides: the cranks and the open half nut are known to the ELS
    nutOpen = false; $('#nutLever').classList.remove('on'); $('#nutLever').setAttribute('aria-checked', 'false'); $('#nutS').textContent = 'closed';
    sim.setSpindleSwitch(0); sim.setPot(0.35);
    sim.fieldFor = () => { const s = nxState(); return s ? ui.field(s) : 0; };   // # on the keypad: into the field the Nextion asks for
    sim.onMessage((text) => {
      if (piOn && piReady && sim.power) frame.contentWindow.postMessage({ kwH5: text }, '*');
      if (text.startsWith('{"t":"st"')) { lastText = text; last = JSON.parse(text); onStatus(last); }
    });
    syncPanel();
  }
  let lastDraw = 0;
  function onStatus(st) {
    lathe.update(st);
    const now = performance.now();
    if (now - lastDraw > 40) { lastDraw = now; nxDraw(); readout(st); }
    $('#start').classList.toggle('lit', st.on && !st.paused);
    $('#pause').classList.toggle('lit', !!st.paused);
    $('#lock').classList.toggle('lit', !!(st.sim && st.sim.lock));
  }

  // ---------------------------------------------------------------- physical panel
  const kp = $('#kp');
  for (const k of ['1', '2', '3', 'A', '4', '5', '6', 'B', '7', '8', '9', 'C', '*', '0', '#', 'D']) {
    const b = document.createElement('button'); b.textContent = k; if (/[A-D]/.test(k)) b.className = 'l';
    b.setAttribute('aria-label', `Keypad ${k}`); b.addEventListener('click', () => sim.keypad(k)); kp.append(b);
  }
  $('#start').addEventListener('click', () => sim.panel(B.ON));
  $('#cstop').addEventListener('click', () => sim.panel(B.OFF));
  $('#pause').addEventListener('click', () => sim.feedHold());
  let estopDown = false;
  $('#estop').addEventListener('click', () => { estopDown = !estopDown; $('#estop').classList.toggle('down', estopDown); if (estopDown) sim.setEstop(true); });
  $('#reset').addEventListener('click', () => { if (!estopDown) sim.machineReset(); });
  const fr = $('#fr');
  const setFR = (v) => { sim.setSpindleSwitch(v); fr.querySelectorAll('button').forEach((b) => { b.classList.toggle('on', +b.dataset.v === v); b.setAttribute('aria-checked', +b.dataset.v === v); }); };
  fr.querySelectorAll('button').forEach((b) => { b.setAttribute('role', 'radio'); b.addEventListener('click', () => setFR(+b.dataset.v)); });
  $('#spStop').addEventListener('click', () => sim.spindleStop());
  const hold = (el, on, off) => { el.addEventListener('pointerdown', (e) => { el.setPointerCapture(e.pointerId); el.classList.add('held'); on(); });
    for (const ev of ['pointerup', 'pointercancel']) el.addEventListener(ev, () => { el.classList.remove('held'); off(); }); };
  const jogTo = (v) => { sim.setSpindleJog(v); $('#jog').querySelectorAll('button').forEach((b) => b.classList.toggle('on', +b.dataset.v === v)); };
  for (const b of $('#jog').querySelectorAll('button')) if (+b.dataset.v) hold(b, () => jogTo(+b.dataset.v), () => jogTo(0));
  let locked = false;
  $('#lock').addEventListener('click', () => { locked = !locked; sim.setSpindleLock(locked); });
  const setAuto = (on) => { sim.setSpindleAuto(on); $('#mode').classList.toggle('on', on); $('#mode').setAttribute('aria-checked', on); $('#modeA').classList.toggle('on', on); $('#modeM').classList.toggle('on', !on); };
  $('#mode').addEventListener('click', () => setAuto(!sim.spAuto));
  document.querySelectorAll('#joy [data-k]').forEach((b) => hold(b, () => sim.panel(+b.dataset.k, true), () => sim.panel(+b.dataset.k, false)));
  // arrow keys = the joystick, Shift = 4x (the Pi app sends what it sees in its frame); the last arrow wins, a release gives back the one still held
  const keyJoy = joyKeys((code, mul, prev) => {
    if (code !== prev) {
      if (prev) sim.panel(prev, false);
      document.querySelectorAll('#joy [data-k]').forEach((b) => b.classList.toggle('held', +b.dataset.k === code));
      if (!code) { sim.jogMul = 1; return; }
      sim.jogMul = mul; sim.panel(code, true);
    } else if (code) sim.jogMul = mul;
  });
  watchKeys(document, keyJoy);
  const tg6 = $('#tg6');
  {      // MODE, beside CYCLE; up = AUTO (cycles and programs), down = MANUAL (DRO and feeding by hand)
    const b = $('#modesw'), a = $('#mdA'), m = $('#mdM'), put = (auto) => { levers.auto = auto; if (sim) sim.setMode(auto ? 'auto' : 'manual'); b.classList.toggle('on', auto); b.setAttribute('aria-checked', auto); a.classList.toggle('on', auto); m.classList.toggle('on', !auto); };
    b.addEventListener('click', () => put(!levers.auto)); put(true);
  }
  for (const name of ['Carriage Lock', 'MQL', 'spare', 'spare', 'spare']) {
    const w = document.createElement('div'); w.className = 'ctl';
    const b = document.createElement('button'); b.className = 'tog'; b.setAttribute('aria-label', name); b.addEventListener('click', () => { b.classList.toggle('on'); if (name === 'Carriage Lock') { levers.carriage = b.classList.contains('on'); if (sim) sim.setCarriage(levers.carriage); } if (name === 'spare') b.classList.remove('on'); });
    const l = document.createElement('div'); l.className = 'lbl'; l.textContent = name; w.append(b, l); tg6.append(w);
  }
  // SPEED knob: drag up/down, wheel or arrow keys; 270° of travel
  const knob = $('#knob');
  const showKnob = () => { knob.style.setProperty('--a', `${-135 + sim.pot * 270}deg`); knob.setAttribute('aria-valuenow', Math.round(sim.pot * 100)); };
  let kd = null;
  knob.addEventListener('pointerdown', (e) => { knob.setPointerCapture(e.pointerId); kd = { y: e.clientY, p: sim.pot }; });
  knob.addEventListener('pointermove', (e) => { if (!kd) return; sim.setPot(kd.p + (kd.y - e.clientY) / 220); showKnob(); });
  knob.addEventListener('pointerup', () => { kd = null; });
  knob.addEventListener('wheel', (e) => { e.preventDefault(); sim.setPot(sim.pot - Math.sign(e.deltaY) * 0.03); showKnob(); }, { passive: false });
  knob.addEventListener('keydown', (e) => { const d = { ArrowUp: 0.03, ArrowRight: 0.03, ArrowDown: -0.03, ArrowLeft: -0.03 }[e.key]; if (d) { e.preventDefault(); sim.setPot(sim.pot + d); showKnob(); } });
  function syncPanel() { setAuto(true); setEls(true); showKnob(); setFR(sim.spinSwitch); estopDown = false; $('#estop').classList.remove('down'); locked = false; }

  // ---------------------------------------------------------------- hands: the cranks of X and Z and the half nut lever (the simulator moves a slide only when its servo is off or the nut is open)
  let nutOpen = false;
  const crankSay = (ax, ok) => { const el = $(`#crank${ax.toUpperCase()}s`); el.textContent = ok ? 'turning' : `${ax.toUpperCase()} held by the servo`; el.classList.toggle('warn', !ok); };
  for (const [id, ax, sign] of [['crankXm', 'x', -1], ['crankXp', 'x', 1], ['crankZm', 'z', -1], ['crankZp', 'z', 1]]) {
    let timer = 0;
    const stop = () => { clearInterval(timer); timer = 0; $(`#${id}`).classList.remove('held'); const el = $(`#crank${ax.toUpperCase()}s`); if (!el.classList.contains('warn')) el.textContent = 'free'; setTimeout(() => { el.classList.remove('warn'); if (!timer) el.textContent = 'free'; }, 2500); };      // a refusal stays visible a moment
    $(`#${id}`).addEventListener('pointerdown', (e) => { $(`#${id}`).setPointerCapture(e.pointerId); $(`#${id}`).classList.add('held'); timer = setInterval(() => crankSay(ax, sim.hand(ax, sign * (ax === 'x' ? 0.25 : 0.5))), 100); });      // X: 2.5 mm/s of radius, Z: 5 mm/s
    for (const ev of ['pointerup', 'pointercancel']) $(`#${id}`).addEventListener(ev, stop);
  }
  $('#nutLever').addEventListener('click', () => { nutOpen = !nutOpen; sim.setNut(nutOpen); $('#nutLever').classList.toggle('on', nutOpen); $('#nutLever').setAttribute('aria-checked', String(nutOpen)); $('#nutS').textContent = nutOpen ? 'open' : 'closed'; });

  // ---------------------------------------------------------------- ELS power (what is left when the ESP32 dies)
  const elsBtn = $('#elsPower');
  function setEls(on) { sim.setPower(on); elsBtn.textContent = on ? 'ELS: on' : 'ELS: dead'; elsBtn.classList.toggle('on', !on); if (on) { ui.full = true; ui.page = 0; } nxDraw(); }
  elsBtn.addEventListener('click', () => setEls(!sim.power));

  // ---------------------------------------------------------------- Pi power
  const piBtn = $('#piPower');
  function setPi(on) {
    piOn = on; piBtn.textContent = on ? 'Pi: on' : 'Pi: unplugged'; piBtn.classList.toggle('on', !on);
    $('#piDev').classList.toggle('unplugged', !on);
    if (!on) { sim.kbd = 'els'; sim.held = null; frame.src = 'about:blank'; piReady = false; } else loadPi();
    ui.full = true; nxDraw();
  }
  piBtn.addEventListener('click', () => setPi(!piOn));
  $('#resetAll').addEventListener('click', () => { boot(); setStock('30x60'); if (!piOn) setPi(true); else loadPi(); lathe.frame('overview'); });

  // ---------------------------------------------------------------- guided tour
  // a demo stops by itself when another step starts
  let demo = 0;
  const wait = (ms) => { const id = demo; return new Promise((r) => setTimeout(() => { if (id === demo) r(); }, ms)); };
  const play = (s) => { demo++; sim.held = null; if (s && s.run) s.run(); };
  const press = async (code, ms) => { sim.panel(code, true); await wait(ms); sim.panel(code, false); };
  const nxTap = async (x, y) => { nxAct(ui.touch(x, y, true)); nxDraw(); await wait(160); nxAct(ui.touch(x, y, false)); nxDraw(); };
  // what the operator does: pick a direction, press RESET
  const spinOn = (d = 1) => { if (sim.spinSwitch !== d) setFR(d); if (sim.estop) sim.machineReset(); if (!sim.spRun) sim.machineReset(); };
  const clearStops = () => sim.screenAction(330);
  // clean bar, spindle running, tool in front of it
  const fresh = (x = -16, z = -1) => { sim.speed = +$("#speedSel").value; jogTo(0); if (!sim.power) setEls(true); if (!sim.spAuto) setAuto(true); sim.panel(B.OFF); setStock('30x60'); sim.guide = null; sim.num = null; sim.x = x; sim.z = z; sim.shiftOrigin('x', x); sim.shiftOrigin('z', z); spinOn(); if (sim.pot < 0.3) { sim.setPot(0.4); showKnob(); } lathe.frame('tool'); };
  const fast = (on = true) => { sim.speed = on ? 40 : +$('#speedSel').value; };
  const type = async (t) => { for (const k of t) { sim.keypad(k); await wait(420); } await wait(500); };
  const job = async (code) => { sim.panel(code, true); await wait(500); clearStops(); await wait(400); };
  const turned = async () => { fresh(-15, 0); piCmd('go', { view: 'lathe' }); await job(98); sim.screenAction(327); await wait(900); await type('40#'); await type('24#'); await wait(900); fast(); await twice(); await wait(400); };
  const twice = async () => { sim.panel(B.ON); await wait(1500); sim.panel(B.ON); };
  // a short lathe post output with things the ELS has to convert or refuse
  const CAM_SAMPLE = ['%', 'O1001 (BUSHING)', 'G21 G90 G18 G99', 'G50 S1800', 'T0101 (OD ROUGH)', 'G96 S140 M3', 'G0 X34. Z2.', 'M8', 'G1 X26. F0.18', 'G1 Z-24.',
    'G2 X30. Z-26. R2. F0.12', 'G1 X34.', 'G0 Z2.', 'G1 X22. F0.18', 'G1 Z-14.', 'G1 X27.', 'G0 X34. Z2.', 'M9', 'M5', 'M30', '%'].join('\n');
  const STEPS = [
    { t: 'One lathe, three places to work', at: '#stage', p: 'The ELS is the machine: motion, limits, passes and the programs in its memory. The small screen and the panel are enough for everyday turning. The big screen adds the DRO, drawings, parts, programs and tools. It never starts a movement: START is only on the panel.',
      run: async () => { piCmd('go', { view: 'dro' }); } },
    { t: 'RESET runs the spindle, STOP cuts it', at: '#panel', p: 'RESET and STOP beside SPEED go through the safety relay. Pick F, press RESET and the spindle runs, SPEED sets how fast. STOP cuts it, and turning F/0/R alone never starts it again. JOG springs back to 0 and turns the chuck slowly while you hold it. After an E-STOP the first RESET only switches the machine on.',
      run: async () => { if (!sim.power) setEls(true); if (!sim.spAuto) setAuto(true); if (sim.estop) sim.machineReset(); lathe.frame('tool'); setFR(0); sim.machineReset(); sim.setPot(0.35); showKnob(); await wait(700); setFR(1); await wait(1400); sim.machineReset(); await wait(1500); for (let i = 0; i < 12; i++) { sim.setPot(0.35 + i * 0.012); showKnob(); await wait(60); } await wait(900); sim.spindleStop(); await wait(1400); sim.machineReset(); } },
    { t: 'Zeros and limits: once per job', at: '#pi', p: 'Touch the bar and type its Ø, touch the face, then drive close to the jaws and set the chuck limit. From then on nothing passes that line: not the joystick, not a cycle, not a program. After switching on you are asked once if the limit is still right.',
      run: async () => { fresh(-15, 52); piCmd('go', { view: 'lathe' }); await wait(900); sim.screenAction(370); } },
    { t: 'DRO: just turn, it shows the rest', at: '#pi', p: 'Add points where the tool stands or type them. They join into the line of your part. Then drive as you like: the digits show where you are, the line below how much is left, the metal disappears behind the tool. Tap a point and it counts down to it.',
      run: async () => { fresh(-17, -3); piCmd('go', { view: 'dro' }); await wait(700); piCmd('points', { bar: 30, list: [[20, 0], [20, 12], [24, 20], [24, 34]] }); await wait(1200);
        for (const [ax, to] of [['x', -13], ['z', 33], ['x', -16], ['z', -2], ['x', -10.4], ['z', 11.5]]) { while (Math.abs(to - sim[ax]) > 0.004 && !sim.on && STEPS[step] && /^DRO/.test(STEPS[step].t)) { const d = to - sim[ax]; sim[ax] += Math.sign(d) * Math.min(Math.abs(d), 0.12); await wait(16); } await wait(350); } } },
    { t: 'Turn to size: drive there, press one button', at: '#nxBox', p: 'The small screen says where to go and has one big blue button. Start corner here, end at 40, end Ø 24. Then the same button is START: the first press asks, the second one cuts. The big screen draws every pass.',
      run: async () => { await turned(); } },
    { t: 'Done? Measure it', at: '#nxBox', p: 'After the last pass the screen asks what you measured. Type it: the zero is corrected, the wanted Ø stays, and one pass is left for the rest. No sums, no second set-up.',
      run: async () => { if (!sim.on && sim.end !== 'done') await turned(); fast(); for (let i = 0; i < 100 && sim.on; i++) await wait(300); fast(false); await wait(900); await type('24.06'); sim.screenAction(348); } },
    { t: 'Threads: pick M10, the numbers follow', at: '#nxBox', p: 'The size sets the pitch, both diameters and the passes, and says how thick the bar must be first. Left hand, inside, UN and G threads and several starts are one tap away.',
      run: async () => { sim.panel(B.OFF); fresh(-8, -4); piCmd('go', { view: 'lathe' }); await job(102); sim.screenAction(417); await wait(1200); sim.screenAction(321); await wait(1000); await type('19#'); } },
    { t: 'Part: shape, check, send', at: '#pi', p: 'Build the part from operations, tap the sizes on the drawing. Speeds, feeds and passes come from the material, the tool and the 1 kW spindle. Check plays it on a model of this lathe and looks for hits. Send gives it to the ELS.',
      run: async () => { piCmd('template', { id: 'shaft-thread', view: 'part' }); await wait(2600); piCmd('dryrun', { id: 'shaft-thread' }); } },
    { t: 'The program runs the spindle', at: '#pi', p: 'A program switches the spindle on, sets its speed and stops it. RESET is needed only once, for the permit. SPEED is a correction from 50 to 150 %. At a tool change it waits and shows the tool and the steps. The part is drawn live, from the side or in 3D.',
      run: async () => { sim.panel(B.OFF); fresh(-17, 3); piCmd('template', { id: 'shaft-thread', view: 'lathe' }); await wait(400); piCmd('send'); await wait(2600); await twice(); } },
    { t: '0.01 too big? Run it again', at: '#pi', p: 'In Program tap an operation, tap the size and type what you measured. The ELS repeats the last pass, only this operation or everything from here, with the correction. Keep it for the next parts if you like. The program itself stays as it is.',
      run: async () => { sim.panel(B.OFF); piCmd('go', { view: 'lathe' }); piCmd('again', { op: 2 }); } },
    { t: 'Tools as they look', at: '#pi', p: 'Holders, brazed and HSS tools from a standard library, with the inserts that fit them. The tailstock has its own drills, taps and centres. Touch a tool off once, and it can come and go.',
      run: async () => { piCmd('go', { view: 'tools' }); } },
    { t: 'Pull the big screen’s plug', at: '#panel', p: 'The small screen, the panel and the programs in the ELS keep working. E-STOP stops everything.',
      run: async () => { sim.panel(B.OFF); setPi(false); } },
    { t: 'And if the ELS itself dies?', at: '#spMode', p: 'Put SPINDLE on BYPASS: SPEED, F/0/R, RESET, STOP and E-STOP work straight on the drive, through relays, by the same rules. You can still turn by hand.',
      run: async () => { setPi(true); fresh(); await wait(1200); setEls(false); await wait(2400); setAuto(false); sim.setPot(0.15); showKnob(); if (!sim.spinSwitch) setFR(1); await wait(1200); sim.machineReset(); await wait(900); for (let i = 0; i < 12; i++) { sim.setPot(0.15 + i * 0.012); showKnob(); await wait(60); } } },
  ];
  let step = -1;
  const tour = $('#tour');
  function spot(sel) { document.querySelectorAll('.focus').forEach((e) => e.classList.remove('focus')); const el = document.querySelector(sel); if (el) { el.classList.add('focus'); el.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); } }
  const showLathe = () => $('#view3d').scrollIntoView({ block: 'nearest', behavior: 'auto' });
  function show(i) {
    step = Math.max(0, Math.min(STEPS.length - 1, i));
    const s = STEPS[step];
    $('#tourN').textContent = `${step + 1} / ${STEPS.length}`; $('#tourT').textContent = s.t; $('#tourP').textContent = s.p;
    $('#tourDo').hidden = !s.run; $('#tourPrev').disabled = step === 0; $('#tourNext').textContent = step === STEPS.length - 1 ? 'Finish' : 'Next';
    document.documentElement.style.setProperty('--tour', `${tour.hidden ? 8 : tour.offsetHeight + 16}px`);
    spot(s.at);
    if (s.see3d) showLathe();
    play(s);
  }
  $('#tourBtn').addEventListener('click', () => { tour.hidden = false; show(0); });
  $('#tourNext').addEventListener('click', () => { if (step === STEPS.length - 1) { tour.hidden = true; spot('none'); } else show(step + 1); });
  $('#tourPrev').addEventListener('click', () => show(step - 1));
  $('#tourDo').addEventListener('click', () => { play(STEPS[step]); });
  $('#tourClose').addEventListener('click', () => { demo++; tour.hidden = true; spot('none'); });

  boot();
  setStock('30x60');
  lathe.frame('overview');
  loadPi();
  window.kwMock = { get sim() { return sim; }, lathe, ui, show, piCmd, setPi };
}
