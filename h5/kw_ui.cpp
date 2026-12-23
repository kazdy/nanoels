// KW UI: interfejs Nextion 800x480 rysowany z firmware. Opis: kw/docs/interfejs.md, rozdzial 3.
#include "kw_ui.h"
#include <math.h>
#include <stdarg.h>
#include <stdio.h>
#include <string.h>
#include <stdlib.h>

// Kody akcji z h5.ino (B_*). Powtorzone tutaj, zeby modul kompilowal sie bez h5.ino (symulator).
enum {
  K_LEFT = 21, K_RIGHT = 22, K_UP = 23, K_DOWN = 24, K_MINUS = 60, K_PLUS = 95, K_ON = 30, K_OFF = 27,
  K_STOPL = 65, K_STOPR = 68, K_STOPU = 87, K_STOPD = 83, K_MULTISTART = 84, K_STEP = 64, K_MEASURE = 77,
  K_REVERSE = 82, K_DIAMETER = 79, K_0 = 48, K_BACKSPACE = 28, K_X = 88, K_Z = 90, K_X_ENA = 67, K_Z_ENA = 81,
  K_MODE_GEARS = 97, K_MODE_TURN = 98, K_MODE_FACE = 99, K_MODE_CONE = 100, K_MODE_CUT = 101, K_MODE_THREAD = 102,
  K_MODE_ASYNC = 103, K_MODE_ELLIPSE = 104, K_MODE_GCODE = 105, K_MODE_Y = 106, K_MODE_JOYSTICK = 108,
  K_MODE_XGEAR = 109, K_MODE_SLOT = 110,
};

// Akcje wewnetrzne interfejsu (zmiana ekranu), nie wychodza do firmware.
enum {
  U_MAIN = 1001, U_MODES, U_SETTINGS, U_AXIS_X, U_AXIS_Z, U_PICK, U_TAB_METRIC, U_TAB_INCH, U_PICK_HAND, U_DRO, U_TAPER, U_PROGS,
  U_PROG_PREV, U_PROG_NEXT, U_MORE, U_BORE, U_CHAMFER, U_CHAMFER45, U_FLIP, U_FIELD = 1100,   // U_FIELD + KwField
};

// ---------------------------------------------------------------- kolory i czcionki (raport visual.md)
static constexpr uint16_t C(uint32_t rgb) {
  return (uint16_t)((((rgb >> 16) & 0xF8) << 8) | (((rgb >> 8) & 0xFC) << 3) | ((rgb & 0xFF) >> 3));
}
// Jedno znaczenie na kolor: act = JEDEN przycisk do nacisniecia teraz, ask = o co pyta ekran, go = START i praca, warn = uwaga, stop = STOP i alarm.
struct Pal {
  uint16_t bg, well, touch, press, line, txt, lab, unset, act, ask, askbg, go, warn, onwarn, stop, on;
  uint16_t steel[5], cut, cutLine, fin, chuck, hold, tool;
};
static const Pal DARK = {C(0x080C10), C(0x101418), C(0x293442), C(0x4A5D73), C(0x4A5563), C(0xF7FBFF), C(0xADB6C6), C(0x8B949E),
  C(0x1065E7), C(0x52AEFF), C(0x103052), C(0x18793A), C(0xF7AE18), C(0x080C10), C(0xCE2829), C(0xFFFFFF),
  {C(0x7FB2E5), C(0x6A98C5), C(0x5680A8), C(0x41668A), C(0x2C4C6B)}, C(0xBDD5EC), C(0x5680A8), C(0x58E0A0), C(0x42515A), C(0x63717B), C(0xFFD35C)};
static const Pal LIGHT = {C(0xDEE3E7), C(0xF7FBFF), C(0xFFFFFF), C(0xB5C3D6), C(0x8C96A5), C(0x080C10), C(0x42515A), C(0x63717B),
  C(0x1059CE), C(0x1059CE), C(0xCEE3FF), C(0x18713A), C(0xF7AE18), C(0x080C10), C(0xBD2429), C(0xFFFFFF),
  {C(0x7FB2E5), C(0x6A98C5), C(0x5680A8), C(0x41668A), C(0x2C4C6B)}, C(0xBDD5EC), C(0x5680A8), C(0x2FA86C), C(0x63717B), C(0x8C96A5), C(0xD89A00)};
static const Pal* P = &DARK;

static const int W = 800, H = 480, M = 8;
static const int FH[5] = {26, 34, 46, 68, 92};              // wysokosci czcionek HMI
static const int FE[5] = {222, 290, 393, 580, 785};         // em w 0,1 px = wysokosc / 1,172
// Roboto Condensed Medium: szerokosci znakow ASCII 32..126 w 1/1000 em
static const uint16_t ADV[95] = {230, 254, 320, 537, 500, 636, 562, 168, 319, 321, 443, 485, 223, 309, 278, 350, 500, 500, 500, 500, 500, 500, 500, 500,
  500, 500, 255, 230, 446, 492, 457, 436, 768, 588, 554, 569, 568, 494, 479, 588, 617, 261, 487, 550, 477, 757, 616, 603, 562, 603, 543, 530, 533, 567,
  570, 755, 556, 535, 527, 257, 376, 257, 382, 402, 321, 475, 494, 461, 496, 474, 322, 499, 488, 242, 236, 465, 242, 747, 489, 500, 494, 499, 319, 455,
  302, 488, 439, 641, 446, 432, 446, 302, 249, 302, 572};

// dlugosc znaku UTF-8 w bajtach i jego szerokosc
static int glyph(const char* t, int font, int* w) {
  unsigned char c = (unsigned char) *t;
  int n = c < 0x80 ? 1 : c < 0xE0 ? 2 : c < 0xF0 ? 3 : 4, a = 500;
  for (int i = 1; i < n; i++) if (!t[i]) { n = i; break; }
  if (c >= 32 && c < 127) a = ADV[c - 32];
  else if (n == 2 && c == 0xC3 && (unsigned char) t[1] == 0x98) a = 602;      // Ø
  else if (n == 2 && c == 0xC2 && (unsigned char) t[1] == 0xB0) a = 382;      // °
  else if (n == 2 && c == 0xC2 && (unsigned char) t[1] == 0xB7) a = 266;      // ·
  else if (n == 2 && c == 0xC3 && (unsigned char) t[1] == 0x97) a = 470;      // ×
  else if (n == 3) a = 491;                                                   // −
  *w = (a * FE[font] + 5000) / 10000;
  return n;
}
int kwTextW(int font, const char* t) {
  int s = 0, w;
  while (*t) { t += glyph(t, font, &w); s += w; }
  return s;
}

const KwPick kwPicks[KW_PICK_COUNT] = {
  {"0.03", "fine finish", 300, 0}, {"0.05", "finish", 500, 0}, {"0.08", "finish", 800, 0}, {"0.10", "general", 1000, 0},
  {"0.12", "general", 1200, 0}, {"0.15", "roughing", 1500, 0}, {"0.18", "roughing", 1800, 0}, {"0.20", "roughing", 2000, 0},
  {"0.25", "heavy", 2500, 0}, {"0.30", "heavy", 3000, 0}, {"0.40", "soft metals", 4000, 0}, {"0.50", "plastics", 5000, 0},
  {"M3", "0.5", 5000, 30000}, {"M4", "0.7", 7000, 40000}, {"M5", "0.8", 8000, 50000}, {"M6", "1.0", 10000, 60000},
  {"M8", "1.25", 12500, 80000}, {"M10", "1.5", 15000, 100000}, {"M12", "1.75", 17500, 120000}, {"M16", "2.0", 20000, 160000},
  {"M20", "2.5", 25000, 200000}, {"M24", "3.0", 30000, 240000}, {"M8x1", "fine", 10000, 80000}, {"M10x1", "fine", 10000, 100000},
  {"M10x1.25", "fine", 12500, 100000}, {"M12x1.5", "fine", 15000, 120000}, {"M16x1.5", "fine", 15000, 160000}, {"M20x1.5", "fine", 15000, 200000},
  {"1/4-20", "UNC", 12700, 63500}, {"5/16-18", "UNC", 14111, 79375}, {"3/8-16", "UNC", 15875, 95250}, {"1/2-13", "UNC", 19538, 127000},
  {"1/4-28", "UNF", 9071, 63500}, {"5/16-24", "UNF", 10583, 79375}, {"3/8-24", "UNF", 10583, 95250}, {"1/2-20", "UNF", 12700, 127000},
  {"5/8-11", "UNC", 23091, 158750}, {"3/4-10", "UNC", 25400, 190500}, {"G1/8", "28 TPI", 9071, 97280}, {"G1/4", "19 TPI", 13368, 131570},
  {"G3/8", "19 TPI", 13368, 166620}, {"G1/2", "14 TPI", 18143, 209550}, {"G3/4", "14 TPI", 18143, 264410}, {"G1", "11 TPI", 23091, 332490},
};

static bool isG(const KwPick& p) { return p.label[0] == 'G'; }
// Ostry czubek R0,05: zewnetrzny 0,7578 P - 0,05 na strone (splaszczenie wierzcholka P/8), wewnetrzny 0,6495 P - 0,05 od otworu.
long kwThreadRootDu(const KwPick& p, bool sharp) { return p.diaDu - (long) (sharp ? 2 * (p.du * 0.7578 - 500) + 0.5 : p.du * (isG(p) ? 1.280654 : 1.226869) + 0.5); }
long kwThreadTipDu(const KwPick& p, bool sharp) { return sharp ? kwThreadBoreDu(p) + (long) (2 * (p.du * 0.6495 - 500) + 0.5) : p.diaDu; }
long kwThreadBoreDu(const KwPick& p) { return p.diaDu - (long) (p.du * (isG(p) ? 1.280654 : 1.082532) + 0.5); }
long kwThreadPrepDu(const KwPick& p, bool ext) { return ext ? p.diaDu - (p.du + 5) / 10 : kwThreadBoreDu(p); }
int kwThreadPasses(const KwPick& p) { int n = (int) ((p.diaDu - kwThreadRootDu(p, true)) / 2 / 1000) + 2; return n < 5 ? 5 : n; }   // srednio 0,1 mm, ostatnie ok. 0,05

bool kwPassMode(int m) { return m == 3 || m == 4 || m == 5 || m == 6 || m == 7 || m == 8 || m == 12; }

// pole -> rola w cyklu (wg modeTurn / modeCut w h5.ino): start i koniec osi zaleza od znaku skoku i zewnatrz / wewnatrz
void kwCycleFields(const KwUiState& s, int out[4]) {
  bool fwd = s.duprDu >= 0 || s.mode == 3;     // stozek zawsze od konika do uchwytu
  int zs, xs;
  if (s.mode == 5) { xs = fwd ? KW_FD_XOUT : KW_FD_XIN; zs = s.aux ? KW_FD_ZR : KW_FD_ZL; }
  else if (s.mode == 6) { xs = fwd ? KW_FD_XOUT : KW_FD_XIN; zs = KW_FD_ZR; }
  else { zs = fwd ? KW_FD_ZR : KW_FD_ZL; xs = s.aux ? KW_FD_XOUT : KW_FD_XIN; }
  out[0] = zs; out[1] = zs == KW_FD_ZR ? KW_FD_ZL : KW_FD_ZR;
  out[2] = xs; out[3] = xs == KW_FD_XOUT ? KW_FD_XIN : KW_FD_XOUT;
}

const KwTaper kwTapers[KW_TAPER_COUNT] = {
  {"MT1", "Morse 1", 1 / 20.047}, {"MT2", "Morse 2", 1 / 20.020}, {"MT3", "Morse 3", 1 / 19.922},
  {"MT4", "Morse 4", 1 / 19.254}, {"MT5", "Morse 5", 1 / 19.002}, {"7 : 24", "ISO / SK", 7.0 / 24},
  {"1 : 10", "keyless", 0.1}, {"1 : 16", "NPT, R", 1.0 / 16}, {"1 : 20", "metric", 0.05},
  {"15°", "half angle", 0.5358984}, {"30°", "half angle", 1.1547005}, {"45°", "chamfer", 2.0},
};
// nazwa stozka: gotowy albo 1 : n
static void taperName(char* out, size_t n, long e5) {
  for (int i = 0; i < KW_TAPER_COUNT; i++) if (labs(lround(kwTapers[i].ratio * 100000) - e5) <= 1) { snprintf(out, n, "%s%s", kwTapers[i].label, i >= 9 ? " angle" : ""); return; }
  if (e5 > 0) snprintf(out, n, "1 : %.2f", 100000.0 / e5); else snprintf(out, n, "none");
}
static void taperAngle(char* out, size_t n, long e5) { snprintf(out, n, "%.3f°", atan(e5 / 200000.0) * 180 / 3.14159265358979); }

const char* kwFieldName(const KwUiState& s, int f) {
  if (f == KW_FD_PASSES) return "passes";
  if (f == KW_FD_THICK) return s.aux ? "big end Ø" : "small end Ø";
  if (f == KW_FD_MEAS) return "measured Ø";
  if (f == KW_FD_ZIS) return "Z is";
  if (f == KW_FD_FEED) return s.mode == 7 ? "pitch" : "feed";
  static const char* gen[5] = {"", "start Z", "end Z", "start Ø", "end Ø"};   // Z od konika do uchwytu, Ø od zewnatrz do osi
  if (f < 1 || f > 4) return "";
  if (s.mode < 3 || s.mode > 7) return gen[f];
  if (s.mode == 6 && f <= 2) return gen[f];
  int ro[4];
  kwCycleFields(s, ro);
  int k = 0;
  while (k < 4 && ro[k] != f) k++;
  static const char* size[4] = {"start Z", "end Z", "start Ø", "end Ø"};      // start = gdzie noz zaczyna, end = gdzie konczy
  static const char* thrE[4] = {"start Z", "end Z", "thread Ø", "root Ø"};
  static const char* thrI[4] = {"start Z", "end Z", "hole Ø", "thread Ø"};
  static const char* tapE[4] = {"start Z", "end Z", "bar Ø", "small end Ø"};
  static const char* tapI[4] = {"start Z", "end Z", "hole Ø", "big end Ø"};
  if (s.mode == 3) return (s.aux ? tapE : tapI)[k & 3];
  return (s.mode == 7 ? (s.aux ? thrE : thrI) : size)[k & 3];
}

static bool fieldStop(const KwUiState& s, int f, long* du) {
  const KwAxisView& a = f <= 2 ? s.z : s.x;
  bool isA = f == KW_FD_ZL || f == KW_FD_XIN;
  if (du) *du = isA ? a.stopADu : a.stopBDu;
  return isA ? a.hasStopA : a.hasStopB;
}

// Gwint jest znany, gdy wybrano go z tabeli albo wpisano skok (posuw z toczenia, np. 0,1, to nie skok).
static bool threadPicked(const KwUiState& s) { return s.pick >= KW_PICK_FEEDS && s.pick < KW_PICK_COUNT && kwPicks[s.pick].du == labs(s.duprDu); }

int kwNextStep(const KwUiState& s, int* n, int* of) {
  if (s.on || !kwPassMode(s.mode) || s.x.hasGuide || s.z.hasGuide) return 0;   // Pi prowadzi: nie przeszkadzaj
  int ro[4];
  kwCycleFields(s, ro);
  bool has[4];
  for (int i = 0; i < 4; i++) has[i] = fieldStop(s, ro[i], 0);
  if (s.mode == 6) {          // rowek: srednica startowa i dno
    *of = 2;
    if (!has[2]) { *n = 1; return ro[2]; }
    if (!has[3]) { *n = 2; return ro[3]; }
    return 0;
  }
  if (s.mode == 7) {          // gwint z tabeli daje obie srednice; z wpisanym skokiem trzeba je podac
    bool tab = threadPicked(s);
    if (!tab && labs(s.duprDu) < 2500) { *n = 1; *of = 3; return KW_FD_THREAD; }
    *of = tab ? 3 : 5;
    if (!has[2] || !has[3]) { *n = tab ? 1 : has[2] ? 3 : 2; return tab ? (int) KW_FD_THREAD : has[2] ? ro[3] : ro[2]; }
    if (!has[0]) { *n = *of - 1; return ro[0]; }
    if (!has[1]) { *n = *of; return ro[1]; }
    return 0;
  }
  if (s.mode == 3) {          // stozek: ktory, naroznik, Ø przy start Z, potem Ø drugiego konca albo end Z
    *of = 4;
    if (!s.ratioSet) { *n = 1; return KW_FD_RATIO; }
    if (!has[0] || !has[2]) { *n = 2; return KW_FD_START; }
    if (!has[3]) { *n = 3; return ro[3]; }
    if (!has[1]) { *n = 4; return KW_FD_THICK; }
    return 0;
  }
  *of = 3;
  if (!has[0] || !has[2]) { *n = 1; return KW_FD_START; }
  int second = s.mode == 5 ? ro[3] : ro[1], third = s.mode == 5 ? ro[1] : ro[3];   // planowanie: najpierw Ø, potem Z
  if (!fieldStop(s, second, 0)) { *n = 2; return second; }
  if (!fieldStop(s, third, 0)) { *n = 3; return third; }
  return 0;
}

static bool canMeasure(const KwUiState& s) { return !s.on && s.done == 1 && (s.mode == 4 || s.mode == 6); }

int KwUi::field(const KwUiState& s) const {
  if (page_ == FIELD) return m_.field == KW_FD_MEAS ? KW_MEASURED - KW_FIELD_SET : m_.field == KW_FD_ZIS ? KW_ZIS - KW_FIELD_SET : m_.field;
  if (page_ == TAPER) return KW_TAPER_HALF - KW_FIELD_SET;   // # = pol kata
  if (page_ != MAIN) return 0;
  if (canMeasure(s)) return KW_MEASURED - KW_FIELD_SET;      // po cyklu wpisana liczba to zmierzona Ø
  int n, of, f = kwNextStep(s, &n, &of);
  return (f >= 1 && f <= 4) || f == KW_FD_THICK ? f : 0;
}

