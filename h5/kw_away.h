// KW fork: TOOL AWAY / BACK TO CUT. Noz odjezdza na miejsce odjazdu (PARK), zeby zmierzyc, zmienic narzedzie albo wyczyscic, i wraca
// do nastepnego przejscia. Dolaczany w srodku kw_glue.h.
//  - W ruchu przycisk dziala od razu (jak STOP: najpierw odjazd od materialu, w gwincie razem z wrzecionem). Gdy nic nie jedzie, tylko pyta,
//    a rusza zielony START. Powrot zawsze pyta. STOP konczy odjazd w miejscu, droga powrotna zostaje znana.
//  - Odjazd: X od materialu, dopiero potem Z. W otworze: X do osi, Z przed czolo, na koncu X. FACE: najpierw Z. Zadne dwie osie naraz.
//  - Powrot to podjazd samego cyklu (X od materialu, Z, X), potem przejscie kwAwayOp. Tak samo jedzie zwykly START.
//  - PROGRAM (kwGc*): wycofuje sie po wlasnym sladzie do miejsca, z ktorego droga jest wolna, i wraca ta sama droga.
#define KW_PREF_PARKO "kwParkOwn"
#define KW_PREF_PARKX "kwParkX"
#define KW_PREF_PARKZ "kwParkZ"
#define KW_PARK_X 50000                     // bez PARK HERE: Ø preta + 10
#define KW_PARK_Z 500000                    // i 50 mm przed czolem
static bool kwParkOwn = false;              // PARK HERE: liczby od zera czesci (X promien ze znakiem, Z), wiec jada za nowym zerem i zostaja po wylaczeniu
static long kwParkDu[2] = {0, 0};

// ------------------------------------------------------------------ dokad i ktoredy; miejsca w ukladzie maszyny (pos + kwFrame)
enum { KW_WAY_OUT = 0, KW_WAY_FACE, KW_WAY_IN };
struct KwWay { int kind; long x, z, front, first; bool goX; };     // x: promien wolny od materialu; first: FACE, Z wolne od czola
static KwWay kwWay;
static long kwPlaceDu(Axis* a, long du) { return duToSteps(a, du) - a->originPos + kwFrame(a); }
static long kwPlaceNow(Axis* a) { return a->pos + kwFrame(a); }
static long kwPlaceShown(Axis* a, long at) { return stepsToDu(a, at - kwFrame(a) + a->originPos); }
static long kwFrontDu(long du) { return du > -100000 ? 0 : du; }      // czolo: Z 0, chyba ze praca zaczyna sie duzo przed nim
static bool kwAnyLim() { return kwLimHas(0) || kwLimHas(1) || kwLimHas(2); }

// PARK dla pracy, ktorej material konczy sie na outer (promien ze znakiem) i zaczyna w Z = front. "" = jest droga
static String kwParkPlan(KwWay* w, long outer, long front, bool in) {
  if (kwAnyLim() && !kwLimitsOk) return kwLimHas(0) ? "Is the chuck limit still right?" : "Are the limits still right?";
  if (kwParkOwn && !(kwZeroOk[0] && kwZeroOk[1])) return "PARK is counted from the zeros: set X and Z first";
  if (kwParkOwn && kwParkDu[1] > front) return "PARK is behind the face: set PARK HERE again";
  long zp = kwParkOwn ? kwParkDu[1] : front - KW_PARK_Z, xp = kwParkOwn ? kwParkDu[0] : outer - KW_PARK_X;
  if (kwLimHas(1)) zp = max(zp, kwLimDu(1));
  if (in && zp > front - 20000) return "No room in front of the hole: the tailstock limit is too close";
  if (!in) xp = min(xp, outer - (long) SAFE_DISTANCE_DU);
  if (kwLimHas(2)) xp = max(xp, kwLimDu(2));
  if (!in && xp > outer - (long) SAFE_DISTANCE_DU + 60) return "No room to take X out: the X limit is too close";
  w->z = kwPlaceDu(&z, zp); w->front = kwPlaceDu(&z, front);
  w->x = kwPlaceDu(&x, xp); w->goX = !in || kwParkOwn;
  return "";
}
static String kwWayPlan(KwWay* w) {
  KwUiState s = kwNow();
  bool needZ = needZStops(), in = kwInsideNow();
  if (!s.x.hasStopA || !s.x.hasStopB || (needZ && (!s.z.hasStopA || !s.z.hasStopB))) return "Set the sizes first";
  if (!needZ && in && !kwZeroOk[1]) return "Where is the face? Set Z first";
  long zr = needZ ? s.z.stopBDu : s.z.posDu, front = !kwZeroOk[1] ? zr : needZ ? kwFrontDu(zr) : 0;
  String no = kwParkPlan(w, s.x.stopBDu, front, in);
  if (no != "") return no;
  w->kind = in ? KW_WAY_IN : mode == MODE_FACE ? KW_WAY_FACE : KW_WAY_OUT;
  if (mode == MODE_FACE) w->first = kwPlaceDu(&z, auxForward ? zr - (long) SAFE_DISTANCE_DU : s.z.stopADu + (long) SAFE_DISTANCE_DU);
  if (in) {
    if (s.z.posDu > front + 1000 && s.x.posDu < s.x.stopBDu - 1000) return "The tool is outside the hole: drive it in front of the face first";
    w->first = kwPlaceDu(&x, s.x.stopADu + (long) SAFE_DISTANCE_DU);
  }
  return "";
}
// gdzie stanie noz: "Ø 50 Z -50"
static String kwWayText(const KwWay& w) {
  char a[24], b[24];
  long xAt = w.goX ? w.x : kwPlaceNow(&z) > w.front ? max(w.first, kwPlaceNow(&x)) : kwPlaceNow(&x);
  kwDia(a, sizeof(a), 2 * labs(kwPlaceShown(&x, xAt)), measure);
  kwDia(b, sizeof(b), kwPlaceShown(&z, w.z), measure);
  return String("Ø ") + a + " Z " + b;
}
static String kwGcWay(KwWay* w);
// Co nie pozwala ruszyc; wrzeciono moze stac
static String kwTripRefused() {
  if (kwIoBlocked()) return "Machine is off: press RESET";
  if (kwCarLock()) return KW_CL_START;
  if (x.disabled) return "The X motor is off";
  if (z.disabled) return "The Z motor is off";
  return mode == MODE_GCODE ? kwGcWay(&kwWay) : kwWayPlan(&kwWay);
}
static void kwAwayForget(const char* why) {      // droga powrotna przepadla: mowi dlaczego i zostaje na ekranie do nastepnej pracy
  if (!kwAwayOn && !kwTripOn) return;
  kwAwayOn = false; kwTripAsk = 0; kwAwayOp = 1; kwAwayCutDu = kwResSurfDu = -1; kwAwayZNew = false; kwGrooveZ = false;
  if (mode == MODE_GCODE && kwPaused) { kwPaused = false; gcodeProgramCharIndex = 0; kwFinish(); }      // bez drogi powrotnej nie ma dalszego ciagu programu
  kwWayGone = why;
}

