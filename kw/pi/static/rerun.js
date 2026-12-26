// RUN AGAIN: one operation of a program once more, with a correction (0.01 mm on a bearing seat) and with tool wear.
// Works on the program text, so it is the same for parts made here and for programs from CAM. No DOM; test/rerun.test.mjs.
//
//   operations(source)                -> [{ id, name, kind, tool, sizes: [{ id, label, type: 'dia'|'len', value, inside, z0, z1 }], hasFinish, corr: { dia, len } }]
//   buildRerun(source, { op, scope, corr: { dia, len }, mounted, phase, tools, machine, limits })
//                                     -> { name, text, note, warnings, error, ask, before() }
//   applyTo(text, { corr: { [op id]: { dia, len } }, tools }) -> { text, changed }   saved corrections and tool wear, for sending
//   correctionFor(size, measured)     -> { dia | len } , sayCorr(kind, corr, inside) -> 'Ø 0.012 smaller'
//
// source: a wizard program { ops, ... }, a text, or { text | gcode, program, name } as app.programOf() gives it.
// op id = number of the operation in readProgram(text).ops (`i`); for parts made here it is the index in program.ops.
//
// SIGNS always speak about the PART. dia: the Ø gets this much bigger (+) or smaller (-), outside and inside alike.
// len: the cut moves this much towards the chuck (+). A shoulder at Z 40 comes to 40.05, a face loses 0.05 more.
// dia, len are added to what the text already contains; what it contains stands in it: (@corr 2 dia=-0.012 len=0), (@wear T1 x=-0.02 z=0).
// A whole contour moves together, tapers and corners too. A thread moves only in depth, never along Z: its helix must stay where it is.
// scope 'from': this operation and all after it (go on after a STOP); 'only': this one; 'finish': only its last pass.
import { awayLine, generate, TEXT, fmt, stepsOf, OPS } from './gen.js';
import { readProgram, StockModel } from './stock.js';

const f4 = (v) => { const s = (Math.round(v * 1e4) / 1e4).toFixed(4).replace(/\.?0+$/, ''); return s === '-0' ? '0' : s; };
const EPS = 1e-6, isCut = (m) => m.k === 'G1' || m.k === 'G32', moves = (m) => m.k !== 'pause' && m.k !== 'C' && m.k !== 'TAP';
export const CORR_MAX = 0.5, CORR_ASK = 0.2;