// ---------------------------------------------------------------- formatowanie
void kwFmtLen(char* buf, int n, long du, int measure, int decimals) {
  if (measure == 0) {
    snprintf(buf, n, "%.*f", decimals, du / 10000.0);
  } else {
    snprintf(buf, n, "%.*f", decimals + 1, du / 254000.0);
  }
  if (strcmp(buf, "-0.000") == 0 || strcmp(buf, "-0.0000") == 0 || strcmp(buf, "-0.00") == 0 || strcmp(buf, "-0.00000") == 0) {
    memmove(buf, buf + 1, strlen(buf));
  }
}

void kwFmtPitch(char* buf, int n, long du, int measure) {
  if (measure == 2) {
    if (du == 0) { snprintf(buf, n, "0"); return; }
    double tpi = 254000.0 / (du < 0 ? -du : du);
    double r = (long)(tpi + 0.5);
    if (tpi - r < 0.01 && r - tpi < 0.01) snprintf(buf, n, "%s%ld", du < 0 ? "-" : "", (long)r);
    else snprintf(buf, n, "%s%.2f", du < 0 ? "-" : "", tpi);
    return;
  }
  // mm: do 3 miejsc (0,001 mm), cal: do 4; bez zbednych zer, ale min. 2 miejsca: 0.10, 0.125
  int dec = measure == 0 ? 4 : 5;
  snprintf(buf, n, "%.*f", dec, measure == 0 ? du / 10000.0 : du / 254000.0);
  int len = strlen(buf);
  char* dot = strchr(buf, '.');
  if (dot) {
    int keep = measure == 0 ? 2 : 3;
    while (len > 0 && buf[len - 1] == '0' && (buf + len - 1) - dot > keep) buf[--len] = 0;
  }
}

static const char* MODE_NAMES[] = {"FEED", "FEED X", "ASYNC", "TAPER", "TURN", "FACE",
                                   "GROOVE", "THREAD", "ELLIPSE", "PROGRAM", "Y AXIS", "JOYSTICK", "SLOT"};
static const char* MODE_HINTS[] = {"along Z", "across, in X", "without spindle", "cone, Morse", "outside Ø", "flat end",
                                   "or part off", "M, UN or G", "ellipse, ball", "G-code", "dividing head", "joystick feed",
                                   "keyway, by hand"};

const char* kwModeName(int mode) { return (mode >= 0 && mode <= 12) ? MODE_NAMES[mode] : "?"; }
const char* kwModeHint(int mode) { return (mode >= 0 && mode <= 12) ? MODE_HINTS[mode] : ""; }

static uint32_t fnv(const char* s, uint32_t h = 2166136261u) {
  while (*s) { h ^= (uint8_t)*s++; h *= 16777619u; }
  return h;
}

// ---------------------------------------------------------------- prymitywy
void KwUi::begin(KwUiSink* sink, bool rounded) {
  sink_ = sink;
  rounded_ = rounded;
  full_ = true;
  page_ = MAIN;
}

void KwUi::out(const char* fmt, ...) {
  char buf[280];
  va_list ap;
  va_start(ap, fmt);
  vsnprintf(buf, sizeof(buf), fmt, ap);
  va_end(ap);
  if (sink_) sink_->cmd(buf);
}

void KwUi::fill(int x, int y, int w, int h, uint16_t c) { if (w > 0 && h > 0) out("fill %d,%d,%d,%d,%u", x, y, w, h, c); }

// Zaokraglenie z trzech prostokatow (75 B); cztery kola i trzy prostokaty kosztowaly 170 B i 62 % calego ekranu.
void KwUi::box(int x, int y, int w, int h, uint16_t c) {
  if (rounded_) {
    fill(x + 4, y, w - 8, h, c);
    fill(x + 1, y + 1, w - 2, h - 2, c);
    fill(x, y + 4, w, h - 8, c);
  } else fill(x, y, w, h, c);
}
void KwUi::ring(int x, int y, int w, int h, uint16_t c, uint16_t in) {
  box(x, y, w, h, c);
  fill(x + 3, y + 3, w - 6, h - 6, in);
}

bool KwUi::dirty(int slot, uint32_t h) {
  if (slot < 0 || slot >= MAX_SLOTS) return true;
  if (!full_ && cache_[slot] == h) return false;
  cache_[slot] = h;
  return true;
}
uint16_t KwUi::pressable(int slot, uint16_t bg) const { return slot == pressedSlot_ ? P->press : bg; }

void KwUi::hit(int x, int y, int w, int h, int code, int slot) {
  if (code == 0 || hitCount_ >= MAX_HITS) return;
  hits_[hitCount_++] = {(int16_t)x, (int16_t)y, (int16_t)w, (int16_t)h, code, slot};
}

static void clean(char* dst, int n, const char* src) {
  int i = 0;
  for (; src && *src && i < n - 1; src++) dst[i++] = (*src == '"' || *src == '\\') ? '\'' : *src;
  dst[i] = 0;
}
// najwieksza czcionka nie wieksza niz font, w ktorej napis sie miesci
static int fit(int font, int w, const char* t) { while (font > KW_F_S && kwTextW(font, t) > w) font--; return font; }

void KwUi::put(int x, int y, int w, int h, int font, uint16_t fg, uint16_t bg, int align, const char* t, int sta) {
  char tt[160];
  clean(tt, sizeof(tt), t);
  if (tt[0]) out("xstr %d,%d,%d,%d,%d,%u,%u,%d,1,%d,\"%s\"", x, y, w, h, fit(font, w, tt), fg, bg, align, sta, tt);
}

// Podzial na wiersze przy spacjach; slowo dluzsze niz pole dzieli sie miedzy znakami.
struct Span { const char* p; int len; };
static int wrap(const char* t, int font, int w, Span* o, int max) {
  int n = 0;
  while (*t && n < max) {
    while (*t == ' ') t++;
    if (!*t) break;
    const char *p = t, *space = 0;
    int sum = 0, g;
    while (*p) {
      if (*p == ' ') space = p;
      int k = glyph(p, font, &g);
      if (sum + g > w && p > t) break;
      sum += g;
      p += k;
    }
    const char* e = *p && space ? space : p;
    o[n++] = {t, (int) (e - t)};
    t = e;
  }
  return n;
}

// Komunikat nigdy nie jest uciety: najpierw czcionka f1, potem mniejsza f2, a gdy i to za malo, strony po 3 s w f1.
void KwUi::message(int x, int y, int w, int h, uint16_t fg, uint16_t bg, int align, const char* t, int f1, int f2) {
  char c[200], line[120];
  clean(c, sizeof(c), t);
  Span sp[24];
  int f = f1, n = wrap(c, f, w, sp, 24), k = h / FH[f];
  if (n > k && f2 >= 0) {
    int n2 = wrap(c, f2, w, sp, 24);
    if (n2 <= h / FH[f2]) { f = f2; n = n2; k = h / FH[f]; }
    else n = wrap(c, f, w, sp, 24);
  }
  if (k < 1) k = 1;
  pageN_ = n > k ? (n + k - 1) / k : 1;
  pageI_ = pageN_ > 1 ? (int) ((now_ - m_.msgAt) / 3000 % pageN_) : 0;
  int from = pageI_ * k, cnt = n - from < k ? n - from : k, top = y + (h - cnt * FH[f]) / 2;
  for (int i = 0; i < cnt; i++) {
    int l = sp[from + i].len < (int) sizeof(line) - 1 ? sp[from + i].len : (int) sizeof(line) - 1;
    memcpy(line, sp[from + i].p, l);
    line[l] = 0;
    put(x, top + i * FH[f], w, FH[f], f, fg, bg, align, line);
  }
}

void KwUi::text(int slot, int x, int y, int w, int h, int font, uint16_t fg, uint16_t bg, int align, const char* t) {
  char d[200];
  snprintf(d, sizeof(d), "t%d,%d,%d,%d,%d,%u,%u,%d|%s", x, y, w, h, font, fg, bg, align, t);
  if (dirty(slot, fnv(d))) put(x, y, w, h, font, fg, bg, align, t);
}

void KwUi::button(int slot, int x, int y, int w, int h, uint16_t bg, uint16_t fg, int font, const char* label, const char* sub, int code) {
  hit(x, y, w, h, code, slot);
  bg = pressable(slot, bg);
  char d[240];
  snprintf(d, sizeof(d), "b%d,%d,%d,%d,%u,%u,%d|%s|%s", x, y, w, h, bg, fg, font, label, sub);
  if (!dirty(slot, fnv(d))) return;
  box(x, y, w, h, bg);
  if (sub[0]) {
    int t = y + (h - FH[KW_F_M] - FH[KW_F_S] - 4) / 2;
    put(x + 6, t, w - 12, FH[KW_F_M], font, fg, bg, 1, label);
    put(x + 6, t + FH[KW_F_M] + 4, w - 12, FH[KW_F_S], KW_F_S, fg == P->txt ? P->lab : fg, bg, 1, sub);
  } else message(x + 6, y + 4, w - 12, h - 8, fg, bg, 1, label, kwTextW(font, label) > w - 12 && strchr(label, ' ') == 0 ? fit(font, w - 12, label) : font, KW_F_S);
}

// Jeden glowny przycisk. big = liczba, ktora zaraz zostanie zapisana (duza), sub = maly podpis.
void KwUi::mainButton(int slot, int x, int w, uint16_t bg, uint16_t fg, const char* label, const char* sub, const char* big, int code) {
  const int y = 380, h = 92;
  hit(x, y, w, h, code, slot);
  bg = pressable(slot, bg);
  char d[240];
  snprintf(d, sizeof(d), "m%d,%d,%u,%u|%s|%s|%s", x, w, bg, fg, label, sub, big);
  if (!dirty(slot, fnv(d))) return;
  box(x, y, w, h, bg);
  if (big[0]) {
    put(x + 8, y + 7, w - 16, 34, KW_F_M, fg, bg, 1, label);
    put(x + 8, y + 41, w - 16, 46, KW_F_L, fg, bg, 1, big);
  } else {
    put(x + 8, y + (sub[0] ? 9 : 23), w - 16, 46, KW_F_L, fg, bg, 1, label);
    put(x + 8, y + 57, w - 16, 26, KW_F_S, fg, bg, 1, sub);
  }
}

// Wartosc do prawej. split: zera na koncu szare (24.000 czyta sie jak 24). Pusta = kreska. rim: pole ma ramke, nie zamaluj jej tlem napisu.
void KwUi::value(int x, int y, int w, int h, int font, uint16_t fg, uint16_t bg, bool split, const char* v, int rim) {
  if (rim && v[0]) { fill(x, y + rim, w, h - 2 * rim, bg); split = false; }
  if (!v[0]) { fill(x, y + rim, w, h - 2 * rim, bg); fill(x + w - 36, y + h / 2 - 2, 36, 4, fg); return; }
  char a[64];
  snprintf(a, sizeof(a), "%s", v);
  font = fit(font, w, a);
  int len = strlen(a), z = len;
  if (split && strchr(a, '.')) while (z > 0 && (a[z - 1] == '0' || a[z - 1] == '.')) { z--; if (a[z] == '.') break; }
  if (z < len) {
    int zw = kwTextW(font, a + z);
    put(x + w - zw, y, zw, h, font, P->lab, bg, 2, a + z);
    a[z] = 0;
    w -= zw;
  }
  put(x, y, w, h, font, fg, bg, 2, a, rim ? 3 : 1);
}

void KwUi::go(Page p) {
  if (p != page_) {
    page_ = p;
    full_ = true;
  }
}

// ---------------------------------------------------------------- dotyk
// BORE to TURN od srodka, CHAMFER to TAPER 45 stopni: dwie albo trzy czynnosci po jednym dotknieciu. Adapter pyta po kazdym
// rysowaniu; gdyby nie pytal, reszta idzie z puszczeniem palca albo z nastepnym dotknieciem.
int KwUi::takeAction() {
  if (lastOn_) { wantSide_ = 0; wantClear_ = wantChamfer_ = false; return 0; }
  if (wantClear_) { wantClear_ = false; return KW_FIELD_CLEAR; }
  if (modeSeen_ < 2) return 0;                 // tryb wlasnie sie zmienia: adapter wczytuje jeszcze jego wymiary
  if (wantSide_ && lastMode_ == 4) {
    bool want = wantSide_ == 1;
    wantSide_ = 0;
    if (lastAux_ != want) { wantClear_ = true; return KW_SIDE; }   // wymiary z zewnatrz nie moga stac sie wymiarami otworu
  }
  if (wantChamfer_ && lastMode_ == 3) { wantChamfer_ = false; if (!lastChamfer_) return KW_TAPER + KW_TAPER_COUNT - 1; }
  return 0;
}

KwTouch KwUi::touch(int x, int y, bool press) {
  KwTouch r = {0, press};
  if (!press) {
    const Hit& h = pressedHit_;
    if (pressedCode_ == K_ON) {                // START dziala przy puszczeniu palca na przycisku, STOP od razu przy dotknieciu
      if (x >= h.x && y >= h.y && x < h.x + h.w && y < h.y + h.h) r = {K_ON, true};
    } else if (pressedCode_ != 0) r.code = pressedCode_;
    pressedCode_ = 0;
    pressedSlot_ = -1;
    if (r.code == 0 || r.code >= 300 || (r.code >= K_MODE_GEARS && r.code <= K_MODE_SLOT)) { int c = takeAction(); if (c) r = {c, true}; }
    return r;
  }
  for (int i = hitCount_ - 1; i >= 0; i--) {
    const Hit h = hits_[i];
    if (x < h.x || y < h.y || x >= h.x + h.w || y >= h.y + h.h) continue;
    if (h.code == K_ON && startShown_ && now_ - startAt_ < 700) return r;   // uklad wlasnie sie zmienil (PAUZA): palec mogl isc do STOP
    pressedSlot_ = h.slot;
    pressedHit_ = h;
    switch (h.code) {
      case K_ON: pressedCode_ = K_ON; return r;
      case U_MAIN: go(MAIN); return r;
      case U_MODES: m_.more = false; go(MODES); return r;
      case U_MORE: m_.more = !m_.more; full_ = true; return r;
      case U_PROGS: go(PROGS); return r;
      case U_PROG_PREV: if (m_.progPage > 0) m_.progPage--; full_ = true; return r;
      case U_PROG_NEXT: m_.progPage++; full_ = true; return r;
      case U_SETTINGS: go(SETTINGS); return r;
      case U_AXIS_X: go(AXIS_X); return r;
      case U_AXIS_Z: go(AXIS_Z); return r;
      case U_PICK: if (m_.pickTab == 0) m_.pickTab = 1; go(PICK); return r;
      case U_TAB_METRIC: m_.pickTab = 1; full_ = true; return r;
      case U_TAB_INCH: m_.pickTab = 2; full_ = true; return r;
      case U_TAPER: go(TAPER); return r;
      case U_DRO: m_.dro = !m_.dro; full_ = true; return r;
      case U_PICK_HAND: m_.pickLeft = !m_.pickLeft; full_ = true; return r;
      case KW_THEME: m_.light = !m_.light; full_ = true; r.code = KW_THEME; return r;
      case U_CHAMFER45: r.code = KW_TAPER + KW_TAPER_COUNT - 1; return r;
      case U_BORE: wantSide_ = 2; h_mode: go(MAIN); modeSeen_ = lastMode_ == 4 ? modeSeen_ : 0;
        if (lastMode_ != 4) r.code = K_MODE_TURN; else r.code = takeAction();
        return r;
      case U_CHAMFER: wantChamfer_ = true; go(MAIN);
        if (lastMode_ != 3) { modeSeen_ = 0; r.code = K_MODE_CONE; } else r.code = takeAction();
        return r;
      case U_FLIP: wantClear_ = true; r.code = lastMode_ == 6 ? (int) K_REVERSE : (int) KW_SIDE; return r;   // strona sie zmienia, wymiary od nowa
    }
    if (h.code == K_MODE_TURN) { wantSide_ = 1; goto h_mode; }
    if (h.code >= K_MODE_GEARS && h.code <= K_MODE_SLOT) { wantSide_ = 0; wantChamfer_ = false; go(MAIN); }
    if (h.code > U_FIELD && h.code <= U_FIELD + KW_FD_ZIS) { m_.field = h.code - U_FIELD; page_ = MAIN; go(FIELD); return r; }
    if (h.code == KW_NUM_CANCEL || h.code == KW_ZIS || h.code == KW_MEASURED) go(MAIN);
    if ((h.code >= KW_PICK && h.code < KW_PICK + 200) || (h.code >= KW_FIELD_SET && h.code < KW_SIDE) || (h.code >= KW_TAPER_HALF && h.code < KW_TAPER + KW_TAPER_COUNT) || (h.code >= KW_PROG && h.code < U_MAIN)) go(MAIN);
    if (m_.m0 && h.code == K_Z) m_.m0 |= 2;
    if (m_.m0 && (h.code == KW_MEASURED || h.code == KW_ZIS)) m_.m0 |= h.code == KW_MEASURED ? 1 : 2;
    r.code = h.code;
    pressedCode_ = h.code;
    return r;
  }
  return r;
}

