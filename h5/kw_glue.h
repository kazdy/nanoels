// KW fork: polaczenie interfejsu KW (kw_ui.cpp) i protokolu v2 dla Raspberry Pi z firmware H5.
// Dolaczany w h5.ino przed setup(), wiec widzi wszystkie zmienne i funkcje firmware.
// Opis: kw/docs/interfejs.md.

#define KW_FW_VERSION "kw-20261222"
#define KW_PREF_UI "kwUi"
#define KW_PREF_XDIA "kwXDia"
#define KW_PREF_SHARP "kwSharp"
#define KW_PREF_FINISH "kwFinishDu"
#define KW_PREF_LIGHT "kwLight"
#define KW_PREF_STEPS "kwSteps"
#define KW_PREF_BLADE "kwBlade"
#define KW_PREF_PECK "kwPeck"
#define KW_PREF_EDGE "kwEdge"
#define KW_PREF_DEEP_S "kwDepSteel"
#define KW_PREF_DEEP_A "kwDepAlu"

static void kwSay(const char* t);
static bool kwCond(int cond, int kind, const char* own = NULL);   // the matrix, table B: true = START stops here
static bool kwBusy(int fn);
static bool kwLockedBy(int fn);                                   // the matrix, table A: true = not now, the reason is said
static int kwStageNow();
// Quiet: the Nextion task asks "what would START say now?" (kwStartNo) and the sentence must not be said. Only the asking task is quiet:
// a message of any other task (keypad, motion, WiFi) during the question is said as always.
static TaskHandle_t kwQuietBy = NULL;
static char kwQuietText[96] = "", kwQuietLvl = 0;
static int kwQuietCond = -1;
static bool kwQuiet() { return kwQuietBy && kwQuietBy == xTaskGetCurrentTaskHandle(); }

static int kwKindNow();
static const char* kwEstopText();
static void kwPeckSet(long du);
static volatile bool kwNoteSpin = false;       // komunikat o wrzecionie: tekst idzie za jego stanem
static void kwSpinMark(bool on) { if (!kwQuiet()) kwNoteSpin = on; }      // a question leaves no mark behind
static bool kwRatioSet = false;                // TAPER: stozek wybrany w tej robocie
static bool kwSteps = true;                    // TAPER: z preta (najpierw schodki), false = juz zgrubnie zrobiony
static bool kwCutoff = false, kwEdgeTail = false;                   // MODE_CUT jako CUTOFF; czola dotknela krawedz od konika
static long kwCutLenDu = -1, kwBladeDu = 20000, kwPeckDu = 0;       // CUTOFF: dlugosc czesci, ostrze 2 mm, wiercenie co ile
static long kwPassLimDu[2] = {40000, 60000};   // bezpiecznik glebokosci: najwiecej Ø na jedno przejscie, stal i aluminium (Face: polowa, mm)
static bool kwAlu = false;                     // robota z Pi mowi: aluminium; bez tego wartosc dla stali
struct KwScan { bool spindle; int rpm; bool any[2]; long hi, lo, out; int hiLine, loLine, outLine; bool pauseFirst; char firstId[16]; };   // wybrany program: wrzeciono i zasieg do pierwszego M0; pauseFirst = zaczyna sie od M0 bez ruchu, wrzeciona, narzedzia live, C i G84.1; firstId = narzedzie z (@pause tool id=..) tej pauzy
static KwScan kwScan = {};
// TAP / DIE (tryb 13 i G84.1): liczy i prowadzi KwTap w watku plytki KW-IO, tu sa nastawy i rozmowa z operatorem
static KwTapSet kwTapSet = {2, 0.5f, 60, 0, false, false};       // turns liczy sie przy STARCIE z dlugosci i skoku
static long kwTapLenDu = -1;                                     // dlugosc gwintu, -1 = do BACK OUT
static bool kwTapAsk = false;                                    // START zacznie wyjazd (BACK OUT na stojacej maszynie)
static bool kwTapOutKeyNow = false;                              // sprawdza BACK OUT, a nie START
static volatile bool kwG84On = false;
static KwTapSet kwG84Set = {};                                   // slowa tej linii: status pokazuje je zamiast nastaw trybu TAP
static bool kwLimitRefused();
#define KW_MAX_RPM 2000                // do potwierdzenia: maks. obroty serwa wrzeciona przez pasek i uchwytu K11-125
enum { KW_STOPSET = 298, KW_SET_NUM = 305, KW_SELECT_PROG = 306, KW_UI_KW = 307, KW_SETUP = 308 };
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
static char kwStatusBuf[2600];        // z pelnym tekstem pauzy; wiekszy status nie wyszedlby wcale (test: fw_test.cpp)
static volatile uint32_t kwStatusSeq = 0;
static uint32_t kwSentSeq = 0;
static unsigned long kwStatusAt = 0;
static uint32_t kwStatusHash = 0;
static KwOut kwOutQ[12];
static volatile int kwOutHead = 0, kwOutTail = 0;
static volatile unsigned long kwLastPing = 0;
static volatile int kwPiHeld = 0;
static volatile bool kwKbdToPi = false;
static volatile unsigned long kwKbdLast = 0;        // Pi odnawia przechwyt co kilka sekund, po 30 s ciszy klawiatura wraca do ELS
static volatile long kwPendingNumRaw = 0;
static String kwSelectName = "";
static int kwPickIdx = -1;             // ostatnio wybrany gwint (kwPicks)
static bool kwPickLeft = false;       // ten gwint jest lewy (zostaje po przygotowaniu walka)
static bool kwSharp = true;            // plytka 60 stopni z ostrym czubkiem (AG60); false = pelny zarys
static long kwFinishDu = 1000;         // ostatnie przejscie toczenia, planowania i stozka: 0,1 mm
// Koniec pracy: kto ja skonczyl. Od tego zaleza ekrany "Done" i prowadzenie na Pi.
enum { KW_END_NONE = 0, KW_END_DONE, KW_END_STOPPED, KW_END_ESTOP, KW_END_ERROR, KW_END_PASS /* PASS BY PASS: one pass done, more to come */, KW_END_AWAY /* TOOL AWAY: the tool waits at the park place */ };
static volatile int kwEndNext = KW_END_NONE, kwEnd = KW_END_NONE;
static char kwErrText[96] = "";
static int kwDone = 0;                 // KwUiState.done
static long kwTakeDu = 0;
static long kwStillDu = 0;             // TAPER / TURN z Pi: ile Ø jeszcze zostalo do zdjecia (stozek juz jest); wazne tylko przy tych samych wymiarach i stozku (kwStillNow)
static long kwStillSig = 0;
static int kwOncePasses = 0;           // jedno przejscie wykanczajace: tyle przejsc wroci po nim
// PASS BY PASS (TURN, BORE, FACE, THREAD): START = jedno przejscie, potem czeka na pytanie "ile teraz?". Glebokosc to promien (FACE: Z), 0,1 um.
static bool kwPbp = false;             // wybrane przez operatora
// TOOL AWAY (kw_away.h): noz jedzie na miejsce odjazdu (TripOn); czeka tam albo stanal po drodze (AwayOn) i wraca do przejscia kwAwayOp
static volatile bool kwTripOn = false, kwAwayOn = false, kwTripWant = false, kwTripNext = false, kwTripBack = false;
static volatile int kwTripAsk = 0;     // pytanie, na ktore odpowiada START: 1 TOOL AWAY, 2 BACK TO CUT (program)
static bool kwTripRedo = false, kwAwayStill = false, kwAwayZNew = false, kwGrooveZ = false;
static int kwAwayOp = 1, kwResOp = 1;
static long kwAwayCutDu = -1, kwAwaySurfDu = -1, kwResSurfDu = -1, kwGrooveZDu = 0, kwAwayPhase = 0, kwThreadShift = 0, kwEndZGlobal = 0;   // glebokosc ostatniego skrawania i calej powierzchni
static const char* kwWayGone = NULL;   // droga powrotna przepadla: dlaczego
#define KW_WAY_ESTOP "E-STOP: the way back is gone. Check X and Z"
#define KW_WAY_MOTOR "A motor was off: the way back is gone. Check X and Z"
#define KW_WAY_LOST "The way back is gone. Check X and Z"
static void kwAwayForget(const char* why);
// kw_away.h
static int kwWayStep = 0;                                  // ktory odcinek odjazdu
static volatile int kwGcWant = 0;                          // watek G-code ma jechac: 1 = odjazd z pauzy M0, 2 = powrot
static long kwGcPauseX = 0, kwGcPauseZ = 0;                // gdzie zatrzymalo M0
static void kwTripOver(), kwAwayTyped(), kwGcGo(int what), kwGcResumed();
static int kwBackOp();
static long kwThreadPhase();
static bool kwBackRefused(), kwGcBackRefused(), kwAwayMeasured(long d), kwAwayPrompt(String* r, int* kind);
static void kwParkLoad(Preferences& pref), kwAwayJson(String* o);
static bool kwParkPut(long xd, long zd);
static void kwParkKey(bool here);
static int kwParkStage = 0;                 // TYPE for TOOL AWAY: 1 = the Ø is typed, the Z comes next
static long kwPbpTake = 0;             // ile zebrac w nastepnym przejsciu: Ø (FACE: mm Z); THREAD: 0 = podpowiedz ELS
static long kwPbpDoneDu = 0, kwPbpDepthDu = 0, kwPbpEachDu = 0;   // zebrane do tej pory, glebokosc cyklu, tyle zbierze to przejscie
static int kwPbpN = 0, kwPbpSaved = 0; // ile przejsc zrobiono; przejscia sprzed jedynki na czas przejscia
static bool kwPbpRun = false, kwPbpRest = false;   // to przejscie jest pass by pass; PASS BY PASS wylaczone w polowie: reszta zwyklymi przejsciami
static char kwProgWanted[44] = "";     // wybrany program po nazwie (do 40 znakow): numer zmienia sie po wgraniu innego
static volatile uint32_t kwProgGen = 1; // rosnie po kazdej zmianie plikow: nazwy z pamieci podrecznej sa wtedy niewazne
void kwProgsChanged() { kwProgGen = kwProgGen + 1; }
static volatile bool kwJogStopped = false, kwThreadOut = false, kwThreadRedo = false, kwResume = false;
static long kwEndXGlobal = 0;          // gdzie stal X, gdy cykl sie skonczyl
static KwUiState kwLastState;          // stan z ostatniego rysowania: ktore pole pokazuje ekran (klawisz #)
static KwUiState kwNow();              // te same pola policzone teraz, do sprawdzania wymiarow
// ------------------------------------------------------------------ granice maszyny: 0 szczeki (Z), 1 konik (Z), 2 X na zewnatrz
// Trzymane w krokach maszyny (pos + kwFrame), wiec nie ruszaja ich zera, i w Preferences, wiec zostaja po wylaczeniu. Po wlaczeniu nie
// wiadomo, czy nikt nie przesunal osi reka: kwLimitsOk = false, az operator potwierdzi ("Is the chuck limit still right?").
// Pilnuje ich stepTo(), przez ktore idzie kazdy ruch: joystick, cykl, podjazd, odjazd, G-code. Odjazd od granicy jest zawsze wolny.
// Miejsce na bazowanie na czujnikach: po najechaniu ustawic a->posGlobal i kwLimitsOk = true.
static const char* kwLimKeys[3] = {"kwLimC", "kwLimT", "kwLimX"};
static long kwLimAt[3] = {LONG_MIN, LONG_MIN, LONG_MIN};
static volatile bool kwLimitsOk = true;
static volatile bool kwZeroOk[2] = {false, false};       // zero X / Z ustawione od wlaczenia (albo od wylaczenia silnika)
static bool kwLatchOn = false;
static long kwLatchAt = 0, kwLatchOrg = 0;
static volatile bool kwZeroSkip = false;                 // SKIP: "I know, the bar is not touched" (until the X zero is set)
static bool kwChuckSaid = false;                         // "No chuck limit set" is said once
static bool kwChuckJust = false;                         // ... i wlasnie teraz: pierwszy START tylko to mowi i pyta "Run X?"
// Narzedzie pierwszej pauzy jest zalozone i dotkniete (aplikacja mowi, ELS sprawdza program i id). Gasnie przy kazdym starcie, innym
// wyborze, wgraniu, skasowaniu, nowym zerze X albo Z, resecie, E-STOP, alarmie, zmianie trybu i utracie Pi.
static volatile bool kwToolIn = false;
static long kwToolInOrg[2] = {0, 0};
static uint32_t kwToolInGen = 0;                         // kwProgGen z chwili, gdy ELS to przyjal: wgranie albo skasowanie czegokolwiek je zmienia
static bool kwToolPass = false;                          // ten przebieg przechodzi nad pierwsza pauza
static volatile bool kwPassWant = false;                      // petla ruchu ma przejsc pierwsza pauze, gdy zatrzyma maszyne
static int kwPauseNo = 0;                                // ktora to pauza od startu programu
static volatile int kwLimHit = 0;                        // joystick stanal na granicy: 1 + numer
static long kwFrame(Axis* a) { return a->posGlobal - a->motorPos; }      // pos + kwFrame = miejsce, ktorego nie ruszaja zera ani markOrigin
static bool kwLimHas(int i) { return kwLimAt[i] != LONG_MIN; }
static Axis* kwLimAxis(int i) { return i == 2 ? &x : &z; }
static long kwLimDu(int i) { Axis* a = kwLimAxis(i); return stepsToDu(a, kwLimAt[i] - kwFrame(a) + a->originPos); }   // w ukladzie wyswietlanym
static bool kwNutFree();
long kwLimitStep(Axis* a, long to) {
  if (!kwActive || a == &y) return to;
  if (a == &z && kwNutFree()) return to;                  // half nut: linial juz pokazal, ze zyje (albo go nie ma): granice trzyma kwManTick razem z ogranicznikiem silnika
  int hi = a == &z ? 0 : -1, lo = a == &z ? 1 : 2;
  if (hi >= 0 && kwLimHas(hi)) { long l = kwLimAt[hi] - kwFrame(a); if (to > l && to > a->pos) to = max(l, a->pos); }
  if (kwLimHas(lo)) { long l = kwLimAt[lo] - kwFrame(a); if (to < l && to < a->pos) to = min(l, a->pos); }
  return to;
}
// Joystick zwalnia przed granica tak, zeby silnik zdazyl stanac
long kwJogSpeed(Axis* a, int sign, long v) {
  int i = a == &z ? (sign > 0 ? 0 : 1) : a == &x && sign < 0 ? 2 : -1;
  if (!kwActive || i < 0 || !kwLimHas(i)) return v;
  double dist = labs(kwLimAt[i] - kwFrame(a) - a->pos);
  return min(v, max(1L, lround(sqrt((double) a->speedStart * a->speedStart / 4 + 2.0 * a->acceleration * dist * 0.5))));
}
static void kwLimSave(int i) { Preferences pref; pref.begin(PREF_NAMESPACE); pref.putLong(kwLimKeys[i], kwLimAt[i]); pref.end(); }
static const char* kwLimName(int i) { return i == 0 ? "chuck limit" : i == 1 ? "tailstock limit" : "X limit"; }
// du = polozenie wyswietlane
static bool kwLimSet(int i, long du) {
  Axis* a = kwLimAxis(i);
  long at = duToSteps(a, du) - a->originPos + kwFrame(a);
  if (i < 2 && kwLimHas(i ^ 1) && (i == 0 ? at <= kwLimAt[1] : at >= kwLimAt[0])) { kwSay(i == 0 ? "The chuck limit must be left of the tailstock limit" : "The tailstock limit must be right of the chuck limit"); return false; }
  kwLimAt[i] = at;
  if (i == 0) kwChuckSaid = false;
  bool other = false;
  for (int k = 0; k < 3; k++) if (k != i && kwLimHas(k)) other = true;
  if (!other) kwLimitsOk = true;                         // jedyna granica jest wlasnie ustawiona
  setupIndex = 0;
  kwLimSave(i);
  return true;
}
static void kwLimClear(int i) {
  kwLimAt[i] = LONG_MIN;
  if (i == 0) kwChuckSaid = false;
  if (!kwLimHas(0) && !kwLimHas(1) && !kwLimHas(2)) kwLimitsOk = true;
  setupIndex = 0;
  kwLimSave(i);
}
#include "kw_scale.h"
static void kwManNew();                                  // MANUAL: zapomnij nitke
// SET HERE on the bar: the ELS remembers the place of X (kwLatchAt: pos + kwFrame, which no zero moves). The tool may be driven away
// to make room for the caliper; MEASURED Ø then computes the zero from the REMEMBERED place. The place is dropped, with a message, when
// the X zero is set again, a cycle starts, the machine stops (E-STOP, alarm), a program pauses for a tool change, or X may have been
// moved by hand (the motor was off and there is no scale). The Pi sees it in the status ("latch"): the two screens never disagree.
static void kwLatchDrop(const char* why) {
  if (!kwLatchOn) return;
  kwLatchOn = false;
  char t[96];
  snprintf(t, sizeof(t), "The remembered X is dropped: %s", why);
  kwSay(t);
}
static void kwPosUnsure(int i) {                         // os mogla sie przesunac. Z linialem ELS wie, dokad
  if (kwScale[i].on) return;
  if (i == 0) kwLatchDrop("X may have moved");
  kwZeroOk[i] = false;
  if (i ? kwLimHas(0) || kwLimHas(1) : kwLimHas(2)) kwLimitsOk = false;
}
static void kwPowerLost() { if (kwAwayOn) { kwEnd = KW_END_ESTOP; kwAwayForget(KW_WAY_ESTOP); } kwPosUnsure(0); kwPosUnsure(1); kwManNew(); }      // E-STOP, alarm: osie byly bez napedu
void kwPositionLost() {                                  // stary ekran: reset() zeruje kroki maszyny
  kwZeroOk[0] = kwZeroOk[1] = false;
  kwManNew();
  if (kwLimHas(0) || kwLimHas(1) || kwLimHas(2)) kwLimitsOk = false;
  kwScale[0].fresh = kwScale[1].fresh = true;
}
static String kwLenText(long du) { return printDeciMicrons((du + 500) / 1000 * 1000, 1) + (measure == MEASURE_METRIC ? " mm" : " in"); }
// "end Z is 3.2 mm behind the chuck limit"; pusty = miesci sie
static String kwLimPast(const char* what, Axis* a, long du) {
  long tol = 60;
  if (a == &z && kwLimHas(0) && du > kwLimDu(0) + tol) return String(what) + " is " + kwLenText(du - kwLimDu(0) + 499) + " behind the chuck limit";
  if (a == &z && kwLimHas(1) && du < kwLimDu(1) - tol) return String(what) + " is " + kwLenText(kwLimDu(1) - du + 499) + " past the tailstock limit";
  if (a == &x && kwLimHas(2) && du < kwLimDu(2) - tol) return String(what) + " is " + kwLenText(kwLimDu(2) - du + 499) + " past the X limit";
  return "";
}

// {"t":"setup"}: caly cykl jedna komenda (watek WiFi zapisuje, petla wykonuje)
struct KwCycle {
  bool cone = false; float coneV = 0; long thickDu = -1; bool mode, pitch, starts, passes, aux, stop[4]; int modeV, startsV, passesV; bool auxV; long pitchDu, stopDu[4]; int pick; long lenDu, bladeDu, peckDu; int8_t rough, cut, mat; long stillDu; bool tap; float tapFwd, tapBack, tapRpm, tapLen; };
static KwCycle kwCycle;
static volatile bool kwSetupPending = false;
// {"t":"stopset"} i {"t":"pos"}: wykonuje watek klawiatury, w kolejnosci z innymi akcjami
struct KwStopCmd { uint8_t num; long id; int8_t i; bool clear, here; long du; long du2; char name[44]; char tool[16]; };   // i: 0..3 ogranicznik, 4 X tutaj, 5 Z tutaj, 10..12 granica maszyny, 20 miejsce TOOL AWAY (du = Ø, du2 = Z), 21 narzedzie pierwszej pauzy jest zalozone (name, tool)
static QueueHandle_t kwStopQ = NULL;

// Zmiany z watkow (skok, ograniczniki, tryb...) wykonuje petla ruchu. Kazda akcja czeka, az petla je przyjmie: ograniczniki
// liczy sie wzgledem originPos, a zmiana skoku go przesuwa (markOrigin), wiec inaczej wymiar trafilby w inne miejsce.
static void kwHush();
static bool kwNextPending() {
  return nextModeFlag || nextDuprFlag || nextStartsFlag || nextConeRatioFlag || nextIsOnFlag || z.nextLeftStopFlag || z.nextRightStopFlag || x.nextLeftStopFlag || x.nextRightStopFlag;
}
static bool kwInLoop = false;                            // kod idzie z petli ruchu: ona sama przyjmuje komendy, wiec czekanie na nia zawiesiloby ja
static void kwFlush() { for (unsigned long t = millis(); !kwInLoop && kwNextPending() && millis() - t < 200;) taskYIELD(); }

// cel prowadzenia (indeks 0 = X, 1 = Z), pozycja w krokach jak Axis.pos
static volatile bool kwGuideOn[2] = {false, false};
static volatile long kwGuideSteps[2] = {0, 0};
static volatile int kwGuideStop[2] = {0, 0};
int getJoystickManualDirection(Axis* a);
static bool kwJoyHeld() { return buttonLeftPressed || buttonRightPressed || buttonUpPressed || buttonDownPressed || getJoystickManualDirection(&x) != 0 || getJoystickManualDirection(&z) != 0; }
// Cel znika albo sie zmienia, a joystick wciaz trzyma na nim noz: os stoi, dopoki joystick nie wroci na srodek (jak przy limitach).
// i = -1: bez celu; ten sam cel jeszcze raz niczego nie zmienia
static void kwGuideSet(int i, long steps) {
  if (i >= 0 && kwGuideOn[i] && kwGuideSteps[i] == steps) return;
  if ((kwGuideOn[0] && kwGuideStop[0] || kwGuideOn[1] && kwGuideStop[1]) && kwJoyHeld()) kwJogStopped = true;
  if (i != 0) kwGuideOn[0] = false;
  if (i != 1) kwGuideOn[1] = false;
  if (i < 0) return;
  kwGuideSteps[i] = steps;
  kwGuideStop[i] = 0;
  kwGuideOn[i] = true;
}
static void kwGuideDrop() { kwGuideSet(-1, 0); }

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

// ------------------------------------------------------------------ lacze z Nextionem
// Ekran KW rysuje sie przy 921600 bodow. Ustawiane tylko w RAM (baud=, nigdy bauds=), wiec po wlaczeniu wyswietlacz zaczyna od 115200:
// wgrywanie TFT i stary ekran dzialaja jak dotad. Po restarcie samego ESP wyswietlacz zostaje przy szybkiej predkosci, a po restarcie
// samego wyswietlacza przy wolnej, dlatego najpierw przy kazdej znanej predkosci prosimy go o 115200, a potem sprawdzamy sendme.
// 115200 tutaj = bez zmian predkosci.
#define KW_NEXTION_BAUD 921600
static const long kwBauds[] = {KW_NEXTION_BAUD, 256000, NEXTION_NORMAL_BAUD};
enum { KW_LINK_OK = 0, KW_LINK_RESET, KW_LINK_ASK, KW_LINK_SWITCH, KW_LINK_WAIT, KW_LINK_BACK };
static volatile int kwLink = KW_LINK_OK;
static int kwLinkTry = 0;
static volatile bool kwLinkOff = false;                  // zaraz TFT albo stary ekran: nic juz nie rysuj
static bool kwLinkBlind = false;                         // rysujemy przy 115200, choc wyswietlacz nigdy nie odpowiedzial
static unsigned long kwLinkAt = 0, kwLinkAsked = 0;
static volatile unsigned long kwLinkSeen = 0;            // ostatnia odpowiedz wyswietlacza
static void kwLinkBaud(long baud) { Serial1.flush(); beginNextionSerial(baud); }
// Wywolywane co tick; true = mozna rysowac
static bool kwLinkTick(unsigned long now) {
  if (kwNeedInit) kwLinkOff = false;
  if (kwLinkOff) return false;
  if (kwNeedInit && kwLink == KW_LINK_OK) { kwLink = KW_LINK_RESET; kwLinkTry = 0; }
  switch (kwLink) {
    case KW_LINK_RESET:                                  // gdziekolwiek jest: wroc na 115200
      if (kwLinkTry < 3) { kwLinkBaud(kwBauds[kwLinkTry++]); toScreen(""); toScreen("baud=115200"); return false; }
      kwLinkBaud(NEXTION_NORMAL_BAUD); toScreen("");
      kwLinkTry = 0; kwLinkAt = now; kwLink = KW_LINK_ASK;
      return false;
    case KW_LINK_ASK:
      if (now - kwLinkAt < 50) return false;
      if (kwBauds[kwLinkTry] != NEXTION_NORMAL_BAUD) toScreen(String("baud=") + String(kwBauds[kwLinkTry]));
      Serial1.flush();
      kwLinkAt = now; kwLink = KW_LINK_SWITCH;
      return false;
    case KW_LINK_SWITCH:
      if (now - kwLinkAt < 50) return false;
      kwLinkBaud(kwBauds[kwLinkTry]);
      toScreen(""); toScreen("sendme");
      kwLinkAt = now; kwLink = KW_LINK_WAIT;
      return false;
    case KW_LINK_WAIT:
      if ((long) (kwLinkSeen - kwLinkAt) >= 0 || kwBauds[kwLinkTry] == NEXTION_NORMAL_BAUD) {
        kwLinkBlind = (long) (kwLinkSeen - kwLinkAt) < 0;
        kwLinkSeen = kwLinkAsked = now; kwNeedInit = false; kwLink = KW_LINK_OK;   // przy 115200 rysujemy takze bez odpowiedzi
        break;
      }
      if (now - kwLinkAt < 300) return false;
      toScreen("baud=115200");                           // zle slychac: z powrotem i wolniej
      Serial1.flush();
      kwLinkAt = now; kwLink = KW_LINK_BACK;
      return false;
    case KW_LINK_BACK:
      if (now - kwLinkAt < 50) return false;
      kwLinkBaud(NEXTION_NORMAL_BAUD); toScreen("");
      kwLinkTry++; kwLinkAt = now; kwLink = KW_LINK_ASK;
      return false;
    default:
      if (kwLinkBlind && (long) (kwLinkSeen - kwLinkAsked) > 0) { kwLinkBlind = false; kwNeedInit = true; return false; }   // odezwal sie: sprobuj jeszcze raz szybko
      if (now - kwLinkAsked >= 1000) {
        kwLinkAsked = now;
        toScreen("sendme");
        // 2 s bez odpowiedzi: wyswietlacz wystartowal od nowa albo nie slychac go. Przy 115200 probujemy rzadziej, zeby nie migal.
        if (now - kwLinkSeen > (nextionSerialBaud == NEXTION_NORMAL_BAUD && KW_NEXTION_BAUD != NEXTION_NORMAL_BAUD ? 10000UL : 2500UL)) { kwNeedInit = true; return false; }
      }
      return true;
  }
  toScreen("page 0");
  toScreen("vis 255,0");
  toScreen("sendxy=1");
  toScreen("thsp=0");
  kwUi.forceRedraw();
  return true;
}
// Przed wgrywaniem TFT i przed starym ekranem: wyswietlacz i port wracaja na 115200
void kwNextionSlow() {
  kwLinkOff = true;
  DELAY(50);                                             // ekran konczy ostatnie rysowanie
  if (nextionSerialBaud == NEXTION_NORMAL_BAUD) { kwLink = KW_LINK_OK; return; }
  toScreen("");
  toScreen("baud=115200");
  Serial1.flush();
  DELAY(50);
  beginNextionSerial(NEXTION_NORMAL_BAUD);
  kwLink = KW_LINK_OK;
}

static volatile bool kwSpinStopped = false;   // M5 w programie: wrzeciono stoi (os C moze je trzymac), M3 wlacza je z powrotem
#include "kw_io_hw.h"   // KwSpinRun, stan panelu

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
static bool kwMoveRapid = false;
static bool kwGcInch = false;        // G20: jednostki programu, nie ekranu
bool kwInchCode() { return kwActive ? kwGcInch : measure != MEASURE_METRIC; }
void kwGcodeUnits(bool inch) { if (kwActive) kwGcInch = inch; else setMeasure(inch ? MEASURE_INCH : MEASURE_METRIC); }
static bool kwPerRev = false;
static float kwFeedRev = 0;          // w jednostkach programu na obrot
static int kwModal = 0;              // ostatni jawny G0/G1 (linie bez G w G95 nie moga stac sie szybkim ruchem)

static volatile bool kwCycleHeld = false;   // cykl stoi (nie tylko: ma sie zatrzymac po tym przejsciu)
static float kwFeedMinDu = 0;        // G94: F w du/s bez override, 0 = nie podane
static float kwOverride = 1;         // 0,5..1,5, liczy kwSpindleTick()
static volatile bool kwHold = false; // PAUZA albo wrzeciono zatrzymane przyciskiem w trakcie programu: osie czekaja na START
static float kwProgRpm = 0, kwCssVc = 0, kwCapRpm = 0;
static int kwSpinDir = 0;            // 3 = M3, 4 = M4, 5 = M5, 0 = program jeszcze nic nie podal
static volatile bool kwPaused = false;

// Program potrzebuje wrzeciona: kazal je wlaczyc (M3 / M4) albo skrawa z posuwem na obrot czy z S. Po M5 (live tool, os C, odjazd) nie.
bool kwSpindleRequired() { return kwSpinDir != 5 && (kwSpinDir != 0 || kwPerRev || kwProgRpm > 0 || kwCssVc > 0); }
static unsigned long kwSpinCmdAt = 0;      // ostatnia zmiana obrotow z programu
static bool kwSpinSlow();
// PAUZA w trakcie G32: noz stoi na dnie zwoju, wiec najpierw konczy sie zwoj i ruch po nim (odjazd). 1 = G32, 2 = odjazd.
static volatile int kwG32Tail = 0;
static bool kwSpinOff();
static const char* kwProgBlock();
static bool kwCarLock();
static bool kwTapOn();
static bool kwManRunning();
static bool kwManThreadRun();
static void kwManThreadOn();
static void kwModeSync();
static void kwManTick();
static bool kwNutWatch();
static void kwManChoose(char sel);
static void kwManSyncMode();
static void kwManLoad(Preferences& pref);
#define KW_CL_START "Carriage Lock is on: release it"
#define KW_CL_HOLD "Release Carriage Lock, then START"
void kwSpindleM(int op);
static bool kwHoldLater() { return kwG32Tail && !kwSpinOff(); }
bool kwMotionHold() { return (kwHold && !kwHoldLater()) || (SPINDLE_PAUSES_GCODE && kwSpindleRequired() && (kwSpinDir != 0 || !kwMoveRapid) && getApproxRpm() < GCODE_MIN_RPM) || kwSpinSlow(); }

