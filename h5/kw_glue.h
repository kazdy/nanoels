// KW fork: polaczenie interfejsu KW (kw_ui.cpp) i protokolu v2 dla Raspberry Pi z firmware H5.
// Dolaczany w h5.ino przed setup(), wiec widzi wszystkie zmienne i funkcje firmware.
// Opis: kw/docs/interfejs.md.

#define KW_FW_VERSION "kw-20261222"
#define KW_PREF_UI "kwUi"
#define KW_PREF_XDIA "kwXDia"

enum { KW_SET_NUM = 305, KW_SELECT_PROG = 306, KW_UI_KW = 307 };

struct KwRawTouch { int16_t x, y; bool press; };
struct KwAction { int16_t code; bool press; };
struct KwOut { uint8_t num; char text[120]; };   // num 255 = wszyscy klienci v2

static KwUi kwUi;
static QueueHandle_t kwTouchQ = NULL;
static QueueHandle_t kwActionQ = NULL;
static SemaphoreHandle_t kwMutex = NULL;
static volatile bool kwActive = false;
static volatile bool kwNeedInit = true;
static volatile bool kwNeedClassic = false;
static bool kwWasUploading = false;
static unsigned long kwLastTick = 0;

// protokol v2
static volatile uint32_t kwV2Mask = 0;
static char kwStatusBuf[1500];
static volatile uint32_t kwStatusSeq = 0;
static uint32_t kwSentSeq = 0;
static unsigned long kwStatusAt = 0;
static uint32_t kwStatusHash = 0;
static KwOut kwOutQ[12];
static volatile int kwOutHead = 0, kwOutTail = 0;
static volatile unsigned long kwLastPing = 0;
static volatile int kwPiHeld = 0;
static volatile bool kwKbdToPi = false;
static volatile unsigned long kwKbdLast = 0;
static volatile long kwPendingNumRaw = 0;
static String kwSelectName = "";
static volatile bool kwSelectPending = false;

// cel prowadzenia (indeks 0 = X, 1 = Z), pozycja w krokach jak Axis.pos
static volatile bool kwGuideOn[2] = {false, false};
static volatile long kwGuideSteps[2] = {0, 0};
static volatile int kwGuideStop[2] = {0, 0};

class KwNextionSink : public KwUiSink {
 public:
  void cmd(const char* s) override {
    if (tftUploadActive) return;
    Serial1.print(s);
    Serial1.write(0xFF);
    Serial1.write(0xFF);
    Serial1.write(0xFF);
  }
};
static KwNextionSink kwSink;

bool kwUiActive() { return kwActive; }

// ------------------------------------------------------------------ zrodlo programu: RAM albo plik
// Programy do KW_PROG_RAM_MAX bajtow ida do RAM jak w NanoELS (zero dostepu do flash w trakcie pracy).
// Wieksze (np. z CAM) sa czytane z LittleFS blokami po 1 KB w trakcie pracy. Plytka nie ma PSRAM do uzycia
// (GPIO 35-37 zajete), wiec caly duzy plik nie zmiescilby sie w RAM.
#define KW_PROG_RAM_MAX 49152
static bool kwProgStream = false;
static File kwProgFile;
static size_t kwProgSize = 0;              // z wirtualnym '\n' na koncu
static char kwProgBuf[1024];
static size_t kwProgBufStart = 0, kwProgBufLen = 0;

size_t kwProgLoad(const String& name) {
  if (kwProgFile) kwProgFile.close();
  kwProgStream = false;
  gcodeProgram = "";
  File f = LittleFS.open("/" + name + ".gcode", "r");
  if (!f) return 0;
  size_t size = f.size();
  if (size == 0) { f.close(); return 0; }
  if (size <= KW_PROG_RAM_MAX) {
    f.close();
    gcodeProgram = readGcodeProgram(name);
    if (gcodeProgram.length() == 0) return 0;
    gcodeProgram += '\n';  // ostatnia linia tez sie wykona
    return gcodeProgram.length();
  }
  kwProgFile = f;
  kwProgStream = true;
  kwProgSize = size + 1;
  kwProgBufStart = 0;
  kwProgBufLen = 0;
  return kwProgSize;
}

size_t kwProgLength() { return kwProgStream ? kwProgSize : gcodeProgram.length(); }

char kwProgCharAt(size_t i) {
  if (!kwProgStream) return gcodeProgram.charAt(i);
  if (i + 1 == kwProgSize) return '\n';
  if (i < kwProgBufStart || i >= kwProgBufStart + kwProgBufLen) {
    if (!kwProgFile || !kwProgFile.seek(i)) return '\n';
    kwProgBufStart = i;
    kwProgBufLen = kwProgFile.read((uint8_t*) kwProgBuf, sizeof(kwProgBuf));
    if (kwProgBufLen == 0) return '\n';
  }
  return kwProgBuf[i - kwProgBufStart];
}

// ------------------------------------------------------------------ G95: posuw na obrot
// Tokarka ma obroty ustawiane recznie, wiec program w mm/obr nie zalezy od tego, czy trafilo sie w obroty.
// Przed kazdym ruchem G1 predkosc = F * zmierzone obroty. Nie jest to synchronizacja jak w G32: przy zmianie obrotow
// w trakcie dlugiego ruchu posuw dopasuje sie dopiero na nastepnym ruchu (programy z Pi dziela ruchy na krotkie odcinki).
// G0 w trybie G95 jedzie z predkoscia ruchu recznego osi (ograniczenie w updateAxisSpeeds).
static bool kwPerRev = false;
static float kwFeedRev = 0;          // w jednostkach programu na obrot
static int kwModal = 0;              // ostatni jawny G0/G1 (linie bez G w G95 nie moga stac sie szybkim ruchem)

bool kwSpindleRequired() { return kwPerRev; }

void kwSetFeedMode(bool perRev) { kwPerRev = perRev; if (!perRev) kwFeedRev = 0; }

bool kwFeedPerRevSet(float feed) {
  if (!kwPerRev) return false;
  kwFeedRev = feed;
  return true;
}

void kwBeforeMove(const String& command, int op) {
  bool hasG = command.length() > 0 && command.charAt(0) == 'G';
  if (hasG) kwModal = op;
  if (!kwPerRev) return;
  int motion = hasG ? op : kwModal;
  if (motion == 0) {
    gcodeFeedDuPerSec = 100000000;   // obciete do predkosci ruchu recznego
  } else {
    int rpm = getApproxRpm();
    if (rpm < GCODE_MIN_RPM) rpm = GCODE_MIN_RPM;  // i tak czeka na wrzeciono (SPINDLE_PAUSES_GCODE)
    gcodeFeedDuPerSec = round(kwFeedRev * gcodeUnitScaleDu() * rpm / 60.0);
  }
}

