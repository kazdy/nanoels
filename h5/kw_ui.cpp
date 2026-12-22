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
  U_MAIN = 1001, U_MODES, U_SETTINGS, U_AXIS_X, U_AXIS_Z, U_NUM_PAD, U_NUM_GRID, U_NUM_OPEN,
  U_PICK, U_TAB_FEED, U_TAB_METRIC, U_TAB_INCH, U_PICK_HAND, U_DRO = 1014, U_TAPER, U_PROGS, U_PROG_PREV, U_PROG_NEXT, U_MORE, U_FIELD = 1100,   // U_FIELD + KwField
};

static constexpr uint16_t C(uint32_t rgb) {
  return (uint16_t)((((rgb >> 16) & 0xF8) << 8) | (((rgb >> 8) & 0xFC) << 3) | ((rgb & 0xFF) >> 3));
}
static const uint16_t BG = C(0x0D1117), SURF = C(0x161B22), SURF2 = C(0x21262D),
    TXT = C(0xE6EDF3), DIM = C(0x8B949E), FAINT = C(0x6E7681), BLUE = C(0x1F6FEB), BLUE_DK = C(0x0D2D5E),
    GREEN = C(0x238636), AMBER = C(0xD29922), RED = C(0xDA3633),
    RED_DK = C(0x4A0D0D), PRESS = C(0x3A4250), WHITE = C(0xFFFFFF);

static const int W = 800, H = 480, M = 8;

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
  {"1 : 10", "keyless", 0.1}, {"1 : 16", "pipe R, NPT", 1.0 / 16}, {"1 : 20", "metric", 0.05},
  {"15°", "half angle", 0.5358984}, {"30°", "half angle", 1.1547005}, {"45°", "half angle", 2.0},
};
// nazwa stozka: gotowy albo 1 : n
static void taperName(char* out, size_t n, long e5) {
  for (int i = 0; i < KW_TAPER_COUNT; i++) if (labs(lround(kwTapers[i].ratio * 100000) - e5) <= 1) { snprintf(out, n, "%s%s", kwTapers[i].label, i >= 9 ? " chamfer" : ""); return; }
  if (e5 > 0) snprintf(out, n, "1 : %.2f", 100000.0 / e5); else snprintf(out, n, "none");
}
static void taperAngle(char* out, size_t n, long e5) { snprintf(out, n, "%.3f°", atan(e5 / 200000.0) * 180 / 3.14159265358979); }

const char* kwFieldName(const KwUiState& s, int f) {
  if (f == KW_FD_PASSES) return "passes";
  if (f == KW_FD_THICK) return s.aux ? "thick end Ø" : "narrow end Ø";
  if (f == KW_FD_FEED) return s.mode == 7 ? "pitch" : "feed";
  static const char* gen[5] = {"", "start Z", "end Z", "start Ø", "end Ø"};   // Z od konika do uchwytu, Ø od zewnatrz do osi
  if (f < 1 || f > 4) return "";
  if (s.mode < 3 || s.mode > 7) return gen[f];
  if (s.mode == 6 && f <= 2) return gen[f];
  int ro[4];
  kwCycleFields(s, ro);
  int k = 0;
  while (k < 4 && ro[k] != f) k++;
  static const char* turn[4] = {"start Z", "end Z", "start Ø", "final Ø"};
  static const char* face[4] = {"start Z", "final Z", "start Ø", "end Ø"};
  static const char* cut[4] = {"", "", "start Ø", "bottom Ø"};
  static const char* thrE[4] = {"start Z", "thread end Z", "outside Ø", "root Ø"};
  static const char* thrI[4] = {"start Z", "thread end Z", "bore Ø", "thread Ø"};
  static const char* tapE[4] = {"start Z", "end Z", "bar Ø", "thin end Ø"};
  static const char* tapI[4] = {"start Z", "end Z", "hole Ø", "wide end Ø"};
  if (s.mode == 3) return (s.aux ? tapE : tapI)[k & 3];
  return (s.mode == 4 ? turn : s.mode == 5 ? face : s.mode == 6 ? cut : s.aux ? thrE : thrI)[k & 3];
}

static bool fieldStop(const KwUiState& s, int f, long* du) {
  const KwAxisView& a = f <= 2 ? s.z : s.x;
  bool isA = f == KW_FD_ZL || f == KW_FD_XIN;
  if (du) *du = isA ? a.stopADu : a.stopBDu;
  return isA ? a.hasStopA : a.hasStopB;
}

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
  *of = 3;
  if (s.mode == 7) {          // gwint: wybor gwintu daje obie srednice
    if (!has[2] || !has[3]) { *n = 1; return KW_FD_THREAD; }
    if (!has[0]) { *n = 2; return ro[0]; }
    if (!has[1]) { *n = 3; return ro[1]; }
    return 0;
  }
  if (!has[0] || !has[2]) { *n = 1; return KW_FD_START; }
  if (s.mode == 3) {          // stozek: Ø przy start Z, potem Ø drugiego konca albo end Z
    if (!has[3]) { *n = 2; return ro[3]; }
    if (!has[1]) { *n = 3; return KW_FD_THICK; }
    return 0;
  }
  int second = s.mode == 5 ? ro[3] : ro[1], third = s.mode == 5 ? ro[1] : ro[3];   // planowanie: najpierw Ø, potem Z
  if (!fieldStop(s, second, 0)) { *n = 2; return second; }
  if (!fieldStop(s, third, 0)) { *n = 3; return third; }
  return 0;
}

int KwUi::field(const KwUiState& s) const {
  if (page_ == FIELD) return field_;
  if (page_ == TAPER) return KW_TAPER_HALF - KW_FIELD_SET;   // # = pol kata
  int n, of, f = page_ == MAIN ? kwNextStep(s, &n, &of) : 0;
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
  // mm: do 3 miejsc (0,001 mm), cal: do 4; bez zbednych zer, ale min. 2 miejsca
  int dec = measure == 0 ? 4 : 5;
  snprintf(buf, n, "%.*f", dec, measure == 0 ? du / 10000.0 : du / 254000.0);
  int len = strlen(buf);
  char* dot = strchr(buf, '.');
  if (dot) {
    int keep = measure == 0 ? 3 : 4;
    while (len > 0 && buf[len - 1] == '0' && (buf + len - 1) - dot > keep) buf[--len] = 0;
  }
}

static const char* MODE_NAMES[] = {"FEED", "FEED X", "ASYNC", "TAPER", "TURN", "FACE",
                                   "GROOVE", "THREAD", "ELLIPSE", "PROGRAM", "Y AXIS", "JOYSTICK", "SLOT"};
static const char* MODE_HINTS[] = {"power feed along Z", "power feed across", "feed without spindle", "cone, by angle or Morse",
                                   "to a diameter, in passes", "flat end, in passes", "groove or cut off", "M, UN or G, in passes",
                                   "ellipse / sphere", "G-code sent from the Pi", "dividing head", "joystick feed",
                                   "slot broaching"};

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
  char buf[256];
  va_list ap;
  va_start(ap, fmt);
  vsnprintf(buf, sizeof(buf), fmt, ap);
  va_end(ap);
  if (sink_) sink_->cmd(buf);
}

