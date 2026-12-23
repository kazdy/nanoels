// Dane skrawania: materiał × materiał narzędzia × rodzaj pracy × średnica -> obroty, posuw, głębokość, moc.
// Ta sama funkcja służy kreatorowi, szablonom i asystentowi (narzędzie UI "cutting_data"), żeby liczby były spójne.
//
// Limits (T/review/reports/machinist.md 12 and 15):
//  - power AND torque: a servo gives constant torque, so at low rpm there is less power. machine.spindle.torqueNm, or
//    powerKw x 9550 / maxRpm (assumes the belt gives full servo power at maxRpm; 1 kW at 2000 rpm = 4.8 Nm). Not measured.
//  - inside (boring bar): depth and feed halved, it sticks out and bends.
//  - threads: the carriage needs room to reach the pitch speed; 600 mm/min along Z keeps the run-in near 1 mm
//    (M16x2: 300 rpm, 1.2 mm; 600 rpm would need 6.4 mm at 100 mm/s2, simulated moveAxis in the report).
//  - HSS drills of the tailstock: vc and feed per diameter from materials.json.

export const KINDS = { rough: 'roughing', finish: 'finishing', thread: 'threading', groove: 'grooving / parting', drill: 'drilling', mill: 'milling (live tool)', ream: 'reaming', centredrill: 'centre drilling' };

const lerp = (r, t) => r[0] + (r[1] - r[0]) * t;

// Położenie w zakresie: lekka tokarka zaczyna od dolnej części.
const POS = { vc: 0.35, f: 0.4, ap: 0.4 };
export const THREAD_Z_MM_MIN = 600, THREAD_MAX_RPM = 600;

// kW available for a cut at this speed
export function powerAt(machine, rpm) {
  const sp = machine.spindle, eff = sp.efficiency ?? 0.8, torque = sp.torqueNm || sp.powerKw * 9550 / (sp.maxRpm || 2000);
  return Math.min(sp.powerKw * eff * 0.75, 0.95 * torque * rpm / 9550);
}

export function cutting({ material, toolMat = 'carbide', kind = 'rough', dia, machine, toolDia = 0, flutes = 2, liveMaxRpm = 0, inside = false, pitch = 0, live = false, tool = null }) {
  const notes = [];
  const lib = material && material[toolMat === 'hss' ? 'hss' : 'carbide'];
  if (!lib) return { error: 'no data for this material' };
  const sp = machine.spindle, maxSpindle = Math.min(sp.maxRpm, machine.chuck ? machine.chuck.maxRpm : sp.maxRpm);
  const onSpindle = kind === 'ream' || kind === 'centredrill' || (kind === 'drill' && !live && !liveMaxRpm);
  // brazed tips and uncoated inserts in steel stand less speed than the coated inserts of the table (assumed factors, not from a catalogue)
  const k = !tool || toolMat === 'hss' ? 1 : tool.brazed ? 0.55 : tool.coated === false && !['N', 'O'].includes(material.iso) ? 0.7 : 1, R = tool && tool.ins && kind !== 'thread' && kind !== 'mill' && kind !== 'drill' ? tool.ins : null;
  let vc, f = 0, ap = 0, rpm, feedMmMin, d = dia;
  if (kind === 'drill' || kind === 'mill' || kind === 'ream' || kind === 'centredrill') {
    d = toolDia || dia;
    const L = lib[kind === 'mill' ? 'mill' : 'drill'];
    vc = lerp(L.vc, POS.vc) * (kind === 'ream' ? 0.4 : 1);         // reaming: slower and with more feed than drilling
    rpm = 1000 * vc / (Math.PI * d);
    const maxR = onSpindle ? maxSpindle : (liveMaxRpm || (machine.liveTool && machine.liveTool.maxRpm) || 20000);
    if (rpm > maxR) { rpm = maxR; vc = rpm * Math.PI * d / 1000; notes.push(`speed limited to ${maxR} rpm`); }
    if (onSpindle && rpm < sp.minRpm) rpm = sp.minRpm;
    if (kind !== 'mill') { f = L.fPerD * d * (kind === 'ream' ? 1.5 : kind === 'centredrill' ? 0.5 : 1); feedMmMin = f * rpm; }
    else { const fz = lerp(L.fz, POS.f); f = fz; feedMmMin = fz * flutes * rpm; ap = Math.min(d * 0.5, 1.0); notes.push(`fz ${fz.toFixed(3)} mm/tooth × ${flutes}`); }
  } else {
    const L = kind === 'thread' ? { vc: [lib.thread.vc, lib.thread.vc] } : kind === 'groove' ? lib.groove : lib[kind];
    vc = lerp(L.vc, POS.vc) * k;
    if (k < 1) notes.push(tool.brazed ? 'brazed tip: half the speed' : 'insert without coating: less speed');
    if (L.f) f = lerp(L.f, POS.f);
    if (L.ap) ap = lerp(L.ap, POS.ap);
    if (inside && kind !== 'thread') { f /= 2; ap /= 2; if (kind === 'rough') notes.push('boring bar: half the depth and feed'); }
    if (R) { if (R.f && f) f = Math.min(R.f[1], Math.max(R.f[0], f)); if (R.ap && ap) ap = Math.min(R.ap[1], Math.max(kind === 'finish' ? 0 : R.ap[0], ap)); }     // what the insert is made for
    rpm = 1000 * vc / (Math.PI * Math.max(d, 1));
    if (rpm > maxSpindle) { rpm = maxSpindle; vc = rpm * Math.PI * d / 1000; notes.push(`speed limited to ${maxSpindle} rpm (machine / chuck)`); }
    if (rpm < sp.minRpm) { rpm = sp.minRpm; notes.push(`speed raised to the minimum ${sp.minRpm} rpm`); }
    if (kind === 'thread') {
      const top = Math.min(THREAD_MAX_RPM, pitch > 0 ? THREAD_Z_MM_MIN / pitch : THREAD_MAX_RPM);
      if (rpm > top) { rpm = top; notes.push(pitch > 0 ? `pitch ${pitch}: at most ${Math.round(top)} rpm, so Z can follow` : 'threading: low speed'); }
      vc = rpm * Math.PI * d / 1000;
    }
    feedMmMin = (kind === 'thread' && pitch ? pitch : f) * rpm;
  }
  // moc skrawania (toczenie): Pc = ap·f·vc·kc / 60000 [kW], kc = kc11 · h^-mc
  let powerKw = 0;
  const avail = powerAt(machine, rpm);
  if (ap > 0 && f > 0 && kind !== 'mill' && kind !== 'drill') {
    const kc = material.kc11 * Math.pow(Math.max(f, 0.02), -material.mc);
    powerKw = ap * f * vc * kc / 60000;
    if (powerKw > avail) {
      const apMax = avail * 60000 / (f * vc * kc);
      notes.push(`depth reduced from ${ap.toFixed(2)} to ${apMax.toFixed(2)} mm (${sp.powerKw} kW spindle at ${Math.round(rpm)} rpm)`);
      ap = apMax; powerKw = avail;
    }
  }
  return {
    vc: Math.round(vc), rpm: Math.floor(Math.round(rpm) / 10) * 10, f: Math.round(f * 1000) / 1000, ap: Math.round(ap * 100) / 100,
    feedMmMin: Math.round(feedMmMin), powerKw: Math.round(powerKw * 100) / 100, availKw: Math.round(avail * 100) / 100, notes, kind, toolMat, dia: d,
  };
}

