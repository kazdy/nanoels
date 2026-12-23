// KW fork: logika zadawania obrotow wrzeciona (potencjometr SPEED + program), bez zaleznosci od sprzetu.
// Zasada: pokretlo nigdy nie powoduje skoku obrotow.
//  - Praca reczna: pokretlo zadaje obroty (krzywa kwadratowa: drobna regulacja nisko).
//  - Program G-code dziala (takze w pauzie): pokretlo staje sie override obrotow I posuwu. Pozycja pokretla przy starcie
//    programu = 100 %, w gore do konca = 150 %, w dol do konca = 50 %. Program bez S: pokretlo zadaje obroty wprost.
//    Posuw G95 (mm/obr) idzie za obrotami sam, G94 (mm/min) mnozy sie przez ten sam override. G0 bez zmian.
//  - Koniec programu: wrzeciono stoi (KwSpinRun), a pokretlo znowu znaczy obroty wprost.
//  - Gwint (G32 albo tryb GWINT wlaczony): override zamrozony.
// Opis: kw/docs/wrzeciono.md
#pragma once
#include <stdint.h>

struct KwSpindleIn {
  float pot;             // 0..1, <0 = brak pokretla (wtedy obroty tylko z programu, sterowanie niedostepne)
  bool program;          // program G-code wlaczony (takze w pauzie)
  bool threading;        // G32 albo tryb gwintu wlaczony
  float progRpm;         // S z programu (G97), 0 = program nie zadaje
  float cssVc;           // G96: predkosc skrawania m/min, 0 = wylaczone
  float xDiaMm;          // biezaca srednica (2|X|) dla G96
  float capRpm;          // G50 S (0 = brak)
  float maxRpm;          // maks. obroty maszyny / uchwytu
  float minCssDiaMm;     // ponizej tej srednicy G96 nie podnosi juz obrotow (np. 2 mm)
  bool off = false;      // M5 w programie: wrzeciono stoi, override dotyczy tylko posuwu (live tool)
};

struct KwSpindleOut {
  float rpm;             // obroty zadane (do DAC albo jako zalecenie)
  float override;        // 0.5..1.5 w programie (obroty i posuw), 1.0 w pracy recznej
  bool fromProgram;      // obroty liczone z programu
  bool frozen;           // override zamrozony (gwint)
  bool relative;         // nieuzywane (zawsze false), zostaje dla protokolu
};

class KwSpindle {
 public:
  void reset();
  KwSpindleOut update(const KwSpindleIn& in);

 private:
  float curve(float pot, float maxRpm) const { return pot * pot * maxRpm; }
  float programBase(const KwSpindleIn& in) const;
  bool wasProgram_ = false;
  float anchorPot_ = 0;        // pozycja pokretla w chwili przejecia
  float lastRpm_ = 0;
  float lastOverride_ = 1;
  float frozenOverride_ = 1;
  bool wasFrozen_ = false;
  float ovBase_ = 1;            // override w chwili zakotwiczenia
};

// Wrzeciono z panelu. RESET / STOP przy pokretle SPEED to "twarde" wlaczenie i zatrzymanie maszyny (sprzetowo na KW-IO, +24 V z Pilza);
// START / PAUZA / STOP w rzedzie CYCLE dotycza tylko cyklu i programu i nigdy nie ruszaja wrzeciona.
//  - F/0/R tylko wybiera kierunek. Wrzeciono rusza WYLACZNIE od RESET.
//  - STOP, E-STOP, 0, zmiana kierunku i Spindle Lock zatrzymuja; potem znowu RESET (po E-STOP pierwszy RESET tylko zbroi Pilza:
//    plytka nie daje wtedy zezwolenia PERM, wiec p.safe jest false przez cale to nacisniecie).
//  - JOG to osobny przelacznik F / 0 / R ze sprezyna: kreci powoli w swoja strone, dopoki jest trzymany, niezaleznie od F/0/R.
//    W pracy i bez zezwolenia nie robi nic.
//  - PROGRAM (G-code, SPINDLE na AUTO): od pierwszego M3 / M4 / M5 wrzecionem rzadzi program, polozenie F/0/R i RESET nie maja znaczenia.
//    Zezwolenie PERM musi byc caly czas. Gdy zniknie (czerwony STOP, E-STOP, Spindle Lock, MANUAL) albo ktos ruszy F/0/R, wrzeciono
//    staje i wraca dopiero po START na maszynie (resume). Po programie stoi, dalej tylko RESET: nic nie rusza samo przez wybrane F.
struct KwSpinPanel {
  int dir;               // przelacznik F / 0 / R: 1, 0, -1
  bool stop;             // czerwony STOP wcisniety
  int jog;               // JOG: 1, 0, -1 (sam wraca na 0)
  bool lock;             // Spindle Lock (serwo trzyma pozycje)
  bool safe;             // zezwolenie z KW-IO (PERM): Pilz uzbrojony, RESET nacisniety po ostatnim STOP
  bool reset;            // RESET wcisniety
};

