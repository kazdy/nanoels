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
    GREEN = C(0x238636), AMBER = C(0xD29922), AMBER_DK = C(0x3A2905), RED = C(0xDA3633),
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
long kwThreadRootDu(const KwPick& p) { return p.diaDu - (long) (p.du * (isG(p) ? 1.280654 : 1.226869) + 0.5); }
long kwThreadBoreDu(const KwPick& p) { return p.diaDu - (long) (p.du * (isG(p) ? 1.280654 : 1.082532) + 0.5); }
long kwThreadPrepDu(const KwPick& p, bool ext) { return ext ? p.diaDu - (p.du + 5) / 10 : kwThreadBoreDu(p); }
int kwThreadPasses(const KwPick& p) { int n = (int) ((p.diaDu - kwThreadRootDu(p)) / 2 / 1000) + 3; return n < 5 ? 5 : n; }

bool kwPassMode(int m) { return m == 4 || m == 5 || m == 6 || m == 7 || m == 8 || m == 12; }

// pole -> rola w cyklu (wg modeTurn / modeCut w h5.ino): start i koniec osi zaleza od znaku skoku i zewnatrz / wewnatrz
void kwCycleFields(const KwUiState& s, int out[4]) {
  bool fwd = s.duprDu >= 0;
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
  if (f == KW_FD_FEED) return s.mode == 7 ? "pitch" : "feed";
  static const char* gen[5] = {"", "start Z", "end Z", "start Ø", "end Ø"};   // Z od konika do uchwytu, Ø od zewnatrz do osi
  if (f < 1 || f > 4) return "";
  if (s.mode != 4 && s.mode != 5 && s.mode != 6 && s.mode != 7) return gen[f];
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
  int second = s.mode == 5 ? ro[3] : ro[1], third = s.mode == 5 ? ro[1] : ro[3];   // planowanie: najpierw Ø, potem Z
  if (!fieldStop(s, second, 0)) { *n = 2; return second; }
  if (!fieldStop(s, third, 0)) { *n = 3; return third; }
  return 0;
}

