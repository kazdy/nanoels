// KW fork: polaczenie interfejsu KW (kw_ui.cpp) i protokolu v2 dla Raspberry Pi z firmware H5.
// Dolaczany w h5.ino przed setup(), wiec widzi wszystkie zmienne i funkcje firmware.
// Opis: kw/docs/interfejs.md.

#define KW_FW_VERSION "kw-20261222"
#define KW_PREF_UI "kwUi"
#define KW_PREF_XDIA "kwXDia"
#define KW_PREF_SHARP "kwSharp"
#define KW_PREF_FINISH "kwFinish"

enum { KW_SET_NUM = 305, KW_SELECT_PROG = 306, KW_UI_KW = 307, KW_SETUP = 308, KW_POSSET = 309 };
#define KW_MAX_DIA_DU 2500000          // wznios: Ø 250 nad lozem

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
static int kwPickIdx = -1;             // ostatnio wybrany gwint (kwPicks)
static bool kwPickLeft = false;       // ten gwint jest lewy (zostaje po przygotowaniu walka)
static bool kwSharp = true;            // plytka 60 stopni z ostrym czubkiem (AG60); false = pelny zarys
static long kwFinishDu = 1000;         // ostatnie przejscie toczenia, planowania i stozka: 0,1 mm
// Koniec pracy: kto ja skonczyl. Od tego zaleza ekrany "Done" i prowadzenie na Pi.
enum { KW_END_NONE = 0, KW_END_DONE, KW_END_STOPPED, KW_END_ESTOP, KW_END_ERROR };
static volatile int kwEndNext = KW_END_NONE, kwEnd = KW_END_NONE;
static char kwErrText[64] = "";
static int kwDone = 0;                 // KwUiState.done
static long kwTakeDu = 0;
static int kwOncePasses = 0;           // jedno przejscie wykanczajace: tyle przejsc wroci po nim
static char kwProgWanted[32] = "";     // wybrany program po nazwie: numer zmienia sie po wgraniu innego
static volatile bool kwProgPicked = false;
static volatile bool kwJogStopped = false, kwThreadOut = false;
static KwUiState kwLastState;          // stan z ostatniego rysowania (pola trybu dla klawisza #)
// {"t":"setup"}: caly cykl jedna komenda (watek WiFi zapisuje, petla wykonuje)
struct KwCycle {
  bool cone = false; float coneV = 0; long thickDu = -1; bool mode, pitch, starts, passes, aux, stop[4]; int modeV, startsV, passesV; bool auxV; long pitchDu, stopDu[4]; int pick; };
static KwCycle kwCycle;
static volatile bool kwSetupPending = false;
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
// Predkosc G1 = F * zmierzone obroty, odswiezana takze w trakcie ruchu (kwFeedRefresh). Nie jest to synchronizacja jak w G32.
// W G94 (mm/min) predkosc G1 = F * override z pokretla SPEED, wiec pokretlo zmienia obroty i posuw razem.
// G0 w trybie G95 jedzie z predkoscia ruchu recznego osi (ograniczenie w updateAxisSpeeds).
static bool kwPerRev = false;
static float kwFeedRev = 0;          // w jednostkach programu na obrot
static int kwModal = 0;              // ostatni jawny G0/G1 (linie bez G w G95 nie moga stac sie szybkim ruchem)

static float kwFeedMinDu = 0;        // G94: F w du/s bez override, 0 = nie podane
static float kwOverride = 1;         // 0,5..1,5, liczy kwSpindleTick()
static volatile bool kwHold = false; // wrzeciono zatrzymane przyciskiem w trakcie programu: osie czekaja na START
static float kwProgRpm = 0, kwCssVc = 0, kwCapRpm = 0;
static int kwSpinDir = 0;            // 3 = M3, 4 = M4, 5 = M5, 0 = program jeszcze nic nie podal

// Program potrzebuje wrzeciona: posuw na obrot albo podane S. Po M5 (live tool, os C, odjazd na koncu) nie.
bool kwSpindleRequired() { return kwSpinDir != 5 && (kwPerRev || kwProgRpm > 0 || kwCssVc > 0); }
bool kwMotionHold() { return kwHold || (SPINDLE_PAUSES_GCODE && kwSpindleRequired() && getApproxRpm() < GCODE_MIN_RPM); }

void kwSetFeedMode(bool perRev) { kwPerRev = perRev; if (!perRev) kwFeedRev = 0; else kwFeedMinDu = 0; }

bool kwFeedPerRevSet(float feed) {
  if (!kwPerRev) { kwFeedMinDu = feed * gcodeUnitScaleDu() / 60.0; return false; }
  kwFeedRev = feed;
  return true;
}

static bool kwMoveRapid = false;
static void kwFeedNow() {
  if (kwPerRev) {
    int rpm = getApproxRpm();
    if (rpm < GCODE_MIN_RPM) rpm = GCODE_MIN_RPM;  // i tak czeka na wrzeciono (kwMotionHold)
    gcodeFeedDuPerSec = round(kwFeedRev * gcodeUnitScaleDu() * rpm / 60.0);
  } else if (kwFeedMinDu > 0) gcodeFeedDuPerSec = max(1L, lround(kwFeedMinDu * kwOverride));
}

void kwBeforeMove(const String& command, int op) {
  bool hasG = command.length() > 0 && command.charAt(0) == 'G';
  if (hasG) kwModal = op;
  kwMoveRapid = (hasG ? op : kwModal) == 0;
  if (kwMoveRapid) {
    if (kwPerRev) gcodeFeedDuPerSec = 100000000;   // obciete do predkosci ruchu recznego
    else if (kwFeedMinDu > 0) gcodeFeedDuPerSec = round(kwFeedMinDu);   // G94: jak w NanoELS, bez override
  } else kwFeedNow();
}