void kwSetFeedMode(bool perRev) { kwPerRev = perRev; if (!perRev) kwFeedRev = 0; else kwFeedMinDu = 0; }

bool kwFeedPerRevSet(float feed) {
  if (!kwPerRev) { kwFeedMinDu = feed * gcodeUnitScaleDu() / 60.0; return false; }
  kwFeedRev = feed;
  return true;
}

static void kwFeedNow() {
  if (kwPerRev) {
    int rpm = getApproxRpm();
    if (rpm < GCODE_MIN_RPM) rpm = GCODE_MIN_RPM;  // i tak czeka na wrzeciono (kwMotionHold)
    gcodeFeedDuPerSec = round(kwFeedRev * gcodeUnitScaleDu() * rpm / 60.0);
  } else if (kwFeedMinDu > 0) gcodeFeedDuPerSec = max(1L, lround(kwFeedMinDu * kwOverride));
}

// Program skrawa, a nie napisal M3: pierwsze skrawanie wlacza wrzeciono w przod
static void kwSpinImplied() { if (kwActive && kwSpinDir == 0 && kwSpindleRequired()) kwSpindleM(3); }
void kwBeforeMove(const String& command, int op) {
  bool hasG = command.length() > 0 && command.charAt(0) == 'G';
  if (kwG32Tail) kwG32Tail = kwG32Tail == 1 ? 2 : 0;
  if (hasG) kwModal = op;
  kwMoveRapid = (hasG ? op : kwModal) == 0;
  if (!kwMoveRapid) kwSpinImplied();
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
#define KW_PAUSE_MAX 128                   // bajty z NUL: tekst pauzy idzie w calosci na oba ekrany
static char kwComment[KW_PAUSE_MAX] = "";
static int kwCommentLen = 0;
static bool kwCommentOld = true;           // po komentarzu wykonala sie inna komenda: to nie jest tekst tej pauzy
static char kwPauseMsg[KW_PAUSE_MAX] = "";
static long kwCZero = 0;                   // kat wrzeciona uznany za C = 0 (kroki enkodera)

void kwCommentChar(char c) {
  if (c == 0) { kwCommentLen = 0; kwComment[0] = 0; kwCommentOld = false; return; }
  if ((uint8_t) c < 32 || kwCommentLen < 0) return;
  if (kwCommentLen < (int) sizeof(kwComment) - 1) { kwComment[kwCommentLen++] = c; kwComment[kwCommentLen] = 0; return; }
  // za dlugi: utnij na granicy znaku UTF-8, nigdy w srodku Ø, i nie dopisuj juz nic
  if (((uint8_t) c & 0xC0) == 0x80) { while (kwCommentLen > 0 && ((uint8_t) kwComment[kwCommentLen - 1] & 0xC0) == 0x80) kwCommentLen--; if (kwCommentLen > 0) kwCommentLen--; kwComment[kwCommentLen] = 0; }
  kwCommentLen = -1;
}

// Po pauzie noz stoi tam, gdzie odjechal nim operator, i zera moga byc nowe. G90 liczy od nowego zera samo. G91 ma isc dalej od
// miejsca z programu (w nowym ukladzie), a nie od miejsca, w ktorym zostal noz. Pierwszy szybki ruch w dwoch osiach nie idzie po
// skosie: najpierw X na zewnatrz, wzdluz Z, na koncu X do srodka.
static bool kwRelOn[2] = {false, false}, kwAfterPause = false;
static long kwRelDu[2] = {0, 0};
long kwRelPos(Axis* a, const String& command) {
  int i = a == &x ? 0 : a == &z ? 1 : -1;
  if (i < 0 || !kwRelOn[i] || command.indexOf(a->name) < 0) return a->pos;
  kwRelOn[i] = false;
  return duToSteps(a, kwRelDu[i]) - a->originPos;
}
bool kwSplitMove(const String& command) {
  if (!kwAfterPause || !kwActive) return false;
  bool hasX = command.indexOf('X') >= 0, hasZ = command.indexOf('Z') >= 0;
  if (!hasX && !hasZ) return false;
  kwAfterPause = false;
  if (!hasX || !hasZ || !kwMoveRapid) return false;
  String mx = String("G0 X") + getValueString(command, 'X'), mz = String("G0 Z") + getValueString(command, 'Z');
  bool outFirst = mmOrInchToAbsolutePos(&x, getFloat(command, 'X')) < x.pos;
  G00_01(outFirst ? mx : mz);
  if (isOn) G00_01(outFirst ? mz : mx);
  return true;
}

// Przed kazdym ruchem programu: cel za granica = program konczy sie bledem, zanim cos ruszy
bool kwMovePast(long xTo, long zTo) {
  if (!kwActive) return false;
  String t = zTo != z.pos ? kwLimPast("Z", &z, stepsToDu(&z, zTo + z.originPos)) : String("");
  if (t == "" && xTo != x.pos) t = kwLimPast("X", &x, stepsToDu(&x, xTo + x.originPos));
  if (t == "") return false;
  kwGcodeError("", t.c_str());
  return true;
}

// Program zatrzymany z watku G-code: poczekaj, az petla to przyjmie, inaczej ruszylaby jeszcze nastepna linia.
static void kwWaitOff() { for (unsigned long t = millis(); isOn && millis() - t < 200;) taskYIELD(); }

bool kwGcodeOnOff(bool on);
void kwGcodePause() {
  if (kwCommentOld) kwPauseMsg[0] = 0; else memcpy(kwPauseMsg, kwComment, sizeof(kwPauseMsg));
  kwHold = false;
  kwHush();
  kwRelOn[0] = kwRelOn[1] = kwAfterPause = true;
  kwRelDu[0] = getAxisPosDu(&x); kwRelDu[1] = getAxisPosDu(&z);
  kwGcPauseX = x.posGlobal; kwGcPauseZ = z.posGlobal;
  if (kwTripWant) { kwTripWant = false; kwTripAsk = 1; }      // TOOL AWAY tuz przed pauza: noz juz stoi, wiec pyta
  kwPaused = true;
  // Narzedzie zalozone i dotkniete: pierwsza pauza nie czeka, START w pauzie robi to samo. Robi to petla ruchu zaraz po tym, jak
  // zatrzyma maszyne (kwOnOff, kwPaused jeszcze true): stad nie ma chwili z isOn=false i kwPaused=false, ktora konczylaby prace.
  kwPassWant = ++kwPauseNo == 1 && kwToolPass;
  kwToolPass = false;
  setIsOnFromTask(false);
  kwWaitOff();
  if (!kwPassWant) beepFlag = true;
}

// Jak skonczyla sie praca. Wolane z petli ruchu przy kazdej zmianie isOn, wiec krotkie programy i bledy w pierwszej linii tez sie licza.
static void kwJobNew() {               // koniec "jeszcze jednego przejscia": wracaja wszystkie przejscia
  if (kwOncePasses) { turnPasses = kwOncePasses; kwOncePasses = 0; }
  kwDone = 0; kwTakeDu = 0;
  kwPbpDoneDu = 0; kwPbpN = 0;
  kwAwayOp = 1; kwAwayCutDu = kwAwaySurfDu = kwResSurfDu = -1; kwAwayStill = false;
}
static long kwStillAbs(Axis* a, long s, long none) { return s == none ? 0 : s + a->originPos; }     // gdzie stoi ogranicznik w maszynie, a nie na ekranie: nowe zero go nie rusza
static long kwStillSigNow() { return (long) mode * 7 + (auxForward ? 1 : 0) + kwStillAbs(&z, z.leftStop, LONG_MAX) * 31 + kwStillAbs(&z, z.rightStop, LONG_MIN) * 131 + kwStillAbs(&x, x.leftStop, LONG_MAX) * 1031 + kwStillAbs(&x, x.rightStop, LONG_MIN) * 10007 + lroundf(coneRatio * 1e5f) * 977; }
static long kwStillNow() { return kwStillDu > 0 && (mode == MODE_CONE || mode == MODE_TURN) && kwStillSig == kwStillSigNow() ? kwStillDu : 0; }
// Ile juz zdjete (promien, FACE: Z). Jedna liczba: przed pierwszym przejsciem mowi to Pi (still), potem tylko przejscia (kwPbpDoneDu).
// Skonczone przejscie kasuje still, przerwane pierwsze nie.
static long kwPbpGone(long depthDu) { long on = kwStillNow() / 2; return kwPbpDoneDu > 0 ? kwPbpDoneDu : on > 0 && on < depthDu ? depthDu - on : 0; }
// Ile Ø (FACE: 2 * Z) zostalo na czesci: bezpiecznik glebokosci i ekran, 0 = wszystko
static long kwOnNow() { long st, fin, depth; return kwPbpDoneDu > 0 && kwJobSizes(kwNow(), &st, &fin, &depth) && kwPbpDoneDu < depth ? 2 * (depth - kwPbpDoneDu) : kwStillNow(); }
// Inna liczba przejsc nie zapomina, ile juz zdjeto
static bool kwPbpOn();
static void kwPassesSet(int n) {
  long done = kwPbpDoneDu;
  int k = kwPbpN;
  kwJobNew();
  turnPasses = n;
  if (done > 0) { kwPbpDoneDu = done; kwPbpN = k; if (kwPbpOn()) { kwDone = 2; kwTakeDu = mode == MODE_THREAD ? 0 : kwPbpTake; } }
}
static bool kwTapOk(float fwd, float back) { return fwd >= 0.25f && fwd <= 20 && back >= 0 && back <= 10 && back < fwd; }
static float kwTapTurns() { return kwTapLenDu > 0 && dupr != 0 ? kwTapLenDu / (float) labs(dupr) : 0; }
static long kwPbpEach(long depthDu);
static long kwPbpSuggest(long depthDu);
static void kwPbpEnd(bool run, long done, int n, bool ok);
static bool kwGcTripping() { return mode == MODE_GCODE && (kwAwayOn || kwTripOn || kwTripBack); }
static void kwFinish() {
  kwPassWant = false;
  if (kwGcTripping() && kwEndNext == KW_END_ESTOP) kwWayGone = KW_WAY_ESTOP;
  kwTripOn = kwAwayOn = kwTripWant = kwTripBack = kwTripRedo = kwGrooveZ = false; kwTripAsk = 0; kwGcWant = 0;
  kwEnd = kwEndNext == KW_END_NONE ? KW_END_STOPPED : kwEndNext;
  kwEndNext = KW_END_NONE;
  kwToolPass = false;
  kwThreadOut = kwThreadRedo = kwResume = kwHold = kwCycleHeld = false;
  bool run = kwPbpRun;
  long done = kwPbpDoneDu;
  int n = kwPbpN;
  kwJobNew();
  kwHush();
  kwEndXGlobal = x.posGlobal;
  kwDone = kwEnd == KW_END_DONE && isPassMode() ? 1 : 0;
  kwPbpEnd(run, done, n, kwEnd == KW_END_DONE);
  if (kwEnd == KW_END_DONE || kwEnd == KW_END_PASS) kwStillDu = 0;      // policzone w kwPbpDoneDu
}
void kwOnOff(bool on, bool was) {
  if (on) {
    if (kwResume) { kwResume = false; return; }          // dalej po M0
    kwToolIn = false; if (mode != MODE_GCODE) kwToolPass = false;
    kwEndNext = KW_END_NONE; kwWayGone = NULL; kwTripAsk = 0; kwTripWant = kwTripRedo = false;
    if (kwTripNext) {                                      // TOOL AWAY ze stojacej maszyny: sam odjazd, robota zostaje jak byla
      kwTripNext = false; kwWayStep = 0; kwTripOn = true;
      opIndex = 0;
      if (!kwAwayOn) kwAwayTyped();
      return;
    }
    bool away = kwAwayOn, fin = away && kwDone == 1;
    kwResOp = kwBackOp();
    if (away) kwThreadShift += kwAwayPhase - kwThreadPhase(); else if (!kwDone && !kwPbpDoneDu) kwThreadShift = 0;
    kwAwayOn = false;
    kwEnd = KW_END_NONE;
    if (mode == MODE_TAP) {
      KwTapSet t = kwTapSet;
      t.turns = kwTapTurns(); t.left = kwPickLeft; t.out = kwTapAsk;
      kwTapAsk = false;
      kwTap.start(t);
    }
    kwErrText[0] = 0; kwDone = 0; kwThreadOut = kwThreadRedo = false; kwG32Tail = 0;
    kwPbpRun = kwPbpOn() && !kwOncePasses; kwPbpRest = !kwPbpRun && kwPbpDoneDu > 0 && !kwOncePasses && isPassMode();
    if (fin) kwPbpRun = kwPbpRest = false;                 // wszystko wyciete: tylko powrot na start
    if (kwPbpRun) { kwPbpSaved = turnPasses; turnPasses = 1; }
    kwProgRpm = kwCssVc = kwCapRpm = 0; kwSpinDir = 0;
    kwRelOn[0] = kwRelOn[1] = kwAfterPause = false;
    kwManThreadOn();
  } else if (kwTripOn && mode != MODE_GCODE) kwTripOver();
  else if (was && !kwPaused) kwFinish();
  if (!on && kwPassWant) {                                 // przejscie pierwszej pauzy (patrz kwGcodePause)
    kwPassWant = false;
    if (kwPaused) { kwInLoop = true; kwGcodeOnOff(true); kwInLoop = false; if (kwPaused) beepFlag = true; }      // Carriage Lock itp.: stoi w pauzie i mowi dlaczego
  }
}

bool kwGcodeOnOff(bool on) {
  if (!kwPaused) return false;
  if (mode != MODE_GCODE) { kwPaused = false; return false; }
  if (on && !isOn && kwAwayOn) {                           // BACK TO CUT: najpierw pyta, drugi START jedzie
    if (kwGcBackRefused()) kwTripAsk = 0; else if (kwTripAsk != 2) kwTripAsk = 2; else kwGcGo(2);
    return true;
  }
  if (on && !isOn) {
    if (kwCarLock()) { kwSay(KW_CL_START); return true; }
    if (kwSpindleRequired() && kwSpinDir != 0 && kwProgBlock()) { kwSay(kwProgBlock()); kwNoteSpin = true; return true; }   // najpierw RESET
    kwSpinRun.resume();
    kwSpinCmdAt = millis();
    kwGcResumed();
    kwResume = true;                       // START: dalej od nastepnej linii, stan G-code (G90/G91, F, jednostki) zostaje
    kwPaused = false;
    setIsOnFromTask(true);
    kwFlush();
    return true;
  }
  if (!on) { kwPaused = false; gcodeProgramCharIndex = 0; kwFinish(); }   // STOP w pauzie: koniec programu
  return false;
}

// ------------------------------------------------------------------ wrzeciono
// Logika w kw_spindle.cpp, plytka KW-IO v4 w kw_io.cpp (logika) i kw_io_hw.h (SPI). Bez plytki obroty z programu sa tylko
// zaleceniem na ekranach (posuw G95 i tak dopasowuje sie do rzeczywistych obrotow).
static KwSpindle kwSpin;
static KwSpindleOut kwSpinOut = {0, 1, false, false, false};
static unsigned long kwG32At = 0;

static float kwSpinHwPot() { return kwIoOk ? kwIoGet().pot : -1; }
static void kwSpinHwWrite(float rpm) { kwIoRpm = rpm; }
// Przelacznik SPINDLE ELS / BYPASS. W BYPASS pokretlo steruje serwem bezposrednio, wyjscia ELS sa odciete sprzetowo,
// a obroty z programu sa tylko zaleceniem.
static bool kwSpinAuto() { return !kwIoOk || kwIoGet().autoMode; }
// Pilz nieuzbrojony albo alarm serwa: naped osi nie dziala, wiec zadnych krokow (zgubilyby pozycje).
bool kwIoBlocked() { if (!kwIoOk) return false; KwIoState s = kwIoGet(); return !s.pilz || s.alarm; }
static bool kwToolInGone() {
  return kwV2Mask == 0 || millis() - kwLastPing > 3000 || !kwActive || mode != MODE_GCODE || isOn || kwPaused || kwEstopText() || kwIoBlocked() || (kwIoOk && (kwIoGet().spin.reset || kwIoGet().spin.stop)) || kwToolInGen != kwProgGen || x.originPos != kwToolInOrg[0] || z.originPos != kwToolInOrg[1];
}
void kwToolInDrop() { kwToolIn = false; }
// buttonOnOffPress(): program begins. The word of the app is used once, here; the first pause then does what START in it does.
void kwProgBegin() {
  kwPauseNo = 0;
  if (kwToolIn && kwToolInGone()) kwToolIn = false;
  kwToolPass = kwToolIn && kwActive && kwScan.pauseFirst;
}
// Cykl z przejsciami (TURN, FACE, CUT, THREAD): PAUZA zatrzymuje posuw od razu, START rusza z tego samego miejsca. Tylko gwint konczy
// najpierw przejscie i czeka z wycofanym nozem, bo zatrzymanie w srodku zepsuloby zwoje. modeTurn / modeCut pytaja tutaj.
bool kwCycleHold() { kwCycleHeld = kwHold && mode != MODE_GCODE; return kwCycleHeld; }
// Zatrzymaj osie tam, gdzie sa (PAUZA na podjezdzie i na powrocie)
static bool kwLocked() { return isOn || kwPaused; }
// Dzwignia MODE (wejscie KW2B_T3 plytki): zwarta = MANUAL (posuwy), otwarta = AUTO (cykle, programy, TAP). Zmienia sie tylko, gdy nic nie
// jedzie i nic nie czeka; MANUAL idzie do FEED i pamieta robote, AUTO wraca do niej. Bez plytki albo na starym ekranie dzwigni nie ma.
// kwMdNow: 0 = jeszcze nie odczytana, 1 MANUAL, 2 AUTO (to, co obowiazuje).
static int kwMdNow = 0;
static bool kwMdMove = false;                 // sama dzwignia zmienia tryb
static int kwMdJobMode = -1;
static bool kwMdJobIn = false, kwMdJobCut = false;
static bool kwMdOn() { return kwActive && kwIoOk; }
static bool kwManual() { return kwMdOn() && kwMdNow == 1; }
// NULL = wolno, inaczej tekst odmowy. Tryby 0 i 1 (FEED, FEED X) to MANUAL, reszta AUTO.
static const char* kwMdWord(int m) {
  if (!kwMdOn() || kwMdMove || !kwMdNow || (m < 2) == (kwMdNow == 1)) return NULL;
  return kwMdNow == 1 ? "Turn MODE to AUTO for this" : "Turn MODE to MANUAL to feed";
}
static bool kwModeDenied(int m) { const char* w = kwMdWord(m); if (!w) return false; kwSay(w); return true; }
// Carriage Lock: suport zablokowany elektromagnesem. Co potrzebuje Z, nie rusza, a w pracy staje jak po PAUZIE. Rowek i posuw X jada, bo Z stoi.
static bool kwCarLock() { return kwIoOk && kwIoGet().carriage; }
static bool kwNeedsZ() { return mode == MODE_NORMAL || mode == MODE_GCODE || mode == MODE_CONE || (isPassMode() && (mode != MODE_CUT || kwCutoff || kwTripOn || kwTripAsk == 1 || (kwGrooveZ && (!isOn || opIndex < 1)))); }
static bool kwClBlocks() { return kwCarLock() && kwNeedsZ() && !kwTapOn(); }
static bool kwZBusy() { return z.pendingPos != 0 || (isOn && kwNeedsZ() && !kwTapOn() && !(mode == MODE_GCODE ? kwHold && !kwHoldLater() : kwCycleHeld)); }
bool kwModeLocked() { return kwActive && kwLocked(); }     // tryb, wymiary, jednostki, program: ani w pracy, ani w pauzie M0
bool kwZeroLocked() { return kwActive && isOn; }            // zera X i Z: w pauzie M0 wolno, po to ona jest (nowy noz)
// Gwint i wrzeciono zatrzymane w srodku zwoju: po RESET pociagneloby noz dalej bez START. Noz wyjezdza z rowka, a START
// powtarza to samo przejscie od poczatku.
bool kwThreadStalled() {
  if (!kwActive || !kwHold || !kwSpinOff() || getApproxRpm() != 0) return false;
  kwThreadRedo = true;
  return true;
}
bool kwPassRedo() { bool r = kwThreadRedo; kwThreadRedo = false; return r; }
bool kwRunningStart() {
  if (!kwActive || !isOn) return false;
  kwSay("Already running");
  return true;
}
// Wymiary ograniczaja cykl, nie joystick. W FEED sa granicami: joystick zatrzymuje sie na nich, ale z miejsca za granica mozna
// odjechac w kazda strone i kierunek nigdy sie nie zmienia.
long kwStopClamp(Axis* a, long pos, long delta) {
  if (kwJogStopped || (kwActive && buttonOffPressed)) return 0;
  if (a == &z && delta && kwCarLock()) { kwLimHit = 4; return 0; }
  long to = kwLimitStep(a, pos + delta);
  if (to != pos + delta) {
    if (to == pos) kwLimHit = 1 + (a == &x ? 2 : delta > 0 ? 0 : 1);
    delta = delta > 0 ? max(0L, to - pos) : min(0L, to - pos);
  }
  if (kwActive && isPassMode()) return delta;
  if (!kwActive) {
    if (a->leftStop != LONG_MAX && pos + delta > a->leftStop) return a->leftStop - pos;
    if (a->rightStop != LONG_MIN && pos + delta < a->rightStop) return a->rightStop - pos;
    return delta;
  }
  if (delta > 0 && a->leftStop != LONG_MAX && pos <= a->leftStop && pos + delta > a->leftStop) return a->leftStop - pos;
  if (delta < 0 && a->rightStop != LONG_MIN && pos >= a->rightStop && pos + delta < a->rightStop) return a->rightStop - pos;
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
  if (kwActive && isOn && kwThreadOut && kwTripWant) { kwTripWant = false; return true; }      // STOP po TOOL AWAY w gwincie: konczy wyjazd z rowka i staje
  if (!kwActive || !isOn || mode != MODE_THREAD || opIndex < 1 || (opSubIndex != 2 && opSubIndex != 3) || kwThreadOut) return false;
  kwThreadOut = true;                        // drugi STOP zatrzymuje od razu
  return true;
}
void kwCycleEnd() { if (kwEndNext == KW_END_NONE) kwEndNext = KW_END_DONE; }
// Program przerwany bledem: tekst z numerem linii zostaje na ekranach, dalej nie jedzie nic.
void kwGcodeError(const String& what, const char* why) {
  if (mode != MODE_GCODE || kwEndNext == KW_END_ERROR) return;
  kwEndNext = KW_END_ERROR;
  setIsOnFromTask(false);
  long line = 1;
  for (size_t i = 0, n = gcodeProgramCharIndex > 0 ? gcodeProgramCharIndex - 1 : 0; i < n; i++) if (kwProgCharAt(i) == '\n') line++;
  char w[25];
  int k = 0;
  for (; k < 24 && k < (int) what.length(); k++) w[k] = what.charAt(k) >= 32 && what.charAt(k) < 127 ? what.charAt(k) : '?';
  while (k > 0 && w[k - 1] == ' ') k--;
  w[k] = 0;
  snprintf(kwErrText, sizeof(kwErrText), "Stopped at line %ld: %s%s%s", line, w, w[0] ? " " : "", why ? why : "is not supported");
  kwWaitOff();
}
static bool kwSpinOff() { return kwIoOk && kwSpinRun.runDir() == 0; }
static const char* kwSpinHint() { return kwIoGet().spin.lock ? "Spindle Lock is on: press it" : kwSpinRun.waiting() == 2 ? "Set F, then press RESET" : "Spindle off: press RESET"; }
// PROGRAM sam wlacza, zmienia i zatrzymuje wrzeciono (SPINDLE na ELS). Zezwolenie maszyny (RESET) musi byc: NULL = wszystko jest.
static bool kwTapOn() { return (mode == MODE_TAP && isOn) || kwG84On; }
static bool kwProgOn() { return (mode == MODE_GCODE && kwLocked()) || kwTapOn(); }
// watek plytki, co 5 ms: kierunek i obroty gwintowania z konika
static int kwTapDir = 0;
static bool kwTapStep(float* rpm) {
  bool on = kwTapOn();
  kwTapDir = kwTap.step({kwSpinCount, ENCODER_STEPS_FLOAT, on, !kwHold, kwOverride, (uint32_t) millis()});
  if (on) *rpm = kwTap.rpm();
  return on;
}
static int kwProgCmd() { return kwTapOn() ? kwTapDir : kwSpinDir == 3 ? 1 : kwSpinDir == 4 ? -1 : kwSpinDir == 5 ? 0 : 2; }
// what keeps a program or a tap from turning the spindle: -1 nothing, else the condition of table B
static int kwProgBlockCond() {
  if (!kwIoOk) return -1;
  KwIoState io = kwIoGet();
  return !io.autoMode ? KW_C_LEVER : io.spin.lock ? KW_C_LOCK : io.spin.safe && !io.spin.stop ? -1 : KW_C_PERMIT;
}
static const char* kwProgBlock() {
  int c = kwProgBlockCond();
  return c < 0 ? NULL : c == KW_C_LEVER ? "Set SPINDLE to ELS" : c == KW_C_LOCK ? "Spindle Lock is on: press it" : "Machine is off: press RESET";
}
// Skrawanie czeka, az wrzeciono sie rozpedzi (do 80 % zadanych obrotow, najwyzej 6 s)
static bool kwSpinSlow() {
  if (!kwIoOk || kwMoveRapid || kwG32Tail || (kwSpinDir != 3 && kwSpinDir != 4) || !kwSpinAuto()) return false;
  return millis() - kwSpinCmdAt < 6000 && getApproxRpm() < 0.8 * kwSpinOut.rpm;
}
// CUTOFF: tu ma stanac noz. Z = 0 dotknieto krawedzia od uchwytu (zwykle) albo od konika, a ostrze ma szerokosc.
bool kwCutZ(long* steps) {
  if (mode != MODE_CUT) return false;
  if (!kwCutoff) { if (kwGrooveZ) *steps = duToSteps(&z, kwGrooveZDu) - z.originPos; return kwGrooveZ; }      // GROOVE po TOOL AWAY: wraca do tego samego rowka
  if (kwCutLenDu < 0) return false;
  *steps = duToSteps(&z, kwCutLenDu + (kwEdgeTail ? 0 : kwBladeDu)) - z.originPos;
  return true;
}
// START: miesci sie w granicach i granice sa potwierdzone? Odmowa mowi, o ile brakuje, zanim cokolwiek ruszy.
static bool kwLimitRefused() {
  if (!isPassMode() && mode != MODE_GCODE) return false;
  if (!kwLimHas(0) && !kwLimHas(1) && !kwLimHas(2)) return false;
  if (!kwLimitsOk) return kwCond(KW_C_CONFIRM, kwKindNow(), kwLimHas(0) ? "Is the chuck limit still right?" : "Are the limits still right?");
  String t = "";
  if (mode == MODE_GCODE) {
    if (!kwProgWanted[0]) return false;
    char n[32];
    if (kwScan.any[1]) { snprintf(n, sizeof(n), "Line %d: Z", kwScan.hiLine); t = kwLimPast(n, &z, kwScan.hi); }
    if (t == "" && kwScan.any[1]) { snprintf(n, sizeof(n), "Line %d: Z", kwScan.loLine); t = kwLimPast(n, &z, kwScan.lo); }
    if (t == "" && kwScan.any[0]) { snprintf(n, sizeof(n), "Line %d: X", kwScan.outLine); t = kwLimPast(n, &x, kwScan.out); }
  } else {
    KwUiState s = kwNow();
    int ro[4];
    kwCycleFields(s, ro);
    if (needZStops()) {
      if (s.z.hasStopA) t = kwLimPast(kwFieldName(s, KW_FD_ZL), &z, s.z.stopADu);
      if (t == "" && s.z.hasStopB) t = kwLimPast(kwFieldName(s, KW_FD_ZR), &z, s.z.stopBDu - (mode == MODE_FACE && auxForward ? SAFE_DISTANCE_DU : 0));
    }
    long zc;
    if (t == "" && kwCutZ(&zc)) t = kwLimPast("The blade", &z, stepsToDu(&z, zc + z.originPos) + (kwCutoff && kwEdgeTail ? kwBladeDu : 0));
    if (t == "" && s.x.hasStopB) t = kwLimPast(kwFieldName(s, KW_FD_XOUT), &x, s.x.stopBDu - (ro[2] == KW_FD_XOUT && mode != MODE_FACE && (mode != MODE_CUT || kwCutoff) ? SAFE_DISTANCE_DU : 0));
  }
  if (t == "") return false;
  return kwCond(KW_C_PATH, kwKindNow(), t.c_str());       // the way runs past a limit: danger, the red band
}
// Stan cyklu slowami (TURN, BORE, FACE, THREAD, TAPER, GROOVE, CUTOFF): READY, GOING IN, CUTTING 2 of 5, GOING BACK, NEXT PASS?, DONE...
static void kwPhase(const KwUiState& s, const char** word, String* text) {
  *word = ""; *text = "";
  if (!kwActive) return;
  if (mode == MODE_GCODE) {
    if (kwTripOn) { *word = "away"; *text = "GOING AWAY"; }
    else if (kwTripBack) { *word = "approach"; *text = "GOING BACK"; }
    else if (kwAwayOn) { *word = "away"; *text = "TOOL AWAY"; }
    return;
  }
  if (!(mode == MODE_TURN || mode == MODE_FACE || mode == MODE_THREAD || mode == MODE_CUT || kwConeCycle())) return;
  bool cut = mode == MODE_CUT;
  long total = turnPasses * (cut ? 1 : starts);
  if (s.on) {
    if (kwTripOn) { *word = "away"; *text = "GOING AWAY"; }
    else if (s.hold == 2) { *word = "held"; *text = "PAUSED"; }
    else if (opIndex >= 1 && opIndex <= total && opSubIndex == (cut ? 1 : 2)) { *word = "cutting"; *text = kwPbpRun ? "CUTTING " + String(kwPbpN + 1) : "CUTTING " + String(opIndex) + " of " + String(total); }
    else if (opIndex > total || (opIndex >= 1 && opSubIndex >= (cut ? 2 : 3))) { *word = "back"; *text = "GOING BACK"; }
    else { *word = "approach"; *text = "GOING IN"; }
  } else if (kwAwayOn) { *word = "away"; *text = "TOOL AWAY"; }
  else if (kwEnd == KW_END_ESTOP) { *word = "stopped"; *text = "STOPPED"; }
  else if (kwEnd == KW_END_STOPPED || kwEnd == KW_END_ERROR) { *word = "stopped"; *text = "STOPPED"; }
  else if (kwDone == 2) { *word = "next"; *text = "NEXT PASS?"; }
  else if (kwDone == 1) { *word = "done"; *text = "DONE"; }
  else { *word = "ready"; *text = "READY"; }
}
// "Next pass: Ø 0.1 off, to Ø 29.8" (the last one: "Last pass: ...")
static String kwPbpNextText() {
  KwUiState s = kwNow();
  long st, fin, depth;
  if (!kwJobSizes(s, &st, &fin, &depth)) return "Next pass?";
  bool face = mode == MODE_FACE, thread = mode == MODE_THREAD;
  long each = kwPbpEach(depth), sign = fin < st ? -1 : 1, k = face ? 1 : 2, done = min(kwPbpGone(depth), depth);
  bool last = each >= depth - done;
  long tv = st + sign * k * (done + each);
  char off[24], to[24];
  kwDia(off, sizeof(off), k * each, measure);
  kwDia(to, sizeof(to), face ? tv : labs(tv), measure);
  return String(last ? "Last pass: " : "Next pass: ") + (face ? "" : "Ø ") + off + (thread ? " deeper" : " off") + (thread && kwPbpTake <= 0 ? " (suggested)" : "") + ", to " + (face ? "Z " : "Ø ") + to;
}
// PASS BY PASS dla Nextiona. Jedno przejscie po pomiarze (kwOncePasses) idzie swoja droga
static void kwPbpUi(KwUiState* s) {
  long st, fin, depth;
  if (!kwPbpOn() || (kwOncePasses && !kwPbpRun)) return;
  s->pbp = true; s->pbpN = kwPbpN; s->pbpTakeDu = kwPbpTake;
  if (!kwJobSizes(*s, &st, &fin, &depth)) return;
  bool face = mode == MODE_FACE, thread = mode == MODE_THREAD;
  long done = min(kwPbpGone(depth), depth), each = kwPbpEach(depth), sign = (fin < st ? -1 : 1) * (face ? 1 : 2);
  s->pbpAtDu = st + sign * done; s->pbpNextDu = st + sign * (done + each);
  s->pbpHasNext = each > 0 && (thread || kwPbpTake > 0);
  s->pbpLast = s->pbpHasNext && each >= depth - done && depth > done;
  if (thread) s->pbpSuggestDu = 2 * kwPbpSuggest(depth);
}
// PASS BY PASS dla Pi: null, gdy wylaczone albo ten tryb go nie ma. Ø (FACE: Z) w mm.
static void kwPbpJson(const KwUiState& s, String* o) {
  if (!kwPbpOn()) { *o += "\"pbp\":null,"; return; }
  long st = 0, fin = 0, depth = 0;
  bool has = kwJobSizes(s, &st, &fin, &depth), face = mode == MODE_FACE, thread = mode == MODE_THREAD;
  char b[200], at[16] = "null", nx[16] = "null", lf[16] = "null", sg[16] = "null";
  if (has) {
    long done = min(kwPbpGone(depth), depth), each = kwPbpEach(depth), sign = fin < st ? -1 : 1, k = face ? 1 : 2;
    snprintf(at, sizeof(at), "%.4f", (st + sign * k * done) / 10000.0);
    snprintf(lf, sizeof(lf), "%.4f", labs(fin - st - sign * k * done) / 10000.0);
    if (each > 0 && (thread || kwPbpTake > 0)) snprintf(nx, sizeof(nx), "%.4f", (st + sign * k * (done + each)) / 10000.0);
    if (thread && each > 0) snprintf(sg, sizeof(sg), "%.4f", k * kwPbpSuggest(depth) / 10000.0);
  }
  snprintf(b, sizeof(b), "\"pbp\":{\"take\":%.4f,\"n\":%d,\"at\":%s,\"next\":%s,\"left\":%s,\"suggest\":%s,\"last\":%s},", kwPbpTake / 10000.0, kwPbpN, at, nx, lf, sg,
           has && kwPbpEach(depth) >= depth - kwPbpGone(depth) && depth > kwPbpGone(depth) && (thread || kwPbpTake > 0) ? "true" : "false");
  *o += b;
}
// Bezpiecznik glebokosci (kw_ui.cpp: kwPassGuard): START odmawia, gdy najglebsze przejscie jest glebsze niz granica maszyny,
// niezaleznie od tego, kto ustawil przejscia i wymiary: Nextion, klawiatura, Pi. Mowi, ile przejsc trzeba, a jedno dotkniecie je ustawia.
static KwUiState kwGuardState() {
  KwUiState s = kwNow();
  s.passes = turnPasses; s.finishDu = kwFinishDu; s.peckDu = kwPeckDu; s.bladeDu = kwBladeDu; s.partLenDu = kwCutLenDu;
  s.done = kwDone; s.takeDu = kwTakeDu; s.measure = measure; s.alu = kwAlu; s.stillDu = kwOnNow();
  s.passLimDu[0] = kwPassLimDu[0]; s.passLimDu[1] = kwPassLimDu[1];
  if (kwPbpOn() && mode != MODE_THREAD && !kwOncePasses) { s.done = 2; s.takeDu = kwPbpTake; }   // pass by pass: one pass of that size
  return s;
}
static bool kwDeepRefused() {
  if (!isPassMode() || mode == MODE_GCODE) return false;
  KwUiState s = kwGuardState();
  KwDeep d;
  if (!kwPassGuard(s, &d)) return false;
  char t[96];
  kwDeepAsk(s, d, t, sizeof(t));
  kwSay(t);
  return true;
}
// Jedno dotkniecie po odmowie: tyle przejsc, ile trzeba (CUTOFF: peck, z niego wychodza przejscia)
static void kwDeepOk() {
  if (kwLockedBy(KW_FN_MODE)) return;
  KwUiState s = kwGuardState();
  KwDeep d;
  if (!kwPassGuard(s, &d) || d.once) { beep(); return; }
  setupIndex = 0;
  if (d.peckDu > 0) kwPeckSet(d.peckDu);
  else kwPassesSet(min((long) PASSES_MAX, (long) d.need));
}
static void kwPassLimNumber(int i);
static bool kwPassLimSet(int i, long du) {
  if (du < 2000 || du > 200000) { kwSay("Pass limit: Ø 0.2 to Ø 20"); return false; }
  kwPassLimDu[i] = du;
  Preferences pref; pref.begin(PREF_NAMESPACE); pref.putLong(i ? KW_PREF_DEEP_A : KW_PREF_DEEP_S, du); pref.end();
  return true;
}
// START cyklu przy stojacym wrzecionie nie ma sensu: osie czekalyby na obroty i ruszylyby same po RESET.
void kwJoyTry(bool deflected) {
  static bool was = false;
  if (deflected && !was && kwActive) {
    int st = kwStageNow();
    const char* c = KW_MX_FN[KW_FN_JOY][st];
    if (st != KW_ST_ESTOP && c[0] == 'X') kwSay(c + 2);
  }
  was = deflected;
}
bool kwEstopStart() { if (!kwActive) { beep(); return true; } kwCond(KW_C_ESTOP, kwKindNow(), kwEstopText()); return true; }
bool kwConeCycle() { return kwActive && mode == MODE_CONE; }   // TAPER z naszego ekranu: przejscia miedzy wymiarami
// Table B, "Ø and face touched": AUTO cycles and programs need the zeros (the ELS knows only if they were set since power on, not with which tool).
// SKIP is the operator's explicit answer. MANUAL feeds never ask.
static bool kwZeroRefused(int kind) {
  if (kwZeroSkip || !(isPassMode() || mode == MODE_GCODE)) return false;
  if (!kwZeroOk[0]) return kwCond(KW_C_TOUCHED, kind, "Touch the bar first");
  if ((mode == MODE_GCODE || mode != MODE_CUT || kwCutoff) && !kwZeroOk[1]) return kwCond(KW_C_TOUCHED, kind, "Touch the face first");
  return false;
}
// The order of table B: the first thing that stops START is said, nothing changes. A refusal never changes a state.
bool kwStartRefused() {
  if (isOn || kwPaused) return false;
  if (!kwQuiet()) kwChuckJust = false;
  const int kind = kwKindNow();
  if (kwEstopText() && kwCond(KW_C_ESTOP, kind, kwEstopText())) return true;
  if (kwModeDenied(mode)) return true;       // dzwignia MODE nie pasuje do trybu: nic nie rusza
  if (kwScaleRefused()) return true;
  if (kwClBlocks()) { kwSay(KW_CL_START); return true; }
  if ((isPassMode() || (kwActive && isGearboxMode())) && kwSpinOff()) {
    if (!kwActive) return true;
    if (kwCond(kwIoGet().spin.lock ? KW_C_LOCK : KW_C_PERMIT, kind, kwSpinHint())) { kwSpinMark(true); return true; }
  }
  if (kwActive && isPassMode() && kwIoOk && kwSpinRun.runDir() < 0 && kwCond(KW_C_DIR, kind)) return true;
  if (kwActive && mode == MODE_THREAD && kwIoOk && dupr != 0) {            // the thread: the screw has to keep up with the spindle
    int mx = (int) min(9999.0, z.speedManualMove * (double) z.screwPitch / z.motorSteps * 60 / (labs(dupr) * max(1, starts)));
    char t[64];
    snprintf(t, sizeof(t), "Too fast: %d rpm at most for this pitch", mx / 10 * 10);
    if (getApproxRpm() > mx && kwCond(KW_C_RPM, kind, t)) return true;
  }
  if (kwActive && mode == MODE_GCODE && kwProgWanted[0] && kwScan.spindle && kwProgBlock()) { if (kwCond(kwProgBlockCond(), kind, kwProgBlock())) { kwSpinMark(true); return true; } }
  if (mode == MODE_TAP) {
    int bc = kwProgBlockCond();
    if (!kwIoOk) { kwSay("The ELS does not drive this spindle"); return true; }
    if (bc >= 0) { kwCond(bc, kind, kwProgBlock()); kwSpinMark(true); return true; }
    if (kwSpinRun.runDir() || getApproxRpm() > 0) { kwCond(KW_C_SPIN, kind); return true; }
    if (kwTap.at() > 0.1f && !(kwTapAsk && setupIndex == 1) && !kwTapOutKeyNow) { kwCond(KW_C_INHOLE, kind); return true; }   // od nowa liczylby od zera i wbil gwintownik w dno
    return false;
  }
  if (kwActive && kwLimitRefused()) return true;
  if (kwActive && kwZeroRefused(kind)) return true;
  if (kwActive && (isPassMode() || mode == MODE_GCODE) && !kwLimHas(0) && !kwChuckSaid) {      // AUTO only, said once; MANUAL says nothing about limits
    kwCond(KW_C_CHUCK, kind);
    if (!kwQuiet()) kwChuckSaid = kwChuckJust = true;
  }
  if (kwActive && mode == MODE_CUT && kwCutoff && kwCutLenDu < 0) { kwSay("How long is the part? Type it"); return true; }
  if (kwActive && mode == MODE_CONE && (!kwRatioSet || coneRatio <= 0)) { kwSay("Which taper? Pick one first"); return true; }
  if (kwPbpOn() && mode != MODE_THREAD && !kwOncePasses && kwPbpTake <= 0) { kwSay(mode == MODE_FACE ? "How much to take? Set the depth per pass" : "How much to take? Set Ø per pass"); return true; }
  if (kwDeepRefused()) return true;
  if (kwBackRefused()) return true;
  return false;
}
// What START would say now, without saying it: the plain refusals (no question to ask) make the button grey with the sentence on it.
// A refusal never changes a state, so asking is free. NULL = START is not refused, or it asks something on its own screen.
static const char* kwStartNo(char* buf, int n) {
  if (!kwActive || kwLocked() || kwEstopText() || kwManual()) return NULL;
  kwQuietLvl = 0; kwQuietCond = -1; kwQuietText[0] = 0;
  kwQuietBy = xTaskGetCurrentTaskHandle();
  bool no = kwStartRefused();
  kwQuietBy = NULL;
  if (!no || kwQuietLvl != 'X') return NULL;
  switch (kwQuietCond) { case KW_C_LOCK: case KW_C_LEVER: case KW_C_DIR: case KW_C_RPM: break; default: return NULL; }
  snprintf(buf, n, "%s", kwQuietText);
  return buf;
}
// Zielony START to sterowanie cyklem, wrzeciona nie rusza. Program czekajacy po PAUZIE albo zatrzymanym wrzecionie jedzie dalej;
// gdy potrzebuje wrzeciona, a ono stoi, najpierw trzeba RESET.
bool kwHoldStart() {
  if (!kwHold) return false;
  if (kwClBlocks()) { beepFlag = true; return true; }
  if (kwTripOn) { kwHold = false; return true; }           // odjazd nie czeka na wrzeciono
  if (kwTapOn() || (mode == MODE_GCODE && kwSpindleRequired())) {
    if (kwProgBlock() || (!kwIoOk && kwSpinOff())) beepFlag = true;   // co robic, mowi ekran
    else { kwSpinRun.resume(); kwTap.resume(); kwSpinCmdAt = millis(); kwHold = false; }
  } else if (kwSpinOff() && mode != MODE_GCODE) beepFlag = true;
  else if (isPassMode() && kwIoOk && kwSpinRun.runDir() < 0) kwSay("Cycles cut with F, not R");
  else kwHold = false;
  return true;
}
static bool kwSpinHw() { return kwSpinAuto() && kwSpinHwPot() >= 0; }

// G84.1 P2 Q0.5 R16 S60: P obrotow w przod, Q w tyl, tak do R obrotow w glab, potem sam wyjezdza. K-1 = gwint lewy.
// Osie stoja, wrzeciono po nim tez. PAUZA, czerwony STOP, ruszone F/0/R i BACK OUT dzialaja jak w trybie TAP.
bool kwG84(const String& command) {
  auto word = [&](char c, float def) { return command.indexOf(c) >= 0 ? getFloat(command, c) : def; };
  KwTapSet t = {word('P', 2), word('Q', 0.5), word('S', 60), word('R', 0), word('K', 1) < 0, false};
  const char* no = command.indexOf(".1") < 0 ? "is not supported" : !kwIoOk ? "The ELS does not drive this spindle"
    : t.turns <= 0 || t.turns > 200 ? "R: 1 to 200 turns" : !kwTapOk(t.fwd, t.back) ? "P has to be more than Q" : t.rpm < KW_TAP_RPM_MIN || t.rpm > KW_TAP_RPM_MAX ? "S: 10 to 200" : NULL;
  if (no) { kwGcodeError(command, no); return false; }
  kwSpindleM(5);
  while (isOn && (getApproxRpm() > 0 || kwHold)) taskYIELD();     // wrzeciono z programu najpierw staje
  if (!isOn) return true;
  kwTap.start(kwG84Set = t);
  kwG84On = true;
  while (isOn && !kwTap.done()) taskYIELD();
  kwG84On = false;
  return true;
}
// G29.1 P1 Q1: noz odsuwa sie od miejsca, w ktorym stoi (dotkniety material), po skosie: P w promieniu na zewnatrz (minus = do osi, dla otworu),
// Q w Z w strone konika. Granica maszyny skraca ten ruch, nigdy go nie konczy bledem: przy koniku noz podjezdza najwyzej do granicy.
// Potem nie wiadomo, gdzie stoi noz, wiec pierwszy szybki ruch w dwoch osiach nie idzie po skosie, tak jak po pauzie.
bool kwG29(const String& command) {
  bool hasP = command.indexOf('P') >= 0, hasQ = command.indexOf('Q') >= 0;
  float p = hasP ? getFloat(command, 'P') : 0, q = hasQ ? getFloat(command, 'Q') : 0, u = gcodeUnitScaleDu(), top = 5 * 10000 / u;
  const char* no = command.indexOf(".1") < 0 ? "is not supported" : !(hasP || hasQ) || fabs(p) > top || q < 0 || q > top ? "P and Q: 5 mm at most" : NULL;
  if (no) { kwGcodeError(command, no); return false; }
  long x0 = stepsToDu(&x, x.pos + x.originPos), z0 = stepsToDu(&z, z.pos + z.originPos), x1 = x0 - lround(p * u), z1 = z0 - lround(q * u);
  if (p < 0 && x1 > 0) x1 = max(0L, x0);                       // nie za os
  if (p > 0 && kwLimHas(2)) x1 = max(x1, min(x0, kwLimDu(2)));
  if (kwLimHas(1)) z1 = max(z1, min(z0, kwLimDu(1)));
  int modal = kwModal;
  kwBeforeMove("G0", 0);
  kwModal = modal;
  kwGcMove(false);
  x.gcodeRelativePos = x.pos; z.gcodeRelativePos = z.pos;
  String c = "G0";
  if (x1 != x0) c += " X" + String((x1 - x0) / u, 5);
  if (z1 != z0) c += " Z" + String((z1 - z0) / u, 5);
  if (c.length() > 2) G00_01(c);
  kwAfterPause = true;
  return true;
}
void kwG32Mark() { kwG32At = millis(); kwG32Tail = 1; if (kwActive && kwSpinDir == 0) kwSpindleM(3); }
void kwSpindleM(int op) {
  if (op != 5 && kwSpinDir != op) kwIoRpm = 0;   // nowe obroty policzy zaraz kwSpindleTick()
  kwSpinDir = op;
  kwSpinCmdAt = millis();
  if (op == 5) { kwProgRpm = 0; kwCssVc = 0; }
}

void kwGcodeWords(const String& command) {
  if (command.charAt(0) != 'M' || getInt(command, 'M') > 1) kwCommentOld = true;
  bool hasS = command.indexOf('S') >= 0;
  float sv = hasS ? getFloat(command, 'S') : 0;
  int g = command.charAt(0) == 'G' ? getInt(command, 'G') : -1;
  if (g == 84) return;                       // jej S to tylko obroty gwintowania
  if (g == 96) { kwCssVc = hasS ? sv : kwCssVc; return; }
  if (g == 97) { kwCssVc = 0; if (hasS) kwProgRpm = sv; return; }
  if (g == 50) { if (hasS) kwCapRpm = sv; return; }
  if (!hasS) return;
  kwSpinCmdAt = millis();
  if (kwCssVc > 0) kwCssVc = sv; else kwProgRpm = sv;
}

static void kwSpindleTick() {
  // skok gwintu nie moze zostac posuwem w nastepnym trybie (M8 = 1,25 mm/obr w toczeniu)
  static int feedMode = -1;
  static long lastFeed = 1000;
  if (!nextModeFlag && !nextDuprFlag && !isOn) {
    if (!kwActive && feedMode == MODE_THREAD && mode != MODE_THREAD && labs(dupr) > 5000) setDupr(dupr < 0 ? -lastFeed : lastFeed);
    else if (mode != MODE_THREAD && dupr != 0) lastFeed = labs(dupr);
    feedMode = mode;
  }
  bool prog = kwProgOn();
  if (mode == MODE_TAP && isOn && kwTap.done()) { kwCycleEnd(); setIsOnFromTask(false); }   // wyjechal: wrzeciono juz stoi
  static bool wasProg = false;
  if (wasProg && !prog) { kwSpinDir = 0; kwFeedMinDu = 0; }   // wrzeciono zatrzymuje KwSpinRun
  if (!kwLocked()) kwHold = kwCycleHeld = false;
  // wrzeciono stoi, a program go potrzebuje (STOP, 0, zmiana kierunku albo wcale nie wlaczone): osie czekaja na RESET i START
  else if (kwTapOn()) { if (kwSpinRun.tripped() || kwProgBlock() || kwTap.stuck()) kwHold = true; }
  else if (kwTripOn) { }                                   // odjazd: wrzeciono moze stac
  else if (isOn && prog) { if (kwIoOk && kwSpindleRequired() && kwSpinDir != 0 && (kwSpinRun.tripped() || kwProgBlock())) kwHold = true; }
  else if (isOn && kwSpinOff() && isPassMode()) kwHold = true;
  else if (isOn && kwSpinOff() && kwActive && isGearboxMode() && !kwManThreadRun()) { setIsOnFromTask(false); kwFlush(); kwSay("Feed ended: the spindle stopped"); }   // gwint w MANUAL idzie za wrzecionem takze przez zero
  if (isOn && kwClBlocks()) {
    if (isGearboxMode()) { setIsOnFromTask(false); kwFlush(); kwSay("Feed ended: Carriage Lock is on"); }
    else kwHold = true;
  }
  wasProg = prog;
  if (mode == MODE_GCODE && !isOn && !kwPaused && gcodeProgramCharIndex == 0) { kwProgRpm = 0; kwCssVc = 0; kwCapRpm = 0; }
  KwSpindleIn in;
  in.pot = kwSpinAuto() ? kwSpinHwPot() : -1;   // BYPASS: pokretlo jedzie prosto do serwa, wiec nie jest tez override posuwu
  in.off = prog && (kwSpinDir == 5 || kwTapOn());      // TAP: obroty liczy KwTap, stad bierze tylko pokretlo
  kwSpinStopped = in.off && !kwTapOn();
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
  kwStopQ = xQueueCreate(8, sizeof(KwStopCmd));
  kwActionQ = xQueueCreate(24, sizeof(KwAction));
  kwMutex = xSemaphoreCreateMutex();
  Preferences pref;
  pref.begin(PREF_NAMESPACE, true);
  kwActive = pref.getBool(KW_PREF_UI, false);
  bool xDia = pref.getBool(KW_PREF_XDIA, true);
  kwSharp = pref.getBool(KW_PREF_SHARP, true);
  kwFinishDu = pref.getLong(KW_PREF_FINISH, 1000);
  bool light = pref.getBool(KW_PREF_LIGHT, false);
  for (int i = 0; i < 3; i++) kwLimAt[i] = pref.getLong(kwLimKeys[i], LONG_MIN);
  kwLimitsOk = !kwLimHas(0) && !kwLimHas(1) && !kwLimHas(2);
  kwSteps = pref.getBool(KW_PREF_STEPS, true);
  kwBladeDu = pref.getLong(KW_PREF_BLADE, 20000);
  kwPeckDu = pref.getLong(KW_PREF_PECK, 0);
  kwPassLimDu[0] = pref.getLong(KW_PREF_DEEP_S, 40000);
  kwPassLimDu[1] = pref.getLong(KW_PREF_DEEP_A, 60000);
  kwEdgeTail = pref.getBool(KW_PREF_EDGE, false);
  kwManLoad(pref);
  kwParkLoad(pref);
  kwScaleLoad(pref);
  pref.end();
  kwUi.begin(&kwSink, true);
  kwUi.setXDiameter(xDia);
  kwUi.setLight(light);
  if (kwActive && measure == MEASURE_TPI) setMeasure(MEASURE_METRIC);   // na ekranie KW sa tylko mm i cale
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
  if (kwLockedBy(KW_FN_MODE)) return;              // TAPER ma w kazdym interfejsie inny cykl
  kwSavePref(KW_PREF_UI, on);
  kwManNew();
  kwActive = on;
  if (on) { kwNeedInit = true; if (measure == MEASURE_TPI) setMeasure(MEASURE_METRIC); }
  else kwNeedClassic = true;
}

// ------------------------------------------------------------------ dotyk (sendxy)
bool kwNextionMessage(const uint8_t* buf, int len) {
  if (len >= 5 && buf[0] == 0x66) { kwLinkSeen = millis(); return true; }     // sendme
  if (kwActive && ((len == 4 && buf[0] == 0x88) || (len == 6 && !buf[0] && !buf[1] && !buf[2]))) { kwNeedInit = true; return true; }   // wyswietlacz wystartowal
  if (len < 9 || (buf[0] != 0x67 && buf[0] != 0x68)) return false;
  kwLinkSeen = millis();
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
    if (e.type == KW_EV_NOELS) { if (kwActive && e.press) kwSay("Set SPINDLE to ELS"); continue; }      // JOG or Spindle Lock on BYPASS: the ELS does not hold the spindle
    if (e.type == KW_EV_PAUSE) {
      if (isOn && (mode == MODE_GCODE || mode == MODE_TAP || (isPassMode() && mode != MODE_ELLIPSE && mode != MODE_SLOT))) kwHold = true;
      else if (isOn && kwActive && isGearboxMode()) { setIsOnFromTask(false); kwFlush(); kwSay("Feed stopped. START feeds again"); }
      continue;
    }
    int c = e.key >= '0' && e.key <= '9' ? B_0 + (e.key - '0') : e.key == '*' ? B_BACKSPACE : e.key == '#' ? B_ON : e.key == 'A' ? 0
      : e.key == 'B' ? B_REVERSE : e.key == 'C' ? KW_MEASURED : B_MEASURE;
    if (kwKbdForward(c, e.press)) continue;
    if (kwActive) {
      if (isOn) { if (e.press) beep(); continue; }         // w trakcie pracy klawiatura nic nie zmienia; w pauzie M0 wpisuje sie nowe zera
      if (c == 0 || (c == B_REVERSE && (!isGearboxMode() || inNumpad))) { if (e.press) beep(); continue; }
      if (c == B_MEASURE) c = KW_DOT;                      // D to tylko kropka, jednostki sa w MENU
      if (c == B_BACKSPACE && !inNumpad) continue;
      if (c == KW_MEASURED && !inNumpad) { if (e.press) kwSay("Type the measured Ø, then C"); continue; }
    }
    if (c == B_ON && !inNumpad) continue;
    kwPushAction(c, e.press);
  }
}