void KwUi::rrect(int x, int y, int w, int h, int r, uint16_t c) {
  if (!rounded_ || r <= 0 || w < 2 * r || h < 2 * r) {
    out("fill %d,%d,%d,%d,%u", x, y, w, h, c);
    return;
  }
  out("fill %d,%d,%d,%d,%u", x + r, y, w - 2 * r, h, c);
  out("fill %d,%d,%d,%d,%u", x, y + r, r, h - 2 * r, c);
  out("fill %d,%d,%d,%d,%u", x + w - r, y + r, r, h - 2 * r, c);
  out("cirs %d,%d,%d,%u", x + r, y + r, r, c);
  out("cirs %d,%d,%d,%u", x + w - r - 1, y + r, r, c);
  out("cirs %d,%d,%d,%u", x + r, y + h - r - 1, r, c);
  out("cirs %d,%d,%d,%u", x + w - r - 1, y + h - r - 1, r, c);
}

bool KwUi::dirty(int slot, uint32_t h) {
  if (slot < 0 || slot >= MAX_SLOTS) return true;
  if (!full_ && cache_[slot] == h) return false;
  cache_[slot] = h;
  return true;
}

void KwUi::hit(int x, int y, int w, int h, int code, int slot) {
  if (code == 0 || hitCount_ >= MAX_HITS) return;
  hits_[hitCount_++] = {(int16_t)x, (int16_t)y, (int16_t)w, (int16_t)h, code, slot};
}

static void clean(char* dst, int n, const char* src) {
  int i = 0;
  for (; src && *src && i < n - 1; src++) dst[i++] = (*src == '"' || *src == '\\') ? '\'' : *src;
  dst[i] = 0;
}

void KwUi::text(int slot, int x, int y, int w, int h, int font, uint16_t fg, uint16_t bg, int align, const char* t) {
  char tt[96];
  clean(tt, sizeof(tt), t);
  char d[160];
  snprintf(d, sizeof(d), "t%d,%d,%d,%d,%d,%u,%u,%d|%s", x, y, w, h, font, fg, bg, align, tt);
  if (!dirty(slot, fnv(d))) return;
  out("xstr %d,%d,%d,%d,%d,%u,%u,%d,1,1,\"%s\"", x, y, w, h, font, fg, bg, align, tt);
}

void KwUi::button(int slot, int x, int y, int w, int h, uint16_t bg, uint16_t fg, int font, const char* label,
                  const char* sub, int code) {
  hit(x, y, w, h, code, slot);
  if (slot == pressedSlot_) bg = PRESS;
  char l[64], s[64];
  clean(l, sizeof(l), label);
  clean(s, sizeof(s), sub);
  char d[200];
  snprintf(d, sizeof(d), "b%d,%d,%d,%d,%u,%u,%d|%s|%s", x, y, w, h, bg, fg, font, l, s);
  if (!dirty(slot, fnv(d))) return;
  int r = h >= 60 ? 10 : 6;
  rrect(x, y, w, h, r, bg);
  if (s[0]) {
    out("xstr %d,%d,%d,%d,%d,%u,%u,1,1,1,\"%s\"", x + r, y + 6, w - 2 * r, h - 36, font, fg, bg, l);
    out("xstr %d,%d,%d,%d,%d,%u,%u,1,1,1,\"%s\"", x + r, y + h - 30, w - 2 * r, 24, KW_F_S, fg == TXT ? DIM : fg, bg, s);
  } else {
    out("xstr %d,%d,%d,%d,%d,%u,%u,1,1,1,\"%s\"", x + r, y + 4, w - 2 * r, h - 8, font, fg, bg, l);
  }
}

// Pole z mala etykieta u gory i wartoscia ponizej (wyrownana do prawej).
void KwUi::panel(int slot, int x, int y, int w, int h, uint16_t bg, int font, uint16_t fg, const char* label,
                 int vfont, uint16_t vfg, const char* value, int code) {
  hit(x, y, w, h, code, slot);
  if (slot == pressedSlot_) bg = PRESS;
  char l[64], v[64];
  clean(l, sizeof(l), label);
  clean(v, sizeof(v), value);
  char d[200];
  snprintf(d, sizeof(d), "p%d,%d,%d,%d,%u,%u,%u,%d,%d|%s|%s", x, y, w, h, bg, fg, vfg, font, vfont, l, v);
  if (!dirty(slot, fnv(d))) return;
  rrect(x, y, w, h, 10, bg);
  out("xstr %d,%d,%d,%d,%d,%u,%u,0,1,1,\"%s\"", x + 12, y + 4, w - 24, 22, font, fg, bg, l);
  out("xstr %d,%d,%d,%d,%d,%u,%u,2,1,1,\"%s\"", x + 10, y + 26, w - 22, h - 30, vfont, vfg, bg, v);
}

void KwUi::go(Page p) {
  if (p != page_) {
    page_ = p;
    full_ = true;
  }
}

// ---------------------------------------------------------------- dotyk
KwTouch KwUi::touch(int x, int y, bool press) {
  KwTouch r = {0, press};
  if (!press) {
    if (pressedCode_ != 0) {
      r.code = pressedCode_;
      r.press = false;
    }
    pressedCode_ = 0;
    pressedSlot_ = -1;
    return r;
  }
  for (int i = hitCount_ - 1; i >= 0; i--) {
    const Hit& h = hits_[i];
    if (x < h.x || y < h.y || x >= h.x + h.w || y >= h.y + h.h) continue;
    pressedSlot_ = h.slot;
    switch (h.code) {
      case U_MAIN: go(MAIN); return r;
      case U_MODES: more_ = false; go(MODES); return r;
      case U_MORE: more_ = !more_; full_ = true; return r;
      case U_PROGS: go(PROGS); return r;
      case U_PROG_PREV: if (progPage_ > 0) progPage_--; full_ = true; return r;
      case U_PROG_NEXT: progPage_++; full_ = true; return r;
      case U_SETTINGS: go(SETTINGS); return r;
      case U_AXIS_X: go(AXIS_X); return r;
      case U_AXIS_Z: go(AXIS_Z); return r;
      case U_NUM_OPEN: go(NUM); return r;
      case U_PICK: pickTab_ = lastMode_ == 7 ? (pickTab_ == 0 ? 1 : pickTab_) : 0; go(PICK); return r;
      case U_TAB_FEED: pickTab_ = 0; full_ = true; return r;
      case U_TAB_METRIC: pickTab_ = 1; full_ = true; return r;
      case U_TAB_INCH: pickTab_ = 2; full_ = true; return r;
      case U_TAPER: go(TAPER); return r;
      case U_DRO: dro_ = !dro_; full_ = true; return r;
      case U_PICK_HAND: pickLeft_ = !pickLeft_; full_ = true; return r;
      case KW_XDIA_TOGGLE: xDia_ = !xDia_; full_ = true; r.code = KW_XDIA_TOGGLE; pressedCode_ = 0; return r;
    }
    if (h.code >= K_MODE_GEARS && h.code <= K_MODE_SLOT) go(MAIN);
    if (h.code > U_FIELD && h.code <= U_FIELD + KW_FD_THICK) { field_ = h.code - U_FIELD; page_ = MAIN; go(FIELD); return r; }
    if (h.code == KW_NUM_CANCEL || h.code == KW_ZIS) go(MAIN);
    if ((h.code >= KW_PICK && h.code < KW_PICK + 200) || (h.code >= KW_FIELD_SET && h.code < KW_SIDE) || (h.code >= KW_TAPER_HALF && h.code < KW_TAPER + KW_TAPER_COUNT) || h.code >= KW_PROG) go(MAIN);
    r.code = h.code;
    pressedCode_ = h.code;
    return r;
  }
  return r;
}

