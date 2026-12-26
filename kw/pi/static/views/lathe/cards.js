// Big cards over the work: a program that waits for the operator (tool change, tailstock, measuring, turning the chuck, live tool)
// and an alarm. Steps in their order, each with its button and a tick; START on the panel goes on.
import { h, numpad, toast } from '../../ui.js';
import { num, short, dia } from './model.js';
import { toolIcon, drawFront } from '../../tooldraw.js';
import { cap } from './cycle.js';

export function pauseCard(L) {
  const { app } = L, ticks = new Map(); let auto = [], cur = null;
  const id = (st, p) => `${st.gc ? st.gc.prog : ''}|${p.line}|${p.text}`, has = (k, i) => (ticks.get(k) || new Set()).has(i);
  const tick = (k, i, v = true) => { const s = ticks.get(k) || new Set(); if (v) s.add(i); else s.delete(i); ticks.set(k, s); if (ticks.size > 30) ticks.delete(ticks.keys().next().value); L.repaint(); };
  L.freshTicks = () => ticks.clear();
  // the steps of this pause: { text, sub, btn, fn -> true when done, auto(st) }
  function steps(p, k) {
    const t = app.tool(p.id) || null, S = [], add = (text, o = {}) => S.push({ text, ...o });
    const part = (re) => { const q = String(p.text || '').split(/(?<=[.,]) /).find((v) => re.test(v)); return q ? q.replace(/[.,]$/, '').replace(/^./, (c) => c.toUpperCase()) : ''; }, given = t && app.offsetKnown(t) || Number(p.off) === 1, raw = p.z !== undefined && p.what === 'tool';
    const touchX = () => add(p.kind === 'bore' || p.inside ? 'Touch the hole, measure it, type it' : 'Touch the Ø with the tool, measure, type it', { btn: 'TYPE THE Ø', fn: () => L.measured() });
    const touchZ = () => { const z = raw ? Number(p.z) : 0; add(raw ? `Touch the raw face: it is Z ${num(z).replace(/\.?0+$/, '')}` : part(/face/i).replace(/: Z 0$/, '') || 'Touch the face', { btn: `Z = ${short(z)} HERE`, sub: raw && z < 0 ? `facing takes off ${short(-z)} mm` : '', fn: () => app.touchFace(z, { scope: raw ? 'all' : 'tool' }) }); };
    if (p.what === 'tool') { add(`Put ${p.id || 'the tool'} into the holder`, { sub: t ? t.name : '', btn: 'IT IS IN', fn: async () => { if (t) return app.setActive({ tool: t.id }); return true; } }); if (given) { add('Its Ø is known from Tools', { given: true }); if (raw) touchZ(); } else { touchX(); touchZ(); } }
    else if (p.what === 'tailtool') add(`Put ${p.id || 'it'} into the tailstock`, { sub: t ? t.name : part(/drill|tap|ream/i), btn: 'IT IS IN', fn: async () => { if (t) await app.setActive({ tail: t.id }); return true; } });
    else if (p.what === 'tail') { const z = Number(p.z), tap = p.kind === 'tap' || p.kind === 'die'; if (p.els) { add(`Put ${p.id || 'it'} into the tailstock`, { sub: t ? t.name : '', btn: 'IT IS IN', fn: async () => { if (t) await app.setActive({ tail: t.id }); return true; } }); add('Oil on it. The tailstock clamp stays open', { sub: 'it must slide while the chuck turns', btn: 'YES', fn: async () => true }); add(p.kind === 'die' ? 'Push the die on the end of the bar' : 'Push the tap into the hole', { sub: `keep pushing: the chuck turns ${short(Number(p.fwd) || 2)} forward, ${short(Number(p.back) || 0)} back at ${p.rpm}`, btn: 'READY', fn: async () => true }); return finish(S, k); } if (Number(p.rpm) > 0) add(`SPEED to about ${p.rpm} rpm`, { btn: 'OK', auto: (s) => s.rpm > 0 && Math.abs(s.rpm - p.rpm) < 0.15 * p.rpm, live: (s) => `${s.rpm} rpm now` }); add(`${p.kind === 'die' ? 'Cut with the die' : tap ? 'Tap' : p.kind === 'reamer' ? 'Ream' : 'Drill'} ${z > 0 ? `${short(z)} mm deep` : ''} by hand`, { sub: tap ? 'the spindle stands' : Number(p.peck) > 0 ? `clear the chips every ${short(Number(p.peck))} mm` : '', btn: 'DONE', fn: async () => true }); add('Take the tailstock back', { btn: 'IT IS BACK', fn: async () => { await app.setActive({ tail: null }); return true; } }); }
    else if (p.what === 'lock') { add('Spindle Lock on', { btn: 'IT IS ON', auto: (s) => !!(s.sim && s.sim.lock), fn: async () => true }); add('This is C = 0', { sub: 'the angles are counted from here', btn: 'C = 0 HERE', fn: async () => { await app.els.czero(); return true; } }); }
    else if (p.what === 'tailout') add('Take the tailstock back', { btn: 'DONE', fn: async () => { await app.setActive({ tail: null }); return true; } });
    else if (p.what === 'support') { add('Put the centre into the tailstock', { sub: t ? t.name : '', btn: 'IT IS IN', fn: async () => { if (t) await app.setActive({ tail: t.id }); return true; } }); add('Push it into the part and lock the tailstock', { btn: 'LOCKED', fn: async () => true }); }
    else if (p.what === 'measure') { const want = Number(p.d); add(`Measure the Ø${want ? `: it should be ${num(want)}` : ''}`, { btn: 'TYPE THE MEASURED Ø', fn: async () => { const v = await numpad({ title: 'Which Ø did you measure?', unit: 'mm', hint: want ? `it should be ${num(want)}` : '', check: (q) => (want && Math.abs(q - want) > 2 ? 'More than 2 mm off: measure again' : null) }); if (!(v > 0)) return false; if (!want || Math.abs(v - want) < 5e-4) { toast('On size', 'ok'); return true; } return app.touchOff('x', dia(L.st.x.pos) + v - want); } }); }
    else if (p.what === 'turn') { const c = Number(p.c); add(`Turn the chuck to C ${short(c)}`, { auto: (s) => Math.abs(((c - s.c) % 360 + 540) % 360 - 180) <= 0.25, live: (s) => { const q = ((c - s.c) % 360 + 540) % 360 - 180; return `${short(s.c, 1)}° now${Math.abs(q) > 0.25 ? `, ${Math.abs(q).toFixed(1)}° to go` : ''}`; } }); add('Lock it: Spindle Lock on', { btn: 'LOCKED', fn: async () => true }); }
    else if (p.what === 'height') { const y = Number(p.y) || 0; add(`Set the height to ${y > 0 ? '+' : ''}${num(y)}`, { sub: y ? `${short(Math.abs(y))} mm ${y > 0 ? 'above' : 'below'} the centre line` : 'the tip is on the centre line', btn: 'IT IS SET', fn: async () => true }); }
    else if (p.what === 'live') { if (Number(p.off) === 1) { add('Stop the live tool and take it out', { btn: 'DONE', fn: async () => true }); add('Spindle Lock off', { btn: 'DONE', fn: async () => true }); } else { const a = p.pos === 'axial'; add(a ? 'From the front: the cutter points at the chuck' : p.pos === 'angle' ? `Turn the live tool ${short(Number(p.ang) || 45)}° between the chuck and you` : 'From the side: the cutter points at the part', { sub: t ? t.name : '', btn: 'IT IS IN', fn: async () => { if (t) await app.setActive({ tool: t.id }); return true; } }); add('The tip is on the centre line', { btn: 'IT IS', fn: async () => true }); if (!(t && app.offsetKnown(t))) { touchX(); touchZ(); } add('The chuck stands still and is locked', { btn: 'LOCKED', auto: (s) => s.rpm === 0 && s.sim && s.sim.lock, fn: async () => true }); if (Number(p.rpm) > 0) add(`Live tool at ${p.rpm} rpm`, { btn: 'IT RUNS', fn: async () => true }); } }
    else { for (const s of p.steps && p.steps.length ? p.steps : [p.text]) add(s, { btn: 'DONE', fn: async () => true }); }
    return finish(S, k);
  }
  function finish(S, k) {
    const done = (i) => async () => { tick(k, i); return true; }; S.forEach((s, i) => { const f = s.fn; s.i = i; if (f) s.fn = async () => { if (await f()) tick(k, i); }; else s.fn = done(i); }); return S;
  }
  const nm = (p) => (app.tool(p.id) || {}).name || p.kind || '', title = (p) => ({ tool: `Mount ${p.id || 'the tool'}${nm(p) ? `: ${nm(p)}` : ''}`, tailtool: `Tailstock: ${nm(p)}`, tail: `${p.els ? 'The ELS turns' : 'By hand'}: ${nm(p)}`, lock: 'Lock the spindle', tailout: 'Tailstock back', support: 'Centre in', measure: 'Measure', height: 'Live tool height', turn: `Chuck to C ${short(Number(p.c))}`, live: Number(p.off) === 1 ? 'Live tool out' : `Live tool: ${nm(p).replace(/\s*\(live tool\)/, '')}` }[p.what] || 'The program waits');
  function picture(box, p) {
    if (p.what === 'height') { const y = Number(p.y) || 0, q = 75 - Math.max(-34, Math.min(34, 5 * y)); box.append(h('div', { html: `<svg viewBox="0 0 200 150" width="100%" height="260"><circle cx="140" cy="75" r="40" fill="#6C9FD0" stroke="#D9ECFC" stroke-width="2"/><path d="M6 75H194" stroke="#8FA3B8" stroke-width="1.5" stroke-dasharray="12 4 3 4"/><path d="M30 ${q - 6}h62v12H30z" fill="#C9D3DD" stroke="#1B222A"/><path d="M4 ${q - 16}h26v32H4z" fill="#59636F" stroke="#1B222A"/>${y ? `<path d="M100 75V${q}" stroke="#52AEFF" stroke-width="3"/>` : ''}</svg>` })); return; }
    const t = app.tool(p.id) || (/^(tail|tailtool|support)$/.test(p.what) ? { kind: p.kind || 'livecentre', d: Number(p.d) || 10, pitch: Number(p.p) || undefined, od: Number(p.od) || undefined, slot: 'tail' } : { kind: p.kind || 'turn', width: Number(p.w) || undefined, dia: Number(p.d) || undefined }), cv = h('canvas');
    if (p.what === 'measure') { box.append(h('div', { html: '<svg viewBox="0 0 200 150" width="100%" height="230"><path d="M70 20h110v60H70z" fill="#6C9FD0" stroke="#D9ECFC" stroke-width="2"/><path d="M98 8V104M152 8V104" stroke="#F7FBFF" stroke-width="3"/><path d="M98 104h54" stroke="#52AEFF" stroke-width="0"/><path d="M40 20v60" stroke="#52AEFF" stroke-width="4"/><path d="M40 20l-7 13h14zM40 80l-7-13h14z" fill="#52AEFF"/><path d="M48 20h22M48 80h22" stroke="#52AEFF" stroke-width="2"/></svg>' })); return; }
    if (['tool', 'tail', 'tailtool', 'support', 'live'].includes(p.what) && Number(p.off) !== 1 || p.what === 'tool') { box.append(cv); requestAnimationFrame(() => toolIcon(cv, t, { pad: 14, live: p.what === 'live' ? p.pos || 'radial' : null, ang: Number(p.ang) || 45 })); }
    const f = features(p); if ((p.what === 'live' && Number(p.off) !== 1 || p.what === 'turn' || p.what === 'lock') && f) { const c2 = h('canvas.front'); box.append(c2); L.front = { cv: c2, f, p, t }; if (p.what === 'live') cv.classList.add('half'); front(L.st); }
    if (!box.childElementCount) box.append(h('div.bigmark', {}, '!'));
  }
  // what the live tool makes, for the front view: from the part this program came from
  function features(p) {
    const rd = L.panels.program.rd; if (!rd) return null; const cs = [...new Set(rd.apply.filter((a) => a.m.k === 'C').map((a) => a.m.c))], F = [], m = rd.model();
    m.faceHoles.forEach((q) => F.push({ type: 'hole', angle: q.c, pcd: 2 * q.rad, dia: q.dia })); m.radialHoles.forEach((q) => F.push({ type: 'cross', angle: q.c, dia: q.dia, depth: m.rAt(q.z) - q.dBottom / 2 })); (m.angled || []).forEach((q) => F.push({ type: 'cross', angle: q.c, dia: q.dia, depth: Math.max(2, Math.abs(q.d0 - q.d) / 2) })); m.keyways.forEach((q) => F.push({ type: 'keyway', angle: q.c, width: q.width, depth: Math.max(1, m.rAt(q.z0) - q.dBottom / 2) }));
    if (m.flats) for (let i = 0; i < m.flats.n; i++) F.push({ type: 'flat', angle: m.flats.a0 + i * 360 / m.flats.n, af: m.flats.af }); m.faceSlots.forEach((q) => F.push({ type: 'slot', angle: q.c, width: q.width }));
    return F.length ? F : cs.map((c) => ({ type: 'hole', angle: c, pcd: 0, dia: 1 }));
  }
  function front(st) {
    const q = L.front; if (!q || !q.cv.isConnected) return; const cv = q.cv, dpr = Math.max(1, devicePixelRatio || 1), w = cv.clientWidth, hh = cv.clientHeight; if (!w) { requestAnimationFrame(() => front(L.st)); return; }
    const c = st ? st.c : 0, key = `${w}|${Math.round(c * 2)}`; if (q.key === key) return; q.key = key; cv.width = w * dpr; cv.height = hh * dpr; const x = cv.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, w, hh);
    const rd = L.panels.program.rd, want = Number(q.p.c), ang = q.f.map((f) => Math.abs(((f.angle - (Number.isFinite(want) ? want : 0)) % 360 + 540) % 360 - 180)), active = ang.indexOf(Math.min(...ang)), pos = q.p.pos || (q.f[0].type === 'hole' || q.f[0].type === 'slot' ? 'axial' : 'radial'); const d = rd.final.length ? 2 * Math.max(...rd.final.filter((p) => p.z < 40).map((p) => p.r)) : rd.bar.d;
    drawFront(x, { x: pos === 'radial' ? w * 0.6 : w / 2, y: hh / 2, r: Math.min(w * 0.3, hh * 0.36), d, c, features: q.f, active, cutter: { d: Number(q.t && q.t.dia) || Number(q.p.d) || 5, pos, tool: q.t && q.t.dia ? q.t : undefined } });
  }
  return {
    key: (st, p) => { const k = id(st, p); return `p${k}|${[...(ticks.get(k) || [])].join()}|${auto.join()}|${st.sp && st.sp.wait}|${st.reset}|${JSON.stringify(app.active)}`; },
    paint(box, st, p) {
      const k = id(st, p); cur = { k, S: steps(p, k) }; L.front = null; const picBox = h('div.pic'), S = cur.S, ok = (s) => s.given || has(k, s.i) || s.auto && s.auto(st); picture(picBox, p); auto = S.map((s) => (s.auto && s.auto(st) ? 1 : 0));
      const first = S.findIndex((s) => !ok(s)), all = first < 0; cur.live = [];
      const list = h('div.csteps', {}, S.map((s, i) => { const y = ok(s), sub = h('span', {}, s.sub || ''); if (s.live) { cur.live.push((q) => { sub.textContent = s.live(q); }); s.live(st); } return h('div.cstep' + (y ? '.done' : i === first ? '.now' : ''), {}, h('i', {}, y ? '✓' : String(i + 1)), h('div', {}, h('b', {}, s.text), s.sub || s.live ? sub : null), s.given ? null : y ? (s.btn ? h('button.again', { onclick: () => (/^(TYPE|Z =|C =|SET)/.test(s.btn) ? s.fn() : tick(k, i, false)) }, /^(TYPE|Z =|C =)/.test(s.btn) ? 'AGAIN' : 'UNDO') : null) : s.btn ? h('button' + (i === first ? '.primary' : ''), { onclick: () => s.fn().catch(L.err) }, s.btn) : null); }));
      const w = st.sp && st.sp.wait && st.mode !== 9 || st.reset;
      box.append(h('div.card2', {}, picBox, h('div.cbody', {}, h('h1', {}, title(p)), list, h('div.cfoot' + (all ? '.ready' : ''), {}, w ? cap('white', 'RESET, then START on the panel', 'the program goes on') : cap('green', 'START on the panel continues', p.els ? 'the chuck turns now' : all ? (p.away ? 'first the tool moves away, then the chuck turns' : 'everything is done') : 'when the steps are done')))));
      this.live(st);
    },
    live(st) { if (!cur) return; for (const f of cur.live || []) f(st); front(st); const a = cur.S.map((s) => (s.auto && s.auto(st) ? 1 : 0)); if (a.join() !== auto.join()) { auto = a; } },
  };
}

