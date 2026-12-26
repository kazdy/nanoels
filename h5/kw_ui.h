// KW UI: interfejs Nextion 800x480 rysowany z firmware (fork kazdy/nanoels, galaz kaz-els).
// Przenosny C++ (bez Arduino): ten sam kod dziala na ESP32 i w symulatorze kw/sim.
// Projekt HMI zawiera tylko pusta strone i czcionki (kw/docs/nextion-hmi.md).
#pragma once
#include <stdint.h>
#include "kw_matrix.h"   // the state matrix (kw/matrix/matrix.json): what works when, what START needs

// Czcionki w projekcie HMI (kolejnosc dodania w Nextion Editorze).
enum KwFont { KW_F_S = 0, KW_F_M = 1, KW_F_L = 2, KW_F_XL = 3, KW_F_XXL = 4 };

// Kody akcji uzywane tylko przez adapter w h5.ino (poza zakresem B_* 1..255).
enum KwAdapterCode {
  KW_TAP = 290,          // tryb TAP / DIE; dalej wpisana liczba: obroty w przod, w tyl, obr/min, dlugosc gwintu (0 = bez)
  KW_TAP_FWD = 291, KW_TAP_BACK, KW_TAP_RPM, KW_TAP_LEN,
  KW_TAP_OUT = 295,      // BACK OUT: w pracy i w pauzie od razu, na stojacej maszynie pyta i czeka na START
  KW_TAP_HAND = 296,     // gwint prawy / lewy
  KW_NUM_CANCEL = 301,   // porzuc wpisywana liczbe
  KW_UI_CLASSIC = 302,   // wroc do klasycznego interfejsu (h5.tft)
  KW_XDIA_TOGGLE = 303,  // X jako srednica / promien
  KW_GUIDE_CLEAR = 304,  // usun cel prowadzenia
  KW_MAN_CLEAR_X = 297, KW_MAN_CLEAR_Z = 299,   // MANUAL: usun ogranicznik X / Z (298 to KW_STOPSET, 305..308 zajete w kw_glue.h)
  KW_MAN_RIGHT = 300, KW_MAN_LEFT = 309, KW_MAN_OUTSIDE = 399,   // MANUAL, THREAD: gwint prawy / lewy / zewnatrz (wewnatrz: 353)
  KW_FIELD_SET = 310,    // 310 + KwField: wpisana liczba trafia do pola (Ø, Z, przejscia, posuw)
  KW_FIELD_HERE = 320,   // 320 + KwField: ogranicznik tu, gdzie stoi noz
  KW_FIELD_CLEAR = 330,  // 330 + KwField: usun ogranicznik; 330 = usun wszystkie
  KW_NEWPART = 342,      // po cyklu: nastepna taka sama sztuka, wszystkie przejscia od nowa
  KW_SPRING = 343,       // po cyklu: jeszcze raz ostatnie przejscie
  KW_DEEPER = 344,       // po gwincie: 0,05 mm glebiej, jedno przejscie
  KW_INSERT = 345,       // plytka do gwintu: pelny zarys / ostry czubek 60 stopni
  KW_MEASURED = 348,     // wpisana Ø zmierzona: po cyklu w miejscu ostatniego skrawania, inaczej tam, gdzie stoi noz
  KW_FINISH = 349,       // naddatek na ostatnie przejscie: 0 / 0,05 / 0,1 / 0,2 mm
  KW_PREP = 346,         // przygotowanie pod gwint: TURN na Ø walka albo otworu, potem powrot do gwintu
  KW_ZIS = 347,          // wpisana liczba to pozycja Z tutaj
  KW_PROG = 600,         // 600 + n: wybierz program n z pamieci
  KW_SIDE = 340,         // zewnatrz / wewnatrz
  KW_DOT = 341,          // kropka dziesietna we wpisywanej liczbie
  KW_TAPER_HALF = 350, KW_TAPER_FULL, KW_TAPER_RATIO,   // wpisana liczba to pol kata, caly kat albo n w 1 : n
  KW_MAN_INSIDE = 353,   // MANUAL, THREAD: wewnatrz
  KW_MAN_XIN = 354, KW_MAN_XOUT = 355, KW_MAN_ZCHUCK = 356, KW_MAN_ZTAIL = 357,   // MANUAL: start osi (tylko na maszynie, nigdy z Pi)
  KW_MAN_THREAD = 358,   // MANUAL: start gwintu (Z, kierunek z wrzeciona i gwintu prawy / lewy)
  KW_MAN_STOP = 359,     // MANUAL: stop (jak STOP cyklu)
  KW_MAN_SEL_Z = 360, KW_MAN_SEL_X = 361, KW_MAN_SEL_T = 362,   // MANUAL: FEED Z / FEED X / THREAD
  KW_MAN_FEED = 363,     // wpisana liczba: posuw wybranej osi albo skok gwintu
  KW_MAN_PLUS = 364, KW_MAN_MINUS = 365,   // posuw o 0,01
  KW_MAN_HERE_X = 366, KW_MAN_HERE_Z = 367,   // ogranicznik tu, gdzie stoi noz
  KW_MAN_STOP_X = 368, KW_MAN_STOP_Z = 369,   // wpisana liczba to ogranicznik: X jako Ø, Z od czola
  KW_LIM_CHUCK = 370, KW_LIM_TAIL, KW_LIM_XOUT,   // granica maszyny tu, gdzie stoi noz: szczeki, konik, X na zewnatrz
  KW_LIM_CLEAR = 375,    // 375 + 0 / 1 / 2: usun te granice
  KW_TAPER_STEPS = 378,  // stozek: z preta (najpierw schodki) / juz zgrubnie zrobiony
  KW_LIM_OK = 379,       // po wlaczeniu: granice nadal sie zgadzaja
  KW_CUTOFF = 380,       // tryb CUTOFF (MODE_CUT z wlasnymi wymiarami); samo K_MODE_CUT = GROOVE
  KW_BLADE = 381, KW_PARTLEN, KW_PECK,   // wpisana liczba: szerokosc przecinaka, dlugosc czesci, wiercenie co ile (0 = bez)
  KW_EDGE = 384,         // ktora krawedz przecinaka dotknela czola
  KW_TAPER = 385,        // 385 + n: gotowy stozek kwTapers[n]
  KW_THEME = 397,        // ekran jasny / ciemny (adapter moze zapamietac KwUi::light())
  KW_MAN_STOP_ZNEG = 398,   // wpisana liczba ze znakiem minus: ogranicznik Z po stronie konika
  KW_PICK = 400,         // 400 + n: szybki wybor kwPicks[n]; 500 + n: ten sam gwint, lewy
  KW_MAN_SET = 1200,     // MANUAL: 1200 + n = posuw wybranej osi n setnych mm na obrot (suwak, FINE / NORMAL / ROUGH); n 1..60
  KW_MAN_NEW = 1261,     // MANUAL, THREAD: NEW THREAD, zapomnij nitke; nastepny START THREAD zaczyna nowa
  KW_SC = 1265,          // linialy, wpisana liczba: impulsy na mm X, Z, granica roznicy, czas serwa (ms)
  KW_SC_ON = 1269,       // linial X zamontowany albo nie; +1 Z
  KW_SC_REV = 1271,      // liczy w druga strone X; +1 Z
  KW_SC_SEP = 1273,      // X_EN i Z_EN: osobno albo razem (AX_EN)
  KW_SC_NUT = 1274,      // "uzywam half nut": tak / nie (zostaje zapieta)
  KW_PBP = 1290,         // PASS BY PASS: kwPbpCmdOn / kwPbpCmdTake z komendy Pi
  KW_AWAY = 1291,        // TOOL AWAY / BACK TO CUT: w ruchu odjezdza od razu, inaczej pyta
  KW_PARK = 1292, KW_PARK_CLEAR = 1293,   // PARK HERE: miejsce odjazdu tu, gdzie stoi noz; zwykle miejsce
  KW_ZERO_SKIP = 1305,   // SKIP: the operator says "I know, the bar is not touched"; START stops asking until the X zero is set
  KW_BAR_HERE = 1306,    // SET HERE on the bar: remember where X stands; the Ø is typed after measuring (KW_MEASURED)
  KW_BAR_CANCEL = 1307,  // forget the remembered place
  KW_LIM_TYPE = 1310,    // 1310 + 0 / 1 / 2: the typed number is the chuck limit (Z), the tailstock limit (distance), the X limit (Ø)
  KW_PARK_TYPE = 1313,   // TYPE for TOOL AWAY: first the Ø, then the Z (in front of the face)
  KW_PBP_KEY = 1294,     // PASS BY PASS <-> ALL PASSES
  KW_PBP_TAKE = 1295,    // wpisana liczba: ile w nastepnym przejsciu
  KW_PBP_QUICK = 1296,   // 1296 + n: kwPbpQuick[n]
  KW_PBP_SUGGEST = 1300, // THREAD: glebokosc podpowiada ELS
  KW_PBP_LAST = KW_PBP_SUGGEST,
  KW_DEEP_OK = 1264,     // START odmowil: przejscie za gleboke; jedno dotkniecie ustawia tyle przejsc, ile trzeba (CUTOFF: peck)
  KW_PLIM = 1262,        // wpisana liczba: granica glebokosci przejscia (Ø) w stali; +1 w aluminium
};

