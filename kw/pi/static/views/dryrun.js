// PART, step 2 CHECK: the program runs on a model of this lathe and of the clamping before it goes to the ELS. What would hit
// what, spindle on or off at every cut, the limits set on the machine. The same G-code, the same clock as in Lathe.
import { h, clear, fmt, sheet } from '../ui.js';
import { icon } from '../icons.js';
import { dryRun, defaultSetup, poseAt, HOLD_NAMES, HOLD_DEFAULTS } from '../dryrun.js';
import { nextBar, mmss, readProgram } from '../stock.js';
import { StockModel } from '../stock.js';
import { Machine3D } from '../machine3d.js';
import { PartViewA as PartView, heightPicture } from '../angle2d.js';
import { numpad, toolCanvas, n3 } from './create.js';

const BARS = [6, 8, 10, 12, 16, 20, 25, 30, 32, 35, 40, 45, 50, 60];
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem('kw-els:setup:' + k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem('kw-els:setup:' + k, JSON.stringify(v)); } catch { /* storage full or blocked */ } },
};
const HOLD_ICON = { // small front pictures of the ways to hold a part
  '3jaw': '<circle cx="24" cy="24" r="20"/><circle cx="24" cy="24" r="7"/><path d="M21 5h6v12h-6zM7 32l5-3 3 5-8 5zM41 32l-5-3-3 5 8 5z"/>', '4jaw': '<circle cx="24" cy="24" r="20"/><circle cx="24" cy="24" r="6"/><path d="M21 5h6v11h-6zM21 32h6v11h-6zM5 21h11v6H5zM32 21h11v6H32z"/>',
  faceplate: '<circle cx="24" cy="24" r="20"/><rect x="16" y="16" width="16" height="16"/><path d="M24 6v6M24 36v6M6 24h6M36 24h6"/>', centers: '<path d="M4 14l9 10-9 10zM44 14l-9 10 9 10z"/><rect x="13" y="18" width="22" height="12"/>',
};
const holdSvg = (k) => { const s = h('span.p-hold'); s.innerHTML = `<svg viewBox="0 0 48 48">${HOLD_ICON[k]}</svg>`; return s; };