// ------------------------------------------------------------------ ksiegowosc przerwanego cyklu
static int kwOpTotal() { return mode == MODE_CUT ? turnPasses : turnPasses * starts; }
static long kwDepthAll() { return mode == MODE_FACE ? labs(stepsToDu(&z, z.leftStop - z.rightStop)) : labs(stepsToDu(&x, x.leftStop - x.rightStop)); }
// ile zdjete po op przejsciach (promien, FACE: Z)
static long kwDepthAt(int op) {
  long depth = kwDepthAll();
  if (mode == MODE_CUT) return lround(depth * (double) min(op, turnPasses) / max(1, turnPasses));
  int pass = op <= 0 ? 0 : (op + starts - 1) / starts;
  if (pass >= turnPasses && !kwPbpRun) return depth;
  return lround(depth * (1.0 - kwPassLeft(pass, turnPasses, depth, (turnPasses - pass) / (float) turnPasses)));
}
// Wolane w petli ruchu, gdy zaczyna sie odjazd ze srodka cyklu: co jest juz wyciete i od ktorego przejscia pojedzie dalej
static void kwTripBook() {
  int total = kwOpTotal(), op = opIndex, cutSub = mode == MODE_CUT ? 1 : 2;
  bool full = op >= 1 && op <= total && opSubIndex > cutSub && !kwTripRedo && !kwThreadRedo;
  int next = op < 1 ? 1 : full ? op + 1 : min(op, total + 1);
  bool last = next > total, run = kwPbpRun, once = kwOncePasses > 0;
  bool thin = !full && op >= 1 && op == kwResOp && kwResSurfDu >= 0;    // zmierzona powierzchnia, ktorej to przejscie jeszcze nie zdjelo
  Axis* m = mode == MODE_FACE ? &x : &z;                       // PAUZA w skrawaniu cofa opSubIndex do 0: o tym, ze przejscie juz tnie, mowi miejsce
  bool in = opSubIndex >= cutSub || (mode != MODE_CUT && labs(m->pos - (opDuprSign > 0 ? m->rightStop : m->leftStop)) > 2);
  long cutAt = op < 1 ? -1 : kwDepthAt(full || last || (in && mode != MODE_CUT) ? min(op, total) : op - 1), surf = kwDepthAt(next - 1);
  if (mode == MODE_CUT && op >= 1 && !full && !last) cutAt = max(cutAt, labs(stepsToDu(&x, x.pos - (opDuprSign > 0 ? x.rightStop : x.leftStop))));      // rowek ma teraz tyle, ile stoi noz
  if (op < 1 || cutAt <= 0) cutAt = -1;
  if (thin) surf = min(surf, kwResSurfDu);
  long done = kwPbpDoneDu;
  int n = kwPbpN;
  kwThreadOut = kwThreadRedo = kwTripRedo = kwResume = kwHold = kwCycleHeld = false;
  kwHush();
  if (once && !last) kwDone = 2;
  else {
    kwJobNew();
    kwDone = last ? 1 : 0;
    kwPbpEnd(run, done, n, last);
    if (last) kwStillDu = 0;                         // policzone w kwPbpDoneDu
  }
  kwEnd = KW_END_AWAY;
  bool pass = !run && !once && !last;
  kwAwayOp = pass ? next : 1;
  kwAwayCutDu = pass ? cutAt : -1;
  kwAwaySurfDu = pass ? surf : -1;
  kwAwayTyped();
  if (thin && pass) kwResSurfDu = max(0L, surf);
}
// Od teraz wymiary to liczby, takze te z SET HERE: po zmianie noza i nowym zerze jada za nim
static void kwAwayTyped() {
  if (!kwGrooveZ || opIndex >= 1) kwGrooveZDu = getAxisPosDu(&z);        // przerwany juz na podjezdzie: rowek jest tam, gdzie byl
  kwAwayStill = kwStillNow() > 0;
  kwAwayZNew = false;
  kwAwayPhase = kwThreadPhase();
  kwResSurfDu = -1;
  kwGrooveZ = mode == MODE_CUT && !kwCutoff;
  long du[4] = {z.rightStop == LONG_MIN ? 0 : stepsToDu(&z, z.rightStop + z.originPos), z.leftStop == LONG_MAX ? 0 : stepsToDu(&z, z.leftStop + z.originPos),
                x.rightStop == LONG_MIN ? 0 : stepsToDu(&x, x.rightStop + x.originPos), x.leftStop == LONG_MAX ? 0 : stepsToDu(&x, x.leftStop + x.originPos)};
  for (int i = 0; i < 4; i++) if (!kwTyped[i]) { kwTyped[i] = true; kwTypedDu[i] = du[i]; }
}
// ------------------------------------------------------------------ jazda (petla ruchu); true = cykl stoi z boku
bool kwTripWaits() { return kwTripWant; }
bool kwTripLoop() {
  if (!kwActive || !isOn || mode == MODE_GCODE) return false;
  if (kwTripWant && !kwTripOn) {
    if (mode == MODE_THREAD && opIndex >= 1 && opIndex <= turnPasses * starts && (opSubIndex == 2 || opSubIndex == 3)) {
      if (opSubIndex == 2) kwTripRedo = true;        // zwoj przerwany w polowie: to samo przejscie jeszcze raz
      kwThreadOut = true;                            // noz wyjezdza z rowka razem z wrzecionem, jak po STOP
      return false;
    }
    kwTripBook();
    kwTripWant = false; kwWayStep = 0; kwTripOn = true;
  }
  if (!kwTripOn) return false;
  spindlePosSync = 0;
  if (x.movingManually || z.movingManually) { setIsOnFromLoop(false); return true; }
  if (kwCycleHold()) { stepToFinal(&x, x.pos); stepToFinal(&z, z.pos); return true; }
  x.speedMax = x.speedManualMove; z.speedMax = z.speedManualMove;
  const KwWay& w = kwWay;
  long xAt = kwPlaceNow(&x), zAt = kwPlaceNow(&z);
  auto to = [](Axis* a, long at) { stepToFinal(a, at - kwFrame(a)); };
  if (kwWayStep == 0) {
    bool go = w.kind == KW_WAY_FACE ? xAt > w.x && (auxForward ? zAt > w.first : zAt < w.first) : w.kind == KW_WAY_IN && zAt > w.front && xAt < w.first;
    if (go) { to(w.kind == KW_WAY_FACE ? &z : &x, w.first); return true; }
    kwWayStep = 1;
  }
  if (kwWayStep == 1) {                              // na zewnatrz materialu, nigdy z powrotem
    if (w.kind != KW_WAY_IN && xAt > w.x) { to(&x, w.x); return true; }
    kwWayStep = 2;
  }
  if (kwWayStep == 2) { if (zAt != w.z) { to(&z, w.z); return true; } kwWayStep = 3; }
  if (w.goX && xAt != w.x) { to(&x, w.x); return true; }
  setIsOnFromLoop(false);
  beep();
  return true;
}
// Koniec odjazdu: dojechal, STOP albo E-STOP
static void kwTripOver() {
  kwTripOn = kwTripWant = kwHold = kwCycleHeld = false;
  kwHush();
  kwEndXGlobal = x.posGlobal;
  kwAwayOn = true;
  kwEnd = KW_END_AWAY;
  if (kwEndNext == KW_END_ESTOP || kwEndNext == KW_END_ERROR) { kwEnd = kwEndNext; kwAwayForget(kwEndNext == KW_END_ESTOP ? KW_WAY_ESTOP : KW_WAY_LOST); }
  kwEndNext = KW_END_NONE;
}
// ------------------------------------------------------------------ powrot: ktore przejscie po podjezdzie
static int kwBackOp() { return !kwAwayOn ? 1 : kwDone == 1 ? kwOpTotal() + 1 : kwDone == 2 ? 1 : max(1, kwAwayOp); }
long kwFirstOp() { return kwResOp; }
// Szybko najwyzej do zmierzonej powierzchni: metal moze byc grubszy, niz wychodzi z przejsc
long kwRapidLimit(long prev, long start, long end) {
  if (kwResSurfDu < 0 || opIndex != kwResOp) return prev;
  long depth = kwDepthAll(), at = depth <= 0 ? start : start + lround((end - start) * (min(kwResSurfDu, depth) / (double) depth));
  return end > start ? min(prev, at) : max(prev, at);
}
static long kwThreadPhase() { return z.posGlobal - z.pos - z.originPos; }      // to samo miejsce czesci w maszynie; nowe zero Z (nowy noz) je przesuwa
long kwThreadAt(Axis* a) { return a->posGlobal + (a == &z ? kwThreadShift : 0); }
// "pass 3 of 5, to Ø 28.4": co bedzie po powrocie
static String kwBackText() {
  if (kwDone == 1) return "nothing left to cut";
  if (kwDone == 2 && kwOncePasses) return kwTakeDu > 0 ? "one pass, Ø " + printDeciMicrons(kwTakeDu, 3) + " off" : String("one pass at the same size");
  if (kwDone == 2) { String t = kwPbpNextText(); return String(t.charAt(0) == 'L' ? "l" : "n") + t.substring(1); }
  int op = kwBackOp(), total = kwOpTotal();
  String r = "pass " + String(op) + " of " + String(total);
  if (mode == MODE_CONE) return r;
  KwUiState s = kwNow();
  int ro[4];
  kwCycleFields(s, ro);
  char b[24];
  kwPbpRest = kwPbpDoneDu > 0;                       // jak ruszy
  long at = kwDepthAt(op);
  kwPbpRest = false;
  if (mode == MODE_FACE) kwDia(b, sizeof(b), auxForward ? s.z.stopBDu + at : s.z.stopADu - at, measure);
  else { long st = ro[2] == KW_FD_XOUT ? s.x.stopBDu : s.x.stopADu; kwDia(b, sizeof(b), 2 * labs(st + (ro[2] == KW_FD_XOUT ? at : -at)), measure); }
  return r + (mode == MODE_FACE ? " to Z " : " to Ø ") + b;
}
// START do powrotu: podjazd X, Z, X musi isc przez powietrze
static bool kwBackRefused() {
  if (!kwAwayOn || !isPassMode()) return false;
  KwUiState s = kwNow();
  if (!s.x.hasStopA || !s.x.hasStopB) return false;
  bool in = kwInsideNow(), needZ = needZStops();
  long front = needZ ? s.z.stopBDu : 0;
  if (!in && !needZ) return false;
  if (needZ && !s.z.hasStopB) return false;
  if (s.z.posDu <= front + 1000) return false;
  if (in ? s.x.posDu >= s.x.stopADu - 1000 : s.x.posDu <= s.x.stopBDu + 1000) return false;
  kwSay(in ? "The tool is outside the hole: drive it in front of the face first" : "The tool is over the part: drive X out first");
  return true;
}
// Zmierzona Ø ostatniego skrawania przy nozu na miejscu odjazdu: poprawia zero X, dobiera przejscie i mowi, do kad mozna szybko
static bool kwAwayMeasured(long d) {
  if (!kwAwayOn || kwDone || kwAwayCutDu < 0 || x.posGlobal != kwEndXGlobal || (mode != MODE_TURN && (mode != MODE_CUT || kwCutoff))) return false;
  KwUiState s = kwNow();
  int ro[4];
  kwCycleFields(s, ro);
  bool out = ro[3] == KW_FD_XIN;
  long st = 2 * labs(out ? s.x.stopBDu : s.x.stopADu), at = st + (out ? -2 : 2) * kwAwayCutDu;
  if (labs(d - at) > 20000) { kwSay("More than 2 mm off: measure again"); return true; }
  long more = (out ? d - at : at - d) / 2;                                      // o tyle metal jest grubszy
  x.originPos += duToSteps(&x, (at - d) / 2.0);
  kwAwayCutDu -= more; kwAwaySurfDu -= more;
  long surf = kwAwaySurfDu, cut = kwAwayCutDu;
  int total = kwOpTotal(), op = kwAwayOp;
  kwPbpRest = kwPbpDoneDu > 0;
  while (op > 1 && 2 * (kwDepthAt(op) - surf) > kwPassLimDu[kwAlu]) op--;      // o wiele grubsze: wczesniejsze przejscie jeszcze raz, zadne nie za glebokie
  while (op <= total && kwDepthAt(op) <= surf + 25) op++;
  kwPbpRest = false;
  kwOriginSet(0);
  if (op > total) { kwJobNew(); kwDone = 1; kwSay(cut > kwDepthAll() + 25 ? "Too much came off: Ø is under size" : "On size"); return true; }
  kwAwayOp = op; kwAwayCutDu = cut; kwAwaySurfDu = surf; kwResSurfDu = max(0L, surf);
  return true;
}
// PASS BY PASS wlaczone, gdy cykl czeka z boku: dalej od tego, co juz zdjete
static void kwAwayPbp() {
  if (!kwAwayOn || kwDone || kwAwaySurfDu <= 0 || kwAwayOp <= 1) return;
  kwPbpDoneDu = kwAwaySurfDu; kwPbpN = kwAwayOp - 1;
  kwDone = 2; kwTakeDu = mode == MODE_THREAD ? 0 : kwPbpTake;
  kwAwayOp = 1; kwAwayCutDu = kwAwaySurfDu = -1;
}