// ---------------------------------------------------------------- rysowanie
void KwUi::render(const KwUiState& s) {
  // Wpisywanie liczby (klawiatura 4x4 albo dotyk) otwiera ekran liczby; po uzyciu liczby wraca do glownego.
  lastMode_ = s.mode;
  if (s.numActive && !lastNumActive_ && page_ != NUM && field(s) == 0) go(NUM);
  if (!s.numActive && lastNumActive_ && page_ == NUM) go(MAIN);
  if (page_ == TAPER && s.mode != 3) go(MAIN);
  if (s.on && (page_ == FIELD || page_ == PICK || page_ == TAPER || page_ == PROGS)) go(MAIN);
  lastNumActive_ = s.numActive;

  bool al = s.alarm != 0;
  if (al != lastAlarm_) { full_ = true; lastAlarm_ = al; }
  if (page_ != drawnPage_) full_ = true;
  if (full_) {
    out("fill 0,0,%d,%d,%u", W, H, BG);
  }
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

// ================================================================ ekrany
// Jeden uklad wszedzie:
//   gora: tryb | wrzeciono | DRO | MENU
//   rzad 1 = Ø, rzad 2 = Z, rzad 3 = jak (posuw, przejscia, strona, reszta), rzad 4 = co teraz + JEDEN glowny przycisk, zawsze w tym
//   samym miejscu. Kolory: pelny niebieski = zrob to teraz, zielony = START, czerwony = STOP, bursztyn = uwaga. Jasniejsze tlo pola =
//   mozna dotknac, ciemne = tylko do czytania. Wpisywanie liczb: wartosc u gory, klawiatura z lewej, wybor z prawej.
enum { ST_SET, ST_EMPTY, ST_NEXT, ST_READ, ST_ON };
static const int R1 = 80, R2 = 184, R3 = 288, RH = 96, BAR = 392, BARH = 80, PX = 472, PW = 320;   // rzedy i glowny przycisk
static const int LY = 72, LS = 100, LH = 92;                                                       // strony z lista: 4 rzedy

void KwUi::tile(int slot, int x, int y, int w, int h, const char* label, const char* value, int vfont, int code, int st) {
  uint16_t bg = st == ST_NEXT ? BLUE_DK : st == ST_ON ? BLUE : code ? SURF2 : SURF;
  panel(slot, x, y, w, h, bg, KW_F_S, st == ST_NEXT || st == ST_ON ? WHITE : DIM, label, vfont,
        st == ST_EMPTY ? FAINT : st == ST_READ ? DIM : st == ST_SET ? TXT : WHITE, value, code);
}

void KwUi::drawHeader(int slot, const char* title, int back) {
  text(slot, M + 8, M, 600, 56, KW_F_M, TXT, BG, 0, title);
  button(slot + 1, 642, M, 150, 56, SURF2, TXT, KW_F_M, "BACK", "", back ? back : U_MAIN);
}

void KwUi::drawMain(const KwUiState& s) {
  drawTopBar(s);
  if (dro_) {
    drawAxisRow(s, true, R1);
    drawAxisRow(s, false, R2);
  } else drawTiles(s);
  drawModeArea(s);
  drawContextBar(s);
}

void KwUi::drawTopBar(const KwUiState& s) {
  int h = 64;
  if (s.alarm) {
    char a[96];
    snprintf(a, sizeof(a), "%s", s.alarm);
    button(1, M, M, W - 2 * M, h, RED, WHITE, KW_F_M, a, "", 0);
    return;
  }
  button(2, M, M, 262, h, SURF2, TXT, KW_F_M, kwModeName(s.mode), s.on ? "" : "tap to change", s.on ? 0 : U_MODES);
  char v[24], l[32];
  snprintf(v, sizeof(v), "%d", s.rpm);
  if (s.spinWait) snprintf(l, sizeof(l), "%s", s.spinWait == 2 ? "off: F/0/R is at 0" : s.spinWait > 0 ? "off: RESET runs it F" : "off: RESET runs it R");
  else if (s.spinManual) snprintf(l, sizeof(l), "rpm, MANUAL");
  else if (s.override) snprintf(l, sizeof(l), "rpm, program at %d%%", s.override);
  else snprintf(l, sizeof(l), "rpm");
  panel(4, 278, M, 238, h, SURF, KW_F_S, s.spinWait || s.spinManual ? AMBER : DIM, l, KW_F_L, TXT, v, 0);
  // DRO jest na duzym ekranie Raspberry; tutaj wlacza sie je tylko, gdy jest potrzebne (np. Pi nie dziala)
  button(5, 524, M, 130, h, dro_ ? BLUE_DK : SURF2, dro_ ? WHITE : s.piConnected ? TXT : AMBER, KW_F_M, "DRO", dro_ ? "hide" : s.piConnected ? "show X, Z" : "Pi is off", U_DRO);
  button(6, 662, M, 130, h, SURF2, TXT, KW_F_M, "MENU", s.piConnected ? "Pi connected" : "no Pi", U_SETTINGS);
}

// stozek: dlugosc od start Z do srednicy d; -1 = nie wiadomo albo Ø po zlej stronie
static double taperLen(const KwUiState& s, double d) {
  int ro[4];
  long xe;
  kwCycleFields(s, ro);
  if (s.coneE5 <= 0 || !fieldStop(s, ro[0], 0) || !fieldStop(s, ro[3], &xe)) return -1;
  double g = (d - 2.0 * labs(xe)) * (s.aux ? 1 : -1);
  return g > 0 ? g * 100000 / s.coneE5 : -1;
}

// "Ø30.000, 100.000 long": stozek do Ø preta albo otworu
static void thickSub(const KwUiState& s, char* out, int n) {
  int ro[4];
  long xs = 0;
  char d[24], l[24];
  kwCycleFields(s, ro);
  if (!fieldStop(s, ro[2], &xs)) { snprintf(out, n, "set the Ø first"); return; }
  double len = taperLen(s, 2.0 * labs(xs));
  kwFmtLen(d, sizeof(d), 2 * labs(xs), s.measure, 3);
  kwFmtLen(l, sizeof(l), lround(len), s.measure, 3);
  if (len > 0) snprintf(out, n, "Ø%s, %s long", d, l); else snprintf(out, n, "Ø%s", d);
}

// TAPER: pret (otwor), cienki i gruby koniec; start Z, dlugosc, end Z. Z trzech Ø i kata wychodzi dlugosc, albo odwrotnie
void KwUi::drawTaperTiles(const KwUiState& s) {
  int ro[4], sn = 0, so = 0;
  long zs = 0, ze = 0, xs = 0, xe = 0;
  char v[24] = "-", l[24] = "-", lab[48];
  const int w = 256, dx = 264;
  kwCycleFields(s, ro);
  bool ask = kwNextStep(s, &sn, &so) == KW_FD_THICK, bar = fieldStop(s, ro[2], &xs);
  bool has = s.coneE5 > 0 && fieldStop(s, ro[0], &zs) && fieldStop(s, ro[1], &ze) && fieldStop(s, ro[3], &xe);
  snprintf(lab, sizeof(lab), "%s", kwFieldName(s, KW_FD_THICK));
  if (has) {
    double d = 2.0 * labs(xe) + (s.aux ? 1 : -1) * (double) (ze - zs) * s.coneE5 / 100000, len = ze - zs, b = 2.0 * labs(xs);
    if (s.coneEndDu >= 0) d = s.coneEndDu;
    else if (bar && (s.aux ? d > b : d < b)) {      // stozek dochodzi do Ø preta przed end Z
      char at[24];
      d = b; len = taperLen(s, b);
      kwFmtLen(at, sizeof(at), lround(zs + len), s.measure, 3);
      snprintf(lab, sizeof(lab), "%s reached at Z %s", s.aux ? "bar Ø" : "hole Ø", at);
    }
    kwFmtLen(v, sizeof(v), lround(d), s.measure, 3);
    kwFmtLen(l, sizeof(l), lround(len), s.measure, 3);
  }
  sizeTile(s, 12, M, R1, w, ro[2], KW_F_XL);
  sizeTile(s, 13, M + dx, R1, w, ro[3], KW_F_XL);
  tile(14, M + 2 * dx, R1, w, RH, lab, v, KW_F_XL, s.on ? 0 : U_FIELD + KW_FD_THICK, has ? ST_SET : ask ? ST_NEXT : ST_EMPTY);
  sizeTile(s, 22, M, R2, w, ro[0], KW_F_XL);
  tile(23, M + dx, R2, w, RH, "length of the taper", l, KW_F_XL, 0, has ? ST_SET : ST_EMPTY);
  sizeTile(s, 24, M + 2 * dx, R2, w, ro[1], KW_F_XL);
}

// wartosc ogranicznika / wymiaru i czy to jest teraz do ustawienia
void KwUi::sizeTile(const KwUiState& s, int slot, int x, int y, int w, int f, int big) {
  int ro[4], sn = 0, so = 0, next = kwNextStep(s, &sn, &so);
  kwCycleFields(s, ro);
  bool isX = f == KW_FD_XOUT || f == KW_FD_XIN, pm = kwPassMode(s.mode);
  long du = 0;
  bool has = fieldStop(s, f, &du), ask = f == next || (next == KW_FD_START && !has && (f == ro[0] || f == ro[2]));
  char v[24];
  snprintf(v, sizeof(v), "%s", pm ? "-" : "no limit");
  if (has) kwFmtLen(v, sizeof(v), isX && xDia_ ? 2 * labs(du) : du, s.measure, 3);
  tile(slot, x, y, w, RH, kwFieldName(s, f), v, has || pm ? big : KW_F_M, (isX ? s.x : s.z).active && !s.on ? U_FIELD + f : 0, has ? ST_SET : ask ? ST_NEXT : ST_EMPTY);
}

// "gdzie stoi noz": tylko do czytania, zawsze w tym samym stylu
void KwUi::nowTile(const KwUiState& s, int slot, int x, int y, int w, bool isX, int font) {
  char v[24];
  kwFmtLen(v, sizeof(v), isX && xDia_ ? 2 * labs(s.x.posDu) : isX ? s.x.posDu : s.z.posDu, s.measure, 3);
  tile(slot, x, y, w, RH, isX ? "tool now, Ø" : "tool now, Z", v, font, 0, ST_READ);
}

void KwUi::drawTiles(const KwUiState& s) {
  const int x2 = M + 396, w = 388;
  if (s.mode == 9) {
    bool any = s.gcodeName && s.gcodeName[0];
    tile(12, M, R1, W - 2 * M, RH, s.on ? "program" : "program, tap to choose", any ? s.gcodeName : "none chosen", KW_F_L, s.on ? 0 : U_PROGS, any ? ST_SET : ST_NEXT);
    tile(22, M, R2, W - 2 * M, RH, "line", s.gcodeCmd && s.gcodeCmd[0] ? s.gcodeCmd : "-", KW_F_L, 0, s.on ? ST_SET : ST_READ);
    return;
  }
  if (s.mode == 3) { drawTaperTiles(s); return; }
  int ro[4];
  kwCycleFields(s, ro);
  bool pm = kwPassMode(s.mode);
  if (s.mode == 0) { nowTile(s, 12, M, R1, w, true, KW_F_XL); nowTile(s, 13, x2, R1, w, false, KW_F_XL); }
  else { sizeTile(s, 12, M, R1, w, pm ? ro[2] : KW_FD_XOUT, KW_F_XL); sizeTile(s, 13, x2, R1, w, pm ? ro[3] : KW_FD_XIN, KW_F_XL); }
  if (s.mode == 6 || s.mode == 1) { nowTile(s, 22, M, R2, w, true, KW_F_XL); nowTile(s, 23, x2, R2, w, false, KW_F_XL); }   // Z jest tam, gdzie stoi noz
  else { sizeTile(s, 22, M, R2, w, pm ? ro[0] : KW_FD_ZR, KW_F_XL); sizeTile(s, 23, x2, R2, w, pm ? ro[1] : KW_FD_ZL, KW_F_XL); }
}

void KwUi::drawAxisRow(const KwUiState& s, bool isX, int y) {
  const KwAxisView& a = isX ? s.x : s.z;
  int base = isX ? 10 : 20, h = RH;
  bool on = a.active && a.enabled;
  button(base, M, y, 88, h, SURF2, on ? TXT : FAINT, KW_F_XL, isX ? "X" : "Z",
         !a.active ? "none" : (!a.enabled ? "off" : (isX ? (xDia_ ? "Ø" : "radius") : "")), isX ? U_AXIS_X : U_AXIS_Z);
  char v[32] = "-";
  if (on) {
    long du = a.posDu;
    if (isX && xDia_) du = 2 * labs(du);
    kwFmtLen(v, sizeof(v), du, s.measure, 3);
  }
  char g[48] = "";
  if (a.hasGuide && a.active) {
    char d[24];
    long dd = isX && xDia_ ? 2 * (labs(a.guideDu) - labs(a.posDu)) : a.guideDu - a.posDu;
    kwFmtLen(d, sizeof(d), dd, s.measure, 3);
    snprintf(g, sizeof(g), "to go %s", d);
  }
  char dsc[120];
  snprintf(dsc, sizeof(dsc), "v%d|%s|%s|%d", y, v, g, on);
  if (dirty(base + 1, fnv(dsc))) {
    rrect(104, y, 392, h, 10, SURF);
    if (g[0]) {   // cel prowadzenia: droga do celu jest wazniejsza niz pozycja
      out("xstr %d,%d,%d,%d,%d,%u,%u,0,1,1,\"%s\"", 118, y + 6, 364, 30, KW_F_M, on ? TXT : FAINT, SURF, v);
      out("xstr %d,%d,%d,%d,%d,%u,%u,2,1,1,\"%s\"", 114, y + 36, 372, 56, KW_F_L, AMBER, SURF, g);
    } else {
      out("xstr %d,%d,%d,%d,%d,%u,%u,2,1,1,\"%s\"", 112, y + 8, 372, h - 16, KW_F_XXL, on ? TXT : FAINT, SURF, v);
    }
  }
  hit(104, y, 392, h, isX ? U_AXIS_X : U_AXIS_Z, base + 1);
  int ro[4];
  kwCycleFields(s, ro);
  bool pm = kwPassMode(s.mode);
  for (int k = 0; k < 2; k++) {
    int f = pm ? ro[(isX ? 2 : 0) + k] : isX ? (k == 0 ? KW_FD_XOUT : KW_FD_XIN) : (k == 0 ? KW_FD_ZR : KW_FD_ZL);
    sizeTile(s, base + 2 + k, 504 + k * 148, y, 140, f, KW_F_M);
  }
}

// rzad 3: zawsze cztery pola w tej samej kolejnosci
void KwUi::drawModeArea(const KwUiState& s) {
  char p[40], v[48], l[48];
  auto cell = [&](int i, const char* lab, const char* val, int font, int code, int st) { tile(30 + i, M + i * 198, R3, 190, RH, lab, val, font, s.on && i != 0 ? 0 : code, st); };
  kwFmtPitch(p, sizeof(p), labs(s.duprDu), s.measure);
  if (s.mode == 9) {
    snprintf(v, sizeof(v), "%d%%", s.override ? s.override : 100);
    cell(0, "speed and feed", v, KW_F_L, 0, s.override ? ST_SET : ST_READ);
    kwFmtLen(v, sizeof(v), 2 * labs(s.x.posDu), s.measure, 3);
    cell(1, "tool now, Ø", v, KW_F_L, 0, ST_READ);
    kwFmtLen(v, sizeof(v), s.z.posDu, s.measure, 3);
    cell(2, "tool now, Z", v, KW_F_L, 0, ST_READ);
    snprintf(v, sizeof(v), "%d", s.progCount);
    cell(3, "programs here", v, KW_F_L, U_PROGS, ST_SET);
    return;
  }
  bool known = s.pick >= KW_PICK_FEEDS && s.pick < KW_PICK_COUNT, thr = s.mode == 7, pm = kwPassMode(s.mode);
  if (thr) {
    known = known && kwPicks[s.pick].du == labs(s.duprDu);
    snprintf(l, sizeof(l), known ? "%s, pitch %s" : "%s, pitch", s.duprDu < 0 ? "LEFT thread" : "thread", p);
    cell(0, l, known ? kwPicks[s.pick].label : p, KW_F_L, s.on ? 0 : U_PICK, known ? ST_SET : ST_EMPTY);
  } else cell(0, s.measure == 0 ? "feed, mm/rev" : s.measure == 1 ? "feed, inch/rev" : "feed, TPI", p, KW_F_L, U_PICK, ST_SET);
  if (pm) {
    if (s.on) snprintf(v, sizeof(v), "%d/%d", s.op, s.passes * (thr ? s.starts : 1)); else snprintf(v, sizeof(v), "%d", s.passes);
    cell(1, s.on ? "pass" : "passes", v, KW_F_L, U_FIELD + KW_FD_PASSES, ST_SET);
    if (s.mode == 5) cell(2, "direction", s.duprDu >= 0 ? "to the centre" : "outward", KW_F_M, K_REVERSE, ST_SET);
    else {
      bool ext = s.mode == 6 ? s.duprDu >= 0 : s.aux;
      cell(2, thr ? (ext ? "bolt" : "nut") : "side", ext ? "outside" : "inside", KW_F_M, s.mode == 6 ? K_REVERSE : KW_SIDE, ST_SET);
    }
    if (s.mode == 3) {             // jaki stozek: gotowy albo kat
      char nm[24];
      taperName(nm, sizeof(nm), s.coneE5);
      taperAngle(v, sizeof(v), s.coneE5);
      snprintf(l, sizeof(l), "taper %s", nm);
      cell(3, l, v, KW_F_L, U_TAPER, ST_SET);
      return;
    }
    if (thr && known) {            // przed gwintem: walek albo otwor na wymiar
      char d[24];
      kwFmtLen(d, sizeof(d), kwThreadPrepDu(kwPicks[s.pick], s.aux), s.measure, 2);
      snprintf(v, sizeof(v), "Ø%s", d);
      cell(3, s.aux ? "first turn the bar to" : "first bore the hole to", v, KW_F_M, KW_PREP, ST_SET);
      return;
    }
    if (s.mode == 4 && known) { cell(3, "then cut the thread", kwPicks[s.pick].label, KW_F_L, KW_PICK + s.pick, ST_SET); return; }
  } else {
    cell(1, "direction", s.mode == 1 ? (s.duprDu >= 0 ? "to the centre" : "outward") : s.duprDu >= 0 ? "to the chuck" : "to the tail", KW_F_M, K_REVERSE, ST_SET);
    kwFmtLen(v, sizeof(v), s.stepDu, s.measure, 3);
    cell(2, "arrow key step", v, KW_F_M, K_STEP, ST_SET);
  }
  bool any = s.x.hasStopA || s.x.hasStopB || s.z.hasStopA || s.z.hasStopB;
  cell(3, "all sizes", any ? "clear" : "empty", KW_F_M, any ? KW_FIELD_CLEAR : 0, any ? ST_SET : ST_EMPTY);
}

// rzad 4: po lewej co zrobic, po prawej jeden glowny przycisk
void KwUi::drawContextBar(const KwUiState& s) {
  struct B { const char* l; const char* sub; int code; uint16_t bg; uint16_t fg; };
  B main = {"", "", 0, SURF, FAINT}, side[2];
  int n = 0, sn = 0, so = 0;
  int step = s.kbdToPi || s.promptKind == KW_P_ALARM || s.on ? 0 : kwNextStep(s, &sn, &so);
  char big[48] = "", small[48] = "", lab[72] = "", txt[96], name[24], v[24], w[24];
  snprintf(txt, sizeof(txt), "%s", s.prompt ? s.prompt : "");
  snprintf(lab, sizeof(lab), "%s", s.kbdToPi ? "the keypad types on the big screen" : kwModeHint(s.mode));
  bool pm = kwPassMode(s.mode);
  if (step) {
    bool isX = step == KW_FD_XOUT || step == KW_FD_XIN;
    int ro[4];
    kwCycleFields(s, ro);
    snprintf(name, sizeof(name), "%s", kwFieldName(s, step));
    for (char* c = name; *c; c++) if (*c >= 'a' && *c <= 'z') *c -= 32;
    const char *go, *tip;
    if (step == KW_FD_START) { go = "Drive to the start corner"; tip = s.mode == 3 ? (s.aux ? "over the Ø, where the taper starts" : "in the bore, where the taper starts") : s.aux || s.mode == 5 ? "over the Ø, just off the face" : "in the bore, just off the face"; }
    else if (step == KW_FD_THREAD) { go = "Which thread?"; tip = "it sets the pitch, both Ø and passes"; }
    else if (step == ro[0]) { go = "Drive off the face"; tip = "or type Z"; }
    else if (step == ro[1]) { go = s.mode == 5 ? "How far in Z?" : "Drive to the end"; tip = "or type it"; }
    else if (step == ro[2]) { go = "Drive to the outside Ø"; tip = "or type it"; }
    else if (step == KW_FD_THICK) { go = s.aux ? "Which thick end Ø?" : "Which narrow end Ø?"; tip = "gives the length; or set end Z"; }
    else if (s.mode == 3) { go = s.aux ? "Which thin end Ø?" : "Which wide end Ø?"; tip = s.aux ? "at start Z, 0 = a sharp point" : "at start Z"; }
    else { go = s.mode == 5 ? "To which Ø? 0 = centre" : s.mode == 6 ? "How deep? Bottom Ø" : "Which final Ø?"; tip = "type it or drive there"; }
    snprintf(txt, sizeof(txt), "%s", s.numActive ? "Is this right?" : go);
    snprintf(lab, sizeof(lab), "step %d of %d: %s", sn, so, tip);
    if (step == KW_FD_THREAD) main = {"CHOOSE", "metric, UN or G", U_PICK, BLUE, WHITE};
    else if (step == KW_FD_START) {
      kwFmtLen(v, sizeof(v), 2 * labs(s.x.posDu), s.measure, 3);
      kwFmtLen(w, sizeof(w), s.z.posDu, s.measure, 3);
      snprintf(small, sizeof(small), "Ø%s   Z %s", v, w);
      main = {"SET START HERE", small, KW_FIELD_HERE + KW_FD_START, BLUE, WHITE};
    } else if (s.numActive) {
      snprintf(big, sizeof(big), "%s = %s", name, s.numText);
      double len = step == KW_FD_THICK ? taperLen(s, s.numDu) : -1;
      if (len > 0) { kwFmtLen(v, sizeof(v), lround(len), s.measure, 3); snprintf(small, sizeof(small), "%s long", v); }
      main = {big, len > 0 ? small : "or # on the keypad", KW_FIELD_SET + step, BLUE, WHITE};
      side[n++] = {".", "point", KW_DOT, SURF2, TXT};
    } else if (step == KW_FD_THICK) {      // najczesciej stozek konczy sie na Ø preta
      thickSub(s, small, sizeof(small));
      main = {s.aux ? "UP TO THE BAR" : "DOWN TO THE HOLE", small, KW_FIELD_HERE + step, BLUE, WHITE};
      side[n++] = {"TYPE", "123", U_FIELD + step, SURF2, TXT};
    } else {
      kwFmtLen(v, sizeof(v), isX ? 2 * labs(s.x.posDu) : s.z.posDu, s.measure, 3);
      snprintf(big, sizeof(big), "SET %s HERE", name);
      snprintf(small, sizeof(small), "%s%s", isX ? "Ø" : "Z ", v);
      main = {big, small, KW_FIELD_HERE + step, BLUE, WHITE};
      side[n++] = {"TYPE", "123", U_FIELD + step, SURF2, TXT};
    }
  } else if (s.hold == 2) {
    main = {"START", "goes on", K_ON, GREEN, WHITE};
    side[n++] = {"STOP", "end it", K_OFF, RED_DK, WHITE};
  } else if (s.on) {
    main = {"STOP", s.sync ? "waiting for the spindle mark" : pm || s.mode == 9 ? "end it" : "stop the feed", K_OFF, RED, WHITE};
    if (s.mode != 7 && s.mode != 9) { side[n++] = {"+", "feed", K_PLUS, SURF2, TXT}; side[n++] = {"-", "feed", K_MINUS, SURF2, TXT}; }
  } else if (s.promptKind != KW_P_ALARM) {
    int ro[4], miss = 0;
    kwCycleFields(s, ro);
    if (pm) for (int i = s.mode == 6 ? 2 : 0; i < 4; i++) miss += !fieldStop(s, ro[i], 0);
    bool none = s.mode == 9 && s.progCount == 0, off = s.spinWait != 0 && pm;
    main = {"START", none ? "send a program first" : miss ? "sizes are missing" : off ? "the spindle is off" : pm ? (s.setupIndex > 0 ? "run it" : "first shows the approach") : s.mode == 9 ? (s.setupIndex > 0 ? "run it" : "first a check, then it runs") : "feed",
            none || miss ? 0 : K_ON, none || miss || off ? SURF2 : GREEN, none || miss || off ? DIM : WHITE};
  }
  uint32_t sig = (uint32_t) n * 7u + (main.code ? 1u : 0u);
  if (sig != ctxSig_ || full_) {
    if (!full_) out("fill 0,%d,%d,%d,%u", BAR, PX - 8, H - BAR, BG);
    for (int i = 41; i <= 45; i++) cache_[i] = 0;
    ctxSig_ = sig;
  }
  button(40, PX, BAR, PW, BARH, main.bg, main.fg, KW_F_M, main.l, main.sub, main.code);
  int x = PX - 8;
  for (int i = 0; i < n; i++) {
    x -= 104;
    button(41 + i, x, BAR, 104, BARH, side[i].bg, side[i].fg, side[i].l[1] == 0 ? KW_F_L : KW_F_M, side[i].l, side[i].sub, side[i].code);
    x -= 8;
  }
  int pw = x - M;
  uint16_t bg = s.promptKind == KW_P_ALARM ? RED_DK : SURF, fg = !step && (s.promptKind == KW_P_WARN || s.hold) ? AMBER : TXT;
  char d[200];
  snprintf(d, sizeof(d), "c%d|%u|%u|%s|%s", pw, bg, fg, lab, txt);
  if (dirty(45, fnv(d))) {
    rrect(M, BAR, pw, BARH, 10, bg);
    char p[96];
    clean(p, sizeof(p), txt);
    out("xstr %d,%d,%d,%d,%d,%u,%u,0,1,1,\"%s\"", M + 14, BAR + 6, pw - 24, 22, KW_F_S, DIM, bg, lab);
    out("xstr %d,%d,%d,%d,%d,%u,%u,0,1,1,\"%s\"", M + 14, BAR + 32, pw - 24, 40, KW_F_M, fg, bg, p);
  }
}

// ---- strony z lista (tryby, programy, posuwy, gwinty, ustawienia): cztery rzedy, dwie albo cztery kolumny
void KwUi::drawModes(const KwUiState& s) {
  // osiem trybow, ktorych sie uzywa; rzadkie pod MORE. JOYSTICK i Y AXIS nie sa potrzebne: joystick jezdzi zawsze
  static const int main8[8] = {4, 5, 7, 6, 3, 0, 1, 9}, rare[3] = {2, 8, 12};
  static const int codes[] = {K_MODE_GEARS, K_MODE_XGEAR, K_MODE_ASYNC, K_MODE_CONE, K_MODE_TURN, K_MODE_FACE,
                              K_MODE_CUT, K_MODE_THREAD, K_MODE_ELLIPSE, K_MODE_GCODE, K_MODE_Y, K_MODE_JOYSTICK, K_MODE_SLOT};
  drawHeader(50, more_ ? "Rarely used" : "What do you want to do?");
  button(60, 484, M, 150, 56, SURF2, TXT, KW_F_M, more_ ? "MAIN" : "MORE", "", U_MORE);
  for (int i = 0; i < (more_ ? 3 : 8); i++) {
    int m = more_ ? rare[i] : main8[i];
    bool cur = m == s.mode;
    button(52 + i, M + (i % 2) * 396, LY + (i / 2) * LS, 388, LH, cur ? BLUE_DK : SURF2, cur ? WHITE : TXT, KW_F_M, kwModeName(m), kwModeHint(m), codes[m]);
  }
}

void KwUi::drawPick(const KwUiState& s) {
  static const char* tabs[3] = {"FEED", "METRIC", "INCH, G"};
  for (int i = 0; i < 3; i++)
    button(50 + i, M + i * 128, M, 120, 56, pickTab_ == i ? BLUE_DK : SURF2, pickTab_ == i ? WHITE : TXT, KW_F_M, tabs[i], "", U_TAB_FEED + i);
  if (pickTab_ > 0) button(53, 484, M, 150, 56, SURF2, pickLeft_ ? AMBER : TXT, KW_F_M, pickLeft_ ? "LEFT" : "RIGHT", "", U_PICK_HAND);
  else cache_[53] = 0;
  button(55, 642, M, 150, 56, SURF2, TXT, KW_F_M, "BACK", "", U_MAIN);
  int from = pickTab_ == 0 ? 0 : pickTab_ == 1 ? KW_PICK_FEEDS : KW_PICK_FEEDS + KW_PICK_METRIC;
  int cnt = pickTab_ == 0 ? KW_PICK_FEEDS : KW_PICK_METRIC;
  for (int i = 0; i < cnt; i++) {
    const KwPick& q = kwPicks[from + i];
    bool cur = q.du == labs(s.duprDu) && (q.diaDu == 0 ? s.mode != 7 : (s.mode == 7 && s.pick == from + i));
    button(56 + i, M + (i % 4) * 198, LY + (i / 4) * LS, 190, LH, cur ? BLUE_DK : SURF2, cur ? WHITE : TXT, KW_F_M, q.label, q.sub,
           KW_PICK + (q.diaDu && pickLeft_ ? 100 : 0) + from + i);
  }
  if (pickTab_ == 0) button(68, M, LY + 3 * LS, W - 2 * M, LH, SURF2, TXT, KW_F_M, "ANOTHER FEED", "type it", U_FIELD + KW_FD_FEED);
}

void KwUi::drawProgs(const KwUiState& s) {
  int pages = (s.progCount + 7) / 8;
  if (progPage_ >= pages) progPage_ = pages > 0 ? pages - 1 : 0;
  drawHeader(50, "Which program?");
  if (pages > 1) {
    button(60, 484, M, 71, 56, SURF2, progPage_ > 0 ? TXT : FAINT, KW_F_M, "<", "", progPage_ > 0 ? U_PROG_PREV : 0);
    button(61, 563, M, 71, 56, SURF2, progPage_ < pages - 1 ? TXT : FAINT, KW_F_M, ">", "", progPage_ < pages - 1 ? U_PROG_NEXT : 0);
  }
  if (s.progCount == 0) { text(62, M + 8, 200, W - 2 * M - 16, 60, KW_F_M, DIM, BG, 1, "Nothing here yet: send a program from the big screen"); return; }
  bool fresh = s.progPage == progPage_;      // nazwy przychodza z nastepnym odswiezeniem
  for (int i = 0; i < 8; i++) {
    const char* nm = fresh ? s.progs[i] : 0;
    int idx = progPage_ * 8 + i;
    bool cur = nm && idx == s.progIndex;
    if (idx < s.progCount) button(52 + i, M + (i % 2) * 396, LY + (i / 2) * LS, 388, LH, cur ? BLUE_DK : SURF2, cur ? WHITE : TXT, KW_F_M, nm ? nm : "...", cur ? "chosen now" : "", nm ? KW_PROG + idx : 0);
    else cache_[52 + i] = 0;
  }
}

void KwUi::drawSettings(const KwUiState& s) {
  drawHeader(50, "Menu");
  char v[48];
  const int w = 388, x2 = M + 396;
  tile(52, M, LY, w, LH, "units", s.measure == 0 ? "mm" : s.measure == 1 ? "inch" : "TPI", KW_F_M, K_MEASURE, ST_SET);
  tile(53, x2, LY, w, LH, "X is shown as", xDia_ ? "diameter" : "radius", KW_F_M, KW_XDIA_TOGGLE, ST_SET);
  kwFmtLen(v, sizeof(v), s.stepDu, s.measure, 3);
  tile(54, M, LY + LS, w, LH, "arrow key step", v, KW_F_M, K_STEP, ST_SET);
  snprintf(v, sizeof(v), "%d", s.starts);
  tile(55, x2, LY + LS, w, LH, "thread starts", v, KW_F_M, K_MULTISTART, ST_SET);
  tile(56, M, LY + 2 * LS, w, LH, "network address", s.ip && s.ip[0] ? s.ip : "no network", KW_F_M, 0, ST_READ);
  tile(57, x2, LY + 2 * LS, w, LH, "big screen", s.piConnected ? "connected" : "not connected", KW_F_M, 0, ST_READ);
  tile(58, M, LY + 3 * LS, w, LH, "firmware", s.fw ? s.fw : "", KW_F_M, 0, ST_READ);
  tile(59, x2, LY + 3 * LS, w, LH, "old NanoELS screens", "switch", KW_F_M, KW_UI_CLASSIC, ST_SET);
}

void KwUi::drawAxisPage(const KwUiState& s, bool isX) {
  const KwAxisView& a = isX ? s.x : s.z;
  drawHeader(90, isX ? "X, cross slide" : "Z, carriage");
  char v[32] = "-";
  if (a.active && a.enabled) kwFmtLen(v, sizeof(v), isX && xDia_ ? 2 * labs(a.posDu) : a.posDu, s.measure, 3);
  tile(92, M, LY, W - 2 * M, LH, isX ? (xDia_ ? "now, Ø" : "now, radius") : "now", v, KW_F_XL, 0, ST_SET);
  const int w = 388, x2 = M + 396;
  button(93, M, LY + LS, w, LH, SURF2, TXT, KW_F_M, isX ? "ZERO HERE" : "THE FACE IS HERE", isX ? "X = 0, the tool is on the centre line" : "Z = 0", isX ? K_X : K_Z);
  button(94, x2, LY + LS, w, LH, SURF2, TXT, KW_F_M, isX ? "MEASURED Ø" : "Z IS...", "type it", U_NUM_OPEN);
  button(95, M, LY + 2 * LS, w, LH, SURF2, a.hasStopB ? AMBER : TXT, KW_F_M, isX ? "START Ø" : "START Z", a.hasStopB ? "clear" : "set here", isX ? K_STOPD : K_STOPR);
  button(96, x2, LY + 2 * LS, w, LH, SURF2, a.hasStopA ? AMBER : TXT, KW_F_M, isX ? "END Ø" : "END Z", a.hasStopA ? "clear" : "set here", isX ? K_STOPU : K_STOPL);
  button(97, M, LY + 3 * LS, w, LH, SURF2, a.enabled ? TXT : AMBER, KW_F_M, a.enabled ? "MOTOR OFF" : "MOTOR ON", a.enabled ? "to move it by hand" : "now it is off", isX ? K_X_ENA : K_Z_ENA);
  button(98, x2, LY + 3 * LS, w, LH, a.hasGuide ? SURF2 : SURF, a.hasGuide ? TXT : FAINT, KW_F_M, "DROP THE TARGET", a.hasGuide ? "sent from the big screen" : "there is none", a.hasGuide ? KW_GUIDE_CLEAR : 0);
}

// ---- wpisywanie: zawsze ta sama strona. Zwraca false, gdy prawa kolumna jest do narysowania od nowa
void KwUi::entry(const KwUiState& s, const char* title, const char* label, const char* value, int back) {
  drawHeader(50, title, back);
  tile(52, M, LY, W - 2 * M, LH, s.numActive ? "typed" : label, s.numActive ? s.numText : value, KW_F_XL, 0, s.numActive ? ST_SET : ST_READ);
  static const char* keys[12] = {"1", "2", "3", "4", "5", "6", "7", "8", "9", "DEL", "0", "."};
  static const int codes[12] = {K_0 + 1, K_0 + 2, K_0 + 3, K_0 + 4, K_0 + 5, K_0 + 6, K_0 + 7, K_0 + 8, K_0 + 9, K_BACKSPACE, K_0, KW_DOT};
  for (int i = 0; i < 12; i++)
    button(54 + i, M + (i % 3) * 124, 172 + (i / 3) * 75, 116, 67, SURF2, TXT, i == 9 ? KW_F_M : KW_F_L, keys[i], "", codes[i]);
  if (dirty(66, s.numActive ? 1u : 2u)) {
    if (!full_) out("fill 384,172,%d,%d,%u", W - 384, 300, BG);
    for (int i = 67; i < 80; i++) cache_[i] = 0;
  }
}
static const int EX = 396, EW = 396, EY = 172, ES = 75, EH = 67;     // prawa kolumna strony wpisywania

void KwUi::drawTaper(const KwUiState& s) {
  char v[32], nm[24], l[48];
  taperName(nm, sizeof(nm), s.coneE5);
  taperAngle(v, sizeof(v), s.coneE5);
  snprintf(l, sizeof(l), "now %s, half angle", nm);
  entry(s, "Which taper?", l, v, 0);
  if (s.numActive) {
    button(67, EX, EY, EW, EH + ES, BLUE, WHITE, KW_F_M, "HALF ANGLE", "degrees, as on the compound slide, or #", KW_TAPER_HALF);
    button(68, EX, EY + 2 * ES, EW, EH, SURF2, TXT, KW_F_M, "FULL ANGLE", "degrees, both sides", KW_TAPER_FULL);
    button(69, EX, EY + 3 * ES, EW, EH, SURF2, TXT, KW_F_M, "1 : N", "1 mm on the Ø per N mm", KW_TAPER_RATIO);
    return;
  }
  for (int i = 0; i < KW_TAPER_COUNT; i++) {
    bool cur = labs(lround(kwTapers[i].ratio * 100000) - s.coneE5) <= 1;
    button(67 + i, EX + (i % 3) * 134, EY + (i / 3) * ES, 128, EH, cur ? BLUE_DK : SURF2, cur ? WHITE : TXT, KW_F_M, kwTapers[i].label, kwTapers[i].sub, KW_TAPER + i);
  }
}

void KwUi::drawField(const KwUiState& s) {
  int f = field_;
  bool thick = f == KW_FD_THICK, stop = (f >= 1 && f <= 4) || thick, isX = f == KW_FD_XOUT || f == KW_FD_XIN || thick;
  char t[48], v[40], sub[64], lab[48];
  snprintf(t, sizeof(t), "%s", kwFieldName(s, f));
  if (t[0] >= 'a' && t[0] <= 'z') t[0] -= 32;
  long du = 0;
  bool has = stop && !thick && fieldStop(s, f, &du);
  if (thick) {
    int ro[4];
    long zs = 0, ze = 0, xe = 0;
    kwCycleFields(s, ro);
    has = fieldStop(s, ro[0], &zs) && fieldStop(s, ro[1], &ze) && fieldStop(s, ro[3], &xe);
    if (has) du = s.coneEndDu >= 0 ? s.coneEndDu / 2 : lround(labs(xe) + (s.aux ? 0.5 : -0.5) * (ze - zs) * s.coneE5 / 100000);
  }
  if (stop) { if (has) kwFmtLen(v, sizeof(v), isX ? 2 * labs(du) : du, s.measure, 3); else snprintf(v, sizeof(v), "-"); }
  else if (f == KW_FD_PASSES) snprintf(v, sizeof(v), "%d", s.passes);
  else kwFmtPitch(v, sizeof(v), labs(s.duprDu), s.measure);
  entry(s, t, stop ? (isX ? "now, Ø" : "now, from the face") : f == KW_FD_PASSES ? "now" : "now, mm per rev", v, 0);
  if (!stop) {
    button(67, EX, EY, EW, EH + ES, s.numActive ? BLUE : SURF, s.numActive ? WHITE : FAINT, KW_F_M, s.numActive ? "SET" : "TYPE A NUMBER", s.numActive ? "or # on the keypad" : "here or on the keypad", s.numActive ? KW_FIELD_SET + f : 0);
    return;
  }
  char pos[32];
  kwFmtLen(pos, sizeof(pos), isX ? 2 * labs(s.x.posDu) : s.z.posDu, s.measure, 3);
  snprintf(sub, sizeof(sub), "the tool is at %s%s", isX ? "Ø" : "Z ", pos);
  // "tutaj" jest glowna czynnoscia; po wpisaniu liczby glowna staje sie liczba
  if (thick) {
    const char* bar = s.aux ? "UP TO THE BAR" : "DOWN TO THE HOLE";
    thickSub(s, sub, sizeof(sub));
    if (s.numActive) {
      double len = taperLen(s, s.numDu);
      char lv[24];
      kwFmtLen(lv, sizeof(lv), lround(len), s.measure, 3);
      if (len > 0) snprintf(lab, sizeof(lab), "the taper is %s long", lv); else snprintf(lab, sizeof(lab), s.aux ? "more than the thin end" : "less than the wide end");
      button(67, EX, EY, EW, EH + ES, BLUE, WHITE, KW_F_M, "SET THE NUMBER", lab, KW_FIELD_SET + f);
      button(68, EX, EY + 2 * ES, EW, EH, SURF2, TXT, KW_F_M, bar, sub, KW_FIELD_HERE + f);
    } else {
      button(67, EX, EY, EW, EH + ES, BLUE, WHITE, KW_F_M, bar, sub, KW_FIELD_HERE + f);
      button(68, EX, EY + 2 * ES, EW, EH, SURF, FAINT, KW_F_M, "OR TYPE A NUMBER", "", 0);
    }
  } else if (s.numActive) {
    button(67, EX, EY, EW, EH + ES, BLUE, WHITE, KW_F_M, "SET THE NUMBER", "or # on the keypad", KW_FIELD_SET + f);
    button(68, EX, EY + 2 * ES, EW, EH, SURF2, TXT, KW_F_M, "SET HERE", sub, KW_FIELD_HERE + f);
  } else {
    button(67, EX, EY, EW, EH + ES, BLUE, WHITE, KW_F_M, "SET HERE", sub, KW_FIELD_HERE + f);
    button(68, EX, EY + 2 * ES, EW, EH, SURF, FAINT, KW_F_M, "OR TYPE A NUMBER", "", 0);
  }
  snprintf(lab, sizeof(lab), "%s", has ? "CLEAR" : "NOT SET");
  button(69, EX, EY + 3 * ES, EW, EH, has ? SURF2 : SURF, has ? TXT : FAINT, KW_F_M, lab, has ? "only this one" : "", has ? KW_FIELD_CLEAR + f : 0);
}

// liczba wpisana bez pola: do czego ma byc
void KwUi::drawNum(const KwUiState& s) {
  entry(s, "What is this number?", "type a number", "-", s.numActive ? KW_NUM_CANCEL : 0);
  struct C1 { const char* l; const char* sub; int code; };
  C1 bs[8];
  int ro[4], n = 0;
  kwCycleFields(s, ro);
  bool pm = kwPassMode(s.mode), xs = pm || s.mode != 0, zs = pm ? s.mode != 6 : s.mode != 1;      // FEED: same Z, FEED X i GROOVE: same Ø
  if (xs) for (int k = 2; k < 4; k++) { int f = pm ? ro[k] : k == 2 ? KW_FD_XOUT : KW_FD_XIN; bs[n++] = {kwFieldName(s, f), "Ø", KW_FIELD_SET + f}; }
  if (zs) for (int k = 0; k < 2; k++) { int f = pm ? ro[k] : k == 0 ? KW_FD_ZR : KW_FD_ZL; bs[n++] = {kwFieldName(s, f), "from the face", KW_FIELD_SET + f}; }
  bs[n++] = {s.mode == 7 ? "pitch" : "feed", "mm per rev", KW_FIELD_SET + KW_FD_FEED};
  if (pm) bs[n++] = {"passes", "how many", KW_FIELD_SET + KW_FD_PASSES};
  bs[n++] = {"measured Ø", "sets X here", K_DIAMETER};
  bs[n++] = {"Z here", "the tool is there", KW_ZIS};
  if (n > 8) n = 8;
  for (int i = 0; i < 8; i++) {
    if (i >= n) { cache_[67 + i] = 0; continue; }
    button(67 + i, EX + (i % 2) * 202, EY + (i / 2) * ES, 194, EH, s.numActive ? SURF2 : SURF, s.numActive ? TXT : FAINT, KW_F_M, bs[i].l, bs[i].sub, s.numActive ? bs[i].code : 0);
  }
}
