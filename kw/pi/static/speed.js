// The speeds of a program. A part made here is worked out again with its own settings (program.cut, gen.js); in any other G-code the S words are lowered in the text, and what stood there stays beside them in a comment, so the top can be raised again.
const WAS = /S\d+(?:\.\d+)? \(TOP WAS (S\d+(?:\.\d+)?)\)/g, OWN = /^G50 S\d+ \(TOP SET\)$/, bare = (l) => l.replace(/\([^)]*\)|;.*$/g, ''), has = (l, w) => new RegExp(`(^|[^A-Z0-9.])${w}(?![0-9.])`, 'i').test(l);
export const uncapped = (text) => text.split('\n').filter((l) => !OWN.test(l.trim())).map((l) => l.replace(WAS, '$1')).join('\n');

// what the chuck does in this text: { lo, hi } of the S words, css = G96 (the speed follows the Ø), top = a G50 S, perMin = it cuts with a feed per minute while the chuck turns, set = lowered here
export function speedsOf(text) {
  let lo = Infinity, hi = 0, css = false, any = false, top = 0, rev = false, on = false, perMin = false, g1 = false;
  for (const raw of String(text || '').split('\n')) {
    const l = bare(raw); if (has(l, 'G84(\\.1)?')) continue; if (has(l, 'G0?0')) g1 = false; if (has(l, 'G0?[123]')) g1 = true; if (has(l, 'G95')) rev = true; if (has(l, 'G94')) rev = false; if (has(l, 'G96')) css = any = true; if (has(l, 'G97')) css = false; if (has(l, 'M0?[34]')) on = true; if (has(l, 'M0?5')) on = false;
    const s = Number((l.match(/S(\d+(?:\.\d+)?)/i) || [])[1]); if (s > 0) { if (has(l, 'G50')) top = s; else if (!css) { lo = Math.min(lo, s); hi = Math.max(hi, s); } }
    if (on && g1 && !rev && /[XZ]/i.test(l)) perMin = true;
  }
  return { lo: hi ? lo : 0, hi, css: any, top, perMin, set: /\(TOP (WAS|SET)/.test(text || '') };
}
export function capText(text, rpm) {
  const T = uncapped(text); if (!(rpm > 0)) return T; let css = false, top = 0; const out = [];
  for (const l of T.split('\n')) {
    const b = bare(l); if (has(b, 'G84(\\.1)?')) { out.push(l); continue; } if (has(b, 'G96')) css = true; if (has(b, 'G97')) css = false; const own = has(b, 'G50');
    if (css && !top) { out.push(`G50 S${rpm} (TOP SET)`); top = rpm; }
    // only the first S outside a comment
    let done = false; out.push(css && !own ? l : l.replace(/\([^)]*\)|;.*$|S(\d+(?:\.\d+)?)/gi, (m, v) => { if (v === undefined || done) return m; done = true; if (own) top = Math.min(rpm, Number(v)); return Number(v) > rpm ? `S${rpm} (TOP WAS S${v})` : m; }));
  }
  return out.join('\n');
}
export const rangeText = (q, most = 2000) => { const hi = q.css ? Math.max(q.hi, q.top || most) : q.hi, lo = q.css ? 0 : q.lo; return !hi ? '' : lo && lo < hi - 0.5 ? `${Math.round(lo)} to ${Math.round(hi)} rpm` : `${q.css ? 'up to ' : ''}${Math.round(hi)} rpm`; };