// ---------------------------------------------------------------- alarm: what happened and what to do, in order
const TODO = [
  [/NO LINK/, 'No link to the lathe control', ['The lathe works without this screen: use the Nextion and the panel', 'STOP on the panel stops the spindle and the axes', 'This screen comes back by itself when the link is there again']],
  [/e-?stop/i, 'E-STOP is pressed', ['Turn the red mushroom until it comes out', 'RESET: the machine is on again', 'Check X and Z. An axis may have been moved']],
  [/servo|drive|fault/i, 'A servo has a fault', ['Clear away what blocks the axis or the chuck', 'Press RESET', 'It comes back? Read the number on the drive in the cabinet']],
  [/reset|switch on|machine is off|relay/i, 'The machine is off', ['Look around the chuck: nothing in the way?', 'Press RESET on the panel: the machine is on']],
  [/position|zero|range|jog|move|on \/ off|stopped itself|els/i, 'The ELS stopped itself', ['Switch the lathe off and on at the main switch', 'Set X and Z again: touch the Ø and the face']],
];
export function alarmCard() {
  return { paint(box, text) { const t = TODO.find((q) => q[0].test(text)) || [null, text, ['Press STOP and look at the machine', 'Press RESET']]; const own = t[0] ? '' : 'What to do'; box.append(h('div.alarm', { role: 'alert' }, h('h1', {}, t[1]), own ? h('p', {}, own) : null, h('ol', {}, t[2].map((s) => h('li', {}, h('span', {}, s)))))); } };
}