static void kwJobSync();
static void kwThickFollow();
static void kwProgCheck();
void kwKeypadTick() {
  // E-STOP albo alarm serwa: program i cykl przerwane od razu, takze w pauzie M0
  if (kwIoBlocked() && kwLocked()) {
    kwEndNext = KW_END_ESTOP;
    if (kwPaused) { kwPaused = false; gcodeProgramCharIndex = 0; kwFinish(); }
    if (isOn) { setIsOnFromTask(false); kwFlush(); }
  }
  if (kwActive && isOn && isGearboxMode() && dupr != 0 && !kwManRunning()) {      // FEED dojechal do granicy maszyny
    Axis* a = getPitchAxis();
    int i = a == &z ? (dupr > 0 ? 0 : 1) : dupr < 0 ? 2 : -1;
    if (i >= 0 && kwLimHas(i) && a->pos == kwLimAt[i] - kwFrame(a)) { setIsOnFromTask(false); kwFlush(); String t = String("At the ") + kwLimName(i); kwSay(t.c_str()); }
  }
  static bool blocked = false;
  if (kwIoBlocked() && !blocked) kwPowerLost();          // naped osi bez zasilania: mogly sie przesunac
  blocked = kwIoBlocked();
  static unsigned long hitAt = 0;
  static int hit = 0;
  if (kwLimHit) { if (kwActive && (kwLimHit != hit || millis() - hitAt > 2000)) { hit = kwLimHit; String t = kwLimHit == 4 ? String(KW_CL_START) : kwLimHit > 4 ? String(kwLimHit == 5 ? "The X motor is off" : "The Z motor is off") : String("At the ") + kwLimName(kwLimHit - 1); kwSay(t.c_str()); hitAt = millis(); } kwLimHit = 0; }
  kwIoKeys();
  if (kwLatchOn) {                                       // the remembered place of the bar: what makes it worth nothing
    if (kwEstopText()) kwLatchDrop("the machine stopped");
    else if (isOn || kwPaused) kwLatchDrop(isOn ? "a cycle started" : "the tool changed");
    else if (x.originPos != kwLatchOrg) kwLatchDrop("X was set again");
    else if (x.disabled && !kwScale[0].on) kwLatchDrop("X may have moved");
  }
  if (kwToolIn && kwToolInGone()) kwToolIn = false;
  if (kwPaused && mode != MODE_GCODE) kwPaused = false;
  kwModeSync();
  kwManTick();
  kwJobSync();
  kwProgCheck();
  static unsigned long follow = 0;
  if (millis() - follow >= 20) { follow = millis(); kwThickFollow(); }
  if (kwKbdToPi && millis() - kwKbdLast > 30000) kwKbdToPi = false;
}

// ------------------------------------------------------------------ liczby dziesietne
static int kwNumFrac = -1;             // ile cyfr po kropce, -1 = bez kropki

bool kwNumDecimal() { return kwActive; }
int kwNumFracDigits() { return kwActive ? kwNumFrac : -1; }
void kwNumReset() { kwNumFrac = -1; }
bool kwNumDigit() {
  if (!inNumpad) kwNumFrac = -1;       // pierwsza cyfra nowej liczby
  if (kwActive && inNumpad && numpadIndex >= 7) return false;   // osma cyfra zaczelaby liczbe od nowa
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
// * na ostatniej cyfrze zamyka wpisywanie: pusta liczba to nie zero
bool kwNumEmpty() { return kwActive && numpadIndex == 0 && kwNumFrac < 0; }
static void kwNumClose() { resetNumpad(); inNumpad = false; }
static void kwNumDot() {
  if (isOn) return;
  if (!inNumpad) { numpadIndex = 0; inNumpad = true; kwNumFrac = 0; return; }
  if (kwNumFrac < 0) kwNumFrac = 0;
}
float kwNumValue() { return getNumpadResult() / pow(10.0, max(0, kwNumFrac)); }   // sama kropka = 0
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
  kwFlush();
  kwTyped[i] = typed; kwTypedDu[i] = du;
  Axis* a = i < 2 ? &z : &x;
  long steps = duToSteps(a, du) - a->originPos;
  if (i == 1 || i == 3) setLeftStop(a, steps); else setRightStop(a, steps);
  kwFlush();
}

