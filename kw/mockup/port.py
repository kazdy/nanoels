#!/usr/bin/env python3
"""Rdzen makiety Nextiona (kw/mockup/kwui.js, miedzy znacznikami) powstaje z h5/kw_ui.cpp: ten sam uklad, te same komendy i kody.
Uzycie po kazdej zmianie kw_ui.cpp: python3 kw/mockup/port.py ; potem sh kw/sim/run.sh i node kw/pi/test/nextion.test.mjs.
To nie jest ogolny tlumacz C++: rozumie tylko styl tego jednego pliku. Czego nie umie, jest nizej wpisane recznie (HAND)."""
import os
import re

here = os.path.dirname(os.path.abspath(__file__))
cpp = open(os.path.join(here, '../../h5/kw_ui.cpp'), encoding='utf-8').read()
hdr = open(os.path.join(here, '../../h5/kw_ui.h'), encoding='utf-8').read()

HAND = {
    'C': 'const C = (rgb) => ((((rgb >> 16) & 0xF8) << 8) | (((rgb >> 8) & 0xFC) << 3) | ((rgb & 0xFF) >> 3));',
    'glyph': '''const WIDE = { 'Ø': 602, '°': 382, '·': 266, '×': 470, '−': 491 };
function glyphW(c, font) { const o = c.charCodeAt(0); return idiv((o >= 32 && o < 127 ? ADV[o - 32] : WIDE[c] ?? 500) * FE[font] + 5000, 10000); }''',
    'kwTextW': 'export function kwTextW(font, t) { let s = 0; for (const c of t) s += glyphW(c, font); return s; }',
    'isG': '', 'kwFmtLen': '''export function kwFmtLen(du, measure, decimals) {
  const b = measure === 0 ? fixed(du / 10000, decimals) : fixed(du / 254000, decimals + 1);
  return /^-0\\.0+$/.test(b) ? b.slice(1) : b;
}''',
    'kwFmtPitch': '''export function kwFmtPitch(du, measure) {
  let b = fixed(measure === 0 ? du / 10000 : du / 254000, measure === 0 ? 4 : 5);
  const dot = b.indexOf('.'), keep = measure === 0 ? 2 : 3;
  while (b.endsWith('0') && b.length - 1 - dot > keep) b = b.slice(0, -1);
  return b;
}''',
    'taperName': '', 'taperAngle': '',
    'fnv': '''const enc = new TextEncoder();
function fnv(s) { let h = 2166136261; for (const c of enc.encode(s)) h = Math.imul(h ^ c, 16777619); return h >>> 0; }''',
    'idiv': 'const idiv = (a, b) => Math.trunc(a / b);',
    'stopOf': 'function stopOf(s, f) { const a = f <= 2 ? s.z : s.x, isA = f === KW_FD_ZL || f === KW_FD_XIN, has = isA ? a.hasStopA : a.hasStopB; return { has, du: has ? (isA ? a.stopADu : a.stopBDu) : 0 }; }',
    'fieldStop': '', 'upper': "const upper = (t) => t.replace(/[a-z]/g, (c) => c.toUpperCase());",
    'cap': "const cap = (t) => t.replace(/^[a-z]/, (c) => c.toUpperCase());",
    'short1': "const short1 = (t) => (/[^.]0$/.test(t) ? t.slice(0, -1) : t);",
    'afterFirst': "function afterFirst(t) { let i = t.indexOf(': '); if (i < 0) i = t.indexOf('. '); return i < 0 ? t : t.slice(i + 2); }",
    'cutAt': 'const cutAt = (t, w) => { const i = t.indexOf(w); return i < 0 ? t : t.slice(0, i); };',
    'clean': '''const clean = (t) => String(t ?? '').replace(/["\\\\]/g, "'");''',
    'wrap': '''function wrap(t, font, w) {                                   // lines of a text, split at spaces
  const o = []; let c = [...t];
  while (c.length) {
    while (c[0] === ' ') c.shift();
    if (!c.length) break;
    let n = 0, space = -1, sum = 0;
    while (n < c.length) { if (c[n] === ' ') space = n; const g = glyphW(c[n], font); if (sum + g > w && n > 0) break; sum += g; n++; }
    const e = n < c.length && space > 0 ? space : n;
    o.push(c.slice(0, e).join('')); c = c.slice(e);
  }
  return o;
}''',
    'begins': 'const begins = (t, w) => t.startsWith(w);',
    'hasWord': 'const hasWord = (t, w) => t.includes(w);',
    'fmtTime': "const fmtTime = (t) => (t < 0 ? '' : t < 3600 ? F('%ld:%02ld', idiv(t, 60), t % 60) : F('%ld h %02ld', idiv(t, 3600), idiv(t, 60) % 60));",
    'about': "const about = (t) => (t < 0 ? '' : t < 55 ? `about ${idiv(t + 9, 10) * 10} s` : t < 3570 ? `about ${idiv(t + 30, 60)} min` : F('about %.1f h', t / 3600));",
    'num': "const num = (du, measure, dec = 3) => kwFmtLen(du, measure, dec).replace('-', '−');",
    'turnText': "const turnText = (c) => (c % 100 === 0 ? String(idiv(c, 100)) : F(c % 10 ? '%.2f' : '%.1f', c / 100));",
    'dia': 'const dia = (r, measure) => num(2 * labs(r), measure);',
    'job': '''function job(s) {
  const nx = nextStep(s), ro = cyc(s), j = { ro, n: nx.n || 0, of: nx.of || 0, step: nx.f, has: [], v: [] };
  j.pm = kwPassMode(s.mode);
  j.all = j.pm && !(s.mode === 6 && s.cutoff && (s.partLenDu <= 0 || s.bladeDu <= 0));
  for (let i = 0; i < 4; i++) {
    const p = stopOf(s, ro[i]);
    j.has[i] = p.has; j.v[i] = i >= 2 ? labs(p.du) : p.du;
    if (!j.has[i] && !(s.mode === 6 && i < 2)) j.all = false;
  }
  const dx = labs(j.v[2] - j.v[3]), dz = labs(j.v[1] - j.v[0]);
  j.depth = j.all ? (s.mode === 5 ? dz : dx) : 0;
  j.len = j.all ? (s.mode === 5 || s.mode === 6 ? dx : dz) : 0;
  j.sc = 1;
  if (j.all && (s.mode === 3 || s.mode === 4) && s.stillDu > 0 && s.stillDu < 2 * j.depth) { j.sc = s.stillDu / 2 / j.depth; j.depth = idiv(s.stillDu, 2); }
  return j;
}''',
    'passText': '''function passText(s, j, w = 0) {
  if (!j.all || s.mode === 7) return String(s.passes);
  const k = s.mode === 5 ? 1 : 2;      // na srednicy; Face w mm
  if (finishing(s, j)) {
    const a = kwFmtLen(k * idiv(j.depth - s.finishDu, s.passes - 1), s.measure, 2), f = kwFmtLen(k * s.finishDu, s.measure, 2);
    return w && kwTextW(KW_F_M, a) * 2 + 95 > w ? `${s.passes - 1}×${a}+${f}` : `${s.passes - 1} × ${a} + ${f}`;
  }
  return `${s.passes} × ${kwFmtLen(k * idiv(j.depth, s.passes > 0 ? s.passes : 1), s.measure, 2)}`;
}''',
    'kwDia': '''const kwDia = (du, measure) => { let b = kwFmtLen(du, measure, 2); if (b.includes('.')) { b = b.replace(/0+$/, ''); if (b.endsWith('.')) b = b.slice(0, -1); } return b; };''',
    'cap999': 'const cap999 = (v) => (v > 999 ? 999 : v);',
    'deepEach': '''function deepEach(s, depth, k, face) {
  let e;
  if (s.mode === 7) e = k > 1 ? depth * (1 - pow(1 - 1.0 / k, 1.25)) : depth;
  else if (s.mode !== 6 && k > 1 && s.finishDu > 0 && depth > 2.0 * s.finishDu) e = (depth - s.finishDu) / (k - 1);
  else e = depth / k;
  return lround(face ? e : 2 * e);
}''',
    'deepPasses': '''function deepPasses(s, j) {
  if (s.mode === 6 && s.cutoff) return s.peckDu > 0 ? cap999(idiv(j.depth + s.peckDu - 1, s.peckDu)) : 1;
  return s.passes > 0 ? s.passes : 1;
}''',
    'kwPassGuard': '''function kwPassGuard(s) {
  if (s.mode < 3 || s.mode > 7) return null;
  const j = job(s), base = s.passLimDu[s.alu ? 1 : 0];
  if (!j.all || j.depth <= 0 || base <= 0) return null;
  const co = s.mode === 6 && s.cutoff, d = { eachDu: 0, limDu: 0, need: 0, peckDu: 0, face: s.mode === 5, once: false };
  d.limDu = d.face ? idiv(base, 2) : base;
  const one = s.pbp && s.mode !== 7;
  if (one || s.done === 2) {
    const take = one ? s.pbpTakeDu : s.takeDu;
    if (s.mode === 7 || take <= 0) return null;
    d.once = true; d.eachDu = take;
    return d.eachDu > d.limDu ? d : null;
  }
  const n = deepPasses(s, j);
  if ((co && s.peckDu <= 0) || (s.mode === 6 && !co && n <= 1)) return null;
  d.eachDu = deepEach(s, j.depth, n, d.face);
  if (d.eachDu <= d.limDu) return null;
  if (co) { d.peckDu = idiv(d.limDu, 2); return d; }
  d.need = 999;
  for (let k = n + 1; k <= 999; k++) if (deepEach(s, j.depth, k, d.face) <= d.limDu) { d.need = k; break; }
  return d;
}''',
    'kwDeepText': '''function kwDeepText(s, d) {
  const a = kwDia(d.eachDu, s.measure), k = d.once ? 1 : deepPasses(s, job(s));
  return F('%s%s%s %s is too much', d.face ? '' : 'Ø ', a, d.face ? (s.measure ? ' in' : ' mm') : '', k === 1 ? 'in one pass' : 'per pass');
}''',
    'kwDeepAsk': '',
    'kwNextStep': '''export function nextStep(s) {
  if (s.on || !kwPassMode(s.mode) || s.x.hasGuide || s.z.hasGuide) return { f: 0 };
  const ro = cyc(s), has = ro.map((f) => stopOf(s, f).has);
  if (s.mode === 6 && s.cutoff) return !has[2] ? { f: ro[2], n: 1, of: 4 } : s.bladeDu <= 0 ? { f: KW_FD_BLADE, n: 2, of: 4 } : s.partLenDu <= 0 ? { f: KW_FD_PARTLEN, n: 3, of: 4 } : !has[3] ? { f: ro[3], n: 4, of: 4 } : { f: 0 };
  if (s.mode === 6) return !has[2] ? { f: ro[2], n: 1, of: 2 } : !has[3] ? { f: ro[3], n: 2, of: 2 } : { f: 0 };
  if (s.mode === 7) {
    const tab = threadPicked(s), of = tab ? 3 : 5;
    if (!tab && labs(s.duprDu) < 2500) return { f: KW_FD_THREAD, n: 1, of: 3 };
    if (!has[2] || !has[3]) return { f: tab ? KW_FD_THREAD : has[2] ? ro[3] : ro[2], n: tab ? 1 : has[2] ? 3 : 2, of };
    return !has[0] ? { f: ro[0], n: of - 1, of } : !has[1] ? { f: ro[1], n: of, of } : { f: 0 };
  }
  if (s.mode === 3) return !s.ratioSet ? { f: KW_FD_RATIO, n: 1, of: 4 } : !has[0] && !has[2] ? { f: KW_FD_START, n: 2, of: 4 } : !has[0] || !has[2] ? { f: has[0] ? ro[2] : ro[0], n: 2, of: 4 } : !has[3] ? { f: ro[3], n: 3, of: 4 } : !has[1] ? { f: KW_FD_THICK, n: 4, of: 4 } : { f: 0 };
  if (!has[0] && !has[2]) return { f: KW_FD_START, n: 1, of: 3 };
  if (!has[0] || !has[2]) return { f: has[0] ? ro[2] : ro[0], n: 1, of: 3 };
  const b = s.mode === 5 ? 3 : 1, c = s.mode === 5 ? 1 : 3;
  return !has[b] ? { f: ro[b], n: 2, of: 3 } : !has[c] ? { f: ro[c], n: 3, of: 3 } : { f: 0 };
}''',
    'threadText': 'const threadText = (s, label) => (s.starts > 1 && label ? `${label} x${s.starts}` : label);',
    'threadPicked': 'const threadPicked = (s) => s.pick >= KW_PICK_FEEDS && s.pick < KW_PICK_COUNT && kwPicks[s.pick].du === labs(s.duprDu);',
}
# funkcje z tablicami i wzorami, ktore makieta ma w threads.js
SKIP = {'kwJobSizes', 'kwThreadRootDu', 'kwThreadTipDu', 'kwThreadBoreDu', 'kwThreadPrepDu', 'kwThreadPasses', 'kwPassMode', 'kwCycleFields', 'kwModeName', 'kwModeHint', 'begin', 'out', 'hit', 'takeAction_'}
METH_HAND = {
    'put': '''put(x, y, w, h, font, fg, bg, align, t, sta = 1) {
    t = clean(t);
    if (t) this.out('xstr %d,%d,%d,%d,%d,%u,%u,%d,1,%d,"%s"', x, y, w, h, fit(font, w, t), fg, bg, align, sta, t);
  }''',
    'message': '''message(x, y, w, h, fg, bg, align, t, f1, f2, cap = '', capW = 0) {
    const ch = cap ? 30 : 0; h -= ch;
    const c = clean(t); let f = f1, sp = wrap(c, f, w), k = idiv(h, FH[f]);
    if (sp.length > k && f2 >= 0) { const s2 = wrap(c, f2, w); if (s2.length <= idiv(h, FH[f2])) { f = f2; sp = s2; k = idiv(h, FH[f]); } }
    if (k < 1) k = 1;
    const n = sp.length;
    if (n === 2 && k >= 2) for (let b = w - 8, s2; b > 0 && (s2 = wrap(c, f, b)).length === 2 && c.trimStart()[s2[0].length] === ' '; b -= 8) sp = s2;
    this.pageN_ = n > k ? idiv(n + k - 1, k) : 1;
    this.pageI_ = this.pageN_ > 1 ? idiv(this.now_ - this.m_.msgAt, 3000) % this.pageN_ : 0;
    const from = this.pageI_ * k, cnt = Math.min(k, n - from), y0 = y + ch + (h > cnt * FH[f] ? idiv(h - cnt * FH[f], 2) : 0);
    if (ch) this.put(x, y0 - ch, capW, 26, KW_F_S, P.lab, bg, align, cap);
    for (let i = 0; i < cnt; i++) this.put(x, y0 + i * FH[f], w, FH[f], f, fg, bg, align, sp[from + i]);
  }''',
    'value': '''value(x, y, w, h, font, fg, bg, split, v, rim = 0) {
    if (rim && v) { this.fill(x, y + rim, w, h - 2 * rim, bg); split = false; }
    if (!v) { this.fill(x, y + rim, w, h - 2 * rim, bg); this.fill(x + w - 36, y + idiv(h, 2) - 2, 36, 4, fg); return; }
    font = fit(font, w, v);
    const m = split && v.includes('.') ? /\\.?0*$/.exec(v)[0] : '';
    if (m) { const zw = kwTextW(font, m); this.put(x + w - zw, y, zw, h, font, P.lab, bg, 2, m); v = v.slice(0, v.length - m.length); w -= zw; }
    this.put(x, y, w, h, font, fg, bg, 2, v, rim ? 3 : 1);
  }''',
    'field': '''field(s) {                                               // where a typed number goes on # (0 = nowhere, ask)
    if (this.page_ === FIELD && this.m_.field >= KW_FD_SC) return KW_SC + this.m_.field - KW_FD_SC - KW_FIELD_SET;
    if (this.page_ === FIELD && this.m_.field >= KW_FD_PLIM) return KW_PLIM + this.m_.field - KW_FD_PLIM - KW_FIELD_SET;
    if (this.page_ === FIELD && this.m_.field === KW_FD_TAKE) return KW_PBP_TAKE - KW_FIELD_SET;
    if (this.page_ === FIELD && this.m_.field >= KW_FD_LIM && this.m_.field <= KW_FD_LIM + 2) return KW_LIM_TYPE + this.m_.field - KW_FD_LIM - KW_FIELD_SET;
    if (this.page_ === FIELD && (this.m_.field === KW_FD_PARK || this.m_.field === KW_FD_PARKZ)) return KW_PARK_TYPE - KW_FIELD_SET;
    if (this.page_ === FIELD) return this.m_.field === KW_FD_MEAS ? KW_MEASURED - KW_FIELD_SET : this.m_.field === KW_FD_ZIS ? KW_ZIS - KW_FIELD_SET : this.m_.field;
    if (this.page_ === TAPER) return KW_TAPER_HALF - KW_FIELD_SET;
    if (s.man.on && (this.page_ === MAIN || this.page_ >= MAN_AXIS)) {      // MANUAL: # takes the number to what is chosen
      if (this.page_ === MAN_AXIS) return this.m_.axis ? KW_MAN_STOP_Z - KW_FIELD_SET : KW_MEASURED - KW_FIELD_SET;
      if (this.page_ === MAN_NUM && this.m_.want === 2) return KW_MEASURED - KW_FIELD_SET;
      if (this.page_ === MAN_NUM && this.m_.want === 1) return (this.m_.axis ? (this.m_.neg ? KW_MAN_STOP_ZNEG : KW_MAN_STOP_Z) : KW_MAN_STOP_X) - KW_FIELD_SET;
      return KW_MAN_FEED - KW_FIELD_SET;
    }
    if (this.page_ !== MAIN) return 0;
    if (canMeasure(s) || this.askZero(s)) return KW_MEASURED - KW_FIELD_SET;
    const f = nextStep(s).f;
    return (f >= 1 && f <= 4) || f === KW_FD_THICK || f >= KW_FD_BLADE ? f : 0;
  }''',
}

