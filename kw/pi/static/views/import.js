// IMPORT: G-code from CAM on a USB stick (or uploaded), converted to what the H5 runs, with a plain report of what
// was converted, removed or cannot run. Nothing goes to the ELS until the report has no blocking items.
import { h, clear, fmt, toast, textInput } from '../ui.js';
import { icon } from '../icons.js';
import { convertCam, CAM_DEFAULTS } from '../cam.js';
import { StockModel } from '../stock.js';
import { Section2D } from '../viz2d.js';
import { slug } from './create.js';

export function mount(el, app) {
  let file = null, conv = null, opts = { xDiameter: true };
  const files = h('div.col.scroll', { style: { flex: 1, minHeight: 0, gap: '6px' } });
  const media = h('span.dim.small', {}, '');
  const picker = h('input', { type: 'file', accept: '.nc,.ngc,.gcode,.gc,.tap,.txt,.cnc', style: { display: 'none' }, onchange: async (e) => {
    const f = e.target.files[0]; if (!f) return;
    const text = await f.text();
    try { const r = await app.api.upload(f.name, text); toast(`Uploaded ${r.name}`, 'ok'); await list(); openText(r.name, text, r.path); } catch (err) { toast(err.message, 'err'); }
  } });
  const xMode = h('div.seg', {}, h('button.on', { 'data-x': '1', onclick: () => setX(true) }, 'X = diameter'), h('button', { 'data-x': '0', onclick: () => setX(false) }, 'X = radius'));
  const title = h('h2', {}, 'Choose a file');
  const report = h('div.report.scroll', { style: { flex: 1, minHeight: 0 } });
  const cv = h('canvas');
  const sec = new Section2D(cv);
  const sendBtn = h('button.big.go', { disabled: true, onclick: send }, 'Send to ELS');
  const saveBtn = h('button.big', { disabled: true, onclick: save }, 'Save to library');
  const codeBtn = h('button.big', { disabled: true, onclick: showCode }, 'G-code');
  const dryBtn = h('button.big', { disabled: true, onclick: () => app.dryrun(current()) }, icon('dryrun', 22), 'Dry run');

  el.append(h('div', { style: { display: 'grid', gridTemplateColumns: '400px 1fr', gap: '12px', height: '100%' } },
    h('div.card', { style: { display: 'flex', flexDirection: 'column', gap: '8px', minHeight: 0 } },
      h('div.row', {}, h('h2', {}, 'USB and uploads'), h('div.sp'), h('button.sm', { onclick: list }, 'Rescan')), media, files,
      h('button.big', { onclick: () => picker.click() }, icon('import', 22), 'Upload a file'), picker,
      h('div.small.dim', {}, 'Lathe posts that work: Fanuc / LinuxCNC style with canned cycles turned off. Arcs, G96, G95/G99, G33, G81-83 drilling and C moves are converted.')),
    h('div', { style: { display: 'grid', gridTemplateRows: 'auto 260px 1fr auto', gap: '10px', minHeight: 0 } },
      h('div.row', {}, title, h('div.sp'), xMode),
      h('div.canvas', {}, cv),
      h('div.card', { style: { display: 'flex', flexDirection: 'column', minHeight: 0 } }, report),
      h('div.row.end', {}, codeBtn, saveBtn, dryBtn, sendBtn))));

  async function list() {
    clear(files);
    try {
      const r = await app.api.usb();
      media.textContent = `USB: ${r.media}`;
      if (!r.files.length) files.append(h('div.empty', {}, 'No G-code files. Plug in a USB stick or upload one.'));
      for (const f of r.files) files.append(h('div.item' + (file && file.path === f.path ? '.on' : ''), { onclick: () => openFile(f) },
        h('div.ic', {}, icon(f.source === 'usb' ? 'usb' : 'file')),
        h('div', { style: { minWidth: 0 } }, h('div.t', {}, f.name), h('div.s', {}, `${f.dir && f.dir !== '.' ? f.dir + ' · ' : ''}${fmt(f.size / 1024, 1)} kB`)), h('span')));
    } catch (e) { files.append(h('div.bad', {}, e.message)); }
  }

  async function openFile(f) {
    try { const r = await app.api.file(f.path); openText(f.name, r.text, f.path); list(); } catch (e) { toast(e.message, 'err'); }
  }

  function openText(name, text, path) { file = { name, text, path }; convert(); }

  function setX(v) { opts.xDiameter = v; for (const b of xMode.children) b.classList.toggle('on', (b.dataset.x === '1') === v); if (file) convert(); }

  function convert() {
    const m = app.machine;
    conv = convertCam(file.text, { ...CAM_DEFAULTS, xDiameter: opts.xDiameter, zSign: (m.gcode && m.gcode.zSign) || 1, maxRpm: Math.min(m.spindle.maxRpm, m.chuck ? m.chuck.maxRpm : 1e9), swingMm: m.swingMm || 250 });
    title.textContent = file.name;
    renderReport();
    const pts = conv.moves.filter((p) => p.d !== undefined);
    const dMax = Math.max(10, ...pts.map((p) => p.d)), zMax = Math.max(10, ...pts.map((p) => p.z));
    const stock = { d: Math.ceil(dMax), len: Math.ceil(zMax) };
    const model = new StockModel(stock);
    for (const p of conv.moves) model.apply({ ...p, tk: 'turn' });
    sec.set({ stock, model: model.finish(), moves: conv.moves, faceStock: 0 });
    sendBtn.disabled = !conv.report.ok; saveBtn.disabled = false; codeBtn.disabled = false; dryBtn.disabled = !conv.report.ok;
  }

  function renderReport() {
    clear(report);
    const r = conv.report;
    report.append(h('div.row', {}, h('span.tag' + (r.ok ? '.ok' : '.err'), {}, r.ok ? 'can run on the ELS' : 'cannot run as is'), ...r.info.map((i) => h('span.dim.small', {}, i))));
    if (r.blocking.length) report.append(h('div.sec', {}, h('h3.bad', {}, 'Blocking'), r.blocking.map((b) => h('div.line', {}, h('span.mono.dim', {}, b.line ? `line ${b.line}` : ''), h('span', {}, b.text)))));
    if (r.blocking.length) report.append(h('div.small.warn', {}, 'Turn cycles off in the post processor ("Use cycles" / "Expand cycles"), or make this part with a wizard operation.'));
    if (r.warnings.length) report.append(h('div.sec', {}, h('h3.warn', {}, 'Check'), r.warnings.map((b) => h('div.line', {}, h('span.mono.dim', {}, b.line ? `line ${b.line}` : ''), h('span', {}, b.text)))));
    const bucket = (title, b, cls) => Object.keys(b).length ? h('div.sec', {}, h('h3' + cls, {}, title), Object.entries(b).map(([k, v]) => h('div.line', {}, h('span.mono.dim', {}, `${v.count}×`), h('span', {}, k)))) : null;
    report.append(bucket('Converted', r.converted, '.ok'), bucket('Removed', r.dropped, '.dim'));
  }

  async function save() {
    const name = await textInput({ title: 'Save as', value: slug(file.name.replace(/\.[^.]+$/, '')) });
    if (!name) return;
    try { await app.api.saveProgram(slug(name), { kind: 'gcode', title: file.name, gcode: conv.gcode, source: file.path }); toast('Saved', 'ok'); } catch (e) { toast(e.message, 'err'); }
  }

  function current() { return file && conv ? { name: slug(file.name.replace(/\.[^.]+$/, '')), title: file.name, gcode: conv.gcode } : null; }

  async function send() { await app.sendToEls(slug(file.name.replace(/\.[^.]+$/, '')), conv.gcode); }

  function showCode() {
    const back = h('div.overlay');
    back.append(h('div.dialog', { style: { width: '900px', height: '620px' } }, h('div.np-head', {}, h('h2', {}, 'Converted G-code'), h('button.ghost', { onclick: () => back.remove() }, '✕')),
      h('pre.mono.scroll', { style: { flex: 1, margin: 0, background: 'var(--bg)', padding: '12px', borderRadius: '12px', fontSize: '14px' } }, conv.gcode)));
    document.getElementById('layer').append(back);
  }

  return {
    show() { list(); requestAnimationFrame(() => { sec.resize(); if (conv) sec.fit(); sec.draw(); }); },
    openGcode(name, gcode, path) { openText(name, gcode, path || name); },
    current,
  };
}
