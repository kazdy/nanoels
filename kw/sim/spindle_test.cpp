// Test logiki wrzeciona: c++ -std=c++17 -I h5 kw/sim/spindle_test.cpp h5/kw_spindle.cpp && ./a.out
#include "kw_spindle.h"
#include <algorithm>
#include <cassert>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <initializer_list>
#include <vector>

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
  in.pot = 0.9f; o = s.update(in);
  // G96: 150 m/min na Ø40 = 1194 obr/min, limit G50 1000
  in.progRpm = 0; in.cssVc = 150; in.xDiaMm = 40; in.capRpm = 1000;
  o = s.update(in); assert(o.rpm <= 1000 * 1.5f + 1);
  // koniec programu: wrzeciono i tak stoi do RESET, wiec pokretlo znowu znaczy obroty wprost
  in.cssVc = 0; in.program = false; in.pot = 0.5f; o = s.update(in); assert(near(o.rpm, 500) && !o.relative);
  // martwa strefa na dole
  in.pot = 0.05f; o = s.update(in); assert(o.rpm == 0);
  // brak pokretla: program steruje, bez override
  KwSpindle t; t.reset(); KwSpindleIn n = base(); n.pot = -1; n.program = true; n.progRpm = 700;
  o = t.update(n); assert(near(o.rpm, 700) && near(o.override, 1, 1e-4));
  // --- program bez S: pokretlo zadaje obroty wprost, override dotyczy tylko posuwu w mm/min ---
  KwSpindle u; u.reset(); KwSpindleIn q = base(); o = u.update(q); assert(near(o.rpm, 500));
  q.program = true; o = u.update(q); assert(near(o.rpm, 500) && near(o.override, 1, 1e-4) && !o.fromProgram);
  q.pot = 0.75f; o = u.update(q); assert(near(o.override, 1.25f, 1e-4) && near(o.rpm, 1125));
  // S w trakcie programu: override zostaje, bez nowego zakotwiczenia
  q.progRpm = 800; o = u.update(q); assert(near(o.override, 1.25f, 1e-4) && near(o.rpm, 1000));
  // M5 (live tool): wrzeciono 0, override dalej steruje posuwem; kolejne S wraca z tym samym override
  q.off = true; q.progRpm = 0; o = u.update(q); assert(o.rpm == 0 && near(o.override, 1.25f, 1e-4));
  q.pot = 0.25f; o = u.update(q); assert(o.rpm == 0 && near(o.override, 0.75f, 1e-4));
  q.off = false; q.progRpm = 1000; o = u.update(q); assert(near(o.rpm, 750));
  q.program = false; q.progRpm = 0; o = u.update(q); assert(near(o.rpm, 125) && near(o.override, 1, 1e-4) && !o.relative);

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
  p.jog = 0; r.update(p);
  p.lock = true; r.update(p); assert(r.runDir() == 0 && press() == 0);

  // --- program rzadzi wrzecionem ---
  KwSpinRun g; KwSpinPanel k = {0, false, 0, false, true, false};           // F/0/R na 0, zezwolenie jest
  auto step = [&](bool on, int cmd, int rpm = 0, bool automatic = true) { g.program(on, cmd, rpm, automatic); g.update(k); return g.runDir(); };
  auto reset = [&](bool on, int cmd, bool automatic = true) { k.reset = true; int d = step(on, cmd, 0, automatic); k.reset = false; step(on, cmd, 0, automatic); return d; };
  assert(step(true, 2) == 0 && step(true, 1) == 1);                          // M3 bez RESET i bez F
  assert(step(true, -1, 800) == 0 && step(true, -1, 10) == -1);              // M4 dopiero po zatrzymaniu
  assert(step(true, 0) == 0 && step(true, 1) == 1 && !g.tripped());          // M5, M3
  k.jog = 1; step(true, 1); assert(g.jogDir() == 0); k.jog = 0;
  k.dir = 1; assert(step(true, 1) == 0 && g.tripped() == 2);                 // ktos ruszyl F/0/R
  k.dir = 0; assert(step(true, 1) == 0); assert(reset(true, 1) == 0);        // powrot przelacznika i RESET nie wystarcza
  g.resume(); assert(step(true, 1) == 1);                                    // START
  k.stop = true; k.safe = false; assert(step(true, 1) == 0 && g.tripped() == 1); k.stop = false; assert(step(true, 1) == 0 && g.waiting() == 1);
  g.resume(); assert(step(true, 1) == 0 && g.tripped() == 1);                // START bez zezwolenia nic nie daje
  k.safe = true; assert(reset(true, 1) == 0 && g.waiting() == 0); g.resume(); assert(step(true, 1) == 1);
  assert(step(true, 1, 0, false) == 0 && step(true, 1) == 0 && g.tripped() == 1);   // MANUAL i z powrotem
  g.resume(); assert(step(true, 1) == 1);
  k.dir = 1; g.resume(); assert(step(true, 1) == 1 && step(false, 2) == 0 && step(false, 2) == 0);   // koniec programu przy wybranym F: stoi
  assert(reset(false, 2) == 1);                                              // dalej RESET
  assert(step(true, 2) == 1 && step(true, 0) == 0 && step(false, 2) == 0);   // program bez M3 nie rusza recznego wrzeciona, M5 je zatrzymuje
  k.reset = true; step(true, 1); assert(step(false, 2) == 0 && step(false, 2) == 0); k.reset = false;   // RESET trzymany na koncu programu
  // losowo: wrzeciono rusza tylko od RESET (recznie) albo gdy program je wlaczyl po START, i tylko z zezwoleniem
  srand(7);
  bool on = false, automatic = true, started = false; int cmd = 2, runs = 0, was = 0; k = {0, false, 0, false, true, false}; g = KwSpinRun();
  for (int i = 0; i < 200000; i++) {
    int a = rand() % 14; bool rst = k.reset, pressed = false;
    if (a == 0) k.dir = rand() % 3 - 1; else if (a == 1) { k.stop = !k.stop; if (k.stop) k.safe = false; } else if (a == 2) k.lock = !k.lock;
    else if (a == 3) { k.reset = !k.reset; if (k.reset && !k.stop) k.safe = true; } else if (a == 4) { automatic = !automatic; k.safe = false; }
    else if (a == 5) { if (!on) { on = started = true; cmd = 2; } else { on = false; } } else if (a == 6 && on) cmd = rand() % 3 - 1;
    else if (a == 7 && on) { g.resume(); started = true; } else if (a == 8) k.jog = rand() % 3 - 1;
    pressed = k.reset && (!rst || !was);
    int trip = g.tripped(), d = step(on, cmd, 0, automatic);
    if (d) assert(k.safe && !k.stop && !k.lock);
    if (d && !was) { runs++; assert(on && cmd != 2 ? started && automatic && !trip : pressed); }
    if (!d && g.tripped()) started = false;
    was = d;
  }
  assert(runs > 200);

  // --- TAP: wrzeciono z bezwladnoscia (acc obr/min na sekunde) i opoznieniem, liczone enkoderem ---
  struct Spin { double rpm = 0, turns = 0; bool jam = false, wrong = false; };
  for (double acc : {300.0, 600.0, 4000.0}) for (float rpm : {10.0f, 60.0f, 120.0f, 200.0f}) for (bool left : {false, true}) for (float back : {0.0f, 0.25f, 0.5f, 1.0f}) {
    KwTap t; Spin sp; uint32_t ms = 0; std::vector<double> turnsAt; double was = 0, ext = 0; int dirWas = 1; bool on = true, run = true;
    auto go = [&](double s) { for (int i = 0; i < s * 200; i++) {
      ms += 5; int d = t.step({(int32_t) lround(sp.turns * 1200), 1200, on, run, 1, ms});
      double want = sp.jam ? 0 : d * t.rpm() * (sp.wrong ? -1 : 1), a = acc * 0.005; if (sp.jam) sp.rpm = 0;
      sp.rpm += std::max(-a, std::min(a, want - sp.rpm)); sp.turns += sp.rpm / 60 * 0.005;
      double at = sp.turns * (left ? -1 : 1);
      if (dirWas > 0 ? at > ext : at < ext) ext = at; else if (fabs(at - ext) > 0.03) { turnsAt.push_back(ext); dirWas = -dirWas; ext = at; }
      was = at; } };
    t.start({2, back, rpm, 9.6f, left, false}); go(0.1); assert(t.phase() == KwTap::IN);
    go(3000 / rpm + 20); assert(t.done() && t.full() && fabs(t.at() + 2) < 0.15 && fabs(was + 2) < 0.15);
    std::vector<double> want; if (back > 0) for (double p = 2; p < 9.6; p += 2 - back) { want.push_back(p); want.push_back(p - back); } want.push_back(9.6);
    assert(turnsAt.size() == want.size());
    for (size_t i = 0; i < want.size(); i++) if (fabs(turnsAt[i] - want[i]) > (rpm <= 60 ? 0.1 : 0.2)) { printf("acc %.0f rpm %.0f back %.2f: turn %d at %.3f, wanted %.3f\n", acc, rpm, back, (int) i, turnsAt[i], want[i]); assert(false); }
    // bez dlugosci, PAUZA, BACK OUT, STOP w srodku i wyjazd z zapamietanego miejsca
    on = false; go(0.5); on = true; sp.turns = 0; t.start({2, back, rpm, 0, left, false}); go(90 / rpm); run = false; go(1); double p = was; go(1); assert(fabs(was - p) < 1e-3 && !t.done());
    run = true; go(60 / rpm); on = false; go(1); p = was; assert(p > 0.5 && t.phase() == KwTap::IDLE && fabs(t.at() - p) < 0.01);
    on = true; t.start({2, back, rpm, 0, left, true}); go(60 / rpm * (p + 2) + 5); assert(t.done() && !t.full() && fabs(was + 2) < 0.15);
    on = false; go(0.1); on = true; t.start({2, back, rpm, 0, left, true}); go(600 / rpm); assert(!t.done() && was < -6); t.backOut(); go(1); assert(t.phase() == KwTap::OUT);   // poczatek nieznany: az do STOP
    on = false; go(1); on = true; sp.turns = 0; t.start({2, back, rpm, 0, left, false}); go(60 / rpm); t.backOut(); go(0.05); assert(t.phase() == KwTap::OUT); go(240 / rpm + 5); assert(t.done());
    // zakleszczony i zla strona
    on = false; go(0.5); on = true; sp.turns = 0; t.start({2, back, rpm, 0, left, false}); go(60 / rpm); assert(!t.stuck()); sp.jam = true; go(1.3); assert(!t.stuck()); go(0.3); assert(t.stuck() == 1 && t.step({(int32_t) lround(sp.turns * 1200), 1200, true, true, 1, ms}) == 0);
    run = false; go(0.1); sp.jam = false; run = true; go(1); assert(!t.stuck()); on = false; go(1); on = true; sp.wrong = true; sp.turns = 0; t.start({2, back, rpm, 0, left, false}); go(240 / rpm); assert(t.stuck() == 2);
  }
  {   // po STOP liczy dalej; gdy wrzeciono pokreci sie do czegos innego, licznik jest niewazny
    KwTap t; uint32_t ms = 0; int32_t c = 0; auto r = [&](bool on, int n, int dc) { for (int i = 0; i < n; i++) { ms += 5; c += dc; t.step({c, 1200, on, true, 1, ms}); } };
    t.start({5, 0.5f, 60, 0, false, false}); r(true, 200, 6); assert(near(t.at(), 1, 0.02f)); r(false, 200, 12); assert(near(t.at(), 3, 0.02f)); r(false, 200, 24); assert(t.at() == 0);
  }
  { KwTap t; t.start({2, 0.5f, 60, 0, false, false}); uint32_t ms = 0; int32_t c = 0; auto r = [&](float ov) { for (int i = 0; i < 40; i++) { ms += 5; c += 2; t.step({c, 1200, true, true, ov, ms}); } return t.rpm(); };
    assert(near(r(1), 60) && near(r(1.5f), 90)); }
  std::puts("spindle OK");
  return 0;
}
