// POINTS: a list like in TouchDRO that is a drawing at the same time. Tap a row and the readouts count down to it; the points with
// Ø and Z are connected to the line of the part. "Cut this shape" makes a normal part out of it.
import { h, numpad, sheet, toast, undoToast } from '../../ui.js';
import { MODE, num, short, dia } from './model.js';
import { shapeOf, makeEven, programOf, problem, complete } from './shape.js';
import { main } from './cycle.js';
import { MAX_DIA } from '../../threads.js';
import { generate } from '../../gen.js';

const KEY = 'kw-dro-points', BAR = 'kw-shape-bar';
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const pic = (kind) => h('div', { html: `<svg viewBox="0 0 60 40" width="96" height="64"><path d="M4 4h52M56 4V${kind === 'taper' ? 14 : 14}${{ step: 'H22V34H4', here: 'H40V34H4', taper: 'H40L20 34H4' }[kind]}V4" fill="rgba(127,178,229,.35)" stroke="currentColor" stroke-width="2"/><circle cx="40" cy="14" r="4" fill="#52AEFF"/><circle cx="20" cy="34" r="4" fill="#52AEFF"/></svg>` });

export function pointsPanel(L) {
  const { app } = L; let pts = load(KEY, []).map((p) => ({ ...p })), bar = load(BAR, 0), past = [], S = shapeOf(pts, bar), shown = null; L.point = -1;
  const store = () => { try { localStorage.setItem(KEY, JSON.stringify(pts)); localStorage.setItem(BAR, JSON.stringify(bar)); } catch { /* sandboxed page: kept until reload */ } S = shapeOf(pts, bar); };
  const change = (next, text = '', nbar = bar) => { past.push([pts, bar]); if (past.length > 40) past.shift(); pts = next; bar = nbar; store(); L.repaint(); L.draw(); if (text) undoToast(text, undo); };
  function undo() { const q = past.pop(); if (!q) return; [pts, bar] = q; L.point = -1; store(); L.repaint(); L.draw(); }
  const name = () => { let n = 1; while (pts.some((p) => p.name === `P${n}`)) n++; return `P${n}`; };
  const addHere = () => { const st = L.st; if (!st) return; change([...pts, { name: name(), d: +dia(st.x.pos).toFixed(3), z: +st.z.pos.toFixed(3) }]); };
  const askD = (v = '', extra = {}) => numpad({ title: 'Ø of the point', unit: 'mm', value: v === null ? '' : v, check: (q) => (q > MAX_DIA ? `The lathe swings ${MAX_DIA} mm at most` : q <= 0 ? 'More than 0, please' : null), here: { label: 'Ø HERE', pos: () => `Ø${num(dia(L.st.x.pos))}` }, ...extra });
  const askZ = (v = '', extra = {}) => numpad({ title: 'Z of the point', unit: 'mm', allowNeg: true, value: v === null ? '' : v, hint: 'from the face, + towards the chuck', check: (q) => (Math.abs(q) > 600 ? 'Z is outside the lathe' : null), here: { label: 'Z HERE', pos: () => `Z ${num(L.st.z.pos)}` }, ...extra });
  const val = (v, here) => (v === 'here' ? +here.toFixed(3) : typeof v === 'number' ? v : null);
  async function addTyped() {
    const d = val(await askD('', { hint: 'Cancel = a point without a Ø' }), dia(L.st.x.pos)), z = val(await askZ('', { hint: 'from the face. Cancel = a point without Z' }), L.st.z.pos); if (d === null && z === null) return; change([...pts, { name: name(), d, z }]);
  }
  const put = (i, o) => change(pts.map((p, n) => (n === i ? { ...p, ...o } : p)));
  function go(i) { const p = pts[i]; if (L.point === i) { L.point = -1; L.cancelGo(); return; } if (!p || L.st.on) return; L.point = i; L.goTo({ ...(p.d !== null ? { x: Number(p.d) } : {}), ...(p.z !== null ? { z: Number(p.z) } : {}) }); L.repaint(); }

  function edit(i) {
    const p = pts[i], tile = (label, value, fn, cls = '') => h('button.lt' + cls, { onclick: fn }, h('span', {}, label), h('b', {}, value)), seg = S.segs.find((q) => q.from === i && q.kind !== 'flat' && q.kind !== 'shoulder');
    sheet({ title: `Point ${p.name}`, width: 860, body: (done) => h('div.col', {}, h('div.g3', {}, tile('Ø', p.d === null ? 'add' : num(Number(p.d)), async () => { const v = val(await askD(p.d), dia(L.st.x.pos)); if (v !== null) { done(); put(i, { d: v }); } }), tile('Z', p.z === null ? 'add' : num(Number(p.z)), async () => { const v = val(await askZ(p.z), L.st.z.pos); if (v !== null) { done(); put(i, { z: v }); } }),
      tile('chamfer on this edge', p.c ? `${short(p.c)} × 45°` : 'none', async () => { const v = await numpad({ title: 'Chamfer', unit: 'mm', chips: [{ label: 'none', value: 0 }, 0.3, 0.5, 1, 2] }); if (typeof v === 'number') { done(); put(i, { c: v }); } }, p.c ? '' : '.word')),
      seg ? h('div', {}, h('div.label', {}, 'How does the line go on to the next point?'), h('div.g3.joins', {}, [['step', 'step at the next Z'], ['here', 'step at this Z'], ['taper', 'straight, a taper']].map(([k, l]) => h('button' + ((p.join || 'step') === k ? '.on' : ''), { onclick: () => { done(); put(i, { join: k }); } }, pic(k), l)))) : null,
      h('div.row.end', {}, h('button.big.danger', { onclick: () => { done(); if (L.point >= 0) L.cancelGo(); change(pts.filter((q, n) => n !== i), `${p.name} is deleted`); } }, 'DELETE THIS POINT'))) });
  }
  const evenBtn = () => h('button.hintbtn', { onclick: () => change(makeEven(pts, S.even), `${S.even.points.map((i) => pts[i].name).join(', ')} are Ø${short(S.even.to)} now`) }, h('b', {}, `Make them Ø${short(S.even.to)}`), h('span', {}, S.even.points.map((i) => pts[i].name).join(', ')));

  async function cut() {
    if (!bar) { const v = await numpad({ title: 'How thick is the bar?', unit: 'mm', hint: 'the Ø before you start', chips: S.max ? [{ label: `Ø${short(S.max)}, the largest point`, value: S.max }] : [], check: (q) => (q < S.max ? `The shape is Ø${short(S.max)}` : q > MAX_DIA ? `The lathe swings ${MAX_DIA} mm at most` : null) }); if (!(v > 0)) return; change(pts, '', v); }
    const e = problem(S), t = app.tool(app.active.tool), make = () => programOf(pts, bar, { tool: t && t.kind === 'turn' ? t.id : (app.tools.find((q) => q.kind === 'turn') || { id: 'T1' }).id, material: app.workMaterial || 'c45' });
    if (e) { sheet({ title: 'This shape cannot be cut like this', width: 760, body: (done) => h('div.col', {}, h('p.big', {}, e.text), h('div.row.end', {}, e.fix === 'even' ? h('button.big.primary', { onclick: () => { done(); change(makeEven(pts, S.even), `They are Ø${short(S.even.to)} now`); } }, `MAKE THEM Ø${short(S.even.to)}`) : null, e.fix === 'part' ? h('button.big', { onclick: () => { done(); app.setProgram(make()); } }, 'OPEN IN PART') : null)) }); return; }
    const pick = (b, s, fn, cls = '') => h('button.choice' + cls, { onclick: fn }, h('b', {}, b), h('span', {}, s)); let r; try { r = generate(make(), app.ctx()); } catch (x) { L.err(x); return; }
    sheet({ title: 'Cut this shape', sub: `bar Ø${short(bar)}, ${short(S.end)} mm long${r.stats ? `, about ${Math.max(1, Math.round(r.stats.timeMin))} min` : ''}`, width: 900, body: (done) => h('div.g3', {}, pick('ELS cuts it', 'all passes by itself, START on the panel', async () => { done(); if (r.errors.length) { toast(r.errors[0], 'err', 5000); return; } const p = make(); if (await app.sendToEls(p.name, r.gcode, { ask: false, program: p })) { L.tab = 'program'; L.repaint(); } }, '.primary'),
      pick('By hand', 'step by step, the readouts count down', () => { done(); app.lathe.panels.steps.load(make(), { style: 'hand' }); }), pick('Open in Part', 'add threads, grooves, a hole', () => { done(); app.setProgram(make()); })) });
  }

  return {
    get points() { return pts; }, get shape() { return S; }, set(list, b = 0) { change(list.map((p, i) => ({ name: `P${i + 1}`, ...p })), '', b); },
    key: (st) => JSON.stringify([pts, bar, L.point, past.length > 0, st.on, S.even]),
    paint(side) {
      const list = h('div.lpts.scroll'), sel = L.point;
      if (!pts.length) list.append(h('div.lempty', {}, h('b', {}, 'Drive somewhere and add the point.'), h('span', {}, 'Points with Ø and Z are joined to the line of your part. Tap a point to go back to it.')));
      pts.forEach((p, i) => list.append(h('div.lpt' + (i === sel ? '.on' : '') + (complete(p) ? '' : '.loose'), { 'data-i': i }, h('button.pgo', { onclick: () => go(i) }, h('i', {}, p.name), p.d === null ? null : h('b', {}, `Ø${num(Number(p.d))}`), p.z === null ? null : h('b', {}, `Z ${num(Number(p.z))}`)),
        p.d === null ? h('button.add', { onclick: async () => { const v = val(await askD(), dia(L.st.x.pos)); if (v !== null) put(i, { d: v }); } }, 'add Ø') : p.z === null ? h('button.add', { onclick: async () => { const v = val(await askZ(), L.st.z.pos); if (v !== null) put(i, { z: v }); } }, 'add Z') : null,
        h('button.edit', { 'aria-label': `Change ${p.name}`, onclick: () => edit(i) }, '…'))));
      const head = h('div.lhead', {}, h('button', { onclick: async () => { const v = await numpad({ title: 'Bar Ø', unit: 'mm', value: bar || '', hint: 'the Ø before you start', clearLabel: bar ? 'Clear' : '', check: (q) => (q > MAX_DIA ? `The lathe swings ${MAX_DIA} mm at most` : null) }); if (v === 'clear') change(pts, '', 0); else if (v > 0) change(pts, '', v); } }, h('span', {}, 'bar Ø'), h('b', {}, bar ? short(bar) : '—')), h('div.sp'), h('button', { disabled: past.length ? null : true, onclick: undo }, 'UNDO'), h('button', { disabled: pts.length ? null : true, onclick: () => { if (L.point >= 0) L.cancelGo(); change([], 'All points are cleared'); } }, 'CLEAR ALL'));
      side.append(head, list, S.even ? evenBtn() : h('div', { style: { display: 'none' } }), h('button.cutit', { disabled: S.nodes.length && S.end > 0 ? null : true, onclick: () => cut().catch(L.err) }, 'CUT THIS SHAPE'));
      const b = main('ADD POINT HERE', '', addHere, '.two'); L.live((s) => { b.lastChild.textContent = `Ø${num(dia(s.x.pos))}  Z ${num(s.z.pos)}`; }); side.append(h('div.lact', {}, h('button.ltype', { onclick: addTyped }, 'TYPE', h('span', {}, 'a point')), b));
      if (sel >= 0) requestAnimationFrame(() => { const e = list.querySelector('.on'); if (e) list.scrollTop = Math.max(0, e.offsetTop - list.offsetTop - 60); });
      if (pts.length && sel < 0) requestAnimationFrame(() => { list.scrollTop = list.scrollHeight; });
    },
    scene(st) {
      const prog = st.mode === MODE.PROGRAM ? L.panels.program.scene(st, true) : null; if (prog && !pts.length) return prog;
      const s = L.plainScene(st, { bar: Math.max(bar, S.max) }), many = S.nodes.length > 0; shown = [];
      pts.forEach((p, i) => { if (complete(p)) shown.push(i); }); s.marks = shown.map((i) => ({ z: Math.max(0, Number(pts[i].z)), r: Number(pts[i].d) / 2, label: pts[i].name, on: i === L.point }));
      s.rays = S.loose.map((i) => (pts[i].z === null ? { r: Number(pts[i].d) / 2, label: `${pts[i].name} Ø${short(Number(pts[i].d))}` } : { z: Number(pts[i].z), label: `${pts[i].name} Z ${short(Number(pts[i].z))}` })); if (!s.rays.length) s.rays = null;
      if (many) {
        s.bar = { d: 2 * Math.max(bar / 2, S.max / 2) }; s.final = S.outline; s.room = { z0: -2, z1: Math.max(S.end + Math.max(6, S.end * 0.2), Math.min(s.room.z1, S.end * 1.6)), r: s.bar.d / 2 };
        const used = [], D = [];                                           // one Ø per step, one Z per corner
        for (const q of S.segs) { const [a, b] = [q.pts[0], q.pts[1]]; if (Math.abs(b[0] - a[0]) > 0.4 && Math.abs(b[1] - a[1]) <= 0.2 && !used.some((u) => Math.abs(u - a[1]) < 0.2)) { used.push(a[1]); const i = q.from ?? q.to; D.push({ id: `d${i}`, type: 'dia', z: (a[0] + b[0]) / 2, r: a[1] / 2, label: pts[i].name, value: num(Number(pts[i].d)), state: 'set' }); } }
        const zs = S.order.filter((i, n) => n === 0 || Math.abs(pts[i].z - pts[S.order[n - 1]].z) > 0.05), step = Math.ceil(zs.length / 6); zs.filter((_, n) => (zs.length - 1 - n) % step === 0).forEach((i) => D.push({ id: `z${i}`, type: 'z', z: Math.max(0, Number(pts[i].z)), label: pts[i].name, value: num(Number(pts[i].z)), state: 'set', plain: true })); s.dims = D;
        s.marks.forEach((m) => { if (!m.on && D.some((q) => q.id[0] === 'z' && q.label === m.label)) m.label = ''; });
      }
      return s;
    },
    onDim(id) { const i = Number(id.slice(1)); if (!pts[i]) return; (id[0] === 'd' ? askD(pts[i].d) : askZ(pts[i].z)).then((v) => { const q = val(v, id[0] === 'd' ? dia(L.st.x.pos) : L.st.z.pos); if (q !== null) put(i, { [id[0]]: q }); }); },
    onMark(n, to, how) {
      const i = shown[n]; if (i === undefined) return; if (how === 'tap') { go(i); return; }
      if (how === 'move') { if (!this.grab) { this.grab = true; past.push([pts, bar]); } pts = pts.map((p, q) => (q === i ? { ...p, z: +to.z.toFixed(3), d: +(2 * to.r).toFixed(3) } : p)); store(); L.repaint(); L.draw(); } else this.grab = false;
    },
    onTap({ z, r }) {                                                      // a tap on the line between two Ø: step <-> taper
      const k = L.view.k; let best = null, bd = 22;
      for (const q of S.segs) { if (q.from === null || q.kind === 'flat' || q.kind === 'shoulder') continue; for (let n = 1; n < q.pts.length; n++) { const [a, b] = [q.pts[n - 1], q.pts[n]], dx = b[0] - a[0], dy = (b[1] - a[1]) / 2, l = dx * dx + dy * dy, u = l ? Math.max(0, Math.min(1, ((z - a[0]) * dx + (r - a[1] / 2) * dy) / l)) : 0, e = Math.hypot(a[0] + dx * u - z, a[1] / 2 + dy * u - r) * k; if (e < bd) { bd = e; best = q; } } }
      if (best) { const p = pts[best.from]; put(best.from, { join: p.join === 'taper' ? 'step' : 'taper' }); toast(p.join === 'taper' ? 'Step' : 'Taper. Tap the line again for a step', 'info'); }
      return !!best;
    },
    leave() { if (L.point >= 0) { L.point = -1; } },
    line: (st) => (L.go || st.num && st.num.active ? null : null),
  };
}