// ------------------------------------------------------------------ pauza M0/M1 (indeksowanie reczne, zmiana narzedzia)
static volatile bool kwPaused = false;
static char kwComment[48] = "";
static int kwCommentLen = 0;
static char kwPauseMsg[48] = "";
static long kwCZero = 0;                   // kat wrzeciona uznany za C = 0 (kroki enkodera)

void kwCommentChar(char c) {
  if (c == 0) { kwCommentLen = 0; kwComment[0] = 0; return; }
  if (kwCommentLen < (int) sizeof(kwComment) - 1 && (uint8_t) c >= 32) { kwComment[kwCommentLen++] = c; kwComment[kwCommentLen] = 0; }
}

void kwGcodePause() {
  strncpy(kwPauseMsg, kwComment, sizeof(kwPauseMsg) - 1);
  kwPauseMsg[sizeof(kwPauseMsg) - 1] = 0;
  kwPaused = true;
  setIsOnFromTask(false);
  beepFlag = true;
}

bool kwGcodeOnOff(bool on) {
  if (!kwPaused) return false;
  if (mode != MODE_GCODE) { kwPaused = false; return false; }
  if (on && !isOn) {
    kwPaused = false;                      // START: dalej od nastepnej linii, stan G-code (G90/G91, F, jednostki) zostaje
    setIsOnFromTask(true);
    return true;
  }
  if (!on) { kwPaused = false; gcodeProgramCharIndex = 0; }   // STOP w pauzie: koniec programu
  return false;
}

// ------------------------------------------------------------------ wrzeciono
// Logika w kw_spindle.cpp. Sprzet (KW-IO: MCP3204 pokretlo SPEED, MCP4922 0-10 V do serwa A6) dojdzie z portem KW-IO:
// do tego czasu kwSpinHwPot() zwraca -1, a obroty z programu sa tylko zaleceniem na ekranach (posuw G95 i tak
// dopasowuje sie do rzeczywistych obrotow).
#define KW_MAX_RPM 2000                // do potwierdzenia: maks. obroty serwa wrzeciona przez pasek i uchwytu K11-125
static KwSpindle kwSpin;
static KwSpindleOut kwSpinOut = {0, 1, false, false, false};
static float kwProgRpm = 0, kwCssVc = 0, kwCapRpm = 0;
static unsigned long kwG32At = 0;
static int kwSpinDir = 0;              // 3 = M3, 4 = M4, 0 = M5 / brak

static float kwSpinHwPot() { return -1; }       // TODO port KW-IO: MCP3204 kanal SPEED, 0..1
static void kwSpinHwWrite(float rpm) { (void) rpm; }   // TODO port KW-IO: MCP4922, rpm / KW_MAX_RPM * 10 V
static bool kwSpinHw() { return kwSpinHwPot() >= 0; }

void kwG32Mark() { kwG32At = millis(); }
void kwSpindleM(int op) { kwSpinDir = op == 5 ? 0 : op; if (op == 5) { kwProgRpm = 0; kwCssVc = 0; } }

void kwGcodeWords(const String& command) {
  bool hasS = command.indexOf('S') >= 0;
  float sv = hasS ? getFloat(command, 'S') : 0;
  int g = command.charAt(0) == 'G' ? getInt(command, 'G') : -1;
  if (g == 96) { kwCssVc = hasS ? sv : kwCssVc; return; }
  if (g == 97) { kwCssVc = 0; if (hasS) kwProgRpm = sv; return; }
  if (g == 50) { if (hasS) kwCapRpm = sv; return; }
  if (!hasS) return;
  if (kwCssVc > 0) kwCssVc = sv; else kwProgRpm = sv;
}

static void kwSpindleTick() {
  bool prog = mode == MODE_GCODE && isOn;
  if (mode == MODE_GCODE && !isOn && !kwPaused && gcodeProgramCharIndex == 0) { kwProgRpm = 0; kwCssVc = 0; kwCapRpm = 0; }
  KwSpindleIn in;
  in.pot = kwSpinHwPot();
  in.program = prog;
  in.threading = prog && millis() - kwG32At < 1500;
  in.progRpm = kwProgRpm;
  in.cssVc = kwCssVc;
  in.xDiaMm = fabs(getAxisPosDu(&x)) * 2 / 10000.0;   // du = 0,1 um niezaleznie od jednostek ekranu
  in.capRpm = kwCapRpm;
  in.maxRpm = KW_MAX_RPM;
  in.minCssDiaMm = 2;
  kwSpinOut = kwSpin.update(in);
  if (kwSpinHw()) kwSpinHwWrite(kwSpinOut.rpm);
}

// Kat C z enkodera wrzeciona wzgledem zera ustawionego z Pi, 0..360.
static float kwCAngle() {
  long m = spindleModulo(spindlePos - kwCZero);
  return m * 360.0 / ENCODER_STEPS_FLOAT;
}

// Maszyna stoi: wolno pisac do flash (zapis LittleFS wstrzymuje cache obu rdzeni i zaburzylby kroki).
static bool kwIdle() {
  return !isOn && !kwPaused && !x.movingManually && !z.movingManually && !y.movingManually;
}
bool kwFlashWriteAllowed() { return kwIdle(); }

// Po zatrzymaniu awaryjnym petla ekranu sie konczy: narysuj alarm jeszcze raz.
void kwUiFinal() {
  kwLastTick = 0;
  kwUiTick();
}

static void kwPushAction(int code, bool press) {
  if (!kwActionQ) return;
  KwAction a = {(int16_t)code, press};
  xQueueSend(kwActionQ, &a, 0);
}

static void kwSend(uint8_t num, const String& text) {
  if (!kwMutex) return;
  xSemaphoreTake(kwMutex, portMAX_DELAY);
  int next = (kwOutHead + 1) % 12;
  if (next != kwOutTail) {
    kwOutQ[kwOutHead].num = num;
    strncpy(kwOutQ[kwOutHead].text, text.c_str(), sizeof(kwOutQ[0].text) - 1);
    kwOutQ[kwOutHead].text[sizeof(kwOutQ[0].text) - 1] = 0;
    kwOutHead = next;
  }
  xSemaphoreGive(kwMutex);
}

static void kwReply(uint8_t num, long id, const char* err) {
  if (err) kwSend(num, String("{\"t\":\"err\",\"id\":") + id + ",\"msg\":\"" + err + "\"}");
  else kwSend(num, String("{\"t\":\"ok\",\"id\":") + id + "}");
}

