// The right column for the pass cycles (Turn, Bore, Face, Groove, Thread, Taper): six tiles, one hint, one big button.
// runPanel = the same place while a cycle cuts: four numbers and what still works. feedPanel = plain feeding.
import { h, numpad, toast } from '../../ui.js';
import { B } from '../../els.js';
import { MODE, num, short, dia, stopOf, roles, names, outside, jobStep, stepWords, depthOf, deepest, leftAfter, clock, threadName, pickOf, prepDia, noZero } from './model.js';
import { airAbove } from './frompart.js';
import { advice, pickFeed, pickMaterial, pickTool, pickTail } from './pickers.js';
import { fits } from './scene.js';
import { toolIcon, isLive } from '../../tooldraw.js';
import { runButtons } from './runbits.js';

export const zeros = (t) => { const m = String(t).match(/^(.*?)(\.?0*)$/); return String(t).includes('.') && m[2] ? [m[1], h('s', {}, m[2])] : [t]; };
export const tile = (label, value, sub, fn, cls = '') => h('button.lt' + cls, { onclick: fn }, h('span', {}, label), h('b', {}, zeros(value)), sub ? h('i', {}, sub) : null);
export const row = (label, value, live) => { const b = h('b', {}, value ?? ''); return { el: h('div.lr', {}, h('span', {}, label), b), b, live }; };
// a live amber line in a .lsay: it follows the tool, hides the other amber lines and the step count while it speaks; then(text) is called at every status
export function liveWarn(L, say, f, then) { const c = h('i.warn'), o = [...say.querySelectorAll('i.warn'), ...say.querySelectorAll('span')]; c.hidden = true; say.append(c); L.live((s) => { const t = f(s) || ''; if (c.textContent !== t) c.textContent = t; c.hidden = !t; o.forEach((e) => { e.hidden = !!t; }); if (then) then(t); }); }
export const cap = (color, title, sub) => h('div.lcap', {}, h(`div.knob.${color}`), h('div', {}, h('b', {}, title), h('span', {}, sub)));
export const main = (label, value, fn, cls = '') => h('button.lmain.primary' + cls, { onclick: fn }, h('span', {}, label), value !== null && value !== undefined ? h('b', { 'data-main': 1 }, value) : null);

// tool and tailstock as small pictures
export function toolTiles(L, st) {
  const { app } = L, t = app.tool(app.active.tool), q = app.tool(app.active.tail), a = h('canvas'), b = h('canvas');
  requestAnimationFrame(() => { toolIcon(a, t || { kind: 'empty' }, { pad: 3, live: t && isLive(t) ? t.live || 'radial' : null }); toolIcon(b, q || { kind: 'empty' }, { pad: 3 }); });
  const wrong = t && st.mode !== MODE.PROGRAM && !fits(st, t);
  return [h('button.lt.pic', { 'data-k': 'tool', onclick: () => pickTool(L) }, a, h('div', {}, h('span', {}, 'tool'), h('em' + (wrong ? '.warn' : ''), {}, wrong ? 'not for this' : t ? t.name.replace(/\(.*\)/, '').trim() : 'choose'))),
    h('button.lt.pic', { 'data-k': 'tail', onclick: () => pickTail(L) }, b, h('div', {}, h('span', {}, 'tailstock'), h('em', {}, q ? q.name : 'empty')))];
}

