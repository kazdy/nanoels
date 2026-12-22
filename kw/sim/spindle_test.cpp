// Test logiki wrzeciona: c++ -std=c++17 -I h5 kw/sim/spindle_test.cpp h5/kw_spindle.cpp && ./a.out
#include "kw_spindle.h"
#include <cassert>
#include <cmath>
#include <cstdio>
#include <initializer_list>

static KwSpindleIn base() { KwSpindleIn in = {0.5f, false, false, 0, 0, 0, 0, 2000, 2}; return in; }
static bool near(float a, float b, float tol = 1.0f) { return std::fabs(a - b) <= tol; }

int main() {
  KwSpindle s; s.reset();
  KwSpindleIn in = base();
  // reczna praca: krzywa kwadratowa
  auto o = s.update(in); assert(near(o.rpm, 500)); assert(!o.fromProgram);
  // start programu S800: bez skoku pokretla override = 100 %
  in.program = true; in.progRpm = 800;
  o = s.update(in); assert(near(o.rpm, 800)); assert(near(o.override, 1, 1e-4));
  // pokretlo do konca w gore = 150 %, w dol do konca = 50 %
  in.pot = 1; o = s.update(in); assert(near(o.override, 1.5f, 1e-4)); assert(near(o.rpm, 1200));
  in.pot = 0; o = s.update(in); assert(near(o.override, 0.5f, 1e-4));
  in.pot = 0.25f; o = s.update(in); assert(near(o.override, 0.75f, 1e-4)); assert(near(o.rpm, 600));
  // gwint: override zamrozony mimo ruchu pokretla
  in.threading = true; in.pot = 0.9f; o = s.update(in); assert(o.frozen && near(o.rpm, 600));
  // po gwincie: bez skoku, dalej od 75 %
  in.threading = false; o = s.update(in); assert(near(o.override, 0.75f, 1e-4));
  in.pot = 1; o = s.update(in); assert(near(o.override, 1.5f, 1e-4));
  in.pot = 0.9f; o = s.update(in); float rpmEnd = o.rpm;
  // G96: 150 m/min na Ø40 = 1194 obr/min, limit G50 1000
  in.progRpm = 0; in.cssVc = 150; in.xDiaMm = 40; in.capRpm = 1000;
  o = s.update(in); assert(o.rpm <= 1000 * 1.5f + 1);
  // koniec programu: obroty trzymane, pokretlo wzgledne
  in.cssVc = 0; in.progRpm = 800; in.capRpm = 0; o = s.update(in); rpmEnd = o.rpm;
  in.program = false; o = s.update(in); assert(near(o.rpm, rpmEnd)); assert(o.relative);
  in.pot = 1; o = s.update(in); assert(near(o.rpm, 2000)); assert(!o.relative);      // koniec zakresu = maks., powrot do bezwzglednego
  in.pot = 0.5f; o = s.update(in); assert(near(o.rpm, 500));
  // martwa strefa na dole
  in.pot = 0.05f; o = s.update(in); assert(o.rpm == 0);
  // brak pokretla: program steruje, bez override
  KwSpindle t; t.reset(); KwSpindleIn n = base(); n.pot = -1; n.program = true; n.progRpm = 700;
  o = t.update(n); assert(near(o.rpm, 700) && near(o.override, 1, 1e-4));
  // --- program bez S (posuw z F): 100 % = obroty sprzed startu, override dziala na obroty i posuw ---
  KwSpindle u; u.reset(); KwSpindleIn q = base(); o = u.update(q); assert(near(o.rpm, 500));
  q.program = true; o = u.update(q); assert(near(o.rpm, 500) && near(o.override, 1, 1e-4) && !o.fromProgram);
  q.pot = 0.75f; o = u.update(q); assert(near(o.override, 1.25f, 1e-4) && near(o.rpm, 625));
  // S w trakcie programu: override zostaje, bez nowego zakotwiczenia
  q.progRpm = 800; o = u.update(q); assert(near(o.override, 1.25f, 1e-4) && near(o.rpm, 1000));
  // M5 (live tool): wrzeciono 0, override dalej steruje posuwem; kolejne S wraca z tym samym override
  q.off = true; q.progRpm = 0; o = u.update(q); assert(o.rpm == 0 && near(o.override, 1.25f, 1e-4));
  q.pot = 0.25f; o = u.update(q); assert(o.rpm == 0 && near(o.override, 0.75f, 1e-4));
  q.off = false; q.progRpm = 1000; o = u.update(q); assert(near(o.rpm, 750));
  q.program = false; q.progRpm = 0; o = u.update(q); assert(near(o.rpm, 750) && near(o.override, 1, 1e-4) && o.relative);

  // --- RESET / STOP z panelu ---
  KwSpinRun r; KwSpinPanel p = {0, false, 0, false, true, false};
  auto press = [&]() { p.reset = true; r.update(p); int d = r.runDir(); p.reset = false; r.update(p); return d; };
  r.update(p); assert(press() == 0 && r.waiting() == 2);               // na 0 RESET nie kreci
  p.dir = 1; r.update(p); assert(r.runDir() == 0 && r.waiting() == 1);  // F samo nie rusza
  assert(press() == 1 && r.runDir() == 1);
  p.stop = true; p.safe = false; r.update(p); assert(r.runDir() == 0);
  p.stop = false; r.update(p); assert(r.runDir() == 0);                // puszczenie STOP nie rusza
  for (int d : {0, -1, 0, 1, -1}) { p.dir = d; r.update(p); assert(r.runDir() == 0); }   // krecenie F/0/R po stopie nie rusza
  p.dir = 0; r.update(p); assert(r.waiting() == 2); p.dir = -1;        // maszyna zatrzymana
  p.reset = true; r.update(p); assert(r.runDir() == 0); p.safe = true; r.update(p); assert(r.runDir() == -1);   // PERM kilka ms po nacisnieciu
  p.reset = false; r.update(p); assert(r.runDir() == -1);
  p.dir = 1; r.update(p); assert(r.runDir() == 0);                     // zmiana kierunku w ruchu = stop
  assert(press() == 1); p.safe = false; r.update(p); assert(r.runDir() == 0 && press() == 0);   // E-STOP: pierwszy RESET bez zezwolenia
  p.safe = true; r.update(p); assert(r.runDir() == 0 && press() == 1);
  p.stop = true; r.update(p); p.stop = false; r.update(p); p.dir = 0;
  p.reset = true; r.update(p); p.dir = 1; r.update(p); assert(r.runDir() == 0); p.reset = false; r.update(p);   // trzymany RESET + wybor kierunku: nic
  p.dir = 0; r.update(p);
  for (int d : {1, -1}) { p.jog = d; r.update(p); assert(r.jogDir() == d && r.runDir() == 0); p.jog = 0; r.update(p); assert(r.jogDir() == 0); }   // JOG ma wlasny kierunek, takze przy F/0/R na 0
  p.dir = 1; p.jog = -1; r.update(p); assert(r.jogDir() == -1); assert(press() == 0);     // RESET przy trzymanym JOG nie startuje
  p.stop = true; p.safe = false; r.update(p); assert(r.jogDir() == 0); p.stop = false; p.safe = true; r.update(p); assert(r.jogDir() == 0);   // trzymany po STOP: nic
  p.jog = 0; r.update(p); press(); assert(r.runDir() == 1); p.jog = 1; r.update(p); assert(r.jogDir() == 0 && r.runDir() == 1);   // w pracy JOG nic nie zmienia
  p.jog = 0; r.halt(); r.update(p); assert(r.runDir() == 0); assert(press() == 1);   // M5 na koncu programu
  p.lock = true; r.update(p); assert(r.runDir() == 0 && press() == 0);

  std::puts("spindle OK");
  return 0;
}
