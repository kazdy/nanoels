// PROGRAMS: my saved programs, ready templates per material, and what is stored on the ELS itself.
import { h, clear, fmt, toast, confirmBox, pick } from '../ui.js';
import { icon } from '../icons.js';
import { TEMPLATES, fromTemplate } from '../templates.js';
import { generate } from '../gen.js';
import { simulate } from '../stock.js';
import { tintFor } from '../viz2d.js';

export function mount(el, app) {
  let matFilter = null;
  const mine = h('div.col.scroll', { style: { flex: 1, minHeight: 0, gap: '8px' } });
  const elsList = h('div.col', { style: { gap: '6px' } });
  const elsInfo = h('span.dim.small', {}, '');
  const chips = h('div.row.wrap', {});
  const tiles = h('div.grid3.scroll', { style: { flex: 1, minHeight: 0, alignContent: 'start' } });

  el.append(h('div', { style: { display: 'grid', gridTemplateColumns: '420px 1fr', gap: '12px', height: '100%' } },
    h('div.col', { style: { minHeight: 0 } },
      h('div.card', { style: { display: 'flex', flexDirection: 'column', gap: '8px', flex: 1, minHeight: 0 } }, h('div.row', {}, h('h2', {}, 'My programs'), h('div.sp'), h('button.sm', { onclick: refresh }, 'Refresh')), mine),
      h('div.card', {}, h('div.row', {}, h('h3', {}, 'On the ELS'), h('div.sp'), elsInfo, h('button.sm', { onclick: refreshEls }, 'Read')), elsList)),
    h('div.card', { style: { display: 'flex', flexDirection: 'column', gap: '10px', minHeight: 0 } },
      h('div.row', {}, h('h2', {}, 'Ready programs'), h('div.sp'), h('span.dim.small', {}, 'Feeds and speeds follow the material you pick')),
      chips, tiles)));

  async function refresh() {
    clear(mine);
    let list = [];
    try { list = await app.api.programs(); } catch (e) { mine.append(h('div.empty', {}, e.message)); return; }
    if (!list.length) mine.append(h('div.empty', {}, 'Nothing saved yet. Start from a ready program or Create.'));
    for (const p of list) {
      const m = app.material(p.material);
      mine.append(h('div.item', { onclick: () => open(p) },
        h('div.ic', {}, p.kind === 'gcode' ? icon('file') : icon('create')),
        h('div', { style: { minWidth: 0 } }, h('div.t', {}, p.title), h('div.s', {}, [p.kind === 'gcode' ? 'G-code' : 'wizard', m ? m.name : '', p.updated ? new Date(p.updated * 1000).toLocaleDateString() : ''].filter(Boolean).join(' · '))),
        h('div.row', {}, h('button.sm', { onclick: async (e) => { e.stopPropagation(); const full = await app.api.program(p.name); app.dryrun(full.kind === 'gcode' ? { name: p.name, title: full.title || p.name, gcode: full.gcode } : full); } }, 'Dry run'), h('button.sm', { onclick: (e) => { e.stopPropagation(); quickSend(p); } }, 'Send'),
          h('button.sm.danger', { onclick: async (e) => { e.stopPropagation(); if (await confirmBox({ title: `Delete ${p.title}?`, text: 'It goes to the trash folder on the Pi.', ok: 'Delete', danger: true })) { await app.api.deleteProgram(p.name); refresh(); } } }, '✕'))));
    }
  }

  async function open(p) {
    const full = await app.api.program(p.name);
    if (full.kind === 'gcode') { app.views.import.openGcode(full.title || p.name, full.gcode, p.name); app.go('import'); return; }
    app.setProgram(full);
  }

  async function quickSend(p) {
    const full = await app.api.program(p.name);
    let gcode = full.gcode;
    if (full.kind !== 'gcode') {
      const r = generate(full, { machine: app.machine, materials: app.materials, tools: app.tools });
      if (r.errors.length) { toast(`${p.title}: ${r.errors[0]}`, 'err', 5000); return; }
      gcode = r.gcode;
    }
    await app.sendToEls(p.name, gcode);
    refreshEls();
  }

  async function refreshEls() {
    clear(elsList);
    if (!app.els.connected) { elsList.append(h('div.dim.small', {}, 'ELS not connected')); return; }
    try {
      const r = await app.els.progs();
      elsInfo.textContent = `${fmt(r.free / 1e6, 1)} MB free`;
      if (!r.list.length) elsList.append(h('div.dim.small', {}, 'No programs on the ELS'));
      for (const p of r.list) elsList.append(h('div.row', {}, h('span.grow', {}, p.name), h('span.dim.small.mono', {}, `${fmt(p.size / 1024, 1)} kB`),
        h('button.sm', { onclick: () => app.els.select(p.name).then(() => toast(`${p.name} selected: press START on the machine`, 'ok')).catch((e) => toast(e.message, 'err')) }, 'Select'),
        h('button.sm.danger', { onclick: () => app.els.progDel(p.name).then(refreshEls).catch((e) => toast(e.message, 'err')) }, '✕')));
    } catch (e) { elsList.append(h('div.bad.small', {}, e.message)); }
  }

  function renderTemplates() {
    clear(chips);
    chips.append(h('button.chip' + (!matFilter ? '.on' : ''), { onclick: () => { matFilter = null; renderTemplates(); } }, 'All'));
    for (const id of [...new Set(TEMPLATES.map((t) => t.material))]) {
      const m = app.material(id);
      chips.append(h('button.chip' + (matFilter === id ? '.on' : ''), { onclick: () => { matFilter = id; renderTemplates(); } }, m ? m.name.split(' (')[0] : id));
    }
    clear(tiles);
    for (const t of TEMPLATES.filter((x) => !matFilter || x.material === matFilter)) {
      const cv = h('canvas');
      const m = app.material(t.material);
      tiles.append(h('div.tile', { onclick: () => useTemplate(t) },
        cv, h('div.t', {}, t.title), h('div.s', {}, t.text),
        h('div.row.wrap', { style: { gap: '4px' } }, h('span.tag', {}, m ? m.name.split(' (')[0] : t.material), ...t.tags.map((g) => h('span.tag' + (/live|C axis/.test(g) ? '.live' : ''), {}, g)))));
      requestAnimationFrame(() => thumb(cv, t));
    }
  }

  async function useTemplate(t) {
    const items = app.materials.map((m) => ({ value: m.id, label: m.name, sub: m.id === t.material ? 'tuned for this one' : m.notes }));
    const mat = await pick({ title: `${t.title}: material`, items, value: t.material });
    if (!mat) return;
    const p = fromTemplate(t, mat);
    if (t.needs) toast(`Needs ${t.needs}`, 'warn', 4500);
    if (t.note) toast(t.note, 'warn', 6000);
    app.setProgram(p);
  }

  function thumb(cv, t) {
    const w = cv.clientWidth, hh = cv.clientHeight, dpr = devicePixelRatio || 1;
    if (!w) return;
    cv.width = w * dpr; cv.height = hh * dpr;
    const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const p = fromTemplate(t);
    const r = generate(p, { machine: app.machine, materials: app.materials, tools: app.tools });
    const m = simulate(r, p);
    const k = Math.min((w - 10) / p.stock.len, (hh - 6) / p.stock.d);
    const tint = tintFor(p.material);
    c.fillStyle = tint[0];
    c.beginPath(); c.moveTo(w - 5, hh / 2);
    for (let i = 0; i < m.n; i += 4) { const z = m.zAt(i); if (z < 0 || z > p.stock.len) continue; c.lineTo(w - 5 - z * k, hh / 2 - m.r[i] * k); }
    for (let i = m.n - 1; i >= 0; i -= 4) { const z = m.zAt(i); if (z < 0 || z > p.stock.len) continue; c.lineTo(w - 5 - z * k, hh / 2 + m.r[i] * k); }
    c.closePath(); c.fill();
  }

  renderTemplates();
  return { show() { refresh(); refreshEls(); renderTemplates(); } };
}
