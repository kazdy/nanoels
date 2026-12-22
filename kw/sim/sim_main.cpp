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
  s.piConnected = true; s.ip = "192.168.1.50"; s.fw = "kw-20261222"; s.numTarget = "PITCH"; s.numText = "0";
  return s;
}

static void shot(KwUi& ui, FileSink& sink, const KwUiState& s, const char* name, const char* dir) {
  std::string path = std::string(dir) + "/" + name + ".cmds";
  sink.f = fopen(path.c_str(), "w");
  ui.forceRedraw();
  ui.render(s);
  fclose(sink.f);
  sink.f = 0;
  // ten sam stan dla testu zgodnosci z makieta (kw/pi/test/nextion.test.mjs)
  FILE* j = fopen((std::string(dir) + "/" + name + ".json").c_str(), "w");
  auto q = [](const char* t) { std::string r = "null"; if (t) { r = "\""; for (; *t; t++) { if (*t == '"' || *t == '\\') r += '\\'; r += *t; } r += "\""; } return r; };
  auto ax = [&](const char* k, const KwAxisView& a) {
    fprintf(j, "\"%s\":{\"active\":%d,\"enabled\":%d,\"posDu\":%ld,\"hasStopA\":%d,\"hasStopB\":%d,\"stopADu\":%ld,\"stopBDu\":%ld,\"hasGuide\":%d,\"guideDu\":%ld},",
            k, a.active, a.enabled, a.posDu, a.hasStopA, a.hasStopB, a.stopADu, a.stopBDu, a.hasGuide, a.guideDu);
  };
  fprintf(j, "{\"page\":%d,\"field\":%d,", (int) ui.page(), ui.field(s));
  ax("x", s.x); ax("z", s.z);
  fprintf(j, "\"mode\":%d,\"on\":%d,\"sync\":%d,\"measure\":%d,\"duprDu\":%ld,\"starts\":%d,\"stepDu\":%ld,\"rpm\":%d,\"spinManual\":%d,\"spinWait\":%d,\"override\":%d,\"hold\":%d,\"coneEndDu\":%ld,\"coneE5\":%ld,\"progCount\":%d,\"progIndex\":%d,\"progPage\":%d,\"angleDeg\":%.4f,\"turns\":%.4f,",
          s.mode, s.on, s.sync, s.measure, s.duprDu, s.starts, s.stepDu, s.rpm, s.spinManual, s.spinWait, s.override, s.hold, s.coneEndDu, s.coneE5, s.progCount, s.progIndex, s.progPage, s.angleDeg, s.turns);
  fprintf(j, "\"setupIndex\":%d,\"lastSetupIndex\":%d,\"aux\":%d,\"passes\":%d,\"op\":%d,\"pick\":%d,\"ctx\":%d,\"numActive\":%d,\"numRaw\":%ld,\"numDu\":%ld,\"promptKind\":%d,\"piConnected\":%d,\"kbdToPi\":%d,",
          s.setupIndex, s.lastSetupIndex, s.aux, s.passes, s.op, s.pick, s.ctx, s.numActive, s.numRaw, s.numDu, s.promptKind, s.piConnected, s.kbdToPi);
  fprintf(j, "\"progs\":[%s,%s,%s],", q(s.progs[0]).c_str(), q(s.progs[1]).c_str(), q(s.progs[2]).c_str());
  fprintf(j, "\"numText\":%s,\"numTarget\":%s,\"prompt\":%s,\"gcodeName\":%s,\"gcodeCmd\":%s,\"ip\":%s,\"fw\":%s,\"alarm\":%s}\n",
          q(s.numText).c_str(), q(s.numTarget).c_str(), q(s.prompt).c_str(), q(s.gcodeName).c_str(), q(s.gcodeCmd).c_str(), q(s.ip).c_str(), q(s.fw).c_str(), q(s.alarm).c_str());
  fclose(j);
}

// dotkniecie srodka przycisku o danym kodzie nie jest potrzebne: testy ponizej klikaja w piksele jak operator
static int tap(KwUi& ui, int x, int y) { KwTouch t = ui.touch(x, y, true); ui.touch(x, y, false); return t.code; }
static int fails = 0;
static void expect(bool ok, const char* what) { if (!ok) { fails++; printf("FAIL %s\n", what); } }

