// KW fork: polaczenie interfejsu KW (kw_ui.cpp) i protokolu v2 dla Raspberry Pi z firmware H5.
// Dolaczany w h5.ino przed setup(), wiec widzi wszystkie zmienne i funkcje firmware.
// Opis: kw/docs/interfejs.md.

#define KW_FW_VERSION "kw-20261222"
#define KW_PREF_UI "kwUi"
#define KW_PREF_XDIA "kwXDia"

enum { KW_SET_NUM = 305, KW_SELECT_PROG = 306, KW_UI_KW = 307 };

struct KwRawTouch { int16_t x, y; bool press; };
struct KwAction { int16_t code; bool press; };
struct KwOut { uint8_t num; char text[120]; };   // num 255 = wszyscy klienci v2

static KwUi kwUi;
static QueueHandle_t kwTouchQ = NULL;
static QueueHandle_t kwActionQ = NULL;
static SemaphoreHandle_t kwMutex = NULL;
static volatile bool kwActive = false;
static volatile bool kwNeedInit = true;
static volatile bool kwNeedClassic = false;
static bool kwWasUploading = false;
static unsigned long kwLastTick = 0;

// protokol v2
static volatile uint32_t kwV2Mask = 0;
static char kwStatusBuf[1500];
static volatile uint32_t kwStatusSeq = 0;
static uint32_t kwSentSeq = 0;
static unsigned long kwStatusAt = 0;
static uint32_t kwStatusHash = 0;
static KwOut kwOutQ[12];
static volatile int kwOutHead = 0, kwOutTail = 0;
static volatile unsigned long kwLastPing = 0;
static volatile int kwPiHeld = 0;
static volatile bool kwKbdToPi = false;
static volatile unsigned long kwKbdLast = 0;
static volatile long kwPendingNumRaw = 0;
static String kwSelectName = "";
static volatile bool kwSelectPending = false;

// cel prowadzenia (indeks 0 = X, 1 = Z), pozycja w krokach jak Axis.pos
static volatile bool kwGuideOn[2] = {false, false};
static volatile long kwGuideSteps[2] = {0, 0};
static volatile int kwGuideStop[2] = {0, 0};

class KwNextionSink : public KwUiSink {
 public:
  void cmd(const char* s) override {
    if (tftUploadActive) return;
    Serial1.print(s);
    Serial1.write(0xFF);
    Serial1.write(0xFF);
    Serial1.write(0xFF);
  }
};
static KwNextionSink kwSink;

bool kwUiActive() { return kwActive; }

// Po zatrzymaniu awaryjnym petla ekranu sie konczy: narysuj alarm jeszcze raz.
void kwUiFinal() {
  kwLastTick = 0;
  kwUiTick();
}

static void kwPushAction(int code, bool press) {
  if (!kwActionQ) return;
  KwAction a = {(int16_t)code, press};
  xQueueSend(kwActionQ, &a, 0);
}

static void kwSend(uint8_t num, const String& text) {
  if (!kwMutex) return;
  xSemaphoreTake(kwMutex, portMAX_DELAY);
  int next = (kwOutHead + 1) % 12;
  if (next != kwOutTail) {
    kwOutQ[kwOutHead].num = num;
    strncpy(kwOutQ[kwOutHead].text, text.c_str(), sizeof(kwOutQ[0].text) - 1);
    kwOutQ[kwOutHead].text[sizeof(kwOutQ[0].text) - 1] = 0;
    kwOutHead = next;
  }
  xSemaphoreGive(kwMutex);
}

static void kwReply(uint8_t num, long id, const char* err) {
  if (err) kwSend(num, String("{\"t\":\"err\",\"id\":") + id + ",\"msg\":\"" + err + "\"}");
  else kwSend(num, String("{\"t\":\"ok\",\"id\":") + id + "}");
}

void kwSetup() {
  kwTouchQ = xQueueCreate(16, sizeof(KwRawTouch));
  kwActionQ = xQueueCreate(24, sizeof(KwAction));
  kwMutex = xSemaphoreCreateMutex();
  Preferences pref;
  pref.begin(PREF_NAMESPACE, true);
  kwActive = pref.getBool(KW_PREF_UI, false);
  bool xDia = pref.getBool(KW_PREF_XDIA, true);
  pref.end();
  kwUi.begin(&kwSink, true);
  kwUi.setXDiameter(xDia);
  kwNeedInit = true;
}

