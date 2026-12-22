// KW UI: interfejs Nextion 800x480 rysowany z firmware (fork kazdy/nanoels, galaz kaz-els).
// Przenosny C++ (bez Arduino): ten sam kod dziala na ESP32 i w symulatorze kw/sim.
// Projekt HMI zawiera tylko pusta strone i czcionki (kw/docs/nextion-hmi.md).
#pragma once
#include <stdint.h>

// Czcionki w projekcie HMI (kolejnosc dodania w Nextion Editorze).
enum KwFont { KW_F_S = 0, KW_F_M = 1, KW_F_L = 2, KW_F_XL = 3, KW_F_XXL = 4 };

// Kody akcji uzywane tylko przez adapter w h5.ino (poza zakresem B_* 1..255).
enum KwAdapterCode {
  KW_NUM_CANCEL = 301,   // porzuc wpisywana liczbe
  KW_UI_CLASSIC = 302,   // wroc do klasycznego interfejsu (h5.tft)
  KW_XDIA_TOGGLE = 303,  // X jako srednica / promien
  KW_GUIDE_CLEAR = 304,  // usun cel prowadzenia
};

enum KwPromptKind { KW_P_INFO = 0, KW_P_ASK = 1, KW_P_WARN = 2, KW_P_ALARM = 3, KW_P_PI = 4 };

// Kontekstowe przyciski paska kreatora (dobiera adapter wg trybu i kroku).
enum KwCtx { KW_CTX_PITCH = 0, KW_CTX_PASSES = 1, KW_CTX_STARTS = 2, KW_CTX_DIRECTION = 3, KW_CTX_PROGRAM = 4, KW_CTX_NONE = 5 };

struct KwAxisView {
  bool active;      // os skonfigurowana
  bool enabled;     // naped wlaczony (nie "disabled")
  long posDu;       // pozycja wyswietlana, 0,1 um
  bool hasStopA, hasStopB;
  long stopADu, stopBDu;   // ograniczniki w ukladzie wyswietlanym
  bool hasGuide;
  long guideDu;     // cel prowadzenia w ukladzie wyswietlanym
};

struct KwUiState {
  int mode;             // MODE_* z h5.ino
  bool on;
  int sync;             // spindlePosSync != 0
  int measure;          // 0 mm, 1 cal, 2 TPI
  long duprDu;          // skok, 0,1 um / obrot (w TPI tez du)
  int starts;
  long stepDu;          // krok przejazdu recznego
  int rpm;
  float angleDeg;
  float turns;
  KwAxisView x, z;
  int setupIndex, lastSetupIndex;
  int ctx;              // KwCtx
  bool numActive;       // trwa wpisywanie liczby
  long numRaw;          // cyfry jak liczba calkowita
  long numDu;           // ta sama liczba jako dlugosc
  const char* numTarget;    // co zrobi ON z ta liczba ("SKOK", "PRZEJŚCIA", "STOŻEK")
  const char* prompt;   // komunikat kreatora po polsku (UTF-8)
  int promptKind;
  const char* gcodeName;    // NULL poza trybem GCODE
  const char* gcodeCmd;
  bool piConnected;
  bool kbdToPi;
  const char* ip;
  const char* fw;
  const char* alarm;    // NULL = brak alarmu
};

struct KwTouch { int code; bool press; };

class KwUiSink {
 public:
  virtual void cmd(const char* s) = 0;   // jedna komenda Nextion bez terminatora 0xFF 0xFF 0xFF
  virtual ~KwUiSink() {}
};

class KwUi {
 public:
  enum Page { MAIN = 0, MODES, NUM, AXIS_X, AXIS_Z, SETTINGS };

  void begin(KwUiSink* sink, bool rounded);
  void render(const KwUiState& s);                  // rysuje tylko to, co sie zmienilo
  KwTouch touch(int x, int y, bool press);          // dotyk z sendxy; zwraca akcje do wykonania
  void forceRedraw() { full_ = true; }
  void setXDiameter(bool on) { xDia_ = on; full_ = true; }
  bool xDiameter() const { return xDia_; }
  Page page() const { return page_; }

 private:
  struct Hit { int16_t x, y, w, h; int code; int slot; };
  enum { MAX_HITS = 48, MAX_SLOTS = 96 };

  KwUiSink* sink_ = 0;
  bool rounded_ = true;
  bool full_ = true;
  bool xDia_ = true;
  bool numPad_ = false;     // cyfry na ekranie (zapas, gdy klawiatura 4x4 nie dziala)
  bool numOpenedByTouch_ = false;
  bool lastNumActive_ = false;
  bool lastAlarm_ = false;
  uint32_t ctxSig_ = 0xFFFFFFFFu;
  Page page_ = MAIN;
  Page drawnPage_ = MAIN;
  uint32_t cache_[MAX_SLOTS];
  Hit hits_[MAX_HITS];
  int hitCount_ = 0;
  int pressedSlot_ = -1;
  int pressedCode_ = 0;

  void go(Page p);
  void out(const char* fmt, ...);
  void rrect(int x, int y, int w, int h, int r, uint16_t c);
  bool dirty(int slot, uint32_t h);
  void hit(int x, int y, int w, int h, int code, int slot);
  void text(int slot, int x, int y, int w, int h, int font, uint16_t fg, uint16_t bg, int align, const char* t);
  void button(int slot, int x, int y, int w, int h, uint16_t bg, uint16_t fg, int font, const char* label,
              const char* sub, int code);
  void panel(int slot, int x, int y, int w, int h, uint16_t bg, int font, uint16_t fg, const char* label,
             int vfont, uint16_t vfg, const char* value, int code);

  void drawMain(const KwUiState& s);
  void drawTopBar(const KwUiState& s);
  void drawAxisRow(const KwUiState& s, bool isX, int y);
  void drawInfoBar(const KwUiState& s);
  void drawContextBar(const KwUiState& s);
  void drawModes(const KwUiState& s);
  void drawNum(const KwUiState& s);
  void drawAxisPage(const KwUiState& s, bool isX);
  void drawSettings(const KwUiState& s);
  void drawHeader(int slot, const char* title);
};

// Formatowanie (uzywa tez adapter i Pi-protokol).
void kwFmtLen(char* buf, int n, long du, int measure, int decimals);
void kwFmtPitch(char* buf, int n, long du, int measure);
const char* kwModeName(int mode);
const char* kwModeHint(int mode);
