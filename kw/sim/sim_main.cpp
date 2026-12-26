// Symulator KW UI: kompiluje h5/kw_ui.cpp na komputerze, przechodzi przez wszystkie stany ekranu i zapisuje komendy Nextion (*.cmds)
// oraz stan (*.json) dla testu zgodnosci z makieta. Spis ekranow z tego przebiegu: list.txt.
// Uzycie: kw/sim/run.sh (kompilacja + PNG przez render.py).
#include "../../h5/kw_ui.h"
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <string>

class FileSink : public KwUiSink {
 public:
  FILE* f = 0;
  void cmd(const char* s) override { if (f) fprintf(f, "%s\n", s); }
};

static const char* dir = ".";
static FILE* list_ = 0;
static FileSink sink;
static KwUi ui;
static KwUiState s;
static int fails = 0;
static void expect(bool ok, const char* what) { if (!ok) { fails++; printf("FAIL %s\n", what); } }

static void axis(KwAxisView& a, double pos) { a.active = a.enabled = true; a.posDu = lround(pos * 10000); }
static void toolAt(double dia, double z) { axis(s.x, -dia / 2); axis(s.z, z); }
// wymiary jak widzi je operator: Ø zewnetrzna / wewnetrzna, Z od konika / od uchwytu; ujemna Ø = brak
static void xs(double out, double in) { s.x.hasStopB = out >= 0; s.x.stopBDu = -lround(out * 5000); s.x.hasStopA = in >= 0; s.x.stopADu = -lround(in * 5000); }
static const double NO = -9999;
static void zs(double a, double b) { s.z.hasStopB = a != NO; s.z.stopBDu = a == NO ? 0 : lround(a * 10000); s.z.hasStopA = b != NO; s.z.stopADu = b == NO ? 0 : lround(b * 10000); }
static void say(const char* t, int kind = KW_P_INFO) { s.prompt = t; s.promptKind = kind; }
static void type(const char* t) { s.numActive = t[0] != 0; s.numText = t; double v = atof(t); s.numRaw = lround(v); s.numDu = lround(v * 10000); }

static bool ownState = false;           // stan slowami ustawiony recznie
static void reset(int mode) {
  uint32_t t = s.nowMs;
  memset((void*) &s, 0, sizeof(s));
  s.nowMs = t + 1000;
  s.mode = mode; s.duprDu = mode == 6 ? 400 : 1000; s.starts = 1; s.stepDu = 1000; s.passes = mode == 6 ? 5 : 3; s.pick = -1; s.aux = true; s.coneEndDu = -1; s.coneE5 = 10000;
  s.finishDu = 1000; s.sharp = true; s.piConnected = true; s.ip = "192.168.1.50"; s.fw = "kw-20261222"; s.numText = ""; s.numTarget = "";
  s.limitsOk = s.zeroXOk = s.zeroZOk = true;
  s.passLimDu[0] = 40000; s.passLimDu[1] = 60000;
  s.scMm[0] = s.scMm[1] = 20000; s.scLimDu = 5000; s.scWait = 200;
  s.tapFwd = 200; s.tapBack = 50; s.tapRpm = 60; s.tapLenDu = -1; if (mode == 13) s.duprDu = 0;
  s.awayCutDu = -1; s.state = ""; ownState = false;
  toolAt(30.6, -1);
  say("");
}

static std::string q(const char* t) {
  if (!t) return "null";
  std::string r = "\"";
  for (; *t; t++) { if (*t == '"' || *t == '\\') r += '\\'; r += *t; }
  return r + "\"";
}
static void dump(const std::string& path) {
  FILE* j = fopen((path + ".json").c_str(), "w");
  auto ax = [&](const char* k, const KwAxisView& a) {
    fprintf(j, "\"%s\":{\"active\":%d,\"enabled\":%d,\"posDu\":%ld,\"hasStopA\":%d,\"hasStopB\":%d,\"stopADu\":%ld,\"stopBDu\":%ld,\"hasGuide\":%d,\"guideDu\":%ld,\"scale\":%d,\"free\":%d,\"scaleDu\":%ld},",
            k, a.active, a.enabled, a.posDu, a.hasStopA, a.hasStopB, a.stopADu, a.stopBDu, a.hasGuide, a.guideDu, a.scale, a.free, a.scaleDu);
  };
  const KwUiMem& m = ui.mem();
  fprintf(j, "{\"page\":%d,\"mem\":{\"field\":%d,\"pickTab\":%d,\"pickLeft\":%d,\"more\":%d,\"dro\":%d,\"light\":%d,\"progPage\":%d,\"msgAt\":%u,\"runAt\":%u,\"runMs\":%u,\"m0\":%d,\"lim\":%d,\"again\":%d,\"back\":%d,\"skip\":%d,\"want\":%d,\"axis\":%d,\"neg\":%d,\"tab\":%d},",
          (int) ui.page(), m.field, m.pickTab, m.pickLeft, m.more, m.dro, m.light, m.progPage, m.msgAt, m.runAt, m.runMs, m.m0, m.lim, m.again, m.back, m.skip, m.want, m.axis, m.neg, m.tab);
  const KwManView& mn = s.man;
  fprintf(j, "\"man\":{\"on\":%d,\"sel\":\"%c\",\"fzDu\":%ld,\"fxDu\":%ld,\"pitchDu\":%ld,\"left\":%d,\"inside\":%d,\"pick\":%d,\"hasSx\":%d,\"hasSz\":%d,\"sxDu\":%ld,\"szDu\":%ld,\"dir\":%d,\"run\":%d,\"hasTogo\":%d,\"togoDu\":%ld,\"carLock\":%d,\"same\":%d},",
          mn.on, mn.sel ? mn.sel : 'z', mn.fzDu, mn.fxDu, mn.pitchDu, mn.left, mn.inside, mn.pick, mn.hasSx, mn.hasSz, mn.sxDu, mn.szDu, mn.dir, mn.run, mn.hasTogo, mn.togoDu, mn.carLock, mn.same);
  ax("x", s.x); ax("z", s.z);
  fprintf(j, "\"mode\":%d,\"on\":%d,\"sync\":%d,\"measure\":%d,\"duprDu\":%ld,\"starts\":%d,\"stepDu\":%ld,\"rpm\":%d,\"spinManual\":%d,\"spinWait\":%d,\"override\":%d,\"hold\":%d,\"coneEndDu\":%ld,\"coneE5\":%ld,\"progCount\":%d,\"progIndex\":%d,\"progPage\":%d,\"angleDeg\":%.4f,\"turns\":%.4f,",
          s.mode, s.on, s.sync, s.measure, s.duprDu, s.starts, s.stepDu, s.rpm, s.spinManual, s.spinWait, s.override, s.hold, s.coneEndDu, s.coneE5, s.progCount, s.progIndex, s.progPage, s.angleDeg, s.turns);
  fprintf(j, "\"setupIndex\":%d,\"lastSetupIndex\":%d,\"aux\":%d,\"passes\":%d,\"op\":%d,\"pick\":%d,\"ctx\":%d,\"numActive\":%d,\"numRaw\":%ld,\"numDu\":%ld,\"promptKind\":%d,\"piConnected\":%d,\"kbdToPi\":%d,",
          s.setupIndex, s.lastSetupIndex, s.aux, s.passes, s.op, s.pick, s.ctx, s.numActive, s.numRaw, s.numDu, s.promptKind, s.piConnected, s.kbdToPi);
  fprintf(j, "\"done\":%d,\"takeDu\":%ld,\"note\":%d,\"ratioSet\":%d,\"pickLeft\":%d,\"sharp\":%d,\"finishDu\":%ld,\"maxRpm\":%d,\"nowMs\":%u,\"progPm\":%d,\"end\":%d,\"hasLim\":[%d,%d,%d],\"limDu\":[%ld,%ld,%ld],\"limitsOk\":%d,\"zeroXOk\":%d,\"zeroZOk\":%d,\"taperSteps\":%d,\"cutoff\":%d,\"bladeDu\":%ld,\"peckDu\":%ld,\"partLenDu\":%ld,\"edgeTail\":%d,\"progNeedsSpindle\":%d,\"progRpm\":%d,\"needReset\":%d,",
          s.done, s.takeDu, s.note, s.ratioSet, s.pickLeft, s.sharp, s.finishDu, s.maxRpm, s.nowMs, s.progPm, s.end, s.hasLim[0], s.hasLim[1], s.hasLim[2], s.limDu[0], s.limDu[1], s.limDu[2],
          s.limitsOk, s.zeroXOk, s.zeroZOk, s.taperSteps, s.cutoff, s.bladeDu, s.peckDu, s.partLenDu, s.edgeTail, s.progNeedsSpindle, s.progRpm, s.needReset);
  fprintf(j, "\"tapFwd\":%d,\"tapBack\":%d,\"tapRpm\":%d,\"tapLenDu\":%ld,\"tapTurns\":%d,\"tapAt\":%d,\"tapPhase\":%d,\"tapHold\":%d,\"tapLeft\":%d,\"tapAsk\":%d,", s.tapFwd, s.tapBack, s.tapRpm, s.tapLenDu, s.tapTurns, s.tapAt, s.tapPhase, s.tapHold, s.tapLeft, s.tapAsk);
  fprintf(j, "\"progPause\":%d,\"progToolIn\":%d,\"progChuck\":%d,\"progId\":%s,", s.progPause, s.progToolIn, s.progChuck, q(s.progId).c_str());
  fprintf(j, "\"passLimDu\":[%ld,%ld],\"alu\":%d,\"stillDu\":%ld,", s.passLimDu[0], s.passLimDu[1], s.alu, s.stillDu);
  fprintf(j, "\"scMm\":[%d,%d],\"scRev\":[%d,%d],\"scSep\":%d,\"scLimDu\":%ld,\"scWait\":%d,", s.scMm[0], s.scMm[1], s.scRev[0], s.scRev[1], s.scSep, s.scLimDu, s.scWait);
  fprintf(j, "\"state\":%s,\"pbp\":%d,\"pbpN\":%d,\"pbpTakeDu\":%ld,\"pbpAtDu\":%ld,\"pbpNextDu\":%ld,\"pbpSuggestDu\":%ld,\"pbpHasNext\":%d,\"pbpLast\":%d,", q(s.state).c_str(), s.pbp, s.pbpN, s.pbpTakeDu, s.pbpAtDu, s.pbpNextDu, s.pbpSuggestDu, s.pbpHasNext, s.pbpLast);
  fprintf(j, "\"awayCan\":%d,\"awayTrip\":%d,\"awayOn\":%d,\"awayAsk\":%d,\"awayOp\":%d,\"awayCutDu\":%ld,\"latch\":%d,\"latchDu\":%ld,\"parkStage\":%d,\"zeroSkip\":%d,\"parkOwn\":%d,\"parkXDu\":%ld,\"parkZDu\":%ld,", s.awayCan, s.awayTrip, s.awayOn, s.awayAsk, s.awayOp, s.awayCutDu, s.latch, s.latchDu, s.parkStage, s.zeroSkip, s.parkOwn, s.parkXDu, s.parkZDu);
  fprintf(j, "\"progs\":[");
  for (int i = 0; i < 8; i++) fprintf(j, "%s%s", i ? "," : "", q(s.progs[i]).c_str());
  fprintf(j, "],\"numText\":%s,\"numTarget\":%s,\"prompt\":%s,\"gcodeName\":%s,\"gcodeCmd\":%s,\"ip\":%s,\"fw\":%s,\"alarm\":%s,\"startNo\":%s,\"danger\":%s}\n",
          q(s.numText).c_str(), q(s.numTarget).c_str(), q(s.prompt).c_str(), q(s.gcodeName).c_str(), q(s.gcodeCmd).c_str(), q(s.ip).c_str(), q(s.fw).c_str(), q(s.alarm).c_str(), q(s.startNo).c_str(), q(s.danger).c_str());
  fclose(j);
}
// to, co kwUiTick() bierze z kwPhase() i kwAwayCan(); stan ustawiony recznie (GOING AWAY...) zostaje
static void words() {
  static char b[32];
  const bool pm = kwPassMode(s.mode);
  s.awayCan = !s.awayTrip && (pm || (s.mode == 9 && s.on));
  if (ownState) return;
  const int n = s.passes * (s.mode == 7 ? s.starts : 1);
  if (pm && s.on && s.hold != 2 && s.op >= 1) { if (s.pbp) snprintf(b, sizeof(b), "CUTTING %d", s.pbpN + 1); else snprintf(b, sizeof(b), "CUTTING %d of %d", s.op, n); }
  s.state = !pm ? "" : s.on ? (s.hold == 2 ? "PAUSED" : s.op < 1 ? "GOING IN" : b) : s.end == 2 ? "STOPPED" : s.done == 1 ? "DONE" : s.done == 2 ? "NEXT PASS?" : "READY";
}
static void shot(const char* name) {
  words();
  ui.render(s);                      // przejscia stanu (strony, zegary) jak w pracy
  std::string path = std::string(dir) + "/" + name;
  fprintf(list_, "%s\n", name);
  sink.f = fopen((path + ".cmds").c_str(), "w");
  ui.forceRedraw();
  ui.render(s);
  fclose(sink.f);
  sink.f = 0;
  dump(path);
}
// ile kosztuje zmiana stanu bez rysowania od nowa; stan przed i po dla testu makiety
template <class F> static void inc(const char* name, F change) {
  words();
  std::string path = std::string(dir) + "/inc-" + name;
  ui.forceRedraw();
  ui.render(s);
  dump(path + "-before");
  fprintf(list_, "inc-%s\n", name);
  sink.f = fopen((path + ".cmds").c_str(), "w");
  change(); words();
  ui.render(s);
  fclose(sink.f);
  sink.f = 0;
  dump(path + "-after");
}
// dotkniecie jak palec: nacisk i puszczenie. Wynik: czynnosc przy nacisku albo (START) przy puszczeniu
static int tap(int x, int y) {
  words(); ui.render(s); s.nowMs += 1000; ui.render(s);
  KwTouch a = ui.touch(x, y, true), b = ui.touch(x, y, false);
  return a.code ? a.code : b.press ? b.code : 0;
}
static void home() { for (int i = 0; i < 4 && ui.page() != KwUi::MAIN; i++) tap(700, 40); ui.render(s); }
static const int MX = 700, MY = 430;      // glowny przycisk

