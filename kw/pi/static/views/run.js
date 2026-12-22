// RUN: big DRO with guide targets, spindle gauge with program override, C axis dial, step-by-step guidance
// (DRO-guided manual machining) and a live section view. All motion happens on the machine: this screen sets targets
// and stops on the H5, which then stops the jog exactly there.
import { h, clear, fmt, numpad, toast, pick } from '../ui.js';
import { B } from '../els.js';
import { manualPlan, generate } from '../gen.js';
import { simulate } from '../stock.js';
import { Section2D, tintFor } from '../viz2d.js';

const ARRIVE = 0.0051;

export function mount(el, app) {
  let st = null, plan = null, stepI = 0, autoTarget = true, model = null, lastTarget = '';
  const zSign = () => (app.machine.gcode && app.machine.gcode.zSign) || 1;

  // DRO
  const axisBox = (name) => {
    const num = h('div.num', {}, '—'), unit = h('span', {}, ''), dist = h('span.dist', {}, ''), bar = h('i', { style: { width: '0%' } });
    const stops = h('span', {}, '');
    const root = h('div.axis', {}, h('div.name', {}, name, h('small', {}, name === 'X' ? 'Ø' : 'pos')),
      h('div.val', {}, num, h('div.meta', {}, stops, dist), h('div.togo', {}, bar)));
    return { root, num, unit, dist, bar, stops };
  };
  const ax = { x: axisBox('X'), z: axisBox('Z') };

  const q = (label, sub, fn) => h('button', { onclick: fn }, label, h('span.sub', {}, sub));
  const quick = h('div.quick', {},
    q('ZERO X', 'here = 0', () => app.els.tap(B.X)),
    q('MEASURED Ø', 'set X from Ø', async () => { const v = await numpad({ title: 'Measured diameter', unit: 'mm', hint: 'Touch the part, measure it, type the diameter: X is set so the DRO shows Ø.' }); if (v > 0) { await app.els.num(v); await app.els.tap(B.DIAMETER); } }),
    q('ZERO Z', 'here = 0', () => app.els.tap(B.Z)),
    q('Z = value', 'zero ahead of tool', async () => { const v = await numpad({ title: 'Z here equals', unit: 'mm', allowNeg: true }); if (v !== null && v !== 'auto') { await app.els.num(Math.abs(v)); await app.els.tap(B.Z); } }),
    q('TARGET Ø', 'X stops there', async () => { const v = await numpad({ title: 'Go to diameter', unit: 'mm', hint: 'Jog X: the axis stops exactly at this diameter.' }); if (v > 0) app.els.guideX(v).catch((e) => toast(e.message, 'err')); }),
    q('TARGET Z', 'Z stops there', async () => { const v = await numpad({ title: 'Go to Z', unit: 'mm', allowNeg: true }); if (v !== null && v !== 'auto') app.els.guideZ(v).catch((e) => toast(e.message, 'err')); }),
    q('CLEAR', 'target', () => app.els.clearGuide()),
    q('STEP', 'jog step', () => app.els.tap(B.STEP)));

  const spCv = h('canvas'), cCv = h('canvas');
  const gauges = h('div.gauges', {}, h('div.card.tight.gauge', {}, spCv), h('div.card.tight.gauge', { onclick: () => app.els.czero().then(() => toast('C zero set here', 'ok')) }, cCv));
  const left = h('div.dro', {}, ax.x.root, ax.z.root, quick, gauges);

  // guide
  const title = h('div', { style: { minWidth: 0 } }, h('div.label', {}, 'Guided machining'), h('h2', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, 'No program'));
  const stepCard = h('div.stepcard', {});
  const list = h('div.steps.scroll', {});
  const secCv = h('canvas');
  const sec = new Section2D(secCv);
  const right = h('div.guide', {},
    h('div.row', {}, title, h('div.sp'),
      h('button.sm', { onclick: choose }, 'Choose program'),
      h('button.sm' + (autoTarget ? '.on' : ''), { onclick: (e) => { autoTarget = !autoTarget; e.currentTarget.classList.toggle('on', autoTarget); lastTarget = ''; applyStep(); } }, 'Auto target')),
    h('div.col', { style: { minHeight: 0 } }, stepCard, h('div.secview', {}, secCv)),
    h('div.card.tight', { style: { maxHeight: '190px', display: 'flex', flexDirection: 'column' } }, list));
  el.append(h('div.run', {}, left, right));

  async function choose() {
    const items = [];
    if (app.program) items.push({ value: '__draft', label: app.program.title || app.program.name || 'Current wizard program', sub: 'from Create' });
    for (const p of await app.api.programs()) if (p.kind !== 'gcode') items.push({ value: p.name, label: p.title, sub: p.material });
    if (!items.length) { toast('Make a program in Create first', 'warn'); return; }
    const v = await pick({ title: 'Guide me through…', items });
    if (!v) return;
    setPlan(v === '__draft' ? app.program : await app.api.program(v));
  }

  function setPlan(p) {
    if (!p) return;
    app.guidePlan = p;
    const ctx = { machine: app.machine, materials: app.materials, tools: app.tools };
    plan = { steps: manualPlan(p, ctx) };
    const r = generate(p, ctx);
    model = r.errors.length ? null : simulate(r, p);
    stepI = 0; lastTarget = '';
    title.lastChild.textContent = `${p.title || p.name || 'Program'} · ${plan.steps.length} steps`;
    sec.set({ stock: r.stock, model, tint: tintFor(p.material || ''), moves: null, faceStock: 0 });
    renderList(); applyStep();
  }
  app.guide = setPlan;

  function renderList() {
    clear(list);
    if (!plan) { list.append(h('div.empty', {}, 'Choose a program: the app walks you through it step by step and stops the axes on each target.')); return; }
    plan.steps.forEach((s, i) => list.append(h('div.step' + (i < stepI ? '.done' : i === stepI ? '.cur' : ''), { onclick: () => { stepI = i; lastTarget = ''; renderList(); applyStep(); } },
      h('div.i', {}, i < stepI ? '✓' : String(i + 1)), h('div', {}, s.text), h('div.mono.dim.small', {}, targetText(s)))));
    const cur = list.children[stepI]; if (cur) cur.scrollIntoView({ block: 'nearest' });
  }

  const targetText = (s) => s.axis === 'x' ? (s.dia !== undefined ? `Ø${fmt(s.dia)}` : `X${fmt(s.pos)}`) : s.axis === 'z' ? `Z${fmt(s.pos)}` : s.axis === 'c' ? `C${fmt(s.c, 1)}°` : '';

  function applyStep() {
    clear(stepCard);
    if (!plan) { stepCard.append(h('div.n', {}, 'READY'), h('div.t', {}, 'Use TARGET Ø / TARGET Z for a quick stop, or choose a program to be guided.')); return; }
    const s = plan.steps[stepI];
    if (!s) { stepCard.append(h('div.n', {}, 'DONE'), h('div.t', {}, 'All steps done. Measure the part.'), h('button.big', { onclick: () => { stepI = 0; renderList(); applyStep(); } }, 'Start over')); app.els.clearGuide().catch(() => {}); return; }
    const big = h('div.big', {}, targetText(s));
    const togo = h('div.mono.dim', { 'data-togo': '1' }, '');
    stepCard.append(h('div.n', {}, `STEP ${stepI + 1} OF ${plan.steps.length}`), h('div.t', {}, s.text),
      h('div.row', {}, big, h('div.sp'), togo),
      h('div.row', { style: { marginTop: '10px' } },
        h('button.big', { onclick: () => move(-1) }, '◀ Back'),
        s.axis === 'x' || s.axis === 'z' ? h('button.big', { onclick: () => target(s, true) }, 'Set target') : null,
        s.stop ? h('button.big', { onclick: () => app.els.stopSet(s.stop.axis, s.stop.side, s.stop.pos).then(() => toast(s.stopText || 'stop set', 'ok')).catch((e) => toast(e.message, 'err')) }, 'Set stop') : null,
        h('div.sp'), h('button.big.primary.wide', { onclick: () => move(1) }, 'Next ▶')));
    if (autoTarget) target(s, false);
    if (s.axis === 'c') drawC();
  }

  function target(s, force) {
    const key = `${stepI}:${s.axis}:${s.dia ?? s.pos ?? s.c}`;
    if (!force && key === lastTarget) return;
    lastTarget = key;
    const p = s.axis === 'x' ? (s.dia !== undefined ? app.els.guideX(s.dia) : app.els.guideXPos(s.pos)) : s.axis === 'z' ? app.els.guideZ(s.pos) : app.els.clearGuide();
    p.catch((e) => toast(e.message, 'warn'));
  }

  function move(d) { stepI = Math.max(0, Math.min(plan.steps.length, stepI + d)); lastTarget = ''; renderList(); applyStep(); }

  // gauges
  function drawSpindle() {
    const c = spCv.getContext('2d'), w = spCv.clientWidth, hh = spCv.clientHeight, dpr = devicePixelRatio || 1;
    if (!w) return;
    spCv.width = w * dpr; spCv.height = hh * dpr; c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const sp = st && st.sp, max = (sp && sp.max) || app.machine.spindle.maxRpm || 2000, rpm = st ? st.rpm : 0;
    const cx = w / 2, cy = hh * 0.78, R = Math.min(w * 0.42, hh * 0.68);
    const a0 = Math.PI * 0.85, a1 = Math.PI * 2.15, ang = (v) => a0 + (a1 - a0) * Math.min(1, v / max);
    c.lineCap = 'round';
    c.strokeStyle = '#2A313B'; c.lineWidth = 14; c.beginPath(); c.arc(cx, cy, R, a0, a1); c.stroke();
    const prog = sp && sp.prog;
    c.strokeStyle = prog ? '#1F6FEB' : '#3FB950'; c.beginPath(); c.arc(cx, cy, R, a0, ang(rpm)); c.stroke();
    if (prog) {   // program command marker and the pot override band (50..150 %)
      const base = sp.cmd / (sp.ov / 100);
      c.strokeStyle = 'rgba(210,153,34,0.35)'; c.lineWidth = 6; c.beginPath(); c.arc(cx, cy, R + 14, ang(base * 0.5), ang(base * 1.5)); c.stroke();
      const a = ang(sp.cmd); c.fillStyle = '#D29922';
      c.beginPath(); c.moveTo(cx + Math.cos(a) * (R + 22), cy + Math.sin(a) * (R + 22)); c.lineTo(cx + Math.cos(a - 0.06) * (R + 34), cy + Math.sin(a - 0.06) * (R + 34)); c.lineTo(cx + Math.cos(a + 0.06) * (R + 34), cy + Math.sin(a + 0.06) * (R + 34)); c.fill();
    }
    c.fillStyle = '#E6EDF3'; c.textAlign = 'center'; c.font = '600 40px JetBrains Mono, Menlo, monospace'; c.fillText(String(rpm), cx, cy - 6);
    c.font = '13px Inter, system-ui'; c.fillStyle = '#8B949E';
    let line = 'rpm · SPEED pot';
    if (prog) line = sp.frozen ? `thread: speed held` : `program ${Math.round(sp.cmd / (sp.ov / 100))} × pot ${sp.ov}%`;
    c.fillText(line, cx, cy + 16);
    if (prog && !sp.ctl && Math.abs(rpm - sp.cmd) > 0.15 * sp.cmd) { c.fillStyle = '#D29922'; c.fillText(`set ~${sp.cmd} by hand`, cx, cy + 34); }
    c.textAlign = 'left'; c.fillStyle = '#8B949E'; c.font = '600 11px Inter, system-ui, sans-serif'; c.fillText('SPINDLE', 10, 18);
  }

  function drawC() {
    const c = cCv.getContext('2d'), w = cCv.clientWidth, hh = cCv.clientHeight, dpr = devicePixelRatio || 1;
    if (!w) return;
    cCv.width = w * dpr; cCv.height = hh * dpr; c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const cx = w / 2, cy = hh / 2 + 6, R = Math.min(w, hh) * 0.36, ang = st ? st.c : 0;
    c.strokeStyle = '#30363D'; c.lineWidth = 2; c.beginPath(); c.arc(cx, cy, R, 0, Math.PI * 2); c.stroke();
    for (let i = 0; i < 36; i++) { const a = i * Math.PI / 18 - Math.PI / 2, l = i % 9 === 0 ? 12 : 5; c.beginPath(); c.moveTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R); c.lineTo(cx + Math.cos(a) * (R - l), cy + Math.sin(a) * (R - l)); c.stroke(); }
    const s = plan && plan.steps[stepI];
    if (plan) for (const t of plan.steps.filter((x) => x.axis === 'c')) { const a = t.c * Math.PI / 180 - Math.PI / 2; c.fillStyle = s && s.c === t.c ? '#D29922' : '#BC8CFF'; c.beginPath(); c.arc(cx + Math.cos(a) * (R + 9), cy + Math.sin(a) * (R + 9), 4, 0, Math.PI * 2); c.fill(); }
    const a = ang * Math.PI / 180 - Math.PI / 2;
    c.strokeStyle = '#E6EDF3'; c.lineWidth = 4; c.lineCap = 'round'; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(a) * (R - 8), cy + Math.sin(a) * (R - 8)); c.stroke();
    c.fillStyle = '#E6EDF3'; c.font = '600 22px JetBrains Mono, Menlo, monospace'; c.textAlign = 'right'; c.fillText(`${(ang || 0).toFixed(1)}°`, w - 10, 26);
    c.textAlign = 'left'; c.fillStyle = '#8B949E'; c.font = '600 11px Inter, system-ui, sans-serif'; c.fillText('C AXIS · tap = zero', 10, 18);
    if (s && s.axis === 'c') { const d = ((s.c - ang) % 360 + 540) % 360 - 180; c.fillStyle = Math.abs(d) < 0.2 ? '#3FB950' : '#D29922'; c.textAlign = 'right'; c.font = '600 15px JetBrains Mono'; c.fillText(Math.abs(d) < 0.2 ? 'at C ✓' : `${d > 0 ? '+' : ''}${d.toFixed(1)}°`, w - 10, hh - 10); }
  }

  function paintAxis(a, key) {
    const A = ax[key];
    if (!st) { A.num.textContent = '—'; return; }
    const v = key === 'x' ? 2 * Math.abs(st.x.pos) : st.z.pos;
    A.num.textContent = v.toFixed(3);
    const sa = st[key].stopA, sb = st[key].stopB;
    A.stops.textContent = [sa !== null ? `stop ${key === 'x' ? 'X+' : 'L'} ${fmt(key === 'x' ? 2 * Math.abs(sa) : sa, 2)}` : '', sb !== null ? `stop ${key === 'x' ? 'X-' : 'R'} ${fmt(key === 'x' ? 2 * Math.abs(sb) : sb, 2)}` : ''].filter(Boolean).join('   ') || (st[key].ena ? '' : 'axis disabled');
    const g = st.guide && st.guide.axis === key ? st.guide : null;
    A.root.classList.toggle('guided', !!g);
    A.root.classList.toggle('arrived', !!g && Math.abs(g.dist) < ARRIVE);
    if (g) {
      const dd = key === 'x' ? 2 * (Math.abs(g.target) - Math.abs(st.x.pos)) : g.dist;
      A.dist.textContent = Math.abs(g.dist) < ARRIVE ? 'on target ✓' : `to go ${dd > 0 ? '+' : ''}${dd.toFixed(3)}`;
      A.bar.style.width = `${Math.max(0, 100 - Math.min(100, Math.abs(dd) * 10))}%`;
    } else { A.dist.textContent = ''; A.bar.style.width = '0%'; }
  }

  renderList(); applyStep();
  return {
    show() { if (!plan && app.program) setPlan(app.program); requestAnimationFrame(() => { drawSpindle(); drawC(); sec.resize(); sec.draw(); }); },
    status(s) {
      st = s; paintAxis(null, 'x'); paintAxis(null, 'z');
      if (el.classList.contains('on')) {
        drawSpindle(); drawC();
        sec.set({ tool: { d: 2 * Math.abs(s.x.pos), z: zSign() * s.z.pos }, guide: s.guide ? (s.guide.axis === 'x' ? { axis: 'x', d: 2 * Math.abs(s.guide.target) } : { axis: 'z', z: zSign() * s.guide.target }) : null,
          stops: [s.z.stopA, s.z.stopB].map((v) => (v === null ? null : zSign() * v)) });
        const tg = stepCard.querySelector('[data-togo]');
        if (tg && s.guide) tg.textContent = Math.abs(s.guide.dist) < ARRIVE ? 'on target ✓' : `to go ${Math.abs(s.guide.axis === 'x' ? 2 * s.guide.dist : s.guide.dist).toFixed(3)}`;
      }
    },
  };
}
