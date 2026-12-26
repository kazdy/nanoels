// One number of the shape, wherever it stands: on the drawing, on a tile, in the list. sizeOf(id) says what it is now, how it is typed and what follows when it
// changes; the drawing and the panel use the same one, so a number behaves the same everywhere. Typed = locked, pulled = loose.
import { numpad } from '../ui.js';
import { MAX_DIA, MAX_Z, TAPERS } from '../threads.js';
import { num, short, dia } from '../views/lathe/model.js';
import { setD, setZ, setLen, setDD, setLine, angleOf, angleName, movedText } from './solve.js';
import { litOf } from './scene.js';
import { edgeOf } from './sections.js';

const NAMED = TAPERS.filter((t) => !/°/.test(t.label)).map((t) => ({ label: t.label, value: `t${t.ratio}` })), r3 = (v) => Math.round(v * 1000) / 1000;
const tooBig = (q) => (q > MAX_DIA ? `The lathe swings ${MAX_DIA} mm at most` : q < 0 ? 'Not less than 0' : null), badZ = (q) => (Math.abs(q) > MAX_Z ? 'Z is outside the lathe' : null), badLen = (q) => (q > 0.05 && q < MAX_Z ? null : 'More than 0, please');
export const angleOk = (q) => (q > 0.05 && q < 89 ? null : 'Between 0.05 and 89');

// ed.dims = the sizes on the drawing now (their ids name the points). -> { value, unit, title, hint, here, make(pts, v, lock), min, max, step, check } or null
export function sizeOf(ed, id) {
  const { P, app } = ed, st = app.els.st, D = (ids, x) => ({ value: Number(P.pts[ids[0]].d), title: 'Which Ø?', here: 'd', min: 0.1, max: MAX_DIA, step: 0.1, check: tooBig, make: (q, v, lock) => setD(q, ids, v, lock), ...x }), Z = (ids, x) => ({ value: Number(P.pts[ids[0]].z), title: 'Which Z?', hint: 'from the face, + towards the chuck', here: 'z', neg: true, min: -MAX_Z, max: MAX_Z, step: 0.1, check: badZ, make: (q, v, lock) => setZ(q, ids, v, lock), ...x });
  const Len = (a, b, x) => ({ value: Number(P.pts[b].z) - Number(P.pts[a].z), title: `How far from ${P.pts[a].name} to ${P.pts[b].name} along Z?`, hint: 'what lies behind it moves along', min: 0.1, max: MAX_Z, step: 0.1, check: badLen, make: (q, v, lock) => setLen(q, a, b, v, lock), ...x });
  let m; if ((m = id.match(/^([dz])(\d+)$/))) { const q = (ed.dims || []).find((t) => t.id === id), ids = q ? q.ids : [Number(m[2])], names = ids.map((i) => P.pts[i] && P.pts[i].name).join(', '); return P.pts[ids[0]] ? (m[1] === 'd' ? D : Z)(ids, { title: `${m[1] === 'd' ? 'Ø' : 'Z'} of ${names}` }) : null; }
  if ((m = id.match(/^c(\d+)-(\d+)$/))) return P.pts[m[1]] && P.pts[m[2]] ? Len(+m[1], +m[2]) : null;
  if ((m = id.match(/^pt-([dz])$/))) { const i = P.picked(), p = P.pts[i]; return p ? (m[1] === 'd' ? D : Z)([i], { title: `${m[1] === 'd' ? 'Ø' : 'Z'} of ${p.name}`, ...(p[m[1]] === null ? { value: null } : {}) }) : null; }
  if ((m = id.match(/^ln-(\d+)$/))) { const l = P.lines.find((q) => q.id === +m[1]); if (!l) return null; const z = l.z !== undefined; return { line: l.id, value: z ? l.z : l.d, title: z ? 'Where is the line?' : 'Which Ø has the line?', hint: z ? 'from the face, + towards the chuck' : 'a helper line cuts nothing', here: z ? 'z' : 'd', neg: z, min: z ? -MAX_Z : 0.5, max: z ? MAX_Z : MAX_DIA, step: 0.5, check: z ? badZ : tooBig, put: (v, live) => P.setLine(l.id, z ? { z: r3(v) } : { d: r3(v) }, live) }; }
  if (!id.startsWith('sec-')) return null; const s = litOf(P), what = id.slice(4); if (!s || s.real || s.inside || s.z1 === null) return null;
  if (s.stretch) {
    if (!s.pts) { const [x, y] = P.sel.edges.map((e) => edgeOf(P, e)), a = x, b = y, l = [b, a].find((q) => q && q.line && q.z !== null), o = l === a ? b : a; if (what !== 'len' || !l || o.z === null) return null; const f = l.z < o.z ? -1 : 1; return { line: l.line.id, value: Math.abs(l.z - o.z), title: `How far is the line from ${o.name}?`, hint: 'the line moves', min: 0.1, max: MAX_Z, step: 0.5, check: badLen, put: (v, live) => P.setLine(l.line.id, { z: r3(o.z + f * v) }, live) }; }
    const [a, b] = s.pts; if (what === 'len') return s.z1 - s.z0 > 0.05 ? Len(a, b) : null; const f = s.flip ? -1 : 1, [m, n] = s.flip ? [b, a] : [a, b]; if (what === 'dd') return { value: f * (s.d1 - s.d0), neg: true, title: `How much more Ø has ${P.pts[n].name} than ${P.pts[m].name}?`, hint: 'minus = less', min: -MAX_DIA, max: MAX_DIA, step: 0.1, check: (q) => (Math.abs(q) > MAX_DIA ? 'More than the lathe has' : null), make: (q, v, lock) => setDD(q, a, b, f * v, lock) };
    if (what === 'd0' && s.kind === 'flat') return D([a, b]); return what === 'd0' ? D([a]) : what === 'd1' ? D([b]) : null;
  }
  const O = s.own; if (what === 'd0' && s.kind === 'flat') return D([...new Set([O.d0, O.d1])]); if (what === 'd0') return D([O.d0], { title: 'Ø at the end of the part' }); if (what === 'd1') return D([O.d1], { title: 'Ø at the chuck side' });
  if (what === 'len') return O.z0 === null ? { value: s.z1 - s.z0, title: 'How long is this section?', hint: 'what lies behind it moves along', min: 0.1, max: MAX_Z, step: 0.1, check: badLen, make: (q, v, lock) => setZ(q, [O.z1], r3(s.z0 + v), lock, { behind: true }) } : Len(O.z0, O.z1, { title: 'How long is this section?' });
  if (what === 'angle' && s.a !== undefined && s.a !== null) return { value: angleOf(s.d0, s.d1, s.z1 - s.z0), unit: '°', title: 'Which angle to the axis?', hint: 'both Ø stay, the length follows', chips: [...[15, 30, 45, 60].map((v) => ({ label: `${v}°`, value: v })), ...NAMED], min: 0.5, max: 85, step: 0.5, check: angleOk, make: (q, v) => setLine(q, s.a, v, { name: angleName(v) }), swap: s.a };
  return null;
}
export const fromChip = (v) => (typeof v === 'string' && v[0] === 't' ? Math.atan(Number(v.slice(1)) / 2) * 180 / Math.PI : v);

