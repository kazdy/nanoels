// Assistant drawer: chat with Claude (online) or the small local model, by on-screen keyboard or voice (hold the mic).
// The server runs the model loop; tools that need the screen run here (live state, cutting data, preview, wizard,
// sending to the ELS after the operator confirms). The assistant cannot move the machine.
import { h, clear, keyboard, toast } from '../ui.js';
import { icon } from '../icons.js';
import { cutting } from '../cutting.js';
import { generate } from '../gen.js';
import { slug } from './create.js';

let app, root, chat, input, text = '', open = false, es = null, busy = false, provider = 'claude', speak = false, botEl = null, botText = '';
const remember = (v) => { try { localStorage.setItem('kw-els:session', v); } catch { /* storage blocked */ } };
let session = ''; try { session = localStorage.getItem('kw-els:session') || ''; } catch { /* storage blocked */ }
let rec = null, chunks = [], localState = null, agentState = null;

const SUGGEST = ['C45, Ø125 OD: speeds and feeds?', 'Which tool should I mount to finish aluminium?', 'Make an M10 hex bolt from Ø19 S235', 'I have a VCMT 160404 in an SVJBR holder: add it', 'What can this lathe not do?'];

export function mount(el, a) {
  app = a; root = el;
  const provSeg = h('div.seg', {}, h('button.on', { 'data-p': 'claude', onclick: () => setProvider('claude') }, 'Claude'), h('button', { 'data-p': 'local', onclick: () => setProvider('local') }, 'Local'));
  const speakBtn = h('button.sm', { onclick: () => { speak = !speak; speakBtn.classList.toggle('on', speak); speakBtn.textContent = speak ? 'Voice on' : 'Voice off'; } }, 'Voice off');
  chat = h('div.chat');
  input = h('div.input', {}, h('span.dim', {}, 'Ask about speeds, tools, a part…'));
  const mic = h('button.mic', { onpointerdown: (e) => startRec(e, mic), onpointerup: () => stopRec(mic), onpointerleave: () => stopRec(mic) }, icon('mic', 26));
  const suggest = h('div.suggest', {}, SUGGEST.map((s) => h('button', { onclick: () => send(s) }, s)));
  const compose = h('div.compose', {}, suggest, h('div.field', {}, input, mic));
  keyboard(compose, { onKey: (k) => { text = k === '\b' ? text.slice(0, -1) : text + k; paintInput(); }, onEnter: () => send(text) });
  el.append(h('div.head', {}, h('h2', {}, 'Assistant'), provSeg, h('div.sp'), speakBtn,
    h('button.sm', { onclick: reset }, 'New chat'), h('button.sm.ghost', { onclick: () => toggle(false) }, '✕')), chat, compose);
  note('Claude needs internet and a key (Settings, Assistant). Local works offline after you download it in Settings, Assistant.');
}

export const isOpen = () => open;
export function ask(t) { send(t); }
export function toggle(v) {
  open = v === undefined ? !open : v;
  root.classList.toggle('on', open);
  document.querySelector('#rail button[data-v="assist"]').classList.toggle('on', open);
  if (open) { connect(); refreshStatus(); }
}
export function status() { /* live state is read on demand */ }

async function refreshStatus() {
  agentState = await app.api.agentStatus().catch(() => null);
  localState = await app.api.localStatus().catch(() => null);
  const localOk = localState && localState.installed && localState.installed.llm && localState.enabled.llm;
  root.querySelector('[data-p="local"]').disabled = !localOk;
  if (provider === "claude" && agentState && !agentState.available && localOk) setProvider("local");
  if (agentState && !agentState.available && provider === "claude" && !chat.querySelector(".msg.user")) note(`Claude: ${agentState.reason}`);
}

function setProvider(p) { provider = p; for (const b of root.querySelectorAll('[data-p]')) b.classList.toggle('on', b.dataset.p === p); }

function paintInput() { clear(input); input.append(text ? text : h('span.dim', {}, 'Ask about speeds, tools, a part…'), h('span.caret')); }

function note(t, cls = 'note') { chat.append(h('div.msg.' + cls, {}, t)); chat.scrollTop = chat.scrollHeight; }

function connect() {
  if (es || app.api.offline) return;
  es = new EventSource(`/api/agent/events?session=${encodeURIComponent(session)}`);
  es.onmessage = (e) => handle(JSON.parse(e.data));
  es.onerror = () => { es.close(); es = null; setTimeout(() => open && connect(), 3000); };
}

