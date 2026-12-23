// Choices as big tiles: feed, thread, taper, passes, last pass, material, tool and tailstock. One tap and it is set.
import { h, numpad, sheet, toast } from '../../ui.js';
import { FEEDS, METRIC, INCH, TAPERS, MODE, rootDia, boreDia, tipDia, threadPasses, ratioOf } from '../../threads.js';
import { cutting } from '../../cutting.js';
import { toolIcon, isTail, isLive, TAIL_NAMES } from '../../tooldraw.js';
import { seatOf } from '../../toollib.js';
import { pickInsert } from '../toolwizard.js';
import { short, halfAngle, outside, depthOf, stopOf, roles, dia, prepDia } from './model.js';

export const threadSetup = (p, { left = false, aux = true, sharp = false } = {}) => ({ mode: MODE.THREAD, pitch: left ? -p.pitch : p.pitch, starts: 1, passes: threadPasses(p), aux, pick: p.i, xo: -(aux ? p.dia : tipDia(p, sharp)) / 2, xi: -(aux ? rootDia(p, sharp) : boreDia(p)) / 2 });
// before the thread: the bar turned to size, or the hole bored; the thread is remembered
export const prepSetup = (p, aux) => ({ mode: MODE.TURN, pitch: 0.1, starts: 1, passes: 3, aux, pick: p.i, [aux ? 'xi' : 'xo']: -prepDia(p, aux) / 2 });

const tile = (big, sub, fn, cls = '', tag = '') => h('button.ptile' + cls, { onclick: fn }, h('b', {}, big), h('span', {}, sub), tag ? h('i', {}, tag) : null);

// cutting data for what the lathe is set to do now; null without a material
export function advice(app, st, kindIn) {
  const mat = app.material(app.workMaterial); if (!mat || !st) return null;
  const r = roles(st), xs = stopOf(st, r[2]), tool = app.tool(app.active.tool), D = depthOf(st);
  const kind = kindIn || (st.mode === MODE.THREAD ? 'thread' : st.mode === MODE.CUT ? 'groove' : 'rough'), d = Math.max(3, dia(xs !== null ? xs : st.x.pos));
  const cd = cutting({ material: mat, toolMat: tool && tool.material === 'hss' ? 'hss' : 'carbide', kind, dia: d, machine: app.machine }); if (!cd || cd.error) return null;
  const ap = cd.ap || 0, cuts = ![MODE.THREAD, MODE.CUT].includes(st.mode) && D && ap ? Math.max(1, Math.ceil((D - (st.finish || 0)) / ap - 1e-6)) + (st.finish > 0 && D > 2 * st.finish ? 1 : 0) : 0;
  return { ...cd, mat, d, passes: cuts, name: mat.name.split(' ')[0] };
}

export function pickFeed(L) {
  const { app } = L, st = L.st, a = advice(app, st, 'rough'), f = advice(app, st, 'finish'), near = (v) => FEEDS.reduce((p, q) => (Math.abs(q.pitch - v) < Math.abs(p.pitch - v) ? q : p));
  const nose = Number((app.tool(app.active.tool) || {}).noseR) || 0.4, use = (v, done) => { done(); L.setFeed(v); };
  sheet({ title: 'Feed, mm per turn', sub: `Ra is the smoothest finish to expect with a ${short(nose)} mm nose radius`, width: 900, body: (done) => h('div', {}, h('div.ptiles.c4', {}, FEEDS.map((p) => { const ra = p.pitch * p.pitch / (31.2 * nose) * 1000; return tile(p.pitch.toFixed(2), `Ra ${ra < 10 ? ra.toFixed(1) : Math.round(ra)} µm`, () => use(p.pitch, done), Math.abs(Math.abs(st.pitch) - p.pitch) < 1e-6 ? '.on' : '', a && p === near(a.f) ? `roughing ${a.name}` : f && p === near(f.f) ? `finishing ${f.name}` : p.sub); })),
    h('div.row.end', { style: { marginTop: '12px' } }, h('button.big', { onclick: async () => { const v = await numpad({ title: 'Feed', unit: 'mm per turn', value: short(Math.abs(st.pitch)), check: (q) => (q > 5 ? 'More than 5 mm per turn is not a feed' : q <= 0 ? 'More than 0, please' : null) }); if (v > 0) use(v, done); } }, 'TYPE IT'))) });
}