// ---------------------------------------------------------------- liczenie
// wymiary cyklu w kolejnosci start Z, end Z, start Ø, end Ø; X jako promien bez znaku
struct Job {
  int ro[4], n, of, step;
  bool has[4], all, pm;
  long v[4], depth, len;     // glebokosc na strone, dlugosc jednego przejscia; 0,1 um
};
static Job job(const KwUiState& s) {
  Job j;
  kwCycleFields(s, j.ro);
  j.n = j.of = 0;
  j.step = kwNextStep(s, &j.n, &j.of);
  j.pm = kwPassMode(s.mode);
  j.all = j.pm;
  for (int i = 0; i < 4; i++) {
    j.has[i] = fieldStop(s, j.ro[i], &j.v[i]);
    if (!j.has[i]) j.v[i] = 0;
    if (i >= 2) j.v[i] = labs(j.v[i]);
    if (!j.has[i] && !(s.mode == 6 && i < 2)) j.all = false;
  }
  long dx = labs(j.v[2] - j.v[3]), dz = labs(j.v[1] - j.v[0]);
  j.depth = j.all ? (s.mode == 5 ? dz : dx) : 0;
  j.len = j.all ? (s.mode == 5 || s.mode == 6 ? dx : dz) : 0;
  return j;
}
static int passCount(const KwUiState& s) { int n = s.passes * (s.mode == 7 && s.starts > 1 ? s.starts : 1); return n > 0 ? n : 1; }
static bool finishing(const KwUiState& s, const Job& j) { return (s.mode == 3 || s.mode == 4 || s.mode == 5) && s.passes > 1 && s.finishDu > 0 && j.depth > 2 * s.finishDu; }
// ile glebokosci zostaje po przejsciu, jak kwPassLeft() w adapterze
static double passLeft(const KwUiState& s, const Job& j, int pass) {
  int n = passCount(s);
  if (pass <= 0) return 1;
  if (pass >= n) return 0;
  if (s.mode == 7) return pow(1.0 - (double) pass / n, 1.25);
  if (finishing(s, j)) return 1 - pass / (double) (n - 1) * (1 - s.finishDu / (double) j.depth);
  return 1 - pass / (double) n;
}
// czas skrawania w sekundach od przejscia op, w ktorym zostalo jeszcze togo; -1 = nie wiadomo
static long cutTime(const KwUiState& s, const Job& j, int op, long togo) {
  double v = labs(s.duprDu) * (double) abs(s.rpm) / 60;
  if (v < 1 || !j.all) return -1;
  int n = passCount(s);
  double way = togo + (double) (n - op) * j.len;
  if (s.mode == 6) { way = togo; for (int i = op + 1; i <= n; i++) way += (double) j.depth * i / n; }   // rowek: kazde przejscie od poczatku
  return lround(way / v + (n - op) * 3.0);     // 3 s na powrot
}
static void fmtTime(char* b, int n, long t) {
  if (t < 0) b[0] = 0;
  else if (t < 3600) snprintf(b, n, "%ld:%02ld", t / 60, t % 60);
  else snprintf(b, n, "%ld h %02ld", t / 3600, t / 60 % 60);
}
static void about(char* b, int n, long t) {
  if (t < 0) b[0] = 0;
  else if (t < 55) snprintf(b, n, "about %ld s", (t + 9) / 10 * 10);
  else if (t < 3570) snprintf(b, n, "about %ld min", (t + 30) / 60);
  else snprintf(b, n, "about %.1f h", t / 3600.0);
}
// liczba na ekran: 3 miejsca (cale 4), prawdziwy minus
static void num(char* b, int n, long du, int measure, int dec = 3) {
  char t[32];
  kwFmtLen(t, sizeof(t), du, measure, dec);
  snprintf(b, n, "%s%s", t[0] == '-' ? "−" : "", t[0] == '-' ? t + 1 : t);
}
static void dia(char* b, int n, long radiusDu, int measure) { num(b, n, 2 * labs(radiusDu), measure); }

static bool isChamfer(const KwUiState& s) { return s.mode == 3 && s.ratioSet && labs(s.coneE5 - 200000) <= 1; }
static const char* modeTitle(const KwUiState& s) { return s.mode == 4 && !s.aux ? "BORE" : isChamfer(s) ? "CHAMFER" : kwModeName(s.mode); }
// Tekst pauzy z programu (zmiana narzedzia), a nie zwykla PAUZA
static bool begins(const char* t, const char* with) { return !strncmp(t, with, strlen(with)); }
static bool isM0(const KwUiState& s, bool was) {
  if (s.mode != 9 || !s.on || s.hold != 2 || s.alarm) return false;
  if (s.note || !s.prompt || !s.prompt[0]) return was;        // chwilowy komunikat nie zmienia ekranu
  return !begins(s.prompt, "Paused") && !begins(s.prompt, "Waiting") && !begins(s.prompt, "Spindle") && !begins(s.prompt, "Set F");
}
static bool offNow(const KwUiState& s) { return s.spinWait != 0; }
static bool insideNow(const KwUiState& s) { return s.mode == 6 ? s.duprDu < 0 : (s.mode == 3 || s.mode == 4 || s.mode == 7) && !s.aux; }

// stozek: dlugosc od start Z do srednicy d; -1 = nie wiadomo albo Ø po zlej stronie
static double taperLen(const KwUiState& s, double d) {
  Job j = job(s);
  if (s.coneE5 <= 0 || !j.has[0] || !j.has[3]) return -1;
  double g = (d - 2.0 * j.v[3]) * (s.aux ? 1 : -1);
  return g > 0 ? g * 100000 / s.coneE5 : -1;
}
// TAPER: Ø drugiego konca i dlugosc; false = jeszcze nie wiadomo. short_: stozek dochodzi do Ø preta przed end Z
static bool taperEnd(const KwUiState& s, const Job& j, double* d, double* len, bool* early) {
  *early = false;
  if (s.coneE5 <= 0 || !j.has[0] || !j.has[1] || !j.has[3]) return false;
  *len = j.v[1] - j.v[0];
  *d = 2.0 * j.v[3] + (s.aux ? 1 : -1) * *len * s.coneE5 / 100000;
  double b = 2.0 * j.v[2];
  if (s.coneEndDu >= 0) *d = s.coneEndDu;
  else if (j.has[2] && (s.aux ? *d > b : *d < b)) { *d = b; *len = taperLen(s, b); *early = true; }
  return true;
}

// ---------------------------------------------------------------- rysowanie
void KwUi::render(const KwUiState& s) {
  P = m_.light ? &LIGHT : &DARK;
  now_ = s.nowMs;
  modeSeen_ = s.mode == lastMode_ ? (modeSeen_ < 9 ? modeSeen_ + 1 : 9) : 1;
  lastMode_ = s.mode; lastAux_ = s.aux; lastChamfer_ = isChamfer(s);

  // komunikat: strony licza sie od jego pojawienia; cyfry (np. kat C) nie zaczynaja od nowa
  uint32_t mh = 2166136261u;
  for (const char* c = s.alarm ? s.alarm : s.prompt ? s.prompt : ""; *c; c++) if (*c < '0' || *c > '9') { mh ^= (uint8_t) *c; mh *= 16777619u; }
  if (mh != msgHash_) { msgHash_ = mh; m_.msgAt = now_; }
  if (s.mode == 9 && s.on && !lastOn_) m_.runAt = now_;
  if (s.mode == 9 && s.on) m_.runMs = now_ - m_.runAt;

  // pauza M0 (zmiana narzedzia): mozna ustawic zera; pamietaj, co juz zrobiono
  bool m0 = isM0(s, m_.m0 & 4);
  if (m0 && !(m_.m0 & 4)) m_.m0 = 4; else if (!m0) m_.m0 = 0;

  // wpisywanie zaczyna sie z kazdego ekranu: do pola, o ktore pyta ekran, albo pytanie, co to za liczba
  if (s.numActive && !lastNumActive_) {
    int n, of;
    if (page_ == AXIS_X || page_ == AXIS_Z) { m_.field = page_ == AXIS_X ? KW_FD_MEAS : KW_FD_ZIS; go(FIELD); }
    else if (page_ == PICK) { m_.field = KW_FD_FEED; go(FIELD); }
    else if (page_ == MAIN && kwNextStep(s, &n, &of) == KW_FD_RATIO) go(TAPER);
    else if (page_ != FIELD && page_ != TAPER && field(s) == 0) go(NUM);
  }
  uint32_t sz = 2166136261u;
  { char d[200]; snprintf(d, sizeof(d), "%d%d%d%d|%ld|%ld|%ld|%ld|%ld|%d|%ld|%ld|%ld", s.x.hasStopA, s.x.hasStopB, s.z.hasStopA, s.z.hasStopB, s.x.stopADu, s.x.stopBDu, s.z.stopADu, s.z.stopBDu, s.duprDu, s.passes, s.coneE5, s.x.posDu, s.z.posDu); sz = fnv(d); }
  // przyjeta liczba (#, START, przycisk) zamyka strone; skasowanie ostatniej cyfry zostawia ja otwarta
  if (!s.numActive && lastNumActive_ && (page_ == NUM || ((page_ == FIELD || page_ == TAPER) && (lastNumLen_ > 1 || sz != lastSizes_ || s.note)))) {
    if (m0 && page_ == FIELD && !s.note) m_.m0 |= m_.field == KW_FD_MEAS ? 1 : 2;
    go(MAIN);
  }
  if (page_ == TAPER && s.mode != 3) go(MAIN);
  if ((s.on || s.alarm) && page_ != MAIN && !(m0 && (page_ == NUM || (page_ == FIELD && m_.field >= KW_FD_MEAS)))) go(MAIN);   // praca: zawsze ekran z duzym STOP
  lastNumActive_ = s.numActive; lastNumLen_ = s.numText ? strlen(s.numText) : 0; lastSizes_ = sz; lastOn_ = s.on;

  // inny uklad glownego ekranu = rysuj wszystko; poza tym tylko pola, ktore sie zmienily
  uint32_t body = page_ == MAIN ? 1u + s.mode * 16u + s.on * 2u + (s.alarm != 0) * 512u + m0 * 1024u + (m_.dro || s.x.hasGuide || s.z.hasGuide) * 2048u + (!s.on ? s.done : 0) * 4096u + insideNow(s) * 32768u : 0;
  if (body != bodySig_) { bodySig_ = body; full_ = true; }
  if (page_ != drawnPage_) full_ = true;
  if (full_) { fill(0, 0, W, H, P->bg); actSig_ = 0; skX_ = -1; }
  hitCount_ = 0;
  switch (page_) {
    case MAIN: drawMain(s); break;
    case MODES: drawModes(s); break;
    case NUM: drawNum(s); break;
    case AXIS_X: drawAxisPage(s, true); break;
    case AXIS_Z: drawAxisPage(s, false); break;
    case SETTINGS: drawSettings(s); break;
    case PICK: drawPick(s); break;
    case FIELD: drawField(s); break;
    case TAPER: drawTaper(s); break;
    case PROGS: drawProgs(s); break;
  }
  drawnPage_ = page_;
  full_ = false;
}

// ================================================================ glowny ekran
// gora: tryb | stan | obroty | DRO | MENU. Lewa kolumna: szkic (albo DRO), pod nim posuw / przejscia / reszta. Prawa: wymiary.
// Dol: co teraz, przycisk pomocniczy i JEDEN glowny przycisk, zawsze w prawym rogu. Wypelnione tlo = mozna dotknac, sama kreska = tylko do
// czytania, niebieska ramka = o to pyta ekran.
enum { ST_SET, ST_ASK, ST_TYPED, ST_READ, ST_LIVE, ST_CHOSEN };
static const int BY = 72, RX = 416, RW = 376, CY = 296, CH = 76, AY = 380, AH = 92;

void KwUi::drawMain(const KwUiState& s) {
  drawTopBar(s);
  if (s.mode == 9) drawProgram(s);
  else {
    if (m_.dro || s.x.hasGuide || s.z.hasGuide) drawDro(s); else drawSketch(s);
    drawRows(s);
    drawCells(s);
  }
  int n = pageN_, i = pageI_;
  if (m_.m0) pageN_ = 1;                 // komunikat pauzy ma swoje strony, dolny opis swoje
  drawAction(s);
  if (m_.m0) { pageN_ = n; pageI_ = i; }
}

void KwUi::drawTopBar(const KwUiState& s) {
  if (s.alarm) {                // alarm zakrywa pasek: nic innego nie jest teraz wazne
    char d[200];
    snprintf(d, sizeof(d), "%s|%d", s.alarm, 0);
    if (dirty(1, fnv(d))) { box(M, M, W - 2 * M, 56, P->stop); message(M + 16, M + 2, W - 2 * M - 32, 52, P->on, P->stop, 1, s.alarm, KW_F_M, KW_F_S); }
    return;
  }
  char d[96];
  // tryb: w pracy tylko nazwa
  if (!s.on) hit(M, M, 168, 56, U_MODES, 2);
  uint16_t mb = pressable(2, s.on ? P->bg : P->touch);
  snprintf(d, sizeof(d), "%s|%u", modeTitle(s), mb);
  if (dirty(2, fnv(d))) {
    if (s.on) fill(M, M, 168, 56, mb); else box(M, M, 168, 56, mb);
    put(s.on ? 16 : 24, M, 116, 56, KW_F_M, P->txt, mb, 0, modeTitle(s));
    if (!s.on) for (int i = 0; i < 4; i++) fill(146 + 2 * i, 31 + 2 * i, 16 - 4 * i, 2, P->lab);
  }
  // stan: jedno slowo, czytelne z dwoch metrow
  Job j = job(s);
  bool ready = !s.on && (j.pm ? j.all && !j.step : s.mode != 9 || (s.gcodeName && s.gcodeName[0])), check = !s.on && s.setupIndex > 0;
  const char* st = s.on ? (s.hold == 2 ? "PAUSED" : s.hold == 1 ? "PAUSING" : "RUNNING") : s.done == 1 ? "DONE" : !ready ? "SET UP" : offNow(s) ? "SPINDLE OFF" : check ? "CONFIRM" : "READY";
  uint16_t c = s.on ? (s.hold ? P->warn : P->go) : ready && !offNow(s) && s.done != 1 && check ? P->warn : ready && offNow(s) && s.done != 1 ? P->warn : ready ? P->go : P->bg;
  bool rim = !s.on && ready && c == P->go, off = !s.on && ready && s.done != 1 && offNow(s);
  snprintf(d, sizeof(d), "%s|%u|%d", st, c, rim);
  if (dirty(3, fnv(d))) {
    if (rim) ring(184, M, 224, 56, c, P->bg); else if (off) ring(184, M, 224, 56, c, P->bg); else if (c == P->bg) fill(184, M, 224, 56, c); else box(184, M, 224, 56, c);
    uint16_t in = rim || off ? P->bg : c;
    put(192, 14, 208, 44, KW_F_M, c == P->bg ? P->lab : off ? P->warn : rim ? P->txt : c == P->warn ? P->onwarn : P->on, in, 1, st);
  }
  // obroty; bursztyn = cos nie tak: stoi, MANUAL albo za szybko na ten gwint
  char v[16], l[24];
  int rpm = abs(s.rpm);
  bool fast = s.maxRpm > 0 && rpm > s.maxRpm;
  snprintf(v, sizeof(v), "%d", rpm);
  if (fast) snprintf(l, sizeof(l), "max %d", s.maxRpm);
  else if (s.spinManual) snprintf(l, sizeof(l), "MANUAL");
  else if (s.override) snprintf(l, sizeof(l), "at %d%%", s.override);
  else if (s.spinWait) snprintf(l, sizeof(l), "rpm, off");
  else snprintf(l, sizeof(l), "rpm");
  text(4, 412, M, 88, 56, KW_F_L, fast ? P->warn : P->txt, P->bg, 2, v);
  text(5, 508, M, 96, 56, KW_F_S, fast || s.spinManual ? P->warn : P->lab, P->bg, 0, l);
  bool dro = m_.dro || s.x.hasGuide || s.z.hasGuide;
  if (s.mode != 9) button(6, 608, M, 88, 56, dro ? P->txt : P->touch, dro ? P->bg : P->txt, KW_F_M, "DRO", "", U_DRO);
  if (!s.on) button(7, 704, M, 88, 56, P->touch, P->txt, KW_F_M, "MENU", "", U_SETTINGS);
}

// X i Z na zadanie, w miejscu szkicu; prowadzenie z duzego ekranu pokazuje, ile zostalo
void KwUi::drawDro(const KwUiState& s) {
  for (int i = 0; i < 2; i++) {
    const KwAxisView& a = i ? s.z : s.x;
    int y = BY + i * 112, slot = 22 + i * 2;
    bool on = a.active && a.enabled, g = on && a.hasGuide;
    char v[32] = "", l[32], d[96];
    if (on) num(v, sizeof(v), g ? (i ? a.guideDu - a.posDu : 2 * (labs(a.guideDu) - labs(a.posDu))) : i ? a.posDu : 2 * labs(a.posDu), s.measure);
    snprintf(l, sizeof(l), "%s%s", i ? "Z" : "Ø", !a.active ? ", no axis" : !a.enabled ? ", motor off" : g ? ", to go" : "");
    if (!s.on) hit(8, y, 400, 104, i ? U_AXIS_Z : U_AXIS_X, slot);
    uint16_t bg = pressable(slot, s.on ? P->well : P->touch);
    snprintf(d, sizeof(d), "%d%s%u", y, l, bg);
    if (dirty(slot, fnv(d))) { box(8, y, 400, 104, bg); put(20, y + (l[1] ? 4 : 35), l[1] ? 200 : 40, 34, KW_F_M, on ? P->lab : P->warn, bg, 0, l); cache_[slot + 1] = 0; }
    snprintf(d, sizeof(d), "%s%d", v, g);
    if (dirty(slot + 1, fnv(d))) value(60, y + 6, 336, 92, KW_F_XXL, g ? P->ask : on ? P->txt : P->lab, bg, false, v);
  }
}

