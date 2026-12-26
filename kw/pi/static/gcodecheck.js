// Lines the ELS would stop at, before the program is sent: the same words as handleGcodeCommand() in h5.ino. checkLines(text) -> Map(line index -> what is wrong)
const G = [0, 1, 18, 20, 21, 29.1, 32, 50, 84.1, 90, 91, 94, 95, 96, 97], M = [0, 1, 2, 3, 4, 5, 30], WORDS = 'GMXZYFSTN';
export function checkLines(text, { maxRpm = 0 } = {}) {
  const bad = new Map();
  String(text).split('\n').forEach((raw, i) => { const w = checkLine(raw, maxRpm); if (w) bad.set(i, w); });
  return bad;
}
export function checkLine(raw, maxRpm = 0) {
  const s = raw.replace(/\r$/, '').replace(/\([^)]*\)/g, ' '), noComment = s.replace(/;.*$/, '');
  if (noComment.includes('(')) return 'the comment is not closed: )'; if (noComment.includes(')')) return ') without (';
  const code = noComment.toUpperCase().trim(); if (!code || code === '%') return '';
  const words = [...code.matchAll(/([A-Z])\s*([-+]?(?:\d+\.?\d*|\.\d+))/g)], rest = code.replace(/([A-Z])\s*([-+]?(?:\d+\.?\d*|\.\d+))/g, ' ').trim();
  if (rest) return /^[A-Z]$/.test(rest) ? `${rest} needs a number` : `not understood: ${rest.replace(/\s+/g, ' ').slice(0, 16)}`;
  const val = (l) => { const w = words.find((q) => q[1] === l); return w ? Number(w[2]) : undefined; }, tap = words.some((w) => w[1] === 'G' && Number(w[2]) === 84.1), away = words.some((w) => w[1] === 'G' && Number(w[2]) === 29.1);
  for (const [, l, v] of words) {
    if (l === 'G' && !G.includes(Number(v))) return `G${v} is not supported`; if (l === 'M' && !M.includes(Number(v))) return `M${v} is not supported`;
    if (!WORDS.includes(l) && !(tap && 'PQRK'.includes(l)) && !(away && 'PQ'.includes(l))) return `${l} is not supported`;
    if (l === 'F' && !(Number(v) > 0)) return 'F must be more than 0'; if (l === 'S' && Number(v) < 0) return 'S can not be less than 0';
  }
  if (away && ((val('P') === undefined && val('Q') === undefined) || Math.abs(val('P') || 0) > 5 || (val('Q') || 0) < 0 || val('Q') > 5)) return 'G29.1 needs P and Q, 5 mm at most';
  if (words.some((w) => w[1] === 'G' && Number(w[2]) === 32) && !(val('F') > 0)) return 'G32 needs F, the pitch';
  if (maxRpm && val('S') > maxRpm && !words.some((w) => w[1] === 'G' && Number(w[2]) === 96)) return `the lathe turns ${maxRpm} rpm at most`;
  return '';
}
// the words in capitals, comments as they are typed
export const upper = (l) => l.split(/(\([^)]*\)?|;.*$)/).map((p, i) => (i % 2 ? p : (p || '').toUpperCase())).join('').replace(/\s+$/, '');