enum KwPromptKind { KW_P_INFO = 0, KW_P_ASK = 1, KW_P_WARN = 2, KW_P_ALARM = 3, KW_P_PI = 4 };

// Kontekstowe przyciski paska kreatora (dobiera adapter wg trybu i kroku).
enum KwCtx { KW_CTX_PITCH = 0, KW_CTX_PASSES = 1, KW_CTX_STARTS = 2, KW_CTX_DIRECTION = 3, KW_CTX_PROGRAM = 4, KW_CTX_NONE = 5 };

// Pola trybu. Ograniczniki H5: Z prawy / lewy, X- (na zewnatrz) / X+ (do osi).
enum KwField { KW_FD_NONE = 0, KW_FD_ZR = 1, KW_FD_ZL = 2, KW_FD_XOUT = 3, KW_FD_XIN = 4, KW_FD_PASSES = 5, KW_FD_FEED = 6,
               KW_FD_START = 7 /* punkt startowy: X i Z naraz */, KW_FD_THREAD = 8 /* wybierz gwint */, KW_FD_THICK = 9 /* TAPER: Ø drugiego konca, z niej wychodzi end Z */, KW_FD_RATIO = 10 /* TAPER: ktory stozek */,
               KW_FD_MEAS = 11 /* strona Measured Ø */, KW_FD_ZIS = 12 /* strona Z is */,
               KW_FD_LIM = 13 /* 13, 14, 15: wpisana granica szczeki, konika, X na zewnatrz */, KW_FD_PARK = 16 /* TOOL AWAY wpisane: Ø */, KW_FD_PARKZ = 17 /* i Z */,
               KW_FD_TAKE = 70 /* pass by pass, ile w nastepnym przejsciu: kod KW_PBP_TAKE */,
               KW_FD_BLADE = 71, KW_FD_PARTLEN = 72, KW_FD_PECK = 73 /* CUTOFF: kod - KW_FIELD_SET */,
               KW_FD_PLIM = 74 /* granica przejscia w stali, 75 w aluminium: kod KW_PLIM + (pole - 74) */,
               KW_FD_SC = 76 /* linialy, 76..79: kod KW_SC + (pole - 76) */,
               KW_FD_TAPF = -19, KW_FD_TAPB = -18, KW_FD_TAPR = -17, KW_FD_TAPL = -16 /* TAP: kod - KW_FIELD_SET */ };

