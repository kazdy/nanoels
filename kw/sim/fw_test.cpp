// The firmware itself on this computer: setup(), loop() and all tasks of h5.ino with kw_glue.h, kw_ui.cpp, kw_io.cpp and
// kw_spindle.cpp run on the stubs of fw_stubs.h. Around them: the operator panel with the Pilz and the relays, the spindle with
// its encoder, the joystick and a Pi on the WebSocket. Plays fw_scenarios.txt (the commands are described there); the same file is
// played on kw/pi/static/h5sim.js by kw/pi/test/fw.test.mjs. Build and run: fw_test.sh.
#include "fw_stubs.h"
#include <sys/wait.h>
#include <unistd.h>
#define long int
#include "h5_host.inc"
#undef long

static bool verbose = false, traceOut = false, failed = false;
static std::string title; static int lineNo = 0;
static void fail(const char* f, ...) {
  char b[600]; va_list a; va_start(a, f); vsnprintf(b, sizeof(b), f, a); va_end(a);
  printf("FAIL %s, line %d: %s\n", title.c_str(), lineNo, b); failed = true;
}

// ---------------------------------------------------------------- the machine around the ELS (model of io_test.cpp)
struct Machine {
  bool start = false, pause = false, cstop = false, stop = false, reset = false, estop = false, lock = false, alarm = false, automatic = true, carriage = false, manual = false;
  int dir = 1, jog = 0, joyX = 0, joyZ = 0; char key = 0; float pot = 0.5f;
  bool pilz = false, armed = false, perm = false, was = false;
  double rpm = 0, counts = 0, spinScale = 1, total = 0; uint64_t at = 0;   // total: turns of the spindle, as the ELS should have counted them
  static uint8_t bit(int b, bool on) { return on ? 1 << b : 0; }
  void panel() {
    if (estop) pilz = false; else if (was && !reset) pilz = true;
    was = reset;
    bool live = pilz && !stop, hold = live && (automatic || dir);
    if (!pilz) armed = false; else if (!reset) armed = true;
    perm = hold && (perm || (reset && armed));
    HostBoard& h = hostBoard;
    h.a2 = ~(bit(KW2A_START, start) | bit(KW2A_PAUSE, pause) | bit(KW2A_CSTOP, cstop) | bit(KW2A_SPSTOP, stop) | bit(KW2A_FWD, dir > 0) | bit(KW2A_REV, dir < 0) | bit(KW2A_JOGF, jog > 0) | bit(KW2A_RST, reset));
    h.b1 = ~bit(KW1B_SPL, lock);
    h.b2 = ~(bit(KW2B_ESTOP, !estop) | bit(KW2B_JOGB, jog < 0) | bit(KW2B_CL, carriage) | bit(KW2B_T3, manual));
    h.b3 = ~(bit(KW3B_KALM, !alarm) | bit(KW3B_AUT, live && automatic) | bit(KW3B_PERM, perm));
    hostPins[KWIO_PILZ] = pilz;
    for (int r = 0; r < 4; r++) { h.cols[r] = 0xFF; for (int c = 0; c < 4; c++) if (key && "123A456B789C*0#D"[r * 4 + c] == key) h.cols[r] &= ~(1 << (4 + c)); }
    h.adc[0] = (uint16_t) (pot * 4095); h.adc[1] = 2048 + joyX * 2047; h.adc[2] = 2048 + joyZ * 2047; h.adc[3] = 2048;
  }
  void spin(double dt) {
    uint8_t o = hostBoard.outputs(); double want = 0;
    if (automatic) { if (perm && o >> KW3A_SPRUN & 1 && !(o >> KW3A_SPPOS & 1)) want = hostBoard.dac / 4095.0 * 1980 * (o >> KW3A_SPREV & 1 ? -1 : 1); }
    else if (perm) want = pot * 2000 * dir;
    double a = 4000 * dt; rpm += std::max(-a, std::min(a, want - rpm));
    counts += rpm / 60 * ENCODER_STEPS_INT * dt * spinScale; total += rpm / 60 * dt * spinScale;
    int n = (int) counts; if (n) { counts -= n; if (!hostPcnt.empty()) hostPcnt[0]->add(n); }
  }
};
static Machine m;