export function mount(el, app, part) {
  let src = null, setup = null, run = null, rd = null, t = 0, playing = false, speed = 10, raf = 0, lastT = 0, view = '3d', sideReady = false;
  let live = null, liveSeg = -1, meshAt = 0, toolKey = '', angle = 0, sel = null, guessed = true, frameKey = '', posed = null;

  const fields = h('div.p-fields'), left = h('div.p-left.p-setup.scroll', {}, fields);
  const cv = h('canvas'), m3 = new Machine3D(cv), side = h('canvas'), pv = new PartView(side, {});
  const views = h('div.p-seg', {}, ...[['3d', 'Lathe'], ['tool', 'Tool'], ['side', 'Side']].map(([k, l]) => h('button', { 'data-k': k, onclick: () => { view = k; if (k !== 'side') { m3.frame(k === 'tool' ? 'tool' : 'setup'); frameKey = k; } show2(); } }, l)));
  const now = h('div.p-now'), playBtn = h('button.big.p-play', { 'aria-label': 'Play', onclick: () => (playing ? pause() : play()) }, icon('play', 30));
  const speeds = h('div.p-seg.flat', {}, ...[1, 10, 40].map((s) => h('button' + (s === speed ? '.on' : ''), { onclick: (e) => { speed = s; for (const b of speeds.children) b.classList.toggle('on', b === e.currentTarget); } }, `×${s}`)));
  const scrub = h('input.scrub', { type: 'range', min: 0, max: 1000, value: 0, 'aria-label': 'Time', oninput: (e) => { pause(); seek(e.target.value / 1000 * (run ? run.stats.time : 0)); } }), marks = h('div.p-marks'), timeL = h('b.p-time', {}, '0:00');
  const box = h('div.p-draw', {}, cv, side, views, now), stage = h('div.p-stage', {}, box, h('div.p-bar', {}, playBtn, speeds, h('div.p-scrub', {}, marks, scrub), timeL));
  const verdict = h('div.p-verdict'), list = h('div.p-hits.scroll'), right = h('div.p-right', {}, verdict, list);
  el.append(h('div.p-shape.check', {}, left, stage, right));

  // ---------------------------------------------------------------- program and clamping
  function open(s) {
    src = s; pause(); const saved = s.setup || store.get(s.name); rd = readProgram(s.gcode, { tools: app.tools, machine: app.machine, stock: s.stock ? { ...s.stock, face: s.face } : null });
    const need = Math.max(5, ...rd.path.filter((q) => q.kind !== 'rapid').map((q) => q.z1)), base = defaultSetup({ d: rd.bar.d, len: need }, { needZ: Math.max(need, (s.stock ? s.stock.len : need) - 8), allowance: rd.bar.face });
    if (nextBar(rd.bar.d) > 100) base.hold = '4jaw';
    guessed = !saved; setup = { ...base, ...(saved || {}), stockD: rd.bar.d, allowance: rd.bar.face };          // the bar and the raw face belong to the program
    frameKey = ''; rerun();
  }
  function change(patch) {
    setup = { ...setup, ...patch }; guessed = false; if (setup.hold === 'centers') setup.tailstock = true; else if (patch.hold) setup.tailstock = false; if (src) { store.set(src.name, setup); const g = part.setSetup(setup); if (g) src.gcode = g; } rerun();
  }
  function rerun() {
    if (!src) return;
    const tailTool = setup.tailTool && app.tool(setup.tailTool); run = dryRun(src.gcode, { ...setup, tailTool }, { machine: app.machine, tools: app.tools, limits: part.limits() });
    part.check = { run, setup, guessed, text: src.gcode }; paintSetup(); paintResult();
    if (m3.ok) { m3.partColor = [0.5, 0.7, 0.9]; m3.setSetup({ ...setup, tailTool }, app.machine); m3.setPath(run.segs); m3.setMarks(run.events.filter((e) => e.level === 'crash')); m3.setLimits?.(part.limits()); }
    const bad = run.events.find((e) => e.level === 'crash' && e.seg !== undefined && e.seg >= 0); live = null; liveSeg = -1; toolKey = ''; m3.highlightId = null;
    if (!frameKey) { frameKey = bad ? 'tool' : '3d'; view = view === 'side' ? 'side' : frameKey; m3.pose = { ...m3.pose, z: bad ? bad.z || 0 : 0 }; m3.frame(bad ? 'tool' : 'setup'); }
    seek(bad ? bad.t : run.stats.time); if (bad) select(bad, false); show2(); part.checked();
  }
  const field = (label, value, fn, cls = '') => h('button.p-field' + cls, { onclick: fn }, h('span', {}, label), h('b', {}, value));
  const ask = (label, key, chips, hint, zero) => async () => { const v = await numpad({ title: label, unit: 'mm', value: fmt(setup[key]), chips, hint, check: (q) => (q > 0 || zero ? null : 'more than 0') }); if (v !== null) change({ [key]: v }); };
  function paintSetup() {
    clear(fields); const H = { ...HOLD_DEFAULTS[setup.hold], ...((app.machine.workholding || {})[setup.hold] || {}) }, free = setup.stockLen - setup.stickOut;
    fields.append(h('div.label', {}, 'How is it held?'), h('div.p-holds', {}, Object.entries(HOLD_NAMES).map(([k, l]) => h('button' + (k === setup.hold ? '.on' : ''), { onclick: () => change({ hold: k }) }, holdSvg(k), h('span', {}, l)))));
    fields.append(field('bar Ø', n3(setup.stockD), () => part.toShape(), '.read'), field('bar length', n3(setup.stockLen), ask('Bar length', 'stockLen', [60, 80, 100, 150, 200], 'the whole piece, with the part inside the jaws')));
    if (setup.hold !== 'centers') fields.append(field(setup.hold === 'faceplate' ? 'height' : 'out of the jaws', n3(setup.stickOut), ask('Out of the jaws', 'stickOut', [30, 40, 50, 60, 80, 100], `from the jaws to the raw end. ${fmt(free)} mm are inside now`)));
    const inProg = src && /@pause (support|tail)/.test(src.gcode);
    if (inProg) fields.append(h('div.p-help', {}, 'The program says when the tailstock comes in.'));
    else if (setup.hold !== 'centers') fields.append(field('tailstock', setup.tailstock ? ((app.tool(setup.tailTool) || {}).name || 'centre') : 'empty', pickTail));
    if (setup.tailstock || inProg) fields.append(field('quill out', n3(setup.quillOut ?? ({ quillOut: 75, ...(app.machine.tailstock || {}) }).quillOut), async () => { const v = await numpad({ title: 'Quill out', unit: 'mm', chips: [30, 50, 75, 90], hint: 'how far the sleeve stands out of the tailstock' }); if (v !== null) change({ quillOut: v }); }));
    fields.append(h('div.p-help', {}, `${H.name}, ${H.maxRpm} rpm at most`)); if (guessed) fields.append(h('button.big.p-ok', { onclick: () => change({}) }, 'THIS IS RIGHT'));
    const lim = part.limits(); fields.append(lim && [lim.chuck, lim.tail, lim.xout].some((v) => typeof v === 'number') ? h('div.p-help.lim', {}, 'Limits set on the machine are checked too.') : h('div.p-help', {}, 'No chuck limit is set on the machine.'));
  }
  function pickTail() {
    const L = app.tools.filter((q) => /centre$/.test(q.kind)), close = sheet({ title: 'What is in the tailstock?', width: 820, body: () => h('div.p-tools', {}, h('button' + (!setup.tailstock ? '.on' : ''), { onclick: () => { close(); change({ tailstock: false, tailTool: null }); } }, h('b', {}, 'Empty, moved away')), L.map((q) => h('button' + (setup.tailTool === q.id && setup.tailstock ? '.on' : ''), { onclick: () => { close(); change({ tailstock: true, tailTool: q.id }); } }, toolCanvas(q, 110, 80), h('b', {}, q.name)))) });
  }

  function paintResult() {
    const { crashes, warns } = run.stats; verdict.className = `p-verdict ${crashes ? 'bad' : 'good'}`; clear(verdict).append(h('b', {}, crashes ? `${crashes} ${crashes === 1 ? 'problem' : 'problems'}` : 'No hits found'), h('span', {}, `about ${mmss(run.stats.time)} min${warns ? ` · ${warns} ${warns === 1 ? 'warning' : 'warnings'}` : ''}`));
    clear(list); const order = { crash: 0, warn: 1, info: 2 };
    for (const e of [...run.events].sort((a, b) => order[a.level] - order[b.level] || a.t - b.t)) { const b = h('button.p-hit.' + e.level, { onclick: () => select(e, true) }, h('i'), h('span', {}, h('b', {}, e.text + (e.count > 1 ? `, ${e.count} places` : '')), e.line ? h('em', {}, `line ${e.line}, at ${mmss(e.t)}`) : h('em', {}, 'clamping'))); b.ev = e; list.append(b); }
    if (!run.events.length) list.append(h('div.p-help', {}, 'Every move was compared with the chuck, the jaws, the tailstock and the part.'));
    list.append(h('div.p-help', {}, 'It is a simplified model: run the first part slowly, with a hand on STOP.'));
    clear(marks); for (const e of run.events) if (e.level === 'crash' && e.t > 0) marks.append(h('i', { style: { left: `${100 * e.t / Math.max(1, run.stats.time)}%` } }));
  }
  function select(e, jump) { sel = e; for (const b of list.children) if (b.ev) b.classList.toggle('on', b.ev === e); if (e.seg === undefined || e.seg < 0) return; pause(); m3.highlight(e.body || null); if (jump) { seek(e.t + 1e-6); if (view !== 'side') { view = 'tool'; m3.frame('tool'); } show2(); } }
  function show2() { box.classList.toggle('side', view === 'side' || !m3.ok); cv.style.display = view === 'side' || !m3.ok ? 'none' : ''; side.style.display = view === 'side' || !m3.ok ? '' : 'none'; for (const b of views.children) b.classList.toggle('on', b.dataset.k === (m3.ok ? view : 'side')); if (view === 'side') { sideReady = false; requestAnimationFrame(() => { pv.resize(); paintSide(); }); } else requestAnimationFrame(() => m3.draw()); }

  // ---------------------------------------------------------------- playback
  function seek(tt) {
    if (!run || !run.segs.length) return; t = Math.max(0, Math.min(run.stats.time, tt)); const p = posed = poseAt(run, t); if (!p) return;
    if (!live || p.i < liveSeg) { live = run.fresh(); liveSeg = -1; }
    for (let k = liveSeg + 1; k < p.i; k++) live.apply(run.segs[k].ap); if (p.i > liveSeg) liveSeg = p.i - 1;
    const s = p.seg; if (s.k === 'TAP') { live.apply({ ...s.ap, part: p.f }); if (p.f >= 1) liveSeg = p.i; } else if (s.k !== 'pause' && s.k !== 'C') live.apply({ ...s.ap, d: -2 * p.x, z: p.z }); else if (p.f >= 1) { live.apply(s.ap); liveSeg = p.i; }
    const key = `${s.tool}|${s.live}|${s.y || 0}|${(run.toolOf(s.tool) || {}).ang}`; if (key !== toolKey && m3.ok) { toolKey = key; m3.setTool({ ...run.toolOf(s.tool), y: s.y || 0 }, s.live); } if (s.live) angle = (180 + (s.c || 0)) % 360;          // the place that is cut looks at the operator
    const nowT = performance.now(); if (view !== 'side' && m3.ok && (nowT - meshAt > 140 || !playing)) { meshAt = nowT; m3.setStock(live, playing ? 420 : 1600); }
    if (m3.ok) { m3.setTail?.(s.tail ? 'support' : s.tailTool ? { ...s.tailTool, z: tailAt(s, p.f) } : null); m3.setUpto(p.i); m3.setPose({ x: p.x, z: p.z, angle }); } if (view === 'side') paintSide(p);
    scrub.value = Math.round(t / Math.max(run.stats.time, 1e-9) * 1000); timeL.textContent = `${mmss(t)} / ${mmss(run.stats.time)}`; paintNow(s);
  }
  // the program waits for the operator: the picture stands still and the text is shown for a moment
  function stopAt(k) {
    const s = run.segs[k]; if (k > liveSeg) { for (let i = liveSeg + 1; i < k; i++) live.apply(run.segs[i].ap); liveSeg = k - 1; } if (m3.ok) { m3.setStock(live); m3.setPose({ x: s.x0, z: s.z0, angle }); m3.setTail?.(s.tail ? 'support' : s.tailTool ? { ...s.tailTool, z: tailAt(s, 0) } : null); }
    t = s.t0; posed = { i: k, seg: s, x: s.x0, z: s.z0, f: 0 }; if (view === 'side') paintSide(posed); paintNow(s); timeL.textContent = `${mmss(t)} / ${mmss(run.stats.time)}`; scrub.value = Math.round(t / Math.max(run.stats.time, 1e-9) * 1000);
  }
  // how deep the tool of the tailstock is now: a tap that the ELS turns waits in front, goes in turn by turn and stays until it is backed out
  const tailAt = (s, f) => { const z = (s.info && Number(s.info.z)) || 0; return s.k === 'TAP' ? z * f : s.info && s.info.els ? 0 : z; };
  function paintNow(s) {
    const op = s.op, tl = run.toolOf(s.tool); clear(now); now.classList.toggle('pause', s.k === 'pause');
    if (s.k === 'pause') { now.append(h('b', {}, 'Pause'), h('span', {}, s.text)); if (s.info && s.info.what === 'height') { const cv = h('canvas', { style: { width: '300px', height: '170px' } }); now.append(cv); requestAnimationFrame(() => heightPicture(cv, { d: s.op && rd ? 2 * live.rAt((run.segs.find((q) => q.op === s.op && q.k === 'G1') || { z1: 5 }).z1) || setup.stockD : setup.stockD, y: Number(s.info.y) || 0, tool: run.toolOf(s.tool), shape: 'flat' })); } return; }
    now.append(h('b', {}, op ? op.name : tl ? tl.name || tl.kind : 'Program'), s.tailTool ? h('span', {}, `${s.turns} turns`) : tl && op ? h('span', {}, tl.name || tl.id) : null, h('em' + (s.spin || s.live ? '.on' : ''), {}, s.live ? 'spindle locked' : s.spin ? `spindle ${Math.round(s.rpm)} rpm` : 'spindle off'), h('span', {}, `line ${s.line}`));
  }
  function paintSide(p = posed || poseAt(run, t)) {
    if (!p || !rd) return; const s = p.seg, S = run.setup, tl = run.toolOf(s.tool) || { kind: 'turn' }, blade = tl.kind === 'groove' ? tl.width || 2 : 0;
    if (!sideReady) { sideReady = true; pv.clear().set({ bar: { d: setup.stockD, len: S.stickOut - S.allow, z0: -S.allow, bore: rd.bar.bore }, chuck: { jawZ: S.stickOut - S.allow }, room: { z0: -S.allow - 8, z1: S.stickOut - S.allow, r: setup.stockD / 2 + 4 }, final: rd.final, finalIn: rd.bore, zeroMark: true, limits: part.limits(), view: 'side' }); }
    const tail = s.tail ? { ...(app.tool(setup.tailTool) || (rd.support && app.tool(rd.support)) || { kind: 'livecentre' }), z: 0 } : s.tailTool && s.info ? { ...s.tailTool, z: tailAt(s, p.f) + (s.tailTool.kind === 'drill' ? 0.3 * s.tailTool.d : 0) } : null;
    pv.set({ model: live, threads: live.threads.map((q) => ({ z0: Math.max(0, Math.min(q.zStart, q.zEnd)), z1: Math.max(q.zStart, q.zEnd), d: q.dMajor, root: q.dMinor, pitch: q.pitch, inside: !!q.inside, left: !!q.left })), path: rd.path.filter((q) => q.kind !== 'tap' && q.src === (s.op ? s.op.i : -1) && Math.abs(q.x0) < setup.stockD / 2 + 8 && Math.abs(q.x1) < setup.stockD / 2 + 8 && q.z0 > -10 && q.z1 > -10), tool: s.k === 'pause' || s.k === 'TAP' ? null : { x: Math.abs(p.x), z: p.z - blade, shape: tl, live: s.live || undefined, ang: tl.ang }, tailstock: tail });
  }
  function play() {
    if (!run) return; if (t >= run.stats.time - 1e-6) { live = null; seek(0); } playing = true; playBtn.replaceChildren(icon('pause', 30)); lastT = performance.now();
    let hold = 0, seen = Math.max(-1, liveSeg);
    const step = (n) => { if (!playing) return; if (n < hold) { lastT = n; raf = requestAnimationFrame(step); return; } const dt = Math.min(0.1, (n - lastT) / 1000); lastT = n;
      const to = t + dt * speed, wait = run.segs.findIndex((q, i) => i > seen && q.k === 'pause' && q.t0 <= to); if (wait >= 0) { seen = wait; stopAt(wait); live.apply(run.segs[wait].ap); liveSeg = Math.max(liveSeg, wait); hold = n + (speed > 20 ? 700 : 1600); raf = requestAnimationFrame(step); return; }
      const p = poseAt(run, t); angle = (angle + Math.min(p && p.seg.rpm ? p.seg.rpm : 0, 240) * 6 * dt) % 360; seek(t + dt * speed); if (t >= run.stats.time) { pause(); return; } raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
  }
  function pause() { playing = false; cancelAnimationFrame(raf); playBtn.replaceChildren(icon('play', 30)); if (live && m3.ok) m3.setStock(live); }
  return { open, change, pause, play, stopAt: (k) => { pause(); if (liveSeg >= k) { live = null; seek(run.segs[k].t0 - 1e-6); } stopAt(k); }, show() { show2(); }, get setup() { return setup; }, get run() { return run; }, seek, setView(v) { view = v; if (v !== 'side') m3.frame(v === 'tool' ? 'tool' : 'setup'); show2(); } };
}
export const savedSetup = (name) => store.get(name);