static void feeds() {
  reset(0); shot("01-feed-off"); s.spinWait = 1; say("Spindle off: press RESET", KW_P_WARN); shot("01-feed-reset");
  s.spinWait = 0; s.rpm = 820; say(""); shot("01-feed-ready");
  s.z.hasStopA = true; s.z.stopADu = 480000; s.on = true; toolAt(30.6, 12.5); shot("01-feed-running");
  expect(tap(MX, MY) == 27, "STOP FEED"); expect(tap(50, 240) == 60 && tap(360, 240) == 95, "feed - and +");
  s.on = false; ui.render(s); tap(100, 240); shot("60-pick-feed");
  expect(ui.page() == KwUi::PICK && tap(300, 230) == KW_PICK + 5, "feed 0.15 in two taps");
  reset(1); s.rpm = 820; s.duprDu = -1200; shot("02-feedx-ready"); s.duprDu = 1200; s.on = true; shot("02-feedx-running");
}

static void turning() {
  reset(4); shot("03-turn-1-corner"); expect(tap(MX, MY) == KW_FIELD_HERE + KW_FD_START, "TURN: start corner");
  xs(30.6, -1); zs(-1, NO); toolAt(30.6, 47.982); shot("03-turn-2-end"); expect(tap(MX, MY) == KW_FIELD_HERE + KW_FD_ZL, "TURN: end Z here");
  type("48"); shot("03-turn-2-typed");
  expect(ui.page() == KwUi::MAIN && ui.field(s) == KW_FD_ZL, "typed number stays on the main screen");
  expect(tap(MX, MY) == KW_FIELD_SET + KW_FD_ZL, "TURN: typed end Z"); expect(tap(350, MY) == 28, "DEL beside the main button");
  type(""); s.note = true; say("end Z: more than start Z", KW_P_WARN); shot("03-turn-2-refused"); s.note = false; say("");
  zs(-1, 48); toolAt(24.012, 20); shot("03-turn-3-end"); expect(tap(MX, MY) == KW_FIELD_HERE + KW_FD_XIN, "TURN: end Ø here");
  xs(30.6, 24); s.passes = 6; toolAt(32, -3); s.spinWait = 1; say("Spindle off: press RESET", KW_P_WARN); shot("04-turn-ready-off");
  s.spinWait = 0; s.rpm = 820; say("Ready"); shot("04-turn-ready"); expect(tap(MX, MY) == 30, "START"); expect(tap(350, MY) == KW_FIELD_CLEAR, "CLEAR sizes");
  s.passes = 2; shot("04-turn-ready-deep"); expect(tap(MX, MY) == KW_DEEP_OK, "too deep: the big button sets the passes"); s.alu = true; shot("04-turn-ready-deep-alu"); s.alu = false;
  s.passes = 2; s.stillDu = 20000; say("Ready"); shot("04-turn-ready-still"); expect(tap(MX, MY) == 30, "only Ø 2 is still on: no depth question"); s.stillDu = 0;
  s.passes = 3; shot("04-turn-ready-deepish"); s.passes = 1; xs(60, 32.6); shot("04-turn-image-67"); xs(30.6, 24); s.passes = 6; s.measure = 1; shot("04-turn-ready-inch"); s.measure = 0;
  s.finishDu = 0; shot("04-turn-ready-nofinish"); s.finishDu = 1000;
  s.setupIndex = 3; say("To Ø30.60 Z-1.00", KW_P_ASK); shot("05-turn-approach"); expect(tap(350, MY) == 27, "CANCEL the approach"); s.setupIndex = 0;
  s.on = true; s.op = 0; toolAt(32, -2); say("Pass 1 of 6"); shot("06-turn-start");
  s.op = 3; toolAt(27.3, 19.58); say("Pass 3 of 6"); shot("06-turn-running"); expect(tap(MX, MY) == 27, "STOP CYCLE");
  inc("turn-z-0.02mm", [] { s.z.posDu += 200; }); inc("turn-z-5mm", [] { s.z.posDu += 50000; });
  inc("turn-next-pass", [] { s.op = 4; s.z.posDu = -10000; s.prompt = "Pass 4 of 6"; });
  s.op = 3; toolAt(27.3, 19.58); say("Paused", KW_P_ASK); s.hold = 2; shot("07-turn-paused");
  { KwTouch a = ui.touch(MX, MY, true); ui.touch(MX, MY, false); expect(a.code == 27, "PAUSED: STOP stays in the big place"); }
  s.hold = 0; ui.render(s); s.hold = 2; s.nowMs += 100; ui.render(s);
  ui.touch(280, MY, true); KwTouch b = ui.touch(280, MY, false); expect(b.code == 0, "START is deaf for 0.7 s after the layout changed");
  s.nowMs += 800; ui.render(s); ui.touch(280, MY, true); b = ui.touch(280, MY, false); expect(b.code == 30 && b.press, "START continues on release");
  ui.touch(280, MY, true); b = ui.touch(100, 200, false); expect(b.code == 0, "finger moved off START: nothing");
  s.spinWait = 1; s.rpm = 0; say("Spindle off: press RESET", KW_P_ASK); shot("07-turn-paused-off"); s.spinWait = 0; s.hold = 0; s.rpm = 820;
  s.on = false; s.done = 1; toolAt(30.6, -1); say("Done. Measure it"); shot("08-turn-done");
  expect(ui.field(s) + KW_FIELD_SET == KW_MEASURED, "# after a cycle = measured Ø"); expect(tap(100, 240) == KW_SPRING && tap(330, 240) == KW_NEWPART, "ONE MORE PASS, NEW PART");
  type("24.06"); shot("08-turn-done-typed"); expect(tap(MX, MY) == KW_MEASURED, "MEASURED Ø"); type(""); tap(MX, MY); shot("71-field-measured"); home();
  s.done = 2; s.takeDu = 600; s.passes = 1; xs(24.06, 24); say("One pass: 0.060 off the Ø"); shot("09-turn-one-left"); s.takeDu = 50000; shot("09-turn-one-deep"); expect(tap(MX, MY) == 0, "one pass too deep: no fix to tap"); s.takeDu = 0; shot("09-turn-one-more"); s.done = 0;
  xs(30.6, 24); s.passes = 6; say("Stopped. START begins again"); shot("09-turn-stopped"); s.spinManual = true; say("Ready"); shot("09-turn-manual"); s.spinManual = false;
  s.kbdToPi = true; say("Typing on the big screen", KW_P_PI); shot("09-turn-keypad-pi"); s.kbdToPi = false;
  xs(30.6, 30.1); zs(-1, 200); s.passes = 1; say("Ready"); shot("04-turn-long-thin"); xs(60, 10); zs(12, 20); s.passes = 14; shot("04-turn-middle");
  xs(30.6, 24); zs(-1, 48); s.passes = 6;
}

static void typing() {
  tap(600, 100); shot("70-field-size"); expect(ui.page() == KwUi::FIELD && tap(600, 230) == KW_FIELD_HERE + KW_FD_XOUT, "SET HERE");
  tap(600, 100); expect(tap(600, 430) == KW_FIELD_CLEAR + KW_FD_XOUT, "clear one size");
  tap(600, 100); type("23.98"); shot("70-field-size-typed"); expect(tap(700, 40) == KW_NUM_CANCEL && ui.page() == KwUi::MAIN, "BACK drops a half-typed number"); type(""); ui.render(s);
  tap(600, 180); type("23.98"); ui.render(s); type(""); ui.render(s); expect(ui.page() == KwUi::MAIN, "the size page closes after #");
  tap(600, 180); type("2"); ui.render(s); type(""); ui.render(s); expect(ui.page() == KwUi::FIELD, "deleting the last digit keeps the page"); home();
  tap(250, 240); shot("70-field-passes"); home();
  type("23.98"); shot("72-what-number"); expect(ui.page() == KwUi::NUM, "a number without a question"); type(""); ui.render(s);
}

static void boring() {
  reset(4); s.aux = false; toolAt(17.5, -2); shot("10-bore-1-corner"); xs(-1, 17.5); zs(-2, NO); toolAt(17.5, 30); shot("10-bore-2-end");
  zs(-2, 30); toolAt(20, 1); shot("10-bore-3-end"); expect(tap(MX, MY) == KW_FIELD_HERE + KW_FD_XOUT, "BORE: end Ø here");
  type("22"); shot("10-bore-3-typed"); type(""); xs(22, 17.5); s.passes = 4; s.rpm = 900; say("Ready"); shot("10-bore-ready");
  s.on = true; s.op = 2; toolAt(19.8, 14); say("Pass 2 of 4"); shot("10-bore-running"); s.on = false; s.done = 1; say("Done. Measure it"); shot("10-bore-done");
}

static void facing() {
  reset(5); toolAt(32, -1.2); shot("11-face-1-corner"); xs(32, -1); zs(-1.2, NO); toolAt(8, -1.2); shot("11-face-2-end"); type("0"); shot("11-face-2-typed"); type("");
  xs(32, 0); toolAt(32, 0); shot("11-face-3-z"); expect(tap(MX, MY) == KW_FIELD_HERE + KW_FD_ZL, "FACE: end Z here");
  zs(-1.2, 0.5); s.passes = 3; s.rpm = 820; say("Ready"); shot("11-face-ready"); s.setupIndex = 3; say("Way clear?", KW_P_ASK); shot("11-face-approach"); s.setupIndex = 0;
  zs(-2.5, 0.5); s.passes = 1; shot("11-face-deep"); zs(-1.2, 0.5); s.passes = 3;
  s.on = true; s.op = 2; toolAt(14, -0.3); say("Pass 2 of 3"); shot("11-face-running"); inc("face-x-2mm", [] { s.x.posDu += 20000; });
  s.on = false; s.done = 1; say("Done. Measure it"); shot("11-face-done");
}

static void grooving() {
  reset(6); shot("12-groove-1-start"); expect(tap(MX, MY) == KW_FIELD_HERE + KW_FD_XOUT, "GROOVE: start Ø here"); xs(31, -1); toolAt(24, -12.4); shot("12-groove-2-end");
  xs(31, 22); s.passes = 5; s.rpm = 400; say("Ready"); shot("12-groove-ready");
  s.on = true; s.op = 3; toolAt(26.8, -12.4); say("Pass 3 of 5"); shot("12-groove-running"); s.hold = 2; say("Paused", KW_P_ASK); shot("12-groove-paused");
  s.hold = 0; s.on = false; s.done = 1; say("Done. Measure it"); shot("12-groove-done");
  reset(6); s.duprDu = -400; xs(-1, 20); toolAt(20, -12.4); shot("12-groove-inside"); ui.render(s);
  KwTouch a = ui.touch(350, 240, true); expect(a.code == 82, "GROOVE: side");
  ui.touch(350, 330, false);
  xs(24, 20); s.rpm = 400; say("Ready"); shot("12-groove-inside-ready"); s.on = true; s.op = 3; toolAt(22, -12.4); say("Pass 3 of 5"); shot("12-groove-inside-running");
}

