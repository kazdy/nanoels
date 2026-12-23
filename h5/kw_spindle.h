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