// one amber sentence about what looks wrong, or nothing
export function hint(L, st) {
  const D = depthOf(st), deep = deepest(st), a = advice(L.app, st), r = roles(st), zs = stopOf(st, r[0]), tail = L.app.tool(L.app.active.tail), m = st.mode, p = Math.abs(st.pitch);
  const B = L.bar(), f0 = B.z0, ze = stopOf(st, r[1]), out = outside(st), air = airAbove(B.part || { max: () => 0 }, st), plan = L.auto.plan(st), pass = m === MODE.TURN || m === MODE.TAPER || m === MODE.THREAD, zone = Math.max(zs ?? -Infinity, ze ?? -Infinity), bd = Number.isFinite(zone) && B.part ? B.part.max(f0, zone) : 0;
  const Zf = `Z ${short(f0)}`.replace('-', '\u2212');
  if (pass && zs !== null && ze !== null && Math.max(zs, ze) < f0 - 1e-6) return `Nothing to cut here: the bar starts at ${Zf}. Is that right? Tap BAR`;
  if (pass && !(m === MODE.THREAD && st.pitch < 0) && zs !== null && zs > f0 + 0.05) return `Start Z is ${short(zs - f0, 2)} mm inside the bar: start in front of it`;
  if (m === MODE.THREAD && st.pitch > 0 && zs !== null && f0 - zs < Math.max(2, 1.5 * p) - 1e-6) return `Only ${short(Math.max(0, f0 - zs))} mm run-in: start ${short(Math.max(2, 2 * p), 1)} mm off the face or more`;
  if (m === MODE.THREAD && out && bd > 0) { const major = dia(Math.max(Math.abs(stopOf(st, r[2]) ?? 0), Math.abs(stopOf(st, r[3]) ?? 0))), pk = pickOf(st); if (major > 0 && bd > major + 0.05) return `The bar is Ø${short(bd)}. Turn it to Ø${short(pk ? prepDia(pk, true) : major, 2)} first`; }
  if (m === MODE.TURN && out && bd > 0 && stopOf(st, r[2]) !== null && bd > dia(stopOf(st, r[2])) + 0.05) return `The bar is Ø${short(bd)}: the first pass takes ${short((bd - dia(stopOf(st, r[2]))) / 2, 2)} mm more`;
  if (air) return air;
  if (m === MODE.THREAD && st.maxRpm > 0 && st.rpm > st.maxRpm) return `SPEED below ${st.maxRpm} rpm for this pitch`;
  if (m === MODE.FACE && tail && /centre$/.test(tail.kind) && stopOf(st, r[3]) !== null && dia(stopOf(st, r[3])) < 14) return 'There is a centre in the tailstock: stop at Ø14 or take it out';
  if (m === MODE.FACE && D > 15) return `${short(D, 1)} mm off the face? Check end Z`;
  if (a && a.ap && deep && !st.pbp && !(plan && plan.once) && m !== MODE.THREAD && m !== MODE.CUT && deep > a.ap * 1.6) return `${m === MODE.FACE ? '' : 'Ø '}${short(deep * (m === MODE.FACE ? 1 : 2), 2)} per pass is a lot for ${a.name}: better ${short(a.ap * (m === MODE.FACE ? 1 : 2), 1)}`;
  if (a && st.rpm > 0 && m !== MODE.THREAD && Math.abs(st.rpm - a.rpm) > 0.4 * a.rpm) return `Set SPEED to ${a.rpm} rpm`;
  if (a && st.rpm > 0 && m === MODE.THREAD && st.rpm > a.rpm * 1.3) return `Slower is safer: ${a.rpm} rpm`;
  if (plan && plan.hint.why && !plan.typed && !st.pbp && !jobStep(st)) return `Lighter passes: ${plan.hint.why}`;
  return '';
}
export function cyclePanel(L) {
  const { app } = L;
  return {
    get done() { return done; }, get deepButton() { return deepButton; },      // the cuts (pass.js, taper.js) end their cycle in the same words
  };
  // START would be refused: the pass is deeper than the machine allows (limits are in Settings). One blue button sets what the ELS offers
  function deepButton(st) {
    const d = st.deep; if (!d || st.done === 1) return null;
    if (d.once) return cap('white', 'TOO DEEP', 'take less: measure again');
    const u = d.face ? ' mm' : '', o = d.face ? '' : 'Ø ';
    return d.peck > 0 ? main(`PECK EVERY ${short(d.peck, 2)}`, 'then START', () => app.els.deepOk().catch(L.err), '.two') : main(`${d.need} PASSES`, `up to ${o}${short(d.limit, 2)}${u} each`, () => app.els.deepOk().catch(L.err), '.two');
  }
  function done(side, st) {
    const thr = st.mode === MODE.THREAD, size = st.mode === MODE.TURN || st.mode === MODE.CUT, two = st.done === 2, once = h('button.big', { onclick: () => app.els.code(343).catch(L.err) }, 'ONE MORE PASS'), fresh = h('button.big', { onclick: () => app.els.code(342).then(() => { if (app.points) app.points.fresh(true); }).catch(L.err) }, 'NEW PART');
    side.append(h('div.lsay.done', {}, h('b', {}, two ? (thr ? (st.take > 0 ? `${short(st.take / 2)} mm deeper` : 'Once more, the same size') : st.take > 0 ? `${short(st.take)} mm still to take off` : 'Once more, the same size') : thr ? 'Try the nut. Too tight?' : size ? 'Done. Measure it.' : 'Done.'), h('i', {}, two ? 'START cuts one pass' : thr ? 'Leave the part in the chuck, the ELS keeps the thread' : size ? `it should be Ø${num(dia(stopOf(st, roles(st)[3])))}` : '')));
    if (two) { side.append(h('div.lact', {}, h('div.lcol', {}, fresh), startCap(st, L))); return; }
    side.append(h('div.lpair', {}, once, fresh), h('div.lact', {}, thr ? main('0.05 MM DEEPER', 'and one more pass', () => app.els.code(344).catch(L.err), '.two') : size ? main('TYPE THE MEASURED Ø', 'the last cut follows it', () => measured(st), '.two') : main('ONE MORE PASS', 'the same depth', () => app.els.code(343).catch(L.err), '.two')));
    if (!thr && !size) once.remove();
  }
  async function measured(st) {
    const want = dia(stopOf(st, roles(st)[3])), v = await numpad({ title: 'Which Ø did you measure?', unit: 'mm', hint: `it should be ${num(want)}`, check: (q) => (Math.abs(q - want) > 2 ? 'More than 2 mm off: measure again' : null) }); if (!(v > 0)) return;
    const was = L.st.x.pos, P = app.points, zm = [stopOf(st, 'zr'), stopOf(st, 'zl')].filter((z) => z !== null), blade = () => { const c = P.part.doneZ ?? st.z.pos; for (let q = 0; q <= 6; q += 0.25) for (const z of [c - q, c + q]) if (Math.abs((outside(st) ? P.part.at(z) : P.part.wall(z)) - want) < 0.01) return z; return null; }, Z = st.mode === MODE.CUT ? blade() : zm.length === 2 ? Math.max(P.faceZ(), Math.min(...zm)) * 0.5 + Math.max(...zm) * 0.5 : null; app.zeroing = true; try { await app.els.num(v); await app.els.code(348); } catch (e) { app.zeroing = false; L.err(e); return; }
    if (await L.until((s) => Math.abs(s.x.pos - was) > 1e-6, 900)) app.originMoved('x', L.st.x.pos - was); app.zeroing = false; if (Z !== null && P.part.measured(Z, v, !outside(st))) P.tell(); const e = (v - want) * (outside(st) ? 1 : -1);
    toast(Math.abs(e) < 0.005 ? 'On size' : e > 0 ? `${short(v - want)} mm too big. START takes it off in one pass` : `Ø is ${short(Math.abs(e))} mm past the size. X is corrected for the next part`, e >= -0.005 ? 'ok' : 'warn', 7000);
  }
}
const stepShort = (st, step) => { const s = stepWords(st, step); return /[:?]/.test(s) ? s.replace(/([:?]).*$/, (m, c) => (c === '?' ? '?' : '')) : s; };
export function startCap(st, L) {
  const zero = noZero(st); if (zero) return main(zero === 'x' ? 'touch the bar, then' : 'touch the face, then', zero === 'x' ? 'SET Ø' : 'SET Z', () => L.openZeros(zero));
  const S = st.sp || {}; if (S.wait) return cap('white', S.wait === 2 ? 'F or R, then RESET' : 'RESET on the panel', 'starts the spindle');
  return cap('green', 'START on the panel', st.setup ? 'the tool drives in and cuts' : st.done === 2 ? 'one pass' : 'first shows the way');
}