// wiersz wymiaru: etykieta z lewej, liczba z prawej
void KwUi::row(int slot, int i, const char* label, const char* v, int st, int code) {
  const int y = BY + i * 77, h = 69;
  bool ask = st == ST_ASK || st == ST_TYPED;
  if (code) hit(RX, y, RW, h, code, slot);
  uint16_t bg = pressable(slot, ask ? P->askbg : code ? P->touch : P->bg);
  char d[120];
  snprintf(d, sizeof(d), "%d|%d|%u|%s", i, ask, bg, label);
  int lw = kwTextW(KW_F_M, label);
  if (dirty(slot, fnv(d))) {
    if (ask) ring(RX, y, RW, h, P->ask, bg);
    else if (code) box(RX, y, RW, h, bg);
    else { fill(RX, y, RW, h, bg); fill(RX, y + h + 3, RW, 1, P->line); }
    put(RX + 16, y + 10, lw + 2, h - 20, KW_F_M, ask ? P->txt : P->lab, bg, 0, label);
    cache_[slot + 1] = 0;
  }
  snprintf(d, sizeof(d), "%d|%s", st, v);
  if (dirty(slot + 1, fnv(d))) value(RX + 28 + lw, y, RW - 44 - lw, 68, KW_F_XL, ask ? P->ask : v[0] ? P->txt : P->unset, bg, st == ST_SET || st == ST_READ, v, ask ? 4 : 0);
}

// kafelek: mala nazwa u gory, wartosc pod nia
void KwUi::cell(int slot, int x, int y, int w, int h, const char* label, const char* v, int font, int st, int code) {
  bool ask = st == ST_ASK || st == ST_TYPED, chosen = st == ST_CHOSEN;
  if (code) hit(x, y, w, h, code, slot);
  uint16_t bg = pressable(slot, ask ? P->askbg : chosen ? P->txt : code ? P->touch : P->bg);
  char d[160];
  snprintf(d, sizeof(d), "%d,%d,%d,%d|%d|%u|%s", x, y, w, h, ask, bg, label);
  if (dirty(slot, fnv(d))) {
    if (ask) ring(x, y, w, h, P->ask, bg);
    else if (code || chosen) box(x, y, w, h, bg);
    else { fill(x, y, w, h, bg); fill(x, y + h - 1, w, 1, P->line); }
    put(x + 9, y + 3, w - 14, 26, KW_F_S, ask ? P->txt : chosen ? P->bg : P->lab, bg, 0, label);
    cache_[slot + 1] = 0;
  }
  snprintf(d, sizeof(d), "%d|%d|%s", st, font, v);
  const int vh = 46;
  if (dirty(slot + 1, fnv(d))) value(x + 6, y + h - vh - (h > 80 ? 6 : 1), w - 16, vh, font, ask ? P->ask : chosen ? P->bg : v[0] ? P->txt : P->unset, bg, (st == ST_SET || st == ST_READ) && font >= KW_F_L, v, ask ? 4 : 0);
}

// pole wymiaru w wierszu i albo (TAPER) w kafelku i
void KwUi::sizeField(const KwUiState& s, int slot, int i, int f) {
  Job j = job(s);
  bool isX = f == KW_FD_XOUT || f == KW_FD_XIN || f == KW_FD_THICK;
  long du = 0;
  bool has = f <= 4 && fieldStop(s, f, &du), corner = j.step == KW_FD_START && !has && (f == j.ro[0] || f == j.ro[2]);
  bool ask = !s.alarm && !s.kbdToPi && (f == j.step || corner);
  char v[32] = "";
  if (has) num(v, sizeof(v), isX ? 2 * labs(du) : du, s.measure);
  if (f == KW_FD_THICK) {
    double d, len;
    bool early;
    if (taperEnd(s, j, &d, &len, &early)) num(v, sizeof(v), lround(d), s.measure);
  }
  int st = ask && !corner && s.numActive ? ST_TYPED : ask ? ST_ASK : ST_SET, code = s.on || s.alarm || !(isX ? s.x : s.z).active ? 0 : U_FIELD + f;
  if (st == ST_TYPED) snprintf(v, sizeof(v), "%s", s.numText);
  if (!has && !j.pm && !v[0]) snprintf(v, sizeof(v), "no limit");
  if (s.mode == 3 && !s.on) cell(slot, RX + (i & 1) * 192, BY + (i >> 1) * 103, 184, 95, kwFieldName(s, f), v, KW_F_L, st, code);
  else row(slot, i, kwFieldName(s, f), v, st, code);
}

void KwUi::drawRows(const KwUiState& s) {
  Job j = job(s);
  char v[32];
  if (s.on) {                   // w pracy: cztery zywe liczby zamiast wymiarow
    int n = passCount(s);
    bool pass = s.op >= 1 && s.op <= n;
    long togo = 0;
    if (s.mode < 3 || !j.pm) {
      dia(v, sizeof(v), s.x.posDu, s.measure); row(10, 0, "tool Ø", v, ST_LIVE, 0);
      num(v, sizeof(v), s.z.posDu, s.measure); row(12, 1, "tool Z", v, ST_LIVE, 0);
      bool fx = s.mode == 1, fwd = s.duprDu >= 0;
      int f = fx ? (fwd ? KW_FD_XIN : KW_FD_XOUT) : fwd ? KW_FD_ZL : KW_FD_ZR;
      long du;
      if (fieldStop(s, f, &du)) {
        num(v, sizeof(v), fx ? 2 * labs(du) : du, s.measure); row(14, 2, fx ? "stops at Ø" : "stops at Z", v, ST_READ, 0);
        togo = fx ? labs(du - s.x.posDu) : labs(du - s.z.posDu);
        double sp = labs(s.duprDu) * (double) abs(s.rpm) / 60;
        fmtTime(v, sizeof(v), sp < 1 ? -1 : lround(togo / sp)); row(16, 3, "time left", v, ST_LIVE, 0);
      } else row(14, 2, "limit", "none", ST_LIVE, 0);
      return;
    }
    if (s.mode == 5) {
      num(v, sizeof(v), lround(j.v[1] - (j.v[1] - j.v[0]) * passLeft(s, j, pass ? s.op : 1)), s.measure);
      row(10, 0, "this pass Z", v, ST_LIVE, 0);
      sizeField(s, 12, 1, j.ro[1]);
      dia(v, sizeof(v), s.x.posDu, s.measure); row(14, 2, "tool Ø", v, ST_LIVE, 0);
      togo = labs(j.v[3] - labs(s.x.posDu));
    } else {
      long r = lround(j.v[3] - (j.v[3] - j.v[2]) * passLeft(s, j, pass ? s.op : 1));
      if (s.mode == 3) dia(v, sizeof(v), s.x.posDu, s.measure); else dia(v, sizeof(v), r, s.measure);
      row(10, 0, s.mode == 3 ? "tool Ø" : "this pass Ø", v, ST_LIVE, 0);
      sizeField(s, 12, 1, j.ro[3]);
      togo = s.mode == 6 ? labs(r - labs(s.x.posDu)) : labs(j.v[1] - s.z.posDu);
      num(v, sizeof(v), s.mode == 6 ? 2 * togo : togo, s.measure); row(14, 2, s.mode == 6 ? "Ø to go" : "Z to go", v, ST_LIVE, 0);
    }
    if (togo > j.len) togo = j.len;
    long t = cutTime(s, j, pass ? s.op : 1, pass ? togo : j.len);
    if (t > 90) t = (t + 4) / 5 * 5;          // obroty lekko faluja: przy dluzszym czasie co 5 s
    fmtTime(v, sizeof(v), t);
    row(16, 3, "time left", v, ST_LIVE, 0);
    return;
  }
  if (!j.pm) {
    dia(v, sizeof(v), s.x.posDu, s.measure); row(10, 0, "tool Ø", v, ST_LIVE, 0);
    num(v, sizeof(v), s.z.posDu, s.measure); row(12, 1, "tool Z", v, ST_LIVE, 0);
    sizeField(s, 14, 2, s.mode == 1 ? KW_FD_XOUT : KW_FD_ZR);
    sizeField(s, 16, 3, s.mode == 1 ? KW_FD_XIN : KW_FD_ZL);
    return;
  }
  if (s.mode == 3) {            // dwie kolumny: Ø z lewej, Z z prawej; dlugosc wynika z reszty
    sizeField(s, 10, 0, j.ro[2]); sizeField(s, 12, 1, j.ro[0]);
    sizeField(s, 14, 2, j.ro[3]); sizeField(s, 16, 3, KW_FD_THICK);
    double d, len;
    bool early;
    v[0] = 0;
    if (taperEnd(s, j, &d, &len, &early)) num(v, sizeof(v), lround(len), s.measure);
    cell(18, RX, BY + 206, 184, 94, "length", v, KW_F_L, ST_READ, 0);
    sizeField(s, 20, 5, j.ro[1]);
    return;
  }
  if (canMeasure(s)) row(10, 0, "measured Ø", s.numActive ? s.numText : "", s.numActive ? ST_TYPED : ST_ASK, U_FIELD + KW_FD_MEAS);
  else sizeField(s, 10, 0, j.ro[2]);
  sizeField(s, 12, 1, j.ro[3]);
  if (s.mode == 6) {            // rowek: Z tam, gdzie stoi noz
    dia(v, sizeof(v), s.x.posDu, s.measure); row(14, 2, "tool Ø", v, ST_LIVE, 0);
    num(v, sizeof(v), s.z.posDu, s.measure); row(16, 3, "tool Z", v, ST_LIVE, 0);
    return;
  }
  sizeField(s, 14, 2, j.ro[0]);
  sizeField(s, 16, 3, j.ro[1]);
}

// "5 x 0.64 + 0.10": przejscia zgrubne i ostatnie
static void passText(const KwUiState& s, const Job& j, char* b, int n) {
  if (!j.all || s.mode == 7) { snprintf(b, n, "%d", s.passes); return; }
  char a[16], f[16];
  if (finishing(s, j)) {
    kwFmtLen(a, sizeof(a), (j.depth - s.finishDu) / (s.passes - 1), s.measure, 2);
    kwFmtLen(f, sizeof(f), s.finishDu, s.measure, 2);
    snprintf(b, n, "%d × %s + %s", s.passes - 1, a, f);
  } else {
    kwFmtLen(a, sizeof(a), j.depth / (s.passes > 0 ? s.passes : 1), s.measure, 2);
    snprintf(b, n, "%d × %s", s.passes, a);
  }
}
static long passDepth(const KwUiState& s, const Job& j) { return finishing(s, j) ? (j.depth - s.finishDu) / (s.passes - 1) : j.depth / (s.passes > 0 ? s.passes : 1); }

void KwUi::drawCells(const KwUiState& s) {
  Job j = job(s);
  char p[24], v[48], l[48];
  bool thr = s.mode == 7, lock = s.on || s.alarm;
  kwFmtPitch(p, sizeof(p), labs(s.duprDu), s.measure);
  const char* fl = s.measure == 0 ? "feed, mm/rev" : "feed, inch/rev";
  if (s.on) {
    if (thr) {                  // skoku gwintu nie zmienia sie w pracy
      cell(24, 8, CY, 196, CH, "thread", threadPicked(s) ? kwPicks[s.pick].label : "", KW_F_L, ST_LIVE, 0);
      cell(26, 212, CY, 196, CH, s.measure ? "pitch, inch" : "pitch, mm", p, KW_F_L, ST_LIVE, 0);
      return;
    }
    button(34, 8, CY, 96, CH, P->touch, P->txt, KW_F_XL, "−", "", K_MINUS);
    button(35, 312, CY, 96, CH, P->touch, P->txt, KW_F_XL, "+", "", K_PLUS);
    text(24, 112, CY + 3, 192, 26, KW_F_S, P->lab, P->bg, 1, fl);
    text(26, 112, CY + 28, 192, 46, KW_F_L, P->txt, P->bg, 1, p);
    return;
  }
  if (s.done == 1) {            // skonczone: co dalej z ta czescia
    if (thr) {
      button(34, 8, CY, 240, CH, P->touch, P->txt, KW_F_M, s.measure ? "0.002 DEEPER" : "0.05 DEEPER", "then one pass", KW_DEEPER);
      button(35, 256, CY, 152, CH, P->touch, P->txt, KW_F_M, "NEW PART", "all passes", KW_NEWPART);
    } else if (canMeasure(s)) {
      button(34, 8, CY, 240, CH, P->touch, P->txt, KW_F_M, "ONE MORE PASS", "same size", KW_SPRING);
      button(35, 256, CY, 152, CH, P->touch, P->txt, KW_F_M, "NEW PART", "all passes", KW_NEWPART);
    } else button(34, 8, CY, 400, CH, P->touch, P->txt, KW_F_M, "ONE MORE PASS", "same size", KW_SPRING);
    return;
  }
  int feed = lock ? 0 : U_PICK, side = lock ? 0 : U_FLIP, pass = lock ? 0 : U_FIELD + KW_FD_PASSES;
  bool tab = threadPicked(s);
  if (thr) {
    if (tab) snprintf(l, sizeof(l), "pitch %s", kwPicks[s.pick].diaDu && s.measure == 0 ? (p[strlen(p) - 1] == '0' ? (p[strlen(p) - 1] = 0, p) : p) : p);
    else snprintf(l, sizeof(l), "pitch");
    bool any = tab || labs(s.duprDu) >= 2500;
    snprintf(v, sizeof(v), "%s", tab ? kwPicks[s.pick].label : any ? p : "");
    cell(24, 8, CY, 124, CH, l, v, KW_F_M, j.step == KW_FD_THREAD ? ST_ASK : ST_LIVE, feed);
    snprintf(v, sizeof(v), "%d", s.passes);
    cell(26, 140, CY, 64, CH, "pass", v, KW_F_M, ST_LIVE, pass);
    cell(28, 212, CY, 80, CH, s.duprDu < 0 ? "left" : "right", s.aux ? "bolt" : "nut", KW_F_M, ST_LIVE, lock ? 0 : KW_SIDE);
    v[0] = 0;
    if (tab) { char d[24]; kwFmtLen(d, sizeof(d), kwThreadPrepDu(kwPicks[s.pick], s.aux), s.measure, 2); snprintf(v, sizeof(v), "Ø%s", d); }
    cell(30, 300, CY, 108, CH, s.aux ? "bar first" : "hole first", v, KW_F_M, ST_LIVE, tab && !lock ? KW_PREP : 0);
    return;
  }
  passText(s, j, v, sizeof(v));
  if (s.mode == 3) {
    char nm[24], a[24], pn[8];
    taperName(nm, sizeof(nm), s.coneE5);
    taperAngle(a, sizeof(a), s.coneE5);
    bool ask = j.step == KW_FD_RATIO;
    cell(24, 8, CY, 124, CH, !s.ratioSet ? "taper" : nm, s.ratioSet ? a : "", KW_F_M, ask ? ST_ASK : ST_LIVE, lock ? 0 : U_TAPER);
    cell(26, 140, CY, 88, CH, "feed", p, KW_F_M, ST_LIVE, feed);
    snprintf(pn, sizeof(pn), "%d", s.passes);
    cell(28, 236, CY, 72, CH, "passes", pn, KW_F_M, ST_LIVE, pass);
    cell(30, 316, CY, 92, CH, "side", s.aux ? "outside" : "inside", KW_F_M, ST_LIVE, side);
    return;
  }
  if (!j.pm) {
    cell(24, 8, CY, 196, CH, fl, p, KW_F_L, ST_LIVE, feed);
    cell(26, 212, CY, 196, CH, "direction", s.mode == 1 ? (s.duprDu >= 0 ? "to the centre" : "outward") : s.duprDu >= 0 ? "to the chuck" : "to tailstock", KW_F_M, ST_LIVE, lock ? 0 : K_REVERSE);
    return;
  }
  if (s.mode == 4) {            // strona jest w nazwie trybu: TURN albo BORE
    const KwPick* q = s.pick >= KW_PICK_FEEDS && s.pick < KW_PICK_COUNT ? &kwPicks[s.pick] : 0;
    cell(24, 8, CY, q ? 92 : 128, CH, "feed", p, KW_F_L, ST_LIVE, feed);
    cell(26, q ? 108 : 144, CY, q ? 172 : 264, CH, "passes", v, KW_F_L, ST_LIVE, pass);
    if (q) cell(28, 288, CY, 120, CH, s.pickLeft ? "then left" : "then cut", q->label, KW_F_M, ST_LIVE, lock ? 0 : KW_PICK + s.pick + (s.pickLeft ? 100 : 0));
    return;
  }
  cell(24, 8, CY, 92, CH, "feed", p, KW_F_L, ST_LIVE, feed);
  cell(26, 108, CY, 172, CH, "passes", v, KW_F_L, ST_LIVE, pass);
  if (s.mode == 5) cell(28, 288, CY, 120, CH, "direction", s.duprDu >= 0 ? "to centre" : "outward", KW_F_M, ST_LIVE, lock ? 0 : K_REVERSE);
  else cell(28, 288, CY, 120, CH, "side", insideNow(s) ? "inside" : "outside", KW_F_M, ST_LIVE, side);
}