export function sourceOf(source, ctx = {}) {
  if (typeof source === 'string') return { text: source, program: null, name: '' };
  const program = source.ops ? source : source.program || null, text = source.text || source.gcode || (program ? generate(program, ctx).gcode : '');
  return { text, program, name: source.name || (program && program.name) || '' };
}
const relative = (text) => /^[^(;]*G(91|20)\b/im.test(text);
const KIND = { contour: 'turn', turn: 'turn', bore: 'bore', chamfer: 'chamfer', face: 'face', groove: 'groove', undercut: 'groove', cutoff: 'cutoff', thread: 'thread' };
const kindOf = (o) => KIND[o.op] || (OPS[o.op] && OPS[o.op].tail ? 'tail' : 'live');

function groupOps(rd) {
  const G = new Map(rd.ops.map((o) => [o.i, { ...o, kind: kindOf(o), M: [] }]));
  for (const m of rd.moves) { const g = G.get(m.oi); if (g) g.M.push(m); }
  for (const g of G.values()) {
    if (g.M.some((m) => m.k === 'G32')) g.kind = 'thread';
    g.live = (g.M.find((m) => isCut(m)) || {}).live || null; if (g.live) g.kind = 'live';
    const td = (g.M.find((m) => isCut(m)) || {}).td; g.inside = !g.live && (g.kind === 'bore' || !!(td && (td.kind === 'bore' || td.inside)));
    g.first = g.M.findIndex(isCut);
    g.head = g.first < 0 ? 0 : g.M.slice(0, g.first).findLastIndex((m) => m.k === 'pause') + 1;   // after the pause that mounts the tool
    g.passes = []; let was = false; g.M.forEach((m, i) => { const c = isCut(m); if (c) { if (!was) g.passes.push([i, i]); g.passes[g.passes.length - 1][1] = i; } was = c; });
  }
  return [...G.values()];
}

// index in g.M of the first cut that belongs to finishing. CAM: the last passes with the same feed and speed, when the ones before differ
function finishStart(g, cam) {
  const P = g.passes; if (!P.length) return -1; let k = P.length - 1;
  if (cam && g.kind !== 'thread') { const sig = (q) => `${g.M[q[1]].f}|${g.M[q[1]].s}|${g.M[q[1]].css}`; let j = k; while (j > 0 && sig(P[j - 1]) === sig(P[k])) j--; if (j > 0) k = j; }
  return P[k][0];
}
const plungesOnly = (g) => g.kind === 'groove' && g.M.filter(isCut).every((m) => Math.abs(m.z1 - m.z0) < EPS);

// ------------------------------------------------------------------ the operations and the sizes one can measure
export function operations(source, ctx = {}) {
  const src = sourceOf(source, ctx), rd = readProgram(src.text, { tools: ctx.tools || [], machine: ctx.machine || {} });
  return groupOps(rd).map((g) => {
    const baked = bakedOf(rd, g), fin = g.kind === 'cutoff' || g.kind === 'live' || g.kind === 'tail' ? false : plungesOnly(g) ? g.passes.length > new Set(g.M.filter(isCut).map((m) => f4(m.z1))).size : g.passes.length > 1;
    return { id: g.i, name: g.name, kind: g.kind, tool: g.tool, line: g.line, sizes: sizesOf(g, rd, baked, src.program), hasFinish: fin, corr: { dia: num(rd.meta.corr, g.i, 'dia'), len: num(rd.meta.corr, g.i, 'len') } };
  });
}
const num = (o, k, w) => (o && o[k] && Number(o[k][w])) || 0;
const bakedOf = (rd, g) => ({ dia: num(rd.meta.corr, g.i, 'dia') + num(rd.meta.wear, g.tool, 'x'), len: num(rd.meta.corr, g.i, 'len') + num(rd.meta.wear, g.tool, 'z') });

function sizesOf(g, rd, baked, program) {
  const out = [], R3 = (v) => Math.round(v * 1000) / 1000, inside = g.inside;
  const dia = (v, z0, z1, label) => { v = R3(v); if (v > 0.5 && !out.some((s) => s.type === 'dia' && s.value === v)) out.push({ id: `d${out.length}`, type: 'dia', label: label || (inside ? 'Hole Ø' : 'Ø'), value: v, inside, z0: R3(z0), z1: R3(z1) }); };
  const len = (v, d, label) => { v = R3(v); if (!out.some((s) => s.type === 'len' && s.value === v)) out.push({ id: `z${out.length}`, type: 'len', label: label || 'Shoulder, Z', value: v, inside, z0: v, z1: v, d: R3(d) }); };
  const cuts = g.M.filter(isCut), o = program && program.ops && program.ops[g.src];
  if (!cuts.length) return out;
  if (g.kind === 'face') len(Math.max(...cuts.map((m) => m.z1)) - baked.len, 0, 'Face, Z');
  else if (g.kind === 'thread') { const xs = cuts.map((m) => Math.abs(2 * m.x1)), last = cuts[cuts.length - 1]; dia((inside ? Math.max(...xs) : Math.min(...xs)) - baked.dia, last.z0, last.z1, inside ? 'Outer Ø of the inside thread' : 'Ø at the bottom of the thread'); }
  else if (g.kind === 'groove') { const z = Math.max(...cuts.map((m) => m.z1)) - baked.len; dia(2 * Math.min(...cuts.map((m) => Math.abs(m.x1))) - baked.dia, Math.min(...cuts.map((m) => m.z1)) - baked.len, z, 'Bottom Ø'); len(z, 0, 'Wall at the chuck side, Z'); }
  else if (g.kind === 'cutoff') len(Math.max(...cuts.map((m) => m.z1)) - baked.len - ((cuts[0].td && cuts[0].td.w) || (rd.apply.find((a) => a.op === g.i && a.m.tw) || { m: { tw: 0 } }).m.tw), 0, 'Part length');
  else if (g.kind === 'live') { if (g.live === 'radial') { const b = cuts.filter((m) => m.x1 < -0.2); if (b.length) dia(2 * Math.min(...b.map((m) => -m.x1)) - baked.dia, b[0].z1, b[b.length - 1].z1, g.op === 'flats' ? 'Across two flats' : 'Ø at the bottom'); } else if (g.live === 'axial') len(Math.max(...cuts.map((m) => m.z1)) - baked.len, 0, 'Depth from the face'); }
  else if (o && Array.isArray(o.points) && g.kind !== 'chamfer') {
    const S = stepsOf(o.points).steps;
    S.forEach((s, i) => { if (Math.abs(s.d1 - s.d) < EPS) dia(s.d, s.z0, s.z); else { dia(s.d, s.z0, s.z0, 'Taper Ø at the face side'); dia(s.d1, s.z, s.z, 'Taper Ø at the chuck side'); } const n = S[i + 1] ? S[i + 1].d : stepsOf(o.points).last; if (Math.abs(n - s.d1) > 0.02) len(s.z, s.d1); });
  } else if (g.kind === 'turn' || g.kind === 'bore') {
    const F = g.M.slice(finishStart(g, !g.op || !program)).filter((m) => m.k === 'G1'), R = inside ? Infinity : rd.bar.d / 2; let run = null;
    F.forEach((m, i) => {
      const r = -m.x1, flat = Math.abs(m.x1 - m.x0) < EPS, dz = m.z1 - m.z0;
      if (flat && dz > 0) { run = run && Math.abs(run.r - r) < EPS ? run : { r, z0: m.z0 }; run.z1 = m.z1; const n = F[i + 1]; if ((!n || Math.abs(n.x1 - n.x0) > EPS) && run.z1 - run.z0 > 0.5 && r < R - EPS) dia(2 * r - baked.dia, Math.max(0, run.z0), run.z1); } else run = null;
      if (Math.abs(dz) < EPS && (inside ? m.x1 - m.x0 > 0.3 : m.x0 - m.x1 > 0.3) && -m.x0 < R - EPS && m.z1 > 0.2) len(m.z1 - baked.len, 2 * r);
    });
  }
  return out;
}

export const correctionFor = (size, measured) => ({ [size.type]: Math.round((size.value - Number(measured)) * 1e4) / 1e4 });
export function sayCorr(kind, c = {}, inside = false) {
  const w = [], d = Number(c.dia) || 0, l = Number(c.len) || 0, a = (v) => f4(Math.abs(v));
  if (d) w.push(kind === 'thread' ? `${a(d)} ${(d < 0) !== inside ? 'deeper' : 'less deep'} on the Ø` : `${inside ? 'hole Ø' : 'Ø'} ${a(d)} ${d < 0 ? 'smaller' : 'bigger'}`);
  if (l) w.push(kind === 'face' ? `${a(l)} ${l > 0 ? 'more' : 'less'} off the face` : `${a(l)} ${l > 0 ? 'further to the chuck' : 'towards the tailstock'}`);
  return w.join(', ');
}

// ------------------------------------------------------------------ corrections and wear in a text
// What may move: a face only along Z, a thread and a cutter from the side only in Ø, a cutter from the front only in depth, a hole at an angle not at all.
function allowed(g, c) {
  const d = Number(c.dia) || 0, l = Number(c.len) || 0;
  if (g.kind === 'tail' || g.live === 'angle') return { dia: 0, len: 0 };
  return { dia: g.kind === 'face' || g.live === 'axial' ? 0 : d, len: g.kind === 'thread' ? 0 : l };
}
export function applyTo(text, { corr = {}, tools = null, machine = {} } = {}) {
  const rd = readProgram(text, { tools: tools || [], machine }), was = rd.meta, G = groupOps(rd), shift = new Map(), tags = [], seen = new Set();
  let any = false;
  for (const g of G) {
    const c = allowed(g, corr[g.i] || { dia: num(was.corr, g.i, 'dia'), len: num(was.corr, g.i, 'len') }), t = tools && tools.find((q) => q.id === g.tool);
    const w = allowed(g, tools ? { dia: (t && t.wearX) || 0, len: (t && t.wearZ) || 0 } : { dia: num(was.wear, g.tool, 'x'), len: num(was.wear, g.tool, 'z') }), b = allowed(g, { dia: num(was.wear, g.tool, 'x'), len: num(was.wear, g.tool, 'z') });
    const d = { dia: c.dia - num(was.corr, g.i, 'dia') + w.dia - b.dia, len: c.len - num(was.corr, g.i, 'len') + w.len - b.len };
    if (Math.abs(d.dia) > EPS || Math.abs(d.len) > EPS) { shift.set(g, d); any = true; }
    if (c.dia || c.len) tags.push(`(@corr ${g.i} dia=${f4(c.dia)} len=${f4(c.len)})`);
    const wt = tools ? { dia: (t && Number(t.wearX)) || 0, len: (t && Number(t.wearZ)) || 0 } : { dia: num(was.wear, g.tool, 'x'), len: num(was.wear, g.tool, 'z') };
    if ((wt.dia || wt.len) && !seen.has(g.tool)) { seen.add(g.tool); tags.push(`(@wear ${g.tool} x=${f4(wt.dia)} z=${f4(wt.len)})`); }
  }
  if (!any) return { text, changed: false };
  if (relative(text)) throw new Error('The program uses G91 or G20: it cannot be corrected here');
  const L = rd.text.slice(), D = new Map();
  for (const [g, d] of shift) {
    const deep = new Set(g.M.filter((m) => m.k === 'G32').map((m) => f4(m.x1)));
    for (let i = g.head; i < g.M.length; i++) { const m = g.M[i]; if (moves(m)) D.set(m, { x: g.kind === 'thread' && !deep.has(f4(m.x1)) ? 0 : -d.dia / 2, z: d.len }); }
  }
  let ax = null, az = null;                                    // where the tool really is; null after a pause
  for (const m of rd.moves) {
    if (m.k === 'pause') { ax = az = null; continue; } if (!moves(m)) continue;
    const s = D.get(m) || { x: 0, z: 0 }, x = m.x1 + s.x, z = m.z1 + s.z, n = m.line - 1; let l = L[n];
    const word = (A, v, now) => { const re = new RegExp(`(^[^(;]*?)${A}\\s*[-+]?\\d*\\.?\\d+`, 'i'); if (re.test(l)) l = l.replace(re, `$1${A}${f4(v)}`); else if (now !== null && Math.abs(v - now) > EPS && m.k !== 'G32') l = l.replace(/^([^(;F]*?)(\s*)(?=$|[(;F])/i, `$1 ${A}${f4(v)}$2`); else return now === null ? null : now; return v; };
    ax = word('X', x, ax); az = word('Z', z, az); if (l !== L[n]) L[n] = l;
  }
  const at = L[0] && L[0][0] === '(' ? 1 : 0, clean = L.map((l) => (/^\(@(corr|wear) /.test(l) ? null : l)); clean.splice(at, 0, ...tags);
  return { text: clean.filter((l) => l !== null).join('\n'), changed: true };
}
// tool wear of all tools (Tools page) in a program that is about to be sent; safe to call twice
export const withWear = (text, tools, machine) => applyTo(text, { tools, machine }).text;

// the material before (or after) an operation of the original program: for the drawing and for Check of the rerun
export function stateBefore(text, op, { after = false, tools = [], machine = {} } = {}) {
  const rd = readProgram(text, { tools, machine }), m = rd.fresh(); let i = 0;
  while (i < rd.apply.length && (after ? rd.apply[i].op <= op : rd.apply[i].op < op)) m.apply(rd.apply[i++].m);
  return m;
}

// ------------------------------------------------------------------ the small program
export function buildRerun(source, { op, scope = 'only', corr = {}, mounted = null, phase = null, tools = [], machine = {}, limits = null, name = '' } = {}) {
  const src = sourceOf(source, { tools, machine }), base = name || src.name || 'part', bad = (error, x = {}) => ({ name: '', text: '', note: '', warnings: [], error, ...x });
  if (relative(src.text)) return bad('The program uses G91 or G20: it cannot run in parts');
  const G0 = groupOps(readProgram(src.text, { tools, machine })), g0 = G0.find((g) => g.i === op); if (!g0) return bad('This operation is not in the program');
  const add = { dia: Number(corr.dia) || 0, len: Number(corr.len) || 0 }, warnings = [], kind = g0.kind, inside = g0.inside;
  if (Math.abs(add.dia) > CORR_MAX + EPS || Math.abs(add.len) > CORR_MAX + EPS) return bad(`At most ${CORR_MAX} mm in one step. Measure again, or change the size in Part`);
  if (kind === 'thread' && phase !== true) return bad('The thread can be cut again only while the part is still in the chuck as it was and the ELS was not switched off. Is that so?', { ask: 'phase' });
  if (kind === 'thread' && add.len) return bad('A thread moves only in depth: along Z it would cut a second groove');
  const ok = allowed(g0, add); if (add.dia && !ok.dia) return bad(kind === 'face' ? 'A face has no Ø to correct: correct its Z' : 'This operation cannot be corrected in Ø'); if (add.len && !ok.len) return bad('This operation cannot be corrected in length');
  if (Math.abs(add.dia) > CORR_ASK + EPS || Math.abs(add.len) > CORR_ASK + EPS) warnings.push(`${sayCorr(kind, add, inside)}: that is a lot. Is the measurement right?`);
  if (add.dia && kind !== 'thread' && (add.dia > 0) !== inside) warnings.push(inside ? 'The hole cannot get smaller by cutting again: the tool will only touch air' : 'The Ø cannot get bigger by cutting again: the tool will only touch air');
  if (add.len < 0) warnings.push('Nothing grows back: towards the tailstock the tool only touches air at the shoulder');

  let text; try {
    text = tools.length ? withWear(src.text, tools, machine) : src.text;
    const h = readProgram(text, { tools, machine }).meta.corr; text = applyTo(text, { corr: { [op]: { dia: num(h, op, 'dia') + add.dia, len: num(h, op, 'len') + add.len } }, machine }).text;
  } catch (e) { return bad(e.message); }
  const rd = readProgram(text, { tools, machine }), G = groupOps(rd), g = G.find((q) => q.i === op), all = rd.moves, B = rd.bar, cam = !src.program && !all.part;
  if (kind === 'cutoff') warnings.push('Part off again: only when the part did not come off');

  // ---- writer: keeps the state of the machine, writes only what changes
  const out = [], S = { mode: null, spin: false, dir: 3, s: 0, css: 0, vmax: 0, x: null, z: null, c: null, op: null };
  const chg = (machine.toolChange && machine.toolChange.clearD) ?? 80, far = Math.min(B.d / 2 + chg / 2, (machine.swingMm || 250) / 2 - 5, limits && typeof limits.xout === 'number' ? Math.max(B.d / 2 + 1, Math.abs(limits.xout)) : 1e9), front = -2;
  const g0x = (x) => { if (S.x === null || Math.abs(S.x - x) > EPS) out.push(`G0 X${f4(x)}`); S.x = x; }, g0z = (z) => { if (S.z === null || Math.abs(S.z - z) > EPS) out.push(`G0 Z${f4(z)}`); S.z = z; };
  const state = (m) => {
    const md = m.perRev ? 'G95' : 'G94'; if (S.mode !== md) { out.push(md); S.mode = md; }
    if (!m.spin) { if (S.spin) out.push('M5'); S.spin = false; return; }
    if (m.css && m.vmax && m.vmax !== S.vmax) { out.push(`G50 S${Math.round(m.vmax)}`); S.vmax = m.vmax; }
    if (!S.spin || S.dir !== m.dir || S.css !== m.css || (!m.css && S.s !== m.s)) out.push(`${m.css ? `G96 S${Math.round(m.css)}` : m.s ? `G97 S${Math.round(m.s)}` : 'G97'} M${m.dir}`);
    S.spin = true; S.dir = m.dir; S.css = m.css; S.s = m.s;
  };
  const approach = (x, z, ins) => { if (ins) { g0z(Math.min(front, z)); g0x(x); g0z(z); } else { if (S.x === null) g0x(-Math.max(far, Math.abs(x))); else if (Math.abs((S.z ?? 1e9) - z) > EPS) g0x(Math.min(S.x, -(B.d / 2 + 1), x)); g0z(z); g0x(x); } };
  // the tool may still touch the material: away from it, in front of the face, and only then the spindle, as in gen.js
  const arrive = (m, ins, z) => {
    const f = Math.min(support ? -0.5 : front, z); state({ ...m, spin: false }); if (touched) out.push(awayLine(ins, !!support)); touched = false;
    if (ins) g0z(f); else { out.push(`G0 X${f4(-(B.d / 2 + 1))} Z${f4(f)}`); S.x = -(B.d / 2 + 1); S.z = f; }
  };
  const move = (m, ins) => {
    // room for the tailstock: only away and out, the spindle stays off
    if (m.k === 'G0' && !m.live && (S.x === null || S.z === null) && m.x1 < -(B.d / 2 + 5)) { state({ ...m, spin: false }); if (touched) out.push(awayLine(ins, !!support)); touched = false; g0x(m.x1); if (m.w.includes('z')) g0z(m.z1); return; }
    if (['G0', 'G1', 'G32'].includes(m.k) && !m.live && (S.x === null || S.z === null)) { arrive(m, ins, m.k === 'G0' ? m.z1 : m.z0); state(m); const x = m.k === 'G0' ? m.x1 : m.x0, z = m.k === 'G0' ? m.z1 : m.z0; if (ins) { g0x(x); g0z(z); } else { g0z(z); g0x(x); } if (m.k === 'G0') return; }
    state(m); if (m.k === 'TAP') { out.push(rd.text[m.line - 1].trim()); return; }
    if (m.k === 'C' || (S.c !== null && m.c !== S.c)) { out.push(`G0 Y${f4(m.c)} F${Math.round(m.k === 'C' && m.f > 5 ? m.f : 1800)}`); S.c = m.c; if (m.k === 'C') return; }
    S.c = m.c;
    if (m.k === 'G0' && m.w.length === 1) { if (m.w === 'x') g0x(m.x1); else g0z(m.z1); return; }
    if (S.x === null || S.z === null) { if (m.k === 'G0') { approach(m.x1, m.z1, ins); return; } approach(m.x0, m.z0, ins); }
    if (m.k === 'G0') { const dx = Math.abs(S.x - m.x1) > EPS, dz = Math.abs(S.z - m.z1) > EPS; if (dx || dz) out.push(`G0${dx ? ` X${f4(m.x1)}` : ''}${dz ? ` Z${f4(m.z1)}` : ''}`); }
    else if (m.k === 'G32') out.push(`G32 Z${f4(m.z1)} F${f4(m.f)}`);
    else out.push(`G1 X${f4(m.x1)} Z${f4(m.z1)} F${m.perRev ? f4(m.f) : Math.round(m.f)}`);
    S.x = m.x1; S.z = m.z1;
  };
  const pause = (m, t = m.text) => { state(m); const raw = (rd.text[m.line - 2] || '').trim(); if (/^\(@pause /.test(raw)) out.push(t === m.text ? raw : raw.replace(/ z=\S+/, '')); out.push(`M0 (${t})`); S.x = S.z = null; touched = touched || isMount(m); };
  let touched = true;
  const isMount = (m) => m.k === 'pause' && (m.info.what === 'tool' || (m.info.what === 'live' && !m.info.off));

  // ---- the head: mounted tool, spindle lock, centre
  const start = g.first >= 0 ? g.M[g.first] : g.M[0], idx = all.indexOf(start), before = all.slice(0, idx);
  const support = before.reduce((a, m) => (m.k === 'pause' && m.info.what === 'support' ? m.info.id || 'the centre' : m.k === 'pause' && m.info.what === 'tailout' ? null : a), (all.part && all.part.support) || null);
  if (support) warnings.push(`The tailstock centre (${support}) must be in and locked`);
  const title = `${g.name}${ok.dia || ok.len ? `, ${sayCorr(kind, add, inside)}` : ''}`, said = scope === 'from' ? `go on from ${title}` : scope === 'finish' ? `last pass of ${title}` : `once more ${title}`;
  out.push(`(${`${base}: ${said}`.replace(/[()]/g, '')})`);
  out.push(`(@part name=${base} d=${f4(B.d)} len=${f4(B.len)}${B.bore ? ` bore=${f4(B.bore)}` : ''} face=${f4(B.face)}${rd.material ? ` mat=${rd.material}` : ''}${support ? ` support=${support}` : ''})`);
  out.push(`(@rerun of=${base} op=${op} scope=${scope} dia=${f4(ok.dia)} len=${f4(ok.len)})`);
  for (const l of rd.text) if (/^\(@(corr|wear) /.test(l) && (scope === 'from' || new RegExp(`^\\(@(corr ${op}|wear ${g.tool}) `).test(l))) out.push(l);
  out.push('G21 G90 G18');
  const opTag = (q) => { out.push(`(@op ${(q.src >= 0 ? q.src : q.i) + 1} ${q.op || 'cut'} ${q.tool || '-'} ${q.name})`); };
  opTag(g);
  // The tool of an operation: a pause when another one is mounted, else only a line for the apps that says which one cuts now.
  let now = mounted, told = false;
  const need = (q) => {
    if (q.first < 0 || !q.tool || q.tool === '-') return; const cut = q.M[q.first], hist = all.slice(0, all.indexOf(cut)), m = hist.filter(isMount).pop(), raw = m && (rd.text[m.line - 2] || '').trim();
    // the same cutter from the front, from the side and at an angle: the id does not say how it stands now
    const ways = new Set(all.filter((z) => isMount(z) && z.info.id === q.tool).map((z) => `${z.info.pos}|${z.info.ang}`)).size;
    if (now === q.tool && (told || ways < 2)) { if (!told) out.push(/^\(@pause (tool|live) /.test(raw || '') ? raw.replace('@pause', '@mounted').replace(/ z=\S+/, '') : `(@mounted tool id=${q.tool})`); told = true; return; }
    if (S.x !== null) { g0x(-far); state({ ...cut, spin: false }); }
    const t = tools.find((k) => k.id === q.tool), ask = m && m.info.id === q.tool;
    if (ask) pause({ ...m, spin: false, perRev: cut.perRev }, !(m.info.z && q.kind !== 'face') ? m.text : t ? TEXT.tool(t, 0) : m.text.replace(/(touch) the raw face: type Z \S+?(?=[.,\s]|$)/i, '$1 the face').replace(/Z -[\d.]+/, 'Z 0'));
    else { state({ ...cut, spin: false }); out.push(`(@pause tool id=${q.tool}${t ? ` kind=${t.kind}` : ''})`, `M0 (${t && !q.live ? TEXT.tool(t, 0) : `Mount ${q.tool}. Touch the Ø, touch the face, then START`})`); S.x = S.z = null; touched = true; }
    now = q.tool; told = true;
  };
  const live = g.live; need(g);
  if (live && before.some((m) => m.k === 'pause' && m.info.what === 'lock')) { const firstLive = !G.some((q) => q.i < op && q.live); pause({ k: 'pause', line: 0, spin: false, perRev: false, info: {} }, firstLive && scope === 'from' ? 'Turn the Spindle Lock on and set C = 0, then START' : 'Turn the Spindle Lock on. C = 0 must be where it was, then START'); }
  if (live && all.some((m) => m.k === 'pause' && m.info.what === 'height')) { state({ ...start, spin: false }); out.push(`(@pause height y=${f4(start.y || 0)})`, `M0 (${TEXT.height(start.y || 0)})`); S.x = S.z = null; }

  // ---- the operation itself
  const M = g.M, plunge = scope === 'finish' && plungesOnly(g);
  let i0 = 0; if (g.first >= 0) i0 = scope === 'finish' && !['cutoff', 'live'].includes(kind) ? finishStart(g, cam) : g.first;
  if (g.first >= 0 && !plunge) for (const m of M.slice(g.head, i0)) if (m.k === 'C') { state(start); move(m, inside); } 
  if (g.first >= 0) for (const m of M.slice(0, g.first)) if (m.k === 'pause' && m.info.what === 'turn') pause(m);
  if (plunge) {                                                // all plunges straight to the bottom, no pecking: the slot is there already
    const Z = new Map(); for (const m of M.filter(isCut)) { const k = f4(m.z1), q = Z.get(k); if (!q || m.x1 > q.x1) Z.set(k, m); }
    const safe = Math.min(...M.slice(g.head).filter((m) => m.k === 'G0' && moves(m)).map((m) => m.x1).filter((x) => x > -far + 1), M[g.first].x0, ok.len > 0 ? -(B.d / 2 + 1) : 0);
    for (const m of Z.values()) { if (S.x === null) { arrive(m, false, m.z1); state(m); g0z(m.z1); g0x(safe); } else { g0x(safe); g0z(m.z1); } if (!(ok.len > 0)) g0x(Math.max(safe, m.x1 + ok.dia / 2 - 0.3)); move({ ...m, k: 'G1', w: 'xz' }, false); g0x(safe); }
  } else if (g.first >= 0) {
    // a groove that moves towards the chuck meets the shoulder beside it: near the part it goes with the feed, never rapid
    const slow = kind === 'groove' && ok.len > 0, feed = M[g.first].f, near = (m) => (slow && m.k === 'G0' && m.x1 > -(B.d / 2 + 1) ? { ...m, k: 'G1', f: feed } : m), a = M[i0];
    if (!a.live) arrive(a, inside, a.z0); state(a); if (slow) { approach(-(B.d / 2 + 1), a.z0, false); move({ ...a, k: 'G1', x0: S.x, x1: a.x0, z1: a.z0, w: 'xz' }, false); } else approach(a.x0, a.z0, inside);
    for (const m of M.slice(i0)) m.k === 'pause' ? pause(m) : move(near(m), inside);
  }
  else for (const m of M) m.k === 'pause' ? pause(m) : move(m, false);   // tailstock work: the same pauses again
  if (scope === 'from') {
    for (const q of G.filter((q) => q.i > op)) {
      opTag(q); const own = q.first >= 0 && q.M.slice(0, q.first).filter(isMount).pop(); if (own) { now = own.info.id; told = true; } else need(q); const again = q.kind === 'thread'; if (again) warnings.push('A thread comes later: if it was already cut, the part must not have moved in the chuck');
      for (const m of q.M) m.k === 'pause' ? pause(m) : move(m, q.inside);
    }
  }
  if (S.x !== null && S.z !== null) { if (inside && scope !== 'from') { if (S.z > 0) { g0x(S.x + 0.3); g0z(front); } g0z(-Math.max(2, (machine.toolChange && machine.toolChange.z) ?? 60)); } if (g.live || scope !== 'from' || S.x > -(B.d / 2 + 1)) g0x(-(scope === 'from' ? B.d / 2 + 1 : far)); }
  out.push('M5', 'M2');
  /* the ELS takes only letters, digits, - and _ in names */ const tail = `_${scope === 'from' ? 'from' : 'op'}${op + 1}`, nm = String(base).replace(/_(op|from)\d+$/, '').slice(0, 31 - tail.length) + tail;
  return { name: nm, text: out.join('\n') + '\n', note: said, warnings: [...new Set(warnings)], error: null, ask: Math.abs(add.dia) > CORR_ASK + EPS || Math.abs(add.len) > CORR_ASK + EPS ? 'big' : null,
    before: (done) => stateBefore(src.text, done ?? op, { after: done !== undefined || scope === 'finish', tools, machine }) };   // done: last operation that was finished, when the whole program has run
}
