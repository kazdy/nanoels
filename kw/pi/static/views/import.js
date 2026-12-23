// USB / CAM: G-code made by CAM, converted to what the ELS runs, with a plain report: what was changed, what was removed, what stops it.
import { h, clear, fmt, toast, sheet } from '../ui.js';
import { icon } from '../icons.js';
import { convertCam, CAM_DEFAULTS } from '../cam.js';
import { readProgram, mmss } from '../stock.js';
import { PartView } from '../draw.js';
import { slug } from './create.js';

const stem = (n) => n.replace(/\.[^.]+$/, '');
export function mount(el, app) {
  let file = null, conv = null, rd = null, radius = false, edited = '';
  const files = h('div.u-files.scroll'), out = h('div.u-out');
  const picker = h('input', { type: 'file', accept: '.nc,.ngc,.gcode,.gc,.tap,.txt,.cnc', style: { display: 'none' }, onchange: async (e) => { const f = e.target.files[0]; if (!f) return; const text = await f.text(); e.target.value = ''; try { const r = await app.api.upload(f.name, text); await list(); openText(r.name, text, r.path); } catch (err) { toast(err.message, 'err'); } } });
  const buttons = [h('button.big', { onclick: () => picker.click() }, 'FROM A FILE'), h('button.big', { onclick: () => list() }, 'READ USB AGAIN'), picker];
  el.append(h('div.u-page', {}, files, out)); empty();

  function empty() { clear(out).append(h('div.l-empty', {}, h('b', {}, 'Choose a file from CAM'), h('span', {}, 'Plug in a USB stick. Lathe posts for Fanuc or LinuxCNC work, with canned cycles switched off.'))); }
  let turn = 0;
  async function list() {
    const me = ++turn; try {
      const r = await app.api.usb(); if (me !== turn) return; clear(files); if (!r.files.length) files.append(h('div.p-help', {}, 'No G-code files on the USB stick yet.'));
      for (const f of r.files) files.append(h('button.p-op' + (file && file.path === f.path ? '.on' : ''), { onclick: () => openFile(f), title: f.name }, icon(f.source === 'usb' ? 'usb' : 'file'), h('span', {}, h('b', {}, f.name), h('i', {}, `${f.source === 'usb' ? 'USB' : 'saved here'} · ${fmt(f.size / 1024, 1)} kB`))));
    } catch (e) { clear(files).append(h('div.p-msg.bad', {}, e.message)); }
  }
  async function openFile(f) { try { const r = await app.api.file(f.path); openText(f.name, r.text, f.path); list(); } catch (e) { toast(e.message, 'err'); } }
  function openText(name, text, path) { file = { name, text, path }; edited = text; radius = false; convert(); }

  function convert() {
    const m = app.machine; conv = convertCam(edited, { ...CAM_DEFAULTS, xDiameter: !radius, tools: app.tools, zSign: (m.gcode && m.gcode.zSign) || 1, maxRpm: Math.min(m.spindle.maxRpm, m.chuck ? m.chuck.maxRpm : 1e9), swingMm: m.swingMm || 250, maxFeedMmMin: (m.axes && m.axes.z && m.axes.z.maxFeedMmMin) || 4500 });
    try { rd = readProgram(conv.gcode, { tools: app.tools, machine: m }); } catch (e) { rd = null; console.warn(e); } paint();
  }
  // lines the ELS cannot use and that do nothing here: home return, machine coordinates
  const dropLines = (L) => { const a = edited.split('\n'); for (const n of L) a[n - 1] = `( removed: ${a[n - 1].replace(/[()]/g, '').trim()} )`; edited = a.join('\n'); convert(); };
  const line = (cls, b, act) => h('div.p-msg.' + cls, {}, h('span', {}, b.line ? h('i', {}, `line ${b.line}`) : null, b.text.replace(/^./, (q) => q.toUpperCase())), act);
  function paint() {
    const r = conv.report, cv = h('canvas'), homes = r.blocking.filter((b) => b.code === 'G28' || b.code === 'G53'), rest = r.blocking.filter((b) => !homes.includes(b)), n = (o) => Object.entries(o);
    const seg = h('div.p-seg', {}, [['X is a diameter', false], ['X is a radius', true]].map(([l, v]) => h('button' + (radius === v ? '.on' : ''), { onclick: () => { radius = v; convert(); } }, l)));
    clear(out).append(h('div.u-head', {}, h('h2', { title: file.name }, file.name), seg), h('div.p-draw', {}, cv), h('div.u-rep.scroll', {},
      h('div.p-result.' + (r.ok ? (r.warnings.length ? 'warn' : 'good') : 'bad'), {}, h('b', {}, r.ok ? 'The ELS can run it' : 'Not yet: the ELS cannot run it'), h('span', {}, rd ? `Ø${fmt(rd.bar.d)} bar, about ${mmss(rd.time)} min, ${rd.pauses.filter((q) => q.what === 'tool').length || 1} ${rd.pauses.filter((q) => q.what === 'tool').length > 1 ? 'tools' : 'tool'}` : '')),
      homes.length ? line('bad', { text: `${homes.map((b) => b.code).filter((x, i, a) => a.indexOf(x) === i).join(' and ')} drives to the home of a big machine. The ELS has no home.`, line: homes[0].line }, h('button.sm', { onclick: () => dropLines(homes.map((b) => b.line)) }, 'REMOVE')) : null,
      ...rest.map((b) => line('bad', b)), ...r.warnings.map((b) => line('', b)),
      n(r.converted).length ? h('details.u-det', {}, h('summary', {}, `Changed for the ELS: ${n(r.converted).length}`), n(r.converted).map(([k, v]) => h('div', {}, `${v.count} × ${k}`))) : null, n(r.dropped).length ? h('details.u-det', {}, h('summary', {}, `Left out: ${n(r.dropped).length}`), n(r.dropped).map(([k, v]) => h('div', {}, `${v.count} × ${k}`))) : null)) || 0;
    out.append(h('div.p-foot', {}, h('div.p-facts'), h('button.big', { onclick: () => sheet({ title: 'G-code for the lathe', width: 900, body: () => h('pre.p-code.scroll', {}, conv.gcode) }) }, 'G-CODE'), h('button.big', { onclick: save }, 'SAVE'), h('button.big.primary.p-next', { disabled: !r.ok, onclick: () => app.dryrun(current()) }, 'NEXT: CHECK')));
    for (const x of [...out.querySelectorAll('.u-rep')]) for (const t of [...x.childNodes]) if (t.nodeType === 3) t.remove();
    if (rd) new PartView(cv, {}).set({ bar: { d: rd.bar.d, len: rd.bar.len, z0: -rd.bar.face }, model: rd.model(), threads: rd.threads, path: rd.path.length < 900 ? rd.path.filter((q) => q.x0 < rd.bar.d && q.x1 < rd.bar.d && q.z0 > -12 && q.z1 > -12) : null, chuck: {}, noTool: true, view: 'side', room: { z0: -rd.bar.face - 2, z1: rd.bar.len, r: rd.bar.d / 2 } });
  }
  async function save() { const { saveAs } = await import('./part.js'); await saveAs(app, { kind: 'gcode', gcode: conv.gcode, source: file.path || file.name }, stem(file.name)); }
  const current = () => (file && conv ? { name: slug(stem(file.name)), title: file.name, gcode: conv.gcode } : null);
  return { show() { list(); if (conv) paint(); }, buttons, openGcode(name, gcode, path) { openText(name, gcode, path || name); }, current };
}