int KwUi::field(const KwUiState& s) const {
  if (page_ == FIELD) return field_;
  if (page_ == TAPER || (page_ == MAIN && s.mode == 3)) return KW_TAPER_HALF - KW_FIELD_SET;   // # = pol kata
  int n, of, f = page_ == MAIN ? kwNextStep(s, &n, &of) : 0;
  return f >= 1 && f <= 4 ? f : 0;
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
      case U_NUM_PAD: numPad_ = true; full_ = true; return r;
      case U_NUM_GRID: numPad_ = false; full_ = true; return r;
      case U_NUM_OPEN: numPad_ = true; numOpenedByTouch_ = true; go(NUM); return r;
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
    if (h.code > U_FIELD && h.code <= U_FIELD + 6) { field_ = h.code - U_FIELD; page_ = MAIN; go(FIELD); return r; }
    if (h.code == KW_NUM_CANCEL) { numOpenedByTouch_ = false; go(MAIN); }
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
  if (s.numActive && !lastNumActive_ && page_ != NUM && field(s) == 0) { numPad_ = false; go(NUM); }
  if (!s.numActive && lastNumActive_ && page_ == NUM) { numOpenedByTouch_ = false; go(MAIN); }
  if (s.numActive && !lastNumActive_ && page_ == MAIN && s.mode == 3) go(TAPER);
  if (page_ == TAPER && s.mode != 3) go(MAIN);
  if (s.on && (page_ == FIELD || page_ == PICK || page_ == TAPER || page_ == PROGS)) go(MAIN);
  lastNumActive_ = s.numActive;
  if (s.numActive) numOpenedByTouch_ = false;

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

void KwUi::drawHeader(int slot, const char* title) {
  text(slot, M + 8, M, 600, 56, KW_F_M, TXT, BG, 0, title);
  button(slot + 1, W - M - 150, M, 150, 56, SURF2, TXT, KW_F_M, "BACK", "", U_MAIN);
}

// ---- ekran glowny
void KwUi::drawMain(const KwUiState& s) {
  drawTopBar(s);
  if (dro_) {
    drawAxisRow(s, true, 80);
    drawAxisRow(s, false, 184);
  } else drawTiles(s);
  drawModeArea(s);
  drawContextBar(s);
}

void KwUi::drawTopBar(const KwUiState& s) {
  int y = M, h = 64;
  if (s.alarm) {
    char a[96];
    snprintf(a, sizeof(a), "ALARM  %s", s.alarm);
    button(1, M, y, W - 2 * M, h, RED, WHITE, KW_F_M, a, "", 0);
    return;
  }
  button(2, M, y, 230, h, BLUE_DK, TXT, KW_F_M, kwModeName(s.mode), "mode  (tap)", U_MODES);
  const char* st = s.sync ? "SYNC" : (s.on ? "ON" : "OFF");
  uint16_t stBg = s.sync ? AMBER : (s.on ? GREEN : SURF2);
  uint16_t stFg = s.on || s.sync ? WHITE : DIM;
  button(3, 246, y, 110, h, stBg, stFg, KW_F_M, st, "", K_OFF);
  char v[40];
  snprintf(v, sizeof(v), "%d", s.rpm);
  char ov[32];
  snprintf(ov, sizeof(ov), "speed/feed %d%%", s.override);
  panel(4, 364, y, 150, h, s.spinWait && s.spinWait != 2 ? BLUE_DK : s.spinManual ? AMBER_DK : SURF, KW_F_S, s.spinWait == 2 ? AMBER : s.spinWait ? WHITE : s.spinManual ? AMBER : DIM,
        s.spinWait ? (s.spinWait == 2 ? "F/0/R is at 0" : s.spinWait > 0 ? "RESET = spin F" : "RESET = spin R") : s.spinManual ? "rpm  MANUAL" : s.override ? ov : "rpm  auto", KW_F_L, TXT, v, 0);
  // DRO jest na duzym ekranie Raspberry; tutaj wlacza sie je tylko, gdy jest potrzebne (np. Pi nie dziala)
  button(5, 522, y, 162, h, dro_ ? BLUE : s.piConnected ? SURF2 : AMBER_DK, dro_ ? WHITE : s.piConnected ? TXT : AMBER, KW_F_M, "DRO",
         dro_ ? "tap to hide" : s.piConnected ? "show X and Z" : "Pi is off: show", U_DRO);
  button(6, 692, y, 100, h, SURF, s.piConnected ? GREEN : FAINT, KW_F_M, "MENU", s.piConnected ? "Pi ok" : "", U_SETTINGS);
}

// Bez DRO: wymiary zadania na duzych polach (albo program). Pozycje sa na duzym ekranie, a przy ustawianiu na dolnym przycisku.
void KwUi::drawTiles(const KwUiState& s) {
  if (s.mode == 9) {
    panel(12, M, 80, W - 2 * M, 96, s.on ? SURF : BLUE_DK, KW_F_S, s.on ? DIM : TXT, s.on ? "program" : "program (tap to choose)", KW_F_L, WHITE, s.gcodeName && s.gcodeName[0] ? s.gcodeName : "none", s.on ? 0 : U_PROGS);
    panel(13, M, 184, W - 2 * M, 96, SURF, KW_F_S, DIM, "line", KW_F_L, s.on ? WHITE : DIM, s.gcodeCmd && s.gcodeCmd[0] ? s.gcodeCmd : "-", 0);
    return;
  }
  int ro[4], sn = 0, so = 0, next = kwNextStep(s, &sn, &so);
  kwCycleFields(s, ro);
  static const int gen[4] = {KW_FD_XOUT, KW_FD_XIN, KW_FD_ZR, KW_FD_ZL};
  char t[56], a[24], b[24];
  if (s.mode == 3) {
    char nm[24], lab[48];
    taperName(nm, sizeof(nm), s.coneE5);
    taperAngle(a, sizeof(a), s.coneE5);
    snprintf(lab, sizeof(lab), "taper %s, half angle (tap)", nm);
    panel(12, M, 80, 388, 96, BLUE_DK, KW_F_S, TXT, lab, KW_F_XL, WHITE, a, s.on ? 0 : U_TAPER);
    button(13, M + 396, 80, 388, 96, SURF2, TXT, KW_F_L, s.aux ? "BIG AT CHUCK" : "SMALL AT CHUCK", "tap to swap the ends", s.on ? 0 : KW_SIDE);
  }
  for (int k = 0; k < 4; k++) {
    if (s.mode == 3 && k < 2) continue;
    if ((s.mode == 0 && k < 2) || (s.mode == 1 && k > 1)) {      // sam posuw Z albo X: druga os tylko pokazana
      if (k % 2 == 0) {
        kwFmtLen(a, sizeof(a), 2 * labs(s.x.posDu), s.measure, 3);
        kwFmtLen(b, sizeof(b), s.z.posDu, s.measure, 3);
        snprintf(t, sizeof(t), "Ø%s  Z %s", a, b);
        int base = (k < 2 ? 12 : 20) + k, yy = k < 2 ? 80 : 184;
        button(base, M, yy, 388, 96, SURF2, TXT, KW_F_L, s.mode == 0 ? (s.duprDu >= 0 ? "TO THE CHUCK" : "TO THE TAIL") : (s.duprDu >= 0 ? "TO THE CENTRE" : "OUTWARD"), "feed direction, tap to turn round", s.on ? 0 : K_REVERSE);
        panel(base + 1, M + 396, yy, 388, 96, SURF, KW_F_S, DIM, "the tool stands at", KW_F_M, DIM, t, 0);
      }
      continue;
    }
    if (s.mode == 6 && k > 1) {      // rowek ma tylko srednice; Z jest tam, gdzie stoi noz
      if (k == 2) { char v[40]; kwFmtLen(v, sizeof(v), s.z.posDu, s.measure, 3); panel(22, M, 184, W - 2 * M, 96, SURF, KW_F_S, DIM, "groove is at Z (where the tool stands)", KW_F_XL, DIM, v, 0); }
      continue;
    }
    int f = kwPassMode(s.mode) ? ro[(k + 2) % 4] : gen[k];
    bool isX = f == KW_FD_XOUT || f == KW_FD_XIN;
    long du = 0;
    bool has = fieldStop(s, f, &du), ask = f == next || (next == KW_FD_START && !has && (f == ro[0] || f == ro[2]));
    char val[24];
    snprintf(val, sizeof(val), "%s", kwPassMode(s.mode) ? "-" : "no limit");
    if (has) kwFmtLen(val, sizeof(val), isX && xDia_ ? 2 * labs(du) : du, s.measure, 3);
    panel((k < 2 ? 12 : 20) + k, M + (k % 2) * 396, k < 2 ? 80 : 184, 388, 96, has ? AMBER_DK : ask ? BLUE : SURF, KW_F_S, has ? AMBER : ask ? WHITE : DIM,
          kwFieldName(s, f), has || kwPassMode(s.mode) ? KW_F_XL : KW_F_L, has ? TXT : ask ? WHITE : FAINT, val, (isX ? s.x : s.z).active && !s.on ? U_FIELD + f : 0);
  }
}

void KwUi::drawAxisRow(const KwUiState& s, bool isX, int y) {
  const KwAxisView& a = isX ? s.x : s.z;
  int base = isX ? 10 : 20, h = 96;
  bool on = a.active && a.enabled;
  button(base, M, y, 88, h, on ? SURF2 : BG, on ? TXT : FAINT, KW_F_XL, isX ? "X" : "Z",
         !a.active ? "none" : (!a.enabled ? "off" : (isX ? (xDia_ ? "Ø" : "r") : "")), isX ? U_AXIS_X : U_AXIS_Z);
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
    rrect(104, y, 392, h, 12, SURF);
    if (g[0]) {   // cel prowadzenia: droga do celu jest wazniejsza niz pozycja
      out("xstr %d,%d,%d,%d,%d,%u,%u,0,1,1,\"%s\"", 118, y + 6, 364, 30, KW_F_M, on ? TXT : FAINT, SURF, v);
      out("xstr %d,%d,%d,%d,%d,%u,%u,2,1,1,\"%s\"", 114, y + 36, 372, 56, KW_F_L, AMBER, SURF, g);
    } else {
      out("xstr %d,%d,%d,%d,%d,%u,%u,2,1,1,\"%s\"", 112, y + 8, 372, h - 16, KW_F_XXL, on ? TXT : FAINT, SURF, v);
    }
  }
  hit(104, y, 392, h, isX ? U_AXIS_X : U_AXIS_Z, base + 1);

  // pola trybu: skad dokad (srednice i Z, nie odleglosci); pierwsze brakujace jest niebieskie
  int ro[4], sn = 0, so = 0, next = kwNextStep(s, &sn, &so);
  kwCycleFields(s, ro);
  for (int k = 0; k < 2; k++) {
    int f = isX ? (kwPassMode(s.mode) ? ro[2 + k] : (k == 0 ? KW_FD_XOUT : KW_FD_XIN)) : (kwPassMode(s.mode) ? (k == 0 ? KW_FD_ZL : KW_FD_ZR) : (k == 0 ? KW_FD_ZR : KW_FD_ZL));
    long du = 0;
    bool has = fieldStop(s, f, &du), ask = f == next || (next == KW_FD_START && !has && (f == ro[0] || f == ro[2]));
    char val[24] = "set";
    if (has) kwFmtLen(val, sizeof(val), isX && xDia_ ? 2 * labs(du) : du, s.measure, 3);
    panel(base + 2 + k, 504 + k * 148, y, 140, h, has ? AMBER_DK : ask ? BLUE : SURF, KW_F_S, has ? AMBER : ask ? WHITE : DIM,
          kwFieldName(s, f), KW_F_M, has ? AMBER : ask ? WHITE : FAINT, val, a.active && !s.on ? U_FIELD + f : 0);
  }
}

