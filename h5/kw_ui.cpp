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
  U_PROG_PREV, U_PROG_NEXT, U_MORE, U_BORE, U_CHAMFER, U_CHAMFER45, U_SKIP, U_ZERO_Z, U_LIMITS, U_LIM_AGAIN, U_LIM_STEP /* + krok 0..5 */,
  U_MAN_AX = 1030 /* + 0 X, + 1 Z */, U_MAN_TAB = 1032 /* + 0..3 */, U_MAN_LIST = 1036, U_MAN_TYPE, U_MAN_PITCH, U_MAN_DIA, U_MAN_STOPAT, U_MAN_NEG, U_MAN_SLIDE,   // MANUAL
  U_SCALES = 1050,
  U_FIELD = 1100,   // U_FIELD + KwField
};

// ---------------------------------------------------------------- kolory i czcionki (raport visual.md)
static constexpr uint16_t C(uint32_t rgb) {
  return (uint16_t)((((rgb >> 16) & 0xF8) << 8) | (((rgb >> 8) & 0xFC) << 3) | ((rgb & 0xFF) >> 3));
}
// Jedno znaczenie na kolor: act = JEDEN przycisk do nacisniecia teraz, ask = o co pyta ekran, go = START i praca, warn = uwaga, stop = STOP i alarm.
struct Pal {
  uint16_t bg, well, touch, press, line, txt, lab, unset, act, ask, askbg, go, warn, onwarn, stop, on;
  uint16_t steel[5], cut, cutLine, chuck, hold, tool, danger;
};
static const Pal DARK = {C(0x080C10), C(0x101418), C(0x293442), C(0x4A5D73), C(0x4A5563), C(0xF7FBFF), C(0xADB6C6), C(0x8B949E),
  C(0x1065E7), C(0x52AEFF), C(0x103052), C(0x18793A), C(0xF7AE18), C(0x080C10), C(0xCE2829), C(0xFFFFFF),
  {C(0x7FB2E5), C(0x6A98C5), C(0x5680A8), C(0x41668A), C(0x2C4C6B)}, C(0xBDD5EC), C(0x5680A8), C(0x42515A), C(0x63717B), C(0xFFD35C), C(0xE5534B)};
static const Pal LIGHT = {C(0xDEE3E7), C(0xF7FBFF), C(0xFFFFFF), C(0xB5C3D6), C(0x8C96A5), C(0x080C10), C(0x42515A), C(0x63717B),
  C(0x1059CE), C(0x1059CE), C(0xCEE3FF), C(0x18713A), C(0xF7AE18), C(0x080C10), C(0xBD2429), C(0xFFFFFF),
  {C(0x7FB2E5), C(0x6A98C5), C(0x5680A8), C(0x41668A), C(0x2C4C6B)}, C(0xBDD5EC), C(0x5680A8), C(0x63717B), C(0x8C96A5), C(0xD89A00), C(0xCE2829)};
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
  {"15°", "half", 0.5358984}, {"30°", "half", 1.1547005}, {"45°", "chamfer", 2.0},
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
  if (f == KW_FD_LIM) return "chuck limit";
  if (f == KW_FD_LIM + 1) return "tailstock limit";
  if (f == KW_FD_LIM + 2) return "X limit";
  if (f == KW_FD_PARK) return "tool away, Ø";
  if (f == KW_FD_PARKZ) return "tool away, Z";
  if (f == KW_FD_BLADE) return "blade width";
  if (f == KW_FD_PARTLEN) return "part length";
  if (f == KW_FD_PECK) return "peck every";
  if (f == KW_FD_PLIM) return "pass limit, steel";
  if (f == KW_FD_PLIM + 1) return "pass limit, aluminium";
  if (f == KW_FD_SC) return "X scale, counts per mm";
  if (f == KW_FD_SC + 1) return "Z scale, counts per mm";
  if (f == KW_FD_SC + 2) return "stop when off by";
  if (f == KW_FD_SC + 3) return "servo wait, ms";
  if (f == KW_FD_FEED) return s.mode == 7 || s.mode == 13 ? "pitch" : "feed";
  if (f == KW_FD_TAPF) return "turns forward";
  if (f == KW_FD_TAPB) return "turns back";
  if (f == KW_FD_TAPR) return "speed";
  if (f == KW_FD_TAPL) return "thread length";
  static const char* gen[5] = {"", "start Z", "end Z", "start Ø", "end Ø"};   // Z od konika do uchwytu, Ø od zewnatrz do osi
  if (f < 1 || f > 4) return "";
  if (s.mode < 3 || s.mode > 7) return gen[f];
  if (s.mode == 6 && (f <= 2 || (s.cutoff && f != KW_FD_XOUT))) return gen[f];
  if (s.mode == 6 && s.cutoff) return "bar Ø";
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
  if (s.mode == 6 && s.cutoff) {      // odcinanie: pret, dlugosc czesci, przecinak, do jakiej Ø
    *of = 4;
    if (!has[2]) { *n = 1; return ro[2]; }
    if (s.bladeDu <= 0) { *n = 2; return KW_FD_BLADE; }
    if (s.partLenDu <= 0) { *n = 3; return KW_FD_PARTLEN; }
    if (!has[3]) { *n = 4; return ro[3]; }
    return 0;
  }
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
    if (!has[0] && !has[2]) { *n = 2; return KW_FD_START; }
    if (!has[0] || !has[2]) { *n = 2; return has[0] ? ro[2] : ro[0]; }      // brakuje jednego rozmiaru startu: pytaj tylko o niego
    if (!has[3]) { *n = 3; return ro[3]; }
    if (!has[1]) { *n = 4; return KW_FD_THICK; }
    return 0;
  }
  *of = 3;
  if (!has[0] && !has[2]) { *n = 1; return KW_FD_START; }
  if (!has[0] || !has[2]) { *n = 1; return has[0] ? ro[2] : ro[0]; }
  int second = s.mode == 5 ? ro[3] : ro[1], third = s.mode == 5 ? ro[1] : ro[3];   // planowanie: najpierw Ø, potem Z
  if (!fieldStop(s, second, 0)) { *n = 2; return second; }
  if (!fieldStop(s, third, 0)) { *n = 3; return third; }
  return 0;
}

static bool canMeasure(const KwUiState& s) { return !s.on && s.done == 1 && (s.mode == 4 || (s.mode == 6 && !s.cutoff)); }
// wpisana Ø to zmierzone ostatnie skrawanie, a nie miejsce noza: po cyklu, miedzy przejsciami i na miejscu odjazdu
static bool cutMeasure(const KwUiState& s) { return canMeasure(s) || (!s.on && s.mode == 4 && s.pbp && s.pbpN > 0) || (!s.on && s.awayOn && s.awayCutDu >= 0); }

// X nie ma zera od wlaczenia (albo silnik byl puszczony): najpierw dotkniecie preta. SKIP pomija, bo SET HERE dziala i bez zera.
bool KwUi::askZero(const KwUiState& s) const {
  return !s.zeroXOk && !m_.skip && !s.zeroSkip && kwPassMode(s.mode) && !s.on && !s.done && !s.alarm && !s.kbdToPi && !s.x.hasGuide && !s.z.hasGuide;
}

int KwUi::field(const KwUiState& s) const {
  if (page_ == FIELD && m_.field >= KW_FD_SC) return KW_SC + m_.field - KW_FD_SC - KW_FIELD_SET;
  if (page_ == FIELD && m_.field >= KW_FD_PLIM) return KW_PLIM + m_.field - KW_FD_PLIM - KW_FIELD_SET;
  if (page_ == FIELD && m_.field == KW_FD_TAKE) return KW_PBP_TAKE - KW_FIELD_SET;
  if (page_ == FIELD && m_.field >= KW_FD_LIM && m_.field <= KW_FD_LIM + 2) return KW_LIM_TYPE + m_.field - KW_FD_LIM - KW_FIELD_SET;
  if (page_ == FIELD && (m_.field == KW_FD_PARK || m_.field == KW_FD_PARKZ)) return KW_PARK_TYPE - KW_FIELD_SET;
  if (page_ == FIELD) return m_.field == KW_FD_MEAS ? KW_MEASURED - KW_FIELD_SET : m_.field == KW_FD_ZIS ? KW_ZIS - KW_FIELD_SET : m_.field;
  if (page_ == TAPER) return KW_TAPER_HALF - KW_FIELD_SET;   // # = pol kata
  if (s.man.on && (page_ == MAIN || page_ >= MAN_AXIS)) {      // MANUAL: # bierze liczbe do tego, co wybrano
    if (page_ == MAN_AXIS) return m_.axis ? KW_MAN_STOP_Z - KW_FIELD_SET : KW_MEASURED - KW_FIELD_SET;
    if (page_ == MAN_NUM && m_.want == 2) return KW_MEASURED - KW_FIELD_SET;
    if (page_ == MAN_NUM && m_.want == 1) return (m_.axis ? (m_.neg ? KW_MAN_STOP_ZNEG : KW_MAN_STOP_Z) : KW_MAN_STOP_X) - KW_FIELD_SET;
    return KW_MAN_FEED - KW_FIELD_SET;
  }
  if (page_ != MAIN) return 0;
  if (canMeasure(s) || askZero(s)) return KW_MEASURED - KW_FIELD_SET;      // po cyklu i na poczatku wpisana liczba to zmierzona Ø
  int n, of, f = kwNextStep(s, &n, &of);
  return (f >= 1 && f <= 4) || f == KW_FD_THICK || f >= KW_FD_BLADE ? f : 0;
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
                                   "GROOVE", "THREAD", "ELLIPSE", "PROGRAM", "Y AXIS", "JOYSTICK", "SLOT", "TAP"};
static const char* MODE_HINTS[] = {"along Z", "across, in X", "without spindle", "cone, Morse", "outside Ø", "flat end",
                                   "or part off", "M, UN or G", "ellipse, ball", "G-code", "dividing head", "joystick feed",
                                   "keyway, by hand", "or a die, by hand"};

const char* kwModeName(int mode) { return (mode >= 0 && mode <= 13) ? MODE_NAMES[mode] : "?"; }
const char* kwModeHint(int mode) { return (mode >= 0 && mode <= 13) ? MODE_HINTS[mode] : ""; }

static uint32_t fnv(const char* s, uint32_t h = 2166136261u) {
  while (*s) { h ^= (uint8_t)*s++; h *= 16777619u; }
  return h;
}

// ---- od tego miejsca makieta JS powstaje z tego pliku (kw/mockup/port.py): dzielenie calkowite to idiv(), struktury zamiast wskaznikow
static inline long idiv(long a, long b) { return a / b; }
struct Stop { bool has; long du; };
static Stop stopOf(const KwUiState& s, int f) { Stop o = {false, 0}; o.has = fieldStop(s, f, &o.du); if (!o.has) o.du = 0; return o; }
static void upper(char* c) { for (; *c; c++) if (*c >= 'a' && *c <= 'z') *c -= 32; }
static int clampi(int v, int lo, int hi) { return v < lo ? lo : v > hi ? hi : v; }
static void short1(char* c) { int n = strlen(c); if (n > 1 && c[n - 1] == '0' && c[n - 2] != '.') c[n - 1] = 0; }      // 1.50 > 1.5
// "E-STOP: release it" > "release it"; bez dwukropka i kropki caly tekst
static const char* afterFirst(const char* t) {
  const char* c = strstr(t, ": ");
  if (!c) c = strstr(t, ". ");
  return c ? c + 2 : t;
}
static void cutAt(char* t, const char* what) { char* c = strstr(t, what); if (c) *c = 0; }
static void cap(char* c) { if (*c >= 'a' && *c <= 'z') *c -= 32; }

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