// Wymiary musza miec sens: Ø do 250 mm, zewnetrzna srednica wieksza od wewnetrznej, Z od strony uchwytu wieksze od Z od konika.
// Wpisany poczatek, ktory klóci sie ze starym koncem, kasuje ten koniec; zly koniec jest odrzucany z komunikatem.
static char kwNote[96] = "";
static unsigned long kwNoteAt = 0;
static bool kwNoteDanger = false, kwNoteEstop = false;      // kwNoteEstop: it says the E-STOP is on, so it goes when the E-STOP does   
// Quiet: the screen asks "what would START say now?" without saying it (kwStartWhy): the sentence and its level are kept here
static void kwQuietPut(const char* t, char lvl) {          // the first thing that stops wins; a yellow one is kept until something stops
  if (kwQuietLvl == 'X' || kwQuietLvl == 'R' || (kwQuietLvl == 'W' && lvl == 'W')) return;
  snprintf(kwQuietText, sizeof(kwQuietText), "%s", t); kwQuietLvl = lvl;
}
static void kwSay(const char* t) {
  if (kwQuiet()) { kwQuietPut(t, 'X'); return; }
  snprintf(kwNote, sizeof(kwNote), "%s", t); kwNoteAt = millis(); kwNoteSpin = false; kwNoteDanger = false; kwNoteEstop = false; beepFlag = true;
}
static void kwHush() { kwNote[0] = 0; kwNoteDanger = false; kwNoteEstop = false; }
static void kwDanger(const char* t) { if (kwQuiet()) { kwQuietPut(t, 'R'); return; } kwSay(t); kwNoteDanger = true; }
static void kwWarn(const char* t) { if (kwQuiet()) { kwQuietPut(t, 'W'); return; } snprintf(kwNote, sizeof(kwNote), "%s", t); kwNoteAt = millis(); kwNoteSpin = false; kwNoteDanger = false; kwNoteEstop = false; }   // yellow, it goes on: no beep
// Table B (what START needs): the level of this condition for this kind of START. X refuses (grey), R refuses (the red band), W says it and goes on,
// + and - mean this condition does not matter here. A level the table does not know refuses: fail safe. own = a sentence with the numbers in it.
static bool kwCond(int cond, int kind, const char* own) {
  const char* c = KW_MX_START[cond][kind];
  struct Later { int cond; ~Later() { if (cond == KW_C_ESTOP && !kwQuiet()) kwNoteEstop = true; } } later = {cond};
  if (kwQuiet() && (c[0] == 'X' || c[0] == 'R')) kwQuietCond = cond;
  const char* t = own && own[0] ? own : c[1] == ' ' ? c + 2 : "Not now";
  switch (c[0]) {
    case '+': case '-': return false;
    case 'W': kwWarn(t); return false;
    case 'R': kwDanger(t); return true;
    default: kwSay(t); return true;
  }
}
// While it works or waits (kwLocked) the function is refused with the sentence of the table; never silent
static bool kwLockedBy(int fn) { if (!kwLocked()) return false; if (!kwBusy(fn)) kwSay("Press STOP first"); return true; }
// The state of the machine, the columns of table A
static int kwStageNow() {
  if (kwEstopText()) return KW_ST_ESTOP;
  if (kwPaused) return KW_ST_M0;
  if (kwManRunning()) return KW_ST_FEED;
  if (!isOn) return KW_ST_STILL;
  if (kwHold) return KW_ST_HELD;
  return mode == MODE_TAP ? KW_ST_TAP : mode == MODE_GCODE ? KW_ST_PROGRAM : KW_ST_CYCLE;
}
// Table A (what works when): true = this function is not for this state; the sentence of the table is said. Fail safe: a cell that is not known refuses.
static bool kwBusy(int fn) {
  const char* c = KW_MX_FN[fn][kwStageNow()];
  if (c[0] == '+' || c[0] == 'W') { if (c[0] == 'W') kwWarn(c + 2); return false; }
  kwSay(c[0] == 'X' && c[1] == ' ' ? c + 2 : "Not now");
  return true;
}          // nastepna czynnosc operatora: komunikat o poprzedniej znika
void kwOriginSet(int axis) {
  kwZeroOk[axis] = true;
  if (axis == 0) { kwZeroSkip = false; kwLatchDrop("X was set again"); }
  kwWayGone = NULL;
  if (axis == 1 && kwAwayOn) kwAwayZNew = true;
  bool still = kwAwayOn && kwAwayStill;
  for (int i = axis == 0 ? 2 : 0, n = 0; n < 2; n++, i++) {
    Axis* a = i < 2 ? &z : &x;
    bool set = i == 1 || i == 3 ? a->leftStop != LONG_MAX : a->rightStop != LONG_MIN;
    if (set && kwTyped[i]) kwSetStopDu(i, kwTypedDu[i]);
  }
  if (still) kwStillSig = kwStillSigNow();               // metal jedzie z czescia, a wymiary za nowym zerem
}
static bool kwSizeOk(int i, long du) { return i < 2 ? labs(du) <= 6000000 : labs(du) <= KW_MAX_DIA_DU / 2; }
// Noz pracuje po stronie operatora: X jest ujemne, a rosnie do osi. Planowac mozna do 2 mm za os.
static bool kwPairOk(int i, long du, long other) {          // 0 Z prawy, 1 Z lewy, 2 X na zewnatrz, 3 X do osi
  return i == 1 || i == 3 ? du > other : du < other;
}
static bool kwOtherStop(const KwUiState& s, int i, long* du) {
  const KwAxisView& a = i < 2 ? s.z : s.x;
  bool isA = (i ^ 1) == 1 || (i ^ 1) == 3;
  *du = isA ? a.stopADu : a.stopBDu;
  return isA ? a.hasStopA : a.hasStopB;
}
static void kwClearStop(int i);
static long kwThickDu = -1;            // TAPER: Ø drugiego konca, zob. kwThickFollow()
static bool kwTryStop(int i, long du, bool typed = true) {
  kwFlush();
  if (!kwSizeOk(i, du)) { kwSay(i < 2 ? "Z is outside the lathe" : "Ø 250 is the maximum"); return false; }
  if (i >= 2 && du > (i == 2 ? 0 : 20000)) { kwSay("X is past the centre. Set X first: Measured Ø"); return false; }
  KwUiState s = kwNow();
  long o;
  if (kwOtherStop(s, i, &o) && !kwPairOk(i, du, o)) {
    int ro[4];
    kwCycleFields(s, ro);
    bool start = kwPassMode(mode) ? ro[0] == i + 1 || ro[2] == i + 1 : i == 0 || i == 2;
    if (start) kwClearStop(i ^ 1);
    else {
      bool more = i < 2 ? i == 1 : i == 2;      // Ø: na zewnatrz = wieksza
      char t[96];
      snprintf(t, sizeof(t), "%s: %s than %s", kwFieldName(s, i + 1), more ? "more" : "less", kwFieldName(s, (i ^ 1) + 1));
      kwSay(t);
      return false;
    }
  }
  if (i == 1) kwThickDu = -1;
  kwJobNew();
  kwSetStopDu(i, du, typed);
  return true;
}

static void kwClearStop(int i) {
  kwFlush();
  kwJobNew();
  Axis* a = i < 2 ? &z : &x;
  if (i == 1 || i == 3) setLeftStop(a, LONG_MAX); else setRightStop(a, LONG_MIN);
  kwFlush();
}

// Kazda robota pamieta swoje wymiary, posuw, przejscia, gwint i stozek: osobno kazdy tryb, a w TURN, TAPER, THREAD i GROOVE takze
// osobno zewnatrz i wewnatrz. Wchodzac pierwszy raz bierze tylko naroznik startowy (Ø i Z tam, gdzie zaczyna sie material);
// konce sa zawsze do ustawienia, wiec FACE nie rusza z koncem Z po TURN, a BORE z wymiarami walka.
// Wymiar wpisany pamieta liczbe, wymiar z SET HERE miejsce (w krokach globalnych, zeby nowe zero go nie ruszylo).
struct KwJob { bool used, has[4], typed[4], left, ratioSet, sharp; long at[4], dupr; int passes, pick, starts; float cone; long thick, len; };
static KwJob kwJobs[28];                    // 0..12 tryb, 13..25 wewnatrz, 26 CUTOFF, 27 TAP (nastawy obrotow w kwTapSet)
static int kwJobAt = -1;
static bool kwLastIn[14] = {};
static bool kwTwoSides(int m) { return m == MODE_TURN || m == MODE_CONE || m == MODE_THREAD || m == MODE_CUT; }
static bool kwInsideNow() { return mode == MODE_CUT ? dupr < 0 : kwTwoSides(mode) && !auxForward; }
static int kwJobSlot(int m, bool inside, bool cutoff) { return m == MODE_TAP ? 27 : m < 0 || m > 12 ? -1 : cutoff && m == MODE_CUT ? 26 : m + (inside && kwTwoSides(m) ? 13 : 0); }
static int kwJobMode(int slot) { return slot == 27 ? MODE_TAP : slot == 26 ? MODE_CUT : slot % 13; }
static void kwJobSave() {
  if (kwJobAt < 0) return;
  KwJob& j = kwJobs[kwJobAt];
  j.used = true; j.dupr = dupr; j.passes = kwOncePasses ? kwOncePasses : turnPasses; j.pick = kwPickIdx; j.left = kwPickLeft;
  j.starts = starts; j.cone = coneRatio; j.ratioSet = kwRatioSet; j.thick = kwThickDu; j.len = kwCutLenDu; j.sharp = kwSharp;
  for (int i = 0; i < 4; i++) {
    Axis* a = i < 2 ? &z : &x;
    long st = i == 1 || i == 3 ? a->leftStop : a->rightStop;
    j.has[i] = st != LONG_MAX && st != LONG_MIN;
    j.typed[i] = kwTyped[i];
    j.at[i] = !j.has[i] ? 0 : kwTyped[i] ? kwTypedDu[i] : st + kwFrame(a);
  }
}
static void kwJobStop(int i, const KwJob& j) {
  if (!j.has[i]) { kwClearStop(i); return; }
  if (j.typed[i]) { kwSetStopDu(i, j.at[i], true); return; }
  Axis* a = i < 2 ? &z : &x;
  kwSetStopDu(i, stepsToDu(a, j.at[i] - kwFrame(a) + a->originPos), false);
}
// Przejdz do roboty: tryb i strona. fresh = bez jej starych wymiarow (nowy gwint z tabeli, walek pod gwint): zostaje start Z.
static void kwApplyThread(int idx);
static void kwGoJob(int m, bool inside, bool fresh = false, bool cutoff = false) {
  kwFlush();
  int to = kwJobSlot(m, inside, cutoff), from = kwJobAt;
  if (to < 0 || (to == from && mode == m)) return;
  kwJobNew();
  kwStillDu = 0;
  kwGrooveZ = false;
  if (kwAwayOn) { kwAwayForget(NULL); kwSay("The way back is gone: another job"); }
  if (from == kwJobSlot(mode, kwInsideNow(), kwCutoff)) kwJobSave();
  kwJobAt = to;
  kwLastIn[m] = to >= 13 && to < 26;
  if (mode != m) { setModeFromTask(m); kwFlush(); }
  setupIndex = 0;
  kwCutoff = to == 26;
  const KwJob& j = kwJobs[to];
  bool pass = kwPassMode(m);
  KwJob f = {};
  if (from >= 0 && kwPassMode(kwJobMode(from)) && pass) {
    f = kwJobs[from];
    f.has[1] = false; f.has[inside ? 2 : 3] = false;                       // konce zawsze od nowa
    if (m == MODE_THREAD || kwJobMode(from) == MODE_THREAD || (from >= 13 && from < 26) != (to >= 13 && to < 26)) f.has[2] = f.has[3] = false;   // Ø gwintu albo drugiej strony
  }
  if (kwTwoSides(m) && m != MODE_CUT) auxForward = !inside;
  else if (!j.used) auxForward = true;
  if (j.used && !fresh) {
    for (int i = 0; i < 4; i++) kwJobStop(i, j);
    kwThickDu = j.thick; kwCutLenDu = j.len; turnPasses = j.passes; kwPickIdx = j.pick; kwPickLeft = j.left; kwRatioSet = j.ratioSet;
    setDupr(j.dupr); setConeRatio(j.cone); setStarts(j.starts);
    if (m == MODE_THREAD && j.pick >= KW_PICK_FEEDS && j.sharp != kwSharp) { kwFlush(); kwApplyThread(j.pick); }   // w miedzyczasie inna plytka
  } else {
    for (int i = 0; i < 4; i++) kwJobStop(i, f);
    kwThickDu = kwCutLenDu = -1;
    if (to == 26) kwSetStopDu(3, 0);                                       // odciecie: do osi
    if (m == MODE_THREAD) kwPickIdx = -1;
    if (m == MODE_CONE) kwRatioSet = false;
    if (pass) turnPasses = m == MODE_CUT ? 5 : 3;
    if (m == MODE_TAP) { kwPickIdx = -1; kwPickLeft = false; }
    setDupr(m == MODE_TAP ? 0 : m == MODE_CUT ? (inside ? -400 : 400) : 1000);                 // rowek i przecinak: 0,04 mm/obr, reszta 0,1
    setStarts(1);
  }
  kwFlush();
}

// ------------------------------------------------------------------ MANUAL: FEED Z, FEED X i THREAD, jeden ogranicznik na os
// Posuw Z, posuw X i gwint (skok, prawy / lewy, zewnatrz / wewnatrz) sa pamietane osobno, takze po wylaczeniu (Preferences jak granice).
// Jedzie tryb FEED (Z i gwint) albo FEED X: os idzie za wrzecionem, wiec gwint wraca tym samym zwojem, gdy wrzeciono staje i rusza w druga
// strone. Ogranicznik to jedno miejsce: jazda do niego z kazdej strony konczy sie w nim, odjazd jest wolny, joystick go nie widzi.
// Ogranicznik trzyma MIEJSCE (krok maszyny + kwFrame), wiec nowe zero go nie rusza, jak wymiar z SET HERE.
// Nitka: pierwszy START THREAD zapamietuje kat wrzeciona i miejsce Z (hx*). Nastepny, skadkolwiek, czeka na kat tej samej nitki (najwyzej
// obrot) i jedzie po niej. Liczy sie zawsze od pierwszego miejsca, a kat modulo obrot, wiec bledy sie nie zbieraja, a dlugi postoj nic nie
// zmienia. Nowa nitka: inny gwint, skok, strona, reka, NEW THREAD, NEW PART, E-STOP, alarm, silnik Z wylaczony, wlaczenie zasilania.
#define KW_PREF_MFZ "kwMFz"
#define KW_PREF_MFX "kwMFx"
#define KW_PREF_MPT "kwMPt"
#define KW_PREF_MLF "kwMLf"
#define KW_PREF_MIN "kwMIn"
#define KW_PREF_MPK "kwMPk"
struct KwManState {
  char sel = 'z';                    // z, x albo t (gwint)
  long fz = 1000, fx = 500, pitch = 15000;   // 0,1 um na obrot: 0,1 / 0,05 / 1,5 mm
  bool left = false, inside = false;
  int pick = -1, dir = 1;            // dir: ostatni kierunek, Z do uchwytu i X do osi = 1
  bool has[2] = {false, false};      // ogranicznik 0 X, 1 Z
  long at[2] = {0, 0};               // pos + kwFrame
  int side[2] = {0, 0};              // z ktorej strony noz dojechal do ogranicznika (0 = nie wiadomo, wtedy wolno w obie)
  bool run = false, thread = false, bound = false;
  bool nut = false;                  // ten bieg Z jedzie z "uzywam half nut"
  bool proved = false, stand = false;   // linial nadazyl za silnikiem w tym biegu (dopiero wtedy granice i ogranicznik z linialu); linial stoi, a silnik jedzie
  long p0 = 0, s0 = 0, mP = 0, mS = 0;  // silnik i linial na starcie biegu; znacznik, od ktorego liczy sie "stoi"
  char ax = 'z';
  int boundDir = 0, moveDir = 0, seen = -1;
  long lastPos = 0, mirror = 0;
  bool hx = false, wait = false;     // hx: jest zapamietana nitka; wait: START czeka na jej kat
  long hxAng = 0, hxZ = 0, hxPitch = 0;      // kat 0..ENCODER_STEPS_INT - 1, miejsce Z (pos + kwFrame), skok ze znakiem reki
  double phase = 0;                  // wait: ile impulsow za nitka, 0..ENCODER_STEPS_INT
  float frac = 0;                    // ulamek kroku miedzy miejscem startu a nitka
};
static KwManState kwMan;
static bool kwManRunning() { return kwMan.run && isOn; }
// half nut ("uzywam"): nakretka moze byc odpieta, sruba kreci sie dalej. Z linialem miejsce Z, granica uchwytu i ogranicznik ida z linialu;
// bez linialu Z jest niepewne, a granicy i ogranicznika nie ma (ekran mowi to wprost). Pilnuje tego ten bieg, nie ruch joystickiem.
static bool kwNutRun() { return kwMan.nut && kwMan.run && isOn; }
// granice Z i ogranicznik z linialu, nie z silnika: dopiero gdy linial w tym biegu poszedl za silnikiem (kwManTick). Bez linialu Z nie ma granicy.
static bool kwNutFree() { return kwNutRun() && (kwMan.proved || !kwScale[1].on); }
static bool kwNutShown() { return kwScaleNut && kwScale[1].on && kwManual(); }
static bool kwNutFits() { long p = kwMan.pitch; return p > 0 && lround(z.screwPitch) % p == 0; }   // gwint wchodzi w skok sruby bez reszty: nakretke wolno odpiac
static long kwScaleLsb(int i) { return max(1L, (long) ceil(kwScalePerMm(kwScaleAxis(i)) / kwScale[i].perMm)); }     // kroki silnika na jeden impuls linialu
// miejsce osi w krokach pos: Z z linialem i half nut liczy sie z linialu, reszta z silnika
static long kwManAt(int i) { return i == 1 && kwScaleNut && kwScale[1].on ? kwScaleAt(1) - kwFrame(&z) : (i ? &z : &x)->pos; }
static long kwManTol(int i) { return i == 1 && kwScaleNut && kwScale[1].on ? kwScaleLsb(1) : 0; }
static bool kwManThreadRun() { return kwMan.run && kwMan.thread; }
static bool kwManThreadKept() { return kwMan.hx && kwMan.sel == 't'; }      // Z trzyma, dopoki jest nitka do powtorzenia
static void kwManNew() { kwMan.hx = false; }
// inny gwint = nowa nitka; ten sam wybrany jeszcze raz niczego nie zmienia
static void kwManSetThread(long pitch, bool left, bool inside, int pick) {
  if (pitch != kwMan.pitch || left != kwMan.left || inside != kwMan.inside || pick != kwMan.pick) kwManNew();
  kwMan.pitch = pitch; kwMan.left = left; kwMan.inside = inside; kwMan.pick = pick;
}
// Kat wrzeciona, za ktorym jada osie (luz enkodera odjety), niezalezny od zer: spindlePosGlobal + kwSpinLag
static int kwSpinLag = 0;
static double kwManPer() { return (double) z.screwPitch * ENCODER_STEPS_INT / z.motorSteps / dupr; }     // impulsow na krok Z, ze znakiem
static void kwManGo(double r) {                    // wrzeciono jest r impulsow za nitka w miejscu, w ktorym stoi Z (pos = 0)
  kwMan.wait = false; kwMan.frac = r / kwManPer();
  spindlePosSync = 0; spindlePosAvg = 0; spindlePos = -kwSpinLag;
}
bool kwSpinMoved(int delta) {
  int was = kwSpinLag;
  kwSpinLag = min(ENCODER_BACKLASH, max(0, was - delta));
  if (!kwMan.wait) return false;
  if (spindlePosSync == 0) { kwMan.wait = false; return false; }                 // STOP w czasie czekania
  kwMan.phase += delta + kwSpinLag - was;
  if (kwMan.phase >= ENCODER_STEPS_INT) kwManGo(kwMan.phase - ENCODER_STEPS_INT);
  else if (kwMan.phase < 1) kwManGo(kwMan.phase);                                // wstecz tez
  else spindlePosSync = (int) kwMan.phase;
  return true;
}
// setIsOnFromLoop(): zaraz po markOrigin(), w petli ruchu
static void kwManThreadOn() {
  kwMan.wait = false; kwMan.frac = 0;
  if (!kwManThreadRun()) return;
  long ang = spindleModulo(spindlePosGlobal + kwSpinLag), at = z.pos + kwFrame(&z);
  if (!kwMan.hx || kwMan.hxPitch != dupr) {
    kwMan.hxAng = ang; kwMan.hxZ = at; kwMan.hxPitch = dupr; kwMan.hx = true;
    kwManGo(0);
    return;
  }
  double p = fmod(ang - kwMan.hxAng - (at - kwMan.hxZ) * kwManPer(), ENCODER_STEPS_INT);
  if (p < 0) p += ENCODER_STEPS_INT;
  if (p < 1) { kwManGo(p); return; }
  kwMan.phase = p; spindlePosSync = (int) p; kwMan.wait = true;
}
long kwGearPos(Axis* a) {
  if (!kwManThreadRun() || a != &z) return posFromSpindle(a, spindlePosAvg, true);
  long to = lroundf(spindlePosAvg * a->motorSteps / a->screwPitch / ENCODER_STEPS_FLOAT * dupr + kwMan.frac);
  return min(a->leftStop, max(a->rightStop, to));
}
static long kwManClamp(char sel, long du) { long hi = sel == 'x' ? 3000 : 5000; return du < 100 ? 100 : du > hi ? hi : du; }
static void kwManSave() {
  Preferences pref;
  pref.begin(PREF_NAMESPACE);
  pref.putLong(KW_PREF_MFZ, kwMan.fz); pref.putLong(KW_PREF_MFX, kwMan.fx); pref.putLong(KW_PREF_MPT, kwMan.pitch);
  pref.putBool(KW_PREF_MLF, kwMan.left); pref.putBool(KW_PREF_MIN, kwMan.inside); pref.putInt(KW_PREF_MPK, kwMan.pick);
  pref.end();
}
static void kwManLoad(Preferences& pref) {
  kwMan.fz = kwManClamp('z', pref.getLong(KW_PREF_MFZ, 1000));
  kwMan.fx = kwManClamp('x', pref.getLong(KW_PREF_MFX, 500));
  long p = pref.getLong(KW_PREF_MPT, 15000);
  kwMan.pitch = p < 2500 || p > 60000 ? 15000 : p;
  kwMan.left = pref.getBool(KW_PREF_MLF, false);
  kwMan.inside = pref.getBool(KW_PREF_MIN, false);
  int k = pref.getInt(KW_PREF_MPK, -1);
  kwMan.pick = k >= KW_PICK_FEEDS && k < KW_PICK_COUNT ? k : -1;
}
static long kwManF(char sel) { return sel == 'x' ? kwMan.fx : kwMan.fz; }
// to, co stoi na starym ekranie FEED, gdy nic nie jedzie: posuw ze znakiem kierunku, w gwincie skok ze znakiem reki
static long kwManDupr() { return kwMan.sel == 't' ? (kwMan.left ? -kwMan.pitch : kwMan.pitch) : kwMan.dir * kwManF(kwMan.sel); }
static void kwManPush() {
  kwMan.mirror = kwManDupr();
  setDupr(kwMan.mirror);
  if (starts != 1) setStarts(1);
  kwFlush();
}
// Stare ograniczniki FEED nie obowiazuja w MANUAL: joystick jest wolny, a ogranicznik jedzie tylko w pracy
static void kwManFree() {
  setLeftStop(&x, LONG_MAX); setRightStop(&x, LONG_MIN);
  setLeftStop(&z, LONG_MAX); setRightStop(&z, LONG_MIN);
  kwFlush();
  for (int i = 0; i < 4; i++) kwTyped[i] = false;
}
static void kwManChoose(char sel) {
  kwMan.sel = sel;
  int m = sel == 'x' ? MODE_XGEAR : MODE_NORMAL;
  if (mode != m) kwGoJob(m, false);
  kwMan.seen = mode;
  kwManFree();
  kwManPush();
}
// tryb FEED / FEED X zmienil ktos inny (dzwignia, stary ekran, setup z Pi): wybor osi idzie za nim
static void kwManSyncMode() {
  kwMan.seen = mode;
  if (mode == MODE_XGEAR) kwMan.sel = 'x'; else if (kwMan.sel == 'x') kwMan.sel = 'z';
  kwManFree();
  kwManPush();
}
static long kwManStopDu(int i) { Axis* a = i ? &z : &x; return stepsToDu(a, kwMan.at[i] - kwFrame(a) + a->originPos); }
static void kwManPick(int idx, bool leftHand) {
  const KwPick& p = kwPicks[idx];
  if (isOn) { beep(); return; }
  if (p.diaDu == 0) {                        // posuw z listy: do wybranej osi Z albo X
    char sel = kwMan.sel == 'x' ? 'x' : 'z';
    if (kwMan.sel == 't') kwManChoose('z');
    (sel == 'x' ? kwMan.fx : kwMan.fz) = kwManClamp(sel, p.du);
  } else {
    if (p.du < 2500 || p.du > 60000) { kwSay("Pitch: 0.25 to 6 mm"); return; }
    kwManSetThread(p.du, leftHand, kwMan.inside, idx);
    kwManChoose('t');
  }
  kwManPush();
  kwManSave();
}
static void kwManInside(bool in) { if (isOn) { beep(); return; } kwManSetThread(kwMan.pitch, kwMan.left, in, kwMan.pick); kwManSave(); }
// dzwignia: tryb zmienia sie tylko wtedy, gdy nic nie jedzie i nic nie czeka
static void kwModeSync() {
  if (!kwMdOn()) { kwMdNow = 0; return; }
  int want = kwIoGet().manual ? 1 : 2;
  if (want == kwMdNow || kwLocked() || kwNextPending()) return;
  bool first = kwMdNow == 0;
  kwMdNow = want;
  kwGuideDrop();
  kwNumClose();
  kwMdMove = true;
  if (want == 1) {
    kwMdJobMode = mode; kwMdJobIn = kwInsideNow(); kwMdJobCut = kwCutoff;
    kwMan.seen = -1;
    if (mode > 1) kwGoJob(MODE_NORMAL, false);
  } else if (!first && mode < 2) {
    bool has = kwMdJobMode > 1;
    kwGoJob(has ? kwMdJobMode : MODE_TURN, has ? kwMdJobIn : false, false, has ? kwMdJobCut : false);
  }
  kwMdMove = false;
}
// ogranicznik silnika za linialem staje o tyle przed celem (0,02 mm), zeby hamowanie nie wyniosło suportu za granice; bieg konczy sie, gdy linial jest w tym zapasie
static long kwNutLead() { return labs(duToSteps(&z, 200)); }
// half nut z linialem: linial najpierw musi pokazac, ze zyje. true = bieg zatrzymany (blad linialu)
static bool kwNutWatch() {
  const long half = labs(duToSteps(&z, 5000)), tol = labs(duToSteps(&z, kwScaleLimDu)), two = labs(duToSteps(&z, 20000)), q = labs(duToSteps(&z, 2500));
  const long P = kwPlace(&z), sp = kwScaleAt(1), dm = P - kwMan.p0, ds = sp - kwMan.s0;       // miejsca w maszynie: START przesuwa pos (markOrigin), miejsce zostaje
  if (labs(sp - kwMan.mS) >= q) { kwMan.mS = sp; kwMan.mP = P; kwMan.stand = false; }       // linial idzie: znacznik leci za nim
  else if (labs(P - kwMan.mP) > two) kwMan.stand = true;                                    // silnik przejechal ponad 2 mm, linial stoi
  if (!kwMan.proved) {
    const char* bad = NULL;
    if (labs(dm) >= half && (int64_t) ds * dm < 0 && labs(ds) > q) bad = "Z scale counts the wrong way: check its direction";
    else if (labs(ds) > labs(dm) + tol) bad = "Z scale counts more than the motor moved: check its setting";
    if (bad) { kwScaleHalt(&z, bad); kwMan.stand = false; return true; }
    if (labs(dm) >= half && labs(ds) >= half && (int64_t) ds * dm > 0 && labs(ds - dm) <= tol * 2 / 5) kwMan.proved = true;      // dowod: 0,4 granicy, jak przy ruszaniu suportu
  }
  if (kwMan.proved) {                       // ogranicznik silnika idzie za linialem: dokad silnik, gdy linial pojedzie razem z nim
    const int D = kwMan.moveDir > 0 ? 1 : -1;
    long hi = LONG_MAX, lo = LONG_MIN;
    if (D > 0) { if (kwLimHas(0)) hi = min(hi, z.pos + (kwLimAt[0] - sp) - kwNutLead()); if (kwMan.bound && kwMan.boundDir > 0) hi = min(hi, z.pos + (kwMan.at[1] - sp) - kwNutLead()); }
    else { if (kwLimHas(1)) lo = max(lo, z.pos + (kwLimAt[1] - sp) + kwNutLead()); if (kwMan.bound && kwMan.boundDir < 0) lo = max(lo, z.pos + (kwMan.at[1] - sp) + kwNutLead()); }
    long curHi = z.nextLeftStopFlag ? z.nextLeftStop : z.leftStop, curLo = z.nextRightStopFlag ? z.nextRightStop : z.rightStop;
    if (hi != curHi) setLeftStop(&z, hi);
    if (lo != curLo) setRightStop(&z, lo);
  }
  return false;
}
static void kwManTick() {
  if (!kwManual()) { kwMan.run = false; return; }
  for (int i = 0; i < 2; i++) { Axis* a = i ? &z : &x; if (kwMan.has[i] && labs(kwManAt(i) - (kwMan.at[i] - kwFrame(a))) > kwManTol(i)) kwMan.side[i] = 0; }
  if (kwMan.run) {
    if (!isOn) { kwMan.run = false; kwMan.nut = false; kwMan.proved = kwMan.stand = false; kwManFree(); kwManPush(); return; }
    Axis* a = kwMan.ax == 'x' ? &x : &z;
    if (kwMan.lastPos == LONG_MIN) kwMan.lastPos = a->pos;
    else if (a->pos != kwMan.lastPos) { kwMan.moveDir = a->pos > kwMan.lastPos ? 1 : -1; kwMan.lastPos = a->pos; }
    if (kwMan.nut) {                        // half nut
      if (!kwScale[1].on) return;           // bez linialu nie ma granicy ani ogranicznika
      if (kwNutWatch()) return;
      if (kwMan.proved) {                   // linial zyje: stop i granice z jego miejsca
        long sp = kwScaleAt(1) - kwFrame(&z);
        if (kwMan.bound && (sp + kwMan.boundDir * kwNutLead() - (kwMan.at[1] - kwFrame(&z))) * kwMan.boundDir >= 0) {
          kwMan.side[1] = kwMan.boundDir;
          setIsOnFromTask(false); kwFlush(); kwSay("At the stop");
          return;
        }
        int lz = kwMan.moveDir > 0 ? 0 : 1;
        if (kwLimHas(lz) && (sp + (lz ? -1 : 1) * kwNutLead() - (kwLimAt[lz] - kwFrame(&z))) * (lz ? -1 : 1) >= 0) {
          setIsOnFromTask(false); kwFlush();
          String t = String("At the ") + kwLimName(lz);
          kwSay(t.c_str());
        }
        return;
      }                                     // jeszcze nie dowiodl: stop i granica po miejscu silnika, jak bez ustawienia
    }
    if (kwMan.bound && a->pos == (kwMan.boundDir > 0 ? a->leftStop : a->rightStop)) {
      kwMan.side[a == &z] = kwMan.boundDir;
      setIsOnFromTask(false); kwFlush(); kwSay("At the stop");
      return;
    }
    int li = a == &z ? (kwMan.moveDir > 0 ? 0 : 1) : kwMan.moveDir < 0 ? 2 : -1;
    if (li >= 0 && kwLimHas(li) && a->pos == kwLimAt[li] - kwFrame(a)) {
      setIsOnFromTask(false); kwFlush();
      String t = String("At the ") + kwLimName(li);
      kwSay(t.c_str());
    }
    return;
  }
  if (isOn || mode > 1) return;
  if (mode != kwMan.seen) {                  // tryb zmienil dzwignia albo stary ekran
    kwManSyncMode();
  } else if (kwMan.sel != 't') {              // posuw albo kierunek zmieniony ze starego ekranu (+, -, wpisany, B)
    long cur = nextDuprFlag ? nextDupr : dupr;
    if (cur != kwMan.mirror && cur != 0) {
      long f = kwManClamp(kwMan.sel, labs(cur));
      kwMan.dir = cur < 0 ? -1 : 1;
      (kwMan.sel == 'x' ? kwMan.fx : kwMan.fz) = f;
      kwMan.mirror = kwMan.dir * f;
      if (kwMan.mirror != cur) setDupr(kwMan.mirror);
      kwManSave();
    }
  }
}
// START osi albo gwintu na maszynie. Odmowy sa przed jakakolwiek zmiana.
static bool kwManStart(char ax, int d) {
  const char* w = kwMdWord(0);
  if (w) { kwSay(w); return true; }
  if (!kwManual()) return false;
  const int kind = ax == 't' ? KW_KIND_THREAD : KW_KIND_FEED;
  if (kwIoBlocked()) { kwCond(KW_C_ESTOP, kind, kwEstopText()); return true; }
  if (isOn) { kwSay(KW_MX_FN[KW_FN_START][KW_ST_FEED] + 2); return true; }
  if (kwPaused) { kwSay("The program waits: START goes on with it"); return true; }
  if (ax != 'x' && kwCarLock()) { kwSay(KW_CL_START); return true; }
  if (kwSpinOff()) { if (kwCond(kwIoGet().spin.lock ? KW_C_LOCK : KW_C_PERMIT, kind, kwSpinHint())) { kwNoteSpin = true; return true; } }
  int S = kwSpinRun.runDir() < 0 ? -1 : 1;
  if (S < 0) kwCond(KW_C_DIR, kind);         // yellow: the tool goes the other way
  if (ax == 't') {
    int mx = (int) min(9999.0, z.speedManualMove * (double) z.screwPitch / z.motorSteps * 60 / kwMan.pitch);
    if (getApproxRpm() > mx) { char t[64]; snprintf(t, sizeof(t), "Too fast: %d rpm at most for this pitch", mx / 10 * 10); if (kwCond(KW_C_RPM, kind, t)) return true; }
  }
  int D = ax == 't' ? S * (kwMan.left ? -1 : 1) : d;
  int i = ax == 'x' ? 0 : 1;
  Axis* a = i ? &z : &x;
  if (kwScaleOn(a) && a->disabled) { kwSay(i ? "The Z motor is off" : "The X motor is off"); return true; }
  if (!kwAxisTake(a)) { beep(); return true; }
  long at = kwMan.at[i] - kwFrame(a);
  const bool nut = i == 1 && kwScaleNut, noStop = nut && !kwScale[1].on;      // half nut bez linialu: Z niepewne, ogranicznika nie ma
  const long cur = kwManAt(i);
  bool onStop = kwMan.has[i] && !noStop && labs(at - cur) <= kwManTol(i);
  if (onStop && kwMan.side[i] == D) { kwSay("At the stop. Clear it or go back"); return true; }
  kwManChoose(ax == 't' ? 't' : ax);
  long v = ax == 't' ? (kwMan.left ? -kwMan.pitch : kwMan.pitch) : D * S * kwManF(ax);
  kwMan.dir = D;
  kwMan.bound = kwMan.has[i] && !noStop && !onStop && (int64_t) (at - (nut ? a->pos : cur)) * D > 0;      // do dowodu linialu: po miejscu silnika, jak bez ustawienia
  kwMan.boundDir = D;
  kwMan.nut = nut; kwMan.proved = kwMan.stand = false;
  kwMan.p0 = kwMan.mP = kwPlace(&z); kwMan.s0 = kwMan.mS = kwScale[1].on ? kwScaleAt(1) : 0;      // miejsca w maszynie
  setLeftStop(a, kwMan.bound && D > 0 ? at : LONG_MAX);
  setRightStop(a, kwMan.bound && D < 0 ? at : LONG_MIN);
  setDupr(v);
  kwFlush();
  kwMan.run = true; kwMan.ax = ax == 'x' ? 'x' : 'z'; kwMan.thread = ax == 't';
  kwMan.lastPos = LONG_MIN; kwMan.moveDir = D; kwMan.side[i] = onStop ? kwMan.side[i] : 0;
  setIsOnFromTask(true);
  kwFlush();
  kwManSave();
  return true;
}
// which column of table B: what is going to start
static int kwKindNow() {
  if (mode == MODE_TAP) return KW_KIND_TAP;
  if (mode == MODE_GCODE) return KW_KIND_PROGRAM;
  if (kwManual()) return kwMan.sel == 't' ? KW_KIND_THREAD : KW_KIND_FEED;
  return isPassMode() ? KW_KIND_CYCLE : KW_KIND_FEED;
}
// zielony START: ta sama os i ten sam kierunek, co ostatnio; na stojacej maszynie
bool kwManualStart() {
  if (!kwManual() || isOn || kwPaused) return false;
  kwManStart(kwMan.sel, kwMan.dir);
  return true;
}
static bool kwManCode(int c) { return c == KW_MAN_CLEAR_X || c == KW_MAN_CLEAR_Z || c == KW_MAN_RIGHT || c == KW_MAN_LEFT || c == KW_MAN_OUTSIDE || (c >= KW_MAN_INSIDE && c <= KW_MAN_STOP_Z) || c == KW_MAN_STOP_ZNEG || (c > KW_MAN_SET && c <= KW_MAN_NEW); }
static void kwManFeedKey(int c) {          // wpisana liczba, + i -: posuw osi albo skok gwintu
  bool t = kwMan.sel == 't';
  if (c == KW_MAN_FEED) {
    if (!inNumpad) { beep(); return; }
    long du = kwNumDu();
    kwNumClose();
    if (t) {
      if (isOn) { beep(); return; }
      if (du < 2500 || du > 60000) { kwSay("Pitch: 0.25 to 6 mm"); return; }
      kwManSetThread(du, kwMan.left, kwMan.inside, -1);
    } else {
      long f = kwManClamp(kwMan.sel, du);
      if (f != du) { kwSay(kwMan.sel == 'x' ? "Feed X: 0.01 to 0.3 mm per turn" : "Feed Z: 0.01 to 0.5 mm per turn"); return; }
      (kwMan.sel == 'x' ? kwMan.fx : kwMan.fz) = f;
    }
  } else {
    if (t) { beep(); return; }
    long f = kwManClamp(kwMan.sel, kwManF(kwMan.sel) + (c == KW_MAN_PLUS ? 100 : -100));
    (kwMan.sel == 'x' ? kwMan.fx : kwMan.fz) = f;
  }
  kwManSave();
  if (isOn) { setDupr((dupr < 0 ? -1 : 1) * kwManF(kwMan.sel)); kwFlush(); } else kwManPush();   // w pracy posuw zmienia sie od razu
}
static void kwManSetFeed(int n) {          // suwak i FINE / NORMAL / ROUGH: posuw wybranej osi, n setnych mm na obrot
  if (kwMan.sel == 't') { beep(); return; }
  (kwMan.sel == 'x' ? kwMan.fx : kwMan.fz) = kwManClamp(kwMan.sel, n * 100L);
  kwManSave();
  if (isOn) { setDupr((dupr < 0 ? -1 : 1) * kwManF(kwMan.sel)); kwFlush(); } else kwManPush();
}
static void kwManStopSet(int i, bool typed, bool neg) {
  if (isOn) { beep(); return; }
  if (i == 1 && kwScaleNut && !kwScale[1].on) { kwSay("Z is not measured: no stop point"); return; }
  Axis* a = i ? &z : &x;
  long steps = kwManAt(i);
  if (typed) {
    if (!inNumpad) { beep(); return; }
    long du = kwNumDu();
    kwNumClose();
    if (i == 0 && du > KW_MAX_DIA_DU) { kwSay("Ø 250 is the maximum"); return; }
    if (i == 1 && du > 6000000) { kwSay("Z is outside the lathe"); return; }
    long shown = i == 0 ? (getAxisPosDu(&x) <= 0 ? -1 : 1) * (du / 2) : neg ? -du : du;
    steps = duToSteps(a, shown) - a->originPos;
  }
  kwMan.at[i] = steps + kwFrame(a); kwMan.has[i] = true; kwMan.side[i] = 0;
}
static void kwManAction(int c) {
  if (!kwManual()) { if (kwMdOn() && kwMdNow == 2) kwSay("Turn MODE to MANUAL to feed"); else beep(); return; }
  switch (c) {
    case KW_MAN_XIN: kwManStart('x', 1); return;
    case KW_MAN_XOUT: kwManStart('x', -1); return;
    case KW_MAN_ZCHUCK: kwManStart('z', 1); return;
    case KW_MAN_ZTAIL: kwManStart('z', -1); return;
    case KW_MAN_THREAD: kwManStart('t', 0); return;
    case KW_MAN_STOP: if (isOn) { setIsOnFromTask(false); kwFlush(); } return;
    case KW_MAN_SEL_Z: case KW_MAN_SEL_X: case KW_MAN_SEL_T:
      if (kwLockedBy(KW_FN_MODE)) return;
      kwManChoose(c == KW_MAN_SEL_X ? 'x' : c == KW_MAN_SEL_T ? 't' : 'z');
      return;
    case KW_MAN_FEED: case KW_MAN_PLUS: case KW_MAN_MINUS: kwManFeedKey(c); return;
    case KW_MAN_HERE_X: kwManStopSet(0, false, false); return;
    case KW_MAN_HERE_Z: kwManStopSet(1, false, false); return;
    case KW_MAN_STOP_X: kwManStopSet(0, true, false); return;
    case KW_MAN_STOP_Z: kwManStopSet(1, true, false); return;
    case KW_MAN_STOP_ZNEG: kwManStopSet(1, true, true); return;
    case KW_MAN_CLEAR_X: case KW_MAN_CLEAR_Z: if (kwLockedBy(KW_FN_TARGETS)) return; kwMan.has[c == KW_MAN_CLEAR_Z] = false; return;
    case KW_MAN_RIGHT: case KW_MAN_LEFT:
      if (kwLockedBy(KW_FN_MODE)) return;
      kwManSetThread(kwMan.pitch, c == KW_MAN_LEFT, kwMan.inside, kwMan.pick); kwManSave(); if (kwMan.sel == 't') kwManPush();
      return;
    case KW_MAN_OUTSIDE: kwManInside(false); return;
    case KW_MAN_INSIDE: kwManInside(true); return;
    case KW_MAN_NEW: if (kwLockedBy(KW_FN_STARTOVER)) return; kwManNew(); return;
    default: if (c > KW_MAN_SET && c <= KW_MAN_SET + 60) kwManSetFeed(c - KW_MAN_SET); return;
  }
}