// Srodek ekranu zalezy od trybu.
void KwUi::drawModeArea(const KwUiState& s) {
  int y = 288, h = 104, x = M;
  char p[40], v[48];
  uint32_t sig = 7000u + (uint32_t) s.mode * 4u + (s.gcodeName ? 1u : 0u) + (dro_ ? 2u : 0u);
  if (sig != areaSig_ || full_) {
    if (!full_) out("fill 0,%d,%d,%d,%u", y, W, h, BG);
    for (int i = 30; i <= 38; i++) cache_[i] = 0;
    areaSig_ = sig;
  }
  kwFmtPitch(p, sizeof(p), labs(s.duprDu), s.measure);
  if (s.mode == 9) {
    if (dro_) panel(30, x, y, 520, h, SURF, KW_F_S, DIM, s.gcodeName ? s.gcodeName : "program", KW_F_M, TXT, s.gcodeCmd ? s.gcodeCmd : "", 0);
    else {
      char a[24], b[24], t[56];
      kwFmtLen(a, sizeof(a), 2 * labs(s.x.posDu), s.measure, 3);
      kwFmtLen(b, sizeof(b), s.z.posDu, s.measure, 3);
      snprintf(t, sizeof(t), "Ø%s  Z %s", a, b);
      panel(30, x, y, 520, h, SURF, KW_F_S, DIM, "tool", KW_F_L, TXT, t, 0);
    }
    char cnt[24];
    snprintf(cnt, sizeof(cnt), "%d on the ELS", s.progCount);
    button(31, 536, y, 256, h, SURF2, TXT, KW_F_M, "PROGRAMS", cnt, s.on ? 0 : U_PROGS);
    return;
  }
  if (s.mode == 7) {
    bool known = s.pick >= KW_PICK_FEEDS && s.pick < KW_PICK_COUNT && kwPicks[s.pick].du == labs(s.duprDu);
    if (known) snprintf(v, sizeof(v), "%s", kwPicks[s.pick].label);
    else snprintf(v, sizeof(v), "%s", p);
    char l[48];
    if (known) snprintf(l, sizeof(l), "thread (tap)  p %s", p);
    else snprintf(l, sizeof(l), "%s", "pick a thread (tap)");
    panel(30, x, y, 252, h, BLUE_DK, KW_F_S, TXT, l, KW_F_L, WHITE, v, s.on ? 0 : U_PICK);
    button(31, 268, y, 100, h, SURF2, TXT, KW_F_M, s.duprDu >= 0 ? "RIGHT" : "LEFT", "hand", s.on ? 0 : K_REVERSE);
    button(32, 376, y, 132, h, SURF2, TXT, KW_F_M, s.aux ? "OUTSIDE" : "INSIDE", s.aux ? "bolt" : "nut", s.on ? 0 : KW_SIDE);
    if (known) {                // przed gwintem: walek albo otwor na wymiar
      char pd[24], ps[40];
      kwFmtLen(pd, sizeof(pd), kwThreadPrepDu(kwPicks[s.pick], s.aux), s.measure, 2);
      snprintf(ps, sizeof(ps), "%s Ø%s", s.aux ? "turn" : "bore", pd);
      button(33, 516, y, 172, h, AMBER_DK, AMBER, KW_F_M, s.aux ? "BAR FIRST" : "HOLE FIRST", ps, s.on ? 0 : KW_PREP);
    } else button(33, 516, y, 172, h, SURF, FAINT, KW_F_M, "", "", 0);
    if (s.on) snprintf(v, sizeof(v), "%d/%d", s.op, s.passes * s.starts); else snprintf(v, sizeof(v), "%d", s.passes);
    panel(34, 696, y, 96, h, SURF2, KW_F_S, DIM, s.on ? "pass" : "passes", KW_F_L, TXT, v, s.on ? 0 : U_FIELD + KW_FD_PASSES);
    return;
  }
  const char* unit = s.measure == 0 ? "feed mm/rev (tap)" : (s.measure == 1 ? "feed in/rev (tap)" : "feed TPI (tap)");
  if (kwPassMode(s.mode)) {
    panel(30, x, y, 252, h, BLUE_DK, KW_F_S, TXT, unit, KW_F_L, WHITE, p, U_PICK);
    if (s.on) snprintf(v, sizeof(v), "%d/%d", s.op, s.passes); else snprintf(v, sizeof(v), "%d", s.passes);
    panel(31, 268, y, 168, h, SURF2, KW_F_S, DIM, s.on ? "pass" : "passes", KW_F_L, TXT, v, s.on ? 0 : U_FIELD + KW_FD_PASSES);
    if (s.mode == 5) button(32, 444, y, 172, h, SURF2, TXT, KW_F_M, s.duprDu >= 0 ? "TO CENTRE" : "OUTWARD", "facing direction", s.on ? 0 : K_REVERSE);
    else if (s.mode == 6) button(32, 444, y, 172, h, SURF2, TXT, KW_F_M, s.duprDu >= 0 ? "OUTSIDE" : "INSIDE", "groove", s.on ? 0 : K_REVERSE);
    else if (s.mode == 4 && s.pick >= KW_PICK_FEEDS && s.pick < KW_PICK_COUNT) {
      char l[24], w[24];
      snprintf(l, sizeof(l), "THEN %s", kwPicks[s.pick].label);
      snprintf(w, sizeof(w), "cut the thread");
      button(32, 444, y, 172, h, BLUE_DK, WHITE, KW_F_M, l, w, s.on ? 0 : KW_PICK + s.pick);
    }
    else button(32, 444, y, 172, h, SURF2, TXT, KW_F_M, s.aux ? "OUTSIDE" : "INSIDE", s.aux ? "turning" : "boring", s.on ? 0 : KW_SIDE);
    bool any = s.x.hasStopA || s.x.hasStopB || s.z.hasStopA || s.z.hasStopB;
    button(33, 624, y, 168, h, SURF, any ? AMBER : FAINT, KW_F_M, "CLEAR ALL", "start over", s.on || !any ? 0 : KW_FIELD_CLEAR);
    return;
  }
  // posuw ciagly (FEED, FEED X, JOYSTICK, ASYNC, TAPER, Y): aktualny posuw i piec najczestszych pod palcem, takze w pracy
  panel(30, x, y, 252, h, BLUE_DK, KW_F_S, TXT, unit, KW_F_L, WHITE, p, U_PICK);
  static const int quick[5] = {1, 3, 5, 7, 9};
  for (int i = 0; i < 5; i++) {
    const KwPick& q = kwPicks[quick[i]];
    bool cur = q.du == labs(s.duprDu);
    button(31 + i, 268 + i * 106, y, 100, h, cur ? BLUE : SURF2, cur ? WHITE : TXT, KW_F_M, q.label, "", KW_PICK + quick[i]);
  }
}

