const app = window.kwApp, sim = app.sim, view = app.views.lathe, L = view.L, wait = (ms) => new Promise((r) => setTimeout(r, ms));
const M = await import('./views/lathe/model.js');
sim.setSpindleSwitch(0);
// no real time: run the simulator by hand, let its status reach the screens, draw at once
const OPT = { every: 1, off: 0, sheetEvery: 8, all: false }; window.sweepOpt = (o) => Object.assign(OPT, o);
const settle = async (v = L.view) => { if (OPT.real) { await wait(OPT.real); v.key = ''; v.draw(); return; } sim.step(60); await new Promise((r) => setTimeout(r, 0)); for (let i = 0; i < 20 && L.auto && L.auto.busy; i++) { sim.step(20); await new Promise((r) => setTimeout(r, 5)); } v.key = ''; v.draw(); };      // sizes that come from the part are there
const tiles = () => { const T = []; return { T, add(cv, l1, l2, bad, n) { if (!(OPT.all || bad.length || n % OPT.sheetEvery === 0)) return; const c = document.createElement('canvas'); c.width = 480; c.height = 318; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 480, 318); g.drawImage(cv, 2, 34, 476, 476 * cv.height / cv.width); g.fillStyle = bad.length ? '#ff6a5a' : '#ffd24a'; g.font = '13px sans-serif'; g.fillText((bad.length ? '! ' : '') + l1, 6, 14); g.fillStyle = '#9fd0ff'; g.fillText((l2 || '').slice(0, 84), 6, 29); T.push(c); },
  sheets() { const out = []; for (let i = 0; i < T.length; i += 16) { const c = document.createElement('canvas'); c.width = 480 * 4; c.height = 318 * 4; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); T.slice(i, i + 16).forEach((t, j) => g.drawImage(t, j % 4 * 480, Math.floor(j / 4) * 318)); out.push(c.toDataURL('image/png')); } return out; } }; };