export function runPanel(L) {
  const { app } = L;
  return {
    key: (st) => JSON.stringify([st.mode, st.paused, st.hold, st.sp && st.sp.wait, st.pitch, st.aux, st.away, st.pbp, st.state]),
    paint(side, st) {
      const thr = st.mode === MODE.THREAD, face = st.mode === MODE.FACE, D = depthOf(st) || 0, r = roles(st), [zs, ze, xs, xe] = r.map((k) => stopOf(st, k)), R = [];
      const a = row(face ? 'this pass Z' : st.mode === MODE.TAPER || st.cutoff ? 'now Ø' : 'this pass Ø'), b = row(face ? names(st)[1] : thr ? names(st)[3] : names(st)[3]), c = row(face || st.mode === MODE.CUT ? 'Ø to go' : 'Z to go'), d = row('time left'); R.push(a, b, c, d);
      b.b.replaceChildren(...zeros(face ? num(ze) : num(dia(xe)))); side.append(h('div.lrows.tight', {}, R.map((q) => q.el)));
      L.live((s) => { const k = leftAfter(s, Math.max(1, s.op), D); a.b.textContent = s.mode === MODE.TAPER || s.cutoff ? num(dia(s.x.pos)) : face ? num(ze + (zs - ze) * k) : num(dia(xe + (xs - xe) * k)); const q = L.runs; c.b.textContent = q ? num(face || s.mode === MODE.CUT ? 2 * q.toGo : q.toGo) : ''; d.b.textContent = q && q.left !== null && q.left !== undefined && q.rpm ? clock(q.left) : '…'; });
      if (st.paused || st.hold === 2) { const w = st.sp && st.sp.wait; side.append(h('div.lpause', {}, h('b', {}, w ? 'The spindle is off' : `Paused in pass ${st.op}`), h('span', {}, w ? 'RESET on the panel starts it, then START goes on' : 'START on the panel goes on. STOP CYCLE ends it')), h('div.lact', {}, w ? cap('white', 'RESET, then START', 'on the panel') : cap('green', 'START on the panel', 'goes on where it stopped'))); return; }
      side.append(h('div.cutbar', {}, runButtons(L, st)));
      if (thr) side.append(h('div.lsay', {}, h('b', {}, threadName(st)), h('i', {}, 'PAUSE waits until the tool is out')));
      else { const f = h('b', {}, num(Math.abs(st.pitch), 2)); side.append(h('div.lfeed', {}, h('button', { 'aria-label': 'less feed', onclick: () => app.els.tap(B.MINUS).catch(L.err) }, '−'), h('div', {}, h('span', {}, 'feed, mm per turn'), f), h('button', { 'aria-label': 'more feed', onclick: () => app.els.tap(B.PLUS).catch(L.err) }, '+'))); }
      side.append(h('div.lact.slim', {}, h('div.lcap', {}, h('div.knob.yellow'), h('div.knob.black'), h('div', {}, h('b', {}, 'PAUSE and STOP'), h('span', {}, 'are on the panel')))));
    },
    scene: (st) => (st.cutoff ? L.panels.cutoff.scene(st) : st.mode === MODE.TAPER ? L.panels.taper.scene(st) : L.cycleScene(st)),
  };
}