export function pickThread(L, tab = null) {
  const { app } = L, st = L.st, now = st.mode === MODE.THREAD; let left = now && (st.left ?? st.pitch < 0), aux = now ? outside(st) : true; tab = tab || (st.pick >= 28 ? 'inch' : 'metric');
  const box = h('div'), use = (p, done) => { done(); app.els.setup(threadSetup(p, { left, aux, sharp: !!st.sharp })).then(() => toast(`${p.label}: pitch, both Ø and the passes are set`, 'ok')).catch(L.err); };
  const seg = (items, get, set) => h('div.seg', {}, items.map(([k, l]) => h('button' + (get() === k ? '.on' : ''), { onclick: () => { set(k); paint(); } }, l)));
  let close = null;
  const paint = () => {
    box.replaceChildren(h('div.row', {}, seg([['metric', 'Metric'], ['inch', 'Inch and G']], () => tab, (v) => { tab = v; }), h('div.sp'), seg([[true, 'Outside'], [false, 'Inside']], () => aux, (v) => { aux = v; }), seg([[false, 'Right'], [true, 'Left']], () => left, (v) => { left = v; })),
      h('div.ptiles.c4.thr', {}, (tab === 'metric' ? METRIC : INCH).map((p) => tile(p.label, `pitch ${short(p.pitch)}`, () => use(p, close), now && st.pick === p.i ? '.on' : '', aux ? `bar Ø${short(prepDia(p, true), 2)}` : `hole Ø${short(boreDia(p), 2)}`))),
      h('div.row', { style: { marginTop: '10px' } }, st.sharp === undefined ? null : h('button', { onclick: () => app.els.code(345).then(() => { close(); toast('Thread insert changed: the depth follows it', 'ok'); }).catch(L.err) }, st.sharp ? 'Insert: sharp 60° tip' : 'Insert: made for this pitch'), h('div.dim.grow', {}, aux ? 'The bar must have this Ø before the thread' : 'The hole must have this Ø before the thread'),
        h('button.big', { onclick: async () => { const v = await numpad({ title: 'Pitch', unit: 'mm', value: now ? short(Math.abs(st.pitch)) : '', hint: 'both Ø stay as they are', check: (q) => (q > 12 ? 'Pitch is 12 mm at most' : null) }); if (v > 0) { close(); app.els.setup({ mode: MODE.THREAD, pitch: left ? -v : v, aux }).catch(L.err); } } }, 'TYPE THE PITCH')));
  };
  sheet({ title: 'Which thread?', width: 1080, body: (done) => { close = done; paint(); return box; } });
}

// from a full bar (stairs first) or already roughed (all passes along the taper)
export const roughPic = (kind) => `<svg viewBox="0 0 120 80"><path d="M8 6H112V38L8 64Z" fill="#7FB2E5"/><path d="${kind === 'steps' ? 'M112 38V64H8Z' : 'M112 38V50L8 76V64Z'}" fill="rgba(127,178,229,.35)"/><g stroke="#FFD35C" stroke-width="2.4" fill="none">${kind === 'steps' ? '<path d="M114 58H36M114 51H64M114 44H92"/><path d="M114 38L8 64" stroke-width="3.4"/>' : '<path d="M114 46L8 72"/><path d="M114 42L8 68"/><path d="M114 38L8 64" stroke-width="3.4"/>'}</g></svg>`;
export function pickRough(L) {
  const st = L.st, use = (v, done) => { done(); L.app.els.setup({ mode: MODE.TAPER, rough: v, aux: outside(st) }).catch(L.err); }, c = (k, b, s) => h('button.choice' + (st.rough === k ? '.on' : ''), { onclick: () => use(k, L.closeRough), html: `${roughPic(k)}<b>${b}</b><span>${s}</span>` });
  L.closeRough = sheet({ title: 'What do you start from?', width: 860, body: () => h('div.g2', {}, c('steps', 'From a bar', 'straight steps first, then along the taper'), c('along', 'Already roughed', 'every pass runs along the taper')) });
}

