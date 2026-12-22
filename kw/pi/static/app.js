// KW ELS Pi app: shell, connection, shared state. The app plans and guides; the H5 moves the machine.
import { api } from './api.js';
import { Els, B } from './els.js';
import { H5Sim } from './h5sim.js';
import { h, $, clear, toast, confirmBox, fmt, keySource } from './ui.js';
import { TEMPLATES, fromTemplate } from './templates.js';
import { generate } from './gen.js';
import { icon } from './icons.js';
import { DEFAULT_MACHINE } from './gen.js';
import * as runView from './views/run.js';
import * as droView from './views/dro.js';
import * as createView from './views/create.js';
import * as programsView from './views/programs.js';
import * as importView from './views/import.js';
import * as toolsView from './views/tools.js';
import * as machineView from './views/machine.js';
import * as dryrunView from './views/dryrun.js';
import * as assist from './views/assist.js';

const VIEWS = [
  ['dro', 'DRO', droView], ['run', 'Run', runView], ['create', 'Create', createView], ['programs', 'Programs', programsView],
  ['import', 'Import', importView], ['dryrun', 'Dry run', dryrunView], ['tools', 'Tools', toolsView], ['machine', 'Machine', machineView],
];

export const app = {
  api, els: new Els(), B, sim: null,
  machine: DEFAULT_MACHINE, tools: [], materials: [], config: {},
  views: {}, current: null,
  program: null,          // the wizard program being edited
  guidePlan: null,        // program shown in the DRO view
  embed: window.name === 'kwEmbed' || !!new URLSearchParams(location.search).get('embed'),
};
window.kwApp = app;

const q = new URLSearchParams(location.search);
if (q.get('debug')) {
  const box = document.createElement('pre');
  box.style.cssText = 'position:fixed;left:100px;bottom:0;right:0;max-height:200px;overflow:auto;margin:0;background:#4A0D0D;color:#fff;font:12px monospace;z-index:99;white-space:pre-wrap';
  const log = (t) => { box.textContent += t + '\n'; if (!box.parentNode) document.body.append(box); };
  window.addEventListener('error', (e) => log(`${e.message} @ ${e.filename}:${e.lineno}`));
  window.addEventListener('unhandledrejection', (e) => log(`promise: ${e.reason && (e.reason.stack || e.reason)}`));
}

