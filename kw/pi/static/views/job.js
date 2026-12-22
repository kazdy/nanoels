// The job panel of the Run view: one panel per mode (TURN, FACE, GROOVE, THREAD, FEED). Same idea as the Nextion:
// it says where to drive the tool and has one big button, "SET ... HERE". Typing a size is always the alternative.
import { h, clear, fmt, numpad, toast } from '../ui.js';
import { B } from '../els.js';
import { MODE, PICKS, passMode, cycleFields, TAPERS, halfAngle, ratioOf, taperName, checkSize, prepDia, taperEnd, taperLen } from '../threads.js';
import { cutting } from '../cutting.js';
import { openPicker, threadSetup, prepSetup } from './picker.js';

const JOBS = [['TURN', MODE.TURN, B.MODE_TURN], ['FACE', MODE.FACE, B.MODE_FACE], ['GROOVE', MODE.CUT, B.MODE_CUT], ['THREAD', MODE.THREAD, B.MODE_THREAD], ['TAPER', MODE.TAPER, B.MODE_CONE], ['FEED', MODE.FEED, B.MODE_GEARS]];
const SIDE = { zr: ['z', 'b'], zl: ['z', 'a'], xo: ['x', 'b'], xi: ['x', 'a'] };
export const stopOf = (st, k) => { const v = st[k[0]][k === 'zl' || k === 'xi' ? 'stopA' : 'stopB']; return v === undefined ? null : v; };

// next thing to set, like kwNextStep() in the firmware: { k: field | 'start' | 'thread', n, of }
export function jobStep(st) {
  if (st.on || !passMode(st.mode)) return null;
  const r = cycleFields(st.mode, st.pitch, st.aux !== false), has = r.map((k) => stopOf(st, k) !== null);
  if (st.mode === MODE.CUT) return !has[2] ? { k: r[2], n: 1, of: 2, role: 2 } : !has[3] ? { k: r[3], n: 2, of: 2, role: 3 } : null;
  if (st.mode === MODE.THREAD) return !has[2] || !has[3] ? { k: 'thread', n: 1, of: 3 } : !has[0] ? { k: r[0], n: 2, of: 3, role: 0 } : !has[1] ? { k: r[1], n: 3, of: 3, role: 1 } : null;
  if (!has[0] || !has[2]) return { k: 'start', n: 1, of: 3 };
  if (st.mode === MODE.TAPER) return !has[3] ? { k: r[3], n: 2, of: 3, role: 3 } : !has[1] ? { k: 'thick', n: 3, of: 3 } : null;
  const a = st.mode === MODE.FACE ? 3 : 1, b = st.mode === MODE.FACE ? 1 : 3;
  return !has[a] ? { k: r[a], n: 2, of: 3, role: a } : !has[b] ? { k: r[b], n: 3, of: 3, role: b } : null;
}
const NAMES = { [MODE.TURN]: ['Start Z', 'End Z', 'Start Ø', 'Final Ø'], [MODE.FACE]: ['Start Z', 'Final Z', 'Start Ø', 'End Ø'], [MODE.CUT]: ['', '', 'Start Ø', 'Bottom Ø'] };
const names = (st) => NAMES[st.mode] || (st.mode === MODE.TAPER ? ['Start Z', 'End Z', st.aux !== false ? 'Bar Ø' : 'Hole Ø', st.aux !== false ? 'Thin end Ø' : 'Wide end Ø'] : null) || (st.aux !== false ? ['Start Z', 'Thread end Z', 'Outside Ø', 'Root Ø'] : ['Start Z', 'Thread end Z', 'Bore Ø', 'Thread Ø']);