// W trakcie ruchu G1: true = posuw sie zmienil (pokretlo, obroty), trzeba przeliczyc predkosci osi.
bool kwFeedRefresh() {
  static unsigned long last = 0;
  if (kwMoveRapid || millis() - last < 50) return false;
  last = millis();
  long old = gcodeFeedDuPerSec;
  kwFeedNow();
  return labs(gcodeFeedDuPerSec - old) > old / 50;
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
// Logika w kw_spindle.cpp, plytka KW-IO v4 w kw_io.cpp (logika) i kw_io_hw.h (SPI). Bez plytki obroty z programu sa tylko
// zaleceniem na ekranach (posuw G95 i tak dopasowuje sie do rzeczywistych obrotow).
#define KW_MAX_RPM 2000                // do potwierdzenia: maks. obroty serwa wrzeciona przez pasek i uchwytu K11-125
static KwSpindle kwSpin;
static KwSpindleOut kwSpinOut = {0, 1, false, false, false};
static unsigned long kwG32At = 0;

static volatile bool kwSpinStopped = false;   // M5 w programie: wrzeciono stoi, ale start zostaje (M3 wlacza je z powrotem)
#include "kw_io_hw.h"
static float kwSpinHwPot() { return kwIoOk ? kwIoGet().pot : -1; }
static void kwSpinHwWrite(float rpm) { kwIoRpm = rpm; }
// Przelacznik SPINDLE AUTO / MANUAL. W MANUAL pokretlo steruje serwem bezposrednio, wyjscia ELS sa odciete sprzetowo,
// a obroty z programu sa tylko zaleceniem.
static bool kwSpinAuto() { return !kwIoOk || kwIoGet().autoMode; }
// Pilz nieuzbrojony albo alarm serwa: naped osi nie dziala, wiec zadnych krokow (zgubilyby pozycje).
bool kwIoBlocked() { if (!kwIoOk) return false; KwIoState s = kwIoGet(); return !s.pilz || s.alarm; }
// Cykl z przejsciami (TURN, FACE, CUT, THREAD): PAUZA zatrzymuje posuw od razu, START rusza z tego samego miejsca. Tylko gwint konczy
// najpierw przejscie i czeka z wycofanym nozem, bo zatrzymanie w srodku zepsuloby zwoje. modeTurn / modeCut pytaja tutaj.
static volatile bool kwCycleHeld = false;
bool kwCycleHold() { kwCycleHeld = kwHold && mode != MODE_GCODE; return kwCycleHeld; }
bool kwModeLocked() { return kwActive && (isOn || kwPaused); }
static void kwSay(const char* t);
bool kwRunningStart() {
  if (!kwActive || !isOn) return false;
  kwSay("Already running");
  return true;
}
// Wymiary ograniczaja cykl, nie joystick. W FEED sa granicami: do nich mozna dojechac, a odjazd nigdy nie zmienia kierunku.
long kwStopClamp(Axis* a, long pos, long delta) {
  if (kwJogStopped) return 0;
  if (kwActive && isPassMode()) return delta;
  if (delta > 0 && a->leftStop != LONG_MAX && pos + delta > a->leftStop) return kwActive ? max(0L, a->leftStop - pos) : a->leftStop - pos;
  if (delta < 0 && a->rightStop != LONG_MIN && pos + delta < a->rightStop) return kwActive ? min(0L, a->rightStop - pos) : a->rightStop - pos;
  return delta;
}
bool kwStopJog() {
  if (!kwActive) return false;
  kwJogStopped = true;                       // trzyma, dopoki joystick nie wroci na srodek
  if (isOn) setIsOnFromTask(false);
  return true;
}
bool kwThreadLeaving(bool done) { bool on = kwThreadOut; if (done) kwThreadOut = false; return on; }
bool kwStopThread() {
  if (!kwActive || !isOn || mode != MODE_THREAD || opIndex < 1 || opSubIndex != 2 || kwThreadOut || getApproxRpm() == 0) return false;
  kwThreadOut = true;
  kwEndNext = KW_END_STOPPED;
  return true;
}
void kwCycleEnd() { kwEndNext = KW_END_DONE; }
void kwGcodeError(const String& what) {
  if (mode != MODE_GCODE || kwEndNext == KW_END_ERROR) return;
  snprintf(kwErrText, sizeof(kwErrText), "Stopped: %.28s is not supported", what.c_str());
  kwEndNext = KW_END_ERROR;
  setIsOnFromTask(false);                    // bez tego program jechalby dalej bez tej linii
}
static bool kwSpinOff() { return kwIoOk && kwSpinRun.runDir() == 0; }
static const char* kwSpinHint() { return kwIoGet().spin.lock ? "Spindle Lock is on: press it" : kwSpinRun.waiting() == 2 ? "Set F, then press RESET" : "Spindle off: press RESET"; }
// START cyklu przy stojacym wrzecionie nie ma sensu: osie czekalyby na obroty i ruszylyby same po RESET.
bool kwConeCycle() { return kwActive && mode == MODE_CONE; }   // TAPER z naszego ekranu: przejscia miedzy wymiarami
bool kwStartRefused() {
  if (isOn || kwPaused) return false;
  if ((isPassMode() || (kwActive && isGearboxMode())) && kwSpinOff()) { if (kwActive) kwSay(kwSpinHint()); return true; }
  if (kwActive && isPassMode() && kwIoOk && kwSpinRun.runDir() < 0) { kwSay("Cycles cut with F, not R"); return true; }
  if (kwActive && mode == MODE_CONE && coneRatio <= 0) { kwSay("Which taper? Pick one first"); return true; }
  return false;
}
// Zielony START to sterowanie cyklem, wrzeciona nie rusza. Program czekajacy po PAUZIE albo zatrzymanym wrzecionie jedzie dalej;
// gdy potrzebuje wrzeciona, a ono stoi, najpierw trzeba RESET.
bool kwHoldStart() {
  if (!kwHold) return false;
  if (kwSpinOff() && (mode != MODE_GCODE || kwSpindleRequired())) beepFlag = true;
  else kwHold = false;
  return true;
}
static bool kwSpinHw() { return kwSpinAuto() && kwSpinHwPot() >= 0; }

void kwG32Mark() { kwG32At = millis(); }
void kwSpindleM(int op) { kwSpinDir = op; if (op == 5) { kwProgRpm = 0; kwCssVc = 0; } }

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

static void kwModeSwitch(int m, bool load);
static void kwSpindleTick() {
  // jak skonczyla sie praca
  static bool wasBusy = false;
  bool busy = isOn || kwPaused;
  if (busy && !wasBusy) { kwEnd = kwEndNext = KW_END_NONE; kwErrText[0] = 0; kwDone = 0; kwThreadOut = false; }
  if (!busy && wasBusy) {
    kwEnd = kwEndNext == KW_END_NONE ? KW_END_STOPPED : kwEndNext;
    kwEndNext = KW_END_NONE;
    kwThreadOut = false;
    if (kwOncePasses) { turnPasses = kwOncePasses; kwOncePasses = 0; }
    kwDone = kwEnd == KW_END_DONE && isPassMode() ? 1 : 0;
  }
  wasBusy = busy;
  if (kwJogStopped && !x.movingManually && !z.movingManually && getJoystickManualDirection(&x) == 0 && getJoystickManualDirection(&z) == 0
      && !buttonLeftPressed && !buttonRightPressed && !buttonUpPressed && !buttonDownPressed) kwJogStopped = false;
  if (kwActive && !nextModeFlag && !isOn) kwModeSwitch(mode, true);
  // skok gwintu nie moze zostac posuwem w nastepnym trybie (M8 = 1,25 mm/obr w toczeniu)
  static int feedMode = -1;
  static long lastFeed = 1000;
  if (!nextModeFlag && !nextDuprFlag && !isOn) {
    if (!kwActive && feedMode == MODE_THREAD && mode != MODE_THREAD && labs(dupr) > 5000) setDupr(dupr < 0 ? -lastFeed : lastFeed);
    else if (mode != MODE_THREAD && dupr != 0) lastFeed = labs(dupr);
    feedMode = mode;
  }
  bool prog = mode == MODE_GCODE && (isOn || kwPaused);
  static bool wasProg = false;
  static int wasRun = 0;
  if (wasProg && !prog) { if (kwSpinDir == 5) kwSpinRun.halt(); kwSpinDir = 0; kwFeedMinDu = 0; }
  if (!isOn && !kwPaused) kwHold = kwCycleHeld = false;
  // wrzeciono stoi, a program go potrzebuje (STOP, 0, zmiana kierunku albo wcale nie wlaczone): osie czekaja na RESET i START
  else if (isOn && kwSpinOff() && ((prog && kwSpindleRequired()) || isPassMode())) kwHold = true;
  else if (isOn && kwSpinOff() && kwActive && isGearboxMode()) { setIsOnFromTask(false); kwSay("Feed ended: the spindle stopped"); }
  wasProg = prog;
  wasRun = kwSpinRun.runDir();
  if (kwIoBlocked() && (isOn || kwPaused)) {                // E-STOP albo alarm serwa: program i cykl przerwane, takze w pauzie M0
    kwEndNext = KW_END_ESTOP;
    if (kwPaused) { kwPaused = false; gcodeProgramCharIndex = 0; }
    if (isOn) setIsOnFromTask(false);
  }
  if (mode == MODE_GCODE && !isOn && !kwPaused && gcodeProgramCharIndex == 0) { kwProgRpm = 0; kwCssVc = 0; kwCapRpm = 0; }
  KwSpindleIn in;
  in.pot = kwSpinAuto() ? kwSpinHwPot() : -1;   // MANUAL: pokretlo jedzie prosto do serwa, wiec nie jest tez override posuwu
  in.off = prog && kwSpinDir == 5;
  kwSpinStopped = in.off;
  in.program = prog;
  in.threading = prog && isOn && millis() - kwG32At < 1500;
  in.progRpm = kwProgRpm;
  in.cssVc = kwCssVc;
  in.xDiaMm = fabs(getAxisPosDu(&x)) * 2 / 10000.0;   // du = 0,1 um niezaleznie od jednostek ekranu
  in.capRpm = kwCapRpm;
  in.maxRpm = KW_MAX_RPM;
  in.minCssDiaMm = 2;
  kwSpinOut = kwSpin.update(in);
  kwOverride = kwSpinOut.override;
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

bool kwKbdForward(int keyCode, bool isPress);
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
  kwSharp = pref.getBool(KW_PREF_SHARP, true);
  kwFinishDu = pref.getBool(KW_PREF_FINISH, true) ? 1000 : 0;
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
  if (isOn) { beep(); return; }                    // TAPER ma w kazdym interfejsie inny cykl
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

// Przyciski i klawiatura z KW-IO. Klawiatura idzie ta sama droga co PS/2 (pola ekranu, przechwyt przez Pi); # tylko zatwierdza liczbe.
static void kwIoKeys() {
  KwIoEvent e;
  while (kwIoQ && xQueueReceive(kwIoQ, &e, 0) == pdTRUE) {
    if (e.type == KW_EV_START) { kwPushAction(B_ON, e.press); continue; }
    if (e.type == KW_EV_CSTOP) { kwPushAction(B_OFF, e.press); continue; }
    if (e.type == KW_EV_PAUSE) { if (isOn && (mode == MODE_GCODE || mode == MODE_TURN || mode == MODE_FACE || mode == MODE_CUT || mode == MODE_CONE || mode == MODE_THREAD)) kwHold = true; continue; }
    int c = e.key >= '0' && e.key <= '9' ? B_0 + (e.key - '0') : e.key == '*' ? B_BACKSPACE : e.key == '#' ? B_ON : e.key == 'A' ? 0
      : e.key == 'B' ? B_REVERSE : e.key == 'C' ? KW_MEASURED : B_MEASURE;
    if (kwKbdForward(c, e.press)) continue;
    if (kwActive) {
      if (isOn) continue;                                  // w trakcie pracy klawiatura nic nie zmienia
      if (c == 0 || (c == B_REVERSE && (!isGearboxMode() || inNumpad))) { if (e.press) beep(); continue; }
      if (c == B_MEASURE) c = KW_DOT;                      // D to tylko kropka, jednostki sa w MENU
      if (c == KW_MEASURED && !inNumpad) { if (e.press) kwSay("Type the measured Ø, then C"); continue; }
    }
    if (c == B_ON && !inNumpad) continue;
    kwPushAction(c, e.press);
  }
}

void kwKeypadTick() {
  kwIoKeys();
  if (kwPaused && mode != MODE_GCODE) kwPaused = false;
  if (kwSelectPending && !nextModeFlag) {
    kwSelectPending = false;
    if (mode == MODE_GCODE && !isOn) {
      gcodeProgramCount = getGcodeProgramCount();
      int idx = kwFindProgram(kwSelectName);
      if (idx >= 0) {
        gcodeProgramIndex = idx;
        setupIndex = 0;
        kwProgPicked = true;
      } else kwSay("The program is not on the ELS");
    }
  }
  if (kwKbdToPi && millis() - kwKbdLast > 30000) kwKbdToPi = false;
}

// ------------------------------------------------------------------ liczby dziesietne
static int kwNumFrac = -1;             // ile cyfr po kropce, -1 = bez kropki

bool kwNumDecimal() { return kwActive; }
int kwNumFracDigits() { return kwActive ? kwNumFrac : -1; }
void kwNumReset() { kwNumFrac = -1; }
bool kwNumDigit() {
  if (!inNumpad) kwNumFrac = -1;       // pierwsza cyfra nowej liczby
  if (!kwActive || kwNumFrac < 0) return true;
  if (kwNumFrac >= (measure == MEASURE_INCH ? 4 : 3)) return false;
  kwNumFrac++;
  return true;
}
bool kwNumBackspace() {
  if (!kwActive || !inNumpad || kwNumFrac < 0) return false;
  if (kwNumFrac == 0) { kwNumFrac = -1; return true; }
  kwNumFrac--;
  return false;
}
static void kwNumDot() {
  if (isOn) return;
  if (!inNumpad) { numpadIndex = 0; inNumpad = true; kwNumFrac = 0; return; }
  if (kwNumFrac < 0) kwNumFrac = 0;
}
float kwNumValue() { return getNumpadResult() / pow(10.0, max(0, kwNumFrac)); }
long kwNumDu() {
  double v = getNumpadResult() / pow(10.0, max(0, kwNumFrac)) * (measure == MEASURE_INCH ? 254000.0 : 10000.0);
  return v > 9990000.0 ? 9990000L : (long) (v + 0.5);
}
static void kwNumText(char* b, int n) {
  long raw = getNumpadResult();
  if (kwNumFrac < 0) { snprintf(b, n, "%ld", raw); return; }
  long p = 1;
  for (int i = 0; i < kwNumFrac; i++) p *= 10;
  if (kwNumFrac == 0) snprintf(b, n, "%ld.", raw); else snprintf(b, n, "%ld.%0*ld", raw / p, kwNumFrac, raw % p);
}

// ------------------------------------------------------------------ ustawianie cyklu
// Ograniczniki w ukladzie wyswietlanym: 0 Z prawy, 1 Z lewy, 2 X- (na zewnatrz), 3 X+ (do osi).
// Wymiar wpisany (albo z tabeli gwintow, z Pi) trzyma LICZBE: po poprawce zera ogranicznik jedzie za nia.
// Wymiar z SET HERE trzyma MIEJSCE, w ktorym stal noz.
static bool kwTyped[4] = {false, false, false, false};
static long kwTypedDu[4] = {0, 0, 0, 0};
static void kwSetStopDu(int i, long du, bool typed = true) {
  kwTyped[i] = typed; kwTypedDu[i] = du;
  Axis* a = i < 2 ? &z : &x;
  long steps = duToSteps(a, du) - a->originPos;
  if (i == 1 || i == 3) setLeftStop(a, steps); else setRightStop(a, steps);
}

// Wymiary musza miec sens: Ø do 250 mm, zewnetrzna srednica wieksza od wewnetrznej, Z od strony uchwytu wieksze od Z od konika.
// Wpisany poczatek, ktory klóci sie ze starym koncem, kasuje ten koniec; zly koniec jest odrzucany z komunikatem.
static char kwNote[64] = "";
static unsigned long kwNoteAt = 0;
static void kwSay(const char* t) { snprintf(kwNote, sizeof(kwNote), "%s", t); kwNoteAt = millis(); beepFlag = true; }
void kwOriginSet(int axis) {
  for (int i = axis == 0 ? 2 : 0, n = 0; n < 2; n++, i++) {
    Axis* a = i < 2 ? &z : &x;
    bool set = i == 1 || i == 3 ? a->leftStop != LONG_MAX : a->rightStop != LONG_MIN;
    if (set && kwTyped[i]) kwSetStopDu(i, kwTypedDu[i]);
  }
}
static bool kwSizeOk(int i, long du) { return i < 2 ? labs(du) <= 6000000 : labs(du) <= KW_MAX_DIA_DU / 2; }
static bool kwPairOk(int i, long du, long other) {          // 0 Z prawy, 1 Z lewy, 2 X na zewnatrz, 3 X do osi
  if (i < 2) return i == 1 ? du > other : du < other;
  return i == 2 ? labs(du) > labs(other) : labs(du) < labs(other);
}
static bool kwOtherStop(int i, long* du) {
  const KwAxisView& a = i < 2 ? kwLastState.z : kwLastState.x;
  bool isA = (i ^ 1) == 1 || (i ^ 1) == 3;
  *du = isA ? a.stopADu : a.stopBDu;
  return isA ? a.hasStopA : a.hasStopB;
}
static void kwClearStop(int i);
static long kwThickDu = -1;            // TAPER: Ø drugiego konca, zob. kwThickFollow()
static bool kwTryStop(int i, long du, bool typed = true) {
  kwDone = 0;
  if (i == 1) kwThickDu = -1;
  if (!kwSizeOk(i, du)) { kwSay(i < 2 ? "Z is outside the lathe" : "Ø 250 is the maximum"); return false; }
  long o;
  if (kwOtherStop(i, &o) && !kwPairOk(i, du, o)) {
    int ro[4];
    kwCycleFields(kwLastState, ro);
    bool start = kwPassMode(mode) ? ro[0] == i + 1 || ro[2] == i + 1 : i == 0 || i == 2;
    if (start) kwClearStop(i ^ 1);
    else { char t[64]; snprintf(t, sizeof(t), "%s: %s than %s", kwFieldName(kwLastState, i + 1), i == 1 || i == 2 ? "more" : "less", kwFieldName(kwLastState, (i ^ 1) + 1)); kwSay(t); return false; }
  }
  kwSetStopDu(i, du, typed);
  return true;
}

static void kwClearStop(int i) {
  kwDone = 0;
  Axis* a = i < 2 ? &z : &x;
  if (i == 1 || i == 3) setLeftStop(a, LONG_MAX); else setRightStop(a, LONG_MIN);
}

// Noz pracuje po stronie operatora (X ujemne, jak po MEASURED Ø): X- = na zewnatrz, X+ = do osi.

// Kazdy tryb pamieta swoje wymiary, posuw i przejscia. Wchodzac pierwszy raz bierze tylko naroznik startowy (Ø i Z tam, gdzie
// zaczyna sie material); konce sa zawsze do ustawienia, wiec FACE nie rusza z koncem Z po TURN.
struct KwJob { bool used, has[4], typed[4], aux, left, ratio; long du[4], dupr; int passes, pick; };
static KwJob kwJobs[13];
static bool kwRatioSet = false;
static int kwJobMode = -1;
static void kwJobSave(int m) {
  if (m < 0 || m > 12) return;
  KwJob& j = kwJobs[m];
  j.used = true; j.aux = auxForward; j.dupr = nextDuprFlag ? nextDupr : dupr; j.passes = kwOncePasses ? kwOncePasses : turnPasses; j.pick = kwPickIdx; j.left = kwPickLeft; j.ratio = kwRatioSet;
  for (int i = 0; i < 4; i++) {
    Axis* a = i < 2 ? &z : &x;
    long st = i == 1 || i == 3 ? a->leftStop : a->rightStop;
    j.has[i] = st != LONG_MAX && st != LONG_MIN;
    j.typed[i] = kwTyped[i];
    j.du[i] = !j.has[i] ? 0 : kwTyped[i] ? kwTypedDu[i] : stepsToDu(a, st + a->originPos);
  }
}
// load = false: wymiary przyjda zaraz z innego miejsca (gwint z tabeli, walek pod gwint)
static void kwModeSwitch(int m, bool load) {
  if (kwJobMode == m) return;
  kwJobSave(kwJobMode);
  int from = kwJobMode;
  kwJobMode = m;
  kwDone = 0;
  if (kwOncePasses) { turnPasses = kwOncePasses; kwOncePasses = 0; }
  if (!load) { if (m == MODE_THREAD || m == MODE_TURN) { kwClearStop(0); kwClearStop(1); if (from >= 0) for (int i = 0; i < 1; i++) if (kwJobs[from].has[i]) kwSetStopDu(i, kwJobs[from].du[i], kwJobs[from].typed[i]); } return; }
  bool pass = kwPassMode(m), fromPass = from >= 0 && kwPassMode(from);
  const KwJob& j = kwJobs[m];
  if (j.used) {
    for (int i = 0; i < 4; i++) if (j.has[i]) kwSetStopDu(i, j.du[i], j.typed[i]); else kwClearStop(i);
    auxForward = j.aux; turnPasses = j.passes; kwPickIdx = j.pick; kwPickLeft = j.left; kwRatioSet = j.ratio;
    setDupr(j.dupr);
  } else {
    int outer = auxForward ? 2 : 3;
    for (int i = 0; i < 4; i++) if (!(pass && fromPass && m != MODE_THREAD && (i == 0 || i == outer))) kwClearStop(i);
    kwRatioSet = false;
    if (m == MODE_THREAD) kwPickIdx = -1;
    if (pass) turnPasses = m == MODE_CUT ? 5 : 3;
    setDupr(m == MODE_CUT ? 400 : 1000);              // rowek i przecinak: 0,04 mm/obr, reszta 0,1
  }
}

// Naddatek na wykonczenie i malejace przejscia gwintu
float kwPassLeft(int pass, int passes, long depthDu, float stock) {
  if (pass <= 0) return 1;
  if (pass >= passes) return 0;
  if (!kwActive) return mode == MODE_THREAD ? stock * stock : stock;
  if (mode == MODE_THREAD) return pow(1.0 - (double) pass / passes, 1.25);
  if (kwFinishDu > 0 && depthDu > 2 * kwFinishDu) return 1 - pass / (float) (passes - 1) * (1 - kwFinishDu / (float) depthDu);
  return 1 - pass / (float) passes;
}
long kwPlungeSpeed(Axis* a) {
  long v = lround(labs(dupr) * (double) max(getApproxRpm(), 60) / 60 * a->motorSteps / a->screwPitch);
  return min(a->speedManualMove, max(a->speedStart, v));
}

static void kwApplyThread(int idx) {
  const KwPick& p = kwPicks[idx];
  kwSetStopDu(2, -p.diaDu / 2);
  if (auxForward) kwSetStopDu(3, -kwThreadRootDu(p, kwSharp) / 2);
  else { kwSetStopDu(2, -kwThreadTipDu(p, kwSharp) / 2); kwSetStopDu(3, -kwThreadBoreDu(p) / 2); }
  turnPasses = kwThreadPasses(p);
  kwPickIdx = idx;
}

static void kwPick(int idx, bool leftHand) {
  if (idx < 0 || idx >= KW_PICK_COUNT) return;
  const KwPick& p = kwPicks[idx];
  if (p.diaDu == 0) {                       // posuw: takze w trakcie pracy, ale nie w gwincie
    if (isOn && mode == MODE_THREAD) { beep(); return; }
    if (mode == MODE_THREAD) setModeFromTask(MODE_TURN);
    setDupr(dupr < 0 ? -p.du : p.du);
    return;
  }
  if (kwModeLocked()) { beep(); return; }
  if (mode != MODE_THREAD) setModeFromTask(MODE_THREAD);
  kwModeSwitch(MODE_THREAD, false);
  kwPickLeft = leftHand;
  setDupr(leftHand ? -p.du : p.du);
  setStarts(1);
  setupIndex = 0;
  kwApplyThread(idx);
}

// pole z ekranu: wpisana liczba (typed) albo pozycja noza
// TAPER: wpisana liczba albo gotowy stozek; coneRatio = zmiana srednicy na jednostke dlugosci
static void kwTaperApply(int code) {
  if (isOn) { beep(); return; }
  double v = kwNumValue(), ratio = 0;
  resetNumpad(); inNumpad = false;
  setupIndex = 0;
  const double rad = 3.14159265358979 / 180;
  if (code >= KW_TAPER) ratio = kwTapers[code - KW_TAPER].ratio;
  else if (code == KW_TAPER_HALF && v > 0 && v <= 80) ratio = 2 * tan(v * rad);
  else if (code == KW_TAPER_FULL && v > 0 && v <= 160) ratio = 2 * tan(v / 2 * rad);
  else if (code == KW_TAPER_RATIO && v > 0) ratio = 1 / v;
  if (ratio <= 0 || ratio > 12) { beep(); return; }
  if (mode != MODE_CONE) setModeFromTask(MODE_CONE);
  setConeRatio(ratio);
  kwRatioSet = true;
}

// Przed gwintem: TURN na Ø walka (0,1 skoku mniej) albo wytoczenie otworu. Gwint zostaje zapamietany (THEN M8 wraca do niego).
static void kwPrepThread() {
  int idx = kwPickIdx;
  if (isOn || idx < KW_PICK_FEEDS || idx >= KW_PICK_COUNT) { beep(); return; }
  long d = kwThreadPrepDu(kwPicks[idx], auxForward);
  kwModeSwitch(MODE_TURN, false);
  if (mode != MODE_TURN) setModeFromTask(MODE_TURN);
  setDupr(1000);                                   // 0,1 mm/obr, a nie skok gwintu
  setStarts(1);
  setupIndex = 0;
  turnPasses = 3;
  kwClearStop(auxForward ? 2 : 3);                 // wymiar poczatkowy: tam, gdzie teraz jest material
  kwSetStopDu(auxForward ? 3 : 2, -d / 2);
  kwPickIdx = idx;
}

// ---- lista programow na Nextionie
static String kwProgNames[8];
static int kwProgNamesPage = -1, kwProgNamesCount = -1;
static void kwProgList(KwUiState* s) {
  int page = kwUi.progPage();
  s->progCount = gcodeProgramCount; s->progIndex = gcodeProgramIndex; s->progPage = -1;
  for (int i = 0; i < 8; i++) s->progs[i] = NULL;
  if (page < 0) { kwProgNamesPage = -1; return; }
  if (page != kwProgNamesPage || gcodeProgramCount != kwProgNamesCount) {
    for (int i = 0; i < 8; i++) kwProgNames[i] = "";
    File root = LittleFS.open("/");
    int n = 0;
    if (root && root.isDirectory()) for (File f = root.openNextFile(); f; f = root.openNextFile()) {
      String nm = f.name();
      f.close();
      if (!nm.endsWith(".gcode")) continue;
      if (n / 8 == page) kwProgNames[n % 8] = nm.substring(0, nm.length() - 6);
      n++;
    }
    gcodeProgramCount = n;
    kwProgNamesPage = page; kwProgNamesCount = n;
    s->progCount = n;
  }
  s->progPage = page;
  for (int i = 0; i < 8; i++) if (kwProgNames[i].length()) s->progs[i] = kwProgNames[i].c_str();
}

// {"t":"pos"}: to miejsce ma taka pozycje (X jako promien ze znakiem); dziala tez dla ujemnego Z
static volatile bool kwPosPending[2] = {false, false};
static long kwPosDu[2] = {0, 0};
static void kwPosApply() {
  for (int i = 0; i < 2; i++) if (kwPosPending[i]) {
    kwPosPending[i] = false;
    Axis* a = i ? &z : &x;
    if (!kwModeLocked()) { a->originPos = duToSteps(a, kwPosDu[i]) - a->pos; kwOriginSet(i); }
  }
}

// TAPER: podano Ø drugiego konca, wiec end Z wynika z kata, start Z i Ø pierwszego konca i idzie za ich zmianami.
// -1 = operator podal samo end Z. Liczone przy kazdym odswiezeniu, tylko gdy cos sie zmienilo.
static long kwThickKey[4] = {0, 0, 0, 0};
static unsigned long kwThickAt = 0;
static void kwThickSet(long d) { kwThickDu = d; kwThickAt = millis(); kwThickKey[2] = -1; }
static void kwThickFollow(const KwUiState& s) {
  if (kwThickDu < 0 || isOn) return;
  if (mode != MODE_CONE) { kwThickDu = -1; return; }
  if (!s.z.hasStopB || !(s.aux ? s.x.hasStopA : s.x.hasStopB) || coneRatio <= 0) return;
  long thin = 2 * labs(s.aux ? s.x.stopADu : s.x.stopBDu), key[4] = {s.z.stopBDu, thin, s.coneE5, s.aux};
  if (!memcmp(key, kwThickKey, sizeof(key))) return;
  memcpy(kwThickKey, key, sizeof(key));
  double len = (kwThickDu - thin) * (s.aux ? 1.0 : -1.0) / coneRatio;
  if (len <= 0 && millis() - kwThickAt < 500) { kwThickKey[2] = -1; return; }   // reszta wymiarow z tej samej komendy jeszcze nie weszla
  long ze = s.z.stopBDu + lround(len);
  if (len <= 0) { kwThickDu = -1; kwClearStop(1); kwSay(s.aux ? "thick end Ø: more than thin end Ø" : "narrow end Ø: less than wide end Ø"); }
  else if (!kwSizeOk(1, ze)) { kwThickDu = -1; kwClearStop(1); kwSay("The taper is longer than the lathe"); }
  else kwSetStopDu(1, ze);
}
static bool kwThickApply(long d) {
  const KwUiState& s = kwLastState;
  int ro[4];
  kwCycleFields(s, ro);
  long bar = 2 * labs(s.aux ? s.x.stopBDu : s.x.stopADu), thin = 2 * labs(s.aux ? s.x.stopADu : s.x.stopBDu);
  bool hasBar = s.aux ? s.x.hasStopB : s.x.hasStopA;
  if (!s.z.hasStopB || !(s.aux ? s.x.hasStopA : s.x.hasStopB)) { kwSay(s.aux ? "Set the thin end Ø first" : "Set the wide end Ø first"); return false; }
  if (d < 0) { if (!hasBar) { beep(); return false; } d = bar; }
  if (s.aux ? d <= thin : d >= thin) { kwSay(s.aux ? "thick end Ø: more than thin end Ø" : "narrow end Ø: less than wide end Ø"); return false; }
  if (hasBar && (s.aux ? d > bar : d < bar)) { kwSay(s.aux ? "thick end Ø: more than the bar has" : "narrow end Ø: the hole is larger"); return false; }
  kwThickSet(d);
  return true;
}

static void kwFieldApply(int f, bool typed) {
  if (isOn) { beep(); return; }
  long num = numpadToDeciMicrons(), raw = getNumpadResult();
  if (typed) { resetNumpad(); inNumpad = false; }
  setupIndex = 0;
  if (f == KW_FD_PASSES) { if (typed && raw > 0) turnPasses = min((long) PASSES_MAX, raw); else beep(); return; }
  if (f == KW_FD_FEED) {
    if (typed && mode != MODE_THREAD && num > 10000) { kwSay("Too much: feed is up to 1 mm per rev"); return; }
    if (typed && num > 0 && num <= DUPR_MAX) { setDupr(dupr < 0 ? -num : num); if (mode == MODE_THREAD) kwPickIdx = -1; } else beep(); return; }
  if (f == KW_FD_START && !typed) {
    int ro[4];
    kwCycleFields(kwLastState, ro);
    kwTryStop(ro[0] - 1, getAxisPosDu(&z), false);
    kwTryStop(ro[2] - 1, getAxisPosDu(&x), false);
    return;
  }
  if (f == KW_FD_THICK) { kwThickApply(typed ? num : -1); return; }
  if (f < KW_FD_ZR || f > KW_FD_XIN) return;
  if (!typed) { kwTryStop(f - 1, getAxisPosDu(f <= 2 ? &z : &x), false); return; }
  // klawiatura nie ma minusa: Z liczone od czola w strone uchwytu, srednica po stronie noza
  kwTryStop(f - 1, f <= 2 ? num : -num / 2);
}

// Jedno przejscie na gotowo: po pomiarze, jeszcze raz to samo albo 0,05 glebiej w gwincie
static void kwOnePass(long deeperDu) {
  if (kwModeLocked() || !kwDone) { beep(); return; }
  int ro[4];
  kwCycleFields(kwLastState, ro);
  if (deeperDu) {
    long e = ro[3] == KW_FD_XIN ? kwLastState.x.stopADu : kwLastState.x.stopBDu;
    kwSetStopDu(ro[3] - 1, e + (ro[3] == KW_FD_XIN ? deeperDu : -deeperDu));
  }
  if (!kwOncePasses) kwOncePasses = turnPasses;
  turnPasses = 1;
  kwTakeDu = 2 * deeperDu;
  kwDone = 2;
  setupIndex = 0;
}
// Zmierzona Ø. Po cyklu noz jest juz odsuniety, wiec pomiar dotyczy ostatniego skrawania: poprawia sie zero, koncowa Ø zostaje.
static void kwMeasured() {
  if (kwModeLocked() || !inNumpad) { beep(); return; }
  long d = numpadToDeciMicrons();
  resetNumpad(); inNumpad = false;
  if (d <= 0 || d > KW_MAX_DIA_DU) { kwSay("That Ø is not possible"); return; }
  int ro[4];
  kwCycleFields(kwLastState, ro);
  bool cut = kwDone && (mode == MODE_TURN || mode == MODE_CUT);
  if (!cut) { x.originPos = duToSteps(&x, -d / 2) - x.pos; kwOriginSet(0); return; }
  long fin = 2 * labs(ro[3] == KW_FD_XIN ? kwLastState.x.stopADu : kwLastState.x.stopBDu), left = (d - fin) * (ro[3] == KW_FD_XIN ? 1 : -1);
  if (labs(d - fin) > 20000) { kwSay("More than 2 mm off: measure again"); return; }
  x.originPos += duToSteps(&x, (fin - d) / 2);
  kwTyped[2] = kwTyped[3] = true; kwTypedDu[2] = kwLastState.x.stopBDu; kwTypedDu[3] = kwLastState.x.stopADu;
  kwOriginSet(0);
  if (left > 50) { kwOnePass(0); kwTakeDu = left; }
  else kwSay(left < -50 ? "Too much came off: Ø is under size" : "On size");
}

static void kwSetupApply() {
  KwCycle u = kwCycle;
  kwSetupPending = false;
  if (isOn) return;
  resetNumpad(); inNumpad = false;
  setupIndex = 0;
  kwGuideOn[0] = kwGuideOn[1] = false;
  if (kwPaused) return;
  if (u.mode && u.modeV != mode) { kwModeSwitch(u.modeV, true); setModeFromTask(u.modeV); }
  kwDone = 0;
  if (u.cone) kwRatioSet = true;
  if (u.pitch) setDupr(u.pitchDu);
  if (u.aux) auxForward = u.auxV;
  if (u.cone) setConeRatio(u.coneV);
  if (u.thickDu >= 0) kwThickSet(u.thickDu); else if (u.stop[1]) kwThickDu = -1;
  if (u.passes) turnPasses = u.passesV;
  setStarts(u.starts ? u.startsV : 1);
  kwPickIdx = u.pick;
  kwPickLeft = u.pick >= KW_PICK_FEEDS && u.pitch ? u.pitchDu < 0 : kwPickLeft;
  for (int i = 0; i < 4; i++) if (u.stop[i]) {
    long o;
    if (!u.stop[i ^ 1] && kwOtherStop(i, &o) && !kwPairOk(i, u.stopDu[i], o)) kwClearStop(i ^ 1);   // stary wymiar z poprzedniej roboty
    kwSetStopDu(i, u.stopDu[i]);
  }
}

// START na ekranie KW: wszystko (przejscia, zewnatrz / wewnatrz) jest widoczne, wiec od razu ostatni krok "podjazd, start?".
// Wolane z buttonOnOffPress, gdy ogranicznikow nie brakuje. Drugi START rusza.
bool kwSkipSetup() {
  if (kwActive && mode == MODE_GCODE && !kwProgWanted[0]) { kwSay("Choose a program first"); return true; }
  if (kwActive && mode == MODE_GCODE && setupIndex < 2 && gcodeProgramIndex < gcodeProgramCount) { setupIndex = 2; return true; }   // program widac na ekranie
  if (!kwActive || !isPassMode() || setupIndex != 0 || inNumpad) return false;
  if (mode == MODE_THREAD) setConeRatio(0);
  if (mode == MODE_TURN && dupr < 0) setDupr(-dupr);          // TURN zawsze w strone uchwytu
  if (mode == MODE_CONE) { if (dupr < 0) setDupr(-dupr); if (starts != 1) setStarts(1); }   // TAPER idzie zawsze od konika do uchwytu
  setupIndex = getLastSetupIndex();
  return true;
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
        kwNumFrac = measure == MEASURE_METRIC ? 3 : measure == MEASURE_INCH ? 4 : -1;   // z Pi przychodza tysieczne
        continue;
      }
      case KW_DOT: kwNumDot(); continue;
      case KW_SIDE:
        if (isOn) { beep(); continue; }
        auxForward = !auxForward; setupIndex = 0;
        if (mode == MODE_THREAD && kwPickIdx >= 0) kwApplyThread(kwPickIdx);
        continue;
      case KW_SETUP: kwSetupApply(); continue;
      case KW_POSSET: kwPosApply(); continue;
      case KW_PREP: kwPrepThread(); continue;
      case KW_ZIS: if (!kwModeLocked() && inNumpad) { z.originPos = duToSteps(&z, numpadToDeciMicrons()) - z.pos; kwOriginSet(1); resetNumpad(); inNumpad = false; } continue;
      case KW_MEASURED: kwMeasured(); continue;
      case KW_NEWPART: kwDone = 0; continue;
      case KW_SPRING: kwOnePass(0); continue;
      case KW_DEEPER: kwOnePass(500); continue;
      case KW_INSERT: if (isOn) { beep(); continue; } kwSharp = !kwSharp; kwSavePref(KW_PREF_SHARP, kwSharp); if (mode == MODE_THREAD && kwPickIdx >= 0) kwApplyThread(kwPickIdx); continue;
      case KW_FINISH: if (isOn) { beep(); continue; } kwFinishDu = kwFinishDu == 0 ? 500 : kwFinishDu == 500 ? 1000 : kwFinishDu == 1000 ? 2000 : 0; kwSavePref(KW_PREF_FINISH, kwFinishDu > 0); continue;
      case KW_SELECT_PROG:
        if (!isOn && !kwPaused) {
          if (mode != MODE_GCODE) setModeFromTask(MODE_GCODE);
          kwSelectPending = true;
        }
        continue;
    }
    if (a.code >= KW_FIELD_SET && a.code < KW_FIELD_SET + 10) { kwFieldApply(a.code - KW_FIELD_SET, true); continue; }
    if (a.code >= KW_FIELD_HERE && a.code < KW_FIELD_HERE + 10) { kwFieldApply(a.code - KW_FIELD_HERE, false); continue; }
    if (a.code >= KW_FIELD_CLEAR && a.code < KW_FIELD_CLEAR + 10) {
      int f = a.code - KW_FIELD_CLEAR;
      if (f == KW_FD_THICK) f = KW_FD_ZL;
      if (f == 0 || f == KW_FD_ZL) kwThickDu = -1;
      if (isOn) { beep(); continue; }
      setupIndex = 0;
      for (int i = 0; i < 4; i++) if (f == 0 || f == i + 1) kwClearStop(i);
      continue;
    }
    if (a.code >= KW_PROG && a.code < KW_PROG + 400) {
      if (kwModeLocked()) { beep(); continue; }
      if (mode != MODE_GCODE) setModeFromTask(MODE_GCODE);
      gcodeProgramIndex = a.code - KW_PROG;
      kwProgPicked = true;
      setupIndex = 0;
      continue;
    }
    if (a.code >= KW_TAPER_HALF && a.code < KW_TAPER + KW_TAPER_COUNT) { kwTaperApply(a.code); continue; }
    if (a.code >= KW_PICK && a.code < KW_PICK + 200) { int n = a.code - KW_PICK; kwPick(n % 100, n >= 100); continue; }
    if (a.code < 1 || a.code > 255) continue;
    *code = a.code;
    *press = a.press;
    return true;
  }
  return false;
}