// ---------------------------------------------------------------- program G-code
void KwUi::drawProgram(const KwUiState& s) {
  char v[40], d[260];
  bool any = s.gcodeName && s.gcodeName[0], m0 = m_.m0;
  if (m0) {                     // zmiana narzedzia: polecenie na cala szerokosc, dwa wiersze
    int pg = pageN_ > 1 ? (int) ((now_ - m_.msgAt) / 3000 % pageN_) : 0;
    snprintf(d, sizeof(d), "%s|%s", s.prompt, s.gcodeName ? s.gcodeName : "");
    uint32_t h = fnv(d);
    if (full_ || cache_[10] != (h ^ (uint32_t) pg * 2654435761u)) {      // zmiana strony rysuje tylko ta ramke
      if (full_ || cache_[11] != h) ring(M, BY, W - 2 * M, 146, P->warn, P->bg); else fill(M + 20, BY + 8, W - 2 * M - 40, 132, P->bg);
      cache_[11] = h;
      message(M + 20, BY + 42, W - 2 * M - 40, 96, P->txt, P->bg, 0, s.prompt, KW_F_L, KW_F_M);
      cache_[10] = h ^ (uint32_t) pageI_ * 2654435761u;
      put(M + 20, BY + 10, 640, 28, KW_F_S, P->warn, P->bg, 0, any ? s.gcodeName : "program");
      if (pageN_ > 1) { snprintf(v, sizeof(v), "%d of %d", pageI_ + 1, pageN_); put(W - M - 120, BY + 10, 100, 28, KW_F_S, P->lab, P->bg, 2, v); }
    }
  } else {
    const int h = s.on ? 224 : 300;
    int code = s.on || s.alarm ? 0 : U_PROGS;
    if (code) hit(8, BY, 400, h, code, 10);
    uint16_t bg = pressable(10, any ? (code ? P->touch : P->bg) : code && s.progCount ? P->askbg : P->bg);
    snprintf(d, sizeof(d), "%s|%u|%d", any ? s.gcodeName : "", bg, h);
    if (dirty(10, fnv(d))) {
      if (!any && code && s.progCount) ring(8, BY, 400, h, P->ask, bg); else if (code) box(8, BY, 400, h, bg); else fill(8, BY, 400, h, bg);
      put(24, BY + 10, 368, 28, KW_F_S, P->lab, bg, 0, s.on ? "program" : any ? "program, tap to change" : "program");
      message(24, BY + 42, 368, 96, any ? P->txt : P->lab, bg, 0, any ? s.gcodeName : s.progCount ? "none chosen" : "no programs here yet", KW_F_L, KW_F_M);
      cache_[12] = cache_[14] = 0;
    }
    if (s.on) {
      const char* c = s.gcodeCmd ? s.gcodeCmd : "";
      if (dirty(12, fnv(c) ^ 5u)) { fill(8, BY + 146, 400, 78, P->bg); put(24, BY + 146, 300, 26, KW_F_S, P->lab, P->bg, 0, "line"); message(24, BY + 174, 376, 46, P->txt, P->bg, 0, c, KW_F_M, KW_F_S); }
    } else {                    // jak skonczyl sie ostatni raz
      static const char* ends[5] = {"", "Finished", "Stopped before the end", "Ended by E-STOP", "Stopped by an error"};
      int e = s.end >= 0 && s.end <= 4 && any ? s.end : 0;
      char t[24] = "", b[64];
      if (e && m_.runMs) fmtTime(t, sizeof(t), (m_.runMs + 500) / 1000);
      snprintf(b, sizeof(b), "%s%s%s", ends[e], t[0] ? " after " : "", t);
      if (dirty(12, fnv(b) ^ bg)) { fill(24, BY + 170, 368, 110, bg); if (e) { put(24, BY + 170, 300, 26, KW_F_S, P->lab, bg, 0, "last run"); message(24, BY + 198, 368, 78, e == 1 ? P->txt : P->warn, bg, 0, b, KW_F_M, KW_F_S); } }
    }
  }
  int r = m0 ? 2 : 0;
  dia(v, sizeof(v), s.x.posDu, s.measure); row(16, r, "tool Ø", v, ST_LIVE, 0);
  num(v, sizeof(v), s.z.posDu, s.measure); row(18, r + 1, "tool Z", v, ST_LIVE, 0);
  if (s.on) {
    v[0] = 0;
    if (now_) fmtTime(v, sizeof(v), m_.runMs / 1000);
    if (m0) {                   // nowe narzedzie bez duzego ekranu: Ø z pomiaru i czolo
      static const char* lab[2] = {"MEASURED Ø", "Z = 0 AT THE FACE"};
      static const char* sub[2] = {"touch the Ø, type it", "the tool touches the face"};
      for (int i = 0; i < 2; i++) {
        bool ok = m_.m0 & (1 << i);
        int y = 226 + i * 77, slot = 20 + i;
        hit(8, y, 400, 69, i ? (int) K_Z : U_FIELD + KW_FD_MEAS, slot);
        uint16_t bg = pressable(slot, P->touch);
        if (!dirty(slot, bg * 2u + ok)) continue;
        box(8, y, 400, 69, bg);
        put(24, y + 4, 300, 34, KW_F_M, P->txt, bg, 0, lab[i]);
        put(24, y + 38, 300, 26, KW_F_S, P->lab, bg, 0, ok ? "done, tap to repeat" : sub[i]);
        if (ok) { box(346, y + 14, 42, 42, P->go); for (int q = 0; q < 4; q++) { out("line 355,%d,364,%d,%u", y + 33 + q, y + 42 + q, P->on); out("line 364,%d,379,%d,%u", y + 42 + q, y + 26 + q, P->on); } }
      }
      return;
    }
    { row(20, 2, "time", v, ST_LIVE, 0); snprintf(v, sizeof(v), "%d%%", s.override ? s.override : 100); row(22, 3, "speed, feed", v, ST_LIVE, 0); }
    char c[24];
    int px = 384 * (s.progPm < 0 ? 0 : s.progPm > 1000 ? 1000 : s.progPm) / 1000 / 4 * 4;
    snprintf(c, sizeof(c), "%d|%d", px, s.hold);
    if (dirty(24, fnv(c))) { fill(16, 316, px, 24, s.hold ? P->warn : P->go); fill(16 + px, 316, 384 - px, 24, P->touch); }
    snprintf(v, sizeof(v), "%d %% done", (s.progPm + 5) / 10);
    text(26, 16, 344, 384, 28, KW_F_S, P->lab, P->bg, 0, v);
  } else {
    snprintf(v, sizeof(v), "%d", s.progCount); row(20, 2, "programs here", v, ST_LIVE, 0);
    row(22, 3, "speed, feed", "100%", ST_LIVE, 0);
  }
}

// ---------------------------------------------------------------- dol: co teraz + jeden glowny przycisk
// Podpis i zdanie po lewej. n z of = kreski krokow; of < 0 = nizej jest pasek przejsc.
void KwUi::info(int w, const char* lab, const char* txt, uint16_t fg, int n, int of) {
  char d[320];
  int pg = pageN_ > 1 ? (int) ((now_ - m_.msgAt) / 3000 % pageN_) : 0;
  snprintf(d, sizeof(d), "%d|%u|%d/%d|%s|%s", w, fg, n, of, lab, txt);
  uint32_t h = fnv(d);
  if (!full_ && cache_[42] == (h ^ (uint32_t) pg * 2654435761u)) return;
  fill(8, AY, w, AH, P->bg);
  int t = AY + 2;
  if (lab[0]) { put(16, t, w - 12, 26, KW_F_S, P->lab, P->bg, 0, lab); t += 26; }
  message(16, t, w - 12, AY + (of > 0 ? 80 : of < 0 ? 64 : AH) - t, fg, P->bg, 0, txt, KW_F_M, KW_F_S);
  cache_[42] = h ^ (uint32_t) pageI_ * 2654435761u;
  if (pageN_ > 1) { snprintf(d, sizeof(d), "%d/%d", pageI_ + 1, pageN_); put(w - 34, AY + 2, 40, 26, KW_F_S, P->lab, P->bg, 2, d); }
  for (int i = 0; i < of; i++) fill(16 + i * 40, AY + 84, 34, 5, i < n ? P->ask : P->line);
}

// pasek przejsc: jeden odcinek na przejscie, biezacy rosnie; ponad 12 przejsc jeden ciagly pasek
void KwUi::progress(const KwUiState& s, int x, int y, int w, int h, uint16_t c) {
  Job j = job(s);
  int n = passCount(s), op = s.op < 1 ? 1 : s.op > n ? n : s.op;
  double f = 0;
  if (s.op >= 1 && j.len > 0) {
    if (s.mode == 5) f = labs(labs(s.x.posDu) - j.v[2]) / (double) j.len;
    else if (s.mode == 6) f = labs(labs(s.x.posDu) - j.v[2]) / ((double) j.depth * op / n);
    else f = labs(s.z.posDu - j.v[0]) / (double) j.len;
  }
  f = f > 1 ? 1 : f;
  bool one = n > 12;
  int gap = n > 8 ? 4 : 6, sw = one ? w : (w - gap * (n - 1)) / n, px = (int) (sw * (one ? (op - 1 + f) / n : f)) / 4 * 4;
  char d[48];
  snprintf(d, sizeof(d), "%d|%d|%u|%d", n, one ? 0 : op, c, x);
  if (dirty(43, fnv(d))) {
    for (int i = 0; i < (one ? 1 : n); i++) fill(x + i * (sw + gap), y, sw, h, !one && i < op - 1 ? c : P->touch);
    segPx_ = 0;
  }
  if (px > segPx_) { fill(x + (one ? 0 : (op - 1) * (sw + gap)) + segPx_, y, px - segPx_, h, c); segPx_ = px; }
}

void KwUi::drawAction(const KwUiState& s) {
  Job j = job(s);
  bool pm = j.pm, prog = s.mode == 9, typed = s.numActive;
  char small[64] = "", big[96] = "", ml[64] = "", ms[64] = "", mb[64] = "", a[32], b[32], nm[24];
  const char* prompt = s.prompt ? s.prompt : "";
  int step = s.kbdToPi || s.alarm || s.on ? 0 : j.step;
  uint16_t fg = P->txt, mc = P->act, mf = P->on;
  int code = 0, sideCode = 0, n = 0, of = 0;
  const char *sl = "", *ss = "";
  enum { WIDE, SIDE, HOLD } lay = WIDE;

  if (s.alarm) {                // alarm: zadnego START, tekst mowi, co zrobic
    const char* c = strstr(s.alarm, ": ");
    if (!c) c = strstr(s.alarm, ". ");
    snprintf(big, sizeof(big), "%s", c ? c + 2 : s.alarm);
    if (big[0] >= 'a' && big[0] <= 'z') big[0] -= 32;
    snprintf(small, sizeof(small), "what to do");
    snprintf(ml, sizeof(ml), "NOT READY"); snprintf(ms, sizeof(ms), "nothing can move now");
    mc = P->bg; mf = P->unset;
  } else if (s.on) {
    int np = passCount(s), op = s.op < 1 ? 0 : s.op > np ? np : s.op;
    if (s.hold == 2) {
      lay = HOLD;
      if (prog) {
        fmtTime(a, sizeof(a), now_ ? (long) (m_.runMs / 1000) : -1);
        snprintf(small, sizeof(small), "%d %%%s%s", (s.progPm + 5) / 10, a[0] ? ", " : "", a);
        snprintf(big, sizeof(big), "%s", m_.m0 ? "Your turn" : begins(prompt, "Paused") || !prompt[0] ? "Waits for you" : prompt);
      }
      else if (pm) { snprintf(small, sizeof(small), "%s", offNow(s) ? "press RESET" : "paused in"); snprintf(big, sizeof(big), "pass %d of %d", op ? op : 1, np); }
      else snprintf(big, sizeof(big), "%s", offNow(s) ? "Press RESET" : "Paused");
      fg = P->warn;
    } else {
      if (prog) snprintf(big, sizeof(big), "%s", s.gcodeCmd && !strcmp(prompt, s.gcodeCmd) ? "Program runs" : prompt[0] ? prompt : "Program runs");
      else if (!pm) snprintf(big, sizeof(big), "%s", s.note ? prompt : s.mode == 1 ? (s.duprDu >= 0 ? "Feeds to the centre" : "Feeds outward") : s.duprDu >= 0 ? "Feeds to the chuck" : "Feeds to the tailstock");
      else if (s.note) snprintf(big, sizeof(big), "%s", prompt);
      else if (s.hold == 1) snprintf(big, sizeof(big), "Stops after pass %d of %d", op ? op : 1, np);
      else if (op == 0) snprintf(big, sizeof(big), "Goes to the start corner");
      else snprintf(big, sizeof(big), "Pass %d of %d", op, np);
      if (s.sync) snprintf(small, sizeof(small), "waiting for the spindle mark");
      if (s.note || s.hold || s.promptKind == KW_P_WARN || (prog && s.promptKind == KW_P_ASK)) fg = P->warn;
    }
    snprintf(ml, sizeof(ml), "%s", pm || prog ? "STOP CYCLE" : "STOP FEED");
    snprintf(ms, sizeof(ms), "the spindle keeps turning");
    mc = P->stop; code = K_OFF;
  } else if (canMeasure(s)) {
    snprintf(small, sizeof(small), "%d %s cut", s.passes, s.passes == 1 ? "pass" : "passes");
    snprintf(big, sizeof(big), "%s", typed ? "Is this right?" : s.note ? prompt : "Done. Measure it");
    if (s.note && !typed) fg = P->warn;
    snprintf(ml, sizeof(ml), typed ? "MEASURED Ø = %s" : "MEASURED Ø", typed ? s.numText : "");
    snprintf(ms, sizeof(ms), "%s", typed ? "or # on the keypad" : "type what you measured");
    code = typed ? KW_MEASURED : U_FIELD + KW_FD_MEAS;
    if (typed) { lay = SIDE; sl = "DEL"; sideCode = K_BACKSPACE; }
  } else if (s.done == 1) {
    snprintf(small, sizeof(small), "%d %s cut", s.passes, s.passes == 1 ? "pass" : "passes");
    snprintf(big, sizeof(big), "%s", s.note ? prompt : s.mode == 7 ? "Try it. Do not move the part" : "Done. Measure it");
    if (s.note) fg = P->warn;
    if (s.mode == 7) { snprintf(ml, sizeof(ml), "ONE MORE PASS"); snprintf(ms, sizeof(ms), "same depth"); code = KW_SPRING; }
    else { snprintf(ml, sizeof(ml), "NEW PART"); snprintf(ms, sizeof(ms), "all passes again"); code = KW_NEWPART; }
  } else if (step) {
    bool isX = step == KW_FD_XOUT || step == KW_FD_XIN;
    n = j.n; of = j.of;
    snprintf(nm, sizeof(nm), "%s", kwFieldName(s, step));
    for (char* c = nm; *c; c++) if (*c >= 'a' && *c <= 'z') *c -= 32;
    const char *go = "", *tip = "or type it";
    if (step == KW_FD_START) { go = "Drive to the start corner"; tip = s.mode == 3 ? (s.aux ? "over the Ø, level with the face" : "in the hole, level with the face") : s.aux || s.mode == 5 ? "over the Ø, off the face" : "in the hole, off the face"; }
    else if (step == KW_FD_THREAD) { go = "Which thread?"; tip = "it sets the pitch and both Ø"; }
    else if (step == KW_FD_RATIO) { go = "Which taper?"; tip = "Morse, 1 : n or an angle"; }
    else if (step == j.ro[0]) {
      kwFmtLen(a, sizeof(a), 2 * labs(s.duprDu), s.measure, 1);      // rozbieg: Z musi nadazyc, zanim noz dotknie
      snprintf(b, sizeof(b), "%s or more", a);
      go = s.duprDu < 0 ? "Drive to the chuck end" : "Drive off the face"; tip = s.duprDu < 0 ? "a left thread starts there" : b;
    } else if (step == j.ro[1]) go = s.mode == 5 ? "How far in Z?" : "Drive to the end";
    else if (step == j.ro[2]) { go = s.mode == 7 ? (s.aux ? "Which thread Ø?" : "Which hole Ø?") : insideNow(s) ? "Drive to the hole Ø" : "Drive to the bar Ø"; if (s.mode == 6) tip = "Z = the chuck-side edge"; }
    else if (step == KW_FD_THICK) { go = s.aux ? "Which big end Ø?" : "Which small end Ø?"; tip = "or set end Z"; }
    else if (s.mode == 3) { go = s.aux ? "Which small end Ø?" : "Which big end Ø?"; tip = isChamfer(s) ? (s.aux ? "bar Ø minus 2 × chamfer" : "hole Ø plus 2 × chamfer") : s.aux ? "0 = a sharp point" : "at start Z"; }
    else if (s.mode == 7) go = s.aux ? "Which root Ø?" : "Which thread Ø?";
    else { go = s.mode == 5 ? "Which end Ø?" : s.mode == 6 ? "How deep? End Ø" : "Which end Ø?"; if (s.mode == 5) tip = "0 = the centre"; if (s.mode == 6) tip = "Z = the chuck-side edge"; }
    snprintf(small, sizeof(small), "%d of %d: %s", n, of, tip);
    if (kwTextW(KW_F_S, small) > (step == KW_FD_START ? 388 : 276)) snprintf(small, sizeof(small), "%s", tip);
    if (s.note) { small[0] = 0; snprintf(big, sizeof(big), "%s", prompt); fg = P->warn; }     // odmowa jest wazniejsza niz pytanie
    else snprintf(big, sizeof(big), "%s", typed ? "Is this right?" : go);
    if (step == KW_FD_THREAD) { snprintf(ml, sizeof(ml), "CHOOSE"); snprintf(ms, sizeof(ms), "metric, UN or G"); code = U_PICK; }
    else if (step == KW_FD_RATIO) {
      bool c45 = labs(s.coneE5 - 200000) <= 1;
      if (c45 && s.coneE5 > 0) { lay = SIDE; sl = "OTHER"; ss = "taper"; sideCode = U_TAPER; }
      snprintf(ml, sizeof(ml), c45 ? "45° CHAMFER" : "CHOOSE"); snprintf(ms, sizeof(ms), c45 ? "use it" : "or type the angle"); code = c45 ? (int) U_CHAMFER45 : (int) U_TAPER;
    } else if (step == KW_FD_START) {
      dia(a, sizeof(a), s.x.posDu, s.measure); num(b, sizeof(b), s.z.posDu, s.measure);
      snprintf(ml, sizeof(ml), "SET START HERE"); snprintf(mb, sizeof(mb), "Ø%s  Z %s", a, b);
      code = KW_FIELD_HERE + KW_FD_START;
    } else {
      lay = SIDE;
      if (typed) {
        double len = step == KW_FD_THICK ? taperLen(s, s.numDu) : -1;
        snprintf(ml, sizeof(ml), "%s = %s", nm, s.numText);
        if (len > 0) { num(a, sizeof(a), lround(len), s.measure); snprintf(ms, sizeof(ms), "%s long, or # on the keypad", a); } else snprintf(ms, sizeof(ms), "or # on the keypad");
        code = KW_FIELD_SET + step; sl = "DEL"; sideCode = K_BACKSPACE;
      } else {
        sl = "TYPE"; ss = "123"; sideCode = U_FIELD + step; code = KW_FIELD_HERE + step;
        if (step == KW_FD_THICK) { snprintf(ml, sizeof(ml), s.aux ? "UP TO THE BAR" : "DOWN TO THE HOLE"); dia(a, sizeof(a), j.v[2], s.measure); snprintf(mb, sizeof(mb), "Ø%s", a); }
        else {
          snprintf(ml, sizeof(ml), "SET %s HERE", nm);
          if (isX) dia(a, sizeof(a), s.x.posDu, s.measure); else num(a, sizeof(a), s.z.posDu, s.measure);
          snprintf(mb, sizeof(mb), "%s", a);
        }
      }
    }
  } else {
    bool any = s.gcodeName && s.gcodeName[0], none = prog && !any, miss = pm && !j.all, off = offNow(s) && (pm || s.mode <= 1 || prog), check = s.setupIndex > 0;
    snprintf(ml, sizeof(ml), "START");
    mc = P->go; code = K_ON;
    if (none) {
      snprintf(big, sizeof(big), "%s", s.note || s.promptKind == KW_P_WARN ? prompt : s.progCount ? "Choose a program" : "Nothing to run yet");
      if (s.progCount) { snprintf(ml, sizeof(ml), "CHOOSE"); snprintf(ms, sizeof(ms), "which program?"); mc = P->act; code = U_PROGS; }
      else { snprintf(ms, sizeof(ms), "send one from the big screen"); mc = P->bg; mf = P->unset; code = 0; }
      if (s.note) fg = P->warn;
    } else {
      if (miss || off) { mc = P->bg; mf = P->unset; snprintf(ms, sizeof(ms), "%s", miss ? "set all sizes first" : "press RESET first"); if (miss) code = 0; }
      else if (check) snprintf(ms, sizeof(ms), prog ? "press again to run" : "moves now");
      else if (pm || prog) snprintf(ms, sizeof(ms), "1st press: check, 2nd: run");
      else snprintf(ms, sizeof(ms), "%s", s.mode == 1 ? (s.duprDu >= 0 ? "feeds to the centre" : "feeds outward") : s.duprDu >= 0 ? "feeds to the chuck" : s.mode == 0 ? "feeds to the tailstock" : "");
      bool plain = !prompt[0] || !strcmp(prompt, "Ready");
      snprintf(big, sizeof(big), "%s", plain ? "Ready" : prompt);
      if (s.note || s.promptKind == KW_P_WARN || (check && !off)) fg = P->warn;
      if (s.kbdToPi) snprintf(small, sizeof(small), "keypad types on the big screen");
      else if (prog) snprintf(small, sizeof(small), "%s", check ? "look first: is the way clear?" : "G-code from the big screen");
      else if (pm && j.all) {
        long each = passDepth(s, j), deep = s.mode == 5 || (s.mode == 4 && !s.aux) ? 10000 : 15000;
        kwFmtLen(a, sizeof(a), each, s.measure, 2);
        if (s.done == 2) {
          if (s.takeDu > 0) { num(b, sizeof(b), s.takeDu, s.measure); snprintf(small, sizeof(small), "%s to take off the Ø", b); } else snprintf(small, sizeof(small), "same size again");
          if (plain) snprintf(big, sizeof(big), "One pass left");
        } else if (check) snprintf(small, sizeof(small), "is the way clear?");
        else {
          if (s.mode == 7) { kwFmtLen(a, sizeof(a), lround(j.depth * (1 - passLeft(s, j, 1))), s.measure, 2); snprintf(small, sizeof(small), "%d passes, first %s deep", s.passes, a); }
          else snprintf(small, sizeof(small), "%d %s of %s %s", s.passes, s.passes == 1 ? "pass" : "passes", a, s.measure ? "inch" : "mm");
          bool shortRun = s.mode == 7 && s.duprDu > 0 && j.v[0] <= 0 && j.v[0] > -2 * s.duprDu;
          bool early = false;
          double d, len;
          if (s.mode == 3) taperEnd(s, j, &d, &len, &early);
          if (plain) {
            about(big, sizeof(big), cutTime(s, j, 0, 0));
            if (!big[0]) snprintf(big, sizeof(big), "Ready");
            if (s.mode != 7 && s.mode != 6 && each > deep) { snprintf(big, sizeof(big), "Deep cut: more passes?"); fg = P->warn; }
            else if (shortRun) { kwFmtLen(a, sizeof(a), 2 * labs(s.duprDu), s.measure, 1); snprintf(big, sizeof(big), "Start Z is short: %s off the face", a); fg = P->warn; }
            else if (early) { num(a, sizeof(a), j.v[0] + lround(len), s.measure); snprintf(small, sizeof(small), "%s at Z %s", s.aux ? "reaches the bar" : "reaches the hole", a); }
          }
        }
      } else if (!pm) { if (plain) snprintf(big, sizeof(big), "%s", s.spinManual ? "SPEED drives the spindle" : "Ready to feed"); }
      if (check && !miss) { lay = SIDE; sl = "CANCEL"; sideCode = K_OFF; }
      else if ((s.x.hasStopA || s.x.hasStopB || s.z.hasStopA || s.z.hasStopB) && !prog) { lay = SIDE; sl = "CLEAR"; ss = "sizes"; sideCode = KW_FIELD_CLEAR; }
    }
  }

  if (actSig_ != (uint32_t) lay + 1) {
    if (!full_) fill(8, AY, 400, AH, P->bg);
    cache_[41] = cache_[42] = cache_[43] = cache_[44] = 0;
    actSig_ = lay + 1;
  }
  // START obok STOP pojawia sie sam (pauza): przez chwile nie reaguje, zeby palec idacy do STOP nie ruszyl noza
  if ((lay == HOLD) != startShown_) { startShown_ = lay == HOLD; startAt_ = now_; }
  if (mc == P->bg) { hit(RX, AY, RW, AH, code, 40); char d[140]; snprintf(d, sizeof(d), "g%s|%s", ml, ms); if (dirty(40, fnv(d))) { ring(RX, AY, RW, AH, P->line, P->bg); put(RX + 8, AY + 9, RW - 16, 46, KW_F_L, mf, P->bg, 1, ml); put(RX + 8, AY + 57, RW - 16, 26, KW_F_S, P->lab, P->bg, 1, ms); } }
  else mainButton(40, RX, RW, mc, mf, ml, ms, mb, code);
  if (lay == SIDE) button(41, 304, AY, 104, AH, P->touch, P->txt, KW_F_M, sl, ss, sideCode);
  if (lay == HOLD) {
    bool off = offNow(s) && (!prog || begins(prompt, "Spindle") || begins(prompt, "Set F"));
    button(44, 184, AY, 196, AH, off ? P->touch : P->go, off ? P->lab : P->on, KW_F_L, "START", off ? "first RESET" : "continue", K_ON);
    info(168, small, big, fg, 0, pm ? -1 : 0);
    if (pm) progress(s, 16, AY + 78, 156, 8, P->warn);
  } else if (s.on && pm) {
    info(400, small, big, fg, 0, -1);
    progress(s, 16, AY + 68, 384, 20, s.hold ? P->warn : P->go);
  } else info(lay == SIDE ? 288 : 400, small, big, fg, n, of);
}