void kwSetup() {
  kwTouchQ = xQueueCreate(16, sizeof(KwRawTouch));
  kwActionQ = xQueueCreate(24, sizeof(KwAction));
  kwMutex = xSemaphoreCreateMutex();
  Preferences pref;
  pref.begin(PREF_NAMESPACE, true);
  kwActive = pref.getBool(KW_PREF_UI, false);
  bool xDia = pref.getBool(KW_PREF_XDIA, true);
  pref.end();
  kwUi.begin(&kwSink, true);
  kwUi.setXDiameter(xDia);
  kwNeedInit = true;
}

static void kwSavePref(const char* key, bool value) {
  Preferences pref;
  pref.begin(PREF_NAMESPACE);
  pref.putBool(key, value);
  pref.end();
}

static void kwSetActive(bool on) {
  if (on == kwActive) return;
  kwSavePref(KW_PREF_UI, on);
  kwActive = on;
  if (on) kwNeedInit = true;
  else kwNeedClassic = true;
}

// ------------------------------------------------------------------ dotyk (sendxy)
bool kwNextionMessage(const uint8_t* buf, int len) {
  if (len < 9 || (buf[0] != 0x67 && buf[0] != 0x68)) return false;
  KwRawTouch t = {(int16_t)((buf[1] << 8) | buf[2]), (int16_t)((buf[3] << 8) | buf[4]), buf[5] != 0};
  if (kwTouchQ) xQueueSend(kwTouchQ, &t, 0);
  return true;
}

// ------------------------------------------------------------------ akcje (watek klawiatury)
static int kwFindProgram(const String& name) {
  File root = LittleFS.open("/");
  if (!root || !root.isDirectory()) return -1;
  int count = 0;
  File file = root.openNextFile();
  while (file) {
    String filename = file.name();
    file.close();
    if (filename.endsWith(".gcode")) {
      if (filename.substring(0, filename.length() - 6) == name) return count;
      count++;
    }
    file = root.openNextFile();
  }
  return -1;
}

void kwKeypadTick() {
  if (kwPaused && mode != MODE_GCODE) kwPaused = false;
  if (kwSelectPending && !nextModeFlag) {
    kwSelectPending = false;
    if (mode == MODE_GCODE && !isOn) {
      gcodeProgramCount = getGcodeProgramCount();
      int idx = kwFindProgram(kwSelectName);
      if (idx >= 0) {
        gcodeProgramIndex = idx;
        setupIndex = 1;
      }
    }
  }
  if (kwKbdToPi && millis() - kwKbdLast > 30000) kwKbdToPi = false;
}

bool kwReadAction(int* code, bool* press) {
  if (!kwActionQ) return false;
  KwAction a;
  while (xQueueReceive(kwActionQ, &a, 0) == pdTRUE) {
    if (a.code >= 300 && !a.press) continue;
    switch (a.code) {
      case KW_NUM_CANCEL: resetNumpad(); inNumpad = false; continue;
      case KW_UI_CLASSIC: kwSetActive(false); continue;
      case KW_UI_KW: kwSetActive(true); continue;
      case KW_XDIA_TOGGLE: kwSavePref(KW_PREF_XDIA, kwUi.xDiameter()); continue;
      case KW_GUIDE_CLEAR: kwGuideOn[0] = kwGuideOn[1] = false; continue;
      case KW_SET_NUM: {
        long raw = kwPendingNumRaw;
        int digits[8];
        int n = 0;
        do { digits[n++] = raw % 10; raw /= 10; } while (raw > 0 && n < 7);
        numpadIndex = 0;
        for (int i = n - 1; i >= 0; i--) numpadDigits[numpadIndex++] = digits[i];
        inNumpad = true;
        continue;
      }
      case KW_SELECT_PROG:
        if (!isOn) {
          if (mode != MODE_GCODE) setModeFromTask(MODE_GCODE);
          kwSelectPending = true;
        }
        continue;
    }
    if (a.code < 1 || a.code > 255) continue;
    *code = a.code;
    *press = a.press;
    return true;
  }
  return false;
}

bool kwKbdForward(int keyCode, bool isPress) {
  if (!kwKbdToPi || isOn) return false;
  const char* k = NULL;
  static char d[2] = {0, 0};
  if (keyCode >= B_0 && keyCode <= B_9) { d[0] = '0' + (keyCode - B_0); k = d; }
  else if (keyCode == B_BACKSPACE) k = "bksp";
  else if (keyCode == B_ON) k = "enter";
  if (!k) return false;
  kwKbdLast = millis();
  if (isPress) kwSend(255, String("{\"t\":\"key\",\"k\":\"") + k + "\"}");
  return true;
}

// ------------------------------------------------------------------ cel prowadzenia
static int kwAxisIndex(Axis* a) { return a == &x ? 0 : (a == &z ? 1 : -1); }

long kwGuideClamp(Axis* a, long posCopy, long delta) {
  int i = kwAxisIndex(a);
  if (i < 0 || !kwGuideOn[i] || delta == 0) return delta;
  long t = kwGuideSteps[i];
  int sign = delta > 0 ? 1 : -1;
  if (posCopy == t && kwGuideStop[i] == sign) return 0;   // stoi na celu, przycisk nadal wcisniety
  if ((posCopy < t && posCopy + delta >= t) || (posCopy > t && posCopy + delta <= t)) {
    kwGuideStop[i] = sign;
    beepFlag = true;
    return t - posCopy;
  }
  return delta;
}

void kwGuideIdle(Axis* a) {
  int i = kwAxisIndex(a);
  if (i >= 0) kwGuideStop[i] = 0;
}

// Nazwa biezacego programu: odczyt katalogu LittleFS tylko po zmianie indeksu albo liczby programow.
static String kwProgName() {
  static int idx = -2, cnt = -2;
  static String name = "";
  if (idx != gcodeProgramIndex || cnt != gcodeProgramCount) {
    idx = gcodeProgramIndex;
    cnt = gcodeProgramCount;
    name = getCurrentGcodeProgramName();
  }
  return name;
}

static const char* kwEstopText() {
  switch (emergencyStop) {
    case ESTOP_NONE: return NULL;
    case ESTOP_POS: return "pozycja poza zakresem maszyny";
    case ESTOP_MARK_ORIGIN: return "nie można ustawić zera";
    case ESTOP_ON_OFF: return "błąd włączania / wyłączania";
    case ESTOP_OFF_MANUAL_MOVE: return "wyłączenie w czasie ruchu ręcznego";
    default: return "zatrzymanie awaryjne ELS";
  }
}