// The slides: what the hand and the motor do to them, and the glass scales on them (Z on GPIO 9/12, X on 39/40). In motor steps, the
// place in the machine. The motor carries a slide only while its servo has torque; the half nut (Z) can be open; lash: the nut is
// so much looser than the screw. The crank moves a slide only when the servo is off or the half nut is open.
struct Slide {
  Axis* a; int gpio; double mot = 0, carr = 0, off = 0, lash = 0, crank = 0, counts = 0, perMm = 200; int falls = 0; bool open = false, slip = false, rev = false, cable = true, blocked = false; uint64_t onAt = 0, looseAt = 0;
  double k() const { return a->motorSteps * 10000.0 / a->screwPitch; }              // steps per mm
  bool torque() const { return m.pilz && !m.estop && !m.alarm && hostBoard.outputs() >> KW3A_AXEN & 1 && (!kwScaleSep || hostPins[a->ena]); }
  bool installed() const { return kwScale[a == &z].on; }
  void place() { mot = carr = kwPlace(a); off = 0; counts = 0; falls = hostFalls[a->step]; }
  void step(double dt) {
    int n = hostFalls[a->step] - falls; falls += n; bool t = torque();
    if (!t) looseAt = kwNowUs; else onAt = kwNowUs;
    if (n && installed()) {
      if (!t && kwNowUs - onAt > 20000) fail("%c: a step while the servo is off", a->name);      // an alarm needs a moment to be read
      else if (t && kwNowUs - looseAt < (uint64_t) (kwScaleWait * 1000 * 0.9)) fail("%c: a step %d ms after the servo came on", a->name, (int) ((kwNowUs - looseAt) / 1000));
    }
    if (t && !slip) mot += n * (hostPins[a->dir] ^ a->invertStepper ? 1 : -1);
    double was = carr; blocked = crank && t && !open;
    if (crank && (!t || open || lash > 0)) carr += crank * dt;
    if (!t) off = std::max(carr - mot, std::min(carr - mot + lash, off));           // the free screw turns with the slide
    if (!open) carr = std::max(mot + off - lash, std::min(mot + off, carr));
    double c = (carr - was) / k() * perMm * (rev ? -1 : 1) + counts; int i = (int) c; counts = c - i;
    if (i && cable) for (HostPcnt* p : hostPcnt) if (p->gpio == gpio) p->add(p->chans == 2 ? i : i / 2);
  }
  void nut(bool o) { if (open && !o) off = carr - mot; open = o; }
};
static Slide slide[2] = {{&x, 39}, {&z, 9}};

// the Nextion: understands only its own baud rate, answers sendme (up to the rate "best"), comes up at 115200
struct Display {
  int baud = 115200, best = 921600, draws = 0; bool deaf = false, junk = false;
  void answer(std::initializer_list<int> b) { if (Serial1.baud == baud && baud <= best && !deaf) for (int v : b) Serial1.in.push_back(v); }
  void cmd(const std::string& c) {
    if (Serial1.baud != baud || deaf) { junk = true; return; }
    if (junk || c.empty()) { junk = false; return; }           // the first terminator only ends the garbage
    if (c.compare(0, 5, "baud=") == 0) baud = atoi(c.c_str() + 5); else if (c == "sendme") answer({0x66, 0, 0xFF, 0xFF, 0xFF}); else if (c.compare(0, 4, "fill") == 0 || c.compare(0, 4, "xstr") == 0) draws++;
  }
  void restart(bool heard) { baud = 115200; junk = false; if (heard) { int b = Serial1.baud; Serial1.baud = 115200; answer({0, 0, 0, 0xFF, 0xFF, 0xFF, 0x88, 0xFF, 0xFF, 0xFF}); Serial1.baud = b; } }
};
static Display disp;

// ---------------------------------------------------------------- what the tool did
static double toolD() { return -2.0 * (x.pos + x.originPos) * x.screwPitch / x.motorSteps / 10000; }   // operator's side = positive Ø
static double toolZ() { return (double) (z.pos + z.originPos) * z.screwPitch / z.motorSteps / 10000; }
// all places of the tool, thinned to corners at the end: Douglas-Peucker keeps everything further than 0.02 mm from the line
static std::vector<std::pair<double, double>> raw;
static void rawStep() { auto p = std::make_pair(toolD(), toolZ()); if (raw.empty() || raw.back() != p) raw.push_back(p); }
static void thin(size_t a, size_t b, std::vector<char>& keep) {
  std::vector<std::pair<size_t, size_t>> st{{a, b}};
  while (!st.empty()) {
    auto [i, j] = st.back(); st.pop_back(); if (j < i + 2) continue;
    double x0 = raw[i].first, y0 = raw[i].second, dx = raw[j].first - x0, dy = raw[j].second - y0, L2 = dx * dx + dy * dy, best = 0; size_t k = i;
    for (size_t q = i + 1; q < j; q++) { double t = L2 > 0 ? std::max(0.0, std::min(1.0, ((raw[q].first - x0) * dx + (raw[q].second - y0) * dy) / L2)) : 0; double e = std::hypot(raw[q].first - x0 - t * dx, raw[q].second - y0 - t * dy); if (e > best) { best = e; k = q; } }
    if (best > 0.021) { keep[k] = 1; st.push_back({i, k}); st.push_back({k, j}); }
  }
}
static std::string pathText() {
  std::string s; if (raw.size() < 2) return s;
  std::vector<char> keep(raw.size()); keep[0] = keep[raw.size() - 1] = 1; thin(0, raw.size() - 1, keep);
  for (size_t i = 0; i < raw.size(); i++) if (keep[i]) { char b[48]; snprintf(b, sizeof(b), "%s%.2f/%.2f", s.empty() ? "" : " ", raw[i].first + 0.0, raw[i].second + 0.0); s += b; }
  return s;
}