// Szybki wybor posuwow i gwintow. du: 0,1 um / obrot; diaDu: srednica gwintu (0 = posuw).
struct KwPick { const char* label; const char* sub; long du; long diaDu; };
enum { KW_PICK_FEEDS = 12, KW_PICK_METRIC = 16, KW_PICK_INCH = 16,
       KW_PICK_COUNT = KW_PICK_FEEDS + KW_PICK_METRIC + KW_PICK_INCH };
extern const KwPick kwPicks[KW_PICK_COUNT];
// Gwint: srednica na dnie (zewnetrzny) albo otworu (wewnetrzny) i zalecana liczba przejsc dla lekkiej tokarki.
long kwThreadRootDu(const KwPick& p, bool sharp = false);      // sharp: czubek 60 stopni R0,05 musi wejsc glebiej niz plytka z pelnym zarysem
long kwThreadTipDu(const KwPick& p, bool sharp);               // wewnetrzny: Ø, do ktorej wchodzi czubek
long kwThreadBoreDu(const KwPick& p);
long kwThreadPrepDu(const KwPick& p, bool ext);   // Ø walka (o 0,1 skoku mniej) albo otworu przed gwintowaniem
int kwThreadPasses(const KwPick& p);

// Gotowe stozki: zbieznosc = zmiana srednicy na jednostke dlugosci.
struct KwTaper { const char* label; const char* sub; double ratio; };
enum { KW_TAPER_COUNT = 12 };
extern const KwTaper kwTapers[KW_TAPER_COUNT];