// ------------------------------------------------------------------ komunikaty kreatora po polsku
static String kwPlural(long n, const char* one, const char* few, const char* many) {
  long d = n % 10, t = n % 100;
  const char* w = n == 1 ? one : ((d >= 2 && d <= 4 && (t < 12 || t > 14)) ? few : many);
  return String(n) + " " + w;
}

static String kwBuildPrompt(long numpadResult, bool spindleStopped, int pitchDir, int* kind, int* ctx, const char** numTarget) {
  *kind = KW_P_INFO;
  *ctx = KW_CTX_PITCH;
  *numTarget = "SKOK";
  String r = "";
  if (isPassMode() && setupIndex == 1) *numTarget = "PRZEJŚCIA";
  if ((mode == MODE_CONE && setupIndex == 1) || (mode == MODE_THREAD && setupIndex == 3)) *numTarget = "STOŻEK";

  if (mode != MODE_JOYSTICK && pitchDir != 0) {
    r = pitchDir > 0 ? "Skok +" : "Skok -";
  } else if (mode == MODE_GCODE && kwPaused) {
    *ctx = KW_CTX_NONE;
    *kind = KW_P_ASK;
    const char* c = strstr(kwPauseMsg, "C");
    r = String("Pauza: ") + (kwPauseMsg[0] ? kwPauseMsg : "M0");
    if (c && (isdigit((unsigned char) c[1]) || c[1] == '-' || c[1] == '.')) r += " (teraz C" + String(kwCAngle(), 1) + ")";
    r += ". START = dalej";
  } else if (mode == MODE_GCODE) {
    if (isOn) {
      *ctx = KW_CTX_NONE;
      r = gcodeCommand.substring(0, 30);
      int now = getApproxRpm();
      if (!kwSpinHw() && kwSpinOut.fromProgram && kwSpinOut.rpm > 0 && fabs(now - kwSpinOut.rpm) > 0.15 * kwSpinOut.rpm) {
        r = "Ustaw obroty ~" + String((int) kwSpinOut.rpm) + " (teraz " + String(now) + ")";
        *kind = KW_P_WARN;
      }
    } else if (setupIndex == 1) {
      *ctx = KW_CTX_PROGRAM;
      *kind = KW_P_ASK;
      if (gcodeProgramCount == 0) { r = "Brak programów: wyślij z Pi"; *kind = KW_P_WARN; }
      else if (gcodeProgramIndex >= gcodeProgramCount) r = "Program usunięty";
      else r = kwProgName() + " (" + String(gcodeProgramIndex + 1) + " z " + String(gcodeProgramCount) + ")";
    } else if (setupIndex == 2) {
      *ctx = KW_CTX_NONE;
      if (spindleStopped) { r = "Włącz wrzeciono"; *kind = KW_P_WARN; }
      else { r = "Wrzeciono pracuje. Start?"; *kind = KW_P_ASK; }
    } else {
      r = "START: wybór programu";
    }
  } else if (isPassMode()) {
    bool missingZ = needZStops() && (z.leftStop == LONG_MAX || z.rightStop == LONG_MIN);
    bool missing = missingZ || x.leftStop == LONG_MAX || x.rightStop == LONG_MIN;
    if (!inNumpad && missing && !isOn) {
      r = needZStops() ? "Ustaw ograniczniki X i Z" : "Ustaw ograniczniki X";
      *kind = KW_P_WARN;
    } else if (!isOn && setupIndex == 1) {
      long p = numpadResult != 0 ? min((long)PASSES_MAX, numpadResult) : turnPasses;
      r = kwPlural(p, "przejście", "przejścia", "przejść") + "?";
      *kind = KW_P_ASK;
      *ctx = KW_CTX_PASSES;
    } else if (!isOn && setupIndex == 2) {
      *kind = KW_P_ASK;
      if (mode == MODE_FACE) { r = auxForward ? "Od prawej do lewej?" : "Od lewej do prawej?"; *ctx = KW_CTX_DIRECTION; }
      else if (mode == MODE_CUT) { r = dupr >= 0 ? "Skok > 0: zewnętrzne?" : "Skok < 0: wewnętrzne?"; *ctx = KW_CTX_PITCH; }
      else if (mode == MODE_THREAD) { r = auxForward ? "Gwint zewnętrzny?" : "Gwint wewnętrzny?"; *ctx = KW_CTX_STARTS; }
      else { r = auxForward ? "Zewnętrzne?" : "Wewnętrzne?"; *ctx = KW_CTX_DIRECTION; }
    } else if (mode == MODE_THREAD && !isOn && setupIndex == 3) {
      r = "Stożek " + String(numpadToConeRatio(), 5) + "?";
      *kind = KW_P_ASK;
    } else if (!isOn && setupIndex == getLastSetupIndex()) {
      long zOff = getPassModeZStart() - z.pos;
      long xOff = getPassModeXStart() - x.pos;
      r = "Najazd";
      if (zOff != 0) r += " Z" + printDeciMicrons(stepsToDu(&z, zOff), 2);
      if (xOff != 0) r += " X" + printDeciMicrons(stepsToDu(&x, xOff), 2);
      r += zOff == 0 && xOff == 0 ? " gotowy. Start?" : ", start?";
      *kind = KW_P_ASK;
    } else if (mode == MODE_SLOT && isOn && dupr == 0 && !inNumpad) {
      r = "Ustaw skok";
      *kind = KW_P_WARN;
    } else if (isOn) {
      r = "Przejście " + String(opIndex) + " z " + String(max(opIndex, long(turnPasses * starts)));
    } else {
      r = "START: ustawienia trybu";
    }
  } else if (mode == MODE_CONE) {
    if (!isOn && setupIndex == 1) { r = "Stożek " + (numpadResult != 0 ? String(numpadToConeRatio(), 5) : printNoTrailing0(coneRatio)) + "?"; *kind = KW_P_ASK; }
    else if (!isOn && setupIndex == 2) { r = auxForward ? "Zewnętrzny?" : "Wewnętrzny?"; *kind = KW_P_ASK; *ctx = KW_CTX_DIRECTION; }
    else if (!isOn && setupIndex == 3) { r = "Start?"; *kind = KW_P_ASK; }
    else if (isOn) r = "Stożek " + printNoTrailing0(coneRatio);
    else r = "START: ustawienia stożka";
  } else if (mode == MODE_JOYSTICK && !inNumpad) {
    if (!JOYSTICK_ENABLED) { r = "Joystick wyłączony"; *kind = KW_P_WARN; }
    else if (!joystickAvailable) { r = "Joystick niepodłączony"; *kind = KW_P_WARN; }
    else if (dupr == 0) { r = "Ustaw skok"; *kind = KW_P_WARN; }
    else r = isOn ? "Posuw joystickiem włączony" : "Posuw wyłączony";
  }
  if (r == "" && millis() - wifiStatusMillis < 7000) r = wifiStatus;
  if (kwKbdToPi) { *kind = KW_P_PI; if (r == "") r = "Wpisywanie na ekranie Pi"; }
  return r;
}