void KwUi::drawContextBar(const KwUiState& s) {
  int y = 400, h = 72;
  struct B { const char* l; const char* sub; int code; int w; uint16_t bg; uint16_t fg; };
  B bs[4];
  int n = 0, sn = 0, so = 0;
  int step = s.kbdToPi || s.promptKind == KW_P_ALARM ? 0 : kwNextStep(s, &sn, &so);
  char big[48] = "", small[48] = "", lab[72] = "", txt[96];
  snprintf(txt, sizeof(txt), "%s", s.prompt ? s.prompt : "");
  if (step) {   // ustawianie cyklu: dokad jechac i jeden duzy przycisk
    bool isX = step == KW_FD_XOUT || step == KW_FD_XIN;
    int ro[4];
    kwCycleFields(s, ro);
    char name[24], v[24], w[24];
    snprintf(name, sizeof(name), "%s", kwFieldName(s, step));
    for (char* c = name; *c; c++) if (*c >= 'a' && *c <= 'z') *c -= 32;
    const char* go = "";
    const char* tip = "";
    if (step == KW_FD_START) { go = "Drive to the start corner"; tip = s.aux || s.mode == 5 ? "outside Ø, just off the face" : "bore Ø, just off the face"; }
    else if (step == KW_FD_THREAD) { go = "Which thread?"; tip = "size sets pitch, both Ø, passes"; }
    else if (step == ro[0]) { go = "Drive in front of the part"; tip = "or type Z"; }
    else if (step == ro[1]) { go = s.mode == 5 ? "Type the final Z" : "Drive to the end of cut"; tip = s.mode == 5 ? "or drive there" : "or type the length"; }
    else if (step == ro[2]) { go = "Drive to the outside Ø"; tip = "or type it"; }
    else { go = s.mode == 5 ? "Type the end Ø" : s.mode == 6 ? "Type the bottom Ø" : "Type the final Ø"; tip = s.mode == 5 ? "0 = centre, or drive there" : "or drive there"; }
    snprintf(txt, sizeof(txt), "%s", go);
    snprintf(lab, sizeof(lab), "%d of %d   %s", sn, so, tip);
    if (step == KW_FD_THREAD) {
      bs[n++] = {"PICK THE THREAD", "M  /  UN  /  G", U_PICK, 440, BLUE, WHITE};
    } else if (step == KW_FD_START) {
      kwFmtLen(v, sizeof(v), 2 * labs(s.x.posDu), s.measure, 3);
      kwFmtLen(w, sizeof(w), s.z.posDu, s.measure, 3);
      snprintf(small, sizeof(small), "Ø%s   Z %s", v, w);
      bs[n++] = {"SET START POINT HERE", small, KW_FIELD_HERE + KW_FD_START, 440, BLUE, WHITE};
    } else {
      if (s.numActive) {
        snprintf(v, sizeof(v), "%s", s.numText);
        snprintf(big, sizeof(big), "%s = %s", name, v);
        snprintf(small, sizeof(small), "%s", "tap, or # on the keypad");
        bs[n++] = {big, small, KW_FIELD_SET + step, 320, GREEN, WHITE};
        bs[n++] = {".", "point  (D)", KW_DOT, 112, SURF2, TXT};
      } else {
        kwFmtLen(v, sizeof(v), isX ? 2 * labs(s.x.posDu) : s.z.posDu, s.measure, 3);
        snprintf(big, sizeof(big), "SET %s HERE", name);
        snprintf(small, sizeof(small), "tool is at %s%s", isX ? "Ø" : "Z ", v);
        bs[n++] = {big, small, KW_FIELD_HERE + step, 320, BLUE, WHITE};
        bs[n++] = {"TYPE", "123", U_FIELD + step, 112, SURF2, TXT};
      }
    }
  } else {
    if (s.hold == 2) bs[n++] = {"START", "continue", K_ON, 132, GREEN, WHITE};
    if (s.on) bs[n++] = {"STOP", "", K_OFF, 132, RED, WHITE};
    else bs[n++] = {"START", !kwPassMode(s.mode) ? "" : s.spinWait ? "RESET first" : s.setupIndex > 0 ? "run" : "approach", K_ON, 132, GREEN, WHITE};
    switch (s.ctx) {
      case KW_CTX_PITCH:
        if ((kwPassMode(s.mode) && !s.on) || s.hold == 2) break;
        bs[n++] = {"+", "feed", K_PLUS, 92, SURF2, TXT};
        bs[n++] = {"-", "feed", K_MINUS, 92, SURF2, TXT};
        break;
      default: break;
    }
  }
  uint32_t sig = (uint32_t)n * 131u + (uint32_t)s.ctx * 7u + (s.on ? 1u : 0u) + (s.hold == 2 ? 3u : 0u) + (uint32_t)(step ? bs[0].w : 0) * 1000u;
  if (sig != ctxSig_ || full_) {
    if (!full_) out("fill 0,%d,%d,%d,%u", y, W, H - y, BG);
    for (int i = 40; i <= 45; i++) cache_[i] = 0;
    ctxSig_ = sig;
  }
  int x = W - M;
  for (int i = 0; i < 4; i++) {
    if (i < n) {
      x -= bs[i].w;
      button(40 + i, x, y, bs[i].w, h, bs[i].bg, bs[i].fg, (bs[i].l[1] == 0) ? KW_F_L : KW_F_M,
             bs[i].l, bs[i].sub, bs[i].code);
      x -= 8;
    } else {
      cache_[40 + i] = 0;
    }
  }
  // pole komunikatu
  int pw = x - M;
  uint16_t bg = SURF, fg = TXT;
  switch (s.promptKind) {
    case KW_P_ASK: bg = AMBER_DK; fg = AMBER; break;
    case KW_P_WARN: bg = AMBER_DK; fg = AMBER; break;
    case KW_P_ALARM: bg = RED_DK; fg = RED; break;
    case KW_P_PI: bg = BLUE_DK; fg = TXT; break;
  }
  if (step) { bg = BLUE_DK; fg = WHITE; }
  else if (s.kbdToPi) snprintf(lab, sizeof(lab), "keypad: Pi screen");
  else if (!s.on && s.lastSetupIndex > 0 && s.setupIndex > 0) snprintf(lab, sizeof(lab), "step %d of %d", s.setupIndex, s.lastSetupIndex);
  else snprintf(lab, sizeof(lab), "%s", kwModeHint(s.mode));
  char d[200];
  snprintf(d, sizeof(d), "c%d|%u|%s|%s", pw, bg, lab, txt);
  if (dirty(45, fnv(d))) {
    rrect(M, y, pw, h, 10, bg);
    char p[96];
    clean(p, sizeof(p), txt);
    out("xstr %d,%d,%d,%d,%d,%u,%u,0,1,1,\"%s\"", M + 14, y + 4, pw - 28, 22, KW_F_S, fg == TXT ? DIM : fg, bg, lab);
    out("xstr %d,%d,%d,%d,%d,%u,%u,0,1,1,\"%s\"", M + 14, y + 28, pw - 28, 40, KW_F_M, fg, bg, p);
  }
}