// cap = maly podpis nad zdaniem; razem stoja na srodku pola. Komunikat nigdy nie jest uciety: najpierw czcionka f1, potem mniejsza f2, a gdy i to za malo, strony po 3 s w f1.
void KwUi::message(int x, int y, int w, int h, uint16_t fg, uint16_t bg, int align, const char* t, int f1, int f2, const char* cap, int capW) {
  char c[200], line[120];
  const int ch = cap[0] ? 30 : 0;
  h -= ch;
  clean(c, sizeof(c), t);
  Span sp[24];
  int f = f1, n = wrap(c, f, w, sp, 24), k = idiv(h, FH[f]), w2 = w;
  if (n > k && f2 >= 0) {
    int n2 = wrap(c, f2, w, sp, 24);
    if (n2 <= h / FH[f2]) { f = f2; n = n2; k = idiv(h, FH[f]); }
    else n = wrap(c, f, w, sp, 24);
  }
  if (k < 1) k = 1;
  if (n == 2 && k >= 2) for (int b = w - 8; b > 0 && wrap(c, f, b, sp, 24) == 2 && sp[0].p[sp[0].len] == ' '; b -= 8) w2 = b;      // dwa wiersze podobnej dlugosci, bez samotnego slowa
  if (n == 2) wrap(c, f, w2, sp, 24);
  pageN_ = n > k ? idiv(n + k - 1, k) : 1;
  pageI_ = pageN_ > 1 ? (int) (idiv(now_ - m_.msgAt, 3000) % pageN_) : 0;
  int from = pageI_ * k, cnt = n - from < k ? n - from : k, y0 = y + ch + (h > cnt * FH[f] ? idiv(h - cnt * FH[f], 2) : 0);
  if (ch) put(x, y0 - ch, capW, 26, KW_F_S, P->lab, bg, align, cap);
  for (int i = 0; i < cnt; i++) {
    int l = sp[from + i].len < (int) sizeof(line) - 1 ? sp[from + i].len : (int) sizeof(line) - 1;
    memcpy(line, sp[from + i].p, l);
    line[l] = 0;
    put(x, y0 + i * FH[f], w, FH[f], f, fg, bg, align, line);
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
    int gap = font == KW_F_M ? 4 : 1, t = y + idiv(h - FH[font] - FH[KW_F_S] - gap, 2);
    put(x + 6, t, w - 12, FH[font], font, fg, bg, 1, label);
    put(x + 6, t + FH[font] + gap, w - 12, FH[KW_F_S], KW_F_S, fg == P->txt ? P->lab : fg, bg, 1, sub);
  } else message(x + 6, y + 4, w - 12, h - 8, fg, bg, 1, label, kwTextW(font, label) > w - 12 && !strchr(label, ' ') ? fit(font, w - 12, label) : font, KW_F_S);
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
  if (!v[0]) { fill(x, y + rim, w, h - 2 * rim, bg); fill(x + w - 36, y + idiv(h, 2) - 2, 36, 4, fg); return; }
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

// zielony znak "zrobione"
void KwUi::tick(int x, int y, int d) {
  box(x, y, d, d, P->go);
  for (int q = 0; q < 4; q++) {
    out("line %d,%d,%d,%d,%u", x + idiv(d * 2, 9), y + idiv(d * 4, 9) + q, x + idiv(d * 4, 9), y + idiv(d * 2, 3) + q, P->on);
    out("line %d,%d,%d,%d,%u", x + idiv(d * 4, 9), y + idiv(d * 2, 3) + q, x + idiv(d * 7, 9), y + idiv(d * 2, 7) + q, P->on);
  }
}

// czerwone kreski: tu maszyna nie wjedzie
void KwUi::hatch(int x, int y, int w, int h) {
  for (int c = 10; c < w + h; c += 12) {           // prosta px + py = c
    int x0 = c < h ? 0 : c - h + 1, y0 = c - x0, x1 = c < w ? c : w - 1, y1 = c - x1;
    if (y0 >= h) { x0 += y0 - h + 1; y0 = h - 1; }
    out("line %d,%d,%d,%d,%u", x + x0, y + y0, x + x1, y + y1, P->danger);
  }
}

// stozek z preta (schodki, potem stozek) albo juz zgrubnie zrobiony: maly rysunek 40 x 32
void KwUi::roughPics(int x, int y, bool steps, uint16_t bg) {
  fill(x, y, 40, 32, bg);
  if (steps) for (int i = 0; i < 4; i++) fill(x, y + i * 8, 40 - i * 10, 7, i ? P->cut : P->steel[1]);
  else for (int i = 0; i < 8; i++) fill(x, y + i * 4, 40 - i * 4, 4, i < 5 ? P->steel[1] : P->cut);
  for (int i = 0; i < 2; i++) out("line %d,%d,%d,%d,%u", x + 40, y + i, x, y + 30 + i, P->tool);
}

void KwUi::go(Page p) {
  if (p != page_) {
    if (p == MAN_NUM) m_.neg = false;
    page_ = p;
    full_ = true;
  }
}

// ---------------------------------------------------------------- dotyk
// BORE to TURN od srodka, CHAMFER to TAPER 45 stopni: dwie czynnosci po jednym dotknieciu. Adapter pyta po kazdym rysowaniu.
int KwUi::takeAction() {
  if (lastOn_) { wantBore_ = wantChamfer_ = false; return 0; }
  if (modeSeen_ < 2) return 0;                 // tryb wlasnie sie zmienia: adapter wczytuje jeszcze jego wymiary
  if (wantBore_ && lastMode_ == 4) { wantBore_ = false; if (lastAux_) return KW_SIDE; }
  if (wantChamfer_ && lastMode_ == 3) { wantChamfer_ = false; if (!lastChamfer_) return KW_TAPER + KW_TAPER_COUNT - 1; }
  return 0;
}

KwTouch KwUi::touch(int x, int y, bool press) {
  KwTouch r = {0, press};
  if (!press) {
    const Hit& h = pressedHit_;
    if (pressedCode_ == U_MAN_SLIDE) {            // suwak: posuw przy puszczeniu palca, jesli sie rozni
      int n = slideAt(x);
      r = {n != slideN_ ? KW_MAN_SET + n : 0, true};
      pressedCode_ = 0;
      pressedSlot_ = -1;
      return r;
    }
    if (pressedCode_ == K_ON) {                // START dziala przy puszczeniu palca na przycisku, STOP od razu przy dotknieciu
      if (x >= h.x && y >= h.y && x < h.x + h.w && y < h.y + h.h) r = {K_ON, true};
      if (r.code == K_ON && needZero_) { m_.back = false; m_.lim = needZero_ - 1; go(LIMITS); r.code = 0; }      // a missing zero: not a refusal, the page where it is set, the row chosen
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
      case U_MAIN: go(page_ == FIELD && m_.field >= KW_FD_SC ? SCALES : page_ == FIELD && m_.field >= KW_FD_PLIM ? SETTINGS : m_.back && page_ == FIELD ? LIMITS : MAIN); m_.back = false; return r;
      case U_MODES: m_.more = false; go(MODES); return r;
      case U_MORE: m_.more = !m_.more; full_ = true; return r;
      case U_PROGS: go(PROGS); return r;
      case U_PROG_PREV: if (m_.progPage > 0) m_.progPage--; full_ = true; return r;
      case U_PROG_NEXT: m_.progPage++; full_ = true; return r;
      case U_SETTINGS: go(SETTINGS); return r;
      case U_SCALES: go(SCALES); return r;
      case U_AXIS_X: go(AXIS_X); return r;
      case U_AXIS_Z: go(AXIS_Z); return r;
      case U_PICK: if (m_.pickTab == 0) m_.pickTab = 1; go(PICK); return r;
      case U_TAB_METRIC: m_.pickTab = 1; full_ = true; return r;
      case U_TAB_INCH: m_.pickTab = 2; full_ = true; return r;
      case U_TAPER: go(TAPER); return r;
      case U_DRO: m_.dro = !m_.dro; full_ = true; return r;
      case U_PICK_HAND: m_.pickLeft = !m_.pickLeft; full_ = true; return r;
      case KW_THEME: m_.light = !m_.light; full_ = true; r.code = KW_THEME; return r;
      case U_SKIP: m_.skip = true; r.code = KW_ZERO_SKIP; return r;
      case U_ZERO_Z: m_.back = false; m_.lim = 1; go(LIMITS); return r;
      case U_LIMITS: m_.back = false; m_.lim = 0; go(LIMITS); return r;
      case U_LIM_AGAIN: m_.back = false; m_.again = true; m_.lim = 2 + limWhich_; go(LIMITS); full_ = true; return r;
      case U_LIM_STEP: case U_LIM_STEP + 1: case U_LIM_STEP + 2: case U_LIM_STEP + 3: case U_LIM_STEP + 4: case U_LIM_STEP + 5: m_.lim = h.code - U_LIM_STEP; return r;
      case U_CHAMFER45: r.code = KW_TAPER + KW_TAPER_COUNT - 1; return r;
      case U_MAN_AX: case U_MAN_AX + 1: m_.axis = h.code - U_MAN_AX; go(MAN_AXIS); return r;
      case U_MAN_TAB: case U_MAN_TAB + 1: case U_MAN_TAB + 2: case U_MAN_TAB + 3: m_.tab = h.code - U_MAN_TAB; full_ = true; return r;
      case U_MAN_LIST: go(MAN_LIST); return r;
      case U_MAN_TYPE: case U_MAN_PITCH: m_.want = 0; go(MAN_NUM); return r;
      case U_MAN_STOPAT: m_.want = 1; go(MAN_NUM); return r;
      case U_MAN_DIA: m_.want = 2; go(MAN_NUM); return r;
      case U_MAN_NEG: m_.neg = !m_.neg; full_ = true; return r;
      case U_MAN_SLIDE: pressedCode_ = U_MAN_SLIDE; slideN_ = slideAt(x); r.code = KW_MAN_SET + slideN_; return r;
      case U_BORE: wantBore_ = true; go(MAIN);
        if (lastMode_ != 4) { modeSeen_ = 0; r.code = K_MODE_TURN; } else r.code = takeAction();
        return r;
      case U_CHAMFER: wantChamfer_ = true; go(MAIN);
        if (lastMode_ != 3) { modeSeen_ = 0; r.code = K_MODE_CONE; } else r.code = takeAction();
        return r;
    }
    if (h.code >= K_MODE_GEARS && h.code <= K_MODE_SLOT) { wantBore_ = wantChamfer_ = false; go(MAIN); }
    if (h.code == KW_CUTOFF || h.code == KW_TAP) { wantBore_ = wantChamfer_ = false; go(MAIN); }
    if (h.code >= U_FIELD + KW_FD_TAPF && h.code <= U_FIELD + KW_FD_SC + 3) { m_.back = page_ == LIMITS; m_.field = h.code - U_FIELD; page_ = MAIN; go(FIELD); return r; }
    if (h.code == KW_NUM_CANCEL || h.code == KW_ZIS || h.code == KW_MEASURED) go(page_ == FIELD && m_.field >= KW_FD_SC ? SCALES : page_ == FIELD && m_.field >= KW_FD_PLIM ? SETTINGS : m_.back ? LIMITS : MAIN);
    if ((h.code >= KW_LIM_TYPE && h.code <= KW_LIM_TYPE + 2) || h.code == KW_PARK_TYPE || h.code == KW_BAR_CANCEL) go(LIMITS);
    if (h.code == KW_ZERO_SKIP) m_.skip = true;
    if (h.code == KW_PLIM || h.code == KW_PLIM + 1) go(SETTINGS);
    if (h.code >= KW_PBP_KEY && h.code <= KW_PBP_LAST) go(MAIN);
    if (h.code >= KW_SC && h.code <= KW_SC + 3) go(SCALES);
    if ((h.code >= KW_PICK && h.code < KW_PICK + 200) || (h.code >= KW_FIELD_SET && h.code < KW_SIDE) || (h.code >= KW_TAPER_HALF && h.code <= KW_TAPER_RATIO) || (h.code >= KW_BLADE && h.code <= KW_PECK) || (h.code >= KW_TAP_FWD && h.code <= KW_TAP_LEN) || (h.code >= KW_TAPER && h.code < KW_TAPER + KW_TAPER_COUNT) || (h.code >= KW_PROG && h.code < U_MAIN)) go(MAIN);
    if (page_ == MAN_AXIS && (h.code == K_Z || h.code == KW_MAN_HERE_X || h.code == KW_MAN_HERE_Z || h.code == KW_MAN_CLEAR_X || h.code == KW_MAN_CLEAR_Z)) go(MAIN);
    if (page_ == MAN_NUM && (h.code == KW_MAN_FEED || (h.code >= KW_MAN_STOP_X && h.code <= KW_MAN_STOP_Z) || h.code == KW_MAN_STOP_ZNEG)) go(MAIN);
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
  double sc;                 // 1; mniej, gdy Pi mowi, ile metalu zostalo (stillDu): depth to wtedy to, a passLeft() liczy od tego miejsca
};
static Job job(const KwUiState& s) {
  Job j;
  kwCycleFields(s, j.ro);
  j.n = j.of = 0;
  j.step = kwNextStep(s, &j.n, &j.of);
  j.pm = kwPassMode(s.mode);
  j.all = j.pm && !(s.mode == 6 && s.cutoff && (s.partLenDu <= 0 || s.bladeDu <= 0));
  for (int i = 0; i < 4; i++) {
    Stop p = stopOf(s, j.ro[i]);
    j.has[i] = p.has;
    j.v[i] = i >= 2 ? labs(p.du) : p.du;
    if (!j.has[i] && !(s.mode == 6 && i < 2)) j.all = false;
  }
  long dx = labs(j.v[2] - j.v[3]), dz = labs(j.v[1] - j.v[0]);
  j.depth = j.all ? (s.mode == 5 ? dz : dx) : 0;
  j.len = j.all ? (s.mode == 5 || s.mode == 6 ? dx : dz) : 0;
  j.sc = 1;
  if (j.all && s.mode != 6 && s.stillDu > 0 && s.stillDu < 2 * j.depth) { j.sc = s.stillDu / 2.0 / j.depth; j.depth = s.stillDu / 2; }
  return j;
}
static int passCount(const KwUiState& s) { if (s.mode == 6 && s.cutoff) return 1; int n = s.passes * (s.mode == 7 && s.starts > 1 ? s.starts : 1); return n > 0 ? n : 1; }
static bool finishing(const KwUiState& s, const Job& j) { return (s.mode == 3 || s.mode == 4 || s.mode == 5) && s.passes > 1 && s.finishDu > 0 && j.depth > 2 * s.finishDu; }
// ile glebokosci zostaje po przejsciu, jak kwPassLeft() w adapterze
static double passLeft0(const KwUiState& s, const Job& j, int pass) {
  int n = passCount(s);
  if (s.mode == 7 && s.starts > 1) { pass = idiv(pass + s.starts - 1, s.starts); n = s.passes; }      // wszystkie zwoje na te sama glebokosc
  if (pass <= 0) return 1;
  if (pass >= n) return 0;
  if (s.mode == 7) return pow(1.0 - (double) pass / n, 1.25);
  if (finishing(s, j)) return 1 - pass / (double) (n - 1) * (1 - s.finishDu / (double) j.depth);
  return 1 - pass / (double) n;
}
static double passLeft(const KwUiState& s, const Job& j, int pass) { return j.sc * passLeft0(s, j, pass); }
// TAPER ze schodkami: tyle przejsc zgrubnych wzdluz osi, potem jedno po stozku i (gdy jest naddatek) jedno na gotowo: kwRoughPasses()
static int stepCount(const KwUiState& s, const Job& j) {
  if (s.mode != 3 || !s.taperSteps || s.done == 2 || j.sc < 1) return 0;
  int n = s.passes - (finishing(s, j) ? 2 : 1);
  return n < 0 ? 0 : n;
}
// ---------------------------------------------------------------- bezpiecznik glebokosci
// Najglebsze przejscie cyklu na srednicy (Face: w mm). To samo liczy h5sim.js: ten sam wynik na obu ekranach i w maszynie.
// GROOVE i CUTOFF bez przerw to jedno wejscie ostrza na pelna glebokosc: tu o obciazeniu decyduje szerokosc ostrza i posuw,
// wiec nie sa pilnowane. Pilnowane sa dopiero, gdy wiercą co kilka dziesiatych (PECK albo kilka przejsc rowka).
void kwDia(char* b, int n, long du, int measure) {
  kwFmtLen(b, n, du, measure, 2);
  if (strchr(b, '.')) { int k = strlen(b); while (k > 0 && b[k - 1] == '0') b[--k] = 0; if (k > 0 && b[k - 1] == '.') b[k - 1] = 0; }
}
static long deepEach(const KwUiState& s, double depth, int k, bool face) {
  double e;
  if (s.mode == 7) e = k > 1 ? depth * (1 - pow(1 - 1.0 / k, 1.25)) : depth;
  else if (s.mode != 6 && k > 1 && s.finishDu > 0 && depth > 2.0 * s.finishDu) e = (depth - s.finishDu) / (k - 1);
  else e = depth / k;
  return lround(face ? e : 2 * e);
}
static int cap999(long v) { return v > 999 ? 999 : (int) v; }
static int deepPasses(const KwUiState& s, const Job& j) {
  if (s.mode == 6 && s.cutoff) return s.peckDu > 0 ? cap999((j.depth + s.peckDu - 1) / s.peckDu) : 1;
  return s.passes > 0 ? s.passes : 1;
}
// Wymiary cyklu dla pass by pass: start, koniec i glebokosc. Turn, Bore, Thread: Ø (a glebokosc to promien); Face: Z. 0,1 um
bool kwJobSizes(const KwUiState& s, long* startDu, long* finDu, long* depthDu) {
  if (s.mode != 4 && s.mode != 5 && s.mode != 7) return false;
  Job j = job(s);
  bool face = s.mode == 5;
  long depth = !j.all ? 0 : face ? labs(j.v[1] - j.v[0]) : labs(j.v[2] - j.v[3]);      // cala, takze gdy czesc juz zdjeta (stillDu)
  if (depth <= 0) return false;
  *startDu = face ? j.v[0] : 2 * j.v[2];
  *finDu = face ? j.v[1] : 2 * j.v[3];
  *depthDu = depth;
  return true;
}
bool kwPassGuard(const KwUiState& s, KwDeep* d) {
  *d = KwDeep{0, 0, 0, 0, false, false};
  if (s.mode < 3 || s.mode > 7) return false;
  Job j = job(s);
  long base = s.passLimDu[s.alu ? 1 : 0];
  if (!j.all || j.depth <= 0 || base <= 0) return false;
  bool co = s.mode == 6 && s.cutoff;
  d->face = s.mode == 5;
  d->limDu = d->face ? base / 2 : base;
  const bool one = s.pbp && s.mode != 7;
  if (one || s.done == 2) {               // jedno przejscie do wymiaru: bierze tyle, ile zostalo na Ø; pass by pass: tyle, ile wybrano
    const long take = one ? s.pbpTakeDu : s.takeDu;
    if (s.mode == 7 || take <= 0) return false;          // Face: pass by pass, takeDu is the depth in Z
    d->once = true; d->eachDu = take;
    return d->eachDu > d->limDu;
  }
  int n = deepPasses(s, j);
  if ((co && s.peckDu <= 0) || (s.mode == 6 && !co && n <= 1)) return false;
  d->eachDu = deepEach(s, (double) j.depth, n, d->face);
  if (d->eachDu <= d->limDu) return false;
  if (co) { d->peckDu = d->limDu / 2; return true; }
  d->need = 999;
  for (int k = n + 1; k <= 999; k++) if (deepEach(s, (double) j.depth, k, d->face) <= d->limDu) { d->need = k; break; }
  return true;
}
void kwDeepText(const KwUiState& s, const KwDeep& d, char* b, int n) {
  char a[24];
  kwDia(a, sizeof(a), d.eachDu, s.measure);
  int k = d.once ? 1 : deepPasses(s, job(s));
  snprintf(b, n, "%s%s%s %s is too much", d.face ? "" : "Ø ", a, d.face ? (s.measure ? " in" : " mm") : "", k == 1 ? "in one pass" : "per pass");
}
void kwDeepAsk(const KwUiState& s, const KwDeep& d, char* b, int n) {
  kwDeepText(s, d, b, n);
  int k = strlen(b);
  char a[24];
  if (d.once) return;
  if (d.peckDu > 0) { kwDia(a, sizeof(a), d.peckDu, s.measure); snprintf(b + k, n - k, ". Peck every %s %s?", a, s.measure ? "in" : "mm"); }
  else snprintf(b + k, n - k, ". %d passes?", d.need);
}

// droga Z na obrot: gwint wielokrotny idzie szybciej
static long leadDu(const KwUiState& s) { return labs(s.duprDu) * (s.mode == 7 && s.starts > 1 ? s.starts : 1); }
// czas skrawania w sekundach od przejscia op, w ktorym zostalo jeszcze togo; -1 = nie wiadomo
static long cutTime(const KwUiState& s, const Job& j, int op, long togo) {
  double v = leadDu(s) * (double) abs(s.rpm) / 60;
  if (v < 1 || !j.all) return -1;
  int n = passCount(s);
  double way = togo + (double) (n - op) * j.len;
  if (stepCount(s, j) > op) way -= (stepCount(s, j) - op) * j.len * 0.5;      // schodki sa srednio o polowe krotsze
  if (s.mode == 6) { way = togo; for (int i = op + 1; i <= n; i++) way += (double) j.depth * i / n; }   // rowek: kazde przejscie od poczatku
  return lround(way / v + (n - op) * 3.0);     // 3 s na powrot
}
static void fmtTime(char* b, int n, long t) {
  if (t < 0) b[0] = 0;
  else if (t < 3600) snprintf(b, n, "%ld:%02ld", idiv(t, 60), t % 60);
  else snprintf(b, n, "%ld h %02ld", idiv(t, 3600), idiv(t, 60) % 60);
}
static void about(char* b, int n, long t) {
  if (t < 0) b[0] = 0;
  else if (t < 55) snprintf(b, n, "about %ld s", idiv(t + 9, 10) * 10);
  else if (t < 3570) snprintf(b, n, "about %ld min", idiv(t + 30, 60));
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
static const char* modeTitle(const KwUiState& s) { return s.mode == 4 && !s.aux ? "BORE" : isChamfer(s) ? "CHAMFER" : s.mode == 6 && s.cutoff ? "CUTOFF" : s.mode == 13 ? "TAP / DIE" : kwModeName(s.mode); }
// TAP: gwintownik siedzi w materiale (praca stanela w srodku)
static bool tapIn(const KwUiState& s) { return s.mode == 13 && !s.on && s.tapAt > 10; }
static void turnText(char* b, int n, int c) { if (c % 100 == 0) snprintf(b, n, "%d", (int) idiv(c, 100)); else snprintf(b, n, c % 10 ? "%.2f" : "%.1f", c / 100.0); }
// Tekst pauzy z programu (zmiana narzedzia), a nie zwykla PAUZA
static bool begins(const char* t, const char* with) { return !strncmp(t, with, strlen(with)); }
static bool isM0(const KwUiState& s, bool was) {
  if (s.mode != 9 || !s.on || s.hold != 2 || s.alarm) return false;
  if (s.awayOn) return true;                                 // TOOL AWAY: tez mierzenie i zmiana narzedzia
  if (s.awayAsk) return was;
  if (s.note || !s.prompt || !s.prompt[0]) return was;        // chwilowy komunikat nie zmienia ekranu
  return !begins(s.prompt, "Paused") && !begins(s.prompt, "Waiting") && !begins(s.prompt, "Spindle") && !begins(s.prompt, "Set F") && !begins(s.prompt, "F/0/R") && !begins(s.prompt, "Machine");
}
static bool offNow(const KwUiState& s) { return s.mode == 9 || s.mode == 13 ? s.needReset : s.spinWait != 0; }     // program sam kreci wrzecionem, brakuje mu tylko zezwolenia
static bool askLimits(const KwUiState& s) { return !s.man.on && !s.limitsOk && (s.hasLim[0] || s.hasLim[1] || s.hasLim[2]); }
static bool insideNow(const KwUiState& s) { return s.mode == 6 ? s.duprDu < 0 : (s.mode == 3 || s.mode == 4 || s.mode == 7) && !s.aux; }

// Wymiar za granica maszyny: te same reguly co kwLimitRefused() w adapterze, zanim ktokolwiek nacisnie START. f = 0: miesci sie.
struct Over { int f; long du; int which; };
static bool past(const KwUiState& s, bool isZ, long du) { return isZ ? (s.hasLim[0] && du > s.limDu[0] + 60) || (s.hasLim[1] && du < s.limDu[1] - 60) : s.hasLim[2] && du < s.limDu[2] - 60; }
static Over overAt(const KwUiState& s, int f, bool isZ, long du) {
  Over o = {f, 0, 2};
  if (isZ) o.which = s.hasLim[0] && du > s.limDu[0] + 60 ? 0 : 1;
  o.du = labs(du - s.limDu[o.which]);
  return o;
}
static Over overLimit(const KwUiState& s) {
  Over no = {0, 0, 0};
  if (!kwPassMode(s.mode) || !s.limitsOk || s.on) return no;
  const long safe = 5000;                      // odjazd od materialu miedzy przejsciami, 0,5 mm
  bool co = s.mode == 6 && s.cutoff;
  Job j = job(s);
  if (s.mode != 6) {
    if (s.z.hasStopA && past(s, true, s.z.stopADu)) return overAt(s, KW_FD_ZL, true, s.z.stopADu);
    long b = s.z.stopBDu - (s.mode == 5 && s.aux ? safe : 0);
    if (s.z.hasStopB && past(s, true, b)) return overAt(s, KW_FD_ZR, true, b);
  }
  if (co && s.partLenDu > 0 && s.bladeDu > 0 && past(s, true, s.partLenDu + s.bladeDu)) return overAt(s, KW_FD_PARTLEN, true, s.partLenDu + s.bladeDu);
  long x = s.x.stopBDu - (j.ro[2] == KW_FD_XOUT && s.mode != 5 && (s.mode != 6 || co) ? safe : 0);
  if (s.x.hasStopB && past(s, false, x)) return overAt(s, KW_FD_XOUT, false, x);
  return no;
}

// stozek: dlugosc od start Z do srednicy d; -1 = nie wiadomo albo Ø po zlej stronie
static double taperLen(const KwUiState& s, double d) {
  Job j = job(s);
  if (s.coneE5 <= 0 || !j.has[0] || !j.has[3]) return -1;
  double g = (d - 2.0 * j.v[3]) * (s.aux ? 1 : -1);
  return g > 0 ? g * 100000 / s.coneE5 : -1;
}
// TAPER: Ø drugiego konca i dlugosc; ok = juz wiadomo, early = stozek dochodzi do Ø preta przed end Z
struct Cone { bool ok; double d, len; bool early; };
static Cone coneOf(const KwUiState& s, const Job& j) {
  Cone c = {false, 0, 0, false};
  if (s.coneE5 <= 0 || !j.has[0] || !j.has[1] || !j.has[3]) return c;
  c.ok = true;
  c.len = j.v[1] - j.v[0];
  c.d = 2.0 * j.v[3] + (s.aux ? 1 : -1) * c.len * s.coneE5 / 100000;
  double b = 2.0 * j.v[2];
  if (s.coneEndDu >= 0) c.d = s.coneEndDu;
  else if (j.has[2] && (s.aux ? c.d > b : c.d < b)) { c.d = b; c.len = taperLen(s, b); c.early = true; }
  return c;
}

// ---------------------------------------------------------------- MANUAL: co ekran wie o stanie
static int manWhy(const KwUiState& s, bool isX) { return s.alarm || s.danger ? 1 : s.spinWait != 0 ? 2 : !isX && s.man.carLock ? 3 : 0; }      // dlaczego START jest szary
static const char* manWhyText(int w) { return w == 1 ? "nothing can move now" : w == 2 ? "press RESET first" : w == 3 ? "Carriage Lock is on" : ""; }
static bool manTab(const KwUiState& s) { return s.man.pick >= KW_PICK_FEEDS && s.man.pick < KW_PICK_COUNT && kwPicks[s.man.pick].du == s.man.pitchDu; }
static long manFeed(const KwUiState& s) { return s.man.sel == 'x' ? s.man.fxDu : s.man.fzDu; }
static bool manSame(const KwUiState& s) { return s.man.sel == 't' && s.man.same && !s.man.run; }     // jest co zapomniec: przycisk NEW THREAD
// inny uklad ekranu MANUAL (dol: posuw albo gwint, prawa strona: START albo STOP) = rysuj wszystko od nowa
static uint32_t manLayout(const KwUiState& s) { return 40000000u + (s.man.sel == 't' ? 1 : 0) + (s.man.run ? 2 : 0) + (manWhy(s, true) ? 4 : 0) + (manWhy(s, false) ? 8 : 0) + (s.alarm ? 16 : 0) + (s.danger ? 64 : 0) + (manSame(s) ? 32 : 0); }
// gdzie stoi klamra suwaka (0..478 px od jego lewego brzegu): skala kwadratowa, 0,01 do granicy osi
static int manKnob(long fv, int hi) {
  double n = fv / 100.0, p = n > 1 ? sqrt((n - 1) / (hi - 1)) : 0;
  if (p > 1) p = 1;
  int k = (int) lround(p * 500) - 11;
  return k < 0 ? 0 : k > 478 ? 478 : k;
}

// TOOL AWAY / BACK TO CUT: jeden przycisk, zawsze w tym samym miejscu (na dole z lewej), gdy cykl ma wymiary albo program jedzie
static bool awayShown(const KwUiState& s) {
  if (s.man.on || s.alarm || !(kwPassMode(s.mode) || s.mode == 9)) return false;
  return s.awayOn || s.awayTrip || (s.awayCan && (s.on || (job(s).all && (s.zeroXOk || s.done))));
}
// odjazd od przejscia i podjazd do niego: nic nie skrawa
static bool tripRows(const KwUiState& s) { return s.on && kwPassMode(s.mode) && (s.awayTrip || s.op < 1); }
// pass by pass: pytanie, ile teraz
static bool pbpAsk(const KwUiState& s) { return s.pbp && !s.on && s.done != 1 && !s.alarm && job(s).all; }

// the red band (danger, level R of the matrix) says what is wrong; here: what to do about it, and the short reason for the grey button
static bool hasWord(const char* t, const char* w) { return strstr(t, w) != 0; }
static const char* dangerHint(const char* t) { return hasWord(t, "E-STOP") ? "Release it, then press RESET" : hasWord(t, "limit") ? "Change the size or the limit" : hasWord(t, "metal") ? "Drive the tool out of the metal" : hasWord(t, "hole") ? "BACK OUT takes the tool out" : ""; }
static const char* dangerWhy(const char* t) { return hasWord(t, "E-STOP") ? "E-STOP is on" : hasWord(t, "limit") ? "the way runs past a limit" : hasWord(t, "metal") ? "the start is in the metal" : hasWord(t, "hole") ? "the tap is in the hole" : "not safe now"; }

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

  // MANUAL: AUTO oddaje stare ekrany od razu; w MANUAL nie ma listy trybow, menu cykli, list posuwow ani gwintow z cyklu
  const bool man = s.man.on;
  if (!man && page_ >= MAN_AXIS) go(MAIN);
  if (man && (page_ == MODES || page_ == NUM || page_ == AXIS_X || page_ == AXIS_Z || page_ == PICK || page_ == TAPER || page_ == PROGS || (page_ == FIELD && !m_.back))) go(MAIN);
  if (man && s.numActive && !lastNumActive_ && !s.on) {       // cyfry otwieraja strone liczby tego, co wybrano
    if (page_ == MAIN || page_ == MAN_LIST) { m_.want = 0; go(MAN_NUM); }
    else if (page_ == MAN_AXIS) { m_.want = m_.axis ? 1 : 2; go(MAN_NUM); }
  }
  // wpisywanie zaczyna sie z kazdego ekranu: do pola, o ktore pyta ekran, albo pytanie, co to za liczba
  if (s.numActive && !lastNumActive_) {
    if (page_ == LIMITS) { m_.field = s.latch || m_.lim == 0 ? KW_FD_MEAS : m_.lim == 1 ? KW_FD_ZIS : m_.lim < 5 ? KW_FD_LIM + m_.lim - 2 : KW_FD_PARK; m_.back = true; go(FIELD); }
    else if (page_ == AXIS_X || page_ == AXIS_Z) { m_.field = page_ == AXIS_X ? KW_FD_MEAS : KW_FD_ZIS; go(FIELD); }
    else if (page_ == PICK) { m_.field = KW_FD_FEED; go(FIELD); }
    else if (page_ == MAIN && job(s).step == KW_FD_RATIO) go(TAPER);
    else if (!man && page_ != FIELD && page_ != TAPER && field(s) == 0) go(NUM);
  }
  uint32_t sz = 2166136261u;
  { char d[260]; snprintf(d, sizeof(d), "%ld|%d,%d,%d,%ld|%d%d%d%d|%ld|%ld|%ld|%ld|%ld|%d|%ld|%ld|%ld|%ld|%ld|%ld|%ld|%ld", s.pbpTakeDu, s.tapFwd, s.tapBack, s.tapRpm, s.tapLenDu, s.x.hasStopA, s.x.hasStopB, s.z.hasStopA, s.z.hasStopB, s.x.stopADu, s.x.stopBDu, s.z.stopADu, s.z.stopBDu, s.duprDu, s.passes, s.coneE5, s.x.posDu, s.z.posDu, s.man.fzDu, s.man.fxDu, s.man.pitchDu, s.man.sxDu, s.man.szDu); sz = fnv(d); }
  // przyjeta liczba (#, START, przycisk) zamyka strone; skasowanie ostatniej cyfry zostawia ja otwarta
  if (!s.numActive && lastNumActive_ && (page_ == NUM || ((page_ == FIELD || page_ == TAPER || page_ == MAN_NUM) && (lastNumLen_ > 1 || sz != lastSizes_ || s.note)))) {
    if (m0 && page_ == FIELD && !s.note) m_.m0 |= m_.field == KW_FD_MEAS ? 1 : 2;
    go(m_.back ? LIMITS : MAIN);
  }
  if (page_ == TAPER && s.mode != 3) go(MAIN);
  if ((s.on || s.alarm || s.man.run) && page_ != MAIN && !(m0 && (page_ == NUM || (page_ == FIELD && m_.field >= KW_FD_MEAS)))) go(MAIN);   // praca: zawsze ekran z duzym STOP
  // ustawiony krok ZEROS & LIMITS przechodzi do nastepnego brakujacego
  int lim = s.zeroXOk | s.zeroZOk << 1 | s.hasLim[0] << 2 | s.hasLim[1] << 3 | s.hasLim[2] << 4;
  if (page_ == LIMITS && m_.lim == 0 && (lim & ~lastLim_ & 1) && !(lim & 2)) m_.lim = 1;      // the bar is set: the face is next. Nothing else moves on by itself
  if (s.parkStage == 1 && lastPark_ == 0 && (page_ == LIMITS || (page_ == FIELD && m_.field == KW_FD_PARK))) { m_.field = KW_FD_PARKZ; m_.back = true; go(FIELD); }
  lastPark_ = s.parkStage;
  needZero_ = !s.man.on && !s.on && !m_.skip && !s.zeroSkip && (kwPassMode(s.mode) || s.mode == 9) ? (!s.zeroXOk ? 1 : (s.mode == 9 || s.mode != 6 || s.cutoff) && !s.zeroZOk ? 2 : 0) : 0;      // START would be refused: the page that sets it is next
  if (s.limitsOk) m_.again = false;
  if (s.zeroXOk) m_.skip = false;
  Over ov = overLimit(s);
  limWhich_ = ov.f ? ov.which : 0;
  lastLim_ = lim;
  lastNumActive_ = s.numActive; lastNumLen_ = s.numText ? strlen(s.numText) : 0; lastSizes_ = sz; lastOn_ = s.on;

  // inny uklad glownego ekranu = rysuj wszystko; poza tym tylko pola, ktore sie zmienily
  uint32_t body = page_ == MAIN && man ? manLayout(s) : page_ == MAIN ? 1u + s.mode * 16u + s.on * 2u + (s.alarm != 0) * 512u + (s.danger != 0) * 8388608u + m0 * 1024u + askZero(s) * 131072u + (m_.dro || s.x.hasGuide || s.z.hasGuide) * 2048u + (!s.on ? s.done : 0) * 4096u + (s.mode == 6 && s.cutoff) * 65536u + insideNow(s) * 32768u + awayShown(s) * 262144u + pbpAsk(s) * 524288u + (s.pbpN > 0) * 1048576u + s.awayOn * 2097152u + tripRows(s) * 4194304u : 0;
  if (body != bodySig_) { bodySig_ = body; full_ = true; }
  if (page_ != drawnPage_) full_ = true;
  if (full_) { fill(0, 0, W, H, P->bg); actSig_ = 0; }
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
    case LIMITS: drawLimits(s); break;
    case SCALES: drawScales(s); break;
    case MAN_AXIS: drawManAxis(s); break;
    case MAN_LIST: drawManList(s); break;
    case MAN_NUM: drawManNum(s); break;
  }
  drawnPage_ = page_;
  full_ = false;
}

// ================================================================ glowny ekran
// gora: tryb | stan | obroty | DRO | MENU. Lewa kolumna: maly piktogram, posuw / przejscia / reszta, a pod nimi duzy opis "co teraz"
// (IY..472). Z DRO albo programem opis jest niski, obok przycisku (AY..472). Prawa: wymiary.
// Dol: przycisk pomocniczy i JEDEN glowny przycisk, zawsze w prawym rogu. Wypelnione tlo = mozna dotknac, sama kreska = tylko do
// czytania, niebieska ramka = o to pyta ekran.
enum { ST_SET, ST_ASK, ST_TYPED, ST_READ, ST_LIVE, ST_CHOSEN, ST_WARN };
static const int BY = 72, RX = 416, RW = 376, CH = 76, AY = 380, AH = 92, IY = 284;

void KwUi::drawMain(const KwUiState& s) {
  if (s.man.on) { drawMan(s); return; }
  drawTopBar(s);
  const bool dro = m_.dro || s.x.hasGuide || s.z.hasGuide;
  foot_ = awayShown(s);
  pic_ = foot_ || (s.mode != 9 && !dro);
  cy_ = pic_ ? 200 : 296;
  if (s.mode == 9) drawProgram(s);
  else {
    if (dro) drawDro(s); else if (pbpAsk(s)) drawTake(s); else drawSketch(s);
    drawRows(s);
    drawCells(s);
  }
  int n = pageN_, i = pageI_;
  if (m_.m0) pageN_ = 1;                 // komunikat pauzy ma swoje strony, dolny opis swoje
  drawAction(s);
  if (m_.m0) { pageN_ = n; pageI_ = i; }
}

void KwUi::drawTopBar(const KwUiState& s) {
  if (s.alarm || s.danger) {    // alarm i niebezpieczenstwo (poziom R tabeli stanow) zakrywaja pasek: duzy czerwony pas, nic innego nie jest teraz wazne
    char d[200];
    const char* t = s.alarm ? s.alarm : s.danger;
    snprintf(d, sizeof(d), "%s|%d", t, 0);
    if (dirty(1, fnv(d))) { box(M, M, W - 2 * M, 56, P->stop); message(M + 16, M + 2, W - 2 * M - 32, 52, P->on, P->stop, 1, t, KW_F_M, KW_F_S); }
    return;
  }
  char d[96];
  // tryb: w pracy tylko nazwa
  if (!s.on) hit(M, M, 168, 56, U_MODES, 2);
  uint16_t mb = pressable(2, s.on ? P->bg : P->touch);
  snprintf(d, sizeof(d), "%s|%u", modeTitle(s), mb);
  if (dirty(2, fnv(d))) {
    if (s.on) fill(M, M, 168, 56, mb); else box(M, M, 168, 56, mb);
    put(s.on ? 16 : 20, M, 124, 56, KW_F_M, P->txt, mb, 0, modeTitle(s));
    if (!s.on) for (int i = 0; i < 4; i++) fill(148 + 2 * i, 31 + 2 * i, 16 - 4 * i, 2, P->lab);
  }
  // stan: jedno slowo, czytelne z dwoch metrow
  Job j = job(s);
  bool ready = !s.on && (j.pm ? j.all && !j.step : s.mode == 13 ? s.duprDu != 0 : s.mode != 9 || (s.gcodeName && s.gcodeName[0])), check = !s.on && s.setupIndex > 0;
  const bool man = s.spinManual && (s.mode == 13 || (s.mode == 9 && s.progNeedsSpindle)), warn = !s.on && ready && s.done != 1 && (offNow(s) || man || askLimits(s));
  const bool lim = overLimit(s).f != 0 && !s.done, zero = askZero(s);
  // Z bez zera nie zatrzymuje pracy: napis zamiast SET UP / READY, dotkniecie otwiera ZEROS & LIMITS
  const bool noZ = !s.zeroZOk && !s.on && !s.done && j.pm && (s.mode != 6 || s.cutoff) && !zero && !lim && !(ready && (warn || check));
  const bool word = s.state && s.state[0], left = s.awayOn && (!s.on || s.hold == 2);      // left: noz czeka na miejscu odjazdu
  const bool refused = !s.on && !left && s.startNo && s.startNo[0] && s.done != 1;      // the matrix: START would be refused (the reason is on its button): never READY
  const char* st = refused ? "NOT READY" : word && (left || (s.on && (s.awayTrip || !s.hold))) ? s.state : s.on ? (s.hold == 2 ? "PAUSED" : s.hold == 1 ? "PAUSING" : "RUNNING") : s.done == 1 ? "DONE" : s.mode == 13 && s.spinManual ? "SET TO ELS" : tapIn(s) && !check && !offNow(s) ? "STOPPED" : lim ? "LIMIT" : noZ ? "Z = 0 NOT SET" : !ready ? "SET UP" : offNow(s) ? (s.mode == 9 || s.mode == 13 ? "PRESS RESET" : "SPINDLE OFF") : man ? "SET TO ELS" : askLimits(s) ? "CHECK LIMITS" : check ? "CONFIRM" : word ? s.state : "READY";
  uint16_t c = refused ? P->bg : left ? P->warn : s.on ? (s.hold && !s.awayTrip ? P->warn : P->go) : warn || lim || noZ || (ready && s.done != 1 && check) ? P->warn : ready ? P->go : P->bg;
  if (tapIn(s) && !check) c = P->warn;
  bool rim = !s.on && ready && c == P->go && !refused, off = !refused && (left || warn || lim || noZ || (tapIn(s) && !check));
  if (noZ && !left && !refused) hit(184, M, 224, 56, U_ZERO_Z, 3);
  snprintf(d, sizeof(d), "%s|%u|%d|%d", st, c, rim, refused);
  if (dirty(3, fnv(d))) {
    if (refused) { ring(184, M, 224, 56, P->line, P->bg); put(192, 14, 208, 44, KW_F_M, P->unset, P->bg, 1, st); }
    else if (rim) ring(184, M, 224, 56, c, P->bg); else if (off) ring(184, M, 224, 56, c, P->bg); else if (c == P->bg) fill(184, M, 224, 56, c); else box(184, M, 224, 56, c);
    uint16_t in = rim || off ? P->bg : c;
    if (!refused) put(192, 14, 208, 44, KW_F_M, c == P->bg ? P->lab : off ? P->warn : rim ? P->txt : c == P->warn ? P->onwarn : P->on, in, 1, st);
  }
  // obroty; bursztyn = cos nie tak: stoi, BYPASS albo za szybko na ten gwint
  char v[16], l[24];
  int rpm = abs(s.rpm);
  bool fast = s.maxRpm > 0 && rpm > s.maxRpm;
  snprintf(v, sizeof(v), "%d", rpm);
  if (fast) snprintf(l, sizeof(l), "max %d", s.maxRpm);
  else if (s.spinManual) snprintf(l, sizeof(l), "BYPASS");
  else if (s.override) snprintf(l, sizeof(l), "at %d%%", s.override);
  else if (offNow(s)) snprintf(l, sizeof(l), "rpm, off");
  else snprintf(l, sizeof(l), "rpm");
  text(4, 412, M, 88, 56, KW_F_L, fast ? P->warn : P->txt, P->bg, 2, v);
  text(5, 508, M, 96, 56, KW_F_S, fast || s.spinManual ? P->warn : P->lab, P->bg, 0, l);
  bool dro = m_.dro || s.x.hasGuide || s.z.hasGuide;
  if (s.mode != 9) button(6, 608, M, 88, 56, dro ? P->txt : P->touch, dro ? P->bg : P->txt, KW_F_M, "DRO", "", U_DRO);
  if (!s.on) button(7, 704, M, 88, 56, P->touch, P->txt, KW_F_M, "MENU", "", U_SETTINGS);
}

// X i Z na zadanie, w miejscu piktogramu; prowadzenie z duzego ekranu pokazuje, ile zostalo
void KwUi::drawDro(const KwUiState& s) {
  for (int i = 0; i < 2; i++) {
    const KwAxisView& a = i ? s.z : s.x;
    int y = BY + (foot_ ? 0 : i * 112), slot = 36 + i * 2;
    bool on = a.active && a.enabled, g = on && a.hasGuide;
    char v[32] = "", l[32], d[96];
    if (on) num(v, sizeof(v), g ? (i ? a.guideDu - a.posDu : 2 * (labs(a.guideDu) - labs(a.posDu))) : i ? a.posDu : 2 * labs(a.posDu), s.measure);
    snprintf(l, sizeof(l), "%s%s", i ? "Z" : "Ø", !a.active ? ", no axis" : !a.enabled ? ", motor off" : g ? ", to go" : "");
    if (!s.on && !foot_) hit(8, y, 400, 104, i ? U_AXIS_Z : U_AXIS_X, slot);
    uint16_t bg = pressable(slot, s.on ? P->well : P->touch);
    snprintf(d, sizeof(d), "%d%s%u", y, l, bg);
    if (foot_) {                // nizej jest opis i TOOL AWAY: obok siebie, w miejscu piktogramu
      const int x = 8 + i * 204;
      if (!s.on) hit(x, y, 196, 120, i ? U_AXIS_Z : U_AXIS_X, slot);
      if (dirty(slot, fnv(d))) { box(x, y, 196, 120, bg); put(x + 12, y + 4, 176, 34, KW_F_M, on ? P->lab : P->warn, bg, 0, l); cache_[slot + 1] = 0; }
      snprintf(d, sizeof(d), "%s%d", v, g);
      if (dirty(slot + 1, fnv(d)) && on) value(x + 10, y + 44, 176, 68, KW_F_XL, g ? P->ask : P->txt, bg, false, v);
      continue;
    }
    if (dirty(slot, fnv(d))) { box(8, y, 400, 104, bg); put(20, y + (g || !on ? 2 : 35), g || !on ? 370 : 40, 34, KW_F_M, on ? P->lab : P->warn, bg, 0, l); cache_[slot + 1] = 0; }
    snprintf(d, sizeof(d), "%s%d", v, g);
    if (dirty(slot + 1, fnv(d)) && on) value(60, y + (g ? 35 : 6), 336, g || !on ? 68 : 92, g || !on ? KW_F_XL : KW_F_XXL, g ? P->ask : on ? P->txt : P->lab, bg, false, v);
  }
}

// wiersz wymiaru: etykieta z lewej, liczba z prawej
void KwUi::row(int slot, int i, const char* label, const char* v, int st, int code) {
  const int y = BY + i * 77, h = 69;
  bool ask = st == ST_ASK || st == ST_TYPED, bad = st == ST_WARN;       // bad: za granica maszyny
  if (code) hit(RX, y, RW, h, code, slot);
  uint16_t bg = pressable(slot, ask ? P->askbg : code ? P->touch : P->bg);
  char d[120];
  snprintf(d, sizeof(d), "%d|%d|%u|%s", i, ask + 2 * bad, bg, label);
  int lw = kwTextW(KW_F_M, label);
  if (dirty(slot, fnv(d))) {
    if (ask || bad) ring(RX, y, RW, h, bad ? P->warn : P->ask, bg);
    else if (code) box(RX, y, RW, h, bg);
    else { fill(RX, y, RW, h, bg); fill(RX, y + h + 3, RW, 1, P->line); }
    put(RX + 16, y + 10, lw + 2, h - 20, KW_F_M, ask ? P->txt : P->lab, bg, 0, label);
    cache_[slot + 1] = 0;
  }
  snprintf(d, sizeof(d), "%d|%s", st, v);
  if (dirty(slot + 1, fnv(d))) value(RX + 28 + lw, y, RW - 44 - lw, 68, KW_F_XL, ask ? P->ask : bad ? P->warn : v[0] ? P->txt : P->unset, bg, st == ST_SET || st == ST_READ, v, ask || bad ? 4 : 0);
}

// kafelek: mala nazwa u gory, wartosc pod nia
void KwUi::cell(int slot, int x, int y, int w, int h, const char* label, const char* v, int font, int st, int code) {
  bool ask = st == ST_ASK || st == ST_TYPED, chosen = st == ST_CHOSEN, bad = st == ST_WARN;
  if (code) hit(x, y, w, h, code, slot);
  uint16_t bg = pressable(slot, ask ? P->askbg : chosen ? P->txt : code ? P->touch : P->bg);
  char d[160];
  snprintf(d, sizeof(d), "%d,%d,%d,%d|%d|%u|%s", x, y, w, h, ask + 2 * bad, bg, label);
  if (dirty(slot, fnv(d))) {
    if (ask || bad) ring(x, y, w, h, bad ? P->warn : P->ask, bg);
    else if (code || chosen) box(x, y, w, h, bg);
    else { fill(x, y, w, h, bg); fill(x, y + h - 1, w, 1, P->line); }
    put(x + 8, y + 3, w - 12, 26, KW_F_S, ask ? P->txt : chosen ? P->bg : P->lab, bg, 0, label);
    cache_[slot + 1] = 0;
  }
  snprintf(d, sizeof(d), "%d|%d|%s", st, font, v);
  const int vh = 46;
  if (dirty(slot + 1, fnv(d))) value(x + 5, y + h - vh - (h > 80 ? 6 : 1), w - 14, vh, font, ask ? P->ask : bad ? P->warn : chosen ? P->bg : v[0] ? P->txt : P->unset, bg, (st == ST_SET || st == ST_READ) && font >= KW_F_L, v, ask || bad ? 4 : 0);
}

// pole wymiaru w wierszu i albo (TAPER) w kafelku i
void KwUi::sizeField(const KwUiState& s, int slot, int i, int f) {
  Job j = job(s);
  bool isX = f == KW_FD_XOUT || f == KW_FD_XIN || f == KW_FD_THICK;
  Stop p = f <= 4 ? stopOf(s, f) : Stop{false, 0};
  long du = p.du;
  bool has = p.has, zero = askZero(s), corner = !zero && j.step == KW_FD_START && !has && (f == j.ro[0] || f == j.ro[2]);
  bool ask = !s.alarm && !s.kbdToPi && !zero && (f == j.step || corner);
  Over ov = overLimit(s);
  if (ov.f) ask = false;
  char v[32] = "";
  if (f >= KW_FD_BLADE) { du = f == KW_FD_BLADE ? s.bladeDu : f == KW_FD_PARTLEN ? s.partLenDu : s.peckDu; has = du > 0; isX = false; }
  if (has) num(v, sizeof(v), isX ? 2 * labs(du) : du, s.measure);
  if (f == KW_FD_THICK) {
    Cone c = coneOf(s, j);
    if (c.ok) num(v, sizeof(v), lround(c.d), s.measure);
  }
  int st = ov.f == f && !s.done ? ST_WARN : ask && !corner && s.numActive ? ST_TYPED : ask ? ST_ASK : ST_SET, code = s.on || s.alarm || !(isX ? s.x : s.z).active ? 0 : U_FIELD + f;
  if (st == ST_TYPED) snprintf(v, sizeof(v), "%s", s.numText);
  if (!has && !j.pm && !v[0]) snprintf(v, sizeof(v), "no limit");
  if (s.mode == 3 && !s.on) cell(slot, RX + (i & 1) * 192, BY + (i >> 1) * 103, 184, 95, kwFieldName(s, f), v, KW_F_L, st, code);
  else row(slot, i, kwFieldName(s, f), v, st, code);
}

void KwUi::drawRows(const KwUiState& s) {
  Job j = job(s);
  char v[32];
  if (s.mode == 13) {           // TAP: obroty; Z i X stoja
    if (s.on) {
      char at[16], all[16];
      snprintf(at, sizeof(at), "%s%.1f", s.tapAt <= -5 ? "−" : "", labs(s.tapAt) / 100.0);
      if (s.tapTurns > 0) { snprintf(all, sizeof(all), s.tapTurns % 100 ? "%.1f" : "%.0f", s.tapTurns / 100.0); snprintf(v, sizeof(v), "%s of %s", at, all); } else snprintf(v, sizeof(v), "%s", at);
      row(10, 0, "turns", v, ST_LIVE, 0);
      v[0] = 0;
      if (s.duprDu) num(v, sizeof(v), (long) (labs(s.duprDu) * (double) (s.tapAt > 0 ? s.tapAt : 0) / 100), s.measure, 2);
      row(12, 1, "depth", v, ST_LIVE, 0);
      v[0] = 0;
      if (s.tapTurns > 0) num(v, sizeof(v), s.tapLenDu, s.measure);
      row(14, 2, "full depth", v[0] ? v : "none", ST_READ, 0);
      turnText(at, sizeof(at), s.tapFwd); turnText(all, sizeof(all), s.tapBack);
      snprintf(v, sizeof(v), "%s / %s", at, all); row(16, 3, "forward / back", v, ST_LIVE, 0);
      return;
    }
    int go = s.alarm ? 0 : (int) U_FIELD;
    turnText(v, sizeof(v), s.tapFwd); row(10, 0, "turns forward", v, ST_LIVE, go ? go + KW_FD_TAPF : 0);
    if (s.tapBack) turnText(v, sizeof(v), s.tapBack); else snprintf(v, sizeof(v), "none");
    row(12, 1, "turns back", v, ST_LIVE, go ? go + KW_FD_TAPB : 0);
    snprintf(v, sizeof(v), "%d", s.tapRpm); row(14, 2, "speed, rpm", v, ST_LIVE, go ? go + KW_FD_TAPR : 0);
    v[0] = 0;
    if (s.tapLenDu > 0) num(v, sizeof(v), s.tapLenDu, s.measure);
    row(16, 3, "thread length", v[0] ? v : "none", ST_SET, go ? go + KW_FD_TAPL : 0);
    return;
  }
  if (s.on) {                   // w pracy: cztery zywe liczby zamiast wymiarow
    int n = passCount(s);
    bool pass = s.op >= 1 && s.op <= n;
    long togo = 0;
    if (tripRows(s)) {          // odjazd, powrot, podjazd: gdzie jest noz i dokad zmierza praca
      dia(v, sizeof(v), s.x.posDu, s.measure); row(10, 0, "tool Ø", v, ST_LIVE, 0);
      num(v, sizeof(v), s.z.posDu, s.measure); row(12, 1, "tool Z", v, ST_LIVE, 0);
      sizeField(s, 14, 2, j.ro[s.mode == 5 ? 1 : 3]);
      return;
    }
    if (s.mode < 3 || !j.pm) {
      dia(v, sizeof(v), s.x.posDu, s.measure); row(10, 0, "tool Ø", v, ST_LIVE, 0);
      num(v, sizeof(v), s.z.posDu, s.measure); row(12, 1, "tool Z", v, ST_LIVE, 0);
      bool fx = s.mode == 1, fwd = s.duprDu >= 0;
      int f = fx ? (fwd ? KW_FD_XIN : KW_FD_XOUT) : fwd ? KW_FD_ZL : KW_FD_ZR;
      Stop p = stopOf(s, f);
      long du = p.du;
      if (p.has) {
        num(v, sizeof(v), fx ? 2 * labs(du) : du, s.measure); row(14, 2, fx ? "stops at Ø" : "stops at Z", v, ST_READ, 0);
        togo = fx ? labs(du - s.x.posDu) : labs(du - s.z.posDu);
        double sp = labs(s.duprDu) * (double) abs(s.rpm) / 60;
        fmtTime(v, sizeof(v), sp < 1 ? -1 : lround(togo / sp)); row(16, 3, "time left", v, ST_LIVE, 0);
      } else row(14, 2, "limit", "none", ST_LIVE, 0);
      return;
    }
    if (s.mode == 5) {
      num(v, sizeof(v), s.pbp && s.pbpHasNext ? s.pbpNextDu : lround(j.v[1] - (j.v[1] - j.v[0]) * passLeft(s, j, pass ? s.op : 1)), s.measure);
      row(10, 0, "this pass Z", v, ST_LIVE, 0);
      sizeField(s, 12, 1, j.ro[1]);
      dia(v, sizeof(v), s.x.posDu, s.measure); row(14, 2, "tool Ø", v, ST_LIVE, 0);
      togo = labs(j.v[3] - labs(s.x.posDu));
    } else {
      long r = s.pbp && s.pbpHasNext && s.mode != 6 ? idiv(s.pbpNextDu, 2) : lround(j.v[3] - (j.v[3] - j.v[2]) * passLeft(s, j, pass ? s.op : 1));
      if (s.mode == 3 || (s.mode == 6 && s.cutoff)) dia(v, sizeof(v), s.x.posDu, s.measure); else dia(v, sizeof(v), r, s.measure);
      row(10, 0, s.mode == 3 || (s.mode == 6 && s.cutoff) ? "tool Ø" : "this pass Ø", v, ST_LIVE, 0);
      sizeField(s, 12, 1, j.ro[3]);
      togo = s.mode == 6 ? labs(r - labs(s.x.posDu)) : labs(j.v[1] - s.z.posDu);
      num(v, sizeof(v), s.mode == 6 ? 2 * togo : togo, s.measure); row(14, 2, s.mode == 6 ? "Ø to go" : "Z to go", v, ST_LIVE, 0);
    }
    if (togo > j.len) togo = j.len;
    long t = cutTime(s, j, pass ? s.op : 1, pass ? togo : j.len);
    if (t > 90) t = idiv(t + 4, 5) * 5;          // obroty lekko faluja: przy dluzszym czasie co 5 s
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
    if (askZero(s)) cell(10, RX, BY, 184, 95, "measured Ø", s.numActive ? s.numText : "", KW_F_L, s.numActive ? ST_TYPED : ST_ASK, U_FIELD + KW_FD_MEAS);
    else sizeField(s, 10, 0, j.ro[2]);
    sizeField(s, 12, 1, j.ro[0]);
    sizeField(s, 14, 2, j.ro[3]); sizeField(s, 16, 3, KW_FD_THICK);
    Cone c = coneOf(s, j);
    v[0] = 0;
    if (c.ok) num(v, sizeof(v), lround(c.len), s.measure);
    cell(18, RX, BY + 206, 184, 94, "length", v, KW_F_L, ST_READ, 0);
    sizeField(s, 20, 5, j.ro[1]);
    return;
  }
  if (pbpAsk(s) && s.pbpN > 0) {        // miedzy przejsciami: co jest, co bedzie, dokad
    const bool face = s.mode == 5;
    num(v, sizeof(v), s.pbpAtDu, s.measure); row(10, 0, face ? "now Z" : "now Ø", v, ST_LIVE, s.mode == 4 ? U_FIELD + KW_FD_MEAS : 0);
    v[0] = 0;
    if (s.pbpHasNext) num(v, sizeof(v), s.pbpNextDu, s.measure);
    row(12, 1, face ? "next pass Z" : "next pass Ø", v, s.pbpHasNext ? ST_LIVE : ST_ASK, U_FIELD + KW_FD_TAKE);
    sizeField(s, 14, 2, j.ro[face ? 1 : 3]); sizeField(s, 16, 3, j.ro[face ? 3 : 1]);
    return;
  }
  if (canMeasure(s) || askZero(s)) row(10, 0, "measured Ø", s.numActive ? s.numText : "", s.numActive ? ST_TYPED : ST_ASK, U_FIELD + KW_FD_MEAS);
  else sizeField(s, 10, 0, j.ro[2]);
  if (s.mode == 6 && s.cutoff) { sizeField(s, 12, 1, KW_FD_BLADE); sizeField(s, 14, 2, KW_FD_PARTLEN); sizeField(s, 16, 3, j.ro[3]); return; }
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
static void passText(const KwUiState& s, const Job& j, char* b, int n, int w = 0) {      // w: miejsce na napis, 0 = duzo
  if (!j.all || s.mode == 7) { snprintf(b, n, "%d", s.passes); return; }
  char a[16], f[16];
  const int k = s.mode == 5 ? 1 : 2;      // na srednicy; Face w mm
  if (finishing(s, j)) {
    kwFmtLen(a, sizeof(a), k * idiv(j.depth - s.finishDu, s.passes - 1), s.measure, 2);
    kwFmtLen(f, sizeof(f), k * s.finishDu, s.measure, 2);
    snprintf(b, n, w && kwTextW(KW_F_M, a) * 2 + 95 > w ? "%d×%s+%s" : "%d × %s + %s", s.passes - 1, a, f);
  } else {
    kwFmtLen(a, sizeof(a), k * idiv(j.depth, s.passes > 0 ? s.passes : 1), s.measure, 2);
    snprintf(b, n, "%d × %s", s.passes, a);
  }
}
static long passDepth(const KwUiState& s, const Job& j) { return finishing(s, j) ? idiv(j.depth - s.finishDu, s.passes - 1) : idiv(j.depth, s.passes > 0 ? s.passes : 1); }

// "M10 x2": gwint dwukrotny
static void threadText(const KwUiState& s, const char* label, char* b, int n) { if (s.starts > 1 && label[0]) snprintf(b, n, "%s x%d", label, s.starts); else snprintf(b, n, "%s", label); }

void KwUi::drawCells(const KwUiState& s) {
  Job j = job(s);
  char p[24], v[48], l[48];
  bool thr = s.mode == 7, lock = s.on || s.alarm;
  kwFmtPitch(p, sizeof(p), labs(s.duprDu), s.measure);
  const char* fl = s.measure == 0 ? "feed, mm/rev" : "feed, inch/rev";
  if (s.mode == 13) {           // gwint i reka; z gwintu wychodza obroty
    if (s.measure == 0) short1(p);
    bool tab = threadPicked(s), any = s.duprDu != 0, need = !any && !lock;
    if (any) snprintf(l, sizeof(l), "pitch %s", p); else snprintf(l, sizeof(l), "thread");
    cell(24, 8, cy_, 216, CH, tab ? l : any ? "pitch" : l, tab ? kwPicks[s.pick].label : any ? p : "", KW_F_L, need ? ST_ASK : ST_LIVE, lock ? 0 : U_PICK);
    cell(26, 232, cy_, 176, CH, "hand", s.tapLeft ? "left" : "right", KW_F_L, ST_LIVE, lock ? 0 : KW_TAP_HAND);
    return;
  }
  if (s.on) {
    if (thr) {                  // skoku gwintu nie zmienia sie w pracy
      threadText(s, threadPicked(s) ? kwPicks[s.pick].label : p, v, sizeof(v));
      cell(24, 8, cy_, 196, CH, "thread", v, KW_F_L, ST_LIVE, 0);
      cell(26, 212, cy_, 196, CH, s.measure ? "pitch, inch" : "pitch, mm", p, KW_F_L, ST_LIVE, 0);
      return;
    }
    button(34, 8, cy_, 96, CH, P->touch, P->txt, KW_F_XL, "−", "", K_MINUS);
    button(35, 312, cy_, 96, CH, P->touch, P->txt, KW_F_XL, "+", "", K_PLUS);
    text(24, 112, cy_ + 3, 192, 26, KW_F_S, P->lab, P->bg, 1, fl);
    text(26, 112, cy_ + 28, 192, 46, KW_F_L, P->txt, P->bg, 1, p);
    return;
  }
  if (s.done == 1) {            // skonczone: co dalej z ta czescia
    if (thr) {
      button(34, 8, cy_, 240, CH, P->touch, P->txt, KW_F_M, s.measure ? "0.002 DEEPER" : "0.05 DEEPER", "then one pass", KW_DEEPER);
      button(35, 256, cy_, 152, CH, P->touch, P->txt, KW_F_M, "NEW PART", "all passes", KW_NEWPART);
    } else if (canMeasure(s)) {
      button(34, 8, cy_, 240, CH, P->touch, P->txt, KW_F_M, "ONE MORE PASS", "same size", KW_SPRING);
      button(35, 256, cy_, 152, CH, P->touch, P->txt, KW_F_M, "NEW PART", "all passes", KW_NEWPART);
    } else if (s.mode != 6) button(34, 8, cy_, 400, CH, P->touch, P->txt, KW_F_M, "ONE MORE PASS", "same size", KW_SPRING);
    return;
  }
  const bool more = pbpAsk(s) && s.pbpN > 0;      // zaczeta czesc: przycisk na nastepna
  char tk[24];                  // pass by pass: ile w nastepnym
  tk[0] = 0;
  if (s.pbp && (s.pbpTakeDu > 0 || thr)) kwDia(tk, sizeof(tk), s.pbpTakeDu > 0 ? s.pbpTakeDu : s.pbpSuggestDu, s.measure);
  const int tc = lock ? 0 : U_FIELD + KW_FD_TAKE, ts = tk[0] ? ST_LIVE : ST_ASK;
  int feed = lock ? 0 : U_PICK, side = lock ? 0 : s.mode == 6 ? (int) K_REVERSE : (int) KW_SIDE, pass = lock ? 0 : U_FIELD + KW_FD_PASSES;
  bool tab = threadPicked(s);
  if (thr) {
    if (s.measure == 0) short1(p);                    // skok jak w tabeli: 1.5, nie 1.50
    bool any = tab || labs(s.duprDu) >= 2500;
    snprintf(l, sizeof(l), tab ? "pitch %s" : any ? "pitch" : "thread", p);
    threadText(s, tab ? kwPicks[s.pick].label : any ? p : "", v, sizeof(v));
    if (s.starts > 1 && kwTextW(KW_F_S, v) > 108) { snprintf(v, sizeof(v), "%s", kwPicks[s.pick].label); snprintf(l, sizeof(l), "%d starts", s.starts); }
    cell(24, 8, cy_, 124, CH, l, v, KW_F_M, j.step == KW_FD_THREAD ? ST_ASK : ST_LIVE, feed);
    snprintf(v, sizeof(v), "%d", s.passes);
    if (s.pbp) cell(26, 140, cy_, 76, CH, "next Ø", tk, KW_F_M, ST_LIVE, tc); else cell(26, 140, cy_, 76, CH, "passes", v, KW_F_M, ST_LIVE, pass);
    cell(28, 224, cy_, 76, CH, s.duprDu < 0 ? "left" : "right", s.aux ? "bolt" : "nut", KW_F_M, ST_LIVE, lock ? 0 : KW_SIDE);
    v[0] = 0;
    if (tab) { char d[24]; kwFmtLen(d, sizeof(d), kwThreadPrepDu(kwPicks[s.pick], s.aux), s.measure, 2); snprintf(v, sizeof(v), "Ø%s", d); }
    if (more) button(30, 308, cy_, 100, CH, P->touch, P->txt, KW_F_M, "NEW PART", "", KW_NEWPART);
    else cell(30, 308, cy_, 100, CH, s.aux ? "bar first" : "hole first", v, KW_F_M, ST_LIVE, tab && !lock ? KW_PREP : 0);
    return;
  }
  passText(s, j, v, sizeof(v), s.mode == 4 && s.pick < KW_PICK_FEEDS ? 0 : 156);
  if (s.mode == 3) {
    char nm[24], a[24], pn[8];
    taperName(nm, sizeof(nm), s.coneE5);
    taperAngle(a, sizeof(a), s.coneE5);
    bool ask = j.step == KW_FD_RATIO;
    cell(24, 8, cy_, 120, CH, !s.ratioSet ? "taper" : nm, s.ratioSet ? a : "", KW_F_M, ask ? ST_ASK : ST_LIVE, lock ? 0 : U_TAPER);
    cell(26, 136, cy_, 68, CH, "feed", p, KW_F_M, ST_LIVE, feed);
    snprintf(pn, sizeof(pn), "%d", s.passes);
    snprintf(v, sizeof(v), "%s|%d|%d|%d", pn, s.taperSteps, pass, 28 == pressedSlot_);
    bool pic = dirty(32, fnv(v));
    if (pic) cache_[28] = cache_[29] = 0;
    cell(28, 212, cy_, 104, CH, "passes", pn, KW_F_M, ST_LIVE, pass);
    if (pic) roughPics(218, cy_ + 34, s.taperSteps, pressable(28, pass ? P->touch : P->bg));
    cell(30, 324, cy_, 84, CH, "side", s.aux ? "outside" : "inside", KW_F_M, ST_LIVE, side);
    return;
  }
  if (!j.pm) {
    cell(24, 8, cy_, 196, CH, fl, p, KW_F_L, ST_LIVE, feed);
    cell(26, 212, cy_, 196, CH, "direction", s.mode == 1 ? (s.duprDu >= 0 ? "to the centre" : "outward") : s.duprDu >= 0 ? "to the chuck" : "to tailstock", KW_F_M, ST_LIVE, lock ? 0 : K_REVERSE);
    return;
  }
  if (s.mode == 4) {            // strona jest w nazwie trybu: TURN albo BORE
    const KwPick* q = s.pick >= KW_PICK_FEEDS && s.pick < KW_PICK_COUNT ? &kwPicks[s.pick] : 0;
    const bool three = q || more;
    cell(24, 8, cy_, three ? 92 : 128, CH, "feed", p, KW_F_L, ST_LIVE, feed);
    if (s.pbp) cell(26, three ? 108 : 144, cy_, three ? 172 : 264, CH, "next pass, Ø off", tk, KW_F_L, ts, tc);
    else cell(26, three ? 108 : 144, cy_, three ? 172 : 264, CH, "passes, Ø each", v, KW_F_L, ST_LIVE, pass);
    if (more) button(28, 288, cy_, 120, CH, P->touch, P->txt, KW_F_M, "NEW PART", "first pass", KW_NEWPART);
    else if (q) cell(28, 288, cy_, 120, CH, s.pickLeft ? "then left" : "then cut", q->label, KW_F_M, ST_LIVE, lock ? 0 : KW_PICK + s.pick + (s.pickLeft ? 100 : 0));
    return;
  }
  if (s.mode == 6 && s.cutoff) {
    cell(24, 8, cy_, 92, CH, "feed", p, KW_F_L, ST_LIVE, feed);
    if (s.peckDu > 0) kwFmtLen(v, sizeof(v), s.peckDu, s.measure, 1); else snprintf(v, sizeof(v), "none");
    cell(26, 108, cy_, 116, CH, "peck every", v, KW_F_M, ST_LIVE, lock ? 0 : U_FIELD + KW_FD_PECK);
    cell(28, 232, cy_, 176, CH, "edge on the face", s.edgeTail ? "tailstock side" : "chuck side", KW_F_M, ST_LIVE, lock ? 0 : KW_EDGE);
    return;
  }
  cell(24, 8, cy_, 92, CH, "feed", p, KW_F_L, ST_LIVE, feed);
  if (s.pbp && s.mode == 5) cell(26, 108, cy_, 172, CH, "next pass, mm", tk, KW_F_L, ts, tc);
  else cell(26, 108, cy_, 172, CH, s.mode == 5 ? "passes, mm each" : "passes, Ø each", v, KW_F_L, ST_LIVE, pass);
  if (more) button(28, 288, cy_, 120, CH, P->touch, P->txt, KW_F_M, "NEW PART", "first pass", KW_NEWPART);
  else if (s.mode == 5) cell(28, 288, cy_, 120, CH, "direction", s.duprDu >= 0 ? "to centre" : "outward", KW_F_M, ST_LIVE, lock ? 0 : K_REVERSE);
  else cell(28, 288, cy_, 120, CH, "side", insideNow(s) ? "inside" : "outside", KW_F_M, ST_LIVE, side);
}

// PASS BY PASS: ile teraz? W miejscu piktogramu: gotowe wartosci (te same co kwPbpQuick w adapterze) i TYPE; wybrana jest biala
void KwUi::drawTake(const KwUiState& s) {
  static const int quick[4] = {500, 1000, 2000, 5000};
  const bool thr = s.mode == 7;
  const int w = thr ? 65 : 73, n = thr ? 3 : 4, x0 = thr ? 116 : 8;
  bool known = s.pbpTakeDu <= 0;
  char v[24];
  text(46, 16, BY, 384, 26, KW_F_S, P->txt, P->bg, 0, s.mode == 5 ? (s.measure ? "how deep now, inch?" : "how deep now, mm?") : thr ? "how much deeper now, Ø?" : "how much off the Ø now?");
  if (thr) {                    // glebokosc podpowiada ELS
    const bool c = s.pbpTakeDu <= 0;
    kwDia(v, sizeof(v), s.pbpSuggestDu, s.measure);
    button(74, 8, BY + 30, 100, 88, c ? P->txt : P->touch, c ? P->bg : P->txt, KW_F_M, "SUGGEST", v, KW_PBP_SUGGEST);
  }
  for (int i = 0; i < n; i++) {
    const bool c = s.pbpTakeDu == quick[i];
    known = known || c;
    kwDia(v, sizeof(v), quick[i], s.measure);
    button(75 + i, x0 + i * (w + 8), BY + 30, w, 88, c ? P->txt : P->touch, c ? P->bg : P->txt, KW_F_M, v, "", KW_PBP_QUICK + i);
  }
  kwDia(v, sizeof(v), s.pbpTakeDu, s.measure);
  button(79, x0 + n * (w + 8), BY + 30, w, 88, known ? P->touch : P->txt, known ? P->txt : P->bg, KW_F_M, known ? "TYPE" : v, known ? "" : "typed", U_FIELD + KW_FD_TAKE);
}

// ---------------------------------------------------------------- program G-code
void KwUi::drawProgram(const KwUiState& s) {
  char v[40], d[260];
  bool any = s.gcodeName && s.gcodeName[0], m0 = m_.m0;
  if (m0) {                     // zmiana narzedzia: polecenie na cala szerokosc, dwa wiersze
    int pg = pageN_ > 1 ? (int) (idiv(now_ - m_.msgAt, 3000) % pageN_) : 0;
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
    const int h = foot_ ? 76 : s.on ? 224 : 300;            // foot_: opis lezy wyzej, nad TOOL AWAY
    int code = s.on || s.alarm ? 0 : U_PROGS;
    if (code) hit(8, BY, 400, h, code, 10);
    uint16_t bg = pressable(10, any ? (code ? P->touch : P->bg) : code && s.progCount ? P->askbg : P->bg);
    snprintf(d, sizeof(d), "%s|%u|%d", any ? s.gcodeName : "", bg, h);
    if (dirty(10, fnv(d))) {
      if (!any && code && s.progCount) ring(8, BY, 400, h, P->ask, bg); else if (code) box(8, BY, 400, h, bg); else fill(8, BY, 400, h, bg);
      if (foot_) { put(24, BY + 2, 368, 26, KW_F_S, P->lab, bg, 0, "program"); message(24, BY + 28, 376, 46, P->txt, bg, 0, s.gcodeName, KW_F_L, KW_F_M); }
      else put(24, BY + 10, 368, 28, KW_F_S, P->lab, bg, 0, s.on ? "program" : any ? "program, tap to change" : "program");
      if (!foot_) message(24, BY + 42, 368, 96, any ? P->txt : P->lab, bg, 0, any ? s.gcodeName : s.progCount ? "none chosen" : "no programs here yet", KW_F_L, KW_F_M);
      cache_[12] = cache_[14] = 0;
    }
    if (s.on) {
      const char* c = s.gcodeCmd ? s.gcodeCmd : "";
      if (foot_) { if (dirty(12, fnv(c) ^ 5u)) { fill(8, BY + 78, 400, 74, P->bg); put(24, BY + 78, 300, 26, KW_F_S, P->lab, P->bg, 0, "line"); message(24, BY + 104, 376, 46, P->txt, P->bg, 0, c, KW_F_M, KW_F_S); } }
      else if (dirty(12, fnv(c) ^ 5u)) { fill(8, BY + 146, 400, 78, P->bg); put(24, BY + 146, 300, 26, KW_F_S, P->lab, P->bg, 0, "line"); message(24, BY + 174, 376, 46, P->txt, P->bg, 0, c, KW_F_M, KW_F_S); }
    } else {                    // jak skonczyl sie ostatni raz
      static const char* ends[5] = {"", "Finished", "Stopped", "Ended by E-STOP", "Stopped by an error"};
      int e = s.end >= 0 && s.end <= 4 && any ? s.end : 0;
      char t[24] = "", b[64];
      if (e && m_.runMs) fmtTime(t, sizeof(t), idiv(m_.runMs + 500, 1000));
      snprintf(b, sizeof(b), "%s%s%s", ends[e], t[0] ? " after " : "", t);
      if (dirty(12, fnv(b) ^ bg)) { fill(24, BY + 170, 368, 110, bg); if (e) { put(24, BY + 170, 300, 26, KW_F_S, P->lab, bg, 0, "last run"); message(24, BY + 198, 368, 78, e == 1 ? P->txt : P->warn, bg, 0, b, KW_F_M, KW_F_S); } }
    }
  }
  int r = m0 ? 2 : 0;
  dia(v, sizeof(v), s.x.posDu, s.measure); row(16, r, "tool Ø", v, ST_LIVE, 0);
  num(v, sizeof(v), s.z.posDu, s.measure); row(18, r + 1, "tool Z", v, ST_LIVE, 0);
  if (s.on) {
    v[0] = 0;
    if (now_) fmtTime(v, sizeof(v), idiv(m_.runMs, 1000));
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
        if (ok) tick(346, y + 14, 42);
      }
      return;
    }
    { row(20, 2, "time", v, ST_LIVE, 0); snprintf(v, sizeof(v), "%d%%", s.override ? s.override : 100); row(22, 3, "speed, feed", v, ST_LIVE, 0); }
    char c[24];
    int px = idiv(384 * clampi(s.progPm, 0, 1000), 4000) * 4;
    snprintf(c, sizeof(c), "%d|%d", px, s.hold);
    const int by = foot_ ? 230 : 316, bh = foot_ ? 16 : 24;
    if (dirty(24, fnv(c))) { fill(16, by, px, bh, s.hold ? P->warn : P->go); fill(16 + px, by, 384 - px, bh, P->touch); }
    snprintf(v, sizeof(v), "%d %% done", (int) idiv(s.progPm + 5, 10));
    text(26, 16, foot_ ? 250 : 344, 384, 28, KW_F_S, P->lab, P->bg, 0, v);
  } else {
    if (any && s.progNeedsSpindle && s.progRpm > 0) { snprintf(v, sizeof(v), "%d", s.progRpm); row(20, 2, "chuck, rpm", v, ST_LIVE, 0); }
    else { snprintf(v, sizeof(v), "%d", s.progCount); row(20, 2, "programs here", v, ST_LIVE, 0); }
    row(22, 3, "speed, feed", "100%", ST_LIVE, 0);
  }
}