struct KwAxisView {
  bool active;      // os skonfigurowana
  bool enabled;     // naped wlaczony (nie "disabled")
  long posDu;       // pozycja wyswietlana, 0,1 um
  bool hasStopA, hasStopB;
  long stopADu, stopBDu;   // ograniczniki w ukladzie wyswietlanym
  bool hasGuide;
  long guideDu;     // cel prowadzenia w ukladzie wyswietlanym
  bool scale, free; // jest linial; serwo puszczone: korba jest wolna, pozycja idzie z linialu
  long scaleDu;     // miejsce z linialu w ukladzie wyswietlanym
  long originDu;    // miejsce zera w maszynie: pozycja wyswietlana + to = miejsce, ktorego nie rusza zadne zero; zmienia sie tylko, gdy zero sie przesunie
};

// MANUAL (dzwignia MODE zwarta): ekran FEED Z / FEED X / THREAD, jeden ogranicznik na os
struct KwManView {
  bool on;              // dzwignia MODE jest na MANUAL
  char sel;             // 'z', 'x' albo 't'
  long fzDu, fxDu, pitchDu;   // posuw Z, posuw X, skok gwintu: 0,1 um na obrot
  bool left, inside;    // gwint lewy, wewnetrzny
  int pick;             // wybrany gwint (indeks kwPicks) albo -1
  bool hasSx, hasSz;    // ogranicznik X (srednica) i Z
  long sxDu, szDu;
  int dir;              // ostatni kierunek: Z do uchwytu = 1, X do osi = 1
  bool run;             // posuw albo gwint jedzie
  bool hasTogo;         // jedzie do ogranicznika: ile jeszcze (X: srednica)
  long togoDu;
  bool carLock;         // Carriage Lock: Z i gwint nie ruszaja
  bool nut;             // "uzywam half nut": sruba kreci sie dalej, Z i granice z linialu (bez linialu: Z niepewne, bez granicy i ogranicznika)
  bool nutStand;        // Z jedzie, a linial stoi ponad 2 mm: odpieta nakretka albo martwy linial
  bool nutFits;         // skok gwintu dzieli sie przez skok sruby bez reszty: nakretke wolno odpiac
  long screwDu;         // skok sruby Z
  bool same;            // ELS pamieta nitke: START THREAD wejdzie w te sama
};