class KwSpinRun {
 public:
  void update(const KwSpinPanel& p);      // co obieg petli
  // Program: on = trwa (takze w pauzie), cmd: 1 = M3, -1 = M4, 0 = M5, 2 = jeszcze nic nie kazal; rpm = obroty teraz (zmiana kierunku przez zero)
  void program(bool on, int cmd, int rpm, bool automatic = true) { prog_ = on; cmd_ = cmd; rpm_ = rpm; auto_ = automatic; }
  int tripped() const { return trip_; }                // program czeka na START: 1 = zabraklo zezwolenia, 2 = ruszono F/0/R
  bool permit() const { return permit_; }
  void resume() { resume_ = true; trip_ = 0; }         // START na maszynie
  int runDir() const { return run_ ? dir_ : 0; }       // kierunek pracy, 0 = stoi
  int jogDir() const { return jog_; }
  int waiting() const { return run_ ? 0 : wait_; }     // wrzeciono stoi i czeka: 1 / -1 na RESET (kierunek wybrany), 2 = F/0/R na 0

 private:
  volatile bool run_ = false, prog_ = false, auto_ = true, resume_ = false, permit_ = false;
  bool taken_ = false;
  volatile int cmd_ = 2, rpm_ = 0, trip_ = 0;
  int switch_ = 0;
  bool jogBlocked_ = false, used_ = false;
  volatile int dir_ = 0, jog_ = 0, wait_ = 0;
};

// TAP / DIE: gwintownik albo narzynka w koniku. Osie stoja, narzedzie wciaga sie samo, a operator idzie za nim konikiem. Wrzeciono
// liczy enkoder: fwd obrotow w przod, back obrotow w tyl (lamie wior), i tak do turns, potem wyjazd do 2 obrotow przed poczatkiem.
//  - at = obroty od poczatku, + w glab, takze przy gwincie lewym. Liczone bez przerwy, wiec po STOP albo E-STOP dalej wiadomo, jak
//    gleboko siedzi gwintownik, i BACK OUT sam staje. Gdy nie wiadomo (at <= 0), wyjazd trwa az do STOP.
//  - Przed zmiana kierunku zwalnia (KW_TAP_DECEL), a rozkaz daje o wyuczony wybieg wczesniej, zeby zawrocic na wlasciwym obrocie.
//  - Enkoder stoi 1,5 s mimo rozkazu: gwintownik sie zakleszczyl (stuck 1); kreci w zla strone: stuck 2. Dalej tylko po START.
// step() wola co 5 ms watek plytki KW-IO, reszte dowolny watek.
#define KW_TAP_RPM_MIN 10
#define KW_TAP_RPM_MAX 200
struct KwTapSet { float fwd, back, rpm, turns; bool left, out; };   // turns 0 = bez dlugosci; out = tylko wyjazd
struct KwTapIn { int32_t count; float perRev; bool on, run; float override; uint32_t ms; };   // on: praca trwa, run: nie ma PAUZY

class KwTap {
 public:
  enum Phase { IDLE = 0, IN, BACK, OUT, DONE };
  void start(const KwTapSet& s) { next_ = s; req_ = true; }
  void backOut() { outReq_ = true; }
  void resume() { held_ = true; stuck_ = 0; }      // START po zakleszczeniu: zanim zniknie PAUZA, inaczej stary stuck zaraz by ja przywrocil
  int step(const KwTapIn& in);             // kierunek wrzeciona: 1, 0, -1
  float rpm() const { return rpm_; }
  int speed() const { return speed_ < 0 ? -(int) speed_ : (int) speed_; }   // zmierzone obr/min, bez opoznienia obrotomierza
  int phase() const { return req_ ? (next_.out ? OUT : IN) : phase_; }
  bool done() const { return !req_ && phase_ == DONE; }
  bool full() const { return full_; }      // wraca sam, bo doszedl do dlugosci
  float at() const { return req_ && !next_.out ? 0 : at_; }
  int stuck() const { return req_ ? 0 : stuck_; }

 private:
  volatile bool req_ = false, outReq_ = false, full_ = false;
  volatile int phase_ = IDLE, stuck_ = 0;
  volatile float at_ = 0, rpm_ = 0, speed_ = 0;
  int32_t last_ = 0;
  uint32_t lastMs_ = 0;
  KwTapSet set_ = {2, 0.5f, 60, 0, false, false}, next_ = set_;
  int32_t base_ = 0, ref_ = 0;
  uint32_t refMs_ = 0;
  bool known_ = false, wasRun_ = false, limit_ = false, wasOn_ = false;
  float idleAt_ = 0;
  volatile bool held_ = false;
  float target_ = 0, coast_ = 0.01f, turnAt_ = 0, peak_ = 0;
  int learn_ = 0;                          // 1 / -1: zawrocil z tego kierunku, szuka szczytu
  void go(int phase, int32_t count, uint32_t ms);
};