// ------------------------------------------------------------------ przycisk i START
static bool kwTripStands() { return !isOn || (kwHold && (mode == MODE_GCODE ? !kwHoldLater() : kwCycleHeld || kwSpinOff() || spindlePosSync != 0)); }
static bool kwAwayCan() {                        // czy przycisk ma teraz sens
  if (!kwActive || kwTripOn) return false;
  if (mode == MODE_GCODE) return (isOn || kwPaused) && !kwG84On;
  return isPassMode() && mode != MODE_ELLIPSE && mode != MODE_SLOT && !kwManual();
}
static void kwBackAsk();
static void kwAwayKey() {
  if (kwTripAsk) { kwTripAsk = 0; return; }
  if (kwTripOn) { kwSay("On the way out. STOP stops it"); return; }
  if (!kwAwayCan()) { kwSay(mode == MODE_GCODE ? "The program is not running" : "TOOL AWAY is for cycles and programs"); return; }
  if (kwModeDenied(mode)) return;
  if (kwAwayOn && !isOn) {
    if (mode == MODE_GCODE) { if (!kwGcBackRefused()) kwTripAsk = 2; return; }
    if (setupIndex) setupIndex = 0;
    else if (!kwStartRefused()) kwBackAsk();
    return;
  }
  String no = kwTripRefused();
  if (no != "") { kwSay(no.c_str()); return; }
  if (!kwTripStands()) { kwTripWant = true; return; }
  setupIndex = 0;
  kwTripAsk = 1;
}
static void kwBackAsk() {
  KwUiState s = kwNow();
  if (!s.x.hasStopA || !s.x.hasStopB || (needZStops() && (!s.z.hasStopA || !s.z.hasStopB))) kwSay("Set the sizes first");
  else kwSkipSetup();
}
// buttonOnOffPress(): START po TOOL AWAY? rusza odjazd; STOP cofa pytanie (nic wtedy nie jedzie)
bool kwTripPress(bool on) {
  if (!kwTripAsk) return false;
  int ask = kwTripAsk;
  if (!kwTripStands() || !kwAwayCan()) { kwTripAsk = 0; return false; }
  if (!on || ask == 2) { if (!on) kwTripAsk = 0; return !on; }       // powrot programu: kwGcodeOnOff()
  kwTripAsk = 0;
  String no = kwTripRefused();
  if (no != "") { kwSay(no.c_str()); return true; }
  if (isOn) { kwTripWant = true; kwHold = kwCycleHeld = false; }
  else if (mode == MODE_GCODE) kwGcGo(1);
  else { kwTripNext = true; setIsOnFromTask(true); kwFlush(); }
  return true;
}
static void kwParkSave() { Preferences pref; pref.begin(PREF_NAMESPACE); pref.putBool(KW_PREF_PARKO, kwParkOwn); pref.putLong(KW_PREF_PARKX, kwParkDu[0]); pref.putLong(KW_PREF_PARKZ, kwParkDu[1]); pref.end(); }
static void kwParkLoad(Preferences& pref) { kwParkOwn = pref.getBool(KW_PREF_PARKO, false); kwParkDu[0] = pref.getLong(KW_PREF_PARKX, 0); kwParkDu[1] = pref.getLong(KW_PREF_PARKZ, 0); }
// the place where TOOL AWAY waits: xd = X (radius, negative on the operator's side), zd = Z. false = refused, the reason is said
static bool kwParkPut(long xd, long zd) {
  if (!kwZeroOk[0] || !kwZeroOk[1]) { kwSay("PARK is counted from the zeros: set X and Z first"); return false; }
  if (zd > -20000) { kwSay("PARK has to be in front of the face, at least Z -2"); return false; }
  if (xd > 0) { kwSay("PARK has to be on your side of the centre"); return false; }
  if (-2 * xd > KW_MAX_DIA_DU) { kwSay("Ø 250 is the maximum"); return false; }
  if (zd < -6000000) { kwSay("Z is outside the lathe"); return false; }
  kwParkOwn = true; kwParkDu[0] = xd; kwParkDu[1] = zd;
  kwParkSave();
  return true;
}
static long kwParkTypedX = 0;
static void kwParkKey(bool here) {
  if (kwLocked() && !kwPaused) { beep(); return; }
  kwParkStage = 0;
  if (!here) { kwParkOwn = false; kwParkSave(); return; }
  kwParkPut(getAxisPosDu(&x), getAxisPosDu(&z));
}
// the typed place: first the Ø, then the distance in front of the face (Z = minus that)
static void kwParkNumber() {
  if (isOn || !inNumpad) { beep(); return; }
  long du = numpadToDeciMicrons();
  kwNumClose();
  if (kwLocked() && !kwPaused) { kwParkStage = 0; return; }
  if (!kwParkStage) {
    if (du <= 0 || du > KW_MAX_DIA_DU) { kwSay("That Ø is not possible"); return; }
    kwParkTypedX = du; kwParkStage = 1;
    return;
  }
  kwParkStage = 0;
  kwParkPut(-kwParkTypedX / 2, -du);
}