// ---------------------------------------------------------------- dol: co teraz + jeden glowny przycisk
// Podpis i zdanie po lewej, w polu o wysokosci h. n z of = kreski krokow; of < 0 = nizej jest pasek przejsc.
void KwUi::info(int w, int h, const char* lab, const char* txt, uint16_t fg, int n, int of) {
  char d[320];
  int pg = pageN_ > 1 ? (int) (idiv(now_ - m_.msgAt, 3000) % pageN_) : 0;
  snprintf(d, sizeof(d), "%d,%d|%u|%d/%d|%s|%s", w, h, fg, n, of, lab, txt);
  uint32_t hs = fnv(d);
  if (!full_ && cache_[42] == (hs ^ (uint32_t) pg * 2654435761u)) return;
  int t = pic_ ? IY - 2 * foot_ : AY, end = t + h - (of > 0 ? 12 : of < 0 ? 28 : 0), tw = w - 12, cw = pic_ ? 384 : tw;
  if (foot_) fill(8, t, 400, h, P->bg);
  else if (pic_ && w < 400) { fill(8, t, 400, AY - t, P->bg); fill(8, AY, w, AH, P->bg); } else fill(8, t, w, h, P->bg);
  cache_[43] = 0;                        // pasek przejsc lezy na tym samym polu
  if (!pic_) t += 2;
  if (pic_) message(16, t, tw, end - t, fg, P->bg, 0, txt, of == 0 && w == 400 && end - t - (lab[0] ? 30 : 0) >= FH[KW_F_XL] && kwTextW(KW_F_XL, txt) <= tw ? KW_F_XL : KW_F_L, KW_F_M, lab, cw);
  else {
    if (lab[0]) put(16, t, cw, 26, KW_F_S, P->lab, P->bg, 0, lab);
    int y = t + (lab[0] ? 26 : 0);
    message(16, y, tw, end - y, fg, P->bg, 0, txt, KW_F_M, KW_F_S);
  }
  cache_[42] = hs ^ (uint32_t) pageI_ * 2654435761u;
  if (pageN_ > 1) { snprintf(d, sizeof(d), "%d/%d", pageI_ + 1, pageN_); put(cw - 22, t, 40, 26, KW_F_S, P->lab, P->bg, 2, d); }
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
  int gap = n > 8 ? 4 : 6, sw = one ? w : idiv(w - gap * (n - 1), n), px = idiv((int) (sw * (one ? (op - 1 + f) / n : f)), 4) * 4;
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
  Over over = overLimit(s);
  KwDeep dp;
  bool deep = !s.on && !typed && !s.alarm && !s.kbdToPi && kwPassGuard(s, &dp);
  uint16_t fg = P->txt, mc = P->act, mf = P->on;
  int code = 0, sideCode = 0, n = 0, of = 0;
  const char *sl = "", *ss = "";
  const char *xl = "", *xs = "";      // przycisk obok TOOL AWAY (tylko WIDE)
  int xc = 0;
  const bool pbq = pbpAsk(s), need = pbq && s.mode != 7 && s.pbpTakeDu <= 0;      // pass by pass: ile teraz?
  enum { WIDE, SIDE, HOLD, TAPPING } lay = WIDE;
  const bool tap = s.mode == 13;

  if (s.alarm) {                // alarm: zadnego START, tekst mowi, co zrobic
    snprintf(big, sizeof(big), "%s", afterFirst(s.alarm));
    cap(big);
    snprintf(small, sizeof(small), "what to do");
    snprintf(ml, sizeof(ml), "NOT READY"); snprintf(ms, sizeof(ms), "nothing can move now");
    mc = P->bg; mf = P->unset;
  } else if (s.danger && !s.on) {      // niebezpieczenstwo (R): czerwony pas mowi, co jest, szary START mowi dlaczego, a tu tylko co zrobic. Zadne zdanie dwa razy
    snprintf(big, sizeof(big), "%s", dangerHint(s.danger));
    snprintf(small, sizeof(small), "%s", big[0] ? "what to do" : "");
    snprintf(ml, sizeof(ml), "NOT READY"); snprintf(ms, sizeof(ms), "%s", dangerWhy(s.danger));
    mc = P->bg; mf = P->unset;
  } else if (tap) {             // gwintownik albo narzynka: BACK OUT zawsze w tym samym miejscu, 36 px od glownego przycisku
    bool check = !s.on && s.setupIndex > 0, off = offNow(s) || s.spinManual;
    lay = TAPPING;
    if (s.on) {
      snprintf(ml, sizeof(ml), "STOP CYCLE"); snprintf(ms, sizeof(ms), "the spindle stops too");
      mc = P->stop; code = K_OFF;
      if (s.tapHold) {
        fg = P->warn;
        if (off) { snprintf(small, sizeof(small), "the spindle is off"); snprintf(big, sizeof(big), "%s", s.spinManual ? "Set SPINDLE to ELS" : "Press RESET"); }
        else if (begins(prompt, "The spindle does")) { snprintf(small, sizeof(small), "the spindle does not turn"); snprintf(big, sizeof(big), "Is the tap stuck?"); }
        else { snprintf(small, sizeof(small), "START goes on"); snprintf(big, sizeof(big), "%s", begins(prompt, "Paused") ? "Paused" : prompt); cutAt(big, ". START"); }
      } else {
        snprintf(small, sizeof(small), "%s", s.tapPhase == 1 ? "follow with the tailstock" : s.tapPhase == 2 ? "it breaks the chip" : begins(prompt, "Full") ? "full depth reached" : "let the tailstock come back");
        snprintf(big, sizeof(big), "%s", s.tapPhase == 1 ? "FORWARD" : s.tapPhase == 2 ? "BACK" : "BACKING OUT");
        if (s.note) { small[0] = 0; snprintf(big, sizeof(big), "%s", prompt); fg = P->warn; }
      }
    } else if (check) {
      snprintf(big, sizeof(big), "%s", s.tapAsk ? "The chuck will turn backwards to take the tool out" : prompt);
      if (off || s.note) snprintf(big, sizeof(big), "%s", prompt);
      fg = P->warn; mc = P->go; code = K_ON; lay = SIDE; sl = "NO"; ss = "cancel"; sideCode = K_OFF;
      snprintf(ml, sizeof(ml), "START"); snprintf(ms, sizeof(ms), "the chuck turns now");
    } else {
      snprintf(ml, sizeof(ml), "START"); snprintf(ms, sizeof(ms), "1st press: check, 2nd: run");
      mc = P->go; code = K_ON;
      if (threadPicked(s)) {
        const KwPick& q = kwPicks[s.pick];
        long d = q.diaDu - q.du;
        kwFmtLen(a, sizeof(a), s.measure ? d : idiv(d + (q.diaDu == 120000 ? 400 : 510), 1000) * 1000, s.measure, s.measure ? 3 : 1); kwFmtLen(b, sizeof(b), idiv(q.diaDu - idiv(q.du, 10) + 499, 1000) * 1000, s.measure, s.measure ? 3 : 1);
        snprintf(small, sizeof(small), "drill %s for a tap, bar Ø%s for a die", a, b);
      }
      if (s.note) { small[0] = 0; snprintf(big, sizeof(big), "%s", prompt); fg = P->warn; }
      else if (off) { snprintf(big, sizeof(big), "%s", s.spinManual ? "Set SPINDLE to ELS" : "Press RESET"); fg = P->warn; }
      else if (s.tapAt > 10) { snprintf(small, sizeof(small), "the tool is still in"); snprintf(big, sizeof(big), "BACK OUT takes it out"); fg = P->warn; }
      else if (!s.duprDu) { snprintf(small, sizeof(small), "it sets the speed"); snprintf(big, sizeof(big), "Which thread?"); snprintf(ml, sizeof(ml), "CHOOSE"); snprintf(ms, sizeof(ms), "metric, UN or G"); mc = P->act; code = U_PICK; }
      else snprintf(big, sizeof(big), "%s", begins(prompt, "Done") ? "Done. The tool is out" : "Tailstock loose, oil on");
      if (tapIn(s)) { snprintf(ml, sizeof(ml), "BACK OUT"); snprintf(ms, sizeof(ms), "turns backwards, asks first"); mc = P->act; code = KW_TAP_OUT; }
      if (off) { mc = P->bg; mf = P->unset; snprintf(ms, sizeof(ms), "%s", s.spinManual ? "set SPINDLE to ELS" : "press RESET first"); }
    }
  } else if (s.on) {
    int np = passCount(s), op = s.op < 1 ? 0 : s.op > np ? np : s.op;
    if (s.hold == 2) {
      lay = HOLD;
      if (s.awayAsk) { snprintf(small, sizeof(small), "%s", s.note ? "" : "is the way clear?"); snprintf(big, sizeof(big), "%s", prompt); cutAt(big, ". START"); }
      else if (prog) {
        bool own = !m_.m0 && prompt[0] && !begins(prompt, "Paused");
        snprintf(big, sizeof(big), "%s", m_.m0 ? "Your turn" : own ? prompt : "Waits for you");
        cutAt(big, ". START");            // START jest tuz obok
      }
      else if (pm) {
        if (offNow(s)) { snprintf(small, sizeof(small), s.pbp ? "pass %d" : "pass %d of %d", s.pbp ? s.pbpN + 1 : op ? op : 1, np); snprintf(big, sizeof(big), "Press RESET"); }
        else if (s.pbp) snprintf(big, sizeof(big), "Pass %d", s.pbpN + 1);
        else if (pic_) snprintf(big, sizeof(big), "Pass %d of %d", op ? op : 1, np);
        else { snprintf(small, sizeof(small), "paused in"); snprintf(big, sizeof(big), "pass %d of %d", op ? op : 1, np); }
        if (s.cutoff && s.mode == 6) { snprintf(small, sizeof(small), "%s", offNow(s) && begins(prompt, "Blade") ? "blade in the cut" : ""); snprintf(big, sizeof(big), "%s", offNow(s) ? "Press RESET" : "Paused"); }
      }
      else snprintf(big, sizeof(big), "%s", offNow(s) ? "Press RESET" : "Paused");
      if (s.note && !s.awayAsk && !prog && !offNow(s)) { snprintf(small, sizeof(small), "paused"); snprintf(big, sizeof(big), "%s", prompt); }      // what was refused is said, also in the pause
      fg = P->warn;
    } else {
      if (s.awayTrip || begins(prompt, "Back to the cut")) snprintf(big, sizeof(big), "%s", prompt);
      else if (prog) snprintf(big, sizeof(big), "%s", s.gcodeCmd && !strcmp(prompt, s.gcodeCmd) ? "Program runs" : prompt[0] ? prompt : "Program runs");
      else if (!pm) snprintf(big, sizeof(big), "%s", s.note ? prompt : s.mode == 1 ? (s.duprDu >= 0 ? "Feeds to the centre" : "Feeds outward") : s.duprDu >= 0 ? "Feeds to the chuck" : "Feeds to the tailstock");
      else if (s.note) snprintf(big, sizeof(big), "%s", prompt);
      else if (s.pbp && s.hold == 1) snprintf(big, sizeof(big), "Stops after this pass");
      else if (s.hold == 1) snprintf(big, sizeof(big), "Stops after pass %d of %d", op ? op : 1, np);
      else if (op == 0) { snprintf(big, sizeof(big), "Goes to the start corner"); if (begins(prompt, "Pass")) snprintf(small, sizeof(small), "%s", prompt); }
      else if (s.pbp) snprintf(big, sizeof(big), "Pass %d", s.pbpN + 1);
      else if (s.mode == 6 && s.cutoff) snprintf(big, sizeof(big), "Cutting off");
      else snprintf(big, sizeof(big), "Pass %d of %d", op, np);
      if (s.sync) snprintf(small, sizeof(small), "waiting for the spindle mark");
      if (s.note || s.hold || s.promptKind == KW_P_WARN || (prog && s.promptKind == KW_P_ASK)) fg = P->warn;
    }
    snprintf(ml, sizeof(ml), "%s", pm || prog ? "STOP CYCLE" : "STOP FEED");
    snprintf(ms, sizeof(ms), "%s", s.rpm ? "the spindle keeps turning" : prog ? "ends the program" : pm ? "ends the cycle" : "ends the feed");
    mc = P->stop; code = K_OFF;
    if (s.awayAsk) { snprintf(ml, sizeof(ml), "CANCEL"); snprintf(ms, sizeof(ms), "the tool stays here"); }
    else if (s.awayTrip && pm) { snprintf(ml, sizeof(ml), "STOP"); snprintf(ms, sizeof(ms), "stays here, knows the way back"); }
  } else if (s.awayAsk == 1) {    // TOOL AWAY na stojacej maszynie: najpierw dokad
    snprintf(small, sizeof(small), "%s", s.note ? "" : "is the way clear?");
    snprintf(big, sizeof(big), "%s", prompt);
    cutAt(big, ". START");
    fg = P->warn; mc = P->go; code = K_ON; lay = SIDE; sl = "NO"; ss = "cancel"; sideCode = K_OFF;
    snprintf(ml, sizeof(ml), "START"); snprintf(ms, sizeof(ms), "moves now");
  } else if (s.awayOn && j.all && !s.setupIndex && !typed) {      // noz czeka na miejscu odjazdu
    snprintf(small, sizeof(small), "%s", s.note ? "" : s.rpm ? "stop the spindle to measure" : "measure, or change the tool");
    snprintf(big, sizeof(big), "%s", s.note ? prompt : afterFirst(prompt));
    cap(big);
    if (s.note || s.rpm) fg = P->warn;
    snprintf(ml, sizeof(ml), "START"); snprintf(ms, sizeof(ms), "back to the cut, asks first");
    mc = P->go; code = K_ON;
    if (offNow(s)) { mc = P->bg; mf = P->unset; snprintf(ms, sizeof(ms), "press RESET first"); }
    if (cutMeasure(s)) { xl = "MEASURED Ø"; xs = s.done == 1 ? "type it" : "the next pass uses it"; xc = U_FIELD + KW_FD_MEAS; }
    else if (pbq) { xl = "ALL PASSES"; xs = "the rest in one go"; xc = KW_PBP_KEY; }
  } else if (canMeasure(s)) {
    snprintf(small, sizeof(small), "%d %s cut", s.passes, s.passes == 1 ? "pass" : "passes");
    snprintf(big, sizeof(big), "%s", typed ? "Is this right?" : s.note ? prompt : "Done. Measure it");
    if (s.note && !typed) fg = P->warn;
    snprintf(ml, sizeof(ml), typed ? "MEASURED Ø = %s" : "MEASURED Ø", typed ? s.numText : "");
    snprintf(ms, sizeof(ms), "%s", typed ? "or # on the keypad" : "type what you measured");
    code = typed ? KW_MEASURED : U_FIELD + KW_FD_MEAS;
    if (typed) { lay = SIDE; sl = "DEL"; sideCode = K_BACKSPACE; }
  } else if (s.done == 1 && s.mode == 6) {
    snprintf(big, sizeof(big), "%s", s.note ? prompt : "The part is off");
    if (s.partLenDu > 0) { num(a, sizeof(a), s.partLenDu, s.measure); snprintf(small, sizeof(small), "%s long", a); }
    snprintf(ml, sizeof(ml), "NEXT PART"); snprintf(ms, sizeof(ms), "same sizes"); code = KW_NEWPART;
  } else if (s.done == 1) {
    snprintf(small, sizeof(small), "%d %s cut", s.passes, s.passes == 1 ? "pass" : "passes");
    snprintf(big, sizeof(big), "%s", s.note ? prompt : s.mode == 7 ? "Try it. Do not move the part" : "Done. Measure it");
    if (s.note) fg = P->warn;
    if (s.mode == 7) { snprintf(ml, sizeof(ml), "ONE MORE PASS"); snprintf(ms, sizeof(ms), "same depth"); code = KW_SPRING; }
    else { snprintf(ml, sizeof(ml), "NEW PART"); snprintf(ms, sizeof(ms), "all passes again"); code = KW_NEWPART; }
  } else if (askZero(s)) {        // najpierw zero X, inaczej wpisane Ø nic nie znacza
    snprintf(small, sizeof(small), "X is not set yet");
    snprintf(big, sizeof(big), "%s", typed ? "Is this right?" : s.note ? prompt : insideNow(s) ? "Touch the hole" : "Touch the bar");
    if (s.note && !typed) fg = P->warn;
    snprintf(ml, sizeof(ml), typed ? "MEASURED Ø = %s" : "MEASURED Ø", typed ? s.numText : "");
    snprintf(ms, sizeof(ms), "%s", typed ? "or # on the keypad" : "type what you measure");
    code = typed ? KW_MEASURED : U_FIELD + KW_FD_MEAS;
    lay = SIDE; sl = typed ? "DEL" : "SKIP"; sideCode = typed ? (int) K_BACKSPACE : (int) U_SKIP;
  } else if (over.f && !typed) {  // wymiar za granica maszyny: nie ma START, jest poprawka
    static const char* where[3] = {"behind the chuck limit", "past the tailstock limit", "past the X limit"};
    snprintf(nm, sizeof(nm), "%s", kwFieldName(s, over.f));
    snprintf(big, sizeof(big), "%s is %s", nm, where[over.which]);
    if (s.note) snprintf(big, sizeof(big), "%s", prompt);
    fg = P->warn;
    upper(nm);
    snprintf(ml, sizeof(ml), "CHANGE %s", nm);
    kwFmtLen(a, sizeof(a), idiv(over.du + 999, 1000) * 1000, s.measure, 1);
    snprintf(ms, sizeof(ms), "%s %s %s", a, s.measure ? "inch" : "mm", where[over.which]);
    code = U_FIELD + over.f;
    lay = SIDE; sl = "LIMIT"; ss = "change"; sideCode = U_LIM_AGAIN;
  } else if (step) {
    bool isX = step == KW_FD_XOUT || step == KW_FD_XIN;
    n = j.n; of = j.of;
    snprintf(nm, sizeof(nm), "%s", kwFieldName(s, step));
    upper(nm);
    const char *go = "", *tip = "or type it";
    if (step == KW_FD_START) { go = "Drive to the start corner"; tip = s.mode == 3 ? (s.aux ? "over the Ø, level with the face" : "in the hole, level with the face") : s.aux || s.mode == 5 ? "over the Ø, off the face" : "in the hole, off the face"; }
    else if (step == KW_FD_THREAD) { go = "Which thread?"; tip = "it sets the pitch and both Ø"; }
    else if (step == KW_FD_RATIO) { go = "Which taper?"; tip = "Morse, 1 : n or an angle"; }
    else if (step == KW_FD_PARTLEN) { go = "How long is the part?"; tip = "type it, or drive there"; }
    else if (step == KW_FD_BLADE) { go = "How wide is the blade?"; tip = "measure it"; }
    else if (s.mode == 6 && s.cutoff) { bool d1 = step == j.ro[2]; go = d1 ? "Which bar Ø?" : "Cut to which Ø?"; tip = d1 ? "or drive to it" : "0 = the centre, tube: hole Ø"; }
    else if (step == j.ro[0] && s.mode == 3) { go = "Drive to where the taper starts"; tip = "level with the face"; }
    else if (step == j.ro[0]) {
      kwFmtLen(a, sizeof(a), 2 * leadDu(s), s.measure, 1);      // rozbieg: Z musi nadazyc, zanim noz dotknie
      snprintf(b, sizeof(b), "%s or more", a);
      go = s.duprDu < 0 ? "Drive to the chuck end" : "Drive off the face"; tip = s.duprDu < 0 ? "a left thread starts there" : b;
    } else if (step == j.ro[1]) go = s.mode == 5 ? "How far in Z?" : "Drive to the end";
    else if (step == j.ro[2]) { go = s.mode == 7 ? (s.aux ? "Which thread Ø?" : "Which hole Ø?") : insideNow(s) ? "Drive to the hole Ø" : "Drive to the bar Ø"; if (s.mode == 6) tip = "Z = the chuck-side edge"; }
    else if (step == KW_FD_THICK) { go = s.aux ? "Which big end Ø?" : "Which small end Ø?"; tip = "or set end Z"; }
    else if (s.mode == 3) { go = s.aux ? "Which small end Ø?" : "Which big end Ø?"; tip = isChamfer(s) ? (s.aux ? "bar Ø minus 2 × chamfer" : "hole Ø plus 2 × chamfer") : s.aux ? "0 = a sharp point" : "at start Z"; }
    else if (s.mode == 7) go = s.aux ? "Which root Ø?" : "Which thread Ø?";
    else { go = s.mode == 5 ? "Which end Ø?" : s.mode == 6 ? "How deep? End Ø" : "Which end Ø?"; if (s.mode == 5) tip = "0 = the centre"; if (s.mode == 6) tip = "Z = the chuck-side edge"; }
    snprintf(small, sizeof(small), "%d of %d: %s", n, of, tip);
    if (kwTextW(KW_F_S, small) > (pic_ ? 384 : step == KW_FD_START ? 388 : 276)) snprintf(small, sizeof(small), "%s", tip);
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
        if (step == KW_FD_PARTLEN) {      // przecinak stoi tam, gdzie ma ciac
          code = KW_FIELD_HERE + KW_FD_ZL;
          num(a, sizeof(a), s.z.posDu - (s.edgeTail ? 0 : s.bladeDu), s.measure);
          snprintf(ml, sizeof(ml), "CUT HERE, PART LENGTH"); snprintf(mb, sizeof(mb), "%s", a);
        } else if (step == KW_FD_BLADE || (s.mode == 6 && s.cutoff && step == j.ro[3])) {      // tylko do wpisania
          lay = WIDE; code = U_FIELD + step;
          snprintf(ml, sizeof(ml), "TYPE %s", step == KW_FD_BLADE ? "THE WIDTH" : "THE END Ø"); snprintf(ms, sizeof(ms), "here or on the keypad");
        } else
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
    bool man = prog && s.spinManual && s.progNeedsSpindle, lim = askLimits(s) && !none && !miss && !s.note;
    snprintf(ml, sizeof(ml), "START");
    mc = P->go; code = K_ON;
    if (none) {
      snprintf(big, sizeof(big), "%s", s.note || s.promptKind == KW_P_WARN ? prompt : s.progCount ? "Choose a program" : "Nothing to run yet");
      if (s.progCount) { snprintf(ml, sizeof(ml), "CHOOSE"); snprintf(ms, sizeof(ms), "which program?"); mc = P->act; code = U_PROGS; }
      else { snprintf(ms, sizeof(ms), "send one from the big screen"); mc = P->bg; mf = P->unset; code = 0; }
      if (s.note) fg = P->warn;
    } else if (lim) {             // po wlaczeniu: ELS nie wie, czy os ktos przesunal reka
      snprintf(big, sizeof(big), "%s", s.hasLim[0] && !s.hasLim[1] && !s.hasLim[2] ? "Is the chuck limit still right?" : "Are the limits still right?");
      fg = P->warn;
      snprintf(ml, sizeof(ml), "STILL RIGHT"); snprintf(ms, sizeof(ms), "then START works"); mc = P->act; code = KW_LIM_OK;
      lay = SIDE; sl = "SET"; ss = "again"; sideCode = U_LIM_AGAIN;
    } else if (deep && !miss && !none && !man && !off && !check) {      // przejscie glebsze niz granica maszyny: START odmowi, jedno dotkniecie to naprawia
      kwDeepText(s, dp, big, sizeof(big));
      fg = P->warn;
      kwDia(a, sizeof(a), dp.face ? dp.limDu : s.passLimDu[s.alu ? 1 : 0], s.measure);
      snprintf(small, sizeof(small), "limit %s%s %s", dp.face ? "" : "Ø ", a, dp.face ? (s.measure ? "in" : "mm") : s.alu ? "aluminium" : "steel");
      if (dp.once) { mc = P->bg; mf = P->unset; snprintf(ml, sizeof(ml), "TOO DEEP"); snprintf(ms, sizeof(ms), "%s", s.pbp ? "choose less" : "take less: measure again"); code = 0; }
      else if (dp.peckDu > 0) { kwDia(a, sizeof(a), dp.peckDu, s.measure); snprintf(ml, sizeof(ml), "PECK EVERY %s", a); snprintf(ms, sizeof(ms), "then START"); mc = P->act; code = KW_DEEP_OK; }
      else {
        kwDia(b, sizeof(b), deepEach(s, (double) j.depth, dp.need, dp.face), s.measure);
        snprintf(ml, sizeof(ml), "%d PASSES", dp.need); snprintf(ms, sizeof(ms), "%s%s%s each, then START", dp.face ? "" : "Ø ", b, dp.face ? (s.measure ? " in" : " mm") : ""); mc = P->act; code = KW_DEEP_OK;
      }
      lay = SIDE; sl = "LIMIT"; ss = "change"; sideCode = U_SETTINGS;
    } else {
      if (man) { mc = P->bg; mf = P->unset; snprintf(ms, sizeof(ms), "set SPINDLE to ELS"); }
      else if (miss || off) { mc = P->bg; mf = P->unset; snprintf(ms, sizeof(ms), "%s", miss ? "set all sizes first" : "press RESET first"); if (miss) code = 0; }
      else if (need) { mc = P->bg; mf = P->unset; code = 0; snprintf(ms, sizeof(ms), "choose how much first"); }
      else if (check) snprintf(ms, sizeof(ms), prog ? s.progToolIn ? "cuts now" : s.progPause ? "goes to the pause" : "press again to run" : "moves now");
      else if (prog && (s.progToolIn || s.progPause) && !s.progChuck) snprintf(ms, sizeof(ms), "%s", s.progToolIn ? "cuts now" : "goes to the pause");      // the first pause: what the next START does
      else if (pm || prog) snprintf(ms, sizeof(ms), "1st press: check, 2nd: run");
      else snprintf(ms, sizeof(ms), "%s", s.mode == 1 ? (s.duprDu >= 0 ? "feeds to the centre" : "feeds outward") : s.duprDu >= 0 ? "feeds to the chuck" : s.mode == 0 ? "feeds to the tailstock" : "");
      bool plain = !prompt[0] || !strcmp(prompt, "Ready") || (s.done == 2 && begins(prompt, "One pass")) || (pbq && (begins(prompt, "Next pass") || begins(prompt, "Last pass")));
      snprintf(big, sizeof(big), "%s", plain ? "Ready" : prompt);
      if (off && !miss && !s.note && begins(prompt, "Spindle off")) { snprintf(big, sizeof(big), "Press RESET"); plain = false; }
      if (man && !s.note) { snprintf(big, sizeof(big), "Set SPINDLE to ELS"); fg = P->warn; }
      if (s.note || s.promptKind == KW_P_WARN || (check && !off)) fg = P->warn;
      if (s.kbdToPi || s.note) small[0] = 0;
      else if (prog && check && !off) {      // drugie nacisniecie: program sam wlaczy wrzeciono
        char rn[40];
        snprintf(rn, sizeof(rn), "Run %s?", s.gcodeName);
        if (kwTextW(KW_F_M, rn) > 276) snprintf(rn, sizeof(rn), "Run it?");
        const char* pid = s.progId ? s.progId : "";
        if (s.progToolIn) { snprintf(big, sizeof(big), "%s %s is in: it cuts now", rn, pid); if (s.progNeedsSpindle) { if (s.progRpm > 0) snprintf(small, sizeof(small), "the chuck will turn at %d", s.progRpm); else snprintf(small, sizeof(small), "no speed: use SPEED knob"); } }
        else if (s.progPause) { if (pid[0]) snprintf(big, sizeof(big), "%s START asks for %s", rn, pid); else snprintf(big, sizeof(big), "%s START goes to the pause", rn); snprintf(small, sizeof(small), "the chuck stays off"); }
        else if (!s.progNeedsSpindle) { snprintf(small, sizeof(small), "is the way clear?"); snprintf(big, sizeof(big), "%s", rn); }
        else if (s.progRpm > 0) snprintf(big, sizeof(big), "%s The chuck will turn at %d", rn, s.progRpm);
        else snprintf(big, sizeof(big), "No speed in the program: use SPEED knob");
      }
      else if (prog) snprintf(small, sizeof(small), "%s", man ? "this program needs the spindle" : off ? "the machine is off" : "G-code from the big screen");
      else if (off && begins(prompt, "Spindle off")) snprintf(small, sizeof(small), "the spindle is off");
      else if (pm && j.all) {
        long each = passDepth(s, j), deep = s.mode == 5 || (s.mode == 4 && !s.aux) ? 10000 : 15000;
        kwFmtLen(a, sizeof(a), s.mode == 5 ? each : 2 * each, s.measure, 2);      // na srednicy; Face w mm
        if (pbq && !check) {      // co zrobi nastepne przejscie
          snprintf(small, sizeof(small), s.pbpLast ? "last pass" : "pass %d", s.pbpN + 1);
          if (plain && need) { snprintf(big, sizeof(big), "How much now?"); fg = P->ask; }
          else if (plain && s.pbpHasNext) {
            kwDia(a, sizeof(a), labs(s.pbpNextDu - s.pbpAtDu), s.measure); kwDia(b, sizeof(b), s.pbpNextDu, s.measure);
            snprintf(big, sizeof(big), s.mode == 5 ? "%s off, to Z %s" : s.mode == 7 ? "Ø %s deeper, to Ø %s" : "Ø %s off, to Ø %s", a, b);
          }
        } else if (pbq) snprintf(small, sizeof(small), "is the way clear?");
        else if (s.done == 2) {
          if (s.takeDu > 0) { num(b, sizeof(b), s.takeDu, s.measure); snprintf(small, sizeof(small), "%s to take off the Ø", b); } else snprintf(small, sizeof(small), "same size again");
          if (plain) snprintf(big, sizeof(big), "One pass left");
        } else if (check) snprintf(small, sizeof(small), "is the way clear?");
        else if (s.mode == 6 && s.cutoff) {
          num(a, sizeof(a), s.partLenDu, s.measure); snprintf(small, sizeof(small), "part %s long", a);
          if (plain) { about(big, sizeof(big), cutTime(s, j, 1, j.len)); if (!big[0]) snprintf(big, sizeof(big), "Ready"); }
        }
        else {
          if (s.mode == 7) { kwFmtLen(a, sizeof(a), 2 * lround(j.depth * (1 - passLeft(s, j, 1))), s.measure, 2); snprintf(small, sizeof(small), "%d passes, first Ø %s", s.passes, a); if (s.starts > 1) snprintf(small, sizeof(small), "%d passes x %d starts", s.passes, s.starts); }
          else if (s.mode == 5) snprintf(small, sizeof(small), "%d %s, %s %s each", s.passes, s.passes == 1 ? "pass" : "passes", a, s.measure ? "inch" : "mm");
          else snprintf(small, sizeof(small), "%d %s, Ø %s each", s.passes, s.passes == 1 ? "pass" : "passes", a);
          bool shortRun = s.mode == 7 && s.duprDu > 0 && j.v[0] <= 0 && j.v[0] > -2 * leadDu(s);
          Cone cone = coneOf(s, j);
          bool early = s.mode == 3 && cone.early;
          if (plain) {
            about(big, sizeof(big), cutTime(s, j, 0, 0));
            if (!big[0]) snprintf(big, sizeof(big), "Ready");
            if (s.mode != 7 && s.mode != 6 && each > deep) { snprintf(big, sizeof(big), "Deep cut: more passes?"); fg = P->warn; }
            else if (shortRun) { kwFmtLen(a, sizeof(a), 2 * leadDu(s), s.measure, 1); snprintf(small, sizeof(small), "start Z is too close"); snprintf(big, sizeof(big), "%s off the face", a); fg = P->warn; }
            else if (early) { num(a, sizeof(a), j.v[0] + lround(cone.len), s.measure); snprintf(small, sizeof(small), "%s at Z %s", s.aux ? "reaches the bar" : "reaches the hole", a); }
          }
        }
      } else if (!pm) { if (plain) snprintf(big, sizeof(big), "%s", s.spinManual ? "SPEED drives the spindle" : "Ready to feed"); }
      if (lim) {}
      else if (pbq && !check) { xl = "ALL PASSES"; xs = "the rest in one go"; xc = KW_PBP_KEY; }
      else if (check && !miss) { lay = SIDE; sl = "NO"; ss = "cancel"; sideCode = K_OFF; }
      else if ((s.x.hasStopA || s.x.hasStopB || s.z.hasStopA || s.z.hasStopB) && !prog) { lay = SIDE; sl = "CLEAR"; ss = "sizes"; sideCode = KW_FIELD_CLEAR; }
    }
  }

  const uint32_t as = lay + 1 + 10 * foot_ + 20 * (xc != 0) + 40 * s.awayTrip + 80 * (m_.m0 != 0);
  if (actSig_ != as) {
    if (!full_ && foot_ && m_.m0) fill(8, AY, 400, AH, P->bg);
    else if (!full_) fill(8, pic_ ? IY : AY, 400, pic_ ? H - M - IY : AH, P->bg);
    cache_[41] = cache_[42] = cache_[43] = cache_[44] = cache_[45] = 0;
    if (foot_ && !m_.m0) fill(8, IY - 2, 400, 2, P->bg);
    cache_[47] = cache_[48] = 0;
    actSig_ = as;
  }
  // START obok STOP pojawia sie sam (pauza): przez chwile nie reaguje, zeby palec idacy do STOP nie ruszyl noza
  const bool again = lay == HOLD || (lay == TAPPING && s.on && s.hold == 2);
  if (again != startShown_) { startShown_ = again; startAt_ = now_; }
  if (s.startNo && s.startNo[0] && !s.on && !s.alarm && code == K_ON && mc == P->go) { mc = P->bg; mf = P->unset; code = 0; snprintf(ms, sizeof(ms), "%s", s.startNo); }      // the matrix: START is refused, the reason is on the button
  if (mc == P->bg) { hit(RX, AY, RW, AH, code, 40); char d[140]; snprintf(d, sizeof(d), "g%s|%s", ml, ms); if (dirty(40, fnv(d))) { ring(RX, AY, RW, AH, P->line, P->bg); put(RX + 8, AY + 9, RW - 16, 46, KW_F_L, mf, P->bg, 1, ml); put(RX + 8, AY + 57, RW - 16, 26, KW_F_S, P->lab, P->bg, 1, ms); } }
  else mainButton(40, RX, RW, mc, mf, ml, ms, mb, code);
  if (lay == SIDE) button(41, 304, AY, 104, AH, P->touch, P->txt, KW_F_M, sl, ss, sideCode);
  const int IH = foot_ ? 98 : pic_ ? H - M - IY : AH;
  if (foot_) {                  // zawsze w tym samym miejscu: TOOL AWAY, a po odjezdzie BACK TO CUT
    const bool back = s.awayOn && !s.awayTrip, asked = s.awayAsk || (back && s.setupIndex > 0);
    char bs[40];
    if (back && prog) snprintf(bs, sizeof(bs), "asks first");
    else if (back && s.done == 1) snprintf(bs, sizeof(bs), "nothing left to cut");
    else if (back && s.pbp) snprintf(bs, sizeof(bs), "next: pass %d", s.pbpN + 1);
    else if (back) snprintf(bs, sizeof(bs), "pass %d of %d", s.awayOp, s.mode == 6 && s.cutoff ? s.passes : passCount(s));
    else snprintf(bs, sizeof(bs), "%s", s.on && s.hold != 2 ? "stops the cut" : "to measure");
    if (asked) snprintf(bs, sizeof(bs), "tap to cancel");
    if (s.awayTrip || !s.awayCan) dead(47, 8, AY, 184, AH, KW_F_M, "TOOL AWAY", "on the way");
    else button(47, 8, AY, 184, AH, asked ? P->txt : P->touch, asked ? P->bg : P->txt, KW_F_M, back ? "BACK TO CUT" : "TOOL AWAY", bs, KW_AWAY);
    if (xc && lay == WIDE) button(48, 200, AY, 208, AH, P->touch, P->txt, KW_F_M, xl, xs, xc);
  }
  if (lay == TAPPING) {
    bool off = offNow(s) || s.spinManual, out = !(s.on && s.tapPhase == 3) && code != KW_TAP_OUT;
    if (again) button(44, 8, AY, 180, AH, off ? P->touch : P->go, off ? P->lab : P->on, KW_F_L, "START", off ? "first RESET" : "continue", K_ON); else if (dirty(44, 7)) fill(8, AY, 180, AH, P->bg);
    if (out) button(45, 196, AY, 184, AH, P->touch, P->txt, KW_F_M, "BACK OUT", "take the tool out", KW_TAP_OUT); else if (dirty(45, 7)) fill(196, AY, 184, AH, P->bg);
    info(400, AY - IY, small, big, fg, 0, 0);
  } else if (lay == HOLD) {                     // START szeroki, ale 36 px od STOP
    bool off = offNow(s) && s.awayAsk != 1 && (!prog || s.awayOn || begins(prompt, "Spindle") || begins(prompt, "Set F"));
    button(44, foot_ ? 200 : pic_ ? 8 : 184, AY, foot_ ? 180 : pic_ ? 372 : 196, AH, off ? P->touch : P->go, off ? P->lab : P->on, KW_F_L, "START", off ? "first RESET" : s.awayAsk ? "moves now" : s.awayOn ? "back, asks first" : "continue", K_ON);
    if (foot_ && m_.m0) return;           // polecenie jest w duzej ramce u gory
    if (foot_ && (!pm || s.awayAsk)) { info(400, 98, small, big, fg, 0, 0); return; }
    if (pic_) info(400, 76, small, big, fg, 0, 0); else info(168, AH, small, big, fg, 0, pm ? -1 : 0);
    if (pm) { if (pic_) progress(s, 16, 360, 364, 12, P->warn); else progress(s, 16, AY + 78, 156, 8, P->warn); }
  } else if (s.on && foot_) {
    info(400, 98, small, big, fg, 0, 0);
    if (pm && !s.awayTrip) progress(s, 200, 412, 200, 32, s.hold ? P->warn : P->go);
  } else if (s.on && pm) {
    info(400, pic_ ? 120 : AH, small, big, fg, 0, pic_ ? 0 : -1);
    if (pic_) progress(s, 16, 412, 384, 32, s.hold ? P->warn : P->go); else progress(s, 16, AY + 68, 384, 20, s.hold ? P->warn : P->go);
  } else info(lay == SIDE && !foot_ ? 288 : 400, IH, small, big, fg, n, of);
}