// ---------------------------------------------------------------- time
static uint64_t lastStart = 0, lastNum = 0; static bool pinging = true, wasOn = false; static uint64_t holdSince = 0;
static int nMoves = 0, lastX = 0, lastZ = 0;
// the part as the tool leaves it: outer and inner radius along Z. Only a feed may take metal off; every other move has to stay in the air
static struct Stock {
  static constexpr double C = 0.05; std::vector<double> o, i; double z0 = 0; bool in = false;
  void set(bool inside, double d, double od, double a, double b) { in = inside; z0 = a; int n = (int) std::ceil((b - a) / C); o.assign(n, (inside ? od : d) / 2); i.assign(n, inside ? d / 2 : 0); }
  static bool feeding() {
    if (kwTripOn || kwTripBack || !isOn) return false;
    if (mode == MODE_GCODE) return !kwMoveRapid || kwG32Tail == 1;
    if (opIndex < 1) return false;
    if (mode == MODE_THREAD && opSubIndex == 3) return true;                        // out of the groove along the thread
    Axis* a = mode == MODE_FACE ? &z : &x;
    return opSubIndex == 0 ? a->speedMax != a->speedManualMove : opSubIndex <= (mode == MODE_CUT ? 1 : 2);
  }
  void at(double r, double zz) {
    if (o.empty()) return;
    r = std::fabs(r); int k = (int) std::floor((zz - z0) / C), n = (int) o.size(); if (k < 0 || k >= n) return;
    if (r >= o[k] - 0.025 || r <= i[k] + 0.025) return;
    if (!feeding()) { fail("the tool is in the metal: Ø %.2f Z %.2f, the part there is Ø %.2f / %.2f", r * 2, zz, o[k] * 2, i[k] * 2); o.clear(); return; }
    for (int q = mode == MODE_FACE ? 0 : std::max(0, k - 1); q <= std::min(n - 1, k + 1); q++) if (in) i[q] = std::max(i[q], r); else o[q] = std::min(o[q], r);
  }
} part;
static void watch() {                         // rules that hold in every scenario
  int gx = hostFalls[x.step], gz = hostFalls[z.step];                              // pulses, not the position: a slide moved by hand sends none
  bool moved = gx != lastX || gz != lastZ; lastX = gx; lastZ = gz; if (moved) nMoves++;
  if (moved) part.at(toolD() / 2, toolZ());
  static double was[2] = {0, 0}; double now[2] = {(double) (x.pos + kwFrame(&x)), (double) (z.pos + kwFrame(&z))};
  if (moved) for (int i = 0; i < 3; i++) if (kwLimHas(i) && !(i < 2 && kwNutFree())) {      // the half nut: the screw may turn past a limit (the carriage is what the scenarios check, or there is no scale and the screen says so)
     int a = i == 2 ? 0 : 1, s = i == 0 ? 1 : -1; if (s * (now[a] - kwLimAt[i]) > 1 && s * (now[a] - was[a]) > 0) { fail("past the %s: Ø %.3f Z %.3f", kwLimName(i), toolD(), toolZ()); break; } }
  was[0] = now[0]; was[1] = now[1];
  if (kwUiActive()) {
    if (moved && !isOn && !x.movingManually && !z.movingManually && kwNowUs - lastNum > 60000000) fail("an axis moves without START and without the joystick (X %.3f Z %.3f)", toolD(), toolZ());
    if (isOn && !wasOn && kwNowUs - lastStart > 400000) fail("the cycle runs without START");
    bool h = isOn && kwHold; if (h && !holdSince) holdSince = kwNowUs;
    if (!h && holdSince) { if (isOn && kwNowUs - lastStart > 400000) fail("the hold ended without START"); holdSince = 0; }
    if (moved && (m.estop || !m.pilz) && kwIoBlocked() && !isOn) fail("moves with E-STOP");
  }
  wasOn = isOn;
}
static void step(double ms) {
  const int dt = 20;
  for (uint64_t end = kwNowUs + (uint64_t) (ms * 1000); kwNowUs < end;) {
    kwNowUs += dt; m.at += dt;
    if (m.at % 5000 < (uint64_t) dt) m.panel();
    m.spin(dt / 1e6); for (Slide& q : slide) q.step(dt / 1e6);
    if (pinging && m.at % 1000000 < (uint64_t) dt) { std::string t = "{\"t\":\"ping\"}"; kwHandleWsText(0, (uint8_t*) t.data(), t.size()); }
    loop();
    if (m.at % 200 < (uint64_t) dt) hostRunTasks();
    if (hostFalls[x.step] != lastX || hostFalls[z.step] != lastZ) rawStep();
    watch();
  }
}

