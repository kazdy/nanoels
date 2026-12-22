// KW UI: interfejs Nextion 800x480 rysowany z firmware. Opis: kw/docs/interfejs.md, rozdzial 3.
#include "kw_ui.h"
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
};

static constexpr uint16_t C(uint32_t rgb) {
  return (uint16_t)((((rgb >> 16) & 0xF8) << 8) | (((rgb >> 8) & 0xFC) << 3) | ((rgb & 0xFF) >> 3));
}
static const uint16_t BG = C(0x0D1117), SURF = C(0x161B22), SURF2 = C(0x21262D),
    TXT = C(0xE6EDF3), DIM = C(0x8B949E), FAINT = C(0x6E7681), BLUE = C(0x1F6FEB), BLUE_DK = C(0x0D2D5E),
    GREEN = C(0x238636), AMBER = C(0xD29922), AMBER_DK = C(0x3A2905), RED = C(0xDA3633),
    RED_DK = C(0x4A0D0D), PRESS = C(0x3A4250), WHITE = C(0xFFFFFF);

static const int W = 800, H = 480, M = 8;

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

static const char* MODE_NAMES[] = {"SKRZYNKA", "SKRZYNKA X", "ASYNC", "STOŻEK", "TOCZENIE", "PLANOWANIE",
                                   "PRZECINANIE", "GWINT", "ELIPSA", "PROGRAM", "OŚ Y", "JOYSTICK", "ROWEK"};
static const char* MODE_HINTS[] = {"posuw Z / gwint", "posuw X", "posuw bez wrzeciona", "stożek",
                                   "toczenie, przejścia", "planowanie", "przecinanie", "gwint, przejścia",
                                   "elipsa / kula", "G-code z pamięci", "podzielnica", "posuw joystickiem",
                                   "dłutowanie rowka"};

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
      case U_MODES: go(MODES); return r;
      case U_SETTINGS: go(SETTINGS); return r;
      case U_AXIS_X: go(AXIS_X); return r;
      case U_AXIS_Z: go(AXIS_Z); return r;
      case U_NUM_PAD: numPad_ = true; full_ = true; return r;
      case U_NUM_GRID: numPad_ = false; full_ = true; return r;
      case U_NUM_OPEN: numPad_ = true; numOpenedByTouch_ = true; go(NUM); return r;
      case KW_XDIA_TOGGLE: xDia_ = !xDia_; full_ = true; r.code = KW_XDIA_TOGGLE; pressedCode_ = 0; return r;
    }
    if (h.code >= K_MODE_GEARS && h.code <= K_MODE_SLOT) go(MAIN);
    if (h.code == KW_NUM_CANCEL) { numOpenedByTouch_ = false; go(MAIN); }
    r.code = h.code;
    pressedCode_ = h.code;
    return r;
  }
  return r;
}

// ---------------------------------------------------------------- rysowanie
void KwUi::render(const KwUiState& s) {
  // Wpisywanie liczby (klawiatura 4x4 albo dotyk) otwiera ekran liczby; po uzyciu liczby wraca do glownego.
  if (s.numActive && !lastNumActive_ && page_ != NUM) { numPad_ = false; go(NUM); }
  if (!s.numActive && lastNumActive_ && page_ == NUM) { numOpenedByTouch_ = false; go(MAIN); }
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
  }
  drawnPage_ = page_;
  full_ = false;
}

void KwUi::drawHeader(int slot, const char* title) {
  text(slot, M + 8, M, 600, 56, KW_F_M, TXT, BG, 0, title);
  button(slot + 1, W - M - 150, M, 150, 56, SURF2, TXT, KW_F_M, "WRÓĆ", "", U_MAIN);
}