// ================================================================ piktogram
// Maly nieruchomy schemat, 400 x 120: uchwyt z lewej, os u gory, noz pod czescia (strona operatora). Ksztalt jest staly dla trybu i strony,
// nie jest w skali i nic sie w nim nie rusza (ruch pokazuje duzy ekran). Swieci najwyzej jeden wymiar: ten, o ktory pyta ekran
// (bursztyn = ten jest za granica maszyny).
static const int CL = 84, RO = 152, FACE = 336;     // os, Ø preta, czolo

void KwUi::arrowV(int x, int y1, int y2, uint16_t c) {
  int s = y2 > y1 ? 1 : -1, a = s > 0 ? y1 : y2 + 10;
  fill(x - 10, s > 0 ? y1 : y2, 21, abs(y2 - y1), P->well);          // ciemne tlo: niebieski na metalu jest nieczytelny
  fill(x - 2, a, 5, abs(y2 - y1) - 10, c);
  for (int i = 0; i < 6; i++) fill(x - 1 - i, s > 0 ? y2 - 2 * i - 2 : y2 + 2 * i, 2 * i + 3, 2, c);
}
void KwUi::arrowH(int x1, int x2, int y, uint16_t c) {
  int s = x2 > x1 ? 1 : -1;
  fill(s > 0 ? x1 : x2 + 10, y - 2, abs(x2 - x1) - 10, 5, c);
  for (int i = 0; i < 6; i++) fill(s > 0 ? x2 - 2 * i - 2 : x2 + 2 * i, y - 1 - i, 2, 2 * i + 3, c);
}