// ---------------------------------------------------------------- the state as the screens see it
static std::vector<std::string> wsOut; static std::string status;
static std::string jget(const std::string& key) {      // "gc.prog" from the status JSON; missing = null
  std::string s = status; size_t dot;
  std::string k = key;
  auto find = [](const std::string& o, const std::string& name) -> std::string {
    int depth = 0; bool str = false;
    for (size_t i = 0; i < o.size(); i++) {
      char c = o[i];
      if (str) { if (c == '\\') i++; else if (c == '"') str = false; continue; }
      if (c == '{' || c == '[') depth++; else if (c == '}' || c == ']') depth--;
      else if (c == '"') {
        if (depth == 1 && o.compare(i, name.size() + 3, "\"" + name + "\":") == 0) {
          size_t a = i + name.size() + 3, b = a; int d = 0; bool q = false;
          for (; b < o.size(); b++) { char e = o[b]; if (q) { if (e == '\\') b++; else if (e == '"') q = false; continue; } if (e == '"') q = true; else if (e == '{' || e == '[') d++; else if (e == '}' || e == ']') { if (!d) break; d--; } else if (e == ',' && !d) break; }
          return o.substr(a, b - a);
        }
        str = true;
      }
    }
    return "null";
  };
  while ((dot = k.find('.')) != std::string::npos) { s = find(s, k.substr(0, dot)); if (s == "null") return s; k = k.substr(dot + 1); }
  s = find(s, k);
  if (s.size() > 1 && s[0] == '"') { std::string u; for (size_t i = 1; i + 1 < s.size(); i++) { if (s[i] == '\\') i++; u += s[i]; } return u; }
  return s;
}
static double markZ = 0, markT = 0, markM = 0, markC = 0;       // "mark": where the tool and the spindle were; zturn = how far the tool is off the thread since then
static double machZ() { return (double) (z.pos + kwFrame(&z)) * z.screwPitch / z.motorSteps / 10000; }      // the place in the machine: a new zero does not move it
static std::string num(double v) { char b[32]; snprintf(b, sizeof(b), "%.4f", v == 0 ? 0.0 : v); return b; }
static std::string get(const std::string& k) {
  auto dia = [&](const char* q) { std::string v = jget(q); return v == "null" ? v : num(-2 * atof(v.c_str())); };
  auto plain = [&](const char* q) { std::string v = jget(q); return v == "null" ? v : num(atof(v.c_str())); };
  if (k == "cd") return num(-2 * (slide[0].carr - kwFrame(&x) + x.originPos) / slide[0].k());      // where the slides really are, as the screen should show it
  if (k == "cz") return num((slide[1].carr - kwFrame(&z) + z.originPos) / slide[1].k());
  if (k == "d") return num(toolD()); if (k == "z") return num(toolZ());   // where the tool is now; the status may be 100 ms old
  if (k == "xo") return dia("x.stopB"); if (k == "xi") return dia("x.stopA");
  if (k == "zr") return plain("z.stopB"); if (k == "zl") return plain("z.stopA");
  if (k == "dmin" || k == "dmax" || k == "zmin" || k == "zmax") {
    if (raw.empty()) return "null"; double v = k[0] == 'd' ? raw[0].first : raw[0].second;
    for (auto& p : raw) { double q = k[0] == 'd' ? p.first : p.second; v = k[2] == 'i' ? std::min(v, q) : std::max(v, q); } return num(v);
  }
  if (k == "path") return pathText();
  if (k == "zturn") return num(toolZ() - markZ - atof(jget("pitch").c_str()) * (m.total - markT));
  if (k == "zphase" || k == "zoff") { double p = atof(jget("pitch").c_str()), v = std::remainder(machZ() - markM - p * (m.total - markT), std::fabs(p)); return num(k == "zoff" ? std::fabs(v) : v); }
  if (k == "coff") return num(std::fabs(std::remainder(slide[1].carr / slide[1].k() - markC - atof(jget("pitch").c_str()) * (m.total - markT), atof(jget("pitch").c_str()))));   // zoff of the carriage itself
  if (k == "err") { for (size_t i = wsOut.size(); i-- > 0;) if (wsOut[i].find("\"t\":\"err\"") != std::string::npos) { std::string keep = status; status = wsOut[i]; std::string r = jget("msg"); status = keep; return r; } return "null"; }
  if (k == "nxbaud") return std::to_string(disp.baud); if (k == "espbaud") return std::to_string(Serial1.baud); if (k == "draws") { int n = disp.draws; disp.draws = 0; return std::to_string(n); }
  return jget(k);
}
static bool isNum(const std::string& s) { char* e; if (s.empty()) return false; strtod(s.c_str(), &e); return !*e; }
static void expect(const std::string& e) {
  size_t i = 0; while (i < e.size() && (isalnum((unsigned char) e[i]) || e[i] == '.')) i++;
  std::string k = e.substr(0, i), op = e.substr(i, 1); if (op == "!") op = e.substr(i, 2);
  std::string want = e.substr(i + op.size()), got = get(k); bool ok;
  if (op == "=") { double tol = 0.0111; size_t t = want.find("+-"); if (t != std::string::npos) { tol = atof(want.c_str() + t + 2); want = want.substr(0, t); } ok = isNum(want) && isNum(got) ? std::fabs(atof(want.c_str()) - atof(got.c_str())) <= tol : got == want; }
  else if (op == "~") ok = got.find(want) != std::string::npos;
  else if (op == "!~") ok = got.find(want) == std::string::npos;
  else if (op == ">") ok = isNum(got) && atof(got.c_str()) > atof(want.c_str());
  else if (op == "<") ok = isNum(got) && atof(got.c_str()) < atof(want.c_str());
  else { fail("bad expect: %s", e.c_str()); return; }
  if (!ok) fail("%s%s%s but it is: %s", k.c_str(), op.c_str(), want.c_str(), got.c_str());
}