strings = []


def protect(t):
    def f(m):
        strings.append(m.group(0))
        return '\x01%d\x02' % (len(strings) - 1)
    return re.sub(r'"(?:\\.|[^"\\])*"|\'(?:\\.|[^\'\\])\'', f, t)


def restore(t):
    def f(m):
        s = strings[int(m.group(1))]
        return "'" + s[1:-1].replace("'", "\\'") + "'"
    while '\x01' in t:
        t = re.sub('\x01(\\d+)\x02', f, t)
    return t


METHODS = set(re.findall(r'^\w[\w ]*?\*? ?KwUi::(\w+)\(', cpp, re.M)) | {'hit', 'out', 'pressable'}
MEMBERS = set(re.findall(r'\b(\w+_)\b(?=\s*(?:=|,|;|\[))', hdr[hdr.index('KwUiSink* sink_'):]))
MEMBERS |= {'full_', 'rounded_', 'pressedHit_', 'cache_', 'hits_', 'hitCount_', 'segPx_', 'm_', 'page_', 'drawnPage_'}
TYPES = r'(?:static\s+)?(?:const\s+)?(?:unsigned\s+)?(?:long|int|double|bool|float|uint16_t|uint32_t|char|size_t|Job|Stop|Cone|Over|KwPick|KwAxisView|Hit|IcoRect|KwTouch|KwUiState|KwManView|KwDeep)\b'
MK = {'e': "{{ l: {0}, sub: {1}, code: {2}, ico: {3}, cur: {4} }}", 'bs': "{{ l: {0}, sub: {1}, code: {2} }}"}