// an amber warning in a .lsay must stay inside the box of the .lsay (and the box inside its column)
const overflow = () => { for (const b of document.querySelectorAll('.lathe .lsay')) { const w = [...b.querySelectorAll('i.warn')].find((e) => !e.hidden && e.offsetParent); if (!w) continue; const r = b.getBoundingClientRect(), q = w.getBoundingClientRect(); if (b.scrollHeight > b.clientHeight + 1 || q.bottom > r.bottom + 1 || q.right > r.right + 1) return w.innerText.replace(/\s+/g, ' ').slice(0, 80); } return ''; };
// text cut off in a button or tile: clipped() of clip.js (loaded into every page by e2e/app.mjs)
const TABS = { turn: [0, 25, 60, 30], bore: [0, 25, 20, 40], face: [-2, 1, 60, 10], groove: [null, null, 60, 40], cutoff: [null, null, 60, 0], thread: [-5, 25, 30, 26.2], taper: [0, 25, 60, 30], threadIn: [-5, 25, 26.2, 30], threadLeft: [25, -5, 30, 26.2], taperIn: [0, 25, 30, 45], taperAsk: [0, 25, 60, 30] };
const PLACES = { front: [61.3, -6], over: [60.88, 2], inside: [29.6, 10.3], far: [140, -50] };
const dia = (v) => (v === null ? null : 2 * Math.abs(v)), KEYS = ['zr', 'zl', 'xo', 'xi'], at = (st) => Object.fromEntries(KEYS.map((k) => [k, M.stopOf(st, k)]));
window.sweep = async (tab, cfg = {}) => {
  const PL = app.points; PL.name = ''; PL.part.fresh(); PL.change([], '', cfg.d || 0, cfg.face ?? null); const f0 = PL.faceZ(), tag = cfg.face !== undefined || cfg.d ? `bar ${cfg.d ? 'Ø' + cfg.d : 'auto'} from ${cfg.face ?? 'none'}` : '';
  const rows = [], TL = tiles(); let n = 0, k = 0;
  const base = tab.replace(/In$|Left$|Ask$/, ''); await L.openTab(base); await wait(300); if (base === 'thread') { await app.els.setup({ mode: 7, pitch: tab === 'threadLeft' ? -3 : 3, aux: tab !== 'threadIn' }).catch(() => {}); L.askWay = false; L.repaint(); }
  if (base === 'taper') await app.els.setup({ mode: 3, cone: 0.6, aux: tab !== 'taperIn' }).catch(() => {});
  const T = TABS[tab], use = [0, 1, 2, 3].filter((i) => T[i] !== null), lens = tab === 'cutoff' ? [null, 20] : [undefined];
  for (const [pn, [d, z]] of Object.entries(PLACES)) for (let m = 0; m < 1 << use.length; m++) for (const len of lens) {
    if (k++ % OPT.every !== OPT.off) continue;
    sim.guide = null; L.go = null; for (const k of KEYS) sim.setStop(k, null); sim.thick = null; sim.jobNew(); sim.setup = 0; sim.len = len ?? null; if (tab === 'taperAsk') sim.ratioSet = false;      // Which taper? is asked: the blue button picks it
    sim.x = -d / 2; sim.z = z; const r = M.roles(L.st), given = use.filter((_, i) => m >> i & 1), name = `${pn} [${given.map((i) => M.names(L.st)[i]).join(', ') || 'nothing'}${len ? ', length' : ''}]`;
    for (const i of given) sim.setStop(r[i], i < 2 ? T[i] : -T[i] / 2);
    await settle(); const st = L.st, s = L.view.s, step = M.jobStep(st), have = at(st), bad = [];
    const barTxt = document.querySelector('.lathe .barbtn')?.innerText.replace(/\s+/g, ' ') || '';
    const line = document.querySelector('.lathe') && (app.ui?.line?.text || (document.querySelector('#line .t') && document.querySelector('#line .t').innerText) || M.describe(st, true, {}).line), sideT = document.querySelector('.lathe .side').innerText.replace(/\s+/g, ' ');
    // what is drawn = what is written
    const out = M.outside(st), bar = (s.bar?.d ?? 0) / 2, bore = (s.bar?.bore ?? 0) / 2, lr = Math.abs(st.x.pos);
    const val = (q) => Number(String(q.value ?? '').replace('−', '-'));
    for (const q of s.dims) {
      if (q.type === 'dia' && q.value != null && q.state !== 'empty' && Math.abs(2 * q.r - val(q)) > 0.002) bad.push(`${q.label} says ${q.value}, drawn at Ø${(2 * q.r).toFixed(3)}`);
      if (q.type === 'z' && q.value != null && q.state !== 'empty' && Math.abs(q.z - val(q)) > 0.002) bad.push(`${q.label} says ${q.value}, drawn at ${q.z.toFixed(3)}`);
      if (out && q.type === 'dia' && q.value != null && q.state !== 'empty' && q.r > bar + 0.51 && !(q.state === 'ask' && step?.role === 3)) bad.push(`${q.label} ${q.value} is outside the drawn bar Ø${(2 * bar).toFixed(2)}`);
      if (q.type === 'dia' && q.value != null && q.state === 'ask' && step && (step.role === 2 || step.k === 'start') && !cfg.d && Math.abs(out ? Math.max(q.r, Math.abs(have[r[3]] ?? 0), ...s.dims.filter((d) => d.type === 'dia' && d.state === 'set').map((d) => d.r)) - bar : q.r - bore) > 0.51 && q.r <= 125) bad.push(`${q.label} asked at ${q.value}, but the ${out ? 'bar' : 'hole'} is drawn Ø${(2 * (out ? bar : bore)).toFixed(2)}`);
      if (q.state === 'empty' && q.r !== undefined && q.value != null) bad.push(`${q.label} empty with a value`);
    }
    if (!out && have[r[3]] !== null && have[r[2]] === null && Math.abs(bore - Math.abs(have[r[3]])) < 0.01) bad.push('hole drawn at the finished size');
    // no tab has steps: every number is a tile of the column (editor/cut.js, taper.js, pass.js ...), a number that is missing is an empty tag and the column says what is to give
    const numbered = base === 'taper';
    const side = document.querySelector('.lathe .side'), tileOf = (k) => side && side.querySelector(`button[data-size="${k}"]`);
    if (!numbered) {
      const col = side && side.querySelector('[data-cut]'); if (!col && !(base === 'thread' && L.askWay)) bad.push('the column of the cut is not there');
      if (/step \d of|SET .* HERE|BAR Ø IS HERE|PICK THE THREAD/.test(sideT)) bad.push('the old steps are still on the screen');
      const glow = s.dims.filter((q) => (q.state === 'ask' || q.live) && q.id !== 'zpos'); if (glow.length) bad.push(`a size glows: ${glow.map((q) => q.label)}`);
      const ids = base === 'cutoff' ? [r[2], 'len', r[3]] : base === 'groove' ? [r[2], r[3]] : [r[0], r[1], r[2], r[3]];
      for (const k of ids) { const D = s.dims.find((q) => q.id === k); if (!D) { bad.push(`${k} is not on the drawing`); continue; } const t = tileOf(k); if (!t && !(base === 'thread' && (k === r[2] || k === r[3]))) { bad.push(`${k} has no tile`); continue; }
        if (t && D.value != null && D.state !== 'empty') { const tv = t.querySelector('b').innerText.replace('\u2212', '-'); if (Math.abs(Number(tv) - Number(String(D.value).replace('\u2212', '-'))) > 0.002) bad.push(`${k}: tile says ${tv}, drawing says ${D.value}`); }
        if (t && D.state === 'empty' && !/add|not set/.test(t.querySelector('b').innerText)) bad.push(`${k}: empty on the drawing, ${t.querySelector('b').innerText} on the tile`); }
      const going = /SET THE NUMBERS/.test(sideT), start = /START on the panel|PECK|PASSES|TOO DEEP|CHANGE (THE )?END|GO TO|NEXT PASS|TOOL AWAY|BACK TO CUT/.test(sideT);
      if (step && !going) bad.push('numbers are missing but the button does not say so'); if (!step && going) bad.push('SET THE NUMBERS although every number is there');
      if (!step && !start) bad.push('everything is set and there is no START in the column');
      if (step && !/Set /.test(line)) bad.push(`numbers are missing, the top line says "${line}"`);
      if (/SET THE NUMBERS/.test(sideT) && /START on the panel/.test(sideT)) bad.push('SET THE NUMBERS and START together');
      const sc = side && side.querySelector('.cutbody'); if (sc && sc.scrollHeight > sc.clientHeight + 2) bad.push(`the column scrolls: ${String(sc.scrollHeight).replace(/\d/g, (d) => 'abcdefghij'[d])} of ${String(sc.clientHeight).replace(/\d/g, (d) => 'abcdefghij'[d])} ${[...sc.children].map((e) => e.className + ':' + String(e.offsetHeight).replace(/\d/g, (d) => 'abcdefghij'[d])).join(' ')} (a=0 b=1 ...) side ${side.className} ${[...side.children].map((e) => e.className + ':' + String(e.offsetHeight).replace(/\d/g, (d) => 'abcdefghij'[d])).join(' ')} ${String(side.offsetHeight).replace(/\d/g, (d) => 'abcdefghij'[d])}`);
    }
    if (numbered) {
      const D = (id) => s.dims.find((q) => q.id === id), T = M.taperInfo(st), ready = !step && !document.querySelector('.lathe .side .secinfo.warn');
      if (st.ratioSet === false && ((s.final && s.final.length) || (s.finalIn && s.finalIn.length))) bad.push('a taper is drawn although no angle is chosen');
      for (const id of ['near', 'far', 'len', 'ratio']) if (!D(id)) bad.push(`the ${id} of the taper is not on the drawing`);
      if (D('near') && D('near').value != null && have[r[3]] !== null && Math.abs(val(D('near')) - dia(have[r[3]])) > 0.002) bad.push(`the small end says ${D('near').value}, the ELS has Ø${dia(have[r[3]])}`);
      if (D('len') && D('len').value != null && D('len').type === 'len' && Math.abs(D('len').z1 - D('len').z0 - val(D('len'))) > 0.002) bad.push(`the length says ${D('len').value}, drawn ${D('len').z1 - D('len').z0}`);
      if (D('len') && D('len').value != null && T.len && Math.abs(val(D('len')) - T.len) > 0.01) bad.push(`the length says ${D('len').value}, the ELS cuts ${T.len}`);
      if (!document.querySelector('.lathe .side [data-cut="taper"]')) bad.push('the column of the taper is not there');
    }
    if (!step && !given.length) bad.push('ready without sizes');
    for (const q of s.dims) if (q.type === 'dia' && q.z < (s.bar?.z0 ?? 0) - 0.01) bad.push(`${q.label} points at the air, Z ${q.z.toFixed(2)}`);
    for (const t of s.threads || []) if (Math.min(t.z0, t.z1) < (s.bar?.z0 ?? 0) - 0.01) bad.push('thread drawn in front of the face');
    { const Z = (l) => s.dims.find((q) => q.type === 'z' && q.label.startsWith(l)), a = Z('start Z'), b = Z('end Z'), left = tab === 'threadLeft'; if (a && b && (a.state === 'empty' || b.state === 'empty') && a.state !== 'ask' && b.state !== 'ask' && (left ? a.z < b.z : a.z > b.z)) bad.push('start Z and end Z are on the wrong sides'); }
    if (tab === 'groove' && !step && st.z.pos <= f0 && !document.querySelector('.lathe .side .warn')) bad.push('ready to groove in the air, no word about it');
    if (base === 'thread' && out && have[r[3]] !== null && have[r[2]] === null && bar <= Math.abs(have[r[3]]) + 0.01) bad.push('bar drawn at the root of the thread');
    // the bar: where it starts is one number for the drawing, the button and the hints
    if (cfg.face !== undefined && Math.abs((s.bar?.z0 ?? 0) - f0) > 1e-9) bad.push(`bar.z0 ${s.bar?.z0} is not the start of the bar ${f0}`); else if ((s.bar?.z0 ?? 0) > f0 + 1e-9) bad.push(`bar.z0 ${s.bar?.z0} is behind the start of the bar ${f0}`);
    if (!barTxt.includes(`from Z ${M.short(f0)}`) || !barTxt.includes(cfg.d ? `Ø${M.short(cfg.d)}` : 'Ø auto')) bad.push(`BAR button says "${barTxt}", the bar starts at ${f0}`);
    { const o = overflow(); if (o) bad.push(`warning overflows its box: ${o}`); }
    for (const c of clipped()) bad.push(`text cut off: ${c}`); for (const c of hiddenParts()) bad.push(`hidden: ${c}`); { const t = document.body.innerText; if (/Ø\s*Ø/.test(t)) bad.push(`Ø twice: ${t.match(/.{0,20}Ø\s*Ø.{0,20}/)[0].replace(/\s+/g, ' ')}`); }
    // picture
    const b = document.querySelector('.lathe .side .lmain'), bt = b ? b.innerText.replace(/\s+/g, ' ') : ''; TL.add(L.view.cv, name, `${step ? `${step.n}/${step.of} ${M.stepWords(st, step)}` : 'ready'}  | ${bt}`, bad, n); n++;
    rows.push({ tab: tab + (tag ? ` [${tag}]` : ''), name, step: step && step.k, line, side: sideT.slice(0, 260), bt, bar: s.bar, dims: s.dims.map((q) => [q.label, q.value, q.state, q.type === 'dia' ? 2 * q.r : q.z]), bad });
  }
  return { rows, sheets: TL.sheets() };
};