// ---- tryby
void KwUi::drawModes(const KwUiState& s) {
  // osiem trybow, ktorych sie uzywa; reszta (rzadkie) pod MORE. JOYSTICK i Y AXIS nie sa potrzebne: joystick jezdzi zawsze
  static const int main8[8] = {4, 5, 7, 6, 3, 0, 1, 9}, rare[3] = {2, 8, 12};
  static const int codes[] = {K_MODE_GEARS, K_MODE_XGEAR, K_MODE_ASYNC, K_MODE_CONE, K_MODE_TURN, K_MODE_FACE,
                              K_MODE_CUT, K_MODE_THREAD, K_MODE_ELLIPSE, K_MODE_GCODE, K_MODE_Y, K_MODE_JOYSTICK, K_MODE_SLOT};
  drawHeader(50, more_ ? "Rarely used" : "What do you want to do?");
  for (int i = 0; i < (more_ ? 3 : 8); i++) {
    int m = more_ ? rare[i] : main8[i];
    bool cur = m == s.mode;
    button(52 + i, M + (i % 2) * 396, 72 + (i / 2) * 84, 388, 76, cur ? BLUE : SURF2, cur ? WHITE : TXT, KW_F_M, kwModeName(m), kwModeHint(m), codes[m]);
  }
  button(60, M, 72 + 4 * 84, W - 2 * M, 56, SURF, DIM, KW_F_M, more_ ? "BACK TO THE MAIN ONES" : "MORE", "", U_MORE);
}

// ---- szybki wybor posuwu / gwintu
void KwUi::drawPick(const KwUiState& s) {
  static const char* tabs[3] = {"FEED", "METRIC", "INCH / G"};
  static const int tw[3] = {116, 132, 140};
  int x = M;
  for (int i = 0; i < 3; i++) {
    button(50 + i, x, M, tw[i], 56, pickTab_ == i ? BLUE : SURF2, pickTab_ == i ? WHITE : TXT, KW_F_M, tabs[i], "", U_TAB_FEED + i);
    x += tw[i] + 8;
  }
  if (pickTab_ > 0) button(53, x, M, 140, 56, pickLeft_ ? AMBER_DK : SURF2, pickLeft_ ? AMBER : TXT, KW_F_M, pickLeft_ ? "LEFT H." : "RIGHT H.", "", U_PICK_HAND);
  else cache_[53] = 0;
  button(54, 572, M, 104, 56, SURF2, TXT, KW_F_M, "TYPE", "", U_FIELD + KW_FD_FEED);
  button(55, 684, M, 108, 56, SURF2, TXT, KW_F_M, "BACK", "", U_MAIN);
  int from = pickTab_ == 0 ? 0 : pickTab_ == 1 ? KW_PICK_FEEDS : KW_PICK_FEEDS + KW_PICK_METRIC;
  int cnt = pickTab_ == 0 ? KW_PICK_FEEDS : KW_PICK_METRIC;
  int bh = pickTab_ == 0 ? 128 : 94;
  for (int i = 0; i < cnt; i++) {
    const KwPick& q = kwPicks[from + i];
    bool cur = q.du == labs(s.duprDu) && (q.diaDu == 0 ? s.mode != 7 : (s.mode == 7 && s.pick == from + i));
    button(56 + i, M + (i % 4) * 198, 72 + (i / 4) * (bh + 8), 190, bh, cur ? BLUE : SURF, cur ? WHITE : TXT,
           strlen(q.label) <= 4 ? KW_F_L : KW_F_M, q.label, q.sub, KW_PICK + (q.diaDu && pickLeft_ ? 100 : 0) + from + i);
  }
}

// ---- programy w pamieci ELS
void KwUi::drawProgs(const KwUiState& s) {
  int pages = (s.progCount + 7) / 8;
  if (progPage_ >= pages) progPage_ = pages > 0 ? pages - 1 : 0;
  char t[48];
  snprintf(t, sizeof(t), "Programs on the ELS: %d", s.progCount);
  drawHeader(50, t);
  if (pages > 1) {
    button(60, 440, M, 90, 56, SURF2, progPage_ > 0 ? TXT : FAINT, KW_F_M, "<", "", progPage_ > 0 ? U_PROG_PREV : 0);
    button(61, 538, M, 90, 56, SURF2, progPage_ < pages - 1 ? TXT : FAINT, KW_F_M, ">", "", progPage_ < pages - 1 ? U_PROG_NEXT : 0);
  }
  if (s.progCount == 0) { text(62, M + 8, 200, W - 2 * M - 16, 60, KW_F_M, DIM, BG, 1, "Nothing here yet: send a program from the Raspberry Pi"); return; }
  bool fresh = s.progPage == progPage_;      // nazwy przychodza z nastepnym odswiezeniem
  for (int i = 0; i < 8; i++) {
    const char* nm = fresh ? s.progs[i] : 0;
    int idx = progPage_ * 8 + i;
    bool cur = nm && idx == s.progIndex;
    if (idx < s.progCount) button(52 + i, M + (i % 2) * 396, 72 + (i / 2) * 100, 388, 92, cur ? BLUE : SURF2, cur ? WHITE : TXT, KW_F_M, nm ? nm : "...", cur ? "chosen" : "", nm ? KW_PROG + idx : 0);
    else cache_[52 + i] = 0;
  }
}

