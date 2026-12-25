// KW fork: linialy X i Z. Dolaczany w kw_glue.h.
// Linial (kwadratura, 5 V przez AM26LV32 na KW-IO) liczy w PCNT na miejscu nieuzywanego pokretla osi. Miejsce suportu z linialu:
//   S = zero + impulsy / (impulsy na mm), miejsce silnika: P = pos + kwFrame; oba w krokach maszyny, wiec nie ruszaja ich zera.
// Linial NIGDY nie zamyka petli: pozycja z niego trafia do pos, motorPos i posGlobal naraz, wiec nie powstaje z tego zaden krok.
//   os puszczona (silnik wylaczony, E-STOP, alarm, luzna w MANUAL): P = S caly czas, krokow nie ma;
//   os stoi pod napedem: P zostaje, dopoki S nie odejdzie dalej niz luz (0,4 granicy). Dalej to juz reka (odpieta nakretka): P = S;
//   os jedzie: P liczy silnik, a S tylko pilnuje: roznica ponad granice zatrzymuje wszystko.
// Dlatego luz sruby niczego nie rozhusta i nie przesuwa nitki gwintu, a przejecie osi zaczyna sie zawsze z P = S.
#pragma once

#define KW_PREF_SC_ON(i) (i ? "kwScOnZ" : "kwScOnX")
#define KW_PREF_SC_MM(i) (i ? "kwScMmZ" : "kwScMmX")
#define KW_PREF_SC_REV(i) (i ? "kwScRvZ" : "kwScRvX")
#define KW_PREF_SC_SEP "kwScSep"
#define KW_PREF_SC_LIM "kwScLim"
#define KW_PREF_SC_WAIT "kwScWait"
#define KW_PREF_SC_NUT "kwScNut"
#define KW_SCALE_REST_MS 300            // tyle po ostatnim kroku silnika suport moze jeszcze dojezdzac
#define KW_SCALE_FREE_MS 500            // MANUAL z osobnym X_EN / Z_EN: tyle po ruchu serwo puszcza

struct KwScale {
  volatile bool on = false;             // jest zamontowany
  bool rev = false;                     // liczy w druga strone
  float perMm = 200;                    // impulsow (4 zbocza) na mm ruchu suportu: 200 = 5 um
  pcnt_unit_handle_t unit = nullptr;
  volatile bool fresh = true;           // nastepny odczyt zaczyna w miejscu silnika
  int count = 0;
  int64_t total = 0;
  double zero = 0;                      // miejsce przy total = 0
  bool moved = false, bad = false;      // moved: os stoi, a suport przesunieto reka; bad: ten ruch juz zatrzymany
  volatile unsigned long wantAt = 0;    // ostatnio ktos potrzebowal osi pod napedem
  unsigned long ranAt = 0, heldAt = 0;
};
static KwScale kwScale[2];              // 0 X, 1 Z
static volatile bool kwScaleSep = false;           // osobne X_EN / Z_EN (piny ENA na H5); false = wspolny AX_EN, w MANUAL trzymaja obie osie
static volatile long kwScaleLimDu = 5000;          // najwieksza roznica silnika i linialu w ruchu
static volatile int kwScaleWait = 200;             // ms od wlaczenia serwa do pierwszego kroku
static volatile bool kwScaleNut = false;           // "uzywam half nut": w MANUAL posuw i gwint Z jada przy zapietej i odpietej nakretce, sruba kreci sie dalej, miejsce Z z linialu
static char kwScaleErr[72] = "";                   // dlaczego stanelo; zostaje do nastepnej czynnosci operatora

static bool kwManual();
static bool kwManThreadKept();
static bool kwNutRun();
static Axis* kwScaleAxis(int i) { return i ? &z : &x; }
static long kwPlace(Axis* a) { return a->pos + kwFrame(a); }
static bool kwScaleOn(Axis* a) { return a != &y && kwScale[a == &z].on; }
static double kwScalePerMm(Axis* a) { return a->motorSteps * 10000.0 / a->screwPitch; }     // krokow silnika na mm
static long kwScaleAt(int i) { KwScale& s = kwScale[i]; return lround(s.zero + (s.rev ? -1.0 : 1.0) * s.total / s.perMm * kwScalePerMm(kwScaleAxis(i))); }
long kwScaleDu(Axis* a) { return stepsToDu(a, kwScaleAt(a == &z) - kwFrame(a) + a->originPos); }    // jak pozycja na ekranie