// ---------------------------------------------------------------- Points and DRO (marks, names, tags), Chamfer, and the owner's way of adding points
const Z6 = [-20, -24, -28, -30, -32, -34.312].map((z) => ({ d: 57.359, z })), SETS = {
  six: Z6, mixed: [{ d: 30, z: -12 }, { d: 36, z: -3 }, { d: 40, z: 8 }, { d: 40, z: 20 }, { d: 25, z: -25 }], one: [{ d: 40, z: -15 }], one2: [{ d: 40, z: 15 }],
  loose: [{ d: 40, z: -10 }, { d: 30, z: null }, { d: null, z: 12 }, { d: 20, z: -20 }], steps1: [-1, -2, -3, -4, -5, -6, -7].map((z) => ({ d: 57.359, z })), left: [5, 10, 16, 21, 25.916, 29.516, 34.312].map((z) => ({ d: 57.359, z })),
  zero: [{ d: 30, z: 0 }, { d: 30, z: 0.04 }, { d: 20, z: 0 }, { d: 20, z: 15 }],
};
const overlap = (a, b, pad = 0) => a.x < b.x + b.w + pad && a.x + a.w + pad > b.x && a.y < b.y + b.h + pad && a.y + a.h + pad > b.y;
function checkView(v, name, P, tool, bad) {
  const s = v.s, sizes = !!(v.s.dims && v.s.dims.length), W = v.w - v.right, pts = P.pts, f0 = P.faceZ(); if (!s.marks) return;
  if (Math.abs((s.bar?.z0 ?? NaN) - f0) > 1e-9) bad.push(`bar.z0 ${s.bar?.z0} is not ${f0}`);
  P.shown.forEach((pi, n) => { const m = s.marks[n], p = pts[pi]; if (!m || Math.abs(m.z - Number(p.z)) > 1e-9 || Math.abs(m.r - Number(p.d) / 2) > 1e-9) bad.push(`${p.name}: mark at Z ${m && m.z} Ø${m && 2 * m.r}, the point is Z ${p.z} Ø${p.d}`); });
  const px = s.marks.map((m) => [v.X(m.z), v.Y(m.r)]);
  for (let i = 0; i < px.length; i++) { if (px[i][0] < -1 || px[i][0] > W + 1) bad.push(`${pts[P.shown[i]].name} is outside the drawing`); for (let j = i + 1; j < px.length; j++) { const a = pts[P.shown[i]], b = pts[P.shown[j]]; if (Math.hypot(px[i][0] - px[j][0], px[i][1] - px[j][1]) < 3 && (Math.abs(a.z - b.z) >= 1 || Math.abs(a.d - b.d) >= 1)) bad.push(`${a.name} and ${b.name} lie on one spot`); } }
  if (s.tool) { const tx = v.X(s.tool.at ?? s.tool.z); if (tx < -1 || tx > W + 1) bad.push('the tool is outside the drawing'); }
  const nb = v.nameBoxes || [], tg = v.tags || [], dots = px.map(([x, y]) => ({ x: x - 6, y: y - 6, w: 12, h: 12 }));
  for (let i = 0; i < nb.length; i++) { for (let j = i + 1; j < nb.length; j++) if (overlap(nb[i], nb[j])) bad.push(`names ${nb[i].label} and ${nb[j].label} overlap`);
    dots.forEach((d, k) => { if (k !== nb[i].i && overlap(nb[i], d)) bad.push(`name ${nb[i].label} covers the point ${s.marks[k] && s.marks[k].label}`); }); for (const t of tg) if (overlap(nb[i], t)) bad.push(`name ${nb[i].label} covers the tag ${t.id}`);
    if (tool) { const tb = { x: v.X(s.tool.z) - 24, y: v.Y(Math.abs(s.tool.x)) - 10, w: 130, h: 130 }; if (overlap(nb[i], tb)) bad.push(`name ${nb[i].label} covers the tool`); }
    if (nb[i].leader) bad.push(`${nb[i].label} has a leader line (there are none)`); if (nb[i].x < 0 || nb[i].x + nb[i].w > W + 1 || nb[i].y < v.oy - 1) bad.push(`name ${nb[i].label} is outside the drawing`); }
  { const on = s.marks.filter((m) => m.on && m.label), named = new Set(nb.map((q) => q.label)); for (const m of on) if (!named.has(m.label)) bad.push(`the chosen ${m.label} has no name`);
    // all names, or the first and the last along the part and the chosen ones
    const all = s.marks.filter((m, k) => m.label && px[k][0] >= 0 && px[k][0] <= W).sort((a, b) => a.z - b.z); if (nb.length < all.length) { const want = new Set([all[0], all[all.length - 1], ...on].filter(Boolean).map((m) => m.label)); if (nb.length !== want.size || nb.some((q) => !want.has(q.label))) bad.push(`names ${nb.map((q) => q.label)} are neither all nor the first, the last and the chosen`); } }
  for (let i = 0; i < tg.length; i++) for (let j = i + 1; j < tg.length; j++) if (overlap(tg[i], tg[j])) bad.push(`tags ${tg[i].id} and ${tg[j].id} overlap`);
  if (sizes) {
    const shownIds = new Set(tg.map((t) => t.id));
    for (const q of s.dims || []) { if (!shownIds.has(q.id)) continue; const val = Number(String(q.value).replace('−', '-'));
      if (q.type === 'dia' && Math.abs(2 * q.r - val) > 0.002) bad.push(`tag ${q.label} says ${q.value}, drawn at Ø${2 * q.r}`);
      if (q.type === 'z') { const p = pts[q.ids[0]]; if (Math.abs(q.z - val) > 0.002 || Math.abs(q.z - Number(p.z)) > 0.06 || Math.abs(q.r - Number(p.d) / 2) > 1e-6) bad.push(`Z tag ${q.label} says ${q.value}, points at Z ${q.z} Ø${2 * q.r}; its point is Z ${p.z} Ø${p.d}`); } }
    if (v.tagVs && v.tagVs.bottom && v.tagVs.bottom < 26) bad.push(`Z numbers are ${v.tagVs.bottom} px`);
    const sel = P.shown.find((i) => i === L.point); if (sel !== undefined && !tg.some((t) => t.id[0] === 'z' && (s.dims.find((d) => d.id === t.id) || { ids: [] }).ids.includes(sel))) bad.push('the selected point has no Z tag');
  }
}
async function snap(sheet, n, v, label, C = 4, R = 4, CW = 480, CH = 318) {
  const g = sheet.getContext('2d'), i = n % (C * R), x = i % C * CW, y = Math.floor(i / C) * CH; g.drawImage(v.cv, x + 2, y + 24, CW - 4, (CW - 4) * v.cv.height / v.cv.width); g.fillStyle = '#ffd24a'; g.font = '13px sans-serif'; g.fillText(label.slice(0, 80), x + 6, y + 14);
}
const csheet = () => { const c = document.createElement('canvas'); c.width = 480 * 4; c.height = 318 * 4; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); return c; };
const CFGS = [{}, { face: -30.9, d: 70 }, { face: 12, d: 0 }, { face: -30.9, d: 0 }, { face: 12, d: 70 }];
window.sweepPoints = async (where) => {
  const P = app.points, rows = [], TL = tiles(); let n = 0, k = 0, v = null;
  if (where === 'dro') { app.go('dro'); await wait(400); v = app.views.dro.view; } else { app.go('lathe'); await L.openTab('points'); await wait(300); v = L.view; }
  const spot = (st) => ({ x: Math.abs(st.x.pos) });
  for (const [sn, set] of Object.entries(SETS)) for (const cfg of CFGS) for (const [pn, [d, z]] of Object.entries({ here: [57.359, null], far: [140, -50] })) {
    if (k++ % OPT.every !== OPT.off) continue;
    P.name = ''; P.part.fresh(); P.change(set.map((p, i) => ({ name: `P${i + 1}`, ...p })), '', cfg.d || 0, cfg.face ?? null); sim.guide = null; L.go = null; L.point = -1;
    const lastZ = set.filter((p) => p.z !== null).map((p) => p.z); sim.x = -d / 2; sim.z = z === null ? (lastZ.length ? lastZ[lastZ.length - 1] : 0) : z; await settle(v); if (where === 'dro') { app.points.fresh(false); await settle(v); }
    for (const sel of [-1, 0 + (set.length - 1)]) { L.point = sel; if (where === 'dro') app.views.dro.active(); else { L.repaint(); L.draw(); } await settle(v);
      const bad = [], name = `${sn} ${cfg.face ?? 'auto'}/${cfg.d || 'auto'} ${pn} sel ${sel}`; checkView(v, name, P, true, bad);
      const barTxt = document.querySelector(where === 'dro' ? '.dro .barbtn' : '.lathe .barbtn')?.innerText.replace(/\s+/g, ' ') || ''; if (!barTxt.includes(`from Z ${M.short(P.faceZ())}`)) bad.push(`BAR button says "${barTxt}"`);
      if (where === 'dro' && v.s.model) { const m = v.s.model, f0 = P.faceZ(), R = Math.max(P.bar, P.shape.max) / 2; if (m.rAt(f0 - 0.3) > 0 || Math.abs(m.rAt(f0 + 0.3) - R) > 0.01 || Math.abs(m.rAt(f0 + 30) - R) > 0.01) bad.push(`the drawn bar is not Ø${2 * R} from Z ${f0}`); }
      { const o = overflow(); if (o) bad.push(`warning overflows its box: ${o}`); }
      for (const c of clipped()) bad.push(`text cut off: ${c}`); for (const c of hiddenParts()) bad.push(`hidden: ${c}`); { const t = document.body.innerText; if (/Ø\s*Ø/.test(t)) bad.push(`Ø twice: ${t.match(/.{0,20}Ø\s*Ø.{0,20}/)[0].replace(/\s+/g, ' ')}`); }
      TL.add(v.cv, name, '', bad, n); n++; rows.push({ tab: `points-${where}`, name, bad }); }
  }
  P.change([], '', 0, null); return { rows, sheets: TL.sheets() };
};
window.sweepChamfer = async () => {
  const P = app.points, rows = [], TL = tiles(); let n = 0, k = 0; app.go('lathe'); await L.openTab('chamfer'); await wait(300);
  for (const cfg of CFGS) for (const ez of [0, 10, -8]) for (const out of [true, false]) for (const [pn, [d, z]] of Object.entries({ near: [31, ez - 3], far: [140, -50] })) {
    if (k++ % OPT.every !== OPT.off) continue;
    P.name = ''; P.part.fresh(); P.change([], '', cfg.d || 0, cfg.face ?? null); const C = L.panels.chamfer; await C.put({ out, d: 30, c: 1, z: ez }); sim.x = -d / 2; sim.z = z; L.repaint(); await settle();
    const s = L.view.s, bad = [], f0 = P.faceZ(), name = `edge ${ez} ${out ? 'out' : 'hole'} ${cfg.face ?? 'auto'}/${cfg.d || 'auto'} ${pn}`; if (Math.abs((s.bar?.z0 ?? NaN) - f0) > 1e-9) bad.push(`bar.z0 ${s.bar?.z0} is not ${f0}`);
    for (const q of s.dims || []) { const val = Number(String(q.value).replace('−', '-')); if (q.type === 'z' && Math.abs(q.z - val) > 0.002) bad.push(`${q.label} says ${q.value} at ${q.z}`); if (q.type === 'dia' && q.id === 'd' && Math.abs(2 * q.r - val) > 0.002) bad.push(`${q.label} says ${q.value} at Ø${2 * q.r}`); if (q.type === 'dia' && q.z < f0 - 0.01 && ez >= f0) bad.push(`${q.label} points at the air Z ${q.z}`); }
    for (const F of [s.final, s.finalIn]) for (let i = 1; i < (F || []).length; i++) if (Math.abs(F[i].r - F[i - 1].r) > 1e-6 && F[i].z - F[i - 1].z > 1.5) bad.push(`a slope that nobody asked for ${JSON.stringify(F)}`);
    const barTxt = document.querySelector('.lathe .barbtn')?.innerText.replace(/\s+/g, ' ') || ''; if (!barTxt.includes(`from Z ${M.short(f0)}`)) bad.push(`BAR button says "${barTxt}"`);
    { const o = overflow(); if (o) bad.push(`warning overflows its box: ${o}`); }
    for (const c of clipped()) bad.push(`text cut off: ${c}`); for (const c of hiddenParts()) bad.push(`hidden: ${c}`); { const t = document.body.innerText; if (/Ø\s*Ø/.test(t)) bad.push(`Ø twice: ${t.match(/.{0,20}Ø\s*Ø.{0,20}/)[0].replace(/\s+/g, ' ')}`); }
    TL.add(L.view.cv, name, '', bad, n); n++; rows.push({ tab: 'chamfer', name, bad });
  }
  return { rows, sheets: TL.sheets() };
};
// the owner: Z 0, X on Ø57.359, drive the tool in steps and press ADD POINT HERE each time, through the real button
window.sweepOwner = async (steps = [-5, -10, -16, -21, -25.916, -29.516, -34.312], opt = {}) => {
  const P = app.points; app.go('lathe'); await L.openTab('points'); await wait(300); P.name = ''; P.part.fresh(); P.change([], '', 0, null); sim.guide = null; L.go = null; L.point = -1; sim.x = -57.359 / 2; sim.z = 0; await settle();
  for (const z of steps) { sim.z = z; await settle(); const b = [...document.querySelectorAll('.lathe .side .lmain')].find((e) => /ADD POINT HERE/.test(e.innerText)); if (!b) throw new Error('no ADD POINT HERE button'); b.click(); await settle(); }
  L.repaint(); await settle(); const bad = [], v = L.view; checkView(v, 'owner', P, true, bad);
  const names = (v.nameBoxes || []).map((q) => q.label), top = (L.view.s.dims || []).filter((d) => d.type === 'dia').map((d) => d.label), z = (v.tags || []).map((t) => t.id);
  if (P.pts.length !== steps.length) bad.push(`${P.pts.length} points`); if (names.length !== steps.length && !(names.length === 2 && names.includes('P1') && names.includes(`P${steps.length}`))) bad.push(`${names.length} names drawn`);
  return { bad, names, top, ztags: z.length, vs: v.tagVs, z0: v.s.bar.z0, face: P.faceZ() };
};