struct KwUiState {
  KwManView man;
  int mode;             // MODE_* z h5.ino
  bool on;
  int sync;             // spindlePosSync != 0
  int measure;          // 0 mm, 1 cal, 2 TPI
  long duprDu;          // skok, 0,1 um / obrot (w TPI tez du)
  int starts;
  long stepDu;          // krok przejazdu recznego
  int rpm;
  int spinWait;         // wrzeciono stoi: 1 / -1 czeka na RESET (kierunek wybrany), 2 F/0/R na 0; 0 = kreci albo nie dotyczy
  int hold;             // PAUZA: 1 = zatrzyma sie po tym przejsciu, 2 = stoi, START jedzie dalej; 0 = nie
  int override;         // program G-code: pokretlo SPEED zmienia obroty i posuw, w %; 0 = nie dotyczy
  bool spinManual;      // przelacznik SPINDLE na BYPASS: pokretlo prosto do serwa
  float angleDeg;
  float turns;
  KwAxisView x, z;
  int setupIndex, lastSetupIndex;
  bool aux;             // zewnatrz (true) / wewnatrz
  int passes;
  int op;               // numer przejscia w pracy
  long coneEndDu = -1;  // TAPER: podana Ø drugiego konca, -1 = podano end Z
  long coneE5;          // TAPER: zbieznosc (zmiana srednicy na mm) x 100000; aux = grubszy koniec przy uchwycie
  int pick;             // ostatnio wybrany gwint (indeks kwPicks) albo -1
  int ctx;              // KwCtx
  bool numActive;       // trwa wpisywanie liczby
  long numRaw;          // cyfry jak liczba calkowita
  const char* numText;  // wpisana liczba tak, jak ja widac ("48", "0.15")
  long numDu;           // ta sama liczba jako dlugosc
  const char* numTarget;    // co zrobi ON z ta liczba ("PITCH", "PASSES", "TAPER")
  const char* prompt;   // komunikat kreatora po polsku (UTF-8)
  int promptKind;
  const char* gcodeName;    // NULL poza trybem GCODE
  const char* gcodeCmd;
  const char* progs[8]; // nazwy programow strony progPage (NULL = pusto), tylko gdy lista jest otwarta
  int progCount, progIndex, progPage;
  bool piConnected;
  bool kbdToPi;
  const char* ip;
  const char* fw;
  const char* alarm;    // NULL = brak alarmu
  int done;             // 1 = cykl skonczyl sie sam (zmierz), 2 = zostalo jedno przejscie do wymiaru
  long takeDu;          // done == 2: ile jeszcze zebrac z Ø
  bool note;            // prompt to odmowa albo wazny komunikat: pokaz go zamiast kroku
  bool ratioSet;        // TAPER: stozek wybrany w tej robocie
  bool pickLeft;        // zapamietany gwint jest lewy
  bool sharp;           // plytka do gwintu z ostrym czubkiem 60 stopni
  long finishDu;        // naddatek na ostatnie przejscie (glebokosc)
  int maxRpm;           // THREAD: przy tylu obrotach Z jeszcze nadazy (0 = nie dotyczy)
  uint32_t nowMs;       // zegar (millis): strony dlugich komunikatow, czas programu; 0 = brak zegara
  int progPm;           // program: postep 0..1000
  int end;              // jak skonczyla sie ostatnia praca: 0 -, 1 done, 2 stopped, 3 estop, 4 error
  bool hasLim[3];       // granice maszyny: 0 szczeki (Z), 1 konik (Z), 2 X na zewnatrz
  long limDu[3];        // w ukladzie wyswietlanym; X jako promien ze znakiem
  bool limitsOk;        // potwierdzone od wlaczenia zasilania
  bool zeroXOk, zeroZOk;    // zero osi ustawione od wlaczenia (albo od wylaczenia silnika)
  bool taperSteps;      // TAPER: najpierw schodki (z preta), false = juz zgrubnie zrobiony
  bool cutoff;          // MODE_CUT jako CUTOFF
  long bladeDu, peckDu, partLenDu;   // CUTOFF; -1 = nie podano, peck 0 = bez przerw
  bool edgeTail;        // czola dotknela krawedz przecinaka od strony konika (zwykle: od uchwytu)
  bool progNeedsSpindle;    // program kreci wrzecionem
  int progRpm;          // pierwsze S programu, 0 = nie ma
  bool progPause;       // program zaczyna sie od pauzy (bez ruchu, wrzeciona, live, C i G84.1): START idzie prosto do niej
  bool progToolIn;      // narzedzie tej pauzy jest zalozone i dotkniete: START tnie bez niej
  bool progChuck;       // pierwszy START tylko mowi o braku limitu uchwytu i pyta
  const char* progId;   // narzedzie z tagu tej pauzy ("" = brak)
  bool needReset;       // brak zezwolenia maszyny: PROGRAM nie ruszy bez RESET
  int tapFwd, tapBack;  // TAP: obroty w przod i w tyl, setne
  int tapRpm;
  long tapLenDu;        // dlugosc gwintu, -1 = bez: do BACK OUT
  int tapTurns, tapAt;  // wszystkie obroty (0 = bez dlugosci) i zrobione, setne
  int tapPhase;         // 0 nic, 1 w glab, 2 w tyl (lamie wior), 3 wyjazd; tapHold: ta faza czeka na START
  bool tapHold, tapLeft, tapAsk;     // tapAsk: START zacznie wyjazd
  int stage;            // KwStage: in which state the machine is (the columns of the matrix)
  const char* startNo;  // START is refused plainly (Spindle Lock, BYPASS, R, too fast): the sentence for the grey button, else NULL
  const char* danger;   // a danger sentence (matrix level R) while it is fresh, else NULL: the red band
  long passLimDu[2];    // bezpiecznik: najwiecej Ø na jedno przejscie, stal i aluminium (Face: polowa, w mm); 0 = brak
  bool alu;             // robota z Pi mowi: aluminium
  long stillDu;         // TAPER / TURN: ile Ø jeszcze zostalo do zdjecia (stozek juz prawie jest); 0 = nie wiadomo, liczy sie caly wymiar
  int scMm[2];          // linialy X i Z: impulsow na mm, setne
  bool scRev[2], scSep, scNut; // liczy w druga strone; osobne X_EN i Z_EN; uzywam half nut
  long scLimDu;         // najwieksza roznica linialu i silnika w ruchu
  int scWait;           // ms od wlaczenia serwa do pierwszego kroku
  const char* state;    // stan cyklu slowami (kwPhase): READY, GOING IN, CUTTING 2 of 5, GOING BACK, NEXT PASS?, DONE, GOING AWAY, TOOL AWAY; "" = nie dotyczy
  bool pbp;             // PASS BY PASS
  int pbpN;             // tyle przejsc zrobiono
  long pbpTakeDu;       // ile zbierze nastepne: Ø (Face: Z); 0 = nie podano, w gwincie: podpowiada ELS
  long pbpAtDu, pbpNextDu, pbpSuggestDu;   // Ø (Face: Z) teraz i po nastepnym przejsciu, podpowiedz
  bool pbpHasNext, pbpLast;
  bool awayCan, awayTrip, awayOn;   // TOOL AWAY: mozna, jedzie, czeka na miejscu odjazdu
  int awayAsk;          // pytanie przed START: 1 TOOL AWAY, 2 BACK TO CUT
  int awayOp;           // od tego przejscia pojdzie dalej
  long awayCutDu;       // Ø ostatniego skrawania (do porownania z suwmiarka), -1 = nie wiadomo
  bool latch;           // SET HERE on the bar: X is remembered
  long latchDu;         // where X stood then (displayed, radius)
  int parkStage;        // TYPE for TOOL AWAY: 1 = the Ø is typed, the Z is next
  bool zeroSkip;        // SKIP: START does not ask for the zeros
  bool parkOwn;         // PARK HERE ustawione
  long parkXDu, parkZDu;    // to miejsce: Ø i Z
};