static void kwSavePref(const char* key, bool value) {
  Preferences pref;
  pref.begin(PREF_NAMESPACE);
  pref.putBool(key, value);
  pref.end();
}

static void kwSetActive(bool on) {
  if (on == kwActive) return;
  kwSavePref(KW_PREF_UI, on);
  kwActive = on;
  if (on) kwNeedInit = true;
  else kwNeedClassic = true;
}

// ------------------------------------------------------------------ dotyk (sendxy)
bool kwNextionMessage(const uint8_t* buf, int len) {
  if (len < 9 || (buf[0] != 0x67 && buf[0] != 0x68)) return false;
  KwRawTouch t = {(int16_t)((buf[1] << 8) | buf[2]), (int16_t)((buf[3] << 8) | buf[4]), buf[5] != 0};
  if (kwTouchQ) xQueueSend(kwTouchQ, &t, 0);
  return true;
}

// ------------------------------------------------------------------ akcje (watek klawiatury)
static int kwFindProgram(const String& name) {
  File root = LittleFS.open("/");
  if (!root || !root.isDirectory()) return -1;
  int count = 0;
  File file = root.openNextFile();
  while (file) {
    String filename = file.name();
    file.close();
    if (filename.endsWith(".gcode")) {
      if (filename.substring(0, filename.length() - 6) == name) return count;
      count++;
    }
    file = root.openNextFile();
  }
  return -1;
}

void kwKeypadTick() {
  if (kwSelectPending && !nextModeFlag) {
    kwSelectPending = false;
    if (mode == MODE_GCODE && !isOn) {
      gcodeProgramCount = getGcodeProgramCount();
      int idx = kwFindProgram(kwSelectName);
      if (idx >= 0) {
        gcodeProgramIndex = idx;
        setupIndex = 1;
      }
    }
  }
  if (kwKbdToPi && millis() - kwKbdLast > 30000) kwKbdToPi = false;
}

bool kwReadAction(int* code, bool* press) {
  if (!kwActionQ) return false;
  KwAction a;
  while (xQueueReceive(kwActionQ, &a, 0) == pdTRUE) {
    if (a.code >= 300 && !a.press) continue;
    switch (a.code) {
      case KW_NUM_CANCEL: resetNumpad(); inNumpad = false; continue;
      case KW_UI_CLASSIC: kwSetActive(false); continue;
      case KW_UI_KW: kwSetActive(true); continue;
      case KW_XDIA_TOGGLE: kwSavePref(KW_PREF_XDIA, kwUi.xDiameter()); continue;
      case KW_GUIDE_CLEAR: kwGuideOn[0] = kwGuideOn[1] = false; continue;
      case KW_SET_NUM: {
        long raw = kwPendingNumRaw;
        int digits[8];
        int n = 0;
        do { digits[n++] = raw % 10; raw /= 10; } while (raw > 0 && n < 7);
        numpadIndex = 0;
        for (int i = n - 1; i >= 0; i--) numpadDigits[numpadIndex++] = digits[i];
        inNumpad = true;
        continue;
      }
      case KW_SELECT_PROG:
        if (!isOn) {
          if (mode != MODE_GCODE) setModeFromTask(MODE_GCODE);
          kwSelectPending = true;
        }
        continue;
    }
    if (a.code < 1 || a.code > 255) continue;
    *code = a.code;
    *press = a.press;
    return true;
  }
  return false;
}

bool kwKbdForward(int keyCode, bool isPress) {
  if (!kwKbdToPi || isOn) return false;
  const char* k = NULL;
  static char d[2] = {0, 0};
  if (keyCode >= B_0 && keyCode <= B_9) { d[0] = '0' + (keyCode - B_0); k = d; }
  else if (keyCode == B_BACKSPACE) k = "bksp";
  else if (keyCode == B_ON) k = "enter";
  if (!k) return false;
  kwKbdLast = millis();
  if (isPress) kwSend(255, String("{\"t\":\"key\",\"k\":\"") + k + "\"}");
  return true;
}

// ------------------------------------------------------------------ cel prowadzenia
static int kwAxisIndex(Axis* a) { return a == &x ? 0 : (a == &z ? 1 : -1); }

long kwGuideClamp(Axis* a, long posCopy, long delta) {
  int i = kwAxisIndex(a);
  if (i < 0 || !kwGuideOn[i] || delta == 0) return delta;
  long t = kwGuideSteps[i];
  int sign = delta > 0 ? 1 : -1;
  if (posCopy == t && kwGuideStop[i] == sign) return 0;   // stoi na celu, przycisk nadal wcisniety
  if ((posCopy < t && posCopy + delta >= t) || (posCopy > t && posCopy + delta <= t)) {
    kwGuideStop[i] = sign;
    beepFlag = true;
    return t - posCopy;
  }
  return delta;
}

