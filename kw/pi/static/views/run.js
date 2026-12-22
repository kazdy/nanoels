// RUN: big DRO with guide targets, spindle gauge with program override, C axis dial, step-by-step guidance
// (DRO-guided manual machining) and a live section view. All motion happens on the machine: this screen sets targets
// and stops on the H5, which then stops the jog exactly there.
import { h, clear, fmt, numpad, toast, pick } from '../ui.js';
import { B } from '../els.js';
import { jobPanel } from './job.js';
import { guideView } from './guide.js';

const ARRIVE = 0.0051;

export function mount(el, app) {
  let st = null, guiding = false;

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
    q('Z = value', 'type it', async () => { const v = await numpad({ title: 'Z here equals', unit: 'mm', allowNeg: true }); if (v !== null && v !== 'auto') { await app.els.num(Math.abs(v)); await app.els.tap(B.Z); } }),
    q('GO TO Ø', 'stops there', async () => { const v = await numpad({ title: 'Go to diameter', unit: 'mm', hint: 'Jog X: the axis stops exactly there.' }); if (v > 0) goTo('x', v); }),
    q('GO TO Z', 'stops there', async () => { const v = await numpad({ title: 'Go to Z', unit: 'mm', allowNeg: true }); if (v !== null && v !== 'auto' && v !== '') goTo('z', Number(v)); }),
    q('STEP', 'jog step', () => app.els.tap(B.STEP)),
    h('button.primary', { onclick: choose }, 'GUIDE ME', h('span.sub', {}, 'a whole part')));

  const spCv = h('canvas'), cCv = h('canvas');
  const gauges = h('div.gauges', {}, h('div.card.tight.gauge', {}, spCv), h('div.card.tight.gauge', { onclick: () => app.els.czero().then(() => toast('C zero set here', 'ok')) }, cCv));
  const left = h('div.dro', {}, ax.x.root, ax.z.root, quick, gauges);

  const job = jobPanel(app);
  const guide = guideView(app, { onClose: () => show(false) });
  const main = h('div.run', {}, left, job.root);
  el.append(main, guide.root);
  guide.root.style.display = 'none';
  function show(on) { guiding = on; guide.root.style.display = on ? '' : 'none'; main.style.display = on ? 'none' : ''; if (on) guide.resize(); if (st) paint(); }
  function goTo(axis, v) { show(true); guide.one(axis, v); if (st) guide.status(st); }
  app.guide = (p) => { if (!p) return; show(true); guide.load(p); if (st) guide.status(st); };
  app.guideView = guide;

  async function choose() {
    const items = [];
    if (app.program) items.push({ value: '__draft', label: app.program.title || app.program.name || 'Current part', sub: 'from Create' });
    for (const p of await app.api.programs().catch(() => [])) if (p.kind !== 'gcode') items.push({ value: p.name, label: p.title, sub: p.material });
    if (!items.length) { toast('Pick a ready program or make one in Create first', 'warn'); app.go('programs'); return; }
    const v = await pick({ title: 'Guide me through…', items });
    if (v) app.guide(v === '__draft' ? app.program : await app.api.program(v));
  }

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
    const prog = sp && sp.prog && sp.auto !== false;
    c.strokeStyle = prog ? '#1F6FEB' : '#3FB950'; c.beginPath(); c.arc(cx, cy, R, a0, ang(rpm)); c.stroke();
    if (prog) {   // program command marker and the pot override band (50..150 %)
      const base = sp.cmd / (sp.ov / 100);
      c.strokeStyle = 'rgba(210,153,34,0.35)'; c.lineWidth = 6; c.beginPath(); c.arc(cx, cy, R + 14, ang(base * 0.5), ang(base * 1.5)); c.stroke();
      const a = ang(sp.cmd); c.fillStyle = '#D29922';
      c.beginPath(); c.moveTo(cx + Math.cos(a) * (R + 22), cy + Math.sin(a) * (R + 22)); c.lineTo(cx + Math.cos(a - 0.06) * (R + 34), cy + Math.sin(a - 0.06) * (R + 34)); c.lineTo(cx + Math.cos(a + 0.06) * (R + 34), cy + Math.sin(a + 0.06) * (R + 34)); c.fill();
    }
    c.fillStyle = '#E6EDF3'; c.textAlign = 'center'; c.font = '600 40px JetBrains Mono, Menlo, monospace'; c.fillText(String(rpm), cx, cy - 6);
    c.font = '13px Inter, system-ui'; c.fillStyle = '#8B949E';
    let line = sp && sp.auto === false ? 'MANUAL · knob drives the spindle' : 'rpm · SPEED knob';
    if (sp && sp.wait) line = sp.wait === 2 ? 'F/0/R is at 0' : `press RESET: spindle ${sp.wait > 0 ? 'forward' : 'reverse'}`;
    else if (sp && sp.run && sp.ctl) line = sp.frozen ? 'thread: speed held' : prog ? `program ${Math.round(sp.cmd / (sp.ov / 100))} rpm` : 'program running';
    c.fillText(line, cx, cy + 16);
    if (sp && sp.run && sp.ctl && !sp.frozen && !sp.wait) { c.fillStyle = '#D29922'; c.font = '600 15px Inter, system-ui'; c.fillText(`speed + feed ${sp.ov}%`, cx, cy + 36); }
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
    const a = ang * Math.PI / 180 - Math.PI / 2;
    c.strokeStyle = '#E6EDF3'; c.lineWidth = 4; c.lineCap = 'round'; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(a) * (R - 8), cy + Math.sin(a) * (R - 8)); c.stroke();
    c.fillStyle = '#E6EDF3'; c.font = '600 22px JetBrains Mono, Menlo, monospace'; c.textAlign = 'right'; c.fillText(`${(ang || 0).toFixed(1)}°`, w - 10, 26);
    c.textAlign = 'left'; c.fillStyle = '#8B949E'; c.font = '600 11px Inter, system-ui, sans-serif'; c.fillText('C AXIS · tap = zero', 10, 18);
  }

  function paintAxis(a, key) {
    const A = ax[key];
    if (!st) { A.num.textContent = '—'; return; }
    const v = key === 'x' ? 2 * Math.abs(st.x.pos) : st.z.pos;
    A.num.textContent = v.toFixed(3);
    A.stops.textContent = st[key].ena ? '' : 'axis disabled';
    const g = st.guide && st.guide.axis === key ? st.guide : null;
    A.root.classList.toggle('guided', !!g);
    A.root.classList.toggle('arrived', !!g && Math.abs(g.dist) < ARRIVE);
    if (g) {
      const dd = key === 'x' ? 2 * (Math.abs(g.target) - Math.abs(st.x.pos)) : g.dist;
      A.dist.textContent = Math.abs(g.dist) < ARRIVE ? 'on target ✓' : `to go ${dd > 0 ? '+' : ''}${dd.toFixed(3)}`;
      A.bar.style.width = `${Math.max(0, 100 - Math.min(100, Math.abs(dd) * 10))}%`;
    } else { A.dist.textContent = ''; A.bar.style.width = '0%'; }
  }

  function paint() {
    if (guiding) { guide.status(st); return; }
    paintAxis(null, 'x'); paintAxis(null, 'z'); job.status(st); drawSpindle(); drawC();
  }
  return {
    show() { requestAnimationFrame(() => { drawSpindle(); drawC(); job.draw(); if (guiding) guide.resize(); }); },
    status(s) { st = s; if (el.classList.contains('on') || guiding) paint(); },
  };
}