// Tryb zmienil ktos inny (stary ekran, start urzadzenia)
static void kwJobSync() {
  if (!kwActive || kwLocked() || kwNextPending()) return;
  if (mode != MODE_CUT) kwCutoff = false;
  int at = kwJobSlot(mode, kwInsideNow(), kwCutoff);
  if (at != kwJobAt) kwGoJob(mode, kwInsideNow(), false, kwCutoff);
}
// Tryb z listy (B_MODE_*): TURN to zawsze toczenie z zewnatrz, BORE = TURN i KW_SIDE. Reszta wraca do ostatniej strony.
bool kwModeKey(int m) {
  if (!kwActive) return false;
  if (kwLockedBy(KW_FN_MODE)) return true;
  if (kwModeDenied(m)) return true;
  if (kwManual() && m < 2) { kwManChoose(m == MODE_XGEAR ? 'x' : 'z'); return true; }
  kwGoJob(m, m != MODE_TURN && kwLastIn[m]);
  return true;
}
// Druga strona ma swoja robote. Wybrany gwint i stozek przechodza na nia, z wymiarow najwyzej start Z.
static void kwSideKey() {
  if (kwManual()) { kwManInside(!kwMan.inside); return; }
  if (kwLockedBy(KW_FN_MODE) || !kwTwoSides(mode) || kwCutoff) { beep(); return; }
  kwFlush();
  bool inside = !kwInsideNow();
  int idx = kwPickIdx, m = mode, st = starts;
  bool left = kwPickLeft, ratioSet = kwRatioSet;
  long du = dupr;
  float cone = coneRatio;
  const KwJob& o = kwJobs[kwJobSlot(m, inside, false)];
  bool same = o.used && (m == MODE_THREAD ? o.pick == idx && o.dupr == du : m == MODE_CONE ? o.cone == cone || !ratioSet : true);
  kwGoJob(m, inside, !same);
  if (same) return;
  if (m == MODE_THREAD) { kwPickIdx = idx; kwPickLeft = left; setDupr(du); setStarts(st); kwFlush(); if (idx >= KW_PICK_FEEDS) kwApplyThread(idx); }
  if (m == MODE_CONE) { kwRatioSet = ratioSet; setConeRatio(cone); }
  kwFlush();
}

// ------------------------------------------------------------------ PASS BY PASS
static bool kwPbpOn() { return kwActive && kwPbp && (mode == MODE_TURN || mode == MODE_FACE || mode == MODE_THREAD); }
static int kwPbpAll() { return max(1, kwPbpRun ? kwPbpSaved : turnPasses); }       // przejscia do wszystkich naraz: podpowiedz gwintu liczy z nich
// THREAD: glebokosc, ktora podpowiada ELS: ten sam plan co przy wszystkich przejsciach, liczony od tego, co juz zebrano
static long kwPbpSuggest(long depthDu) {
  int n = kwPbpAll();
  float c = kwPbpGone(depthDu) / (float) depthDu;
  for (int k = 1; k <= n; k++) {
    float cum = k >= n ? 1.0f : 1.0f - powf(1.0f - k / (float) n, 1.25f);
    if (cum > c + 0.004f) return max(1L, lroundf(cum * depthDu) - kwPbpGone(depthDu));
  }
  return max(1L, depthDu - kwPbpGone(depthDu));
}
// promien (FACE: Z) nastepnego przejscia; reszta ponizej 0,005 mm idzie w tym samym przejsciu
static long kwPbpEach(long depthDu) {
  long rem = depthDu - kwPbpGone(depthDu), e;
  if (rem <= 0) return 0;
  if (mode == MODE_THREAD) e = kwPbpTake > 0 ? kwPbpTake / 2 : kwPbpSuggest(depthDu);
  else e = mode == MODE_FACE ? kwPbpTake : kwPbpTake / 2;
  e = max(1L, min(e, rem));
  return rem - e < 50 ? rem : e;
}
static void kwPbpEnd(bool run, long done, int n, bool ok) {
  if (run) { turnPasses = kwPbpSaved; kwPbpRun = false; }
  bool rest = kwPbpRest;
  kwPbpRest = false;
  if (!run && !rest) return;
  long depth = kwPbpDepthDu;
  if (ok) {
    done = run ? (done > 0 ? done : kwPbpGone(depth)) + kwPbpEachDu : depth;
    n++;
    if (!run || depth - done <= 50) return;                 // wymiar: DONE, nic nie zostaje
    kwEnd = KW_END_PASS;
  }
  kwPbpDoneDu = done; kwPbpN = n;                           // STOP: stan sprzed przerwanego przejscia
  if (done > 0 && kwPbpOn()) {
    kwDone = 2;
    kwTakeDu = mode == MODE_THREAD ? 0 : kwPbpTake;
    if (ok && mode == MODE_THREAD) kwPbpTake = 0;           // wpisana glebokosc jest na jedno przejscie, potem znowu podpowiedz
  }
}

// Naddatek na wykonczenie i malejace przejscia gwintu
static float kwPassLeftAll(int pass, int passes, long depthDu, float stock);
float kwPassLeft(int pass, int passes, long depthDu, float stock) {
  if (kwActive && kwPbpRun && depthDu > 0) {
    kwPbpDepthDu = depthDu;
    long rem = max(0L, depthDu - kwPbpGone(depthDu));
    if (pass <= 0) return rem / (float) depthDu;
    kwPbpEachDu = kwPbpEach(depthDu);
    return max(0L, rem - kwPbpEachDu) / (float) depthDu;
  }
  if (kwActive && kwPbpRest && depthDu > kwPbpDoneDu) {      // PASS BY PASS wylaczone w polowie: reszta zwyklymi przejsciami
    long rem = depthDu - kwPbpDoneDu;
    kwPbpDepthDu = depthDu;
    return kwPassLeftAll(pass, passes, rem, stock) * rem / (float) depthDu;
  }
  return kwPassLeftAll(pass, passes, depthDu, stock);
}
static float kwPassLeftAll(int pass, int passes, long depthDu, float stock) {
  // Pi powiedzialo, ile Ø metalu jeszcze jest (stozek juz prawie jest): przejscia licza sie od tego miejsca, wiec zadne nie tnie powietrza
  long still = kwActive && mode != MODE_THREAD ? kwStillNow() : 0;
  float sc = 1;
  if (still > 0 && depthDu > 0 && still / 2 < depthDu) { sc = (still / 2) / (float) depthDu; depthDu = still / 2; } else still = 0;
  if (pass <= 0) {   // tyle na pewno jest puste przed pierwszym przejsciem: przy jednym przejsciu po pomiarze prawie cala glebokosc
    if (kwActive && kwOncePasses && mode != MODE_THREAD && depthDu > 0) return min(1.0f, (kwTakeDu / 2 + 2000) / (float) depthDu);
    return sc;
  }
  if (pass >= passes) return 0;
  if (!kwActive) return mode == MODE_THREAD ? stock * stock : stock;
  if (mode == MODE_THREAD) return powf(1.0f - pass / (float) passes, 1.25f);
  if (kwFinishDu > 0 && depthDu > 2 * kwFinishDu) return sc * (1 - pass / (float) (passes - 1) * (1 - kwFinishDu / (float) depthDu));
  return sc * (1 - pass / (float) passes);
}
// Posuw moze byc wolniejszy niz predkosc startowa silnika, wiec bez dolnej granicy speedStart
long kwPlungeSpeed(Axis* a) {
  long v = lround(labs(dupr) * (double) max(getApproxRpm(), 60) / 60 * a->motorSteps / a->screwPitch);
  return min(a->speedManualMove, max(1L, v));
}

// TAPER z preta: tyle pierwszych przejsc to walce; po nich przejscie wzdluz stozka zdejmuje schodki, a ostatnie naddatek.
// Glebokosci sa te same co przy przejsciach wzdluz stozka, wiec zadne nie bierze wiecej.
int kwRoughPasses(int passes, long depthDu) {
  if (!kwActive || !kwSteps || kwOncePasses || (kwStillNow() > 0 && kwStillNow() / 2 < depthDu)) return 0;
  return max(0, passes - (kwFinishDu > 0 && depthDu > 2 * kwFinishDu ? 2 : 1));
}

// ------------------------------------------------------------------ GROOVE i CUTOFF (petla ruchu, wolane z modeCut)
// Wiercenie co kilka dziesiatych: GROOVE wyjezdza calkiem, CUTOFF cofa sie o 0,3 mm (lamanie wiora). Wraca szybko do 0,1 mm przed
// dnem i dopiero stamtad skrawa. CUTOFF sam jedzie w Z do dlugosci czesci, a ponizej Ø 5 skrawa o polowe wolniej.
static int kwCutPasses(long depthDu) { return kwPeckDu > 0 ? (int) min(PASSES_MAX, (depthDu + kwPeckDu - 1) / kwPeckDu) : 1; }
void kwCutCycle(long startStop, long endStop) {
  static long pitch = 0;
  int dir = endStop > startStop ? 1 : -1;
  long safe = duToSteps(&x, SAFE_DISTANCE_DU), away = startStop - (kwCutoff ? dir * safe : 0), zTo = z.pos;
  bool goZ = kwCutZ(&zTo);
  long over = startStop - dir * safe;                 // nad materialem: tedy jedzie w Z
  if (kwCutoff && (!goZ || z.movingManually)) { setIsOnFromLoop(false); return; }
  long n = turnPasses, end = opIndex < 1 ? startStop : startStop + (endStop - startStop) * min((long) opIndex, n) / n;
  long prev = opIndex <= 1 ? startStop : startStop + (endStop - startStop) * (opIndex - 1) / n;
  if (opIndex > n) { kwCycleEnd(); setIsOnFromLoop(false); beep(); return; }
  if (kwCycleHold()) {                               // PAUZA i zatrzymane wrzeciono: noz zostaje tam, gdzie jest
    stepToFinal(&x, x.pos);
    if (goZ) stepToFinal(&z, z.pos);
    if (opIndex > 0 && opSubIndex == 1) opSubIndex = 0;
    return;
  }
  if (opIndex == 0) {
    x.speedMax = x.speedManualMove; z.speedMax = z.speedManualMove;
    if (opSubIndex == 0) { if (!goZ || (dir > 0 ? x.pos <= over : x.pos >= over)) opSubIndex = 1; else stepToFinal(&x, over); }
    else if (opSubIndex == 1) { if (!goZ || z.pos == zTo) opSubIndex = 2; else stepToFinal(&z, zTo); }
    else { stepToFinal(&x, startStop); if (x.pos == startStop) { opIndex = kwFirstOp(); opSubIndex = 0; } }
    return;
  }
  if (opSubIndex == 0) {                             // szybko, ale nie dalej niz 0,1 mm przed dno poprzedniego
    long to = opIndex == 1 ? startStop : kwRapidLimit(prev, startStop, endStop) - dir * duToSteps(&x, 1000);
    if (dir > 0 ? to < startStop : to > startStop) to = startStop;
    if (dir > 0 ? x.pos < to : x.pos > to) { x.speedMax = x.speedManualMove; stepToFinal(&x, to); return; }
    pitch = 0;
    opSubIndex = 1;
  }
  if (opSubIndex == 1) {
    long want = kwCutoff && labs(getAxisPosDu(&x)) < 25000 ? dupr / 2 : dupr;
    if (want == 0) want = dupr;
    if (want != pitch) { pitch = want; spindlePosAvg = spindlePos = spindleFromPosWithModePitch(&x, x.pos, pitch); }
    x.speedMax = LONG_MAX;
    long to = posFromSpindleWithModePitch(&x, spindlePosAvg, true, pitch);
    if (dir > 0 ? to > end : to < end) to = end;
    stepToContinuous(&x, to);
    if (x.pos == end) opSubIndex = 2;
  }
  if (opSubIndex == 2) {
    long to = opIndex == n || !kwCutoff ? (opIndex == n ? away : startStop) : end - dir * duToSteps(&x, 3000);
    x.speedMax = x.speedManualMove;
    stepToFinal(&x, to);
    if (x.pos == to) { opSubIndex = 0; opIndex++; }
  }
}

static void kwApplyThread(int idx) {
  const KwPick& p = kwPicks[idx];
  kwJobNew();
  kwSetStopDu(2, -(auxForward ? p.diaDu : kwThreadTipDu(p, kwSharp)) / 2);
  kwSetStopDu(3, -(auxForward ? kwThreadRootDu(p, kwSharp) : kwThreadBoreDu(p)) / 2);
  turnPasses = kwThreadPasses(p);
  kwPickIdx = idx;
}

// TAP: z gwintu wychodza obroty (ok. 1,5 m/min, M8 = 60) i ile obrotow ma dlugosc
static void kwTapPick(int idx, bool leftHand, long du) {
  setDupr(leftHand ? -labs(du) : labs(du));
  kwPickIdx = idx; kwPickLeft = leftHand; setupIndex = 0;
  if (idx >= KW_PICK_FEEDS) kwTapSet.rpm = max((float) KW_TAP_RPM_MIN, min((float) KW_TAP_RPM_MAX, roundf(480 / (kwPicks[idx].diaDu / 10000.0f) / 5) * 5));
  kwFlush();
}
static void kwTapNumber(int code) {
  if (kwLockedBy(KW_FN_MODE) || !inNumpad || mode != MODE_TAP) { beep(); return; }
  float v = kwNumValue();
  long du = numpadToDeciMicrons();
  kwNumClose();
  setupIndex = 0;
  if (code == KW_TAP_FWD) { if (kwTapOk(v, kwTapSet.back)) kwTapSet.fwd = v; else kwSay(v <= kwTapSet.back ? "Forward has to be more than back" : "Forward: 0.25 to 20 turns"); }
  else if (code == KW_TAP_BACK) { if (kwTapOk(kwTapSet.fwd, v)) kwTapSet.back = v; else kwSay("Back has to be less than forward"); }
  else if (code == KW_TAP_RPM) { if (v >= KW_TAP_RPM_MIN && v <= KW_TAP_RPM_MAX) kwTapSet.rpm = roundf(v); else kwSay("Speed: 10 to 200 for taps and dies"); }
  else if (du == 0) kwTapLenDu = -1;
  else if (dupr == 0) kwSay("Which thread? Pick it first");
  else if (du > 200 * labs(dupr) || du < labs(dupr)) kwSay("Length: 1 to 200 turns");
  else kwTapLenDu = du;
}
// BACK OUT: w pracy i w pauzie od razu, na stojacej maszynie pyta; ruszy dopiero zielony START
static void kwTapOutKey() {
  if (kwTapOn()) {
    if (kwHold) {
      if (kwProgBlock()) { kwSay(kwProgBlock()); kwNoteSpin = true; return; }
      kwSpinRun.resume(); kwTap.resume();
    }
    kwTap.backOut();
    kwHold = false;
    return;
  }
  if (mode != MODE_TAP || kwLockedBy(KW_FN_MODE)) return;
  kwNumClose();
  kwTapOutKeyNow = true;
  bool no = kwStartRefused();
  kwTapOutKeyNow = false;
  if (no) return;
  kwTapAsk = true; setupIndex = 1;
}

static void kwPick(int idx, bool leftHand) {
  if (idx < 0 || idx >= KW_PICK_COUNT) return;
  if (kwManual()) { kwManPick(idx, leftHand); return; }
  const KwPick& p = kwPicks[idx];
  if (p.diaDu == 0) {                       // posuw: takze w trakcie pracy, ale nie w gwincie
    if (kwPaused || mode == MODE_TAP || (isOn && (mode == MODE_THREAD || mode == MODE_GCODE))) { beep(); return; }
    if (mode == MODE_THREAD) kwGoJob(MODE_TURN, false);
    setDupr(dupr < 0 ? -p.du : p.du);
    kwFlush();
    return;
  }
  if (kwLockedBy(KW_FN_MODE)) return;
  if (mode == MODE_TAP) { kwTapPick(idx, leftHand, p.du); return; }
  if (mode != MODE_THREAD) kwGoJob(MODE_THREAD, kwLastIn[MODE_THREAD], true);
  kwPickLeft = leftHand;
  setDupr(leftHand ? -p.du : p.du);
  setStarts(1);
  setupIndex = 0;
  kwFlush();
  kwApplyThread(idx);
}

// pole z ekranu: wpisana liczba (typed) albo pozycja noza
// TAPER: wpisana liczba albo gotowy stozek; coneRatio = zmiana srednicy na jednostke dlugosci
static void kwTaperApply(int code) {
  if (kwLockedBy(KW_FN_MODE)) return;
  if (mode != MODE_CONE && kwModeDenied(MODE_CONE)) { kwNumClose(); return; }
  double v = kwNumValue(), ratio = 0;
  resetNumpad(); inNumpad = false;
  setupIndex = 0;
  const double rad = 3.14159265358979 / 180;
  if (code >= KW_TAPER) ratio = kwTapers[code - KW_TAPER].ratio;
  else if (code == KW_TAPER_HALF && v > 0 && v <= 80) ratio = 2 * tan(v * rad);
  else if (code == KW_TAPER_FULL && v > 0 && v <= 160) ratio = 2 * tan(v / 2 * rad);
  else if (code == KW_TAPER_RATIO && v > 0) ratio = 1 / v;
  if (ratio <= 0 || ratio > 12) { beep(); return; }
  if (mode != MODE_CONE) kwGoJob(MODE_CONE, kwLastIn[MODE_CONE]);
  kwJobNew();
  setConeRatio(ratio);
  kwFlush();
  kwRatioSet = true;
}

// Przed gwintem: TURN na Ø walka (0,1 skoku mniej) albo wytoczenie otworu. Gwint zostaje zapamietany (THEN M8 wraca do niego).
static void kwPrepThread() {
  int idx = kwPickIdx;
  if (kwLockedBy(KW_FN_MODE) || idx < KW_PICK_FEEDS || idx >= KW_PICK_COUNT) { beep(); return; }
  if (kwModeDenied(MODE_TURN)) return;
  bool ext = mode == MODE_THREAD || mode == MODE_TURN ? auxForward : true, left = kwPickLeft;
  long d = kwThreadPrepDu(kwPicks[idx], ext);
  if (mode == MODE_TURN) kwJobAt = -1;             // juz w TURN: ta sama robota od nowa
  kwGoJob(MODE_TURN, !ext, true);                  // 0,1 mm/obr, 3 przejscia; wymiar poczatkowy tam, gdzie teraz jest material
  kwSetStopDu(ext ? 3 : 2, -d / 2);
  kwPickIdx = idx; kwPickLeft = left;              // THEN M8 wraca do tego gwintu
}

// ---- lista programow na Nextionie
static String kwProgNames[8];
static int kwProgNamesPage = -1;
static uint32_t kwProgNamesGen = 0;
static void kwProgList(KwUiState* s) {
  int page = kwUi.progPage();
  s->progCount = gcodeProgramCount; s->progIndex = gcodeProgramIndex; s->progPage = -1;
  for (int i = 0; i < 8; i++) s->progs[i] = NULL;
  if (page < 0) return;                    // nazwy zostaja: dotyk ma trafic w te nazwe, ktora bylo widac
  if (page != kwProgNamesPage || kwProgGen != kwProgNamesGen) {
    kwProgNamesGen = kwProgGen;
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
    kwProgNamesPage = page;
    s->progCount = n;
  }
  s->progPage = page;
  for (int i = 0; i < 8; i++) if (kwProgNames[i].length()) s->progs[i] = kwProgNames[i].c_str();
}

