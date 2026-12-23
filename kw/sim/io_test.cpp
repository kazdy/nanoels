// Test logiki KW-IO na modelu plytki i panelu: przyciski -> zezwolenie PERM (przekazniki) -> wyjscia, DAC, zdarzenia.
// c++ -std=c++17 -I h5 kw/sim/io_test.cpp h5/kw_io.cpp h5/kw_spindle.cpp && ./a.out
#include "kw_io.h"
#include <cassert>
#include <cstdio>
#include <cstdlib>
#include <string>

struct Rig {             // operator, Pilz i przekazniki plytki (czas co 5 ms, przekazniki w jednym kroku)
  bool carriage = false, manual = false, zBusy = false;
  KwIoLogic io; KwSpinRun run; KwIoRaw r = {}; uint32_t ms = 0;
  bool start = false, pause = false, cstop = false, stop = false, reset = false, estop = false, lock = false, pilz = false, armed = false, perm = false, was = false, alarm = false, cAxis = false;
  bool automatic = true; int dir = 0, jog = 0; char key = 0; float pot = 0.5f, rpm = 0; uint8_t out = 0; uint16_t dac = 0; std::string ev;
  static uint8_t bit(int b, bool on) { return on ? 1 << b : 0; }
  void step(int n = 1) {
    while (n--) {
      ms += 5;
      if (estop) pilz = false; else if (was && !reset) pilz = true;
      was = reset;
      bool m24 = pilz, live = m24 && !stop, hold = live && (automatic || dir);
      if (!m24) armed = false; else if (!reset) armed = true;
      perm = hold && (perm || (reset && armed));
      r.a2 = ~(bit(0, start) | bit(1, pause) | bit(2, cstop) | bit(3, stop) | bit(4, dir > 0) | bit(5, dir < 0) | bit(6, jog > 0) | bit(7, reset));
      r.b1 = ~bit(KW1B_SPL, lock);
      r.b2 = ~(bit(KW2B_ESTOP, !estop) | bit(KW2B_JOGB, jog < 0) | bit(KW2B_CL, carriage) | bit(KW2B_T3, manual));
      r.b3 = ~(bit(KW3B_KALM, !alarm) | bit(KW3B_AUT, live && automatic) | bit(KW3B_PERM, perm));
      r.pilz = pilz;
      for (int row = 0; row < 4; row++) { r.keyCols[row] = 0xFF; for (int c = 0; c < 4; c++) if (key && "123A456B789C*0#D"[row * 4 + c] == key) r.keyCols[row] &= ~(1 << (4 + c)); }
      r.adc[0] = uint16_t(pot * 4095); r.adc[1] = r.adc[2] = r.adc[3] = 2048;
      io.step(r, ms); run.update(io.state().spin);
      int d = run.runDir() ? run.runDir() : run.jogDir();
      KwIoCmd c = {d, run.runDir() ? 1000.0f : 30.0f, 2000, int(rpm), true, cAxis, zBusy};
      out = io.outputs(c, ms); dac = io.dac(c); rpm = out & 1 && dac ? dac / 4095.0f * 1980 : 0;
      KwIoEvent e; while (io.event(&e)) ev += e.type == KW_EV_KEY ? std::string(e.press ? "+" : "-") + e.key : e.type == KW_EV_START ? (e.press ? "[START" : "]") : e.type == KW_EV_CSTOP ? (e.press ? "[STOP" : "]") : "[PAUSE]";
    }
  }
  void press(bool& b, int n = 20) { b = true; step(n); b = false; step(20); }
  bool on(int b) const { return out >> b & 1; }
  std::string take() { std::string s = ev; ev.clear(); return s; }
};

