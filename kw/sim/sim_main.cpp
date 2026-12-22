// Symulator KW UI: kompiluje h5/kw_ui.cpp na komputerze i zapisuje komendy Nextion dla kilku sytuacji.
// Uzycie: kw/sim/run.sh (kompilacja + render PNG przez render.py).
#include "../../h5/kw_ui.h"
#include <stdio.h>
#include <string.h>
#include <string>

class FileSink : public KwUiSink {
 public:
  FILE* f = 0;
  void cmd(const char* s) override { if (f) fprintf(f, "%s\n", s); }
};

static KwUiState base() {
  KwUiState s;
  memset(&s, 0, sizeof(s));
  s.mode = 0; s.measure = 0; s.duprDu = 1000; s.starts = 1; s.stepDu = 1000; s.rpm = 0; s.angleDeg = 0; s.turns = 0;
  s.x = {true, true, -122828, false, false, 0, 0, false, 0};
  s.z = {true, true, -301250, false, false, 0, 0, false, 0};
  s.ctx = KW_CTX_PITCH; s.prompt = "Ø 24.566"; s.promptKind = KW_P_INFO;
  s.piConnected = true; s.ip = "192.168.1.50"; s.fw = "kw-20261222"; s.numTarget = "PITCH";
  return s;
}

static void shot(KwUi& ui, FileSink& sink, const KwUiState& s, const char* name, const char* dir) {
  std::string path = std::string(dir) + "/" + name + ".cmds";
  sink.f = fopen(path.c_str(), "w");
  ui.forceRedraw();
  ui.render(s);
  fclose(sink.f);
  sink.f = 0;
}

int main(int argc, char** argv) {
  const char* dir = argc > 1 ? argv[1] : ".";
  FileSink sink;
  KwUi ui;
  ui.begin(&sink, true);

  // 1. Toczenie, kreator: liczba przejsc
  KwUiState s = base();
  s.mode = 4; s.setupIndex = 1; s.lastSetupIndex = 3; s.ctx = KW_CTX_PASSES;
  s.prompt = "3 passes?"; s.promptKind = KW_P_ASK; s.numTarget = "PASSES";
  s.z.hasStopA = true; s.z.stopADu = 0; s.z.hasStopB = true; s.z.stopBDu = -450000;
  s.x.hasStopA = true; s.x.stopADu = -100000; s.x.hasStopB = true; s.x.stopBDu = -125000;
  s.rpm = 820; s.angleDeg = 123.45f; s.turns = 12.3f;
  shot(ui, sink, s, "01-glowny-toczenie-kreator", dir);

  // 2. Skrzynka w pracy (gwint 1,5 mm)
  s = base();
  s.mode = 0; s.on = true; s.duprDu = 15000; s.rpm = 410; s.angleDeg = 271.2f; s.turns = 84.25f;
  s.prompt = "Ø 24.566"; s.z.hasStopA = true; s.z.stopADu = -120000;
  shot(ui, sink, s, "02-glowny-skrzynka-praca", dir);

  // 3. Wpisana liczba z klawiatury 4x4 -> ekran liczby
  s = base();
  s.numActive = true; s.numRaw = 1234; s.numDu = 12340; s.numTarget = "PITCH";
  ui.render(s);  // przejscie na ekran liczby
  shot(ui, sink, s, "03-liczba", dir);

  // 4. Cyfry na ekranie (zapas)
  KwTouch t = ui.touch(700, 260, true); ui.touch(700, 260, false); (void)t;  // "123"
  shot(ui, sink, s, "04-liczba-cyfry", dir);

  // 5. Wybor trybu
  s = base(); s.mode = 4;
  ui.render(s);  // liczba skonczona -> glowny
  ui.touch(100, 40, true); ui.touch(100, 40, false);
  shot(ui, sink, s, "05-tryby", dir);

  // 6. Os X
  ui.touch(700, 40, true); ui.touch(700, 40, false);  // WROC
  ui.render(s);
  ui.touch(50, 130, true); ui.touch(50, 130, false);
  s.x.hasStopA = true; s.x.stopADu = -100000;
  shot(ui, sink, s, "06-os-x", dir);

  // 7. Ustawienia
  ui.touch(700, 40, true); ui.touch(700, 40, false);
  ui.render(s);
  ui.touch(756, 40, true); ui.touch(756, 40, false);
  shot(ui, sink, s, "07-ustawienia", dir);

  // 8. Program G-code: wybor programu
  ui.touch(700, 40, true); ui.touch(700, 40, false);
  s = base(); s.mode = 9; s.setupIndex = 1; s.lastSetupIndex = 2; s.ctx = KW_CTX_PROGRAM;
  s.prompt = "bushing-d24 (2 of 4)"; s.promptKind = KW_P_ASK; s.gcodeName = "bushing-d24"; s.gcodeCmd = "G0 X26 Z2";
  ui.render(s);
  shot(ui, sink, s, "08-program", dir);

  // 9. Prowadzenie z Pi: cel na X, klawiatura na Pi
  s = base(); s.x.hasGuide = true; s.x.guideDu = -120000; s.kbdToPi = true; s.promptKind = KW_P_PI;
  s.prompt = "Step 3: go to Ø 24.000"; s.ctx = KW_CTX_NONE;
  ui.render(s);
  shot(ui, sink, s, "09-prowadzenie-pi", dir);

  // 10. Alarm
  s = base(); s.alarm = "Safety relay tripped: E-STOP pressed"; s.promptKind = KW_P_ALARM; s.prompt = "Release the E-stop and press RESET";
  s.ctx = KW_CTX_NONE;
  ui.render(s);
  shot(ui, sink, s, "10-alarm", dir);

  // test przerysowania przyrostowego: po zmianie pozycji tylko kilka komend
  sink.f = fopen((std::string(dir) + "/inc.cmds").c_str(), "w");
  s.alarm = 0; ui.render(s);
  fclose(sink.f);
  sink.f = fopen((std::string(dir) + "/inc2.cmds").c_str(), "w");
  s.x.posDu = -122000; ui.render(s);
  fclose(sink.f);
  return 0;
}