function handle(ev) {
  if (ev.type === 'hello') { if (!session) { session = ev.session; remember(session); } return; }
  if (ev.type === 'text') { if (!botEl) { botEl = h('div.msg.bot'); botText = ''; chat.append(botEl); } botText += ev.delta; botEl.textContent = botText; }
  else if (ev.type === 'thinking') { /* summarized thinking is not shown on the small screen */ }
  else if (ev.type === 'tool_start') { botEl = null; }
  else if (ev.type === 'tool') chat.append(h('div.toolchip', {}, `${ev.ok ? '✓' : '✕'} ${label(ev.name)}${ev.summary ? ': ' + ev.summary : ''}`));
  else if (ev.type === 'ui_call') runUiTool(ev);
  else if (ev.type === 'notice') note(ev.text);
  else if (ev.type === 'error') note(ev.text, 'err');
  else if (ev.type === 'done') { busy = false; const said = botText; botEl = null; botText = ''; if (speak && said) say(said); }
  chat.scrollTop = chat.scrollHeight;
}

const LABELS = { get_machine: 'read machine config', get_tool_library: 'read tool magazine', save_tool: 'saved a tool', delete_tool: 'removed a tool', get_material: 'read material data',
  list_programs: 'listed programs', get_program: 'opened a program', save_program: 'saved a program', get_live_state: 'read the ELS', cutting_data: 'cutting data',
  preview_program: 'checked a program', open_in_wizard: 'opened it in Create', send_program_to_els: 'send to ELS', show_view: 'switched screen' };
const label = (n) => LABELS[n] || n;

async function send(t) {
  t = (t || '').trim();
  if (!t || busy) return;
  if (app.api.offline) { demoAnswer(t); return; }
  connect();
  busy = true; text = ''; paintInput();
  chat.append(h('div.msg.user', {}, t)); chat.scrollTop = chat.scrollHeight;
  try {
    const r = await app.api.agentPost('chat', { session, text: t, provider, context: context(), elsBusy: !!(app.els.st && app.els.st.on) });
    if (r.session && r.session !== session) { session = r.session; remember(session); if (es) { es.close(); es = null; connect(); } }
  } catch (e) { busy = false; note(e.message, 'err'); }
}

async function reset() { if (busy) return; await app.api.agentPost('reset', { session }).catch(() => {}); clear(chat); note('New chat.'); }

function context() {
  const p = app.program;
  return { screen: app.current, els: liveState(), wizard: p ? { title: p.title, material: p.material, stock: p.stock, ops: p.ops.map((o) => o.op) } : null, machine: app.machine.name };
}

function liveState() {
  const st = app.els.st;
  if (!app.els.connected || !st) return { connected: false };
  return { connected: true, demo: app.els.demo, mode: st.modeName, running: st.on, paused: st.paused, idle: st.idle, estop: !!st.estop,
    x_diameter: +(2 * Math.abs(st.x.pos)).toFixed(3), z: st.z.pos, rpm: st.rpm, spindle: st.sp, c_deg: st.c, guide: st.guide, program: st.gc, prompt: st.prompt, limits: st.lim || null, tool_in_use: app.active.tool, tailstock: app.active.tail };
}

// ---------------------------------------------------------------- browser-side tools
async function runUiTool(ev) {
  let result, isError = false;
  try { result = await UI_TOOLS[ev.name](ev.input || {}); } catch (e) { result = String(e.message || e); isError = true; }
  await app.api.agentPost('ui_result', { session, id: ev.id, result, is_error: isError }).catch(() => {});
}

const ctx = () => ({ machine: app.machine, materials: app.materials, tools: app.tools });
const summarize = (r) => ({ errors: r.errors, warnings: r.warnings, cycle_min: +r.stats.timeMin.toFixed(1), gcode_lines: r.stats.lines,
  operator_does: r.pauses.map((q) => q.text), first_lines: r.gcode.split('\n').slice(0, 14) });
const asProgram = (p) => ({ kind: 'wizard', name: p.name || slug(p.title || 'part'), title: p.title || p.name || 'Part', material: p.material, stock: p.stock || { d: 30, len: 60 }, ops: p.ops || [], ...(p.setup ? { setup: p.setup } : {}) });

const UI_TOOLS = {
  get_live_state: async () => liveState(),
  cutting_data: async ({ material, kind, dia, tool_material, tool_id, inside, pitch }) => {
    const m = app.material(material); if (!m) throw new Error(`unknown material ${material}`);
    const t = tool_id ? app.tool(tool_id) : null;
    const r = cutting({ material: m, toolMat: tool_material || (t ? t.material : 'carbide'), kind, dia, machine: app.machine, toolDia: t ? t.dia ?? t.d : 0, flutes: (t && t.flutes) || 2, inside: inside ?? !!(t && (t.kind === 'bore' || t.inside)), pitch: pitch || 0, live: !!t && t.slot !== 'tail' && (t.kind === 'drill' || t.kind === 'mill') });
    return { ...r, material: m.name, machine_max_rpm: app.machine.spindle.maxRpm, spindle_kw: app.machine.spindle.powerKw };
  },
  preview_program: async ({ program }) => summarize(generate(asProgram(program), ctx())),
  open_in_wizard: async ({ program }) => { const p = asProgram(program); app.setProgram(p); return { opened: true, ...summarize(generate(p, ctx())) }; },
  send_program_to_els: async ({ name }) => {
    let p;
    if (app.program && (app.program.name === name)) p = app.program; else p = await app.api.program(name);
    const gcode = p.kind === 'gcode' ? p.gcode : (() => { const r = generate(p, ctx()); if (r.errors.length) throw new Error(r.errors.join('; ')); return r.gcode; })();
    const ok = await app.sendToEls(name, gcode, { ask: true });
    return ok ? { sent: true, note: 'START on the panel runs it' } : { sent: false, note: 'not sent (declined, the lathe is working, or no link)' };
  },
  show_view: async ({ view }) => { if (view === 'check') app.go('part', 'check'); else app.go(view); return { shown: view }; },
};