export function feedPanel(L) {
  const { app } = L, FEEDS = [0.05, 0.1, 0.15, 0.2, 0.3];
  return {
    key: (st) => JSON.stringify([st.mode, st.on, st.paused, st.pitch, st.x.stopA, st.x.stopB, st.z.stopA, st.z.stopB, st.sp && st.sp.wait, app.active, app.workMaterial, Math.round((st.rpm || 0) / 25)]),
    paint(side, st) {
      const X = st.mode === MODE.XFEED, p = Math.abs(st.pitch), a = advice(app, st, 'rough'), m = app.material(app.workMaterial), ch = (v) => h('button.lchip' + (Math.abs(p - v) < 1e-6 ? '.on' : ''), { onclick: () => L.setFeed(v) }, num(v, 2));
      if (st.on) {
        const f = h('b', {}, num(p, 2)), c = row(X ? 'Ø to go' : 'Z to go'), d = row('time left'); side.append(h('div.lrows', {}, c.el, d.el));
        L.live((s) => { const k = X ? (s.pitch > 0 ? 'xi' : 'xo') : s.pitch >= 0 ? 'zl' : 'zr', e = stopOf(s, k), q = e === null ? null : Math.abs(e - s[X ? 'x' : 'z'].pos); c.b.textContent = q === null ? 'no limit' : num(X ? 2 * q : q); d.b.textContent = q === null || !s.rpm ? '…' : clock(q / (Math.abs(s.pitch) * s.rpm)); });
        side.append(h('div.lfeed', {}, h('button', { onclick: () => app.els.tap(B.MINUS).catch(L.err) }, '−'), h('div', {}, h('span', {}, 'feed, mm per turn'), f), h('button', { onclick: () => app.els.tap(B.PLUS).catch(L.err) }, '+')), h('div.lact', {}, h('div.lcap', {}, h('div.knob.black'), h('div', {}, h('b', {}, 'STOP on the panel'), h('span', {}, 'ends the feed'))))); return;
      }
      side.append(h('div.lchips', {}, FEEDS.map(ch), h('button.lchip', { onclick: () => pickFeed(L) }, 'MORE')), h('div.ltiles', {}, tile('along', X ? 'X' : 'Z', X ? 'to the centre' : 'to the chuck', () => app.els.tap(X ? B.MODE_GEARS : B.MODE_XGEAR).catch(L.err), '.word'), tile('direction', st.pitch < 0 ? 'back' : 'forward', st.pitch < 0 ? (X ? 'away from the centre' : 'to the tailstock') : X ? 'to the centre' : 'to the chuck', () => app.els.tap(B.REVERSE).catch(L.err), '.word'),
        toolTiles(L, st)[0], tile('material', m ? m.name.split(' ')[0] : 'choose', a ? `${a.rpm} rpm, feed ${short(a.f)}` : 'for speed and feed', () => pickMaterial(L), m ? '.word' : '.word.none')), h('div.sp'),
        h('div.lact', {}, st.sp && st.sp.wait ? startCap(st, L) : cap('green', 'START on the panel', `feeds along ${X ? 'X' : 'Z'} until STOP or the limit`)));
    },
    scene: (st) => L.plainScene(st, { limits: true, lock: !!st.on }),
  };
}
