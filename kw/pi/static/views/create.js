// PART, step 1 SHAPE: the list of operations, a big drawing with sizes that can be tapped, a few main fields, the rest under
// "More". The drawing shows what the chosen operation takes off (hatched), its passes and the tool where it works.
import { undoButtons } from '../editor/history.js';
import { gestures } from '../editor/gestures.js';
import { h, clear, fmt, numpad as pad, sheet, toast, undoToast, sortable } from '../ui.js';
import { icon } from '../icons.js';
import { OPS, generate, stepsOf, pointsOf, angleOfStep, threadBar, MOUNT, high } from '../gen.js';
import { sayCorr } from '../rerun.js';
import { readProgram } from '../stock.js';
import { PartViewA as PartView, drawTilted, heightPicture } from '../angle2d.js';
import { toolIcon, drawTool, drawFront, liveShape } from '../tooldraw.js';
import { METRIC, INCH } from '../threads.js';
import { geoIcon } from '../toolgeo.js';
import { seatOf } from '../toollib.js';
import { pickInsert } from './toolwizard.js';
import { isTapDie, labelOf, barFor, threadOf } from '../tapdie.js';

// the number pad has room for one row of quick values
export function numpad(o) { const w = (c) => 48 + 11 * String(c && typeof c === 'object' ? c.label : c).length; let L = o.chips || [], room = 500 - (o.auto !== undefined && o.auto !== null ? 90 + 11 * String(o.auto).length : 0); while (L.length && L.reduce((a, c) => a + w(c), 0) > room) L = L.length > 5 ? L.filter((_, i) => i % 2 === 0) : L.slice(0, -1); return pad({ ...o, chips: L }); }
export const slug = (t) => (t || 'part').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).padEnd(2, '0');
export const clean = (p) => JSON.parse(JSON.stringify(p, (k, v) => (k === '_resolved' ? undefined : v)));
// a name people use: 'C45', 'S235JR mild steel', 'Stainless 304'
export const matName = (m) => { if (!m) return 'choose'; const s = m.name.replace(/\s*\(.*/, ''); return m.short || (/^1\.\d+/.test(s) ? `Stainless ${(m.aliases || []).join(' ').match(/\b3\d\d\w?\b/)?.[0] || s}` : s); };
export const n3 = (v) => (v === null || v === undefined || Number.isNaN(Number(v)) ? '' : Number(v).toFixed(3));
// append without the word "null" for things that are not there
export const put = (el, ...kids) => { el.append(...kids.flat(9).filter((k) => k !== null && k !== undefined && k !== false)); return el; };
const ICONS = {   // operations that icons.js does not have
  drillAngle: '<path d="M3 4h11v7l-4 3H3z"/><path d="M21 21l-9-9M10 9l4 4"/><path d="M18 15l-3 3"/>', sinkAngle: '<path d="M3 4h12v5l-4 4H3z"/><path d="M20 20l-6-6M11 15l5-5"/>',
  bore: '<path d="M3 4h18v4H9v8h12v4H3z"/><path d="M12 12h9"/><path d="M12 10v4"/>', chamfer: '<path d="M3 6h10l5 5v9H3z"/><path d="M15 5l5 5"/>', undercut: '<path d="M3 5h5v10h6v-4l1.5-2L17 11l1.500-2L20 11"/><path d="M3 20h18"/>',
  centredrill: '<path d="M3 5v14h7V5z"/><path d="M21 9h-6l-4 2.500 0 1 4 2.500h6z"/>', drill: '<path d="M3 5v14h6V5z"/><path d="M21 9H10l-2 3 2 3h11"/><path d="M12 9l3 6M16 9l3 6"/>', ream: '<path d="M3 5v14h6V5z"/><path d="M21 9H9v6h12M9 11h12M9 13h12"/>', die: '<path d="M3 9h10v6H3z"/><path d="M13 4h8v16h-8z"/><path d="M13 9h8M13 15h8M5 9v6M8 9v6M11 9v6"/>', tap: '<path d="M3 5v14h6V5z"/><path d="M21 10h-3l-1.500-2-1.500 2-1.500-2-1.500 2-1.500-2-1.500 2v4l1.500 2 1.500-2 1.500 2 1.500-2 1.500 2 1.500-2h3"/>', support: '<path d="M2 7h9v10H2z"/><path d="M11 12l6-4h5v8h-5z"/>',
};
export function opIcon(k) { if (!ICONS[k]) return icon(k); const s = document.createElement('span'); s.innerHTML = `<svg viewBox="0 0 24 24">${ICONS[k]}</svg>`; return s.firstChild; }
const GROUPS = [['Turning', ['face', 'contour', 'bore', 'chamfer', 'groove', 'undercut', 'thread', 'cutoff']], ['Tailstock, by hand', ['centredrill', 'drill', 'ream', 'tap', 'die', 'support']]];
const LIVE = [['holes', 'Holes', ['drillFace', 'drillRadial', 'drillAngle']], ['sink', 'Countersink an edge', ['sinkAngle']], ['slot', 'Slot or keyway', ['slotFace', 'keyway']], ['flats', 'Flats, hexagon', ['flats']]];
const HINT = { face: 'clean the face', contour: 'outside steps, tapers', bore: 'inside steps, tapers', chamfer: 'break one edge', groove: 'any width', undercut: 'room for a thread', thread: 'M, UN, G', cutoff: 'cut the part off', centredrill: 'before a drill', drill: 'depth, chips', ream: 'exact hole', tap: 'thread in a hole', die: 'thread on a bar', support: 'hold a long part' };

export function newProgram(materialId = 'c45', tools = []) {
  const t = (k) => (tools.find((q) => q.kind === k && q.slot !== 'tail') || {}).id || (k === 'turn' ? 'T1' : '');
  return { name: 'new-part', title: 'New part', material: materialId, stock: { d: 30, len: 60 }, kind: 'wizard',
    ops: [{ op: 'face', tool: t('turn'), p: { depth: 1 } }, { op: 'contour', tool: t('turn'), p: {}, points: [{ d: 24, z: 0, c: 1 }, { d: 24, z: 40 }, { d: 30, z: 40 }] }] };
}
export const toolCanvas = (tool, w, hh, opts = {}) => { if (tool && tool.geo && !opts.live) { const cv = h('canvas', { style: { width: `${w}px`, height: `${hh}px` } }); requestAnimationFrame(() => { try { geoIcon(cv, tool, opts); } catch (e) { console.warn(e); } }); return cv; } const cv = h('canvas', { style: { width: `${w}px`, height: `${hh}px` } }); requestAnimationFrame(() => { try { toolIcon(cv, tool, opts); } catch (e) { console.warn(e); } }); return cv; };

// Picture of a live tool on this lathe: chuck and bar, the cutter in its position. For the two tiles and for the sentence.
export function mountPicture(pos, tool, w = 260, hh = 130, ang = 45) {
  const cv = h('canvas', { style: { width: `${w}px`, height: `${hh}px` } });
  requestAnimationFrame(() => {
    const dpr = Math.max(1, devicePixelRatio || 1); cv.width = w * dpr; cv.height = hh * dpr; const c = cv.getContext('2d'); c.scale(dpr, dpr);
    const ax = 22, r = 34, face = w * 0.42, g = c.createLinearGradient(0, ax, 0, ax + r); g.addColorStop(0, '#CBE5FB'); g.addColorStop(0.4, '#7FB2E5'); g.addColorStop(1, '#2C4C6B');
    const m = c.createLinearGradient(0, ax, 0, ax + 80); m.addColorStop(0, '#A4AFBB'); m.addColorStop(1, '#2A3038');
    c.fillStyle = m; c.fillRect(0, ax, w * 0.13, hh); c.fillStyle = '#8C97A3'; c.fillRect(w * 0.13, ax + r, w * 0.07, 22); c.fillStyle = g; c.fillRect(w * 0.13, ax, face - w * 0.13, r);
    c.strokeStyle = '#8FA3B8'; c.setLineDash([12, 4, 3, 4]); c.beginPath(); c.moveTo(0, ax); c.lineTo(w, ax); c.stroke(); c.setLineDash([]);
    if (pos === 'angle') { drawTilted(c, tool, 2, w * 0.42 + 2, ax + r + 2, ang, { arrowSide: 1 }); return; }
    drawTool(c, { ...tool, slot: 'post' }, 2, pos === 'axial' ? face + 6 : face - 34, pos === 'axial' ? ax + r * 0.5 : ax + r + 6, { live: pos });
    c.strokeStyle = c.fillStyle = '#3FC172'; c.lineWidth = 4; const [x, y, dx, dy] = pos === 'axial' ? [face + 42, ax + r * 0.5 + 44, -1, 0] : [face + 16, ax + r + 50, 0, -1];
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + dx * 22, y + dy * 22); c.stroke(); c.beginPath(); c.moveTo(x + dx * 36, y + dy * 36); c.lineTo(x + dx * 20 + dy * 9, y + dy * 20 + dx * 9); c.lineTo(x + dx * 20 - dy * 9, y + dy * 20 - dx * 9); c.fill();
  });
  return cv;
}
void liveShape;