static void threading() {
  int n, of;
  reset(7); toolAt(11, -4); xs(30.6, 24); zs(-1, 48); say("Ready"); shot("13-thread-leftovers"); expect(kwNextStep(s, &n, &of) == KW_FD_THREAD, "THREAD is never ready without a thread");
  xs(-1, -1); zs(NO, NO); say(""); shot("13-thread-1"); tap(MX, MY); shot("61-pick-metric");
  expect(ui.page() == KwUi::PICK && tap(300, 230) == KW_PICK + 17, "M10"); tap(MX, MY); tap(200, 40); shot("61-pick-inch"); tap(330, 40);
  expect(tap(300, 230) == KW_PICK + 100 + 33, "left-hand thread"); tap(MX, MY); tap(330, 40); expect(tap(470, 40) == 84 && ui.page() == KwUi::PICK, "thread starts: stays in the picker"); s.starts = 2; shot("61-pick-two-starts"); s.starts = 1; home();
  s.pick = 17; s.duprDu = 15000; s.passes = kwThreadPasses(kwPicks[17]); xs(10, kwThreadRootDu(kwPicks[17], true) / 10000.0); toolAt(11, -4); s.maxRpm = 1333;
  shot("13-thread-2-start"); expect(tap(MX, MY) == KW_FIELD_HERE + KW_FD_ZR, "THREAD: start Z here");
  zs(-4, NO); shot("13-thread-3-end"); zs(-4, 19); s.rpm = 500; say("Ready"); shot("13-thread-ready"); expect(tap(350, 240) == KW_PREP, "bar first"); s.passes = 1; shot("13-thread-deep"); s.passes = kwThreadPasses(kwPicks[17]);
  zs(-1.5, 19); shot("13-thread-short-runin"); zs(-4, 19); s.rpm = 1450; shot("13-thread-too-fast"); s.rpm = 500;
  s.on = true; s.op = 4; s.sync = 1; toolAt(9.4, -4); say("Pass 4 of 12"); shot("13-thread-wait"); s.sync = 0; toolAt(9.4, 9); shot("13-thread-running");
  inc("thread-z-2mm", [] { s.z.posDu += 20000; });
  s.hold = 1; say("Pause after this pass", KW_P_ASK); shot("13-thread-pausing"); s.hold = 2; toolAt(11, -4); say("Paused", KW_P_ASK); shot("13-thread-paused");
  s.hold = 0; s.on = false; s.done = 1; say("Try it. Do not move the part"); shot("13-thread-done"); expect(tap(MX, MY) == KW_SPRING && tap(100, 240) == KW_DEEPER, "ONE MORE PASS, 0.05 DEEPER");
  s.done = 2; s.takeDu = 1000; s.passes = 1; say("Ready"); shot("13-thread-one-left"); s.done = 0;
  s.passes = 12; s.duprDu = -15000; s.pickLeft = true; zs(NO, 19); say(""); shot("13-thread-left"); s.duprDu = 15000; s.pickLeft = false;
  s.aux = false; xs(10.4, 8.376); zs(-4, 19); say("Ready"); shot("13-thread-nut"); s.on = true; s.op = 5; toolAt(9.2, 8); say("Pass 5 of 12"); shot("13-thread-nut-running"); s.on = false; s.aux = true;
  s.pick = -1; s.duprDu = 4500; xs(-1, -1); zs(NO, NO); say(""); shot("13-thread-typed-pitch"); xs(12, -1); type("11.4"); shot("13-thread-typed-root"); type("");
  reset(4); s.pick = 17; s.pickLeft = true; xs(12, 9.85); zs(NO, NO); s.rpm = 600; shot("14-turn-for-thread"); zs(-1, 20); say("Ready"); shot("14-turn-for-thread-ready");
  expect(tap(350, 240) == KW_PICK + 117, "then the left thread");
}

static void taps() {
  const int BX = 288;                    // BACK OUT
  reset(13); s.spinWait = 2; say("Which thread? Pick it"); shot("90-tap-1-thread"); expect(tap(MX, MY) == 0 && ui.page() == KwUi::PICK, "TAP: choose the thread"); tap(60, 40); shot("90-tap-pick"); expect(tap(100, 230) == KW_PICK + 16, "M8 for the tap");
  s.pick = 16; s.duprDu = 12500; say("Ready"); shot("90-tap-ready-nolen"); expect(tap(MX, MY) == 30 && tap(BX, MY) == KW_TAP_OUT && tap(330, 240) == KW_TAP_HAND, "TAP: START, BACK OUT, hand");
  tap(600, 330); shot("91-tap-length"); expect(ui.page() == KwUi::FIELD && ui.field(s) == KW_FD_TAPL, "thread length asks"); type("20"); shot("91-tap-length-typed"); expect(tap(600, 230) == KW_TAP_LEN, "TAP: typed length"); type("");
  s.tapLenDu = 200000; s.tapTurns = 1600; ui.render(s); home(); shot("90-tap-ready");
  tap(600, 100); shot("91-tap-forward"); home(); tap(600, 180); shot("91-tap-back"); home(); tap(600, 260); shot("91-tap-speed"); home();
  type("3"); shot("91-tap-what-number"); expect(ui.page() == KwUi::NUM && tap(500, 130) == KW_TAP_FWD, "TAP: a number, then what it is"); type(""); home();
  s.needReset = true; say("Machine is off: press RESET", KW_P_WARN); shot("90-tap-off"); s.needReset = false; s.spinManual = true; say("Set SPINDLE to ELS", KW_P_WARN); shot("90-tap-manual"); s.spinManual = false;
  s.note = true; say("Stop the spindle first", KW_P_WARN); shot("90-tap-refused"); s.note = false;
  s.setupIndex = 1; say("The chuck will turn 2 forward, 0.5 back at 60. Tailstock free?", KW_P_ASK); shot("92-tap-ask"); expect(tap(MX, MY) == 30 && tap(350, MY) == 27, "TAP: START or NO");
  s.setupIndex = 0; s.on = true; s.rpm = 60; s.override = 100; s.tapPhase = 1; s.tapAt = 125; say("Forward: follow with the tailstock"); shot("93-tap-forward"); expect(tap(MX, MY) == 27 && tap(BX, MY) == KW_TAP_OUT, "TAP: STOP CYCLE and BACK OUT");
  inc("tap-turns", [] { s.tapAt = 135; }); inc("tap-phase", [] { s.tapPhase = 2; s.tapAt = 200; s.prompt = "Back: breaking the chip"; });
  s.tapPhase = 2; s.tapAt = 1225; say("Back: breaking the chip"); shot("93-tap-back"); s.tapPhase = 3; s.tapAt = 1580; say("Full depth. Backing out"); shot("93-tap-full"); s.tapAt = -120; say("Backing out"); shot("93-tap-out"); expect(tap(BX, MY) == 0, "already backing out");
  s.tapPhase = 1; s.tapAt = 460; s.hold = 2; s.tapHold = true; s.rpm = 0; say("Paused", KW_P_ASK); shot("94-tap-paused"); expect(tap(100, MY) == 30 && tap(BX, MY) == KW_TAP_OUT && tap(MX, MY) == 27, "PAUSED: START, BACK OUT, STOP");
  s.needReset = true; say("Machine is off: press RESET", KW_P_ASK); shot("94-tap-paused-off"); s.needReset = false; say("The spindle does not turn: is the tap stuck?", KW_P_WARN); shot("94-tap-stuck"); say("F/0/R was moved. START continues", KW_P_ASK); shot("94-tap-moved");
  s.on = s.tapHold = false; s.hold = s.tapPhase = 0; s.override = 0; s.end = 2; say("Stopped. BACK OUT takes the tool out"); shot("95-tap-stopped"); expect(tap(MX, MY) == KW_TAP_OUT, "TAP stopped: BACK OUT is the main button"); s.note = true; say("The tool is still in: BACK OUT first", KW_P_WARN); shot("95-tap-still-in"); s.note = false; s.setupIndex = 1; s.tapAsk = true; say("The chuck will turn BACKWARDS to take the tool out. START?", KW_P_ASK); shot("95-tap-out-ask");
  s.setupIndex = 0; s.tapAsk = false; s.end = 1; s.tapAt = -200; say("Done. The tool is out"); shot("95-tap-done");
  s.pick = 118 - 100; s.duprDu = -17500; s.tapLeft = true; s.tapLenDu = -1; s.tapTurns = 0; s.tapRpm = 40; s.tapBack = 0; s.tapFwd = 125; s.tapAt = 0; say("Ready"); shot("96-tap-left"); s.on = true; s.tapPhase = 1; s.tapAt = 1234; s.rpm = 40; shot("96-tap-left-running"); s.on = false; s.tapPhase = 0; s.tapAt = 0;
  s.pick = -1; s.duprDu = 9000; s.measure = 1; shot("96-tap-typed-pitch-inch"); s.measure = 0; ui.setLight(true); s.pick = 16; s.duprDu = 12500; shot("96-tap-light"); ui.setLight(false);
  tap(90, 40); shot("52-modes-tap"); expect(tap(100, 330) == KW_TAP && ui.page() == KwUi::MAIN, "TAP / DIE in the list");
}

static void tapers() {
  reset(3); shot("15-taper-1-which"); tap(MX, MY); shot("62-taper-page"); expect(ui.page() == KwUi::TAPER && tap(620, 230) == KW_TAPER + 2, "MT3"); ui.render(s);
  type("8.5"); shot("62-taper-typed"); expect(ui.page() == KwUi::TAPER && ui.field(s) + KW_FIELD_SET == KW_TAPER_HALF, "# = half angle"); type(""); ui.render(s); home();
  s.ratioSet = true; toolAt(30, 0); shot("15-taper-2-corner"); xs(30, -1); zs(0, NO); shot("15-taper-3-small"); type("20"); shot("15-taper-3-typed"); type("");
  xs(30, 20); shot("15-taper-4-big"); expect(tap(MX, MY) == KW_FIELD_HERE + KW_FD_THICK, "TAPER: up to the bar"); type("25"); shot("15-taper-4-typed"); expect(ui.field(s) == KW_FD_THICK, "# = big end"); type("");
  tap(700, 220); shot("70-field-big-end"); home();
  zs(0, 100); s.coneEndDu = 300000; s.passes = 5; s.rpm = 820; say("Ready"); shot("15-taper-ready"); s.coneEndDu = -1; zs(0, 130); shot("15-taper-reaches-bar"); zs(0, 100);
  s.on = true; s.op = 3; toolAt(26, 40); say("Pass 3 of 5"); shot("15-taper-running"); inc("taper-z-5mm", [] { s.z.posDu += 50000; }); s.on = false; s.done = 1; say("Done. Measure it"); shot("15-taper-done"); s.done = 0;
  xs(30, 0); zs(0, 60); s.coneE5 = 50000; s.passes = 14; say("Ready"); shot("15-taper-point");
  reset(3); s.aux = false; s.ratioSet = true; s.coneE5 = 4995; toolAt(14, 0); xs(20, 14); zs(0, 60); s.rpm = 600; s.passes = 5; say("Ready"); shot("15-taper-inside");
  s.on = true; s.op = 3; toolAt(16, 24); say("Pass 3 of 5"); shot("15-taper-inside-running"); s.on = false;
  reset(3); s.ratioSet = s.taperSteps = true; xs(30, 20); zs(0, 100); s.coneEndDu = 300000; s.passes = 6; s.rpm = 820; toolAt(30, 0); say("Ready"); shot("15-taper-steps-ready"); s.on = true; s.op = 3; toolAt(26, 30); say("Pass 3 of 6"); shot("15-taper-steps-running"); s.op = 5; toolAt(26, 50); say("Pass 5 of 6"); shot("15-taper-steps-semi"); s.on = false; s.aux = false; xs(20, 14); s.coneE5 = 4995; s.coneEndDu = -1; zs(0, 60); toolAt(14, 0); say("Ready"); shot("15-taper-steps-inside"); s.on = true; s.op = 2; toolAt(17, 20); say("Pass 2 of 6"); shot("15-taper-steps-inside-running"); s.on = false; s.aux = true; xs(30, 20); zs(0, 100); s.coneE5 = 10000; say("Ready");
  tap(260, 240); shot("70-field-passes-taper"); expect(tap(500, 330) == KW_TAPER_STEPS, "from a bar / already roughed"); s.taperSteps = false; shot("70-field-passes-taper-along"); home();
  reset(3); s.coneE5 = 200000; shot("16-chamfer-0-which"); expect(tap(MX, MY) == KW_TAPER + 11, "45 degrees in one tap");
  s.ratioSet = true; toolAt(30, 0); shot("16-chamfer-1-corner"); xs(30, -1); zs(0, NO); shot("16-chamfer-2-small"); xs(30, 26); shot("16-chamfer-3-big");
  zs(0, 2); s.coneEndDu = 300000; s.passes = 2; s.rpm = 600; say("Ready"); shot("16-chamfer-ready");
}