// ================================================================ szkic
// Schemat, nie rysunek w skali: uchwyt z lewej, os u gory, noz pod czescia (strona operatora). Kolejnosc i kierunek wymiarow sa
// prawdziwe, proporcje obciete tak, zeby bylo widac i stopien 0,5 mm, i walek 200 mm. Swieci dokladnie jeden wymiar: ten, o ktory pyta ekran.
static const int CL = 90, RO = 210, FACE = 322, SKR = 408, SKB = 288;     // os, najwieksza Ø, czolo, prawa i dolna krawedz

struct KwUi::Sk {
  int mode;
  bool in, on, live;            // live: noz pokazuje prawdziwe miejsce w przejsciu
  int xR, xL;                   // poczatek i koniec ciecia
  int yS, yR, yL;               // Ø startowa; koncowa Ø przy xR i przy xL (stozek)
  int tx, ty;
  int op, n, ask, fin;          // fin: grubosc pasa wykonczenia, px
  double qPrev, qNow;           // ile glebokosci zostalo przed i po tym przejsciu
  char lab[24];
};

static int clampi(int v, int lo, int hi) { return v < lo ? lo : v > hi ? hi : v; }

// walek w przekroju: jasny przy osi, ciemny na krawedzi. Do rf ma dlugosc xr, glebiej tylko xl.
void KwUi::steel(int xr, int xl, int rf, int rs) {
  for (int b = 0; b < 5; b++) {
    int a = CL + b * 24, z = a + 24 > rs ? rs : a + 24, m = clampi(rf, a, z);
    fill(52, a, xr - 52, m - a, P->steel[b]);
    fill(52, m, xl - 52, z - m, P->steel[b]);
  }
}
void KwUi::arrowV(int x, int y1, int y2, uint16_t c) {
  int s = y2 > y1 ? 1 : -1;
  fill(x - 1, y1 < y2 ? y1 : y2, 3, abs(y2 - y1), c);
  for (int i = 1; i < 5; i++) fill(x - i, s > 0 ? y2 - 2 * i - 1 : y2 + 2 * i, 2 * i + 1, 2, c);
}
void KwUi::arrowH(int x1, int x2, int y, uint16_t c) {
  int s = x2 > x1 ? 1 : -1;
  fill(x1 < x2 ? x1 : x2, y - 1, abs(x2 - x1), 3, c);
  for (int i = 1; i < 5; i++) fill(s > 0 ? x2 - 2 * i - 1 : x2 + 2 * i, y - i, 2, 2 * i + 1, c);
}

// plytka ostrzem w (x, y): 1 = nozowa 55 stopni, 2 = przecinak, 3 = gwint 60 stopni. in: noz w otworze, ostrze w dol
void KwUi::cutter(int kind, int x, int y, bool in, int w) {
  auto r = [&](int dx, int dy, int ww, int h, uint16_t c) { fill(x + dx, in ? y - dy - h : y + dy, ww, h, c); };
  if (kind == 2) {
    r(0, 0, w, 8, P->tool); r(2, 8, w - 4, in ? 14 : 30, P->hold);
    if (in) r(0, 16, SKR - 4 - x, 10, P->hold); else r(-4, 38, w + 10, 26, P->hold);
    return;
  }
  if (in) r(6, 14, SKR - 4 - x - 6, 12, P->hold); else r(kind == 3 ? -13 : 3, 18, 27, 36, P->hold);
  if (kind == 3) { for (int i = 0; i < 8; i++) { int h = i + 1; r(-h, 2 * i, 2 * h + 1, 2, P->tool); } r(-9, 16, 19, in ? 4 : 6, P->tool); return; }
  for (int i = 0; i < 7; i++) r(i / 3, 2 * i, 4 + 3 * i - i / 3, 2, P->tool);
  r(2, 14, 22, in ? 4 : 8, P->tool);
}

static int yAt(int yR, int yL, int xR, int xL, int x) { return yR + (yL - yR) * (xR - x) / (xR - xL); }     // koncowy zarys w miejscu x

// wszystko oprocz noza i materialu zebranego w biezacym przejsciu
void KwUi::sketch(const Sk& k) {
  fill(8, BY, 400, 216, P->well);
  // uchwyt i szczeka
  fill(8, CL, 40, 176, P->chuck); fill(48, CL, 4, 176, P->line);
  const int cutW = k.xR - k.xL;
  const uint16_t A = P->ask;
  if (k.mode == 5) {                         // FACE: material znika od czola, w kierunku osi
    int x = k.xL + (int) ((k.xR - k.xL) * k.qPrev);
    steel(k.xL, k.xL, RO, RO);
    for (int b = 0; b < 5; b++) { int a = CL + b * 24, z = clampi(k.yR, a, a + 24); fill(k.xL, a, k.xR - k.xL, z - a, P->steel[b]); }
    fill(k.xL, k.yR, x - k.xL, k.yS - k.yR, P->cut);
    for (int i = 1, last = -9; i < k.n; i++) { int xx = k.xR - cutW * i / k.n; if (xx < x && abs(xx - last) >= 5) { fill(xx, k.yR, 1, k.yS - k.yR, P->cutLine); last = xx; } }
    if (k.fin) fill(k.xL, k.yR, k.fin, k.yS - k.yR, P->fin);
  } else if (k.mode == 6) {                  // GROOVE
    if (k.in) { steel(FACE, FACE, RO, RO); fill(66, CL, FACE - 66, k.yS - CL, P->well); }
    else steel(FACE, FACE, RO, RO);
    fill(k.xL, k.in ? k.yS : k.yR, k.xR - k.xL, abs(k.yR - k.yS), P->cut);
  } else if (k.mode == 7) {                  // THREAD: zarys zebow, glebszy z kazdym przejsciem
    steel(FACE, FACE, RO, RO);
    if (k.in) fill(66, CL, FACE - 66, k.yS - CL, P->well);
    uint16_t c = k.ask == KW_FD_THREAD ? A : P->well;
    for (int x = k.xL; x + 18 <= k.xR; x += 20) for (int i = 0; i < 4; i++) fill(x + 2 + 2 * i, k.in ? k.yS + i * 3 : k.yS - 3 - i * 3, 15 - 4 * i, 3, c);
  } else if (k.mode == 3 || k.mode == 4) {   // TURN, BORE, TAPER, CHAMFER
    bool flat = k.yR == k.yL;
    steel(FACE, flat && !k.in ? k.xL : FACE, flat && !k.in ? k.yR : RO, RO);
    if (k.in) fill(66, CL, FACE - 66, k.yS - CL, P->well);
    else if (flat && k.xR < FACE) for (int b = 0; b < 5; b++) { int a = CL + b * 24, m = clampi(k.yR, a, a + 24); fill(k.xR, m, FACE - k.xR, a + 24 - m, P->steel[b]); }
    int span = k.yS - k.yR;
    if (flat) {                              // walec: pas do zebrania, linie przejsc, zielony naddatek
      int top = k.yR + (int) (span * k.qPrev);
      fill(k.xL, k.in ? top : k.yR, cutW, abs(top - k.yR), P->cut);
      for (int i = 1, last = -9; i < k.n; i++) {
        int y = k.yS - span * i / k.n;
        if ((k.in ? y > top : y < top) && abs(y - last) >= 5) { fill(k.xL, y, cutW, 1, P->cutLine); last = y; }
      }
      if (k.fin) fill(k.xL, k.in ? k.yR - k.fin : k.yR, cutW, k.fin, P->fin);
    } else {                                 // stozek: poziome paski miedzy zarysem koncowym a tym, co juz zebrano
      int lo = k.in ? k.yS : k.yR, hi = k.in ? k.yR : k.yS, sh = (int) (span * k.qPrev), dy = k.yL - k.yR;
      for (int y = lo; y < hi; y += 4) {
        int yc = y + 2, h = y + 4 > hi ? hi - y : 4;
        int xf = clampi(k.xR - (yc - k.yR) * cutW / dy, k.xL, k.xR), xb = clampi(k.xR - (yc - sh - k.yR) * cutW / dy, xf, k.xR);
        fill(xf, y, xb - xf, h, P->cut);
        fill(xb, y, k.xR - xb, h, P->well);
      }
      for (int i = 0; i < 2; i++) out("line %d,%d,%d,%d,%u", k.xR, k.yR + i, k.xL, k.yL + i, k.ask == KW_FD_RATIO ? A : k.fin ? P->fin : P->cutLine);
    }
  } else {                                   // FEED, FEED X, reszta: pret i strzalka kierunku
    steel(FACE, FACE, RO, RO);
  }
  fill(52, RO, 30, 40, P->chuck); fill(52, RO, 30, 2, P->line); fill(52, RO + 38, 18, 18, P->chuck);
  for (int x = 20; x < 400; x += 48) fill(x, CL - 1, x + 38 > 400 ? 400 - x : 38, 1, P->lab);      // os

  // jeden podswietlony wymiar
  int bx = k.in ? 96 : 230, by = k.yR;
  if (k.ask == KW_FD_START) {
    int y = k.yS;
    fill(k.tx, CL, 1, y - CL, A); fill(k.xR < FACE ? k.xR : FACE, y, k.tx - (k.xR < FACE ? k.xR : FACE) + 8, 1, A);
    out("cirs %d,%d,6,%u", k.tx, y, A);
    if (k.in) put(96, 218, 220, 34, KW_F_M, A, P->well, 2, k.lab, 3); else put(96, 250, 226, 34, KW_F_M, A, P->well, 2, k.lab, 3);
  } else if (k.ask == KW_FD_THREAD || k.ask == KW_FD_RATIO) {
    put(k.mode == 7 ? 96 : 60, k.in ? 214 : 222, 226, 34, KW_F_M, A, P->well, k.in ? 1 : 2, k.lab, 3);
  } else if (k.ask == 100) {                 // Z: linia konca i strzalka od czola
    int x = k.xL;
    if (k.in) { fill(x - 1, CL + 4, 3, 170, A); arrowH(FACE, x, 246, A); }
    else { fill(x - 1, k.yR - 16 < CL ? CL : k.yR - 16, 3, 246 - (k.yR - 16 < CL ? CL : k.yR - 16) + 6, A); arrowH(FACE, x, 246, A); }
    fill(FACE, RO, 1, 44, P->line);
    int w = kwTextW(KW_F_M, k.lab) + 8, c = (FACE + x) / 2 - w / 2;
    put(clampi(c < x + 6 ? x - w : c, 84, FACE - w), 252, w, 34, KW_F_M, A, P->well, 1, k.lab, 3);
  } else if (k.ask == 101) {                 // start Z: kawalek przed czolem
    int x = k.xR < FACE ? k.xR : FACE + 34;
    fill(x, CL + 20, 3, 60, A); arrowH(FACE, x, CL + 50, A);
    put(330, CL + 84, 76, 34, KW_F_M, A, P->well, 0, k.lab, 3);
  } else if (k.ask) {                        // Ø: strzalka od osi
    if (k.ask == 102) by = k.yS;
    else if (k.ask == 104) { by = k.yL; bx = k.xL + 1; }
    else if (k.mode == 3) bx = k.xR - 3;
    else if (k.mode == 6) bx = k.xL - 16;
    else if (k.mode == 5) bx = k.xL + (k.xR - k.xL) / 2;
    if (by < CL + 14) by = CL + 14;
    arrowV(bx, CL, by, A);
    int w = kwTextW(KW_F_M, k.lab) + 4;
    bool right = bx + 8 + w < (k.in ? FACE : k.mode == 3 && k.ask == 104 ? FACE + 60 : FACE);
    int ty = k.in ? CL + 2 : CL + 14;
    if (by - CL < 40 && !k.in) ty = by + 8 > 250 ? 250 : by + 8;
    put(right ? bx + 8 : bx - 8 - w, ty, w, 34, KW_F_M, A, P->well, right ? 0 : 2, k.lab, 3);
  }
  if (k.mode < 3 || k.mode > 7) {
    int fx = k.mode == 1;
    if (fx) { if (k.op > 0) arrowV(352, 238, 168, P->go); else arrowV(352, 168, 238, P->go); cutter(1, FACE - 26, RO + 2, false, 0); }
    else { arrowH(k.op > 0 ? 300 : 110, k.op > 0 ? 110 : 300, 274, P->go); cutter(1, 200, RO + 2, false, 0); }
  }
}

