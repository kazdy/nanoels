// Dane skrawania: materiał × materiał narzędzia × rodzaj pracy × średnica -> obroty, posuw, głębokość, moc.
// Ta sama funkcja służy kreatorowi, szablonom i asystentowi (narzędzie UI "cutting_data"), żeby liczby były spójne.

export const KINDS = { rough: 'roughing', finish: 'finishing', thread: 'threading', groove: 'grooving / parting', drill: 'drilling', mill: 'milling (live tool)' };

const lerp = (r, t) => r[0] + (r[1] - r[0]) * t;

// Położenie w zakresie: lekka tokarka zaczyna od dolnej części.
const POS = { vc: 0.35, f: 0.4, ap: 0.4 };

export function cutting({ material, toolMat = 'carbide', kind = 'rough', dia, machine, toolDia = 0, flutes = 2, liveMaxRpm = 0 }) {
  const notes = [];
  const lib = material && material[toolMat === 'hss' ? 'hss' : 'carbide'];
  if (!lib) return { error: 'no data for this material' };
  const sp = machine.spindle, maxSpindle = Math.min(sp.maxRpm, machine.chuck ? machine.chuck.maxRpm : sp.maxRpm);
  let vc, f = 0, ap = 0, rpm, feedMmMin, d = dia;
  if (kind === 'drill' || kind === 'mill') {
    d = toolDia || dia;
    const L = lib[kind];
    vc = lerp(L.vc, POS.vc);
    rpm = 1000 * vc / (Math.PI * d);
    const maxR = kind === 'mill' || liveMaxRpm ? (liveMaxRpm || machine.liveTool.maxRpm) : maxSpindle;
    if (rpm > maxR) { rpm = maxR; vc = rpm * Math.PI * d / 1000; notes.push(`speed limited to ${maxR} rpm`); }
    if (kind === 'drill') { f = L.fPerD * d; feedMmMin = f * rpm; }
    else { const fz = lerp(L.fz, POS.f); f = fz; feedMmMin = fz * flutes * rpm; ap = Math.min(d * 0.5, 1.0); notes.push(`fz ${fz.toFixed(3)} mm/tooth × ${flutes}`); }
  } else {
    const L = kind === 'thread' ? { vc: [lib.thread.vc, lib.thread.vc] } : kind === 'groove' ? lib.groove : lib[kind];
    vc = lerp(L.vc, POS.vc);
    if (L.f) f = lerp(L.f, POS.f);
    if (L.ap) ap = lerp(L.ap, POS.ap);
    rpm = 1000 * vc / (Math.PI * Math.max(d, 1));
    if (rpm > maxSpindle) { rpm = maxSpindle; vc = rpm * Math.PI * d / 1000; notes.push(`speed limited to ${maxSpindle} rpm (machine / chuck)`); }
    if (rpm < sp.minRpm) { rpm = sp.minRpm; notes.push(`speed raised to the minimum ${sp.minRpm} rpm`); }
    if (kind === 'thread') { rpm = Math.min(rpm, 600); notes.push('threading: low speed so you can stop before the shoulder'); }
    feedMmMin = f * rpm;
  }
  // moc skrawania (toczenie): Pc = ap·f·vc·kc / 60000 [kW], kc = kc11 · h^-mc
  let powerKw = 0;
  if (ap > 0 && f > 0 && kind !== 'mill' && kind !== 'drill') {
    const kc = material.kc11 * Math.pow(Math.max(f, 0.02), -material.mc);
    const avail = sp.powerKw * sp.efficiency * 0.75;
    powerKw = ap * f * vc * kc / 60000;
    if (powerKw > avail) {
      const apMax = avail * 60000 / (f * vc * kc);
      notes.push(`depth reduced from ${ap.toFixed(2)} to ${apMax.toFixed(2)} mm (${sp.powerKw} kW spindle)`);
      ap = apMax; powerKw = avail;
    }
  }
  return {
    vc: Math.round(vc), rpm: Math.round(rpm / 10) * 10, f: Math.round(f * 1000) / 1000, ap: Math.round(ap * 100) / 100,
    feedMmMin: Math.round(feedMmMin), powerKw: Math.round(powerKw * 100) / 100, notes, kind, toolMat, dia: d,
  };
}