static void cutoff() {
  reset(6); s.cutoff = true; s.bladeDu = s.partLenDu = -1; s.passes = 1; toolAt(32, -5); shot("17-cutoff-1-bar"); type("30"); shot("17-cutoff-1-typed"); expect(tap(MX, MY) == KW_FIELD_SET + KW_FD_XOUT, "CUTOFF: bar Ø"); type("");
  xs(30, -1); shot("17-cutoff-2-blade"); expect(tap(MX, MY) == 0 && ui.page() == KwUi::FIELD, "CUTOFF: type the blade"); shot("70-field-blade"); type("2"); ui.render(s); expect(tap(600, 230) == KW_BLADE, "blade set"); type(""); ui.render(s); home();
  s.bladeDu = 20000; toolAt(32, 48); shot("17-cutoff-3-length"); expect(tap(MX, MY) == KW_FIELD_HERE + KW_FD_ZL, "CUTOFF: cut here"); type("46"); shot("17-cutoff-3-typed"); expect(tap(MX, MY) == KW_PARTLEN && ui.field(s) + KW_FIELD_SET == KW_PARTLEN, "CUTOFF: part length"); type("");
  tap(600, 260); shot("70-field-part-length"); home(); s.partLenDu = 460000;
  shot("17-cutoff-4-end"); type("0"); shot("17-cutoff-4-typed"); type(""); xs(30, 0); s.rpm = 400; say("Ready"); shot("17-cutoff-ready");
  tap(160, 240); shot("70-field-peck"); home(); expect(tap(300, 240) == KW_EDGE, "which edge touched"); s.peckDu = 20000; s.edgeTail = true; xs(30, 12); shot("17-cutoff-ready-tube"); s.peckDu = 50000; shot("17-cutoff-deep"); expect(tap(MX, MY) == KW_DEEP_OK, "cutoff: one tap sets the peck"); s.peckDu = 20000; xs(30, 0);
  s.on = true; s.op = 1; toolAt(14, 48); say("Pass 1 of 1"); shot("17-cutoff-running"); s.hold = 2; say("Paused", KW_P_ASK); shot("17-cutoff-paused"); s.spinWait = 1; s.rpm = 0; say("Blade in the cut. RESET, then START", KW_P_ASK); shot("17-cutoff-paused-off"); s.spinWait = 0; s.hold = 0; s.on = false; s.done = 1; say("Done. Measure it"); shot("17-cutoff-done");
  type("7"); s.done = 0; ui.render(s); shot("72-what-number-cutoff"); type(""); ui.render(s);
}

static void man(char sel);
static void limits() {
  // CHOOSE: a tap always selects, in any order; exactly one row is chosen; TYPE / CLEAR / SET HERE stay in the same place
  reset(4); s.zeroXOk = s.zeroZOk = false; tap(90, 40); tap(500, 40); shot("80-limits-1-nothing-set"); expect(ui.page() == KwUi::LIMITS && ui.mem().lim == 0, "ZEROS & LIMITS from the mode list, the bar is chosen");
  tap(150, 380); expect(ui.mem().lim == 4, "a tap on X limit selects it before the zeros"); shot("80-limits-2-x-chosen"); tap(150, 313); expect(ui.mem().lim == 3, "and the next one too"); shot("80-limits-2-tail-chosen");
  tap(150, 118); expect(ui.mem().lim == 0, "back to the bar");
  expect(tap(350, MY) == 0 && ui.page() == KwUi::FIELD && ui.field(s) + KW_FIELD_SET == KW_MEASURED, "bar Ø: TYPE opens measured Ø"); type("30.02"); ui.render(s); shot("80-limits-3-bar-typed"); expect(tap(600, 230) == KW_MEASURED && ui.page() == KwUi::LIMITS, "back to the page"); type(""); ui.render(s);
  // DRIVE, SET HERE on the bar remembers X; then MEASURED Ø
  toolAt(31.4, -1); expect(tap(MX, MY) == KW_BAR_HERE, "bar: SET HERE remembers X"); s.latch = true; s.latchDu = -157000; shot("80-limits-4-bar-remembered");
  expect(tap(MX, MY) == 0 && ui.page() == KwUi::FIELD && ui.field(s) + KW_FIELD_SET == KW_MEASURED, "MEASURED Ø after backing off"); type("30.6"); ui.render(s); expect(tap(600, 230) == KW_MEASURED && ui.page() == KwUi::LIMITS, "measured Ø: back to the page"); type(""); s.latch = false; s.zeroXOk = true; ui.render(s);
  expect(ui.mem().lim == 1, "the bar is set: the face is next"); shot("80-limits-5-face");
  s.latch = true; ui.render(s); ui.render(s); s.latch = false; ui.render(s);
  expect(tap(MX, MY) == 90, "face: SET HERE");
  tap(350, MY); type("1.5"); ui.render(s); expect(ui.field(s) + KW_FIELD_SET == KW_ZIS && tap(600, 230) == KW_ZIS && ui.page() == KwUi::LIMITS, "face: TYPE and back to the page"); type(""); ui.render(s);
  s.zeroZOk = true; toolAt(36, 52.4); shot("80-limits-6-ready"); expect(ui.mem().lim == 1, "no push into the limits");
  // limits, optional
  tap(150, 248); shot("80-limits-7-chuck"); expect(tap(MX, MY) == KW_LIM_CHUCK, "chuck limit: SET HERE");
  expect(tap(350, MY) == 0 && ui.page() == KwUi::FIELD && ui.field(s) + KW_FIELD_SET == KW_LIM_TYPE, "chuck limit: TYPE"); type("52.4"); ui.render(s); shot("80-limits-7-chuck-typed"); expect(tap(600, 230) == KW_LIM_TYPE && ui.page() == KwUi::LIMITS, "chuck limit: typed and back"); type(""); ui.render(s);
  s.hasLim[0] = true; s.limDu[0] = 524000; s.limitsOk = true; shot("80-limits-7-chuck-set"); expect(tap(444, MY) == KW_LIM_CLEAR, "clear the chuck limit");
  tap(150, 313); shot("80-limits-8-tail"); expect(tap(MX, MY) == KW_LIM_TAIL, "tailstock limit: SET HERE"); expect(tap(350, MY) == 0 && ui.field(s) + KW_FIELD_SET == KW_LIM_TYPE + 1, "tailstock: TYPE"); type("30"); ui.render(s); expect(tap(600, 230) == KW_LIM_TYPE + 1, "tailstock typed"); type(""); ui.render(s);
  tap(150, 378); shot("80-limits-9-x"); expect(tap(MX, MY) == KW_LIM_XOUT, "X limit: SET HERE"); expect(tap(350, MY) == 0 && ui.field(s) + KW_FIELD_SET == KW_LIM_TYPE + 2, "X limit: TYPE"); type("80"); ui.render(s); expect(tap(600, 230) == KW_LIM_TYPE + 2, "X limit typed"); type(""); ui.render(s);
  s.hasLim[1] = s.hasLim[2] = true; s.limDu[1] = -300000; s.limDu[2] = -400000; shot("80-limits-9-all-set");
  tap(150, 443); toolAt(90, -30); shot("80-limits-10-park"); expect(tap(MX, MY) == KW_PARK, "tool away: SET HERE");
  expect(tap(350, MY) == 0 && ui.page() == KwUi::FIELD && ui.field(s) + KW_FIELD_SET == KW_PARK_TYPE, "tool away: TYPE, first the Ø"); type("90"); ui.render(s); shot("80-limits-10-park-typed-x");
  expect(tap(600, 230) == KW_PARK_TYPE && ui.page() == KwUi::LIMITS, "tool away: the Ø is taken"); type(""); s.parkStage = 1; ui.render(s);
  expect(ui.page() == KwUi::FIELD && ui.mem().field == KW_FD_PARKZ, "then the distance in front of the face"); shot("80-limits-10-park-z"); type("30"); ui.render(s); expect(tap(600, 230) == KW_PARK_TYPE && ui.page() == KwUi::LIMITS, "tool away: the distance is taken"); type(""); s.parkStage = 0; ui.render(s);
  s.parkOwn = true; s.parkXDu = 900000; s.parkZDu = -300000; shot("80-limits-10-park-set"); expect(tap(444, MY) == KW_PARK_CLEAR, "the usual park place again"); s.parkOwn = false;
  s.note = true; say("X is not zeroed yet: touch the bar first", KW_P_WARN); shot("80-limits-11-refused"); s.note = false; say(""); home();
  // power on: "still right?" only for the limits that are set, rows amber, SET HERE and STILL RIGHT
  s.limitsOk = false; tap(750, 40); shot("50-menu-limits"); tap(600, 360); tap(150, 248); expect(ui.mem().lim == 2, "the chuck limit row is chosen"); shot("81-limits-ask-chuck"); expect(tap(500, 330) == KW_LIM_OK, "STILL RIGHT"); expect(tap(MX, MY) == KW_LIM_CHUCK, "SET HERE in the ask state");
  tap(150, 118); shot("81-limits-ask-bar"); tap(150, 378); shot("81-limits-ask-x"); home();
  xs(30.6, 24); zs(-1, 48); s.passes = 6; s.rpm = 820; say("Ready"); shot("82-limits-ask-before-start"); expect(tap(MX, MY) == KW_LIM_OK, "START waits for the answer"); s.limitsOk = true; shot("82-limits-ready");
  s.hasLim[1] = s.hasLim[2] = true; s.limDu[1] = -300000; s.limDu[2] = -800000; zs(-1, 55.6); s.note = true; say("end Z is 3.2 mm behind the chuck limit", KW_P_WARN); shot("82-limits-refused"); s.note = false;
  zs(-1, 48); s.on = true; s.op = 4; toolAt(26, 40); say("Pass 4 of 6"); shot("82-limits-running"); s.on = false;
  reset(4); xs(30.6, 24); zs(-1, 48); s.passes = 6; s.rpm = 820; say("Ready"); s.zeroZOk = false; ui.render(s); shot("85-start-without-face");
  expect(tap(MX, MY) == 0 && ui.page() == KwUi::LIMITS && ui.mem().lim == 1, "START without Z = 0 leads to the page with the face chosen"); shot("85-start-without-face-page"); s.zeroZOk = true; home();
  s.limitsOk = false; s.hasLim[0] = true; man('z'); shot("82-limits-manual-silent"); s.limitsOk = true; home();
}