// ---------------------------------------------------------------- voice
async function startRec(e, btn) {
  e.preventDefault();
  if (rec) return;
  const ls = localState;
  if (!ls || !ls.installed || !ls.installed.stt || !ls.enabled.stt) { toast('Speech to text is off: download it in Settings, Assistant', 'warn', 3500); return; }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    chunks = [];
    rec = new MediaRecorder(stream);
    rec.ondataavailable = (ev) => chunks.push(ev.data);
    rec.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
      rec = null;
      if (blob.size < 2000) return;
      note('…listening');
      try { const r = await app.api.stt(blob, '', !!(app.els.st && app.els.st.on)); chat.lastChild.remove(); if (r.text) send(r.text); else note('Did not catch that.'); } catch (err) { chat.lastChild.remove(); note(err.message, 'err'); }
    };
    rec.start();
    btn.classList.add('rec');
  } catch (err) { toast(`Microphone: ${err.message}`, 'err'); rec = null; }
}
function stopRec(btn) { btn.classList.remove('rec'); if (rec && rec.state === 'recording') rec.stop(); }

async function say(t) {
  const ls = localState;
  if (!ls || !ls.installed || !ls.installed.tts || !ls.enabled.tts) return;
  try { const blob = await app.api.tts(t.slice(0, 600), !!(app.els.st && app.els.st.on)); const a = new Audio(URL.createObjectURL(blob)); a.play(); } catch (e) { note(e.message, 'err'); }
}

// ---------------------------------------------------------------- offline copy (mockup, laptop without the server)
// No model here: a speeds-and-feeds question is answered from the same cutting data Part uses, and marked so.
const MAT_WORDS = [[/c45|1045/i, 'c45'], [/s235|mild/i, 's235'], [/4140|42crmo4|40hm/i, '40hm'], [/303/i, '303'], [/304|stainless|inox/i, '304'],
  [/7075/i, 'pa9'], [/alu|6082|6061/i, 'pa4'], [/brass|cw614/i, 'mosiadz'], [/bronze/i, 'braz'], [/pom|delrin|acetal/i, 'pom'], [/cast iron|gjl/i, 'zeliwo'], [/free.?cutting|11smn/i, 'automat']];
function demoAnswer(t) {
  chat.append(h('div.msg.user', {}, t));
  const mid = (MAT_WORDS.find(([re]) => re.test(t)) || [])[1];
  const dm = t.match(/(?:Ø|dia(?:meter)?\s*|od\s*)(\d+(?:[.,]\d+)?)/i) || t.match(/(\d+(?:[.,]\d+)?)\s*mm/i);
  const m = mid && app.material(mid);
  let text;
  if (m && dm) {
    const dia = parseFloat(dm[1].replace(',', '.'));
    const r = cutting({ material: m, toolMat: 'carbide', kind: 'rough', dia, machine: app.machine });
    const f = cutting({ material: m, toolMat: 'carbide', kind: 'finish', dia, machine: app.machine });
    chat.append(h('div.toolchip', {}, `✓ ${label('cutting_data')}: ${m.name}, Ø${dia}`));
    const t1 = app.tool('T1'), t2 = app.tool('T2');
    text = `${m.name}, Ø${dia} on the OD, carbide:\n` +
      `• Roughing${t1 ? ` (${t1.id} ${t1.insert})` : ''}: ${r.rpm} rpm (Vc ${r.vc} m/min), ${r.f} mm/rev, up to ${r.ap} mm depth per pass, about ${r.powerKw} kW.\n` +
      `• Finishing${t2 ? ` (${t2.id} ${t2.insert})` : ''}: ${f.rpm} rpm, ${f.f} mm/rev, ${f.ap} mm.\n` +
      (r.notes.length ? `Note: ${r.notes.join('; ')}.\n` : '') +
      `In a cycle set it with the SPEED knob. A program sets it by itself, the knob then gives 50 to 150 %.`;
  } else {
    text = 'In this offline copy I can only work out speeds and feeds, for example "C45, Ø125 OD: speeds and feeds?". On the lathe the assistant (Claude, or the small local model) also picks tools, makes parts and explains the screens.';
  }
  chat.append(h('div.msg.bot', {}, text), h('div.msg.note', {}, 'Sample answer computed in this offline copy, without a model.'));
  chat.scrollTop = chat.scrollHeight;
}