// Bezpiecznik glebokosci: najglebsze przejscie cyklu jest glebsze niz granica maszyny. eachDu: Ø (Face: mm), 0,1 um.
struct KwDeep { long eachDu, limDu; int need; long peckDu; bool face, once; };
bool kwJobSizes(const KwUiState& s, long* startDu, long* finDu, long* depthDu);   // pass by pass: start, end and depth of the cycle
bool kwPassGuard(const KwUiState& s, KwDeep* d);                      // true = START ma odmowic
void kwDeepText(const KwUiState& s, const KwDeep& d, char* b, int n); // "Ø 27.4 in one pass is too much"
void kwDeepAsk(const KwUiState& s, const KwDeep& d, char* b, int n);  // to samo i pytanie: "... 8 passes?"
void kwDia(char* b, int n, long du, int measure);                     // Ø bez zbednych zer: "27.4", "0.45"

struct KwTouch { int code; bool press; };

class KwUiSink {
 public:
  virtual void cmd(const char* s) = 0;   // jedna komenda Nextion bez terminatora 0xFF 0xFF 0xFF
  virtual ~KwUiSink() {}
};

// Pamiec ekranu, ktorej nie ma w KwUiState (symulator zapisuje ja razem ze stanem, zeby makieta JS mogla narysowac to samo).
struct KwUiMem {
  int field;            // strona FIELD: ktore pole
  int pickTab;          // 1 metryczne, 2 calowe / G
  bool pickLeft, more, dro, light;
  int progPage;
  uint32_t msgAt;       // od kiedy widac komunikat (strony co 3 s)
  uint32_t runAt, runMs;    // program: poczatek i czas ostatniego przebiegu
  int m0;               // pauza M0: 4 = trwa, 1 = Ø ustawiona, 2 = Z ustawione
  int lim;              // strona ZEROS & LIMITS: krok 0..4
  bool again;           // granice: operator chce je ustawic od nowa, nie pytaj
  bool back;            // po Measured Ø wroc do ZEROS & LIMITS
  bool skip;            // X bez zera: operator pominal pytanie (do nastepnego ustawienia zera)
  int want;             // MANUAL, strona liczby: 0 posuw albo skok, 1 ogranicznik, 2 zmierzona Ø
  int axis;             // MANUAL, strona osi i ogranicznika: 0 X, 1 Z
  bool neg;             // MANUAL: ogranicznik Z ze znakiem minus (strona konika)
  int tab;              // MANUAL, lista gwintow: 0 METRIC, 1 FINE, 2 UNC, 3 PIPE G
};

