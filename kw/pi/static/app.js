// KW ELS big screen: shell, connection, shared state. The app plans and guides; the ELS moves the machine.
// Five places (Lathe, Part, Library, Tools, Settings) and the assistant as a drawer. The top bar never moves and nothing covers it:
// state, one line that says what START does now, rpm, STOP CYCLE.
import './store.js';
import { api } from './api.js';
import { Els, B } from './els.js';
import { H5Sim } from './h5sim.js';
import { h, $, clear, toast, undoToast, confirmBox, fmt, keySource, closeDialogs, setNotifier } from './ui.js';
import { TEMPLATES, fromTemplate } from './templates.js';
import { generate, DEFAULT_MACHINE } from './gen.js';
import { icon } from './icons.js';
import { watchKeys } from './keyjoy.js';
import { describe, short, num } from './views/lathe/model.js';
import { deepKind } from './views/lathe/depth.js';
import { programInLimits } from './views/lathe/zeros.js';
import { parseGcode } from './stock.js';
import * as assist from './views/assist.js';
import { withWear } from './rerun.js';
import { pointList } from './editor/points.js';
import { toggleHelp, closeHelp } from './help.js';

export const VIEWS = [['dro', 'DRO'], ['lathe', 'Lathe'], ['part', 'Part'], ['library', 'Library'], ['tools', 'Tools'], ['settings', 'Settings']];
const FILES = { dro: ['dro'], lathe: ['lathe'], part: ['part'], library: ['library'], tools: ['tools'], settings: ['machine'] };
// old names of the views, still used by links and by the assistant: [view, what to open in it]
const ALIAS = { run: ['lathe'], create: ['part', 'shape'], dryrun: ['part', 'check'], programs: ['library', 'mine'], import: ['library', 'usb'], machine: ['settings'] };

const ls = { get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sandboxed page: kept until reload */ } } };

export const app = {
  api, els: new Els(), B, sim: null,
  machine: DEFAULT_MACHINE, tools: [], materials: [], config: {},
  views: {}, current: null,
  program: null,                                         // the part being edited
  active: { tool: null, tail: null, ...ls.get('kw-active', {}) },
  workMaterial: ls.get('kw-material', null),             // material of manual jobs, chosen in Lathe
  embed: window.name === 'kwEmbed' || !!new URLSearchParams(location.search).get('embed'),
};
window.kwApp = app;

const q = new URLSearchParams(location.search);
if (q.get('debug')) {
  const box = document.createElement('pre');
  box.style.cssText = 'position:fixed;left:100px;bottom:0;right:0;max-height:200px;overflow:auto;margin:0;background:#4A0D0D;color:#fff;font:14px monospace;z-index:99;white-space:pre-wrap';
  const log = (t) => { box.textContent += t + '\n'; if (!box.parentNode) document.body.append(box); };
  window.addEventListener('error', (e) => log(`${e.message} @ ${e.filename}:${e.lineno}`));
  window.addEventListener('unhandledrejection', (e) => log(`promise: ${e.reason && (e.reason.stack || e.reason)}`));
}

async function boot() {
  app.setTheme(ls.get('kw-theme', 'dark'));
  await api.probe();
  const [config, machine, tools, materials] = await Promise.all([api.config(), api.machine(), api.tools(), api.materials()]);
  Object.assign(app, { config, machine: { ...DEFAULT_MACHINE, ...machine }, tools: tools.tools || [], materials: materials.materials || [] });
  app.program = ls.get('kw-els:draft', null);
  if (app.active.tool && !app.tool(app.active.tool)) app.active.tool = null;
  if (app.active.tail && !app.tool(app.active.tail)) app.active.tail = null;
  pointList(app);
  await buildShell();
  keySource.els = app.els;
  connect();
  if (app.embed) embedCommands();
  go(q.get('view') || ls.get('kw-view', 'lathe'));
  if (q.get('assist')) assist.toggle(true);
}

// Embedded in the mockup page: the H5 simulator runs in the parent page and talks to this app through postMessage,
// exactly the JSON lines a real WebSocket to the H5 would carry.
function parentBridge() {
  const fns = new Set();
  window.addEventListener('message', (e) => { if (e.source === window.parent && e.data && e.data.kwH5) for (const f of fns) f(e.data.kwH5); });
  return { send: (text) => window.parent.postMessage({ kwPi: text }, '*'), onMessage: (f) => { fns.add(f); return () => fns.delete(f); } };
}

