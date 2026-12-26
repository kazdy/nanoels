// LIBRARY: My parts, Ready made, USB / CAM, On the lathe. Every part is shown as it will look. Nothing is replaced without asking.
import { h, clear, sheet, textInput, toast, undoToast, confirmBox, fmt, holdable } from '../ui.js';
import { icon } from '../icons.js';
import { TEMPLATES, fromTemplate } from '../templates.js';
import { generate } from '../gen.js';
import { readProgram, mmss } from '../stock.js';
import { PartView } from '../draw.js';
import { clean, slug, matName as nameOf } from './create.js';
import { useCss, saveAs } from './part.js';
import * as usb from './import.js';

// picture of a part: { ops.. } (wizard) or { gcode }
const cache = new Map();
export function readOf(app, p) {
  const key = JSON.stringify([p.gcode || p.ops, p.stock, p.material]); if (cache.has(key)) return cache.get(key);
  let rd = null; try { rd = readProgram(p.gcode || generate(clean(p), app.ctx()).gcode, { tools: app.tools, machine: app.machine }); } catch (e) { console.warn('picture', e); }
  if (cache.size > 60) cache.clear(); cache.set(key, rd); return rd;
}
export function picture(app, p) {
  const cv = h('canvas'), box = h('div.l-pic', {}, cv);
  requestAnimationFrame(() => { const rd = readOf(app, p); if (!rd) { box.append(h('span', {}, 'no picture')); return; } const far = Math.max(8, ...rd.final.filter((q) => q.r < rd.bar.d / 2 - 0.01).map((q) => q.z)), len = Math.min(rd.bar.len, far * 1.12 + 3);
    new PartView(cv, {}).set({ bar: { d: rd.bar.d, len, bore: rd.bar.bore, z0: 0 }, model: rd.model(), threads: rd.threads.map((q) => ({ ...q, z0: Math.max(0, q.z0) })), noTool: true, scales: false, zeroMark: false, view: 'side', room: { z0: 0, z1: len, r: rd.bar.d / 2 } }); });
  return box;
}