def split_args(a):
    out, d, cur = [], 0, ''
    for c in a:
        if c in '([{':
            d += 1
        if c in ')]}':
            d -= 1
        if c == ',' and d == 0:
            out.append(cur.strip())
            cur = ''
        else:
            cur += c
    out.append(cur.strip())
    return out


def call_end(t, i):          # i = pozycja '(' ; zwraca pozycje za ')'
    d = 0
    for k in range(i, len(t)):
        if t[k] == '(':
            d += 1
        elif t[k] == ')':
            d -= 1
            if d == 0:
                return k + 1
    raise ValueError(t[i:i + 80])


def calls(t, name, fn):      # zamienia name(args) na fn(args)
    out, i = '', 0
    for m in iter(lambda: re.compile(r'(?<![\w.])' + name + r'\(').search(t, i), None):
        e = call_end(t, m.end() - 1)
        out += t[i:m.start()] + fn(split_args(t[m.end():e - 1]))
        i = e
    return out + t[i:]


# funkcje, ktore w C++ pisza do bufora, w JS zwracaja napis
def buf(name, drop=1):
    return lambda a: '%s = %s(%s)' % (a[0], name, ', '.join(a[1 + drop:]))


def expr(t):
    t = calls(t, 'snprintf', lambda a: '%s = %s' % (a[0], 'F(%s)' % ', '.join(a[2:])))
    for n in ('kwFmtLen', 'kwDia', 'kwFmtPitch', 'num', 'dia', 'turnText', 'fmtTime', 'about', 'taperName', 'taperAngle'):
        t = calls(t, n, buf(n))
    t = calls(t, 'kwDeepText', lambda a: '%s = kwDeepText(%s, %s)' % (a[2], a[0], a[1]))
    t = calls(t, 'kwPassGuard', lambda a: '(dp = kwPassGuard(%s))' % a[0])
    t = calls(t, 'threadText', lambda a: '%s = threadText(%s, %s)' % (a[2], a[0], a[1]))
    t = calls(t, 'passText', lambda a: '%s = passText(%s)' % (a[2], ', '.join(a[:2] + a[4:])))
    for n in ('upper', 'cap', 'short1'):
        t = calls(t, n, lambda a, n=n: '%s = %s(%s)' % (a[0], n, a[0]))
    t = calls(t, 'kwCycleFields', lambda a: '%s = cyc(%s)' % (a[1], a[0]))
    t = calls(t, 'cutAt', lambda a: '%s = cutAt(%s, %s)' % (a[0], a[0], a[1]))
    t = calls(t, 'strcmp', lambda a: '(%s !== %s)' % (a[0], a[1]))
    t = calls(t, 'strchr', lambda a: '%s.includes(%s)' % (a[0], a[1]))
    t = calls(t, 'strlen', lambda a: '%s.length' % a[0])
    return t


