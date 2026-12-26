// PART: the open part in three steps. 1 Shape (operations and sizes), 2 Check (dry run), 3 Send (the whole part, or cut by cut).
// One blue button at the bottom right always means the next step. The open part is saved as a draft by itself; "Save" puts it
// into Library. A program from CAM has no shape to edit: it starts with Check.
import { history } from '../editor/history.js';
import { h, clear, fmt, sheet, textInput, toast, confirmBox, undoToast } from '../ui.js';
import { icon } from '../icons.js';
import { programOf } from '../editor/shape.js';
import { gcodeEditor } from '../editor/gcodeedit.js';
import { generate } from '../gen.js';
import { mmss, readProgram } from '../stock.js';
import { PartView } from '../draw.js';
import { withWear } from '../rerun.js';
import * as shape from './create.js';
import * as check from './dryrun.js';
import { numpad, newProgram, slug, clean, toolCanvas, put, matName } from './create.js';

export function useCss() { if (!document.getElementById('partcss')) document.head.append(h('link', { id: 'partcss', rel: 'stylesheet', href: new URL('../part.css', import.meta.url).href })); }

// Ask before anything is replaced. Returns the name it was saved under, or null.
export async function saveAs(app, body, title, { ask = true } = {}) {
  let t = title;
  for (;;) {
    if (ask) { t = await textInput({ title: 'Save as', value: t }); if (!t) return null; }
    const name = slug(t); body.title = t; body.name = name;
    try { await app.api.saveProgram(name, body, { fresh: true }); toast(`Saved in Library: ${t}`, 'ok'); return name; } catch (e) {
      if (!/name exists/.test(e.message)) { toast(e.message, 'err'); return null; }
      let n = 2; const have = new Set((await app.api.programs()).map((p) => p.name)); while (have.has(`${name.slice(0, 36)}-${n}`)) n++;
      const v = await new Promise((done) => { const close = sheet({ title: `"${t}" is already in Library`, width: 760, onClose: () => done(null), body: () => h('div.p-col', {}, h('button.big.primary', { onclick: () => { done('new'); close(); } }, `SAVE AS ${t} ${n}`), h('button.big.danger', { style: { marginTop: '24px' }, onclick: () => { done('replace'); close(); } }, 'REPLACE THE OLD ONE'), h('button.big.ghost', { onclick: () => close() }, 'Cancel')) }); });
      if (!v) return null; if (v === 'new') { t = `${t} ${n}`; ask = false; continue; }
      await app.api.saveProgram(name, body); toast(`Replaced in Library: ${t}`, 'ok'); return name;
    }
  }
}

// small picture of a finished part
function picture(app, p, cv) {
  const r = generate(clean(p), app.ctx()); if (r.errors.length) return; const q = readProgram(r.gcode, { tools: app.tools, machine: app.machine }), v = new PartView(cv, {});
  v.set({ bar: { d: q.bar.d, len: q.bar.len, z0: 0 }, model: q.model(), threads: q.threads, noTool: true, scales: false, zeroMark: false, view: 'side' });
}