export function mount(el, app) {
  useCss();
  let tab = 'mine', shown = false; const TABS = [['mine', 'My parts'], ['ready', 'Ready made'], ['usb', 'USB / CAM'], ['lathe', 'On the lathe']];
  const tabs = h('div.p-seg.l-tabs', {}, ...TABS.map(([k, l]) => h('button', { 'data-k': k, onclick: () => open(k) }, l))), side = h('div.l-side'), body = h('div.l-body'), usbBox = h('div.l-usb');
  el.append(h('div.l-page', {}, h('div.l-top', {}, tabs, side), body, usbBox)); const U = usb.mount(usbBox, app);

  function open(k) { tab = k; for (const b of tabs.children) b.classList.toggle('on', b.dataset.k === k); usbBox.hidden = k !== 'usb'; body.hidden = k === 'usb'; clear(side); if (k === 'mine') mine(); else if (k === 'ready') ready(); else if (k === 'lathe') lathe(); else { clear(body); side.append(...U.buttons); U.show(); } }
  const matName = (id) => { const m = app.material(id); return m ? nameOf(m) : ''; };
  const card = (p, title, sub, fn, more) => held(h('div.l-card', {}, h('button.l-main', { onclick: fn, title }, picture(app, p), h('b', {}, title), h('span', {}, sub)), more ? h('button.l-more', { 'aria-label': `More for ${title}`, onclick: more }, '⋯') : null), more), held = (el, more) => (more ? holdable(el, '.l-main', () => more()) : el);

  async function mine() {
    clear(body); side.append(h('button.big', { onclick: async () => { const { newProgram } = await import('./create.js'); app.setProgram(newProgram('c45', app.tools)); } }, 'NEW PART'));
    let list = []; try { list = await app.api.programs(); } catch (e) { body.append(h('div.l-empty', {}, h('b', {}, 'The list cannot be read'), h('span', {}, e.message), h('button.big', { onclick: () => open('mine') }, 'TRY AGAIN'))); return; }
    if (tab !== 'mine') return;
    if (!list.length) { body.append(h('div.l-empty', {}, h('b', {}, 'Nothing saved yet'), h('span', {}, 'Press Save in Part, or start from a ready made part.'), h('button.big.primary', { onclick: () => open('ready') }, 'READY MADE PARTS'))); return; }
    const grid = h('div.l-grid.scroll'); body.append(grid);
    for (const p of list) {
      const slot = h('div.l-card'); grid.append(slot);
      app.api.program(p.name).then((full) => { const cam = full.kind === 'gcode', title = full.title || p.name, date = p.updated ? new Date(p.updated * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '', go = () => (cam ? app.dryrun({ name: p.name, title, gcode: full.gcode }) : app.setProgram({ ...full, name: p.name, inLibrary: p.name }));
        slot.replaceWith(card(full, title, [cam ? 'from CAM' : matName(full.material), full.stock ? `Ø${fmt(full.stock.d)}` : '', date].filter(Boolean).join(' · '), go, () => menu(p.name, full, title, go))); }).catch(() => slot.remove());
    }
  }
  function menu(name, full, title, go) {
    const cam = full.kind === 'gcode', act = (f) => async () => { close(); await f(); if (tab === 'mine') { clear(side); mine(); } };
    const close = sheet({ title, width: 560, body: () => h('div.p-col', {}, h('button.big', { onclick: () => { close(); go(); } }, 'OPEN'), h('button.big', { onclick: () => { close(); app.dryrun(cam ? { name, title, gcode: full.gcode } : { ...full, name, inLibrary: name }); } }, 'CHECK AND SEND'),
      h('button.big', { onclick: act(async () => { const t = await textInput({ title: 'New name', value: title }); if (!t || t === title) return; const n = await saveAs(app, clean(full), t, { ask: false }); if (n && n !== name) await app.api.deleteProgram(name); }) }, 'RENAME'),
      h('button.big', { onclick: act(async () => { await saveAs(app, clean(full), `${title} copy`, { ask: false }); }) }, 'COPY'),
      h('button.big.danger', { style: { marginTop: '28px' }, onclick: act(async () => { await app.api.deleteProgram(name); undoToast(`${title} deleted`, async () => { await app.api.saveProgram(name, clean(full)); if (tab === 'mine') { clear(side); mine(); } }); }) }, 'DELETE')) });
  }

  function ready() {
    clear(body); const grid = h('div.l-grid.scroll'), fitted = app.machine.liveTool && app.machine.liveTool.present; body.append(grid);
    const L = [...TEMPLATES].sort((a, b) => isLive(a) - isLive(b)); side.append(h('div.p-help', {}, 'Speeds and feeds follow your material and tools.'));
    for (const t of L) { const p = fromTemplate(t), c = card(p, t.title, isLive(t) && !fitted ? 'live tool: not fitted' : t.tags.join(', '), () => use(t), null); if (isLive(t) && !fitted) c.classList.add('off'); grid.append(c); }
  }
  const isLive = (t) => t.tags.some((g) => /live/.test(g));
  function use(t) {
    const p = fromTemplate(t), rd = readOf(app, p), other = [...app.materials].sort((a, b) => (b.id === t.material) - (a.id === t.material));
    const close = sheet({ title: t.title, sub: `${t.text}${t.needs ? ` Needs ${t.needs}.` : ''}`, width: 1060, body: () => h('div.l-use', {}, h('div', {}, picture(app, p), h('div.p-help', {}, `Bar Ø${fmt(p.stock.d)}, ${fmt(p.stock.len)} out of the chuck${rd ? `, about ${mmss(rd.time)} min in ${matName(t.material)}` : ''}`)),
      h('div.p-col', {}, h('div.label', {}, 'From which material?'), h('div.l-mats.scroll', {}, other.map((m) => h('button' + (m.id === t.material ? '.primary' : ''), { onclick: () => { close(); app.setProgram(fromTemplate(t, m.id)); } }, nameOf(m)))))) });
  }

  async function lathe() {
    clear(body); if (!app.els.connected) { body.append(h('div.l-empty', {}, h('b', {}, 'No link to the lathe control'), h('span', {}, 'The lathe works without this screen. Look at the cable or at Settings, Connection.'))); return; }
    let r; try { r = await app.els.progs(); } catch (e) { body.append(h('div.l-empty', {}, h('b', {}, 'The lathe did not answer'), h('span', {}, e.message), h('button.big', { onclick: () => open('lathe') }, 'TRY AGAIN'))); return; } if (tab !== 'lathe') return;
    clear(side).append(h('div.p-help', {}, `${fmt(r.free / 1e6, 1)} MB free in the memory of the lathe`)); if (!r.list.length) { body.append(h('div.l-empty', {}, h('b', {}, 'No programs on the lathe'), h('span', {}, 'Open a part and press Send. It stays there also when this screen is off.'))); return; }
    const grid = h('div.l-grid.scroll'), now = app.els.st && app.els.st.gc && app.els.st.gc.prog; body.append(grid);
    for (const p of r.list) {
      const slot = h('div.l-card'); grid.append(slot); const src = await app.programOf(p.name).catch(() => null), title = src && src.program ? src.program.title : p.name;
      const choose = async () => { try { await app.els.select(p.name); toast(`${title} is chosen`, 'ok'); app.go('lathe', 'program'); } catch (e) { toast(e.message, 'err'); } };
      const c = src ? card({ gcode: src.text }, title, `${fmt(p.size / 1024, 1)} kB${p.name === now ? ' · chosen' : ''}`, choose, () => more()) : held(h('div.l-card', {}, h('button.l-main', { onclick: choose }, h('div.l-pic', {}, h('span', {}, 'no drawing: it was not sent from this screen')), h('b', {}, p.name), h('span', {}, `${fmt(p.size / 1024, 1)} kB`)), h('button.l-more', { 'aria-label': 'More', onclick: () => more() }, '⋯')), () => more());
      const more = () => { const close = sheet({ title, width: 560, body: () => h('div.p-col', {}, h('button.big.primary', { onclick: () => { close(); choose(); } }, 'CHOOSE FOR START'), src ? h('button.big', { onclick: () => { close(); if (src.program) app.setProgram(clean(src.program)); else app.dryrun({ name: p.name, title, gcode: src.text }); } }, src.program ? 'OPEN IN PART' : 'CHECK') : null, h('button.big.danger', { style: { marginTop: '28px' }, onclick: async () => { close(); if (!(await confirmBox({ title: `Delete ${title} from the lathe?`, text: src ? 'You can send it again from here.' : 'This screen has no copy of it.', ok: 'DELETE', danger: true }))) return; await app.els.progDel(p.name).catch((e) => toast(e.message, 'err')); open('lathe'); } }, 'DELETE FROM THE LATHE')) }); };
      if (p.name === now) c.classList.add('now'); slot.replaceWith(c);
    }
  }
  void icon; void slug;
  open('mine');
  return { show(sub) { shown = true; open(sub && TABS.some(([k]) => k === sub) ? sub : tab); }, hide() { shown = false; }, conn() { if (shown && tab === 'lathe') open('lathe'); }, openGcode(name, text, path) { U.openGcode(name, text, path); tab = 'usb'; if (shown) open('usb'); }, current: () => U.current() };
}