def body(t, method):
    t = re.sub(r'\((?:const\s+)?(?:void)\)\s*\w+;', '', t)
    t = re.sub(r'  uint32_t mh = 2166136261u;\n[^\n]*\n', '  const mh = (s.alarm || s.prompt || String()).replace(/[0-9]/g, String());\n', t)
    t = expr(t)
    # rzutowania
    t = calls(t, r'\(int\) ?', lambda a: 'Math.trunc(%s)' % ', '.join(a)) if False else t
    while True:
        m = re.search(r'\((?:int|long|int16_t)\) ?\(', t)
        if not m:
            break
        e = call_end(t, m.end() - 1)
        t = t[:m.start()] + 'Math.trunc(' + t[m.end():e - 1] + ')' + t[e:]
    t = re.sub(r'\((?:int|long|double|uint32_t|uint8_t|int16_t)\) ?', '', t)
    # wskazniki i struktury
    t = t.replace('->', '.').replace('m_.light ? &LIGHT : &DARK', 'm_.light ? LIGHT : DARK')
    t = re.sub(r'(\w+)\[n\+\+\] = \{(.*?)\};', lambda m: '%s[n++] = %s;' % (m.group(1), MK[m.group(1)].format(*split_args(m.group(2)))), t)
    t = re.sub(r'\bStop\{(\w+), (\w+)\}', r'{ has: \1, du: \2 }', t)
    t = re.sub(r'Cone c = \{false, 0, 0, false\};', 'const c = { ok: false, d: 0, len: 0, early: false };', t)
    t = re.sub(r'Over (\w+) = \{(\w+), (\w+), (\w+)\};', r'const \1 = { f: \2, du: \3, which: \4 };', t)
    t = re.sub(r'struct \w+ \{[^}]*\};', '', t)
    t = re.sub(r'enum \{ WIDE, SIDE, HOLD, TAPPING \} lay = WIDE;', 'const WIDE = 0, SIDE = 1, HOLD = 2, TAPPING = 3; let lay = WIDE;', t)
    t = re.sub(r'\n\s*(?:E|C1) \w+\[\d+\];', lambda m: '\n  const %s = [];' % re.search(r'(\w+)\[', m.group(0)).group(1), t)
    t = re.sub(r'\n(\s*)char up\[4\]\[24\];', r'\n\1const up = [];', t)
    t = t.replace('? &kwPicks[', '? kwPicks[')
    # lambdy
    t = re.sub(r'auto (\w+) = \[&\]\(([^)]*)\) \{', lambda m: 'const %s = (%s) => {' % (m.group(1), params(m.group(2))), t)
    # tablice
    t = re.sub(r'static const (?:char\*|int|IcoRect) (\w+)\[[^\]]*\](?:\[\d+\])? = \{(.*?)\};', lambda m: 'const %s = [%s];' % (m.group(1), m.group(2).replace('{', '[').replace('}', ']')), t, flags=re.S)
    t = re.sub(r'\bchar\* ', 'char ', t)
    t = re.sub(r', \*', ', ', t)
    # deklaracje
    def decl(m):
        parts = []
        for a in split_args(m.group(3)):
            a = a.strip().lstrip('&* ')
            b = re.match(r'^(\w+)\[[^\]]*\]\s*(?:=\s*(.*))?$', a, re.S)
            if b and m.group(2).strip().endswith('char'):
                parts.append("%s = %s" % (b.group(1), b.group(2) or "''"))
            elif b:
                v = b.group(2)
                parts.append('%s = %s' % (b.group(1), '[' + v.strip()[1:-1] + ']' if v else '[]'))
            else:
                parts.append(a)
        return '%slet %s;' % (m.group(1), ', '.join(parts))
    t = re.sub(r'(^|[;{(]\s*|\n\s*|\) )(' + TYPES + r'[&*]*)\s+([^;()]*(?:\((?:[^()]|\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\))*\)[^;()]*)*);', decl, t)
    t = re.sub(r'(\bif \()' + TYPES + r'\s+', r'\1', t)
    # C -> JS
    t = re.sub(r'(?<![=!<>])==(?!=)', '===', t)
    t = re.sub(r'!=(?!=)', '!==', t)
    t = re.sub(r'\b(\d+)u\b', r'\1', t)
    t = re.sub(r'\b(labs|abs)\(', 'labs(', t)
    t = re.sub(r'(\w+)\[0\] = 0;', r"\1 = '';", t)
    t = re.sub(r'(?<![.\w])in(?!\w)', 'inn', t)       # slowo zastrzezone
    if method:
        t = re.sub(r'(?<![\w.])(' + '|'.join(sorted(METHODS, key=len, reverse=True)) + r')\(', r'this.\1(', t)
        t = re.sub(r'(?<![\w.])(' + '|'.join(sorted(MEMBERS, key=len, reverse=True)) + r')(?!\w)', r'this.\1', t)
        t = re.sub(r'\bcase this\.', 'case ', t)
    return t


