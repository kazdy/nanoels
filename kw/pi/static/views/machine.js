// MACHINE: lathe properties, connection, assistant and optional local AI, and the list of known limits.
import { h, clear, fmt, numpad, textInput, pick, toast, confirmBox } from '../ui.js';

export const LIMITS = [
  ['Two linear axes, X and Z', 'plus C when the spindle servo runs in position mode. No Y axis: flats and slots are cut with the end of the mill, so the mill must be wider than the flat.'],
  ['No canned cycles on the ELS', 'G71/G76 and similar are expanded by the app (wizard) or must be turned off in the CAM post.'],
  ['No tool nose radius compensation', 'the CAM must output the compensated path ("computer" compensation).'],
  ['Straight threads only', 'G32 along Z, radial infeed. No tapered threads in programs (the TAPER mode on the panel stays available).'],
  ['No undercuts inside one contour', 'diameters may not shrink toward the chuck: undercuts are Groove operations.'],
  ['No tool changer', 'each tool change is a pause with a prompt; touch off and zero unless the library has offsets.'],
  ['No internal turning in the wizard yet', 'drilling on centre with the tailstock and boring are done by hand with DRO guidance, or from CAM.'],
  ['Spindle speed', 'the SPEED pot always works. A program\'s S word is an override (pot 50-150 %). Without the KW-IO DAC the speed is only shown as a recommendation.'],
  ['Live tool speed', 'set by hand on the live spindle; the program pauses and tells you the speed.'],
  ['Programs on the ELS', 'sent only while the ELS is stopped; the ELS runs them from its own memory. START exists only on the machine.'],
  ['Dry run is a model', 'simplified lathe, Multifix and setup (3-jaw, 4-jaw, faceplate, centres). It catches the usual crashes, not every one: run the first part slowly.'],
  ['Light 1 kW lathe', 'the wizard caps the depth of cut by spindle power; start at the lower end and listen to the cut.'],
];