void kwGuideIdle(Axis* a) {
  int i = kwAxisIndex(a);
  if (i >= 0) kwGuideStop[i] = 0;
}

// Nazwa biezacego programu: odczyt katalogu LittleFS tylko po zmianie indeksu albo liczby programow.
static String kwProgName() {
  static int idx = -2, cnt = -2;
  static String name = "";
  if (idx != gcodeProgramIndex || cnt != gcodeProgramCount) {
    idx = gcodeProgramIndex;
    cnt = gcodeProgramCount;
    name = getCurrentGcodeProgramName();
  }
  return name;
}

static const char* kwEstopText() {
  switch (emergencyStop) {
    case ESTOP_NONE: return NULL;
    case ESTOP_POS: return "pozycja poza zakresem maszyny";
    case ESTOP_MARK_ORIGIN: return "nie można ustawić zera";
    case ESTOP_ON_OFF: return "błąd włączania / wyłączania";
    case ESTOP_OFF_MANUAL_MOVE: return "wyłączenie w czasie ruchu ręcznego";
    default: return "zatrzymanie awaryjne ELS";
  }
}

// ------------------------------------------------------------------ komunikaty kreatora po polsku
static String kwPlural(long n, const char* one, const char* few, const char* many) {
  long d = n % 10, t = n % 100;
  const char* w = n == 1 ? one : ((d >= 2 && d <= 4 && (t < 12 || t > 14)) ? few : many);
  return String(n) + " " + w;
}

