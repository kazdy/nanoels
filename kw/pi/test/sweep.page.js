const app = window.kwApp, sim = app.sim, view = app.views.lathe, L = view.L, wait = (ms) => new Promise((r) => setTimeout(r, ms));
const M = await import('./views/lathe/model.js');
sim.setSpindleSwitch(0);
const TABS = { turn: [0, 25, 60, 30], bore: [0, 25, 20, 40], face: [-2, 1, 60, 10], groove: [null, null, 60, 40], cutoff: [null, null, 60, 0], thread: [-5, 25, 30, 26.2], taper: [0, 25, 60, 30], threadIn: [-5, 25, 26.2, 30], threadLeft: [25, -5, 30, 26.2], taperIn: [0, 25, 30, 45] };
const PLACES = { front: [61.3, -6], over: [60.88, 2], inside: [29.6, 10.3], far: [140, -50] };
const dia = (v) => (v === null ? null : 2 * Math.abs(v)), KEYS = ['zr', 'zl', 'xo', 'xi'], at = (st) => Object.fromEntries(KEYS.map((k) => [k, M.stopOf(st, k)]));
window.sweep = async (tab) => {
  const rows = [], sheets = []; let sheet = null, n = 0; const CW = 480, CH = 318, C = 4, R = 4;
  const canvas = () => { const c = document.createElement('canvas'); c.width = CW * C; c.height = CH * R; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); return c; };
  const base = tab.replace(/In$|Left$/, ''); await L.openTab(base); await wait(300); if (base === 'thread') { await app.els.setup({ mode: 7, pitch: tab === 'threadLeft' ? -3 : 3, aux: tab !== 'threadIn' }).catch(() => {}); L.askWay = false; L.repaint(); }
  if (base === 'taper') await app.els.setup({ mode: 3, cone: 0.6, aux: tab === 'taper' }).catch(() => {});
  const T = TABS[tab], use = [0, 1, 2, 3].filter((i) => T[i] !== null), lens = tab === 'cutoff' ? [null, 20] : [undefined];
  for (const [pn, [d, z]] of Object.entries(PLACES)) for (let m = 0; m < 1 << use.length; m++) for (const len of lens) {
    sim.guide = null; L.go = null; for (const k of KEYS) sim.setStop(k, null); sim.thick = null; sim.jobNew(); sim.setup = 0; sim.len = len ?? null;
    sim.x = -d / 2; sim.z = z; const r = M.roles(L.st), given = use.filter((_, i) => m >> i & 1), name = `${pn} [${given.map((i) => M.names(L.st)[i]).join(', ') || 'nothing'}${len ? ', length' : ''}]`;
    for (const i of given) sim.setStop(r[i], i < 2 ? T[i] : -T[i] / 2);
    await wait(130); const st = L.st, s = L.view.s, step = M.jobStep(st), have = at(st), bad = [];
    const line = document.querySelector('.lathe') && (app.ui?.line?.text || M.describe(st, true, {}).line), sideT = document.querySelector('.lathe .side').innerText.replace(/\s+/g, ' ');
    // what is drawn = what is written
    const out = M.outside(st), bar = (s.bar?.d ?? 0) / 2, bore = (s.bar?.bore ?? 0) / 2, lr = Math.abs(st.x.pos);
    const val = (q) => Number(String(q.value ?? '').replace('−', '-'));
    for (const q of s.dims) {
      if (q.type === 'dia' && q.value != null && q.state !== 'empty' && Math.abs(2 * q.r - val(q)) > 0.002) bad.push(`${q.label} says ${q.value}, drawn at Ø${(2 * q.r).toFixed(3)}`);
      if (q.type === 'z' && q.value != null && q.state !== 'empty' && Math.abs(q.z - val(q)) > 0.002) bad.push(`${q.label} says ${q.value}, drawn at ${q.z.toFixed(3)}`);
      if (out && q.type === 'dia' && q.value != null && q.state !== 'empty' && q.r > bar + 0.51 && !(q.state === 'ask' && step?.role === 3)) bad.push(`${q.label} ${q.value} is outside the drawn bar Ø${(2 * bar).toFixed(2)}`);
      if (q.type === 'dia' && q.value != null && q.state === 'ask' && step && (step.role === 2 || step.k === 'start') && Math.abs(out ? Math.max(q.r, Math.abs(have[r[3]] ?? 0), ...s.dims.filter((d) => d.type === 'dia' && d.state === 'set').map((d) => d.r)) - bar : q.r - bore) > 0.51 && q.r <= 125) bad.push(`${q.label} asked at ${q.value}, but the ${out ? 'bar' : 'hole'} is drawn Ø${(2 * (out ? bar : bore)).toFixed(2)}`);
      if (q.state === 'empty' && q.r !== undefined && q.value != null) bad.push(`${q.label} empty with a value`);
    }
    if (!out && have[r[3]] !== null && have[r[2]] === null && Math.abs(bore - Math.abs(have[r[3]])) < 0.01) bad.push('hole drawn at the finished size');
    // what is asked = what is missing
    if (step) { const ks = step.k === 'start' ? [r[0], r[2]] : [step.k]; for (const k of ks) if (KEYS.includes(k) && have[k] !== null) bad.push(`asks again for ${M.names(st)[r.indexOf(k)]} which is set`); }
    const asked = s.dims.filter((q) => q.state === 'ask').map((q) => q.label); if (step && !asked.length && !['thread', 'ratio'].includes(step.k)) bad.push(`asks for ${step.k}, nothing glows on the drawing`);
    if (step && /\?.*\?/.test(asked.join('|')) && step.k !== 'start') bad.push(`two sizes glow: ${asked}`);
    if (!step && !given.length) bad.push('ready without sizes');
    for (const q of s.dims) if (q.type === 'dia' && q.z < (s.bar?.z0 ?? 0) - 0.01) bad.push(`${q.label} points at the air, Z ${q.z.toFixed(2)}`);
    for (const t of s.threads || []) if (Math.min(t.z0, t.z1) < (s.bar?.z0 ?? 0) - 0.01) bad.push('thread drawn in front of the face');
    { const Z = (l) => s.dims.find((q) => q.type === 'z' && q.label.startsWith(l)), a = Z('start Z'), b = Z('end Z'), left = tab === 'threadLeft'; if (a && b && (a.state === 'empty' || b.state === 'empty') && a.state !== 'ask' && b.state !== 'ask' && (left ? a.z < b.z : a.z > b.z)) bad.push('start Z and end Z are on the wrong sides'); }
    // the big button never offers a size that makes no sense: it is off (disabled) and says why
    const big = document.querySelector('.lathe .side .lmain'), offered = big && /HERE/.test(big.innerText) && !big.disabled;
    if (offered && step && step.role !== undefined && step.k !== 'len') { const e = M.check(st, step.k, step.k[0] === 'x' ? dia(st.x.pos) : st.z.pos); if (e) bad.push(`button offers a wrong ${M.names(st)[step.role]} ${step.k[0] === 'x' ? dia(st.x.pos) : st.z.pos}`); }
    if (offered && step && step.k === 'len' && st.z.pos <= 0) bad.push(`button offers a part length of ${st.z.pos}`);
    if (tab === 'groove' && !step && st.z.pos <= 0 && !document.querySelector('.lathe .side .warn')) bad.push('ready to groove in the air, no word about it');
    if (base === 'thread' && out && have[r[3]] !== null && have[r[2]] === null && bar <= Math.abs(have[r[3]]) + 0.01) bad.push('bar drawn at the root of the thread');
    // picture
    const cv = L.view.cv; if (n % (C * R) === 0) sheet = canvas(); const g = sheet.getContext('2d'), i = n % (C * R), x = i % C * CW, y = Math.floor(i / C) * CH; g.drawImage(cv, x + 2, y + 34, CW - 4, (CW - 4) * cv.height / cv.width); g.fillStyle = '#ffd24a'; g.font = '13px sans-serif'; g.fillText(name, x + 6, y + 14); 
    // the big button sets only what is asked
    const b = document.querySelector('.lathe .side .lmain'), bt = b ? b.innerText.replace(/\s+/g, ' ') : ''; g.fillStyle = '#9fd0ff'; g.fillText(`${step ? `${step.n}/${step.of} ${M.stepWords(st, step)}` : 'ready'}  | ${bt}`.slice(0, 84), x + 6, y + 29); n++; if (n % (C * R) === 0) sheets.push(sheet.toDataURL('image/png'));
    if (b && !b.disabled && /HERE/.test(bt)) { b.click(); await wait(130); const now = at(L.st), may = step.k === 'start' ? [r[0], r[2]] : [step.k]; for (const k of KEYS) if (have[k] !== null && (now[k] === null || Math.abs(now[k] - have[k]) > 1e-3)) { const nm = M.names(st)[r.indexOf(k)], said = document.body.innerText.includes(`${nm} `) && /is cleared/.test(document.body.innerText); if (now[k] !== null || !said) bad.push(now[k] === null ? `button "${bt.replace(/ HERE.*/, ' HERE')}" wipes ${nm} without a word` : `button "${bt.replace(/ HERE.*/, ' HERE')}" overwrites ${nm}`); } document.querySelectorAll('.toast').forEach((e) => e.remove()); }
    rows.push({ tab, name, step: step && step.k, line, side: sideT.slice(0, 260), bt, bar: s.bar, dims: s.dims.map((q) => [q.label, q.value, q.state, q.type === 'dia' ? 2 * q.r : q.z]), bad });
  }
  if (n % (C * R)) sheets.push(sheet.toDataURL('image/png'));
  return { rows, sheets };
};