// ---- stozek: gotowy albo wpisana liczba (pol kata, kat, 1 : n)
void KwUi::drawTaper(const KwUiState& s) {
  drawHeader(50, "Set the taper");
  char v[32], nm[24], hint[64];
  taperName(nm, sizeof(nm), s.coneE5);
  if (s.numActive) snprintf(v, sizeof(v), "%s", s.numText); else taperAngle(v, sizeof(v), s.coneE5);
  if (s.numActive) snprintf(hint, sizeof(hint), "what is this number?"); else snprintf(hint, sizeof(hint), "now %s, half angle", nm);
  char d[120];
  snprintf(d, sizeof(d), "t%s|%s|%d", v, hint, s.numActive);
  if (dirty(52, fnv(d))) {
    rrect(M, 72, W - 2 * M, 100, 12, SURF);
    out("xstr %d,%d,%d,%d,%d,%u,%u,0,1,1,\"%s\"", M + 16, 78, 420, 26, KW_F_S, DIM, SURF, hint);
    out("xstr %d,%d,%d,%d,%d,%u,%u,2,1,1,\"%s\"", M + 300, 84, W - 2 * M - 316, 84, KW_F_XL, s.numActive ? WHITE : TXT, SURF, v);
  }
  static const char* keys[12] = {"1", "2", "3", "4", "5", "6", "7", "8", "9", "DEL", "0", "."};
  static const int codes[12] = {K_0 + 1, K_0 + 2, K_0 + 3, K_0 + 4, K_0 + 5, K_0 + 6, K_0 + 7, K_0 + 8, K_0 + 9, K_BACKSPACE, K_0, KW_DOT};
  for (int i = 0; i < 12; i++)
    button(54 + i, M + (i % 3) * 122, 184 + (i / 3) * 73, 116, 66, SURF2, TXT, i == 9 ? KW_F_M : KW_F_L, keys[i], "", codes[i]);
  if (dirty(66, s.numActive ? 1u : 2u)) {
    if (!full_) out("fill 384,184,%d,%d,%u", W - 384, 286, BG);
    for (int i = 67; i < 67 + KW_TAPER_COUNT; i++) cache_[i] = 0;
  }
  int x = 384, w = W - M - x;
  if (s.numActive) {
    button(67, x, 184, w, 90, GREEN, WHITE, KW_F_L, "HALF ANGLE", "degrees, as on the compound slide  (#)", KW_TAPER_HALF);
    button(68, x, 282, w, 90, BLUE_DK, TXT, KW_F_L, "FULL ANGLE", "degrees, both sides together", KW_TAPER_FULL);
    button(69, x, 380, w, 90, BLUE_DK, TXT, KW_F_L, "1 : N", "Ø changes 1 mm on N mm of length", KW_TAPER_RATIO);
    return;
  }
  for (int i = 0; i < KW_TAPER_COUNT; i++) {
    bool cur = labs(lround(kwTapers[i].ratio * 100000) - s.coneE5) <= 1;
    button(67 + i, x + (i % 3) * 138, 184 + (i / 3) * 73, 132, 66, cur ? BLUE : SURF2, cur ? WHITE : TXT, KW_F_M, kwTapers[i].label, kwTapers[i].sub, KW_TAPER + i);
  }
}

// ---- jedno pole: wpisz liczbe albo wez pozycje noza
void KwUi::drawField(const KwUiState& s) {
  int f = field_;
  bool stop = f >= 1 && f <= 4, isX = f == KW_FD_XOUT || f == KW_FD_XIN;
  char t[64], v[40];
  snprintf(t, sizeof(t), "Set %s", kwFieldName(s, f));
  drawHeader(50, t);
  long du = 0;
  bool has = stop && fieldStop(s, f, &du);
  if (s.numActive) {
    snprintf(v, sizeof(v), "%s", s.numText);
  } else if (stop) {
    if (has) kwFmtLen(v, sizeof(v), isX ? 2 * labs(du) : du, s.measure, 3); else snprintf(v, sizeof(v), "-");
  } else if (f == KW_FD_PASSES) snprintf(v, sizeof(v), "%d", s.passes);
  else kwFmtPitch(v, sizeof(v), labs(s.duprDu), s.measure);
  const char* hint = !stop ? "type it on the keypad  (D = point, # = set)" : isX ? "type the diameter  (D = point, # = set)" : "type Z from the face  (D = point, # = set)";
  char d[160];
  snprintf(d, sizeof(d), "f%d|%s|%s|%d", f, v, hint, s.numActive);
  if (dirty(52, fnv(d))) {
    rrect(M, 72, W - 2 * M, 100, 12, SURF);
    out("xstr %d,%d,%d,%d,%d,%u,%u,0,1,1,\"%s\"", M + 16, 78, 420, 26, KW_F_S, DIM, SURF, hint);
    out("xstr %d,%d,%d,%d,%d,%u,%u,2,1,1,\"%s\"", M + 300, 84, W - 2 * M - 316, 84, KW_F_XL, s.numActive ? WHITE : DIM, SURF, v);
  }
  static const char* keys[12] = {"1", "2", "3", "4", "5", "6", "7", "8", "9", "DEL", "0", "."};
  static const int codes[12] = {K_0 + 1, K_0 + 2, K_0 + 3, K_0 + 4, K_0 + 5, K_0 + 6, K_0 + 7, K_0 + 8, K_0 + 9, K_BACKSPACE, K_0, KW_DOT};
  for (int i = 0; i < 12; i++)
    button(54 + i, M + (i % 3) * 122, 184 + (i / 3) * 73, 116, 66, SURF2, TXT, i == 9 ? KW_F_M : KW_F_L, keys[i], "", codes[i]);
  int x = 384, w = W - M - x;
  if (stop) {
    const KwAxisView& a = isX ? s.x : s.z;
    char pos[32], sub[64], lab[48];
    kwFmtLen(pos, sizeof(pos), isX ? 2 * labs(a.posDu) : a.posDu, s.measure, 3);
    // "tutaj" jest glowna czynnoscia, wiec dostaje najwiekszy przycisk; wpisana liczba przejmuje kolor
    snprintf(sub, sizeof(sub), "%s here, tool is at %s%s", kwFieldName(s, f), isX ? "Ø" : "Z ", pos);
    button(71, x, 184, w, 139, s.numActive ? BLUE_DK : BLUE, WHITE, KW_F_L, "SET HERE", sub, KW_FIELD_HERE + f);
    button(70, x, 330, w, 66, s.numActive ? GREEN : SURF, s.numActive ? WHITE : FAINT, KW_F_M, "SET TYPED  (#)", "", s.numActive ? KW_FIELD_SET + f : 0);
    snprintf(lab, sizeof(lab), "CLEAR %s", kwFieldName(s, f));
    button(72, x, 403, w, 66, SURF2, has ? AMBER : FAINT, KW_F_M, lab, "", has ? KW_FIELD_CLEAR + f : 0);
  } else {
    button(70, x, 184, w, 96, s.numActive ? GREEN : SURF, s.numActive ? WHITE : FAINT, KW_F_M, "SET", "typed number  (#)", s.numActive ? KW_FIELD_SET + f : 0);
    for (int i = 71; i <= 72; i++) cache_[i] = 0;
  }
}