static String kwBuildPrompt(long numpadResult, bool spindleStopped, int pitchDir, int* kind, int* ctx, const char** numTarget) {
  *kind = KW_P_INFO;
  *ctx = KW_CTX_PITCH;
  *numTarget = "SKOK";
  String r = "";
  if (isPassMode() && setupIndex == 1) *numTarget = "PRZEJŚCIA";
  if ((mode == MODE_CONE && setupIndex == 1) || (mode == MODE_THREAD && setupIndex == 3)) *numTarget = "STOŻEK";

  if (mode != MODE_JOYSTICK && pitchDir != 0) {
    r = pitchDir > 0 ? "Skok +" : "Skok -";
  } else if (mode == MODE_GCODE) {
    if (isOn) {
      *ctx = KW_CTX_NONE;
      r = gcodeCommand.substring(0, 30);
    } else if (setupIndex == 1) {
      *ctx = KW_CTX_PROGRAM;
      *kind = KW_P_ASK;
      if (gcodeProgramCount == 0) { r = "Brak programów: wyślij z Pi"; *kind = KW_P_WARN; }
      else if (gcodeProgramIndex >= gcodeProgramCount) r = "Program usunięty";
      else r = kwProgName() + " (" + String(gcodeProgramIndex + 1) + " z " + String(gcodeProgramCount) + ")";
    } else if (setupIndex == 2) {
      *ctx = KW_CTX_NONE;
      if (spindleStopped) { r = "Włącz wrzeciono"; *kind = KW_P_WARN; }
      else { r = "Wrzeciono pracuje. Start?"; *kind = KW_P_ASK; }
    } else {
      r = "START: wybór programu";
    }
  } else if (isPassMode()) {
    bool missingZ = needZStops() && (z.leftStop == LONG_MAX || z.rightStop == LONG_MIN);
    bool missing = missingZ || x.leftStop == LONG_MAX || x.rightStop == LONG_MIN;
    if (!inNumpad && missing && !isOn) {
      r = needZStops() ? "Ustaw ograniczniki X i Z" : "Ustaw ograniczniki X";
      *kind = KW_P_WARN;
    } else if (!isOn && setupIndex == 1) {
      long p = numpadResult != 0 ? min((long)PASSES_MAX, numpadResult) : turnPasses;
      r = kwPlural(p, "przejście", "przejścia", "przejść") + "?";
      *kind = KW_P_ASK;
      *ctx = KW_CTX_PASSES;
    } else if (!isOn && setupIndex == 2) {
      *kind = KW_P_ASK;
      if (mode == MODE_FACE) { r = auxForward ? "Od prawej do lewej?" : "Od lewej do prawej?"; *ctx = KW_CTX_DIRECTION; }
      else if (mode == MODE_CUT) { r = dupr >= 0 ? "Skok > 0: zewnętrzne?" : "Skok < 0: wewnętrzne?"; *ctx = KW_CTX_PITCH; }
      else if (mode == MODE_THREAD) { r = auxForward ? "Gwint zewnętrzny?" : "Gwint wewnętrzny?"; *ctx = KW_CTX_STARTS; }
      else { r = auxForward ? "Zewnętrzne?" : "Wewnętrzne?"; *ctx = KW_CTX_DIRECTION; }
    } else if (mode == MODE_THREAD && !isOn && setupIndex == 3) {
      r = "Stożek " + String(numpadToConeRatio(), 5) + "?";
      *kind = KW_P_ASK;
    } else if (!isOn && setupIndex == getLastSetupIndex()) {
      long zOff = getPassModeZStart() - z.pos;
      long xOff = getPassModeXStart() - x.pos;
      r = "Najazd";
      if (zOff != 0) r += " Z" + printDeciMicrons(stepsToDu(&z, zOff), 2);
      if (xOff != 0) r += " X" + printDeciMicrons(stepsToDu(&x, xOff), 2);
      r += zOff == 0 && xOff == 0 ? " gotowy. Start?" : ", start?";
      *kind = KW_P_ASK;
    } else if (mode == MODE_SLOT && isOn && dupr == 0 && !inNumpad) {
      r = "Ustaw skok";
      *kind = KW_P_WARN;
    } else if (isOn) {
      r = "Przejście " + String(opIndex) + " z " + String(max(opIndex, long(turnPasses * starts)));
    } else {
      r = "START: ustawienia trybu";
    }
  } else if (mode == MODE_CONE) {
    if (!isOn && setupIndex == 1) { r = "Stożek " + (numpadResult != 0 ? String(numpadToConeRatio(), 5) : printNoTrailing0(coneRatio)) + "?"; *kind = KW_P_ASK; }
    else if (!isOn && setupIndex == 2) { r = auxForward ? "Zewnętrzny?" : "Wewnętrzny?"; *kind = KW_P_ASK; *ctx = KW_CTX_DIRECTION; }
    else if (!isOn && setupIndex == 3) { r = "Start?"; *kind = KW_P_ASK; }
    else if (isOn) r = "Stożek " + printNoTrailing0(coneRatio);
    else r = "START: ustawienia stożka";
  } else if (mode == MODE_JOYSTICK && !inNumpad) {
    if (!JOYSTICK_ENABLED) { r = "Joystick wyłączony"; *kind = KW_P_WARN; }
    else if (!joystickAvailable) { r = "Joystick niepodłączony"; *kind = KW_P_WARN; }
    else if (dupr == 0) { r = "Ustaw skok"; *kind = KW_P_WARN; }
    else r = isOn ? "Posuw joystickiem włączony" : "Posuw wyłączony";
  }
  if (r == "" && millis() - wifiStatusMillis < 7000) r = wifiStatus;
  if (kwKbdToPi) { *kind = KW_P_PI; if (r == "") r = "Wpisywanie na ekranie Pi"; }
  return r;
}

// ------------------------------------------------------------------ status i rysowanie (watek ekranu)
static void kwAxisView(Axis* a, int gi, KwAxisView* v) {
  v->active = a->active;
  v->enabled = !a->disabled;
  v->posDu = getAxisPosDu(a);
  v->hasStopA = a->leftStop != LONG_MAX;
  v->hasStopB = a->rightStop != LONG_MIN;
  v->stopADu = v->hasStopA ? stepsToDu(a, a->leftStop + a->originPos) : 0;
  v->stopBDu = v->hasStopB ? stepsToDu(a, a->rightStop + a->originPos) : 0;
  v->hasGuide = gi >= 0 && kwGuideOn[gi];
  v->guideDu = v->hasGuide ? stepsToDu(a, kwGuideSteps[gi] + a->originPos) : 0;
}

static void kwJsonStr(String* o, const char* key, const String& v) {
  *o += "\"";
  *o += key;
  *o += "\":\"";
  for (unsigned int i = 0; i < v.length(); i++) {
    char c = v.charAt(i);
    if (c == '"' || c == '\\') { *o += '\\'; *o += c; }
    else if ((uint8_t)c >= 32) *o += c;
  }
  *o += "\",";
}