// ------------------------------------------------------------------ status i rysowanie (watek ekranu)
static void kwAxisView(Axis* a, int gi, KwAxisView* v) {
  v->active = a->active;
  v->enabled = !a->disabled;
  v->posDu = getAxisPosDu(a);
  v->hasStopA = a->leftStop != LONG_MAX;
  v->hasStopB = a->rightStop != LONG_MIN;
  v->stopADu = v->hasStopA ? stepsToDu(a, a->leftStop + a->originPos) : 0;
  v->stopBDu = v->hasStopB ? stepsToDu(a, a->rightStop + a->originPos) : 0;
  v->hasGuide = gi >= 0 && kwGuideOn[gi];
  v->guideDu = v->hasGuide ? stepsToDu(a, kwGuideSteps[gi] + a->originPos) : 0;
}

static void kwJsonStr(String* o, const char* key, const String& v) {
  *o += "\"";
  *o += key;
  *o += "\":\"";
  for (unsigned int i = 0; i < v.length(); i++) {
    char c = v.charAt(i);
    if (c == '"' || c == '\\') { *o += '\\'; *o += c; }
    else if ((uint8_t)c >= 32) *o += c;
  }
  *o += "\",";
}

static void kwJsonAxis(String* o, const char* key, const KwAxisView& v) {
  char b[220];
  char sa[24] = "null", sb[24] = "null";
  if (v.hasStopA) snprintf(sa, sizeof(sa), "%.4f", v.stopADu / 10000.0);
  if (v.hasStopB) snprintf(sb, sizeof(sb), "%.4f", v.stopBDu / 10000.0);
  snprintf(b, sizeof(b), "\"%s\":{\"pos\":%.4f,\"act\":%s,\"ena\":%s,\"stopA\":%s,\"stopB\":%s,\"scale\":null},", key,
           v.posDu / 10000.0, v.active ? "true" : "false", v.enabled ? "true" : "false", sa, sb);
  *o += b;
}

void kwUiTick() {
  if (tftUploadActive) { kwWasUploading = true; return; }
  if (kwWasUploading) { kwWasUploading = false; kwNeedInit = true; }
  unsigned long now = millis();
  if (now - kwLastTick < 40) return;
  kwLastTick = now;

  kwSpindleTick();

  KwRawTouch t;
  while (kwTouchQ && xQueueReceive(kwTouchQ, &t, 0) == pdTRUE) {
    if (!kwActive) continue;
    KwTouch r = kwUi.touch(t.x, t.y, t.press);
    if (r.code) kwPushAction(r.code, r.press);
  }

  // stan
  static String prompt, gname, gcmd, ip;
  KwUiState s;
  memset(&s, 0, sizeof(s));
  int rpm = getApproxRpm();
  bool spindleStopped = micros() > spindleEncTime + 100000;
  long numpadResult = getNumpadResult();
  int kind, ctx;
  const char* numTarget;
  prompt = kwBuildPrompt(numpadResult, spindleStopped, getJoystickPitchStatusDirection(), &kind, &ctx, &numTarget);
  s.mode = mode; s.on = isOn; s.sync = spindlePosSync; s.measure = measure; s.duprDu = dupr; s.starts = starts;
  s.stepDu = moveStep; s.rpm = rpm;
  s.angleDeg = spindleModulo(spindlePos) * 360 / ENCODER_STEPS_FLOAT;
  s.turns = (float) abs(spindlePos) / ENCODER_STEPS_INT;
  kwAxisView(&x, 0, &s.x);
  kwAxisView(&z, 1, &s.z);
  s.setupIndex = setupIndex; s.lastSetupIndex = getLastSetupIndex(); s.ctx = ctx;
  s.numActive = inNumpad; s.numRaw = numpadResult; s.numDu = numpadToDeciMicrons(); s.numTarget = numTarget;
  s.prompt = prompt.c_str(); s.promptKind = kind;
  if (mode == MODE_GCODE && (isOn || setupIndex > 0)) {
    gname = isOn || setupIndex == 1 ? kwProgName() : String("");
    gcmd = isOn ? gcodeCommand.substring(0, 30) : String("");
    s.gcodeName = gname.c_str();
    s.gcodeCmd = gcmd.c_str();
  }
  s.piConnected = kwV2Mask != 0;
  s.kbdToPi = kwKbdToPi;
  ip = wifiIpAddress;
  s.ip = ip.c_str();
  s.fw = KW_FW_VERSION;
  s.alarm = kwEstopText();

  if (kwNeedClassic) {
    kwNeedClassic = false;
    toScreen("sendxy=0");
    toScreen("page 0");
    lcdHashLine0 = lcdHashLine1 = lcdHashLine2 = lcdHashLine3 = LCD_HASH_INITIAL;
  }
  if (kwActive) {
    if (kwNeedInit) {
      kwNeedInit = false;
      toScreen("page 0");
      toScreen("vis 255,0");
      toScreen("sendxy=1");
      toScreen("thsp=0");
      kwUi.forceRedraw();
    }
    kwUi.render(s);
  }

  // status JSON dla Pi
  if (kwV2Mask == 0) return;
  String o = "";
  o.reserve(1100);
  o += "{\"t\":\"st\",";
  char b[320];
  snprintf(b, sizeof(b), "\"on\":%s,\"sync\":%d,\"mode\":%d,\"measure\":%d,\"pitch\":%.5f,\"starts\":%d,\"step\":%.5f,"
           "\"rpm\":%d,\"angle\":%.2f,\"turns\":%.2f,", isOn ? "true" : "false", spindlePosSync, mode, measure,
           dupr / 10000.0, starts, moveStep / 10000.0, rpm, s.angleDeg, s.turns);
  o += b;
  kwJsonStr(&o, "modeName", kwModeName(mode));
  kwJsonAxis(&o, "x", s.x);
  kwJsonAxis(&o, "z", s.z);
  snprintf(b, sizeof(b), "\"y\":null,\"setup\":%ld,\"lastSetup\":%d,\"passes\":%d,\"op\":%ld,\"aux\":%s,\"cone\":%.5f,"
           "\"num\":{\"active\":%s,\"raw\":%ld,\"value\":%.4f},\"promptKind\":%d,\"ctx\":%d,", (long)setupIndex,
           s.lastSetupIndex, turnPasses, (long)opIndex, auxForward ? "true" : "false", coneRatio, inNumpad ? "true" : "false",
           numpadResult, s.numDu / 10000.0, kind, ctx);
  o += b;
  kwJsonStr(&o, "prompt", prompt);
  if (mode == MODE_GCODE) {
    size_t len = kwProgLength();
    snprintf(b, sizeof(b), "\"gc\":{\"index\":%d,\"count\":%d,\"progress\":%.3f,", gcodeProgramIndex, gcodeProgramCount,
             isOn && len > 0 ? (float) gcodeProgramCharIndex / len : 0.0);
    o += b;
    kwJsonStr(&o, "prog", gname);
    String c = isOn ? gcodeCommand.substring(0, 40) : String("");
    kwJsonStr(&o, "cmd", c);
    o.remove(o.length() - 1);
    o += "},";
  } else {
    o += "\"gc\":null,";
  }
  if (kwGuideOn[0] || kwGuideOn[1]) {
    int gi = kwGuideOn[0] ? 0 : 1;
    const KwAxisView& v = gi == 0 ? s.x : s.z;
    snprintf(b, sizeof(b), "\"guide\":{\"axis\":\"%s\",\"target\":%.4f,\"dist\":%.4f},", gi == 0 ? "x" : "z",
             v.guideDu / 10000.0, (v.guideDu - v.posDu) / 10000.0);
    o += b;
  } else {
    o += "\"guide\":null,";
  }
  snprintf(b, sizeof(b), "\"c\":%.2f,\"paused\":%s,\"idle\":%s,", kwCAngle(), kwPaused ? "true" : "false",
           kwIdle() ? "true" : "false");
  o += b;
  snprintf(b, sizeof(b), "\"sp\":{\"cmd\":%d,\"ov\":%d,\"prog\":%s,\"frozen\":%s,\"rel\":%s,\"ctl\":%s,\"css\":%.0f,\"cap\":%.0f,\"max\":%d},",
           (int) kwSpinOut.rpm, (int) round(kwSpinOut.override * 100), kwSpinOut.fromProgram ? "true" : "false",
           kwSpinOut.frozen ? "true" : "false", kwSpinOut.relative ? "true" : "false", kwSpinHw() ? "true" : "false", kwCssVc,
           kwCapRpm, KW_MAX_RPM);
  o += b;
  if (ACTIVE_Y) {
    KwAxisView yv;
    kwAxisView(&y, -1, &yv);
    kwJsonAxis(&o, "yax", yv);
  }
  snprintf(b, sizeof(b), "\"kbd\":\"%s\",\"estop\":%d,\"ui\":\"%s\",\"fw\":\"%s\",", kwKbdToPi ? "pi" : "els", emergencyStop,
           kwActive ? "kw" : "classic", KW_FW_VERSION);
  o += b;
  kwJsonStr(&o, "ip", ip);
  uint32_t h = 2166136261u;
  for (unsigned int i = 0; i < o.length(); i++) { h ^= (uint8_t)o.charAt(i); h *= 16777619u; }
  if (h == kwStatusHash && now - kwStatusAt < 1000) return;
  if (isOn && now - kwStatusAt < 100) return;   // w pracy najwyzej 10 razy na sekunde
  kwStatusHash = h;
  kwStatusAt = now;
  static uint32_t seq = 0;
  o += "\"seq\":";
  o += String(++seq);
  o += "}";
  if (o.length() >= sizeof(kwStatusBuf)) return;
  xSemaphoreTake(kwMutex, portMAX_DELAY);
  memcpy(kwStatusBuf, o.c_str(), o.length() + 1);
  kwStatusSeq = seq;
  xSemaphoreGive(kwMutex);
}