// a new zero never moves the bar against the tool (through the real touchOff, its undo toast and the ZEROS & LIMITS step)
window.sweepZero = async () => {
  const P = app.points, bad = [], eq = (a, b, what) => { if (Math.abs(Number(a) - Number(b)) > 1e-6) bad.push(`${what}: ${a}, expected ${b}`); }, btn = (t) => [...document.querySelectorAll('button')].find((e) => e.offsetParent && e.innerText.trim() === t);
  const put = async (z, face = 0) => { P.name = ''; P.part.fresh(); P.change([{ name: 'P1', d: 30, z: -10 }], '', 60, face); { const g = { mode: 4, out: true, xs: 30, xe: 20, zs: -12, ze: 5, D: 10, w: 2, left: true, face: P.faceZ(), z0: -12, z1: 5, taper: 0 }; P.part.begin(g); P.part.missed(1, () => 0); P.part.end(); } sim.x = -20; sim.z = z; L.go = null; sim.guide = null; await wait(250); }, toasts = () => [...document.querySelectorAll('button')].filter((e) => e.offsetParent).map((e) => e.innerText.trim());
  await put(-30); await app.touchOff('z', 0, { scope: 'all' }); await wait(200);
  eq(L.st.z.pos, 0, 'tool'); eq(P.face, 30, 'bar start'); eq(P.pts[0].z, 20, 'point Z'); eq(P.part.shoulder().z, 35, 'turned');
  if (!btn('UNDO') || !btn('THE BAR STARTS HERE')) bad.push(`toast has ${toasts().filter((t) => /UNDO|BAR/.test(t))}`);
  btn('UNDO')?.click(); await wait(300); eq(L.st.z.pos, -30, 'undo: tool'); eq(P.face, 0, 'undo: bar start'); eq(P.pts[0].z, -10, 'undo: point Z'); eq(P.part.shoulder().z, 5, 'undo: turned');
  await app.touchOff('z', 0, { scope: 'all' }); await wait(200); btn('THE BAR STARTS HERE')?.click(); await wait(200); eq(P.face, 0, 'THE BAR STARTS HERE'); eq(P.pts[0].z, 20, 'its points stay');
  // not given before: the start moves too, and is not given after the undo
  await put(-30, null); await app.touchOff('z', 0, { scope: 'all' }); await wait(200); eq(P.face, 20, 'not given: Z of the first point + d'); btn('UNDO')?.click(); await wait(300); if (P.face !== null) bad.push(`not given before, ${P.face} after the undo`);
  // scope 'tool': nothing moves
  await put(-30); await app.touchOff('z', 0, { scope: 'tool' }); await wait(200); eq(P.face, 0, "scope 'tool': bar start"); eq(P.pts[0].z, -10, "scope 'tool': point");
  // twice in a row
  await put(-30); await app.touchOff('z', 0, { scope: 'all' }); await wait(150); sim.z = -5; await wait(200); await app.touchOff('z', 0, { scope: 'all' }); await wait(200); eq(P.face, 35, 'twice: bar start'); eq(P.pts[0].z, 25, 'twice: point'); btn('UNDO')?.click(); await wait(300); eq(P.face, 30, 'twice, one undone');
  // ZEROS & LIMITS: touch the face
  await put(-30, 12); L.zeros(true); await wait(400); document.querySelector('.side [data-z="z"]').click(); await wait(100); const z0 = document.querySelector('.side .zs'); if (!z0) bad.push('no SET HERE in ZEROS & LIMITS'); else { z0.click(); await wait(400); const ch = document.querySelector('.dialog.ask .choice.primary'); if (ch) { ch.click(); await wait(300); } eq(P.face, 0, 'ZEROS & LIMITS: the bar starts at the touched face'); eq(P.pts[0].z, 20, 'ZEROS & LIMITS: points went with the zero'); }
  L.zeros(false); P.change([], '', 0, null); return { bad };
};

