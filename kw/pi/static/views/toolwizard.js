// ADD A TOOL: one question per page, with pictures. 1 kind, 2 job, 3 shank, 4 the tool from the library, 5 insert or tip and the summary.
// Also the insert picker: tap the insert of a holder, see only inserts that fit its seat, tap one, done.
//   toolWizard(app, { slot }) -> { tool, mount } | null      pickInsert(app, tool) -> true when the tool has changed
import { h, clear, fmt, sheet, textInput, toast, confirmBox, undoToast } from '../ui.js';
import { toolIcon } from '../tooldraw.js';
import { geoIcon, insertIcon, geoShape } from '../toolgeo.js';
import { LIB, JOBS, ISO_GROUP, readCode, seatOf, insertsFor, useInsert, sayInsert, makeTool, GROUPS_OF, minDepth, formName, whyNot } from '../toollib.js';
import { cutting } from '../cutting.js';
import { numpad, clean, matName, put } from './create.js';
import { pickThreadTool } from './threadpick.js';
import { tapTool } from '../tapdie.js';

const canvas = (w, hh, draw) => { const cv = h('canvas', { style: { width: `${w}px`, height: `${hh}px` } }); requestAnimationFrame(() => { try { draw(cv); } catch (e) { console.warn('picture', e); } }); return cv; };
export const toolPicture = (t, w, hh, opts = {}) => canvas(w, hh, (cv) => (geoShape(t) ? geoIcon(cv, t, opts) : toolIcon(cv, t, opts)));
export const insertPicture = (i, w, hh) => canvas(w, hh, (cv) => insertIcon(cv, i));
const workMat = (app) => app.material(app.workMaterial || (app.program && app.program.material) || 'c45');
export const insertOf = (t) => { const c = readCode(t && t.insert); return c.ok && c.insert ? { ...c.insert, ...(LIB.inserts.find((i) => i.code === c.insert.code && (!t.ins || !t.ins.breaker || i.breaker === t.ins.breaker)) || {}) } : null; };