// ------------------------------------------------------------------ protokol v2: komendy (watek WiFi)
struct KwJson {
  String t, name, gcode, axis, screen, part;
  double code = 0, value = 0, dia = 0, pos = 0, raw = 0;
  long id = 0;
  bool press = true, capture = false, hasValue = false, hasDia = false, hasPos = false, hasRaw = false, axisNull = false;
  bool hasCapture = false;
};

static void kwSkipWs(const char*& p, const char* e) { while (p < e && (*p == ' ' || *p == '\n' || *p == '\r' || *p == '\t')) p++; }

static bool kwParseStr(const char*& p, const char* e, String* out) {
  if (p >= e || *p != '"') return false;
  p++;
  if (out && e - p > 256) out->reserve(e - p);
  while (p < e && *p != '"') {
    char c = *p++;
    if (c == '\\' && p < e) {
      char n = *p++;
      if (n == 'n') c = '\n';
      else if (n == 't') c = '\t';
      else if (n == 'r') c = '\r';
      else if (n == 'u') { p += 4; c = '?'; }
      else c = n;
    }
    if (out) *out += c;
  }
  if (p >= e) return false;
  p++;
  return true;
}

static bool kwParseJson(const char* p, const char* e, KwJson* j) {
  kwSkipWs(p, e);
  if (p >= e || *p != '{') return false;
  p++;
  while (true) {
    kwSkipWs(p, e);
    if (p < e && *p == '}') return true;
    String key;
    if (!kwParseStr(p, e, &key)) return false;
    kwSkipWs(p, e);
    if (p >= e || *p != ':') return false;
    p++;
    kwSkipWs(p, e);
    if (p >= e) return false;
    if (*p == '"') {
      String v;
      if (!kwParseStr(p, e, &v)) return false;
      if (key == "t") j->t = v;
      else if (key == "name") j->name = v;
      else if (key == "gcode") j->gcode = v;
      else if (key == "axis") j->axis = v;
      else if (key == "screen") j->screen = v;
      else if (key == "side") j->name = v;
      else if (key == "part") j->part = v;
    } else if (*p == 't' || *p == 'f') {
      bool v = *p == 't';
      p += v ? 4 : 5;
      if (key == "press") j->press = v;
      else if (key == "capture") { j->capture = v; j->hasCapture = true; }
    } else if (*p == 'n') {
      p += 4;
      if (key == "axis") j->axisNull = true;
    } else {
      char* end;
      double v = strtod(p, &end);
      if (end == p) return false;
      p = end;
      if (key == "code") j->code = v;
      else if (key == "id") j->id = (long) v;
      else if (key == "value") { j->value = v; j->hasValue = true; }
      else if (key == "raw") { j->raw = v; j->hasRaw = true; }
      else if (key == "dia") { j->dia = v; j->hasDia = true; }
      else if (key == "pos") { j->pos = v; j->hasPos = true; }
      else if (key == "size") j->raw = v;
    }
    kwSkipWs(p, e);
    if (p < e && *p == ',') { p++; continue; }
    if (p < e && *p == '}') return true;
    return false;
  }
}