// noz: w pracy zdejmuje warstwe za soba, wiec przerysowuje sie tylko kawalek
void KwUi::sketchMove(const Sk& k) {
  if (skX_ == k.tx && skY_ == k.ty) return;
  bool first = skX_ < 0;
  int ox = first ? k.tx : skX_, oy = first ? k.ty : skY_;
  const uint16_t c = P->well;
  if (k.live || !first) {
    if (k.mode == 5) {
      int x0 = k.xL + (int) ((k.xR - k.xL) * k.qNow), x1 = k.xL + (int) ((k.xR - k.xL) * k.qPrev);
      if (first || k.ty < oy) fill(x0, k.ty, x1 - x0, (first ? k.yS : oy) - k.ty, c);
      if (!first) fill(k.tx, k.ty < oy ? k.ty : oy, 34, abs(oy - k.ty) + 58, c);
    } else if (k.mode == 6) {
      if (first) fill(k.xL, k.in ? k.yS : k.ty, k.xR - k.xL, abs(k.ty - k.yS), c);
      else if (k.in) { fill(k.xL, k.yS - 28, SKR - 4 - k.xL, 28, c); fill(k.xL, k.yS, k.xR - k.xL, (k.ty > oy ? k.ty : oy) - k.yS, c); }
      else { int y = k.ty < oy ? k.ty : oy; fill(k.xL - 4, k.yS, k.xR - k.xL + 10, SKB - k.yS, c); fill(k.xL, y, k.xR - k.xL, k.yS - y, c); }
    } else if (k.mode == 3 || k.mode == 4) {
      int span = k.yS - k.yR, a = (int) (span * k.qNow), b = (int) (span * k.qPrev), from = k.tx, to = first ? k.xR : ox, step = k.yR == k.yL ? 400 : 4;
      auto now = [&](int x) { int y = yAt(k.yR, k.yL, k.xR, k.xL, x < k.xR ? x : k.xR) + a; return k.in ? (y < k.yS ? k.yS : y) : (y > k.yS ? k.yS : y); };
      if (to > k.xR) to = k.xR;
      for (int x = from; x < to; x += step) {              // warstwa zebrana od ostatniego razu
        int w = x + step > to ? to - x : step, y0 = now(x), y1 = y0 - a + b;
        if (k.in) { if (y1 < k.yS) y1 = k.yS; fill(x, y1, w, y0 - y1, c); } else { if (y1 > k.yS) y1 = k.yS; fill(x, y0, w, y1 - y0, c); }
      }
      if (!first) {                                         // slad po starym nozu
        if (k.in) { int y = now(ox), x = ox < k.tx ? ox : k.tx, t = now(k.tx) < y ? now(k.tx) : y; fill(x, (t > k.yS ? k.yS : t) - 30, SKR - 4 - x, 30, c); fill(ox, y - 30, 30, 30, c); }
        else { fill(ox, now(ox), 34, 58, c); if (k.tx < ox) fill(k.tx, now(k.tx), ox - k.tx, 58, c); }
      }
    } else if (k.mode == 7 && !first) {
      if (k.in) fill(ox < k.tx ? ox - 10 : k.tx - 10, k.yS - 28, SKR - 4 - (ox < k.tx ? ox : k.tx) + 10, 28, c);
      else fill(ox - 14, k.yS + 1, 32, 58, c);
    }
  }
  cutter(k.mode == 6 ? 2 : k.mode == 7 ? 3 : 1, k.tx, k.ty, k.in, k.xR - k.xL);
  skX_ = k.tx; skY_ = k.ty;
}

void KwUi::drawSketch(const KwUiState& s) {
  Job j = job(s);
  Sk k;
  memset(&k, 0, sizeof(k));
  k.mode = s.mode; k.in = insideNow(s); k.on = s.on; k.n = passCount(s); k.qPrev = 1; k.qNow = 1;
  double d0 = j.v[2], d1 = j.v[3], z0 = j.v[0], z1 = j.v[1];        // promienie i Z, 0,1 um
  bool h0 = j.has[2], h1 = j.has[3];
  double ppm = h0 && d0 > 0 ? 120.0 / d0 : 120.0 / 150000;          // px na 0,1 um: skala z Ø startowej
  int xe = j.has[1] ? FACE - clampi((int) (z1 * ppm), 48, 226) : s.mode == 3 ? 132 : 146;
  k.xR = j.has[0] && z0 > 0 ? FACE - clampi((int) (z0 * ppm), 14, FACE - xe - 34 > 14 ? FACE - xe - 34 : 14) : FACE;
  k.xL = xe;
  if (s.mode == 5) {
    k.xR = FACE; k.xL = FACE - (j.has[0] && j.has[1] ? clampi((int) (labs(j.v[1] - j.v[0]) * ppm), 34, 90) : 56);
    k.yS = RO; k.yR = k.yL = h1 ? CL + (d1 <= 0 ? 0 : clampi((int) (120 * d1 / (h0 && d0 > d1 ? d0 : d1 * 2)), 16, 106)) : j.step == j.ro[3] ? CL + 36 : CL;
  } else if (k.in) {
    k.yR = k.yL = CL + 84;
    k.yS = CL + (h0 && h1 && d1 > 0 ? clampi((int) (84 * d0 / d1), 42, 70) : 50);
    if (s.mode == 6) { k.xL = 180; k.xR = 206; }
    if (s.mode == 7) k.yS = CL + 70;
    if (s.mode == 3) {
      double d, len; bool early;
      k.yL = k.yS;
      if (h1 && d1 > 0 && taperEnd(s, j, &d, &len, &early)) k.yL = CL + clampi((int) (84 * (d / 2) / d1), k.yS - CL, 74);
    }
  } else {
    k.yS = RO;
    k.yR = k.yL = h1 ? CL + (d1 <= 0 ? 0 : clampi((int) (120 * d1 / (h0 && d0 > 0 ? d0 : d1 * 1.6)), 20, 106)) : CL + 74;
    if (s.mode == 6) { k.xL = 180; k.xR = 206; }
    if (s.mode == 7) k.yR = k.yL = RO - 12;
    if (s.mode == 3) {
      double d, len; bool early;
      k.yL = RO;
      if (h1 && taperEnd(s, j, &d, &len, &early) && h0 && d0 > 0) k.yL = CL + clampi((int) (120 * (d / 2) / d0), k.yR - CL + 14, 120);
    }
  }
  if (j.all && finishing(s, j)) k.fin = 4;
  if (!j.pm) { k.op = s.duprDu >= 0 ? 1 : -1; k.n = 0; }

  // noz: przy pytaniu w miejscu, o ktore chodzi, w pracy tam, gdzie jest
  int st = s.alarm || s.kbdToPi ? 0 : j.step, startX = k.xR < FACE ? k.xR : FACE + 14;
  k.tx = s.mode == 6 ? k.xL : s.mode == 7 ? FACE + 16 : startX;
  k.ty = k.in ? k.yS - 2 : k.yS + 2;
  if (s.mode == 5) k.ty = k.yS + 2;
  if (s.on && j.pm && j.all) {
    int n = k.n, op = s.op < 1 ? 1 : s.op > n ? n : s.op;
    k.live = s.op >= 1;
    k.op = k.live ? op : 0;
    k.qPrev = passLeft(s, j, op - 1); k.qNow = k.live ? passLeft(s, j, op) : 1;
    double f = s.mode == 5 || s.mode == 6 ? (labs(s.x.posDu) - d0) / (d1 - d0) : (s.z.posDu - z0) / (z1 - z0);
    f = f < 0 ? 0 : f > 1 ? 1 : f;
    if (s.mode == 5) {
      k.tx = k.xL + (int) ((k.xR - k.xL) * k.qNow);
      k.ty = k.yS + (int) ((k.yR - k.yS) * f) / 6 * 6;
    } else if (s.mode == 6) k.ty = k.yS + (int) ((k.yR - k.yS) * f) / 4 * 4;
    else if (k.live) {
      k.tx = startX - (int) ((startX - k.xL) * f) / 6 * 6;
      if (s.mode != 7) {
        int y = yAt(k.yR, k.yL, k.xR, k.xL, k.tx < k.xR ? k.tx : k.xR) + (int) ((k.yS - k.yR) * k.qNow);
        k.ty = k.in ? (y < k.yS ? k.yS : y) : (y > k.yS ? k.yS : y);
      }
    }
  } else if (st) {
    snprintf(k.lab, sizeof(k.lab), "%s", st == KW_FD_START ? "start corner" : st == KW_FD_THREAD ? "thread" : st == KW_FD_RATIO ? "taper" : kwFieldName(s, st));
    if (st == KW_FD_START || st == KW_FD_THREAD || st == KW_FD_RATIO) k.ask = st;
    else if (st == KW_FD_THICK) { k.ask = 104; }
    else if (st == j.ro[1]) { k.ask = 100; k.tx = s.mode == 7 ? k.xL + 2 : k.xL; if (s.mode == 5) k.ty = k.yR + 2 < RO ? RO + 2 : k.ty; }
    else if (st == j.ro[0]) k.ask = 101;
    else k.ask = st == j.ro[2] ? 102 : 103;
  }
  char d[200];
  snprintf(d, sizeof(d), "%d%d%d|%d,%d,%d,%d,%d|%d,%d,%d,%d|%d,%d|%s|%d", k.mode, k.in, k.on, k.xR, k.xL, k.yS, k.yR, k.yL, k.op, k.n, k.ask, k.fin,
           (int) (k.qPrev * 1000), (int) (k.qNow * 1000), k.lab, k.on ? 0 : k.tx * 1000 + k.ty);
  if (dirty(22, fnv(d))) { sketch(k); skX_ = -1; }
  if (j.pm) sketchMove(k);
}

// ================================================================ strony z lista
// Naglowek 72 px i cztery rzedy po 90 px: palec trafia tez w rekawicy.
static const int LY = 88, LS = 98, LH = 90;

void KwUi::header(const char* title, int w, int back) {
  text(50, 16, M, w, 72, kwTextW(KW_F_L, title) <= w ? KW_F_L : KW_F_M, P->txt, P->bg, 0, title);
  button(51, 642, M, 150, 72, P->touch, P->txt, KW_F_M, "BACK", "", back ? back : U_MAIN);
}

// maly znak trybu z prostokatow 60 x 44: pret, material do zebrania, noz
struct IcoRect { int8_t x, y, w, h, c; };      // c: 1 metal, 2 do zebrania, 3 noz, 4 tlo kafelka
static const IcoRect ICO[11][6] = {
  {{0, 0, 42, 34, 1}, {20, 22, 22, 12, 2}, {46, 24, 10, 14, 3}, {0, 0, 0, 0, 0}},                                            // TURN
  {{0, 0, 42, 40, 1}, {8, 0, 34, 14, 4}, {20, 14, 22, 10, 2}, {44, 4, 16, 6, 3}, {38, 4, 6, 12, 3}, {0, 0, 0, 0, 0}},         // BORE
  {{0, 0, 42, 34, 1}, {32, 0, 10, 34, 2}, {44, 28, 10, 14, 3}, {0, 0, 0, 0, 0}},                                             // FACE
  {{0, 0, 54, 30, 1}, {24, 16, 10, 14, 4}, {26, 18, 6, 26, 3}, {0, 0, 0, 0, 0}},                                             // GROOVE
  {{0, 0, 46, 26, 1}, {12, 26, 5, 6, 1}, {21, 26, 5, 6, 1}, {30, 26, 5, 6, 1}, {39, 26, 5, 6, 1}, {48, 34, 8, 10, 3}},       // THREAD
  {{0, 0, 18, 34, 1}, {18, 0, 9, 28, 1}, {27, 0, 9, 22, 1}, {36, 0, 9, 16, 1}, {45, 0, 9, 10, 1}, {40, 26, 10, 14, 3}},      // TAPER
  {{0, 0, 40, 34, 1}, {40, 0, 4, 30, 1}, {44, 0, 4, 26, 1}, {48, 0, 4, 22, 1}, {50, 32, 10, 12, 3}, {0, 0, 0, 0, 0}},        // CHAMFER
  {{0, 0, 54, 24, 1}, {14, 34, 34, 4, 3}, {10, 32, 6, 8, 3}, {0, 0, 0, 0, 0}},                                               // FEED
  {{0, 0, 40, 34, 1}, {49, 10, 4, 28, 3}, {47, 6, 8, 6, 3}, {0, 0, 0, 0, 0}},                                                // FEED X
  {{0, 2, 40, 5, 2}, {0, 13, 52, 5, 2}, {0, 24, 32, 5, 2}, {0, 35, 46, 5, 2}, {0, 0, 0, 0, 0}},                              // PROGRAM
  {{4, 16, 10, 10, 2}, {24, 16, 10, 10, 2}, {44, 16, 10, 10, 2}, {0, 0, 0, 0, 0}},                                           // MORE
};

void KwUi::drawModes(const KwUiState& s) {
  static const int codes[13] = {K_MODE_GEARS, K_MODE_XGEAR, K_MODE_ASYNC, K_MODE_CONE, K_MODE_TURN, K_MODE_FACE,
                                K_MODE_CUT, K_MODE_THREAD, K_MODE_ELLIPSE, K_MODE_GCODE, K_MODE_Y, K_MODE_JOYSTICK, K_MODE_SLOT};
  struct E { const char* l; const char* sub; int code; int ico; bool cur; };
  E e[11];
  int n = 0;
  if (m_.more) {                // rzadkie; ELLIPSE, ASYNC, Y tylko gdy sa wlasnie wlaczone
    e[n++] = {kwModeName(12), kwModeHint(12), codes[12], -1, s.mode == 12};
    if (s.mode == 2 || s.mode == 8 || s.mode == 10 || s.mode == 11) e[n++] = {kwModeName(s.mode), kwModeHint(s.mode), codes[s.mode], -1, true};
  } else {
    bool ch = isChamfer(s);
    e[n++] = {"TURN", "outside Ø", K_MODE_TURN, 0, s.mode == 4 && s.aux};
    e[n++] = {"BORE", "inside Ø", U_BORE, 1, s.mode == 4 && !s.aux};
    e[n++] = {"FACE", kwModeHint(5), codes[5], 2, s.mode == 5};
    e[n++] = {"GROOVE", kwModeHint(6), codes[6], 3, s.mode == 6};
    e[n++] = {"THREAD", kwModeHint(7), codes[7], 4, s.mode == 7};
    e[n++] = {"TAPER", kwModeHint(3), codes[3], 5, s.mode == 3 && !ch};
    e[n++] = {"CHAMFER", "45° edge", U_CHAMFER, 6, ch};
    e[n++] = {"FEED", kwModeHint(0), codes[0], 7, s.mode == 0};
    e[n++] = {"FEED X", kwModeHint(1), codes[1], 8, s.mode == 1};
    e[n++] = {"PROGRAM", kwModeHint(9), codes[9], 9, s.mode == 9};
    e[n++] = {"MORE", "rarely used", U_MORE, 10, s.mode == 2 || s.mode == 8 || s.mode > 9};
  }
  header(m_.more ? "Rarely used" : "What do you want to do?", 600, m_.more ? (int) U_MODES : 0);
  for (int i = 0; i < n; i++) {
    const int x = M + (i % 3) * 264, y = LY + (i / 3) * LS, slot = 52 + i;
    hit(x, y, 256, LH, e[i].code, slot);
    uint16_t bg = pressable(slot, e[i].cur ? P->txt : P->touch), fg = e[i].cur ? P->bg : P->txt;
    if (!dirty(slot, bg * 31u + m_.more)) continue;
    box(x, y, 256, LH, bg);
    int tx = x + 16;
    if (e[i].ico >= 0) {
      for (int k = 0; k < 6; k++) {
        const IcoRect& q = ICO[e[i].ico][k];
        if (!q.w) break;
        fill(x + 14 + q.x, y + 23 + q.y, q.w, q.h, q.c == 1 ? P->steel[2] : q.c == 2 ? (e[i].cur ? P->unset : P->lab) : q.c == 3 ? P->tool : bg);
      }
      tx = x + 88;
    }
    put(tx, y + 13, x + 250 - tx, 34, KW_F_M, fg, bg, 0, e[i].l);
    put(tx, y + 49, x + 250 - tx, 26, KW_F_S, e[i].cur ? P->line : P->lab, bg, 0, e[i].sub);
  }
}