// zera najpierw, wielokrotny gwint, wymiar za granica maszyny
static void corrections() {
  reset(4); s.zeroXOk = s.zeroZOk = false; toolAt(30.6, -1); shot("83-zero-first"); expect(tap(MX, MY) == 0 && ui.page() == KwUi::FIELD, "touch the bar: MEASURED Ø"); home();
  type("30.6"); shot("83-zero-first-typed"); expect(ui.field(s) + KW_FIELD_SET == KW_MEASURED && tap(MX, MY) == KW_MEASURED && tap(350, MY) == 28, "typed: measured Ø, DEL"); type(""); s.zeroXOk = true; ui.render(s);
  shot("83-z-not-set"); tap(300, 40); expect(ui.page() == KwUi::LIMITS && ui.mem().lim == 1, "Z = 0 NOT SET opens the face step"); home(); s.zeroZOk = true; shot("83-both-set"); tap(300, 40); expect(ui.page() == KwUi::MAIN, "SET UP is not a button");
  s.zeroXOk = false; ui.render(s); s.nowMs += 1000; expect(tap(350, MY) == KW_ZERO_SKIP, "SKIP tells the firmware"); shot("83-zero-skipped"); expect(ui.mem().skip && tap(MX, MY) == KW_FIELD_HERE + KW_FD_START, "SKIP: SET HERE works without zeros"); s.zeroXOk = true; ui.render(s); s.zeroXOk = false; ui.render(s); expect(!ui.mem().skip, "a new zero asks again next time"); s.zeroXOk = true;
  reset(3); s.zeroXOk = false; s.ratioSet = true; shot("83-zero-first-taper"); reset(4); s.aux = false; s.zeroXOk = false; toolAt(17.5, -2); shot("83-zero-first-bore"); reset(6); s.cutoff = true; s.bladeDu = 20000; s.partLenDu = -1; s.zeroXOk = s.zeroZOk = false; shot("83-zero-first-cutoff"); s.zeroXOk = true; ui.render(s);
  // granice: 1 szczeki, 2 konik, 3 X
  auto lims = [](double c, double t, double x) { s.hasLim[0] = c != NO; s.limDu[0] = c == NO ? 0 : lround(c * 10000); s.hasLim[1] = t != NO; s.limDu[1] = t == NO ? 0 : lround(t * 10000); s.hasLim[2] = x != NO; s.limDu[2] = x == NO ? 0 : -lround(x * 5000); };
  auto change = [](int f, const char* what) { ui.render(s); s.nowMs += 1000; tap(MX, MY); expect(ui.page() == KwUi::FIELD && ui.mem().field == f, what); home(); };
  reset(4); s.rpm = 820; s.passes = 6; say("Ready"); xs(30.6, 24); zs(-1, 55.6); lims(52.4, NO, NO); shot("84-limit-end-z"); change(KW_FD_ZL, "CHANGE END Z"); tap(350, MY); expect(ui.page() == KwUi::LIMITS && ui.mem().lim == 2, "LIMIT: change the chuck limit"); home();
  s.note = true; say("end Z is 3.2 mm behind the chuck limit", KW_P_WARN); shot("84-limit-end-z-note"); s.note = false; say("Ready"); zs(-1, 52.4); shot("84-limit-just-fits"); expect(tap(MX, MY) == 30, "on the limit is allowed");
  zs(-12, 48); lims(52.4, -10, NO); shot("84-limit-tail"); change(KW_FD_ZR, "CHANGE START Z"); tap(350, MY); expect(ui.mem().lim == 3, "LIMIT: change the tailstock limit"); home();
  zs(-1, 48); xs(80, 60); lims(52.4, NO, 80.6); shot("84-limit-x-out"); change(KW_FD_XOUT, "CHANGE START Ø: 0.5 mm of clearance counts"); lims(52.4, NO, 81.2); ui.render(s); s.nowMs += 1000; expect(tap(MX, MY) == 30, "X with clearance fits");
  s.limitsOk = false; zs(-1, 55.6); shot("84-limit-not-confirmed"); s.limitsOk = true; zs(-1, 55.6); xs(30.6, -1); lims(52.4, NO, NO); shot("84-limit-in-setup"); change(KW_FD_ZL, "past the limit already in the set up");
  reset(4); s.aux = false; s.rpm = 900; xs(22, 17.5); zs(-2, 56); lims(52.4, NO, NO); say("Ready"); shot("84-limit-bore"); change(KW_FD_ZL, "BORE: CHANGE END Z");
  reset(6); s.cutoff = true; s.passes = 1; s.bladeDu = 20000; s.partLenDu = 510000; xs(30, 0); s.rpm = 400; lims(52.4, NO, NO); say("Ready"); shot("84-limit-cutoff"); change(KW_FD_PARTLEN, "CUTOFF: part and blade"); s.partLenDu = 500000; ui.render(s); s.nowMs += 1000; expect(tap(MX, MY) == 30, "CUTOFF: 50 + 2 fits 52.4");
  reset(3); s.ratioSet = true; xs(30, 20); zs(0, 100); s.coneEndDu = 300000; s.passes = 5; s.rpm = 820; lims(90, NO, NO); say("Ready"); shot("84-limit-taper"); change(KW_FD_ZL, "TAPER: CHANGE END Z");
  reset(7); s.pick = 17; s.duprDu = 15000; s.passes = 12; xs(10, 7.827); zs(-4, 19); s.rpm = 500; lims(18, NO, NO); say("Ready"); shot("84-limit-thread"); change(KW_FD_ZL, "THREAD: CHANGE END Z");
  // gwint dwukrotny
  lims(NO, NO, NO); s.starts = 2; zs(-6, 19); shot("85-thread-two-starts"); s.pick = 24; s.duprDu = 12500; s.starts = 3; zs(-8, 19); shot("85-thread-three-starts-long"); s.pick = 17; s.duprDu = 15000; s.starts = 2; zs(-6, 19); s.on = true; s.op = 9; toolAt(9.2, 5); say("Pass 9 of 24"); shot("85-thread-two-starts-running");
  reset(0); s.on = true; s.hold = 0; s.rpm = 0; shot("85-feed-spindle-stands");
}

static void programs() {
  reset(9); s.progIndex = -1; shot("20-program-none"); s.progCount = 11; say("Choose a program"); shot("20-program-choose"); tap(MX, MY);
  s.limitsOk = true;
  static const char* names[8] = {"bolt-m8", "bushing-d24", "shaft-thread", "handle-long-with-a-really-long-name-40c", "mt2-sleeve", "spacer-10", "knob", "live-centre-holder"};
  s.progPage = 0; for (int i = 0; i < 8; i++) s.progs[i] = names[i];
  shot("63-programs"); expect(ui.page() == KwUi::PROGS && tap(200, 330) == KW_PROG + 4, "choose a program");
  s.gcodeName = "bushing-d24"; s.progIndex = 1; s.gcodeCmd = ""; s.rpm = 900; say("Ready"); shot("21-program-ready");
  s.progId = ""; s.setupIndex = 2; s.progNeedsSpindle = true; s.progRpm = 1500; say("Run bushing-d24?", KW_P_ASK); shot("21-program-confirm"); s.progRpm = 0; shot("21-program-confirm-no-speed"); s.progNeedsSpindle = false; shot("21-program-confirm-no-spindle"); s.progNeedsSpindle = true; s.progRpm = 1500;
  s.setupIndex = 0; s.needReset = true; say("Machine is off: press RESET", KW_P_WARN); shot("21-program-machine-off"); s.needReset = false; s.spinManual = true; say("Set SPINDLE to ELS", KW_P_WARN); shot("21-program-manual"); s.spinManual = false; s.setupIndex = 2;
  s.gcodeName = names[3]; say("Run handle-long-with-a-really-long-name-40c?", KW_P_ASK); shot("21-program-confirm-long"); s.gcodeName = "bushing-d24"; s.setupIndex = 0;
  // the first pause: what the nearest START does (prg.pause / toolIn / chuck of the status, the sentence is the ELS's own)
  s.progNeedsSpindle = true; s.progRpm = 600; s.progId = "T1";
  s.progPause = true; say("START asks for T1, the chuck stays off"); shot("21-program-pause-first");
  s.progToolIn = true; say("T1 is in: START cuts now. The chuck will turn at 600"); shot("21-program-tool-in");
  s.progToolIn = false; s.progChuck = true; say("START says the chuck limit is not set, the next START asks for T1, the chuck stays off"); shot("21-program-pause-first-chuck");
  s.progChuck = false; s.setupIndex = 2; say("Run bushing-d24? START asks for T1, the chuck stays off", KW_P_ASK); shot("21-program-pause-first-asked");
  s.progToolIn = true; say("Run bushing-d24? T1 is in: START cuts now. The chuck will turn at 600", KW_P_ASK); shot("21-program-tool-in-asked");
  s.progToolIn = s.progPause = false; s.progId = ""; s.setupIndex = 0; say("Ready");
  s.on = true; s.override = 115; s.progPm = 0; s.gcodeCmd = "G0 X26 Z2"; say(s.gcodeCmd); ui.render(s); s.nowMs += 192000; s.progPm = 423; s.gcodeCmd = "G1 X24.000 Z-18.500 F0.1"; say(s.gcodeCmd); toolAt(24, 11.3); shot("22-program-running");
  inc("program-line", [] { s.gcodeCmd = "G1 X25.200 Z-18.500"; s.prompt = s.gcodeCmd; s.x.posDu = -126000; });
  s.hold = 2; say("Paused", KW_P_ASK); shot("22-program-paused"); s.needReset = true; s.rpm = 0; say("Spindle off: press RESET", KW_P_ASK); shot("22-program-paused-off"); s.needReset = false; say("F/0/R was moved. START continues", KW_P_ASK); shot("22-program-paused-moved"); s.rpm = 900; s.hold = 0;
  // pauza M0: zmiana narzedzia bez duzego ekranu
  const char* m62 = "Mount T3: grooving 2 mm. Touch the Ø and the face, then START";
  const char* m127 = "Mount T4: threading 60 degrees, sharp tip. Touch the Ø and the face, move the tailstock WELL OUT OF THE WAY, then press START.";
  const char* m110 = "Mount T4: threading 60 degrees, sharp tip. Touch the Ø and the face, check the tailstock is out, then press START";
  s.hold = 2; toolAt(60, -40); say(m62, KW_P_ASK); shot("23-m0-two-lines"); s.rpm = 0; shot("23-m0-spindle-off"); expect(tap(100, 330) == 90, "M0: Z = 0 at the face"); shot("23-m0-z-done");
  tap(100, 260); shot("23-m0-measured"); expect(ui.page() == KwUi::FIELD, "M0: MEASURED Ø page"); type("24.05"); shot("23-m0-measured-typed");
  s.x.posDu = -120250; type(""); shot("23-m0-both-done"); expect(ui.page() == KwUi::MAIN && ui.mem().m0 == 7, "M0: both ticked after #");
  type("12"); shot("23-m0-what-number"); type(""); ui.render(s);
  { s.nowMs += 1000; ui.render(s); KwTouch a = ui.touch(MX, MY, true); ui.touch(MX, MY, false); expect(a.code == 27, "M0: STOP CYCLE in its big place"); ui.touch(280, MY, true); KwTouch b = ui.touch(280, MY, false); expect(b.code == 30, "M0: START continues"); }
  say(m110, KW_P_ASK); shot("24-m0-110-characters");
  say(m127, KW_P_ASK); s.nowMs += 10; shot("24-m0-long-page-1"); inc("m0-next-page", [] { s.nowMs += 3000; }); shot("24-m0-long-page-2");
  s.nowMs += 3000; s.note = true; say("That Ø is not possible", KW_P_WARN); shot("24-m0-refused"); s.note = false; expect(ui.mem().m0 & 4, "a refusal does not leave the tool change");
  s.hold = 0; s.on = false; s.end = 1; s.override = 0; s.gcodeCmd = ""; say("Finished"); shot("25-program-finished"); s.end = 4; say("Stopped: G71 is not supported", KW_P_WARN); shot("25-program-error");
  s.end = 3; say("Ended by E-STOP: touch off again", KW_P_WARN); shot("25-program-estop"); s.end = 2; say("Stopped before the end"); shot("25-program-stopped");
}

static void alarms() {
  reset(4); xs(30.6, 24); zs(-1, 48); s.passes = 6; s.alarm = "E-STOP: release it, then press RESET"; say("Ready", KW_P_ALARM); shot("30-alarm-estop"); expect(tap(MX, MY) != 30, "alarm: no START");
  s.alarm = "ELS stopped. Switch it off and on"; shot("30-alarm-els");
  reset(9); s.alarm = "Servo alarm: press RESET to clear it"; s.gcodeName = "bushing-d24"; s.progCount = 3; say("", KW_P_ALARM); shot("30-alarm-program");
}