static bool kwValidName(const String& n) {
  if (n.length() < 2 || n.length() > 40) return false;
  for (unsigned int i = 0; i < n.length(); i++) {
    char c = n.charAt(i);
    if (!isalnum((unsigned char)c) && c != '-' && c != '_') return false;
  }
  return true;
}

// Wgrywanie programu: {"t":"prog","name","part":"begin","size"} / {"part":"data","gcode"} (do 8 KB) / {"part":"end"}.
// Bez "part" = caly program w jednej wiadomosci. Kazdy zapis tylko gdy maszyna stoi; ruszenie maszyny przerywa wgrywanie.
static File kwUpFile;
static String kwUpName = "";
static size_t kwUpSize = 0, kwUpGot = 0;
static uint8_t kwUpClient = 255;
#define KW_UP_TMP "/kwupload.tmp"

static void kwUpAbort() {
  if (kwUpFile) kwUpFile.close();
  LittleFS.remove(KW_UP_TMP);
  kwUpName = "";
  kwUpClient = 255;
}

static void kwHandleProg(uint8_t num, KwJson& j) {
  if (!kwIdle()) {
    if (kwUpClient != 255) kwUpAbort();
    kwReply(num, j.id, "ELS pracuje: wgrywanie tylko gdy maszyna stoi");
    return;
  }
  if (j.part == "" || j.part == "begin") {
    if (!kwValidName(j.name)) { kwReply(num, j.id, "nazwa: 2-40 znakow a-z 0-9 - _"); return; }
    kwUpAbort();
    size_t total = j.part == "" ? j.gcode.length() : (size_t) j.raw;
    size_t freeBytes = LittleFS.totalBytes() - LittleFS.usedBytes();
    if (total < 2) { kwReply(num, j.id, "program za krotki"); return; }
    if (total + 8192 > freeBytes) { kwReply(num, j.id, "brak miejsca na ELS"); return; }
    kwUpFile = LittleFS.open(KW_UP_TMP, "w");
    if (!kwUpFile) { kwReply(num, j.id, "nie mozna otworzyc pliku"); return; }
    kwUpName = j.name; kwUpSize = total; kwUpGot = 0; kwUpClient = num;
    if (j.part == "begin") { kwReply(num, j.id, NULL); return; }
    j.part = "end";
  }
  if (j.gcode.length() > 0) {
    if (kwUpClient != num || !kwUpFile) { kwReply(num, j.id, "brak rozpoczetego wgrywania"); return; }
    if (kwUpGot + j.gcode.length() > kwUpSize) { kwUpAbort(); kwReply(num, j.id, "za duzo danych"); return; }
    size_t w = kwUpFile.print(j.gcode);
    kwUpGot += w;
    if (w != j.gcode.length()) { kwUpAbort(); kwReply(num, j.id, "blad zapisu"); return; }
  }
  if (j.part == "end") {
    if (kwUpClient != num || !kwUpFile) { kwReply(num, j.id, "brak rozpoczetego wgrywania"); return; }
    kwUpFile.close();
    if (kwUpGot != kwUpSize) { kwUpAbort(); kwReply(num, j.id, "niepelny program"); return; }
    String dst = "/" + kwUpName + ".gcode";
    LittleFS.remove(dst);
    bool okRen = LittleFS.rename(KW_UP_TMP, dst);
    kwUpName = ""; kwUpClient = 255;
    gcodeProgramCount = getGcodeProgramCount();
    kwReply(num, j.id, okRen ? NULL : "blad zapisu");
    return;
  }
  if (j.part != "data") { kwReply(num, j.id, "part: begin|data|end"); return; }
  kwReply(num, j.id, NULL);
}

static void kwSendProgs(uint8_t num, long id) {
  String o = String("{\"t\":\"progs\",\"id\":") + id + ",\"free\":" + String((unsigned long) (LittleFS.totalBytes() - LittleFS.usedBytes())) + ",\"list\":[";
  File root = LittleFS.open("/");
  bool first = true;
  File f = root ? root.openNextFile() : File();
  while (f) {
    String n = f.name();
    if (n.endsWith(".gcode")) {
      if (!first) o += ",";
      first = false;
      o += "{\"name\":\"" + n.substring(0, n.length() - 6) + "\",\"size\":" + String((unsigned long) f.size()) + "}";
    }
    f.close();
    f = root.openNextFile();
  }
  o += "]}";
  // lista moze byc dluzsza niz kolejka (120 znakow): wyslij od razu, jestesmy w watku WiFi
  webSocket.sendTXT(num, o);
}