bool kwKbdForward(int keyCode, bool isPress) {
  if (kwActive && !isOn && !kwKbdToPi && keyCode == B_MEASURE) { if (isPress) kwPushAction(KW_DOT, true); return true; }
  // # przy wpisywaniu liczby do pola: liczba trafia do pola, a nie do skoku
  if (!kwKbdToPi || isOn) return false;
  const char* k = NULL;
  static char d[2] = {0, 0};
  if (keyCode >= B_0 && keyCode <= B_9) { d[0] = '0' + (keyCode - B_0); k = d; }
  else if (keyCode == B_MEASURE) k = ".";
  else if (keyCode == B_BACKSPACE) k = "bksp";
  else if (keyCode == B_ON) k = "enter";
  if (!k) return true;                       // reszta klawiszy nie moze dzialac na ELS, gdy liczba idzie do Pi
  kwKbdLast = millis();
  if (isPress) kwSend(255, String("{\"t\":\"key\",\"k\":\"") + k + "\"}");
  return true;
}

// ------------------------------------------------------------------ cel prowadzenia
static int kwAxisIndex(Axis* a) { return a == &x ? 0 : (a == &z ? 1 : -1); }

// START albo # z otwarta liczba: idzie do pola, ktore pokazuje ekran. Bez pola liczba czeka, az operator powie, co to jest.
static void kwFieldApply(int f, bool typed);
static void kwTaperApply(int code);
static void kwMeasured();
bool kwNumOn() {
  if (!kwActive) return false;
  int f = kwUi.field(kwLastState);
  inNumpad = true;                           // processNumpad() juz ja zamknal
  if (f == KW_MEASURED - KW_FIELD_SET) kwMeasured();
  else if (f >= KW_TAPER_HALF - KW_FIELD_SET) kwTaperApply(KW_FIELD_SET + f);
  else if (f) kwFieldApply(f, true);
  else kwSay("What is this number? Tap it");
  return true;
}
// + i -: kolejne posuwy z listy, z zachowaniem kierunku
bool kwPitchStep(bool plus) {
  if (!kwActive) return false;
  if (mode == MODE_THREAD) { beep(); return true; }
  long cur = nextDuprFlag ? nextDupr : dupr, a = labs(cur), best = 0;
  for (int i = 0; i < KW_PICK_FEEDS; i++) {
    long d = kwPicks[i].du;
    if (plus ? d > a && (!best || d < best) : d < a && d > best) best = d;
  }
  if (best) setDupr(cur < 0 ? -best : best); else beep();
  return true;
}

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
  if (kwIoOk && emergencyStop == ESTOP_NONE && kwIoBlocked()) {
    KwIoState io = kwIoGet();
    return io.estopPressed ? "E-STOP: release it, then press RESET" : !io.pilz ? "Machine is off: press RESET" : "Servo alarm: press RESET to clear it";
  }
  switch (emergencyStop) {
    case ESTOP_NONE: return NULL;
    // tylko ponowne wlaczenie zasilania; zera trzeba ustawic od nowa
    case ESTOP_POS: return "Axis out of range. Switch off and on";
    default: return "ELS stopped. Switch it off and on";
  }
}