export async function askSize(ed, id) {
  const { P, app } = ed, N = sizeOf(ed, id); if (!N) return false; const here = { d: { label: 'SET HERE', pos: () => `Ø${num(dia(app.els.st.x.pos))}` }, z: { label: 'SET HERE', pos: () => `Z ${num(app.els.st.z.pos)}` } }[N.here] || null;
  let v = await numpad({ title: N.title, unit: N.unit || 'mm', value: N.value === null ? '' : short(N.value, 3).replace('−', '-'), hint: N.hint || '', allowNeg: !!N.neg, chips: N.chips || [], check: N.check, here }); if (v === null || v === undefined) return false;
  v = v === 'here' ? r3(N.here === 'd' ? dia(app.els.st.x.pos) : app.els.st.z.pos) : fromChip(v); if (typeof v !== 'number' || !Number.isFinite(v)) return false; if (N.put) { N.put(v); return true; } if (N.swap === undefined) return P.apply((q) => N.make(q, v, true));
  // an angle moves one end: the screen says which point and how far, OTHER END STAYS lets the other one move
  const was = P.pts, r = N.make(was, v, true), ok = P.apply((q) => N.make(q, v, true), { text: r.pts ? movedText(was, r.pts) : '' }); if (ok) ed.swap = { a: N.swap, how: v, name: angleName(v), other: false, was, after: P.pts }; return ok;
}
// what gestures.js pulls: every step starts from the points as they were
export function pullSize(ed, id) {
  const { P } = ed, N = sizeOf(ed, id); if (!N || N.value === null || !ed.may()) return null; const was = P.pts, live = {}; return { value: N.value, step: N.step, min: N.min, max: N.max, set: (v) => (N.put ? (N.put(v, live), true) : P.apply(() => N.make(was, v, false), { live })), end: () => P.settle(live) };
}