// ------------------------------------------------------------------ PROGRAM (watek G-code)
// Slad: konce ruchow od ostatniego wolnego miejsca, w ukladzie wyswietlanym (nowe zero = nowy noz jedzie po tej samej czesci). Wolne miejsce:
// szybki ruch skonczyl sie przed czolem albo dalej w X niz jakikolwiek posuw. Stamtad X wychodzi na zewnatrz, potem Z.
// Punkt powrotu (kwGcChk) to poczatek obecnego ciagu posuwow: ruch, ktory go zaczyna, wykona sie jeszcze raz.
// Gwint (G32) i slad za dlugi: program jedzie dalej do najblizszego wolnego miejsca i dopiero wtedy odjezdza.
#define KW_GC_PTS 256
struct KwGcPt { long x, z; };
struct KwGcSnap { int at; bool abs, inch, perRev, after, rel[2]; float feedRev, feedMin, rpm, css, cap; long feed, relDu[2]; int modal, dir; };
static KwGcPt kwGcPts[KW_GC_PTS];
static int kwGcN = 0, kwGcChkPt = 0, kwGcOpenPt = 0, kwGcNext = 0;
static bool kwGcStuck = false, kwGcFeeding = false, kwGcGoing = false;        // stuck: slad sie urwal albo ma gwint
static long kwGcFront = 0, kwGcOuter = LONG_MAX;           // najdalej przed czolem i najdalej na zewnatrz, gdzie program skrawal
static KwGcSnap kwGcCur, kwGcChk;

