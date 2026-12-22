// TOOLS: the mini tool magazine. What you own, so the wizard and the assistant suggest tools you can actually mount.
import { h, clear, fmt, numpad, textInput, pick, toast, confirmBox } from '../ui.js';
import { icon } from '../icons.js';

const KINDS = [['turn', 'Turning'], ['groove', 'Grooving / parting'], ['thread', 'Threading'], ['drill', 'Drill (live tool)'], ['mill', 'End mill (live tool)']];
const ICON = { turn: 'turn', groove: 'cutoff', thread: 'thread', drill: 'drill', mill: 'mill' };
const FIELDS = [
  ['name', 'Name', 'text'], ['kind', 'Kind', 'kind'], ['material', 'Tool material', 'mat'], ['holder', 'Holder', 'text'], ['insert', 'Insert', 'text'],
  ['grade', 'Grade / coating', 'text'], ['noseR', 'Nose radius', 'mm', ['turn', 'thread']], ['width', 'Width', 'mm', ['groove']], ['reach', 'Blade reach (max groove depth)', 'mm', ['groove']],
  ['dia', 'Diameter', 'mm', ['drill', 'mill']], ['flutes', 'Flutes', 'int', ['mill', 'drill']], ['offX', 'Offset X (optional)', 'mm'], ['offZ', 'Offset Z (optional)', 'mm'], ['notes', 'Notes', 'text'],
];

export function mount(el, app) {
  let sel = null, filter = null;
  const grid = h('div.grid3.scroll', { style: { flex: 1, minHeight: 0, alignContent: 'start' } });
  const form = h('div.col.scroll', { style: { flex: 1, minHeight: 0, gap: '6px' } });
  const chips = h('div.row.wrap', {});
  el.append(h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 420px', gap: '12px', height: '100%' } },
    h('div.card', { style: { display: 'flex', flexDirection: 'column', gap: '10px', minHeight: 0 } },
      h('div.row', {}, h('h2', {}, 'Tool magazine'), h('div.sp'), h('button.primary', { onclick: add }, '+ Add tool')), chips, grid),
    h('div.card', { style: { display: 'flex', flexDirection: 'column', gap: '8px', minHeight: 0 } }, form)));

  function render() {
    clear(chips);
    chips.append(h('button.chip' + (!filter ? '.on' : ''), { onclick: () => { filter = null; render(); } }, 'All'));
    for (const [k, l] of KINDS) chips.append(h('button.chip' + (filter === k ? '.on' : ''), { onclick: () => { filter = k; render(); } }, l));
    clear(grid);
    const list = app.tools.filter((t) => !filter || t.kind === filter);
    if (!list.length) grid.append(h('div.empty', {}, 'No tools yet'));
    for (const t of list) {
      grid.append(h('div.tile' + (sel === t.id ? '.on' : ''), { style: sel === t.id ? { borderColor: 'var(--blue)', background: 'var(--blue-dk)' } : {}, onclick: () => { sel = t.id; render(); } },
        h('div.row', {}, h('div.item', { style: { padding: 0, border: 0, background: 'transparent', gridTemplateColumns: '54px' } }, h('div.ic', {}, icon(ICON[t.kind] || 'tools'))), h('div', {}, h('div.t', {}, t.id), h('div.small.dim', {}, KINDS.find((k) => k[0] === t.kind)?.[1] || t.kind))),
        h('div.t', {}, t.name), h('div.s', {}, [t.insert !== '-' ? t.insert : '', t.holder, t.dia ? `Ø${t.dia}` : '', t.width ? `width ${t.width}` : ''].filter(Boolean).join(' · ')),
        h('div.row', { style: { gap: '4px' } }, h('span.tag', {}, t.material === 'hss' ? 'HSS' : 'carbide'), t.example ? h('span.tag.warn', {}, 'example') : null, t.offX !== undefined || t.offZ !== undefined ? h('span.tag.ok', {}, 'offsets') : null)));
    }
    renderForm();
  }

  function renderForm() {
    clear(form);
    const t = app.tool(sel);
    if (!t) { form.append(h('div.empty', {}, 'Tap a tool to edit it. The assistant can also add tools for you ("I have a VCMT 160404 in an SVJCR holder").')); return; }
    form.append(h('div.row', {}, h('h2', {}, t.id), h('div.sp'), h('button.sm.danger', { onclick: del }, 'Delete')));
    for (const [key, label, type, only] of FIELDS) {
      if (only && !only.includes(t.kind)) continue;
      const v = t[key];
      const shown = type === 'kind' ? KINDS.find((k) => k[0] === v)?.[1] : type === 'mat' ? (v === 'hss' ? 'HSS' : 'Carbide') : v === undefined || v === '' ? '—' : String(v);
      form.append(h('div.param', {}, h('div.k', {}, label), h('button', { style: { fontFamily: type === 'text' || type === 'kind' || type === 'mat' ? 'var(--sans)' : 'var(--mono)', fontSize: '15px', maxWidth: '230px', overflow: 'hidden' }, onclick: () => edit(t, key, label, type) }, shown)));
    }
    form.append(h('div.small.dim', {}, 'Offsets: leave empty and the program pauses for touch-off at every tool change. With offsets measured against T1 it only asks you to mount the tool.'));
  }

  async function edit(t, key, label, type) {
    let v;
    if (type === 'text') v = await textInput({ title: label, value: t[key] || '' });
    else if (type === 'kind') v = await pick({ title: label, value: t.kind, items: KINDS.map(([value, l]) => ({ value, label: l })) });
    else if (type === 'mat') v = await pick({ title: label, value: t.material, items: [{ value: 'carbide', label: 'Carbide' }, { value: 'hss', label: 'HSS' }] });
    else { v = await numpad({ title: label, unit: type === 'int' ? '' : 'mm', value: t[key] ?? '', int: type === 'int', allowNeg: key.startsWith('off') }); if (v === 'auto') v = null; }
    if (v === null || v === undefined) return;
    t[key] = v; delete t.example;
    await app.saveTools(app.tools); render();
  }

  async function add() {
    const kind = await pick({ title: 'What kind of tool?', items: KINDS.map(([value, l]) => ({ value, label: l })) });
    if (!kind) return;
    let n = 1; while (app.tool(`T${n}`)) n++;
    const t = { id: `T${n}`, name: KINDS.find((k) => k[0] === kind)[1], kind, material: 'carbide', holder: '', insert: '' };
    app.tools.push(t); sel = t.id; await app.saveTools(app.tools); render(); toast(`${t.id} added: fill in the details`, 'ok');
  }

  async function del() {
    if (!(await confirmBox({ title: `Delete ${sel}?`, ok: 'Delete', danger: true }))) return;
    app.tools = app.tools.filter((t) => t.id !== sel); sel = null; await app.saveTools(app.tools); render();
  }

  render();
  return { show: render };
}