bool kwHandleWsText(uint8_t num, uint8_t* payload, size_t length) {
  const char* p = (const char*) payload;
  const char* e = p + length;
  kwSkipWs(p, e);
  if (p >= e || *p != '{') return false;
  KwJson j;
  if (!kwParseJson(p, e, &j)) { kwReply(num, 0, "zly JSON"); return true; }
  kwLastPing = millis();
  if (j.t == "hello") {
    if (num < 32) kwV2Mask |= (1u << num);
    kwStatusHash = 0;
    kwSend(num, String("{\"t\":\"hello\",\"v\":2,\"fw\":\"") + KW_FW_VERSION + "\"}");
  } else if (j.t == "ping") {
    // tylko odswiezenie kwLastPing
  } else if (j.t == "act") {
    int code = (int) j.code;
    if (code < 1 || code > 255) kwReply(num, j.id, "kod akcji 1..255");
    else if (code == B_ON) kwReply(num, j.id, "start tylko na maszynie");
    else {
      kwPushAction(code, j.press);
      kwPiHeld = j.press ? code : 0;
      kwReply(num, j.id, NULL);
    }
  } else if (j.t == "stop") {
    kwPushAction(B_OFF, true);
    kwPushAction(B_OFF, false);
    kwReply(num, j.id, NULL);
  } else if (j.t == "num") {
    long raw;
    if (j.hasRaw) raw = (long) (j.raw + 0.5);
    else if (measure == MEASURE_METRIC) raw = (long) (fabs(j.value) * 1000 + 0.5);
    else if (measure == MEASURE_INCH) raw = (long) (fabs(j.value) * 10000 + 0.5);
    else raw = (long) (fabs(j.value) + 0.5);
    if (isOn) kwReply(num, j.id, "tryb wlaczony");
    else if (raw <= 0 || raw > 9999999) kwReply(num, j.id, "liczba poza zakresem");
    else { kwPendingNumRaw = raw; kwPushAction(KW_SET_NUM, true); kwReply(num, j.id, NULL); }
  } else if (j.t == "prog") {
    kwHandleProg(num, j);
  } else if (j.t == "progs") {
    kwSendProgs(num, j.id);
  } else if (j.t == "progdel") {
    if (!kwIdle()) kwReply(num, j.id, "ELS pracuje");
    else if (!kwValidName(j.name)) kwReply(num, j.id, "zla nazwa");
    else {
      bool okDel = LittleFS.remove("/" + j.name + ".gcode");
      gcodeProgramCount = getGcodeProgramCount();
      kwReply(num, j.id, okDel ? NULL : "brak programu");
    }
  } else if (j.t == "czero") {
    kwCZero = spindleModulo(spindlePos);
    kwReply(num, j.id, NULL);
  } else if (j.t == "select") {
    if (isOn) kwReply(num, j.id, "tryb wlaczony");
    else if (!kwValidName(j.name)) kwReply(num, j.id, "zla nazwa");
    else { kwSelectName = j.name; kwPushAction(KW_SELECT_PROG, true); kwReply(num, j.id, NULL); }
  } else if (j.t == "guide") {
    if (j.axisNull || j.axis == "") {
      kwGuideOn[0] = kwGuideOn[1] = false;
      kwReply(num, j.id, NULL);
    } else if (isOn) {
      kwReply(num, j.id, "tryb wlaczony");
    } else if (j.axis == "x" && (j.hasDia || j.hasPos)) {
      long du;
      if (j.hasDia) {
        long cur = getAxisPosDu(&x);
        du = (long) (fabs(j.dia) / 2 * 10000 + 0.5);
        if (cur <= 0) du = -du;
      } else {
        du = (long) (j.pos * 10000 + (j.pos >= 0 ? 0.5 : -0.5));
      }
      kwGuideSteps[0] = duToSteps(&x, du) - x.originPos;
      kwGuideOn[1] = false;
      kwGuideStop[0] = 0;
      kwGuideOn[0] = true;
      kwReply(num, j.id, NULL);
    } else if (j.axis == "z" && j.hasPos) {
      long du = (long) (j.pos * 10000 + (j.pos >= 0 ? 0.5 : -0.5));
      kwGuideSteps[1] = duToSteps(&z, du) - z.originPos;
      kwGuideOn[0] = false;
      kwGuideStop[1] = 0;
      kwGuideOn[1] = true;
      kwReply(num, j.id, NULL);
    } else {
      kwReply(num, j.id, "guide: axis x (dia|pos) albo z (pos)");
    }
  } else if (j.t == "stopset") {
    // ogranicznik w pozycji bezwzglednej: side "a" = lewy (Z) / X+, "b" = prawy (Z) / X-; bez pos = usun
    Axis* a = j.axis == "x" ? &x : (j.axis == "z" ? &z : NULL);
    if (!a || (j.name != "a" && j.name != "b")) kwReply(num, j.id, "stopset: axis x|z, side a|b");
    else if (isOn) kwReply(num, j.id, "tryb wlaczony");
    else {
      bool sideA = j.name == "a";
      if (!j.hasPos) {
        if (sideA) setLeftStop(a, LONG_MAX); else setRightStop(a, LONG_MIN);
      } else {
        long du = (long) (j.pos * 10000 + (j.pos >= 0 ? 0.5 : -0.5));
        long steps = duToSteps(a, du) - a->originPos;
        if (sideA) setLeftStop(a, steps); else setRightStop(a, steps);
      }
      kwReply(num, j.id, NULL);
    }
  } else if (j.t == "kbd") {
    if (j.capture && isOn) kwReply(num, j.id, "tryb wlaczony");
    else { kwKbdToPi = j.capture; kwKbdLast = millis(); kwReply(num, j.id, NULL); }
  } else if (j.t == "ui") {
    kwPushAction(j.screen == "classic" ? KW_UI_CLASSIC : KW_UI_KW, true);
    kwReply(num, j.id, NULL);
  } else {
    kwReply(num, j.id, "nieznana komenda");
  }
  return true;
}

void kwWsConnected(uint8_t num, bool connected) {
  if (connected || num >= 32) return;
  if (kwUpClient == num) kwUpAbort();
  kwV2Mask &= ~(1u << num);
  if (kwV2Mask == 0) {
    if (kwPiHeld) { kwPushAction(kwPiHeld, false); kwPiHeld = 0; }
    kwKbdToPi = false;
  }
}

void kwWifiLoop() {
  if (!kwMutex) return;
  // utrata Pi: zwolnij przytrzymana akcje i klawiature
  if (kwV2Mask != 0 && millis() - kwLastPing > 3000 && (kwPiHeld || kwKbdToPi)) {
    if (kwPiHeld) { kwPushAction(kwPiHeld, false); kwPiHeld = 0; }
    kwKbdToPi = false;
  }
  if (kwV2Mask != 0 && kwStatusSeq != kwSentSeq) {
    static char buf[sizeof(kwStatusBuf)];
    xSemaphoreTake(kwMutex, portMAX_DELAY);
    memcpy(buf, kwStatusBuf, sizeof(buf));
    kwSentSeq = kwStatusSeq;
    xSemaphoreGive(kwMutex);
    for (uint8_t n = 0; n < 32; n++) {
      if (kwV2Mask & (1u << n)) webSocket.sendTXT(n, buf);
    }
  }
  while (true) {
    KwOut m;
    xSemaphoreTake(kwMutex, portMAX_DELAY);
    bool have = kwOutTail != kwOutHead;
    if (have) { m = kwOutQ[kwOutTail]; kwOutTail = (kwOutTail + 1) % 12; }
    xSemaphoreGive(kwMutex);
    if (!have) break;
    if (m.num == 255) {
      for (uint8_t n = 0; n < 32; n++) if (kwV2Mask & (1u << n)) webSocket.sendTXT(n, m.text);
    } else {
      webSocket.sendTXT(m.num, m.text);
    }
  }
}

// /kw?ui=kw|classic : przelaczenie ekranu Nextion z przegladarki (np. po wgraniu kw.tft)
void kwRegisterRoutes() {
  server.on("/kw", HTTP_GET, []() {
    if (server.hasArg("ui")) kwPushAction(server.arg("ui") == "classic" ? KW_UI_CLASSIC : KW_UI_KW, true);
    server.send(200, "text/plain", String("KW UI: ") + (kwActive ? "kw" : "classic") + ", fw " + KW_FW_VERSION + "\n");
  });
}