static void kwJsonAxis(String* o, const char* key, const KwAxisView& v) {
  char b[220];
  char sa[24] = "null", sb[24] = "null";
  if (v.hasStopA) snprintf(sa, sizeof(sa), "%.4f", v.stopADu / 10000.0);
  if (v.hasStopB) snprintf(sb, sizeof(sb), "%.4f", v.stopBDu / 10000.0);
  snprintf(b, sizeof(b), "\"%s\":{\"pos\":%.4f,\"act\":%s,\"ena\":%s,\"stopA\":%s,\"stopB\":%s,\"scale\":null},", key,
           v.posDu / 10000.0, v.active ? "true" : "false", v.enabled ? "true" : "false", sa, sb);
  *o += b;
}

void kwUiTick() {
  if (tftUploadActive) { kwWasUploading = true; return; }
  if (kwWasUploading) { kwWasUploading = false; kwNeedInit = true; }
  unsigned long now = millis();
  if (now - kwLastTick < 40) return;
  kwLastTick = now;

  KwRawTouch t;
  while (kwTouchQ && xQueueReceive(kwTouchQ, &t, 0) == pdTRUE) {
    if (!kwActive) continue;
    KwTouch r = kwUi.touch(t.x, t.y, t.press);
    if (r.code) kwPushAction(r.code, r.press);
  }

  // stan
  static String prompt, gname, gcmd, ip;
  KwUiState s;
  memset(&s, 0, sizeof(s));
  int rpm = getApproxRpm();
  bool spindleStopped = micros() > spindleEncTime + 100000;
  long numpadResult = getNumpadResult();
  int kind, ctx;
  const char* numTarget;
  prompt = kwBuildPrompt(numpadResult, spindleStopped, getJoystickPitchStatusDirection(), &kind, &ctx, &numTarget);
  s.mode = mode; s.on = isOn; s.sync = spindlePosSync; s.measure = measure; s.duprDu = dupr; s.starts = starts;
  s.stepDu = moveStep; s.rpm = rpm;
  s.angleDeg = spindleModulo(spindlePos) * 360 / ENCODER_STEPS_FLOAT;
  s.turns = (float) abs(spindlePos) / ENCODER_STEPS_INT;
  kwAxisView(&x, 0, &s.x);
  kwAxisView(&z, 1, &s.z);
  s.setupIndex = setupIndex; s.lastSetupIndex = getLastSetupIndex(); s.ctx = ctx;
  s.numActive = inNumpad; s.numRaw = numpadResult; s.numDu = numpadToDeciMicrons(); s.numTarget = numTarget;
  s.prompt = prompt.c_str(); s.promptKind = kind;
  if (mode == MODE_GCODE && (isOn || setupIndex > 0)) {
    gname = isOn || setupIndex == 1 ? kwProgName() : String("");
    gcmd = isOn ? gcodeCommand.substring(0, 30) : String("");
    s.gcodeName = gname.c_str();
    s.gcodeCmd = gcmd.c_str();
  }
  s.piConnected = kwV2Mask != 0;
  s.kbdToPi = kwKbdToPi;
  ip = wifiIpAddress;
  s.ip = ip.c_str();
  s.fw = KW_FW_VERSION;
  s.alarm = kwEstopText();

  if (kwNeedClassic) {
    kwNeedClassic = false;
    toScreen("sendxy=0");
    toScreen("page 0");
    lcdHashLine0 = lcdHashLine1 = lcdHashLine2 = lcdHashLine3 = LCD_HASH_INITIAL;
  }
  if (kwActive) {
    if (kwNeedInit) {
      kwNeedInit = false;
      toScreen("page 0");
      toScreen("vis 255,0");
      toScreen("sendxy=1");
      toScreen("thsp=0");
      kwUi.forceRedraw();
    }
    kwUi.render(s);
  }

  // status JSON dla Pi
  if (kwV2Mask == 0) return;
  String o = "";
  o.reserve(1100);
  o += "{\"t\":\"st\",";
  char b[320];
  snprintf(b, sizeof(b), "\"on\":%s,\"sync\":%d,\"mode\":%d,\"measure\":%d,\"pitch\":%.5f,\"starts\":%d,\"step\":%.5f,"
           "\"rpm\":%d,\"angle\":%.2f,\"turns\":%.2f,", isOn ? "true" : "false", spindlePosSync, mode, measure,
           dupr / 10000.0, starts, moveStep / 10000.0, rpm, s.angleDeg, s.turns);
  o += b;
  kwJsonStr(&o, "modeName", kwModeName(mode));
  kwJsonAxis(&o, "x", s.x);
  kwJsonAxis(&o, "z", s.z);
  snprintf(b, sizeof(b), "\"y\":null,\"setup\":%ld,\"lastSetup\":%d,\"passes\":%d,\"op\":%ld,\"aux\":%s,\"cone\":%.5f,"
           "\"num\":{\"active\":%s,\"raw\":%ld,\"value\":%.4f},\"promptKind\":%d,\"ctx\":%d,", (long)setupIndex,
           s.lastSetupIndex, turnPasses, (long)opIndex, auxForward ? "true" : "false", coneRatio, inNumpad ? "true" : "false",
           numpadResult, s.numDu / 10000.0, kind, ctx);
  o += b;
  kwJsonStr(&o, "prompt", prompt);
  if (mode == MODE_GCODE) {
    int len = gcodeProgram.length();
    snprintf(b, sizeof(b), "\"gc\":{\"index\":%d,\"count\":%d,\"progress\":%.3f,", gcodeProgramIndex, gcodeProgramCount,
             isOn && len > 0 ? (float) gcodeProgramCharIndex / len : 0.0);
    o += b;
    kwJsonStr(&o, "prog", gname);
    String c = isOn ? gcodeCommand.substring(0, 40) : String("");
    kwJsonStr(&o, "cmd", c);
    o.remove(o.length() - 1);
    o += "},";
  } else {
    o += "\"gc\":null,";
  }
  if (kwGuideOn[0] || kwGuideOn[1]) {
    int gi = kwGuideOn[0] ? 0 : 1;
    const KwAxisView& v = gi == 0 ? s.x : s.z;
    snprintf(b, sizeof(b), "\"guide\":{\"axis\":\"%s\",\"target\":%.4f,\"dist\":%.4f},", gi == 0 ? "x" : "z",
             v.guideDu / 10000.0, (v.guideDu - v.posDu) / 10000.0);
    o += b;
  } else {
    o += "\"guide\":null,";
  }
  snprintf(b, sizeof(b), "\"kbd\":\"%s\",\"estop\":%d,\"ui\":\"%s\",\"fw\":\"%s\",", kwKbdToPi ? "pi" : "els", emergencyStop,
           kwActive ? "kw" : "classic", KW_FW_VERSION);
  o += b;
  kwJsonStr(&o, "ip", ip);
  uint32_t h = 2166136261u;
  for (unsigned int i = 0; i < o.length(); i++) { h ^= (uint8_t)o.charAt(i); h *= 16777619u; }
  if (h == kwStatusHash && now - kwStatusAt < 1000) return;
  kwStatusHash = h;
  kwStatusAt = now;
  static uint32_t seq = 0;
  o += "\"seq\":";
  o += String(++seq);
  o += "}";
  if (o.length() >= sizeof(kwStatusBuf)) return;
  xSemaphoreTake(kwMutex, portMAX_DELAY);
  memcpy(kwStatusBuf, o.c_str(), o.length() + 1);
  kwStatusSeq = seq;
  xSemaphoreGive(kwMutex);
}

