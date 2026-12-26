// SETTINGS: numbers of this lathe, holding, connection, screens, assistant, and the list of known limits.
import { h, clear, fmt, textInput, pick, toast, confirmBox } from '../ui.js';
import { HOLD_DEFAULTS, HOLD_NAMES } from '../dryrun.js';
import { useCss } from './part.js';
import { numpad } from './create.js';
import { presetsOf, savePresets, presetText, askPresetName, askSpeed } from '../editor/cutset.js';

export const LIMITS = [
  ['Two axes, X and Z', 'plus the angle C when the spindle servo indexes. There is no Y axis: without a height slide flats are cut with the end of a mill that is wider than the flat, and every hole points at the centre line.'],
  ['No canned cycles', 'G71, G76 and similar are not understood. Part writes every cut out; in CAM switch the cycles off.'],
  ['Nose radius', 'Part allows for the round nose of the insert in Turn, Bore and Chamfer. A CAM program must already contain it ("computer" compensation).'],
  ['Threads', 'straight threads along Z, with straight infeed. Tapered threads only with TAPER on the panel.'],
  ['Turn and Bore', 'the Ø can only grow (outside) or shrink (inside) towards the chuck. Anything lower is a Groove.'],
  ['No tool changer', 'at every tool change the program stops the spindle, drives away and says what to mount and touch.'],
  ['Tailstock', 'drills, reamers and taps are fed by hand. The program stops and says the depth and the speed.'],
  ['Undercut sizes', 'follow DIN 76, form A, for metric threads. With a sharp threading tip the groove gets 0.1 mm deeper than the thread. Inch and G threads use the same proportions.'],
  ['Spindle speed', 'a program turns the spindle on and off by itself. The SPEED knob changes speed and feed together, 50 to 150 %.'],
  ['Live tool', 'its speed is set by hand on the live tool. The program says how to mount it and how fast. At an angle: you turn it between the chuck and you, the program moves X and Z together along it.'],
  ['Height of the live tool', 'the ELS has no free motor output (Z, X and the angle C use all three), so the height slide is set by hand: the program stops and says the height. Room for a motor is left in the program.'],
  ['Tool wear and corrections', 'wear is up to 0.5 mm and goes into every program sent from this screen. A program that is already on the lathe does not change.'],
  ['Programs', 'are sent only while the lathe stands still and run from its own memory. START exists only on the panel.'],
  ['Check is a model', 'a simplified lathe, tool post and clamping. It finds the usual crashes, not every one: run the first part slowly.'],
  ['A light 1 kW lathe', 'depth of cut is held down by the power and the torque of the spindle. Listen to the cut.'],
];