def params(p):
    o = []
    for a in split_args(p):
        if not a:
            continue
        m = re.match(r'^.*?(\w+)\s*(=\s*.*)?$', a, re.S)
        o.append(('inn' if m.group(1) == 'in' else m.group(1)) + (' ' + m.group(2) if m.group(2) else ''))
    return ', '.join(o)


# ---------------------------------------------------------------- stale
def enum_consts(t):
    out = []
    for m in re.finditer(r'enum(?: \w+)? \{(.*?)\};', re.sub(r'//.*', '', re.sub(r'/\*.*?\*/', '', t, flags=re.S)), re.S):
        v, names = -1, []
        for item in m.group(1).split(','):
            item = item.strip()
            if not item:
                continue
            if '=' in item:
                n, e = [x.strip() for x in item.split('=')]
                v = eval(e, {}, dict(out))
            else:
                n, v = item, v + 1
            out.append((n, v))
    return out


consts = dict(enum_consts(hdr[:hdr.index('struct KwAxisView')]))
consts.update(enum_consts(cpp[:cpp.index('// ------')]))
consts.update({n: i for i, n in enumerate(re.search(r'enum Page \{ MAIN = 0, (.*?) \};', hdr).group(1).split(', '), 1)})
consts['MAIN'] = 0
src = cpp[cpp.index('static constexpr uint16_t C('):]
a, b = src.index('const KwPick kwPicks'), src.index('static bool isG(')
src = src[:a] + src[b:]
a, b = src.index('const KwTaper kwTapers'), src.index('// nazwa stozka')
src = src[:a] + src[b:]
src = protect(re.sub(r'enum \{ ST_SET[^;]*;', '', src))
consts.update(dict(enum_consts(re.search(r'enum \{ ST_SET[^;]*;', cpp).group(0))))