export function mount(el, app) {
  useCss();
  const part = { prog: app.program || newProgram('c45', app.tools), result: null, cam: null, check: null, setSetup(s) { if (part.cam) return null; part.prog.setup = s; app.program = part.prog; app.programChanged(); S.regen(); return part.result.gcode; }, changed, checked: () => paintBar(), toShape: () => go(1), limits: () => (app.els.st && app.els.st.lim) || null };
  let step = 0, dirty = true, saved = '';          // step 0 = the start page: which part?

  const other = h('button.p-head.p-other', { onclick: () => go(0) }, h('span', {}, 'new or'), h('b', {}, 'other part')), name = h('button.p-name', { onclick: rename }), tabs = h('div.p-steps', {}, ...[[1, 'Shape'], [2, 'Check'], [3, 'Send']].map(([n, l]) => h('button', { 'data-n': n, onclick: () => go(n) }, h('i', {}, String(n)), l)));
  const mat = h('button.p-head', { onclick: pickMaterial }), bar = h('button.p-head', { onclick: pickBar }), dots = h('button.x.ghost.p-dots', { 'aria-label': 'Part menu', onclick: menu }, '⋯');
  const pages = [1, 2, 3].map(() => h('div.p-page')), foot = h('div.p-foot'), startPage = h('div.p-page.p-start'), top = h('div.p-top', {}, other, name, tabs, mat, bar, dots);
  el.append(h('div.p-part', {}, top, startPage, ...pages, foot));
  const S = shape.mount(pages[0], app, part), C = check.mount(pages[1], app, part), sendPage = pages[2];

  function sourceOf() {
    if (part.cam) return { ...part.cam, fromCam: !part.cam.hand }; const r = part.result, p = part.prog;
    return { name: p.name || slug(p.title), title: p.title, gcode: r ? r.gcode : '', stock: { d: p.stock.d, len: p.stock.len, bore: p.stock.bore }, face: r ? r.stock.face : 0, setup: p.setup || check.savedSetup(p.name) };
  }
  // every change of the part, also of material and bar, can be taken back and done again
  part.hist = history(() => JSON.stringify(part.prog), (s) => { part.prog = JSON.parse(s); app.ui.line.say({ done: true }); S.select(Math.min(S.sel, part.prog.ops.length - 1)); changed(); }); part.hist.clear();
  function changed() { part.hist.note(); dirty = true; app.program = part.prog; app.programChanged(); S.regen(); S.paint(); paintTop(); paintBar(); }
  function runCheck() { if (dirty) { C.open(sourceOf()); dirty = false; } }
  function go(n) {
    if (n === 0) { C.pause(); step = 0; paintAll(); return; }
    if (part.cam && part.cam.hand && n === 1) { confirmBox({ title: 'Back to the shape?', text: 'The G-code is made again from it. Your changes by hand are lost.', ok: 'BACK' }).then((y) => { if (y) { part.cam = null; dirty = true; part.check = null; S.regen(); S.paint(); go(1); } }); return; }
    if (part.cam && n === 1) { toast('This program was made in CAM. Change it there, or make the part here', 'info'); n = 2; }
    if (n > 1 && !part.cam && part.result && part.result.errors.length) { const i = Number(part.result.errors[0].split('.')[0]) - 1; S.select(i); S.paint(); step = 1; paintAll(); toast(part.result.errors[0].replace(/^\d+\.\s*/, ''), 'err', 4000); return; }
    step = n; paintAll(); if (n > 1) requestAnimationFrame(() => { runCheck(); if (n === 2) C.show(); else paintSend(); paintBar(); }); else { C.pause(); requestAnimationFrame(() => S.resize()); }
  }
  function paintAll() { startPage.hidden = step !== 0; top.hidden = foot.hidden = step === 0; if (step === 0) { pages.forEach((p) => { p.hidden = true; }); paintStart(); return; } pages.forEach((p, i) => { p.hidden = i !== step - 1; }); for (const b of tabs.children) { const n = Number(b.dataset.n); b.classList.toggle('on', n === step); b.classList.toggle('dead', !!part.cam && n === 1); } paintTop(); paintBar(); }
  function paintTop() {
    const p = part.prog, m = app.material(p.material); name.replaceChildren(h('b', {}, part.cam ? part.cam.title : p.title || p.name)); mat.hidden = bar.hidden = !!part.cam;
    mat.replaceChildren(h('span', {}, 'material'), h('b', {}, matName(m))); bar.replaceChildren(h('span', {}, 'bar'), h('b', {}, `Ø${fmt(p.stock.d)} × ${fmt(p.stock.len)}`));
  }

  // ---------------------------------------------------------------- start: what is this page for, and which part?
  function paintStart() {
    const P = app.points, S = P && P.shape, canShape = !!(P && P.pts.filter((q) => q.d !== null && q.z !== null).length > 1), p = part.prog, had = part.cam ? part.cam.title : p.ops.length && !(/^new part$/i.test(p.title || '') && p.ops.length <= 2) ? p.title || p.name : '';
    const tile = (t, s, pic, fn, cls = '') => h('button.p-choice' + cls, { onclick: fn }, pic, h('b', {}, t), h('span', {}, s)), cv = (draw) => { const c = h('canvas'); requestAnimationFrame(() => { try { draw(c); } catch (e) { console.warn(e); } }); return c; };
    const small = (prog) => cv((c) => picture(app, prog, c));
    startPage.replaceChildren(h('h2', {}, 'What do you want to make?'), h('p', {}, 'Choose or draw a part. The lathe cuts it by program: it runs the spindle, makes all passes and stops for each tool.'),
      h('div.p-choices', {},
        had ? tile(`Go on: ${had}`, part.cam ? 'the program from CAM' : `${p.ops.length} ${p.ops.length === 1 ? 'step' : 'steps'}, bar Ø${fmt(p.stock.d)} × ${fmt(p.stock.len)}`, part.cam ? icon('import') : small(p), () => go(part.cam ? 2 : 1), '.primary') : null,
        tile('New part', 'start with a bar, add one cut after another', icon('create'), async () => { if (had && !part.cam && !saved && !p.inLibrary && !(await confirmBox({ title: `Start a new part?`, text: `"${had}" is not saved in Library.`, ok: 'NEW PART' }))) return; load(newProgram(p.material, app.tools)); pickBar(); }),
        tile('From my points', canShape ? `the ${P.pts.length} points of the DRO` : 'add points in DRO or Lathe first', icon('dro'), () => { if (!canShape) { app.go('dro'); return; } app.setProgram(programOf(P.pts, P.bar || S.max, { tool: (app.tools.find((q) => q.kind === 'turn') || { id: 'T1' }).id, material: app.workMaterial || 'c45' })); }),
        tile('Ready made', 'shafts, bushes, screws, knobs: change the sizes', icon('programs'), () => app.go('library', 'ready')),
        tile('My parts', 'what you saved before', icon('library'), () => app.go('library', 'mine')),
        tile('G-code', 'from CAM, on a USB stick', icon('import'), () => app.go('library', 'usb'))));
  }

  // ---------------------------------------------------------------- the line at the bottom
  function verdict() {
    if (dirty || !part.check) return { cls: 'none', text: 'Not checked' }; const c = part.check.run.stats.crashes;
    if (c) return { cls: 'bad', text: `${c} ${c === 1 ? 'problem' : 'problems'} found` }; return part.check.guessed ? { cls: 'warn', text: 'No hits, but the clamping is a guess' } : { cls: 'good', text: 'Checked, no hits' };
  }
  function paintBar() {
    clear(foot); const r = part.result, err = !part.cam && r ? r.errors.length : 0, warn = !part.cam && r ? r.warnings.length : 0, v = verdict(), time = part.cam ? (part.check ? part.check.run.stats.time : 0) : r ? r.stats.time : 0, stops = part.cam ? 0 : r ? r.pauses.filter((p) => ['tool', 'live', 'tailtool', 'support'].includes(p.info.what)).length : 0;
    const facts = h('div.p-facts', {}, time ? h('span', {}, `about ${mmss(time)} min`) : null, stops ? h('span', {}, `${stops} ${stops === 1 ? 'tool' : 'tools'} to mount`) : null);
    if (step === 1) {
      if (err) facts.prepend(h('button.p-state.bad', { onclick: () => { S.select(Number(r.errors[0].split('.')[0]) - 1); S.paint(); } }, `${err} ${err === 1 ? 'problem' : 'problems'}`)); else if (warn) facts.prepend(h('button.p-state.warn', { onclick: () => { S.select(Number(r.warnings[0].split('.')[0]) - 1); S.paint(); } }, `${warn} ${warn === 1 ? 'hint' : 'hints'}`));
      put(foot, facts, part.views, h('button.big', { onclick: save }, 'SAVE'), h('button.big.primary.p-next', { disabled: !!err, onclick: () => go(2) }, 'NEXT: CHECK'));
    } else { clear(facts).append(h('div.p-state.' + v.cls, {}, v.text)); put(foot, facts); if (step === 2) put(foot, part.cam ? null : h('button.big', { onclick: () => go(1) }, 'BACK TO SHAPE'), h(`button.big.p-next${v.cls === 'bad' ? '' : '.primary'}`, { onclick: () => go(3) }, 'NEXT: SEND')); else put(foot, h('button.big', { onclick: () => go(2) }, 'BACK TO CHECK'), h('button.big', { onclick: save }, 'SAVE')); }
  }

  // ---------------------------------------------------------------- step 3
  let sendView = null;
  function paintSend() {
    clear(sendPage); const v = verdict(), run = part.check && part.check.run, s = sourceOf(), cv = h('canvas'), use = []; for (const q of run ? run.segs : []) { const id = q.k === 'pause' && q.info && ['tool', 'live', 'tailtool', 'support'].includes(q.info.what) ? q.info.id : null; if (id && use[use.length - 1]?.id !== id) use.push({ id, live: q.info.pos, text: q.text, t: q.t0 }); }
    const crash = run ? run.stats.crashes : 0, first = run && run.events.find((e) => e.level === 'crash');
    sendPage.append(h('div.p-send', {},
      h('div.p-tooling', {}, h('div.p-draw', {}, cv), h('div.label', {}, use.length > 1 ? `You will mount ${use.length} tools, in this order` : 'You will mount'), h('div.p-order.scroll', {}, use.length ? use.map((q, i) => { const t = run.toolOf(q.id) || app.tool(q.id) || { kind: 'turn' }; return h('div', {}, h('i', {}, String(i + 1)), toolCanvas(t, 74, 62, { live: q.live }), h('b', {}, t.name || q.id)); }) : h('div.p-help', {}, 'No tool changes: the tool in the holder does it all.'))),
      h('div.p-go', {}, h('div.p-result.' + v.cls, {}, h('b', {}, v.text), h('span', {}, first ? first.text : v.cls === 'warn' ? `${check.savedSetup(s.name) ? '' : 'Look at Check: '}is it held like that?` : 'The first part still runs slowly, with a hand on STOP')),
        h('button.p-way' + (crash ? '' : '.primary'), { onclick: () => sendAll(crash) }, h('b', {}, crash ? 'SEND ANYWAY' : 'WHOLE PART'), h('span', {}, 'The program runs the spindle and every cut. It stops for each tool change.')),
        h('button.p-way', { disabled: !!part.cam, onclick: () => { app.partSteps(clean(part.prog)); } }, h('b', {}, 'CUT BY CUT'), h('span', {}, part.cam ? 'Only for parts made here' : 'The ELS makes one cut at a time, you measure in between.')),
        h('div.p-help', {}, app.els.connected ? 'Nothing moves until you press START on the panel.' : 'No link to the lathe control now.'))));
    sendView = new PartView(cv, {}); const rd = S.read, m = part.cam ? null : S.finished(); const b = rd && !part.cam ? rd.bar : null;
    if (m && b) sendView.set({ bar: { d: b.d, len: b.len, z0: 0 }, model: m, threads: rd.threads.map((q) => ({ ...q, z0: Math.max(0, q.z0) })), chuck: { jawZ: b.len + 3 }, noTool: true, view: 'side', room: { z0: -2, z1: b.len, r: b.d / 2 } });
    else import('../stock.js').then(({ readProgram }) => { const q = readProgram(s.gcode, { tools: app.tools, machine: app.machine }); sendView.set({ bar: { d: q.bar.d, len: q.bar.len, z0: 0 }, model: q.model(), threads: q.threads, chuck: { jawZ: q.bar.len + 3 }, noTool: true, view: 'side' }); });
  }
  async function sendAll(crash) {
    const s = sourceOf(); s.gcode = withWear(s.gcode, app.tools, app.machine);          // the wear of the tools now, not when the part was drawn
    if (crash && !(await confirmBox({ title: `${crash} ${crash === 1 ? 'problem' : 'problems'} in the check`, text: 'Send it only if you are sure that the model is wrong here.', ok: 'SEND ANYWAY', danger: true }))) return;
    const have = app.els.connected ? await app.els.progs().catch(() => null) : null;
    if (have && (have.list || []).some((p) => p.name === s.name)) { const mem = await app.programOf(s.name); if (!mem || mem.text !== s.gcode) { if (!(await confirmBox({ title: `Replace "${s.name}" on the lathe?`, text: 'The lathe has an older program with this name.', ok: 'REPLACE' }))) return; } }
    if (await app.sendToEls(s.name, s.gcode, { ask: false, program: part.cam ? null : clean(part.prog), meta: part.cam && part.cam.hand ? { hand: true, made: clean(part.prog) } : {} })) app.go('lathe', 'program');
  }

  // ---------------------------------------------------------------- the part itself
  async function rename() { if (part.cam) return; const t = await textInput({ title: 'Name of the part', value: part.prog.title }); if (t) { part.prog.title = t; part.prog.name = slug(t); saved = ''; changed(); } }
  async function save() { const s = part.cam ? { kind: 'gcode', title: part.cam.title, gcode: part.cam.gcode } : clean(part.prog), known = part.prog.inLibrary || saved; if (!part.cam && known && known === part.prog.name) { await app.api.saveProgram(known, s); toast(`Saved: ${part.prog.title}`, 'ok'); return; } const n = await saveAs(app, s, part.cam ? part.cam.title.replace(/\.[^.]+$/, '') : part.prog.title, { ask: !!part.cam || /^(new part|.*-\d+)$/i.test(part.prog.title) }); if (n && !part.cam) { part.prog.name = saved = n; part.prog.title = s.title; part.prog.inLibrary = n; app.programChanged(); paintTop(); } }
  function menu() { const close = sheet({ title: 'This part', width: 520, body: () => h('div.p-col', {}, ...[['REMOVE ALL CUTS', () => { const old = part.prog.ops; part.prog.ops = []; changed(); S.load(); S.regen(); S.paint(); undoToast('All cuts are removed', () => { part.prog.ops = old; changed(); S.load(); S.regen(); S.paint(); }); }], ['RENAME', rename], ['SAVE A COPY', async () => { const c = clean(part.prog); delete c.inLibrary; await saveAs(app, c, `${part.prog.title} copy`); }], ['SHOW G-CODE', code]].map(([l, f]) => h('button.big', { onclick: () => { close(); f(); } }, l))) }); }
  function code() { const s = sourceOf(); gcodeEditor({ app, name: s.title || s.name, text: s.gcode, useLabel: 'USE IT', use: (t) => { openCam({ ...s, gcode: t }); if (!s.fromCam) part.cam.hand = true; go(2); return true; } }); }
  function pickMaterial() { const close = sheet({ title: 'Material', width: 1000, body: () => h('div.p-tiles.c4.scroll', {}, app.materials.map((m) => h('button' + (m.id === part.prog.material ? '.on' : ''), { onclick: () => { close(); part.prog.material = m.id; changed(); } }, h('b', {}, matName(m)), h('span', {}, m.name.replace(/\s*\(.*/, '') === matName(m) ? (m.aliases ? m.aliases[0] : '') : m.name.replace(/\s*\(.*/, ''))))) }); }
  function pickBar() {
    const p = part.prog, body = h('div.p-col'), row = (l, k, chips, hint) => h('button.p-field', { onclick: async () => { const v = await numpad({ title: l, unit: 'mm', value: fmt(p.stock[k] || 0), chips, hint, check: (q) => (k === 'd' && q > 250 ? 'The lathe swings 250 mm' : k === 'bore' && q >= p.stock.d ? 'smaller than the bar' : k !== 'bore' && !(q > 0) ? 'more than 0' : null) }); if (v !== null) { p.stock[k] = v; changed(); draw(); } } }, h('span', {}, l.toLowerCase().replace('ø', 'Ø')), h('b', {}, k === 'bore' && !p.stock.bore ? 'solid' : shape.n3(p.stock[k])));
    const draw = () => body.replaceChildren(row('Bar Ø', 'd', [10, 12, 16, 20, 25, 30, 40, 50, 60], ''), row('Out of the chuck', 'len', [20, 30, 40, 50, 60, 80, 100], 'from the jaws to the finished face'), row('Hole Ø of a tube', 'bore', [0], '0 = a solid bar')); draw(); sheet({ title: 'The bar', width: 560, body: () => body });
  }
  function load(p, n = 1) { C.pause(); part.cam = null; part.prog = p; part.hist.clear(); app.program = p; app.programChanged(); saved = p.inLibrary || ''; dirty = true; part.check = null; S.load(); S.regen(); S.paint(); step = n; paintAll(); }
  function openCam(s) { part.cam = { name: s.name, title: s.title || s.name, gcode: s.gcode, stock: s.stock, setup: s.setup }; dirty = true; part.check = null; }

  S.regen(); S.paint(); paintAll();
  return {
    get hist() { return part.hist; },
    load, get program() { return part.prog; }, get result() { return part.result; }, setMode(m) { if (m === 'sim') { go(2); return; } S.view = m === '3d' ? '3d' : 'cut'; S.paint(); },
    start: () => go(0), openWizard(p) { if (p && p !== part.prog) load(p, 2); part.cam = null; go(2); }, open(s) { openCam(s); go(2); }, check(s) { return s.ops ? this.openWizard(s) : this.open(s); }, change: (o) => C.change(o),
    show(sub) { if (sub === 'shape' && part.cam && app.program) { part.cam = null; dirty = true; } if (sub === 'shape') go(1); else if (sub === 'check') go(2); else if (sub === 'send') go(3); else if (sub === 'start') go(0); else go(step); if (app.tools !== part.toolsAt) { part.toolsAt = app.tools; dirty = true; S.regen(); S.paint(); paintBar(); } },
    hide() { C.pause(); }, S, C,
  };
}