// Depths of the passes that leave `total` in equal cuts, never a thin last one (0.48 + 0.48 + 0.04 becomes 3 x 0.33).
export const evenPasses = (total, doc) => { const n = Math.max(1, Math.ceil(total / doc - 1e-6)); return Array.from({ length: n }, (_, i) => total * (i + 1) / n); };

// Thread passes: the rest that is left shrinks with (1 - k/n)^1.25 like in the firmware (h5/kw_glue.h), about 0.1 mm per
// pass, and the last pass is never below 0.05 mm: thinner chips rub (Sandvik, infeed for thread turning).
export const THREAD_LAST = 0.05;
export function threadDepths(h, { passes = 0, spring = 0 } = {}) {
  let n = passes > 0 ? Math.round(passes) : Math.max(4, Math.floor(h / 0.1) + 2);
  while (n > 1 && h / Math.pow(n, 1.25) < THREAD_LAST - 1e-9) n--;
  const out = Array.from({ length: n }, (_, k) => h * (1 - Math.pow(1 - (k + 1) / n, 1.25)));
  out[n - 1] = h;
  for (let s = 0; s < spring; s++) out.push(h);
  return out;
}

// Thread undercut for metric outside threads by pitch, form A (normal case): [pitch, bottom Ø = d - x, width g2 max, radius].
// DIN 76-1:2025-10, table 1, read in two places that agree in every row both have (0.5 to 3; opened 2026-12-23):
//   https://zencnc.com/fachwissen/gewindefreistich/ (all pitches) and https://dswerk.de/freistiche-din-509-din-76/ (M3 to M36).
// The standard itself was not seen. A sharp 60 degree tip cuts deeper than the full form: gen.js then goes 0.1 mm below the thread.
export const UNDERCUT = [
  [0.5, 0.8, 1.8, 0.3], [0.6, 1, 2.1, 0.3], [0.7, 1.1, 2.5, 0.4], [0.75, 1.2, 2.6, 0.4], [0.8, 1.3, 2.8, 0.4], [1, 1.6, 3.5, 0.5], [1.25, 2, 4.4, 0.6],
  [1.5, 2.3, 5.3, 0.8], [1.75, 2.6, 6.1, 0.9], [2, 3, 7, 1], [2.5, 3.6, 8.8, 1.3], [3, 4.4, 10.5, 1.5], [3.5, 5, 12.3, 1.8], [4, 5.7, 14, 2],
];
export function undercutFor(d, pitch) {
  const row = UNDERCUT.find((r) => Math.abs(r[0] - pitch) < 0.01);
  if (row) return { dg: Math.round((d - row[1]) * 100) / 100, w: row[2], r: row[3], din: true };
  return { dg: Math.round((d - 1.5 * pitch) * 100) / 100, w: Math.round(3.5 * pitch * 10) / 10, r: Math.round(0.5 * pitch * 10) / 10, din: false };   // inch pitches: the same proportions
}