// ---- liczba
void KwUi::drawNum(const KwUiState& s) {
  char v[32];
  if (s.numActive) {
    snprintf(v, sizeof(v), "%s", s.numText);
  } else {
    snprintf(v, sizeof(v), "-");
  }
  char d[96];
  snprintf(d, sizeof(d), "n|%s|%d", v, s.measure);
  if (dirty(70, fnv(d))) {
    rrect(M, M, 540, 104, 12, SURF);
    out("xstr %d,%d,%d,%d,%d,%u,%u,0,1,1,\"%s\"", M + 14, M + 6, 300, 22, KW_F_S, DIM, SURF,
        s.numActive ? "entered" : "type a number on the keypad");
    out("xstr %d,%d,%d,%d,%d,%u,%u,2,1,1,\"%s\"", M + 14, M + 26, 440, 74, KW_F_XL, TXT, SURF, v);
    out("xstr %d,%d,%d,%d,%d,%u,%u,0,1,1,\"%s\"", M + 462, M + 60, 70, 30, KW_F_S, DIM, SURF,
        s.measure == 0 ? "mm" : (s.measure == 1 ? "in" : "TPI"));
  }
  button(71, 556, M, 112, 104, SURF2, TXT, KW_F_M, "DEL", "digit", K_BACKSPACE);
  button(72, 676, M, 116, 104, SURF2, TXT, KW_F_M, "CANCEL", "", s.numActive ? KW_NUM_CANCEL : U_MAIN);

  int gx = M, gy = 144, bw = 190, bh = 76;
  if (numPad_) {
    text(73, M + 6, 116, 600, 24, KW_F_S, DIM, BG, 0, "digits (fallback if the panel keypad fails)");
    const char* keys[12] = {"1", "2", "3", "4", "5", "6", "7", "8", "9", "0", ".", "DONE"};
    int codes[12] = {K_0 + 1, K_0 + 2, K_0 + 3, K_0 + 4, K_0 + 5, K_0 + 6, K_0 + 7, K_0 + 8, K_0 + 9, K_0, KW_DOT, U_NUM_GRID};
    for (int i = 0; i < 12; i++) {
      int col = i % 4, row = i / 4;
      button(74 + i, gx + col * (bw + 8), gy + row * (bh + 8) + 12, bw, bh + 10, i == 11 ? BLUE_DK : SURF2, TXT,
             i < 10 ? KW_F_L : KW_F_M, keys[i], "", codes[i]);
    }
    for (int i = 12; i < 16; i++) cache_[74 + i] = 0;
    return;
  }
  text(73, M + 6, 116, 600, 24, KW_F_S, DIM, BG, 0, "what is this number?");
  struct B { const char* l; const char* sub; int code; uint16_t bg; };
  int ro[4];
  kwCycleFields(s, ro);
  bool pm = kwPassMode(s.mode);
  B bs[8];
  int n = 0;
  bool xs = pm || s.mode != 0, zs = pm ? s.mode != 6 : s.mode != 1;      // FEED: same Z, FEED X i GROOVE: same Ø
  if (xs) for (int k = 2; k < 4; k++) { int f = pm ? ro[k] : k == 2 ? KW_FD_XOUT : KW_FD_XIN; bs[n++] = {kwFieldName(s, f), "at this Ø", KW_FIELD_SET + f, BLUE_DK}; }
  if (zs) for (int k = 0; k < 2; k++) { int f = pm ? ro[k] : k == 0 ? KW_FD_ZR : KW_FD_ZL; bs[n++] = {kwFieldName(s, f), "at this Z", KW_FIELD_SET + f, BLUE_DK}; }
  bs[n++] = {s.mode == 7 ? "PITCH" : "FEED", "mm per rev", KW_FIELD_SET + KW_FD_FEED, SURF2};
  if (pm) bs[n++] = {"PASSES", "how many", KW_FIELD_SET + KW_FD_PASSES, SURF2};
  bs[n++] = {"MEASURED Ø", "the part here has this Ø", K_DIAMETER, SURF2};
  if (n < 8) bs[n++] = {"123", "digits on the screen", U_NUM_PAD, SURF};
  for (int i = 0; i < 8; i++) {
    if (i >= n) { cache_[74 + i] = 0; continue; }
    bool en = s.numActive || bs[i].code == U_NUM_PAD;
    button(74 + i, M + (i % 2) * 396, 144 + (i / 2) * 82, 388, 74, en ? bs[i].bg : SURF, en ? TXT : FAINT, KW_F_M, bs[i].l, bs[i].sub, en ? bs[i].code : 0);
  }
}