// {"t":"stopset"} i {"t":"pos"} (to miejsce ma taka pozycje: X jako promien ze znakiem, Z dowolne). Odpowiedz mowi, co sie stalo.
static void kwStopApply() {
  KwStopCmd c;
  while (kwStopQ && xQueueReceive(kwStopQ, &c, 0) == pdTRUE) {
    if (c.i == 21) {                          // {"t":"toolin"}: aplikacja mowi, ze narzedzie pierwszej pauzy jest zalozone i dotkniete; ELS sprawdza program i id
      if (!c.name[0]) { kwToolIn = false; kwReply(c.num, c.id, NULL); continue; }
      if (kwLocked()) { kwReply(c.num, c.id, "mode is on"); continue; }
      kwFlush();
      const char* no = kwEstopText() ? kwEstopText() : !kwActive || mode != MODE_GCODE || strcmp(c.name, kwProgWanted) ? "not the chosen program" : !kwScan.pauseFirst || !c.tool[0] || strcmp(c.tool, kwScan.firstId) ? "the first pause is not for this tool" : NULL;
      kwToolIn = !no;                         // w watpliwosci: nie
      if (!no) { kwToolInOrg[0] = x.originPos; kwToolInOrg[1] = z.originPos; kwToolInGen = kwProgGen; }
      kwReply(c.num, c.id, no);
      continue;
    }
    if (c.i == 20) {                          // TOOL AWAY: here, typed (Ø, Z) or cleared
      if (kwLocked() && !kwPaused) { kwReply(c.num, c.id, "mode is on"); continue; }
      if (c.clear) { kwParkKey(false); kwReply(c.num, c.id, NULL); }
      else if (kwParkPut(c.here ? getAxisPosDu(&x) : -c.du / 2, c.here ? getAxisPosDu(&z) : c.du2)) kwReply(c.num, c.id, NULL);
      else kwReply(c.num, c.id, kwNote);
      continue;
    }
    if (c.i >= 10) {
      int i = c.i - 10;
      if (kwLocked()) { kwReply(c.num, c.id, "mode is on"); continue; }
      kwFlush();
      if (c.clear) { kwLimClear(i); kwReply(c.num, c.id, NULL); }
      else if (kwLimSet(i, c.here ? getAxisPosDu(kwLimAxis(i)) : c.du)) kwReply(c.num, c.id, NULL);
      else kwReply(c.num, c.id, kwNote);
      continue;
    }
    if (c.i >= 4) {
      if (isOn) { kwReply(c.num, c.id, "mode is on"); continue; }
      Axis* a = c.i == 5 ? &z : &x;
      kwFlush();
      setupIndex = 0;
      a->originPos = duToSteps(a, c.du) - a->pos;
      kwOriginSet(c.i - 4);
      kwReply(c.num, c.id, NULL);
      continue;
    }
    if (kwLocked()) { kwReply(c.num, c.id, "mode is on"); continue; }
    setupIndex = 0;                          // nowy wymiar: podjazd trzeba pokazac od nowa
    if (c.clear) { if (c.i == 1) kwThickDu = -1; kwClearStop(c.i); kwReply(c.num, c.id, NULL); }
    else if (kwTryStop(c.i, c.du, !c.here)) kwReply(c.num, c.id, NULL);
    else kwReply(c.num, c.id, kwNote);
  }
}

// TAPER: podano Ø drugiego konca, wiec end Z wynika z kata, start Z i Ø pierwszego konca i idzie za ich zmianami.
// -1 = operator podal samo end Z. Liczone przy kazdym odswiezeniu, tylko gdy cos sie zmienilo.
static long kwThickKey[4] = {0, 0, 0, 0};
static void kwThickSet(long d) { kwThickDu = d; kwThickKey[2] = -1; }
static void kwThickFollow() {
  if (kwThickDu < 0 || kwLocked()) return;
  if (mode != MODE_CONE) { kwThickDu = -1; return; }
  KwUiState s = kwNow();
  if (!s.z.hasStopB || !(s.aux ? s.x.hasStopA : s.x.hasStopB) || coneRatio <= 0) return;
  long thin = 2 * labs(s.aux ? s.x.stopADu : s.x.stopBDu), key[4] = {s.z.stopBDu, thin, s.coneE5, s.aux};
  if (!memcmp(key, kwThickKey, sizeof(key))) return;
  memcpy(kwThickKey, key, sizeof(key));
  double len = (kwThickDu - thin) * (s.aux ? 1.0 : -1.0) / coneRatio;
  long ze = s.z.stopBDu + lround(len), keep = kwThickDu;
  if (len <= 0) { kwThickDu = -1; kwClearStop(1); kwSay(s.aux ? "big end Ø: more than small end Ø" : "small end Ø: less than big end Ø"); }
  else if (!kwSizeOk(1, ze)) { kwThickDu = -1; kwClearStop(1); kwSay("The taper is longer than the lathe"); }
  else { kwJobNew(); kwSetStopDu(1, ze); kwThickDu = keep; }
}
static bool kwThickApply(long d) {
  KwUiState s = kwNow();
  long bar = 2 * labs(s.aux ? s.x.stopBDu : s.x.stopADu), thin = 2 * labs(s.aux ? s.x.stopADu : s.x.stopBDu);
  bool hasBar = s.aux ? s.x.hasStopB : s.x.hasStopA;
  if (!s.z.hasStopB || !(s.aux ? s.x.hasStopA : s.x.hasStopB)) { kwSay(!s.z.hasStopB ? "Set start Z first" : s.aux ? "Set the small end Ø first" : "Set the big end Ø first"); return false; }
  if (d < 0) { if (!hasBar) { kwSay(s.aux ? "Set the bar Ø first" : "Set the hole Ø first"); return false; } d = bar; }
  if (s.aux ? d <= thin : d >= thin) { kwSay(s.aux ? "big end Ø: more than small end Ø" : "small end Ø: less than big end Ø"); return false; }
  if (hasBar && (s.aux ? d > bar : d < bar)) { kwSay(s.aux ? "big end Ø: more than the bar has" : "small end Ø: the hole is larger"); return false; }
  kwThickSet(d);
  kwThickFollow();
  return true;
}

static void kwFieldApply(int f, bool typed) {
  if (kwLockedBy(KW_FN_MODE)) return;
  if (typed && !inNumpad) { beep(); return; }
  long num = numpadToDeciMicrons(), n = lround(kwNumValue());
  if (typed) kwNumClose();
  setupIndex = 0;
  if (f == KW_FD_PASSES) { if (typed && n > 0) kwPassesSet(min((long) PASSES_MAX, n)); else beep(); return; }
  if (f == KW_FD_FEED) {
    if (typed && num > 0 && num <= DUPR_MAX && mode == MODE_TAP) { kwTapPick(-1, kwPickLeft, num); return; }
    if (typed && mode != MODE_THREAD && num > 10000) { kwSay("Too much: feed is up to 1 mm per rev"); return; }
    if (typed && num > 0 && num <= DUPR_MAX) { setDupr(dupr < 0 ? -num : num); if (mode == MODE_THREAD) kwPickIdx = -1; kwFlush(); } else beep();
    return;
  }
  if (f == KW_FD_START && !typed) {
    int ro[4];
    kwCycleFields(kwNow(), ro);
    if (kwTryStop(ro[2] - 1, getAxisPosDu(&x), false)) kwTryStop(ro[0] - 1, getAxisPosDu(&z), false);
    return;
  }
  if (f == KW_FD_THICK) { kwThickApply(typed ? num : -1); return; }
  if (f < KW_FD_ZR || f > KW_FD_XIN) return;
  if (kwCutoff && f <= KW_FD_ZL) {                 // CUTOFF nie ma koncow w Z, tylko dlugosc czesci
    long len = typed ? num : getAxisPosDu(&z) - (kwEdgeTail ? 0 : kwBladeDu);
    if (len < 0) kwSay("The part has no length here"); else { kwJobNew(); kwCutLenDu = len; }
    return;
  }
  if (!typed) { kwTryStop(f - 1, getAxisPosDu(f <= 2 ? &z : &x), false); return; }
  // klawiatura nie ma minusa: Z liczone od czola w strone uchwytu, srednica po stronie noza
  kwTryStop(f - 1, f <= 2 ? num : -num / 2);
}

// Jedno przejscie na gotowo: po pomiarze, jeszcze raz to samo albo 0,05 glebiej w gwincie
#include "kw_away.h"
static void kwOnePass(long deeperDu) {
  if (kwLockedBy(KW_FN_MODE) || !kwDone || (deeperDu && mode != MODE_THREAD) || kwCutoff || (kwPbpOn() && kwDone == 2)) { beep(); return; }
  KwUiState s = kwNow();
  int ro[4];
  kwCycleFields(s, ro);
  if (deeperDu) {
    long e = ro[3] == KW_FD_XIN ? s.x.stopADu : s.x.stopBDu;
    kwSetStopDu(ro[3] - 1, e + (ro[3] == KW_FD_XIN ? deeperDu : -deeperDu));
  }
  if (!kwOncePasses) kwOncePasses = turnPasses;
  turnPasses = 1;
  kwTakeDu = 2 * deeperDu;
  kwDone = 2;
  setupIndex = 0;
}
static void kwBladeSet(long du) { kwBladeDu = du; Preferences pref; pref.begin(PREF_NAMESPACE); pref.putLong(KW_PREF_BLADE, du); pref.end(); }
static void kwPeckSet(long du) { kwPeckDu = du; Preferences pref; pref.begin(PREF_NAMESPACE); pref.putLong(KW_PREF_PECK, du); pref.end(); }
static void kwRoughSet(bool steps) { if (steps != kwSteps) { kwSteps = steps; kwSavePref(KW_PREF_STEPS, steps); } }
// Wpisana granica glebokosci przejscia (Ø) w SETTINGS: stal, aluminium
static void kwPassLimNumber(int i) {
  if (kwLockedBy(KW_FN_MODE) || !inNumpad) { beep(); return; }
  long du = numpadToDeciMicrons();
  kwNumClose();
  kwPassLimSet(i, du);
}
// SCALES: impulsy na mm X i Z, granica roznicy, czas serwa; przelaczniki
static void kwScaleNumber(int i) {
  if (kwLockedBy(KW_FN_MODE) || !inNumpad) { beep(); return; }
  float v = kwNumValue();
  long du = numpadToDeciMicrons();
  kwNumClose();
  const char* no = i < 2 ? (v > 0 ? kwScaleSet(i, -1, v, -1) : "Scale: 10 to 5000 counts per mm") : i == 2 ? kwScaleSetAll(-1, du, -1) : kwScaleSetAll(-1, -1, (int) v);
  if (no) kwSay(no);
}
static void kwScaleKey(int c) {
  if (kwLockedBy(KW_FN_MODE)) return;
  int i = (c - KW_SC_ON) & 1;
  const char* no = c == KW_SC_NUT ? kwScaleSetAll(-1, -1, -1, !kwScaleNut) : c == KW_SC_SEP ? kwScaleSetAll(!kwScaleSep, -1, -1) : c >= KW_SC_REV ? kwScaleSet(i, -1, -1, !kwScale[i].rev) : kwScaleSet(i, !kwScale[i].on, -1, -1);
  if (no) kwSay(no);
}
// Wpisana liczba CUTOFF: ostrze, dlugosc czesci, wiercenie co ile
static void kwCutNumber(int code) {
  if (kwLockedBy(KW_FN_MODE) || !inNumpad) { beep(); return; }
  long du = numpadToDeciMicrons();
  kwNumClose();
  setupIndex = 0;
  if (code == KW_BLADE) { if (du < 5000 || du > 60000) kwSay("The blade is 0.5 to 6 mm wide"); else kwBladeSet(du); }
  else if (code == KW_PECK) { if (du > 0 && du < 2000) kwSay("At least 0.2 mm, or 0 for none"); else kwPeckSet(du); }
  else if (!kwCutoff) beep();
  else if (!kwSizeOk(0, du)) kwSay("Z is outside the lathe");
  else { kwJobNew(); kwCutLenDu = du; }
}
// SET HERE on the bar: remember where X stands. The Ø is typed later (kwMeasured).
static void kwBarHere() {
  if (kwLockedBy(KW_FN_ZERO)) return;
  if (const char* e = kwEstopText()) { kwSay(e); return; }
  if (x.disabled && !kwScale[0].on) { kwSay("The X motor is off"); return; }
  kwFlush();
  kwLatchAt = x.pos + kwFrame(&x); kwLatchOrg = x.originPos; kwLatchOn = true;
}
// Typed limit (Nextion): chuck Z (towards the chuck), tailstock (distance towards the tailstock), X out as Ø
static void kwLimNumber(int i) {
  if (isOn || !inNumpad) { beep(); return; }
  long du = numpadToDeciMicrons();
  kwNumClose();
  if (kwLockedBy(KW_FN_LIMITS)) return;
  if (i == 2 ? du <= 0 || du > KW_MAX_DIA_DU : du > 6000000) { kwSay(i == 2 ? "That Ø is not possible" : "Z is outside the lathe"); return; }
  kwFlush();
  kwLimSet(i, i == 2 ? -du / 2 : i == 0 ? du : -du);
}
// Zmierzona Ø. Po cyklu noz jest juz odsuniety, wiec pomiar dotyczy ostatniego skrawania: poprawia sie zero, koncowa Ø zostaje.
static void kwMeasured() {
  if (isOn || !inNumpad) { beep(); return; }
  long d = numpadToDeciMicrons();
  kwNumClose();
  setupIndex = 0;
  if (d <= 0 || d > KW_MAX_DIA_DU) { kwSay("That Ø is not possible"); return; }
  kwFlush();
  if (kwLatchOn) {                                                      // the zero comes from the REMEMBERED place, not from where the tool is now
    x.originPos = duToSteps(&x, -d / 2) - (kwLatchAt - kwFrame(&x));
    kwLatchOn = false;
    kwOriginSet(0);
    return;
  }
  if (kwAwayMeasured(d)) return;
  bool cut = kwDone && (mode == MODE_TURN || (mode == MODE_CUT && !kwCutoff)) && !(kwAwayOn && x.posGlobal != kwEndXGlobal);      // odjechal od miejsca odjazdu: nowy noz dotyka Ø
  if (!cut) {
    // po stozku, gwincie i planowaniu noz stoi odjechany w rogu startowym: ta Ø nie ma z nim nic wspolnego
    if ((kwDone || kwAwayOn) && x.posGlobal == kwEndXGlobal) { kwSay("Touch the Ø with the tool, then type it"); return; }
    x.originPos = duToSteps(&x, -d / 2) - x.pos;
    kwOriginSet(0);
    return;
  }
  KwUiState s = kwNow();
  int ro[4];
  kwCycleFields(s, ro);
  bool out = ro[3] == KW_FD_XIN;             // skrawanie konczy sie blizej osi
  bool between = kwPbpOn() && mode == MODE_TURN && kwDone == 2 && kwPbpDoneDu > 0 && !kwOncePasses;   // pomiar miedzy przejsciami pass by pass
  long fin = 2 * labs(out ? s.x.stopADu : s.x.stopBDu), left = (d - fin) * (out ? 1 : -1);
  long st = 2 * labs(out ? s.x.stopBDu : s.x.stopADu), at = between ? st + (out ? -2 : 2) * kwPbpDoneDu : fin;    // gdzie skonczylo sie ostatnie przejscie
  if (labs(d - at) > 20000) { kwSay("More than 2 mm off: measure again"); return; }
  x.originPos += duToSteps(&x, (at - d) / 2.0);
  kwTyped[2] = kwTyped[3] = true; kwTypedDu[2] = s.x.stopBDu; kwTypedDu[3] = s.x.stopADu;
  kwOriginSet(0);
  if (between && left > 50) { kwPbpDoneDu = max(0L, (out ? st - d : d - st) / 2); kwTakeDu = kwPbpTake; }   // dalej pass by pass od tego, co jest
  else if (left > 50) { kwOnePass(0); kwTakeDu = left; }
  else {
    kwJobNew(); kwDone = 1;                  // nic juz nie zostalo do zebrania
    kwSay(left < -50 ? "Too much came off: Ø is under size" : "On size");
  }
}

static volatile int kwPbpCmdOn = -1;
static volatile long kwPbpCmdTake = -1;
static void kwPbpApply() {
  int on = kwPbpCmdOn;
  long tk = kwPbpCmdTake;
  kwPbpCmdOn = -1; kwPbpCmdTake = -1;
  kwHush();
  if (kwLockedBy(KW_FN_MODE) || (mode != MODE_TURN && mode != MODE_FACE && mode != MODE_THREAD)) { beep(); return; }
  if (on >= 0 && (on != 0) != kwPbp) {
    kwPbp = on != 0;
    setupIndex = 0;
    if (kwPbp) kwAwayPbp();
    if (!kwPbp && kwDone == 2) { kwDone = 0; kwTakeDu = 0; }        // the rest goes with ordinary passes from where it stands
    else if (kwPbp && kwDone == 0 && kwEnd == KW_END_NONE) kwTakeDu = 0;
  }
  if (tk >= 0) {
    kwPbpTake = tk;
    if (kwDone == 2 && mode != MODE_THREAD) kwTakeDu = tk;
    setupIndex = 0;
  }
}
const long kwPbpQuick[4] = {500, 1000, 2000, 5000};
static void kwPbpNumber() {                              // wpisana liczba: ile w nastepnym przejsciu
  if (kwLockedBy(KW_FN_MODE) || !inNumpad) { beep(); return; }
  long du = numpadToDeciMicrons();
  kwNumClose();
  if (du < 100 || du > 200000) { kwSay("A pass takes 0.01 to 20 mm"); return; }
  kwPbpCmdTake = du;
  kwPbpApply();
}
static void kwSetupApply() {
  KwCycle u = kwCycle;
  if (kwLocked()) { kwSetupPending = false; return; }
  if (u.mode && u.modeV != mode && kwModeDenied(u.modeV)) { kwSetupPending = false; return; }
  kwNumClose();
  setupIndex = 0;
  kwGuideDrop();
  kwFlush();
  int m = u.mode ? u.modeV : mode;
  bool inside = !kwTwoSides(m) ? false : m == MODE_CUT ? (u.pitch ? u.pitchDu < 0 : m == mode && kwInsideNow()) : u.aux ? !u.auxV : m == mode ? !auxForward : m != MODE_TURN && kwLastIn[m];
  bool sizes = u.stop[0] || u.stop[1] || u.stop[2] || u.stop[3];
  bool cutoff = u.cut >= 0 ? u.cut && m == MODE_CUT : m == mode && !u.mode && kwCutoff;
  bool sameJob = m == mode, samePitch = !u.pitch || u.pitchDu == dupr;
  if (kwJobSlot(m, inside, cutoff) != kwJobAt || m != mode) kwGoJob(m, inside, sizes, cutoff);   // z wymiarami: nic starego poza start Z
  if (kwManual() && mode < 2) kwManSyncMode();        // posuw z setup trafia do MANUAL, nie ginie przy najblizszym kroku
  kwJobNew();
  kwStillDu = 0;
  if (u.aux && !kwTwoSides(m)) auxForward = u.auxV;
  if (u.pitch) setDupr(u.pitchDu);
  if (u.starts || u.mode || u.pitch) setStarts(u.starts ? u.startsV : 1);
  if (u.cone) setConeRatio(u.coneV);
  kwFlush();
  if (u.cone) kwRatioSet = true;
  if (u.passes) turnPasses = u.passesV;
  if (u.pick < 0 && sameJob && samePitch) u.pick = kwPickIdx;                  // ten sam tryb i skok: gwint zostaje wybrany
  kwPickIdx = u.pick;
  if (u.pick >= KW_PICK_FEEDS && u.pitch) kwPickLeft = u.pitchDu < 0;
  KwUiState s = kwNow();
  for (int i = 0; i < 4; i++) if (u.stop[i]) {
    long o;
    if (!u.stop[i ^ 1] && kwOtherStop(s, i, &o) && !kwPairOk(i, u.stopDu[i], o)) kwClearStop(i ^ 1);   // stary wymiar z poprzedniej roboty
    kwSetStopDu(i, u.stopDu[i]);
  }
  if (m == MODE_TAP) {
    if (u.pitch && !(sameJob && samePitch && u.tap)) kwTapPick(u.pick, u.pitchDu < 0, u.pitchDu);
    if (u.tap) {
      float f = u.tapFwd >= 0 ? u.tapFwd : kwTapSet.fwd, b = u.tapBack >= 0 ? u.tapBack : kwTapSet.back;
      if (kwTapOk(f, b)) { kwTapSet.fwd = f; kwTapSet.back = b; }
      if (u.tapRpm > 0) kwTapSet.rpm = roundf(u.tapRpm);
      if (u.tapLen >= 0) kwTapLenDu = u.tapLen > 0 && dupr != 0 ? lround(u.tapLen * 10000) : -1;
    }
  }
  if (u.thickDu >= 0) kwThickSet(u.thickDu); else if (u.stop[1]) kwThickDu = -1;
  if (u.lenDu >= 0) kwCutLenDu = u.lenDu;
  if (u.bladeDu > 0) kwBladeSet(u.bladeDu);
  if (u.peckDu >= 0) kwPeckSet(u.peckDu);
  if (u.rough >= 0) kwRoughSet(u.rough);
  if (u.mat >= 0) kwAlu = u.mat == 1;
  kwThickFollow();
  kwFlush();
  if (u.stillDu > 0 && (mode == MODE_CONE || mode == MODE_TURN)) { kwStillDu = u.stillDu; kwStillSig = kwStillSigNow(); }
  kwSetupPending = false;
}

// START na ekranie KW: wszystko (przejscia, zewnatrz / wewnatrz) jest widoczne, wiec od razu ostatni krok "podjazd, start?".
// Wolane z buttonOnOffPress, gdy ogranicznikow nie brakuje. Drugi START rusza.
bool kwSkipSetup() {
  if (kwActive && mode == MODE_GCODE && !kwProgWanted[0]) { kwSay("Choose a program first"); return true; }
  if (kwActive && mode == MODE_GCODE && setupIndex < 2) {                      // program widac na ekranie
    if (kwScan.pauseFirst && !kwChuckJust) { setupIndex = 2; return false; }  // zaczyna sie od pauzy: bez pytania prosto do niej (albo, gdy narzedzie jest, ja mija); START ruszy
    setupIndex = 2; return true;
  }
  if (mode == MODE_TAP && setupIndex == 0 && !inNumpad) { kwTapAsk = false; setupIndex = 1; return true; }
  if (!kwActive || !isPassMode() || setupIndex != 0 || inNumpad) return false;
  if (mode == MODE_THREAD) setConeRatio(0);
  if (mode == MODE_CUT && kwCutoff) turnPasses = kwCutPasses(stepsToDu(&x, x.leftStop - x.rightStop));
  if (mode == MODE_TURN && dupr < 0) setDupr(-dupr);          // TURN zawsze w strone uchwytu
  if (mode == MODE_CONE) { if (dupr < 0) setDupr(-dupr); if (starts != 1) setStarts(1); }   // TAPER idzie zawsze od konika do uchwytu
  setupIndex = getLastSetupIndex();
  return true;
}

static void kwZis() {
  if (isOn || !inNumpad) { beep(); return; }
  long du = numpadToDeciMicrons();
  kwNumClose();
  setupIndex = 0;
  kwFlush();
  z.originPos = duToSteps(&z, du) - z.pos;
  kwOriginSet(1);
}

// Program trzyma nazwe: po wgraniu albo skasowaniu innego numer sie przesuwa.
// Jeden przebieg po programie po wyborze (i po jego zmianie): czy kreci wrzecionem, pierwsze S i zasieg X / Z do pierwszego M0
// (dalej operator moze ustawic nowe zera). Przed kazdym ruchem i tak sprawdza kwMovePast().
static void kwScanProgram() {
  kwScan = KwScan();
  size_t n = kwProgLoad(kwProgWanted), limit = min(n, (size_t) 262144);
  bool abs = true, inch = false, perRev = false, brace = false, semi = false, paused = false, css = false;
  int dir = 0, line = 1, g = 0;
  float sv = 0, cap = 0, px = 0, pz = 0;
  bool hasX = false, hasZ = false;
  char w[16], letter = 0;
  int wn = 0;
  float vx = 0, vz = 0, vs = 0; bool mx = false, mz = false, ms = false; int m0 = 0;
  bool seen = false, blocked = false, axis = false, tagTool = false, justSeen = false;   // pierwsza pauza: widziana, cos przed nia rusza / wlacza, os w tej linii, tag (@pause tool)
  char cm[96], tagId[16] = "";
  int cn = 0;
  auto oneTag = [&]() {                                  // komentarz skonczony: tag pauzy albo narzedzie live przed pierwszym M0
    cm[cn] = 0;
    if (seen) return;
    if (!strncmp(cm, "@pause", 6)) {
      tagTool = !strncmp(cm, "@pause tool", 11) && (cm[11] == 0 || cm[11] == ' ');
      tagId[0] = 0;
      const char* q = strstr(cm, " id=");
      if (tagTool && q) { int k = 0; for (q += 4; (isalnum((unsigned char) *q) || *q == '_' || *q == '-' || *q == '.') && k < 15; q++) tagId[k++] = *q; tagId[k] = 0; }
      if (!strncmp(cm, "@pause live", 11)) blocked = true;
    }
    if (strstr(cm, "LIVE TOOL AXIAL") || strstr(cm, "LIVE TOOL RADIAL") || strstr(cm, "live tool axial") || strstr(cm, "live tool radial")) blocked = true;
  };
  auto oneWord = [&]() {
    if (!letter) return;
    w[wn] = 0;
    float v = atof(w);
    if (!seen) {
      if (letter == 'X' || letter == 'Y' || letter == 'Z') blocked = true;
      else if (letter == 'G' && ((int) v == 29 || (int) v == 84 || (int) v == 32)) blocked = true;
      else if (letter == 'M' && ((int) v == 3 || (int) v == 4)) blocked = true;
    }
    if (letter == 'X' || letter == 'Y' || letter == 'Z') axis = true;
    if (letter == 'M' && ((int) v == 0 || (int) v == 1) && !seen) { seen = justSeen = true; }
    if (letter == 'G') { int o = (int) v; if (o == 0 || o == 1 || o == 32) g = o; else if (o == 20 || o == 21) inch = o == 20; else if (o == 90 || o == 91) abs = o == 90; else if (o == 94 || o == 95) perRev = o == 95; else if (o == 96 || o == 97) css = o == 96; else if (o == 50) m0 = 50; else if (o == 84) m0 = 84; }
    else if (letter == 'M') { int o = (int) v; if (o == 3 || o == 4 || o == 5) { dir = o; if (o == 5) sv = 0; else kwScan.spindle = true; } else if (o == 0 || o == 1) paused = true; }
    else if (letter == 'X') { vx = v; mx = true; } else if (letter == 'Z') { vz = v; mz = true; } else if (letter == 'S') { vs = v; ms = true; }
    letter = 0; wn = 0;
  };
  auto endLine = [&]() {
    oneWord();
    if (justSeen) { justSeen = false; kwScan.pauseFirst = !blocked && !axis; snprintf(kwScan.firstId, sizeof(kwScan.firstId), "%s", kwScan.pauseFirst && tagTool ? tagId : ""); }
    axis = false;
    if (m0 == 84) { kwScan.spindle = true; if (!kwScan.rpm) kwScan.rpm = ms ? (int) vs : 60; sv = 0; dir = 5; }
    else if (ms) { if (m0 == 50) cap = vs; else sv = vs; }
    float u = inch ? 254000.0 : 10000.0;
    if (mx) { px = abs ? vx * u : px + vx * u; hasX = hasX || abs; }
    if (mz) { pz = abs ? vz * u : pz + vz * u; hasZ = hasZ || abs; }
    if ((mx || mz) && g != 0 && dir != 5 && (perRev || sv > 0 || g == 32)) kwScan.spindle = true;
    if (!kwScan.rpm && kwScan.spindle && sv > 0) {
      float rpm = css ? (hasX && px != 0 ? sv * 1000.0 / (3.14159 * 2 * fabs(px) / 10000.0) : 0) : sv;
      if (css && cap > 0 && (rpm == 0 || rpm > cap)) rpm = cap;
      kwScan.rpm = (int) min(rpm, (float) KW_MAX_RPM);
    }
    if (!paused) {
      if (mz && hasZ) { long v = lround(pz); if (!kwScan.any[1] || v > kwScan.hi) { kwScan.hi = v; kwScan.hiLine = line; } if (!kwScan.any[1] || v < kwScan.lo) { kwScan.lo = v; kwScan.loLine = line; } kwScan.any[1] = true; }
      if (mx && hasX) { long v = lround(px); if (!kwScan.any[0] || v < kwScan.out) { kwScan.out = v; kwScan.outLine = line; } kwScan.any[0] = true; }
    }
    mx = mz = ms = false; m0 = 0; semi = brace = false; line++;
  };
  for (size_t i = 0; i < limit; i++) {
    char c = kwProgCharAt(i);
    if (c == '\n') { endLine(); continue; }
    if (semi || c == '\r') continue;
    if (brace) { if (c == ')') { brace = false; oneTag(); } else if (cn < 95) cm[cn++] = c; continue; }
    if (c == '(') { oneWord(); brace = true; cn = 0; }
    else if (c == ';') { oneWord(); semi = true; }
    else if (c >= 'A' && c <= 'Z') { oneWord(); letter = c; wn = 0; }
    else if (letter && ((c >= '0' && c <= '9') || c == '-' || c == '.') && wn < 15) w[wn++] = c;
  }
}
// What the nearest START does for a program that begins with a pause. The same words on the big screen (prg.pause / id / toolIn / chuck).
static String kwProgSpinSays() { return !kwScan.spindle ? String("") : kwScan.rpm > 0 ? String("The chuck will turn at ") + String(kwScan.rpm) : String("No speed in the program: use SPEED knob"); }
static String kwToolInSays() {
  String t = kwScan.firstId;
  if (kwActive && !kwLimHas(0) && !kwChuckSaid) return t + " is in. START says the chuck limit is not set, the next START cuts";
  return t + " is in: START cuts now" + (kwScan.spindle ? String(". ") + kwProgSpinSays() : String(""));
}
static String kwPauseSays() {
  String t = kwScan.firstId[0] ? String("START asks for ") + kwScan.firstId + ", the chuck stays off" : String("START goes to the pause, the chuck stays off");
  if (kwActive && !kwLimHas(0) && !kwChuckSaid) return String("START says the chuck limit is not set, the next START ") + (kwScan.firstId[0] ? String("asks for ") + kwScan.firstId + ", the chuck stays off" : String("goes to the pause, the chuck stays off"));
  return t;
}
static String kwStartSays(const char* lead) { return !kwScan.pauseFirst ? String("") : String(lead) + (kwToolIn ? kwToolInSays() : kwPauseSays()); }
static void kwChooseProgram(const String& name) {
  if (mode != MODE_GCODE && kwModeDenied(MODE_GCODE)) return;
  kwToolIn = false;
  if (mode != MODE_GCODE) kwGoJob(MODE_GCODE, false);
  setupIndex = 0;
  gcodeProgramCount = getGcodeProgramCount();
  int idx = kwFindProgram(name);
  if (idx < 0) { kwSay("The program is not on the ELS"); return; }
  gcodeProgramIndex = idx;
  snprintf(kwProgWanted, sizeof(kwProgWanted), "%s", name.c_str());
  kwErrText[0] = 0; kwEnd = KW_END_NONE;
  kwScanProgram();
}
static void kwProgCheck() {
  static uint32_t gen = 0;
  if (mode != MODE_GCODE || kwLocked() || !kwProgWanted[0] || gen == kwProgGen) return;
  gen = kwProgGen;
  int idx = kwFindProgram(kwProgWanted);
  if (idx >= 0) { gcodeProgramIndex = idx; kwScanProgram(); return; }   // mogl byc wgrany od nowa
  kwProgWanted[0] = 0; setupIndex = 0;
  kwSay("The program was deleted: choose again");
}
String kwRunName() { return kwActive ? String(kwProgWanted) : getCurrentGcodeProgramName(); }