int main() {
  Rig g; g.step(20); assert(!g.on(KW3A_AXEN) && !g.on(KW3A_SPRUN) && g.take().empty());
  g.dir = 1; g.step(20); g.press(g.reset); assert(g.pilz && !g.on(KW3A_SPRUN) && g.on(KW3A_AXEN));      // pierwszy RESET zbroi
  g.press(g.reset); assert(g.on(KW3A_SPRUN) && !g.on(KW3A_SPREV) && abs(g.dac - 2068) < 3);             // 1000 / 2000 obr = 5 V
  g.press(g.start); assert(g.take() == "[START]" && g.on(KW3A_SPRUN));                                  // START to tylko cykl
  g.press(g.cstop); g.press(g.pause); assert(g.take() == "[STOP][PAUSE]" && g.on(KW3A_SPRUN));
  g.press(g.stop); assert(!g.on(KW3A_SPRUN) && g.dac == 0 && g.on(KW3A_AXEN) && g.take().empty());      // STOP: wrzeciono stoi, osie trzymaja
  assert(g.io.state().autoMode); g.press(g.start); assert(!g.on(KW3A_SPRUN)); g.take();                 // cykl START nie rusza wrzeciona
  g.dir = 0; g.step(20); g.dir = -1; g.step(20); assert(!g.on(KW3A_SPRUN)); g.press(g.reset); assert(g.on(KW3A_SPRUN) && g.on(KW3A_SPREV));
  g.dir = 0; g.step(20); assert(!g.on(KW3A_SPRUN)); g.dir = 1; g.step(20); assert(!g.on(KW3A_SPRUN));
  g.dir = 0; g.step(20);                                                                                 // JOG: wlasny kierunek, F/0/R na 0
  g.jog = 1; g.step(20); assert(g.on(KW3A_SPRUN) && !g.on(KW3A_SPREV) && g.dac > 0 && g.dac < 100); g.jog = 0; g.step(20); assert(!g.on(KW3A_SPRUN));
  g.jog = -1; g.step(20); assert(g.on(KW3A_SPRUN) && g.on(KW3A_SPREV)); g.jog = 0; g.step(20); assert(!g.on(KW3A_SPRUN));
  g.press(g.stop); g.jog = 1; g.step(20); assert(!g.on(KW3A_SPRUN)); g.jog = 0; g.step(20); g.press(g.reset);   // po STOP najpierw RESET
  g.press(g.lock); assert(g.on(KW3A_SPPOS) && g.on(KW3A_SPRUN) && g.on(KW3A_LSPL) && g.dac == 0); g.press(g.lock); assert(!g.on(KW3A_SPPOS) && !g.on(KW3A_SPRUN));
  g.cAxis = true; g.step(20); assert(g.on(KW3A_SPPOS) && g.on(KW3A_SPRUN) && g.dac == 0 && !g.on(KW3A_LSPL)); g.cAxis = false; g.step(20); assert(!g.on(KW3A_SPPOS));   // os C z programu
  // E-STOP: wszystko 0, potem dwa razy RESET
  g.dir = 1; g.step(20); g.press(g.reset); assert(g.on(KW3A_SPRUN)); g.estop = true; g.step(20); assert(g.out == 0 && g.dac == 0); g.estop = false; g.step(20);
  assert(g.out == 0); g.press(g.reset); assert(!g.on(KW3A_SPRUN)); g.press(g.reset); assert(g.on(KW3A_SPRUN));
  // BYPASS: wyjscia wrzeciona i DAC na 0, logika wie, ze kreci
  g.automatic = false; g.perm = false; g.step(20); assert(!g.io.state().autoMode && !g.on(KW3A_SPRUN)); g.press(g.reset); assert(g.run.runDir() == 1 && !g.on(KW3A_SPRUN) && g.dac == 0);
  g.automatic = true; g.perm = false; g.step(20); assert(g.run.runDir() == 0);
  // alarm serwa: RESET daje impuls kasowania
  g.alarm = true; g.step(20); assert(!g.io.state().spin.safe); g.reset = true; g.step(5); assert(g.on(KW3A_ALMRST)); g.reset = false; g.step(60); assert(!g.on(KW3A_ALMRST)); g.alarm = false; g.step(10); g.take();
  // klawiatura, drgania, dwa klawisze
  for (char k : std::string("0123456789ABCD*#")) { g.key = k; g.step(6); g.key = 0; g.step(6); assert(g.take() == std::string("+") + k + "-" + k); }
  for (int i = 0; i < 20; i++) { g.start = !g.start; g.step(1); } g.start = false; g.step(10); assert(g.take().empty());
  g.pot = 0; g.step(80); assert(g.io.state().pot == 0); g.pot = 1; g.step(80); assert(g.io.state().pot == 1);
  // Carriage Lock: na jadacym suporcie elektromagnes czeka, az Z stanie; zacisniety trzyma do puszczenia dzwigienki
  g.zBusy = true; g.carriage = true; g.step(20); assert(!g.on(KW3A_CL)); g.zBusy = false; g.step(2); assert(g.on(KW3A_CL)); g.zBusy = true; g.step(5); assert(g.on(KW3A_CL));
  g.carriage = false; g.step(20); assert(!g.on(KW3A_CL)); g.zBusy = false;
  g.manual = true; g.step(20); assert(g.io.state().manual); g.manual = false; g.step(20); assert(!g.io.state().manual);
  // losowo: bez RESET nic nie rusza
  srand(1); int n = 0;
  for (int i = 0; i < 20000; i++) { bool was = g.on(KW3A_SPRUN); int a = rand() % 8; bool rst = g.reset;
    if (a == 0) { g.dir = 0; g.step(5); was = false; g.dir = rand() % 3 - 1; } else if (a == 1) g.stop = !g.stop; else if (a == 2) g.estop = !g.estop; else if (a == 3 || a == 4) g.reset = !g.reset; else if (a == 5) g.start = !g.start; else if (a == 6) { g.automatic = !g.automatic; g.perm = false; } else g.cstop = !g.cstop;
    g.step(1 + rand() % 12); if (g.on(KW3A_SPRUN) && !was) { assert(g.reset || rst); n++; } if (g.stop || g.estop) { g.step(5); assert(!g.on(KW3A_SPRUN)); } }
  printf("KW-IO OK (%d losowych startow, wszystkie od RESET)\n", n);
}