// plytka ostrzem w (x, y): 1 = nozowa 55 stopni, 2 = przecinak, 3 = gwint 60 stopni. in: noz w otworze, ostrze w dol
void KwUi::cutter(int kind, int x, int y, bool in) {
  auto r = [&](int dx, int dy, int ww, int h, uint16_t c) { fill(x + dx, in ? y - dy - h : y + dy, ww, h, c); };
  if (in) r(6, 14, 400 - x, 10, P->hold); else r(kind == 1 ? 3 : -13, 16, 27, 20, P->hold);
  if (kind == 2) r(-6, 0, 13, 16, P->tool);
  else if (kind == 3) for (int i = 0; i < 9; i++) r(-1 - i, 2 * i, 2 * i + 3, 2, P->tool);
  else { for (int i = 0; i < 7; i++) r(idiv(i, 3), 2 * i, 4 + 3 * i - idiv(i, 3), 2, P->tool); r(2, 14, 22, in ? 4 : 6, P->tool); }
}

void KwUi::drawSketch(const KwUiState& s) {
  Job j = job(s);
  Over ov = overLimit(s);
  const bool in = insideNow(s), cut = s.mode == 6 && s.cutoff, ch = isChamfer(s), touch = askZero(s), away = s.duprDu < 0;
  int f = !j.pm || s.on || s.alarm || s.kbdToPi || s.done == 1 ? 0 : touch ? j.ro[2] : ov.f ? ov.f : j.step;
  const uint16_t A = ov.f && !touch ? P->warn : P->ask;
  char d[64];
  snprintf(d, sizeof(d), "%d%d%d%d%d%d|%d|%u", s.mode, in, cut, ch, touch, j.pm ? false : away, f, A);
  if (!dirty(22, fnv(d))) return;

  // xF, xE: poczatek i koniec ciecia; yS: Ø przed cieciem, yE: koncowa, yB: drugi koniec stozka
  bool isEnd = f == j.ro[3];
  int xF = FACE, xE = 150, yS = in ? CL + 26 : RO, yE = in ? CL + 46 : CL + 40, yB = yE;
  if (s.mode == 3) { yE = in ? CL + 54 : CL + 26; yB = in ? CL + 30 : RO - 6; }
  if (ch) { xE = FACE - 34; yE = in ? yS + 34 : RO - 34; yB = yS; }
  if (s.mode == 5) { xE = FACE - 32; yE = CL + (isEnd ? 26 : 0); }
  if (s.mode == 6) { xE = 196; xF = 222; if (!in) yE = CL + 28; }
  if (cut) { xF = 214; yE = CL + (isEnd ? 26 : 0); }

  fill(8, BY, 400, 120, P->well);
  fill(8, CL, 44, 100, P->chuck); fill(52, RO, 34, 24, P->chuck); fill(52, RO, 34, 2, P->line);
  for (int b = 0; b < 4; b++) fill(52, CL + b * 17, FACE - 52, 17, P->steel[b + 1]);
  if (in) fill(100, CL, FACE - 100, yS - CL, P->well);
  if (s.mode == 13) {                        // gwintownik z konika w otworze
    fill(196, CL, FACE - 196, 16, P->well);
    for (int x = 196; x + 12 <= FACE; x += 12) fill(x, CL + 16, 7, 4, P->well);
    fill(262, CL, 60, 14, P->tool);
    for (int i = 0; i < 5; i++) fill(262 + i * 12, CL + 14, 7, 4, P->tool);
    for (int i = 0; i < 4; i++) fill(254 + 2 * i, CL, 2, 8 + i, P->tool);
    fill(322, CL, 40, 9, P->hold);
    fill(362, CL, 14, 30, P->chuck); fill(376, CL, 32, 44, P->chuck);
  } else if (s.mode == 7) {
    uint16_t c = f == KW_FD_THREAD ? A : P->well;
    for (int x = xE; x + 20 <= FACE; x += 22) for (int i = 0; i < 4; i++) fill(x + 2 * i, in ? yS + i * 3 : yS - 3 - i * 3, 19 - 4 * i, 3, c);
  } else if (s.mode == 3) {                  // stozek: poziome paski az do linii stozka
    int lo = in ? yB : yE, hi = in ? yE : yB;
    for (int y = lo; y < hi; y += 3) { int x = xE + idiv((FACE - xE) * abs(y + 1 - yB), hi - lo); fill(x, y, FACE - x, hi - y < 3 ? hi - y : 3, P->cut); }
    fill(xE, in ? yS : yB, FACE - xE, abs(yS - yB), P->cut);
    for (int i = -1; i < 2; i++) out("line %d,%d,%d,%d,%u", FACE - 1, yE + i, xE, yB + i, f == KW_FD_RATIO ? A : P->cutLine);
  } else if (j.pm) {
    if (cut) for (int b = 0; b < 4; b++) fill(xF, CL + b * 17, FACE - xF, 17, P->steel[b]);      // ta czesc odpadnie: jasniejsza
    fill(xE, in ? yS : yE, xF - xE, abs(yS - yE), P->cut);
  } else if (s.mode == 1) {                  // posuw w X
    cutter(1, FACE - 40, RO + 2, false);
    if (away) arrowV(FACE + 26, 100, 178, P->go); else arrowV(FACE + 26, 178, 100, P->go);
  } else {
    cutter(1, 226, RO + 2, false);
    if (away) arrowH(272, 372, 174, P->go); else arrowH(212, 112, 174, P->go);
  }
  for (int x = 20; x < 400; x += 48) fill(x, CL - 1, x + 38 > 400 ? 400 - x : 38, 1, P->lab);      // os

  if (!f) return;
  if (f == KW_FD_START) {
    fill(FACE + 17, CL, 3, yS - CL, A); fill(FACE, yS - 1, 18, 3, A);
    cutter(s.mode == 7 ? 3 : 1, FACE + 18, in ? yS - 4 : yS + 4, in);
    out("cirs %d,%d,7,%u", FACE + 18, yS, A);
  } else if (f == KW_FD_BLADE) { arrowH(xE - 60, xE, 172, A); arrowH(xF + 60, xF, 172, A); }
  else if (f == KW_FD_PARTLEN || f == j.ro[1] || f == j.ro[0]) {      // Z: od czola do linii
    bool start = f == j.ro[0] && f != j.ro[1] && !cut;
    int x = f == KW_FD_PARTLEN ? xF : start ? FACE + 44 : xE;
    fill(x - 1, start ? CL + 8 : in ? CL + 2 : yE, 3, 184 - (start ? CL + 8 : in ? CL + 2 : yE), A);
    fill(FACE, RO, 1, 34, P->line);
    arrowH(FACE + 1, start ? x - 1 : x + 2, 172, A);
  } else if (f != KW_FD_THREAD && f != KW_FD_RATIO) {      // Ø: strzalka od osi
    int y = f == j.ro[2] ? yS : f == KW_FD_THICK ? yB : yE, x = in ? 122 : 116;
    if (f == KW_FD_THICK) x = xE;
    else if (isEnd) x = s.mode == 3 ? FACE - 11 : s.mode == 5 ? xE - 14 : s.mode == 6 ? xE - 22 : 242;
    arrowV(x, CL, y, A);
    if (touch) cutter(s.mode == 6 ? 2 : s.mode == 7 ? 3 : 1, 250, in ? yS - 1 : yS + 1, in);
  }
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
static const IcoRect ICO[13][6] = {
  {{0, 0, 42, 34, 1}, {20, 22, 22, 12, 2}, {46, 24, 10, 14, 3}, {0, 0, 0, 0, 0}},                                            // TURN
  {{0, 0, 42, 40, 1}, {8, 0, 34, 14, 4}, {20, 14, 22, 10, 2}, {44, 4, 16, 6, 3}, {38, 4, 6, 12, 3}, {0, 0, 0, 0, 0}},         // BORE
  {{0, 0, 42, 34, 1}, {32, 0, 10, 34, 2}, {44, 28, 10, 14, 3}, {0, 0, 0, 0, 0}},                                             // FACE
  {{0, 0, 54, 30, 1}, {24, 16, 10, 14, 4}, {26, 18, 6, 26, 3}, {0, 0, 0, 0, 0}},                                             // GROOVE
  {{0, 0, 24, 34, 1}, {33, 0, 21, 34, 2}, {25, 4, 7, 40, 3}, {0, 0, 0, 0, 0}},                                               // CUTOFF
  {{0, 0, 46, 26, 1}, {12, 26, 5, 6, 1}, {21, 26, 5, 6, 1}, {30, 26, 5, 6, 1}, {39, 26, 5, 6, 1}, {48, 34, 8, 10, 3}},       // THREAD
  {{0, 0, 18, 34, 1}, {18, 0, 9, 28, 1}, {27, 0, 9, 22, 1}, {36, 0, 9, 16, 1}, {45, 0, 9, 10, 1}, {40, 26, 10, 14, 3}},      // TAPER
  {{0, 0, 40, 34, 1}, {40, 0, 4, 30, 1}, {44, 0, 4, 26, 1}, {48, 0, 4, 22, 1}, {50, 32, 10, 12, 3}, {0, 0, 0, 0, 0}},        // CHAMFER
  {{0, 0, 54, 24, 1}, {14, 34, 34, 4, 3}, {10, 32, 6, 8, 3}, {0, 0, 0, 0, 0}},                                               // FEED
  {{0, 0, 40, 34, 1}, {49, 10, 4, 28, 3}, {47, 6, 8, 6, 3}, {0, 0, 0, 0, 0}},                                                // FEED X
  {{0, 2, 40, 5, 2}, {0, 13, 52, 5, 2}, {0, 24, 32, 5, 2}, {0, 35, 46, 5, 2}, {0, 0, 0, 0, 0}},                              // PROGRAM
  {{4, 16, 10, 10, 2}, {24, 16, 10, 10, 2}, {44, 16, 10, 10, 2}, {0, 0, 0, 0, 0}},                                           // MORE
  {{0, 4, 34, 36, 1}, {14, 17, 20, 10, 4}, {20, 18, 22, 8, 3}, {42, 20, 8, 4, 1}, {50, 12, 10, 20, 1}, {0, 0, 0, 0, 0}},        // TAP
};

void KwUi::drawModes(const KwUiState& s) {
  static const int codes[13] = {K_MODE_GEARS, K_MODE_XGEAR, K_MODE_ASYNC, K_MODE_CONE, K_MODE_TURN, K_MODE_FACE,
                                K_MODE_CUT, K_MODE_THREAD, K_MODE_ELLIPSE, K_MODE_GCODE, K_MODE_Y, K_MODE_JOYSTICK, K_MODE_SLOT};
  struct E { const char* l; const char* sub; int code; int ico; bool cur; };
  E e[12];
  int n = 0;
  if (m_.more) {                // rzadkie; ELLIPSE, ASYNC, Y tylko gdy sa wlasnie wlaczone
    e[n++] = {kwModeName(1), kwModeHint(1), codes[1], 9, s.mode == 1};
    e[n++] = {kwModeName(12), kwModeHint(12), codes[12], -1, s.mode == 12};
    if (s.mode == 2 || s.mode == 8 || s.mode == 10 || s.mode == 11) e[n++] = {kwModeName(s.mode), kwModeHint(s.mode), codes[s.mode], -1, true};
  } else {
    bool ch = isChamfer(s);
    e[n++] = {"TURN", "outside Ø", K_MODE_TURN, 0, s.mode == 4 && s.aux};
    e[n++] = {"BORE", "inside Ø", U_BORE, 1, s.mode == 4 && !s.aux};
    e[n++] = {"FACE", kwModeHint(5), codes[5], 2, s.mode == 5};
    e[n++] = {"GROOVE", "in the Ø", codes[6], 3, s.mode == 6 && !s.cutoff};
    e[n++] = {"CUTOFF", "part off", KW_CUTOFF, 4, s.mode == 6 && s.cutoff};
    e[n++] = {"THREAD", kwModeHint(7), codes[7], 5, s.mode == 7};
    e[n++] = {"TAP / DIE", "in the tailstock", KW_TAP, 12, s.mode == 13};
    e[n++] = {"TAPER", kwModeHint(3), codes[3], 6, s.mode == 3 && !ch};
    e[n++] = {"CHAMFER", "45° edge", U_CHAMFER, 7, ch};
    e[n++] = {"FEED", kwModeHint(0), codes[0], 8, s.mode == 0};
    e[n++] = {"PROGRAM", kwModeHint(9), codes[9], 10, s.mode == 9};
    e[n++] = {"MORE", "FEED X, SLOT", U_MORE, 11, s.mode == 1 || s.mode == 2 || s.mode == 8 || (s.mode > 9 && s.mode != 13)};
  }
  header(m_.more ? "Rarely used" : "What do you want to do?", m_.more ? 600 : 370, m_.more ? (int) U_MODES : 0);
  if (!m_.more) button(49, 392, M, 242, 72, P->touch, askLimits(s) ? P->warn : P->txt, KW_F_M, "ZEROS & LIMITS", "", U_LIMITS);
  for (int i = 0; i < n; i++) {
    const int x = M + (i % 3) * 264, y = LY + idiv(i, 3) * LS, slot = 52 + i;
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
  bool thr = s.mode == 7 || s.mode == 13;
  int tab = thr ? (m_.pickTab == 2 ? 2 : 1) : 0;
  if (thr) {
    const int w = 124, d = 132;
    for (int i = 1; i < 3; i++) button(50 + i, M + (i - 1) * d, M, w, 72, tab == i ? P->txt : P->touch, tab == i ? P->bg : P->txt, KW_F_M, i == 1 ? "METRIC" : "INCH, G", "", i == 1 ? U_TAB_METRIC : U_TAB_INCH);
    button(53, M + 2 * d, M, w, 72, m_.pickLeft ? P->txt : P->touch, m_.pickLeft ? P->bg : P->txt, KW_F_M, m_.pickLeft ? "LEFT" : "RIGHT", "hand", U_PICK_HAND);
    char st[16];
    snprintf(st, sizeof(st), s.starts > 1 ? "%d starts" : "1 start", s.starts);
    if (s.mode == 7) button(49, M + 3 * d, M, w, 72, s.starts > 1 ? P->txt : P->touch, s.starts > 1 ? P->bg : P->txt, KW_F_M, st, "1 to 4", K_MULTISTART);
    button(54, M + 4 * d, M, w, 72, P->touch, P->txt, KW_F_M, "TYPE", "the pitch", U_FIELD + KW_FD_FEED);
    button(55, M + 5 * d, M, w, 72, P->touch, P->txt, KW_F_M, "BACK", "", U_MAIN);
  } else header("Which feed?", 600, 0);
  int from = tab == 0 ? 0 : tab == 1 ? KW_PICK_FEEDS : KW_PICK_FEEDS + KW_PICK_METRIC, cnt = tab == 0 ? KW_PICK_FEEDS : KW_PICK_METRIC;
  for (int i = 0; i < cnt; i++) {
    const KwPick& q = kwPicks[from + i];
    bool cur = q.du == labs(s.duprDu) && (q.diaDu == 0 ? true : s.pick == from + i);
    button(56 + i, M + (i % 4) * 198, LY + idiv(i, 4) * LS, 190, LH, cur ? P->txt : P->touch, cur ? P->bg : P->txt, KW_F_L, q.label, q.sub, KW_PICK + (q.diaDu && m_.pickLeft ? 100 : 0) + from + i);
  }
  if (tab == 0) button(68, M, LY + 3 * LS, W - 2 * M, LH, P->touch, P->txt, KW_F_M, "ANOTHER FEED", "type it", U_FIELD + KW_FD_FEED);
}

void KwUi::drawProgs(const KwUiState& s) {
  int pages = idiv(s.progCount + 7, 8);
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
    if (idx < s.progCount) button(52 + i, M + (i % 2) * 396, LY + idiv(i, 2) * LS, 388, LH, cur ? P->txt : P->touch, cur ? P->bg : P->txt, KW_F_M, nm ? nm : "...", "", nm ? KW_PROG + idx : 0);
  }
}

void KwUi::drawSettings(const KwUiState& s) {
  header("Menu", 600, 0);
  char v[48], b[24], c[24];
  const int w = 388, x2 = M + 396, ls = 78, lh = 76;      // pieciu wierszom brakowalo miejsca przy LS 98
  cell(52, M, LY, w, lh, "units", s.measure == 0 ? "mm" : "inch", KW_F_M, ST_LIVE, K_MEASURE);
  cell(54, x2, LY, w, lh, "screen", m_.light ? "light" : "dark", KW_F_M, ST_LIVE, KW_THEME);
  cell(56, M, LY + ls, w, lh, "thread insert", s.sharp ? "sharp 60° tip" : "full profile", KW_F_M, ST_LIVE, KW_INSERT);
  if (s.finishDu > 0) { kwDia(b, sizeof(b), 2 * s.finishDu, s.measure); kwDia(c, sizeof(c), s.finishDu, s.measure); snprintf(v, sizeof(v), "Ø %s, Face %s %s", b, c, s.measure ? "in" : "mm"); } else snprintf(v, sizeof(v), "same as the others");
  cell(58, x2, LY + ls, w, lh, "last pass", v, KW_F_M, ST_LIVE, KW_FINISH);
  snprintf(v, sizeof(v), "network, firmware %s", s.fw ? s.fw : "");
  cell(60, M, LY + 2 * ls, w, lh, v, s.ip && s.ip[0] ? s.ip : "no network", KW_F_M, ST_LIVE, 0);
  cell(62, x2, LY + 2 * ls, w, lh, "big screen", s.piConnected ? "connected" : "not connected", KW_F_M, ST_LIVE, 0);
  cell(64, M, LY + 3 * ls, w, lh, "scales", s.x.scale && s.z.scale ? "X and Z" : s.x.scale ? "X" : s.z.scale ? "Z" : "none", KW_F_M, ST_LIVE, U_SCALES);
  bool any = s.hasLim[0] || s.hasLim[1] || s.hasLim[2];
  cell(66, x2, LY + 3 * ls, w, lh, "zeros and limits", !any ? "no chuck limit" : s.limitsOk ? "set" : "still right?", KW_F_M, ST_LIVE, U_LIMITS);
  for (int i = 0; i < 2; i++) {      // bezpiecznik glebokosci: najwiecej Ø na jedno przejscie; Face: polowa, w mm
    kwDia(b, sizeof(b), s.passLimDu[i], s.measure); kwDia(c, sizeof(c), s.passLimDu[i] / 2, s.measure);
    snprintf(v, sizeof(v), "Ø %s, Face %s %s", b, c, s.measure ? "in" : "mm");
    cell(68 + 2 * i, i ? x2 : M, LY + 4 * ls, w, lh, i ? "pass limit, aluminium" : "pass limit, steel", v, KW_F_M, ST_LIVE, U_FIELD + KW_FD_PLIM + i);
  }
}

// linialy: jest / nie ma, impulsy na mm, kierunek, a na dole oba pomiary obok siebie, zeby od razu widziec zly kierunek i miare
void KwUi::drawScales(const KwUiState& s) {
  header("Scales", 600, U_SETTINGS);
  char v[48], b[24], c[24], lab[48];
  const int w = 256, x2 = 272, x3 = 536;
  for (int i = 0; i < 2; i++) {
    const KwAxisView& a = i ? s.z : s.x;
    const int y = LY + i * LS;
    cell(52 + 6 * i, M, y, w, LH, i ? "Z scale" : "X scale", a.scale ? "yes" : "no", KW_F_M, ST_LIVE, KW_SC_ON + i);
    turnText(v, sizeof(v), s.scMm[i]);
    cell(54 + 6 * i, x2, y, w, LH, "counts per mm", v, KW_F_M, ST_LIVE, U_FIELD + KW_FD_SC + i);
    cell(56 + 6 * i, x3, y, w, LH, "direction", s.scRev[i] ? "reversed" : "normal", KW_F_M, ST_LIVE, KW_SC_REV + i);
    v[0] = 0;
    if (a.scale) { num(b, sizeof(b), i ? a.scaleDu : 2 * labs(a.scaleDu), s.measure); snprintf(v, sizeof(v), i ? "%s" : "Ø %s", b); }
    num(c, sizeof(c), i ? a.posDu : 2 * labs(a.posDu), s.measure);
    if (a.scale && c[0] && strcmp(b, c)) snprintf(lab, sizeof(lab), i ? "Z scale, screen %s" : "X scale, screen Ø %s", c); else snprintf(lab, sizeof(lab), i ? "Z by the scale" : "X by the scale");
    cell(70 + 2 * i, i ? x2 : M, LY + 3 * LS, w, LH, lab, v, KW_F_M, ST_LIVE, 0);
  }
  cell(74, x3, LY + 3 * LS, w, LH, "half nut", s.scNut ? "I use it" : "stays closed", KW_F_M, ST_LIVE, KW_SC_NUT);
  cell(64, M, LY + 2 * LS, w, LH, "X and Z servo off", s.scSep ? "separately" : "together", KW_F_M, ST_LIVE, KW_SC_SEP);
  kwDia(b, sizeof(b), s.scLimDu, s.measure); kwDia(c, sizeof(c), 2 * s.scLimDu, s.measure);
  snprintf(v, sizeof(v), "Z %s, Ø %s %s", b, c, s.measure ? "in" : "mm");
  cell(66, x2, LY + 2 * LS, w, LH, "stop when off by", v, KW_F_M, ST_LIVE, U_FIELD + KW_FD_SC + 2);
  snprintf(v, sizeof(v), "%d ms", s.scWait);
  cell(68, x3, LY + 2 * LS, w, LH, "servo wait", v, KW_F_M, ST_LIVE, U_FIELD + KW_FD_SC + 3);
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
  for (int i = 0; i < 12; i++) button(80 + i, M + (i % 3) * 126, LY + idiv(i, 3) * LS, 118, LH, P->touch, P->txt, i == 9 ? KW_F_M : KW_F_L, keys[i], "", codes[i]);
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
    button(67 + i, EX + (i % 4) * 100, LY + LS + idiv(i, 4) * LS, 96, LH, cur ? P->txt : P->touch, cur ? P->bg : P->txt, KW_F_M, kwTapers[i].label, kwTapers[i].sub, KW_TAPER + i);
  }
}

