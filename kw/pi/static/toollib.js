// Library of standard tools and inserts: which insert fits which holder, what a code on the box means, and how a library entry
// becomes one of my tools. No DOM. Data: data/tool-library.json and data/insert-library.json, made by data/make-library.mjs.
//
//   readCode('SCLCR 1212F09')      -> { type: 'holder'|'bar'|'insert'|'threadinsert'|'threadholder'|'groove'|'brazed'|'hss', ok, parts: [[code, meaning]], item?, size?, insert?, seat? }
//   seatOf(tool)                   -> 'CC09T3' | 'ER16' | 'MG200' | null       (tool.seat, or read from its holder or insert)
//   insertsFor(tool, material)     -> [{ insert, ok, why }]                    only inserts that fit the seat; good ones for the material first
//   useInsert(tool, insert)        -> the fields that change in the tool
//   makeTool(item, size, { insert, hand, noseR, pitch }) -> a tool for My tools
//   LIB.tools, LIB.inserts, JOBS, GROUPS_OF(material)
import TOOLS from './data/tool-library.json' with { type: 'json' };
import INSERTS from './data/insert-library.json' with { type: 'json' };

export const LIB = { tools: TOOLS.items, inserts: INSERTS.items, sources: TOOLS.sources };
export const JOBS = { turn: 'Turn and face', finish: 'Finish', copy: 'Copy a shape', face: 'Only the face', bore: 'Bore', groove: 'Groove', part: 'Part off', thread: 'Thread outside', threadin: 'Thread inside', chamfer: 'Chamfer' };
export const ISO_GROUP = { P: 'steel', M: 'stainless', K: 'cast iron', N: 'aluminium, brass, plastic' };
const FORM = { C: ['80° rhombus', 80], D: ['55° rhombus', 55], V: ['35° rhombus', 35], T: ['triangle', 60], S: ['square', 90], W: ['80° trigon', 80], K: ['55° parallelogram', 55], R: ['round', 0] };
export const epsOf = (form) => (FORM[form] || ['', 80])[1];
export const formName = (form) => ({ E: 'threading insert', G: 'grooving insert' }[form] || (FORM[form] || ['insert'])[0]);
const CLEAR = { N: 0, B: 5, C: 7, P: 11, E: 20, D: 15, A: 3, F: 25, G: 30 };
const KAPPA = { L: ['95°, turns and faces', 95], J: ['93°, turns up to a shoulder', 93], V: ['72.5°, neutral', 72.5], N: ['62.5°, neutral', 62.5], D: ['45°, neutral', 45], S: ['45°, bent', 45], G: ['90°, straight', 90], F: ['90°, for facing', 90], K: ['75°, for facing', 75], R: ['75°', 75], M: ['50°, neutral', 50], U: ['93°, back boring', 93], Q: ['107.5°', 107.5], P: ['117.5°', 117.5], A: ['90°, straight', 90], B: ['75°, straight', 75], T: ['60°', 60], H: ['107.5°', 107.5], X: ['special', 93] };
const CLAMP = { S: 'screw through the insert', M: 'clamp and pin', D: 'double clamp', P: 'lever', C: 'clamp from above', W: 'wedge clamp', T: 'pin' };
const HANDS = { R: 'right hand', L: 'left hand', N: 'neutral' };
const LEN = { A: 32, B: 40, C: 50, D: 60, E: 70, F: 80, G: 90, H: 100, J: 110, K: 125, L: 140, M: 150, N: 160, P: 170, Q: 180, R: 200, S: 250, T: 300, U: 350, V: 400, W: 450, Y: 500 };
export const ICS = { C: { '03': 3.97, '04': 4.76, '06': 6.35, '08': 7.94, '09': 9.525, 12: 12.7, 16: 15.875 }, D: { '07': 6.35, 11: 9.525, 15: 12.7 }, V: { '08': 4.76, 11: 6.35, 13: 7.94, 16: 9.525, 22: 12.7 }, T: { '06': 3.97, '08': 4.76, '09': 5.56, 11: 6.35, 16: 9.525, 22: 12.7 }, S: { '06': 6.35, '09': 9.525, 12: 12.7 }, W: { '02': 3.97, '04': 6.35, '06': 9.525, '08': 12.7 }, K: { 16: 9.525 }, R: { '06': 6, '08': 8, 10: 10, 12: 12 } };
const THICK = { '01': 1.59, T1: 1.98, '02': 2.38, T2: 2.78, '03': 3.18, T3: 3.97, '04': 4.76, '05': 5.56, '06': 6.35 };
// the usual thickness when a holder code names only the length: SCLCR 1212F09 takes CC 09T3
const USUAL = { CC: { '06': '02', '09': 'T3', 12: '04' }, DC: { '07': '02', 11: 'T3' }, VC: { 11: '03', 16: '04' }, VB: { 11: '03', 16: '04' }, TC: { '09': '02', 11: '02', 16: 'T3' }, TP: { '08': '02', 11: '03', 16: '04' }, SC: { '09': 'T3', 12: '04' }, WC: { '04': '02', '06': 'T3' }, CN: { '09': '03', 12: '04' }, DN: { 11: '04', 15: '04' }, WN: { '06': '04', '08': '04' }, TN: { 16: '04' }, VN: { 16: '04' }, SN: { '09': '03', 12: '04' } };
const seatFor = (form, clear, len) => { const t = (USUAL[form + clear] || {})[len]; return t ? `${form}${clear}${len}${t}` : `${form}${clear}${len}`; };
const mm = (v) => String(Math.round(v * 1000) / 1000);
const isoBar = (s) => /^[SACEB](\d{2})/.exec(s);