fns, meths = [], []
pos = 0
FN = re.compile(r'^(?:static |inline )*(?:constexpr )?(?:const )?[\w]+[&*]* (KwUi::)?(\w+)\(([^\n]*?)\)( const)? \{', re.M)
top = []
while True:
    m = FN.search(src, pos)
    if not m:
        top.append(src[pos:])
        break
    top.append(src[pos:m.start()])
    d, k = 1, m.end()
    while d:
        d += {'{': 1, '}': -1}.get(src[k], 0)
        k += 1
    name, code = m.group(2), src[m.end():k - 1]
    pos = k
    if m.group(1):
        if name in ('begin', 'out', 'hit', 'touch', 'dirty', 'mem'):
            continue
        meths.append(METH_HAND[name] if METH_HAND.get(name) else '%s(%s) {%s}' % (name, params(m.group(3)), body(code, True)))
    elif name in HAND:
        fns.append(HAND[name])
    elif name not in SKIP:
        fns.append('function %s(%s) {%s}' % (name, params(m.group(3)), body(code, False)))
tables = '\n'.join(top)


def table(name):
    m = re.search(r'static const (?:char\*|int|uint16_t|IcoRect) ' + name + r'\[[^\]]*\](?:\[\d+\])? = \{(.*?)\};', tables, re.S)
    obj = '.map((r) => r.map(([x, y, w, h, c]) => ({ x, y, w, h, c })))' if name == 'ICO' else ''
    return 'const %s = [%s]%s;' % (name, re.sub(r'//[^\n]*', '', m.group(1)).replace('{', '[').replace('}', ']'), obj)