// ------------------------------------------------------------------ inserts
export function chooseInsert(app, t, { material = workMat(app) } = {}) {
  return new Promise((resolve) => {
    const seat = seatOf(t), box = h('div.w-ins'), now = insertOf(t); let g = GROUPS_OF(material)[0] || 'P', out = null, br = 'all';
    const done = (v) => { out = v; close(); };
    const paint = () => {
      const L = insertsFor(t, { iso: g }), kinds = [...new Set(L.map((q) => q.insert.breaker).filter(Boolean))], show = L.filter((q) => br === 'all' || q.insert.breaker === br);
      clear(box).append(h('div.w-bar', {}, h('span.label', {}, 'for'), h('div.p-seg', {}, Object.entries(ISO_GROUP).map(([k, l]) => h('button' + (k === g ? '.on' : ''), { onclick: () => { g = k; paint(); } }, l.split(',')[0]))), kinds.length > 1 ? h('div.p-seg', {}, ['all', ...kinds].map((k) => h('button' + (k === br ? '.on' : ''), { onclick: () => { br = k; paint(); } }, k))) : null),
        show.length ? h('div.w-cards.scroll', {}, show.map(({ insert: i, ok, why }) => h('button.w-card' + (ok ? '' : '.no') + (now && now.code === i.code && (!i.breaker || !t.ins || t.ins.breaker === i.breaker) ? '.on' : ''), { onclick: () => done(i) }, insertPicture(i, 150, 84), h('b', {}, i.code), h('span', {}, sayInsert(i)), h('i', {}, why || (i.ap ? `${fmt(i.ap[0])} to ${fmt(i.ap[1])} deep` : i.assumed ? 'check on the box' : i.kind === 'thread' ? (i.sharp ? 'sharp tip' : 'cuts the crest too') : i.coated ? 'coated' : ''))))) : h('div.empty', {}, seat ? 'No standard insert for this seat in the library. Type its code.' : 'I do not know the seat of this holder. Type the code of the insert.'),
        h('div.row.end', {}, h('button.big', { onclick: async () => { const i = await otherInsert(t); if (i) done(i); } }, 'OTHER INSERT')));
    };
    const close = sheet({ title: 'Which insert?', sub: seat ? `they fit ${t.holder || t.name}` : t.holder || t.name, width: 1130, body: () => { paint(); return box; }, onClose: () => resolve(out) });
  });
}
async function otherInsert(t) {
  const s = await textInput({ title: 'The code on the box, or only the nose radius', placeholder: t.kind === 'thread' ? '16ER AG60' : 'CCMT 09T304  or  0.4' }); if (!s) return null;
  if (/^\d?[.,]?\d+$/.test(s) && Number(s.replace(',', '.')) <= 3) { const r = Number(s.replace(',', '.')), own = insertOf(t); return { code: `R ${fmt(r)}`, kind: t.kind === 'groove' ? 'groove' : t.kind === 'thread' ? 'thread' : 'turn', form: (t.geo && t.geo.form) || (own && own.form) || 'C', seat: seatOf(t), ic: (t.geo && t.geo.ic) || (own && own.ic) || 9.525, r, sharp: true, ang: 60, width: t.width, groups: ['P', 'M', 'K', 'N'], coated: true, own: true }; }
  const c = readCode(s); if (!c.ok || !c.insert) { toast(c.why || 'That is a holder, not an insert', 'warn', 5000); return null; }
  const seat = seatOf(t); if (seat && c.seat !== seat && !(await confirmBox({ title: `${c.code} does not fit`, text: `The holder ${t.holder || ''} takes ${seat}. Use it anyway?`, ok: 'USE IT' }))) return null;
  return c.insert;
}
// tap on the insert of a tool in My tools. Wear and touch-off belong to the old insert.
export async function pickInsert(app, t, save) {
  const i = await chooseInsert(app, t); if (!i) return false; const was = clean(t), worn = Number(t.wearX) || Number(t.wearZ);
  if (insertOf(t) && insertOf(t).code === i.code && t.ins && t.ins.breaker === i.breaker && !worn) return false;
  const reset = worn ? await confirmBox({ title: 'A fresh edge?', text: `The wear of this tool is Ø ${fmt(t.wearX || 0, 3)}, Z ${fmt(t.wearZ || 0, 3)}. It belonged to the old insert.`, ok: 'SET WEAR TO 0', cancel: 'KEEP IT' }) : false;
  const keepSeat = seatOf(t); Object.assign(t, JSON.parse(JSON.stringify(useInsert(t, i)))); if (keepSeat) t.seat = keepSeat; if (!was.geo && !(t.geo && t.geo.kappa)) { const c = readCode(String(t.holder || '').split(/[(,]/)[0]); if (c.ok) t.geo = { ...t.geo, kappa: c.kappa, shank: c.b || c.bar || 12, ...(c.shank ? { f: c.shank.f } : {}) }; else delete t.geo; }
  if (reset) { delete t.wearX; delete t.wearZ; } if (t.offX !== undefined || t.offZ !== undefined) { delete t.offX; delete t.offZ; t.retouch = true; } delete t.example; for (const k of Object.keys(t)) if (t[k] === undefined) delete t[k];
  await save(); undoToast(`${i.code}${t.retouch ? '. Touch the tool off again' : ''}`, () => { for (const k of Object.keys(t)) delete t[k]; Object.assign(t, was); save(); }); return true;
}

// ------------------------------------------------------------------ the wizard
const KINDS = [['insert', 'Changeable insert', 'one screw, a new edge in a minute', () => LIB.tools.find((q) => q.id === 'SCLCR')], ['brazed', 'Brazed carbide', 'ISO 1 to ISO 10, ground when it is blunt', () => LIB.tools.find((q) => q.id === 'ISO6')], ['hss', 'HSS', 'DIN shapes, or a blank you grind', () => LIB.tools.find((q) => q.id === 'BLANK')], ['tail', 'Tailstock tool', 'drill, reamer, tap, die, centre'], ['live', 'Cutter for the live tool', 'end mill or drill']];
const LIVE = [['End mill', 'mill', [3, 4, 5, 6, 8, 10]], ['Drill', 'drill', [2, 2.5, 3.3, 4.2, 5, 6]]], TAIL = [['Drill', 'drill', [5, 6.8, 8.5, 10, 12, 14]], ['Centre drill', 'centredrill', [1.6, 2, 2.5, 3.15, 4]], ['Reamer', 'reamer', [6, 8, 10, 12]], ['Tap', 'tap', [8]], ['Die', 'die', [8]], ['End mill', 'endmill', [6, 8, 10, 12, 16]], ['Live centre', 'livecentre', null], ['Dead centre', 'deadcentre', null]];
const firstShank = (it, s) => (it.shanks[s] || it.shanks[Object.keys(it.shanks).at(-1)])[0], bars = (job) => job === 'bore' || job === 'threadin';
const SOLID_SAMPLE = (it, s) => { const q = makeTool(it, firstShank(it, s)); return q; };

// end of the shank to one scale, with the size that is asked: height of a square shank or the Ø of a boring bar
function sizePic(mm, bar) {
  const k = 9, q = mm * k, cx = 100, cy = 88, x0 = cx - q / 2, x1 = cx + q / 2, y0 = cy - q / 2, y1 = cy + q / 2, X = bar ? x1 + 26 : x1 + 26, id = `sz${mm}${bar ? 'b' : 's'}`;
  const arrow = (y, d) => `<path d="M${X} ${y}l-7 ${d * 13}h14z" fill="currentColor"/>`;
  return h('div.w-spic', { html: `<svg viewBox="0 0 260 176" width="260" height="176"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#C9D3DD"/><stop offset="1" stop-color="#7C8894"/></linearGradient></defs>
    ${bar ? `<circle cx="${cx}" cy="${cy}" r="${q / 2}" fill="url(#${id})" stroke="currentColor" stroke-width="2"/>` : `<rect x="${x0}" y="${y0}" width="${q}" height="${q}" rx="4" fill="url(#${id})" stroke="currentColor" stroke-width="2"/>`}
    <path d="M${bar ? cx : x1} ${y0}H${X + 10}M${bar ? cx : x1} ${y1}H${X + 10}M${X} ${y0}V${y1}" stroke="currentColor" stroke-width="2" fill="none"/>${arrow(y0, 1)}${arrow(y1, -1)}
    <text x="${X + 14}" y="${cy + 10}" font-size="30" font-weight="700" fill="currentColor">${mm}</text></svg>` });
}
export function toolWizard(app, { slot = 'post' } = {}) {
  return new Promise((resolve) => {
    const W = { page: slot === 'tail' ? 2 : 1, kind: slot === 'tail' ? 'tail' : null, job: null, shank: '12', item: null, size: null, insert: null, hand: 'R', noseR: null, group: GROUPS_OF(workMat(app))[0] || 'P', name: null, read: null, tool: null };
    let out = null; const box = h('div.w-wiz'), hist = [], finish = (v) => { out = v; close(); }, go = (p) => { hist.push(W.page); W.page = p; paint(); }, back = () => { const p = hist.pop(); if (p === undefined) { close(); return; } W.page = p; if (p < 5) { W.name = null; } paint(); };
    const items = () => LIB.tools.filter((q) => q.group === W.kind), sample = (it, s = W.shank) => SOLID_SAMPLE(it, s);
    const head = (q, sub) => h('div.w-head', {}, h('div.w-dots', {}, [1, 2, 3, 4, 5].map((n) => h('i' + (n === W.page ? '.on' : n < W.page ? '.done' : '')))), h('h2', {}, q), sub ? h('span', {}, sub) : null);
    const foot = (...k) => h('div.w-foot', {}, h('button.big', { onclick: back }, hist.length ? '‹ BACK' : 'CANCEL'), h('span.w-gap'), ...k);
    const best = (seat, kind) => { const L = insertsFor({ seat, kind }, { iso: W.group }); return (L.find((q) => q.ok && (kind === 'thread' ? q.insert.sharp && q.insert.ang === 60 : q.insert.r === (/^V|^DC0/.test(seat) ? 0.2 : 0.4))) || L[0] || {}).insert || null; };
    const chooseItem = (it, s) => { W.item = it; W.size = s; W.insert = s.seat ? best(s.seat, it.kind) || null : null; W.noseR = it.group === 'hss' ? 0.5 : it.group === 'brazed' ? 0.4 : null; go(5); };

    async function iKnow() {
      const s = await textInput({ title: 'The code on the tool or on the box', placeholder: 'SCLCR 1212F09' }); if (!s) return; const c = readCode(s); if (!c.ok) { toast(c.why, 'warn', 8000); return; } W.read = c;
      if (c.type === 'insert' || c.type === 'threadinsert') {                       // an insert alone: which holder?
        const S = LIB.tools.flatMap((it) => Object.values(it.shanks).flat().filter((q) => q.seat === c.seat).map((q) => [it, q])); W.kind = 'insert'; if (!S.length) { toast(`${c.code} is known, but no holder of the library takes it`, 'warn', 6000); return; } W.insert = c.insert; W.page === 1 && hist.push(1); W.page = 'holder'; W.fit = S; paint(); return;
      }
      W.kind = c.type === 'brazed' ? 'brazed' : c.type === 'hss' ? 'hss' : 'insert'; W.hand = c.hand === 'L' ? 'L' : 'R'; W.shank = c.size;
      W.item = c.item || { id: c.code.split(' ')[0], group: 'insert', kind: c.type === 'bar' ? 'bore' : 'turn', name: c.code, jobs: [c.type === 'bar' ? 'bore' : 'turn'], kappa: c.kappa, form: c.form, hand: c.hand, say: c.parts.map((p) => p[1]).slice(1, 3).join(', '), shanks: {} };
      W.size = c.shank ? { ...c.shank, ...(c.code.length > 6 && c.type !== 'brazed' && c.type !== 'hss' ? { code: c.code.replace(/^((?:S\d\d[A-Z]-)?[A-Z]{4})L/, '$1R') } : {}) } : c.type === 'bar' ? { code: c.code, bar: c.bar, l: c.l, seat: c.seat, minD: Math.round(c.bar * 1.35), f: c.bar / 2 + 2, reach: 4 * c.bar, assumed: true } : { code: c.code, h: c.h || Number(c.size) || 12, b: c.b || Number(c.size) || 12, l: c.l || 100, seat: c.seat, f: c.hand === 'N' ? (c.b || 12) / 2 : (c.b || 12) + 4, width: c.width, reach: c.width ? 14 : undefined, assumed: true };
      W.insert = c.seat ? best(c.seat, W.item.kind) : null; W.noseR = W.kind === 'insert' ? null : W.kind === 'hss' ? 0.5 : 0.4; go(5);
    }
    const P = {
      1: () => [head('What kind of tool?'), h('div.w-kinds', {}, KINDS.map(([k, l, s, it]) => h('button', { onclick: () => { W.kind = k; go(2); } }, it ? toolPicture(sample(it()), 210, 210) : toolPicture(k === 'tail' ? { slot: 'tail', kind: 'drill', d: 10, len: 60, out: 62 } : { slot: 'post', kind: 'mill', dia: 6 }, 210, 210, { live: k === 'live' ? 'radial' : undefined }), h('b', {}, l), h('span', {}, s)))), foot(h('button.big.w-know', { onclick: iKnow }, 'I KNOW THE CODE'))],
      2: () => {
        if (W.kind === 'tail' || W.kind === 'live') { const L = W.kind === 'tail' ? TAIL : LIVE; return [head(W.kind === 'tail' ? 'What goes into the tailstock?' : 'Which cutter?'), h('div.w-tiles', {}, L.map(([l, k, chips]) => h('button', { onclick: () => round(k, l, chips) }, toolPicture({ slot: W.kind === 'tail' ? 'tail' : 'post', kind: k, ...(k === 'die' ? { od: 25, h: 9 } : {}), d: k === 'die' ? 8 : chips ? 10 : k === 'livecentre' ? 44 : 17.8, dia: 6, out: 60, pitch: 1.25 }, 190, 128, { pad: 4, live: W.kind === 'live' ? 'radial' : undefined }), h('b', {}, l)))), foot()]; }
        const have = new Set(items().flatMap((q) => q.jobs)); return [head('What is it for?'), h('div.w-tiles', {}, Object.entries(JOBS).filter(([k]) => have.has(k)).map(([k, l]) => { const it = items().find((q) => q.jobs[0] === k) || items().find((q) => q.jobs.includes(k)); return h('button', { onclick: () => { W.job = k; go(3); } }, toolPicture(sample(it), 190, 128, { pad: 4 }), h('b', {}, l)); })), foot()];
      },
      3: () => { const S = [...new Set(items().filter((q) => q.jobs.includes(W.job)).flatMap((q) => Object.keys(q.shanks)))].sort((a, b) => a - b), bar = bars(W.job); return [head(bar ? 'How thick is the bar?' : 'How high is the shank?', bar ? 'as thick as the hole allows' : 'the side that lies in the holder'), h('div.w-shanks', {}, S.map((s) => h('button.w-size' + (s === '12' && !bar ? '.usual' : ''), { onclick: () => { W.shank = s; go(4); } }, h('b', {}, bar ? `Ø ${s} mm` : `${s} × ${s} mm`), sizePic(Number(s), bar), h('span', {}, s === '12' && !bar ? 'the usual one here' : bar ? `holes from Ø ${fmt(Math.min(...items().filter((q) => q.jobs.includes(W.job)).flatMap((q) => (q.shanks[s] || []).map((z) => z.minD || 99))))}` : '')))), foot()]; },
      4: () => { const L = items().filter((q) => q.jobs.includes(W.job)).flatMap((q) => (q.shanks[W.shank] || []).map((s) => [q, s])).sort((a, b) => a[0].jobs.indexOf(W.job) - b[0].jobs.indexOf(W.job)); return [head(`${JOBS[W.job]}, ${W.shank} mm`, `${L.length} standard ${L.length === 1 ? 'tool' : 'tools'}`), cards(L), foot(L.some(([q]) => q.hand === 'R') ? h('div.p-seg.w-hand', {}, [['R', 'Right hand'], ['L', 'Left hand']].map(([k, l]) => h('button' + (W.hand === k ? '.on' : ''), { onclick: () => { W.hand = k; paint(); } }, l))) : null)]; },
      holder: () => [head(`Which holder has ${W.read.code}?`), cards(W.fit, true), foot()],
      5: last,
    };
    const cards = (L, keep = false) => h('div.w-cards.scroll', {}, L.map(([q, s]) => { const t = makeTool(q, s, { hand: W.hand }); return h('button.w-card.w-tool', { onclick: () => { const i = W.insert; W.hand = q.hand === 'N' ? 'R' : W.hand; chooseItem(q, s); if (keep && i) { W.insert = i; paint(); } } }, toolPicture(t, 150, 148), h('b', {}, t.holder), h('span', {}, `${q.say}${s.seat ? `. Insert ${s.seat.replace(/^(E|I)R(\d+)/, '$2$1R').replace(/^MG(\d+)/, 'MGMN $1')}` : ''}`), h('i', {}, [q.group !== 'insert' ? q.name : '', s.minD ? `hole from Ø ${fmt(s.minD)}` : s.l ? `${s.l} mm long` : '', s.assumed ? 'check on the tool' : ''].filter(Boolean).join(' · '))); }));
    function build() { const t = makeTool(W.item, W.size, { insert: W.insert, hand: W.hand, noseR: W.noseR }); if (W.name) t.name = W.name; if (W.width) t.width = W.width; return t; }
    function last() {
      const t = W.tool = build(), mat = app.materials.find((m) => m.iso === W.group && m.id === (workMat(app) || {}).id) || app.materials.find((m) => m.iso === W.group) || workMat(app), kind = { turn: 'rough', bore: 'rough', thread: 'thread', groove: 'groove' }[t.kind], cd = cutting({ material: mat, toolMat: t.material, kind, dia: t.minD || 25, machine: app.machine, inside: t.kind === 'bore' || !!t.inside, tool: t, pitch: 1.5 }), I = W.insert, bad = I ? whyNot(I, W.group) : t.brazed && W.group === 'N' ? 'P25 tips are for steel' : '';
      const row = (l, v) => h('div.w-fact', {}, h('span', {}, l), h('b', {}, v));
      return [head('This is your tool', W.read && W.read.ok ? W.read.parts.map((p) => p.filter(Boolean).join(' = ')).slice(0, 9).join('  ·  ') : W.item.say),
        h('div.w-last', {}, h('div.w-pic', {}, toolPicture(t, 250, 330), h('div.w-code', {}, t.holder)),
          h('div.w-mid', {}, W.size.seat ? h('button.w-insert', { onclick: async () => { const i = await chooseInsert(app, t, { material: mat }); if (i) { W.insert = i; paint(); } } }, I ? insertPicture(I, 118, 92) : h('span.p-none', {}, '?'), h('span', {}, h('i', {}, 'insert, tap to change'), h('b', {}, I ? I.code : 'choose'), h('em', {}, I ? sayInsert(I) : ''))) : t.kind === 'groove' ? h('button.w-insert', { onclick: async () => { const v = await numpad({ title: 'Blade width', unit: 'mm', value: fmt(t.width), chips: [2, 2.5, 3, 4, 5], check: (q) => (q > 0 ? null : 'more than 0') }); if (v) { W.width = v; paint(); } } }, h('span', {}, h('i', {}, 'blade width'), h('b', {}, `${fmt(t.width)} mm`), h('em', {}, 'measure it, makers differ')))
            : h('div.w-tipr', {}, h('span', {}, W.kind === 'hss' ? 'The tip you ground, radius' : 'Radius of the tip'), h('div.p-seg', {}, (W.kind === 'hss' ? [0.2, 0.5, 1] : [0.2, 0.4, 0.8]).map((r) => h('button' + (W.noseR === r ? '.on' : ''), { onclick: () => { W.noseR = r; paint(); } }, fmt(r))), h('button' + ([0.2, 0.4, 0.5, 0.8, 1].includes(W.noseR) ? '' : '.on'), { onclick: async () => { const v = await numpad({ title: 'Nose radius', unit: 'mm', value: fmt(W.noseR) }); if (v !== null) { W.noseR = v; paint(); } } }, 'OTHER'))),
            h('div.w-tipr', {}, h('span', {}, 'You will cut'), h('div.p-seg', {}, Object.entries(ISO_GROUP).map(([k, l]) => h('button' + (k === W.group ? '.on' : ''), { onclick: () => { const old = W.group; W.group = k; if (I && whyNot(I, k) && !whyNot(I, old)) W.insert = best(W.size.seat, W.item.kind) || I; paint(); } }, l.split(',')[0])))),
            bad ? h('div.p-msg', {}, h('span', {}, bad)) : null, W.size.assumed || (I && I.assumed) ? h('div.p-msg', {}, h('span', {}, `Not found in a catalogue: check ${[W.size.assumed ? 'the sizes on the tool' : '', I && I.assumed ? 'the insert on its box' : ''].filter(Boolean).join(' and ')}`)) : null,
            h('div.w-centre', {}, centrePicture(), h('span', {}, h('b', {}, 'Tip on the centre line'), 'Set the height of the Multifix holder once.'))),
          h('div.w-sum', {}, h('button.p-field.w-name', { onclick: async () => { const v = await textInput({ title: 'Name of the tool', value: t.name }); if (v) { W.name = v; paint(); } } }, h('span', {}, 'name'), h('b', {}, t.name)),
            !cd.error ? [row('start with', t.kind === 'thread' ? `${cd.rpm} rpm at pitch 1.5` : `${cd.vc} m/min`), t.kind !== 'thread' ? row('feed', `${cd.f.toFixed(cd.f < 0.1 ? 3 : 2)} mm/rev`) : null, cd.ap ? row('depth per pass', `${fmt(cd.ap, 2)} mm`) : null] : null, I && I.kind === 'turn' && minDepth(I) >= 0.1 ? row('cuts well from', `${fmt(minDepth(I), 2)} mm deep`) : null, I && I.pitch ? row('pitch', I.pitch[0] === I.pitch[1] ? `only ${fmt(I.pitch[0])}` : `${fmt(I.pitch[0])} to ${fmt(I.pitch[1])}`) : null, t.minD ? row('smallest hole', `Ø ${fmt(t.minD)}`) : null, t.reach ? row('reach', `${fmt(t.reach)} mm`) : null, row('for', `${matName(mat)}, 1 kW lathe`))),
        foot(h('button.big', { onclick: () => finish({ tool: t, mount: false }) }, 'SAVE'), h('button.big.primary', { onclick: () => finish({ tool: t, mount: true }) }, 'SAVE, IT IS IN THE HOLDER'))];
    }
    async function round(kind, label, chips) {
      if (kind === 'tap' || kind === 'die') { const q = await pickThreadTool(app, { kind }); if (q) finish({ tool: tapTool(kind, q.d, q.pitch, { left: q.left }), mount: true, edit: true }); return; }
      const tail = W.kind === 'tail', t = { slot: tail ? 'tail' : 'post', kind, material: kind === 'livecentre' ? 'steel' : kind === 'deadcentre' || kind === 'mill' ? 'carbide' : 'hss' };
      if (chips) { const d = await numpad({ title: `${label} Ø`, unit: 'mm', chips, check: (q) => (q > 0 && q < 60 ? null : 'from 0 to 60') }); if (d === null) return; t[tail ? 'd' : 'dia'] = d;
        if (tail) Object.assign(t, { len: Math.round(kind === 'drill' ? 4 * d + 40 : kind === 'centredrill' ? 20 : 3.5 * d), out: Math.round(kind === 'drill' ? 4.5 * d + 50 : 3 * d + 30) }); else t.flutes = kind === 'mill' ? 3 : undefined; t.name = `${label} ${fmt(d)} mm${tail ? '' : ' (live tool)'}`; } else Object.assign(t, kind === 'livecentre' ? { d: 44, len: 45, out: 25, name: 'Live centre MT2' } : { d: 17.8, len: 30, out: 30, name: 'Dead centre MT2' });
      finish({ tool: t, mount: true, edit: true });
    }
    const paint = () => { clear(box); put(box, P[W.page]()); };
    const close = sheet({ title: 'New tool', width: 1160, cls: 'w-sheet', body: () => { paint(); return box; }, onClose: () => resolve(out) });
  });
}
// side view: the tip exactly on the centre line
function centrePicture() {
  return canvas(150, 96, (cv) => { const d = Math.max(1, devicePixelRatio || 1); cv.width = 150 * d; cv.height = 96 * d; const c = cv.getContext('2d'); c.scale(d, d); const g = c.createRadialGradient(94, 40, 4, 100, 48, 40); g.addColorStop(0, '#CBE5FB'); g.addColorStop(0.6, '#7FB2E5'); g.addColorStop(1, '#2C4C6B'); c.fillStyle = g; c.beginPath(); c.arc(104, 48, 36, 0, 7); c.fill(); c.strokeStyle = '#58E0A0'; c.lineWidth = 2; c.setLineDash([10, 4, 3, 4]); c.beginPath(); c.moveTo(0, 48); c.lineTo(150, 48); c.stroke(); c.setLineDash([]); c.fillStyle = '#A9B4C0'; c.fillRect(0, 48, 56, 22); c.fillStyle = '#E9B93A'; c.beginPath(); c.moveTo(68, 48); c.lineTo(48, 48); c.lineTo(48, 57); c.lineTo(65, 57); c.fill(); });
}
void formName;