export function mount(el, app) {
  const left = h('div.col.scroll', { style: { minHeight: 0 } });
  const right = h('div.col.scroll', { style: { minHeight: 0 } });
  el.append(h('div.grid2', {}, left, right));
  let local = null, poll = null;

  const num = (obj, key, label, unit, int) => h('div.param', {}, h('div.k', {}, label), h('button', { onclick: async () => {
    const v = await numpad({ title: label, unit, value: obj[key], int });
    if (typeof v === 'number') { obj[key] = v; await app.saveMachine(app.machine); render(); }
  } }, `${fmt(obj[key])}${unit ? ' ' + unit : ''}`));

  async function render() {
    const m = app.machine;
    clear(left);
    left.append(h('div.card', {}, h('h2', {}, m.name || 'Lathe'), h('div.small.dim', {}, `swing ${m.swingMm} mm · between centres ${m.betweenCentersMm} mm · ${typeof m.toolpost === 'object' ? m.toolpost.name : m.toolpost}`),
      h('div.label', { style: { marginTop: '10px' } }, 'Spindle'),
      num(m.spindle, 'maxRpm', 'Max speed', 'rpm', true), num(m.spindle, 'minRpm', 'Min speed', 'rpm', true), num(m.spindle, 'powerKw', 'Power', 'kW'),
      num(m.chuck, 'maxRpm', `Chuck limit (${m.chuck.name})`, 'rpm', true),
      h('div.label', {}, 'Axes'), num(m.axes.x, 'maxFeedMmMin', 'X max feed', 'mm/min', true), num(m.axes.z, 'maxFeedMmMin', 'Z max feed', 'mm/min', true),
      h('div.label', {}, 'C axis and live tool'),
      h('div.param', {}, h('div.k', {}, 'C axis'), h('button', { onclick: async () => {
        const v = await pick({ title: 'C axis', value: m.cAxis.mode, items: [{ value: 'axis', label: 'Spindle servo indexes (position mode)', sub: 'program moves C by itself' }, { value: 'manual', label: 'Manual', sub: 'program pauses: turn the chuck to the shown angle and lock it' }] });
        if (v) { m.cAxis.mode = v; await app.saveMachine(m); render(); }
      } }, m.cAxis.mode === 'axis' ? 'servo' : 'manual')),
      h('div.param', {}, h('div.k', {}, 'Live tool spindle'), h('button', { onclick: async () => { m.liveTool.present = !m.liveTool.present; await app.saveMachine(m); render(); } }, m.liveTool.present ? 'fitted' : 'not fitted')),
      num(m.liveTool, 'maxRpm', 'Live tool max speed', 'rpm', true)));
    left.append(h('div.card', {}, h('h3', {}, 'Known limits'), h('div.small.dim', {}, 'This is an electronic leadscrew with CNC helpers, not a full CNC. These are by design:'),
      h('ul.limits', {}, LIMITS.map(([b, t]) => h('li', {}, h('b', {}, b), ': ', t)))));

    clear(right);
    const st = await app.api.agentStatus().catch(() => ({ available: false, reason: 'server not reachable' }));
    right.append(h('div.card', {}, h('h3', {}, 'Connection'),
      h('div.param', {}, h('div.k', {}, 'ELS address'), h('button', { style: { fontFamily: 'var(--mono)', fontSize: '14px' }, onclick: async () => {
        const v = await textInput({ title: 'H5 WebSocket address (or "demo")', value: app.config.h5 || 'ws://nanoels.local:81' });
        if (v) { app.config = await app.api.saveConfig({ h5: v }); app.reconnect(); render(); }
      } }, app.config.h5 || '—')),
      h('div.small.dim', {}, 'The ELS talks to the Pi over the local cable or Wi-Fi only. It never needs the internet, and the lathe works without the Pi.'),
      h('div.param', {}, h('div.k', {}, 'Nextion look'), h('div.row', {}, h('button.sm', { onclick: () => app.els.screen('kw') }, 'New'), h('button.sm', { onclick: () => app.els.screen('classic') }, 'Classic')))));
    right.append(h('div.card', {}, h('h3', {}, 'Claude assistant (online)'),
      h('div.row', {}, h('span.tag' + (st.available ? '.ok' : '.warn'), {}, st.available ? `ready · ${st.auth}` : 'not set up'), h('span.small.dim', {}, st.reason || st.model || '')),
      h('div.small.dim', { style: { marginTop: '6px' } }, 'Sign in once on the Pi with ant auth login --no-browser (a Claude Console account, separate from claude.ai), or save an API key here. Usage is billed to that Console account.'),
      h('div.row', { style: { marginTop: '6px' } }, h('button.sm', { onclick: async () => { const k = await textInput({ title: 'Anthropic API key (stored on the Pi only)', placeholder: 'sk-ant-…' }); if (k) { await app.api.saveConfig({ anthropicApiKey: k }); toast('Key saved on the Pi', 'ok'); render(); } } }, 'Set API key'),
        app.config.anthropicApiKeySet ? h('button.sm.danger', { onclick: async () => { await app.api.saveConfig({ anthropicApiKey: '' }); render(); } }, 'Remove key') : null)));
    right.append(localCard());
  }

  function localCard() {
    const card = h('div.card', {}, h('h3', {}, 'Local AI on this Pi (offline, optional)'), h('div.small.dim', {}, 'A small language model, speech to text and a voice. Nothing is downloaded until you press Download, and nothing runs until you switch it on. Runs at low priority with CPU and memory limits, pauses when the Pi is hot.'));
    const body = h('div.col', { style: { marginTop: '8px' } });
    card.append(body);
    const paint = () => {
      clear(body);
      if (!local) { body.append(h('div.dim.small', {}, 'Reading…')); return; }
      if (!local.supported) { body.append(h('div.warn.small', {}, local.why)); return; }
      body.append(h('div.row.small.dim', {}, `RAM ${local.ramFreeGb}/${local.ramGb} GB free · SD ${local.diskFreeGb} GB free · ${local.tempC ?? '?'} °C`));
      const comp = (key, label, what) => {
        const inst = local.installed[key], on = local.enabled[key];
        const job = local.job && local.job.component === key && !local.job.done ? local.job : null;
        const row = h('div.param', {}, h('div.k', {}, h('b', {}, label), h('br'), h('span.small', {}, inst ? `${inst}` : what)),
          h('div.row', { style: { gap: '6px' } },
            job ? h('button.sm', { onclick: () => app.api.localPost('cancel', {}) }, 'Cancel')
              : inst ? [h('button.sm' + (on ? '.on' : ''), { onclick: async () => { local = await app.api.localPost('enable', { component: key, on: !on }); paint(); } }, on ? 'On' : 'Off'),
                h('button.sm.danger', { onclick: async () => { if (await confirmBox({ title: `Remove ${label}?`, text: 'Frees the space on the SD card.', ok: 'Remove', danger: true })) { local = await app.api.localPost('remove', { component: key }); paint(); } } }, '✕')]
                : h('button.sm.primary', { onclick: () => download(key, label) }, 'Download')));
        body.append(row);
        if (job) body.append(h('div', {}, h('div.progress', {}, h('i', { style: { width: `${Math.round(job.progress * 100)}%` } })), h('div.tiny.dim', {}, job.log)));
        if (local.job && local.job.component === key && local.job.done && local.job.error) body.append(h('div.tiny.bad', {}, local.job.error));
      };
      comp('llm', 'Language model', 'answers short questions offline (speeds, tools)');
      comp('stt', 'Speech to text', 'talk to the assistant: hold the mic button');
      comp('tts', 'Voice', 'the assistant reads answers aloud');
      body.append(h('div.param', {}, h('div.k', {}, 'Pause local AI while the ELS runs a program'), h('button.sm' + (local.onlyIdle ? '.on' : ''), { onclick: async () => { local = await app.api.localPost('enable', { component: 'llm', on: local.enabled.llm, onlyIdle: !local.onlyIdle }).catch((e) => { toast(e.message, 'err'); return local; }); paint(); } }, local.onlyIdle ? 'Yes' : 'No')));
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

  return { show: render, hide() { clearInterval(poll); } };
}