export function pickTaper(L) {
  const { app } = L, st = L.st; let out = outside(st); const use = (cone, done) => { done(); app.els.setup({ mode: MODE.TAPER, cone, aux: out }).catch(L.err); }, side = h('div.seg', {}), sides = () => side.replaceChildren(...[[true, 'Outside'], [false, 'Inside']].map(([k, l]) => h('button' + (out === k ? '.on' : ''), { onclick: () => { out = k; sides(); } }, l))); sides();
  const type = (title, unit, f, hint, done) => async () => { const v = await numpad({ title, unit, hint, check: (q) => (f(q) > 0 && f(q) <= 12 ? null : 'This angle is not possible') }); if (v > 0) use(f(v), done); };
  sheet({ title: 'Which taper?', width: 980, body: (done) => h('div', {}, h('div.row', { style: { marginBottom: '10px' } }, side, h('div.dim', {}, 'outside on a shaft, inside in a hole')), h('div.ptiles.c4', {}, TAPERS.map((t) => tile(t.label, t.sub, () => use(t.ratio, done), st.ratioSet !== false && Math.abs(t.ratio - st.cone) < 2e-5 ? '.on' : '', `${halfAngle(t.ratio).toFixed(3)}° on the slide`))),
    h('div.g3', { style: { marginTop: '12px' } }, h('button.big', { onclick: type('Half angle', '°', ratioOf.half, 'what a compound slide would be set to', done) }, 'TYPE HALF ANGLE'), h('button.big', { onclick: type('Full angle', '°', ratioOf.full, 'both sides together', done) }, 'TYPE FULL ANGLE'), h('button.big', { onclick: type('1 : N', '', ratioOf.n, 'the Ø changes 1 mm on N mm of length', done) }, 'TYPE 1 : N'))) });
}

export async function pickPasses(L) {
  const st = L.st, D = depthOf(st), a = advice(L.app, st), set = (n) => L.setPasses(n);
  if (!D || st.mode === MODE.THREAD || st.mode === MODE.CUT) { const v = await numpad({ title: st.mode === MODE.CUT ? 'How many steps?' : 'How many passes?', int: true, value: st.passes, chips: [1, 2, 3, 5, 8, 12], check: (q) => (q > 200 ? 'Too many' : null) }); if (v >= 1) set(v); return; }
  const f = st.finish > 0 && D > 2 * st.finish ? st.finish : 0, n = (dep) => Math.max(1, Math.ceil((D - f) / dep - 1e-6)) + (f ? 1 : 0), opts = [0.1, 0.25, 0.5, 1].filter((d) => d <= D * 1.01 && n(d) <= 60); if (a && a.ap && a.ap <= D && !opts.some((d) => Math.abs(d - a.ap) < 0.03)) opts.push(a.ap); opts.sort((p, q) => p - q);
  sheet({ title: 'How deep is one pass?', sub: `${short(D, 2)} mm to take off per side${f ? `, the last ${short(f)} mm for finishing` : ''}`, width: 860, body: (done) => h('div', {}, h('div.ptiles.c4', {}, opts.map((d) => tile(`${short(d, 2)} mm`, `${n(d)} ${n(d) === 1 ? 'pass' : 'passes'}`, () => { done(); set(n(d)); }, n(d) === st.passes ? '.on' : '', a && Math.abs(d - a.ap) < 0.03 ? `good for ${a.name}` : a && d > a.ap * 1.5 ? `heavy for ${a.name}` : ''))),
    h('div.row.end', { style: { marginTop: '12px' } }, h('button.big', { onclick: async () => { const v = await numpad({ title: 'How deep is one pass?', unit: 'mm per side', check: (q) => (n(q) > 200 ? 'Too many passes' : null) }); if (v > 0) { done(); set(n(v)); } } }, 'TYPE THE DEPTH'), h('button.big', { onclick: async () => { const v = await numpad({ title: 'How many passes?', int: true, value: st.passes }); if (v >= 1) { done(); set(v); } } }, 'TYPE HOW MANY'))) });
}

export function pickFinish(L) {
  const st = L.st, go = async (v, done) => { done(); for (let i = 0; i < 4 && Math.abs((L.st.finish ?? 0) - v) > 1e-6; i++) { const was = L.st.finish; try { await L.app.els.code(349); } catch (e) { L.err(e); return; } await L.until((s) => s.finish !== was, 900); } };
  sheet({ title: 'Last pass', sub: 'A light last cut gives the size and the finish. It is taken off per side', width: 760, body: (done) => h('div.ptiles.c4', {}, [[0, 'none', 'all passes are equal'], [0.05, '0.05', 'mm'], [0.1, '0.10', 'mm'], [0.2, '0.20', 'mm']].map(([v, l, s]) => tile(l, s, () => go(v, done), Math.abs((st.finish ?? 0) - v) < 1e-6 ? '.on' : ''))) });
}