// ---- os
void KwUi::drawAxisPage(const KwUiState& s, bool isX) {
  const KwAxisView& a = isX ? s.x : s.z;
  drawHeader(90, isX ? "X axis  (cross slide)" : "Z axis  (carriage)");
  char v[32] = "-", r[48] = "";
  if (a.active && a.enabled) {
    long du = a.posDu;
    if (isX && xDia_) du = 2 * (du < 0 ? -du : du);
    kwFmtLen(v, sizeof(v), du, s.measure, 3);
    if (isX) {
      char t[24];
      kwFmtLen(t, sizeof(t), xDia_ ? a.posDu : 2 * (a.posDu < 0 ? -a.posDu : a.posDu), s.measure, 3);
      snprintf(r, sizeof(r), xDia_ ? "radius %s" : "Ø %s", t);
    }
  }
  char d[96];
  snprintf(d, sizeof(d), "a%d|%s|%s", isX, v, r);
  if (dirty(92, fnv(d))) {
    rrect(M, 72, W - 2 * M, 120, 12, SURF);
    out("xstr %d,%d,%d,%d,%d,%u,%u,0,1,1,\"%s\"", M + 16, 80, 300, 28, KW_F_M, DIM, SURF, isX ? (xDia_ ? "Ø" : "radius") : "position");
    out("xstr %d,%d,%d,%d,%d,%u,%u,0,1,1,\"%s\"", M + 16, 150, 300, 30, KW_F_S, DIM, SURF, r);
    out("xstr %d,%d,%d,%d,%d,%u,%u,2,1,1,\"%s\"", M + 300, 90, W - 2 * M - 320, 96, KW_F_XXL, TXT, SURF, v);
  }
  int bw = 252, bh = 120, y1 = 208, y2 = 208 + bh + 12;
  if (isX) {
    button(93, M, y1, bw, bh, SURF2, TXT, KW_F_M, "ZERO X", "position = 0", K_X);
    button(94, M + bw + 12, y1, bw, bh, SURF2, TXT, KW_F_M, "MEASURED Ø", "enter diameter", U_NUM_OPEN);
    button(95, M + 2 * (bw + 12), y1, bw, bh, a.enabled ? SURF2 : AMBER_DK, a.enabled ? TXT : AMBER, KW_F_M,
           a.enabled ? "DISABLE AXIS" : "ENABLE AXIS", a.enabled ? "move by handwheel" : "axis disabled", K_X_ENA);
    button(96, M, y2, bw, bh, a.hasStopA ? AMBER_DK : SURF, a.hasStopA ? AMBER : TXT, KW_F_M, "END Ø", a.hasStopA ? "clear" : "set here", K_STOPU);
    button(97, M + bw + 12, y2, bw, bh, a.hasStopB ? AMBER_DK : SURF, a.hasStopB ? AMBER : TXT, KW_F_M, "START Ø", a.hasStopB ? "clear" : "set here", K_STOPD);
    button(98, M + 2 * (bw + 12), y2, bw, bh, a.hasGuide ? AMBER_DK : SURF, a.hasGuide ? AMBER : TXT, KW_F_M,
           xDia_ ? "SHOW RADIUS" : "SHOW Ø", a.hasGuide ? "Pi target active" : "display mode", KW_XDIA_TOGGLE);
  } else {
    button(93, M, y1, bw, bh, SURF2, TXT, KW_F_M, "ZERO Z", "position = 0", K_Z);
    button(94, M + bw + 12, y1, bw, bh, SURF2, TXT, KW_F_M, "ZERO Z + VALUE", "zero ahead of tool", U_NUM_OPEN);
    button(95, M + 2 * (bw + 12), y1, bw, bh, a.enabled ? SURF2 : AMBER_DK, a.enabled ? TXT : AMBER, KW_F_M,
           a.enabled ? "DISABLE AXIS" : "ENABLE AXIS", a.enabled ? "move by handwheel" : "axis disabled", K_Z_ENA);
    button(96, M, y2, bw, bh, a.hasStopA ? AMBER_DK : SURF, a.hasStopA ? AMBER : TXT, KW_F_M, "END Z", a.hasStopA ? "clear" : "set here", K_STOPL);
    button(97, M + bw + 12, y2, bw, bh, a.hasStopB ? AMBER_DK : SURF, a.hasStopB ? AMBER : TXT, KW_F_M, "START Z", a.hasStopB ? "clear" : "set here", K_STOPR);
    button(98, M + 2 * (bw + 12), y2, bw, bh, a.hasGuide ? AMBER_DK : SURF, a.hasGuide ? AMBER : FAINT, KW_F_M,
           "CLEAR TARGET", a.hasGuide ? "guide target from Pi" : "no target", a.hasGuide ? KW_GUIDE_CLEAR : 0);
  }
}

// ---- ustawienia
void KwUi::drawSettings(const KwUiState& s) {
  drawHeader(50, "Settings");
  int bw = 252, bh = 110, y1 = 72, y2 = 72 + bh + 12;
  char v[48], st[24];
  button(52, M, y1, bw, bh, SURF2, TXT, KW_F_M, "UNITS", s.measure == 0 ? "now: mm" : (s.measure == 1 ? "now: inch" : "now: TPI"), K_MEASURE);
  kwFmtLen(st, sizeof(st), s.stepDu, s.measure, 3);
  snprintf(v, sizeof(v), "now: %s", st);
  button(53, M + bw + 12, y1, bw, bh, SURF2, TXT, KW_F_M, "JOG STEP", v, K_STEP);
  snprintf(v, sizeof(v), "now: ×%d", s.starts);
  button(54, M + 2 * (bw + 12), y1, bw, bh, SURF2, TXT, KW_F_M, "MULTI-START", v, K_MULTISTART);
  button(55, M, y2, bw, bh, SURF2, TXT, KW_F_M, "REVERSE PITCH", "left / right hand", K_REVERSE);
  button(56, M + bw + 12, y2, bw, bh, SURF2, TXT, KW_F_M, xDia_ ? "X: DIAMETER" : "X: RADIUS", "change display", KW_XDIA_TOGGLE);
  button(57, M + 2 * (bw + 12), y2, bw, bh, SURF, DIM, KW_F_M, "CLASSIC SCREEN", "NanoELS h5.tft", KW_UI_CLASSIC);
  char info[160];
  snprintf(info, sizeof(info), "IP %s   ·   Pi: %s   ·   firmware %s", s.ip && s.ip[0] ? s.ip : "no network",
           s.piConnected ? "connected" : "none", s.fw ? s.fw : "");
  char d[200];
  snprintf(d, sizeof(d), "i|%s", info);
  if (dirty(58, fnv(d))) {
    rrect(M, 316, W - 2 * M, 72, 12, SURF);
    out("xstr %d,%d,%d,%d,%d,%u,%u,0,1,1,\"%s\"", M + 16, 316, W - 2 * M - 32, 72, KW_F_S, DIM, SURF, info);
  }
  text(59, M + 8, 400, W - 2 * M - 16, 72, KW_F_S, FAINT, BG, 0,
       "4x4 keypad: digits, D point, * delete, # confirm, A jog step, B reverse, C measured Ø.");
}