async function boot() {
  await api.probe();
  const [config, machine, tools, materials] = await Promise.all([api.config(), api.machine(), api.tools(), api.materials()]);
  Object.assign(app, { config, machine: { ...DEFAULT_MACHINE, ...machine }, tools: tools.tools || [], materials: materials.materials || [] });
  app.program = loadDraft();
  buildShell();
  keySource.els = app.els;
  connect();
  if (app.embed) embedCommands();
  go(q.get('view') || 'run');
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

function buildShell() {
  const rail = $('#rail');
  rail.append(h('div.logo', {}, 'KW ELS'));
  for (const [id, label] of VIEWS) rail.append(h('button', { 'data-v': id, onclick: () => go(id) }, icon(id), label));
  rail.append(h('div.sp'));
  rail.append(h('button.assist', { 'data-v': 'assist', onclick: () => assist.toggle() }, icon('assist'), 'Assist'));

  const top = $('#top');
  app.ui = {
    conn: h('div.pill', {}, h('span.dot'), h('span', {}, 'ELS')),
    mode: h('div.pill.mode', {}, '—'),
    state: h('div.pill', {}, 'OFF'),
    prompt: h('div#prompt', {}, ''),
    sp: h('div#spmini', {}, h('div.v', {}, '0'), h('div.l', {}, 'rpm')),
  };
  const simBtn = h('button.sm.outline', { onclick: () => simPanel(), title: 'simulated machine panel' }, 'Machine panel');
  top.append(app.ui.conn, app.ui.mode, app.ui.state, app.ui.prompt, app.ui.sp);
  if (!app.embed) top.append(simBtn);
  top.append(h('button#stopbtn', { onclick: () => app.els.stop().catch((e) => toast(e.message, 'err')) }, 'STOP'));
  app.ui.simBtn = simBtn;

  const main = $('#main');
  for (const [id, , mod] of VIEWS) {
    const el = h('section.view', { 'data-v': id });
    main.append(el);
    app.views[id] = mod.mount(el, app);
  }
  assist.mount($('#assist'), app);

  app.els.on('conn', (ok) => { document.body.classList.toggle('noels', !ok); paintConn(ok); });
  app.els.on('status', (st) => { paintTop(st); for (const v of Object.values(app.views)) v.status && v.status(st); assist.status(st); });
  paintConn(app.els.connected);
}

export function go(id) {
  if (!app.views[id]) id = 'run';
  app.current = id;
  for (const el of document.querySelectorAll('.view')) el.classList.toggle('on', el.dataset.v === id);
  for (const b of document.querySelectorAll('#rail button[data-v]')) b.classList.toggle('on', b.dataset.v === id || (b.dataset.v === 'assist' && assist.isOpen()));
  for (const [vid, v] of Object.entries(app.views)) (vid === id ? v.show : v.hide)?.call(v);
}
app.go = go;

function paintConn(ok) {
  const c = app.ui.conn;
  c.className = 'pill ' + (ok ? (app.els.demo ? 'demo' : 'ok') : '');
  c.lastChild.textContent = ok ? (app.els.demo ? 'DEMO' : 'ELS') : 'NO ELS';
  if (app.ui.simBtn) app.ui.simBtn.style.display = app.els.demo ? '' : 'none';
  if (!ok) { app.ui.mode.textContent = '—'; app.ui.prompt.textContent = 'Not connected to the ELS: the machine works on its own panel.'; app.ui.prompt.className = 'k2'; }
}

function paintTop(st) {
  const u = app.ui;
  u.mode.textContent = st.modeName;
  let cls = 'pill', txt = 'OFF';
  if (st.estop) { cls = 'pill alarm'; txt = 'E-STOP'; }
  else if (st.paused) { cls = 'pill pause'; txt = 'PAUSED'; }
  else if (st.on) { cls = 'pill going'; txt = 'RUNNING'; }
  u.state.className = cls; u.state.textContent = txt;
  u.prompt.textContent = st.prompt || (st.on ? '' : 'START is on the machine panel');
  u.prompt.className = 'k' + (st.estop ? 3 : st.promptKind);
  u.sp.firstChild.textContent = st.rpm;
  u.sp.lastChild.textContent = st.sp && st.sp.prog ? `S${st.sp.cmd} · ${st.sp.ov}%` : 'rpm';
}

// ---------------------------------------------------------------- shared actions

app.saveTools = async (list) => { app.tools = list; await api.saveTools({ tools: list }); };
app.saveMachine = async (m) => { app.machine = m; await api.saveMachine(m); };
app.material = (id) => app.materials.find((m) => m.id === id) || null;
app.tool = (id) => app.tools.find((t) => t.id === id) || null;

app.setProgram = (p, { open = true } = {}) => {
  app.program = p; saveDraft();
  app.views.create.load(p);
  if (open) go('create');
};
app.programChanged = () => saveDraft();
// check a program on the lathe model before sending: src = { name, title, gcode, stock?, material? } or a wizard program
app.dryrun = (src) => { if (src.ops) app.views.dryrun.openWizard(src); else app.views.dryrun.open(src); go('dryrun'); };

// send G-code to the ELS: only while idle, with the operator's confirmation
// Commands from the mockup page (guided tour). Only what a person could do by touching the screen.
function embedCommands() {
  const ctx = () => ({ machine: app.machine, materials: app.materials, tools: app.tools });
  const cmds = {
    go: ({ view }) => go(view),
    template: ({ id, view = 'create', mode }) => { const t = TEMPLATES.find((x) => x.id === id); if (!t) return; app.setProgram(fromTemplate(t)); go(view); if (mode && app.views.create) app.views.create.setMode(mode); },
    guide: ({ style, step } = {}) => { if (app.program) { app.guide(app.program); app.guideView.at(style, step); } },
    import: ({ name, text }) => { app.views.import.openGcode(name, text); go('import'); },
    dryrun: ({ id, setup }) => { const t = id && TEMPLATES.find((x) => x.id === id); if (t) app.setProgram(fromTemplate(t), { open: false }); if (app.program) { app.dryrun(app.program); if (setup) app.views.dryrun.change(setup); } },
    send: async ({ ask = false }) => { if (!app.program) return; const r = generate(app.program, ctx()); if (r.errors.length) { toast(r.errors[0], 'err'); return; } await app.sendToEls(app.program.name || 'part', r.gcode, { ask }); },
    assist: ({ open, text }) => { assist.toggle(open); if (text) assist.ask(text); },
    target: ({ axis, value }) => axis === 'x' ? app.els.guideX(value).catch(() => {}) : app.els.guideZ(value).catch(() => {}),
  };
  window.addEventListener('message', (e) => {
    if (e.source !== window.parent || !e.data || !e.data.kwCmd) return;
    const f = cmds[e.data.kwCmd]; if (f) f(e.data);
  });
  window.parent.postMessage({ kwReady: true }, '*');
}

app.sendToEls = async (name, gcode, { ask = true, select = true } = {}) => {
  const els = app.els;
  if (!els.connected) { toast('ELS not connected', 'err'); return false; }
  if (!els.idle) { toast('The ELS is working: programs are sent only while it is stopped', 'warn', 4000); return false; }
  const lines = gcode.split('\n').length, kb = (new TextEncoder().encode(gcode).length / 1024).toFixed(1);
  if (ask && !(await confirmBox({ title: `Send "${name}" to the ELS?`, text: `${lines} lines, ${kb} kB. The ELS stores it in its own memory and runs it from there; START stays on the machine.`, ok: 'Send' }))) return false;
  const bar = h('i', { style: { width: '0%' } });
  const t = h('div.toast', {}, `Sending ${name}…`, h('div.progress', { style: { marginTop: '8px', width: '320px' } }, bar));
  $('#toasts').append(t);
  try {
    await els.upload(name, gcode, (p) => { bar.style.width = `${Math.round(p * 100)}%`; });
    if (select) await els.select(name).catch(() => {});
    t.remove(); toast(`${name} is on the ELS. Press START on the machine.`, 'ok', 4000);
    return true;
  } catch (e) { t.remove(); toast(e.message, 'err', 5000); return false; }
};

function loadDraft() { try { return JSON.parse(localStorage.getItem('kw-els:draft')) || null; } catch { return null; } }
function saveDraft() { try { localStorage.setItem('kw-els:draft', JSON.stringify(app.program)); } catch { /* full */ } }

// simulated machine panel (demo only): what the physical panel does
function simPanel() {
  const sim = app.sim; if (!sim) return;
  const layer = $('#layer');
  const back = h('div.overlay');
  const pot = h('input.scrub', { type: 'range', min: 0, max: 100, value: Math.round(sim.pot * 100), oninput: (e) => sim.setPot(e.target.value / 100) });
  const sw = (v, l) => h('button' + (sim.spinSwitch === v ? '.on' : ''), { onclick: (e) => { sim.setSpindleSwitch(v); e.target.parentNode.querySelectorAll('button').forEach((b) => b.classList.remove('on')); e.target.classList.add('on'); } }, l);
  const hold = (code, label) => h('button.big', { onpointerdown: () => sim.panel(code, true), onpointerup: () => sim.panel(code, false), onpointerleave: () => sim.panel(code, false) }, label);
  back.append(h('div.dialog', { style: { width: '720px' } },
    h('div.np-head', {}, h('div', {}, h('h2', {}, 'Machine panel (simulated)'), h('div.dim.small', {}, 'In the real setup these are the physical controls next to the Nextion screen.')), h('button.ghost', { onclick: () => back.remove() }, '✕')),
    h('div.row', {}, h('button.big.go.wide', { onclick: () => sim.panel(B.ON) }, 'Cycle START'), h('button.big.wide', { onclick: () => sim.panel(B.OFF) }, 'Cycle STOP'),
      h('button.big' + (sim.estop ? '.on' : ''), { onclick: () => sim.setEstop(true) }, 'E-STOP')),
    h('div.label', {}, 'Machine and spindle'), h('div.row', {}, h('button.big.wide', { onclick: () => sim.machineReset() }, 'RESET'), h('button.big.danger-fill.wide', { onclick: () => sim.spindleStop() }, 'STOP')),
    h('div.label', {}, 'Spindle switch'), h('div.seg', {}, sw(1, 'F'), sw(0, '0'), sw(-1, 'R')),
    h('div.label', {}, 'SPEED pot'), pot,
    h('div.label', {}, 'Jog (hold)'), h('div.row', {}, hold(B.LEFT, '◀ Z'), hold(B.RIGHT, 'Z ▶'), hold(B.UP, '▲ X'), hold(B.DOWN, 'X ▼'))));
  layer.append(back);
}
app.simPanel = simPanel;

boot().catch((e) => { document.body.append(h('pre', { style: { color: '#ff7b72', padding: '20px' } }, String(e.stack || e))); });
export { fmt, clear };