export function readCode(text) {
  const s = String(text || '').toUpperCase().replace(/Ø/g, '').replace(/,/g, '.').trim(), c = s.replace(/[\s_/]+/g, ''); let m;
  if (!c) return { type: null, ok: false, parts: [], why: '' };
  const find = (id, size, test) => { const item = LIB.tools.find((t) => t.id === id), L = item && item.shanks[size]; return { item: item || null, shank: L ? L.find(test) || L[0] : null, exact: !!(L && L.find(test)) }; };
  // boring bar: S12K-SCLCR06 (ISO 6261)
  if ((m = c.match(/^([SACEB])(\d{2})([A-Z])-?([SMPCDW])([CDVTSWKR])([A-Z])([NBCPE])([RL])-?(\d{2})/))) {
    const [, mat, d, l, cl, f, k, n, hand, z] = m, q = find(`S-${cl}${f}${k}${n}R`, String(+d), (x) => x.seat.slice(2, 4) === z), seat = seatFor(f, n, z), K = KAPPA[k] || ['', 93];
    return { type: 'bar', ok: true, code: `${mat}${d}${l}-${cl}${f}${k}${n}${hand}${z}`, seat, hand, kappa: K[1], form: f, bar: +d, l: LEN[l], item: q.item, size: String(+d), shank: q.exact ? q.shank : null,
      parts: [[mat, { S: 'steel bar', A: 'steel bar with coolant', C: 'carbide bar', E: 'carbide bar with coolant', B: 'anti-vibration bar' }[mat]], [d, `bar Ø ${+d} mm`], [l, `${LEN[l] || '?'} mm long`], [cl, CLAMP[cl] || 'clamp'], [f, FORM[f] ? FORM[f][0] : f], [k, K[0]], [n, `clearance ${CLEAR[n] ?? '?'}°`], [hand, HANDS[hand]], [z, `insert ${seat}`]] };
  }
  // outside holder: SCLCR1212F09 (ISO 5608)
  if ((m = c.match(/^([SMPCDWT])([CDVTSWKR])([A-Z])([NBCPE])([RLN])(\d{2})(\d{2})([A-Z])?-?(\d{2})/))) {
    const [, cl, f, k, n, hand, h, b, l, z] = m, sym = hand === 'N' ? 'N' : 'R', q = find(`${cl}${f}${k}${n}${sym}`, String(+h), (x) => x.seat.slice(2, 4) === z), seat = seatFor(f, n, z), K = KAPPA[k] || ['', 93];
    return { type: 'holder', ok: true, code: `${cl}${f}${k}${n}${hand} ${h}${b}${l || ''}${z}`, seat, hand, kappa: K[1], form: f, h: +h, b: +b, l: LEN[l], item: q.item, size: String(+h), shank: q.exact ? q.shank : null,
      parts: [[cl, CLAMP[cl] || 'clamp'], [f, FORM[f] ? FORM[f][0] : f], [k, K[0]], [n, `clearance ${CLEAR[n] ?? '?'}°`], [hand, HANDS[hand]], [`${h}${b}`, `shank ${+h} × ${+b} mm`], l ? [l, `${LEN[l] || '?'} mm long`] : null, [z, `insert ${seat}`]].filter(Boolean) };
  }
  // threading insert: 16ER 1.5 ISO, 16IR AG60
  if ((m = c.match(/^(\d{2})(E|I)(R|L)-?(?:(AG|A|G|N)(55|60)?|(\d+(?:\.\d+)?)(ISO|UN|W|NPT)?)/))) {
    const [, z, side, hand, p, deg, num, prof] = m, seat = `${side}R${z}`; let ins = null, pitch = null, ang = 60;
    if (p) { ang = deg === '55' ? 55 : 60; ins = LIB.inserts.find((i) => i.seat === seat && i.code.endsWith(` ${p}${deg || 60}`)); pitch = ins ? ins.pitch : { A: [0.5, 1.5], AG: [0.5, 3], G: [1.75, 3], N: [3.5, 5] }[p]; }
    else { let v = Number(num); if (prof !== 'UN' && prof !== 'W' && prof !== 'NPT' && !/\./.test(num) && v >= 25) v /= 100; if (prof === 'UN' || prof === 'W' || prof === 'NPT') { v = 25.4 / v; ang = prof === 'W' ? 55 : 60; } pitch = [v, v]; ins = prof === 'ISO' || !prof ? LIB.inserts.find((i) => i.seat === seat && !i.sharp && Math.abs(i.pitch[0] - v) < 1e-6) : null; }
    if (!pitch || !(pitch[0] > 0)) return { type: 'threadinsert', ok: false, parts: [], why: 'The pitch is missing: 16ER 1.5 ISO or 16ER AG60' };
    const x = ins || { code: s, kind: 'thread', form: 'E', side, seat, ic: ICS.T[z] || 9.525, ang, pitch, sharp: !!p, r: 0.1, groups: ['P', 'M', 'K', 'N'], coated: true, own: true };
    return { type: 'threadinsert', ok: true, code: x.code, seat, hand, insert: x, parts: [[z, `size ${z}, inscribed circle ${mm(x.ic)} mm`], [side, side === 'E' ? 'outside thread' : 'inside thread'], [hand, HANDS[hand]], p ? [`${p}${deg || 60}`, `${ang}° sharp tip, pitch ${mm(pitch[0])} to ${mm(pitch[1])} mm`] : [`${num} ${prof || 'ISO'}`, `full form, only pitch ${mm(pitch[0])} mm`]] };
  }
  // threading holder: SER 1212H16, SIR 0010K11
  if ((m = c.match(/^S(E|I)(R|L)-?(\d{2})(\d{2})([A-Z])(\d{2})/))) {
    const [, side, hand, h, b, l, z] = m, id = side === 'E' ? 'SER' : 'SIR', size = String(+(side === 'E' ? h : b)), q = find(id, size, (x) => x.seat === `${side}R${z}`);
    return { type: 'threadholder', ok: true, code: `S${side}${hand} ${h}${b}${l}${z}`, seat: `${side}R${z}`, hand, item: LIB.tools.find((t) => t.id === id), size, shank: q.exact ? q.shank : null, b: +b, h: +h || +b, bar: side === 'I' ? +b : undefined, l: LEN[l], kappa: 90, form: 'E',
      parts: [[`S${side}${hand}`, `${side === 'E' ? 'outside' : 'inside'} threading, ${HANDS[hand]}`], [h + b, side === 'E' ? `shank ${+h} × ${+b} mm` : `bar Ø ${+b} mm`], [l, `${LEN[l] || '?'} mm long`], [z, `insert ${z}${side}R`]] };
  }
  // grooving holder and insert: MGEHR 1212-2, MGIVR 2016-3, MGMN 200
  if ((m = c.match(/^MG(E|I)[HV](R|L)(\d{2})(\d{2})(?:[A-Z])?-?(\d(?:\.\d)?)/))) {
    const [, side, hand, h, b, w] = m, id = side === 'E' ? 'MGEHR' : 'MGIVR', size = String(+(side === 'E' ? h : b)), q = find(id, size, (x) => x.width === +w), seat = `MG${Math.round(+w * 100)}`;
    return { type: 'groove', ok: true, code: `MG${side}${side === 'E' ? 'H' : 'V'}${hand} ${h}${b}-${w}`, seat, hand, width: +w, item: LIB.tools.find((t) => t.id === id), size, shank: q.exact ? q.shank : null, h: +h, b: +b, kappa: 90, form: 'G',
      parts: [['MG', 'for MGMN inserts'], [side, side === 'E' ? 'outside' : 'inside a hole'], [hand, HANDS[hand]], [h + b, side === 'E' ? `shank ${+h} × ${+b} mm` : `bar Ø ${+b} mm`], [w, `blade ${w} mm wide`]] };
  }
  if ((m = c.match(/^(MGMN|MGGN)-?(\d{3})/))) { const x = LIB.inserts.find((i) => i.code === `${m[1]} ${m[2]}`), w = m[2] / 100; return { type: 'insert', ok: true, code: `${m[1]} ${m[2]}`, seat: `MG${m[2]}`, insert: x || { code: `${m[1]} ${m[2]}`, kind: 'groove', form: 'G', seat: `MG${m[2]}`, width: w, r: 0.2, groups: ['P', 'M', 'K'], coated: true, own: true }, parts: [[m[1], 'grooving and parting insert, two edges'], [m[2], `${mm(w)} mm wide`]] }; }
  // turning insert: CCMT 09T304 (ISO 1832)
  if ((m = c.match(/^([CDVTSWKR])([NBCPEDAFG])([A-Z])([A-Z])-?(\d{2})([T\d]\d)(\d{2})(?:[-.]?([A-Z0-9-]+))?$/))) {
    const [, f, n, tol, typ, z, t, r, br] = m, seat = `${f}${n}${z}${t}`, ground = /[EGHCF]/.test(tol), L = LIB.inserts.filter((i) => i.code === `${f}${n}${tol}${typ} ${z}${t}${r}`), x = L.find((i) => i.breaker === 'medium') || L[0];
    const ins = x || { code: `${f}${n}${tol}${typ} ${z}${t}${r}`, kind: 'turn', form: f, clear: CLEAR[n], ground, seat, ic: (ICS[f] || {})[z] || 9.525, t: THICK[t], r: +r / 10, groups: ground ? ['N'] : ['P', 'M', 'K'], coated: !ground, own: true };
    return { type: 'insert', ok: true, code: ins.code, seat, insert: ins, parts: [[f, FORM[f][0]], [n, `clearance ${CLEAR[n] ?? '?'}°${n === 'N' ? ', two sides' : ''}`], [tol, ground ? 'ground, sharp edges' : 'pressed, for general work'], [typ, /[MGTXWA]/.test(typ) ? `${/[TWMGA]/.test(typ) ? 'hole for a screw or a pin' : 'special'}${/[MGT]/.test(typ) ? ', chipbreaker' : ''}` : typ], [z, `size ${z}, inscribed circle ${mm(ins.ic)} mm`], [t, `${THICK[t] || '?'} mm thick`], [r, `nose radius ${mm(+r / 10)} mm`], br ? [br, 'chipbreaker or grade of the maker'] : null].filter(Boolean) };
  }
  // brazed: ISO 6 R 1212, DIN 4980 R 1212; HSS: DIN 4951 R 12x12
  const size = c.match(/([RLN])?-?(\d{2})(?:X|×)?(\d{2})(?:[A-Z]\d{2})?$/i);
  if ((m = c.match(/^ISO0?(\d{1,2}?)(?=[RLN]|$|\d{4})/)) || (m = c.match(/^DIN(\d{4})/))) {
    const item = /^ISO/.test(c) ? LIB.tools.find((t) => t.iso === +m[1]) : LIB.tools.find((t) => t.din === +m[1] || (t.id === 'BLANK' && +m[1] === 4964)), rest = c.slice(m[0].length), z = rest.match(/(\d{2})X?(\d{2})/);
    if (!item) return { type: /^ISO/.test(c) ? 'brazed' : 'hss', ok: false, parts: [], why: `${s}: not in the library` };
    const h = z ? String(+z[1]) : item.shanks['12'] ? '12' : Object.keys(item.shanks)[0], hand = (rest.match(/^[-]?([RLN])/) || [, item.hand])[1]; void size;
    return { type: item.group, ok: true, code: `${item.id.replace(/(\D)(\d)/, '$1 $2')} ${hand}${z ? ` ${z[1]}${z[2]}` : ''}`, item, size: h, hand, shank: item.shanks[h] ? item.shanks[h][0] : null, kappa: item.kappa,
      parts: [[item.std, item.name.toLowerCase()], [hand, HANDS[hand]], z ? [z[1] + z[2], `shank ${+z[1]} × ${+z[2]} mm`] : null, ['', item.say]].filter(Boolean) };
  }
  return { type: null, ok: false, parts: [], why: 'I do not know this code. Examples: SCLCR 1212F09, S10K-SCLCR06, CCMT 09T304, 16ER AG60, MGEHR 1212-2, ISO 6 R 1212, DIN 4951' };
}