static KwGcSnap kwGcSnapNow(int at) {
  return {at, gcodeAbsolutePositioning, kwGcInch, kwPerRev, kwAfterPause, {kwRelOn[0], kwRelOn[1]}, kwFeedRev, kwFeedMinDu, kwProgRpm, kwCssVc, kwCapRpm, gcodeFeedDuPerSec, {kwRelDu[0], kwRelDu[1]}, kwModal, kwSpinDir};
}
static KwGcPt kwGcHere() { return {getAxisPosDu(&x), getAxisPosDu(&z)}; }
static bool kwGcOpen(const KwGcPt& p) { return p.z <= kwGcFront + 60 || (kwGcOuter != LONG_MAX && p.x < kwGcOuter - 1000); }
void kwGcReset() { kwGcN = 0; kwGcChkPt = kwGcNext = 0; kwGcStuck = kwGcFeeding = false; kwGcFront = 0; kwGcOuter = LONG_MAX; kwGcWant = 0; }
bool kwGcBreak() { return kwTripWant && mode == MODE_GCODE && !kwG32Tail && !kwGcStuck; }
// handleGcodeCommand(): nastepna komenda; jej tekst zaczyna sie tam, gdzie skonczyla sie poprzednia
void kwGcCommand() { kwGcCur = kwGcSnapNow(kwGcNext); kwGcNext = max(0, gcodeProgramCharIndex - 1); }
void kwGcMove(bool thread) {                    // przed ruchem
  if (!kwActive) return;
  if (kwGcN == 0) kwGcPts[kwGcN++] = kwGcHere();
  bool feed = thread || !kwMoveRapid;
  if (!feed || !kwGcFeeding) { kwGcChk = kwGcCur; kwGcChkPt = kwGcN - 1; }
  if (thread) kwGcStuck = true;
  kwGcFeeding = feed;
}
void kwGcEnter() { kwGcGoing = true; }          // G00_01(): ruch sie zaczyna
void kwGcMoved(bool thread) {                   // ruch doszedl do konca
  kwGcGoing = false;
  if (!kwActive || !isOn || kwTripOn) return;
  KwGcPt p = kwGcHere(), q = kwGcN > 0 ? kwGcPts[kwGcN - 1] : p;
  if (kwGcN > 0 && p.x == q.x && p.z == q.z) return;
  if (thread || !kwMoveRapid) { kwGcFront = min(kwGcFront, min(p.z, q.z)); kwGcOuter = min(kwGcOuter, min(p.x, q.x)); }
  else if (kwGcOpen(p)) { kwGcPts[0] = p; kwGcN = 1; kwGcChkPt = 0; kwGcStuck = false; return; }
  if (kwGcN >= KW_GC_PTS) { kwGcStuck = true; return; }
  kwGcPts[kwGcN++] = p;
}
static bool kwGcMovedOff() { return x.posGlobal != kwGcPauseX || z.posGlobal != kwGcPauseZ; }
// Po M0: gdy operator odjechal albo w sladzie jest gwint, slad zaczyna sie od nowa tu, gdzie stoi noz
static void kwGcResumed() {
  if (kwGcMovedOff() || kwGcStuck || kwGcN == 0) { kwGcPts[0] = kwGcHere(); kwGcN = 1; kwGcChkPt = 0; kwGcStuck = false; }
  kwGcFeeding = false;
}
bool kwGcHeld() { return kwGcWant != 0; }        // taskGcode(): najpierw przejazd, potem nastepna komenda
static String kwGcWay(KwWay* w) {
  if (kwG84On) return "Not while the tap is in";
  KwGcPt p = kwGcHere();
  if (kwPaused) {
    if ((kwGcMovedOff() || kwGcStuck) && !kwGcOpen(p)) return "Drive the tool in front of the face first";
  }
  w->kind = KW_WAY_OUT;
  return kwParkPlan(w, min(kwGcOuter == LONG_MAX ? p.x : kwGcOuter, 0L), kwFrontDu(kwGcFront), false);
}
// szybki ruch po prostej do miejsca w ukladzie wyswietlanym; PAUZA zatrzymuje, STOP konczy
static bool kwGcTo(long xDu, long zDu) {
  long xs = x.pos, zs = z.pos, xe = duToSteps(&x, xDu) - x.originPos, ze = duToSteps(&z, zDu) - z.originPos;
  if (kwLimHas(2)) xe = max(xe, kwLimAt[2] - kwFrame(&x));
  if (kwLimHas(1)) ze = max(ze, kwLimAt[1] - kwFrame(&z));
  bool both = xe != xs && ze != zs;              // po skosie wolniej: osie maja isc dokladnie po sladzie
  gcodeFeedDuPerSec = both ? 80000 : 100000000;
  updateAxisSpeeds(xe - xs, ze - zs, 0);
  long n = round(max(labs(xe - xs), labs(ze - zs)) * LINEAR_INTERPOLATION_PRECISION);
  auto wait = [](int eps) { while (isOn && (kwHold || labs(x.pendingPos) > eps || labs(z.pendingPos) > eps)) taskYIELD(); };
  for (long i = 0; i < n && isOn; i++) { stepToContinuous(&x, xs + (xe - xs) * (i / (float) n)); stepToContinuous(&z, zs + (ze - zs) * (i / (float) n)); wait(both ? 2 : GCODE_WAIT_EPSILON_STEPS); }
  if (!isOn) return false;
  stepToFinal(&x, xe); stepToFinal(&z, ze);
  wait(0);
  return isOn;
}
static void kwGcLeave() {
  String no = kwGcWay(&kwWay);                   // w miedzyczasie mogl skrawac dalej na zewnatrz
  if (no != "") kwSay(no.c_str());
  kwTripWant = false; kwTripOn = true;
  bool spin = kwSpinDir != 5 && (kwProgBlock() || (kwIoOk && kwSpinRun.tripped()) || kwSpinOff());
  kwHold = false;
  if (spin) kwSpindleM(5);                       // wrzeciono i tak stoi: odjazd na nie nie czeka
  stepToFinal(&x, x.pos); stepToFinal(&z, z.pos);
  bool ok = isOn;
  int i = kwGcN - 1;
  for (; ok && i >= 0; i--) { ok = kwGcTo(kwGcPts[i].x, kwGcPts[i].z); if (i <= kwGcChkPt && kwGcOpen(kwGcPts[i])) break; }
  kwGcOpenPt = max(i, 0);
  if (ok && i >= 0 && no == "") {              // bez wolnego miejsca zostaje tam, gdzie program zaczal
    long xp = min(kwPlaceShown(&x, kwWay.x), getAxisPosDu(&x)), zp = kwPlaceShown(&z, kwWay.z);
    ok = kwGcTo(xp, getAxisPosDu(&z)) && kwGcTo(xp, zp) && kwGcTo(kwPlaceShown(&x, kwWay.x), zp);
  }
  kwTripOn = false;
  if (!ok) return;
  if (kwSpinDir != 5) kwSpindleM(5);             // ELS zatrzymuje wrzeciono: do mierzenia
  kwHold = false;
  kwHush();
  kwAwayOn = true; kwAwayZNew = false;
  kwEndXGlobal = x.posGlobal; kwEndZGlobal = z.posGlobal;
  kwPaused = true;
  setIsOnFromTask(false);
  kwWaitOff();
  beepFlag = true;
}
static void kwGcReturn() {
  kwTripBack = true;
  KwGcPt o = kwGcPts[kwGcOpenPt];
  bool ok = true;
  if (kwGcOpen(o)) {
    long xp = min(min(kwPlaceShown(&x, kwWay.x), getAxisPosDu(&x)), o.x);
    ok = kwGcTo(xp, getAxisPosDu(&z)) && kwGcTo(xp, o.z);
  }
  for (int i = kwGcOpenPt; ok && i <= kwGcChkPt; i++) ok = kwGcTo(kwGcPts[i].x, kwGcPts[i].z);
  kwTripBack = false;
  if (!ok) return;
  const KwGcSnap& s = kwGcChk;
  gcodeAbsolutePositioning = s.abs; kwGcInch = s.inch; kwPerRev = s.perRev; kwFeedRev = s.feedRev; kwFeedMinDu = s.feedMin; gcodeFeedDuPerSec = s.feed;
  kwModal = s.modal; kwAfterPause = s.after;
  for (int k = 0; k < 2; k++) { kwRelOn[k] = s.rel[k]; kwRelDu[k] = s.relDu[k]; }
  gcodeProgramCharIndex = kwGcNext = s.at; gcodeCommand = ""; gcodeInBrace = gcodeInSemicolon = false;
  kwGcN = kwGcChkPt + 1; kwGcFeeding = false; kwG32Tail = 0;
}
// START w pauzie: 1 = odjazd, 2 = powrot. Jedzie watek G-code (kwGcTick)
static void kwGcGo(int what) {
  if (what == 1) {                               // z pauzy M0: program pojdzie dalej od nastepnej komendy
    kwGcResumed();
    kwGcChk = kwGcSnapNow(kwGcNext); kwGcChkPt = kwGcN - 1;
  } else {
    const KwGcSnap& s = kwGcChk;                 // wrzeciono rozpedza sie juz na podjezdzie
    if (s.dir) kwSpindleM(s.dir); else kwSpinDir = 0;
    kwProgRpm = s.rpm; kwCssVc = s.css; kwCapRpm = s.cap;
    kwAwayOn = false;
  }
  kwGcWant = what; kwTripAsk = 0;
  kwSpinRun.resume();
  kwSpinCmdAt = millis();
  kwResume = true; kwPaused = false;
  if (what == 1) kwTripOn = true;
  setIsOnFromTask(true);
  kwFlush();
}
static bool kwGcBackRefused() {
  const KwGcSnap& s = kwGcChk;
  const char* no = kwCarLock() ? KW_CL_START : x.disabled ? "The X motor is off" : z.disabled ? "The Z motor is off" : (s.dir == 3 || s.dir == 4) && kwProgBlock() ? kwProgBlock() : NULL;
  if (no) { kwSay(no); kwSpinMark(no == kwProgBlock()); return true; }
  KwGcPt p = kwGcHere();
  if (kwGcOpen(kwGcPts[kwGcOpenPt]) && (p.z <= kwGcFront + 60 || p.x <= kwPlaceShown(&x, kwWay.x) + 60 || (kwGcOuter != LONG_MAX && p.x < kwGcOuter - 1000))) return false;
  if (!kwGcOpen(kwGcPts[kwGcOpenPt]) && x.posGlobal == kwEndXGlobal && z.posGlobal == kwEndZGlobal) return false;
  kwSay(kwGcOpen(kwGcPts[kwGcOpenPt]) ? "Drive the tool in front of the face first" : "Drive the tool back to where it stopped first");
  return true;
}
// taskGcode(): na poczatku kazdego obiegu
void kwGcTick() {
  int w = kwGcWant;
  if (!w || mode != MODE_GCODE || !isOn) return;
  kwGcWant = 0;
  if (w == 1) kwGcLeave(); else kwGcReturn();
}
void kwGcTrip() { if (kwGcGoing && kwGcBreak()) kwGcLeave(); }      // przerwany ruch; dokonczony nie jest powtarzany
static int kwGcLine() { int line = 1, n = kwProgLength(), at = kwGcChk.at; while (at < n && kwProgCharAt(at) <= ' ') at++; for (int i = 0; i < at; i++) if (kwProgCharAt(i) == '\n') line++; return line; }