void KwUi::drawPick(const KwUiState& s) {
  bool thr = s.mode == 7;
  int tab = thr ? (m_.pickTab == 2 ? 2 : 1) : 0;
  if (thr) {
    for (int i = 1; i < 3; i++) button(50 + i, M + (i - 1) * 158, M, 150, 72, tab == i ? P->txt : P->touch, tab == i ? P->bg : P->txt, KW_F_M, i == 1 ? "METRIC" : "INCH, G", "", i == 1 ? U_TAB_METRIC : U_TAB_INCH);
    button(53, M + 2 * 158, M, 150, 72, P->touch, m_.pickLeft ? P->warn : P->txt, KW_F_M, m_.pickLeft ? "LEFT" : "RIGHT", "hand", U_PICK_HAND);
    button(54, M + 3 * 158, M, 150, 72, P->touch, P->txt, KW_F_M, "TYPE", "the pitch", U_FIELD + KW_FD_FEED);
    button(55, 642, M, 150, 72, P->touch, P->txt, KW_F_M, "BACK", "", U_MAIN);
  } else header("Which feed?", 600, 0);
  int from = tab == 0 ? 0 : tab == 1 ? KW_PICK_FEEDS : KW_PICK_FEEDS + KW_PICK_METRIC, cnt = tab == 0 ? KW_PICK_FEEDS : KW_PICK_METRIC;
  for (int i = 0; i < cnt; i++) {
    const KwPick& q = kwPicks[from + i];
    bool cur = q.du == labs(s.duprDu) && (q.diaDu == 0 ? true : s.pick == from + i);
    button(56 + i, M + (i % 4) * 198, LY + (i / 4) * LS, 190, LH, cur ? P->txt : P->touch, cur ? P->bg : P->txt, KW_F_L, q.label, q.sub, KW_PICK + (q.diaDu && m_.pickLeft ? 100 : 0) + from + i);
  }
  if (tab == 0) button(68, M, LY + 3 * LS, W - 2 * M, LH, P->touch, P->txt, KW_F_M, "ANOTHER FEED", "type it", U_FIELD + KW_FD_FEED);
}

void KwUi::drawProgs(const KwUiState& s) {
  int pages = (s.progCount + 7) / 8;
  if (m_.progPage >= pages) m_.progPage = pages > 0 ? pages - 1 : 0;
  header("Which program?", pages > 1 ? 440 : 600, 0);
  if (pages > 1) {
    bool pv = m_.progPage > 0, nx = m_.progPage < pages - 1;
    button(60, 470, M, 78, 72, pv ? P->touch : P->bg, pv ? P->txt : P->line, KW_F_L, "<", "", pv ? U_PROG_PREV : 0);
    button(61, 556, M, 78, 72, nx ? P->touch : P->bg, nx ? P->txt : P->line, KW_F_L, ">", "", nx ? U_PROG_NEXT : 0);
  }
  if (s.progCount == 0) {
    text(62, 16, 200, W - 32, 40, KW_F_M, P->txt, P->bg, 1, "Nothing here yet");
    text(63, 16, 244, W - 32, 30, KW_F_S, P->lab, P->bg, 1, "Send a program from the big screen. It stays on the ELS.");
    return;
  }
  bool fresh = s.progPage == m_.progPage;      // nazwy przychodza z nastepnym odswiezeniem
  for (int i = 0; i < 8; i++) {
    const char* nm = fresh ? s.progs[i] : 0;
    int idx = m_.progPage * 8 + i;
    bool cur = nm && idx == s.progIndex && s.gcodeName && !strcmp(nm, s.gcodeName);
    if (idx < s.progCount) button(52 + i, M + (i % 2) * 396, LY + (i / 2) * LS, 388, LH, cur ? P->txt : P->touch, cur ? P->bg : P->txt, KW_F_M, nm ? nm : "...", "", nm ? KW_PROG + idx : 0);
  }
}

void KwUi::drawSettings(const KwUiState& s) {
  header("Menu", 600, 0);
  char v[48];
  const int w = 388, x2 = M + 396;
  cell(52, M, LY, w, LH, "units", s.measure == 0 ? "mm" : "inch", KW_F_M, ST_LIVE, K_MEASURE);
  cell(54, x2, LY, w, LH, "screen", m_.light ? "light" : "dark", KW_F_M, ST_LIVE, KW_THEME);
  cell(56, M, LY + LS, w, LH, "thread insert", s.sharp ? "sharp 60° tip" : "full profile", KW_F_M, ST_LIVE, KW_INSERT);
  if (s.finishDu > 0) { kwFmtLen(v, sizeof(v), s.finishDu, s.measure, 2); strcat(v, s.measure ? " inch" : " mm deep"); } else snprintf(v, sizeof(v), "same as the others");
  cell(58, x2, LY + LS, w, LH, "last pass", v, KW_F_M, ST_LIVE, KW_FINISH);
  cell(60, M, LY + 2 * LS, w, LH, "network", s.ip && s.ip[0] ? s.ip : "no network", KW_F_M, ST_LIVE, 0);
  cell(62, x2, LY + 2 * LS, w, LH, "big screen", s.piConnected ? "connected" : "not connected", KW_F_M, ST_LIVE, 0);
  cell(64, M, LY + 3 * LS, w, LH, "firmware", s.fw ? s.fw : "", KW_F_M, ST_LIVE, 0);
}

void KwUi::drawAxisPage(const KwUiState& s, bool isX) {
  const KwAxisView& a = isX ? s.x : s.z;
  char v[32] = "";
  const int w = 388, x2 = M + 396;
  header(isX ? "X, cross slide" : "Z, carriage", 600, 0);
  if (a.active && a.enabled) num(v, sizeof(v), isX ? 2 * labs(a.posDu) : a.posDu, s.measure);
  cell(52, M, LY, W - 2 * M, LH, isX ? "tool Ø" : "tool Z", v, KW_F_L, ST_LIVE, 0);
  button(54, M, LY + LS, w, LH, P->touch, P->txt, KW_F_M, isX ? "MEASURED Ø" : "Z = 0", isX ? "type what you measured" : "the tool is on the face", isX ? U_FIELD + KW_FD_MEAS : (int) K_Z);
  button(55, x2, LY + LS, w, LH, P->touch, P->txt, KW_F_M, isX ? "X = 0" : "Z IS", isX ? "the tool is on the centre line" : "type where the tool is", isX ? (int) K_X : U_FIELD + KW_FD_ZIS);
  button(56, M, LY + 2 * LS, w, LH, P->touch, a.enabled ? P->txt : P->warn, KW_F_M, a.enabled ? "MOTOR OFF" : "MOTOR ON", a.enabled ? "to move it by hand" : "now it is off", isX ? K_X_ENA : K_Z_ENA);
  button(57, x2, LY + 2 * LS, w, LH, a.hasGuide ? P->touch : P->bg, a.hasGuide ? P->txt : P->unset, KW_F_M, "CLEAR THE TARGET", a.hasGuide ? "sent from the big screen" : "not set", a.hasGuide ? KW_GUIDE_CLEAR : 0);
}

// ---- wpisywanie: klawiatura z lewej (uklad jak na panelu), wartosc i co z nia zrobic z prawej
static const int EX = 396, EW = 396;

void KwUi::entry(const KwUiState& s, const char* title, const char* label, const char* v, int st, int back) {
  header(title, 610, back ? back : s.numActive ? (int) KW_NUM_CANCEL : 0);       // BACK porzuca liczbe wpisana do polowy
  static const char* keys[12] = {"1", "2", "3", "4", "5", "6", "7", "8", "9", "DEL", "0", "."};
  static const int codes[12] = {K_0 + 1, K_0 + 2, K_0 + 3, K_0 + 4, K_0 + 5, K_0 + 6, K_0 + 7, K_0 + 8, K_0 + 9, K_BACKSPACE, K_0, KW_DOT};
  for (int i = 0; i < 12; i++) button(80 + i, M + (i % 3) * 126, LY + (i / 3) * LS, 118, LH, P->touch, P->txt, i == 9 ? KW_F_M : KW_F_L, keys[i], "", codes[i]);
  if (dirty(66, s.numActive ? 1u : 2u)) {          // prawa kolumna ma inne przyciski, gdy liczba jest wpisana
    if (!full_) fill(EX, LY, EW, H - LY, P->bg);
    for (int i = 52; i < 80; i++) if (i != 66) cache_[i] = 0;
  }
  if (label[0]) cell(52, EX, LY, EW, LH, s.numActive ? "typed" : label, s.numActive ? s.numText : v, KW_F_L, s.numActive ? ST_TYPED : st, 0);
}

void KwUi::drawTaper(const KwUiState& s) {
  char v[32] = "", nm[24], l[48];
  taperName(nm, sizeof(nm), s.coneE5);
  if (s.coneE5 > 0) taperAngle(v, sizeof(v), s.coneE5);
  snprintf(l, sizeof(l), s.coneE5 > 0 ? "now %s, half angle" : "half angle", nm);
  entry(s, "Which taper?", l, v, ST_LIVE, 0);
  if (s.numActive) {
    button(67, EX, LY + LS, EW, LH, P->act, P->on, KW_F_M, "HALF ANGLE", "degrees, or # on the keypad", KW_TAPER_HALF);
    button(68, EX, LY + 2 * LS, EW, LH, P->touch, P->txt, KW_F_M, "FULL ANGLE", "degrees, both sides together", KW_TAPER_FULL);
    button(69, EX, LY + 3 * LS, EW, LH, P->touch, P->txt, KW_F_M, "1 : N", "1 mm on the Ø per N mm", KW_TAPER_RATIO);
    return;
  }
  for (int i = 0; i < KW_TAPER_COUNT; i++) {
    bool cur = s.ratioSet && labs(lround(kwTapers[i].ratio * 100000) - s.coneE5) <= 1;
    button(67 + i, EX + (i % 4) * 100, LY + LS + (i / 4) * LS, 96, LH, cur ? P->txt : P->touch, cur ? P->bg : P->txt, KW_F_M, kwTapers[i].label, kwTapers[i].sub, KW_TAPER + i);
  }
}

void KwUi::drawField(const KwUiState& s) {
  int f = m_.field;
  const int y1 = LY + LS, y2 = LY + 2 * LS, y3 = LY + 3 * LS;
  char t[48], v[40] = "", sub[64], lab[64];
  bool on = s.numActive;
  Job j = job(s);
  snprintf(t, sizeof(t), "%s", f == KW_FD_ZIS ? "Where is the tool in Z?" : kwFieldName(s, f));
  if (t[0] >= 'a' && t[0] <= 'z') t[0] -= 32;
  if (f == KW_FD_MEAS || f == KW_FD_ZIS || f == KW_FD_PASSES || f == KW_FD_FEED) {
    if (f == KW_FD_MEAS) { dia(v, sizeof(v), s.x.posDu, s.measure); snprintf(sub, sizeof(sub), "%s", canMeasure(s) ? "" : "now the screen says"); }
    else if (f == KW_FD_ZIS) { num(v, sizeof(v), s.z.posDu, s.measure); snprintf(sub, sizeof(sub), "now the screen says"); }
    else if (f == KW_FD_PASSES) { snprintf(v, sizeof(v), "%d", s.passes); snprintf(sub, sizeof(sub), "now"); }
    else { kwFmtPitch(v, sizeof(v), labs(s.duprDu), s.measure); snprintf(sub, sizeof(sub), s.measure ? "now, inch/rev" : "now, mm/rev"); }
    if (f == KW_FD_MEAS && canMeasure(s)) { v[0] = 0; snprintf(sub, sizeof(sub), "Ø on the caliper"); }
    entry(s, t, sub, v, ST_ASK, 0);
    const char* w = f == KW_FD_MEAS ? (canMeasure(s) ? "the end Ø stays, X is corrected" : "sets X here") : f == KW_FD_ZIS ? "sets Z here" : "or # on the keypad";
    if (on) button(67, EX, y1, EW, LH, P->act, P->on, KW_F_L, "SET", w, f == KW_FD_MEAS ? (int) KW_MEASURED : f == KW_FD_ZIS ? (int) KW_ZIS : KW_FIELD_SET + f);
    else button(67, EX, y1, EW, LH, P->bg, P->unset, KW_F_M, "TYPE A NUMBER", "here or on the keypad", 0);
    if (f == KW_FD_PASSES && (s.mode == 3 || s.mode == 4 || s.mode == 5)) {
      passText(s, j, lab, sizeof(lab));
      if (!on && j.all) cell(70, EX, y2, EW, LH, "that makes, mm deep", lab, KW_F_L, ST_LIVE, 0);
      if (s.finishDu > 0) { kwFmtLen(lab, sizeof(lab), s.finishDu, s.measure, 2); strcat(lab, s.measure ? " inch" : " mm deep"); } else snprintf(lab, sizeof(lab), "same as the others");
      cell(72, EX, y3, EW, LH, "last pass, tap to change", lab, KW_F_M, ST_LIVE, KW_FINISH);
    }
    return;
  }
  bool thick = f == KW_FD_THICK, isX = f == KW_FD_XOUT || f == KW_FD_XIN || thick;
  long du = 0;
  bool has = !thick && fieldStop(s, f, &du);
  if (thick) { double d, len; bool early; has = taperEnd(s, j, &d, &len, &early); if (has) num(v, sizeof(v), lround(d), s.measure); }
  else if (has) num(v, sizeof(v), isX ? 2 * labs(du) : du, s.measure);
  entry(s, t, isX ? "now, Ø" : "now, Z from the face", v, ST_SET, 0);
  char pos[32];
  if (isX) dia(pos, sizeof(pos), s.x.posDu, s.measure); else num(pos, sizeof(pos), s.z.posDu, s.measure);
  snprintf(sub, sizeof(sub), "the tool is at %s%s", isX ? "Ø" : "Z ", pos);
  const char* here = "SET HERE";
  if (thick) {
    here = s.aux ? "UP TO THE BAR" : "DOWN TO THE HOLE";
    if (j.has[2]) { dia(pos, sizeof(pos), j.v[2], s.measure); snprintf(sub, sizeof(sub), "Ø%s", pos); } else snprintf(sub, sizeof(sub), "set the %s first", kwFieldName(s, j.ro[2]));
  }
  if (on) {
    snprintf(lab, sizeof(lab), "or # on the keypad");
    if (thick) {
      double len = taperLen(s, s.numDu);
      num(pos, sizeof(pos), lround(len), s.measure);
      if (len > 0) snprintf(lab, sizeof(lab), "the taper is %s long", pos); else snprintf(lab, sizeof(lab), s.aux ? "bigger than the small end" : "smaller than the big end");
    }
    button(67, EX, y1, EW, LH, P->act, P->on, KW_F_L, "SET", lab, KW_FIELD_SET + f);
    button(68, EX, y2, EW, LH, P->touch, P->txt, KW_F_M, here, sub, KW_FIELD_HERE + f);
  } else {
    button(67, EX, y1, EW, LH, P->act, P->on, KW_F_M, here, sub, KW_FIELD_HERE + f);
    button(68, EX, y2, EW, LH, P->bg, P->unset, KW_F_M, "OR TYPE A NUMBER", "here or on the keypad", 0);
  }
  button(69, EX, y3, EW, LH, has ? P->touch : P->bg, has ? P->txt : P->unset, KW_F_M, has ? "CLEAR" : "NOT SET", has ? "only this one" : "", has ? KW_FIELD_CLEAR + f : 0);
}

// liczba wpisana bez pola: do czego ma byc
void KwUi::drawNum(const KwUiState& s) {
  char t[48];
  snprintf(t, sizeof(t), s.numActive ? "What is %s?" : "Type a number", s.numActive && s.numText ? s.numText : "");
  entry(s, t, "", "", ST_SET, 0);
  struct C1 { const char* l; const char* sub; int code; };
  C1 bs[8];
  int ro[4], n = 0;
  kwCycleFields(s, ro);
  bool pm = kwPassMode(s.mode), xs = pm || s.mode != 0, zs = pm ? s.mode != 6 : s.mode != 1;      // FEED: same Z, FEED X i GROOVE: same Ø
  if (s.mode == 9) xs = zs = false;
  char up[4][24];
  auto add = [&](int f, int k, const char* sub) {
    snprintf(up[k], sizeof(up[k]), "%s", kwFieldName(s, f));
    for (char* c = up[k]; *c; c++) if (*c >= 'a' && *c <= 'z') *c -= 32;
    bs[n++] = {up[k], sub, KW_FIELD_SET + f};
  };
  if (xs) for (int k = 2; k < 4; k++) add(pm ? ro[k] : k == 2 ? KW_FD_XOUT : KW_FD_XIN, k, "sets the size");
  if (zs) for (int k = 0; k < 2; k++) add(pm ? ro[k] : k == 0 ? KW_FD_ZR : KW_FD_ZL, k, "from the face");
  if (s.mode != 9) bs[n++] = {s.mode == 7 ? "PITCH" : "FEED", s.measure ? "inch/rev" : "mm/rev", KW_FIELD_SET + KW_FD_FEED};
  if (pm) bs[n++] = {"PASSES", "how many", KW_FIELD_SET + KW_FD_PASSES};
  bs[n++] = {"MEASURED Ø", "sets X here", KW_MEASURED};
  bs[n++] = {"Z IS", "sets Z here", KW_ZIS};
  for (int i = 0; i < 8; i++) if (i < n)
    button(67 + i, EX + (i % 2) * 202, LY + (i / 2) * LS, 194, LH, s.numActive ? P->touch : P->bg, s.numActive ? P->txt : P->unset, KW_F_M, bs[i].l, bs[i].sub, s.numActive ? bs[i].code : 0);
}