// Kody 1..255 na ekranie KW: w trakcie pracy i pauzy dzialaja tylko START, STOP i posuw. true = juz zalatwione.
static bool kwKeyTaken(int c) {
  if (c == B_ON || c == B_OFF) return false;
  bool gear = isGearboxMode();
  if (c == B_REVERSE) {
    if (gear && !kwPaused) return false;
    if (kwLocked()) beep();
    else if (mode == MODE_CUT) kwSideKey();                // GROOVE: rowek w otworze
    else if (mode == MODE_FACE) { setupIndex = 0; kwJobNew(); setDupr(-dupr); kwFlush(); }
    else if (mode == MODE_THREAD) { setupIndex = 0; kwJobNew(); setDupr(-dupr); kwFlush(); kwPickLeft = dupr < 0; }
    else beep();                                           // TURN i TAPER ida zawsze do uchwytu
    return true;
  }
  if (c == B_PLUS || c == B_MINUS) { if (kwPaused || mode == MODE_TAP || (isOn && (mode == MODE_THREAD || mode == MODE_GCODE))) { beep(); return true; } return false; }
  if (c == B_LEFT || c == B_RIGHT || c == B_UP || c == B_DOWN) { beep(); return true; }   // osie rusza tylko joystick
  if (kwPaused && !isOn && ((c >= B_0 && c <= B_9) || c == B_BACKSPACE || c == B_X || c == B_Z || c == B_DIAMETER)) return c == B_DIAMETER ? (kwMeasured(), true) : false;   // zera w pauzie M0
  if (kwLockedBy(KW_FN_ZERO)) return true;
  if (c == B_Z_ENA) kwManNew();
  if (c == B_X_ENA || c == B_Z_ENA) { int i = c == B_Z_ENA; if (!kwScale[i].on) { kwZeroOk[i] = false; kwLimitsOk = kwLimitsOk && !kwLimHas(0) && !kwLimHas(1) && !kwLimHas(2); kwAwayForget(KW_WAY_MOTOR); } }   // silnik puszczony: os mozna przesunac reka
  if (c == B_DIAMETER) { kwMeasured(); return true; }
  int i = c == B_STOPR ? 0 : c == B_STOPL ? 1 : c == B_STOPD ? 2 : c == B_STOPU ? 3 : -1;
  if (i >= 0) {
    long o;
    setupIndex = 0;
    if (kwOtherStop(kwNow(), i ^ 1, &o)) kwClearStop(i); else kwTryStop(i, getAxisPosDu(i < 2 ? &z : &x), false);
    return true;
  }
  return false;
}