// Oba kanaly licznika: x4. false = nie ma wolnego licznika (bez KW-IO pokretla juz go maja: po wlaczeniu zasilania)
static bool kwScaleCount(int i) {
  static const int pins[2][2] = {{39, 40}, {9, 12}};
  KwScale& s = kwScale[i];
  if (s.unit) return true;
  int A = pins[i][0], B = pins[i][1];
  pinMode(A, INPUT_PULLUP); pinMode(B, INPUT_PULLUP);
  pcnt_unit_config_t uc = {};
  uc.low_limit = -PCNT_LIM; uc.high_limit = PCNT_LIM;
  pcnt_unit_handle_t u = nullptr;
  if (pcnt_new_unit(&uc, &u) != 0) return false;
  pcnt_glitch_filter_config_t fc = {};
  fc.max_glitch_ns = ((uint64_t) ENCODER_FILTER * 1000000000ULL + APB_CLK_FREQ - 1) / APB_CLK_FREQ;
  ESP_ERROR_CHECK(pcnt_unit_set_glitch_filter(u, &fc));
  for (int k = 0; k < 2; k++) {
    pcnt_chan_config_t cc = {};
    cc.edge_gpio_num = k ? B : A; cc.level_gpio_num = k ? A : B;
    pcnt_channel_handle_t c = nullptr;
    ESP_ERROR_CHECK(pcnt_new_channel(u, &cc, &c));
    ESP_ERROR_CHECK(pcnt_channel_set_edge_action(c, k ? PCNT_CHANNEL_EDGE_ACTION_DECREASE : PCNT_CHANNEL_EDGE_ACTION_INCREASE, k ? PCNT_CHANNEL_EDGE_ACTION_INCREASE : PCNT_CHANNEL_EDGE_ACTION_DECREASE));
    ESP_ERROR_CHECK(pcnt_channel_set_level_action(c, PCNT_CHANNEL_LEVEL_ACTION_KEEP, PCNT_CHANNEL_LEVEL_ACTION_INVERSE));
  }
  ESP_ERROR_CHECK(pcnt_unit_enable(u));
  ESP_ERROR_CHECK(pcnt_unit_clear_count(u));
  ESP_ERROR_CHECK(pcnt_unit_start(u));
  s.count = 0; s.fresh = true;
  s.unit = u;
  return true;
}
// taskAttachInterrupts(): true = licznik pokretla tej osi zajmuje linial
bool kwScaleStart(Axis* a) { int i = a == &z; if (!kwScale[i].on) return false; if (!kwScaleCount(i)) kwScale[i].on = false; return kwScale[i].on; }