static void rest() {
  int n, of;
  reset(4); toolAt(123.456, -123.456); tap(650, 40); shot("40-dro"); s.x.enabled = false; shot("40-dro-motor-off"); s.x.enabled = true;
  tap(200, 120); shot("41-axis-x"); expect(ui.page() == KwUi::AXIS_X, "axis page"); tap(200, 230); expect(ui.page() == KwUi::FIELD && ui.field(s) + KW_FIELD_SET == KW_MEASURED, "MEASURED Ø asks only that"); home();
  tap(200, 230); shot("41-axis-z"); tap(600, 230); type("12.5"); shot("41-z-is"); expect(tap(600, 230) == KW_ZIS, "Z IS"); type(""); home(); tap(650, 40);
  s.x.hasGuide = true; s.x.guideDu = -120000; toolAt(26.4, -2); say("Drive to the target", KW_P_PI); shot("42-guide"); expect(kwNextStep(s, &n, &of) == 0, "guided from the Pi: no setup steps");
  reset(4); tap(750, 40); shot("50-menu"); expect(tap(200, 130) == 77 && tap(200, 230) == KW_INSERT && tap(600, 230) == KW_FINISH, "menu: units, insert, last pass");
  expect(tap(200, 440) == 0 && ui.page() == KwUi::FIELD, "menu: pass limit, steel"); shot("70-field-limit"); type("5"); shot("70-field-limit-typed"); expect(tap(600, 230) == KW_PLIM && ui.page() == KwUi::SETTINGS, "pass limit set, back in the menu"); type(""); s.passLimDu[0] = 50000; shot("50-menu-limit-5"); s.passLimDu[0] = 40000;
  expect(tap(600, 440) == 0 && ui.page() == KwUi::FIELD && ui.field(s) + KW_FIELD_SET == KW_PLIM + 1, "menu: pass limit, aluminium"); shot("70-field-limit-alu"); expect(tap(700, 40) == 0 && ui.page() == KwUi::SETTINGS, "BACK to the menu");
  expect(tap(200, 350) == 0 && ui.page() == KwUi::SCALES, "menu: scales"); toolAt(40, 12.34); shot("54-scales-none");
  expect(tap(100, 130) == KW_SC_ON && tap(100, 230) == KW_SC_ON + 1 && tap(650, 130) == KW_SC_REV && tap(650, 230) == KW_SC_REV + 1 && tap(100, 330) == KW_SC_SEP && tap(650, 430) == KW_SC_NUT, "scales: yes / no, direction, servo off");
  s.x.scale = s.z.scale = true; s.x.scaleDu = -199950; s.z.scaleDu = 123400; s.scMm[1] = 100000; s.scRev[1] = s.scSep = true; shot("54-scales");
  for (int i = 0; i < 4; i++) {
    static const int at[4][2] = {{400, 130}, {400, 230}, {400, 330}, {650, 330}};
    expect(tap(at[i][0], at[i][1]) == 0 && ui.page() == KwUi::FIELD && ui.field(s) + KW_FIELD_SET == KW_SC + i, "scales: a number"); shot(i == 0 ? "54-scales-x" : i == 1 ? "54-scales-z" : i == 2 ? "54-scales-limit" : "54-scales-wait");
    type("200"); if (!i) shot("54-scales-typed"); else ui.render(s); expect(tap(600, 230) == KW_SC + i && ui.page() == KwUi::SCALES, "scales: set, back to the scales"); type("");
  }
  expect(tap(400, 130) == 0 && tap(700, 40) == 0 && ui.page() == KwUi::SCALES && tap(700, 40) == 0 && ui.page() == KwUi::SETTINGS, "scales: BACK, BACK"); shot("50-menu-scales"); s.x.scale = s.z.scale = false;
  s.finishDu = 0; s.sharp = false; s.measure = 1; s.ip = ""; s.piConnected = false; shot("50-menu-other"); s.measure = 0; expect(tap(600, 130) == KW_THEME && ui.light(), "light screen"); home();
  s.finishDu = 1000; xs(30.6, 24); zs(-1, 48); s.passes = 6; s.rpm = 820; say("Ready"); shot("51-light-ready"); s.on = true; s.op = 3; toolAt(27.3, 19.58); say("Pass 3 of 6"); shot("51-light-running"); s.on = false; ui.setLight(false);
  tap(90, 40); shot("52-modes"); tap(650, 420); shot("52-modes-more"); tap(700, 40); home(); s.mode = 2; tap(90, 40); tap(650, 420); shot("52-modes-more-async"); home(); shot("53-async");
  s.mode = 12; s.passes = 5; shot("53-slot"); reset(8); shot("53-ellipse");
}

// BORE i CHAMFER z listy: tryb, strona i czyste wymiary z jednego dotkniecia
static void chains() {
  reset(4); xs(30.6, 24); zs(-1, 48); say(""); tap(90, 40); ui.render(s);
  KwTouch a = ui.touch(400, 130, true); expect(a.code == KW_SIDE, "TURN > BORE: side"); s.aux = false; ui.touch(400, 130, false);
  ui.render(s); tap(90, 40); expect(tap(100, 130) == 98, "BORE > TURN: the mode key means outside");
  reset(5); ui.render(s); tap(90, 40); ui.render(s); a = ui.touch(400, 130, true); ui.touch(400, 130, false); expect(a.code == 98, "FACE > BORE: mode first");
  s.mode = 4; ui.render(s); expect(ui.takeAction() == 0, "wait until the mode is stable"); ui.render(s); expect(ui.takeAction() == KW_SIDE && ui.takeAction() == 0, "then the side, once");
  reset(4); ui.render(s); tap(90, 40); ui.render(s); a = ui.touch(660, 330, true); ui.touch(660, 330, false); expect(a.code == 100, "CHAMFER: mode TAPER");
  s.mode = 3; ui.render(s); ui.render(s); expect(ui.takeAction() == KW_TAPER + 11, "CHAMFER: 45 degrees");
}


// MANUAL: dzwignia MODE na MANUAL, ekran z jednym STOP, suwakiem i lista gwintow
static void man(char sel) {
  reset(sel == 'x' ? 1 : 0);
  s.man = KwManView();
  s.man.on = true; s.man.sel = sel; s.man.fzDu = 1000; s.man.fxDu = 500; s.man.pitchDu = 15000; s.man.pick = 17; s.man.dir = 1;
  s.rpm = 820; toolAt(30.6, 2);
}
static void manual() {
  man('z'); s.x.scale = s.z.scale = s.x.free = s.z.free = true; shot("m1-free"); s.man.hasSx = true; s.man.sxDu = 250000; s.z.free = false; shot("m1-free-stop");
  man('z'); shot("m1-idle-z"); expect(s.man.sel == 'z' && ui.page() == KwUi::MAIN, "MANUAL main page");
  expect(tap(500, 230) == KW_MAN_ZCHUCK && tap(700, 230) == KW_MAN_ZTAIL && tap(500, 120) == KW_MAN_XIN && tap(700, 120) == KW_MAN_XOUT, "START in both directions of both axes");
  expect(tap(100, 320) == KW_MAN_SEL_Z && tap(400, 320) == KW_MAN_SEL_X && tap(650, 320) == KW_MAN_SEL_T, "FEED Z, FEED X, THREAD");
  expect(tap(50, 410) == KW_MAN_MINUS && tap(650, 410) == KW_MAN_PLUS, "feed - and +");
  expect(tap(130, 380) == KW_MAN_SET + 5 && tap(300, 380) == KW_MAN_SET + 12 && tap(480, 380) == KW_MAN_SET + 20, "FINE, NORMAL, ROUGH");
  expect(tap(740, 400) == 0 && ui.page() == KwUi::MAN_NUM, "TYPE opens the number page"); shot("m4-num-empty"); home();
  expect(tap(700, 40) == 0 && ui.page() == KwUi::SETTINGS, "MENU stays"); shot("m1-menu"); home();
  // suwak: nacisniecie i puszczenie, kazde ustawia posuw; skala kwadratowa
  { s.nowMs += 1000; ui.render(s);
    KwTouch a = ui.touch(354, 440, true), b = ui.touch(604, 440, false);
    expect(a.code == KW_MAN_SET + 1 + (int) (0.25 * 49 + 0.5) && a.press, "slider: the press sets the feed (square law)");
    expect(b.code == KW_MAN_SET + 50 && b.press, "slider: the release sets it again");
    a = ui.touch(300, 440, true); b = ui.touch(300, 440, false); expect(a.code && !b.code, "slider: the same place twice sends once");
    a = ui.touch(99, 440, true); expect(a.code == 0, "left of the slider is not the slider"); }
  s.man.fzDu = 1300; shot("m1-idle-z-feed"); s.man.fzDu = 500; shot("m1-idle-z-fine");
  inc("man-feed-z", [] { s.man.fzDu = 1700; }); inc("man-x-moves", [] { s.x.posDu = -153000; s.z.posDu = 21234; }); inc("man-rpm", [] { s.rpm = 905; });
  s.man.fzDu = 1000;
  man('x'); shot("m2-idle-x"); s.man.hasSx = true; s.man.sxDu = 120000; s.man.hasSz = true; s.man.szDu = -55000; shot("m2-stops");
  s.man.fxDu = 2500; shot("m2-feed-x-high"); s.man.fxDu = 500;
  expect(tap(300, 120) == 0 && ui.page() == KwUi::MAN_AXIS, "the big number opens the axis page");
  shot("m3-axis-x"); expect(tap(100, 150) == 0 && ui.page() == KwUi::MAN_NUM && ui.mem().want == 2, "X: MEASURED Ø opens the number page");
  type("30.02"); shot("m4-num-dia"); expect(ui.field(s) + KW_FIELD_SET == KW_MEASURED && tap(600, 430) == KW_MEASURED && ui.page() == KwUi::MAIN, "typed Ø: OK = measured Ø"); type(""); ui.render(s); home();
  tap(300, 120); expect(tap(600, 150) == KW_MAN_HERE_X && ui.page() == KwUi::MAIN, "X: STOP HERE");
  tap(300, 120); expect(tap(600, 400) == KW_MAN_CLEAR_X && ui.page() == KwUi::MAIN, "X: CLEAR THE STOP");
  tap(300, 120); expect(tap(100, 400) == 0 && ui.mem().want == 1 && ui.mem().axis == 0, "X: STOP AT"); type("12.5"); shot("m4-num-stop-x");
  expect(ui.field(s) + KW_FIELD_SET == KW_MAN_STOP_X && tap(600, 430) == KW_MAN_STOP_X, "STOP AT: typed Ø to the X stop"); type(""); ui.render(s); home();
  s.man.hasSx = false; s.man.hasSz = false; tap(300, 230); shot("m3-axis-z"); expect(ui.page() == KwUi::MAN_AXIS && ui.mem().axis == 1, "the Z number opens the Z page");
  s.man.hasSz = true; s.man.szDu = -55000; shot("m3-axis-z-stop");
  expect(tap(100, 150) == 90 && ui.page() == KwUi::MAIN, "Z = 0 HERE");
  tap(300, 230); tap(100, 400); expect(ui.page() == KwUi::MAN_NUM && ui.mem().want == 1, "Z: STOP AT"); type("12"); shot("m4-num-stop-z");
  expect(tap(100, 430) == 0 && ui.mem().neg, "+ / - changes the sign"); shot("m4-num-stop-z-neg"); expect(ui.field(s) + KW_FIELD_SET == KW_MAN_STOP_ZNEG && tap(600, 430) == KW_MAN_STOP_ZNEG, "the minus sign goes with the number"); type(""); ui.render(s); home();
  tap(300, 230); expect(tap(600, 150) == KW_MAN_HERE_Z, "Z: STOP HERE"); tap(300, 230); expect(tap(600, 400) == KW_MAN_CLEAR_Z, "Z: CLEAR THE STOP");
  s.man.hasSz = false; home();
  // liczba z klawiatury panelu: strona liczby tego, co wybrano
  man('z'); type("0.15"); shot("m4-num-feed"); expect(ui.page() == KwUi::MAN_NUM && ui.field(s) + KW_FIELD_SET == KW_MAN_FEED && tap(600, 430) == KW_MAN_FEED, "keypad digits: the feed of the chosen axis"); type(""); ui.render(s); home();
  type("5"); shot("m4-num-out-of-range"); expect(tap(600, 430) == 0, "5 mm per turn is out of range: no OK"); type(""); ui.render(s); expect(ui.page() == KwUi::MAN_NUM, "deleting the last digit leaves the page"); expect(tap(700, 40) == 0, "BACK"); expect(ui.page() == KwUi::MAIN, "BACK to the main page");
  tap(130, 380); type("0"); ui.render(s); expect(ui.page() == KwUi::MAN_NUM, "0 opens it too"); type(""); ui.render(s); home();
  tap(300, 230); type("7"); ui.render(s); expect(ui.page() == KwUi::MAN_NUM && ui.mem().want == 1 && ui.field(s) + KW_FIELD_SET == KW_MAN_STOP_Z, "digits on the Z page: STOP AT"); type(""); ui.render(s); home();
  tap(300, 120); type("30"); ui.render(s); expect(ui.page() == KwUi::MAN_NUM && ui.mem().want == 2 && ui.field(s) + KW_FIELD_SET == KW_MEASURED, "digits on the X page: measured Ø"); type(""); ui.render(s); home();
  // gwint
  man('t'); shot("m5-thread-out");
  expect(tap(50, 400) == 0 && ui.page() == KwUi::MAN_LIST, "the pitch button opens the list"); shot("m6-list-metric"); expect(tap(300, 160) == KW_PICK + 12 + 1, "M4 from the list"); ui.render(s);
  tap(50, 400); tap(300, 99); shot("m6-list-fine"); tap(500, 99); shot("m6-list-unc"); tap(700, 99); shot("m6-list-pipe"); expect(tap(120, 160) == KW_PICK + 38, "G1/8"); ui.render(s);
  s.man.left = true; tap(50, 400); expect(tap(120, 160) == KW_PICK + 138, "the left hand goes with the pick"); s.man.left = false; ui.render(s);
  tap(50, 400); type("1.25"); ui.render(s); expect(ui.page() == KwUi::MAN_NUM && ui.field(s) + KW_FIELD_SET == KW_MAN_FEED, "digits on the list: the pitch"); shot("m4-num-pitch"); type(""); ui.render(s); home();
  tap(50, 400); tap(300, 430); expect(ui.page() == KwUi::MAN_NUM, "TYPE THE PITCH"); home();
  expect(tap(370, 400) == KW_MAN_OUTSIDE && tap(500, 400) == KW_MAN_INSIDE && tap(620, 400) == KW_MAN_RIGHT && tap(740, 400) == KW_MAN_LEFT, "OUTSIDE INSIDE RIGHT LEFT"); expect(tap(600, 230) == KW_MAN_THREAD, "START THREAD");
  s.man.inside = true; shot("m5-thread-in"); s.man.left = true; shot("m5-thread-in-left"); s.man.inside = false; shot("m5-thread-left");
  s.man.left = false; s.man.pick = -1; s.man.pitchDu = 12500; shot("m5-thread-typed"); s.man.pitchDu = 15000; s.man.pick = 17;
  s.measure = 1; shot("m5-thread-inch"); s.measure = 0; s.sharp = false; shot("m5-thread-full-profile"); s.sharp = true;
  s.man.pick = 36; s.man.pitchDu = kwPicks[36].du; shot("m5-thread-unc"); s.man.pick = 17; s.man.pitchDu = 15000;
  s.man.hasSx = true; s.man.sxDu = 85000; shot("m5-thread-stop"); s.man.hasSx = false;
  // zapamietana nitka: START mowi "same thread", pod lista jest NEW THREAD
  expect(tap(150, 446) == 0 && ui.page() == KwUi::MAN_LIST, "nothing remembered: no NEW THREAD, the whole tile opens the list"); home();
  s.man.same = true; shot("m5-thread-same"); expect(tap(150, 446) == KW_MAN_NEW && ui.page() == KwUi::MAIN, "NEW THREAD"); expect(tap(150, 384) == 0 && ui.page() == KwUi::MAN_LIST, "the list above it"); home();
  s.man.inside = s.man.left = true; shot("m5-thread-same-in-left"); s.man.pick = 43; s.man.pitchDu = kwPicks[43].du; shot("m5-thread-same-pipe"); s.man.pick = 36; s.man.pitchDu = kwPicks[36].du; shot("m5-thread-same-unc");
  s.man.pick = -1; s.man.pitchDu = 23091; shot("m5-thread-same-typed"); s.measure = 1; shot("m5-thread-same-inch"); s.measure = 0;
  s.man.inside = s.man.left = false; s.man.pick = 17; s.man.pitchDu = 15000; s.spinWait = 1; s.rpm = 0; shot("m5-thread-same-spindle-off"); s.spinWait = 0; s.rpm = 820;
  inc("man-new-thread", [] { s.man.same = false; }); s.man.same = false;
  // nie mozna: wrzeciono, Carriage Lock, alarm
  man('z'); s.spinWait = 1; s.rpm = 0; shot("m7-spindle-off"); expect(tap(500, 230) == 0 && tap(500, 120) == 0, "spindle off: no START"); s.spinWait = 0; s.rpm = 820;
  s.man.carLock = true; shot("m7-carriage-lock"); expect(tap(500, 230) == 0 && tap(500, 120) == KW_MAN_XIN, "Carriage Lock: Z does not start, X does");
  s.man.sel = 't'; shot("m7-carriage-lock-thread"); s.man.sel = 'z'; s.man.carLock = false;
  s.spinWait = 2; s.rpm = 0; shot("m7-spindle-off-both"); s.spinWait = 0; s.rpm = 820;
  s.man.sel = 't'; s.spinWait = 1; s.rpm = 0; shot("m7-spindle-off-thread"); s.spinWait = 0; s.rpm = 820; s.man.sel = 'z';
  // komunikaty: w polu stanu, nigdy ucinete
  s.note = true; say("At the stop. Clear it or go back", KW_P_WARN); shot("m8-note"); inc("man-note-comes", [] { s.nowMs += 10; s.prompt = "Carriage Lock is on: release it"; });
  say("Too fast: 190 rpm at most for this pitch", KW_P_WARN); shot("m8-note-fast"); say("Feed Z: 0.01 to 0.5 mm per turn", KW_P_WARN); shot("m8-note-range");
  say("Spindle off: press RESET", KW_P_WARN); s.spinWait = 1; shot("m8-note-spindle"); s.spinWait = 0;
  say("Feed ended: the spindle stopped and the screen says the long thing it has to say twice over", KW_P_WARN); shot("m8-note-long-1"); inc("man-note-page", [] { s.nowMs += 3000; });
  s.note = false; say("Typing on the Pi screen", KW_P_PI); s.kbdToPi = true; shot("m8-pi"); s.kbdToPi = false; say("");
  s.alarm = "E-STOP: release it, then press RESET"; say("", KW_P_ALARM); shot("m9-alarm"); expect(tap(500, 230) == 0, "alarm: no START"); s.alarm = 0; say("");
  man('z'); s.danger = "E-STOP is on"; s.note = true; say("E-STOP is on", KW_P_WARN); shot("mx-9-manual-danger"); s.danger = NULL; s.note = false; say("");
  man('z'); s.man.run = true; s.on = true; say("Already running", KW_P_WARN); s.note = true; shot("mx-a-manual-running-refused"); s.on = false; s.note = false; say("");
  // praca
  s.on = true; s.man.run = true; shot("ma-run-z"); expect(tap(600, 150) == KW_MAN_STOP && tap(600, 230) == KW_MAN_STOP && tap(200, 120) == 0, "STOP over both rows, reacts at the press");
  { s.nowMs += 1000; ui.render(s); KwTouch a = ui.touch(600, 200, true); expect(a.code == KW_MAN_STOP && a.press, "STOP: the press, not the release"); ui.touch(600, 200, false); }
  expect(tap(50, 410) == KW_MAN_MINUS && tap(130, 380) == KW_MAN_SET + 5, "the feed changes while it runs"); expect(tap(100, 320) == 0 && tap(740, 400) == 0, "the other choices and TYPE are off while it runs");
  s.man.hasTogo = true; s.man.togoDu = 216900; shot("ma-run-z-togo"); inc("man-togo", [] { s.man.togoDu = 216400; s.z.posDu = 21734; });
  s.rpm = 0; shot("ma-run-z-togo-no-rpm"); s.rpm = 820;
  s.man.sel = 'x'; s.mode = 1; s.man.hasTogo = true; s.man.togoDu = 123000; shot("ma-run-x-togo"); s.man.hasTogo = false; shot("ma-run-x");
  s.man.sel = 't'; s.mode = 0; shot("ma-run-thread"); s.man.hasTogo = true; s.man.togoDu = 310000; shot("ma-run-thread-togo"); s.man.same = true; s.sync = 900; shot("ma-run-thread-waits"); s.sync = 0; s.man.same = s.man.hasTogo = false;
  expect(tap(50, 400) == 0 && ui.page() == KwUi::MAIN, "the thread choices are off while it runs");
  s.man.sel = 'z'; s.mode = 0; s.note = true; say("At the stop. Clear it or go back", KW_P_WARN); shot("ma-run-note"); s.note = false; say("");
  tap(700, 40); expect(ui.page() == KwUi::MAIN, "MENU is dead while it runs"); s.on = false; s.man.run = false; ui.render(s);
  // dowolna strona wraca na glowna, gdy cos jedzie; AUTO oddaje stare ekrany
  man('z'); tap(300, 230); expect(ui.page() == KwUi::MAN_AXIS, "axis page open"); s.on = true; s.man.run = true; ui.render(s); expect(ui.page() == KwUi::MAIN, "a page goes back to the main one when something runs"); s.on = false; s.man.run = false; ui.render(s);
  tap(300, 230); s.man.on = false; ui.render(s); expect(ui.page() == KwUi::MAIN, "AUTO: the old screens are back at once"); shot("mb-auto-again"); s.man.on = true;
  tap(90, 40); expect(ui.page() == KwUi::MAIN || ui.page() == KwUi::MODES, "no mode list in MANUAL, the old one in AUTO");
  man('z'); ui.render(s); s.nowMs += 1000; ui.render(s); expect(tap(90, 40) == 0 && ui.page() == KwUi::MAIN, "no mode list in MANUAL"); ui.setLight(true); shot("mc-light-idle"); s.man.sel = 't'; s.man.same = true; shot("mc-light-thread-same"); s.man.sel = 'z'; s.man.same = false; s.on = true; s.man.run = true; s.man.hasTogo = true; s.man.togoDu = 216900; shot("mc-light-run"); ui.setLight(false);
  s.on = false; s.man.run = false; s.man.hasTogo = false;
}