// ---- ekran glowny
void KwUi::drawMain(const KwUiState& s) {
  drawTopBar(s);
  drawAxisRow(s, true, 80);
  drawAxisRow(s, false, 200);
  drawInfoBar(s);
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
  button(2, M, y, 220, h, BLUE_DK, TXT, KW_F_M, kwModeName(s.mode), "tryb", U_MODES);
  const char* st = s.sync ? "SYNC" : (s.on ? "PRACA" : "WYŁ.");
  uint16_t stBg = s.sync ? AMBER : (s.on ? GREEN : SURF2);
  uint16_t stFg = s.on || s.sync ? WHITE : DIM;
  button(3, 236, y, 120, h, stBg, stFg, KW_F_M, st, "", K_OFF);
  char p[40], v[48];
  kwFmtPitch(p, sizeof(p), s.duprDu, s.measure);
  if (s.starts > 1) snprintf(v, sizeof(v), "%s ×%d", p, s.starts);
  else snprintf(v, sizeof(v), "%s", p);
  const char* unit = s.measure == 0 ? "skok  mm/obr" : (s.measure == 1 ? "skok  cal/obr" : "skok  zw/cal");
  panel(4, 364, y, 248, h, SURF, KW_F_S, DIM, unit, KW_F_L, TXT, v, U_NUM_OPEN);
  button(5, 620, y, 76, h, SURF, TXT, KW_F_M, s.measure == 0 ? "mm" : (s.measure == 1 ? "cal" : "TPI"), "", K_MEASURE);
  button(6, 704, y, 88, h, SURF, s.piConnected ? GREEN : FAINT, KW_F_M, "MENU", s.piConnected ? "Pi ok" : "", U_SETTINGS);
}

void KwUi::drawAxisRow(const KwUiState& s, bool isX, int y) {
  const KwAxisView& a = isX ? s.x : s.z;
  int base = isX ? 10 : 20;
  int h = 112;
  bool on = a.active && a.enabled;
  button(base, M, y, 104, h, on ? SURF2 : BG, on ? TXT : FAINT, KW_F_XL, isX ? "X" : "Z",
         !a.active ? "brak" : (!a.enabled ? "wył." : (isX ? (xDia_ ? "Ø" : "r") : "")), isX ? U_AXIS_X : U_AXIS_Z);

  char v[32] = "-";
  if (a.active && a.enabled) {
    long du = a.posDu;
    if (isX && xDia_) du = 2 * (du < 0 ? -du : du);
    kwFmtLen(v, sizeof(v), du, s.measure, 3);
  }
  // pole wartosci + ewentualnie droga do celu prowadzenia
  char g[48] = "";
  if (a.hasGuide && a.active) {
    char d[24];
    long dd = a.guideDu - a.posDu;
    if (isX && xDia_) dd = 2 * (labs(a.guideDu) - labs(a.posDu));   // roznica srednic
    kwFmtLen(d, sizeof(d), dd, s.measure, 3);
    snprintf(g, sizeof(g), "do celu %s", d);
  }
  char dsc[120];
  snprintf(dsc, sizeof(dsc), "v%d|%s|%s|%d", y, v, g, on);
  if (dirty(base + 1, fnv(dsc))) {
    rrect(120, y, 440, h, 12, SURF);
    if (g[0]) out("xstr %d,%d,%d,%d,%d,%u,%u,0,1,1,\"%s\"", 134, y + 6, 300, 22, KW_F_S, AMBER, SURF, g);
    out("xstr %d,%d,%d,%d,%d,%u,%u,2,1,1,\"%s\"", 132, y + 28, 416, h - 32, KW_F_XXL, on ? TXT : FAINT, SURF, v);
  }
  hit(120, y, 440, h, isX ? U_AXIS_X : U_AXIS_Z, base + 1);

  // ograniczniki: odleglosc od ogranicznika (ruch narzedzia), dotkniecie = ustaw / usun
  for (int k = 0; k < 2; k++) {
    bool has = k == 0 ? a.hasStopA : a.hasStopB;
    long stop = k == 0 ? a.stopADu : a.stopBDu;
    const char* lab = isX ? (k == 0 ? "ogr. X+" : "ogr. X-") : (k == 0 ? "ogr. lewy" : "ogr. prawy");
    int code = isX ? (k == 0 ? K_STOPU : K_STOPD) : (k == 0 ? K_STOPL : K_STOPR);
    char val[24] = "ustaw";
    if (has) kwFmtLen(val, sizeof(val), stop - a.posDu, s.measure, 2);
    panel(base + 2 + k, 568 + k * 116, y, 108, h, has ? AMBER_DK : SURF, KW_F_S, has ? AMBER : DIM, lab,
          has ? KW_F_M : KW_F_S, has ? AMBER : FAINT, val, a.active ? code : 0);
  }
}