static void kwScaleLoad(Preferences& pref) {
  for (int i = 0; i < 2; i++) {
    KwScale& s = kwScale[i];
    s.on = pref.getBool(KW_PREF_SC_ON(i), false); s.rev = pref.getBool(KW_PREF_SC_REV(i), false);
    float v = pref.getFloat(KW_PREF_SC_MM(i), 200);
    s.perMm = v >= 10 && v <= 5000 ? v : 200;
  }
  kwScaleSep = pref.getBool(KW_PREF_SC_SEP, false);
  kwScaleLimDu = min(50000L, max(2000L, pref.getLong(KW_PREF_SC_LIM, 5000)));
  kwScaleWait = min(2000, max(0, (int) pref.getInt(KW_PREF_SC_WAIT, 200)));
  kwScaleNut = pref.getBool(KW_PREF_SC_NUT, false);
}
// Ustawienia: wartosci ponizej 0 bez zmian. Zwraca tekst odmowy albo NULL
static const char* kwScaleSet(int i, int on, float perMm, int rev) {
  KwScale& s = kwScale[i];
  if (perMm > 0 && (perMm < 10 || perMm > 5000)) return "Scale: 10 to 5000 counts per mm";
  if (on > 0 && !s.on && !kwScaleCount(i)) return "No free counter: switch the ELS off and on";
  Preferences pref; pref.begin(PREF_NAMESPACE);
  if (perMm > 0) pref.putFloat(KW_PREF_SC_MM(i), perMm);
  if (rev >= 0) pref.putBool(KW_PREF_SC_REV(i), rev);
  if (on >= 0) pref.putBool(KW_PREF_SC_ON(i), on);
  pref.end();
  if (on == 0) s.on = false;
  if (perMm > 0) s.perMm = perMm;
  if (rev >= 0) s.rev = rev;
  s.fresh = true;                       // stare impulsy maja stara miare
  if (on > 0) s.on = true;
  return NULL;
}
static const char* kwScaleSetAll(int sep, long limDu, int wait, int nut = -1) {
  if (limDu >= 0 && (limDu < 2000 || limDu > 50000)) return "Scale limit: 0.2 to 5 mm";
  if (wait > 2000) return "Servo wait: 0 to 2000 ms";
  Preferences pref; pref.begin(PREF_NAMESPACE);
  if (sep >= 0) { kwScaleSep = sep; pref.putBool(KW_PREF_SC_SEP, sep); }
  if (limDu >= 0) { kwScaleLimDu = limDu; pref.putLong(KW_PREF_SC_LIM, limDu); }
  if (wait >= 0) { kwScaleWait = wait; pref.putInt(KW_PREF_SC_WAIT, wait); }
  if (nut >= 0) { kwScaleNut = nut; pref.putBool(KW_PREF_SC_NUT, nut); }
  pref.end();
  return NULL;
}
bool kwAxesOn() { return !(kwScale[0].on && kwScale[1].on && x.disabled && z.disabled); }     // AX_EN: wspolny, puszcza dopiero obie naraz

