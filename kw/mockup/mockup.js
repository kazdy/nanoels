// KW ELS mockup: one simulated H5 drives the Nextion (JS port of the firmware UI), the physical panel, the Pi app
// (in an iframe, talking protocol v2 over postMessage like over the WebSocket) and a 3D lathe.
import { H5Sim, B } from 'kw/h5sim.js';
import { KwUi, NextionCanvas, stateFromStatus, KW } from './kwui.js';
import { Machine3D } from 'kw/machine3d.js';
import { StockModel } from 'kw/stock.js';

{
  const $ = (s) => document.querySelector(s);
  let sim, last = null, lastText = '', piOn = true, piReady = false;

  // ---------------------------------------------------------------- Pi app (iframe) and its link to the H5
  const frame = $('#piFrame'), scr = $('#piScr');
  const fit = () => { frame.style.transform = `scale(${scr.clientWidth / 1280})`; };
  const roFit = new ResizeObserver(fit); roFit.observe(scr);
  window.addEventListener('message', (e) => {
    if (e.source !== frame.contentWindow || !e.data) return;
    if (e.data.kwReady) { piReady = true; if (lastText) frame.contentWindow.postMessage({ kwH5: lastText }, '*'); flushPi(); }
    if (e.data.kwPi && piOn) sim.send(e.data.kwPi);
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
    else if (r.code >= KW.FIELD_SET && r.code < 1000) { if (r.press) sim.screenAction(r.code); }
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
    sim = new H5Sim({ speed: +$('#speedSel').value, programs: [] });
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
  const tg6 = $('#tg6');
  for (const name of ['Carriage Lock', 'MQL', 'spare', 'spare', 'spare', 'spare']) {
    const w = document.createElement('div'); w.className = 'ctl';
    const b = document.createElement('button'); b.className = 'tog'; b.setAttribute('aria-label', name); b.addEventListener('click', () => b.classList.toggle('on'));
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
  const fresh = () => { jogTo(0); if (!sim.power) setEls(true); if (!sim.spAuto) setAuto(true); sim.panel(B.OFF); setStock('30x60'); sim.guide = null; sim.num = null; clearStops(); sim.x = -16; sim.z = -1; spinOn(); if (sim.pot < 0.3) { sim.setPot(0.4); showKnob(); } lathe.frame('tool'); };
  // a short lathe post output with things the ELS has to convert or refuse
  const CAM_SAMPLE = ['%', 'O1001 (BUSHING)', 'G21 G90 G18 G99', 'G50 S1800', 'T0101 (OD ROUGH)', 'G96 S140 M3', 'G0 X34. Z2.', 'M8', 'G1 X26. F0.18', 'G1 Z-24.',
    'G2 X30. Z-26. R2. F0.12', 'G1 X34.', 'G0 Z2.', 'G1 X22. F0.18', 'G1 Z-14.', 'G1 X27.', 'G0 X34. Z2.', 'M9', 'M5', 'M30', '%'].join('\n');
  const STEPS = [
    { t: 'Three parts, one machine', at: '#stage', p: 'The H5 controller is the machine: motion, stops, modes, safety and the programs in its memory. The Nextion and the panel are for everyday turning and work without the Pi. The Pi app adds graphics, the part wizard, programs and guidance, and never moves the machine by itself.' },
    { t: 'RESET runs, STOP stops, F/0/R only points', at: '#panel', p: 'RESET and STOP next to SPEED are the hard pair, wired through the safety relay. Pick F or R, press RESET: the spindle runs, SPEED sets how fast. STOP cuts it in hardware, and after that turning F/0/R does nothing until RESET. JOG is a spring switch: hold it left or right and the spindle turns slowly that way, let go and it is back at 0. After an E-STOP the first RESET only arms the machine, the second one runs.',
      run: async () => { if (!sim.power) setEls(true); if (!sim.spAuto) setAuto(true); if (sim.estop) sim.machineReset(); lathe.frame('tool'); setFR(0); sim.machineReset(); sim.setPot(0.35); showKnob(); await wait(700); setFR(1); await wait(1600); sim.machineReset(); await wait(1500); for (let i = 0; i < 12; i++) { sim.setPot(0.35 + i * 0.012); showKnob(); await wait(60); } await wait(900); sim.spindleStop(); await wait(1300); setFR(-1); await wait(1500); setFR(0); sim.machineReset(); await wait(500); for (const d of [1, 0, -1, 0]) { if (step !== 1) { jogTo(0); return; } jogTo(d); await wait(d ? 1500 : 500); } } },
    { t: 'Manual turning with the joystick', at: '#joy', see3d: true, p: 'Hold the joystick: X+ moves the tool toward the centre, ◀Z toward the chuck. With the spindle running the tool takes material off the bar. Hold a direction to try it.',
      run: async () => { fresh(); await press(B.UP, 400); await press(B.LEFT, 2600); await press(B.DOWN, 500); await press(B.RIGHT, 2900); } },
    { t: 'Turn to size: drive there, press one button', at: '#nxBox', p: 'The Nextion says where to go and has one big blue button. Start corner: SET START POINT HERE. End of the cut: drive there or type 48. Final Ø: type 24. Then the same place turns into START, and the ELS makes the passes.',
      run: async () => { fresh(); sim.mode = 4; sim.pitch = 0.2; sim.passes = 3; clearStops(); sim.x = -15.3; sim.z = -2; await wait(1500); await nxTap(632, 430); await wait(1500);
        for (const k of '48#') { sim.keypad(k); await wait(500); } await wait(700); for (const k of '24#') { sim.keypad(k); await wait(500); } await wait(900); $('#view3d').scrollIntoView({ block: 'nearest' }); sim.panel(B.ON); await wait(1300); sim.panel(B.ON); } },
    { t: 'Threads: pick M16 and the numbers are done', at: '#nxBox', p: 'THREAD mode has its own screen. Tap the size: pitch, outside Ø, root Ø and the number of passes are set. What is left is where the thread starts and how long it is. Inch, UNF and G threads, left hand and nuts are one tap away. Feeds work the same way.',
      run: async () => { sim.panel(B.OFF); clearStops(); sim.pick = -1; sim.mode = 7; sim.x = -14; sim.z = -4; await wait(1300); await nxTap(632, 430); await wait(1800); await nxTap(690, 220); await wait(1500); await nxTap(632, 430); await wait(1000); for (const k of '19#') { sim.keypad(k); await wait(500); } } },
    { t: 'DRO: turn the handwheels until it reads zero', at: '#pi', p: 'The big readout works like TouchDRO: ABS and INC per axis, Zero, tap the digits to preset, your own points in a list. Load a part and the list becomes its passes: the digits show how far to go on both axes, the drawing shows where the tool is, the axis stops on size by itself and the next pass comes up. Let the ELS make the passes, or switch to By hand.',
      run: async () => { fresh(); clearStops(); sim.x = -19; sim.z = -6; piCmd('template', { id: 'shaft-thread', view: 'run' }); await wait(300); piCmd('guide', { style: 'hand', step: 1 }); await wait(1800);
        for (const [ax, to] of [['x', -16], ['z', -0.5], ['x', 0]]) { while (Math.abs(to - sim[ax]) > 0.004 && !sim.on && STEPS[step] && /^DRO/.test(STEPS[step].t)) { const d = to - sim[ax]; sim[ax] = sim.clampMove(ax, sim[ax], sim[ax] + Math.sign(d) * Math.min(Math.abs(d), 0.09), Math.sign(d)); await wait(20); } await wait(1100); } } },
    { t: 'Create: draw the part, the app writes the program', at: '#pi', p: 'Operations from a palette, a contour you drag, feeds and speeds worked out from the material, tool and the 1 kW spindle. Live-tool work (hex, holes, keyways) with C indexing. Section, 3D and a simulation that removes material.',
      run: async () => { piCmd('template', { id: 'hex-bolt', view: 'create', mode: '3d' }); } },
    { t: 'Dry run: will it hit anything?', at: '#pi', p: 'Before sending, play the G-code on a model of this lathe: 3-jaw, 4-jaw, faceplate or between centres, your bar size and how far it sticks out. Here only 35 mm is out of the jaws, so the tool runs into them: the list names the line, the 3D shows the place. Change "Out of the jaws" to 65 and it runs clean.',
      run: async () => { piCmd('dryrun', { id: 'shaft-thread', setup: { hold: '3jaw', stickOut: 35, tailstock: false } }); } },
    { t: 'Send to the ELS, start on the machine', at: '#pi', p: 'Programs go to the ELS only while it is stopped, and it runs them from its own memory. The Pi cannot press START: on the machine, START confirms the program, START again runs it. START, PAUSE and STOP in the CYCLE row are for the program only; the spindle has its own RESET and STOP.',
      run: async () => { sim.panel(B.OFF); clearStops(); setStock('30x60'); sim.x = -17; sim.z = -3; spinOn(); piCmd('template', { id: 'shaft-thread', view: 'run' }); await wait(300); piCmd('send'); await wait(2500); spot('#start'); } },
    { t: 'In a program the knob scales speed and feed', at: '#knob', see3d: true, p: 'While G-code runs, SPEED scales the speeds and the feeds of the program together: where the knob stood at the start is 100 %, full up 150 %, full down 50 %. Rapids stay as they are and a thread holds its speed. The red STOP cuts the spindle and the axes wait: RESET runs the spindle again, cycle START goes on with the program. At each tool change the program pauses (M0) until START; here the tour confirms for you.',
      run: async () => { for (let i = 0; i < 5 && !(sim.on && sim.run && !sim.paused); i++) { sim.panel(B.ON); await wait(400); } lathe.frame('tool');
        // M0 at each tool change: confirm on the machine, as the operator would
        for (let i = 0; i < 40 && STEPS[step] && STEPS[step].at === '#knob'; i++) { await wait(700); if (sim.paused && !/hold|^Spindle stopped$/i.test(sim.pauseMsg)) sim.panel(B.ON); } } },
    { t: 'CAM import with an honest report', at: '#pi', p: 'G-code from Fusion or another CAM, from a USB stick or uploaded. The app converts what the H5 can run and lists what it changed, removed, or cannot run (canned cycles, tool nose compensation).',
      run: async () => piCmd('import', { name: 'bushing-from-cam.nc', text: CAM_SAMPLE }) },
    { t: 'Tools, machine, known limits, local AI', at: '#pi', p: 'The tool magazine is what the wizard and the assistant choose from. Machine lists the limits by design: two axes plus C, no Y, no canned cycles, straight threads, a light 1 kW spindle. Local AI downloads only when you press Download.',
      run: async () => piCmd('go', { view: 'machine' }) },
    { t: 'The assistant', at: '#pi', p: 'Claude (online) or a small local model on the Pi: speeds and feeds for your material and diameter, which insert to mount, building a program in Create. It cannot move the machine; sending a program needs your OK. Here it answers from the offline cutting data.',
      run: async () => piCmd('assist', { open: true, text: 'C45, Ø125 OD: speeds and feeds?' }) },
    { t: 'Pull the Pi’s plug', at: '#panel', p: 'Unplug the Pi: the Nextion, the panel, the knob and the program already on the ELS keep working. E-STOP stops everything; release it and press RESET.',
      run: async () => { piCmd('assist', { open: false }); await wait(200); setPi(false); } },
    { t: 'And if the ELS itself dies?', at: '#spMode', p: 'The Nextion is dark, the axes do not feed, the spindle has stopped. Put SPINDLE on MANUAL: now SPEED, F/0/R, RESET, STOP and E-STOP work straight on the drive, through relays only, by the same rules. Pick F, press RESET, and you can turn by hand. AUTO gives the spindle back to the ELS.',
      run: async () => { setPi(true); fresh(); await wait(1500); setEls(false); await wait(2600); setAuto(false); sim.setPot(0.15); showKnob(); if (!sim.spinSwitch) setFR(1); await wait(1500); sim.machineReset(); await wait(900); for (let i = 0; i < 12; i++) { sim.setPot(0.15 + i * 0.012); showKnob(); await wait(60); } } },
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