export function jobPanel(app) {
  let st = null, sig = '';
  const err = (e) => toast(e.message, 'err');
  const tabs = h('div.jobtabs', {}, ...JOBS.map(([l, m, code]) => h('button', { 'data-m': m, onclick: () => app.els.tap(code).catch(err) }, l)));
  const cv = h('canvas'), pic = h('div.jobpic', {}, cv), dims = h('div.jobdims'), opts = h('div.jobopts'), advice = h('div.jobadvice'), act = h('div.jobact');
  const root = h('div.job', {}, tabs, pic, dims, opts, advice, act);

  const set = (k, v) => app.els.stopSet(SIDE[k][0], SIDE[k][1], v).catch(err);
  const keep = () => { const o = {}; for (const k of ['zr', 'zl', 'xo', 'xi']) { const v = stopOf(st, k); if (v !== null) o[k] = v; } return o; };
  async function typeSize(k, name) {
    const isX = k[0] === 'x', cur = stopOf(st, k);
    const labels = Object.fromEntries(cycleFields(st.mode, st.pitch, st.aux !== false).map((q, n) => [q, names(st)[n]]).concat(passMode(st.mode) ? [] : [['zr', 'Start Z'], ['zl', 'End Z'], ['xo', 'Start Ø'], ['xi', 'End Ø']]));
    const check = (v) => { const c = checkSize(k, isX ? -Math.abs(v) / 2 : v, (q) => stopOf(st, q), st.mode, st.pitch, st.aux !== false, (q) => labels[q]); return c && c.error; };
    const v = await numpad({ check, title: name, unit: 'mm', value: cur === null ? '' : fmt(isX ? 2 * Math.abs(cur) : cur), allowNeg: !isX, hint: isX ? 'type the diameter' : 'type Z from the face',
      here: { label: `Set ${name} here`, pos: () => (isX ? `Ø${(2 * Math.abs(st.x.pos)).toFixed(3)}` : `Z ${st.z.pos.toFixed(3)}`) }, clearLabel: cur === null ? '' : `Clear ${name} only` });
    if (v === 'here') set(k, isX ? st.x.pos : st.z.pos);
    else if (v === 'clear') set(k, null);
    else if (v !== null && v !== 'auto' && v !== '') set(k, isX ? -Math.abs(v) / 2 : Number(v));
  }
  const setFeed = (v, thread) => app.els.setup({ ...(thread ? { mode: MODE.THREAD } : st.mode === MODE.THREAD ? { mode: MODE.TURN } : {}), pitch: v * (st.pitch < 0 ? -1 : 1), passes: st.passes, aux: st.aux !== false }).catch(err);
  const setThread = (p, o) => app.els.setup(threadSetup(p, o)).then(() => toast(`${p.label}: pitch, diameters and passes set`, 'ok')).catch(err);
  const pickFeed = () => openPicker(app, 'feed', { onFeed: setFeed, onThread: setThread });
  const pickThread = () => openPicker(app, PICKS[st.pick] && st.pick >= 28 ? 'inch' : 'metric', { onFeed: setFeed, onThread: setThread });

  function pickTaper() {
    const back = h('div.overlay'), close = () => back.remove(), use = (cone) => { close(); app.els.setup({ mode: MODE.TAPER, cone, aux: st.aux !== false }).catch(err); };
    const type = (title, unit, f, hint) => async () => { const v = await numpad({ title, unit, hint }); if (v > 0) use(f(v)); };
    back.append(h('div.dialog', { style: { width: '920px', maxWidth: '920px' } }, h('div.np-head', {}, h('div', {}, h('h2', {}, 'Which taper?'), h('div.dim.small', {}, 'pick one or type the angle; the half angle is what a compound slide would be set to')), h('button.ghost', { onclick: close }, '✕')),
      h('div.picktiles', {}, ...TAPERS.map((t) => h('button.picktile' + (Math.abs(t.ratio - st.cone) < 2e-5 ? '.on' : ''), { onclick: () => use(t.ratio) }, h('b', {}, t.label), h('span', {}, t.sub), h('i.off', {}, `${halfAngle(t.ratio).toFixed(3)}° half`)))),
      h('div.row', {}, h('button.big.primary', { style: { flex: 1 }, onclick: type('Half angle', '°', ratioOf.half, 'as on the compound slide') }, 'Half angle…'), h('button.big', { style: { flex: 1 }, onclick: type('Full angle', '°', ratioOf.full, 'both sides together') }, 'Full angle…'), h('button.big', { style: { flex: 1 }, onclick: type('1 : N', '', ratioOf.n, 'the diameter changes 1 mm on N mm of length') }, '1 : N…'))));
    back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });
    document.getElementById('layer').append(back);
  }

  const tile = (l, v, sub, fn, cls = '') => h('button.jobtile' + cls, { onclick: fn }, h('span', {}, l), h('b', {}, v), sub ? h('i', {}, sub) : null);

  // TAPER: Ø at the far end and the length. Give the Ø and the length comes out, or set end Z and the Ø comes out.
  const farName = () => (st.aux !== false ? 'Thick end Ø' : 'Narrow end Ø');
  function taperInfo() {
    const ext = st.aux !== false, [zs, ze, xs, xe] = cycleFields(MODE.TAPER, 1, ext).map((k) => stopOf(st, k)); if (zs === null || xe === null) return {};
    const toBar = xs === null ? 0 : taperLen(2 * Math.abs(xe), 2 * Math.abs(xs), st.cone, ext); if (ze === null) return { toBar };
    const e = taperEnd(zs, ze, xs ?? (ext ? -500 : 0), xe, st.cone, ext);
    return { toBar, d: st.thick ?? 2 * Math.abs(e.x), len: (st.thick === undefined && e.out ? e.z : ze) - zs, out: st.thick === undefined && e.out ? e.z : null };
  }
  const setThick = (d) => app.els.setup({ thick: d, aux: st.aux !== false, passes: st.passes }).catch(err);
  async function typeThick() {
    const ext = st.aux !== false, [, , xs, xe] = cycleFields(MODE.TAPER, 1, ext).map((k) => stopOf(st, k)), thin = 2 * Math.abs(xe), bar = 2 * Math.abs(xs), t = taperInfo();
    if (t.toBar === undefined) return toast(`Set start Z and the ${names(st)[3].replace(/^./, (c) => c.toLowerCase())} first`, 'err');
    const check = (v) => (ext ? v <= thin : v >= thin) ? `must be ${ext ? 'more than the thin end' : 'less than the wide end'}, Ø${fmt(thin)}` : xs !== null && (ext ? v > bar : v < bar) ? `the ${ext ? 'bar' : 'hole'} is Ø${fmt(bar)}` : '';
    const v = await numpad({ check, title: farName(), unit: 'mm', value: t.d === undefined ? '' : fmt(t.d), hint: 'the length comes out of the angle', chips: xs === null ? [] : [bar], clearLabel: t.d === undefined ? '' : 'Clear' });
    if (v === 'clear') set('zl', null); else if (typeof v === 'number') setThick(v);
  }

  function paint() {
    const put = (...e) => opts.append(...e.filter(Boolean));
    const pm = passMode(st.mode), r = cycleFields(st.mode, st.pitch, st.aux !== false), nm = names(st), step = jobStep(st), thr = st.mode === MODE.THREAD;
    for (const b of tabs.children) { b.classList.toggle('on', Number(b.dataset.m) === st.mode); b.disabled = st.on; }
    clear(dims); clear(opts); clear(advice); clear(act);
    dims.classList.toggle('three', st.mode === MODE.TAPER);
    const ti = st.mode === MODE.TAPER ? taperInfo() : null;
    if (pm) for (const i of ti ? [2, 3, 't', 0, 'l', 1] : st.mode === MODE.CUT ? [2, 3] : [2, 3, 0, 1]) {
      if (i === 't') { dims.append(tile(farName(), ti.d === undefined ? '—' : `Ø${fmt(ti.d)}`, ti.out ? `reached at Z ${ti.out.toFixed(2)}` : '', typeThick, step && step.k === 'thick' ? '.ask' : ti.d !== undefined ? '.set' : '')); continue; }
      if (i === 'l') { dims.append(tile('Length of the taper', ti.len === undefined ? '—' : ti.len.toFixed(2), '', typeThick, '.read')); continue; }
      const k = r[i], v = stopOf(st, k), ask = step && (step.k === k || (step.k === 'start' && v === null && (i === 0 || i === 2)));
      dims.append(tile(nm[i], v === null ? '—' : i < 2 ? fmt(v) : `Ø${fmt(2 * Math.abs(v))}`, '', () => typeSize(k, nm[i]), ask ? '.ask' : v !== null ? '.set' : ''));
    }
    if (!pm) for (const [k, l] of st.mode === 1 ? [['xo', 'Start Ø'], ['xi', 'End Ø']] : st.mode === MODE.FEED ? [['zr', 'Start Z'], ['zl', 'End Z']] : [['xo', 'Start Ø'], ['xi', 'End Ø'], ['zr', 'Start Z'], ['zl', 'End Z']]) {
      const v = stopOf(st, k);
      dims.append(tile(l, v === null ? 'no limit' : k[0] === 'z' ? fmt(v) : `Ø${fmt(2 * Math.abs(v))}`, '', () => typeSize(k, l), v !== null ? '.set' : '.none'));
    }
    if (thr) {
      const p = PICKS[st.pick], known = p && Math.abs(p.pitch - Math.abs(st.pitch)) < 1e-4;
      put(tile('Thread', known ? p.label : `p ${fmt(Math.abs(st.pitch))}`, 'tap to pick', pickThread, '.main'),
        tile(st.aux !== false ? 'First: the bar' : 'First: the hole', known ? `Ø${fmt(prepDia(p, st.aux !== false), 2)}` : '—', st.aux !== false ? 'turn it to size' : 'bore or drill it', () => known && app.els.setup(prepSetup(p, st.aux !== false)).catch(err)), tile('Hand', st.pitch < 0 ? 'Left' : 'Right', '', () => app.els.tap(B.REVERSE).catch(err)), st.starts > 1 ? tile('Starts', st.starts, '', () => app.els.tap(B.MULTISTART).catch(err)) : null);
    } else put(st.mode === MODE.TAPER ? tile(`Taper ${taperName(st.cone)}`, `${halfAngle(st.cone).toFixed(3)}°`, 'half angle · tap', pickTaper, '.main') : null, tile('Feed', fmt(Math.abs(st.pitch)), 'mm/rev · tap', pickFeed, '.main'));
    if (st.mode === MODE.TURN && PICKS[st.pick] && PICKS[st.pick].dia) { const p = PICKS[st.pick]; opts.append(tile('Then', p.label, 'cut the thread', () => app.els.setup({ ...threadSetup(p, { aux: st.aux !== false }) }).catch(err), '.main')); }
    if (pm) {
      opts.append(tile('Passes', st.on ? `${st.op}/${st.passes}` : st.passes, '', async () => { const v = await numpad({ title: 'Passes', int: true, value: st.passes, chips: [1, 2, 3, 5, 8, 12] }); if (v >= 1) app.els.setup({ passes: v, aux: st.aux !== false, pick: st.pick, starts: st.starts }).catch(err); }));
      if (st.mode === MODE.TURN || st.mode === MODE.TAPER || thr) opts.append(tile('Side', st.aux !== false ? 'Outside' : 'Inside', '', () => { const p = PICKS[st.pick]; app.els.setup(thr && p ? threadSetup(p, { left: st.pitch < 0, aux: st.aux === false }) : { aux: st.aux === false, passes: st.passes }).catch(err); }));
      if (['zr', 'zl', 'xo', 'xi'].some((k) => stopOf(st, k) !== null)) opts.append(tile('Clear', 'All', '', () => { for (const k of ['zr', 'zl', 'xo', 'xi']) set(k, null); }));
    } else for (const f of [0.05, 0.1, 0.15, 0.2, 0.3]) opts.append(tile('', f.toFixed(2), '', () => setFeed(f), Math.abs(Math.abs(st.pitch) - f) < 1e-6 ? '.on' : ''));

    // advice from the cutting data for the current material and diameter
    const mat = app.material((app.program && app.program.material) || 'c45'), start = stopOf(st, r[2]), end = stopOf(st, r[3]);
    const dia = Math.max(5, 2 * Math.abs(start !== null ? start : st.x.pos)), kind = thr ? 'thread' : st.mode === MODE.CUT ? 'groove' : 'rough';
    const cd = mat && cutting({ material: mat, kind, dia, machine: app.machine });
    if (cd && !cd.error) {
      const depth = start !== null && end !== null ? Math.abs(end - start) : 0, n = cd.ap && depth && (st.mode === MODE.TURN || st.mode === MODE.TAPER) ? Math.max(1, Math.ceil(depth / cd.ap)) : 0;
      const off = !st.rpm ? '' : Math.abs(st.rpm - cd.rpm) > 0.25 * cd.rpm ? ` (now ${st.rpm})` : ' ✓';
      advice.append(h('span', {}, `${mat.name}: ~${cd.rpm} rpm${off}${thr ? '' : `, feed ${fmt(cd.f)}`}${n ? `, ${n} passes of ${fmt(depth / n, 2)} mm` : ''}`));
      if (!st.on && !thr && (Math.abs(Math.abs(st.pitch) - cd.f) > 1e-6 || (n && n !== st.passes))) advice.append(h('div.sp'), h('button.sm', { onclick: () => app.els.setup({ pitch: cd.f * (st.pitch < 0 ? -1 : 1), passes: n || st.passes, aux: st.aux !== false }).catch(err) }, 'Use these'));
    }
    if (st.on && st.hold) act.append(h('div.jobgo.wait', {}, h('b', {}, st.prompt), h('span', {}, st.hold === 2 ? 'Green START on the machine goes on, STOP ends the cycle' : 'the tool retracts first, then it waits')));
    else if (st.on) act.append(h('div.jobgo.run', {}, h('b', {}, pm ? `Pass ${st.op} of ${st.passes * st.starts}` : 'Feeding'), h('span', {}, 'STOP is on the machine and at the top right')));
    else if (!step && pm && st.sp && st.sp.wait) act.append(h('div.jobgo.wait', {}, h('b', {}, 'The spindle is off'), h('span', {}, st.sp.wait === 2 ? 'Set F/0/R to F or R, press the blue RESET, then START' : 'Press the blue RESET, then START')));
    else if (!step) act.append(h('div.jobgo', {}, h('b', {}, pm ? (st.setup ? st.prompt : 'Ready') : 'Set the feed'), h('span', {}, pm ? 'Press START on the machine: first press shows the approach, second one runs' : 'Press START on the machine to feed along Z')));
    else {
      const role = step.role, go = step.k === 'start' ? 'Drive to the start corner' : step.k === 'thread' ? 'Which thread?' : step.k === 'thick' ? `Which ${farName().toLowerCase().replace('ø', 'Ø')}?` : role === 0 ? 'Drive in front of the part' : role === 1 ? (st.mode === MODE.FACE ? 'Where does facing end?' : 'Drive to the end of the cut') : role === 2 ? 'Drive to the outside Ø' : st.mode === MODE.TAPER ? `What is the ${nm[3].toLowerCase()}?`.replace('ø', 'Ø') : 'What is the final Ø?';
      const tip = step.k === 'start' ? (st.mode === MODE.TAPER ? 'where the taper starts: not at the face if you only want a part of it' : 'outside the diameter, just off the face') : step.k === 'thick' ? 'gives the length; or set end Z' : st.mode === MODE.TAPER && role === 3 ? (st.aux !== false ? 'at start Z, 0 = a sharp point' : 'at start Z') : step.k === 'thread' ? 'the size sets pitch, diameters and passes' : 'or type it';
      const x = `Ø${(2 * Math.abs(st.x.pos)).toFixed(3)}`, z = `Z ${st.z.pos.toFixed(3)}`, name = role !== undefined ? nm[role] : '';
      act.append(h('div.jobsay', {}, h('span', {}, `${step.n} of ${step.of}`), h('b', {}, go), h('i', {}, tip)),
        step.k === 'thread' ? h('button.jobset', { onclick: pickThread }, h('b', {}, 'Pick the thread'), h('span', {}, 'M / UN / G'))
          : step.k === 'thick' ? h('button.jobset', { onclick: () => setThick(2 * Math.abs(stopOf(st, r[2]))) }, h('b', {}, st.aux !== false ? 'Up to the bar' : 'Down to the hole'), h('span', {}, `Ø${fmt(2 * Math.abs(stopOf(st, r[2]) || 0))}, ${(ti.toBar || 0).toFixed(2)} long`))
          : step.k === 'start' ? h('button.jobset', { onclick: () => { set(r[0], st.z.pos); set(r[2], st.x.pos); } }, h('b', {}, 'Set start point here'), h('span', { 'data-pos': 'xz' }, `${x}   ${z}`))
            : h('button.jobset', { onclick: () => set(step.k, step.k[0] === 'x' ? st.x.pos : st.z.pos) }, h('b', {}, `Set ${name} here`), h('span', { 'data-pos': step.k[0] }, step.k[0] === 'x' ? x : z)),
        ...(step.k === 'thick' ? [h('button.jobtype', { onclick: typeThick }, 'Type')] : []),
        ...(step.role !== undefined ? [h('button.jobtype', { onclick: () => typeSize(step.k, name) }, 'Type')] : []));
    }
  }

  // picture: bar, what will be cut, the tool where it is now
  function draw() {
    const w = pic.clientWidth, hh = pic.clientHeight, dpr = devicePixelRatio || 1; if (!w || !hh || !st) return;
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(hh * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(hh * dpr); }
    const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, hh);
    const r = cycleFields(st.mode, st.pitch, st.aux !== false), v = r.map((k) => stopOf(st, k)), xt = Math.abs(st.x.pos), zt = st.z.pos;
    const R = Math.max(8, ...[v[2], v[3]].filter((a) => a !== null).map(Math.abs), Math.min(xt, 60)), L = Math.max(30, ...[v[0], v[1], zt].filter((a) => a !== null)) + 8, front = Math.max(6, -Math.min(0, zt, v[0] ?? 0) + 5);
    const k = Math.min((w - 40) / (L + front), (hh - 26) / (R * 1.35 + 4)), X = (z) => w - 20 - (z + front) * k, Y = (rad) => 14 + rad * k;      // the tool is on the operator's side: below the part
    c.fillStyle = '#2A313B'; c.fillRect(0, 0, Math.max(0, X(L) + 14), Y(R + 3 / k + 2));
    const bar = v[2] !== null && st.aux !== false ? Math.abs(v[2]) : R * 0.92;
    const g = c.createLinearGradient(0, Y(bar), 0, Y(0)); g.addColorStop(0, '#5E6A76'); g.addColorStop(0.4, '#9AA6B2'); g.addColorStop(1, '#5E6A76');
    c.fillStyle = g; c.fillRect(X(L), Y(0), X(0) - X(L), bar * k);
    c.strokeStyle = '#30363D'; c.setLineDash([12, 4, 2, 4]); c.beginPath(); c.moveTo(0, Y(0)); c.lineTo(w, Y(0)); c.stroke(); c.setLineDash([]);
    if (passMode(st.mode) && v[2] !== null) {
      const x1 = v[3] ?? st.x.pos, z0 = v[0] ?? 0, z1 = v[1] ?? zt, a = Math.abs(v[2]), b = Math.abs(x1), zz0 = st.mode === MODE.CUT ? zt : Math.max(0, Math.min(z0, z1)), zz1 = st.mode === MODE.CUT ? zt + 2 : Math.max(z0, z1);
      c.fillStyle = 'rgba(210,153,34,.45)'; c.strokeStyle = '#D29922'; c.lineWidth = 2;
      if (st.mode === MODE.TAPER && st.x && v[3] !== null) {      // only the piece between start Z and end Z
        const e = taperEnd(z0, z1, v[2], v[3], st.cone, st.aux !== false), P = [[z0, a], [z0, b], [e.z, Math.abs(e.x)], [e.out ? e.z : z1, a]];
        c.beginPath(); for (const [z, rad] of P) c.lineTo(X(z), Y(rad)); c.closePath(); c.fill(); c.stroke();
      }
      const px = X(zz1), py = Y(Math.min(a, b)), pw = (zz1 - zz0) * k, ph = Math.abs(a - b) * k;
      if (pw > 0 && st.mode !== MODE.TAPER) { c.fillRect(px, py, pw, ph); c.strokeRect(px, py, pw, ph); }
      if (st.mode === MODE.THREAD && pw > 0) { c.strokeStyle = '#F2CC60'; c.beginPath(); const p = Math.max(Math.abs(st.pitch) * k, 4); for (let q = 0, i = 0; q <= pw; q += p / 2, i++) c.lineTo(px + q, py + (i % 2 ? ph : 0)); c.stroke(); }
    }
    const tx = X(zt), ty = Y(xt); c.fillStyle = '#F0F6FC'; c.beginPath(); c.moveTo(tx, ty); c.lineTo(tx + 13, ty + 9); c.lineTo(tx + 13, ty + 30); c.lineTo(tx + 1, ty + 30); c.closePath(); c.fill();
    c.strokeStyle = 'rgba(88,166,255,.5)'; c.setLineDash([4, 4]); c.beginPath(); c.moveTo(tx, 0); c.lineTo(tx, hh); c.moveTo(0, ty); c.lineTo(w, ty); c.stroke(); c.setLineDash([]);
  }

  return { root, draw,
    status(s) {
      st = s;
      const k = JSON.stringify([s.on, s.mode, s.pitch, s.starts, s.passes, s.op, s.aux, s.pick, s.cone, s.thick, s.setup, s.setup || s.hold ? s.prompt : '', s.hold, s.sp && s.sp.wait, s.x.stopA, s.x.stopB, s.z.stopA, s.z.stopB, Math.round(s.rpm / 20)]);
      if (k !== sig) { sig = k; paint(); }
      else for (const e of act.querySelectorAll('[data-pos]')) e.textContent = [e.dataset.pos.includes('x') ? `Ø${(2 * Math.abs(s.x.pos)).toFixed(3)}` : '', e.dataset.pos.includes('z') ? `Z ${s.z.pos.toFixed(3)}` : ''].filter(Boolean).join('   ');
      draw();
    } };
}