static bool kwScaleRuns(Axis* a) {      // praca prowadzi te os
  if (!isOn || mode == MODE_TAP) return false;
  if (isGearboxMode()) return a == getPitchAxis();
  if (mode == MODE_ASYNC || mode == MODE_Y) return a == getAsyncAxis();
  return true;
}
static void kwScaleFollow(Axis* a, long to) {     // os jest tam, gdzie suport: tylko liczby, ani jednego kroku
  if (to == kwPlace(a) || xSemaphoreTake(a->mutex, 1) != pdTRUE) return;
  long d = to - kwPlace(a);
  a->pos += d; a->motorPos += d; a->posGlobal += d;
  if (a->pendingPos != 0) a->pendingPos -= d;     // cel ruchu, ktory czeka na serwo, zostaje w miejscu
  xSemaphoreGive(a->mutex);
}
static void kwScaleHalt(Axis* a, const char* text) {
  if (a->movingManually) kwJogStopped = true;
  snprintf(kwScaleErr, sizeof(kwScaleErr), "%s", text);
  if (isOn) {
    if (mode == MODE_GCODE) snprintf(kwErrText, sizeof(kwErrText), "%s", text);
    kwEndNext = KW_END_ERROR;
    setIsOnFromTask(false);
  }
  beepFlag = true;
}
// loop(), pod motionMutex, przed krokami
void kwScaleTick() {
  static unsigned long last = 0;
  unsigned long now = millis();
  if (now == last || (!kwScale[0].on && !kwScale[1].on && !x.kwFree && !z.kwFree)) return;
  last = now;
  bool dead = kwIoBlocked();
  for (int i = 0; i < 2; i++) {
    KwScale& s = kwScale[i];
    Axis* a = kwScaleAxis(i);
    if (!s.on || !s.unit) { a->kwFree = false; continue; }
    int count;
    pcnt_unit_get_count(s.unit, &count);
    int delta = count - s.count;        // licznik sam przechodzi z +-PCNT_LIM na 0
    if (delta > PCNT_LIM / 2) delta -= PCNT_LIM; else if (delta < -PCNT_LIM / 2) delta += PCNT_LIM;
    s.count = count;
    s.total += delta;
    if (s.fresh) { s.fresh = false; s.total = 0; s.zero = kwPlace(a); s.moved = s.bad = false; }
    bool run = kwScaleRuns(a), busy = run || a->movingManually || a->pendingPos != 0;
    if (busy) s.wantAt = now;
    bool loose = kwScaleSep && !busy && kwManual() && now - s.wantAt >= KW_SCALE_FREE_MS && !(i && kwManThreadKept());
    if (a->disabled || dead || loose) {
      a->kwFree = true; s.heldAt = now;
      if (!loose) a->pendingPos = 0;
      if (run && a->disabled && !s.bad) { s.bad = true; kwScaleHalt(a, i ? "Stopped: the Z motor is off" : "Stopped: the X motor is off"); }
    }
    digitalWrite(a->ena, (!a->disabled && !loose && (!a->needsRest || a->stepperEnableCounter > 0)) ^ a->invertEnable ? HIGH : LOW);
    long to = kwScaleAt(i), off = to - kwPlace(a);
    if (a->kwFree) {
      kwScaleFollow(a, to);
      s.moved = false; s.ranAt = now;
      if (now - s.heldAt >= (unsigned long) kwScaleWait) a->kwFree = false;      // serwo juz trzyma, P = S
    } else if (busy) {
      s.moved = false; s.ranAt = now;
      if (!s.bad && !(i && kwNutRun()) && labs(stepsToDu(a, off)) > kwScaleLimDu) {      // half nut: w posuwie Z odpieta nakretka jest zamierzona, miejsce z linialu
        s.bad = true;
        if (kwLimHas(2) && !i || i && (kwLimHas(0) || kwLimHas(1))) kwLimitsOk = false;
        char t[72], n[16];
        double v = labs(stepsToDu(a, off)) * (i ? 1 : 2) / (measure == MEASURE_INCH ? 254000.0 : 10000.0);
        snprintf(n, sizeof(n), measure == MEASURE_INCH ? "%.3f in" : "%.1f mm", v);
        snprintf(t, sizeof(t), i ? "Z stopped: %s off its scale. Half nut open?" : "X stopped: Ø %s off its scale. Did it slip?", n);
        kwScaleHalt(a, t);
      }
      if (s.bad) { x.pendingPos = 0; z.pendingPos = 0; }
    } else if (now - s.ranAt >= KW_SCALE_REST_MS && (s.moved || labs(stepsToDu(a, off)) > kwScaleLimDu * 2 / 5)) {
      s.moved = true;
      kwScaleFollow(a, to);
    }
    if (!busy && !kwJogStopped) s.bad = false;
  }
}
// Ktos chce ruszyc os z linialem: wlacz serwo i poczekaj, az trzyma. held: przycisk joysticka, puszczony w tym czasie = juz nie chce
bool kwAxisTake(Axis* a, const bool* held) {
  if (!kwScaleOn(a)) return true;
  KwScale& s = kwScale[a == &z];
  if (a->disabled) { kwLimHit = a == &z ? 6 : 5; return false; }
  if (!kwJogStopped) kwScaleErr[0] = 0;
  s.wantAt = millis();
  taskYIELD();
  if (!a->kwFree) return true;
  for (unsigned long t = millis(); a->kwFree; taskYIELD()) {
    if (a->disabled || kwIoBlocked() || (held && !*held) || millis() - t > 3000UL + kwScaleWait) return false;
    s.wantAt = millis();
  }
  return !held || *held;
}
// START: praca potrzebuje osi z wylaczonym silnikiem. Bez linialu jak dotad (kroki ida)
static bool kwScaleRefused() {
  for (int i = 0; i < 2; i++) {
    Axis* a = kwScaleAxis(i);
    if (!kwScale[i].on || !a->disabled || mode == MODE_TAP || (isGearboxMode() && a != getPitchAxis())) continue;
    kwSay(i ? "The Z motor is off" : "The X motor is off");
    return true;
  }
  return false;
}
