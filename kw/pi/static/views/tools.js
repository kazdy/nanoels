// TOOLS: the lathe with its tools the way they stand in front of the operator. Chuck left, tool post tools below the bar,
// tailstock right with its own magazine. Tap a tool: it is in use. Touch off with two plain questions. One table of offsets
// (tool.offX / offZ), written only through app.touchOff (app.js) and used by Lathe and by the programs.
import { h, clear, fmt, textInput, sheet, toast, undoToast, sortable, holdable } from '../ui.js';
import { drawTool, toolIcon, isTail, isLive, TAIL_NAMES } from '../tooldraw.js';
import { isTapDie, labelOf, drillFor, barFor, tapRpm, tapTool, dieSize, DIE_OD } from '../tapdie.js';
import { pickThreadTool } from './threadpick.js';
import { cutting } from '../cutting.js';
import { useCss } from './part.js';
import { numpad, clean, toolCanvas, put, matName } from './create.js';
import { toolWizard, pickInsert, insertOf, insertPicture } from './toolwizard.js';
import { seatOf } from '../toollib.js';

// fields: [key, label, unit, chips, kinds, hint]
const F = [['noseR', 'nose radius', 'mm', [0.1, 0.2, 0.4, 0.8], ['turn', 'bore']], ['width', 'blade width', 'mm', [1.5, 2, 2.5, 3, 4], ['groove']], ['reach', 'reach', 'mm', [], ['groove', 'bore', 'inside'], 'how deep it can go before the holder touches the part'], ['dia', 'bar Ø', 'mm', [6, 8, 10, 12], ['bore', 'inside']], ['minD', 'smallest hole Ø', 'mm', [], ['bore', 'inside']], ['dia', 'cutter Ø', 'mm', [3, 4, 5, 6], ['live']], ['flutes', 'cutting edges', '', [2, 3, 4], ['mill']], ['out', 'cutter out of the collet', 'mm', [], ['live']],
  ['d', 'Ø', 'mm', [], ['tail']], ['od', 'die outside Ø', 'mm', DIE_OD, ['die'], 'measure the die, it is not always the standard one'], ['h', 'die thickness', 'mm', [5, 7, 9, 11, 14], ['die']], ['len', 'cutting length', 'mm', [], ['tailcut'], 'the deepest it can go'], ['out', 'stick-out', 'mm', [], ['tail'], 'from the drill chuck or the sleeve to the tip'], ['len', 'body length', 'mm', [], ['centre']]];
const typeOf = (t) => new Set([t.kind, t.inside ? 'inside' : '', isLive(t) ? 'live' : '', isTail(t) ? 'tail' : '', isTail(t) && !/centre$/.test(t.kind) ? 'tailcut' : '', /centre$/.test(t.kind) ? 'centre' : '']);
const fieldsOf = (t) => { const q = typeOf(t); return F.filter((f) => !(isTapDie(t) && f[0] === 'd') && !(t.kind === 'die' && f[0] === 'len') && f[4].some((k) => q.has(k)) && !(isTail(t) && !f[4].some((k) => ['tail', 'die', 'tailcut', 'centre'].includes(k)))); };