// ------------------------------------------------------------------ co mowia ekrany. true = to jest teraz najwazniejsze
static bool kwAwayPrompt(String* r, int* kind) {
  bool pass = isPassMode(), gc = mode == MODE_GCODE;
  if (!pass && !gc) return false;
  if (kwTripOn && !kwHold) { *r = "Tool away to " + kwWayText(kwWay); return true; }
  if (kwTripWant && isOn) { *r = gc ? "Tool away after this cut" : "Tool away"; return true; }
  if (kwTripBack && !kwHold) { *r = "Back to the cut"; return true; }
  if (kwTripAsk == 1) { *r = "Tool away to " + kwWayText(kwWay) + ". START?"; *kind = KW_P_ASK; return true; }
  if (kwTripAsk == 2) { *r = "Back to line " + String(kwGcLine()) + ", the chuck will turn. START?"; if (kwGcChk.dir != 3 && kwGcChk.dir != 4) *r = "Back to line " + String(kwGcLine()) + ". START?"; *kind = KW_P_ASK; return true; }
  if (isOn) return false;
  if (kwWayGone && !kwAwayOn && !setupIndex) { *r = kwWayGone; *kind = KW_P_WARN; return true; }
  if (!kwAwayOn || inNumpad) return false;
  if (gc) { *r = "Measure or change the tool. Next: line " + String(kwGcLine()); *kind = KW_P_ASK; return true; }
  if (setupIndex) {
    if (kwSpinOff()) return false;
    if (mode == MODE_THREAD && kwAwayZNew && setupIndex == getLastSetupIndex()) { *r = "Z was set again: check the tip is in the groove. START?"; *kind = KW_P_WARN; return true; }
    *r = "Back to Ø" + printDeciMicrons(2 * labs(stepsToDu(&x, getPassModeXStart() + x.originPos)), 2) + " Z" + printDeciMicrons(stepsToDu(&z, getPassModeZStart() + z.originPos), 2) + ", " + kwBackText();
    *kind = KW_P_ASK;
    return true;
  }
  *r = (kwIoOk && kwSpinRun.runDir() ? "Stop the spindle to measure. Next: " : "Measure. Next: ") + kwBackText();
  if (kwIoOk && kwSpinRun.runDir()) *kind = KW_P_ASK;
  return true;
}
// Ø ostatniego skrawania na miejscu odjazdu, -1 = nie wiadomo
static long kwAwayCutShown() {
  if (!kwAwayOn || kwDone || kwAwayCutDu < 0 || (mode != MODE_TURN && mode != MODE_CUT)) return -1;
  KwUiState s = kwNow();
  int ro[4];
  kwCycleFields(s, ro);
  return 2 * labs(ro[2] == KW_FD_XOUT ? s.x.stopBDu + kwAwayCutDu : s.x.stopADu - kwAwayCutDu);
}
static int kwAwayAsk() { return kwTripAsk == 1 ? 1 : kwTripAsk == 2 || (kwAwayOn && setupIndex) ? 2 : 0; }
static void kwAwayUi(KwUiState* s) {             // to samo dla Nextiona
  s->awayCan = kwAwayCan(); s->awayTrip = kwTripOn || kwTripWant; s->awayOn = kwAwayOn; s->awayAsk = kwAwayAsk();
  s->awayOp = kwAwayOn && mode != MODE_GCODE && isPassMode() ? kwBackOp() : 0; s->awayCutDu = kwAwayCutShown();
  s->parkOwn = kwParkOwn; s->parkXDu = -2 * kwParkDu[0]; s->parkZDu = kwParkDu[1];
}
static void kwAwayJson(String* o) {
  char b[220], lc[16] = "null", px[24] = "null";
  bool pass = isPassMode() && mode != MODE_GCODE;
  static const char* asks[3] = {"", "away", "back"};
  if (kwAwayCutShown() >= 0) snprintf(lc, sizeof(lc), "%.4f", kwAwayCutShown() / 10000.0);
  if (kwParkOwn) snprintf(px, sizeof(px), "[%.3f,%.3f]", -2 * kwParkDu[0] / 10000.0, kwParkDu[1] / 10000.0);
  snprintf(b, sizeof(b), "\"away\":{\"on\":%s,\"trip\":%s,\"ask\":\"%s\",\"can\":%s,\"op\":%d,\"cut\":%s,\"park\":%s},", kwAwayOn ? "true" : "false", kwTripOn || kwTripWant ? "true" : "false",
           asks[kwAwayAsk()], kwAwayCan() ? "true" : "false", kwAwayOn && pass ? kwBackOp() : 0, lc, px);
  *o += b;
}