export function mount(el, app) {
  useCss();
  const TABS = [['lathe', 'Lathe'], ['hold', 'Holding'], ['cuts', 'Feeds & speeds'], ['conn', 'Connection'], ['screen', 'Screens'], ['ai', 'Assistant'], ['limits', 'Known limits']];
  let tab = 'lathe', local = null, poll = null;
  const nav = h('div.s-nav', {}, TABS.map(([k, l]) => h('button', { 'data-k': k, onclick: () => open(k) }, l))), body = h('div.s-body.scroll');
  el.append(h('div.s-page', {}, nav, body));

  const save = async () => { try { await app.saveMachine(app.machine); } catch (e) { toast(e.message, 'err'); } };
  const num = (obj, key, label, unit, { int = false, hint = '', chips = [], dflt } = {}) => h('button.p-field', { onclick: async () => { const v = await numpad({ title: label.replace(/^./, (c) => c.toUpperCase()), unit, value: obj[key] ?? dflt ?? '', int, hint, chips, check: (q) => (q > 0 ? null : 'more than 0') }); if (v !== null) { obj[key] = v; await save(); open(tab); } } }, h('span', {}, label), h('b', {}, fmt(obj[key] ?? dflt), unit ? h('small', {}, ` ${unit}`) : null));
  const sw = (label, sub, on, fn) => h('button.p-field.sw' + (on ? '.yes' : ''), { onclick: fn }, h('span', {}, label, sub ? h('small', {}, sub) : null), h('b', {}, on ? 'Yes' : 'No'));
  const card = (t, ...k) => h('div.s-card', {}, h('h3', {}, t), ...k.filter(Boolean));

  function open(k) { tab = k; clearInterval(poll); for (const b of nav.children) b.classList.toggle('on', b.dataset.k === k); clear(body); ({ lathe, hold, cuts, conn, screen, ai, limits })[k](); }
  // The depth guard of the ELS: START refuses a pass deeper than this and asks for more passes. It lives in the ELS (the panel asks the same), so it shows only with a link
  function depthCard() {
    const L = app.els.st && app.els.st.passLim, field = (key, label) => h('button.p-field', { 'data-k': `lim-${key}`, onclick: async () => {
      const v = await numpad({ title: `Most Ø per pass, ${label}`, unit: 'mm', value: fmt(L[key]), hint: 'START refuses a deeper pass and asks for more passes. Face: half of it, in mm', chips: [2, 3, 4, 5, 6], check: (q) => (q >= 0.2 && q <= 20 ? null : 'Ø 0.2 to Ø 20') });
      if (v === null) return; try { await app.els.passLimit({ [key]: v }); toast(`Pass limit in ${label}: Ø ${fmt(v)}`, 'ok'); await new Promise((r) => setTimeout(r, 400)); if (tab === 'lathe') open('lathe'); } catch (e) { toast(e.message, 'err'); }
    } }, h('span', {}, `most Ø per pass, ${label}`), h('b', {}, fmt(L[key]), h('small', {}, ' mm')));
    return card('How deep one pass may go', L ? h('div.s-grid', {}, field('steel', 'steel'), field('alu', 'aluminium')) : h('div.p-help', {}, 'The limit is kept in the lathe control: connect to it to see and change it.'), L ? h('div.p-help', {}, 'The ELS refuses START with a deeper pass and says how many passes would do. The same two numbers are in its own menu.') : null);
  }
  function lathe() {
    const m = app.machine; m.liveTool.height = m.liveTool.height || 'fixed'; m.toolChange = m.toolChange || { clearD: 80, z: 60 }; m.spindle.torqueNm = m.spindle.torqueNm || Math.round(m.spindle.powerKw * 95500 / m.spindle.maxRpm) / 10;
    body.append(card('Spindle', h('div.s-grid', {}, num(m.spindle, 'maxRpm', 'highest speed', 'rpm', { int: true }), num(m.spindle, 'minRpm', 'lowest speed', 'rpm', { int: true }), num(m.spindle, 'powerKw', 'power', 'kW'), num(m.spindle, 'torqueNm', 'torque at the chuck', 'Nm', { hint: 'a servo has the same torque at every speed: it limits big diameters' }), num(m.chuck, 'maxRpm', 'chuck limit', 'rpm', { int: true, hint: m.chuck.name }))),
      card('Carriage', h('div.s-grid', {}, num(m.axes.x, 'maxFeedMmMin', 'fastest X', 'mm/min', { int: true }), num(m.axes.z, 'maxFeedMmMin', 'fastest Z', 'mm/min', { int: true }), num(m, 'swingMm', 'swing over the bed, Ø', 'mm'))),
      card('Where the tool goes for a tool change', h('div.s-grid', {}, num(m.toolChange, 'clearD', 'X: bar Ø plus', 'mm', { chips: [40, 60, 80, 100] }), num(m.toolChange, 'z', 'Z: in front of the face', 'mm', { chips: [30, 60, 100] }))),
      depthCard(),
      card('Live tool', h('div.s-grid', {}, sw('live tool is fitted', '', m.liveTool.present, async () => { m.liveTool.present = !m.liveTool.present; await save(); open('lathe'); }), num(m.liveTool, 'maxRpm', 'its highest speed', 'rpm', { int: true }), sw('the spindle servo turns to an angle', m.cAxis.mode === 'axis' ? '' : 'the program stops and you turn the chuck', m.cAxis.mode === 'axis', async () => { m.cAxis.mode = m.cAxis.mode === 'axis' ? 'manual' : 'axis'; await save(); open('lathe'); }), sw('height slide under it', m.liveTool.height === 'slide' ? 'holes, keyways and slots off the centre line' : 'fixed: the tip stands on the centre line', m.liveTool.height === 'slide', async () => { m.liveTool.height = m.liveTool.height === 'slide' ? 'fixed' : 'slide'; await save(); open('lathe'); }), m.liveTool.height === 'slide' ? num(m.liveTool, 'heightMax', 'it goes up and down', 'mm', { dflt: 20, hint: 'from the centre line, each way' }) : null)));
  }
  function hold() {
    const m = app.machine; m.workholding = m.workholding || {}; m.tailstock = m.tailstock || {}; const lab = { bodyD: 'body Ø', bodyL: 'body length', jawL: 'jaws stand out', jawOut: 'jaw height', maxRpm: 'highest speed', plateD: 'plate Ø', plateT: 'plate thickness', clampH: 'clamp height', clampReach: 'clamps reach out', dogL: 'dog width', dogOut: 'dog sticks out', centreOut: 'centre sticks out' };
    body.append(h('div.p-help', {}, 'Check uses these sizes to find collisions. Measure yours once.'));
    for (const [k, name] of Object.entries(HOLD_NAMES)) { m.workholding[k] = { ...HOLD_DEFAULTS[k], ...(m.workholding[k] || {}) }; const H = m.workholding[k]; body.append(card(name, h('div.s-grid', {}, Object.keys(lab).filter((q) => typeof H[q] === 'number').map((q) => num(H, q, lab[q], q === 'maxRpm' ? 'rpm' : 'mm', { int: q === 'maxRpm' }))))); }
    const T = m.tailstock; body.append(card('Tailstock', h('div.s-grid', {}, num(T, 'quillOut', 'quill out', 'mm', { dflt: 75 }), num(T, 'quillD', 'quill Ø', 'mm', { dflt: 32 }))));
  }
  // the operator's own feeds and speeds: they stand beside LIGHT, NORMAL and HEAVY wherever the ELS cuts by itself
  let openSet = null;
  function cuts() {
    const list = presetsOf(app), store = async (l) => { try { await savePresets(app, l); } catch (e) { toast(e.message, 'err'); } if (tab === 'cuts') open('cuts'); }, put = (q, o) => store(list.map((x) => (x === q ? Object.fromEntries(Object.entries({ ...q, ...o }).filter(([, v]) => v)) : x)));
    body.append(h('div.p-help', {}, 'Your own settings stand beside LIGHT, NORMAL and HEAVY before the ELS cuts a shape or a program. What stays on auto comes from the material and the tool.'));
    for (const q of list) {
      const on = openSet === q.name, f = (k, label, title, chips, max, mul = 1) => h('button.p-field', { 'data-k': k, onclick: async () => { const v = await numpad({ title, unit: 'mm', value: q[k] > 0 ? fmt(q[k] / mul) : '', auto: 'from the material', chips, check: (x) => (x > 0 && x <= max ? null : `Between 0 and ${max}`) }); if (v !== null) put(q, { [k]: v === 'auto' ? 0 : v * mul }); } }, h('span', {}, label), h('b', {}, q[k] > 0 ? fmt(q[k] / mul) : 'auto'));
      body.append(h('div.s-card', { 'data-set': q.name }, h('button.setrow', { onclick: () => { openSet = on ? null : q.name; open('cuts'); } }, h('b', {}, q.name), h('span', {}, presetText(q))), on ? h('div.s-grid', {},
        h('button.p-field', { 'data-k': 'rpm', onclick: async () => { const v = await askSpeed(app, q.rpm || 0); if (v !== null) put(q, { rpm: v }); } }, h('span', {}, 'speed'), h('b', {}, q.rpm > 0 ? `${q.rpm} rpm` : 'auto')),
        f('f', 'feed, mm per turn', 'Feed, mm per turn', [0.05, 0.1, 0.15, 0.2], 1), f('doc', 'depth per pass, on the Ø', 'Depth per pass, on the Ø', [0.5, 1, 2, 3], 6, 0.5), f('ff', 'finish feed', 'Feed of the last pass, mm per turn', [0.03, 0.05, 0.08, 0.1], 1),
        h('button.p-field', { 'data-k': 'spring', onclick: () => put(q, { spring: ((q.spring || 0) + 1) % 4 }) }, h('span', {}, 'spring passes'), h('b', {}, q.spring > 0 ? String(q.spring) : 'none'))) : null,
      on ? h('div.row.end', {}, h('button.big.ghost', { onclick: async () => { const n = await askPresetName(app, q.name); if (n) { openSet = n; put(q, { name: n }); } } }, 'RENAME'), h('button.big.danger', { onclick: async () => { if (await confirmBox({ title: `Delete "${q.name}"?`, text: 'Programs that were made with it keep their numbers.', ok: 'DELETE' })) { openSet = null; store(list.filter((x) => x !== q)); } } }, 'DELETE')) : null));
    }
    body.append(h('button.big.primary', { onclick: async () => { const n = await askPresetName(app); if (n) { openSet = n; store([...list, { name: n }]); } } }, '+ NEW SET'));
  }
  function conn() {
    body.append(card('Lathe control (ELS)', h('div.s-grid.one', {}, h('button.p-field', { onclick: async () => { const v = await textInput({ title: 'Address of the lathe control, or demo', value: app.config.h5 || 'ws://nanoels.local:81' }); if (v) { app.config = await app.api.saveConfig({ h5: v }); app.reconnect(); open('conn'); } } }, h('span', {}, 'address'), h('b', {}, app.config.h5 || '—'))),
      h('div.s-state' + (app.els.connected ? '.ok' : '.bad'), {}, app.els.demo ? 'Demo: a simulated lathe' : app.els.connected ? 'Connected' : 'No link'), h('div.p-help', {}, 'The two talk over the cable or Wi-Fi of the workshop, never over the internet. The lathe works without this screen.')));
  }
  function screen() {
    body.append(card('This screen', h('div.s-two', {}, [['dark', 'Dark', 'for the workshop'], ['light', 'Light', 'for bright daylight']].map(([k, l, s]) => h('button.s-theme.' + k + (app.theme === k ? '.on' : ''), { onclick: () => { app.setTheme(k); open('screen'); } }, h('i'), h('b', {}, l), h('span', {}, s))))),
      card('Screen on the panel', h('div.s-grid', {}, h('button.big', { onclick: () => app.els.screen('kw').then(() => toast('New screens on the panel', 'ok')).catch((e) => toast(e.message, 'err')) }, 'NEW SCREENS'), h('button.big.ghost', { onclick: () => app.els.screen('classic').then(() => toast('Old NanoELS screens on the panel', 'ok')).catch((e) => toast(e.message, 'err')) }, 'OLD NANOELS SCREENS'))));
  }
  function ai() {
    const box = h('div.s-card', {}, h('h3', {}, 'Claude (needs internet)'), h('div.p-help', {}, 'Reading…')); body.append(box);
    app.api.agentStatus().catch(() => ({ available: false, reason: 'the server does not answer' })).then((st) => { clear(box).append(h('h3', {}, 'Claude (needs internet)'), h('div.s-state' + (st.available ? '.ok' : ''), {}, st.available ? 'Ready' : 'Not set up'), h('div.p-help', {}, st.available ? `${st.model || ''} ${st.auth ? `· ${st.auth}` : ''}` : st.reason || ''), h('div.p-help', {}, 'It only plans and explains. It cannot move the lathe. Use is billed to the Anthropic Console account of the key.'),
      h('div.row', {}, h('button.big', { onclick: async () => { const k = await textInput({ title: 'Anthropic API key, stored on this computer only', placeholder: 'sk-ant-…' }); if (k) { app.config = await app.api.saveConfig({ anthropicApiKey: k }); toast('Key saved', 'ok'); open('ai'); } } }, app.config.anthropicApiKeySet ? 'CHANGE THE KEY' : 'SET THE KEY'), app.config.anthropicApiKeySet ? h('button.big.danger', { style: { marginLeft: '30px' }, onclick: async () => { if (await confirmBox({ title: 'Remove the key?', ok: 'REMOVE', danger: true })) { app.config = await app.api.saveConfig({ anthropicApiKey: '' }); open('ai'); } } }, 'REMOVE IT') : '')); });
    body.append(localCard());
  }
  function limits() { body.append(h('div.p-help', {}, 'This is an electronic lead screw with helpers, not a full CNC. These are not faults:'), h('div.s-limits', {}, LIMITS.map(([b, t]) => h('div', {}, h('b', {}, b), h('span', {}, t.replace(/^./, (c) => c.toUpperCase())))))); }

  function localCard() {
    const card = h('div.s-card', {}, h('h3', {}, 'Offline assistant (optional)'), h('div.p-help', {}, 'A small language model, speech to text and a voice on this computer. Nothing is downloaded until you press Download, nothing runs until you switch it on.'));
    const body = h('div.s-list');
    card.append(body);
    const paint = () => {
      clear(body);
      if (!local) { body.append(h('div.dim.small', {}, 'Reading…')); return; }
      if (!local.supported) { body.append(h('div.warn.small', {}, local.why)); return; }
      body.append(h('div.row.small.dim', {}, `RAM ${local.ramFreeGb}/${local.ramGb} GB free · SD ${local.diskFreeGb} GB free · ${local.tempC ?? '?'} °C`));
      const comp = (key, label, what) => {
        const inst = local.installed[key], on = local.enabled[key];
        const job = local.job && local.job.component === key && !local.job.done ? local.job : null;
        const row = h('div.s-row', {}, h('div.k', {}, h('b', {}, label), h('br'), h('span.small', {}, inst ? `${inst}` : what)),
          h('div.row', { style: { gap: '6px' } },
            job ? h('button', { onclick: () => app.api.localPost('cancel', {}) }, 'Cancel')
              : inst ? [h('button' + (on ? '.on' : ''), { onclick: async () => { local = await app.api.localPost('enable', { component: key, on: !on }); paint(); } }, on ? 'On' : 'Off'),
                h('button.danger', { onclick: async () => { if (await confirmBox({ title: `Remove ${label}?`, text: 'Frees the space on the SD card.', ok: 'Remove', danger: true })) { local = await app.api.localPost('remove', { component: key }); paint(); } } }, '✕')]
                : h('button.primary', { onclick: () => download(key, label) }, 'Download')));
        body.append(row);
        if (job) body.append(h('div', {}, h('div.progress', {}, h('i', { style: { width: `${Math.round(job.progress * 100)}%` } })), h('div.tiny.dim', {}, job.log)));
        if (local.job && local.job.component === key && local.job.done && local.job.error) body.append(h('div.tiny.bad', {}, local.job.error));
      };
      comp('llm', 'Language model', 'answers short questions offline (speeds, tools)');
      comp('stt', 'Speech to text', 'talk to the assistant: hold the mic button');
      comp('tts', 'Voice', 'the assistant reads answers aloud');
      body.append(h('div.s-row', {}, h('div.k', {}, 'Pause local AI while the ELS runs a program'), h('button' + (local.onlyIdle ? '.on' : ''), { onclick: async () => { local = await app.api.localPost('enable', { component: 'llm', on: local.enabled.llm, onlyIdle: !local.onlyIdle }).catch((e) => { toast(e.message, 'err'); return local; }); paint(); } }, local.onlyIdle ? 'Yes' : 'No')));
      body.append(h('div.tiny.dim', {}, 'Raspberry Pi 5 with 8 GB: 3B models fit next to the app. 4 GB: 1–1.5B only. Needs the active cooler.'));
    };
    const download = async (key, label) => {
      const items = local.catalog[key].map((m) => ({ value: m.id, label: `${m.label}  ·  ${m.sizeGb < 1 ? Math.round(m.sizeGb * 1000) + ' MB' : m.sizeGb + ' GB'}`, sub: `${m.note || ''}${m.minRamGb > local.ramGb ? `  (needs ${m.minRamGb} GB RAM)` : ''}` }));
      const v = await pick({ title: `${label}: choose a model to download`, items });
      if (!v) return;
      try { await app.api.localPost('install', { component: key, choice: v }); startPoll(); } catch (e) { toast(e.message, 'err', 5000); }
    };
    const refresh = async () => { local = await app.api.localStatus().catch(() => ({ supported: false, why: 'server not reachable (offline copy)' })); paint(); return local; };
    const startPoll = () => { clearInterval(poll); poll = setInterval(async () => { const s = await refresh(); if (!s.job || s.job.done) clearInterval(poll); }, 1000); };
    refresh().then((s) => { if (s.job && !s.job.done) startPoll(); });
    return card;
  }

  return { show(sub) { open(sub && TABS.some(([k]) => k === sub) ? sub : tab); }, hide() { clearInterval(poll); }, conn() { if (app.current === 'settings' && tab === 'conn') open('conn'); } };
}
void pick;