// ------------------------------------------------------------------ protokol v2: komendy (watek WiFi)
struct KwJson {
  String t, name, gcode, axis, screen;
  double code = 0, value = 0, dia = 0, pos = 0, raw = 0;
  long id = 0;
  bool press = true, capture = false, hasValue = false, hasDia = false, hasPos = false, hasRaw = false, axisNull = false;
  bool hasCapture = false;
};

static void kwSkipWs(const char*& p, const char* e) { while (p < e && (*p == ' ' || *p == '\n' || *p == '\r' || *p == '\t')) p++; }

static bool kwParseStr(const char*& p, const char* e, String* out) {
  if (p >= e || *p != '"') return false;
  p++;
  while (p < e && *p != '"') {
    char c = *p++;
    if (c == '\\' && p < e) {
      char n = *p++;
      if (n == 'n') c = '\n';
      else if (n == 't') c = '\t';
      else if (n == 'r') c = '\r';
      else if (n == 'u') { p += 4; c = '?'; }
      else c = n;
    }
    if (out) *out += c;
  }
  if (p >= e) return false;
  p++;
  return true;
}

static bool kwParseJson(const char* p, const char* e, KwJson* j) {
  kwSkipWs(p, e);
  if (p >= e || *p != '{') return false;
  p++;
  while (true) {
    kwSkipWs(p, e);
    if (p < e && *p == '}') return true;
    String key;
    if (!kwParseStr(p, e, &key)) return false;
    kwSkipWs(p, e);
    if (p >= e || *p != ':') return false;
    p++;
    kwSkipWs(p, e);
    if (p >= e) return false;
    if (*p == '"') {
      String v;
      if (!kwParseStr(p, e, &v)) return false;
      if (key == "t") j->t = v;
      else if (key == "name") j->name = v;
      else if (key == "gcode") j->gcode = v;
      else if (key == "axis") j->axis = v;
      else if (key == "screen") j->screen = v;
    } else if (*p == 't' || *p == 'f') {
      bool v = *p == 't';
      p += v ? 4 : 5;
      if (key == "press") j->press = v;
      else if (key == "capture") { j->capture = v; j->hasCapture = true; }
    } else if (*p == 'n') {
      p += 4;
      if (key == "axis") j->axisNull = true;
    } else {
      char* end;
      double v = strtod(p, &end);
      if (end == p) return false;
      p = end;
      if (key == "code") j->code = v;
      else if (key == "id") j->id = (long) v;
      else if (key == "value") { j->value = v; j->hasValue = true; }
      else if (key == "raw") { j->raw = v; j->hasRaw = true; }
      else if (key == "dia") { j->dia = v; j->hasDia = true; }
      else if (key == "pos") { j->pos = v; j->hasPos = true; }
    }
    kwSkipWs(p, e);
    if (p < e && *p == ',') { p++; continue; }
    if (p < e && *p == '}') return true;
    return false;
  }
}