// ------------------------------------------------------------------ setup prompts (UI text is English)

static String kwBuildPrompt(long numpadResult, bool spindleStopped, int pitchDir, int* kind, int* ctx, const char** numTarget) {
  *kind = KW_P_INFO;
  *ctx = KW_CTX_PITCH;
  *numTarget = "PITCH";
  String r = "";
  if (isPassMode() && setupIndex == 1) *numTarget = "PASSES";
  if ((mode == MODE_CONE && setupIndex == 1) || (mode == MODE_THREAD && setupIndex == 3)) *numTarget = "TAPER";

  if (mode != MODE_JOYSTICK && pitchDir != 0) {
    r = pitchDir > 0 ? "Pitch +" : "Pitch -";
  } else if (mode == MODE_GCODE && kwPaused) {
    *ctx = KW_CTX_NONE;
    *kind = KW_P_ASK;
    const char* c = strstr(kwPauseMsg, "C");
    r = kwPauseMsg[0] ? kwPauseMsg : "Pause in the program";
    if (c && (isdigit((unsigned char) c[1]) || c[1] == '-' || c[1] == '.')) r += " (now C" + String(kwCAngle(), 1) + ")";
  } else if (mode == MODE_GCODE) {
    if (isOn) {
      *ctx = KW_CTX_NONE;
      r = gcodeCommand.substring(0, 30);
      int now = getApproxRpm();
      if (kwMotionHold()) {
        r = kwHold && kwSpindleRequired() && kwSpinOff() ? kwSpinHint() : kwHold ? "Paused" : "Waiting for the spindle";
        *kind = KW_P_ASK;
      } else if (!kwSpinHw() && kwSpinOut.fromProgram && kwSpinOut.rpm > 0 && fabs(now - kwSpinOut.rpm) > 0.15 * kwSpinOut.rpm) {
        r = "Set speed ~" + String((int) kwSpinOut.rpm) + " (now " + String(now) + ")";
        *kind = KW_P_WARN;
      }
    } else if (setupIndex == 1) {
      *ctx = KW_CTX_PROGRAM;
      *kind = KW_P_ASK;
      if (gcodeProgramCount == 0) { r = "No programs yet"; *kind = KW_P_WARN; }
      else if (gcodeProgramIndex >= gcodeProgramCount) r = "Program deleted";
      else r = kwProgName() + " (" + String(gcodeProgramIndex + 1) + " of " + String(gcodeProgramCount) + ")";
    } else if (setupIndex == 2) {
      *ctx = KW_CTX_NONE;
      if (kwSpinOff()) { r = kwSpinHint(); *kind = KW_P_WARN; }
      else if (spindleStopped) { r = "Start the spindle"; *kind = KW_P_WARN; }
      else { r = kwActive ? String("Run ") + kwProgWanted + "?" : String("Start?"); *kind = KW_P_ASK; }
    } else {
      r = !kwActive ? "START: select program" : kwErrText[0] ? kwErrText : gcodeProgramCount == 0 ? "No programs yet" : !kwProgWanted[0] ? "Choose a program" : kwEnd == KW_END_DONE ? "Finished" : kwEnd == KW_END_ESTOP ? "Ended by E-STOP: touch off again" : kwEnd == KW_END_STOPPED ? "Stopped before the end" : "Ready";
      if (kwErrText[0] || kwEnd == KW_END_ESTOP) *kind = KW_P_WARN;
    }
  } else if (isPassMode()) {
    bool missingZ = needZStops() && (z.leftStop == LONG_MAX || z.rightStop == LONG_MIN);
    bool missing = missingZ || x.leftStop == LONG_MAX || x.rightStop == LONG_MIN;
    if (!inNumpad && missing && !isOn) {
      if (kwGuideOn[0] || kwGuideOn[1]) { r = "Drive to the target"; *kind = KW_P_PI; }
      else { r = "Set the sizes"; *kind = KW_P_WARN; }
    } else if (!isOn && setupIndex > 0 && kwSpinOff()) {
      r = kwSpinHint();
      *kind = KW_P_WARN;
    } else if (!isOn && setupIndex == 1) {
      long p = numpadResult != 0 ? min((long)PASSES_MAX, numpadResult) : turnPasses;
      r = String(p) + (p == 1 ? " pass?" : " passes?");
      *kind = KW_P_ASK;
      *ctx = KW_CTX_PASSES;
    } else if (!isOn && setupIndex == 2) {
      *kind = KW_P_ASK;
      if (mode == MODE_FACE) { r = auxForward ? "Right to left?" : "Left to right?"; *ctx = KW_CTX_DIRECTION; }
      else if (mode == MODE_CUT) { r = dupr >= 0 ? "Pitch > 0: external?" : "Pitch < 0: internal?"; *ctx = KW_CTX_PITCH; }
      else if (mode == MODE_THREAD) { r = auxForward ? "External thread?" : "Internal thread?"; *ctx = KW_CTX_STARTS; }
      else { r = auxForward ? "External?" : "Internal?"; *ctx = KW_CTX_DIRECTION; }
    } else if (mode == MODE_THREAD && !isOn && setupIndex == 3) {
      r = "Taper " + String(numpadToConeRatio(), 5) + "?";
      *kind = KW_P_ASK;
    } else if (!isOn && setupIndex == getLastSetupIndex()) {
      long zOff = getPassModeZStart() - z.pos;
      long xOff = getPassModeXStart() - x.pos;
      if (kwActive) r = zOff == 0 && xOff == 0 ? String("Way clear?") : String("To Ø") + printDeciMicrons(2 * labs(stepsToDu(&x, getPassModeXStart() + x.originPos)), 2) + " Z" + printDeciMicrons(stepsToDu(&z, getPassModeZStart() + z.originPos), 2);
      else {
        r = "Approach";
        if (zOff != 0) r += " Z" + printDeciMicrons(stepsToDu(&z, zOff), 2);
        if (xOff != 0) r += " X" + printDeciMicrons(stepsToDu(&x, xOff), 2);
        r += zOff == 0 && xOff == 0 ? " ready. Start?" : ", start?";
      }
      *kind = KW_P_ASK;
    } else if (mode == MODE_SLOT && isOn && dupr == 0 && !inNumpad) {
      r = "Set pitch";
      *kind = KW_P_WARN;
    } else if (isOn && kwHold) {
      r = !kwCycleHeld ? "Pause after this pass" : kwSpinOff() ? kwSpinHint() : "Paused";
      *kind = KW_P_ASK;
    } else if (!isOn && !missing && kwSpinOff()) {
      r = kwSpinHint();
      *kind = KW_P_WARN;
    } else if (isOn) {
      r = "Pass " + String(opIndex) + " of " + String(max(opIndex, long(turnPasses * starts)));
    } else if (kwDone == 1) {
      r = mode == MODE_THREAD ? "Try it. Do not move the part" : "Done. Measure it";
    } else {
      r = kwEnd == KW_END_STOPPED ? "Stopped. START begins again" : "Ready";
    }
  } else if (mode == MODE_CONE) {
    if (!isOn && setupIndex == 1) { r = "Taper " + (numpadResult != 0 ? String(numpadToConeRatio(), 5) : printNoTrailing0(coneRatio)) + "?"; *kind = KW_P_ASK; }
    else if (!isOn && setupIndex == 2) { r = auxForward ? "External?" : "Internal?"; *kind = KW_P_ASK; *ctx = KW_CTX_DIRECTION; }
    else if (!isOn && setupIndex == 3) { r = "Start?"; *kind = KW_P_ASK; }
    else if (isOn) r = "Taper " + printNoTrailing0(coneRatio);
    else r = "START: taper setup";
  } else if (mode == MODE_JOYSTICK && !inNumpad) {
    if (!JOYSTICK_ENABLED) { r = "Joystick disabled"; *kind = KW_P_WARN; }
    else if (!joystickAvailable) { r = "Joystick not connected"; *kind = KW_P_WARN; }
    else if (dupr == 0) { r = "Set pitch"; *kind = KW_P_WARN; }
    else r = isOn ? "Joystick feed on" : "Feed off";
  }
  if (kwNote[0] && millis() - kwNoteAt < 5000) { r = kwNote; *kind = KW_P_WARN; }
  if (r == "" && millis() - wifiStatusMillis < 7000) r = wifiStatus;
  if (kwKbdToPi) { *kind = KW_P_PI; if (r == "") r = "Typing on the Pi screen"; }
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

  // wybrany program trzyma nazwe: po wgraniu albo skasowaniu innego numer sie przesuwa
  if (mode == MODE_GCODE && !isOn && !kwPaused && !nextModeFlag) {
    if (kwProgPicked) { kwProgPicked = false; snprintf(kwProgWanted, sizeof(kwProgWanted), "%s", kwProgName().c_str()); }
    else if (kwProgWanted[0] && kwProgName() != kwProgWanted) {
      int idx = kwFindProgram(kwProgWanted);
      if (idx >= 0) gcodeProgramIndex = idx;
      else { kwProgWanted[0] = 0; setupIndex = 0; kwSay("The program was deleted: choose again"); }
    }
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
  s.mode = mode; s.on = isOn || kwPaused; s.sync = spindlePosSync; s.measure = measure; s.duprDu = dupr; s.starts = starts;
  s.stepDu = moveStep; s.rpm = rpm;
  s.angleDeg = spindleModulo(spindlePos) * 360 / ENCODER_STEPS_FLOAT;
  s.turns = (float) abs(spindlePos) / ENCODER_STEPS_INT;
  kwAxisView(&x, 0, &s.x);
  kwAxisView(&z, 1, &s.z);
  s.setupIndex = setupIndex; s.lastSetupIndex = getLastSetupIndex(); s.ctx = ctx;
  s.spinManual = !kwSpinAuto();
  s.spinWait = 0;
  s.hold = kwPaused ? 2 : !isOn || !kwHold ? 0 : mode == MODE_GCODE || kwCycleHeld ? 2 : 1;
  s.override = kwSpinHw() && mode == MODE_GCODE && (isOn || kwPaused) ? (int) round(kwOverride * 100) : 0;
  if (kwIoOk && !kwIoBlocked()) s.spinWait = kwSpinRun.waiting();
  s.coneEndDu = mode == MODE_CONE ? kwThickDu : -1;
  s.coneE5 = lround(coneRatio * 100000.0); s.aux = auxForward; s.passes = turnPasses; s.op = opIndex; s.pick = kwPickIdx;
  static char numText[16];
  kwNumText(numText, sizeof(numText));
  s.numText = numText;
  s.numActive = inNumpad; s.numRaw = numpadResult; s.numDu = numpadToDeciMicrons(); s.numTarget = numTarget;
  s.prompt = prompt.c_str(); s.promptKind = kind;
  if (mode == MODE_GCODE) {
    gname = kwActive ? String(kwProgWanted) : isOn || setupIndex == 1 ? kwProgName() : String("");
    gcmd = isOn || kwPaused ? gcodeCommand.substring(0, 30) : String("");
    s.gcodeName = gname.c_str();
    s.gcodeCmd = gcmd.c_str();
  }
  kwProgList(&s);
  s.piConnected = kwV2Mask != 0;
  s.kbdToPi = kwKbdToPi;
  ip = wifiIpAddress;
  s.ip = ip.c_str();
  s.fw = KW_FW_VERSION;
  s.alarm = kwEstopText();
  if (s.alarm) { kind = KW_P_ALARM; s.promptKind = kind; }
  s.done = kwDone; s.takeDu = kwTakeDu; s.note = kwNote[0] && millis() - kwNoteAt < 5000;
  s.ratioSet = kwRatioSet && coneRatio > 0; s.pickLeft = kwPickLeft; s.sharp = kwSharp; s.finishDu = kwFinishDu;
  // Z nadazy za wrzecionem tylko do predkosci przejazdu
  s.maxRpm = mode == MODE_THREAD && dupr != 0 ? (int) min(9999.0, z.speedManualMove * (double) z.screwPitch / z.motorSteps * 60 / (labs(dupr) * max(1, starts))) : 0;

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
    kwLastState = s;
    kwThickFollow(s);
  }

  // status JSON dla Pi
  if (kwV2Mask == 0) return;
  String o = "";
  o.reserve(1500);
  o += "{\"t\":\"st\",";
  char b[320];
  snprintf(b, sizeof(b), "\"on\":%s,\"sync\":%d,\"mode\":%d,\"measure\":%d,\"pitch\":%.5f,\"starts\":%d,\"step\":%.5f,"
           "\"rpm\":%d,\"angle\":%.2f,\"turns\":%.2f,", isOn || kwPaused ? "true" : "false", spindlePosSync, mode, measure,
           dupr / 10000.0, starts, moveStep / 10000.0, rpm, s.angleDeg, s.turns);
  o += b;
  kwJsonStr(&o, "modeName", kwModeName(mode));
  kwJsonAxis(&o, "x", s.x);
  kwJsonAxis(&o, "z", s.z);
  snprintf(b, sizeof(b), "\"y\":null,\"setup\":%ld,\"lastSetup\":%d,\"passes\":%d,\"pick\":%d,\"op\":%ld,\"aux\":%s,\"cone\":%.5f,"
           "\"num\":{\"active\":%s,\"raw\":%ld,\"value\":%.4f,\"text\":\"%s\"},\"promptKind\":%d,\"ctx\":%d,", (long)setupIndex,
           s.lastSetupIndex, turnPasses, kwPickIdx, (long)opIndex, auxForward ? "true" : "false", coneRatio, inNumpad ? "true" : "false",
           numpadResult, s.numDu / 10000.0, s.numActive ? s.numText : "", kind, ctx);
  o += b;
  if (s.coneEndDu >= 0) { snprintf(b, sizeof(b), "\"thick\":%.4f,", s.coneEndDu / 10000.0); o += b; }
  static const char* ends[5] = {"", "done", "stopped", "estop", "error"};
  snprintf(b, sizeof(b), "\"end\":\"%s\",\"done\":%d,\"take\":%.4f,\"left\":%s,\"sharp\":%s,\"finish\":%.3f,\"maxRpm\":%d,\"ratioSet\":%s,", ends[kwEnd], kwDone,
           kwDone == 2 ? kwTakeDu / 10000.0 : 0.0, kwPickLeft ? "true" : "false", kwSharp ? "true" : "false", kwFinishDu / 10000.0, s.maxRpm, s.ratioSet ? "true" : "false");
  o += b;
  if (s.alarm) kwJsonStr(&o, "alarm", String(s.alarm));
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
  snprintf(b, sizeof(b), "\"c\":%.2f,\"hold\":%d,\"paused\":%s,\"idle\":%s,", kwCAngle(), s.hold, kwPaused || s.hold == 2 ? "true" : "false",
           kwIdle() ? "true" : "false");
  o += b;
  snprintf(b, sizeof(b), "\"io\":{\"ok\":%s,\"err\":%lu},", kwIoOk ? "true" : "false", (unsigned long) kwIoErrors);
  o += b;
  snprintf(b, sizeof(b), "\"sp\":{\"auto\":%s,\"wait\":%d,\"cmd\":%d,\"ov\":%d,\"prog\":%s,\"run\":%s,\"perm\":%s,\"frozen\":%s,\"rel\":%s,\"ctl\":%s,\"css\":%.0f,\"cap\":%.0f,\"max\":%d},",
           kwSpinAuto() ? "true" : "false", s.spinWait, (int) kwSpinOut.rpm, (int) round(kwSpinOut.override * 100), kwSpinOut.fromProgram ? "true" : "false", mode == MODE_GCODE && (isOn || kwPaused) ? "true" : "false", !kwIoOk || kwIoGet().spin.safe ? "true" : "false",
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
  // setup
  unsigned hasSetup = 0;
  float sCone = 0, sThick = 0;
  bool here = false;          // stopset: wymiar z pozycji noza, nie wpisany
  double sMode = 0, sPitch = 0, sStarts = 1, sPasses = 0, sPick = -1, sStop[4] = {0, 0, 0, 0};
  bool sAux = true;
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
      else if (key == "here") j->here = v;
      else if (key == "aux") { j->sAux = v; j->hasSetup |= 16; }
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
      else if (key == "mode") { j->sMode = v; j->hasSetup |= 1; }
      else if (key == "pitch") { j->sPitch = v; j->hasSetup |= 2; }
      else if (key == "starts") { j->sStarts = v; j->hasSetup |= 4; }
      else if (key == "passes") { j->sPasses = v; j->hasSetup |= 8; }
      else if (key == "zr") { j->sStop[0] = v; j->hasSetup |= 32; }
      else if (key == "zl") { j->sStop[1] = v; j->hasSetup |= 64; }
      else if (key == "xo") { j->sStop[2] = v; j->hasSetup |= 128; }
      else if (key == "xi") { j->sStop[3] = v; j->hasSetup |= 256; }
      else if (key == "cone") { j->sCone = v; j->hasSetup |= 1024; }
      else if (key == "thick") { j->sThick = v; j->hasSetup |= 2048; }
      else if (key == "pick") { j->sPick = v; j->hasSetup |= 512; }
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
    kwReply(num, j.id, "ELS is busy: upload only while the machine is stopped");
    return;
  }
  if (j.part == "" || j.part == "begin") {
    if (!kwValidName(j.name)) { kwReply(num, j.id, "name: 2-40 chars a-z 0-9 - _"); return; }
    kwUpAbort();
    size_t total = j.part == "" ? j.gcode.length() : (size_t) j.raw;
    size_t freeBytes = LittleFS.totalBytes() - LittleFS.usedBytes();
    if (total < 2) { kwReply(num, j.id, "program too short"); return; }
    if (total + 8192 > freeBytes) { kwReply(num, j.id, "not enough space on the ELS"); return; }
    kwUpFile = LittleFS.open(KW_UP_TMP, "w");
    if (!kwUpFile) { kwReply(num, j.id, "cannot open file"); return; }
    kwUpName = j.name; kwUpSize = total; kwUpGot = 0; kwUpClient = num;
    if (j.part == "begin") { kwReply(num, j.id, NULL); return; }
    j.part = "end";
  }
  if (j.gcode.length() > 0) {
    if (kwUpClient != num || !kwUpFile) { kwReply(num, j.id, "no upload in progress"); return; }
    if (kwUpGot + j.gcode.length() > kwUpSize) { kwUpAbort(); kwReply(num, j.id, "too much data"); return; }
    size_t w = kwUpFile.print(j.gcode);
    kwUpGot += w;
    if (w != j.gcode.length()) { kwUpAbort(); kwReply(num, j.id, "write error"); return; }
  }
  if (j.part == "end") {
    if (kwUpClient != num || !kwUpFile) { kwReply(num, j.id, "no upload in progress"); return; }
    kwUpFile.close();
    if (kwUpGot != kwUpSize) { kwUpAbort(); kwReply(num, j.id, "incomplete program"); return; }
    String dst = "/" + kwUpName + ".gcode";
    LittleFS.remove(dst);
    bool okRen = LittleFS.rename(KW_UP_TMP, dst);
    kwUpName = ""; kwUpClient = 255;
    gcodeProgramCount = getGcodeProgramCount();
    kwReply(num, j.id, okRen ? NULL : "write error");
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
  if (!kwParseJson(p, e, &j)) { kwReply(num, 0, "bad JSON"); return true; }
  kwLastPing = millis();
  if (j.t == "hello") {
    if (num < 32) kwV2Mask |= (1u << num);
    kwStatusHash = 0;
    kwSend(num, String("{\"t\":\"hello\",\"v\":2,\"fw\":\"") + KW_FW_VERSION + "\"}");
  } else if (j.t == "ping") {
    // tylko odswiezenie kwLastPing
  } else if (j.t == "act") {
    int code = (int) j.code;
    if (code < 1 || code > 255) kwReply(num, j.id, "action code 1..255");
    else if (code == B_ON) kwReply(num, j.id, "start only on the machine");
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
    if (isOn) kwReply(num, j.id, "mode is on");
    else if (raw <= 0 || raw > 9999999) kwReply(num, j.id, "number out of range");
    else { kwPendingNumRaw = raw; kwPushAction(KW_SET_NUM, true); kwReply(num, j.id, NULL); }
  } else if (j.t == "prog") {
    kwHandleProg(num, j);
  } else if (j.t == "progs") {
    kwSendProgs(num, j.id);
  } else if (j.t == "progdel") {
    if (!kwIdle()) kwReply(num, j.id, "ELS is busy");
    else if (!kwValidName(j.name)) kwReply(num, j.id, "bad name");
    else {
      bool okDel = LittleFS.remove("/" + j.name + ".gcode");
      gcodeProgramCount = getGcodeProgramCount();
      kwReply(num, j.id, okDel ? NULL : "no such program");
    }
  } else if (j.t == "czero") {
    kwCZero = spindleModulo(spindlePos);
    kwReply(num, j.id, NULL);
  } else if (j.t == "select") {
    if (isOn) kwReply(num, j.id, "mode is on");
    else if (!kwValidName(j.name)) kwReply(num, j.id, "bad name");
    else { kwSelectName = j.name; kwPushAction(KW_SELECT_PROG, true); kwReply(num, j.id, NULL); }
  } else if (j.t == "guide") {
    if (j.axisNull || j.axis == "") {
      kwGuideOn[0] = kwGuideOn[1] = false;
      kwReply(num, j.id, NULL);
    } else if (isOn) {
      kwReply(num, j.id, "mode is on");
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
      kwReply(num, j.id, "guide: axis x (dia|pos) or z (pos)");
    }
  } else if (j.t == "setup") {
    // caly cykl naraz: mode, pitch (mm, ujemny = lewy), starts, passes, aux, zr / zl (Z), xo / xi (promien ze znakiem), pick
    if (isOn || inNumpad || kwSetupPending) kwReply(num, j.id, isOn ? "mode is on" : "busy, try again");
    else if (j.hasSetup & 1 && (j.sMode < 0 || j.sMode > 12)) kwReply(num, j.id, "mode 0..12");
    else if ((j.hasSetup & 96) == 96 && j.sStop[1] <= j.sStop[0]) kwReply(num, j.id, "end Z must be larger than start Z");
    else if ((j.hasSetup & 384) == 384 && fabs(j.sStop[2]) <= fabs(j.sStop[3])) kwReply(num, j.id, "the outer diameter must be larger than the inner one");
    else if (((j.hasSetup & 128) && fabs(j.sStop[2]) > 125) || ((j.hasSetup & 256) && fabs(j.sStop[3]) > 125)) kwReply(num, j.id, "the lathe swings 250 mm at most");
    else if (j.hasSetup & 1024 && (j.sCone <= 0 || j.sCone > 12)) kwReply(num, j.id, "taper out of range");
    else if (j.hasSetup & 2 && (j.sPitch == 0 || fabs(j.sPitch) * 10000 > DUPR_MAX)) kwReply(num, j.id, "pitch out of range");
    else if (j.hasSetup & 4 && (j.sStarts < 1 || j.sStarts > STARTS_MAX)) kwReply(num, j.id, "starts out of range");
    else if (j.hasSetup & 8 && (j.sPasses < 1 || j.sPasses > PASSES_MAX)) kwReply(num, j.id, "passes out of range");
    else {
      KwCycle u;
      memset(&u, 0, sizeof(u));
      u.mode = j.hasSetup & 1; u.modeV = (int) j.sMode;
      u.pitch = j.hasSetup & 2; u.pitchDu = (long) round(j.sPitch * 10000);
      u.starts = j.hasSetup & 4; u.startsV = (int) j.sStarts;
      u.passes = j.hasSetup & 8; u.passesV = (int) j.sPasses;
      u.aux = j.hasSetup & 16; u.auxV = j.sAux;
      u.cone = j.hasSetup & 1024; u.coneV = j.sCone; u.thickDu = j.hasSetup & 2048 ? lround(j.sThick * 10000) : -1;
      for (int i = 0; i < 4; i++) { u.stop[i] = j.hasSetup & (32 << i); u.stopDu[i] = (long) round(j.sStop[i] * 10000); }
      u.pick = j.hasSetup & 512 ? (int) j.sPick : -1;
      kwCycle = u;
      kwSetupPending = true;
      kwPushAction(KW_SETUP, true);
      kwReply(num, j.id, NULL);
    }
  } else if (j.t == "pos") {
    int i = j.axis == "x" ? 0 : j.axis == "z" ? 1 : -1;
    if (i < 0 || !j.hasPos) kwReply(num, j.id, "pos: axis x|z and pos");
    else if (isOn || inNumpad) kwReply(num, j.id, isOn ? "mode is on" : "busy, try again");
    else { kwPosDu[i] = (long) round(j.pos * 10000); kwPosPending[i] = true; kwPushAction(KW_POSSET, true); kwReply(num, j.id, NULL); }
  } else if (j.t == "stopset") {
    // stop at an absolute position: side "a" = left (Z) / X+, "b" = right (Z) / X-; no pos = clear
    Axis* a = j.axis == "x" ? &x : (j.axis == "z" ? &z : NULL);
    if (!a || (j.name != "a" && j.name != "b")) kwReply(num, j.id, "stopset: axis x|z, side a|b");
    else if (isOn) kwReply(num, j.id, "mode is on");
    else {
      bool sideA = j.name == "a";
      if (!j.hasPos) {
        if (sideA && a == &z) kwThickDu = -1;
        if (sideA) setLeftStop(a, LONG_MAX); else setRightStop(a, LONG_MIN);
      } else {
        long du = (long) (j.pos * 10000 + (j.pos >= 0 ? 0.5 : -0.5));
        int si = (a == &x ? 2 : 0) + (sideA ? 1 : 0);
        setupIndex = 0;                      // nowy wymiar: podjazd trzeba pokazac od nowa
        if (!kwTryStop(si, du, !j.here)) { kwReply(num, j.id, kwNote); return true; }
      }
      kwReply(num, j.id, NULL);
    }
  } else if (j.t == "kbd") {
    if (j.capture && isOn) kwReply(num, j.id, "mode is on");
    else { kwKbdToPi = j.capture; kwKbdLast = millis(); kwReply(num, j.id, NULL); }
  } else if (j.t == "ui") {
    kwPushAction(j.screen == "classic" ? KW_UI_CLASSIC : KW_UI_KW, true);
    kwReply(num, j.id, NULL);
  } else {
    kwReply(num, j.id, "unknown command");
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