void KwUi::drawField(const KwUiState& s) {
  int f = m_.field;
  const int y1 = LY + LS, y2 = LY + 2 * LS, y3 = LY + 3 * LS;
  char t[48], v[40] = "", sub[64], lab[64], pos[32];
  bool on = s.numActive;
  Job j = job(s);
  snprintf(t, sizeof(t), "%s", f == KW_FD_TAKE ? "How much now?" : f == KW_FD_ZIS ? "Where is the tool in Z?" : kwFieldName(s, f));
  cap(t);
  if (f == KW_FD_MEAS || f == KW_FD_ZIS || f == KW_FD_PASSES || f == KW_FD_FEED || f >= KW_FD_TAKE || f < 0 || (f >= KW_FD_LIM && f <= KW_FD_PARKZ)) {
    if (f < 0) {
      if (f == KW_FD_TAPR) snprintf(v, sizeof(v), "%d", s.tapRpm); else if (f == KW_FD_TAPL) { if (s.tapLenDu > 0) num(v, sizeof(v), s.tapLenDu, s.measure); } else turnText(v, sizeof(v), f == KW_FD_TAPF ? s.tapFwd : s.tapBack);
      snprintf(sub, sizeof(sub), "%s", f == KW_FD_TAPR ? "now, rpm" : f == KW_FD_TAPL ? (s.tapLenDu > 0 ? "now" : "now: until BACK OUT") : f == KW_FD_TAPB && !s.tapBack ? "now: never back" : "now, turns");
    }
    else if (f == KW_FD_TAKE) { if (s.pbpTakeDu > 0) kwDia(v, sizeof(v), s.pbpTakeDu, s.measure); snprintf(sub, sizeof(sub), "%s", s.mode == 5 ? (s.measure ? "next pass, inch in Z" : "next pass, mm in Z") : "next pass, off the Ø"); }
    else if (f == KW_FD_MEAS) { dia(v, sizeof(v), s.x.posDu, s.measure); snprintf(sub, sizeof(sub), "%s", canMeasure(s) ? "" : "now the screen says"); }
    else if (f == KW_FD_ZIS) { num(v, sizeof(v), s.z.posDu, s.measure); snprintf(sub, sizeof(sub), "now the screen says"); }
    else if (f >= KW_FD_LIM && f <= KW_FD_LIM + 2) {
      const int i = f - KW_FD_LIM;
      if (s.hasLim[i]) { if (i == 2) kwDia(v, sizeof(v), 2 * labs(s.limDu[2]), s.measure); else num(v, sizeof(v), i == 1 ? -s.limDu[1] : s.limDu[0], s.measure); }
      snprintf(sub, sizeof(sub), "%s", s.hasLim[i] ? "now" : i == 0 ? "Z of the jaws, from the face" : i == 1 ? "distance from the face" : "Ø the tool may reach");
    }
    else if (f == KW_FD_PARK) { if (s.parkOwn) kwDia(v, sizeof(v), 2 * labs(s.parkXDu), s.measure); snprintf(sub, sizeof(sub), "%s", s.parkOwn ? "now. Type the new Ø, then the distance" : "Ø of the place, then the distance"); }
    else if (f == KW_FD_PARKZ) { if (s.parkOwn) num(v, sizeof(v), -s.parkZDu, s.measure); snprintf(sub, sizeof(sub), "%s", "in front of the face"); }
    else if (f == KW_FD_PASSES) { snprintf(v, sizeof(v), "%d", s.passes); snprintf(sub, sizeof(sub), "now. Type another number"); }
    else if (f == KW_FD_SC || f == KW_FD_SC + 1) { turnText(v, sizeof(v), s.scMm[f - KW_FD_SC]); snprintf(sub, sizeof(sub), "now, counts per mm"); }
    else if (f == KW_FD_SC + 2) { kwDia(v, sizeof(v), s.scLimDu, s.measure); snprintf(sub, sizeof(sub), "now, in Z"); }
    else if (f == KW_FD_SC + 3) { snprintf(v, sizeof(v), "%d", s.scWait); snprintf(sub, sizeof(sub), "now, ms"); }
    else if (f >= KW_FD_PLIM) { kwDia(v, sizeof(v), s.passLimDu[f - KW_FD_PLIM], s.measure); snprintf(sub, sizeof(sub), "now, Ø per pass"); }
    else if (f >= KW_FD_BLADE) {
      long d = f == KW_FD_BLADE ? s.bladeDu : f == KW_FD_PARTLEN ? s.partLenDu : s.peckDu;
      if (d > 0) num(v, sizeof(v), d, s.measure);
      snprintf(sub, sizeof(sub), f == KW_FD_PARTLEN ? "now, from the face" : f == KW_FD_BLADE ? "now, the whole blade" : d > 0 ? "now, back out every" : "now: no pecking");
    }
    else { kwFmtPitch(v, sizeof(v), labs(s.duprDu), s.measure); snprintf(sub, sizeof(sub), s.measure ? "now, inch/rev" : "now, mm/rev"); }
    if (f == KW_FD_MEAS && cutMeasure(s)) {
      v[0] = 0; snprintf(sub, sizeof(sub), "Ø on the caliper");
      if (!canMeasure(s)) { num(pos, sizeof(pos), s.awayCutDu >= 0 ? s.awayCutDu : s.pbpAtDu, s.measure); snprintf(sub, sizeof(sub), "the ELS thinks Ø %s", pos); }
    }
    entry(s, t, sub, v, ST_ASK, f == KW_FD_PARKZ ? (int) KW_NUM_CANCEL : 0);
    const char* w = f == KW_FD_MEAS ? (cutMeasure(s) ? "the end Ø stays, X is corrected" : "sets X here") : f == KW_FD_ZIS ? "sets Z here" : f == KW_FD_PECK && !on ? "0 = cut in one go" : f == KW_FD_TAPL && !on ? "0 = until BACK OUT" : f == KW_FD_TAPB && !on ? "0 = never back" : "or # on the keypad";
    if (on) button(67, EX, y1, EW, LH, P->act, P->on, KW_F_L, f == KW_FD_PARK ? "NEXT" : "SET", f == KW_FD_PARK ? "then the distance in front of the face" : w, f >= KW_FD_LIM && f <= KW_FD_LIM + 2 ? KW_LIM_TYPE + f - KW_FD_LIM : f == KW_FD_PARK || f == KW_FD_PARKZ ? (int) KW_PARK_TYPE : f == KW_FD_MEAS ? (int) KW_MEASURED : f == KW_FD_ZIS ? (int) KW_ZIS : f == KW_FD_TAKE ? (int) KW_PBP_TAKE : f >= KW_FD_SC ? KW_SC + f - KW_FD_SC : f >= KW_FD_PLIM ? KW_PLIM + f - KW_FD_PLIM : KW_FIELD_SET + f);
    else if (f == KW_FD_PASSES && (s.mode == 4 || s.mode == 5 || s.mode == 7)) button(67, EX, y1, EW, LH, P->touch, P->txt, KW_F_M, "PASS BY PASS", "stops after each pass and asks how much", KW_PBP_KEY);
    else if (f >= KW_FD_LIM && f <= KW_FD_PARKZ) button(67, EX, y1, EW, LH, P->bg, P->unset, KW_F_M, "TYPE A NUMBER", "on the keypad", 0);
    else button(67, EX, y1, EW, LH, P->bg, P->unset, KW_F_M, "TYPE A NUMBER", f == KW_FD_PECK || f == KW_FD_TAPL || f == KW_FD_TAPB ? w : "here or on the keypad", 0);
    if (f == KW_FD_TAKE) {
      static const int quick[4] = {500, 1000, 2000, 5000};
      for (int i = 0; i < 4; i++) {
        const bool c = s.pbpTakeDu == quick[i];
        kwDia(lab, sizeof(lab), quick[i], s.measure);
        button(74 + i, EX + i * 101, y2, 93, LH, c ? P->txt : P->touch, c ? P->bg : P->txt, KW_F_M, lab, "", KW_PBP_QUICK + i);
      }
      button(68, EX, y3, EW, LH, P->touch, P->txt, KW_F_M, "ALL PASSES", "the rest in one go", KW_PBP_KEY);
    }
    if (f == KW_FD_PARTLEN && s.bladeDu > 0) {
      num(pos, sizeof(pos), s.z.posDu - (s.edgeTail ? 0 : s.bladeDu), s.measure); snprintf(lab, sizeof(lab), "%s from the face", pos);
      button(68, EX, y2, EW, LH, P->touch, P->txt, KW_F_M, "CUT HERE", lab, KW_FIELD_HERE + KW_FD_ZL);
    }
    if (f == KW_FD_TAPL) { text(70, EX, y2, EW, 26, KW_F_S, P->lab, P->bg, 0, "At this depth the spindle backs out by"); text(71, EX, y2 + 28, EW, 26, KW_F_S, P->lab, P->bg, 0, "itself, 2 turns past the start."); }
    if (f == KW_FD_TAPR) { text(70, EX, y2, EW, 26, KW_F_S, P->lab, P->bg, 0, "10 to 200. About 60 for M8 in steel."); text(71, EX, y2 + 28, EW, 26, KW_F_S, P->lab, P->bg, 0, "SPEED makes it 50 to 150 % while it runs."); }
    if (f == KW_FD_SC || f == KW_FD_SC + 1) { text(70, EX, y2, EW, 26, KW_F_S, P->lab, P->bg, 0, "A scale that reads 0.005 mm gives 200,"); text(71, EX, y2 + 28, EW, 26, KW_F_S, P->lab, P->bg, 0, "0.001 mm gives 1000."); }
    if (f == KW_FD_SC + 2) { text(70, EX, y2, EW, 26, KW_F_S, P->lab, P->bg, 0, "Motor and scale differ more: the ELS stops."); text(71, EX, y2 + 28, EW, 26, KW_F_S, P->lab, P->bg, 0, "On the Ø it is twice as much."); }
    if (f == KW_FD_SC + 3) { text(70, EX, y2, EW, 26, KW_F_S, P->lab, P->bg, 0, "From servo on to the first step."); text(71, EX, y2 + 28, EW, 26, KW_F_S, P->lab, P->bg, 0, "0 to 2000."); }
    if (f == KW_FD_PLIM || f == KW_FD_PLIM + 1) { text(70, EX, y2, EW, 26, KW_F_S, P->lab, P->bg, 0, "The most that comes off the Ø in one pass."); text(71, EX, y2 + 28, EW, 26, KW_F_S, P->lab, P->bg, 0, "Face: half of it, in mm. START refuses more."); }
    if (f == KW_FD_PECK) { text(70, EX, y2, EW, 26, KW_F_S, P->lab, P->bg, 0, "In this deep, 0.3 mm back to break the chip,"); text(71, EX, y2 + 28, EW, 26, KW_F_S, P->lab, P->bg, 0, "then deeper. Good for soft steel."); }
    if (f == KW_FD_PASSES && (s.mode == 3 || s.mode == 4 || s.mode == 5)) {
      passText(s, j, lab, sizeof(lab));
      if (s.mode == 3) {        // z preta czy juz zgrubnie: dwa obrazki, wybrany bialy
        hit(EX, y2, EW, LH, KW_TAPER_STEPS, 70);
        if (dirty(70, 3u + s.taperSteps + 8u * (70 == pressedSlot_))) for (int i = 0; i < 2; i++) {
          bool c = s.taperSteps == (i == 0);
          int x = EX + i * 202;
          uint16_t bg = pressable(70, c ? P->txt : P->touch);
          box(x, y2, 194, LH, bg);
          roughPics(x + 77, y2 + 12, i == 0, bg);
          put(x + 4, y2 + 54, 186, 26, KW_F_S, c ? P->bg : P->txt, bg, 1, i ? "already roughed" : "from a bar");
        }
      } else if (!on && j.all) cell(70, EX, y2, EW, LH, s.mode == 5 ? "that makes, mm each" : "that makes, Ø each", lab, KW_F_L, ST_LIVE, 0);
      if (s.finishDu > 0) { kwDia(pos, sizeof(pos), s.mode == 5 ? s.finishDu : 2 * s.finishDu, s.measure); snprintf(lab, sizeof(lab), "%s%s%s", s.mode == 5 ? "" : "Ø ", pos, s.mode == 5 ? (s.measure ? " inch" : " mm") : ""); } else snprintf(lab, sizeof(lab), "same as the others");
      cell(72, EX, y3, EW, LH, "last pass, tap to change", lab, KW_F_M, ST_LIVE, KW_FINISH);
    }
    return;
  }
  bool thick = f == KW_FD_THICK, isX = f == KW_FD_XOUT || f == KW_FD_XIN || thick;
  Stop p = thick ? Stop{false, 0} : stopOf(s, f);
  long du = p.du;
  bool has = p.has;
  if (thick) { Cone c = coneOf(s, j); has = c.ok; if (has) num(v, sizeof(v), lround(c.d), s.measure); }
  else if (has) num(v, sizeof(v), isX ? 2 * labs(du) : du, s.measure);
  entry(s, t, isX ? "now, Ø" : "now, Z from the face", v, ST_SET, 0);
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
  if (s.mode == 9 || s.mode == 13) xs = zs = false;
  char up[4][24];
  auto add = [&](int f, int k, const char* sub) {
    snprintf(up[k], sizeof(up[k]), "%s", kwFieldName(s, f));
    upper(up[k]);
    bs[n++] = {up[k], sub, KW_FIELD_SET + f};
  };
  if (xs) for (int k = 2; k < 4; k++) add(pm ? ro[k] : k == 2 ? KW_FD_XOUT : KW_FD_XIN, k, "sets the size");
  if (zs) for (int k = 0; k < 2; k++) add(pm ? ro[k] : k == 0 ? KW_FD_ZR : KW_FD_ZL, k, "from the face");
  bool co = s.mode == 6 && s.cutoff;
  if (co) { bs[n++] = {"PART LENGTH", "from the face", KW_PARTLEN}; bs[n++] = {"BLADE WIDTH", "", KW_BLADE}; bs[n++] = {"PECK EVERY", "0 = in one go", KW_PECK}; }
  if (s.mode == 13) { bs[n++] = {"FORWARD", "turns", KW_TAP_FWD}; bs[n++] = {"BACK", "turns, 0 = never", KW_TAP_BACK}; bs[n++] = {"SPEED", "rpm", KW_TAP_RPM}; bs[n++] = {"LENGTH", "0 = no end", KW_TAP_LEN}; }
  else if (s.mode != 9) bs[n++] = {s.mode == 7 ? "PITCH" : "FEED", s.measure ? "inch/rev" : "mm/rev", KW_FIELD_SET + KW_FD_FEED};
  if (pm && s.pbp) bs[n++] = {"NEXT PASS", s.mode == 5 ? "how deep" : "off the Ø", KW_PBP_TAKE};
  else if (pm && !co) bs[n++] = {"PASSES", "how many", KW_FIELD_SET + KW_FD_PASSES};
  bs[n++] = {"MEASURED Ø", "sets X here", KW_MEASURED};
  bs[n++] = {"Z IS", "sets Z here", KW_ZIS};
  for (int i = 0; i < 8; i++) if (i < n)
    button(67 + i, EX + (i % 2) * 202, LY + idiv(i, 2) * LS, 194, LH, s.numActive ? P->touch : P->bg, s.numActive ? P->txt : P->unset, KW_F_M, bs[i].l, bs[i].sub, s.numActive ? bs[i].code : 0);
}