export function connect() {
  const url = q.get('h5') || app.config.h5;
  if (app.embed) { app.els.useSim(parentBridge()); app.sim = null; app.els.demo = true; return; }
  if (q.get('demo') || url === 'demo' || api.offline || !url) {
    app.sim = app.sim || new H5Sim({ speed: 1, programs: [] });
    app.els.useSim(app.sim);
  } else {
    app.sim = null;
    app.els.connect(url);
  }
}
app.reconnect = connect;

// ---------------------------------------------------------------- shell
async function load(id) {
  for (const f of FILES[id]) {
    try { return await import(`./views/${f}.js`); } catch (e) { console.warn(`view ${f}: ${e.message}`); }
  }
  return { mount: (el) => { el.append(h('div.empty', {}, 'This page is not here yet.')); return {}; } };
}

async function buildShell() {
  const rail = $('#rail'); rail.append(h('div#modebadge', { hidden: true, title: 'The MODE switch on the panel' }));
  for (const [id, label] of VIEWS) rail.append(h('button', { 'data-v': id, onclick: () => go(id) }, icon(id), label));
  rail.append(h('div.sp'));
  const simBtn = h('button.simbtn', { onclick: () => simPanel(), title: 'The controls next to the Nextion, simulated' }, icon('panel'), 'Demo panel');
  if (!app.embed) rail.append(simBtn);
  rail.append(h('button.assist', { 'data-v': 'assist', onclick: () => assist.toggle() }, icon('assist'), 'Assist'));

  const u = app.ui = {
    state: h('div#state', {}, ''), line: new TopLine(), rpm: h('b', {}, '0'), dir: h('span', {}, 'rpm'), simBtn,
    stop: h('button#stopbtn', { onclick: () => app.els.stop().catch((e) => toast(e.message, 'err')) }, h('b', {}, 'STOP CYCLE'), h('span', {}, 'the spindle keeps turning')),
  };
  u.sp = h('div#rpm', {}, h('div', {}, u.rpm, u.dir), h('i', {}));
  $('#top').append(u.state, u.line.el, h('button#helpbtn', { 'aria-label': 'Help: what is this page?', onclick: () => toggleHelp(app) }, '?'), u.sp, u.stop);
  setNotifier((m) => u.line.say(m));

  const main = $('#main');
  await Promise.all(VIEWS.map(async ([id]) => {
    const el = h('section.view', { 'data-v': id }), mod = await load(id);
    main.append(el);
    try { app.views[id] = mod.mount(el, app) || {}; } catch (e) { console.warn(`view ${id}`, e); clear(el).append(h('div.empty', {}, `This page could not be opened: ${e.message}`)); app.views[id] = {}; }
  }));
  for (const [old, [id]] of Object.entries(ALIAS)) if (!Object.hasOwn(app.views, old)) Object.defineProperty(app.views, old, { get: () => app.views[id], enumerable: false });
  assist.mount($('#assist'), app);

  let was = false;
  app.els.on('conn', (ok) => { document.body.classList.toggle('noels', !ok); paintTop(); for (const [id] of VIEWS) app.views[id].conn?.(ok); });
  app.els.on('status', (st) => {
    zeroFromPanel(st);
    if (st.on && !was) { closeDialogs(); if (app.current !== 'lathe' && !(app.current === 'dro' && st.mode < 2)) go('lathe'); app.views.lathe.started?.(st); }      // the machine starts: show it
    if (!!st.on !== was) app.ui.line.say({ done: true });
    was = !!st.on; modeLever(st);
    paintTop(st); for (const [id] of VIEWS) app.views[id].status?.(st); assist.status(st);
  });
  // a keyboard, when there is one: Ctrl / Cmd + Z, with Shift = again
  document.addEventListener('keydown', (e) => { if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z' || /INPUT|TEXTAREA/.test(e.target.tagName) || $('#layer').childElementCount) return; const H = app.current === 'part' ? app.views.part.hist : ['dro', 'lathe'].includes(app.current) && app.points ? app.points.hist : null; if (H) { e.preventDefault(); (e.shiftKey ? H.redo : H.undo)(); } });
  document.body.classList.toggle('noels', !app.els.connected);
  paintTop();
}

// The MODE lever on the panel chooses what the screen offers: MANUAL = the DRO and feeding by hand, AUTO = cycles, parts and programs. The lever is the
// only master, so the screen can never say something else than the panel. A machine without the lever (st.md missing) shows everything.
const ONLY = { manual: ['dro', 'tools', 'settings'], auto: ['dro', 'lathe', 'part', 'library', 'tools', 'settings'] };      // the DRO starts nothing by itself: it is there in both
let leverSaid = '';
function modeLever(st) {
  const now = st.md ? st.mdNow : null, badge = $('#modebadge'); if (st.md && st.md !== st.mdNow) { if (leverSaid !== st.md) toast(`MODE goes to ${st.md.toUpperCase()} when this is over. STOP ends it`, 'warn', 6000); leverSaid = st.md; } else leverSaid = '';
  if (now === (app.mode || null)) return; app.mode = now; badge.textContent = now ? now.toUpperCase() : ''; badge.hidden = !now;
  for (const b of document.querySelectorAll('#rail button[data-v]')) b.hidden = !!now && b.dataset.v !== 'assist' && !ONLY[now].includes(b.dataset.v);
  if (now === 'manual') go('dro'); else if (now === 'auto' && app.current === 'dro') go('lathe');
}

export function go(id, sub) {
  closeHelp();
  const a = ALIAS[id]; if (a) { sub = sub ?? a[1]; id = a[0]; }
  if (app.mode === 'manual' && ['lathe', 'part', 'library'].includes(id) && sub !== 'zeros') { toast('Turn MODE on the panel to AUTO for this', 'warn', 4000); return false; }
  if (id === 'assist') { assist.toggle(true); return; }
  if (!app.views[id]) id = 'lathe';
  const changed = app.current !== id; app.current = id; if (changed) closeDialogs(); if (id === 'dro' || id === 'lathe') ls.set('kw-view', id);
  for (const el of document.querySelectorAll('.view')) el.classList.toggle('on', el.dataset.v === id);
  for (const b of document.querySelectorAll('#rail button[data-v]')) b.classList.toggle('on', b.dataset.v === id || (b.dataset.v === 'assist' && assist.isOpen()));
  for (const [vid] of VIEWS) { const v = app.views[vid]; if (vid === id) v.show?.(sub); else if (changed) v.hide?.(); }
  if (app.ui) paintTop();
}
app.go = go;

// The line: wraps to two lines; a longer text runs slowly to its end and back (or turns pages when animations are off). Never cut.
class TopLine {
  constructor() { this.txt = h('div.t'); this.act = h('div.act'); this.el = h('div#line', { role: 'status' }, h('div.clip', {}, this.txt), this.act); this.base = { text: '', kind: '' }; this.note = null; new ResizeObserver(() => { this.shown = ''; this.paint(); }).observe(this.el); }
  set(text, kind) { if (text === this.base.text && kind === this.base.kind) return; this.base = { text, kind }; if (kind === 'alarm' || (kind === 'warn' && this.note && !this.note.action && ['ok', 'info'].includes(this.note.kind))) this.note = null; if (!this.note) this.paint(); }
  say(m) {                                                              // a message for a while, with an optional button
    clearTimeout(this.timer); if (m.done) { this.note = null; this.paint(); return; }
    this.note = m; this.paint(); if (m.ms !== Infinity) this.timer = setTimeout(() => { this.note = null; this.paint(); }, m.ms || 3000);
  }
  paint() {
    const n = this.note, text = n ? n.text : this.base.text, kind = n ? { ok: 'ok', err: 'err', warn: 'warn', info: 'info' }[n.kind] || '' : this.base.kind, id = `${text}|${kind}|${n && n.action ? n.action.label + (n.action.also ? n.action.also.label : '') : ''}|${n && n.progress !== undefined}`;
    if (n && n.progress !== undefined && this.bar && id === this.shown) { this.bar.style.width = `${Math.round(n.progress * 100)}%`; return; }
    if (id === this.shown) return; this.shown = id; this.el.className = kind ? `k-${kind}` : ''; clear(this.act); this.bar = null;
    if (n && n.action) this.act.append(h('button', { onclick: () => { const f = n.action.fn; clearTimeout(this.timer); this.note = null; this.paint(); f(); } }, n.action.label));
    if (n && n.action && n.action.also) this.act.append(h('button', { onclick: () => { const f = n.action.also.fn; clearTimeout(this.timer); this.note = null; this.paint(); f(); } }, n.action.also.label));
    if (n && n.progress !== undefined) { this.bar = h('i', { style: { width: `${Math.round(n.progress * 100)}%` } }); this.act.append(h('div.progress', {}, this.bar)); }
    this.fit(text);
  }
  fit(text) {
    const t = this.txt, box = t.parentElement; clearInterval(this.pages); if (this.anim) { this.anim.cancel(); this.anim = null; }
    t.className = 't'; t.textContent = text; t.style.transform = '';
    if (!box.clientHeight || t.scrollHeight <= box.clientHeight + 2) return;
    t.classList.add('small'); if (t.scrollHeight <= box.clientHeight + 2) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {      // pages of whole words
      const words = text.split(' '), pages = []; let cur = '';
      for (const w of words) { t.textContent = cur ? `${cur} ${w} …` : `${w} …`; if (t.scrollHeight > box.clientHeight + 2 && cur) { pages.push(`${cur} …`); cur = w; } else cur = cur ? `${cur} ${w}` : w; }
      pages.push(cur); let i = 0; const flip = () => { t.textContent = pages[i++ % pages.length]; }; flip(); this.pages = setInterval(flip, 3500); return;
    }
    t.className = 't run'; const over = t.scrollWidth - box.clientWidth; if (over <= 0) return;
    const go = over / 60 * 1000, pause = 1800, all = 2 * go + 2 * pause, k = (v) => Math.min(1, v / all);
    this.anim = t.animate([{ transform: 'none', offset: 0 }, { transform: 'none', offset: k(pause) }, { transform: `translateX(${-over}px)`, offset: k(pause + go) }, { transform: `translateX(${-over}px)`, offset: k(2 * pause + go) }, { transform: 'none', offset: 1 }], { duration: all, iterations: Infinity });
  }
}

// Away from Lathe the line says only where the tool is; the DRO has its own words; an alarm, a cycle and a pause show everywhere.
function topLine(st, ok) {
  const V = app.views, x = ok && st && V.lathe && V.lathe.line ? V.lathe.line(st) : {}, d = x.own || describe(st, ok, x); if (!ok || !st || !app.current || app.current === 'lathe' || ['ALARM', 'RUNNING', 'PAUSED'].includes(d.state)) return d;
  return app.current === 'dro' && V.dro.line ? V.dro.line(st) : { state: 'IDLE', cls: 'idle', line: `X Ø${num(2 * Math.abs(st.x.pos))}    Z ${num(st.z.pos)}`, kind: '' };
}
function paintTop(st = app.els.st) {
  const u = app.ui, ok = app.els.connected, d = topLine(st, ok);
  if (ok && !st) { u.state.textContent = '…'; u.state.className = 'idle'; u.line.set('Waiting for the lathe control', ''); return; }
  if (u.state.textContent !== d.state) u.state.textContent = d.state;
  u.state.className = d.cls; u.line.set(d.line, d.kind);
  u.stop.classList.toggle('live', !!(ok && st && (st.on || st.paused))); u.stop.disabled = !ok;
  u.stop.firstChild.textContent = ok ? 'STOP CYCLE' : 'NO LINK'; u.stop.lastChild.textContent = !ok ? 'use STOP on the panel' : st.tap && st.tap.phase && (st.on || st.paused) ? 'stops the chuck' : st.rpm > 0 ? 'the spindle keeps turning' : st.on || st.paused ? (st.gc ? 'ends the program' : 'ends the cycle') : 'nothing is running';
  if (!ok) { u.rpm.textContent = '—'; u.dir.textContent = 'rpm'; u.sp.className = ''; return; }
  const sp = st.sp || {}, dir = st.rpm > 0 ? (st.sim ? (st.sim.sw < 0 ? 'R' : 'F') : sp.dir ? (sp.dir < 0 ? 'R' : 'F') : '') : '';
  u.rpm.textContent = String(st.rpm ?? 0); u.dir.textContent = `rpm${dir ? ` ${dir}` : ''}${sp.run && sp.ctl && sp.ov && sp.ov !== 100 ? ` · ${sp.ov} %` : ''}`;
  u.sp.className = st.rpm > 0 ? 'on' : ''; u.sp.lastChild.style.width = `${Math.min(100, 100 * (st.rpm || 0) / (sp.max || 2000))}%`;
  u.simBtn.style.display = app.els.demo && app.sim ? '' : 'none';
}
app.paintTop = () => paintTop();

// ---------------------------------------------------------------- shared actions
app.setTheme = (t) => { app.theme = t === 'light' ? 'light' : 'dark'; document.documentElement.dataset.theme = app.theme; ls.set('kw-theme', app.theme); for (const v of Object.values(app.views)) v.theme?.(app.theme); };
app.saveTools = async (list) => { app.tools = list; await api.saveTools({ tools: list }); };
app.saveMachine = async (m) => { app.machine = m; await api.saveMachine(m); };
app.material = (id) => app.materials.find((m) => m.id === id) || null;
app.tool = (id) => app.tools.find((t) => t.id === id) || null;
app.els.material = () => deepKind(app.material(app.workMaterial));      // goes with every setup: the depth guard of the ELS has a limit for steel and one for aluminium
app.setMaterial = (id) => { app.workMaterial = id; ls.set('kw-material', id); };

app.setProgram = (p, { open = true } = {}) => {
  app.program = p; app.programChanged();
  (app.views.part.load || app.views.part.setProgram)?.call(app.views.part, p);
  if (open) go('part', 'shape');
};
app.programChanged = () => ls.set('kw-els:draft', app.program);
// check a program before sending: src = { name, title, gcode, stock?, material? } or a wizard program
app.dryrun = (src) => {
  const v = app.views.part, f = src.ops ? v.openWizard || v.check : v.open || v.check;
  if (src.ops && src !== app.program) app.setProgram(src, { open: false });
  go('part', 'check'); f?.call(v, src);
};

// ---------------------------------------------------------------- the tool in the holder and in the tailstock, one table of offsets
// frame = the offset the ELS coordinates stand for now, null = not known (a new face was touched with a tool that was never measured). tool.offX / offZ (mm, ELS signs) are measured against the first tool.
const frame = { x: 0, z: 0, ...ls.get('kw-frame', {}) }, OFF = { x: 'offX', z: 'offZ' };
const known = (t, k) => t && Number.isFinite(t[OFF[k]]);
const saveActive = () => { ls.set('kw-active', app.active); ls.set('kw-frame', frame); };
app.offsetKnown = (t) => known(t, 'x') && known(t, 'z');
app.setActive = async (o) => {
  if (o.tail !== undefined) { app.active.tail = o.tail; saveActive(); }
  if (o.tool !== undefined && o.tool !== app.active.tool) {
    const t = app.tool(o.tool), st = app.els.st; if (st && (st.on || st.paused) && !(st.paused && st.gc)) { toast('The tool can be changed when the cycle is over', 'warn'); return false; }
    const miss = [];
    for (const k of ['x', 'z']) if (known(t, k) && frame[k] !== null) { const d = t[OFF[k]] - frame[k]; if (Math.abs(d) > 1e-6 && st) { try { await newPos(k, st[k].pos + d); } catch (e) { toast(e.message, 'err'); return false; } } frame[k] = t[OFF[k]]; } else if (t) miss.push(k === 'x' ? 'the Ø' : 'the face');
    app.active.tool = o.tool; saveActive();
    if (t) toast(miss.length ? `${t.name} is new here: touch ${miss.join(' and ')} with it` : `${t.name}: X and Z now belong to its tip`, miss.length ? 'warn' : 'ok', 5000);
  }
  for (const [id] of VIEWS) app.views[id].active?.(app.active);
  return true;
};
// other numbers at the same place: while they change nothing that follows the tool may take it for a motion (app.zeroing, dro.js)
app.paintTop = (st) => paintTop(st);
app.zeroGen = { x: 0, z: 0 };      // counts every new zero of an axis: a place that was remembered before is worth nothing after it
async function newPos(k, v) { app.zeroing = true; app.zeroGen[k]++; try { await app.els.pos(k, v); } finally { app.zeroing = false; before = null; } }
// Z = 0 pressed on the Nextion, or a Z typed on the keypad: the numbers jump, the tool does not. The part and the points go with it, as with the button here.
// Known by the limits of the machine: they jump by the same way. Without limits: the tool stood, the new Z is exactly 0 or the number that was just typed, and no stop or target is there.
let before = null;
function zeroFromPanel(st) {
  const p = before, calm = !st.on && !st.paused; before = calm && !app.zeroing ? { z: st.z.pos, since: p && p.z === st.z.pos ? p.since : performance.now(), lim: st.lim ? [st.lim.chuck ?? null, st.lim.tail ?? null] : [null, null], x: st.x.pos, num: st.num && st.num.active ? Number(st.num.text) : null, guide: st.guide && st.guide.axis === 'z' ? st.guide.target : null, stops: [st.z.stopA, st.z.stopB] } : null;
  if (!p || !before || !app.points) return; const d = st.z.pos - p.z, P = app.points; if (p.num !== null && before.num === null && st.x.pos !== p.x && Math.abs(2 * Math.abs(st.x.pos) - p.num) < 2e-3) P.part.hands = null;      // an X typed on the keypad is no cut
  if (Math.abs(d) < 1e-6 || performance.now() - p.since < 120 || !(P.part.known || P.part.touched || P.face !== null || P.pts.length)) return; const i = p.lim.findIndex((v, n) => v !== null && before.lim[n] !== null);
  if (i >= 0 ? Math.abs(before.lim[i] - p.lim[i] - d) > 2e-3 : !(p.num !== null && before.num === null && Math.abs(st.z.pos - p.num) < 2e-3) && !(st.z.pos === 0 && ![p.guide, ...p.stops].some((v) => v === 0) && Math.abs(d) > 1.5)) return;
  app.points.shiftZero(d); app.lathe && app.lathe.auto.shifted(d);
}
// kind 'x': value = the measured Ø; kind 'z': value = Z here (0 = the face). scope 'all' | 'tool' answers the question about Z beforehand.
app.touchOff = async (kind, value, { scope = null, quiet = false, face = false, at = null, tail = '' } = {}) => {      // at = { x, z }: the place that was remembered, the tool may have been driven away since
  const k = kind === 'z' ? 'z' : 'x', st = app.els.st, t = app.tool(app.active.tool); if (!st) return false;
  if (st.on && !st.paused || st.paused && !(st.gc && st.gc.prog)) { toast('Not while the cycle is running', 'warn'); return false; }
  const was = at ? at[k] : st[k].pos, now = k === 'x' ? -Math.abs(value) / 2 : Number(value), d = now - was, others = app.tools.some((q) => q !== t && known(q, k)), old = t && t[OFF[k]], oldFrame = frame[k];
  // X: the centre line never moves, so a correction belongs to this tool. Z: it may be a new face for all of them, so ask.
  let own = !!t && (k === 'x' || !others), next = oldFrame;
  if (t && k === 'z' && others && oldFrame !== null) { if (!scope) scope = await chooseFace(t, known(t, k), Number(value)); if (!scope) return false; own = scope === 'tool'; }
  if (own) next = !others ? 0 : oldFrame === null ? (known(t, k) ? old : null) : oldFrame + d; else if (t && k === 'z') next = known(t, k) ? old : others ? null : 0;
  try { await newPos(k, at ? st[k].pos + d : now); } catch (e) { toast(e.message, 'err'); return false; }
  const Q = app.points, had = k === 'x' && Q ? Q.part.snap() : null, fixed = !!had && Q.part.corrected(at ? at.z : st.z.pos, 2 * Math.abs(was), Math.abs(value), !!t && (t.kind === 'bore' || !!t.inside)), rev = fixed ? Q.part.applied : 0; if (fixed) Q.tell();      // the measured Ø is right, the part follows it
  frame[k] = next; if (own && next !== null) { t[OFF[k]] = next; app.saveTools(app.tools).catch(() => {}); }
  if (k === 'z' && app.lathe) app.lathe.auto.shifted(d); const moves = k === 'z' && scope !== 'tool' && app.points; const undoP = moves ? app.points.shiftZero(d) : null, undoF = k === 'z' && face && app.points ? app.points.setFace(now) : null;      // a new zero never moves the bar against the tool: the bar, what was turned and the points go with it
  saveActive(); for (const [id] of VIEWS) app.views[id].active?.(app.active);
  const P = app.points, here = k === 'z' && P && !quiet && !face && Math.abs(P.faceZ() - Number(value)) > 1e-6 ? { label: 'THE BAR STARTS HERE', fn: () => P.change(P.pts, '', P.bar, +Number(value).toFixed(3)) } : null;
  if (!quiet) undoToast((k === 'x' ? `X is Ø${short(2 * Math.abs(now))} here. It was Ø${short(2 * Math.abs(was))}` : `Z is ${short(now)} here. It was ${short(was)}`) + (tail ? `. ${tail}` : ''), async () => {
    const s = app.els.st; try { await newPos(k, s[k].pos - d); } catch (e) { toast(e.message, 'err'); return; }
    if (fixed && Q.part.applied === rev) { Q.part.restore(had); Q.tell(); } if (undoF) undoF(); if (undoP) undoP(); frame[k] = oldFrame; if (own) { if (old === undefined) delete t[OFF[k]]; else t[OFF[k]] = old; app.saveTools(app.tools).catch(() => {}); } saveActive(); toast('Zero is back where it was', 'ok');
  }, 10000, here);
  return true;
};
// The tool really touches the face of the bar at Z = value: a new zero there, and the bar starts there
app.touchFace = (value, o = {}) => app.touchOff('z', value, { ...o, face: true });
// The ELS itself moved an origin (measured Ø after a cycle): the tool in use keeps that correction.
app.originMoved = (k, d) => { const t = app.tool(app.active.tool); if (!known(t, k) || !Number.isFinite(d) || frame[k] === null) return; t[OFF[k]] += d; frame[k] += d; app.saveTools(app.tools).catch(() => {}); saveActive(); };
const chooseFace = (t, knows, z) => new Promise((resolve) => {
  const o = h('div.overlay'), done = (v) => { o.remove(); resolve(v); };
  o.append(h('div.dialog.ask', { style: { width: '760px' } }, h('h2', {}, `Z ${short(z)} is here. For which tools?`), h('div.two', {},
    h('button.choice.primary', { onclick: () => done('all') }, h('b', {}, 'All tools'), h('span', {}, 'a new zero for the whole part')), h('button.choice', { onclick: () => done('tool') }, h('b', {}, 'Only this tool'), h('span', {}, knows ? `${t.name}: corrects its length` : `the same zero as before: ${t.name} is remembered`))), h('div.row.end', {}, h('button.big.ghost', { onclick: () => done(null) }, 'Cancel'))));
  $('#layer').append(o);
});

// ---------------------------------------------------------------- programs
// What was sent from this screen, so that the lathe view can draw it when it is chosen on the panel.
const sent = () => ls.get('kw-sent', {});
// meta: rerun = this is one operation of another program, stale = changed here, the lathe still has the old text
app.remember = (name, text, program = null, meta = {}) => { const all = sent(); all[name] = { text, program, at: Date.now(), ...meta }; const keys = Object.keys(all).sort((a, b) => all[b].at - all[a].at); for (const k of keys.slice(12)) delete all[k]; ls.set('kw-sent', all); cache.delete(name); app.views.lathe && app.views.lathe.programChanged?.(name); };
const cache = new Map();
app.programOf = async (name) => {
  if (!name) return null; if (cache.has(name)) return cache.get(name);
  let r = sent()[name] || null;
  if (!r) { const p = await api.program(name).catch(() => null); if (p) r = p.gcode ? { text: p.gcode, program: p.ops ? p : null } : p.ops ? { text: generate(p, app.ctx()).gcode, program: p } : null; }
  if (!r) { const t = TEMPLATES.find((q2) => q2.id === name); if (t && app.sim && app.sim.progs && app.sim.progs.has(name)) r = { text: app.sim.progs.get(name), program: fromTemplate(t) }; }
  if (!r && app.sim && app.sim.progs && app.sim.progs.has(name)) r = { text: app.sim.progs.get(name), program: null };
  if (r) cache.set(name, r); return r;
};
app.ctx = () => ({ machine: app.machine, materials: app.materials, tools: app.tools });
app.partSteps = (p) => { if (p && go('lathe') !== false) app.views.lathe.steps(p); };
app.guide = app.partSteps;

// Send G-code to the ELS: only while it is idle. { program } keeps the part with it.
app.sendToEls = async (name, gcode, { ask = true, select = true, program = null, meta = {} } = {}) => {
  const els = app.els; if (!meta.rerun) try { gcode = withWear(gcode, app.tools, app.machine); } catch (e) { console.warn('tool wear', e); }
  if (!els.connected) { toast('No link to the lathe control', 'err'); return false; }
  if (!els.idle) { toast('The lathe is working. Programs are sent when it stands still', 'warn', 4000); return false; }
  const out = els.st && els.st.lim ? programInLimits(parseGcode(gcode), els.st.lim) : '';
  if (out) { toast(`${out}. It is not sent`, 'err', 9000); return false; }
  const lines = gcode.split('\n').length, kb = (new TextEncoder().encode(gcode).length / 1024).toFixed(1);
  if (ask && !(await confirmBox({ title: `Send "${name}" to the lathe?`, text: `${lines} lines, ${kb} kB. The ELS keeps it in its own memory. Nothing moves until you press START on the panel.`, ok: 'SEND' }))) return false;
  const line = app.ui.line, step = (p) => line.say({ text: `Sending ${name}`, kind: 'info', ms: Infinity, progress: p }); step(0);
  try {
    await els.upload(name, gcode, step);
    app.remember(name, gcode, program || (app.program && (app.program.name || 'part') === name ? JSON.parse(JSON.stringify(app.program)) : null), meta);
    if (select) await els.select(name).catch(() => {});
    line.say({ done: true }); toast(`${name} is on the lathe${select ? ' and chosen' : ''}`, 'ok', 4000);
    return true;
  } catch (e) { line.say({ done: true }); toast(e.message, 'err', 5000); return false; }
};

// Commands from the mockup page (guided tour). Only what a person could do by touching the screen.
function embedCommands() {
  const cmds = {
    go: ({ view }) => go(view),
    template: ({ id, view = 'part', mode }) => { const t = TEMPLATES.find((x) => x.id === id); if (!t) return; app.setProgram(fromTemplate(t)); go(view); if (mode) app.views.part.setMode?.(mode); },
    guide: ({ style, step } = {}) => { if (app.program) { app.partSteps(app.program); app.guideView?.at(style, step); } },
    import: ({ name, text }) => { go('import'); app.views.library.openGcode?.(name, text); },
    dryrun: ({ id, setup }) => { const t = id && TEMPLATES.find((x) => x.id === id); if (t) app.setProgram(fromTemplate(t), { open: false }); if (app.program) { app.dryrun(app.program); if (setup) app.views.part.change?.(setup); } },
    send: async ({ ask = false }) => { if (!app.program) return; const r = generate(app.program, app.ctx()); if (r.errors.length) { toast(r.errors[0], 'err'); return; } if (await app.sendToEls(app.program.name || 'part', r.gcode, { ask, program: app.program })) go('lathe'); },
    points: ({ list = [], bar = 0 }) => { pointList(app).set(list.map(([d, z]) => ({ d, z })), bar); },
    again: ({ op, name }) => app.views.lathe.again?.(op, name),
    assist: ({ open, text }) => { assist.toggle(open); if (text) assist.ask(text); },
    target: ({ axis, value }) => (axis === 'x' ? app.els.guideX(value) : app.els.guideZ(value)).catch(() => {}),
  };
  window.addEventListener('message', (e) => {
    if (e.source !== window.parent || !e.data || !e.data.kwCmd) return;
    const f = cmds[e.data.kwCmd]; if (f) f(e.data);
  });
  window.parent.postMessage({ kwReady: true }, '*');
  watchKeys(document, (m) => window.parent.postMessage({ kwKey: m }, '*'));      // arrows = the joystick of the mockup, which holds the lathe
}

// simulated machine panel (demo only): what the physical panel does. Stays open beside the work.
function simPanel() {
  const sim = app.sim; if (!sim) return; const old = $('#simpanel'); if (old) { old.remove(); return; }
  const pot = h('input.scrub', { type: 'range', min: 0, max: 100, value: Math.round(sim.pot * 100), oninput: (e) => sim.setPot(e.target.value / 100) });
  const sw = (v, l) => h('button' + (sim.spinSwitch === v ? '.on' : ''), { onclick: (e) => { sim.setSpindleSwitch(v); e.target.parentNode.querySelectorAll('button').forEach((b) => b.classList.remove('on')); e.target.classList.add('on'); } }, l);
  const hold = (code, label) => h('button', { onpointerdown: () => sim.panel(code, true), onpointerup: () => sim.panel(code, false), onpointerleave: () => sim.panel(code, false) }, label);
  const b = (label, fn, cls = '') => h('button' + cls, { onclick: fn }, label);
  const box = h('div#simpanel', {}, h('div.row', {}, h('b.grow', {}, 'Machine panel (demo)'), b('✕', () => box.remove(), '.ghost.x')),
    h('div.g3', {}, b('RESET', () => sim.machineReset(), '.primary'), b('STOP', () => sim.spindleStop(), '.danger-fill'), b('E-STOP', () => sim.setEstop(!sim.estop), '.danger')),
    h('div.g3', {}, b('START', () => sim.panel(B.ON), '.go'), b('PAUSE', () => sim.feedHold(), '.amber'), b('STOP cycle', () => sim.panel(B.OFF))),
    h('div.row', {}, h('div.seg', {}, sw(1, 'F'), sw(0, '0'), sw(-1, 'R')), pot),
    h('div.g4', {}, hold(B.LEFT, '◀ Z'), hold(B.RIGHT, 'Z ▶'), hold(B.UP, '▲ X'), hold(B.DOWN, 'X ▼')),
    h('div.g4', {}, ...['1', '2', '3', 'A', '4', '5', '6', 'B', '7', '8', '9', 'C', '*', '0', '#', 'D'].map((k) => b(k, () => sim.keypad(k)))));
  document.body.append(box);
}
app.simPanel = simPanel;

boot().catch((e) => { document.body.append(h('pre', { style: { color: '#ff7b72', padding: '20px' } }, String(e.stack || e))); });
export { fmt, clear };
