// CREATE: conversational programming. Pick operations, drag the contour, see the part in 2D/3D and watch the
// simulated cut. Feeds and speeds come from the material, the tool and this lathe's power ("auto" values).
import { h, clear, fmt, numpad, pick, textInput, toast, confirmBox } from '../ui.js';
import { icon } from '../icons.js';
import { OPS, generate } from '../gen.js';
import { cutting } from '../cutting.js';
import { simulate } from '../stock.js';
import { Section2D, tintFor } from '../viz2d.js';
import { Part3D } from '../viz3d.js';

const TURNING = ['face', 'contour', 'groove', 'cutoff', 'thread'];
const LIVE = ['drillFace', 'drillRadial', 'keyway', 'flats', 'slotFace'];
const KIND = { face: 'rough', contour: 'rough', groove: 'groove', cutoff: 'groove', thread: 'thread', drillFace: 'drill', drillRadial: 'drill', keyway: 'mill', flats: 'mill', slotFace: 'mill' };

export function newProgram(materialId = 'c45') {
  return { name: 'new-part', title: 'New part', material: materialId, stock: { d: 30, len: 60 }, kind: 'wizard',
    ops: [{ op: 'face', tool: 'T1', p: { depth: 1 } },
      { op: 'contour', tool: 'T1', p: {}, points: [{ d: 16, z: 0, c: 1 }, { d: 16, z: 18 }, { d: 24, z: 18, c: 0.5 }, { d: 24, z: 40 }, { d: 30, z: 40 }] }] };
}