// ================================================================ ZEROS & LIMITS
// Dojedz, dotknij, nacisnij. Piec krokow z lewej, z prawej obrazek kroku i jeden duzy przycisk. Granice pilnuje firmware w kazdym ruchu.
void KwUi::drawLimits(const KwUiState& s) {
  static const char* name[6] = {"Bar Ø", "Face, Z = 0", "Chuck limit", "Tailstock limit", "X limit", "Tool away"};
  static const char* say[6] = {"Touch the bar, then SET HERE", "Touch the face, then SET HERE", "Drive the tool close to the jaws", "Drive close to the tailstock", "Drive X out to the end", "Drive to where you measure"};
  static const char* tip[6] = {"or TYPE the Ø you measured", "the tip just rubs the end of the bar", "optional. The ELS never goes past it", "optional, only with the tailstock", "optional. Toolpost against the guard", "in front of the face. TOOL AWAY goes there"};
  // CHOOSE a row (any order, one is always chosen), DRIVE the tool, SET HERE. The same three buttons in the same place for every row.
  bool ask = askLimits(s) && !m_.again, ok[6] = {s.zeroXOk, s.zeroZOk, s.hasLim[0], s.hasLim[1], s.hasLim[2], s.parkOwn};
  char v[60], b[40], a[24], d[160];
  header("Zeros and limits", 610, s.parkStage == 1 ? (int) KW_NUM_CANCEL : 0);
  const int st = m_.lim, latch = s.latch && st == 0;
  for (int i = 0; i < 6; i++) {
    const int y = LY + i * 65, slot = i < 5 ? 52 + i : 59;
    const bool cur = i == st, amber = ask && ok[i] && i >= 2 && i < 5;
    v[0] = 0;
    if (i == 0 && s.latch) snprintf(v, sizeof(v), "X is remembered");
    else if (i == 5 && ok[i]) { kwDia(a, sizeof(a), s.parkXDu, s.measure); num(b, sizeof(b), s.parkZDu, s.measure, 1); snprintf(v, sizeof(v), "Ø%s, Z %s", a, b); }
    else if (i == 5) snprintf(v, sizeof(v), "not set, optional");
    else if (i >= 2 && ok[i]) { num(b, sizeof(b), i == 4 ? 2 * labs(s.limDu[2]) : s.limDu[i - 2], s.measure, 1); snprintf(v, sizeof(v), "%s%s", i == 4 ? "Ø" : "Z ", b); }
    else snprintf(v, sizeof(v), "%s", ok[i] ? "set" : i < 2 ? "not set" : "not set, optional");
    hit(8, y, 292, 61, U_LIM_STEP + i, slot);
    uint16_t bg = pressable(slot, cur ? P->askbg : P->touch);
    snprintf(d, sizeof(d), "%d%d%u%s%d", cur, ok[i], bg, v, amber);
    if (!dirty(slot, fnv(d))) continue;
    if (cur) ring(8, y, 292, 61, P->ask, bg); else box(8, y, 292, 61, bg);
    put(20, y + 1, 220, 34, KW_F_M, P->txt, bg, 0, name[i]);
    put(20, y + 33, 220, 26, KW_F_S, amber || (i == 0 && s.latch) ? P->warn : P->lab, bg, 0, v);
    if (cur) { box(8, y, 292, 3, P->ask); box(8, y + 58, 292, 3, P->ask); }      // pole napisu zachodzi na ramke: jej gora i dol jeszcze raz
    if (ok[i] && !(i == 0 && s.latch)) tick(250, y + 13, 36);
  }
  // maly schemat: uchwyt, pret, konik, noz tam, gdzie ma podjechac
  if (dirty(60, 100u + st)) {
    const int X = 316, Y = LY, WD = 476, HT = 112, ax = Y + 12, ro = ax + 52, f = X + 300, by = Y + HT;
    fill(X, Y, WD, HT, P->well);
    fill(X, ax, 40, HT - 20, P->chuck); fill(X + 40, ro, 30, 24, P->chuck); fill(X + 40, ro, 30, 2, P->line);
    for (int i = 0; i < 4; i++) fill(X + 40, ax + i * 13, 260, 13, P->steel[i + 1]);
    fill(f, ax, 26, 6, P->hold); fill(f + 26, ax, WD - 326, 30, P->hold);          // kiel i konik
    if (st == 2) { hatch(X + 40, ro + 26, 32, by - ro - 26); fill(X + 72, ro + 2, 3, by - ro - 2, P->danger); }
    if (st == 3) { hatch(f + 60, ax + 32, 60, by - ax - 32); fill(f + 57, ax + 32, 3, by - ax - 32, P->danger); }
    if (st == 4) fill(X + 80, by - 4, WD - 90, 4, P->danger);
    if (st == 0) { arrowV(X + 170, ax, ro, P->ask); cutter(1, X + 190, ro + 2, false); }
    if (st == 1) { cutter(1, f + 2, ro - 20, false); fill(f - 1, Y, 3, HT, P->ask); }
    if (st == 2) { cutter(1, X + 76, ro + 2, false); arrowH(X + 190, X + 116, ro + 24, P->ask); }
    if (st == 3) { cutter(1, f + 24, ro - 12, false); arrowH(f - 80, f + 14, ro + 24, P->ask); }
    if (st == 4) { cutter(1, X + 170, ro + 2, false); arrowV(X + 230, ro + 4, by - 6, P->ask); }
    if (st == 5) { cutter(1, f + 60, ro + 14, false); arrowH(f - 40, f + 50, ro + 30, P->ask); }
  }
  // zdanie
  const bool both = s.zeroXOk && s.zeroZOk;
  const char* p = s.note && s.prompt ? s.prompt : 0;
  const char* h = p ? p : latch ? "X is remembered. Back off and measure" : ask && ok[st] && st >= 2 && st < 5 ? "Is it still right?" : both && st == 1 ? "Ready. Limits are optional" : say[st];
  const char* q = p ? "" : latch ? "then type the Ø on the caliper" : ask && ok[st] && st >= 2 && st < 5 ? "the ELS was off: were X or Z moved by hand?" : both && st == 1 ? "pick a limit only if you want one" : tip[st];
  snprintf(d, sizeof(d), "%s|%s|%d", h, q, p != 0);
  if (dirty(61, fnv(d))) {
    fill(316, 208, 476, 84, P->bg);
    message(320, 208, 468, 84, p || (ask && ok[st] && st >= 2 && st < 5) ? P->warn : P->txt, P->bg, 0, h, KW_F_L, KW_F_M, q, 468);
  }
  // STILL RIGHT: after power on, only in AUTO and only for the limits that are set (their rows are amber)
  const bool still = ask && ok[st] && st >= 2 && st < 5;
  if (dirty(69, 1u + still)) { if (!full_) fill(316, 298, 476, 76, P->bg); cache_[70] = 0; }
  if (still) button(70, 316, 300, 476, 72, P->act, P->on, KW_F_M, "STILL RIGHT", "nothing was moved", KW_LIM_OK);
  // the action area: TYPE, CLEAR, SET HERE, always in the same place
  const bool clear = st >= 2 && ok[st];
  if (dirty(62, 1u + latch + 2u * clear + 4u * still)) { if (!full_) fill(316, AY, 476, AH, P->bg); cache_[63] = cache_[64] = cache_[65] = 0; }
  const int typeCode = st == 0 ? U_FIELD + KW_FD_MEAS : st == 1 ? U_FIELD + KW_FD_ZIS : st < 5 ? U_FIELD + KW_FD_LIM + st - 2 : U_FIELD + KW_FD_PARK;
  if (latch) {
    button(63, 316, AY, 168, AH, P->touch, P->txt, KW_F_M, "CANCEL", "forget the place", KW_BAR_CANCEL);
    mainButton(64, 492, 300, P->act, P->on, "MEASURED Ø", "type the caliper reading", "", U_FIELD + KW_FD_MEAS);
    return;
  }
  button(63, 316, AY, 80, AH, P->touch, P->txt, KW_F_M, "TYPE", "", typeCode);
  if (clear) button(65, 404, AY, 80, AH, P->touch, P->txt, KW_F_M, "CLEAR", "", st == 5 ? (int) KW_PARK_CLEAR : KW_LIM_CLEAR + st - 2);
  else dead(65, 404, AY, 80, AH, KW_F_M, "CLEAR", "");
  if (st == 0 || st == 4 || st == 5) { dia(b, sizeof(b), s.x.posDu, s.measure); snprintf(v, sizeof(v), "Ø%s", b); } else num(v, sizeof(v), s.z.posDu, s.measure);
  if (st == 5) { dia(b, sizeof(b), s.x.posDu, s.measure); num(a, sizeof(a), s.z.posDu, s.measure); snprintf(v, sizeof(v), "Ø%s  Z %s", b, a); }
  mainButton(64, 492, 300, P->act, P->on, "SET HERE", "", v, st == 0 ? (int) KW_BAR_HERE : st == 5 ? (int) KW_PARK : st == 1 ? (int) K_Z : KW_LIM_CHUCK + st - 2);
}

// ================================================================ MANUAL
// Ekran MANUAL (dzwignia MODE na MANUAL) zastepuje FEED: bez listy trybow i bez menu cykli. Projekt: kaz_works_/els/ux/manual-ekran-els.html.
// Gora: stan | obroty | MENU. Dwa wiersze osi: numer (dotkniecie otwiera strone osi) i START w obu kierunkach; w pracy jeden duzy STOP
// na obu wierszach. Potem FEED Z / FEED X / THREAD, a na dole posuw (- + TYPE, FINE NORMAL ROUGH, suwak) albo gwint (lista, prawy / lewy).
// Wszystko, co sie zmienia czesto (X, Z, obroty, ile jeszcze), ma wlasne pole i rysuje sie samo.

// szary przycisk z ramka: tego teraz nie mozna, a podpis mowi dlaczego
void KwUi::dead(int slot, int x, int y, int w, int h, int font, const char* label, const char* sub) {
  char d[240];
  snprintf(d, sizeof(d), "x%d,%d,%d,%d,%d|%s|%s", x, y, w, h, font, label, sub);
  if (!dirty(slot, fnv(d))) return;
  ring(x, y, w, h, P->line, P->bg);
  if (sub[0]) {
    int gap = font == KW_F_M ? 4 : 1, t = y + idiv(h - FH[font] - FH[KW_F_S] - gap, 2);
    put(x + 6, t, w - 12, FH[font], font, P->unset, P->bg, 1, label);
    put(x + 6, t + FH[font] + gap, w - 12, FH[KW_F_S], KW_F_S, P->unset, P->bg, 1, sub);
  } else put(x + 6, y + idiv(h - FH[font], 2), w - 12, FH[font], font, P->unset, P->bg, 1, label);
}

// zielony START osi ze strzalka: dir 0 w gore, 1 w dol, 2 w lewo, 3 w prawo (strzalka stoi za napisem)
void KwUi::goBtn(int slot, int x, int y, int w, int h, const char* label, int code, int dir) {
  hit(x, y, w, h, code, slot);
  uint16_t bg = pressable(slot, P->go);
  char d[120];
  snprintf(d, sizeof(d), "g%d,%d,%d,%d,%u,%d|%s", x, y, w, h, bg, dir, label);
  if (!dirty(slot, fnv(d))) return;
  box(x, y, w, h, bg);
  const int tw = kwTextW(KW_F_M, label), x0 = x + idiv(w - tw - 40, 2), ay = y + idiv(h, 2);
  const int tx = dir == 3 ? x0 : x0 + 40, ax = dir == 3 ? x0 + tw + 28 : x0 + 12;
  put(tx, y + idiv(h - FH[KW_F_M], 2), tw + 2, FH[KW_F_M], KW_F_M, P->on, bg, 0, label);
  for (int i = 0; i < 12; i++) {
    if (dir == 0) fill(ax - i, ay - 12 + 2 * i, 2 * i + 1, 2, P->on);
    else if (dir == 1) fill(ax - i, ay + 10 - 2 * i, 2 * i + 1, 2, P->on);
    else if (dir == 2) fill(ax - 12 + 2 * i, ay - i, 2, 2 * i + 1, P->on);
    else fill(ax + 10 - 2 * i, ay - i, 2, 2 * i + 1, P->on);
  }
}

