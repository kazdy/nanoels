// Test logiki wrzeciona: c++ -std=c++17 -I h5 kw/sim/spindle_test.cpp h5/kw_spindle.cpp && ./a.out
#include "kw_spindle.h"
#include <cassert>
#include <cmath>
#include <cstdio>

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
  std::puts("spindle OK");
  return 0;
}