def nums():
    out = []
    for m in re.finditer(r'^static const int ((?:\w+ = [^,;]+(?:, )?)+);', tables, re.M):
        out.append('const %s;' % m.group(1))
    return out


def pal(name):
    v = split_args(re.search(r'static const Pal ' + name + r' = \{(.*?)\};', cpp, re.S).group(1))
    keys = 'bg well touch press line txt lab unset act ask askbg go warn onwarn stop on steel cut cutLine chuck hold tool danger'.split()
    assert len(v) == len(keys), (len(v), len(keys))
    return 'const %s = { %s };' % (name, ', '.join('%s: %s' % (k, x.replace('{', '[').replace('}', ']')) for k, x in zip(keys, v)))


out = ['const ' + ', '.join('%s = %d' % kv for kv in consts.items()) + ';', HAND['C'], pal('DARK'), pal('LIGHT'), 'let P = DARK;']
out += nums() + [table(n) for n in ('FH', 'FE', 'ADV', 'MODE_NAMES', 'MODE_HINTS', 'ICO')]
subs = re.findall(r'\{"[^"]+", "([^"]+)", [^}]+\}', re.search(r'const KwTaper kwTapers.*?\n\};', cpp, re.S).group(0))
out += ['const kwTapers = TAPERS.map((t, i) => ({ ...t, sub: %s[i] }));' % str(subs)]
out += [f for f in fns if f and f != HAND['C']]
js = restore('\n'.join(out)) + '\n\nclass Core {\n  ' + restore('\n\n  '.join(meths)) + '\n}\n'
p = os.path.join(here, 'kwui.js')
t = open(p, encoding='utf-8').read()
A, B = '// >>> from h5/kw_ui.cpp by port.py, do not edit by hand\n', '// <<< end of the generated part\n'
t = t[:t.index(A) + len(A)] + js + t[t.index(B):]
open(p, 'w', encoding='utf-8').write(t)
print('kwui.js: %d functions, %d methods' % (len(fns), len(meths)))