export function mount(el, app, part) {
  let sel = 0, step = 0, more = false, view = 'cut', result = null, rd = null, snaps = [], ask = null;
  const prog = () => part.prog;

  const list = h('div.p-ops.scroll'); sortable(list, '.p-opw', (a, b) => moveOp(a, b), 'y', (el) => { const i = [...list.querySelectorAll('.p-opw')].indexOf(el); if (i < 0) return; if (i !== sel) { sel = i; step = 0; paint(); } menu(); }); const addBtn = h('button.big.p-add', { onclick: palette }, '+ ADD');
  const undoRow = h('div.p-undo');
  const left = h('div.p-left', {}, undoRow, list, addBtn);
  const cv = h('canvas'), pv = new PartView(cv); gestures(pv, { size: (id) => edit(id) });
  const views = h('div.p-seg', {}, ...[['cut', 'This cut'], ['done', 'Finished'], ['3d', '3D']].map(([k, l]) => h('button', { 'data-k': k, onclick: () => { view = k; draw(); } }, l)));
  const front = h('canvas.p-front'), frontBox = h('div.p-frontbox', {}, front, h('span', {}, 'from the tailstock'));
  const strip = h('div.p-strip.scroll'), stage = h('div.p-stage', {}, h('div.p-two', {}, frontBox, h('div.p-draw', {}, cv)), strip);
  part.views = views;
  const right = h('div.p-right.scroll');
  const info = h('div.p-cut');                           // speed, feed, passes: under the fields, never scrolled away
  el.append(h('div.p-shape', {}, left, stage, h('div.p-side', {}, right, info)));

  // ---------------------------------------------------------------- compute
  function regen() {
    result = generate(prog(), { ...app.ctx() }); part.result = result;
    rd = null; snaps = [];
    try {
      rd = readProgram(result.gcode, { tools: app.tools, machine: app.machine });
      const m = rd.fresh(), snap = () => m.clone();
      let cur = -1; const before = {}, after = {};
      for (const a of rd.apply) { const i = a.src; if (i !== cur) { if (cur >= 0) after[cur] = snap(); before[i] = snap(); cur = i; } m.apply(a.m); }
      if (cur >= 0) after[cur] = snap();
      let last = rd.fresh();
      prog().ops.forEach((o, i) => { snaps[i] = { before: before[i] || last, after: after[i] || before[i] || last }; last = snaps[i].after; if (o.op === 'flats' && result.flats) snaps[i].after.flats = result.flats; snaps[i].after.finish(); });
    } catch (e) { console.warn('shape', e); }
  }
  const errOf = (i) => result && (result.errors.find((e) => e.startsWith(`${i + 1}.`)) || null), warnOf = (i) => (result ? result.warnings.filter((e) => e.startsWith(`${i + 1}.`)) : []);
  const bare = (t) => t.replace(/^\d+\.\s*[^:]+:\s*/, '').replace(/^./, (c) => c.toUpperCase());

  // ---------------------------------------------------------------- list of operations
  function summary(o) {
    const p = { ...(o._resolved || {}), ...Object.fromEntries(Object.entries(o.p || {}).filter(([, v]) => v !== 'auto' && v !== '')) }, t = app.tool(o.tool);
    if (o.op === 'contour' || o.op === 'bore') { const S = stepsOf(o.points || []).steps; return S.length === 1 ? `Ø${fmt(S[0].d)} to Z ${fmt(S[0].z)}` : `${S.length} steps, to Z ${fmt(S.length ? S[S.length - 1].z : 0)}`; }
    return { face: () => `${fmt(p.depth)} mm off`, thread: () => `${threadName(p)} to Z ${fmt(p.len === 'auto' ? undefined : p.len)}`, groove: () => `Ø${fmt(p.dg)}, ${fmt(p.w)} wide`, undercut: () => `Ø${fmt(p.dg)}, ${fmt(p.w)} wide`, cutoff: () => `${fmt(p.z)} long`, chamfer: () => `${fmt(p.c)} × ${fmt(p.a)}°`,
      centredrill: () => `${fmt(p.z)} deep`, drill: () => `Ø${fmt(t && t.d)}, ${fmt(p.z)} deep`, ream: () => `Ø${fmt(t && t.d)}, ${fmt(p.z)} deep`, tap: () => `${t ? labelOf(t.d, t.pitch || 1.25) : 'choose the tap'}, ${fmt(p.z)} deep`, die: () => `${t ? labelOf(t.d, t.pitch || 1.25) : 'choose the die'}, ${fmt(p.z)} long`, support: () => (t ? t.name : 'choose the centre'),
      drillFace: () => `${p.n} × Ø${fmt(t && t.dia)}, front`, drillRadial: () => `${p.n} × Ø${fmt(t && t.dia)}, side`, drillAngle: () => `${p.n} × Ø${fmt(t && t.dia)}, ${fmt(p.ang)}°`, sinkAngle: () => `${p.n} × ${fmt(p.ang)}° at Ø${fmt(p.d)}`, keyway: () => `${fmt(t && t.dia)} wide, side`, slotFace: () => `${fmt(t && t.dia)} wide, front`, flats: () => `${p.n} flats, ${fmt(p.af)} across` }[o.op]();
  }
  const sg = (v) => `${v > 0 ? '+' : '−'}${fmt(Math.abs(v))}`;
  // every cut and every step goes away with one tap, and UNDO brings it back
  function dropOp(at) { const was = prog().ops.splice(at, 1)[0]; if (sel > at || sel >= prog().ops.length) sel = Math.max(0, sel - 1); step = 0; changed(); undoToast(`${OPS[was.op].name} deleted`, () => { prog().ops.splice(at, 0, was); sel = at; changed(); }); }
  function moveOp(a, b) { const put = (from, to) => { const q = prog().ops; q.splice(to, 0, q.splice(from, 1)[0]); sel = to; step = 0; changed(); }; put(a, b); undoToast(`${OPS[prog().ops[b].op].name} is now cut ${b + 1}`, () => put(b, a)); }
  function dropStep(o, n) {
    const was = clean(o.points), Q = stepsOf(o.points), ins = o.op === 'bore'; Q.steps.splice(n, 1); Q.steps.forEach((x, i) => { x.z0 = i ? Q.steps[i - 1].z : 0; }); if (Q.last < Q.steps[Q.steps.length - 1].d1 && !ins) Q.last = Q.steps[Q.steps.length - 1].d1;
    o.points = pointsOf(Q); step = Math.max(0, Math.min(step > n ? step - 1 : step, Q.steps.length - 1)); changed(); undoToast('Step deleted', () => { o.points = was; step = n; changed(); });
  }
  function renderList() {
    clear(list); if (part.hist) clear(undoRow).append(...undoButtons(part.hist));
    prog().ops.forEach((o, i) => {
      const e = errOf(i), w = warnOf(i), b = h('button.p-op' + (i === sel ? '.on' : '') + (e ? '.bad' : w.length ? '.warn' : ''), { onclick: () => { sel = i; step = 0; more = false; paint(); } }, opIcon(o.op), h('span', {}, h('b', {}, OPS[o.op].name), h('i', {}, e ? bare(e) : summary(o)), o.corr && (o.corr.dia || o.corr.len) ? h('em.p-corr', {}, `${o.corr.dia ? `Ø ${sg(o.corr.dia)}` : ''}${o.corr.dia && o.corr.len ? ', ' : ''}${o.corr.len ? `Z ${sg(o.corr.len)}` : ''}`) : null));
      list.append(h('div.p-opw', {}, b, h('button.p-del', { 'data-nodrag': 1, 'aria-label': `Delete ${OPS[o.op].name}`, onclick: () => dropOp(i) }, '✕'))); if (i === sel) requestAnimationFrame(() => b.scrollIntoView({ block: 'nearest' }));
    });
    if (!prog().ops.length) list.append(h('div.empty', {}, 'Add the first cut'));
  }

  // ---------------------------------------------------------------- drawing
  const threadName = (p) => { const k = [...METRIC, ...INCH].find((q) => Math.abs(q.dia - p.d) < 1e-3 && Math.abs(q.pitch - p.p) < 2e-3); return k ? k.label : `M${fmt(p.d)}×${fmt(p.p)}`; };
  function dims(o) {
    const D = [], p = { ...(o.p || {}), ...(o._resolved || {}) }, bar = prog().stock.d, dia = (id, z, d, label, x = {}) => D.push({ id, type: 'dia', z, r: d / 2, label, value: n3(d), state: ask === id ? 'ask' : 'set', ...x }), zz = (id, z, label, x = {}) => D.push({ id, type: 'z', z, label, value: n3(z), state: ask === id ? 'ask' : 'set', ...x });
    const len = (id, z0, z1, label, v) => D.push({ id, type: 'len', z0, z1, label, value: n3(v), state: ask === id ? 'ask' : 'set' });
    if (o.op === 'contour' || o.op === 'bore') {
      const S = stepsOf(o.points || []).steps, a = Math.max(0, Math.min(step - 2, S.length - 4)), near = S.map((s, i) => [s, i]).slice(a, a + 4);
      for (const [s, i] of near) { const tap = Math.abs(s.d1 - s.d) > 1e-6; dia(`s${i}.d`, tap ? s.z0 + 0.2 * (s.z - s.z0) : (s.z0 + s.z) / 2, s.d, tap ? (o.op === 'bore' ? 'big end Ø' : 'small end Ø') : 'end Ø', { r: s.d / 2 }); if (tap && i === step) dia(`s${i}.d1`, s.z0 + 0.9 * (s.z - s.z0), s.d1, o.op === 'bore' ? 'small end Ø' : 'big end Ø'); zz(`s${i}.z`, s.z, 'end Z', { r: s.d1 / 2 }); }
    } else if (o.op === 'face') { if (p.di > 0) dia('di', 0, p.di, 'end Ø'); len('depth', -p.depth, 0, 'take off', p.depth); }
    else if (o.op === 'groove' || o.op === 'undercut') { dia('dg', p.z - p.w / 2, p.dg, 'bottom Ø'); zz('z', p.z, o.op === 'undercut' ? 'shoulder, Z' : 'end Z'); len('w', p.z - p.w, p.z, 'width', p.w); }
    else if (o.op === 'cutoff') { zz('z', p.z, 'part length'); if (p.dEnd > 0) dia('dEnd', p.z, p.dEnd, 'end Ø'); }
    else if (o.op === 'thread') { dia('d', p.len * 0.5, p.d, 'thread Ø', { r: p.d / 2 }); zz('len', p.len, 'end Z'); }
    else if (o.op === 'chamfer') { dia('d', p.z + p.c, p.d, 'Ø at the edge'); len('c', p.z, p.z + p.c, 'size', p.c); }
    else if (OPS[o.op].tail && o.op !== 'support') { const t = app.tool(o.tool); if (t) dia('tool', p.z * 0.5, t.d, isTapDie(t) ? 'thread' : 'tool Ø', { state: 'read', ...(isTapDie(t) ? { value: labelOf(t.d, t.pitch || 1.25) } : {}) }); zz('z', p.z, o.op === 'die' ? 'length' : 'depth'); }
    else if (o.op === 'drillFace') { if (p.pcd > 0) dia('pcd', p.depth * 0.5, p.pcd, 'circle Ø'); zz('depth', p.depth, 'depth'); }
    else if (o.op === 'drillRadial') zz('z', p.z, 'Z of the holes');
    else if (o.op === 'drillAngle' || o.op === 'sinkAngle') { dia('d', p.z, p.d, o.op === 'sinkAngle' ? 'Ø at the edge' : 'goes in at Ø'); zz('z', p.z, 'Z'); }
    else if (o.op === 'keyway') { zz('z0', p.z0, 'start Z'); zz('z1', p.z1, 'end Z'); dia('t', (p.z0 + p.z1) / 2, p.d - 2 * p.t, 'bottom Ø', { value: n3(p.d - 2 * p.t) }); }
    else if (o.op === 'flats') { dia('af', (p.z0 + p.z1) / 2, p.af, 'across the flats'); zz('z1', p.z1, 'end Z'); }
    else if (o.op === 'slotFace') zz('depth', p.depth, 'depth');
    return D.filter((d) => [d.z, d.z0, d.z1, d.r].every((v) => v === undefined || Number.isFinite(v))).map((d) => (bar && d.z !== undefined ? d : d));
  }
  // where the tool stands in the picture, and which way it feeds
  const def0 = (o) => OPS[o.op] || {};
  function toolPose(o) {
    const p = { ...(o.p || {}), ...(o._resolved || {}) }, t = app.tool(o.tool), R = prog().stock.d / 2; if (!t || OPS[o.op].tail) return null;
    const at = (x, z, feed, live) => ({ x, z, shape: t, feed, live });
    if (o.op === 'contour' || o.op === 'bore') { const s = stepsOf(o.points || []).steps[Math.min(step, stepsOf(o.points || []).steps.length - 1)]; return s ? at((s.d + (s.d1 - s.d) * 0.5) / 2, s.z0 + (s.z - s.z0) * 0.5, [1, (s.d1 - s.d) / 2 / Math.max(1, s.z - s.z0)]) : null; }
    if (o.op === 'face') return at(R * 0.62, 0, [0, -1]);
    if (o.op === 'groove' || o.op === 'undercut') return at(p.dg / 2, p.z - (t.width || 2), [0, -1]);
    if (o.op === 'cutoff') return at(R, p.z, [0, -1]);
    if (o.op === 'thread') return at(p.d / 2 - 0.4, p.len * 0.45, [1, 0]);
    if (o.op === 'chamfer') return at(p.d / 2 - p.c / 2, p.z + p.c / 2, [1, 1]);
    if (o.op === 'drillFace') return at(p.pcd / 2, 0, [1, 0], 'axial'); if (o.op === 'slotFace') return at(R + 3, p.depth, [0, -1], 'axial');
    if (def0(o).live === 'angle') { const A = p.ang * Math.PI / 180, ins = p.inside > 0; return { ...at((ins ? -1 : 1) * p.d / 2, p.z, [Math.cos(A), -Math.sin(A)], 'angle'), ang: p.ang }; }
    if (o.op === 'drillRadial') return at(p.d / 2, p.z, [0, -1], 'radial'); if (o.op === 'keyway') return at(p.d / 2 - p.t, (p.z0 + p.z1) / 2, [1, 0], 'radial'); if (o.op === 'flats') return at(p.af / 2, (p.z0 + p.z1) / 2, [1, 0], 'radial');
    return null;
  }
  function draw() {
    for (const b of views.children) b.classList.toggle('on', b.dataset.k === view);
    const o = prog().ops[sel], q = snaps[sel], st = prog().stock, face = result ? result.stock.face : 0; frontBox.hidden = true;
    if (!rd || !snaps.length) { pv.clear().set({ bar: { d: st.d, len: st.len, z0: 0 }, chuck: { jawZ: st.len + 3 }, view: 'side', dims: [], zeroMark: true, room: { z0: -2, z1: st.len, r: st.d / 2 } }); return; }
    const fin = snaps[snaps.length - 1].after, thr = (m) => m.threads.map((t) => ({ z0: Math.max(0, Math.min(t.zStart, t.zEnd)), z1: Math.max(t.zStart, t.zEnd), d: t.dMajor, root: t.dMinor, pitch: t.pitch, inside: !!t.inside }));
    const base = { bar: { d: st.d, len: st.len, bore: st.bore || 0, z0: -face }, chuck: { jawZ: st.len + 3 }, room: { z0: -face - 2, z1: st.len, r: st.d / 2 }, zeroMark: true, machine: app.machine, path: null, pass: null, finish: 0, final: null, finalIn: null, tool: null, tailstock: null, threads: [], dims: [], section: false, showCut: true, limits: part.limits() };
    const sup = prog().ops.slice(0, sel + 1).reverse().find((x) => x.op === 'support'), tail = sup ? app.tool(sup.tool) : null;
    if (view !== 'cut' || !o) { pv.set({ ...base, view: view === '3d' ? '3d' : 'side', model: fin, threads: thr(fin), noTool: true, tailstock: null }); return; }
    const p = { ...(o.p || {}), ...(o._resolved || {}) }, def = OPS[o.op], inside = o.op === 'bore' || def.tail && o.op !== 'die' || p.inside > 0, live = def.live, changed = !errOf(sel);
    const mine = changed ? rd.path.filter((s) => s.src === sel) : [];
    const show = mine.filter((s) => Math.abs(s.x0) < st.d / 2 + 6 && Math.abs(s.x1) < st.d / 2 + 6 && s.z0 > -8 && s.z1 > -8);
    const tl = app.tool(o.tool), t = toolPose(o);
    pv.set({ ...base, view: 'side', noTool: false, model: live ? q.after : q.before, final: !live && !inside && changed ? q.after.outline('r') : null, finalIn: inside && !live && changed ? q.after.outline('ri').filter((s) => s.r > 0) : null, section: inside && !live,
      threads: o.op === 'thread' || o.op === 'tap' || o.op === 'die' ? thr(q.after) : thr(q.before), path: live || def.tail ? null : new Set(show.map((s) => s.pass)).size > 9 ? show.filter((s) => s.kind !== 'rapid') : show, finish: (o.op === 'contour' || o.op === 'bore') && changed ? p.allow || 0 : 0, tool: t, tailstock: def.tail && tl ? { ...tl, z: o.op === 'support' ? 0 : o.op === 'drill' ? p.z + 0.3 * tl.d : p.z } : tail ? { ...tail, z: 0 } : null, dims: dims(o), title: '' });
    if (live) { frontBox.hidden = false; requestAnimationFrame(() => drawFrontView(o, p, tl, live)); }
  }
  function drawFrontView(o, p, tl, live) {
    const w = front.clientWidth, hh = front.clientHeight, dpr = Math.max(1, devicePixelRatio || 1); if (!w) return; front.width = w * dpr; front.height = hh * dpr; const c = front.getContext('2d'); c.scale(dpr, dpr); c.fillStyle = '#101418'; c.fillRect(0, 0, w, hh);
    frontBox.lastChild.hidden = !!p.h; if (p.h) { heightPicture(front, { d: p.d || prog().stock.d, y: Number(p.h), tool: tl, shape: { drillRadial: 'cross', keyway: 'keyway', slotFace: 'slot' }[o.op], depth: o.op === 'keyway' ? p.t : p.depth, width: p.w }); return; }
    const d = p.d || prog().stock.d, type = { drillFace: 'hole', drillRadial: 'cross', drillAngle: 'cross', sinkAngle: 'cross', keyway: 'keyway', flats: 'flat', slotFace: 'slot' }[o.op], n = o.op === 'slotFace' ? (p.cross ? 2 : 1) : p.n || 1, F = [];
    for (let i = 0; i < n; i++) F.push({ type, angle: (p.a0 || 0) + i * (o.op === 'slotFace' ? 90 : 360 / n), pcd: p.pcd, dia: tl && tl.dia, af: p.af, width: tl && tl.dia, depth: o.op === 'keyway' ? p.t : p.depth > 0 ? p.depth : undefined });
    drawFront(c, { x: live !== 'axial' ? w * 0.6 : w * 0.5, y: hh * 0.54, r: Math.min(w * 0.26, hh * 0.3), d, c: p.a0 || 0, features: F, active: 0, cutter: { d: tl && tl.dia, pos: live === 'angle' ? 'radial' : live, pcd: p.pcd, tool: tl } });
  }

  // ---------------------------------------------------------------- editing
  const set = (o, k, v) => { o.p = o.p || {}; if (v === 'auto') delete o.p[k]; else o.p[k] = v; };
  async function edit(id) {
    const o = prog().ops[sel]; if (!o) return; const m = id.match(/^s(\d+)\.(d1|d|z)$/); ask = id; draw();
    if (m) { step = Number(m[1]); renderSide(); draw(); const S = stepsOf(o.points), s = S.steps[step]; await stepSize(o, S, s, m[2]); } else if (id === 't') await param(o, 't'); else await param(o, id);
    ask = null; draw();
  }
  async function stepSize(o, S, s, k) {
    const ins = o.op === 'bore', i = S.steps.indexOf(s), a = S.steps[i - 1], b = S.steps[i + 1], bar = prog().stock.d, tap = Math.abs(s.d1 - s.d) > 1e-6;
    const lo = k === 'z' ? s.z0 : ins ? (b ? b.d : 0) : a ? a.d1 : 0, hi = k === 'z' ? (b ? b.z : prog().stock.len) : ins ? (a ? a.d1 : bar) : b ? b.d : bar;
    const v = await numpad({ title: k === 'z' ? `Step ${i + 1}: end Z` : k === 'd1' ? `Step ${i + 1}: ${ins ? 'small' : 'big'} end Ø` : `Step ${i + 1}: ${tap ? `${ins ? 'big' : 'small'} end Ø` : 'end Ø'}`, unit: 'mm', value: fmt(k === 'z' ? s.z : s[k]), hint: k === 'z' ? 'from the face' : '',
      check: (q) => (k === 'z' ? (q <= lo ? `more than Z ${fmt(lo)}` : q >= hi && b ? `less than Z ${fmt(hi)}, the next step ends there` : q > prog().stock.len ? `only ${fmt(prog().stock.len)} mm are out of the chuck` : null) : q > hi + 1e-6 ? `Ø${fmt(hi)} at most` : q < lo - 1e-6 ? `Ø${fmt(lo)} at least: Ø ${ins ? 'can only get smaller' : 'can only grow'} towards the chuck` : null) });
    if (v === null) return;
    if (k === 'z') { if (b) b.z0 = v; s.z = v; } else if (k === 'd1') s.d1 = v; else { if (!tap) s.d1 = v; s.d = v; }
    o.points = pointsOf(S); changed();
  }
  const ZERO = ['peck', 'ch', 'spring', 'back'];                    // 0 is called 'none'
  const CHIPS = { depth: [0.2, 0.5, 1, 2], c: [0.3, 0.5, 1, 1.5, 2], a: [30, 45, 60], ang: [30, 45, 60], h: [{ label: 'centre', value: 0 }], peck: [0, 0.5, 1, 2, 5], ch: [0, 0.2, 0.5, 1], n: [1, 2, 3, 4, 6, 8], w: [2, 3, 4, 5], spring: [0, 1, 2], dEnd: [0, 1], allow: [0, 0.1, 0.2, 0.3], fwd: [1, 1.5, 2, 3, 5], back: [0, 0.25, 0.5, 1] };
  async function param(o, key) {
    const def = OPS[o.op].params.find((q) => q[0] === key); if (!def) return; const [, label, unit, dv] = def, raw = o.p ? o.p[key] : undefined, res = o._resolved ? o._resolved[key] : dv, isAuto = raw === undefined || raw === 'auto' || raw === '';
    if (key === 'len' && o.op !== 'thread') return;
    if ((key === 'd' || key === 'p') && (o.op === 'thread' || o.op === 'undercut')) return pickThread(o);
    const v = await numpad({ title: label, unit: unit === 'yes' ? '' : unit, value: isAuto && dv === 'auto' ? '' : fmt(isAuto ? res : raw), auto: dv === 'auto' ? fmt(res) : null, chips: ZERO.includes(key) ? [{ label: 'none', value: 0 }, ...(CHIPS[key] || []).filter((v2) => v2)] : CHIPS[key] || [], allowNeg: key === 'a0' || key === 'h', check: key === 'ang' ? (q) => (q >= 5 && q <= 85 ? null : 'from 5 to 85°') : null, hint: key === 'h' ? '+ is up, set by hand on the height slide' : '', int: ['n', 'spring', 'passes', 'rpm'].includes(key) });
    if (v === null) return; set(o, key, v); changed();
  }
  function pickThread(o) {
    return new Promise((done) => {
      const p = o._resolved || o.p || {}; let tab = 'metric';
      const box = h('div.p-col'), use = (k) => { o.p = { ...(o.p || {}), d: k.dia, p: k.pitch }; close(); fitBar(o); changed(); done(); };
      const tiles = () => box.replaceChildren(h('div.p-seg.wide', {}, [['metric', 'Metric'], ['inch', 'Inch and G']].map(([k, l]) => h('button' + (k === tab ? '.on' : ''), { onclick: () => { tab = k; tiles(); } }, l))),
        h('div.p-tiles.c5', {}, (tab === 'metric' ? METRIC : INCH).map((k) => h('button' + (Math.abs(k.dia - p.d) < 1e-3 && Math.abs(k.pitch - p.p) < 2e-3 ? '.on' : ''), { onclick: () => use(k) }, h('b', {}, k.label), h('span', {}, `pitch ${fmt(k.pitch)}`)))),
        h('button.big', { onclick: async () => { const d = await numpad({ title: 'Thread Ø', unit: 'mm', value: fmt(p.d) }); if (!(d > 0)) return; const q = await numpad({ title: 'Pitch', unit: 'mm', value: fmt(p.p), chips: [0.5, 0.75, 1, 1.25, 1.5, 2, 3] }); if (q > 0) use({ dia: d, pitch: q }); } }, 'OTHER SIZE'));
      const close = sheet({ title: 'Which thread?', width: 1040, body: () => { tiles(); return box; }, onClose: done });
    });
  }
  // a new thread on a step that is close: turn the step to the right size at the same time
  function fitBar(o) {
    if (o.op !== 'thread' || (o.p && o.p.inside)) return; const c = prog().ops.find((x) => x.op === 'contour'); if (!c) return; const S = stepsOf(c.points), s = S.steps.find((q) => Math.abs(q.d - o.p.d) < 0.6 && Math.abs(q.d - q.d1) < 1e-6), want = threadBar(o.p.d, o.p.p);
    if (s && Math.abs(s.d - want) > 1e-3) { const was = clean(c.points); s.d = s.d1 = want; c.points = pointsOf(S); undoToast(`The step is now Ø${fmt(want)}, right for the thread`, () => { c.points = was; changed(); }); }
  }

  // a new tap or die: the one that fits the drilled hole or the first step of the part
  function tapFor(k) {
    const L = app.tools.filter((t) => t.kind === k && t.slot === 'tail'); if (!L.length) return '';
    const drill = k === 'tap' ? prog().ops.filter((q) => q.op === 'drill').pop() : null, dt = drill && app.tool(drill.tool), want = k === 'die' ? firstD() : dt ? dt.d : 0; if (!want) return L[0].id;
    const e = (t) => Math.abs((k === 'die' ? barFor(t.d, t.pitch || 1.25) : (threadOf(t.d, t.pitch) || { drill: t.d - (t.pitch || 1.25) }).drill) - want); return L.reduce((a, b) => (e(b) < e(a) ? b : a)).id;
  }

  const POS = { hole: { axial: 'drillFace', radial: 'drillRadial', angle: 'drillAngle' }, slot: { axial: 'slotFace', radial: 'keyway' } }, slide = () => !!(app.machine.liveTool && app.machine.liveTool.height === 'slide');
  // ---------------------------------------------------------------- right side
  const field = (label, value, fn, cls = '') => h('button.p-field' + cls, { onclick: fn }, h('span', {}, label), h('b', {}, value));
  function renderSide() {
    clear(right); clear(strip); strip.hidden = true; info.textContent = ''; const o = prog().ops[sel]; if (!o) { put(right, h('div.empty', {}, 'Choose an operation, or add one')); return; }
    const def = OPS[o.op], p = { ...(o.p || {}), ...(o._resolved || {}) }, tl = app.tool(o.tool), e = errOf(sel), w = warnOf(sel);
    put(right, h('div.p-title', {}, h('h2', {}, def.name, o.op === 'contour' || o.op === 'bore' ? h('i', {}, `step ${step + 1} of ${stepsOf(o.points || []).steps.length}`) : null), h('button.x.ghost', { 'aria-label': 'More actions', onclick: menu }, '⋯')));
    if (e) put(right, h('div.p-msg.bad', {}, bare(e)));
    for (const [n, t] of w.entries()) { const f = result.fixes.find((q) => (q.for ?? q.op) === sel && t.endsWith(q.text)); put(right, h('div.p-msg', {}, h('span', {}, bare(t)), f && (f.key || f.to) ? h('button.sm', { onclick: () => fix(o, f) }, 'FIX IT') : null));  void n; }
    if (tl || (def.toolKinds || []).length) put(right, h('button.p-tool', { onclick: () => pickTool(o) }, tl ? toolCanvas(tl, 64, 56, { live: def.live }) : h('span.p-none', {}, '?'), h('span', {}, h('i', {}, 'tool'), h('b', {}, tl ? tl.name : 'choose a tool'))));
    // orientation of the live tool: chosen or shown with pictures
    if (def.live) {
      const pos = def.live, all = POS[def.shape] || { [pos]: o.op }, only = Object.keys(all).length < 2, tool = tl || { kind: 'mill', dia: 6 };
      put(right, !only ? h('div.p-mounts' + (Object.keys(all).length > 2 ? '.three' : ''), {}, Object.entries(all).map(([q, k]) => h('button' + (q === pos ? '.on' : ''), { onclick: () => { if (q !== pos) turnLive(o, k); } }, mountPicture(q, tool, Object.keys(all).length > 2 ? 94 : 146, Object.keys(all).length > 2 ? 90 : 96, q === 'angle' && p.ang ? p.ang : 45), h('b', {}, MOUNT[q].title)))) : h('div.p-mount1', {}, mountPicture(pos, tool, 300, 100, p.ang || 45), h('b', {}, `${MOUNT[pos].title} only`)), h('div.p-say', {}, MOUNT[pos].text.replace('{a}', fmt(p.ang))));
      if (app.machine.liveTool && !app.machine.liveTool.present) put(right, h('div.p-msg', {}, h('span', {}, 'Live tool: not fitted'), h('button.sm', { onclick: () => app.go('settings') }, 'SETTINGS')));
    }
    if (o.op === 'contour' || o.op === 'bore') {
      const S = stepsOf(o.points || []); step = Math.max(0, Math.min(step, S.steps.length - 1)); const s = S.steps[step]; strip.hidden = false;
      S.steps.forEach((q, i) => strip.append(h('button.p-step' + (i === step ? '.on' : ''), { onclick: () => { step = i; renderSide(); draw(); } }, h('i', {}, String(i + 1)), h('b', {}, Math.abs(q.d1 - q.d) > 1e-6 ? `Ø${fmt(q.d)} to ${fmt(q.d1)}` : `Ø${fmt(q.d)}`), h('span', {}, `Z ${fmt(q.z)}`)), S.steps.length > 1 ? h('button.p-stepx', { 'aria-label': `Delete step ${i + 1}`, onclick: () => dropStep(o, i) }, '✕') : ''));
      strip.append(h('button.p-step.add', { onclick: () => addStep(o) }, '+ STEP'));
      if (s) {
        const tap = Math.abs(s.d1 - s.d) > 1e-6, ins = o.op === 'bore', go = (k) => stepSize(o, stepsOf(o.points), stepsOf(o.points).steps[step], k), upd = (f) => { const Q = stepsOf(o.points); f(Q.steps[step]); o.points = pointsOf(Q); changed(); };
        put(right, field(tap ? (ins ? 'big end Ø' : 'small end Ø') : 'end Ø', n3(s.d), () => go('d')), tap ? field(ins ? 'small end Ø' : 'big end Ø', n3(s.d1), () => go('d1')) : null, field('end Z', n3(s.z), () => go('z')),
          field('edge', s.edge ? (s.edge.c ? `chamfer ${fmt(s.edge.c)}` : `radius ${fmt(s.edge.r)}`) : 'sharp', () => pickEdge(s, upd)), step < S.steps.length - 1 || S.last > s.d1 + 1e-6 ? field('corner radius', s.corner ? fmt(s.corner) : 'none', async () => { const v = await numpad({ title: 'Radius in the corner', unit: 'mm', value: fmt(s.corner || 0), chips: [0, 0.4, 0.8, 1, 2, 3] }); if (v !== null) upd((q) => { q.corner = v; }); }) : null,
          field('taper', tap ? `${fmt(angleOfStep(s), 2)}°` : 'none', () => pickAngle(s, upd, ins)));
      }
    } else for (const k of [...(def.main || []), ...(slide() && def.params.some((q) => q[0] === 'h') ? ['h'] : [])]) if (def.params.some((q) => q[0] === k)) put(right, paramField(o, k, p));
    if (result && result.stats && !def.tail && !e) { const cd = speeds(o); info.textContent = cd || ''; } if ((o.op === 'tap' || o.op === 'die') && !e && tl) info.textContent = p.els > 0 ? `${fmt(p.rpm)} rpm · ${fmt(p.fwd)} in${p.back > 0 ? `, ${fmt(p.back)} back` : ''} · ${fmt(p.z / (tl.pitch || 1.25), 1)} turns` : 'by hand, spindle off';
    if ((o.op === 'contour' || o.op === 'bore') && more) { const S = stepsOf(o.points || []), ins = o.op === 'bore'; put(right, S.steps.length > 1 ? h('button.p-more.danger', { onclick: () => { dropStep(o, step); } }, 'DELETE STEP') : null); }
    const rest = def.params.filter(([k]) => !(def.main || []).includes(k) && !(o.op === 'thread' && k === 'p') && k !== 'h' && !(['fwd', 'back', 'rpm'].includes(k) && def.params.some((q) => q[0] === 'els') && !(p.els > 0)) && !(k === 'w' && o.op === 'keyway' && !slide()));
    if (o.corr && (o.corr.dia || o.corr.len)) put(right, h('div.p-msg.info', {}, h('span', {}, `Corrected after measuring: ${sayCorr(o.op === 'bore' ? 'bore' : o.op, o.corr, o.op === 'bore')}`), h('button.sm', { onclick: () => { const was = o.corr; delete o.corr; changed(); undoToast('Correction removed', () => { o.corr = was; changed(); }); } }, 'REMOVE')));
    if (!rest.length && !(def.main || []).length) put(right, h('div.p-help', {}, def.help));
    if (rest.length) { put(right, h('button.p-more', { onclick: () => { more = !more; renderSide(); } }, more ? 'LESS' : 'MORE')); if (more) { for (const [k] of rest) put(right, paramField(o, k, p)); put(right, h('div.p-help', {}, def.help)); } }
  }
  function paramField(o, k, p) {
    const [, label, unit, dv] = OPS[o.op].params.find((q) => q[0] === k), raw = o.p ? o.p[k] : undefined, isAuto = dv === 'auto' && (raw === undefined || raw === 'auto' || raw === ''), v = p[k];
    if (k === 'd' && (o.op === 'thread' || o.op === 'undercut')) return field('thread', threadName(p), () => pickThread(o)); if (k === 'p') return null;
    if (unit === 'yes') return h('button.p-field.sw' + (v > 0 ? '.yes' : ''), { onclick: () => { set(o, k, v > 0 ? 0 : 1); changed(); } }, h('span', {}, label), h('b', {}, v > 0 ? 'Yes' : 'No'));
    const cnt = ['n', 'spring', 'passes', 'rpm'].includes(k) || unit === '°' || unit === 'turns'; if (k === 'h') return field('height from the centre', high(Number(v) || 0), () => param(o, k)); return field(`${label.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())}${unit && unit !== 'mm' ? `, ${unit}` : ''}`, `${isAuto && v !== 0 ? 'auto ' : ''}${v === 0 && ZERO.includes(k) ? 'none' : v === 'auto' || v === undefined ? '' : cnt || unit === 'mm/rev' ? fmt(v) : n3(v)}`, () => param(o, k), isAuto ? '.auto' : '');
  }
  function speeds(o) {
    const op = rd && rd.opOf(sel); if (!op) return null; if (OPS[o.op].live) { const q = result.pauses.filter((z) => z.op <= sel && z.info.what === 'live' && z.info.rpm).pop(), c = rd.path.slice(op.from, op.to).filter((z) => z.kind === 'cut'); return `${q ? `${q.info.rpm} rpm · ` : ''}${c.length ? `feed ${Math.round(Math.max(...c.map((z) => z.f)))} mm/min` : ''}`; } const S = rd.path.slice(op.from, op.to).filter((s) => s.kind !== 'rapid' && s.rpm > 0); if (!S.length) return null; const a = S[0], n = new Set(S.map((s) => s.pass)).size;
    return `${Math.round(a.rpm)} rpm · ${o.op === 'thread' ? `pitch ${fmt(a.f)}` : `feed ${a.f < 5 ? a.f.toFixed(a.f < 0.1 ? 3 : 2) : Math.round(a.f)}`} · ${n} ${n === 1 ? 'pass' : 'passes'}`;
  }
  function fix(o, f) { if (f.key) set(o, f.key, f.value); else { const c = prog().ops[f.op ?? sel]; const src = c.op === 'contour' ? c : prog().ops.find((x) => x.op === 'contour'), S = stepsOf(src.points), s = S.steps.find((q) => Math.abs(q.d - f.from) < 1e-6); if (s) { s.d = s.d1 = f.to; src.points = pointsOf(S); } } changed(); }
  function pickEdge(s, upd) {
    const use = (v) => { close(); upd((q) => { q.edge = v; }); }, close = sheet({ title: 'The edge at the tailstock side', width: 860, body: () => h('div.p-col', {}, h('div.p-tiles.c5', {}, h('button' + (!s.edge ? '.on' : ''), { onclick: () => use(null) }, h('b', {}, 'Sharp')), [0.3, 0.5, 1, 1.5].map((c) => h('button' + (s.edge && s.edge.c === c ? '.on' : ''), { onclick: () => use({ c }) }, h('b', {}, `${c} × 45°`), h('span', {}, 'chamfer')))), h('div.p-tiles.c5', {}, [0.5, 1, 2, 3, 5].map((r) => h('button' + (s.edge && s.edge.r === r ? '.on' : ''), { onclick: () => use({ r }) }, h('b', {}, `R ${r}`), h('span', {}, 'radius')))),
      h('div.row', {}, h('button.big', { onclick: async () => { const v = await numpad({ title: 'Chamfer 45°', unit: 'mm' }); if (v > 0) use({ c: v }); } }, 'TYPE CHAMFER'), h('button.big', { onclick: async () => { const v = await numpad({ title: 'Radius', unit: 'mm' }); if (v > 0) use({ r: v }); } }, 'TYPE RADIUS'))) });
  }
  function pickAngle(s, upd, ins) {
    const L = s.z - s.z0, g = ins ? -1 : 1, byAngle = (a) => s.d + g * 2 * L * Math.tan(a * Math.PI / 180), use = (d1) => { close(); if (d1 < 0 || d1 > prog().stock.d) { toast(`That gives Ø${fmt(d1)}: it does not fit into the bar`, 'warn'); return; } upd((q) => { q.d1 = Math.round(d1 * 1000) / 1000; }); };
    const close = sheet({ title: `Taper of this step, ${fmt(L)} long`, sub: `It begins with Ø${fmt(s.d)} at the tailstock side`, width: 860, body: () => h('div.p-col', {}, h('div.p-tiles.c5', {}, h('button' + (Math.abs(s.d1 - s.d) < 1e-6 ? '.on' : ''), { onclick: () => use(s.d) }, h('b', {}, 'None'), h('span', {}, 'cylinder')), [['Morse 2', s.d + g * L / 20.02], ['1 : 10', s.d + g * L / 10], ['5°', byAngle(5)], ['30°', byAngle(30)]].map(([l, d1]) => h('button', { onclick: () => use(d1) }, h('b', {}, l), h('span', {}, d1 > 0 ? `to Ø${fmt(d1, 2)}` : 'too steep')))),
      h('div.row', {}, h('button.big', { onclick: async () => { const v = await numpad({ title: 'Angle to the axis', unit: '°', value: fmt(angleOfStep(s), 3), check: (q) => (q >= 89 ? 'less than 89°' : null) }); if (v !== null) use(byAngle(v)); } }, 'TYPE THE ANGLE'), h('button.big', { onclick: async () => { const v = await numpad({ title: ins ? 'Small end Ø' : 'Big end Ø', unit: 'mm', value: fmt(s.d1) }); if (v > 0) use(v); } }, ins ? 'TYPE SMALL END Ø' : 'TYPE BIG END Ø'))) });
  }
  async function pickTool(o) {
    const now = app.tool(o.tool), kinds = OPS[o.op].toolKinds || [], tail = !!OPS[o.op].tail, L = app.tools.filter((t) => kinds.includes(t.kind) && (tail ? t.slot === 'tail' : t.slot !== 'tail') && (o.op !== 'thread' || !!t.inside === (((o._resolved || o.p || {}).inside || 0) > 0)));
    const close = sheet({ title: `Tool for ${OPS[o.op].name}`, width: 980, body: () => h('div.p-col', {}, h('div.p-tools.scroll', {}, L.map((t) => h('button' + (t.id === o.tool ? '.on' : ''), { onclick: () => { close(); o.tool = t.id; changed(); } }, toolCanvas(t, 92, 84, { live: OPS[o.op].live }), h('span', {}, h('b', {}, t.name), h('i', {}, [t.insert && t.insert !== '-' ? t.insert : '', t.material === 'hss' ? 'HSS' : t.material === 'carbide' ? 'carbide' : ''].filter(Boolean).join(' · ')))))), L.length ? null : h('div.empty', {}, 'No tool of this kind yet.'), h('div.row.end', {}, now && seatOf(now) ? h('button.big', { onclick: async () => { if (await pickInsert(app, now, () => app.saveTools(app.tools))) { close(); changed(); } } }, `INSERT: ${now.insert && now.insert !== '-' ? now.insert : 'choose'}`) : null, h('button.big', { onclick: () => { close(); app.go('tools'); } }, 'OPEN TOOLS'))) });
  }
  function menu() {
    const o = prog().ops[sel], go = (f) => () => { close(); f(); }, mv = (d) => { const a = prog().ops, j = sel + d; if (j < 0 || j >= a.length) return; [a[sel], a[j]] = [a[j], a[sel]]; sel = j; changed(); };
    const close = sheet({ title: OPS[o.op].name, width: 520, body: () => h('div.p-col', {}, h('button.big', { disabled: sel === 0, onclick: go(() => mv(-1)) }, '↑ EARLIER'), h('button.big', { disabled: sel === prog().ops.length - 1, onclick: go(() => mv(1)) }, '↓ LATER'), h('button.big', { onclick: go(() => { prog().ops.splice(sel + 1, 0, clean(o)); sel++; changed(); }) }, 'COPY'),
      h('button.big.danger', { style: { marginTop: '28px' }, onclick: go(() => { dropOp(sel); }) }, 'DELETE')) });
  }

  // ---------------------------------------------------------------- adding
  const contourOp = () => prog().ops.find((o) => o.op === 'contour'), maxD = () => { const c = contourOp(); return c ? Math.max(...c.points.map((q) => Number(q.d))) : prog().stock.d; }, firstD = () => { const c = contourOp(); return c && c.points.length ? Number(c.points[0].d) : prog().stock.d; };
  function palette() {
    const fitted = app.machine.liveTool && app.machine.liveTool.present, tile = (k) => h('button.p-new', { onclick: () => { close(); addOp(k); } }, opIcon(k), h('b', {}, OPS[k].name), h('span', {}, HINT[k] || ''));
    const close = sheet({ title: 'What next?', width: 1080, cls: 'p-pal', body: () => h('div.p-col.scroll', {}, GROUPS.map(([t, L]) => [h('div.label', {}, t), h('div.p-tiles.c5', {}, L.map(tile))]), h('div.label', {}, 'Live tool'),
      h('div.p-tiles.c5', {}, LIVE.map(([k, l, ops]) => h('button.p-new.live' + (fitted ? '' : '.off'), { onclick: () => { close(); if (ops.length === 1) addOp(ops[0]); else askSide(l, ops); } }, icon(ops[0]), h('b', {}, l), h('span', {}, ops.length > 2 ? 'front, side or at an angle' : ops.length > 1 ? 'from the front or the side' : ops[0] === 'sinkAngle' ? 'at an angle' : 'from the side'))), fitted ? null : h('button.p-new.note', { onclick: () => { close(); app.go('settings'); } }, h('b', {}, 'Live tool: not fitted'), h('span', {}, 'switch it on in Settings')))) });
  }
  function askSide(title, ops) {
    const close = sheet({ title: `${title}: where does the cutter work?`, width: ops.length > 2 ? 1120 : 860, body: () => h('div.p-sides' + (ops.length > 2 ? '.three' : ''), {}, [['axial', ops[0]], ['radial', ops[1]], ['angle', ops[2]]].filter((q) => q[1]).map(([pos, k]) => h('button', { onclick: () => { close(); addOp(k); } }, mountPicture(pos, app.tools.find((t) => (OPS[k].toolKinds || []).includes(t.kind) && t.slot !== 'tail') || { kind: 'mill', dia: 6 }, ops.length > 2 ? 330 : 380, 190), h('b', {}, MOUNT[pos].title), h('span', {}, pos === 'axial' ? 'cutter along Z, into the face' : pos === 'angle' ? 'oil holes, screws in a cone' : 'cutter along X, into the outside')))) });
  }
  function turnLive(o, k) { const was = clean(o), keep = o.tool; const t = app.tool(keep); defaults(o, k); if (!t || !OPS[k].toolKinds.includes(t.kind)) o.tool = toolFor(k); changed(); undoToast(`Now ${MOUNT[OPS[k].live].title.toLowerCase()}`, () => { Object.assign(o, was); changed(); }); }
  const toolFor = (k, inside) => { const kinds = OPS[k].toolKinds || [], tail = !!OPS[k].tail, last = prog().ops.map((q) => app.tool(q.tool)).filter((t) => t && kinds.includes(t.kind) && !tail && !!t.inside === !!inside).pop(); for (const q of kinds) { const t = last || app.tools.find((x) => x.kind === q && (tail ? x.slot === 'tail' : x.slot !== 'tail') && !!x.inside === !!inside && x.id !== (app.active || {}).none); if (t) return t.id; } return ''; };
  function defaults(o, k) {
    const d = prog().stock.d, L = prog().stock.len, p = {}, r = Math.round, near = (v) => METRIC.filter((q) => q.i < 22).reduce((a, b) => (Math.abs(b.dia - v) < Math.abs(a.dia - v) ? b : a));
    if (k === 'groove') Object.assign(p, { d: maxD(), dg: maxD() - 4, z: r(L / 3), w: 3 }); if (k === 'cutoff') { const c = contourOp(), z = c ? Number(c.points[c.points.length - 1].z) : L - 10; Object.assign(p, { d, z: Math.max(3, Math.min(z, L - 6)) }); }
    if (k === 'thread' || k === 'undercut') { const u = prog().ops.find((x) => x.op === (k === 'thread' ? 'undercut' : 'thread')), q = u ? { dia: u.p.d, pitch: u.p.p } : near(firstD()); Object.assign(p, { d: q.dia, p: q.pitch }); const c = contourOp(), s = c && stepsOf(c.points).steps.find((x) => Math.abs(x.d - q.dia) < 0.6); if (k === 'undercut') p.z = s ? s.z : r(L / 3); }
    if (k === 'chamfer') Object.assign(p, { d: firstD(), z: 0, c: 1 }); if (k === 'drill') p.z = Math.min(25, L - 5); if (k === 'die') { const c = contourOp(), s = c && stepsOf(c.points).steps[0]; p.z = s ? Math.max(3, Math.min(Math.round(s.z * 0.8), 30)) : 12; } if (k === 'ream' || k === 'tap') { const q = prog().ops.filter((x) => x.op === 'drill').pop(); p.z = q ? Math.max(3, Number((q.p || {}).z || 25) - 5) : 15; }
    if (k === 'drillFace') Object.assign(p, { pcd: r(firstD() * 0.6), n: 4, depth: 6 }); if (k === 'drillRadial') Object.assign(p, { d: maxD(), z: r(L / 3), n: 1, depth: 0 }); if (k === 'keyway') Object.assign(p, { d: firstD(), z0: 6, z1: r(L * 0.5), t: 3 });
    if (k === 'drillAngle') { const z = r(L / 4), c = contourOp(), s = c && stepsOf(c.points).steps.find((x) => x.z0 <= z && x.z >= z); Object.assign(p, { d: s ? r((s.d + (s.d1 - s.d) * (z - s.z0) / (s.z - s.z0)) * 1000) / 1000 : maxD(), z, ang: 45, depth: 8, n: 1 }); } if (k === 'sinkAngle') Object.assign(p, { d: firstD(), z: 0, ang: 45, depth: 1, n: 1 });
    if (k === 'flats') Object.assign(p, { d: firstD(), af: Math.floor(firstD() * 0.87), n: 6, z0: 0, z1: r(L / 5) }); if (k === 'slotFace') Object.assign(p, { d: firstD(), depth: 2 });
    o.op = k; o.p = p; delete o._resolved;
  }
  function addOp(k) {
    const o = {}; defaults(o, k); o.tool = k === 'tap' || k === 'die' ? tapFor(k) : toolFor(k);
    if (k === 'contour') { const c = contourOp(), d = prog().stock.d, L = prog().stock.len; o.points = c ? [{ d: Number(c.points[0].d) - 2, z: 0 }, { d: Number(c.points[0].d) - 2, z: 10 }, { d: Number(c.points[0].d), z: 10 }] : [{ d: d - 4, z: 0, c: 0.5 }, { d: d - 4, z: Math.round(L * 0.6) }, { d, z: Math.round(L * 0.6) }]; }
    if (k === 'bore') { const q = prog().ops.filter((x) => x.op === 'drill').pop(), t = q && app.tool(q.tool), d = t ? t.d + 4 : 20; o.points = [{ d, z: 0, c: 0.5 }, { d, z: 12 }]; if (!q && !prog().stock.bore) toast('A bore needs a hole first: add Centre drill and Drill before it', 'warn', 5000); }
    const a = prog().ops, end = a.findIndex((x) => x.op === 'cutoff'), at = k === 'face' ? 0 : k === 'cutoff' || end < 0 ? a.length : end; a.splice(at, 0, o); sel = at; step = 0; more = false;
    if (k === 'thread') { fitBar(o); } changed();
  }
  function addStep(o) {
    const S = stepsOf(o.points), l = S.steps[S.steps.length - 1], ins = o.op === 'bore', L = prog().stock.len, z = Math.min(L, l ? l.z + 10 : 20); if (l && z <= l.z + 0.5) { toast(`The bar is only ${fmt(L)} mm out of the chuck`, 'warn'); return; }
    const d = l ? (ins ? Math.max(1, l.d1 - 2) : Math.min(prog().stock.d, l.d1 + 4)) : 20; S.steps.push({ d, d1: d, z0: l ? l.z : 0, z, edge: null, corner: 0 }); if (!ins) S.last = Math.max(S.last, d, prog().stock.d); else S.last = d; o.points = pointsOf(S); step = S.steps.length - 1; changed();
  }

  function paint() { renderList(); renderSide(); draw(); }
  function changed() { part.changed(); }
  return { regen, paint, load() { sel = 0; step = 0; more = false; }, select(i) { sel = Math.max(0, Math.min(i, prog().ops.length - 1)); step = 0; }, get sel() { return sel; }, set view(v) { view = v; }, resize() { pv.resize(); draw(); }, get read() { return rd; }, finished: () => (snaps.length ? snaps[snaps.length - 1].after : null) };
}