// every dialog that a button of the lathe opens, and every place of the app: no text is cut off
window.sweepDialogs = async () => {
  const P = await import('./views/lathe/pickers.js'), U = await import('./ui.js'), rows = [], PL = app.points; app.go('lathe'); await wait(300);
  const OPEN = { feed: P.pickFeed, thread: P.pickThread, taper: P.pickTaper, passes: P.pickPasses, depth: P.pickDepth, finish: P.pickFinish, rough: P.pickRough, material: P.pickMaterial, tool: P.pickTool, tail: P.pickTail, bar: () => PL.barSheet(), zeros: () => L.zeros(true), size: () => L.typeSize('xi'), 'start over': () => L.startOver && L.startOver() };
  const JOBS = { turn: { mode: 4, aux: true, zr: 0, zl: 25, xo: -15, xi: -12 }, taper: { mode: 3, aux: true, cone: 0.1, zr: 0, zl: 25, xo: -15, xi: -12 }, thread: { mode: 7, pitch: 2, aux: true, zr: -2, zl: 20, xo: -10, xi: -8.5 }, face: { mode: 5, aux: true, zr: -2, zl: 0, xo: -15, xi: 0 }, cutoff: { mode: 6, cutoff: true, aux: true, len: 20 } };
  for (const [tab, job] of Object.entries(JOBS)) {
    PL.name = ''; PL.part.fresh(); PL.change([], '', 30, 0); await L.openTab(tab); await wait(200); await app.els.setup(job).catch(() => {}); sim.x = -30; sim.z = -6; L.askWay = false; await settle();
    for (const [name, open] of Object.entries(OPEN)) {
      U.closeDialogs(); try { Promise.resolve(open(L, tab)).catch(() => {}); } catch (e) { /* not for this tab */ } await wait(120); const bad = clipped().map((c) => `text cut off: ${c}`), shown = document.querySelectorAll('#layer .dialog, #layer .sheet').length + (L.zerosOpen ? 1 : 0); rows.push({ tab: `dialog ${name}`, name: `${name} on ${tab}`, bad, shown }); U.closeDialogs(); if (L.zerosOpen) L.zeros(false); await wait(30);
    }
  }
  return { rows, sheets: [] };
};
window.sweepPages = async () => {
  const rows = [], U = await import('./ui.js');
  for (const v of ['dro', 'lathe', 'part', 'library', 'tools', 'settings']) {
    U.closeDialogs(); app.go(v); await wait(500);
    const sub = { part: ['[data-k]'], library: ['[data-k]'], tools: ['[data-k]'], settings: ['.s-nav [data-k]'] }[v] || [];
    const views = [''].concat(sub.length ? [...document.querySelectorAll(`#main ${sub[0]}`)].filter((b) => b.offsetParent && b.closest('nav, .s-nav, .p-nav, .tabs, [class*="nav"], [class*="tab"]')).map((_, i) => i) : []);
    for (const i of views) { if (i !== '') { const bs = [...document.querySelectorAll(`#main ${sub[0]}`)].filter((b) => b.offsetParent && b.closest('nav, .s-nav, .p-nav, .tabs, [class*="nav"], [class*="tab"]')); bs[i]?.click(); await wait(350); }
      rows.push({ tab: `page ${v}`, name: `${v} ${i === '' ? '' : i}`, bad: clipped().map((c) => `text cut off: ${c}`) }); }
  }
  app.go('lathe'); await wait(200); return { rows, sheets: [] };
};