// PASS BY PASS: wlaczenie na stronie przejsc, ile teraz, stany miedzy przejsciami
static void takes(int n, double take, double at, double next, bool has, bool last) { s.pbpN = n; s.pbpTakeDu = lround(take * 10000); s.pbpAtDu = lround(at * 10000); s.pbpNextDu = lround(next * 10000); s.pbpHasNext = has; s.pbpLast = last; }
static void passByPass() {
  reset(4); xs(40, 30); zs(0, 48); s.passes = 5; s.rpm = 820; toolAt(40, 0); say("Ready");
  tap(200, 240); shot("a1-passes-page"); expect(ui.page() == KwUi::FIELD && tap(600, 230) == KW_PBP_KEY && ui.page() == KwUi::MAIN, "PASS BY PASS on the passes page");
  s.pbp = true; takes(0, 0, 40, 0, false, false); shot("a2-first-how-much"); expect(tap(MX, MY) == 0, "no START before the size");
  expect(tap(40, 140) == KW_PBP_QUICK && tap(120, 140) == KW_PBP_QUICK + 1 && tap(210, 140) == KW_PBP_QUICK + 2 && tap(290, 140) == KW_PBP_QUICK + 3, "0.05 0.1 0.2 0.5"); expect(tap(300, MY) == KW_PBP_KEY, "ALL PASSES");
  takes(0, 0.5, 40, 39.5, true, false); shot("a2-first-ready"); expect(tap(MX, MY) == 30, "START one pass"); expect(tap(100, MY) == KW_AWAY, "TOOL AWAY from READY");
  s.setupIndex = 3; say("To Ø40.00 Z0.00", KW_P_ASK); shot("a2-first-confirm"); s.setupIndex = 0;
  s.on = true; s.passes = 1; s.op = 1; toolAt(39.5, 12); say("Pass 1"); shot("a3-running"); s.hold = 1; say("Pause after this pass", KW_P_ASK); shot("a3-pausing"); s.hold = 2; say("Paused", KW_P_ASK); shot("a3-paused"); s.hold = 0; s.on = false; s.passes = 5;
  s.done = 2; s.takeDu = 5000; takes(1, 0.5, 39.5, 39, true, false); toolAt(40.5, 0); say("Next pass: Ø 0.5 off, to Ø 39"); shot("a4-next-pass"); inc("take-0.2", [] { s.pbpTakeDu = 2000; s.pbpNextDu = 393000; s.prompt = "Next pass: Ø 0.2 off, to Ø 39.3"; });
  expect(tap(600, 180) == 0 && ui.page() == KwUi::FIELD, "next pass Ø opens the size"); shot("a5-take-page"); expect(ui.field(s) + KW_FIELD_SET == KW_PBP_TAKE && tap(440, 330) == KW_PBP_QUICK, "0.05 on the page"); home();
  tap(370, 140); type("0.35"); shot("a5-take-typed"); expect(tap(600, 230) == KW_PBP_TAKE, "typed size"); type(""); ui.render(s); home();
  takes(1, 0.35, 39.5, 39.15, true, false); say("Next pass: Ø 0.35 off, to Ø 39.15"); shot("a4-next-pass-typed"); expect(tap(350, 240) == KW_NEWPART, "NEW PART");
  type("39.52"); shot("a5-what-number"); expect(ui.page() == KwUi::NUM, "a typed number: the ELS asks"); type(""); ui.render(s); home();
  tap(600, 100); shot("a5-measured"); home();
  takes(1, 5, 39.5, 34.5, true, false); shot("a4-next-pass-deep"); expect(tap(MX, MY) == 0, "too deep: choose less"); takes(8, 0.5, 30.4, 30, true, true); say("Last pass: Ø 0.4 off, to Ø 30"); shot("a4-last-pass");
  s.measure = 1; shot("a4-next-pass-inch"); s.measure = 0; s.spinWait = 1; s.rpm = 0; say("Spindle off: press RESET", KW_P_WARN); shot("a4-next-pass-off"); s.spinWait = 0; s.rpm = 820; ui.setLight(true); say("Last pass: Ø 0.4 off, to Ø 30"); shot("a4-next-pass-light"); ui.setLight(false);
  tap(650, 40); shot("a4-next-pass-dro"); tap(650, 40); s.done = 1; toolAt(40, 0); say("Done. Measure it"); shot("a6-done");
  reset(4); s.aux = false; xs(30, 20); zs(0, 40); s.pbp = true; s.rpm = 600; toolAt(20, 0); s.done = 2; takes(2, 0.2, 21, 21.2, true, false); say("Next pass: Ø 0.2 off, to Ø 21.2"); shot("a7-bore-next");
  reset(5); xs(32, 0); zs(-1.2, 0.5); s.pbp = true; s.rpm = 820; toolAt(32, -1.2); takes(0, 0, -1.2, 0, false, false); say("Ready"); shot("a7-face-how-much"); s.done = 2; takes(1, 0.2, -1, -0.8, true, false); say("Next pass: 0.2 off, to Z -0.8"); shot("a7-face-next");
  s.on = true; s.passes = 1; s.op = 1; toolAt(14, -0.8); say("Pass 2"); shot("a7-face-running");
  reset(7); s.pick = 17; s.duprDu = 15000; s.passes = 12; xs(10, 8.16); zs(-4, 19); toolAt(11, -4); s.rpm = 500; s.maxRpm = 1333; s.pbp = true; s.pbpSuggestDu = 2400; takes(0, 0, 10, 9.76, true, false); say("Ready"); shot("a8-thread-first"); expect(tap(50, 140) == KW_PBP_SUGGEST && tap(140, 140) == KW_PBP_QUICK, "SUGGEST in a thread");
  s.done = 2; s.pbpSuggestDu = 1900; takes(3, 0.1, 9.2, 9.1, true, false); say("Next pass: Ø 0.1 deeper, to Ø 9.1"); shot("a8-thread-next"); takes(3, 0, 9.2, 9.01, true, false); say("Next pass: Ø 0.19 deeper (suggested), to Ø 9.01"); shot("a8-thread-next-suggest");
  s.on = true; s.passes = 1; s.op = 1; toolAt(9.01, 4); say("Pass 4"); shot("a8-thread-running");
}
// TOOL AWAY / BACK TO CUT: ten sam przycisk w tym samym miejscu we wszystkich stanach
static void away() {
  const int AX = 100;
  auto trip = [](const char* t) { ownState = true; s.on = s.awayTrip = true; s.hold = 0; s.op = 0; s.state = "GOING AWAY"; say(t); };
  auto there = [](int op, const char* t, int k = KW_P_INFO) { ownState = true; s.on = s.awayTrip = false; s.awayOn = true; s.awayOp = op; s.state = "TOOL AWAY"; toolAt(50, -50); say(t, k); };
  auto same = [&](const char* w) { expect(tap(AX, MY) == KW_AWAY, w); };
  reset(4); xs(40, 30); zs(0, 48); s.passes = 5; s.rpm = 820; toolAt(40, 0); say("Ready"); same("TOOL AWAY: READY");
  s.on = true; s.op = 3; toolAt(33, 20); say("Pass 3 of 5"); shot("b1-turn-cutting"); same("TOOL AWAY: CUTTING"); s.hold = 2; say("Paused", KW_P_ASK); same("TOOL AWAY: PAUSED"); s.awayAsk = 1; say("Tool away to Ø 50 Z -50. START?", KW_P_ASK); shot("b2-paused-asks");
  expect(tap(280, MY) == 30 && tap(MX, MY) == 27, "asks in a pause: START, CANCEL"); same("again: no"); s.awayAsk = 0;
  trip("Tool away to Ø 50 Z -50"); shot("b3-going-away"); expect(tap(MX, MY) == 27 && tap(AX, MY) == 0, "on the way: only STOP");
  there(3, "Stop the spindle to measure. Next: pass 3 of 5 to Ø 32.65", KW_P_ASK); s.awayCutDu = 326500; shot("b4-away-spindle-on"); same("BACK TO CUT"); expect(tap(MX, MY) == 30, "START asks the way back"); s.spinWait = 1; s.rpm = 0; say("Measure. Next: pass 3 of 5 to Ø 32.65"); shot("b4-away"); same("BACK TO CUT, spindle off");
  expect(tap(300, MY) == 0 && ui.page() == KwUi::FIELD && ui.field(s) + KW_FIELD_SET == KW_MEASURED, "MEASURED Ø while away"); shot("b5-measured"); home(); s.note = true; say("More than 2 mm off: measure again", KW_P_WARN); shot("b4-away-refused"); say("The tool is over the part: drive X out first", KW_P_WARN); shot("b4-away-over-part"); s.note = false;
  say("Measure. Next: pass 3 of 5 to Ø 32.65"); ui.setLight(true); shot("b4-away-light"); ui.setLight(false); tap(650, 40); shot("b4-away-dro"); tap(650, 40); s.spinWait = 0; s.rpm = 820;
  s.setupIndex = 3; s.awayAsk = 2; say("Back to Ø40 Z0, pass 3 of 5 to Ø 32.65", KW_P_ASK); shot("b6-back-asks"); expect(tap(MX, MY) == 30 && tap(350, MY) == 27, "back: START or NO"); same("back: no"); s.setupIndex = s.awayAsk = 0;
  s.on = true; s.awayOn = false; s.op = 0; s.state = "GOING IN"; say("Pass 3 of 5"); shot("b7-going-back"); s.on = false; ownState = false;
  s.op = 0; s.awayAsk = 1; toolAt(40, 0); say("Tool away to Ø 50 Z -50. START?", KW_P_ASK); shot("b8-ready-asks"); expect(tap(MX, MY) == 30 && tap(350, MY) == 27, "ready: START or NO"); s.awayAsk = 0;
  s.done = 1; say("Done. Measure it"); same("TOOL AWAY: DONE"); s.awayCutDu = -1; there(1, "Measure. Next: nothing left to cut"); shot("b9-done-away"); s.done = 0; s.awayOn = false; ownState = false;
  say("E-STOP: the way back is gone. Check X and Z", KW_P_WARN); shot("b9-way-gone"); s.note = true; say("No room in front of the hole: the tailstock limit is too close", KW_P_WARN); shot("b9-no-room"); s.note = false;
  // pass by pass na miejscu odjazdu
  s.pbp = true; s.done = 2; takes(2, 0.5, 35.2, 34.7, true, false); there(1, "Measure. Next: next pass: Ø 0.5 off, to Ø 34.7"); shot("ba-pbp-away"); same("BACK TO CUT, pass by pass"); s.setupIndex = 3; s.awayAsk = 2; say("Back to Ø40 Z0, next pass: Ø 0.5 off, to Ø 34.7", KW_P_ASK); shot("ba-pbp-back-asks"); s.setupIndex = s.awayAsk = 0; ownState = false;
  // pozostale cykle
  reset(4); s.aux = false; xs(30, 20); zs(0, 40); s.passes = 5; s.awayCutDu = 224000; there(2, "Measure. Next: pass 2 of 5 to Ø 24.8"); shot("bb-bore-away"); ownState = false;
  reset(5); xs(32, 0); zs(-1.2, 0.5); s.awayCutDu = -1; there(2, "Measure. Next: pass 2 of 3 to Z -0.35"); shot("bb-face-away"); ownState = false;
  reset(6); xs(40, 34); s.awayCutDu = 376000; there(2, "Measure. Next: pass 2 of 5 to Ø 37.6"); shot("bb-groove-away"); ownState = false;
  reset(6); s.cutoff = true; s.bladeDu = 20000; s.peckDu = 20000; s.partLenDu = 100000; xs(30, 10); s.awayCutDu = -1; there(2, "Measure. Next: pass 2 of 5 to Ø 22"); shot("bb-cutoff-away"); ownState = false;
  reset(3); s.ratioSet = true; xs(30, 20); zs(0, 100); s.coneEndDu = 300000; s.passes = 6; s.rpm = 0; s.awayCutDu = -1; there(12, "Measure. Next: pass 5 of 6"); s.awayOp = 5; shot("bb-taper-away"); ownState = false;
  reset(7); s.pick = 17; s.duprDu = 15000; s.passes = 12; xs(10, 8.16); zs(-4, 19); s.awayCutDu = -1; there(4, "Measure. Next: pass 4 of 12 to Ø 9.1"); shot("bb-thread-away"); s.setupIndex = 4; s.awayAsk = 2; say("Z was set again: check the tip is in the groove. START?", KW_P_WARN); shot("bb-thread-check-groove"); s.setupIndex = s.awayAsk = 0; ownState = false;
  // program
  reset(9); s.gcodeName = "bushing-d24"; s.progCount = 11; s.progIndex = 1; s.progPm = 423; s.rpm = 900; s.on = true; s.gcodeCmd = "G1 X24.000 Z-18.500 F0.1"; say(s.gcodeCmd); same("TOOL AWAY: program"); s.hold = 2; say("Paused", KW_P_ASK); s.awayAsk = 1; say("Tool away to Ø 38 Z -50. START?", KW_P_ASK); shot("bc-program-asks"); s.awayAsk = 0;
  trip("Tool away after this cut"); s.state = "GOING AWAY"; shot("bc-program-going-away"); expect(tap(MX, MY) == 27, "program: STOP");
  s.awayTrip = false; s.awayOn = true; s.hold = 2; s.rpm = 0; s.state = "TOOL AWAY"; toolAt(38, -50); say("Measure or change the tool. Next: line 6", KW_P_ASK); shot("bc-program-away"); same("BACK TO CUT: program"); expect(tap(280, MY) == 30 && tap(100, 330) == 90, "program away: START, Z = 0"); s.needReset = true; shot("bc-program-away-off"); s.needReset = false;
  s.awayAsk = 2; say("Back to line 6, the chuck will turn. START?", KW_P_ASK); shot("bc-program-back-asks"); s.awayAsk = 0; s.awayOn = false; s.hold = 0; s.rpm = 900; s.state = "GOING BACK"; say("Back to the cut"); shot("bc-program-going-back"); ownState = false; s.on = false;
}

