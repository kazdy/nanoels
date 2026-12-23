// Import G-code z CAM (np. Fusion 360 postprocesor Fanuc/LinuxCNC tokarka) do podzbioru, który wykonuje H5 (fork KW).
// Zasada: nic nie znika po cichu. Każda zmiana trafia do raportu: przeliczone, usunięte (z powodem), blokujące.
//
// Założenia o pliku z CAM (do zmiany w opcjach importu):
//  - X programowany średnicą (Fanuc tokarka, LinuxCNC G7); G8 / opcja "promień" przełącza na promień
//  - narzędzie po stronie operatora z dodatnim X w CAM -> w ELS ujemny promień
//  - Z0 na czole detalu, Z ujemne w stronę uchwytu -> w ELS znak zgodny z zSign maszyny
//  - I/K środka łuku przyrostowo, I jako promień (Fanuc)

const fmt = (v) => { const s = (Math.round(v * 1000) / 1000).toFixed(3).replace(/\.?0+$/, ''); return s === '-0' ? '0' : s; };

export const CAM_DEFAULTS = { xDiameter: true, zSign: 1, chordTol: 0.005, maxRpm: 2000, maxFeedMmMin: 4500, swingMm: 250 };

const BLOCKING = {
  G70: 'finishing cycle G70', G71: 'roughing cycle G71', G72: 'facing cycle G72', G73: 'cycle G73', G74: 'cycle G74', G75: 'cycle G75',
  G76: 'threading cycle G76', G92: 'threading cycle G92 (Fanuc)', G28: 'home return G28: delete this line, the ELS has no home', G53: 'machine coordinates G53: delete this line',
};
const BLOCK_TIP = 'Switch cycles off in the CAM post processor, or make this part in Part.';
const DROP = {
  G40: 'nose radius compensation off (not supported anyway)', G54: 'single work offset (you set zero on the ELS)', G55: 'work offset G55 ignored', G56: 'work offset G56 ignored',
  G17: 'XY plane: the lathe works in ZX', G80: 'cycle cancel', G4: 'dwell G4 removed (not in firmware)', G10: 'G10 ignored', G49: 'G49 ignored',
  G43: 'length offset ignored', G61: 'G61 ignored', G64: 'G64 ignored', G7: '', G8: '', G18: '', G21: '', G20: '', G90: '', G91: '',
  M8: 'coolant (no output, MQL is a panel switch)', M9: 'coolant off', M7: 'mist (MQL switch on the panel)', M1: '', M6: 'tool change M6 (turned into a pause)',
  M30: '', M2: '', M0: '', M3: '', M4: '', M5: '', M19: 'spindle orient: use the C axis', M98: 'subprograms not supported', M99: 'subprograms not supported',
};

function tokens(line) {
  const out = [];
  const re = /([A-Z])\s*([-+]?\d*\.?\d+)/g;
  let m;
  while ((m = re.exec(line))) out.push([m[1], Number(m[2])]);
  return out;
}

const guessKind = (name, lib) => (/BOR(E|ING)|WYTACZ/i.test(name) ? 'bore' : /THREAD|GWINT|16ER/i.test(name) ? 'thread' : /GROOV|PART|CUT.?OFF|MGMN/i.test(name) ? 'groove' : /DRILL|WIERT/i.test(name) ? 'drill' : lib && lib.slot !== 'tail' && !['mill', 'drill'].includes(lib.kind) && !name ? lib.kind : '');