static bool kwValidName(const String& n) {
  if (n.length() < 2 || n.length() > 40) return false;
  for (unsigned int i = 0; i < n.length(); i++) {
    char c = n.charAt(i);
    if (!isalnum((unsigned char)c) && c != '-' && c != '_') return false;
  }
  return true;
}

bool kwHandleWsText(uint8_t num, uint8_t* payload, size_t length) {
  const char* p = (const char*) payload;
  const char* e = p + length;
  kwSkipWs(p, e);
  if (p >= e || *p != '{') return false;
  KwJson j;
  if (!kwParseJson(p, e, &j)) { kwReply(num, 0, "zly JSON"); return true; }
  kwLastPing = millis();
  if (j.t == "hello") {
    if (num < 32) kwV2Mask |= (1u << num);
    kwStatusHash = 0;
    kwSend(num, String("{\"t\":\"hello\",\"v\":2,\"fw\":\"") + KW_FW_VERSION + "\"}");
  } else if (j.t == "ping") {
    // tylko odswiezenie kwLastPing
  } else if (j.t == "act") {
    int code = (int) j.code;
    if (code < 1 || code > 255) kwReply(num, j.id, "kod akcji 1..255");
    else if (code == B_ON) kwReply(num, j.id, "start tylko na maszynie");
    else {
      kwPushAction(code, j.press);
      kwPiHeld = j.press ? code : 0;
      kwReply(num, j.id, NULL);
    }
  } else if (j.t == "stop") {
    kwPushAction(B_OFF, true);
    kwPushAction(B_OFF, false);
    kwReply(num, j.id, NULL);
  } else if (j.t == "num") {
    long raw;
    if (j.hasRaw) raw = (long) (j.raw + 0.5);
    else if (measure == MEASURE_METRIC) raw = (long) (fabs(j.value) * 1000 + 0.5);
    else if (measure == MEASURE_INCH) raw = (long) (fabs(j.value) * 10000 + 0.5);
    else raw = (long) (fabs(j.value) + 0.5);
    if (isOn) kwReply(num, j.id, "tryb wlaczony");
    else if (raw <= 0 || raw > 9999999) kwReply(num, j.id, "liczba poza zakresem");
    else { kwPendingNumRaw = raw; kwPushAction(KW_SET_NUM, true); kwReply(num, j.id, NULL); }
  } else if (j.t == "prog") {
    if (!kwValidName(j.name)) kwReply(num, j.id, "nazwa: 2-40 znakow a-z 0-9 - _");
    else if (mode == MODE_GCODE && isOn) kwReply(num, j.id, "program w toku");
    else {
      gcodeSaveName = j.name;
      gcodeSaveValue = j.gcode;
      kwReply(num, j.id, saveGcode() ? NULL : "zapis nieudany");
    }
  } else if (j.t == "select") {
    if (isOn) kwReply(num, j.id, "tryb wlaczony");
    else if (!kwValidName(j.name)) kwReply(num, j.id, "zla nazwa");
    else { kwSelectName = j.name; kwPushAction(KW_SELECT_PROG, true); kwReply(num, j.id, NULL); }
  } else if (j.t == "guide") {
    if (j.axisNull || j.axis == "") {
      kwGuideOn[0] = kwGuideOn[1] = false;
      kwReply(num, j.id, NULL);
    } else if (isOn) {
      kwReply(num, j.id, "tryb wlaczony");
    } else if (j.axis == "x" && (j.hasDia || j.hasPos)) {
      long du;
      if (j.hasDia) {
        long cur = getAxisPosDu(&x);
        du = (long) (fabs(j.dia) / 2 * 10000 + 0.5);
        if (cur <= 0) du = -du;
      } else {
        du = (long) (j.pos * 10000 + (j.pos >= 0 ? 0.5 : -0.5));
      }
      kwGuideSteps[0] = duToSteps(&x, du) - x.originPos;
      kwGuideOn[1] = false;
      kwGuideStop[0] = 0;
      kwGuideOn[0] = true;
      kwReply(num, j.id, NULL);
    } else if (j.axis == "z" && j.hasPos) {
      long du = (long) (j.pos * 10000 + (j.pos >= 0 ? 0.5 : -0.5));
      kwGuideSteps[1] = duToSteps(&z, du) - z.originPos;
      kwGuideOn[0] = false;
      kwGuideStop[1] = 0;
      kwGuideOn[1] = true;
      kwReply(num, j.id, NULL);
    } else {
      kwReply(num, j.id, "guide: axis x (dia|pos) albo z (pos)");
    }
  } else if (j.t == "kbd") {
    if (j.capture && isOn) kwReply(num, j.id, "tryb wlaczony");
    else { kwKbdToPi = j.capture; kwKbdLast = millis(); kwReply(num, j.id, NULL); }
  } else if (j.t == "ui") {
    kwPushAction(j.screen == "classic" ? KW_UI_CLASSIC : KW_UI_KW, true);
    kwReply(num, j.id, NULL);
  } else {
    kwReply(num, j.id, "nieznana komenda");
  }
  return true;
}