class KwUi {
 public:
  enum Page { MAIN = 0, MODES, NUM, AXIS_X, AXIS_Z, SETTINGS, PICK, FIELD, TAPER, PROGS, LIMITS, SCALES, MAN_AXIS, MAN_LIST, MAN_NUM };

  void begin(KwUiSink* sink, bool rounded);
  void render(const KwUiState& s);                  // rysuje tylko to, co sie zmienilo
  KwTouch touch(int x, int y, bool press);          // dotyk z sendxy; zwraca akcje do wykonania
  int takeAction();                                 // druga czynnosc po jednym dotknieciu (BORE, CHAMFER); 0 = nic
  void forceRedraw() { full_ = true; }
  void setXDiameter(bool) {}                        // X jest zawsze srednica; zostaje dla adaptera
  bool xDiameter() const { return true; }
  void setLight(bool on) { m_.light = on; full_ = true; }
  bool light() const { return m_.light; }
  Page page() const { return page_; }
  int progPage() const { return page_ == PROGS ? m_.progPage : -1; }
  int field(const KwUiState& s) const;   // pole, do ktorego trafi wpisana liczba po # (0 = zwykle potwierdzenie)
  const KwUiMem& mem() const { return m_; }

 private:
  struct Hit { int16_t x, y, w, h; int code; int slot; };
  enum { MAX_HITS = 48, MAX_SLOTS = 100 };

  KwUiSink* sink_ = 0;
  bool rounded_ = true, full_ = true;
  KwUiMem m_ = {0, 1, false, false, false, false, 0, 0, 0, 0, 0, 0, false, false, false, 0, 0, false, 0};
  bool lastNumActive_ = false, lastOn_ = false, lastAux_ = true, lastChamfer_ = false;
  int lastMode_ = 0, modeSeen_ = 0, lastNumLen_ = 0;
  int lastLim_ = 0;
  int lastPark_ = 0;
  int needZero_ = 0;
  uint32_t lastSizes_ = 0, bodySig_ = 0, actSig_ = 0, msgHash_ = 0, now_ = 0, startAt_ = 0;
  bool startShown_ = false;
  int limWhich_ = 0;                     // ktora granice przekracza wymiar
  bool wantBore_ = false, wantChamfer_ = false;     // czekaja na zmiane trybu
  Page page_ = MAIN, drawnPage_ = MAIN;
  uint32_t cache_[MAX_SLOTS];
  Hit hits_[MAX_HITS];
  int hitCount_ = 0, pressedSlot_ = -1, pressedCode_ = 0;
  Hit pressedHit_;
  int pageN_ = 1, pageI_ = 0;            // ostatni komunikat: ile stron, ktora
  int segPx_ = 0;                        // pasek przejsc: ile zamalowano w biezacym odcinku
  int slideN_ = 0, slideMax_ = 50, manPages_ = 1;      // MANUAL: suwak (wartosc przy dotknieciu, zakres setnych), strony komunikatu w polu stanu
  bool foot_ = false;                    // na dole z lewej jest TOOL AWAY / BACK TO CUT: opis zawsze lezy nad nim
  bool pic_ = true;                      // glowny ekran: piktogram i duzy opis (false = DRO albo program, opis niski)
  int cy_ = 200;                         // gora kafelkow pod piktogramem albo DRO

