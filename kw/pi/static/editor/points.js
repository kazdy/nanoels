// The points, the helper lines and the bar, one set for the whole app: every editor shows and changes the same one. It keeps them, asks for numbers, knows what
// can be undone and what is chosen (P.sel). The geometry is in shape.js, what holds and what follows in solve.js.
import { h, numpad, sheet, toast, undoToast, textInput, clear, holdable } from '../ui.js';
import { num, short, dia } from '../views/lathe/model.js';
import { shapeOf, faults, leftOf, cleanMarks, complete, diaAt, SAME_Z } from './shape.js';
import { setD, setZ, tidy, adopt, addPoint } from './solve.js';
import { history } from './history.js';
import { MAX_DIA } from '../threads.js';
import { PartModel, taperOf } from '../part-model.js';

const KEY = 'kw-dro-points', PART = 'kw-part', SAVED = 'kw-shapes', LINES = 'kw-lines';
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sandboxed page: kept until reload */ } };
const r3 = (v) => Math.round(v * 1000) / 1000;
const val = (v, here) => (v === 'here' ? +here.toFixed(3) : typeof v === 'number' ? v : null);

// how far the bar stands out of the chuck; null when the chuck limit was not set, or not confirmed after switching on: then nothing is claimed
export const stickOut = (st, z0) => (st && st.lim && Number.isFinite(st.lim.chuck) && st.lim.ok !== false && st.lim.chuck > z0 + 0.5 ? { z0, z1: st.lim.chuck } : null);
export const taperText = (t) => `1 : ${short(t.n, 2)}, ${t.half.toFixed(3)}° half angle`;
export function pointList(app) {
  if (app.points) return app.points;
  const fns = new Set(), part = new PartModel(), P = app.points = { part, pts: load(KEY, []).map((p) => ({ ...p })), name: load('kw-shape-name', ''), lines: load(LINES, []), shown: [], sel: null, on(f) { fns.add(f); }, get bar() { return part.d; }, get face() { return part.face; } };
  // the part in the chuck lives here, for every screen: a reload finds it as it was. An older version kept only the bar
  const st = () => app.els.st, hereD = () => dia(st().x.pos), hereZ = () => st().z.pos, tell = () => { for (const f of fns) f(); };
  const text = () => { try { return localStorage.getItem(PART); } catch { return null; } }; if (!part.unpack(text())) { const d = load('kw-shape-bar', 0), f = load('kw-shape-face', null); if (d || f !== null) part.setBar({ ...(d ? { d } : {}), ...(f !== null ? { face: f } : {}) }); }
  let saved = part.applied, savedAt = 0; P.savePart = (now = false) => { if (saved === part.applied || !now && performance.now() - savedAt < 700) return; saved = part.applied; savedAt = performance.now(); try { localStorage.setItem(PART, part.pack()); } catch { /* sandboxed page: kept until reload */ } };
  if (typeof document !== 'undefined') addEventListener('pagehide', () => P.savePart(true));
  const moved = (p, d) => (p.z === null || p.z === undefined || p.z === '' || !Number.isFinite(Number(p.z)) ? p : { ...p, z: r3(Number(p.z) + d) });
  // a start of the bar that nobody gave: Z 0, or the first point when that lies further out. Not on a part that was cut
  const start = () => { part.reachTo(P.pts.filter(complete).map((p) => Number(p.z))); };
  // a mark LEAVE that does not sit on the lip of a dip any more goes away: a dip that comes later is asked about again
  const store = () => { start(); P.shape = shapeOf(P.pts, part.d, part.face); P.pts = cleanMarks(P.shape, P.pts); save(KEY, P.pts); save(LINES, P.lines); save('kw-shape-name', P.name); P.savePart(true); }; start(); P.shape = shapeOf(P.pts, part.d, part.face); P.pts = cleanMarks(P.shape, P.pts);
  // the metal goes back only when nothing was cut since: undoing a point or the bar never brings metal back that the lathe has taken off
  const hold = () => ({ snap: part.snap(), cuts: part.cuts }), back = ({ snap: s, cuts }) => { if (part.cuts === cuts) part.restore(s); else if (s.gen === part.gen && (s.d !== part.d || s.face !== part.face || s.shape !== part.shape || s.bore !== part.bore)) part.setBar({ d: s.d, seen: s.seen, face: s.face, shape: s.shape, bore: s.bore }); };
  P.hist = history(() => ({ pts: P.pts, lines: P.lines, name: P.name, metal: hold() }), (q) => { P.pts = q.pts; P.lines = q.lines; P.name = q.name; P.sel = null; back(q.metal); store(); tell(); }); const keep = P.hist.keep;
  // bar = its Ø (0 = not known), face = where it starts (null = not given), more = { shape, bore } of a bar that is not straight, or { lines }. What was cut stays cut.
  // A line that was held (45°) and has a new point beside it is not held any more: that is said
  P.change = (next, text = '', bar = part.d, face = part.face, { lines = P.lines, ...more } = {}) => { keep(); const T = tidy(adopt(next)); if (T.gone.length) text = `${T.gone.join(', ')} ${T.gone.length > 1 ? 'are' : 'is'} not held any more`; more = Object.keys(more).length ? more : null; P.pts = T.pts; P.lines = lines; if (bar !== part.d || face !== part.face || more) part.setBar({ ...(bar !== part.d ? { d: bar } : {}), ...(face !== part.face ? { face } : {}), ...more }); store(); tell(); if (text) undoToast(text, P.undo); };
  P.undo = P.hist.undo;
  // everything that is wrong with the shape, in order along the part (shape.js faults). One list for every screen; worked out again only when something changed
  let fk = null, fl = [];
  P.faults = () => { const L = st() && st().lim, chuck = L && L.ok !== false && Number.isFinite(L.chuck) ? L.chuck : null, front = part.metalFront(), key = [P.shape, front, chuck, part.d]; if (fk && key.every((q, i) => q === fk[i])) return fl; fk = key; return fl = faults(P.shape, { points: P.pts, front, chuck }); };
  // the dips that are left for a groove (shape.js leftOf), worked out again only when something changed
  let lk = null, ll = []; P.left = () => { const key = [P.shape, P.pts]; if (lk && key.every((q, i) => q === lk[i])) return ll; lk = key; return ll = leftOf(P.shape, P.pts); };
  // the fixes of a fault that change the points or the bar: each one is ONE step of UNDO (the metal comes back with it)
  P.leave = (i, on = true) => P.change(P.pts.map((p, n) => { if (n !== i) return p; const { leave, ...q } = p; return on ? { ...q, leave: true } : q; }));
  P.newBar = () => { keep(); part.fresh({ keepBar: true, keepFace: false }); const zs = P.pts.filter(complete).map((p) => Number(p.z)); part.setBar({ face: r3(Math.min(0, ...zs)) }); store(); tell(); };      // the new bar begins at Z 0, or at the first point when that lies further out: every point is in it
  // A change of the shape from solve.js: make(points) -> { pts } or { bad, text }. What is in the way is said and nothing changes; UNLOCK lets it go and does it.
  // live = a finger is pulling: the first step is remembered for UNDO, the others are the same change
  P.apply = (make, { live = null, text = '' } = {}) => {
    const r = make(P.pts); if (!r.pts) { if (r.text && !(live && live.said === r.text)) blocked(r, live ? null : make); if (live) live.said = r.text; return false; }
    if (live) { if (!live.on) { live.on = true; live.end = P.shape.end; keep(); } P.pts = r.pts; store(); tell(); return true; } const end = P.shape.end; P.change(r.pts, text); reach(end); return true;
  };
  const reach = (end) => { const L = st() && st().lim, e = P.shape.end; if (L && L.ok !== false && Number.isFinite(L.chuck) && e > L.chuck + 0.005 && e > end + 0.005) toast(`It ends at Z ${short(e)}: ${short(e - L.chuck, 2)} mm behind the chuck limit`, 'warn', 7000); };
  // the finger is gone: what is not held any more is said, the pull is one change
  P.settle = (live) => { if (!live.on) return; const T = tidy(P.pts); if (T.gone.length) { P.pts = T.pts; store(); undoToast(`${T.gone.join(', ')} ${T.gone.length > 1 ? 'are' : 'is'} not held any more`, P.undo); } else if (T.pts !== P.pts) { P.pts = T.pts; store(); } if (live.end !== undefined) reach(live.end); tell(); };
  const blocked = (r, make) => { const act = (b) => ({ label: `UNLOCK ${b.why}`, fn: () => (make ? P.apply((q) => { const n = make(b.free(q)); return n.pts ? n : { text: n.text, bad: (n.bad || []).map((x) => ({ ...x, free: (g) => x.free(b.free(g)) })) }; }) : P.change(b.free(P.pts))) }), [a, b] = r.bad || []; toast(r.text, 'warn', 9000, a ? { ...act(a), ...(b ? { also: act(b) } : {}) } : null); };
  P.set = (list, bar = 0) => P.change(list.map((p, i) => ({ name: `P${i + 1}`, ...p })), '', bar);
  // where the metal starts in Z. The only source for every drawing and hint.
  P.faceZ = () => part.faceZ();
  P.tell = () => { store(); tell(); };
  // a new zero never moves the bar against the tool: the part and every point go with it. d = new Z - old Z of the tool. Returns what puts it back.
  P.shiftZero = (d) => {
    if (!Number.isFinite(d) || Math.abs(d) < 1e-9) return () => {}; const given = part.face !== null, go = (e) => { P.hist.each((q) => ({ ...q, pts: q.pts.map((p) => moved(p, e)), lines: q.lines.map((p) => moved(p, e)), metal: { ...q.metal, snap: PartModel.moved(q.metal.snap, e) } })); part.shift(e); P.pts = P.pts.map((p) => moved(p, e)); P.lines = P.lines.map((p) => moved(p, e)); };
    if (!given) part.face = part.start; go(d); store(); tell(); return () => { go(-d); if (!given) part.face = null; store(); tell(); };
  };
  // the bar starts at this Z (the tool touched its face); returns what puts it back
  P.setFace = (z) => { const was = hold(); part.setBar({ face: r3(z) }); store(); tell(); return () => { back(was); store(); tell(); }; };
  // NEW PART and START OVER, the only things that clear the metal: a new bar of the same Ø. face = where it starts is not known any more
  P.fresh = (face = true) => { app.toolIn && app.toolIn.forget(); const was = hold(); part.fresh({ keepBar: true, keepFace: !face }); store(); tell(); return () => { back(was); store(); tell(); }; };
  const name = () => { let n = 1; while (P.pts.some((p) => p.name === `P${n}`)) n++; return `P${n}`; };
  // a new name goes along to every line and distance that is held to it. Returns '' or why not
  P.rename = (i, to) => {
    const was = P.pts[i] && (P.pts[i].name || `P${i + 1}`), n = String(to || '').trim().slice(0, 10); if (!n || !was || n === was) return ''; if (P.pts.some((p, k) => k !== i && (p.name || `P${k + 1}`).toLowerCase() === n.toLowerCase())) return `${n} is there already`;
    if (P.stairAt && P.stairAt[was]) P.stairAt = { ...P.stairAt, [n]: P.stairAt[was] }; const as = (q) => (q === was ? n : q);
    P.change(P.pts.map((p, k) => ({ ...p, ...(k === i ? { name: n } : {}), ...(p.k ? { k: { ...p.k, to: as(p.k.to) } } : {}), ...(p.t ? { t: p.t.map((t) => ({ ...t, to: as(t.to) })) } : {}) }))); return '';
  };
  P.canUndo = P.hist.canUndo;
  P.addHere = () => { if (st()) P.change(addPoint(P.pts, { name: name(), d: +hereD().toFixed(3), z: +hereZ().toFixed(3) })); };
  P.askD = (v = '', extra = {}) => numpad({ title: 'Ø of the point', unit: 'mm', value: v ?? '', check: (q) => (q > MAX_DIA ? `The lathe swings ${MAX_DIA} mm at most` : q <= 0 ? 'More than 0, please' : null), here: { label: 'SET HERE', pos: () => `Ø${num(hereD())}` }, ...extra }).then((q) => val(q, hereD()));
  P.askZ = (v = '', extra = {}) => numpad({ title: 'Z of the point', unit: 'mm', allowNeg: true, value: v ?? '', hint: 'from the face, + towards the chuck', check: (q) => (Math.abs(q) > 600 ? 'Z is outside the lathe' : null), here: { label: 'SET HERE', pos: () => `Z ${num(hereZ())}` }, ...extra }).then((q) => val(q, hereZ()));
  P.addTyped = async () => { const d = await P.askD('', { hint: 'Cancel = a point without a Ø' }), z = await P.askZ('', { hint: 'from the face. Cancel = a point without Z' }); if (d === null && z === null) return; P.change(addPoint(P.pts, { name: name(), d, z, ...(d === null ? {} : { ld: true }), ...(z === null ? {} : { lz: true }) })); };
  P.put = (i, o) => P.change(P.pts.map((p, n) => (n === i ? { ...p, ...o } : p)));
  // a typed number is locked. Two points of one cylinder (or of one shoulder) that a tag names together change together
  P.askInto = async (i, k, ids = [i]) => { const v = await (k === 'd' ? P.askD(P.pts[i][k]) : P.askZ(P.pts[i][k])); if (v !== null) P.apply((q) => (k === 'd' ? setD : setZ)(q, ids, v)); };
  // a point between two others: its Z, then its Ø with the one of the line there on offer
  P.addBetween = async (a, b) => {
    const [z0, z1] = [Number(P.pts[a].z), Number(P.pts[b].z)].sort((x, y) => x - y), in2 = (z) => z > z0 + SAME_Z && z < z1 - SAME_Z, bad = `Between Z ${num(z0)} and ${num(z1)}, please`, mid = r3((z0 + z1) / 2);
    const z = await P.askZ('', { title: `Z of the point between ${P.pts[a].name} and ${P.pts[b].name}`, hint: `more than ${num(z0)}, less than ${num(z1)}`, chips: [{ label: `middle ${num(mid)}`, value: mid }], check: (q) => (in2(q) ? null : bad), ...(st() && in2(hereZ()) ? {} : { here: null }) }); if (z === null) return; if (!in2(z)) { toast(bad, 'warn', 5000); return; }
    const on = diaAt(P.shape, z), d = await P.askD('', { title: `Ø of the new point at Z ${num(z)}`, chips: on === null ? [] : [{ label: `on the line Ø${num(on)}`, value: on }] }); if (d === null) return; P.choose(null); P.change(addPoint(P.pts, { name: name(), d, z, ld: true, lz: true }));
  };
  // the others stay chosen, nothing new is chosen
  P.remove = (i) => { const p = P.pts[i], q = P.sel; if (!p) return; const E = (q && (q.edge ? [q.edge] : !q.joined && q.edges) || []).filter((e) => e.pt !== i).map((e) => (e.pt > i ? { ...e, pt: e.pt - 1 } : e)); P.sel = !E.length || E.some((e) => e.pt === undefined) ? null : E.length > 1 ? { edges: E } : { edge: E[0] }; P.change(P.pts.filter((q2, n) => n !== i), `${p.name} is deleted`); };
  // ---------------------------------------------------------------- helper lines: { id, z } or { id, d }
  P.setLine = (id, o, live = null) => { if (live ? !live.on : true) keep(); if (live) live.on = true; P.lines = id === null ? [...P.lines, { id: 1 + Math.max(0, ...P.lines.map((l) => l.id)), ...o }] : P.lines.map((l) => (l.id === id ? { ...l, ...o } : l)); store(); tell(); };
  P.dropLine = (id) => { keep(); P.lines = P.lines.filter((l) => l.id !== id); P.sel = null; store(); tell(); undoToast('The helper line is gone', P.undo); };
  P.askLine = async (l) => { const z = l.z !== undefined, v = z ? await P.askZ(l.z ?? '', { title: 'Where is the line?', here: { label: 'SET HERE', pos: () => `Z ${num(hereZ())}` } }) : await P.askD(l.d ?? '', { title: 'Which Ø has the line?', here: { label: 'SET HERE', pos: () => `Ø${num(hereD())}` } }); if (v !== null) P.setLine(l.id ?? null, z ? { z: r3(v) } : { d: r3(v) }); };

  // The bar: where it starts in Z and how thick it is. One sheet for both, it stays open so both can be set; the values follow the tool.
  P.barSheet = () => {
    const big = (cls, label, val, fn) => h('button.big' + cls, { onclick: fn, style: { flex: '1 1 0', minHeight: '86px', flexDirection: 'column', gap: '2px' } }, h('span', {}, label), val);
    const zHere = h('b'), dHere = h('b'), zNow = h('span.dim'), dNow = h('span.dim'), box = h('div.col', { 'data-k': 'barsheet' });
    const askZ = async () => { const v = await numpad({ title: 'Where does the bar start?', unit: 'mm', allowNeg: true, value: P.face ?? '', hint: 'Z of its front end, + towards the chuck', check: (q) => (Math.abs(q) > 600 ? 'Z is outside the lathe' : null) }); if (typeof v === 'number') P.change(P.pts, '', P.bar, v); };
    const askBarD = async () => { const v = await numpad({ title: 'How thick is the bar?', unit: 'mm', value: P.bar || '', hint: 'the Ø before you start', check: (q) => (q > MAX_DIA ? `The lathe swings ${MAX_DIA} mm at most` : q <= 0 ? 'More than 0, please' : null) }); if (v > 0) { part.seen = false; P.change(P.pts, '', v); } };
    const row = (title, ...bs) => h('div.col', { style: { gap: '8px' } }, h('div.label', {}, title), h('div.row', { style: { gap: '10px', alignItems: 'stretch' } }, ...bs));
    const sm = (txt, fn, label) => h('button.big.ghost', { 'aria-label': label || txt, style: { minWidth: '110px' }, onclick: fn }, txt);
    const paint = () => {
      const s2 = app.els.st; if (s2) { zHere.textContent = `Z ${num(hereZ())}`; dHere.textContent = `Ø${num(hereD())}`; }
      zNow.textContent = P.face === null ? `not given: Z ${short(P.faceZ())}` : `now Z ${short(P.face)}`; dNow.textContent = P.bar ? `now Ø${short(P.bar)}` : 'not given';
    };
    box.append(row('Where does it start?', big('.primary', 'BAR STARTS HERE', zHere, () => { if (app.els.st) P.change(P.pts, '', P.bar, +hereZ().toFixed(3)); }), sm('TYPE', askZ), sm('✕', () => P.change(P.pts, '', P.bar, null), 'Clear the start of the bar')), h('div.dim.small', { 'data-k': 'zsay' }, zNow),
      row('How thick is it? You can leave this out', big('', 'BAR Ø IS HERE', dHere, () => { const d = app.els.st ? +hereD().toFixed(3) : 0; if (d > 0 && d <= MAX_DIA) { part.seen = false; P.change(P.pts, '', d); } }), sm('TYPE', askBarD), sm('✕', () => P.change(P.pts, '', 0), 'Clear the bar Ø')), h('div.dim.small', { 'data-k': 'dsay' }, dNow));
    // a bar that is not straight: the tool touches its taper in two places, the ELS works out the line. The pairs of a step are points: Points tab
    const T = [null, null], inside = { v: !!(app.els.st && app.els.st.mode === 3 && app.els.st.aux === false) }, live = h('b'), live2 = h('b'), say = h('span.dim'), side = h('button.big.ghost', { style: { minWidth: '110px' }, onclick: () => { inside.v = !inside.v; tapers(); } }), touch = (i, b) => big(i ? '' : '', `TOUCH ${i + 1}`, b, () => { if (!app.els.st) return; T[i] = { z: r3(hereZ()), d: r3(hereD()) }; tapers(); if (T[0] && T[1]) P.taperFrom(T[0], T[1], inside.v); });
    const tapers = () => { const t = part.taper(inside.v); side.textContent = inside.v ? 'HOLE' : 'OUTSIDE'; say.textContent = T[0] && T[1] ? (taperOf(T[0], T[1]) ? taperText(taperOf(T[0], T[1])) : 'Both places are the same Ø: that is not a taper') : T[0] || T[1] ? 'Now touch the taper in another place, as far away as you can' : t ? `now ${taperText(t)}` : 'touch it with the tool in two places'; };
    box.append(row('Is there a taper on it already?', touch(0, live), touch(1, live2), side, sm('✕', () => { T[0] = T[1] = null; P.change(P.pts, '', part.d, part.face, { shape: null }); tapers(); }, 'Clear the taper')), h('div.dim.small', { 'data-k': 'tsay' }, say)); tapers();
    const both = () => { const s2 = app.els.st; [live, live2].forEach((b, i) => { b.textContent = T[i] ? `Ø${num(T[i].d)}  Z ${num(T[i].z)}` : s2 ? `Ø${num(hereD())}  Z ${num(hereZ())}` : ''; b.style.opacity = T[i] ? 1 : 0.6; }); };
    // this sheet draws the bar, it sets no zero: without one it says so and leads there
    const zsay = h('span'), zrow = h('button.hintbtn', { 'data-k': 'nozero', onclick: () => { close(); app.lathe.openZeros(zrow.k, app.current === 'lathe' ? null : app.current); } }, h('b', {}, 'SET ZERO'), zsay); box.prepend(zrow);
    const zeros = () => { const q = app.els.st && app.els.st.zero, k = !q || q.x && q.z ? null : q.x ? 'z' : 'x'; zrow.k = k; zrow.style.display = k ? '' : 'none'; if (k) zsay.textContent = `${k === 'x' ? 'X' : 'Z'} has no zero yet. The buttons below only draw the bar`; };
    const f = () => { if (!box.isConnected) { fns.delete(f); clearInterval(tick); return; } paint(); both(); zeros(); }; fns.add(f); const tick = setInterval(f, 120); paint(); both(); zeros();
    const close = sheet({ title: 'The bar', sub: 'Press the buttons at the place, or type the numbers', width: 900, body: () => box });
  };
  // two places of a taper that is on the bar already -> the bar has that shape. true = it is one
  P.taperFrom = (a, b, inside = false) => { const t = taperOf(a, b); if (!t) { toast('Both places have the same Ø: that is not a taper', 'warn', 5000); return false; } P.change(P.pts, '', part.d, part.face, { shape: { inside, pts: [[t.z0, t.d0], [t.z1, t.d1]] }, ...(part.d || inside ? {} : { d: Math.max(t.d0, t.d1), seen: true }) }); toast(`The taper is ${taperText(t)}`, 'ok', 5000); return true; };
  P.clear = () => { P.name = ''; P.sel = null; P.change([], P.lines.length ? 'All points and lines are cleared' : 'All points are cleared', part.d, part.face, { lines: [] }); };
  P.even = () => { const e = P.shape.even; if (e) P.apply((q) => setD(q, e.points, e.to, false), { text: `${e.points.map((i) => P.pts[i].name).join(', ')} are Ø${short(e.to)} now` }); };
  // shapes with a name: points and bar together
  P.shapes = () => {
    const box = h('div.col'); let close; const all = () => load(SAVED, {});
    const paint = () => { const A = all(), names = Object.keys(A).sort((a, b) => A[b].at - A[a].at); clear(box).append(h('div.pick-list', { style: { maxHeight: '360px' } }, names.length ? names.map((n) => h('div.row', {}, h('button.pick-item.grow' + (n === P.name ? '.on' : ''), { 'data-n': n, onclick: () => { close(); keep(); P.name = n; P.sel = null; P.pts = A[n].pts; if (A[n].bar || A[n].face != null) part.setBar({ ...(A[n].bar ? { d: A[n].bar } : {}), ...(A[n].face != null ? { face: A[n].face } : {}) }); store(); tell(); undoToast(`${n} is here`, P.undo); } }, h('div', {}, n), h('div.dim.small', {}, `${A[n].pts.length} points${A[n].bar ? `, bar Ø${short(A[n].bar)}` : ''}${A[n].face != null ? `, from Z ${num(A[n].face)}` : ''}`)), h('button.big.ghost.danger', { 'aria-label': `Delete ${n}`, onclick: () => { const q = all(), old = q[n]; delete q[n]; save(SAVED, q); paint(); undoToast(`${n} is deleted`, () => { const r = all(); r[n] = old; save(SAVED, r); if (box.isConnected) paint(); }); } }, '✕'))) : h('div.lempty', {}, h('b', {}, 'No saved shapes yet.'), h('span', {}, 'A shape keeps its points and the bar.'))),
      h('div.row.end', {}, h('button.big.primary', { disabled: P.pts.length ? null : true, onclick: async () => { const n = await textInput({ title: 'Name of the shape', value: P.name || '', placeholder: 'bearing seat' }); if (!n) return; const q = all(); q[n] = { pts: P.pts, bar: P.bar, face: P.face, at: Date.now() }; save(SAVED, q); P.name = n; store(); tell(); if (box.isConnected) paint(); toast(`${n} is saved`, 'ok'); } }, 'SAVE THIS SHAPE'))); };
    holdable(box, '.pick-item', (el) => { const n = el.dataset.n, act = (f) => () => { shut(); f(); }, shut = sheet({ title: n, width: 480, body: () => h('div.col', {},
      h('button.big', { onclick: act(async () => { const to = ((await textInput({ title: 'Name of the shape', value: n })) || '').trim(), q = all(); if (!to || to === n) return; if (q[to]) { toast(`${to} is there already`, 'warn'); return; } q[to] = q[n]; delete q[n]; save(SAVED, q); if (P.name === n) { P.name = to; store(); tell(); } paint(); }) }, 'RENAME'),
      h('button.big.danger', { onclick: act(() => { const q = all(), old = q[n]; delete q[n]; save(SAVED, q); paint(); undoToast(`${n} is deleted`, () => { const w = all(); w[n] = old; save(SAVED, w); if (box.isConnected) paint(); }); }) }, 'DELETE')) }); });
    close = sheet({ title: 'My shapes', width: 760, body: (done) => { close = done; paint(); return box; } });
  };

  // ---------------------------------------------------------------- what is chosen, on every screen the same: null, { sec: index in sectionsOf }, { edge } or { edges: [a, b], dia,
  // open: the section between two points is opened, joined: two sections, not two taps on edges }
  P.choose = (sel) => { P.sel = sel; tell(); }; P.light = (i) => P.choose(i === undefined || i === null || i < 0 ? null : { sec: i });
  // The rows of the list. Without an order of the owner: as on the drawing, the chuck side on top. A pulled row gives every point its place o (a point added later stands
  // at the end): then that is the order, and route() the way the readouts go (lathe.js goOn, AUTO of the DRO). The shape never asks for o, it always runs along Z
  P.route = () => (P.pts.some((p) => p.o !== undefined && complete(p)) ? P.shape.order.slice().sort((a, b) => (P.pts[a].o ?? 1e6) - (P.pts[b].o ?? 1e6) || a - b) : null);
  P.order = () => [...(P.route() || [...P.shape.order].reverse()), ...P.pts.map((p, i) => i).filter((i) => !P.shape.order.includes(i))];
  P.asDrawn = () => P.change(P.pts.map(({ o, ...p }) => p), 'The order of the drawing again');
  P.reorder = (i, to) => {
    const R = P.order().filter((n) => P.shape.order.includes(n)), k = R.indexOf(i); if (k < 0 || k === to) return; R.splice(to, 0, ...R.splice(k, 1)); const drawn = [...P.shape.order].reverse().every((n, m) => n === R[m]); if (drawn) { P.asDrawn(); return; }
    P.change(P.pts.map((p, n) => (R.includes(n) ? { ...p, o: R.indexOf(n) } : p)), 'Your own order: at a point the readouts go on to the row below');
  };
  // the point that was tapped last (of two the second one): the target of the readouts, and what the action area is about; -1 = none
  P.picked = () => { const q = P.sel, e = q && (q.edge || q.edges && q.edges[1]), i = e && e.pt !== undefined ? e.pt : -1; return P.pts[i] ? i : -1; };
  Object.defineProperty(P, 'section', { get: () => (P.sel && P.sel.sec !== undefined ? P.sel.sec : -1) });
  return P;
}
