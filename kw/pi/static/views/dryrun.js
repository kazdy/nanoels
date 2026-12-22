// DRY RUN: play a program on a model of this lathe and the setup (how the part is held, the bar size) before it
// goes to the ELS, and list what would hit what: jaws, chuck, faceplate and clamps, lathe dog, tailstock, the
// part itself, rapids into the material. Same G-code the ELS gets; nothing moves on the machine.
import { h, clear, fmt, numpad, pick, toast, confirmBox } from '../ui.js';
import { icon } from '../icons.js';
import { generate } from '../gen.js';
import { dryRun, defaultSetup, poseAt, HOLD_NAMES, HOLD_DEFAULTS } from '../dryrun.js';
import { StockModel } from '../stock.js';
import { Machine3D } from '../machine3d.js';
import { tintFor } from '../viz2d.js';

const BARS = [6, 8, 10, 12, 16, 20, 25, 30, 32, 35, 40, 45, 50, 60, 70, 80, 100, 125];
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem('kw-els:setup:' + k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem('kw-els:setup:' + k, JSON.stringify(v)); } catch { /* storage full or blocked */ } },
};
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function mount(el, app) {
  let src = null, setup = null, run = null, t = 0, playing = false, speed = 4, raf = 0, lastT = 0;
  let live = null, liveSeg = -1, meshAt = 0, toolKey = '', angle = 0, selEvent = null;

  // ---------------- left: program and setup
  const progTitle = h('div.t', { style: { fontWeight: 650, fontSize: '18px', overflow: 'hidden', textOverflow: 'ellipsis' } }, 'No program');
  const progSub = h('div.small.dim', {}, 'Pick a program to check');
  const holdBtns = h('div', { style: { display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: '6px' } },
    ...Object.entries(HOLD_NAMES).map(([k, l]) => h('button.sm', { style: { padding: '0 6px' }, 'data-k': k, onclick: () => change({ hold: k }) }, l)));
  const holdInfo = h('div.tiny.dim', { style: { minHeight: '30px' } }, '');
  const fields = h('div.col', { style: { gap: '6px' } });
  const toolsBox = h('div.col', { style: { gap: '4px' } });
  const left = h('div.card', { style: { display: 'flex', flexDirection: 'column', gap: '8px', minHeight: 0 } },
    h('div.row', {}, h('div', { style: { minWidth: 0, flex: 1 } }, progTitle, progSub), h('button.sm', { onclick: choose }, 'Change')),
    h('div.label', {}, 'Holding'), holdBtns, holdInfo, fields,
    h('div.label', {}, 'Tools in the program'), h('div.scroll', { style: { flex: 1, minHeight: 0 } }, toolsBox));

  // ---------------- centre: 3D and playback
  const cv = h('canvas');
  const m3 = new Machine3D(cv);
  const viewBtns = h('div.seg', {}, ...[['setup', 'Setup'], ['tool', 'Tool'], ['top', 'Top'], ['overview', 'Lathe']].map(([v, l]) => h('button.sm', { 'data-v': v, onclick: () => { m3.frame(v); markView(v); } }, l)));
  const lineBox = h('div.mono.small', { style: { background: 'rgba(13,17,23,.85)', padding: '6px 10px', borderRadius: '8px', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, '');
  const legend = h('div.tiny', { style: { background: 'rgba(13,17,23,.85)', padding: '6px 10px', borderRadius: '8px' } },
    h('span', { style: { color: '#FFB833' } }, '— rapid  '), h('span', { style: { color: '#40CCFF' } }, '— feed  '), h('span', { style: { color: '#BF80FF' } }, '— thread  '), h('span', { style: { color: '#FF3B30' } }, '◆ hit'));
  const top = h('div', { style: { position: 'absolute', left: '12px', top: '10px', right: '12px', display: 'flex', gap: '8px', alignItems: 'center', pointerEvents: 'none' } },
    h('div', { style: { pointerEvents: 'auto' } }, viewBtns), h('div.sp'), legend);
  const noGl = m3.ok ? null : h('div.empty', { style: { position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' } }, '3D needs WebGL: the list on the right still shows every hit.');
  const canvasBox = h('div.canvas', { style: { flex: 1, minHeight: 0 } }, cv, top, h('div.hud', {}, lineBox), noGl);
  const playBtn = h('button', { onclick: () => (playing ? pause() : play()) }, icon('play', 22));
  const speedSeg = h('div.seg', {}, ...[1, 4, 20].map((s) => h('button.sm' + (s === speed ? '.on' : ''), { onclick: (e) => { speed = s; for (const b of speedSeg.children) b.classList.toggle('on', b === e.currentTarget); } }, `×${s}`)));
  const scrub = h('input.scrub', { type: 'range', min: 0, max: 1000, value: 0, style: { flex: 1 }, oninput: (e) => { pause(); seek(e.target.value / 1000 * (run ? run.stats.time : 0)); } });
  const timeL = h('span.mono', { style: { minWidth: '108px', textAlign: 'right' } }, '0:00 / 0:00');
  const bar = h('div.row', {}, playBtn, speedSeg, scrub, timeL);
  const centre = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px', minHeight: 0, minWidth: 0 } }, canvasBox, bar);

  // ---------------- right: result
  const verdict = h('div', { style: { borderRadius: '12px', padding: '12px 14px', fontWeight: 650, fontSize: '20px' } }, '');
  const vsub = h('div.small.dim', {}, '');
  const list = h('div.col.scroll', { style: { flex: 1, minHeight: 0, gap: '6px' } });
  const sendBtn = h('button.big.go', { disabled: true, onclick: send }, icon('send', 20), 'Send to ELS');
  const right = h('div.card', { style: { display: 'flex', flexDirection: 'column', gap: '8px', minHeight: 0 } },
    verdict, vsub, list, h('div.tiny.dim', {}, 'Simplified model of this lathe, the Multifix on the solid base and the setup above. A clean run is not a guarantee: run the first part slowly with a hand on STOP.'), sendBtn);

  el.append(h('div', { style: { display: 'grid', gridTemplateColumns: '292px minmax(0,1fr) 300px', gap: '12px', height: '100%' } }, left, centre, right));

  // ---------------- program sources
  async function choose() {
    const items = [];
    if (app.program) items.push({ value: 'wizard', label: `Create: ${app.program.title || app.program.name}`, sub: 'the part open in Create' });
    const imp = app.views.import && app.views.import.current && app.views.import.current();
    if (imp) items.push({ value: 'import', label: `Import: ${imp.title}`, sub: 'converted CAM file' });
    let saved = [];
    try { saved = await app.api.programs(); } catch { /* offline */ }
    for (const p of saved) items.push({ value: 'p:' + p.name, label: p.title, sub: p.kind === 'gcode' ? 'G-code' : 'wizard' });
    if (!items.length) { toast('No programs yet: make one in Create or Import', 'warn'); return; }
    const v = await pick({ title: 'Program to check', items });
    if (!v) return;
    if (v === 'wizard') return openWizard(app.program);
    if (v === 'import') return open(imp);
    const full = await app.api.program(v.slice(2));
    if (full.kind === 'gcode') open({ name: v.slice(2), title: full.title || v.slice(2), gcode: full.gcode });
    else openWizard(full);
  }

  function openWizard(p) {
    const r = generate(p, { machine: app.machine, materials: app.materials, tools: app.tools });
    if (r.errors.length) { toast(`${p.title}: ${r.errors[0]}`, 'err', 5000); return; }
    const face = p.ops.find((o) => o.op === 'face');
    open({ name: p.name, title: p.title, gcode: r.gcode, stock: p.stock, material: p.material, allowance: face ? Number(face.p && face.p.depth) || 1 : 0 });
  }

  // src: { name, title, gcode, stock?: {d, len (out of the chuck)}, material?, allowance? }
  function open(s) {
    src = s; pause();
    progTitle.textContent = s.title || s.name;
    const saved = store.get(s.name);
    setup = saved || guessSetup(s);
    progSub.textContent = saved ? 'setup remembered for this program' : 'setup guessed from the program: check it';
    rerun(true);
  }

  function guessSetup(s) {
    const cuts = [];
    for (const line of s.gcode.split('\n')) { const m = line.match(/^G1\b.*X(-?[\d.]+).*Z(-?[\d.]+)/) || line.match(/^G1\b.*Z(-?[\d.]+)/); if (m) cuts.push(m.length > 2 ? [Number(m[1]), Number(m[2])] : [null, Number(m[1])]); }
    const zs = cuts.map((c) => c[1]), xs = cuts.map((c) => c[0]).filter((x) => x !== null);
    const needZ = zs.length ? Math.max(...zs) : 30;
    let d = s.stock && s.stock.d;
    if (!d) { const dMax = xs.length ? 2 * Math.max(...xs.map(Math.abs)) : 30; d = BARS.find((b) => b >= dMax - 0.01) || Math.ceil(dMax); }
    const allowance = s.allowance ?? Math.min(3, Math.max(0.5, Math.ceil(-Math.min(0, ...zs) * 2) / 2));
    const st = defaultSetup({ d, len: needZ }, { needZ: Math.max(needZ, (s.stock && s.stock.len) || 0) - 5, allowance });
    if (d > 100) st.hold = '4jaw';
    return st;
  }

  function change(patch) {
    if (!setup) return;
    setup = { ...setup, ...patch };
    if (setup.hold === 'centers') setup.tailstock = true;
    if (src) store.set(src.name, setup);
    progSub.textContent = 'setup remembered for this program';
    rerun(false);
  }

  // ---------------- run and show
  function rerun(first) {
    if (!src) return;
    run = dryRun(src.gcode, setup, { machine: app.machine, tools: app.tools });
    paintSetup(); paintTools(); paintResult();
    m3.partColor = null;
    if (m3.ok) {
      const tint = tintFor(src.material || '');
      m3.partColor = [1, 3, 5].map((i) => parseInt(tint[0].slice(i, i + 2), 16) / 255);
      m3.setSetup(setup, app.machine); m3.setPath(run.segs); m3.setMarks(run.events.filter((e) => e.level === 'crash'));
    }
    const firstCrash = run.events.find((e) => e.level === 'crash' && e.seg !== undefined);
    live = null; liveSeg = -1; toolKey = ''; m3.highlightId = null;
    seek(firstCrash ? firstCrash.t : run.stats.time);
    if (first) { m3.frame(firstCrash ? 'tool' : 'setup'); markView(firstCrash ? 'tool' : 'setup'); }
    if (firstCrash) select(firstCrash);
  }

  function paintSetup() {
    for (const b of holdBtns.children) b.classList.toggle('on', b.dataset.k === setup.hold);
    const H = { ...HOLD_DEFAULTS[setup.hold], ...((app.machine.workholding || {})[setup.hold] || {}) };
    holdInfo.textContent = `${H.name} · max ${H.maxRpm} rpm${setup.hold === '3jaw' || setup.hold === '4jaw' ? ` · jaws stand ${H.jawL} mm proud` : ''}`;
    clear(fields);
    const row = (label, key, unit, chips, opts = {}) => fields.append(h('div.row', {}, h('span.small', { style: { flex: 1 } }, label),
      h('button.sm.mono', { style: { minWidth: '104px' }, onclick: async () => { const v = await numpad({ title: label, unit, value: setup[key], chips, hint: opts.hint || '' }); if (v !== null && v !== undefined && v !== '' && (v > 0 || (opts.zero && v >= 0))) change({ [key]: Number(v) }); } }, `${fmt(setup[key], 2)} ${unit}`)));
    row('Bar Ø', 'stockD', 'mm', BARS.slice(0, 14));
    row('Bar length', 'stockLen', 'mm', [40, 60, 80, 100, 120, 150, 200, 300], { hint: 'whole piece, including what is in the jaws' });
    if (setup.hold !== 'centers') row(setup.hold === 'faceplate' ? 'Height off the plate' : 'Out of the jaws', 'stickOut', 'mm', [20, 30, 40, 50, 60, 70, 80, 100], { hint: 'from the jaw face (or plate) to the raw end of the bar' });
    row('Face allowance', 'allowance', 'mm', [0, 0.5, 1, 2, 3], { zero: true, hint: 'raw end of the bar ahead of Z0 (the finished face)' });
    if (setup.tailstock || setup.hold === 'centers') { if (setup.quillOut === undefined) setup.quillOut = { ...{ quillOut: 40 }, ...(app.machine.tailstock || {}) }.quillOut; row('Quill out', 'quillOut', 'mm', [20, 30, 40, 50, 60, 70], { zero: true, hint: 'how far the tailstock quill sticks out' }); }
    if (setup.hold !== 'centers') fields.append(h('div.row', {}, h('span.small', { style: { flex: 1 } }, 'Tailstock centre'),
      h('button.sm' + (setup.tailstock ? '.on' : ''), { style: { minWidth: '104px' }, onclick: () => change({ tailstock: !setup.tailstock }) }, setup.tailstock ? 'In' : 'Out')));
  }

  function paintTools() {
    clear(toolsBox);
    if (!run.tools.length) toolsBox.append(h('div.small.dim', {}, 'No tool changes in the program: checked with a 95° turning tool'));
    for (const id of run.tools) {
      const tl = app.tool(id);
      toolsBox.append(h('div.row.small', {}, h('span.mono', { style: { minWidth: '34px' } }, id), h('span', { style: { flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' } }, tl ? tl.name : 'not in the tool library (turning tool assumed)')));
    }
  }

  function paintResult() {
    const { crashes, warns } = run.stats;
    verdict.textContent = crashes ? `${crashes} ${crashes === 1 ? 'collision' : 'collisions'}` : 'No collisions found';
    verdict.style.background = crashes ? 'var(--red-dk)' : 'var(--green-dk)';
    verdict.style.color = crashes ? 'var(--red-l)' : 'var(--green-l)';
    verdict.style.border = `1px solid ${crashes ? 'var(--red)' : 'var(--green)'}`;
    vsub.textContent = `${mmss(run.stats.time)} cycle (est.) · ${warns} ${warns === 1 ? 'warning' : 'warnings'} · ${HOLD_NAMES[setup.hold]}, bar Ø${fmt(setup.stockD)}`;
    clear(list);
    if (!run.events.length) list.append(h('div.empty', {}, 'Nothing to report.'));
    for (const e of run.events) {
      const col = e.level === 'crash' ? 'var(--red-l)' : e.level === 'warn' ? 'var(--amber)' : 'var(--dim)';
      const it = h('div.item', { onclick: () => select(e), style: { alignItems: 'flex-start' } },
        h('div', { style: { width: '10px', height: '10px', borderRadius: '5px', background: col, marginTop: '6px', flex: 'none' } }),
        h('div', { style: { minWidth: 0 } }, h('div.small', { style: { color: e.level === 'info' ? 'var(--dim)' : 'var(--txt)' } }, e.text + (e.count > 1 ? ` · ${e.count} places` : '')),
          h('div.tiny.dim', {}, e.line ? `line${e.lines.length > 1 ? 's' : ''} ${e.lines.join(', ')}${e.count > e.lines.length ? '…' : ''} · ${mmss(e.t)}` : 'setup')));
      it.ev = e; list.append(it);
    }
    sendBtn.disabled = !src;
  }

  function select(e) {
    selEvent = e;
    for (const it of list.children) it.classList && it.classList.toggle('on', it.ev === e);
    if (e.seg === undefined) return;
    pause(); seek(e.t + 1e-6);
    m3.highlight(e.body || null);
    m3.frame('tool'); markView('tool');
  }

  function markView(v) { for (const b of viewBtns.children) b.classList.toggle('on', b.dataset.v === v); }

  // ---------------- playback
  function toolFor(seg) { return [app.tool(seg.tool), seg.live]; }
  function seek(tt) {
    if (!run) return;
    t = Math.max(0, Math.min(run.stats.time, tt));
    const p = poseAt(run, t);
    if (!p) return;
    // stock: apply forward progressively, rebuild when going back
    if (!live || p.i < liveSeg) { live = new StockModel({ d: setup.stockD, len: run.setup.stockModelLen }, { faceStock: run.setup.allow }); liveSeg = -1; }
    for (let k = liveSeg + 1; k < p.i; k++) applySeg(run.segs[k], 1);
    if (p.i > liveSeg) liveSeg = p.i - 1;
    applySeg(p.seg, p.f);
    const key = `${p.seg.tool}|${p.seg.live}`;
    if (key !== toolKey && m3.ok) { toolKey = key; m3.setTool(...toolFor(p.seg)); }
    const now = performance.now();
    if (m3.ok && (now - meshAt > 120 || !playing)) { meshAt = now; m3.setStock(live); }
    m3.setUpto(p.i);
    m3.setPose({ x: p.x, z: p.z, angle });
    scrub.value = Math.round(t / Math.max(run.stats.time, 1e-9) * 1000);
    timeL.textContent = `${mmss(t)} / ${mmss(run.stats.time)}`;
    lineBox.textContent = p.seg.k === 'pause' ? `line ${p.seg.line}: M0 ${p.seg.text}` : `line ${p.seg.line}: ${src.gcode.split('\n')[p.seg.line - 1] || ''}${p.seg.tool ? '   · ' + p.seg.tool : ''}`;
  }
  function applySeg(s, f) {
    if (s.k === 'pause') { if (f >= 1) live.apply({ k: 'pause' }); return; }
    const x = s.x0 + (s.x1 - s.x0) * f, z = s.z0 + (s.z1 - s.z0) * f, tl = app.tool(s.tool) || {};
    live.apply({ k: s.k, d: 2 * Math.abs(x), z, live: s.live, tk: tl.kind === 'groove' ? 'groove' : 'turn', tw: tl.width, td: tl.dia, c: s.c });
  }
  function play() {
    if (!run) return;
    if (t >= run.stats.time - 1e-6) { live = null; seek(0); }
    playing = true; playBtn.replaceChildren(icon('pause', 22)); lastT = performance.now();
    const step = (now) => {
      if (!playing) return;
      const dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
      const p = poseAt(run, t);
      angle = (angle + Math.min(p && p.seg.rpm ? p.seg.rpm : 0, 240) * 6 * dt) % 360;
      seek(t + dt * speed);
      if (t >= run.stats.time) { pause(); m3.setStock(live); return; }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  }
  function pause() { playing = false; cancelAnimationFrame(raf); playBtn.replaceChildren(icon('play', 22)); if (live && m3.ok) m3.setStock(live); }

  async function send() {
    if (!src) return;
    if (run.stats.crashes && !(await confirmBox({ title: `${run.stats.crashes} collision${run.stats.crashes > 1 ? 's' : ''} in the dry run`, text: 'Fix the program or the setup first. Send anyway only if you know the model is wrong here.', ok: 'Send anyway', danger: true }))) return;
    await app.sendToEls(src.name, src.gcode);
  }

  return {
    show() { requestAnimationFrame(() => m3.draw()); if (!src && app.program) openWizard(app.program); },
    hide() { pause(); },
    open, openWizard, change,
  };
}