// the state matrix: START refused plainly = grey button with the sentence; danger = the red band; a locked job says STOP first
static void matrix() {
  reset(4); xs(30.6, 24); zs(-1, 48); s.passes = 6; toolAt(32, -3); s.rpm = 820; say("Ready"); shot("mx-1-cycle-ready");
  s.startNo = "Spindle Lock is on: press it"; say("Spindle Lock is on: press it", KW_P_WARN); s.note = true; shot("mx-2-cycle-lock"); expect(tap(MX, MY) == 0, "matrix: Spindle Lock: START is grey");
  s.startNo = "Cycles cut with F, not R"; say("Cycles cut with F, not R", KW_P_WARN); shot("mx-3-cycle-reverse"); expect(tap(MX, MY) == 0, "matrix: R: START is grey");
  s.startNo = NULL; s.note = false; say("E-STOP is on"); s.danger = "E-STOP is on"; s.note = true; shot("mx-4-danger-band"); s.danger = NULL; s.note = false; say("Ready");
  s.on = true; s.op = 1; say("Press STOP first", KW_P_WARN); s.note = true; shot("mx-5-cycle-stop-first"); s.on = false; s.note = false;
  reset(7); s.pick = 17; s.duprDu = 15000; xs(10, 8.16); zs(-4, 19); s.rpm = 1500; s.maxRpm = 400; s.startNo = "Too fast: 400 rpm at most for this pitch"; say("Too fast: 400 rpm at most for this pitch", KW_P_WARN); s.note = true; shot("mx-6-thread-fast"); expect(tap(MX, MY) == 0, "matrix: thread too fast: START is grey"); s.startNo = NULL; s.note = false;
  reset(9); s.gcodeName = "bushing-d24"; s.progCount = 3; s.progIndex = 0; s.spinManual = true; s.progNeedsSpindle = true; s.rpm = 0; s.startNo = "Set SPINDLE to ELS"; say("Set SPINDLE to ELS", KW_P_WARN); s.note = true; shot("mx-7-program-bypass"); s.startNo = NULL; s.note = false; s.spinManual = false;
  reset(4); s.on = true; s.hold = 2; s.op = 1; xs(30.6, 24); zs(-1, 48); say("Press STOP first", KW_P_WARN); s.note = true; shot("mx-8-held-stop-first"); s.on = false; s.hold = 0; s.note = false;
}

int main(int argc, char** argv) {
  dir = argc > 1 ? argv[1] : ".";
  list_ = fopen((std::string(dir) + "/list.txt").c_str(), "w");
  if (!list_) { printf("cannot write to %s\n", dir); return 2; }
  ui.begin(&sink, true);
  s.nowMs = 1000;
  feeds(); turning(); typing(); boring(); facing(); grooving(); threading(); taps(); tapers(); cutoff(); limits(); corrections(); programs(); alarms(); matrix(); passByPass(); away(); rest(); chains(); manual();
  fclose(list_);
  // gwinty: srednice z tablic
  expect(labs(kwThreadRootDu(kwPicks[17]) - 81597) < 5, "M10 root 8.160");
  expect(labs(kwThreadBoreDu(kwPicks[17]) - 83762) < 5, "M10 bore 8.376");
  expect(labs(kwThreadBoreDu(kwPicks[39]) - 114451) < 15, "G1/4 bore 11.445");
  printf(fails ? "%d checks failed\n" : "nextion UI OK\n", fails);
  return fails ? 1 : 0;
}