void KwUi::drawInfoBar(const KwUiState& s) {
  int y = 320, h = 72, w = 190;
  char v[40];
  snprintf(v, sizeof(v), "%d", s.rpm);
  panel(30, M, y, w, h, SURF, KW_F_S, DIM, "obr/min", KW_F_L, TXT, v, 0);
  if (s.gcodeName) {
    char l[64];
    snprintf(l, sizeof(l), "program  %s", s.gcodeName);
    panel(31, 206, y, 388, h, SURF, KW_F_S, DIM, l, KW_F_M, TXT, s.gcodeCmd ? s.gcodeCmd : "", 0);
    cache_[32] = 0;
  } else {
    snprintf(v, sizeof(v), "%.2f°", s.angleDeg);
    panel(31, 206, y, w, h, SURF, KW_F_S, DIM, "kąt wrzeciona", KW_F_L, TXT, v, 0);
    snprintf(v, sizeof(v), "%.2f", s.turns);
    panel(32, 404, y, w, h, SURF, KW_F_S, DIM, "obroty", KW_F_L, TXT, v, 0);
  }
  kwFmtLen(v, sizeof(v), s.stepDu, s.measure, 3);
  panel(33, 602, y, w, h, SURF2, KW_F_S, DIM, "krok ruchu  (zmień)", KW_F_L, TXT, v, K_STEP);
}

void KwUi::drawContextBar(const KwUiState& s) {
  int y = 400, h = 72;
  // przyciski od prawej: START/STOP, potem kontekstowe
  struct B { const char* l; const char* sub; int code; int w; uint16_t bg; uint16_t fg; };
  B bs[4];
  int n = 0;
  if (s.on) bs[n++] = {"STOP", "", K_OFF, 132, RED, WHITE};
  else bs[n++] = {"START", "", K_ON, 132, GREEN, WHITE};
  switch (s.ctx) {
    case KW_CTX_PITCH: bs[n++] = {"+", "skok", K_PLUS, 92, SURF2, TXT}; bs[n++] = {"-", "skok", K_MINUS, 92, SURF2, TXT}; break;
    case KW_CTX_PASSES: bs[n++] = {"+", "przejścia", K_PLUS, 92, SURF2, TXT}; bs[n++] = {"-", "przejścia", K_MINUS, 92, SURF2, TXT}; break;
    case KW_CTX_STARTS:
      bs[n++] = {"+", "wejścia", K_PLUS, 92, SURF2, TXT}; bs[n++] = {"-", "wejścia", K_MINUS, 92, SURF2, TXT};
      bs[n++] = {"ZMIEŃ", "kierunek", K_LEFT, 112, BLUE_DK, TXT}; break;
    case KW_CTX_DIRECTION: bs[n++] = {"ZMIEŃ", "kierunek", K_LEFT, 192, BLUE_DK, TXT}; break;
    case KW_CTX_PROGRAM: bs[n++] = {"NAST.", "program", K_DOWN, 112, SURF2, TXT}; bs[n++] = {"POPRZ.", "program", K_UP, 112, SURF2, TXT}; break;
    default: break;
  }
  uint32_t sig = (uint32_t)n * 131u + (uint32_t)s.ctx * 7u + (s.on ? 1u : 0u);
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
  char lab[48] = "";
  if (s.kbdToPi) snprintf(lab, sizeof(lab), "klawiatura: ekran Pi");
  else if (!s.on && s.lastSetupIndex > 0 && s.setupIndex > 0) snprintf(lab, sizeof(lab), "krok %d z %d", s.setupIndex, s.lastSetupIndex);
  else snprintf(lab, sizeof(lab), "%s", kwModeHint(s.mode));
  char d[200];
  snprintf(d, sizeof(d), "c%d|%u|%s|%s", pw, bg, lab, s.prompt ? s.prompt : "");
  if (dirty(45, fnv(d))) {
    rrect(M, y, pw, h, 10, bg);
    char p[96];
    clean(p, sizeof(p), s.prompt ? s.prompt : "");
    out("xstr %d,%d,%d,%d,%d,%u,%u,0,1,1,\"%s\"", M + 14, y + 4, pw - 28, 22, KW_F_S, fg == TXT ? DIM : fg, bg, lab);
    out("xstr %d,%d,%d,%d,%d,%u,%u,0,1,1,\"%s\"", M + 14, y + 28, pw - 28, 40, KW_F_M, fg, bg, p);
  }
}