export function mount(el, app) {
  useCss();
  let focus = 'post', sel = null, shown = false;
  const cv = h('canvas.t-bg'), row = h('div.t-post.scroll'), tailBtn = h('button.t-tail'), stage = h('div.t-stage', {}, cv, row, tailBtn), info = h('div.t-info');
  el.append(h('div.t-page', {}, stage, info));
  const posts = () => app.tools.filter((t) => t.slot !== 'tail'), tails = () => app.tools.filter((t) => t.slot === 'tail'), cur = () => app.tool(focus === 'post' ? sel ?? app.active.tool : app.active.tail);
  const save = async () => { try { await app.saveTools(app.tools); } catch (e) { toast(e.message, 'err'); } };
  // the tools stand in the order the operator wants: pull one to another place
  sortable(row, '.t-tool:not(.add)', (a, b) => { const was = [...app.tools], q = posts(); q.splice(b, 0, q.splice(a, 1)[0]); app.tools = [...q, ...tails()]; save(); paint(); undoToast(`${q[b].name} has a new place`, () => { app.tools = was; save(); paint(); }); }, 'x', (el) => held(app.tool(el.dataset.id)));
  holdable(info, '.t-mag .t-tool[data-id]', (el) => held(app.tool(el.dataset.id)));
  // a tool held for a moment: what can be done with it, without putting it into the holder
  function held(t) { if (!t) return; const act = (f) => () => { close(); f(); }, close = sheet({ title: t.name, sub: t.id, width: 480, body: () => h('div.p-col', {}, h('button.big', { onclick: act(async () => { const v = await textInput({ title: 'Name of the tool', value: t.name }); if (v) change(t, { name: v }); }) }, 'RENAME'), h('button.big', { onclick: act(() => edit(t)) }, 'EDIT'), h('button.big', { onclick: act(() => copy(t)) }, 'COPY'), h('button.big.danger', { style: { marginTop: '28px' }, onclick: act(() => del(t)) }, 'DELETE')) }); }
  const newId = (slot) => { let n = slot === 'tail' ? 20 : 1; while (app.tool(`T${n}`)) n++; return `T${n}`; };
  const change = (t, patch, text) => { const was = clean(t); Object.assign(t, patch); for (const [k, v] of Object.entries(patch)) if (v === undefined) delete t[k]; delete t.example; save(); paint(); if (text) undoToast(text, () => { for (const k of Object.keys(t)) delete t[k]; Object.assign(t, was); save(); paint(); }); };

  // ---------------------------------------------------------------- the picture
  function paintStage() {
    clear(row); const now = app.active.tool;
    for (const t of posts()) row.append(h('button.t-tool' + (t.id === now ? '.on' : '') + (t.id === (cur() || {}).id && focus === 'post' ? '.sel' : ''), { 'data-id': t.id, onclick: () => use(t), title: t.name }, toolCanvas(t, 104, 128, { pad: 4, live: isLive(t) ? 'radial' : undefined }), h('b', {}, short(t)), h('i', {}, app.offsetKnown(t) ? '✓ touched off' : t.retouch ? 'touch it off again' : isLive(t) ? 'live tool' : 'not touched off')));
    row.append(h('button.t-tool.add', { onclick: () => add('post') }, h('b', {}, '+'), h('span', {}, 'ADD')));
    const tl = app.tool(app.active.tail); tailBtn.className = `t-tail${focus === 'tail' ? ' sel' : ''}`; tailBtn.onclick = () => { focus = 'tail'; paint(); }; clear(tailBtn).append(h('b', {}, tl ? tl.name : 'Tailstock empty'), h('span', {}, 'tap to change'));
    requestAnimationFrame(() => { background(); const on = row.querySelector('.sel') || row.querySelector('.on'); if (on) on.scrollIntoView({ block: 'nearest', inline: 'nearest' }); });
  }
  const short = (t) => t.name.replace(/\s*\(live tool\)/, '').replace(/^Grooving and parting/, 'Groove, part').replace(/^Outside threading/, 'Thread, out').replace(/^Inside threading/, 'Thread, in');
  function background() {
    const w = cv.clientWidth, hh = cv.clientHeight, dpr = Math.max(1, devicePixelRatio || 1); if (!w) return; cv.width = w * dpr; cv.height = hh * dpr; const c = cv.getContext('2d'); c.scale(dpr, dpr);
    const css = getComputedStyle(document.documentElement), ax = 44, g = (y0, y1, a) => { const q = c.createLinearGradient(0, y0, 0, y1); a.forEach((s, i) => q.addColorStop(i / (a.length - 1), s)); return q; }, r = 44; c.fillStyle = css.getPropertyValue('--well'); c.fillRect(0, 0, w, hh);
    c.fillStyle = g(ax, ax + 210, ['#A4AFBB', '#C6CFD8', '#7E8995', '#2F3740']); c.beginPath(); c.roundRect(-20, ax, 104, 214, [0, 0, 12, 0]); c.fill(); c.fillStyle = 'rgba(255,255,255,.14)'; c.fillRect(78, ax, 3, 208); c.fillStyle = '#1A2027'; c.beginPath(); c.arc(38, ax + 128, 13, 0, 7); c.fill(); c.fillStyle = '#39434E'; c.fillRect(33, ax + 123, 10, 10);
    c.fillStyle = g(ax + r, ax + r + 74, ['#C5CED7', '#8C97A3', '#5C6672']); c.fillRect(84, ax + r, 34, 74); c.fillRect(118, ax + r, 26, 40); c.strokeStyle = 'rgba(8,14,20,.6)'; c.strokeRect(84, ax + r, 34, 74); c.strokeRect(118, ax + r, 26, 40);
    c.fillStyle = g(ax, ax + r, ['#CBE5FB', '#A4CCF0', '#7FB2E5', '#2C4C6B']); c.fillRect(84, ax, 156, r); c.fillStyle = '#D9ECFC'; c.fillRect(238.500, ax, 1.500, r);
    c.strokeStyle = '#8FA3B8'; c.lineWidth = 1.500; c.setLineDash([22, 5, 4, 5]); c.beginPath(); c.moveTo(0, ax); c.lineTo(w, ax); c.stroke(); c.setLineDash([]);
    // tailstock with what is in it
    const tl = app.tool(app.active.tail), bx = w - 84; c.save(); c.beginPath(); c.rect(w - 330, ax, 330, 200); c.clip(); c.fillStyle = g(ax, ax + 120, ['#3A4C92', '#2B3A78', '#18224E']); c.beginPath(); c.roundRect(bx, ax - 60, 120, 172, 10); c.fill(); c.fillStyle = g(ax, ax + 30, ['#D9E0E7', '#A9B4C0', '#56616D']); c.fillRect(bx - 34, ax, 34, 30);
    if (tl) { const len = (Number(tl.out) || 40) + (/centre$/.test(tl.kind) ? 45 : 36), k = Math.min(3.2, 205 / len); c.save(); c.beginPath(); c.rect(0, ax, bx - 6, 200); c.clip(); drawTool(c, tl, k, bx - 34 - len * k + (/centre$/.test(tl.kind) ? 0 : 0), ax, {}); c.restore(); } c.restore();
  }

  async function use(t) { focus = 'post'; sel = t.id; if (app.active.tool !== t.id) { const ok = await app.setActive({ tool: t.id }); if (ok === false) { paint(); return; } } paint(); }

  // ---------------------------------------------------------------- below: the chosen tool
  const field = (l, v, fn) => h('button.p-field', { onclick: fn }, h('span', {}, l), h('b', {}, v));
  function paintInfo() {
    clear(info); if (focus === 'tail') { magazine(); return; } const t = cur();
    if (!t) { info.append(h('div.l-empty', {}, h('b', {}, 'Which tool is in the holder?'), h('span', {}, 'Tap it in the picture above.'))); return; }
    const inUse = t.id === app.active.tool, st = app.els.st, busy = st && st.on && !st.paused, set = (k) => Number.isFinite(t[k]);
    info.append(h('div.t-who', {}, h('button.t-name', { onclick: async () => { const v = await textInput({ title: 'Name of the tool', value: t.name }); if (v) change(t, { name: v }); } }, h('i', {}, `${t.id}${inUse ? ', in the holder now' : ''}`), h('b', {}, t.name)), h('div.t-facts', {}, [t.holder && t.holder !== '-' ? t.holder : '', t.example ? 'An example: change it to yours.' : ''].filter(Boolean).join('. ').replace('..', '.')), h('div.t-acts', {}, h('button', { onclick: () => edit(t) }, 'EDIT'), h('button', { onclick: () => copy(t) }, 'COPY'), h('button.danger', { onclick: () => del(t) }, 'DELETE'))));
    if (isLive(t)) { info.append(h('div.t-touch', {}, h('div.t-ask', {}, 'Touch it off in Lathe, in the position in which it works.'), h('div.p-help', {}, 'A live tool can point at the chuck or at the part. Part shows how to mount it for every operation.'))); }
    else {
      const why = !app.els.connected ? 'No link to the lathe' : !inUse ? 'Put it in the holder first' : busy ? 'Not while the lathe is cutting' : '', x = h('button.t-big' + (!why && !set('offX') ? '.primary' : ''), { disabled: !!why, onclick: () => touchX(t) }, h('b', {}, t.kind === 'bore' || t.inside ? 'TOUCH THE HOLE' : 'TOUCH THE Ø'), h('span', {}, 'then type what you measured'), h('em' + (set('offX') ? '.ok' : ''), {}, set('offX') ? '✓ Ø is known' : 'Ø not set')),
        z = h('button.t-big' + (!why && set('offX') && !set('offZ') ? '.primary' : ''), { disabled: !!why, onclick: () => touchZ(t) }, h('b', {}, t.kind === 'thread' ? 'TIP AT THE FACE' : 'TOUCH THE FACE'), h('span', {}, t.kind === 'groove' ? 'with one side of the blade' : t.kind === 'thread' ? 'level with the face of the part' : 'then press here'), h('em' + (set('offZ') ? '.ok' : ''), {}, set('offZ') ? '✓ Z is known' : 'Z not set'));
      info.append(h('div.t-touch', {}, h('div.t-ask', {}, why || (set('offX') && set('offZ') ? 'Touched off. Do it again after you change the insert.' : 'Touch off once, then this tool can come and go.')), h('div.t-two', {}, x, z)));
    }
    const tip = t.kind === 'thread' ? field('tip', t.sharp ? 'sharp tip' : 'full form', () => pickTip(t)) : null;
    const own = [tip, ...fieldsOf(t).map((f) => field(f[1], fmt(t[f[0]] ?? undefined), () => num(t, f)))].filter(Boolean);
    const ins = seatOf(t) || (t.insert && t.insert !== '-') ? insertOf(t) : null, tile = seatOf(t) || ins ? h('button.t-insert', { onclick: async () => { if (await pickInsert(app, t, save)) paint(); } }, ins ? insertPicture(ins, 76, 58) : h('span.p-none', {}, '?'), h('span', {}, h('i', {}, 'insert, tap to change'), h('b', {}, ins ? t.insert : 'choose'))) : null;
    const worn = Number(t.wearX) || Number(t.wearZ), sg = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v || 0).toFixed(3)}`, wear = isLive(t) ? null : h('button.p-field' + (worn ? '.worn' : ''), { onclick: () => wearSheet(t) }, h('span', {}, 'wear'), h('b', {}, worn ? `Ø ${sg(t.wearX)}${Number(t.wearZ) ? `, Z ${sg(t.wearZ)}` : ''}` : 'none'));
    if (own.length < 3 && !tile) own.push(field('material', t.material === 'hss' ? 'HSS' : 'carbide', () => change(t, { material: t.material === 'hss' ? 'carbide' : 'hss' })));
    const room = 4 - (tile ? 1 : 0) - (wear ? 1 : 0); void tip;
    info.append(h('div.t-fields', {}, tile, own.filter((q) => !(tile && q === tip)).slice(0, room), wear)); return;
  }
  function magazine() {
    const now = app.active.tail, t = app.tool(now), strip = h('div.t-mag.scroll', {}, h('button.t-tool.low' + (!t ? '.on' : ''), { onclick: () => useTail(null) }, h('div.t-none'), h('b', {}, 'Empty')), tails().map((q) => h('button.t-tool.low' + (q.id === now ? '.on' : ''), { 'data-id': q.id, onclick: () => useTail(q.id), title: q.name }, toolCanvas(q, 124, 62, { pad: 4 }), h('b', {}, q.name))), h('button.t-tool.low.add', { onclick: () => add('tail') }, h('b', {}, '+'), h('span', {}, 'ADD')));
    const mat = app.material(app.workMaterial || (app.program && app.program.material) || 'c45'), kind = t && { drill: 'drill', reamer: 'ream', centredrill: 'centredrill' }[t.kind], cd = kind && mat ? cutting({ material: mat, toolMat: t.material === 'hss' ? 'hss' : 'carbide', kind, dia: t.d, toolDia: t.d, machine: app.machine }) : null;
    info.append(h('div.t-magbox', {}, h('div.t-maghead', {}, h('div.label', {}, 'What is in the tailstock?'), t ? h('div.t-hint', {}, cd ? `${cd.rpm} rpm in ${matName(mat)}` : isTapDie(t) ? `${t.kind === 'die' ? `bar Ø${fmt(barFor(t.d, t.pitch || 1.25))}` : `drill Ø${fmt(drillFor(t.d, t.pitch || 1.25))}`}, ${tapRpm(t.d, mat)} rpm in ${matName(mat)}, oil` : /centre$/.test(t.kind) ? 'The part must have a centre hole' : '') : null), strip,
      t ? h('div.t-tailinfo', {}, h('div.t-who', {}, h('button.t-name', { onclick: async () => { const v = await textInput({ title: 'Name of the tool', value: t.name }); if (v) change(t, { name: v }); } }, h('i', {}, t.id), h('b', {}, t.name))), isTapDie(t) ? threadField(t) : null, ...fieldsOf(t).slice(0, isTapDie(t) ? 2 : 3).map((f) => field(f[1], fmt(t[f[0]]), () => num(t, f))), h('button', { onclick: () => edit(t) }, 'EDIT'), h('button', { onclick: () => copy(t) }, 'COPY'), h('button.danger', { onclick: () => del(t) }, 'DELETE')) : h('div.t-ask', {}, 'Empty and moved away. Tap a tool when you put it in: the drawings, the check and the speed follow it.')));
    const on = strip.querySelector('.on'); if (on) requestAnimationFrame(() => on.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
  }
  // one field for Ø, pitch and hand; a name that nobody has changed follows, and so does the standard Ø of the die
  const threadField = (t, then = () => {}) => field('thread', `${labelOf(t.d, t.pitch || 1.25)}${t.left ? ' left' : ''}`, async () => {
    const q = await pickThreadTool(app, t); if (!q) return; const was = tapTool(t.kind, t.d, t.pitch || 1.25, { left: !!t.left }), next = tapTool(t.kind, q.d, q.pitch, { left: q.left }), std = dieSize(t.d, t.pitch || 1.25);
    change(t, { d: q.d, pitch: q.pitch, left: q.left || undefined, ...(t.name === was.name || t.example ? { name: next.name } : {}), ...(t.kind === 'die' && (!t.od || t.od === std.od) ? { od: next.od, h: next.h } : {}) }, `${next.name}`); then();
  });
  async function useTail(id) { await app.setActive({ tail: id }); paint(); }

  // ---------------------------------------------------------------- touch off
  async function touchX(t) {
    const st = app.els.st, ins = t.kind === 'bore' || t.inside, v = await numpad({ title: ins ? 'How big is the hole?' : 'How big is the part here?', unit: 'mm', hint: ins ? 'touch the wall, measure the hole, type it' : 'touch or skim it, measure, type it', check: (q) => (!(q > 0) ? 'more than 0' : q > (app.machine.swingMm || 250) ? 'more than the lathe swings' : null) });
    if (v === null || !st) return; if (await app.touchOff('x', v) !== false && t.retouch) { delete t.retouch; save(); } paint();
  }
  async function touchZ(t) {
    if (t.kind !== 'groove') { await app.touchOff('z', 0); paint(); return; }
    const w = t.width || 2, side = (chuck) => { const c = h('canvas', { style: { width: '300px', height: '170px' } }); requestAnimationFrame(() => { const dpr = devicePixelRatio || 1; c.width = 300 * dpr; c.height = 170 * dpr; const x = c.getContext('2d'); x.scale(dpr, dpr); const g = x.createLinearGradient(0, 14, 0, 78); g.addColorStop(0, '#CBE5FB'); g.addColorStop(0.5, '#7FB2E5'); g.addColorStop(1, '#2C4C6B'); x.fillStyle = g; x.fillRect(0, 14, 150, 64); const k = 9; drawTool(x, t, k, chuck ? 150 + w * k : 150, chuck ? 50 : 78, {}); x.strokeStyle = '#52AEFF'; x.lineWidth = 3; x.beginPath(); x.moveTo(150, 4); x.lineTo(150, 164); x.stroke(); }); return c; };
    const go = async (z) => { close(); await app.touchOff('z', z); paint(); };
    const close = sheet({ title: 'Which side of the blade is at the face?', sub: 'Z of a blade is its chuck side', width: 800, body: () => h('div.p-sides.t-blade', {}, h('button', { onclick: () => go(0) }, side(true), h('b', {}, 'The chuck side'), h('span', {}, 'it touches the face from outside')), h('button', { onclick: () => go(w) }, side(false), h('b', {}, 'The tailstock side'), h('span', {}, `it is level with the face, the blade is ${fmt(w)} wide`))) });
  }
  function pickTip(t) {
    const pic = (sharp) => { const s = h('span.t-tip'); s.innerHTML = `<svg viewBox="0 0 200 110"><path d="M0 34h200" stroke="#8FA3B8" fill="none" stroke-dasharray="6 5"/><path d="${sharp ? 'M55 0L98 74Q100 78 102 74L145 0Z' : 'M10 0h180v24h-34L108 74H92L44 24H10Z'}" fill="#E9B93A" stroke="#8A6412" stroke-width="2"/><path d="M0 110V${sharp ? 34 : 24}${sharp ? 'H75L100 78 125 34' : 'H44L92 74H108L156 24'}H200V110Z" fill="#6FA5DA"/></svg>`; return s; };
    const close = sheet({ title: 'What does the tip look like?', sub: 'It decides how deep the thread is cut', width: 820, body: () => h('div.p-sides.t-blade', {}, [[true, 'Sharp 60° tip', 'AG60, A60 or ground by hand, for every pitch'], [false, 'Full form', 'for one pitch, it also makes the crest']].map(([v, a, b]) => h('button' + (!!t.sharp === v ? '.sel' : ''), { onclick: () => { close(); if (!!t.sharp !== v) change(t, { sharp: v }, v ? 'Sharp tip: threads get deeper' : 'Full form insert'); } }, pic(v), h('b', {}, a), h('span', {}, b)))) });
  }

  // ---------------------------------------------------------------- edit, add, copy, delete
  async function num(t, [k, l, u, chips, , hint]) { const v = await numpad({ title: l.replace(/^./, (c) => c.toUpperCase()), unit: u, value: fmt(t[k]) === '—' ? '' : fmt(t[k]), chips, hint: hint || '', int: k === 'flutes', check: (q) => (q > 0 || k === 'noseR' ? null : 'more than 0') }); if (v !== null) change(t, { [k]: v }, `${l}: ${fmt(v)}`); }
  function edit(t) {
    const box = h('div.t-edit.scroll'), draw = () => { clear(box); const txt = (k, l) => field(l, t[k] && t[k] !== '-' ? t[k] : '—', async () => { const v = await textInput({ title: l.replace(/^./, (c) => c.toUpperCase()), value: t[k] === '-' ? '' : t[k] || '' }); if (v !== null) { change(t, { [k]: v || undefined }); draw(); } });
      put(box, txt('name', 'name'), t.material === 'steel' ? null : field('material', t.material === 'hss' ? 'HSS' : 'carbide', () => { change(t, { material: t.material === 'hss' ? 'carbide' : 'hss' }); draw(); }), t.kind === 'thread' ? field('tip', t.sharp ? 'sharp 60° tip' : 'full form', () => { close(); pickTip(t); }) : null, isTapDie(t) ? threadField(t, draw) : null, fieldsOf(t).map((f) => field(f[1], fmt(t[f[0]]), async () => { await num(t, f); draw(); })), t.slot !== 'tail' && !isLive(t) ? txt('insert', 'insert') : null, t.slot !== 'tail' ? txt('holder', 'holder') : null, txt('notes', 'notes'),
        Number.isFinite(t.offX) || Number.isFinite(t.offZ) ? field('touch-off', 'FORGET', () => { change(t, { offX: undefined, offZ: undefined }, 'Touch-off forgotten'); draw(); }) : null); };
    draw(); const close = sheet({ title: t.name, sub: t.id, width: 900, body: () => box });
  }
  // wear: how much smaller (or bigger) this tool makes the part. It goes into every program that is sent.
  function wearSheet(t) {
    const box = h('div.p-col'), one = (k, l, d) => { const v = Number(t[k]) || 0, set = (q) => { q = Math.round(q * 1000) / 1000; if (Math.abs(q) > 0.5) { toast('More than 0.5 is not wear: touch the tool off again', 'warn', 5000); return; } change(t, { [k]: q || undefined }); draw(); };
      return [h('b', {}, l), h('div.p-seg', {}, h('button', { onclick: () => set(v - 0.01) }, '−0.01'), h('button.val', { onclick: async () => { const q = await numpad({ title: `Wear, ${l}`, unit: 'mm', value: v ? String(v) : '', allowNeg: true, chips: [{ label: 'none', value: 0 }, -0.01, -0.02, 0.01], hint: d, check: (z) => (Math.abs(z) > 0.5 ? '0.5 at most' : null) }); if (q !== null) set(q); } }, v ? `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(3)}` : '0.000'), h('button', { onclick: () => set(v + 0.01) }, '+0.01'))]; },
      draw = () => { const x = Number(t.wearX) || 0, z = Number(t.wearZ) || 0, ins = t.kind === 'bore' || t.inside; put(clear(box), h('div.x-wear', {}, one('wearX', ins ? 'hole Ø' : 'Ø', '− makes the Ø smaller, + bigger'), one('wearZ', 'Z', '+ cuts further to the chuck')), h('div.p-help', {}, x || z ? `Every program you send cuts with ${t.name}: ${[x ? `the ${ins ? 'hole ' : ''}Ø ${Math.abs(x).toFixed(3)} ${x < 0 ? 'smaller' : 'bigger'}` : '', z ? `${Math.abs(z).toFixed(3)} ${z > 0 ? 'further to the chuck' : 'towards the tailstock'}` : ''].filter(Boolean).join(', ')}.` : 'The part came out 0.02 too big? Set Ø to −0.02: every program you send with this tool corrects it.'), x || z ? h('button.big', { onclick: () => { change(t, { wearX: undefined, wearZ: undefined }, 'Wear is 0 again'); draw(); } }, 'RESET, NEW EDGE') : null); };
    draw(); sheet({ title: 'Wear of the edge', sub: t.name, width: 720, body: () => box });
  }
  function add(slot) { toolWizard(app, { slot }).then((q) => { if (q) create(q.tool, q); }); }
  async function create(d, { mount = false, edit: more = false } = {}) {
    const t = { id: newId(d.slot), ...clean(d) }, act = { ...app.active }; app.tools = [...app.tools, t]; await save(); if (t.slot === 'tail') { focus = 'tail'; if (mount) await app.setActive({ tail: t.id }); } else { focus = 'post'; sel = t.id; if (mount) await app.setActive({ tool: t.id }); } paint(); if (more) edit(t);
    undoToast(`${t.name} added`, async () => { app.tools = app.tools.filter((q) => q !== t); if (app.active.tail === t.id) await app.setActive({ tail: act.tail }); if (app.active.tool === t.id) await app.setActive({ tool: act.tool }); sel = null; save(); paint(); });
  }
  async function copy(t) { const q = clean(t); delete q.offX; delete q.offZ; delete q.example; q.id = newId(t.slot); q.name = `${t.name} copy`; app.tools = [...app.tools, q]; await save(); if (t.slot === 'tail') await app.setActive({ tail: q.id }); else sel = q.id; paint(); undoToast(`${q.id} is a copy of ${t.id}`, () => { app.tools = app.tools.filter((x) => x !== q); sel = null; save(); paint(); }); }
  async function del(t) {
    const at = app.tools.indexOf(t), act = { ...app.active }; app.tools = app.tools.filter((q) => q !== t); sel = null; await save(); if (act.tool === t.id) { app.active.tool = null; } if (act.tail === t.id) await app.setActive({ tail: null }); paint();
    undoToast(`${t.name} deleted`, async () => { app.tools = [...app.tools.slice(0, at), t, ...app.tools.slice(at)]; await save(); if (act.tool === t.id) app.active.tool = t.id; if (act.tail === t.id) await app.setActive({ tail: t.id }); sel = t.id; paint(); });
  }

  function paint() { if (!shown) return; paintStage(); paintInfo(); }
  let wasBusy = null;
  return { show(sub) { shown = true; if (sub === 'tail') focus = 'tail'; if (sub === 'post') focus = 'post'; paint(); }, hide() { shown = false; }, active() { sel = null; paint(); }, status(st) { const b = `${st.on}|${st.paused}`; if (shown && b !== wasBusy) { wasBusy = b; paint(); } }, conn() { paint(); }, theme() { paint(); }, focus(f) { focus = f; paint(); } };
}
void toolIcon; void TAIL_NAMES;