// suwak: x palca na pasku 104..604 > posuw w setnych (kwadrat: drobno przy malych wartosciach), 1 do slideMax_
int KwUi::slideAt(int x) const {
  double p = (x - 104) / 500.0;
  if (p < 0) p = 0;
  if (p > 1) p = 1;
  int n = (int) (1 + p * p * (slideMax_ - 1) + 0.5);
  return n < 1 ? 1 : n;
}

// "half nut" w gwincie: czy nakretke wolno odpiac (skok gwintu dzieli sie przez skok sruby). Poziom tekstu, od najdluzszego; za dlugi: krotszy.
// 0 "<lead>, the nut may open", 1 "the nut may open", 2 "keep the nut closed: P does not fit the S screw", 3 "keep the nut closed, go back in reverse", 4 "keep the nut closed"
static int nutLevel(const KwManView& m, int measure, const char* lead, int font, int w) {
  char sc[24], pt[24], t[96];
  kwFmtPitch(sc, sizeof(sc), m.screwDu, measure); short1(sc);
  kwFmtPitch(pt, sizeof(pt), m.pitchDu, measure); short1(pt);
  if (m.nutFits) { snprintf(t, sizeof(t), "%s, the nut may open", lead); return kwTextW(font, t) > w ? 1 : 0; }
  snprintf(t, sizeof(t), "keep the nut closed: %s does not fit the %s screw", pt, sc);
  if (kwTextW(font, t) <= w) return 2;
  return kwTextW(font, "keep the nut closed, go back in reverse") <= w ? 3 : 4;
}

void KwUi::drawMan(const KwUiState& s) {
  const KwManView& m = s.man;
  const bool run = m.run, thr = m.sel == 't', xsel = m.sel == 'x', tab = manTab(s);
  const char* prompt = s.prompt ? s.prompt : "";
  char a[96], b[96], e[48], d[260], nm[40], pt[24];
  slideMax_ = xsel ? 30 : 50;
  kwFmtPitch(pt, sizeof(pt), m.pitchDu, s.measure);
  short1(pt);
  if (tab) snprintf(nm, sizeof(nm), "%s", kwPicks[m.pick].label); else snprintf(nm, sizeof(nm), "pitch %s", pt);

  // gora: alarm zakrywa wszystko; inaczej stan (komunikat zajmuje jego miejsce na czas, ktory ma), obroty, MENU
  if (s.alarm || s.danger) {
    const char* t = s.alarm ? s.alarm : s.danger;
    snprintf(d, sizeof(d), "%s|%d", t, 0);
    if (dirty(1, fnv(d))) { box(M, M, W - 2 * M, 52, P->stop); message(M + 16, M, W - 2 * M - 32, 52, P->on, P->stop, 1, t, KW_F_M, KW_F_S); }
  } else {
    const bool spOff = s.spinWait != 0, msg = !!prompt[0], warn = s.note || s.promptKind == KW_P_WARN;
    const int kind = msg ? (warn ? 2 : 3) : run ? 1 : 0;       // 0 obwodka, 1 pelny zielony, 2 pelny bursztynowy, 3 pelny niebieski
    uint16_t c = kind == 2 ? P->warn : kind == 3 ? P->askbg : run ? P->go : spOff ? P->warn : P->go;
    uint16_t fg = kind == 2 ? P->onwarn : kind == 3 ? P->txt : run ? P->on : spOff ? P->warn : P->txt;
    if (msg) snprintf(a, sizeof(a), "%s", prompt);
    else if (run && thr) snprintf(a, sizeof(a), "THREAD %s", nm);
    else if (run) snprintf(a, sizeof(a), "FEEDING %s", xsel ? "X" : "Z");
    else snprintf(a, sizeof(a), "%s", spOff ? "SPINDLE OFF" : s.end >= 2 && s.end <= 4 ? "STOPPED" : "READY");      // po zatrzymaniu STOPPED, nie READY, az do nastepnego startu
    snprintf(d, sizeof(d), "%s|%u|%d", a, c, kind);
    uint32_t hs = fnv(d);
    int pg = kind >= 2 && manPages_ > 1 ? (int) (idiv(now_ - m_.msgAt, 3000) % manPages_) : 0;
    if (full_ || cache_[3] != (hs ^ (uint32_t) pg * 2654435761u)) {
      if (kind < 2) { pageN_ = 1; pageI_ = 0; }
      if (kind == 0) ring(M, M, 352, 52, c, P->bg); else box(M, M, 352, 52, c);
      if (kind >= 2) { message(M + 8, M, 336, 52, fg, c, 1, a, KW_F_M, KW_F_S); manPages_ = pageN_; }
      else { put(M + 8, kind ? M : M + 3, 336, kind ? 52 : 46, KW_F_M, fg, kind ? c : P->bg, 1, a); manPages_ = 1; }
      cache_[3] = hs ^ (uint32_t) pageI_ * 2654435761u;
    }
    char v[16], l[24];
    const int rpm = abs(s.rpm);
    const bool fast = s.maxRpm > 0 && rpm > s.maxRpm;
    snprintf(v, sizeof(v), "%d", rpm);
    if (fast) snprintf(l, sizeof(l), "max %d", s.maxRpm);
    else if (s.spinManual) snprintf(l, sizeof(l), "BYPASS");
    else if (s.override) snprintf(l, sizeof(l), "at %d%%", s.override);
    else snprintf(l, sizeof(l), "rpm");
    text(4, 372, M, 100, 52, KW_F_L, fast ? P->warn : P->txt, P->bg, 2, v);
    text(5, 480, M + 13, 180, 26, KW_F_S, fast || s.spinManual ? P->warn : P->lab, P->bg, 0, l);
    button(7, 672, M, 120, 52, P->touch, P->txt, KW_F_M, "MENU", "", run ? 0 : U_SETTINGS);
  }

  // dwa wiersze osi: numer z lewej, START z prawej
  for (int i = 0; i < 2; i++) {
    const bool isX = i == 0;
    const KwAxisView& ax = isX ? s.x : s.z;
    const bool on = ax.active && ax.enabled, has = isX ? m.hasSx : m.hasSz;
    const int y = 72 + i * 108, sl = 10 + i * 6, why = manWhy(s, isX);
    if (!run) hit(8, y, 368, 96, U_MAN_AX + i, sl);
    uint16_t bg = pressable(sl, P->well);
    snprintf(d, sizeof(d), "r%d,%u", y, bg);
    if (dirty(sl, fnv(d))) {
      box(8, y, 368, 96, bg);
      put(20, y + 12, 40, 46, KW_F_L, P->txt, bg, 0, isX ? "X" : "Z");
      if (isX) put(50, y + 18, 28, 34, KW_F_M, P->lab, bg, 0, "Ø");
      cache_[sl + 1] = cache_[sl + 2] = 0;
    }
    if (on) num(a, sizeof(a), isX ? 2 * labs(ax.posDu) : ax.posDu, s.measure); else snprintf(a, sizeof(a), "-");
    text(sl + 1, 84, y, 284, 68, KW_F_XL, on ? P->txt : P->lab, bg, 2, a);
    const bool unsure = !isX && m.nut && !ax.scale, stand = !isX && m.nutStand;       // half nut bez linialu: Z moze byc gdzie indziej, granicy i ogranicznika nie ma
    if (!ax.active) snprintf(a, sizeof(a), "no axis");
    else if (!ax.enabled) snprintf(a, sizeof(a), "motor off");
    else if (unsure) snprintf(a, sizeof(a), "not measured: no limit, no stop");
    else if (stand) { snprintf(a, sizeof(a), "Z stands: nut open, or the scale is dead"); if (kwTextW(KW_F_S, a) > 280) snprintf(a, sizeof(a), "Z stands: nut open or scale dead"); }
    else if (has) { num(b, sizeof(b), isX ? m.sxDu : m.szDu, s.measure); snprintf(a, sizeof(a), ax.free ? (isX ? "stops at Ø%s, X is free" : "stops at Z %s, Z is free") : isX ? "stops at Ø%s" : "stops at Z %s", b); }
    else if (thr && isX && tab) {         // wymiary gwintu jak w cyklu THREAD: pret i do jakiej Ø, otwor i do jakiej Ø
      const KwPick& p = kwPicks[m.pick];
      kwFmtLen(b, sizeof(b), m.inside ? kwThreadBoreDu(p) : kwThreadPrepDu(p, true), s.measure, 2);
      kwFmtLen(e, sizeof(e), m.inside ? kwThreadTipDu(p, s.sharp) : kwThreadRootDu(p, s.sharp), s.measure, 2);
      snprintf(a, sizeof(a), m.inside ? "bore %s, cut to %s" : "bar %s, cut to %s", b, e);
    } else snprintf(a, sizeof(a), ax.free ? (isX ? "X is free" : "Z is free") : "tap: zero, stop");
    text(sl + 2, 84, y + 68, 284, 26, KW_F_S, (unsure || stand) && on ? P->warn : has && on ? P->ask : !on ? P->warn : P->lab, bg, 2, a);
    if (run) continue;
    if (thr && !isX) {
      if (why) dead(sl + 3, 384, y, 408, 96, KW_F_M, "START THREAD", manWhyText(why));
      else {
        const char* nw = m.same ? "same thread" : "new thread";
        snprintf(a, sizeof(a), "%s %s, %s, %s", nm, m.inside ? "inside" : "outside", m.left ? "left" : "right", nw);
        if (kwTextW(KW_F_S, a) > 388) snprintf(a, sizeof(a), "%s", nw);
        if (m.nut) { const int q = nutLevel(m, s.measure, nw, KW_F_S, 388); kwFmtPitch(b, sizeof(b), m.screwDu, s.measure); short1(b); kwFmtPitch(e, sizeof(e), m.pitchDu, s.measure); short1(e);
          if (q == 0) snprintf(a, sizeof(a), "%s, the nut may open", nw); else if (q == 1) snprintf(a, sizeof(a), "the nut may open"); else if (q == 2) snprintf(a, sizeof(a), "keep the nut closed: %s does not fit the %s screw", e, b);
          else if (q == 3) snprintf(a, sizeof(a), "keep the nut closed, go back in reverse"); else snprintf(a, sizeof(a), "keep the nut closed"); }
        button(sl + 3, 384, y, 408, 96, P->go, P->on, KW_F_M, "START THREAD", a, KW_MAN_THREAD);
      }
    } else if (why) dead(sl + 3, 384, y, 408, 96, KW_F_M, isX ? "START X" : "START Z", manWhyText(why));
    else {
      goBtn(sl + 3, 384, y, 200, 96, isX ? "IN" : "CHUCK", isX ? KW_MAN_XIN : KW_MAN_ZCHUCK, isX ? 0 : 2);
      goBtn(sl + 4, 592, y, 200, 96, isX ? "OUT" : "TAIL", isX ? KW_MAN_XOUT : KW_MAN_ZTAIL, isX ? 1 : 3);
    }
  }

  // w pracy: jeden STOP na obu wierszach, reaguje przy dotknieciu; pod nim ile jeszcze
  if (run) {
    hit(384, 72, 408, 204, KW_MAN_STOP, 22);
    uint16_t bg = pressable(22, P->stop);
    snprintf(d, sizeof(d), "S%u", bg);
    if (dirty(22, fnv(d))) { box(384, 72, 408, 204, bg); put(392, 118, 392, 68, KW_F_XL, P->on, bg, 1, "STOP"); cache_[23] = 0; }
    if (thr && s.sync) snprintf(a, sizeof(a), "waits for the same thread");
    else if (m.hasTogo) {
      kwFmtLen(b, sizeof(b), m.togoDu, s.measure, 2);
      double mm = m.togoDu / 10000.0 / (xsel ? 2 : 1), v = labs(s.rpm) * (thr ? m.pitchDu : manFeed(s)) / 10000.0;
      long t = v > 0 ? lround(mm / v * 60) : -1;
      fmtTime(e, sizeof(e), t);
      if (t >= 0) snprintf(a, sizeof(a), "%s to go, %s", b, e); else snprintf(a, sizeof(a), "%s to go", b);
    } else if (thr && m.nut) { const int q = nutLevel(m, s.measure, "until STOP", KW_F_M, 380); kwFmtPitch(b, sizeof(b), m.screwDu, s.measure); short1(b); kwFmtPitch(e, sizeof(e), m.pitchDu, s.measure); short1(e);
          if (q == 0) snprintf(a, sizeof(a), "%s, the nut may open", "until STOP"); else if (q == 1) snprintf(a, sizeof(a), "the nut may open"); else if (q == 2) snprintf(a, sizeof(a), "keep the nut closed: %s does not fit the %s screw", e, b);
          else if (q == 3) snprintf(a, sizeof(a), "keep the nut closed, go back in reverse"); else snprintf(a, sizeof(a), "keep the nut closed"); }
    else if (thr) snprintf(a, sizeof(a), "%s, until STOP", nm);
    else if (m.nut && !s.z.scale && !xsel) snprintf(a, sizeof(a), "until STOP, Z is not measured");
    else snprintf(a, sizeof(a), "until STOP or the limit");
    text(23, 392, 198, 392, 34, KW_F_M, P->on, bg, 1, a);
  }

  // FEED Z / FEED X / THREAD: w pracy tylko wybrany, reszta w ramce
  for (int i = 0; i < 3; i++) {
    const char k = i == 0 ? 'z' : i == 1 ? 'x' : 't';
    const bool on = m.sel == k;
    if (i == 2) snprintf(a, sizeof(a), "THREAD %s", nm);
    else { kwFmtPitch(b, sizeof(b), i == 0 ? m.fzDu : m.fxDu, s.measure); snprintf(a, sizeof(a), "FEED %s %s", i == 0 ? "Z" : "X", b); }
    const int bx = i == 0 ? 8 : i == 1 ? 270 : 532, bw = i == 2 ? 260 : 254;
    if (run && !on) dead(24 + i, bx, 292, bw, 56, KW_F_M, a, "");
    else button(24 + i, bx, 292, bw, 56, on ? P->txt : P->touch, on ? P->bg : P->txt, KW_F_M, a, "", run ? 0 : KW_MAN_SEL_Z + i);
  }

  if (thr) {
    // gwint: skok i lista, zewnatrz / wewnatrz, prawy / lewy
    if (tab) snprintf(a, sizeof(a), "pitch %s, tap for the list", pt); else snprintf(a, sizeof(a), "tap for the list");
    if (manSame(s)) {                    // ELS pamieta nitke: pod lista przycisk, ktory ja zapomina
      if (tab) snprintf(a, sizeof(a), "%s, pitch %s", nm, pt); else snprintf(a, sizeof(a), "%s", nm);
      button(30, 8, 356, 300, 56, P->touch, P->txt, KW_F_M, a, "", U_MAN_LIST);
      button(35, 8, 420, 300, 52, P->touch, P->txt, KW_F_M, "NEW THREAD", "", KW_MAN_NEW);
    } else if (run) dead(30, 8, 356, 300, 116, KW_F_L, nm, a); else button(30, 8, 356, 300, 116, P->touch, P->txt, KW_F_L, nm, a, U_MAN_LIST);
    for (int i = 0; i < 4; i++) {
      const int tx = i == 0 ? 316 : i == 1 ? 440 : i == 2 ? 568 : 680, tw = i == 0 ? 120 : i == 2 ? 108 : 112;
      const int code = i == 0 ? KW_MAN_OUTSIDE : i == 1 ? KW_MAN_INSIDE : i == 2 ? KW_MAN_RIGHT : KW_MAN_LEFT;
      const bool on = i == 0 ? !m.inside : i == 1 ? m.inside : i == 2 ? !m.left : m.left;
      const char* lab = i == 0 ? "OUTSIDE" : i == 1 ? "INSIDE" : i == 2 ? "RIGHT" : "LEFT";
      const char* sb = i == 0 ? "bolt" : i == 1 ? "nut" : "hand";
      if (run) dead(31 + i, tx, 356, tw, 116, KW_F_S, lab, sb);
      else button(31 + i, tx, 356, tw, 116, on ? P->txt : P->touch, on ? P->bg : P->txt, KW_F_S, lab, sb, code);
    }
  } else {
    // posuw: mozna go zmieniac takze w pracy
    const long fv = manFeed(s);
    button(30, 8, 356, 86, 116, P->touch, P->txt, KW_F_XL, "−", "", KW_MAN_MINUS);
    button(31, 614, 356, 86, 116, P->touch, P->txt, KW_F_XL, "+", "", KW_MAN_PLUS);
    if (run) dead(32, 708, 356, 84, 116, KW_F_M, "TYPE", ""); else button(32, 708, 356, 84, 116, P->touch, P->txt, KW_F_M, "TYPE", "", U_MAN_TYPE);
    for (int i = 0; i < 3; i++) {
      const long q = xsel ? (i == 0 ? 300 : i == 1 ? 600 : 1000) : (i == 0 ? 500 : i == 1 ? 1200 : 2000);
      const bool on = labs(q - fv) < 40;
      kwFmtPitch(b, sizeof(b), q, s.measure);
      snprintf(a, sizeof(a), "%s %s", i == 0 ? "FINE" : i == 1 ? "NORMAL" : "ROUGH", b);
      button(33 + i, 104 + i * 168, 356, 164, 50, on ? P->txt : P->touch, on ? P->bg : P->txt, KW_F_S, a, "", KW_MAN_SET + idiv(q, 100));
    }
    hit(104, 412, 500, 60, U_MAN_SLIDE, 36);
    const int kx = manKnob(fv, slideMax_);
    snprintf(d, sizeof(d), "k%d", kx);
    if (dirty(36, fnv(d))) {            // trzy kawalki, kazdy od razu w swoim kolorze: nic nie miga
      fill(104, 412, kx, 60, P->act);
      fill(104 + kx, 412, 22, 60, P->txt);
      fill(126 + kx, 412, 478 - kx, 60, P->well);
    }
  }
}

// strona osi (dotkniecie numeru): zero, ogranicznik tu, ogranicznik wpisany, bez ogranicznika
void KwUi::drawManAxis(const KwUiState& s) {
  const bool isX = m_.axis == 0;
  const KwManView& m = s.man;
  const bool has = isX ? m.hasSx : m.hasSz;
  char a[96], b[48];
  if (isX) { dia(b, sizeof(b), s.x.posDu, s.measure); snprintf(a, sizeof(a), "X is Ø%s", b); } else { num(b, sizeof(b), s.z.posDu, s.measure); snprintf(a, sizeof(a), "Z is %s", b); }
  text(50, 16, 8, 640, 52, KW_F_L, P->txt, P->bg, 0, a);
  button(51, 672, 8, 120, 52, P->touch, P->txt, KW_F_M, "BACK", "", U_MAIN);
  if (isX) button(52, 8, 84, 388, 184, P->act, P->on, KW_F_L, "MEASURED Ø", "type what you measured here", U_MAN_DIA);
  else button(52, 8, 84, 388, 184, P->act, P->on, KW_F_L, "Z = 0 HERE", "the tool touches the face", K_Z);
  snprintf(a, sizeof(a), isX ? "every feed ends at Ø%s" : "every feed ends at Z %s", b);
  button(53, 404, 84, 388, 184, P->act, P->on, KW_F_L, "STOP HERE", a, isX ? KW_MAN_HERE_X : KW_MAN_HERE_Z);
  button(54, 8, 284, 388, 184, P->touch, P->txt, KW_F_L, "STOP AT...", isX ? "type the Ø" : "type Z", U_MAN_STOPAT);
  if (has) { num(b, sizeof(b), isX ? m.sxDu : m.szDu, s.measure); snprintf(a, sizeof(a), isX ? "now Ø%s" : "now Z %s", b); button(55, 404, 284, 388, 184, P->touch, P->txt, KW_F_L, "CLEAR THE STOP", a, isX ? KW_MAN_CLEAR_X : KW_MAN_CLEAR_Z); }
  else dead(55, 404, 284, 388, 184, KW_F_L, "NO STOP", "feeds until STOP or the limit");
}

// lista gwintow: tylko te, ktore ma kwPicks
void KwUi::drawManList(const KwUiState& s) {
  const KwManView& m = s.man;
  static const char* names[4] = {"METRIC", "FINE", "UNC, UNF", "PIPE G"};
  const int from = m_.tab == 0 ? KW_PICK_FEEDS : m_.tab == 1 ? KW_PICK_FEEDS + 10 : m_.tab == 2 ? KW_PICK_FEEDS + KW_PICK_METRIC : KW_PICK_FEEDS + KW_PICK_METRIC + 10;
  const int cnt = m_.tab == 0 || m_.tab == 2 ? 10 : 6;
  char a[48];
  text(50, 16, 8, 640, 52, KW_F_L, P->txt, P->bg, 0, "Which thread?");
  button(51, 672, 8, 120, 52, P->touch, P->txt, KW_F_M, "BACK", "", U_MAIN);
  for (int i = 0; i < 4; i++) button(52 + i, 8 + i * 198, 72, 190, 54, i == m_.tab ? P->txt : P->touch, i == m_.tab ? P->bg : P->txt, KW_F_M, names[i], "", U_MAN_TAB + i);
  for (int i = 0; i < cnt; i++) {
    const KwPick& q = kwPicks[from + i];
    const bool cur = from + i == m.pick && q.du == m.pitchDu;
    kwFmtPitch(a, sizeof(a), q.du, s.measure);
    short1(a);
    char sb[56];
    snprintf(sb, sizeof(sb), "pitch %s", a);
    button(56 + i, 8 + (i % 4) * 198, 138 + idiv(i, 4) * 84, 190, 76, cur ? P->txt : P->touch, cur ? P->bg : P->txt, KW_F_L, q.label, sb, KW_PICK + (m.left ? 100 : 0) + from + i);
  }
  button(70, 8, 400, 784, 72, P->touch, P->txt, KW_F_M, "TYPE THE PITCH", "", U_MAN_PITCH);
}

// strona liczby: posuw, skok, ogranicznik (Z ze znakiem), zmierzona Ø
void KwUi::drawManNum(const KwUiState& s) {
  const KwManView& m = s.man;
  const bool isX = m_.axis == 0, thr = m.sel == 't', xsel = m.sel == 'x';
  const int w = m_.want;
  long lo, hi;
  char a[96], b[48], d[48];
  if (w == 2) { lo = 10000; hi = 2500000; snprintf(a, sizeof(a), "Which Ø did you measure?"); }
  else if (w == 1) { lo = 0; hi = isX ? 2500000 : m_.neg ? 2000000 : 5000000; snprintf(a, sizeof(a), "%s", isX ? "Stop at which Ø?" : "Stop at which Z?"); }
  else if (thr) { lo = 2500; hi = 60000; snprintf(a, sizeof(a), "Which pitch, mm?"); }
  else { lo = 100; hi = xsel ? 3000 : 5000; snprintf(a, sizeof(a), "Feed %s, mm per turn", xsel ? "X" : "Z"); }
  text(50, 16, 8, 640, 52, KW_F_L, P->txt, P->bg, 0, a);
  button(51, 672, 8, 120, 52, P->touch, P->txt, KW_F_M, "BACK", "", s.numActive ? (int) KW_NUM_CANCEL : (int) U_MAIN);
  if (dirty(52, 1)) { ring(8, 76, 380, 96, P->ask, P->askbg); cache_[53] = 0; }
  snprintf(a, sizeof(a), "%s%s", m_.neg ? "−" : "", s.numActive ? s.numText : "_");
  text(53, 14, 82, 368, 84, KW_F_XL, P->txt, P->askbg, 2, a);
  if (w == 0) { kwFmtPitch(a, sizeof(a), lo, s.measure); kwFmtPitch(b, sizeof(b), hi, s.measure); }
  else { num(a, sizeof(a), m_.neg ? -hi : lo, s.measure, 0); num(b, sizeof(b), m_.neg ? 0 : hi, s.measure, 0); }
  snprintf(d, sizeof(d), "%s to %s", a, b);
  text(54, 16, 192, 368, 30, KW_F_S, P->lab, P->bg, 0, d);
  text(55, 16, 228, 368, 30, KW_F_S, P->lab, P->bg, 0, "or on the keypad");
  static const char* keys[12] = {"1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "DEL"};
  static const int codes[12] = {K_0 + 1, K_0 + 2, K_0 + 3, K_0 + 4, K_0 + 5, K_0 + 6, K_0 + 7, K_0 + 8, K_0 + 9, KW_DOT, K_0, K_BACKSPACE};
  for (int i = 0; i < 12; i++) button(60 + i, 404 + (i % 3) * 130, 76 + idiv(i, 3) * 76, 122, 68, P->touch, P->txt, i == 11 ? KW_F_M : KW_F_L, keys[i], "", codes[i]);
  if (w == 1 && !isX) button(72, 8, 388, 180, 84, m_.neg ? P->txt : P->touch, m_.neg ? P->bg : P->txt, KW_F_M, "+ / −", "", U_MAN_NEG);
  const bool ok = s.numActive && s.numDu >= lo && s.numDu <= hi;
  const int code = w == 2 ? KW_MEASURED : w == 1 ? (isX ? KW_MAN_STOP_X : m_.neg ? KW_MAN_STOP_ZNEG : KW_MAN_STOP_Z) : KW_MAN_FEED;
  if (ok) button(73, 404, 388, 382, 84, P->go, P->on, KW_F_L, "OK", "", code);
  else dead(73, 404, 388, 382, 84, KW_F_M, s.numActive ? "out of range" : "type a number", "");
}