export function convertCam(text, opts = {}) {
  const o = { ...CAM_DEFAULTS, ...opts };
  const rep = { converted: {}, dropped: {}, blocking: [], warnings: [], info: [] };
  const bump = (bucket, key, line) => { const b = rep[bucket]; (b[key] = b[key] || { count: 0, lines: [] }).count++; if (b[key].lines.length < 5) b[key].lines.push(line); };
  const out = ['(CAM import - kaz_works ELS)', 'G21 G90 G18'];
  const st = { units: 1, abs: true, motion: 0, perRev: null, xDia: o.xDiameter, x: null, z: null, c: 0, f: 0, rpm: 0, tool: null, css: false };
  const pts = [];   // do podglądu: {k, d, z, c}
  let minD = Infinity, maxD = -Infinity, minZ = Infinity, maxZ = -Infinity, crossesCenter = false, maxF = 0;

  // After a pause the operator may have left the tool anywhere (touch off, tool change), so the first rapid is split into
  // single axes: outside X out, Z, X in; inside (boring, drilling) Z in front of the face, X, Z. Safe Ø is known at the end.
  let lost = false, inside = false, respin = 0, spinning = false, everOn = false, dryCut = 0; const holes = [];
  // Operations: a tool change or a comment line of the CAM program starts one. (@op n kind tool name) is what the apps read.
  const opLine = { n: 0, at: -1, cuts: 0, name: '', kind: 'cut', tool: '-' }, tidy = (s) => { const w = s.replace(/[()@]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40).toLowerCase(); return w ? w[0].toUpperCase() + w.slice(1) : ''; };
  const OPK = { turn: 'contour', bore: 'bore', groove: 'groove', thread: 'thread', drill: 'camdrill' }, OPN = { contour: 'Turn', bore: 'Bore', groove: 'Groove', thread: 'Thread', camdrill: 'Drill' };
  const opTag = () => { out[opLine.at] = `(@op ${opLine.n} ${opLine.kind} ${opLine.tool} ${opLine.name || OPN[opLine.kind] || 'Cut'})`; };
  const newOp = (name, tool = opLine.tool, kind = opLine.kind === 'thread' ? 'contour' : opLine.kind) => { if (opLine.at >= 0 && !opLine.cuts) { if (name) opLine.name = name; opLine.tool = tool; opLine.kind = kind; opTag(); return; } Object.assign(opLine, { n: opLine.n + 1, at: out.length, cuts: 0, name, tool, kind }); out.push(''); opTag(); };
  let pendName = '', started = false;
  const pauseOut = (tagText, text) => { if (tagText) out.push(`(${tagText})`); out.push(`M0 (${text})`); lost = true; };
  const toRad = (xv) => (st.xDia ? xv / 2 : xv);
  const emitMove = (k, xr, z, f, lineNo) => {
    if (pendName || opLine.at < 0) { newOp(pendName); pendName = ''; }
    if (k !== 'G0') { opLine.cuts++; if (k === 'G32' && opLine.kind !== 'thread') { opLine.kind = 'thread'; opTag(); } }
    if (respin && k !== 'G0' && !st.spun) { out.push(`G97 S${Math.round(respin)} M3`); rep.warnings.push({ line: lineNo, text: `the spindle was not started again after the tool change: S${Math.round(respin)} M3 added` }); }
    if (k !== 'G0' && respin) { spinning = everOn = true; respin = 0; }
    if (k !== 'G0' && !spinning && !dryCut) dryCut = lineNo;
    const X = -xr, Z = -o.zSign * z;   // CAM: Z- do uchwytu; ELS: do uchwytu = zSign
    if (X > 1e-6) crossesCenter = true;
    const d = 2 * Math.abs(xr);
    minD = Math.min(minD, d); maxD = Math.max(maxD, d); minZ = Math.min(minZ, -z); maxZ = Math.max(maxZ, -z);
    if (lost && k === 'G0') { holes.push({ at: out.length, X, Z, inside, line: lineNo }); out.push(''); lost = false; bump('converted', 'first rapid after a pause -> single axes (X out, Z, X in)', lineNo); pts.push({ k, d, z: -z, c: st.c, line: lineNo }); return; }
    if (lost) { lost = false; rep.warnings.push({ line: lineNo, text: 'the program goes on with a cut right after a pause: put the tool back near its place before START' }); }
    if (k === 'G32') out.push(`G32 Z${fmt(Z)} F${fmt(f)}`);
    else if (k === 'G0') out.push(`G0 X${fmt(X)} Z${fmt(Z)}`);
    else {
      out.push(`G1 X${fmt(X)} Z${fmt(Z)} F${st.perRev ? fmt(f) : Math.round(f)}`);
      const fmm = st.perRev ? f * (st.rpm || 600) : f;
      maxF = Math.max(maxF, fmm);
    }
    pts.push({ k, d, z: -z, c: st.c, line: lineNo });
  };

  const lines = text.replace(/\r/g, '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const n = i + 1;
    let raw = lines[i].toUpperCase();
    const comment = (raw.match(/\(([^)]*)\)/) || [])[1];
    raw = raw.replace(/\([^)]*\)/g, ' ').replace(/;.*$/, '').replace(/^\s*N\d+/, '').trim();
    if (/^O\d+/.test(raw)) { started = true; continue; }
    if (!raw && comment && started && !/^@|^T\d+ +D=|^(USING|NOTE|DATE|MACHINE)/.test(comment)) pendName = tidy(comment);     // the name of the operation that follows
    if (!raw || raw === '%') continue; started = true;
    const t = tokens(raw);
    if (!t.length) continue;
    const gs = t.filter(([l]) => l === 'G').map(([, v]) => v), ms = t.filter(([l]) => l === 'M').map(([, v]) => v);
    const val = (l) => { const f = t.find(([k]) => k === l); return f ? f[1] : undefined; };
    let motionThisLine = null, skipMotion = false;

    for (const g of gs) {
      const key = 'G' + (Number.isInteger(g) ? g : g.toFixed(1));
      if (g === 20) { st.units = 25.4; bump('converted', 'G20 inches -> mm', n); }
      else if (g === 21) st.units = 1;
      else if (g === 90) st.abs = true;
      else if (g === 91) { st.abs = false; }
      else if (g === 7) st.xDia = true;
      else if (g === 8) st.xDia = false;
      else if (g === 18) { /* ok */ }
      else if (g === 94 || g === 98) { if (st.perRev !== false) out.push('G94'); st.perRev = false; if (g === 98) bump('converted', 'G98 -> G94 (feed per minute)', n); }
      else if (g === 95 || g === 99) { if (st.perRev !== true) out.push('G95'); st.perRev = true; if (g === 99) bump('converted', 'G99 -> G95 (feed per rev)', n); }
      else if (g === 96) { st.css = true; const s = val('S'); out.push(`G96${s !== undefined ? ' S' + Math.round(s) : ''}`); bump('converted', 'G96 constant surface speed (active with the KW-IO board, a recommendation without it)', n); }
      else if (g === 97) { st.css = false; const s = val('S'); if (s !== undefined) st.rpm = s; out.push(`G97${s !== undefined ? ' S' + Math.round(s) : ''}`); }
      else if (g === 50) { const s = val('S'); if (s !== undefined) { out.push(`G50 S${Math.round(s)}`); bump('converted', 'G50 speed limit', n); } else { rep.blocking.push({ line: n, text: 'G50 without S (coordinate shift) not supported' }); } skipMotion = true; }
      else if ([0, 1, 2, 3, 32, 33].includes(g)) { motionThisLine = g; st.motion = g; }
      else if (g === 81 || g === 82 || g === 83) { motionThisLine = g; }
      else if (g === 41 || g === 42) { rep.warnings.push({ line: n, text: `${key}: tool nose compensation not supported. Set compensation to "computer" in CAM (path already offset) and this code disappears.` }); }
      else if (BLOCKING[key]) { rep.blocking.push({ line: n, code: key, text: g === 28 || g === 53 ? BLOCKING[key] : `${BLOCKING[key]}. ${BLOCK_TIP}` }); skipMotion = true; }
      else if (DROP[key] !== undefined) { if (DROP[key]) bump('dropped', `${key}: ${DROP[key]}`, n); }
      else bump('dropped', `${key}: unknown, removed`, n);
    }

    for (const m of ms) {
      const key = 'M' + m;
      if (m === 3 || m === 4) { respin = 0; spinning = everOn = true; const s = val('S'); if (s !== undefined && !st.css) st.rpm = s; out.push(`${s !== undefined && !gs.includes(97) && !gs.includes(96) ? (st.css ? 'S' : 'G97 S') + Math.round(s) + ' ' : ''}M${m}`); if (m === 4) rep.warnings.push({ line: n, text: 'M4 (reverse): direction is set with the F/0/R switch' }); }
      else if (m === 5) { spinning = false; out.push('M5'); }
      else if (m === 0 || m === 1) pauseOut('', `${(comment || 'Pause from the CAM program').replace(/[()]/g, '').slice(0, 100)}, then START`);
      else if (m === 2 || m === 30) { /* koniec dodamy */ }
      else if (m === 6) { /* T handled below */ }
      else if (DROP[key] !== undefined) { if (DROP[key]) bump('dropped', `${key}: ${DROP[key]}`, n); }
      else bump('dropped', `${key}: unknown, removed`, n);
    }

    const T = val('T');
    if (T !== undefined) {
      const tn = String(Math.floor(T)).padStart(4, '0').slice(0, 2);
      if (tn !== st.tool) { st.tool = tn; {
        const name = comment ? comment.replace(/[()]/g, '').trim() : '', id = 'T' + Number(tn), lib = (o.tools || []).find((q) => q.id === id) || null, kind = guessKind(name, lib);
        newOp(pendName || tidy(name), id, OPK[kind] || 'contour'); pendName = '';
        out.push('M5'); spinning = false; if (st.x !== null) { holes.push({ at: out.length, away: true, inside }); out.push(''); }
        inside = kind === 'bore' || kind === 'drill';
        pauseOut(`@pause tool id=${id}${kind ? ` kind=${kind}` : ''}${lib && lib.width ? ` w=${lib.width}` : ''} cam=1`, `Mount ${id}${name ? `: ${name.toLowerCase().slice(0, 40)}` : ''}. Touch the Ø, touch the face, then START`);
        if (st.rpm > 0 && !ms.some((m) => m === 3 || m === 4)) respin = st.rpm;
      } bump('converted', 'T -> pause for tool change (CAM offsets ignored)', n); }
    }
    const S = val('S');
    if (S !== undefined && !gs.some((g) => [96, 97, 50].includes(g)) && !ms.some((m) => m === 3 || m === 4)) { out.push(`S${Math.round(S)}`); if (!st.css) st.rpm = S; }

    // oś C (CAM) albo Y -> oś obrotowa Y w ELS
    const C = val('C') ?? (val('A') !== undefined ? val('A') : undefined);
    if (C !== undefined) {
      st.c = st.abs ? C : st.c + C;
      out.push(`G0 Y${fmt(((st.c % 360) + 360) % 360)} F1800`);
      bump('converted', 'C -> rotary Y axis (spindle servo in position mode, Spindle Lock)', n);
    }

    if (skipMotion) continue;
    const hasX = val('X') !== undefined, hasZ = val('Z') !== undefined, hasU = val('U') !== undefined, hasW = val('W') !== undefined;
    if (!(hasX || hasZ || hasU || hasW) && motionThisLine === null) {
      const F = val('F'); if (F !== undefined) st.f = F * (st.perRev ? st.units : st.units);
      continue;
    }
    const motion = motionThisLine !== null ? motionThisLine : st.motion;
    const F = val('F');
    if (F !== undefined) st.f = F * st.units;
    // cel (U/W = przyrostowo jak w Fanuc)
    const curX = st.x ?? 0, curZ = st.z ?? 0;
    let tx = curX, tz = curZ;
    if (hasX) tx = st.abs ? toRad(val('X') * st.units) : curX + toRad(val('X') * st.units);
    if (hasU) tx = curX + toRad(val('U') * st.units);
    if (hasZ) tz = st.abs ? val('Z') * st.units : curZ + val('Z') * st.units;
    if (hasW) tz = curZ + val('W') * st.units;
    if (st.x === null && motion !== 0) rep.warnings.push({ line: n, text: 'first feed move without a known start position' });

    if (motion === 0 || motion === 1) {
      if (motion === 1 && !(st.f > 0)) rep.blocking.push({ line: n, text: 'G1 without feed F' });
      if (st.perRev === null && motion === 1) { out.push('G94'); st.perRev = false; rep.warnings.push({ line: n, text: 'no G94/G95: assumed G94 (mm/min)' }); }
      emitMove(motion === 0 ? 'G0' : 'G1', tx, tz, st.f, n);
    } else if (motion === 2 || motion === 3) {
      const I = (val('I') ?? 0) * st.units, K = (val('K') ?? 0) * st.units, R = val('R');
      // płaszczyzna ZX: u = Z, v = X (promień); G2 = zgodnie z ruchem wskazówek w (u, v)
      let cu, cv;
      const u0 = curZ, v0 = curX, u1 = tz, v1 = tx;
      if (R !== undefined) {
        const r = R * st.units, dx = u1 - u0, dy = v1 - v0, q = Math.hypot(dx, dy);
        if (q < 1e-9 || Math.abs(r) < q / 2 - 1e-6) { rep.blocking.push({ line: n, text: 'impossible R arc' }); continue; }
        const h = Math.sqrt(Math.max(0, r * r - q * q / 4)), mx = (u0 + u1) / 2, my = (v0 + v1) / 2;
        const sgn = (motion === 2 ? -1 : 1) * (r > 0 ? 1 : -1);
        cu = mx - sgn * h * dy / q; cv = my + sgn * h * dx / q;
      } else { cu = u0 + K; cv = v0 + I; }
      const r = Math.hypot(u0 - cu, v0 - cv);
      let a0 = Math.atan2(v0 - cv, u0 - cu), a1 = Math.atan2(v1 - cv, u1 - cu);
      let da = a1 - a0;
      if (motion === 2) { while (da >= 0) da -= 2 * Math.PI; } else { while (da <= 0) da += 2 * Math.PI; }
      if (Math.hypot(u1 - u0, v1 - v0) < 1e-9) da = motion === 2 ? -2 * Math.PI : 2 * Math.PI;
      const step = 2 * Math.acos(Math.max(-1, 1 - o.chordTol / Math.max(r, o.chordTol)));
      const segs = Math.max(2, Math.ceil(Math.abs(da) / Math.max(step, 1e-3)));
      for (let k = 1; k <= segs; k++) {
        const a = a0 + da * k / segs;
        emitMove('G1', k === segs ? tx : cv + r * Math.sin(a), k === segs ? tz : cu + r * Math.cos(a), st.f, n);
      }
      bump('converted', `G2/G3 arc -> line segments (tolerance ${o.chordTol} mm)`, n);
    } else if (motion === 32 || motion === 33) {
      const lead = (val('F') ?? val('K') ?? st.f) * (val('F') !== undefined || val('K') !== undefined ? st.units : 1);
      if (Math.abs(tx - curX) > 1e-6) rep.blocking.push({ line: n, text: 'tapered thread (G32 with X motion) not supported: straight threads along Z only' });
      else emitMove('G32', tx, tz, lead, n);
      if (motion === 33) bump('converted', 'G33 -> G32', n);
    } else if (motion >= 81 && motion <= 83) {
      // cykl wiercenia w osi (Z), X na początku cyklu
      const R = (val('R') ?? 1) * st.units, Q = val('Q') !== undefined ? val('Q') * st.units / (val('Q') > 50 ? 1000 : 1) : 0;
      const zStart = curZ, zR = st.abs ? R : zStart + R, zEnd = tz;
      emitMove('G0', tx, zStart, 0, n); emitMove('G0', tx, zR, 0, n);
      if (motion === 83 && Q > 0) {
        let z = zR;
        while (z > zEnd + 1e-6) { z = Math.max(zEnd, z - Q); emitMove('G1', tx, z, st.f, n); emitMove('G0', tx, zR, 0, n); }
      } else { emitMove('G1', tx, zEnd, st.f, n); emitMove('G0', tx, zR, 0, n); }
      bump('converted', `G${motion} drilling cycle -> G0/G1 moves`, n);
      tz = zR;
    }
    st.x = tx; st.z = tz;
  }
  out.push('M5', 'M2');
  // the safe Ø is known now: 2 mm more than anything the program touches, or the tool change place
  const safe = Math.min(o.swingMm / 2, maxD > 0 ? maxD / 2 + 1 : 20), front = -o.zSign * 2;
  for (const q of holes.reverse()) {
    const far = [`G0 X${fmt(-Math.min(o.swingMm / 2 - 5, safe + 39))}`, `G0 Z${fmt(-o.zSign * 60)}`];
    const L = q.away ? (q.inside ? far.reverse() : far)
      : q.inside ? [`G0 Z${fmt(o.zSign * q.Z < -2 ? q.Z : front)}`, `G0 X${fmt(q.X)}`, `G0 Z${fmt(q.Z)}`] : [`G0 X${fmt(-Math.max(safe, Math.abs(q.X)))}`, `G0 Z${fmt(q.Z)}`, `G0 X${fmt(q.X)}`];
    out.splice(q.at, 1, ...L.filter((l, i, a) => !i || l !== a[i - 1]));
  }

  // kontrole
  if (!everOn) rep.warnings.push({ line: dryCut, code: 'spindle', text: 'The program never starts the spindle (no M3 S). Add it in the CAM setup: in PROGRAM the ELS turns the spindle only on M3' });
  else if (dryCut) rep.warnings.push({ line: dryCut, code: 'spindle', text: 'Cuts with the spindle off: M3 is missing before this line' });
  else if (!(st.rpm > 0) && !st.css) rep.warnings.push({ line: 0, code: 'speed', text: 'M3 without a speed S: the SPEED knob gives the speed' });
  if (crossesCenter) rep.warnings.push({ line: 0, text: 'moves past the centre (X > 0 on the ELS): check the cross slide gets there and that it is intended' });
  if (maxD > o.swingMm) rep.blocking.push({ line: 0, text: `Ø${fmt(maxD)} exceeds the swing over bed (${o.swingMm})` });
  if (maxF > o.maxFeedMmMin) rep.warnings.push({ line: 0, text: `feed up to ${Math.round(maxF)} mm/min is above the axis max (${o.maxFeedMmMin}), the ELS will limit it` });
  if (st.rpm > o.maxRpm) rep.warnings.push({ line: 0, text: `S${st.rpm} above the max ${o.maxRpm} rpm` });
  rep.info.push(`diameters Ø${fmt(minD)} - Ø${fmt(maxD)}, Z ${fmt(minZ)} - ${fmt(maxZ)} from the face`);
  rep.info.push(`${out.length} lines after conversion (${lines.length} in file)`);
  rep.ok = rep.blocking.length === 0;
  return { gcode: out.join('\n') + '\n', report: rep, moves: pts };
}
