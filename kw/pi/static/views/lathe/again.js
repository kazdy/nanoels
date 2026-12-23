// RUN AGAIN: one operation of the chosen program once more, with a correction from a measured size. "Which size did you measure?" is
// answered on the drawing. The small program comes from rerun.js; it is checked and sent like any other and starts only on the panel.
import { h, numpad, sheet, toast, confirmBox } from '../../ui.js';
import { operations, buildRerun, correctionFor, sayCorr, applyTo, CORR_MAX } from '../../rerun.js';
import { dryRun, defaultSetup } from '../../dryrun.js';
import { generate } from '../../gen.js';
import { num, short } from './model.js';
import { main } from './cycle.js';

const r4 = (v) => Math.round(v * 1e4) / 1e4, zero = () => ({ dia: 0, len: 0 });
export const badge = (c, inside) => { const v = c && (c.dia || c.len); return v ? h('em.lbadge', { title: sayCorr('', c, inside) }, `${v > 0 ? '+' : '−'}${short(Math.abs(v), 4)}`) : null; };

export function againPart(L, get) {                          // get() -> { name, src, rd } of the chosen program
  const { app } = L; let ops = null, of = null, A = null;                     // A: what is being prepared { id, scope, corr, size, got, keep }
  const ctx = () => ({ tools: app.tools, machine: app.machine, materials: app.materials });
  const list = () => { const g = get(); if (of !== g.src) { of = g.src; ops = null; A = null; if (g.src && !g.src.rerun) try { ops = operations({ ...g.src, name: g.name }, ctx()); } catch (e) { console.warn('operations', e); } } return ops; };
  const op = () => (A && ops ? ops.find((o) => o.id === A.id) : null);
  const what = (o) => sayCorr(o.kind, A.corr, o.sizes.some((s) => s.inside));
  const scopes = (o) => [o.hasFinish ? ['finish', 'LAST PASS', 'only the finish'] : null, ['only', 'ONLY THIS', 'all passes'], ['from', 'FROM HERE', 'and all after']].filter(Boolean);
  function open(id, scope = null) { if (!list()) return; const o = ops.find((q) => q.id === id); if (!o) return; A = { id, scope: scope || (o.hasFinish ? 'finish' : 'only'), corr: zero(), size: null, got: null, keep: true }; L.repaint(); L.draw(); }
  function close() { A = null; L.repaint(); L.draw(); }
  const kindOf = (o) => (o.kind === 'face' || !o.sizes.some((s) => s.type === 'dia') ? 'len' : 'dia');
  function bump(d) { const o = op(), k = kindOf(o), v = r4(A.corr[k] + d); if (Math.abs(v) > CORR_MAX) { toast(`At most ${short(CORR_MAX)} mm in one step. Measure again, or change the size in Part`, 'warn'); return; } A.corr = { ...zero(), [k]: v }; A.size = null; L.repaint(); L.draw(); }
  async function measured(sid) {
    const o = op(), s = o && o.sizes.find((q) => q.id === sid); if (!s) return; const v = await numpad({ title: `${s.label}: what did you measure?`, unit: 'mm', hint: `it should be ${num(s.value)}`, allowNeg: s.type === 'len', check: (q) => (Math.abs(q - s.value) > CORR_MAX + 1e-9 ? `More than ${short(CORR_MAX)} mm off: measure again` : null) });
    if (typeof v !== 'number' || !A) return; A.corr = { ...zero(), ...correctionFor(s, v) }; A.size = sid; A.got = v; L.repaint(); L.draw();
  }
  // a correction for all parts to come: in the operation of the wizard program, or in the text of a CAM program
  function save(name, src, o) {
    const c = { dia: r4(o.corr.dia + A.corr.dia), len: r4(o.corr.len + A.corr.len) }; let text, program = src.program;
    if (program && program.ops && program.ops[o.id]) { program = JSON.parse(JSON.stringify(program)); program.ops[o.id].corr = c; text = generate(program, app.ctx()).gcode; } else text = applyTo(src.text, { corr: { [o.id]: c }, machine: app.machine }).text;
    app.remember(name, text, program, { stale: true });
    if (app.program && program && app.program.name === program.name && app.program.ops && app.program.ops.length === program.ops.length) { app.program.ops[o.id].corr = c; app.programChanged(); }
  }
  async function send() {
    const { name, src } = get(), o = op(), st = L.st, make = (phase) => buildRerun({ ...src, name }, { op: A.id, scope: A.scope, corr: A.corr, mounted: app.active.tool, phase, ...ctx(), limits: st.lim }); let r = make(false);
    if (r.ask === 'phase') { if (!(await confirmBox({ title: 'Is the part still as it was?', text: 'The thread fits only when the part was not moved in the chuck and the ELS was not switched off. Otherwise a second groove would be cut.', ok: 'YES, NOT MOVED', cancel: 'NO' }))) { toast('Then this thread cannot be cut again. Picking up a thread is not possible yet', 'warn', 6000); return; } r = make(true); }
    if (r.error) { toast(r.error, 'err', 6000); return; }
    const whole = L.panels.program.finished(name), done = whole ? ops[ops.length - 1].id : A.scope === 'from' ? undefined : A.id, start = r.before(done), rd = get().rd; let hits = [];
    try { const need = Math.max(5, ...rd.path.filter((q) => q.kind !== 'rapid').map((q) => q.z1)); hits = dryRun(r.text, defaultSetup({ d: rd.bar.d, len: need }, { needZ: Math.max(need, rd.bar.len - 8), allowance: rd.bar.face }), { machine: app.machine, tools: app.tools, model: start }).events.filter((e) => e.level === 'crash').map((e) => e.text); } catch (e) { console.warn('check of the rerun', e); }
    if (hits.length) { sheet({ title: 'It would hit something', width: 760, body: (d) => h('div.col', {}, [...new Set(hits)].slice(0, 3).map((t) => h('p.big', {}, t)), h('div.row.end', {}, h('button.big', { onclick: d }, 'BACK'))) }); return; }
    const corr = A.corr.dia || A.corr.len, notes = [...r.warnings]; if (notes.length && !(await confirmBox({ title: r.ask === 'big' ? 'Is this right?' : 'Before you start', text: notes.join('. ').replace(/\.\. /g, '. '), ok: 'SEND IT' }))) return;
    const keep = corr && A.keep, meta = { rerun: { of: name, op: A.id, done, note: r.note } }; if (keep) save(name, src, o); A = null;
    if (await app.sendToEls(r.name, r.text, { ask: false, meta })) { L.tab = 'program'; L.repaint(); }
  }

  return {
    list, open, close, get on() { return !!op(); }, key: () => JSON.stringify([A, ops && ops.map((o) => o.corr)]),
    // the operation in the right column instead of the list
    paint(side) {
      const o = op(), i = ops.indexOf(o), t = app.tool(o.tool), corr = A.corr.dia || A.corr.len, s = A.size && o.sizes.find((q) => q.id === A.size), D = kindOf(o), can = o.kind !== 'tail', inside = o.sizes.some((q) => q.inside);
      side.append(h('div.lhead', {}, h('div.lprog', {}, h('b', {}, `${i + 1}. ${o.name}`), h('span', {}, t ? t.name : o.tool || '')), h('div.sp'), h('button', { onclick: close }, 'BACK')));
      side.append(h('div.lscopes', {}, scopes(o).map(([k, b, q]) => h('button' + (A.scope === k ? '.on' : ''), { onclick: () => { A.scope = k; L.repaint(); } }, h('b', {}, b), h('span', {}, q)))));
      if (can) side.append(h('div.lcorr' + (corr ? '.set' : ''), {}, corr ? [h('b', {}, what(o)), h('span', {}, s ? `wanted ${num(s.value)}, measured ${num(A.got)}` : 'typed with the buttons')] : [h('b', {}, o.sizes.length ? 'Which size did you measure?' : 'No correction'), h('span', {}, o.sizes.length ? 'Tap it on the drawing, or take a little more:' : '')]),
        h('div.g3.lbump', {}, (inside ? [0.01, 0.02, -0.01] : D === 'len' ? [0.01, 0.05, -0.01] : [-0.01, -0.02, 0.01]).map((d) => h('button', { onclick: () => bump(d) }, `${d < 0 ? '−' : '+'}${Math.abs(d)}`))));
      if (o.corr.dia || o.corr.len || corr) side.append(h('div.row.lkeep', {}, o.corr.dia || o.corr.len ? h('div.grow.dim.small', {}, `Saved: ${sayCorr(o.kind, o.corr, inside)}`) : h('div.sp'), corr ? h('button' + (A.keep ? '.on' : ''), { onclick: () => { A.keep = !A.keep; L.repaint(); } }, A.keep ? 'KEEP FOR NEXT PARTS' : 'ONLY THIS PART') : h('button', { onclick: () => { A.corr = zero(); drop(o); } }, 'CLEAR IT')));
      side.append(h('div.sp'), h('div.lact', {}, corr ? h('button.ltype', { onclick: () => { A.corr = zero(); A.size = null; L.repaint(); L.draw(); } }, 'NO', h('span', {}, 'correction')) : null, main('SEND TO THE LATHE', 'then START on the panel', () => send().catch(L.err), '.two')));
    },
    // the sizes of the operation, to be tapped
    dims() { const o = op(); if (!o || o.kind === 'tail') return []; return o.sizes.map((s) => ({ id: s.id, type: s.type === 'dia' ? 'dia' : 'z', z: s.type === 'dia' ? (s.z0 + s.z1) / 2 : s.value, r: s.type === 'dia' ? s.value / 2 : undefined, label: A.size === s.id ? `wanted ${num(s.value)}` : s.label.replace(/, Z$/, ''), value: A.size === s.id ? num(A.got) : num(s.value), state: A.size === s.id ? 'ask' : 'set', plain: true })); },
    onDim: measured,
    // the text of the program with the saved corrections is not on the lathe yet
    async resend() { const { name, src } = get(); if (await app.sendToEls(name, src.text, { ask: false, program: src.program })) L.repaint(); },
  };
  function drop(o) { const { name, src } = get(), c = o.corr; A.corr = { dia: -c.dia, len: -c.len }; save(name, src, o); A = null; toast('The correction is cleared', 'ok'); L.panels.program.reload(); }
}