export function pickMaterial(L) {
  const { app } = L, st = L.st, box = h('div'); let close;
  const paint = () => {
    const a = advice(app, st), canUse = a && !st.on && st.mode !== MODE.THREAD && st.mode !== MODE.PROGRAM;
    box.replaceChildren(h('div.ptiles.c4', {}, app.materials.map((m) => tile(m.name.split(' ')[0], m.name.split(' ').slice(1).join(' ') || ' ', () => { app.setMaterial(m.id); L.repaint(); paint(); }, app.workMaterial === m.id ? '.on' : ''))),
      h('div.advice', {}, a ? h('div.grow', {}, h('b', {}, `${a.rpm} rpm${st.mode === MODE.THREAD ? '' : `, feed ${short(a.f)}`}${a.passes ? `, ${a.passes} ${a.passes === 1 ? 'pass' : 'passes'}` : ''}`), h('span', {}, `for ${a.mat.name} at Ø${short(a.d, 1)}${a.vc ? `, ${a.vc} m/min` : ''}${a.ap ? `, up to ${short(a.ap, 2)} mm deep` : ''}. Turn SPEED on the panel to ${a.rpm}`)) : h('div.grow.dim', {}, 'Choose the material: speed, feed and depth are worked out for it'),
        canUse ? h('button.big.primary', { onclick: () => { close(); L.app.els.setup({ pitch: a.f * (st.pitch < 0 ? -1 : 1), aux: outside(st), ...(a.passes ? { passes: a.passes } : {}) }).then(() => toast('Feed and passes are set. Speed is on the SPEED knob', 'ok')).catch(L.err); } }, a.passes ? 'USE FEED AND PASSES' : 'USE THIS FEED') : null));
  };
  sheet({ title: 'Material', width: 1040, body: (done) => { close = done; paint(); return box; } });
}

const card = (t, on, sub, fn, live) => { const cv = h('canvas'); requestAnimationFrame(() => toolIcon(cv, t, { live })); return h('button.tcard' + (on ? '.on' : ''), { 'data-tool': t.id || 'empty', onclick: fn }, cv, h('b', {}, t.name), h('span', {}, sub)); };
export function pickTool(L) {
  const { app } = L, post = app.tools.filter((t) => !isTail(t)), cur = app.active.tool;
  sheet({ title: 'Which tool is in the holder?', width: 1150, cls: 'tools', body: (done) => h('div', {}, h('div.tcards.scroll', {}, post.map((t) => card(t, t.id === cur, t.id === cur ? 'in the holder' : app.offsetKnown(t) ? 'known: X and Z follow it' : 'not touched off yet', () => { done(); app.setActive({ tool: t.id }); }, isLive(t) ? t.live || 'radial' : null)),
    card({ kind: 'empty', name: 'No tool chosen' }, !cur, 'X and Z are not tied to a tool', () => { done(); app.setActive({ tool: null }); })), insertRow(L, post.find((t) => t.id === cur), done)) });
}
// the insert of the tool in the holder: only the ones that fit its seat
function insertRow(L, t, done) {
  const { app } = L; if (!t || !seatOf(t)) return null;
  return h('div.row', { style: { marginTop: '10px' } }, h('div.dim.grow', {}, `Insert in ${t.name}: ${t.insert || 'not chosen'}`), h('button.big', { onclick: async () => {
    done(); if (!(await pickInsert(app, t, () => app.saveTools(app.tools)))) return;
    const st = app.els.st; if (t.kind === 'thread' && st && st.sharp !== undefined && t.sharp !== undefined && st.sharp !== t.sharp) app.els.tap(345).catch(L.err);      // the thread depth follows the tip
    app.setActive({ tool: t.id });
  } }, 'CHANGE THE INSERT'));
}
export function pickTail(L) {
  const { app } = L, tail = app.tools.filter(isTail), cur = app.active.tail;
  sheet({ title: 'What is in the tailstock?', width: 1150, cls: 'tools', body: (done) => h('div', {}, h('div.tcards.scroll', {}, card({ kind: 'empty', name: 'Empty' }, !cur, 'nothing in the way', () => { done(); app.setActive({ tail: null }); }), tail.map((t) => card(t, t.id === cur, [t.d ? `Ø${short(Number(t.d))}` : '', t.out ? `${short(Number(t.out))} mm out` : ''].filter(Boolean).join(', ') || TAIL_NAMES[t.kind], () => { done(); app.setActive({ tail: t.id }); }))),
    tail.length ? null : h('div.row', { style: { marginTop: '10px' } }, h('div.dim.grow', {}, 'There are no tailstock tools in the list yet'), h('button.big', { onclick: () => { done(); app.go('tools'); } }, 'ADD THEM IN TOOLS'))) });
}