// ---- tryby
void KwUi::drawModes(const KwUiState& s) {
  drawHeader(50, "Wybierz tryb");
  static const int order[] = {0, 1, 4, 5, 3, 6, 7, 12, 2, 8, 9, 11, 10};
  static const int codes[] = {K_MODE_GEARS, K_MODE_XGEAR, K_MODE_ASYNC, K_MODE_CONE, K_MODE_TURN, K_MODE_FACE,
                              K_MODE_CUT, K_MODE_THREAD, K_MODE_ELLIPSE, K_MODE_GCODE, K_MODE_Y, K_MODE_JOYSTICK,
                              K_MODE_SLOT};
  int tw = 190, th = 94;
  for (int i = 0; i < 13; i++) {
    int m = order[i];
    int col = i % 4, row = i / 4;
    int x = M + col * (tw + 8), y = 72 + row * (th + 8);
    bool cur = m == s.mode;
    button(52 + i, x, y, tw, th, cur ? BLUE : SURF, cur ? WHITE : TXT, KW_F_M, kwModeName(m), kwModeHint(m), codes[m]);
  }
}

// ---- liczba
void KwUi::drawNum(const KwUiState& s) {
  char v[32];
  if (s.numActive) {
    if (s.numTarget && (strcmp(s.numTarget, "PRZEJŚCIA") == 0)) snprintf(v, sizeof(v), "%ld", s.numRaw);
    else if (s.numTarget && strcmp(s.numTarget, "STOŻEK") == 0) snprintf(v, sizeof(v), "%.5f", s.numRaw / 100000.0);
    else kwFmtPitch(v, sizeof(v), s.numDu, s.measure);
  } else {
    snprintf(v, sizeof(v), "-");
  }
  char d[96];
  snprintf(d, sizeof(d), "n|%s|%d", v, s.measure);
  if (dirty(70, fnv(d))) {
    rrect(M, M, 540, 104, 12, SURF);
    out("xstr %d,%d,%d,%d,%d,%u,%u,0,1,1,\"%s\"", M + 14, M + 6, 300, 22, KW_F_S, DIM, SURF,
        s.numActive ? "wpisano" : "wpisz liczbę klawiaturą");
    out("xstr %d,%d,%d,%d,%d,%u,%u,2,1,1,\"%s\"", M + 14, M + 26, 440, 74, KW_F_XL, TXT, SURF, v);
    out("xstr %d,%d,%d,%d,%d,%u,%u,0,1,1,\"%s\"", M + 462, M + 60, 70, 30, KW_F_S, DIM, SURF,
        s.measure == 0 ? "mm" : (s.measure == 1 ? "cal" : "zw/cal"));
  }
  button(71, 556, M, 112, 104, SURF2, TXT, KW_F_M, "KASUJ", "cyfrę", K_BACKSPACE);
  button(72, 676, M, 116, 104, SURF2, TXT, KW_F_M, "ANULUJ", "", s.numActive ? KW_NUM_CANCEL : U_MAIN);

  int gx = M, gy = 144, bw = 190, bh = 76;
  if (numPad_) {
    text(73, M + 6, 116, 600, 24, KW_F_S, DIM, BG, 0, "cyfry (zapas, gdy klawiatura panelu nie działa)");
    const char* keys[12] = {"1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "+1", "GOTOWE"};
    int codes[12] = {K_0 + 1, K_0 + 2, K_0 + 3, K_0 + 4, K_0 + 5, K_0 + 6, K_0 + 7, K_0 + 8, K_0 + 9, K_0, K_PLUS, U_NUM_GRID};
    for (int i = 0; i < 12; i++) {
      int col = i % 4, row = i / 4;
      button(74 + i, gx + col * (bw + 8), gy + row * (bh + 8) + 12, bw, bh + 10, i == 11 ? BLUE_DK : SURF2, TXT,
             i < 10 ? KW_F_L : KW_F_M, keys[i], "", codes[i]);
    }
    for (int i = 12; i < 16; i++) cache_[74 + i] = 0;
    return;
  }
  text(73, M + 6, 116, 600, 24, KW_F_S, DIM, BG, 0, "użyj jako  (ogranicznik i jazda: odległość od pozycji)");
  struct B { const char* l; const char* sub; int code; uint16_t bg; };
  B bs[16] = {
    {s.numTarget ? s.numTarget : "SKOK", "zatwierdź", K_ON, GREEN},
    {"Ø X", "z pomiaru", K_DIAMETER, SURF2},
    {"ZERO X", "tu + liczba", K_X, SURF2},
    {"ZERO Z", "tu + liczba", K_Z, SURF2},
    {"KROK", "ruchu ręcznego", K_STEP, SURF2},
    {"-", "zmniejsz", K_MINUS, SURF2},
    {"+", "zwiększ", K_PLUS, SURF2},
    {"123", "cyfry na ekranie", U_NUM_PAD, BLUE_DK},
    {"OGR. LEWY", "", K_STOPL, SURF},
    {"OGR. PRAWY", "", K_STOPR, SURF},
    {"OGR. X+", "", K_STOPU, SURF},
    {"OGR. X-", "", K_STOPD, SURF},
    {"JEDŹ LEWO", "o liczbę", K_LEFT, SURF},
    {"JEDŹ PRAWO", "o liczbę", K_RIGHT, SURF},
    {"JEDŹ X+", "o liczbę", K_UP, SURF},
    {"JEDŹ X-", "o liczbę", K_DOWN, SURF},
  };
  for (int i = 0; i < 16; i++) {
    int col = i % 4, row = i / 4;
    bool en = s.numActive || bs[i].code == U_NUM_PAD;
    button(74 + i, gx + col * (bw + 8), gy + row * (bh + 8), bw, bh, en ? bs[i].bg : SURF, en ? (bs[i].bg == GREEN ? WHITE : TXT) : FAINT,
           (strlen(bs[i].l) <= 3) ? KW_F_L : KW_F_M, bs[i].l, bs[i].sub, en ? bs[i].code : 0);
  }
}

// ---- os
void KwUi::drawAxisPage(const KwUiState& s, bool isX) {
  const KwAxisView& a = isX ? s.x : s.z;
  drawHeader(90, isX ? "Oś X  (suport poprzeczny)" : "Oś Z  (suport wzdłużny)");
  char v[32] = "-", r[48] = "";
  if (a.active && a.enabled) {
    long du = a.posDu;
    if (isX && xDia_) du = 2 * (du < 0 ? -du : du);
    kwFmtLen(v, sizeof(v), du, s.measure, 3);
    if (isX) {
      char t[24];
      kwFmtLen(t, sizeof(t), xDia_ ? a.posDu : 2 * (a.posDu < 0 ? -a.posDu : a.posDu), s.measure, 3);
      snprintf(r, sizeof(r), xDia_ ? "promień %s" : "Ø %s", t);
    }
  }
  char d[96];
  snprintf(d, sizeof(d), "a%d|%s|%s", isX, v, r);
  if (dirty(92, fnv(d))) {
    rrect(M, 72, W - 2 * M, 120, 12, SURF);
    out("xstr %d,%d,%d,%d,%d,%u,%u,0,1,1,\"%s\"", M + 16, 80, 300, 28, KW_F_M, DIM, SURF, isX ? (xDia_ ? "Ø" : "promień") : "pozycja");
    out("xstr %d,%d,%d,%d,%d,%u,%u,0,1,1,\"%s\"", M + 16, 150, 300, 30, KW_F_S, DIM, SURF, r);
    out("xstr %d,%d,%d,%d,%d,%u,%u,2,1,1,\"%s\"", M + 300, 90, W - 2 * M - 320, 96, KW_F_XXL, TXT, SURF, v);
  }
  int bw = 252, bh = 120, y1 = 208, y2 = 208 + bh + 12;
  if (isX) {
    button(93, M, y1, bw, bh, SURF2, TXT, KW_F_M, "ZERO X", "pozycja = 0", K_X);
    button(94, M + bw + 12, y1, bw, bh, SURF2, TXT, KW_F_M, "Ø Z POMIARU", "wpisz średnicę", U_NUM_OPEN);
    button(95, M + 2 * (bw + 12), y1, bw, bh, a.enabled ? SURF2 : AMBER_DK, a.enabled ? TXT : AMBER, KW_F_M,
           a.enabled ? "WYŁĄCZ OŚ" : "WŁĄCZ OŚ", a.enabled ? "ręcznie korbą" : "oś wyłączona", K_X_ENA);
    button(96, M, y2, bw, bh, a.hasStopA ? AMBER_DK : SURF, a.hasStopA ? AMBER : TXT, KW_F_M, "OGR. X+", a.hasStopA ? "usuń" : "ustaw tutaj", K_STOPU);
    button(97, M + bw + 12, y2, bw, bh, a.hasStopB ? AMBER_DK : SURF, a.hasStopB ? AMBER : TXT, KW_F_M, "OGR. X-", a.hasStopB ? "usuń" : "ustaw tutaj", K_STOPD);
    button(98, M + 2 * (bw + 12), y2, bw, bh, a.hasGuide ? AMBER_DK : SURF, a.hasGuide ? AMBER : TXT, KW_F_M,
           xDia_ ? "POKAŻ PROMIEŃ" : "POKAŻ Ø", a.hasGuide ? "cel z Pi aktywny" : "sposób wyświetlania", KW_XDIA_TOGGLE);
  } else {
    button(93, M, y1, bw, bh, SURF2, TXT, KW_F_M, "ZERO Z", "pozycja = 0", K_Z);
    button(94, M + bw + 12, y1, bw, bh, SURF2, TXT, KW_F_M, "ZERO Z + LICZBA", "zero przed nożem", U_NUM_OPEN);
    button(95, M + 2 * (bw + 12), y1, bw, bh, a.enabled ? SURF2 : AMBER_DK, a.enabled ? TXT : AMBER, KW_F_M,
           a.enabled ? "WYŁĄCZ OŚ" : "WŁĄCZ OŚ", a.enabled ? "ręcznie korbą" : "oś wyłączona", K_Z_ENA);
    button(96, M, y2, bw, bh, a.hasStopA ? AMBER_DK : SURF, a.hasStopA ? AMBER : TXT, KW_F_M, "OGR. LEWY", a.hasStopA ? "usuń" : "ustaw tutaj", K_STOPL);
    button(97, M + bw + 12, y2, bw, bh, a.hasStopB ? AMBER_DK : SURF, a.hasStopB ? AMBER : TXT, KW_F_M, "OGR. PRAWY", a.hasStopB ? "usuń" : "ustaw tutaj", K_STOPR);
    button(98, M + 2 * (bw + 12), y2, bw, bh, a.hasGuide ? AMBER_DK : SURF, a.hasGuide ? AMBER : FAINT, KW_F_M,
           "USUŃ CEL", a.hasGuide ? "cel prowadzenia z Pi" : "brak celu", a.hasGuide ? KW_GUIDE_CLEAR : 0);
  }
}

// ---- ustawienia
void KwUi::drawSettings(const KwUiState& s) {
  drawHeader(50, "Ustawienia");
  int bw = 252, bh = 110, y1 = 72, y2 = 72 + bh + 12;
  char v[48], st[24];
  button(52, M, y1, bw, bh, SURF2, TXT, KW_F_M, "JEDNOSTKI", s.measure == 0 ? "teraz: mm" : (s.measure == 1 ? "teraz: cal" : "teraz: TPI"), K_MEASURE);
  kwFmtLen(st, sizeof(st), s.stepDu, s.measure, 3);
  snprintf(v, sizeof(v), "teraz: %s", st);
  button(53, M + bw + 12, y1, bw, bh, SURF2, TXT, KW_F_M, "KROK RUCHU", v, K_STEP);
  snprintf(v, sizeof(v), "teraz: ×%d", s.starts);
  button(54, M + 2 * (bw + 12), y1, bw, bh, SURF2, TXT, KW_F_M, "WIELOWEJŚCIOWY", v, K_MULTISTART);
  button(55, M, y2, bw, bh, SURF2, TXT, KW_F_M, "ODWRÓĆ SKOK", "gwint lewy / prawy", K_REVERSE);
  button(56, M + bw + 12, y2, bw, bh, SURF2, TXT, KW_F_M, xDia_ ? "X: ŚREDNICA" : "X: PROMIEŃ", "zmień wyświetlanie", KW_XDIA_TOGGLE);
  button(57, M + 2 * (bw + 12), y2, bw, bh, SURF, DIM, KW_F_M, "KLASYCZNY EKRAN", "h5.tft z NanoELS", KW_UI_CLASSIC);
  char info[160];
  snprintf(info, sizeof(info), "IP %s   ·   Pi: %s   ·   firmware %s", s.ip && s.ip[0] ? s.ip : "brak sieci",
           s.piConnected ? "połączone" : "brak", s.fw ? s.fw : "");
  char d[200];
  snprintf(d, sizeof(d), "i|%s", info);
  if (dirty(58, fnv(d))) {
    rrect(M, 316, W - 2 * M, 72, 12, SURF);
    out("xstr %d,%d,%d,%d,%d,%u,%u,0,1,1,\"%s\"", M + 16, 316, W - 2 * M - 32, 72, KW_F_S, DIM, SURF, info);
  }
  text(59, M + 8, 400, W - 2 * M - 16, 72, KW_F_S, FAINT, BG, 0,
       "Klawiatura 4×4: cyfry, * kasuj, # potwierdź, A krok, B odwróć skok, C Ø z pomiaru, D jednostki.");
}