int main(int argc, char** argv) {
  const char* dir = argc > 1 ? argv[1] : ".";
  FileSink sink;
  KwUi ui;
  ui.begin(&sink, true);
  KwUiState s = base();
  s.aux = true; s.passes = 6; s.pick = -1; s.prompt = "";

  // FEED: posuwy pod palcem
  s.mode = 0; shot(ui, sink, s, "01-feed", dir);
  tap(ui, 100, 330); ui.render(s); expect(ui.page() == KwUi::PICK && tap(ui, 300, 210) == KW_PICK + 5, "feed 0.15 in two taps"); ui.render(s);
  // TURN: trzy kroki
  s.mode = 4; s.x.posDu = -153000; s.z.posDu = -10000;
  shot(ui, sink, s, "02-turn-1-start", dir);
  expect(ui.touch(600, 430, true).code == KW_FIELD_HERE + KW_FD_START, "turn step 1: start point"); ui.touch(600, 430, false);
  s.x.hasStopB = true; s.x.stopBDu = -153000; s.z.hasStopB = true; s.z.stopBDu = -10000;
  s.z.posDu = 479820;
  shot(ui, sink, s, "03-turn-2-end", dir);
  expect(tap(ui, 600, 430) == KW_FIELD_HERE + KW_FD_ZL, "turn step 2: end Z here");
  s.numActive = true; s.numRaw = 48; s.numText = "48"; s.numDu = 480000;
  shot(ui, sink, s, "04-turn-2-typed", dir);
  expect(ui.page() == KwUi::MAIN && ui.field(s) == KW_FD_ZL, "typed number stays on the main screen");
  expect(tap(ui, 600, 430) == KW_FIELD_SET + KW_FD_ZL, "turn step 2: typed end Z");
  s.numActive = false; s.z.hasStopA = true; s.z.stopADu = 480000;
  shot(ui, sink, s, "05-turn-3-final", dir);
  expect(tap(ui, 600, 430) == KW_FIELD_HERE + KW_FD_XIN, "turn step 3: final dia");
  s.x.hasStopA = true; s.x.stopADu = -120000; s.prompt = "Ready";
  shot(ui, sink, s, "06-turn-ready", dir);
  s.spinWait = 1; shot(ui, sink, s, "06b-reset-spindle", dir); s.spinWait = 2; shot(ui, sink, s, "06c-stopped", dir); s.spinWait = 0;
  expect(tap(ui, 720, 430) == 30, "START");
  s.on = true; s.op = 3; s.sync = 0; s.rpm = 820; s.prompt = "Pass 3 of 6"; shot(ui, sink, s, "07-turn-running", dir);
  s.hold = 2; s.prompt = "Paused in pass 3"; s.promptKind = KW_P_ASK; ui.render(s); shot(ui, sink, s, "07a-turn-paused", dir); expect(tap(ui, 720, 430) == 30, "START continues"); s.hold = 0; s.promptKind = KW_P_INFO; s.prompt = "Pass 3 of 6"; ui.render(s);
  s.on = false; s.spinManual = true; shot(ui, sink, s, "07b-spindle-manual", dir); s.spinManual = false; ui.render(s);
  tap(ui, 200, 130); shot(ui, sink, s, "08-field", dir);            // pole "start Ø"
  expect(ui.page() == KwUi::FIELD, "field page");
  expect(tap(ui, 580, 250) == KW_FIELD_HERE + KW_FD_XOUT, "SET HERE"); ui.render(s);
  tap(ui, 200, 130); ui.render(s); expect(tap(ui, 580, 435) == KW_FIELD_CLEAR + KW_FD_XOUT, "clear one field"); ui.render(s);
  if (ui.page() == KwUi::FIELD) { tap(ui, 716, 36); ui.render(s); }

  // THREAD
  s = base(); s.aux = true; s.passes = 6; s.pick = -1; s.mode = 7; s.prompt = ""; s.x.posDu = -110000; s.z.posDu = -40000;
  shot(ui, sink, s, "10-thread-1", dir);
  tap(ui, 600, 430); shot(ui, sink, s, "11-pick-metric", dir);
  expect(ui.page() == KwUi::PICK, "thread picker");
  expect(tap(ui, 300, 220) == KW_PICK + 17, "M10");
  s.pick = 17; s.duprDu = 15000; s.passes = kwThreadPasses(kwPicks[17]);
  s.x.hasStopA = s.x.hasStopB = true; s.x.stopBDu = -50000; s.x.stopADu = -kwThreadRootDu(kwPicks[17]) / 2;
  shot(ui, sink, s, "12-thread-2-start", dir);
  expect(tap(ui, 600, 430) == KW_FIELD_HERE + KW_FD_ZR, "thread start Z");
  s.z.hasStopB = true; s.z.stopBDu = -40000; s.z.hasStopA = true; s.z.stopADu = 190000; s.prompt = "Ready";
  shot(ui, sink, s, "13-thread-ready", dir);
  expect(tap(ui, 700, 340) == KW_PREP, "bar first"); s.aux = false; ui.render(s); shot(ui, sink, s, "13b-thread-inside", dir); s.aux = true;
  s.mode = 4; s.duprDu = 1000; ui.render(s); shot(ui, sink, s, "13c-turn-for-thread", dir); expect(tap(ui, 700, 340) == KW_PICK + 17, "then the thread"); s.mode = 7; s.duprDu = 15000; ui.render(s);
  tap(ui, 100, 340); ui.render(s); tap(ui, 330, 40); ui.render(s); shot(ui, sink, s, "14-pick-inch", dir); tap(ui, 740, 40); ui.render(s);

  // TAPER
  s = base(); s.aux = true; s.pick = -1; s.mode = 3; s.coneE5 = 10000; s.passes = 5; s.x.hasStopA = s.x.hasStopB = s.z.hasStopA = s.z.hasStopB = false; s.promptKind = KW_P_WARN; s.prompt = "Set the sizes"; shot(ui, sink, s, "15-taper-1-start", dir);
  expect(tap(ui, 600, 430) == KW_FIELD_HERE + KW_FD_START, "taper: start corner"); ui.render(s);
  s.x.hasStopB = true; s.x.stopBDu = -150000; s.z.hasStopB = true; s.z.stopBDu = 100000; shot(ui, sink, s, "15a-taper-2-thin", dir);
  s.x.hasStopA = true; s.x.stopADu = 0; shot(ui, sink, s, "15a-taper-3-thick", dir); expect(tap(ui, 600, 430) == KW_FIELD_HERE + KW_FD_THICK, "taper: up to the bar"); ui.render(s);
  s.numActive = true; s.numRaw = 25; s.numText = "25"; s.numDu = 250000; ui.render(s); shot(ui, sink, s, "15a-taper-3-typed", dir); expect(ui.field(s) == KW_FD_THICK, "# = thick end"); s.numActive = false; ui.render(s);
  tap(ui, 650, 130); shot(ui, sink, s, "15a-taper-thick-field", dir); expect(ui.page() == KwUi::FIELD && tap(ui, 580, 210) == KW_FIELD_HERE + KW_FD_THICK, "field: up to the bar"); ui.render(s);
  s.coneEndDu = 300000; s.z.hasStopA = true; s.z.stopADu = 3100000; s.promptKind = 0; s.prompt = "Ready"; shot(ui, sink, s, "15a-taper-point", dir); s.coneEndDu = -1; s.z.stopADu = 300000;
  s.x.hasStopA = true; s.x.stopADu = -100000; s.promptKind = 0; s.prompt = "Ready"; shot(ui, sink, s, "15a-taper-ready", dir);
  s.x.stopADu = -145000; shot(ui, sink, s, "15a-taper-runs-out", dir);
  s.aux = false; s.x.stopADu = -80000; s.x.stopBDu = -100000; shot(ui, sink, s, "15a-taper-inside", dir); s.aux = true;
  s.x.stopBDu = -150000; s.x.stopADu = -100000; s.coneE5 = 4995; ui.render(s);
  expect(tap(ui, 500, 340) == KW_SIDE, "taper: side"); tap(ui, 700, 340); shot(ui, sink, s, "15b-taper-set", dir); expect(ui.page() == KwUi::TAPER, "taper page");
  expect(tap(ui, 590, 430) == KW_TAPER + 10, "30 deg"); ui.render(s);
  tap(ui, 700, 340); s.numActive = true; s.numRaw = 85; s.numText = "8.5"; s.numDu = 85000; ui.render(s); shot(ui, sink, s, "15c-taper-typed", dir);
  expect(ui.page() == KwUi::TAPER && ui.field(s) + KW_FIELD_SET == KW_TAPER_HALF, "# = half angle"); expect(tap(ui, 580, 420) == KW_TAPER_RATIO, "1 : n");
  s.numActive = false; ui.render(s); s.mode = 0; ui.render(s); shot(ui, sink, s, "15d-feed", dir); s.mode = 1; ui.render(s); shot(ui, sink, s, "15e-feed-x", dir); s.mode = 0; ui.render(s);

  // FACE, CUT, program, osie, ustawienia, tryby, cel z Pi, alarm
  s = base(); s.aux = true; s.passes = 3; s.pick = -1; s.prompt = ""; s.mode = 5; shot(ui, sink, s, "20-face", dir);
  s.mode = 6; s.x.hasStopB = true; s.x.stopBDu = -155000; shot(ui, sink, s, "21-cut", dir);
  s = base(); s.aux = true; s.pick = -1; s.mode = 0; s.numActive = true; s.numRaw = 1234; s.numText = "1.234"; s.numDu = 12340; ui.render(s); shot(ui, sink, s, "22-number", dir);
  s.numActive = false; ui.render(s);
  tap(ui, 100, 40); shot(ui, sink, s, "23-modes", dir); expect(tap(ui, 200, 110) == 98, "TURN"); ui.render(s); tap(ui, 100, 40); ui.render(s); tap(ui, 716, 36); ui.render(s);
  tap(ui, 600, 40); ui.render(s); shot(ui, sink, s, "23b-dro", dir); tap(ui, 50, 130); shot(ui, sink, s, "24-axis-x", dir); tap(ui, 716, 36); ui.render(s);
  s.mode = 4; ui.render(s); shot(ui, sink, s, "24b-dro-turn", dir); s.x.hasGuide = true; s.x.guideDu = -120000; ui.render(s); shot(ui, sink, s, "24c-dro-guide", dir); s.x.hasGuide = false; s.mode = 0; ui.render(s);
  s.piConnected = false; tap(ui, 600, 40); ui.render(s); shot(ui, sink, s, "24d-pi-off", dir); s.piConnected = true;
  tap(ui, 740, 40); shot(ui, sink, s, "25-settings", dir); tap(ui, 716, 36);
  s.mode = 9; s.setupIndex = 1; s.lastSetupIndex = 2; s.ctx = KW_CTX_PROGRAM; s.prompt = "bushing-d24 (2 of 4)"; s.promptKind = KW_P_ASK;
  s.gcodeName = "bushing-d24"; s.gcodeCmd = "G0 X26 Z2"; ui.render(s); shot(ui, sink, s, "26-program", dir);
  tap(ui, 300, 120); s.progCount = 11; s.progIndex = 1; s.progPage = 0; s.progs[0] = "bolt-m8"; s.progs[1] = "bushing-d24"; s.progs[2] = "shaft-thread"; ui.render(s); shot(ui, sink, s, "26a-programs", dir);
  expect(tap(ui, 200, 220) == KW_PROG + 2, "choose a program"); ui.render(s);
  s.override = 115; ui.render(s); shot(ui, sink, s, "26b-program-override", dir); s.override = 0;
  s = base(); s.aux = true; s.pick = -1; s.x.hasGuide = true; s.x.guideDu = -120000; s.prompt = "Step 3: go to Ø 24.000"; ui.render(s); shot(ui, sink, s, "27-guide", dir);
  s.mode = 7; s.prompt = "Drive to the target"; s.promptKind = KW_P_PI; ui.render(s); shot(ui, sink, s, "27b-guide-thread", dir);
  { int n, of; expect(kwNextStep(s, &n, &of) == 0, "guided from the Pi: no setup steps"); }
  s.alarm = "Safety relay tripped: E-STOP pressed"; s.promptKind = KW_P_ALARM; s.prompt = "Release the E-stop and press RESET"; s.ctx = KW_CTX_NONE;
  ui.render(s); shot(ui, sink, s, "28-alarm", dir);

  // przerysowanie przyrostowe: zmiana pozycji = kilka komend
  s.alarm = 0; ui.render(s);
  sink.f = fopen((std::string(dir) + "/inc.cmds").c_str(), "w");
  s.x.posDu = -122000; ui.render(s);
  long len = ftell(sink.f); fclose(sink.f); sink.f = 0;
  expect(len < 900, "incremental redraw is small");

  // gwinty: srednice z tablic
  expect(labs(kwThreadRootDu(kwPicks[17]) - 81597) < 5, "M10 root 8.160");
  expect(labs(kwThreadBoreDu(kwPicks[17]) - 83762) < 5, "M10 bore 8.376");
  expect(labs(kwThreadBoreDu(kwPicks[39]) - 114451) < 15, "G1/4 bore 11.445");
  printf(fails ? "%d checks failed\n" : "nextion UI OK\n", fails);
  return fails ? 1 : 0;
}