export function mount(el, app) {
  let prog = app.program || newProgram();
  let sel = 0, result = null, model = null, mode = '2d', simAt = null, playing = null, timer = null;

  // header
  const nameBtn = h('button.big.ghost', { style: { fontSize: '22px', fontWeight: 650, padding: '0 8px' }, onclick: async () => { const t = await textInput({ title: 'Part name', value: prog.title }); if (t) { prog.title = t; prog.name = slug(t); changed(); } } }, '');
  const matBtn = h('button', { onclick: async () => { const v = await pick({ title: 'Material', value: prog.material, items: app.materials.map((m) => ({ value: m.id, label: m.name, sub: m.notes })) }); if (v) { prog.material = v; changed(); } } }, '');
  const stockD = h('button.mono', { onclick: async () => { const v = await numpad({ title: 'Stock diameter', unit: 'mm', value: prog.stock.d, chips: [10, 12, 16, 20, 25, 30, 40, 50, 60, 80] }); if (v > 0) { prog.stock.d = v; changed(); } } }, '');
  const stockL = h('button.mono', { onclick: async () => { const v = await numpad({ title: 'Stock length (out of the chuck)', unit: 'mm', value: prog.stock.len, chips: [20, 30, 40, 50, 60, 80, 100] }); if (v > 0) { prog.stock.len = v; changed(); } } }, '');
  const header = h('div.row', { style: { marginBottom: '10px' } }, nameBtn, h('div.sp'),
    h('span.label', {}, 'Material'), matBtn, h('span.label', {}, 'Stock Ø'), stockD, h('span.label', {}, 'length'), stockL,
    h('button', { onclick: async () => { if (await confirmBox({ title: 'Start a new part?', text: 'The current one stays only if you saved it.', ok: 'New part' })) { prog = newProgram(prog.material); sel = 0; changed(); } } }, 'New'));

  // left: operations
  const opsList = h('div.col.scroll', { style: { flex: 1, minHeight: 0, gap: '8px' } });
  const left = h('div.ops', {}, h('div.label', {}, 'Operations (in order)'), opsList, h('button.big.primary', { onclick: () => showPalette() }, '+ Add operation'));

  // centre: stage
  const cv2 = h('canvas'), cv3 = h('canvas', { style: { display: 'none' } });
  const sec = new Section2D(cv2, { editable: true, onChange: (pts, dragging) => { const o = prog.ops[sel]; if (o && o.op === 'contour') { o.points = pts.map((p) => ({ ...p })); if (!dragging) changed(); else regen(true); } } });
  sec.onSelect = (i) => { pointSel = i; renderParams(); };
  let pointSel = null;
  const p3 = new Part3D(cv3);
  const playBtn = h('button.sm', { onclick: () => play() }, icon('play', 20));
  const scrub = h('input.scrub', { type: 'range', min: 0, max: 1000, value: 1000, oninput: (e) => { stopPlay(); simAt = Math.round(e.target.value / 1000 * (result ? result.moves.length : 0)); drawSim(); } });
  const simHud = h('div.row', { style: { flex: 1, display: 'none' } }, playBtn, scrub);
  const seg = h('div.seg', {}, ...[['2d', 'Section'], ['3d', '3D'], ['sim', 'Simulate']].map(([m, l]) => h('button' + (m === mode ? '.on' : ''), { 'data-m': m, onclick: () => setMode(m) }, l)));
  const hint = h('div.small.dim', { style: { background: 'rgba(13,17,23,.75)', padding: '6px 10px', borderRadius: '8px' } }, '');
  const canvasBox = h('div.canvas', {}, cv2, cv3, h('div.hud', {}, seg, simHud, h('div.sp'), hint));
  const msgs = h('div.msgs.scroll', { style: { maxHeight: '86px' } });
  const stats = h('div.row', {});
  const bottom = h('div.bottombar', {}, stats, h('div.sp'),
    h('button.big', { onclick: save }, 'Save'),
    h('button.big', { onclick: () => { app.guide(prog); app.go('run'); } }, 'Guide'),
    h('button.big', { onclick: () => app.dryrun(prog) }, 'Dry run'),
    h('button.big.go', { onclick: send, title: 'Send to the ELS' }, 'Send'));
  const stage = h('div.stage', {}, msgs, canvasBox, bottom);

  // right: parameters
  const params = h('div.params.scroll', { style: { minHeight: 0 } });
  const right = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px', minHeight: 0 } }, params);

  el.append(header, h('div.create', { style: { height: 'calc(100% - 74px)' } }, left, stage, right));

  // palette overlay inside the stage
  function showPalette() {
    const back = h('div.overlay');
    const tile = (k) => h('button' + (LIVE.includes(k) ? '.live' : ''), { onclick: () => { back.remove(); addOp(k); } }, icon(k), OPS[k].name);
    back.append(h('div.dialog', { style: { width: '940px' } },
      h('div.np-head', {}, h('h2', {}, 'Add operation'), h('button.ghost', { onclick: () => back.remove() }, '✕')),
      h('div.label', {}, 'Turning'), h('div.palette', {}, TURNING.map(tile)),
      h('div.label', {}, 'Live tool + C axis indexing'), h('div.palette', {}, LIVE.map(tile)),
      h('div.small.dim', {}, app.machine.cAxis && app.machine.cAxis.mode === 'manual' ? 'C axis is set to manual: the program pauses at every index so you can turn and lock the chuck.' : 'C axis: the spindle servo indexes in position mode (Spindle Lock). The live spindle speed is set by hand.')));
    document.getElementById('layer').append(back);
  }

  function addOp(k) {
    const d = prog.stock.d, L = prog.stock.len, kinds = OPS[k].toolKinds || [];
    const tool = app.tools.find((t) => kinds.includes(t.kind));
    const p = {};
    if (k === 'groove') Object.assign(p, { d: maxD(), dg: maxD() - 3, z: Math.round(L / 2), w: 3 });
    if (k === 'cutoff') Object.assign(p, { d, z: Math.max(5, L - 5) });
    if (k === 'thread') { const td = firstD(); Object.assign(p, { d: td, p: metricPitch(td), len: Math.round(Math.min(20, L / 3)) }); }
    if (k === 'drillFace') Object.assign(p, { pcd: Math.round(d * 0.6), n: 4, depth: 6 });
    if (k === 'drillRadial') Object.assign(p, { d: maxD(), z: Math.round(L / 2), n: 1, depth: 0 });
    if (k === 'keyway') Object.assign(p, { d: maxD(), z0: Math.round(L * 0.3), z1: Math.round(L * 0.6), t: 2 });
    if (k === 'flats') Object.assign(p, { d: firstD(), af: Math.floor(firstD() * 0.87), n: 6, z0: 0, z1: Math.round(L / 4) });
    if (k === 'slotFace') Object.assign(p, { d: firstD(), depth: 2 });
    const o = { op: k, tool: tool ? tool.id : '', p };
    if (k === 'contour') o.points = [{ d: d * 0.6, z: 0 }, { d: d * 0.6, z: L * 0.4 }, { d, z: L * 0.4 }];
    const at = k === 'face' ? 0 : k === 'cutoff' ? prog.ops.length : prog.ops.filter((x) => x.op !== 'cutoff').length;
    prog.ops.splice(at, 0, o); sel = at; changed();
  }
  const contourOp = () => prog.ops.find((o) => o.op === 'contour');
  const firstD = () => { const c = contourOp(); return c && c.points.length ? c.points[0].d : prog.stock.d; };
  const maxD = () => { const c = contourOp(); return c ? Math.max(...c.points.map((p) => p.d)) : prog.stock.d; };
  const metricPitch = (d) => [[3, 0.5], [4, 0.7], [5, 0.8], [6, 1], [8, 1.25], [10, 1.5], [12, 1.75], [16, 2], [20, 2.5], [24, 3], [30, 3.5]].reduce((a, [dd, p]) => (d >= dd ? p : a), 0.5);

  // ------------------------------------------------------------ rendering
  function renderHeader() {
    nameBtn.textContent = prog.title || prog.name;
    const m = app.material(prog.material);
    matBtn.textContent = m ? m.name : 'choose…';
    stockD.textContent = `Ø ${fmt(prog.stock.d)}`; stockL.textContent = `${fmt(prog.stock.len)} mm`;
  }

  function renderOps() {
    clear(opsList);
    prog.ops.forEach((o, i) => {
      const t = app.tool(o.tool), def = OPS[o.op];
      const err = result && result.errors.find((e) => e.startsWith(`${i + 1}.`));
      opsList.append(h('div.op' + (i === sel ? '.on' : '') + (def.live ? '.live' : ''), { onclick: () => { sel = i; pointSel = null; renderOps(); renderParams(); drawScene(); } },
        h('div.ic', {}, icon(o.op)),
        h('div', { style: { minWidth: 0 } }, h('div.nm', {}, `${i + 1}. ${def.name}`), h('div.sm', {}, err ? h('span.bad', {}, err.replace(/^\d+\.\s*[^:]+:\s*/, '')) : summary(o, t)))));
    });
    if (!prog.ops.length) opsList.append(h('div.empty', {}, 'Add the first operation'));
  }

  function summary(o, t) {
    const p = o._resolved || o.p || {};
    const tool = t ? `${t.id} ${t.name}` : 'no tool';
    if (o.op === 'contour') return `${(o.points || []).length} points · ${tool}`;
    if (o.op === 'thread') return `M${fmt(p.d)}×${fmt(p.p)} L${fmt(p.len)} · ${tool}`;
    if (o.op === 'groove') return `Ø${fmt(p.dg)} w${fmt(p.w)} at Z${fmt(p.z)}`;
    if (o.op === 'drillFace') return `${p.n}× on Ø${fmt(p.pcd)} depth ${fmt(p.depth)}`;
    if (o.op === 'flats') return `${p.n} flats AF ${fmt(p.af)} · Z${fmt(p.z0)}–${fmt(p.z1)}`;
    return tool;
  }

  function renderParams() {
    clear(params);
    const o = prog.ops[sel];
    if (!o) { params.append(h('div.empty', {}, 'Select an operation')); return; }
    const def = OPS[o.op], kinds = def.toolKinds || [];
    const t = app.tool(o.tool);
    params.append(h('div.row', {}, h('h3', {}, def.name), h('div.sp'),
      h('button.sm', { disabled: sel === 0, onclick: () => { [prog.ops[sel - 1], prog.ops[sel]] = [prog.ops[sel], prog.ops[sel - 1]]; sel--; changed(); } }, '▲'),
      h('button.sm', { disabled: sel >= prog.ops.length - 1, onclick: () => { [prog.ops[sel + 1], prog.ops[sel]] = [prog.ops[sel], prog.ops[sel + 1]]; sel++; changed(); } }, '▼'),
      h('button.sm.danger', { onclick: () => { prog.ops.splice(sel, 1); sel = Math.max(0, sel - 1); changed(); } }, 'Delete')));
    if (def.live) params.append(h('div.tag.live', {}, `live tool · ${def.live === 'axial' ? 'AXIAL (along Z, on the face)' : 'RADIAL (along X, on the OD)'}`));
    params.append(h('div.param', {}, h('div.k', {}, 'Tool'), h('button', { style: { fontFamily: 'var(--sans)', fontSize: '15px', minWidth: '170px' }, onclick: async () => {
      const v = await pick({ title: 'Tool', value: o.tool, items: app.tools.filter((x) => !kinds.length || kinds.includes(x.kind)).map((x) => ({ value: x.id, label: `${x.id}  ${x.name}`, sub: [x.insert, x.holder, x.dia ? `Ø${x.dia}` : '', x.width ? `w ${x.width}` : ''].filter(Boolean).join(' · ') })) });
      if (v) { o.tool = v; changed(); }
    } }, t ? `${t.id} ${t.name}` : 'choose…')));
    // cutting data
    const cd = cutFor(o, t);
    if (cd && !cd.error) {
      const avail = app.machine.spindle.powerKw * app.machine.spindle.efficiency * 0.75;
      params.append(h('div.card.tight', {}, h('div.label', {}, `Cutting data · ${app.material(prog.material)?.name || 'no material'}`),
        h('div.cutcard', { style: { marginTop: '6px' } },
          h('div', {}, h('b', {}, cd.rpm), h('span', {}, 'rpm')), h('div', {}, h('b', {}, cd.vc), h('span', {}, 'vc m/min')),
          h('div', {}, h('b', {}, cd.kind === 'mill' ? cd.feedMmMin : fmt(cd.f)), h('span', {}, cd.kind === 'mill' ? 'feed mm/min' : 'feed mm/rev'))),
        cd.ap ? h('div.row.small', { style: { marginTop: '6px' } }, h('span.dim', {}, `depth ${fmt(cd.ap, 2)} mm`), h('div.sp'), h('span.dim', {}, `${fmt(cd.powerKw, 2)} / ${fmt(avail, 2)} kW`)) : null,
        cd.ap ? h('div.power', {}, h('i', { style: { width: `${Math.min(100, cd.powerKw / avail * 100)}%` } })) : null,
        cd.notes.length ? h('div.small.warn', { style: { marginTop: '6px' } }, cd.notes.join(' · ')) : null));
    }
    // contour points
    if (o.op === 'contour') {
      params.append(h('div.label', {}, 'Contour points (drag them in the picture)'));
      (o.points || []).forEach((pt, i) => params.append(h('div.param' + (i === pointSel ? '.on' : ''), { style: i === pointSel ? { borderColor: 'var(--blue)' } : {} },
        h('div.k', {}, `${i + 1}`),
        h('div.row', { style: { gap: '4px' } },
          ptBtn(o, i, 'd', 'Ø'), ptBtn(o, i, 'z', 'Z'), ptBtn(o, i, 'c', 'C', true), ptBtn(o, i, 'r', 'R', true),
          h('button.sm.danger', { style: { minWidth: '40px' }, disabled: o.points.length <= 2, onclick: () => { o.points.splice(i, 1); changed(); } }, '✕')))));
      params.append(h('div.row', {}, h('button', { onclick: () => { const last = o.points[o.points.length - 1]; o.points.push({ d: Math.min(prog.stock.d, last.d), z: Math.min(prog.stock.len, last.z + 10) }); changed(); } }, '+ Point'),
        h('button', { onclick: () => { const last = o.points[o.points.length - 1]; o.points.push({ d: Math.min(prog.stock.d, last.d + 6), z: last.z }); changed(); } }, '+ Shoulder')));
    }
    // parameters
    params.append(h('div.label', {}, 'Parameters'));
    for (const [key, label, unit, defv] of def.params) {
      const raw = o.p ? o.p[key] : undefined;
      const res = o._resolved ? o._resolved[key] : defv;
      const isAuto = raw === undefined || raw === 'auto' || raw === '';
      const canAuto = defv === 'auto';
      params.append(h('div.param', {}, h('div.k', {}, label, unit ? h('span.faint', {}, `  ${unit}`) : null),
        h('button' + (isAuto && canAuto ? '.auto' : ''), { onclick: async () => {
          const v = await numpad({ title: label, unit, value: isAuto ? '' : raw, auto: canAuto ? fmt(res) : null, allowNeg: key === 'a0', int: ['n', 'spring', 'finishOnly', 'cross'].includes(key) });
          if (v === null) return;
          o.p = o.p || {};
          if (v === 'auto') delete o.p[key]; else o.p[key] = v;
          changed();
        } }, isAuto && canAuto ? `auto ${fmt(res)}` : fmt(isAuto ? res : raw))));
    }
    params.append(h('div.small.dim', { style: { padding: '6px 2px' } }, def.help));
  }

  function ptBtn(o, i, key, label, optional) {
    const v = o.points[i][key];
    return h('button.sm.mono', { style: { minWidth: optional ? '54px' : '76px', fontSize: '15px' }, onclick: async () => {
      const r = await numpad({ title: `Point ${i + 1}: ${label === 'C' ? 'chamfer' : label === 'R' ? 'radius' : label}`, unit: 'mm', value: v ?? '', chips: optional ? [0, 0.3, 0.5, 1, 2] : [] });
      if (r === null || r === 'auto') return;
      if (optional) { delete o.points[i].c; delete o.points[i].r; if (r > 0) o.points[i][key] = r; } else o.points[i][key] = r;
      if (i === 0 && key === 'z') o.points[0].z = 0;
      changed();
    } }, v !== undefined ? `${label}${fmt(v)}` : (optional ? label : '—'));
  }

  function cutFor(o, t) {
    const m = app.material(prog.material); if (!m) return null;
    const kind = KIND[o.op];
    const p = o._resolved || {};
    const dia = kind === 'drill' || kind === 'mill' ? (t && t.dia) || 4 : (p.d || maxD() || prog.stock.d);
    return cutting({ material: m, toolMat: t ? t.material : 'carbide', kind, dia, machine: app.machine, toolDia: t && t.dia, flutes: (t && t.flutes) || 2 });
  }

  function renderMsgs() {
    clear(msgs);
    if (!result) return;
    for (const e of result.errors) msgs.append(h('div.e', {}, e));
    for (const w of result.warnings) msgs.append(h('div.w', {}, w));
    clear(stats);
    stats.append(h('div.stat', {}, h('b', {}, `${fmt(result.stats.timeMin, 1)} min`), h('span', {}, 'cycle')),
      h('div.stat', {}, h('b', {}, result.stats.lines), h('span', {}, 'lines')),
      h('div.stat', {}, h('b', {}, result.gcode.split('\n').filter((l) => l.startsWith('M0')).length), h('span', {}, 'pauses')));
  }

  function drawScene() {
    const o = prog.ops[sel];
    const pts = o && o.op === 'contour' ? o.points : null;
    const faceOp = prog.ops.find((x) => x.op === 'face');
    sec.editable = mode === '2d' && !!pts;
    sec.set({ stock: prog.stock, model: mode === 'sim' ? simModel() : model, tint: tintFor(prog.material), moves: result ? result.moves : null,
      upto: mode === 'sim' ? simAt : undefined, showPath: mode !== '3d', points: pts, faceStock: faceOp ? Number(faceOp.p && faceOp.p.depth) || 1 : 0,
      tool: mode === 'sim' && result ? toolAt(simAt) : null });
    hint.textContent = mode === '2d' ? (pts ? 'Drag the blue points · tap one to edit it exactly' : 'Section view · select the contour to edit it') : mode === '3d' ? (p3.failed ? '3D needs WebGL (on the Pi it is on): use Section' : 'Drag to turn the part') : '';
  }

  let simCache = { at: -1, m: null };
  function simModel() {
    if (!result) return null;
    if (simAt === null || simAt >= result.moves.length) return model;
    if (simCache.at !== simAt) simCache = { at: simAt, m: simulate(result, prog, simAt) };
    return simCache.m;
  }
  function toolAt(i) {
    if (!result) return null;
    for (let k = Math.min(i ?? result.moves.length, result.moves.length) - 1; k >= 0; k--) { const m = result.moves[k]; if (m.d !== undefined) return { d: m.d, z: m.z, live: m.live, td: m.td }; }
    return null;
  }
  function drawSim() { drawScene(); if (mode === 'sim') { const m = simModel(); if (m) p3.build(m, tintFor(prog.material)); } }

  function setMode(m) {
    mode = m; stopPlay();
    for (const b of seg.children) b.classList.toggle('on', b.dataset.m === m);
    cv2.style.display = m === '3d' ? 'none' : ''; cv3.style.display = m === '3d' ? '' : 'none';
    simHud.style.display = m === 'sim' ? 'flex' : 'none';
    if (m === 'sim') { simAt = 0; scrub.value = 0; }
    if (m === '3d' && model) { requestAnimationFrame(() => p3.build(model, tintFor(prog.material))); }
    requestAnimationFrame(() => { sec.resize(); drawScene(); });
  }

  function play() {
    if (playing) { stopPlay(); return; }
    if (!result) return;
    if (simAt === null || simAt >= result.moves.length) simAt = 0;
    playBtn.replaceChildren(icon('pause', 20));
    const n = result.moves.length, per = Math.max(1, Math.ceil(n / 400));
    playing = setInterval(() => {
      simAt = Math.min(n, simAt + per); scrub.value = Math.round(simAt / n * 1000); drawScene();
      if (simAt >= n) stopPlay();
    }, 30);
  }
  function stopPlay() { if (playing) { clearInterval(playing); playing = null; playBtn.replaceChildren(icon('play', 20)); } }

  function regen(light) {
    const ctx = { machine: app.machine, materials: app.materials, tools: app.tools };
    result = generate(prog, ctx);
    model = result.errors.length && !result.moves.length ? null : simulate(result, prog);
    if (!light) { renderOps(); renderParams(); renderMsgs(); if (mode === '3d' && model) p3.build(model, tintFor(prog.material)); }
    drawScene();
  }

  function changed() {
    app.program = prog; app.programChanged();
    renderHeader();
    clearTimeout(timer);
    regen(false);
  }

  async function save() {
    const name = prog.name && /^[A-Za-z0-9_-]{2,40}$/.test(prog.name) ? prog.name : slug(prog.title || 'part');
    try { await app.api.saveProgram(name, clean(prog)); prog.name = name; toast(`Saved as ${name}`, 'ok'); } catch (e) { toast(e.message, 'err'); }
  }

  async function send() {
    if (!result || result.errors.length) { toast('Fix the errors first', 'err'); return; }
    const name = prog.name && /^[A-Za-z0-9_-]{2,40}$/.test(prog.name) ? prog.name : slug(prog.title || 'part');
    await app.sendToEls(name, result.gcode);
  }

  renderHeader(); regen(false);
  return {
    load(p) { prog = p; sel = 0; pointSel = null; renderHeader(); regen(false); },
    get result() { return result; },
    get program() { return prog; },
    show() { requestAnimationFrame(() => { sec.resize(); drawScene(); if (mode === '3d' && model) p3.build(model, tintFor(prog.material)); }); },
    setMode,
  };
}

export const slug = (t) => (t || 'part').toLowerCase().normalize('NFKD').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).padEnd(2, '0');
export const clean = (p) => JSON.parse(JSON.stringify(p, (k, v) => (k === '_resolved' ? undefined : v)));