  void go(Page p);
  void out(const char* fmt, ...);
  void fill(int x, int y, int w, int h, uint16_t c);
  void box(int x, int y, int w, int h, uint16_t c);
  void ring(int x, int y, int w, int h, uint16_t c, uint16_t in);
  bool dirty(int slot, uint32_t h);
  uint16_t pressable(int slot, uint16_t bg) const;
  bool askZero(const KwUiState& s) const;
  void hit(int x, int y, int w, int h, int code, int slot);
  void put(int x, int y, int w, int h, int font, uint16_t fg, uint16_t bg, int align, const char* t, int sta = 1);
  void message(int x, int y, int w, int h, uint16_t fg, uint16_t bg, int align, const char* t, int f1, int f2, const char* cap = "", int capW = 0);
  void text(int slot, int x, int y, int w, int h, int font, uint16_t fg, uint16_t bg, int align, const char* t);
  void button(int slot, int x, int y, int w, int h, uint16_t bg, uint16_t fg, int font, const char* label, const char* sub, int code);
  void mainButton(int slot, int x, int w, uint16_t bg, uint16_t fg, const char* label, const char* sub, const char* big, int code);
  void value(int x, int y, int w, int h, int font, uint16_t fg, uint16_t bg, bool split, const char* v, int rim = 0);
  void cell(int slot, int x, int y, int w, int h, const char* label, const char* v, int font, int st, int code);
  void row(int slot, int i, const char* label, const char* v, int st, int code);
  void header(const char* title, int w, int back);

  void drawMain(const KwUiState& s);
  void drawTopBar(const KwUiState& s);
  void drawDro(const KwUiState& s);
  void drawSketch(const KwUiState& s);
  void drawRows(const KwUiState& s);
  void drawCells(const KwUiState& s);
  void drawTake(const KwUiState& s);
  void drawAction(const KwUiState& s);
  void drawProgram(const KwUiState& s);
  void info(int w, int h, const char* lab, const char* txt, uint16_t fg, int n, int of);
  void progress(const KwUiState& s, int x, int y, int w, int h, uint16_t c);
  void sizeField(const KwUiState& s, int slot, int i, int f);
  void cutter(int kind, int x, int y, bool in);
  void arrowV(int x, int y1, int y2, uint16_t c);
  void arrowH(int x1, int x2, int y, uint16_t c);

  void drawModes(const KwUiState& s);
  void drawPick(const KwUiState& s);
  void drawProgs(const KwUiState& s);
  void drawSettings(const KwUiState& s);
  void drawScales(const KwUiState& s);
  void drawAxisPage(const KwUiState& s, bool isX);
  void entry(const KwUiState& s, const char* title, const char* label, const char* v, int st, int back);
  void drawTaper(const KwUiState& s);
  void drawField(const KwUiState& s);
  void drawNum(const KwUiState& s);
  void drawLimits(const KwUiState& s);
  void drawMan(const KwUiState& s);
  void drawManAxis(const KwUiState& s);
  void drawManList(const KwUiState& s);
  void drawManNum(const KwUiState& s);
  void dead(int slot, int x, int y, int w, int h, int font, const char* label, const char* sub);
  void goBtn(int slot, int x, int y, int w, int h, const char* label, int code, int dir);
  int slideAt(int x) const;
  void roughPics(int x, int y, bool steps, uint16_t bg);
  void hatch(int x, int y, int w, int h);
  void tick(int x, int y, int d);
};

// Formatowanie (uzywa tez adapter i Pi-protokol).
void kwFmtLen(char* buf, int n, long du, int measure, int decimals);
void kwFmtPitch(char* buf, int n, long du, int measure);
const char* kwModeName(int mode);
const char* kwModeHint(int mode);
bool kwPassMode(int mode);
// Nazwa pola w danym trybie ("final Ø", "thread end Z"...).
const char* kwFieldName(const KwUiState& s, int field);
// Nastepny krok ustawiania cyklu: "dojedz tu i nacisnij SET" (0 = komplet). n z of.
int kwNextStep(const KwUiState& s, int* n, int* of);
// Szerokosc napisu w czcionkach HMI (Roboto Condensed Medium), px.
int kwTextW(int font, const char* t);
// Pola startu / konca cyklu: out[0..3] = Z start, Z koniec, X start, X koniec.
void kwCycleFields(const KwUiState& s, int out[4]);
