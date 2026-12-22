// KW fork: logika zadawania obrotow wrzeciona (potencjometr SPEED + program), bez zaleznosci od sprzetu.
// Zasada: pokretlo nigdy nie powoduje skoku obrotow.
//  - Praca reczna: pokretlo zadaje obroty (krzywa kwadratowa: drobna regulacja nisko).
//  - Program podaje obroty (S, G96): pokretlo staje sie override. Pozycja pokretla w chwili przejecia = 100 %,
//    w gore do konca = 150 %, w dol do konca = 50 %.
//  - Koniec programu / pauza: obroty zostaja, pokretlo dalej reguluje od tej wartosci (w gore do maks., w dol do 0).
//    Gdy pokretlo dojdzie do konca zakresu, mapowanie wraca do zwyklego (bezwzglednego).
//  - Gwint (G32 albo tryb GWINT wlaczony): override zamrozony.
// Opis: kw/docs/wrzeciono.md
#pragma once

struct KwSpindleIn {
  float pot;             // 0..1, <0 = brak pokretla (wtedy obroty tylko z programu, sterowanie niedostepne)
  bool program;          // program G-code wlaczony (nie w pauzie)
  bool threading;        // G32 albo tryb gwintu wlaczony
  float progRpm;         // S z programu (G97), 0 = program nie zadaje
  float cssVc;           // G96: predkosc skrawania m/min, 0 = wylaczone
  float xDiaMm;          // biezaca srednica (2|X|) dla G96
  float capRpm;          // G50 S (0 = brak)
  float maxRpm;          // maks. obroty maszyny / uchwytu
  float minCssDiaMm;     // ponizej tej srednicy G96 nie podnosi juz obrotow (np. 2 mm)
};

struct KwSpindleOut {
  float rpm;             // obroty zadane (do DAC albo jako zalecenie)
  float override;        // 0.5..1.5 gdy program zadaje, 1.0 w pracy recznej
  bool fromProgram;      // obroty liczone z programu
  bool frozen;           // override zamrozony (gwint)
  bool relative;         // pokretlo w trybie wzglednym (po przejeciu), nie bezwzglednym
};

class KwSpindle {
 public:
  void reset();
  KwSpindleOut update(const KwSpindleIn& in);

 private:
  float curve(float pot, float maxRpm) const { return pot * pot * maxRpm; }
  float programBase(const KwSpindleIn& in) const;
  bool wasProgram_ = false;
  bool relative_ = false;      // reczny tryb wzgledny po zakonczeniu programu
  float anchorPot_ = 0;        // pozycja pokretla w chwili przejecia
  float anchorRpm_ = 0;        // obroty w chwili przejecia (reczny wzgledny)
  float lastRpm_ = 0;
  float lastOverride_ = 1;
  float frozenOverride_ = 1;
  bool wasFrozen_ = false;
  float ovBase_ = 1;            // override w chwili zakotwiczenia
};