static std::string esc(const std::string& s) { std::string o; for (char c : s) { if (c == '"' || c == '\\') o += '\\'; o += c; } return o; }
static void ws(const std::string& t) { std::string c = t; kwHandleWsText(0, (uint8_t*) c.data(), c.size()); }
static void press(bool& b, int ms = 60) { b = true; step(ms); b = false; step(ms); }
static void settle(double ms = 220) { step(ms); }
static bool busy() { return isOn && !(kwHold && (mode == MODE_GCODE ? !kwHoldLater() : kwCycleHeld || kwSpinOff() || spindlePosSync != 0)); }

static void command(const std::string& line) {
  std::istringstream in(line); std::string c, a; in >> c; std::getline(in, a); a.erase(0, a.find_first_not_of(' ') == std::string::npos ? a.size() : a.find_first_not_of(' '));
  double v = atof(a.c_str()); bool quiet = false;
  if (c == "expect") { size_t p = 0; while (p <= a.size()) { size_t q = a.find(" ; ", p); if (q == std::string::npos) q = a.size(); std::string e = a.substr(p, q - p); if (!e.empty()) expect(e); p = q + 3; } return; }
  if (c == "start") { if (!isOn && !kwPaused) raw.clear(), rawStep(); m.start = true; lastStart = kwNowUs; step(60); lastStart = kwNowUs; m.start = false; step(60); }
  else if (c == "stop") press(m.cstop); else if (c == "pause") press(m.pause); else if (c == "reset") press(m.reset, 100); else if (c == "redstop") press(m.stop);
  else if (c == "hold") { m.cstop = true; step(v); m.cstop = false; step(60); }          // STOP held for ms
  else if (c == "estop") m.estop = v != 0; else if (c == "alarm") m.alarm = v != 0; else if (c == "lock") press(m.lock); else if (c == "carriage") { m.carriage = v != 0; step(60); }
  else if (c == "mode") { m.manual = a == "manual"; step(100); }          // the MODE lever: closed = MANUAL
  else if (c == "mark") { markZ = toolZ(); markM = machZ(); markC = slide[1].carr / slide[1].k(); markT = m.total; quiet = true; }
  else if (c == "dir") m.dir = a == "F" ? 1 : a == "R" ? -1 : 0; else if (c == "auto") m.automatic = v != 0, m.perm = false; else if (c == "pot") m.pot = v;
  else if (c == "key") for (char k : a) { m.key = k == '.' ? 'D' : k; if (k == '#') lastNum = 0; step(40); m.key = 0; step(40); }
  else if (c == "nx") { std::istringstream l(a); int code; while (l >> code) { if (code == KW_TAP_OUT || (code >= KW_MAN_XIN && code <= KW_MAN_THREAD)) lastStart = kwNowUs; kwPushAction(code, true); step(60); } }   // BACK OUT ends a PAUSE
  else if (c == "ws") { wsOut.clear(); if (a.find("\"code\":295") != std::string::npos) lastStart = kwNowUs; ws(a); }
  else if (c == "spin") m.spinScale = v;                  // the encoder counts so much of the turning: 0 = the tap is stuck, -1 = wrong way
  else if (c == "phase") { double left = 60000; while (left > 0 && get("tap.phase") != a) { step(10); left -= 10; } if (left <= 0) fail("tapping never got to %s", a.c_str()); return; }
  else if (c == "ping") pinging = v != 0;
  else if (c == "pi") ws(v ? "{\"t\":\"hello\"}" : "{\"t\":\"ping\"}"), v ? (void) 0 : kwWsConnected(0, false);
  else if (c == "prog") { std::istringstream l(a); std::string n, g; l >> n; std::getline(l, g); std::string t; for (size_t i = 1; i < g.size(); i++) { if (g[i] == '\\' && g[i + 1] == 'n') { t += '\n'; i++; } else t += g[i]; } wsOut.clear(); ws("{\"t\":\"prog\",\"id\":7,\"name\":\"" + n + "\",\"gcode\":\"" + [&] { std::string o; for (char k : t) if (k == '\n') o += "\\n"; else { if (k == '"' || k == '\\') o += '\\'; o += k; } return o; }() + "\"}"); }
  else if (c == "go") {                                   // the tool is moved by hand to Ø d, Z z
    double d = v, zz = atof(a.c_str() + a.find(' ')); step(60);
    int nx = (int) std::lround(-d / 2 * 10000 * x.motorSteps / x.screwPitch) - x.originPos - x.pos, nz = (int) std::lround(zz * 10000 * z.motorSteps / z.screwPitch) - z.originPos - z.pos;
    x.pos += nx; x.motorPos += nx; x.posGlobal += nx; z.pos += nz; z.motorPos += nz; z.posGlobal += nz; x.pendingPos = z.pendingPos = 0; for (Slide& q : slide) q.place(); kwScale[0].fresh = kwScale[1].fresh = true;
  }
  else if (c == "crank") {                                // the hand turns the handle of a slide, 5 mm/s
    Slide& q = slide[a[0] == 'z']; double d = atof(a.c_str() + 1) * (a[0] == 'z' ? 1 : -0.5); int f = q.falls; bool idle = !q.a->pendingPos && !isOn;
    q.crank = (d < 0 ? -5 : 5) * q.k(); double left = std::fabs(d) / 5 * 1000; step(left); bool no = q.blocked; q.crank = 0; step(60);
    if (no && q.lash == 0) fail("the crank of %c is blocked: the servo holds it", a[0]);
    if (idle && q.falls != f) fail("the motor of %c worked against the hand", a[0]);
  }
  else if (c == "reload") { Preferences p; p.begin("h5"); for (KwScale& s : kwScale) s = KwScale(); kwScaleSep = false; kwScaleLimDu = kwScaleWait = 0; kwScaleLoad(p); }      // the settings as after switching on
  else if (c == "nut") slide[1].nut(a == "open");
  else if (c == "slip") { slide[a[0] == 'z'].slip = atof(a.c_str() + 1) != 0; }           // the motor turns, the slide does not
  else if (c == "lash") { for (Slide& q : slide) q.lash = v * q.k(); }
  else if (c == "glass") { std::istringstream l(a); std::string w; double n; l >> w >> n; Slide& q = slide[w == "z"]; q.rev = n < 0; q.perMm = std::fabs(n); q.cable = n != 0; }   // what the scale on the machine gives: counts per mm, - = the other way, 0 = cable off
  else if (c == "stock") { std::istringstream l(a); std::string w; double d, od = 0, z0, z1; l >> w >> d; if (w == "in") l >> od; l >> z0 >> z1; part.set(w == "in", d, od, z0, z1); quiet = true; }      // stock out Ø Z0 Z1 | stock in HOLE BAR Z0 Z1
  else if (c == "zero") { double d = v, zz = atof(a.c_str() + a.find(' ')); x.originPos = (int) std::lround(-d / 2 * 10000 * x.motorSteps / x.screwPitch) - x.pos; z.originPos = (int) std::lround(zz * 10000 * z.motorSteps / z.screwPitch) - z.pos; kwOriginSet(0); kwOriginSet(1); }
  else if (c == "joy") { std::istringstream l(a); std::string w; double ms = 100; l >> w >> ms; m.joyX = w == "in" ? 1 : w == "out" ? -1 : 0; m.joyZ = w == "left" ? 1 : w == "right" ? -1 : 0; step(ms); if (l >> w) return; m.joyX = m.joyZ = 0; step(150); }   // "joy in 500 keep": stays deflected
  else if (c == "joy0") m.joyX = m.joyZ = 0;
  else if (c == "wait") { step(v); }
  else if (c == "zerook") { kwZeroOk[0] = kwZeroOk[1] = v != 0; kwZeroSkip = false; }      // the zeros are set / lost (a scenario starts with them set)
  else if (c == "chuck") { kwChuckSaid = v != 0; }      // chuck 0: the yellow line has not been said yet
  else if (c == "jog") { m.jog = a == "F" ? 1 : a == "R" ? -1 : 0; step(60); }
  else if (c == "quietsay" || c == "quietself") { kwQuietBy = c == "quietself" ? xTaskGetCurrentTaskHandle() : (TaskHandle_t) 2; kwSay(a.c_str()); kwQuietBy = NULL; }   // a message while the Nextion task asks "what would START say?": another task's is said, the asker's own is not
  else if (c == "still") { int n = nMoves; step(v); if (nMoves != n) fail("moves (Ø %.3f Z %.3f) but should stand", toolD(), toolZ()); quiet = true; }
  else if (c == "moves") { int n = nMoves; step(v); if (nMoves == n) fail("stands (Ø %.3f Z %.3f) but should move", toolD(), toolZ()); quiet = true; }
  else if (c == "run") { double left = v > 0 ? v * 1000 : 240000; while (left > 0 && busy()) { step(50); left -= 50; } if (busy()) fail("still runs after %.0f s", v > 0 ? v : 240.0); }
  else if (c == "cut") { std::istringstream l(a); int op; double zz; l >> op >> zz; double left = 240000; while (left > 0 && isOn && !(opIndex == op && opSubIndex == (mode == MODE_CUT ? 1 : 2) && (mode == MODE_FACE || mode == MODE_CUT ? toolD() <= zz : dupr > 0 ? toolZ() >= zz : toolZ() <= zz))) { step(1); left -= 1; } if (!isOn || left <= 0) fail("never reached pass %d at %.2f", op, zz); return; }
  else if (c == "zabove") { double left = 240000; while (left > 0 && isOn && toolZ() < v) { step(1); left -= 1; } if (left <= 0 || !isOn) fail("never reached Z %.2f", v); return; }
  else if (c == "nxrestart") disp.restart(v != 0); else if (c == "nxbest") disp.best = (int) v; else if (c == "nxdeaf") disp.deaf = v != 0; else if (c == "nxslow") kwNextionSlow();
  else { fail("unknown command: %s", line.c_str()); return; }
  if (!quiet) settle();
  if (verbose || traceOut) {
    if (traceOut) printf("{\"sc\":\"%s\",\"line\":%d,\"cmd\":\"%s\",\"path\":\"%s\",\"st\":%s}\n", esc(title).c_str(), lineNo, esc(line).c_str(), pathText().c_str(), status.empty() ? "null" : status.c_str());
    else printf("  %-46s on %s hold %s end '%s' done %s | Ø %s Z %s | Ø %s>%s Z %s>%s | feed %s passes %s op %s | num %s | %s [%s]%s\n", line.c_str(), get("on").c_str(), get("hold").c_str(), get("end").c_str(), get("done").c_str(), get("d").c_str(), get("z").c_str(), get("xo").c_str(), get("xi").c_str(), get("zr").c_str(), get("zl").c_str(), get("pitch").c_str(), get("passes").c_str(), get("op").c_str(), get("num.text").c_str(), get("prompt").c_str(), get("promptKind").c_str(), get("alarm") == "null" ? "" : (" ALARM " + get("alarm")).c_str());
  }
}