// ------------------------------------------------------------------ holder <-> insert
export function seatOf(t) {
  if (!t) return null; if (t.seat) return t.seat; if (t.kind === 'mill' || t.kind === 'drill' || t.slot === 'tail') return null;
  const h = readCode(String(t.holder || '').split(/[(,]/)[0]); if (h.ok && h.seat) return h.seat;
  const i = readCode(String(t.insert || '').split(/[(,]/)[0]); return i.ok ? i.seat || null : null;
}
export const fits = (t, ins) => !!ins && ins.seat === seatOf(t);
export const GROUPS_OF = (m) => { if (!m) return []; const g = String(m.iso || m.group || '').toUpperCase()[0]; return ISO_GROUP[g] ? [g] : /alum|brass|bronze|copper|pom|pa6|pa4|plastic|abs|peek/i.test(`${m.id} ${m.name}`) ? ['N'] : /cast|gg|gjl/i.test(`${m.id} ${m.name}`) ? ['K'] : /stainless|1\.4|a2|316|304/i.test(`${m.id} ${m.name}`) ? ['M'] : ['P']; };
export function whyNot(ins, group) {
  if (!group || ins.groups.includes(group)) return '';
  if (ins.groups[0] === 'N') return 'sharp edge breaks in this'; if (group === 'N') return 'aluminium sticks to it'; return `not made for ${ISO_GROUP[group]}`;
}
export function insertsFor(t, material = null, { pitch = 0 } = {}) {
  const seat = seatOf(t), g = GROUPS_OF(material)[0]; if (!seat) return [];
  const rank = { medium: 0, finishing: 1, aluminium: 0, roughing: 2 };
  return LIB.inserts.filter((i) => i.seat === seat).map((insert) => { const p = pitch && insert.pitch && (pitch < insert.pitch[0] - 1e-6 || pitch > insert.pitch[1] + 1e-6) ? `not for pitch ${mm(pitch)}` : '', why = whyNot(insert, g) || p; return { insert, ok: !why, why }; })
    .sort((a, b) => (b.ok - a.ok) || (rank[a.insert.breaker] ?? 0) - (rank[b.insert.breaker] ?? 0) || (a.insert.sharp ? 0 : 1) - (b.insert.sharp ? 0 : 1) || (b.insert.ang || 0) - (a.insert.ang || 0) || (a.insert.sharp && b.insert.sharp && a.insert.pitch ? (b.insert.pitch[1] - b.insert.pitch[0]) - (a.insert.pitch[1] - a.insert.pitch[0]) : 0) || (a.insert.r || 0) - (b.insert.r || 0));
}
export function sayInsert(i) {
  if (i.kind === 'thread') return i.sharp ? `${i.ang}°, pitch ${mm(i.pitch[0])} to ${mm(i.pitch[1])}` : `full form, pitch ${mm(i.pitch[0])}`;
  if (i.kind === 'groove') return `${mm(i.width)} wide${i.breaker === 'aluminium' ? ', aluminium, sharp' : ''}`;
  return `R ${mm(i.r)}, ${i.breaker ? (i.breaker === 'aluminium' ? 'aluminium, polished' : i.breaker) : i.ground ? 'ground' : 'general'}`;
}
// the smallest depth that still cuts: about the nose radius with a medium breaker, much less with a ground sharp edge
export const minDepth = (i) => (i.kind !== 'turn' ? 0 : i.ground ? Math.max(0.05, i.ap ? i.ap[0] : 0.05) : i.ap ? Math.max(i.ap[0], i.breaker === 'finishing' ? i.r / 2 : i.breaker === 'medium' ? i.r * 0.75 : i.r) : i.r);
export function useInsert(t, i) {
  const o = { insert: i.code, seat: i.seat, groups: i.groups, coated: i.coated, grade: `${i.groups.join(' ')}, ${i.coated ? 'coated' : 'uncoated'}`, geo: { ...(t.geo || {}), form: i.form, ic: i.ic }, ins: { f: i.f, ap: i.ap, breaker: i.breaker, ground: i.ground, pitch: i.pitch, assumed: i.assumed } };
  if (i.kind === 'thread') Object.assign(o, { sharp: i.sharp, noseR: i.r, angle: i.ang }); else if (i.kind === 'groove') Object.assign(o, { width: i.width, noseR: undefined }); else Object.assign(o, { noseR: i.r, minAp: Math.round(minDepth(i) * 100) / 100 });
  if (i.kind === 'turn') o.geo.eps = epsOf(i.form);
  return o;
}
// ------------------------------------------------------------------ library entry -> my tool
const KNAME = { turn: 'Turning tool', bore: 'Boring bar', thread: 'Threading', groove: 'Grooving' };
export function makeTool(item, shank, { insert = null, hand = null, noseR = null } = {}) {
  const s = shank, H = item.hand === 'N' ? 'N' : hand || item.hand, bar = s.bar || (item.inside ? s.b : 0), code = H === 'L' ? s.code.replace(/^((?:S\d\d[A-Z]-)?[A-Z]{4})R/, '$1L').replace(/^(SE|SI|MGEH|MGIV)R/, '$1L').replace(/ R /, ' L ') : s.code;
  const t = { slot: 'post', kind: item.kind, material: item.group === 'hss' ? 'hss' : 'carbide', lib: item.id, holder: code, insert: '-', hand: H, geo: { form: item.form, kappa: item.kappa, eps: item.eps || epsOf(item.form), shape: item.shape, shank: s.b || s.bar, f: s.f, group: item.group } };
  if (item.inside || item.kind === 'bore') Object.assign(t, { dia: bar, minD: s.minD, reach: s.reach || Math.round(4 * bar) }); if (item.kind === 'thread') t.inside = !!item.inside; else if (item.inside && item.kind !== 'bore') t.inside = true;
  if (item.kind === 'groove') Object.assign(t, { width: s.width, reach: s.reach });
  if (item.group === 'brazed') Object.assign(t, { grade: 'brazed, P25 / P30', brazed: true, groups: ['P', 'K'] }); if (item.group === 'hss') t.grade = 'HSS-E';
  if (s.assumed) t.assumed = true;
  if (insert) Object.assign(t, useInsert({ ...t, seat: s.seat }, insert)); else if (s.seat) t.seat = s.seat; else if (item.kind !== 'groove') t.noseR = noseR ?? (item.group === 'brazed' ? 0.4 : 0.5);
  t.name = item.group === 'insert' ? `${KNAME[item.kind]}${item.kind === 'bore' ? ` ${bar} mm` : item.kind === 'groove' ? ` ${mm(s.width)} mm` : item.kind === 'thread' ? (item.inside ? ' inside' : ' outside') : ''} ${item.kind === 'thread' ? `${insert ? insert.ang : 60}°` : item.kind === 'groove' ? '' : item.id.replace(/^S-/, '')}`.trim() : `${item.group === 'hss' ? 'HSS ' : ''}${item.name.replace(/^./, (c) => (item.group === 'hss' ? c.toLowerCase() : c))}${item.iso ? ` ISO ${item.iso}` : ''}`;
  return JSON.parse(JSON.stringify(t));
}