void kwWsConnected(uint8_t num, bool connected) {
  if (connected || num >= 32) return;
  kwV2Mask &= ~(1u << num);
  if (kwV2Mask == 0) {
    if (kwPiHeld) { kwPushAction(kwPiHeld, false); kwPiHeld = 0; }
    kwKbdToPi = false;
  }
}

void kwWifiLoop() {
  if (!kwMutex) return;
  // utrata Pi: zwolnij przytrzymana akcje i klawiature
  if (kwV2Mask != 0 && millis() - kwLastPing > 3000 && (kwPiHeld || kwKbdToPi)) {
    if (kwPiHeld) { kwPushAction(kwPiHeld, false); kwPiHeld = 0; }
    kwKbdToPi = false;
  }
  if (kwV2Mask != 0 && kwStatusSeq != kwSentSeq) {
    static char buf[sizeof(kwStatusBuf)];
    xSemaphoreTake(kwMutex, portMAX_DELAY);
    memcpy(buf, kwStatusBuf, sizeof(buf));
    kwSentSeq = kwStatusSeq;
    xSemaphoreGive(kwMutex);
    for (uint8_t n = 0; n < 32; n++) {
      if (kwV2Mask & (1u << n)) webSocket.sendTXT(n, buf);
    }
  }
  while (true) {
    KwOut m;
    xSemaphoreTake(kwMutex, portMAX_DELAY);
    bool have = kwOutTail != kwOutHead;
    if (have) { m = kwOutQ[kwOutTail]; kwOutTail = (kwOutTail + 1) % 12; }
    xSemaphoreGive(kwMutex);
    if (!have) break;
    if (m.num == 255) {
      for (uint8_t n = 0; n < 32; n++) if (kwV2Mask & (1u << n)) webSocket.sendTXT(n, m.text);
    } else {
      webSocket.sendTXT(m.num, m.text);
    }
  }
}

// /kw?ui=kw|classic : przelaczenie ekranu Nextion z przegladarki (np. po wgraniu kw.tft)
void kwRegisterRoutes() {
  server.on("/kw", HTTP_GET, []() {
    if (server.hasArg("ui")) kwPushAction(server.arg("ui") == "classic" ? KW_UI_CLASSIC : KW_UI_KW, true);
    server.send(200, "text/plain", String("KW UI: ") + (kwActive ? "kw" : "classic") + ", fw " + KW_FW_VERSION + "\n");
  });
}