int main(int argc, char** argv) {
  setvbuf(stdout, NULL, _IOLBF, 1 << 16);
  std::string file = "fw_scenarios.txt", only; int fuzz = 0;
  for (int i = 1; i < argc; i++) { std::string a = argv[i]; if (a == "-v") verbose = true; else if (a == "--trace") traceOut = true; else if (a == "-k") only = argv[++i]; else if (a == "--fuzz") fuzz = atoi(argv[++i]); else file = a; }
  std::vector<std::pair<std::string, std::vector<std::pair<int, std::string>>>> all;
  { FILE* f = fopen(file.c_str(), "r"); if (!f) { perror(file.c_str()); return 2; } char b[4096]; int n = 0; while (fgets(b, sizeof(b), f)) { n++; std::string l(b); while (!l.empty() && isspace((unsigned char) l.back())) l.pop_back(); if (l.empty() || l[0] == '#') continue; if (l.compare(0, 3, "== ") == 0) { all.push_back({l.substr(3), {}}); continue; } if (all.empty()) { printf("line %d before the first title\n", n); return 2; } all.back().second.push_back({n, l}); } fclose(f); }

  // power on: the KW screen is active, the Pi connects, the operator arms the Pilz and starts the spindle (first RESET arms, second runs)
  hostPrefs["h5.kwUi"] = "1"; hostPrefs["h5.v"] = "1"; hostPrefs["h5.mod"] = "4"; hostPrefs["h5.d"] = "1000"; hostPrefs["h5.sta"] = "1"; hostPrefs["h5.tp"] = "3";
  hostWsOut = [](int, const std::string& t) { if (t.compare(0, 9, "{\"t\":\"st\"") == 0) { status = t; if (t.size() > sizeof(kwStatusBuf) - 200) fail("the status is %d bytes long, the buffer %d", (int) t.size(), (int) sizeof(kwStatusBuf)); } else wsOut.push_back(t); };
  Serial1.onCmd = [](const std::string& c) { disp.cmd(c); };
  m.panel();
  setup();
  title = "power on"; ws("{\"t\":\"hello\"}"); step(8000);
  if (status.empty()) { puts("FAIL no status from the firmware"); return 1; }
  press(m.reset, 100); press(m.reset, 100); step(600);
  if (m.rpm < 300) { printf("FAIL the spindle does not run (%.0f rpm)\n", m.rpm); return 1; }

  int bad = 0, ran = 0, jobs = 0, maxJobs = (int) sysconf(_SC_NPROCESSORS_ONLN); if (verbose) maxJobs = 1;
  char tmp[] = "/tmp/fw_trace_XXXXXX"; if (traceOut && !mkdtemp(tmp)) return 1;     // every scenario writes its own file, joined at the end
  auto reap = [&] { int s; if (wait(&s) > 0) { jobs--; if (s) bad++; } };
  for (int seed = 0; seed < (fuzz ? fuzz : 1); seed++) for (auto& sc : all) {
    if (!only.empty() && sc.first.find(only) == std::string::npos) continue;
    ran++; fflush(stdout);
    while (jobs >= maxJobs) reap();
    pid_t p = fork();
    if (p == 0) {
      if (traceOut) freopen((std::string(tmp) + "/" + std::to_string(ran)).c_str(), "w", stdout);
      title = sc.first; if (verbose) printf("== %s\n", title.c_str());
      if (fuzz) { hostFuzz = true; hostRng.seed(seed * 7919 + 1); title += " (switches " + std::to_string(seed) + ")"; }
      command("go 60 5"); command("zero 60 5"); kwChuckSaid = true;      // the yellow "No chuck limit set" is said once: the old scenarios have heard it already
      for (auto& l : sc.second) { lineNo = l.first; command(l.second); if (failed && fuzz) break; }
      if (hostQueueFull) fail("a queue was full %d times", hostQueueFull);
      if (emergencyStop) fail("the ELS died with emergency stop %d", emergencyStop);
      fflush(stdout); _exit(failed);
    }
    jobs++;
  }
  while (jobs) reap();
  if (traceOut) {
    for (int i = 1; i <= ran; i++) { std::string n = std::string(tmp) + "/" + std::to_string(i); if (FILE* f = fopen(n.c_str(), "r")) { char b[8192]; size_t k; while ((k = fread(b, 1, sizeof(b), f)) > 0) fwrite(b, 1, k, stdout); fclose(f); unlink(n.c_str()); } }
    rmdir(tmp);
  }
  if (!traceOut) printf("%s: %d scenarios%s, %d bad\n", bad ? "FIRMWARE FAILED" : "firmware OK", ran, fuzz ? " with random task switches" : "", bad);
  return bad ? 1 : 0;
}