bool kwReadAction(int* code, bool* press) {
  if (!kwActionQ) return false;
  KwAction a;
  while (xQueueReceive(kwActionQ, &a, 0) == pdTRUE) {
    if (a.code >= KW_TAP && !a.press) continue;
    if (a.press && a.code != KW_THEME) { kwHush(); kwScaleErr[0] = 0; if (a.code != B_ON && a.code != B_OFF && a.code != KW_AWAY) kwTripAsk = 0; }
    switch (a.code) {
      case KW_NUM_CANCEL: kwNumClose(); kwParkStage = 0; continue;
      case KW_UI_CLASSIC: kwSetActive(false); continue;
      case KW_UI_KW: kwSetActive(true); continue;
      case KW_THEME: kwSavePref(KW_PREF_LIGHT, kwUi.light()); continue;
      case KW_GUIDE_CLEAR: kwGuideDrop(); continue;
      case KW_SET_NUM: {
        if (isOn) { beep(); continue; }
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
      case KW_SIDE: kwSideKey(); continue;
      case KW_STOPSET: kwStopApply(); continue;
      case KW_SETUP: kwSetupApply(); continue;
      case KW_PREP: kwPrepThread(); continue;
      case KW_ZIS: kwZis(); continue;
      case KW_MEASURED: kwMeasured(); continue;
      case KW_NEWPART: if (kwLockedBy(KW_FN_STARTOVER)) continue; kwJobNew(); kwStillDu = 0; kwManNew(); setupIndex = 0; continue;
      case KW_SPRING: kwOnePass(0); continue;
      case KW_DEEPER: kwOnePass(500); continue;
      case KW_INSERT:
        if (kwLockedBy(KW_FN_MODE)) continue;
        kwSharp = !kwSharp; setupIndex = 0;
        kwSavePref(KW_PREF_SHARP, kwSharp);
        if (mode == MODE_THREAD && kwPickIdx >= KW_PICK_FEEDS) kwApplyThread(kwPickIdx);
        continue;
      case KW_DEEP_OK: kwDeepOk(); continue;
      case KW_PBP: kwPbpApply(); continue;
      case KW_PBP_KEY: kwPbpCmdOn = !kwPbp; kwPbpApply(); continue;
      case KW_PBP_TAKE: kwPbpNumber(); continue;
      case KW_PBP_QUICK: case KW_PBP_QUICK + 1: case KW_PBP_QUICK + 2: case KW_PBP_QUICK + 3: kwPbpCmdTake = kwPbpQuick[a.code - KW_PBP_QUICK]; kwPbpApply(); continue;
      case KW_PBP_SUGGEST: if (mode == MODE_THREAD) { kwPbpCmdTake = 0; kwPbpApply(); } else beep(); continue;
      case KW_AWAY: kwAwayKey(); continue;
      case KW_PARK: case KW_PARK_CLEAR: kwParkKey(a.code == KW_PARK); continue;
      case KW_PARK_TYPE: kwParkNumber(); continue;
      case KW_ZERO_SKIP: kwZeroSkip = true; continue;
      case KW_BAR_HERE: kwBarHere(); continue;
      case KW_BAR_CANCEL: kwLatchOn = false; continue;
      case KW_LIM_TYPE: case KW_LIM_TYPE + 1: case KW_LIM_TYPE + 2: kwLimNumber(a.code - KW_LIM_TYPE); continue;
      case KW_PLIM: case KW_PLIM + 1: kwPassLimNumber(a.code - KW_PLIM); continue;
      case KW_SC: case KW_SC + 1: case KW_SC + 2: case KW_SC + 3: kwScaleNumber(a.code - KW_SC); continue;
      case KW_SC_ON: case KW_SC_ON + 1: case KW_SC_REV: case KW_SC_REV + 1: case KW_SC_SEP: case KW_SC_NUT: kwScaleKey(a.code); continue;
      case KW_FINISH:
        if (kwLockedBy(KW_FN_MODE)) continue;
        kwFinishDu = kwFinishDu == 0 ? 500 : kwFinishDu == 500 ? 1000 : kwFinishDu == 1000 ? 2000 : 0;
        setupIndex = 0;
        { Preferences pref; pref.begin(PREF_NAMESPACE); pref.putLong(KW_PREF_FINISH, kwFinishDu); pref.end(); }
        continue;
      case KW_LIM_CHUCK: case KW_LIM_TAIL: case KW_LIM_XOUT:
        if (kwLockedBy(KW_FN_LIMITS)) continue;
        { int i = a.code - KW_LIM_CHUCK; kwFlush(); kwLimSet(i, getAxisPosDu(kwLimAxis(i))); }
        continue;
      case KW_LIM_CLEAR: case KW_LIM_CLEAR + 1: case KW_LIM_CLEAR + 2: if (kwLockedBy(KW_FN_LIMITS)) continue; kwLimClear(a.code - KW_LIM_CLEAR); continue;
      case KW_LIM_OK: kwLimitsOk = true; continue;
      case KW_TAPER_STEPS: if (kwLockedBy(KW_FN_MODE)) continue; kwRoughSet(!kwSteps); setupIndex = 0; continue;
      case KW_TAP: if (kwLockedBy(KW_FN_MODE)) continue; if (kwModeDenied(MODE_TAP)) continue; kwGoJob(MODE_TAP, false); continue;
      case KW_TAP_FWD: case KW_TAP_BACK: case KW_TAP_RPM: case KW_TAP_LEN: kwTapNumber(a.code); continue;
      case KW_TAP_OUT: kwTapOutKey(); continue;
      case KW_TAP_HAND: if (kwLockedBy(KW_FN_MODE) || mode != MODE_TAP) { beep(); continue; } kwPickLeft = !kwPickLeft; setupIndex = 0; if (dupr != 0) setDupr(-dupr); kwFlush(); continue;
      case KW_CUTOFF: if (kwLockedBy(KW_FN_MODE)) continue; if (kwModeDenied(MODE_CUT)) continue; kwGoJob(MODE_CUT, false, false, true); continue;
      case KW_BLADE: case KW_PARTLEN: case KW_PECK: kwCutNumber(a.code); continue;
      case KW_EDGE: if (kwLockedBy(KW_FN_MODE)) continue; kwEdgeTail = !kwEdgeTail; setupIndex = 0; kwSavePref(KW_PREF_EDGE, kwEdgeTail); continue;
      case KW_SELECT_PROG: if (kwLockedBy(KW_FN_PROGRAM)) continue; if (mode != MODE_GCODE && kwModeDenied(MODE_GCODE)) continue; kwChooseProgram(kwSelectName); continue;
    }
    if (kwManCode(a.code)) { kwManAction(a.code); continue; }
    if (a.code >= KW_FIELD_SET && a.code < KW_FIELD_SET + 10) { kwFieldApply(a.code - KW_FIELD_SET, true); continue; }
    if (a.code >= KW_FIELD_HERE && a.code < KW_FIELD_HERE + 10) { kwFieldApply(a.code - KW_FIELD_HERE, false); continue; }
    if (a.code >= KW_FIELD_CLEAR && a.code < KW_FIELD_CLEAR + 10) {
      int f = a.code - KW_FIELD_CLEAR;
      if (f == KW_FD_THICK) f = KW_FD_ZL;
      if (kwLockedBy(KW_FN_MODE)) continue;
      if (f == 0 || f == KW_FD_ZL) kwThickDu = -1;
      setupIndex = 0;
      for (int i = 0; i < 4; i++) if (f == 0 || f == i + 1) kwClearStop(i);
      if (f == 0) kwCutLenDu = -1;
      continue;
    }
    if (a.code >= KW_PROG && a.code < KW_PROG + 400) {
      if (kwLockedBy(KW_FN_PROGRAM)) continue;
      int n = a.code - KW_PROG;              // dotyk wybiera nazwe, ktora widac, a nie numer: lista mogla sie zmienic
      if (mode != MODE_GCODE && kwModeDenied(MODE_GCODE)) continue;
      if (n / 8 == kwProgNamesPage && kwProgNames[n % 8].length()) kwChooseProgram(kwProgNames[n % 8]); else beep();
      continue;
    }
    if (a.code >= KW_TAPER_HALF && a.code < KW_TAPER + KW_TAPER_COUNT) { if (a.code <= KW_TAPER_RATIO || a.code >= KW_TAPER) kwTaperApply(a.code); continue; }
    if (a.code >= KW_PICK && a.code < KW_PICK + 200) { int n = a.code - KW_PICK; kwPick(n % 100, n >= 100); continue; }
    if (a.code < 1 || a.code > 255) continue;
    if (kwActive && a.press && kwKeyTaken(a.code)) continue;
    *code = a.code;
    *press = a.press;
    return true;
  }
  return false;
}

bool kwKbdForward(int keyCode, bool isPress) {
  if (kwActive && !isOn && !kwKbdToPi && keyCode == B_MEASURE) { if (isPress) kwPushAction(KW_DOT, true); return true; }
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
bool kwNumOn() {
  if (!kwActive) return false;
  if (isOn || kwNumEmpty()) { kwNumClose(); return true; }
  int f = kwUi.field(kwLastState);
  inNumpad = true;                           // processNumpad() juz ja zamknal
  if (f == KW_MEASURED - KW_FIELD_SET) kwMeasured();
  else if (f == KW_ZIS - KW_FIELD_SET) kwZis();
  else if (f >= KW_LIM_TYPE - KW_FIELD_SET && f <= KW_LIM_TYPE + 2 - KW_FIELD_SET) kwLimNumber(f + KW_FIELD_SET - KW_LIM_TYPE);
  else if (f == KW_PARK_TYPE - KW_FIELD_SET) kwParkNumber();
  else if (f >= KW_FD_TAPF && f <= KW_FD_TAPL) kwTapNumber(KW_FIELD_SET + f);
  else if (f >= KW_BLADE - KW_FIELD_SET && f <= KW_PECK - KW_FIELD_SET) kwCutNumber(KW_FIELD_SET + f);
  else if (f >= KW_PLIM - KW_FIELD_SET && f <= KW_PLIM + 1 - KW_FIELD_SET) kwPassLimNumber(f + KW_FIELD_SET - KW_PLIM);
  else if (f >= KW_SC - KW_FIELD_SET && f <= KW_SC + 3 - KW_FIELD_SET) kwScaleNumber(f + KW_FIELD_SET - KW_SC);
  else if (f >= KW_TAPER_HALF - KW_FIELD_SET && f <= KW_TAPER_RATIO - KW_FIELD_SET) kwTaperApply(KW_FIELD_SET + f);
  else if (f == KW_PBP_TAKE - KW_FIELD_SET) kwPbpNumber();
  else if (f > 0 && f <= KW_FD_THICK) kwFieldApply(f, true);
  else if (kwManCode(KW_FIELD_SET + f)) kwManAction(KW_FIELD_SET + f);      // MANUAL: do tego, co wybrano (posuw, skok, ogranicznik)
  else kwSay("What is this number? Tap it");
  return true;
}
// + i -: kolejne posuwy z listy, z zachowaniem kierunku
bool kwPitchStep(bool plus) {
  if (!kwActive) return false;
  if (mode == MODE_THREAD || mode == MODE_TAP) { beep(); return true; }
  long cur = nextDuprFlag ? nextDupr : dupr, a = labs(cur), best = 0;
  for (int i = 0; i < KW_PICK_FEEDS; i++) {
    long d = kwPicks[i].du;
    if (plus ? d > a && (!best || d < best) : d < a && d > best) best = d;
  }
  if (best) { setDupr(cur < 0 ? -best : best); setupIndex = 0; } else beep();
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

void kwAxisMarked(Axis* a, long pos) { int i = kwAxisIndex(a); if (i >= 0) kwGuideSteps[i] = kwGuideSteps[i] - pos; }

void kwGuideIdle(Axis* a) {
  int i = kwAxisIndex(a);
  if (kwJogStopped && !kwJoyHeld()) kwJogStopped = false;
  if (i >= 0 && getJoystickManualDirection(a) == 0) kwGuideStop[i] = 0;   // miedzy impulsami joysticka cel dalej trzyma
}

// Nazwa biezacego programu na starym ekranie: odczyt katalogu LittleFS tylko po zmianie numeru albo plikow.
static String kwProgName() {
  static int idx = -2;
  static uint32_t gen = 0;
  static String name = "";
  if (idx != gcodeProgramIndex || gen != kwProgGen) {
    idx = gcodeProgramIndex;
    gen = kwProgGen;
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
    case ESTOP_POS: return "Axis out of range. Switch it off and on";
    default: return "ELS stopped. Switch it off and on";
  }
}

// ------------------------------------------------------------------ setup prompts (UI text is English)

// w pracy: co sie dzieje i dlaczego stoi
static String kwTapPrompt(int* kind) {
  *kind = KW_P_INFO;
  if (kwHold) {
    *kind = KW_P_ASK;
    if (kwProgBlock()) return kwProgBlock();
    if (kwTap.stuck()) { *kind = KW_P_WARN; return kwTap.stuck() == 2 ? "The spindle turns the wrong way" : "The spindle does not turn: is the tap stuck?"; }
    return kwSpinRun.tripped() == 2 ? "F/0/R was moved. START continues" : "Paused";
  }
  int p = kwTap.phase();
  return p == KwTap::BACK ? "Back: breaking the chip" : p == KwTap::OUT ? (kwTap.full() ? "Full depth. Backing out" : "Backing out") : "Forward: follow with the tailstock";
}
static String kwTurnText(float v) { return printNoTrailing0(roundf(v * 100) / 100); }

static String kwBuildPrompt(long numpadResult, bool spindleStopped, int pitchDir, int* kind, int* ctx, const char** numTarget) {
  *kind = KW_P_INFO;
  *ctx = KW_CTX_PITCH;
  *numTarget = "PITCH";
  String r = "";
  if (isPassMode() && setupIndex == 1) *numTarget = "PASSES";
  if ((mode == MODE_CONE && setupIndex == 1) || (mode == MODE_THREAD && setupIndex == 3)) *numTarget = "TAPER";

  if (mode != MODE_JOYSTICK && pitchDir != 0) {
    r = pitchDir > 0 ? "Pitch +" : "Pitch -";
  } else if (kwAwayPrompt(&r, kind)) {
    *ctx = KW_CTX_NONE;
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
      if (kwG84On) return kwTapPrompt(kind);
      int now = getApproxRpm();
      if (kwHold && kwHoldLater()) { r = "Pause after this pass"; *kind = KW_P_ASK; }
      else if (kwMotionHold()) {
        r = kwHold && kwCarLock() ? KW_CL_HOLD : kwHold && kwSpindleRequired() && kwProgBlock() ? kwProgBlock() : kwHold && kwSpinRun.tripped() == 2 ? "F/0/R was moved. START continues" : kwHold ? "Paused" : "Waiting for the spindle";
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
      if (kwActive && kwProgWanted[0]) {
        r = String("Run ") + kwProgWanted + "?";
        if (kwScan.pauseFirst && kwToolIn) r += String(" ") + kwToolInSays();
        else if (kwScan.pauseFirst) r += String(" ") + kwPauseSays();
        else if (kwScan.spindle) r += kwScan.rpm > 0 ? " The chuck will turn at " + String(kwScan.rpm) : String(" No speed in the program: use SPEED knob");
        *kind = KW_P_ASK;
      }
      else if (kwSpinOff()) { r = kwSpinHint(); *kind = KW_P_WARN; }
      else if (spindleStopped) { r = "Start the spindle"; *kind = KW_P_WARN; }
      else { r = "Start?"; *kind = KW_P_ASK; }
    } else {
      r = !kwActive ? "START: select program" : kwErrText[0] ? kwErrText : gcodeProgramCount == 0 ? "No programs yet" : !kwProgWanted[0] ? "Choose a program" : kwEnd == KW_END_DONE ? String("Finished") + kwStartSays(". ") : kwEnd == KW_END_ESTOP ? "Ended by E-STOP: touch off again" : kwEnd == KW_END_STOPPED ? String("Stopped before the end") + kwStartSays(". ") : kwScan.pauseFirst ? kwStartSays("") : "Ready";
      if (kwErrText[0] || kwEnd == KW_END_ESTOP) *kind = KW_P_WARN;
    }
  } else if (mode == MODE_TAP) {
    *ctx = KW_CTX_NONE;
    if (isOn) r = kwTapPrompt(kind);
    else if (setupIndex == 1) {
      r = kwTapAsk ? "The chuck will turn BACKWARDS to take the tool out. START?" : "The chuck will turn " + kwTurnText(kwTapSet.fwd) + " forward, " + kwTurnText(kwTapSet.back) + " back at " + String((int) kwTapSet.rpm) + ". Tailstock free?";
      *kind = KW_P_ASK;
    }
    else if (kwProgBlock()) { r = kwProgBlock(); *kind = KW_P_WARN; }
    else r = kwTap.at() > 0.1f ? "Stopped. BACK OUT takes the tool out" : kwEnd == KW_END_DONE && kwTap.at() < -1.5f ? "Done. The tool is out" : dupr == 0 ? "Which thread? Pick it" : "Ready";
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
      r = kwClBlocks() && kwCycleHeld ? KW_CL_HOLD : kwSpinOff() ? (kwCutoff && opIndex > 0 ? "Blade in the cut. RESET, then START" : kwSpinHint()) : !kwCycleHeld && spindlePosSync == 0 ? "Pause after this pass" : "Paused";
      *kind = KW_P_ASK;
    } else if (!isOn && !missing && kwSpinOff()) {
      r = kwSpinHint();
      *kind = KW_P_WARN;
    } else if (isOn) {
      r = kwPbpRun ? "Pass " + String(kwPbpN + 1) : "Pass " + String(max(opIndex, (long) kwResOp)) + " of " + String(max(opIndex, long(turnPasses * starts)));
    } else if (kwDone == 1) {
      r = mode == MODE_THREAD ? "Try it. Do not move the part" : kwCutoff ? "Done. The part is off" : "Done. Measure it";
    } else if (kwDone == 2 && kwPbpOn() && !kwOncePasses) {
      r = kwPbpNextText();
    } else if (kwDone == 2) {
      r = kwTakeDu > 0 ? "One pass: " + printDeciMicrons(kwTakeDu, 3) + " off the Ø" : String("One pass at the same size");
    } else {
      r = kwEnd == KW_END_STOPPED ? "Stopped. START begins again" : kwEnd == KW_END_ESTOP ? "Ended by E-STOP: check X and Z" : "Ready";
      if (kwEnd == KW_END_ESTOP) *kind = KW_P_WARN;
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
  const char* spinText = mode == MODE_GCODE || mode == MODE_TAP ? kwProgBlock() : kwSpinOff() ? kwSpinHint() : NULL;
  if (kwNoteSpin && !spinText) kwNote[0] = 0;
  if (kwNoteEstop && !kwEstopText()) kwNote[0] = 0;
  if (kwNote[0] && millis() - kwNoteAt < 5000) { r = kwNoteSpin ? spinText : kwNote; *kind = KW_P_WARN; }
  else if (kwScaleErr[0]) { r = kwScaleErr; *kind = KW_P_WARN; }
  else if (kwActive && kwIoOk && !kwSpinAuto() && *kind == KW_P_INFO) { r = "Spindle on BYPASS: the ELS does not control it"; *kind = KW_P_WARN; }      // the yellow band of table D
  if (r == "" && millis() - wifiStatusMillis < 7000) r = wifiStatus;
  if (kwKbdToPi) { *kind = KW_P_PI; if (r == "") r = "Typing on the Pi screen"; }
  return r;
}

// ------------------------------------------------------------------ status i rysowanie (watek ekranu)
static void kwAxisView(Axis* a, int gi, KwAxisView* v) {
  v->active = a->active;
  v->enabled = !a->disabled;
  v->posDu = a == &z && kwNutShown() ? kwScaleDu(a) : getAxisPosDu(a);      // half nut: Z z linialu, silnik moze byc gdzie indziej
  v->originDu = stepsToDu(a, kwFrame(a) - a->originPos);
  const bool trk = a == &z && kwNutRun() && kwMan.proved;      // ogranicznik, ktory idzie za linialem: wewnetrzny, nie pokazuje sie
  v->hasStopA = !trk && a->leftStop != LONG_MAX;
  v->hasStopB = !trk && a->rightStop != LONG_MIN;
  v->stopADu = v->hasStopA ? stepsToDu(a, a->leftStop + a->originPos) : 0;
  v->stopBDu = v->hasStopB ? stepsToDu(a, a->rightStop + a->originPos) : 0;
  v->hasGuide = gi >= 0 && kwGuideOn[gi];
  v->guideDu = v->hasGuide ? stepsToDu(a, kwGuideSteps[gi] + a->originPos) : 0;
  v->scale = kwScaleOn(a);
  v->scaleDu = v->scale ? kwScaleDu(a) : 0;
  v->free = v->scale && a->kwFree;
}

static void kwManView(KwManView* v) {
  memset(v, 0, sizeof(*v));
  v->on = kwManual();
  if (!v->on) return;
  v->sel = kwMan.sel; v->fzDu = kwMan.fz; v->fxDu = kwMan.fx; v->pitchDu = kwMan.pitch; v->left = kwMan.left; v->inside = kwMan.inside; v->pick = kwMan.pick;
  v->hasSx = kwMan.has[0]; v->hasSz = kwMan.has[1];
  v->sxDu = v->hasSx ? -2 * kwManStopDu(0) : 0; v->szDu = v->hasSz ? kwManStopDu(1) : 0;
  v->dir = kwMan.dir; v->run = kwMan.run && isOn; v->carLock = kwCarLock(); v->same = kwMan.hx;
  v->nut = kwScaleNut; v->nutStand = kwNutRun() && kwMan.stand; v->screwDu = lround(z.screwPitch); v->nutFits = kwNutFits();
  if (v->run && kwMan.bound) {
    Axis* a = kwMan.ax == 'x' ? &x : &z;
    long to = kwMan.nut ? kwMan.at[1] - kwFrame(a) : kwMan.boundDir > 0 ? a->leftStop : a->rightStop;
    v->hasTogo = true;
    v->togoDu = stepsToDu(a, labs(to - (kwMan.nut ? kwScaleAt(1) - kwFrame(a) : a->pos))) * (a == &x ? 2 : 1);
  }
}

static KwUiState kwNow() {
  KwUiState s;
  memset(&s, 0, sizeof(s));
  s.mode = mode; s.duprDu = dupr; s.starts = starts; s.aux = auxForward; s.pick = kwPickIdx;
  s.coneE5 = lround(coneRatio * 100000.0); s.coneEndDu = kwThickDu;
  s.cutoff = kwCutoff && mode == MODE_CUT; s.ratioSet = kwRatioSet;
  kwAxisView(&x, -1, &s.x);
  kwAxisView(&z, -1, &s.z);
  return s;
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
  char b[300];
  char sa[24] = "null", sb[24] = "null", sc[48] = "null";
  if (v.hasStopA) snprintf(sa, sizeof(sa), "%.4f", v.stopADu / 10000.0);
  if (v.hasStopB) snprintf(sb, sizeof(sb), "%.4f", v.stopBDu / 10000.0);
  if (v.scale) snprintf(sc, sizeof(sc), "%.4f,\"free\":%s", v.scaleDu / 10000.0, v.free ? "true" : "false");
  snprintf(b, sizeof(b), "\"%s\":{\"pos\":%.4f,\"origin\":%.4f,\"act\":%s,\"ena\":%s,\"stopA\":%s,\"stopB\":%s,\"scale\":%s},", key,
           v.posDu / 10000.0, v.originDu / 10000.0, v.active ? "true" : "false", v.enabled ? "true" : "false", sa, sb, sc);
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
  s.mode = mode; s.on = kwLocked(); s.sync = spindlePosSync; s.measure = measure; s.duprDu = dupr; s.starts = starts;
  s.stepDu = moveStep; s.rpm = rpm;
  s.angleDeg = spindleModulo(spindlePos) * 360 / ENCODER_STEPS_FLOAT;
  s.turns = (float) abs(spindlePos) / ENCODER_STEPS_INT;
  kwAxisView(&x, 0, &s.x);
  kwAxisView(&z, 1, &s.z);
  s.setupIndex = setupIndex; s.lastSetupIndex = getLastSetupIndex(); s.ctx = ctx;
  s.spinManual = !kwSpinAuto();
  s.spinWait = 0;
  s.hold = kwPaused ? 2 : !isOn || !kwHold ? 0 : mode == MODE_TAP ? 2 : mode == MODE_GCODE ? (kwHoldLater() ? 1 : 2) : kwCycleHeld || kwSpinOff() || spindlePosSync != 0 ? 2 : 1;
  s.override = kwSpinHw() && kwProgOn() ? (int) round(kwOverride * 100) : 0;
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
  s.done = kwDone; s.takeDu = kwTakeDu; s.note = kwNote[0] && millis() - kwNoteAt < 5000 && !(kwNoteEstop && !kwEstopText());
  s.stage = kwStageNow(); s.danger = s.note && kwNoteDanger ? kwNote : NULL;
  { static char no[96]; s.startNo = kwStartNo(no, sizeof(no)); }
  s.ratioSet = kwRatioSet && coneRatio > 0; s.pickLeft = kwPickLeft; s.sharp = kwSharp; s.finishDu = kwFinishDu;
  // Z nadazy za wrzecionem tylko do predkosci przejazdu
  size_t progLen = kwProgLength();
  s.progPm = mode == MODE_GCODE && kwLocked() && progLen > 0 ? (int) (gcodeProgramCharIndex * 1000.0 / progLen) : 0;
  s.end = kwEnd; s.nowMs = now;
  for (int i = 0; i < 3; i++) { s.hasLim[i] = kwLimHas(i); s.limDu[i] = s.hasLim[i] ? kwLimDu(i) : 0; }
  s.limitsOk = kwLimitsOk; s.zeroXOk = kwZeroOk[0]; s.zeroZOk = kwZeroOk[1]; s.zeroSkip = kwZeroSkip;
  s.latch = kwLatchOn; s.latchDu = kwLatchOn ? stepsToDu(&x, kwLatchAt - kwFrame(&x) + x.originPos) : 0; s.parkStage = kwParkStage;
  s.passLimDu[0] = kwPassLimDu[0]; s.passLimDu[1] = kwPassLimDu[1]; s.alu = kwAlu; s.stillDu = kwOnNow();
  for (int i = 0; i < 2; i++) { s.scMm[i] = lround(kwScale[i].perMm * 100); s.scRev[i] = kwScale[i].rev; }
  s.scSep = kwScaleSep; s.scNut = kwScaleNut; s.scLimDu = kwScaleLimDu; s.scWait = kwScaleWait;
  s.taperSteps = kwSteps; s.cutoff = kwCutoff && mode == MODE_CUT; s.bladeDu = kwBladeDu; s.peckDu = kwPeckDu; s.partLenDu = kwCutLenDu; s.edgeTail = kwEdgeTail;
  s.progNeedsSpindle = mode == MODE_GCODE && kwProgWanted[0] && kwScan.spindle; s.progRpm = s.progNeedsSpindle ? kwScan.rpm : 0;
  s.progPause = kwActive && mode == MODE_GCODE && kwProgWanted[0] && kwScan.pauseFirst; s.progId = s.progPause ? kwScan.firstId : "";
  s.progToolIn = s.progPause && kwToolIn; s.progChuck = kwActive && mode == MODE_GCODE && kwProgWanted[0] && !kwLimHas(0) && !kwChuckSaid;
  kwPbpUi(&s);
  kwAwayUi(&s);
  static String stateText;
  const char* phase;
  kwPhase(s, &phase, &stateText);
  s.state = stateText.c_str();
  kwManView(&s.man);
  s.needReset = kwIoOk && (!kwIoGet().spin.safe || kwIoGet().spin.stop);
  s.tapFwd = lroundf(kwTapSet.fwd * 100); s.tapBack = lroundf(kwTapSet.back * 100); s.tapRpm = lroundf(kwTapSet.rpm); s.tapLenDu = kwTapLenDu;
  s.tapTurns = lroundf(kwTapTurns() * 100); s.tapAt = lroundf(kwTap.at() * 100); s.tapLeft = kwPickLeft; s.tapAsk = kwTapAsk && setupIndex == 1;
  s.tapPhase = kwTapOn() ? kwTap.phase() % KwTap::DONE : 0; s.tapHold = s.tapPhase && kwHold;
  s.maxRpm = (mode == MODE_THREAD || (kwManual() && kwMan.sel == 't' && mode < 2)) && dupr != 0 ? (int) min(9999.0, z.speedManualMove * (double) z.screwPitch / z.motorSteps * 60 / (labs(dupr) * max(1, starts))) : 0;

  if (kwNeedClassic) {
    kwNeedClassic = false;
    kwNextionSlow();
    toScreen("sendxy=0");
    toScreen("page 0");
    lcdHashLine0 = lcdHashLine1 = lcdHashLine2 = lcdHashLine3 = LCD_HASH_INITIAL;
  }
  if (kwActive) {
    if (kwLinkTick(now)) kwUi.render(s);
    while (int c = kwUi.takeAction()) kwPushAction(c, true);   // jedno dotkniecie, kilka czynnosci (BORE, CHAMFER)
    kwLastState = s;
  }

  // status JSON dla Pi
  if (kwV2Mask == 0) return;
  String o = "";
  o.reserve(sizeof(kwStatusBuf));
  o += "{\"t\":\"st\",";
  char b[320];
  snprintf(b, sizeof(b), "\"on\":%s,\"sync\":%d,\"mode\":%d,\"measure\":%d,\"pitch\":%.5f,\"starts\":%d,\"step\":%.5f,"
           "\"rpm\":%d,\"angle\":%.2f,\"turns\":%.2f,", s.on ? "true" : "false", spindlePosSync, mode, measure,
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
  static const char* ends[7] = {"", "done", "stopped", "estop", "error", "pass", "away"};
  snprintf(b, sizeof(b), "\"end\":\"%s\",\"done\":%d,\"take\":%.4f,\"left\":%s,\"sharp\":%s,\"finish\":%.3f,\"maxRpm\":%d,\"ratioSet\":%s,", ends[kwEnd], kwDone,
           kwDone == 2 ? kwTakeDu / 10000.0 : 0.0, kwPickLeft ? "true" : "false", kwSharp ? "true" : "false", kwFinishDu / 10000.0, s.maxRpm, s.ratioSet ? "true" : "false");
  o += b;
  {
    kwJsonStr(&o, "phase", phase);
    kwJsonStr(&o, "state", stateText);
    kwPbpJson(s, &o);
    kwAwayJson(&o);
  }
  if (s.alarm) kwJsonStr(&o, "alarm", String(s.alarm));
  kwJsonStr(&o, "stage", KW_ST_NAME[s.stage]);
  if (s.danger) kwJsonStr(&o, "danger", String(s.danger));
  if (s.startNo) kwJsonStr(&o, "startNo", String(s.startNo));
  char lim[3][16];
  for (int i = 0; i < 3; i++) if (s.hasLim[i]) snprintf(lim[i], sizeof(lim[i]), "%.4f", s.limDu[i] / 10000.0); else snprintf(lim[i], sizeof(lim[i]), "null");
  snprintf(b, sizeof(b), "\"lim\":{\"chuck\":%s,\"tail\":%s,\"xout\":%s,\"ok\":%s},\"zero\":{\"x\":%s,\"z\":%s,\"skip\":%s},\"rough\":\"%s\",", lim[0], lim[1], lim[2], s.limitsOk ? "true" : "false",
           s.zeroXOk ? "true" : "false", s.zeroZOk ? "true" : "false", s.zeroSkip ? "true" : "false", s.taperSteps ? "steps" : "along");
  o += b;
  if (s.latch) snprintf(b, sizeof(b), "\"latch\":{\"x\":%.4f,\"d\":%.4f},", s.latchDu / 10000.0, 2 * labs(s.latchDu) / 10000.0); else snprintf(b, sizeof(b), "\"latch\":null,");
  o += b;
  {
    KwDeep dp;
    char ask[96] = "", dj[200] = "null";
    KwUiState gs = s;
    if (kwPbpOn() && mode != MODE_THREAD && !kwOncePasses) { gs.done = 2; gs.takeDu = kwPbpTake; }
    if (!s.on && mode != MODE_GCODE && kwPassGuard(gs, &dp)) {
      kwDeepAsk(gs, dp, ask, sizeof(ask));
      snprintf(dj, sizeof(dj), "{\"each\":%.4f,\"limit\":%.4f,\"need\":%d,\"peck\":%.4f,\"once\":%s,\"face\":%s,\"ask\":\"%s\"}", dp.eachDu / 10000.0, dp.limDu / 10000.0, dp.need, dp.peckDu / 10000.0,
               dp.once ? "true" : "false", dp.face ? "true" : "false", ask);
    }
    snprintf(b, sizeof(b), "\"passLim\":{\"steel\":%.4f,\"alu\":%.4f},\"material\":\"%s\",\"still\":%.4f,\"deep\":%s,", s.passLimDu[0] / 10000.0, s.passLimDu[1] / 10000.0, s.alu ? "alu" : "steel", kwStillNow() / 10000.0, dj);
    o += b;
  }
  char len[16];
  if (s.partLenDu >= 0) snprintf(len, sizeof(len), "%.4f", s.partLenDu / 10000.0); else snprintf(len, sizeof(len), "null");
  snprintf(b, sizeof(b), "\"cutoff\":%s,\"blade\":%.3f,\"peck\":%.3f,\"len\":%s,\"edge\":\"%s\",\"prg\":{\"spindle\":%s,\"rpm\":%d,\"pause\":%s,\"id\":\"%s\",\"toolIn\":%s,\"chuck\":%s},\"reset\":%s,", s.cutoff ? "true" : "false",
           s.bladeDu / 10000.0, s.peckDu / 10000.0, len, s.edgeTail ? "tail" : "chuck", s.progNeedsSpindle ? "true" : "false", s.progRpm, s.progPause ? "true" : "false", s.progId, s.progToolIn ? "true" : "false", s.progChuck ? "true" : "false", s.needReset ? "true" : "false");
  o += b;
  kwJsonStr(&o, "prompt", prompt);
  if (mode == MODE_TAP || kwG84On) {
    static const char* ph[4] = {"", "in", "back", "out"};
    char tl[16] = "null", tt[16] = "null";
    const KwTapSet& q = kwG84On ? kwG84Set : kwTapSet;
    float all = kwG84On ? q.turns : kwTapTurns();
    if (all > 0) snprintf(tt, sizeof(tt), "%.2f", all);
    if (!kwG84On && kwTapLenDu > 0) snprintf(tl, sizeof(tl), "%.3f", kwTapLenDu / 10000.0);
    snprintf(b, sizeof(b), "\"tap\":{\"fwd\":%.2f,\"back\":%.2f,\"rpm\":%d,\"len\":%s,\"turns\":%s,\"at\":%.2f,\"phase\":\"%s\",\"go\":\"%s\",\"left\":%s,\"stuck\":%s,\"ask\":\"%s\"},", q.fwd, q.back, (int) q.rpm,
             tl, tt, kwTap.at(), s.tapHold ? "hold" : ph[s.tapPhase], ph[s.tapPhase], (kwG84On ? q.left : kwPickLeft) ? "true" : "false", s.tapHold && kwTap.stuck() ? "true" : "false", isOn || setupIndex != 1 ? "" : kwTapAsk ? "out" : "start");
    o += b;
  } else o += "\"tap\":null,";
  if (mode == MODE_GCODE) {
    snprintf(b, sizeof(b), "\"gc\":{\"index\":%d,\"count\":%d,\"progress\":%.3f,", gcodeProgramIndex, gcodeProgramCount,
             s.progPm / 1000.0);
    o += b;
    kwJsonStr(&o, "prog", gname);
    String c = kwLocked() ? gcodeCommand.substring(0, 40) : String("");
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
  if (s.x.scale || s.z.scale || s.scNut) {
    snprintf(b, sizeof(b), "\"sc\":{\"x\":%.2f,\"z\":%.2f,\"xrev\":%s,\"zrev\":%s,\"sep\":%s,\"limit\":%.2f,\"wait\":%d,\"nut\":%s},", s.scMm[0] / 100.0, s.scMm[1] / 100.0,
             s.scRev[0] ? "true" : "false", s.scRev[1] ? "true" : "false", s.scSep ? "true" : "false", s.scLimDu / 10000.0, s.scWait, s.scNut ? "true" : "false");
    o += b;
  }
  if (kwCarLock()) o += "\"cl\":true,";
  if (kwMdOn()) {
    snprintf(b, sizeof(b), "\"md\":\"%s\",\"mdNow\":%s%s%s,", kwIoGet().manual ? "manual" : "auto", kwMdNow ? "\"" : "", kwMdNow == 1 ? "manual" : kwMdNow == 2 ? "auto" : "null", kwMdNow ? "\"" : "");
    o += b;
    if (s.man.on) {
      char sx[24] = "null", sz[24] = "null", tg[24] = "null";
      if (s.man.hasSx) snprintf(sx, sizeof(sx), "%.4f", s.man.sxDu / 10000.0);
      if (s.man.hasSz) snprintf(sz, sizeof(sz), "%.4f", s.man.szDu / 10000.0);
      if (s.man.hasTogo) snprintf(tg, sizeof(tg), "%.2f", s.man.togoDu / 10000.0);
      snprintf(b, sizeof(b), "\"man\":{\"sel\":\"%c\",\"fz\":%.4f,\"fx\":%.4f,\"pitch\":%.4f,\"pick\":%d,\"left\":%s,\"in\":%s,\"sx\":%s,\"sz\":%s,\"dir\":%d,\"same\":%s,\"togo\":%s},",
               s.man.sel, s.man.fzDu / 10000.0, s.man.fxDu / 10000.0, s.man.pitchDu / 10000.0, s.man.pick, s.man.left ? "true" : "false", s.man.inside ? "true" : "false", sx, sz, s.man.dir, s.man.same ? "true" : "false", tg);
      o += b;
      if (s.man.nut) { o.remove(o.length() - 2); snprintf(b, sizeof(b), ",\"nut\":true,\"fits\":%s,\"stand\":%s,\"proved\":%s},", s.man.nutFits ? "true" : "false", s.man.nutStand ? "true" : "false", kwNutRun() && kwMan.proved ? "true" : "false"); o += b; }
    }
  }
  snprintf(b, sizeof(b), "\"io\":{\"ok\":%s,\"err\":%lu},", kwIoOk ? "true" : "false", (unsigned long) kwIoErrors);
  o += b;
  snprintf(b, sizeof(b), "\"sp\":{\"auto\":%s,\"wait\":%d,\"cmd\":%d,\"ov\":%d,\"prog\":%s,\"run\":%s,\"perm\":%s,\"frozen\":%s,\"rel\":%s,\"ctl\":%s,\"css\":%.0f,\"cap\":%.0f,\"max\":%d},",
           kwSpinAuto() ? "true" : "false", s.spinWait, (int) (kwTapOn() ? kwTap.rpm() : kwSpinOut.rpm), (int) round(kwSpinOut.override * 100), kwSpinOut.fromProgram || kwTapOn() ? "true" : "false", kwProgOn() ? "true" : "false", !kwIoOk || kwIoGet().spin.safe ? "true" : "false",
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
  String t, name, gcode, axis, screen, part, tool;
  double code = 0, value = 0, dia = 0, pos = 0, raw = 0;
  long id = 0;
  bool press = true, capture = false, hasValue = false, hasDia = false, hasPos = false, hasRaw = false, axisNull = false;
  bool hasCapture = false, hasTake = false;
  int pbpOn = -1;
  double pbpTake = 0;
  // setup
  unsigned hasSetup = 0;
  float sTap[4] = {-1, -1, -1, -1};      // tapFwd, tapBack, tapRpm, tapLen (null = 0 = bez dlugosci)
  float sCone = 0, sThick = 0;
  bool here = false, clear = false;   // stopset, limit: z pozycji noza, nie wpisany
  String which, rough, material;
  double sLimS = -1, sLimA = -1, sStill = 0;
  int sCut = -1;
  float sLen = -1, sBlade = -1, sPeck = -1;
  double sMode = 0, sPitch = 0, sStarts = 1, sPasses = 0, sPick = -1, sStop[4] = {0, 0, 0, 0};
  bool sAux = true;
  // scales: linialy; -1 = bez zmian
  double scPer[2] = {-1, -1}, scLim = -1, scWait = -1;
  int8_t scRev[2] = {-1, -1}, scSep = -1, scNut = -1;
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
      else if (key == "tool") j->tool = v;
      else if (key == "which") j->which = v;
      else if (key == "rough") { j->rough = v; j->hasSetup |= 4096; }
      else if (key == "material") { j->material = v; j->hasSetup |= 16384; }
    } else if (*p == 't' || *p == 'f') {
      bool v = *p == 't';
      p += v ? 4 : 5;
      if (key == "press") j->press = v;
      else if (key == "here") j->here = v;
      else if (key == "clear") j->clear = v;
      else if (key == "xrev") j->scRev[0] = v;
      else if (key == "zrev") j->scRev[1] = v;
      else if (key == "sep") j->scSep = v;
      else if (key == "nut") j->scNut = v;
      else if (key == "cutoff") { j->sCut = v; j->hasSetup |= 4096; }
      else if (key == "aux") { j->sAux = v; j->hasSetup |= 16; }
      else if (key == "capture") { j->capture = v; j->hasCapture = true; }
      else if (key == "on") j->pbpOn = v;
    } else if (*p == 'n') {
      p += 4;
      if (key == "axis") j->axisNull = true;
      else if (key == "material") j->hasSetup |= 16384;
      else if (key == "tapLen") { j->sTap[3] = 0; j->hasSetup |= 8192; }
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
      else if (key == "take") { j->pbpTake = v; j->hasTake = true; }
      else if (key == "size") j->raw = v;
      else if (key.startsWith("tap")) { int i = key == "tapFwd" ? 0 : key == "tapBack" ? 1 : key == "tapRpm" ? 2 : key == "tapLen" ? 3 : -1; if (i >= 0) { j->sTap[i] = v; j->hasSetup |= 8192; } }
      else if (key == "mode") { j->sMode = v; j->hasSetup |= 1; }
      else if (key == "pitch") { j->sPitch = v; j->hasSetup |= 2; }
      else if (key == "starts") { j->sStarts = v; j->hasSetup |= 4; }
      else if (key == "passes") { j->sPasses = v; j->hasSetup |= 8; }
      else if (key == "zr") { j->sStop[0] = v; j->hasSetup |= 32; }
      else if (key == "zl") { j->sStop[1] = v; j->hasSetup |= 64; }
      else if (key == "xo") { j->sStop[2] = v; j->hasSetup |= 128; }
      else if (key == "xi") { j->sStop[3] = v; j->hasSetup |= 256; }
      else if (key == "cone") { j->sCone = v; j->hasSetup |= 1024; }
      else if (key == "len") { j->sLen = v; j->hasSetup |= 4096; }
      else if (key == "blade") { j->sBlade = v; j->hasSetup |= 4096; }
      else if (key == "peck") { j->sPeck = v; j->hasSetup |= 4096; }
      else if (key == "thick") { j->sThick = v; j->hasSetup |= 2048; }
      else if (key == "pick") { j->sPick = v; j->hasSetup |= 512; }
      else if (key == "still") { j->sStill = v; j->hasSetup |= 32768; }
      else if (key == "steel") j->sLimS = v;
      else if (key == "alu") j->sLimA = v;
      else if (key == "x") j->scPer[0] = v;
      else if (key == "z") j->scPer[1] = v;
      else if (key == "limit") j->scLim = v;
      else if (key == "wait") j->scWait = v;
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
    if (code < 1 || (code > 255 && (code < KW_TAP || code > KW_TAP_HAND) && code != KW_NUM_CANCEL && code != KW_GUIDE_CLEAR && (code < KW_AWAY || code > KW_PBP_LAST) && !kwManCode(code) && (code < KW_FIELD_SET || code >= KW_PICK + 200))) kwReply(num, j.id, "unknown action code");
    else if (code == B_ON || (code >= KW_MAN_XIN && code <= KW_MAN_THREAD)) kwReply(num, j.id, "start only on the machine");
    else if (code == B_LEFT || code == B_RIGHT || code == B_UP || code == B_DOWN) kwReply(num, j.id, "the axes move only on the machine");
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
    if (kwIoOk && !kwSpinAuto()) kwReply(num, j.id, "Set SPINDLE to ELS");        // BYPASS: the ELS does not hold the spindle position
    else { kwCZero = spindleModulo(spindlePos); kwReply(num, j.id, NULL); }
  } else if (j.t == "select") {
    if (kwLocked()) kwReply(num, j.id, "mode is on");
    else if (!kwValidName(j.name)) kwReply(num, j.id, "bad name");
    else if (kwFindProgram(j.name) < 0) kwReply(num, j.id, "no such program");
    else if (mode != MODE_GCODE && kwMdWord(MODE_GCODE)) { kwHush(); kwReply(num, j.id, kwMdWord(MODE_GCODE)); }
    else { kwSelectName = j.name; kwPushAction(KW_SELECT_PROG, true); kwReply(num, j.id, NULL); }
  } else if (j.t == "toolin") {              // the tool of the first pause of the chosen program is in and touched: START cuts without the pause. name "" = no
    KwStopCmd c = {num, j.id, 21, false, false, 0, 0};
    snprintf(c.name, sizeof(c.name), "%s", j.name.c_str()); snprintf(c.tool, sizeof(c.tool), "%s", j.tool.c_str());
    if (kwStopQ && xQueueSend(kwStopQ, &c, 0) == pdTRUE) kwPushAction(KW_STOPSET, true); else kwReply(num, j.id, "busy, try again");
  } else if (j.t == "guide") {
    if (j.axisNull || j.axis == "") {
      kwGuideDrop();
      kwReply(num, j.id, NULL);
    } else if (kwLocked()) {
      kwReply(num, j.id, "mode is on");
    } else if (kwFlush(), j.axis == "x" && (j.hasDia || j.hasPos)) {
      long du;
      if (j.hasDia) {
        long cur = getAxisPosDu(&x);
        du = (long) (fabs(j.dia) / 2 * 10000 + 0.5);
        if (cur <= 0) du = -du;
      } else {
        du = (long) (j.pos * 10000 + (j.pos >= 0 ? 0.5 : -0.5));
      }
      kwGuideSet(0, duToSteps(&x, du) - x.originPos);
      kwReply(num, j.id, NULL);
    } else if (j.axis == "z" && j.hasPos) {
      long du = (long) (j.pos * 10000 + (j.pos >= 0 ? 0.5 : -0.5));
      kwGuideSet(1, duToSteps(&z, du) - z.originPos);
      kwReply(num, j.id, NULL);
    } else {
      kwReply(num, j.id, "guide: axis x (dia|pos) or z (pos)");
    }
  } else if (j.t == "setup") {
    // caly cykl naraz: mode, pitch (mm, ujemny = lewy), starts, passes, aux, zr / zl (Z), xo / xi (promien ze znakiem), pick
    if (kwLocked() || inNumpad || kwSetupPending) kwReply(num, j.id, kwLocked() ? "mode is on" : "busy, try again");
    else if (j.hasSetup & 1 && (j.sMode < 0 || j.sMode > 13)) kwReply(num, j.id, "mode 0..13");
    else if (j.hasSetup & 1 && (int) j.sMode != mode && kwMdWord((int) j.sMode)) { kwHush(); kwReply(num, j.id, kwMdWord((int) j.sMode)); }
    else if ((j.hasSetup & 96) == 96 && j.sStop[1] <= j.sStop[0]) kwReply(num, j.id, "end Z must be larger than start Z");
    else if (((j.hasSetup & 128) && j.sStop[2] > 0) || ((j.hasSetup & 256) && j.sStop[3] > 2)) kwReply(num, j.id, "X is negative on the operator side");
    else if ((j.hasSetup & 384) == 384 && j.sStop[2] >= j.sStop[3]) kwReply(num, j.id, "the outer diameter must be larger than the inner one");
    else if (((j.hasSetup & 128) && fabs(j.sStop[2]) > 125) || ((j.hasSetup & 256) && fabs(j.sStop[3]) > 125)) kwReply(num, j.id, "the lathe swings 250 mm at most");
    else if (j.hasSetup & 1024 && (j.sCone <= 0 || j.sCone > 12)) kwReply(num, j.id, "taper out of range");
    else if (j.hasSetup & 2 && (j.sPitch == 0 || fabs(j.sPitch) * 10000 > DUPR_MAX)) kwReply(num, j.id, "pitch out of range");
    else if ((j.sBlade > 0 && (j.sBlade < 0.5 || j.sBlade > 6)) || (j.sPeck > 0 && j.sPeck < 0.2) || j.sLen > 600) kwReply(num, j.id, "blade 0.5..6, peck 0 or 0.2.., len up to 600");
    else if (j.hasSetup & 8192 && (j.hasSetup & 1 ? j.sMode != 13 : mode != MODE_TAP)) kwReply(num, j.id, "tap keys need mode 13");
    else if (j.hasSetup & 8192 && !kwTapOk(j.sTap[0] >= 0 ? j.sTap[0] : kwTapSet.fwd, j.sTap[1] >= 0 ? j.sTap[1] : kwTapSet.back)) kwReply(num, j.id, "tapFwd 0.25..20, tapBack 0..10 and less than tapFwd");
    else if (j.sTap[2] >= 0 && (j.sTap[2] < KW_TAP_RPM_MIN || j.sTap[2] > KW_TAP_RPM_MAX)) kwReply(num, j.id, "tapRpm 10..200");
    else if (j.sTap[3] > 0 && (j.hasSetup & 2 ? j.sPitch == 0 : mode != MODE_TAP || dupr == 0)) kwReply(num, j.id, "tapLen needs the thread pitch");
    else if (j.sTap[3] > 0 && (j.sTap[3] * 10000 > 200 * (j.hasSetup & 2 ? fabs(j.sPitch) * 10000 : labs(dupr)))) kwReply(num, j.id, "tapLen: up to 200 turns");
    else if (j.hasSetup & 4 && (j.sStarts < 1 || j.sStarts > STARTS_MAX)) kwReply(num, j.id, "starts out of range");
    else if (j.hasSetup & 8 && (j.sPasses < 1 || j.sPasses > PASSES_MAX)) kwReply(num, j.id, "passes out of range");
    else if (j.hasSetup & 32768 && !(j.sStill >= 0.05 && j.sStill <= 250)) kwReply(num, j.id, "still: 0.05 to 250");
    else if (j.hasSetup & 32768 && (j.hasSetup & 1 ? j.sMode : mode) != MODE_CONE && (j.hasSetup & 1 ? j.sMode : mode) != MODE_TURN) kwReply(num, j.id, "still: Taper and Turn only");
    else if (j.hasSetup & 16384 && j.material.length() && j.material != "steel" && j.material != "alu" && j.material != "aluminium" && j.material != "aluminum") kwReply(num, j.id, "material: steel or alu");
    else {
      KwCycle u;
      memset(&u, 0, sizeof(u));
      u.tap = j.hasSetup & 8192; u.tapFwd = j.sTap[0]; u.tapBack = j.sTap[1]; u.tapRpm = j.sTap[2]; u.tapLen = j.sTap[3];
      u.mode = j.hasSetup & 1; u.modeV = (int) j.sMode;
      u.pitch = j.hasSetup & 2; u.pitchDu = (long) round(j.sPitch * 10000);
      u.starts = j.hasSetup & 4; u.startsV = (int) j.sStarts;
      u.passes = j.hasSetup & 8; u.passesV = (int) j.sPasses;
      u.aux = j.hasSetup & 16; u.auxV = j.sAux;
      u.cone = j.hasSetup & 1024; u.coneV = j.sCone; u.thickDu = j.hasSetup & 2048 ? lround(j.sThick * 10000) : -1;
      for (int i = 0; i < 4; i++) { u.stop[i] = j.hasSetup & (32 << i); u.stopDu[i] = (long) round(j.sStop[i] * 10000); }
      u.pick = j.hasSetup & 512 ? (int) j.sPick : -1;
      u.lenDu = j.sLen >= 0 ? lround(j.sLen * 10000) : -1; u.bladeDu = j.sBlade > 0 ? lround(j.sBlade * 10000) : -1; u.peckDu = j.sPeck >= 0 ? lround(j.sPeck * 10000) : -1;
      u.mat = j.hasSetup & 16384 ? (j.material == "alu" || j.material == "aluminium" || j.material == "aluminum") : (j.hasSetup & 1) ? 0 : -1;
      u.stillDu = j.hasSetup & 32768 ? lround(j.sStill * 10000) : 0;
      u.cut = j.sCut; u.rough = j.rough == "steps" ? 1 : j.rough == "along" ? 0 : -1;
      kwCycle = u;
      kwSetupPending = true;
      kwPushAction(KW_SETUP, true);
      kwReply(num, j.id, NULL);
    }
  } else if (j.t == "pos") {
    int i = j.axis == "x" ? 0 : j.axis == "z" ? 1 : -1;
    if (i < 0 || !j.hasPos) kwReply(num, j.id, "pos: axis x|z and pos");
    else if (isOn || inNumpad) kwReply(num, j.id, isOn ? "mode is on" : "busy, try again");
    else {
      KwStopCmd c = {num, j.id, (int8_t) (4 + i), false, false, (long) lround(j.pos * 10000)};
      if (kwStopQ && xQueueSend(kwStopQ, &c, 0) == pdTRUE) kwPushAction(KW_STOPSET, true); else kwReply(num, j.id, "busy, try again");
    }
  } else if (j.t == "stopset") {
    // stop at an absolute position: side "a" = left (Z) / X+, "b" = right (Z) / X-; no pos = clear
    int ax = j.axis == "x" ? 2 : j.axis == "z" ? 0 : -1;
    if (ax < 0 || (j.name != "a" && j.name != "b")) kwReply(num, j.id, "stopset: axis x|z, side a|b");
    else if (kwLocked()) kwReply(num, j.id, "mode is on");
    else {
      KwStopCmd c = {num, j.id, (int8_t) (ax + (j.name == "a" ? 1 : 0)), !j.hasPos, j.here, (long) lround(j.pos * 10000)};
      if (kwStopQ && xQueueSend(kwStopQ, &c, 0) == pdTRUE) kwPushAction(KW_STOPSET, true);   // odpowiada watek klawiatury
      else kwReply(num, j.id, "busy, try again");
    }
  } else if (j.t == "park") {                // the TOOL AWAY place: here, x (Ø) and z, or clear
    if ((!j.here && !j.clear && (j.scPer[0] <= 0 || j.scPer[1] == -1)) || j.scPer[0] > 250) kwReply(num, j.id, "park: here, x (Ø) and z, or clear");
    else if (kwLocked() && !kwPaused) kwReply(num, j.id, "mode is on");
    else {
      KwStopCmd c = {num, j.id, 20, j.clear, j.here, (long) lround(j.scPer[0] * 10000), (long) lround(j.scPer[1] * 10000)};
      if (kwStopQ && xQueueSend(kwStopQ, &c, 0) == pdTRUE) kwPushAction(KW_STOPSET, true); else kwReply(num, j.id, "busy, try again");
    }
  } else if (j.t == "latch") {               // the bar: on = remember where X stands now, on false = forget it
    kwPushAction(j.pbpOn == 0 ? KW_BAR_CANCEL : KW_BAR_HERE, true);
    kwReply(num, j.id, NULL);
  } else if (j.t == "limit") {
    int i = j.which == "chuck" ? 0 : j.which == "tail" ? 1 : j.which == "xout" ? 2 : -1;
    if (i < 0 || (!j.here && !j.clear && !j.hasPos)) kwReply(num, j.id, "limit: which chuck|tail|xout, here, pos or clear");
    else if (kwLocked()) kwReply(num, j.id, "mode is on");
    else {
      KwStopCmd c = {num, j.id, (int8_t) (10 + i), j.clear, j.here, (long) lround(j.pos * 10000)};
      if (kwStopQ && xQueueSend(kwStopQ, &c, 0) == pdTRUE) kwPushAction(KW_STOPSET, true); else kwReply(num, j.id, "busy, try again");
    }
  } else if (j.t == "passlimit") {
    if ((j.sLimS < 0 && j.sLimA < 0) || (j.sLimS >= 0 && (j.sLimS < 0.2 || j.sLimS > 20)) || (j.sLimA >= 0 && (j.sLimA < 0.2 || j.sLimA > 20))) kwReply(num, j.id, "passlimit: steel and / or alu, Ø 0.2 to 20");
    else if (kwLocked()) kwReply(num, j.id, "mode is on");
    else {
      if (j.sLimS >= 0) kwPassLimSet(0, lround(j.sLimS * 10000));
      if (j.sLimA >= 0) kwPassLimSet(1, lround(j.sLimA * 10000));
      kwReply(num, j.id, NULL);
    }
  } else if (j.t == "scales") {              // x, z: impulsow na mm, 0 = nie ma linialu
    const char* no = NULL;
    if (kwLocked()) no = "mode is on";
    for (int k = 0; k < 2 && !no; k++) if (j.scPer[k] >= 0 && j.scPer[k] != 0 && (j.scPer[k] < 10 || j.scPer[k] > 5000)) no = "scales: x and z 10 to 5000 counts per mm, 0 = no scale";
    if (!no) no = kwScaleSetAll(j.scSep, j.scLim < 0 ? -1 : lround(j.scLim * 10000), j.scWait < 0 ? -1 : lround(j.scWait), j.scNut);
    for (int k = 0; k < 2 && !no; k++) if (j.scPer[k] >= 0 || j.scRev[k] >= 0) no = kwScaleSet(k, j.scPer[k] < 0 ? -1 : j.scPer[k] > 0, j.scPer[k], j.scRev[k]);
    kwReply(num, j.id, no);
  } else if (j.t == "pbp") {                 // PASS BY PASS: on = true / false, take = Ø (FACE: mm) of the next pass; THREAD: take 0 = ELS suggests
    if (kwLocked()) kwReply(num, j.id, "mode is on");
    else if (j.pbpOn < 0 && !j.hasTake) kwReply(num, j.id, "pbp: on and / or take");
    else if (j.hasTake && (j.pbpTake < 0 || j.pbpTake > 20)) kwReply(num, j.id, "pbp: take 0 to 20 mm");
    else if (j.hasTake && j.pbpTake < 0.01 && j.pbpTake != 0) kwReply(num, j.id, "pbp: take at least 0.01 mm");
    else if (mode != MODE_TURN && mode != MODE_FACE && mode != MODE_THREAD) kwReply(num, j.id, "pass by pass is for Turn, Bore, Face and Thread");
    else if (j.hasTake && j.pbpTake == 0 && mode != MODE_THREAD) kwReply(num, j.id, "pbp: take at least 0.01 mm");
    else {
      kwPbpCmdOn = j.pbpOn; kwPbpCmdTake = j.hasTake ? lround(j.pbpTake * 10000) : -1;
      kwPushAction(KW_PBP, true);
      kwReply(num, j.id, NULL);
    }
  } else if (j.t == "deepok") {
    kwPushAction(KW_DEEP_OK, true);
    kwReply(num, j.id, NULL);
  } else if (j.t == "limitok") {
    kwPushAction(KW_LIM_OK, true);
    kwReply(num, j.id, NULL);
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
    kwAlu = false;                           // material mowi Pi: bez Pi wartosc dla stali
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
