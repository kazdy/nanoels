// KW fork: zob. kw_spindle.h
#include "kw_spindle.h"

static float kwClamp(float v, float lo, float hi) { return v < lo ? lo : (v > hi ? hi : v); }

void KwSpindle::reset() {
  wasProgram_ = false;
  anchorPot_ = 0;
  lastRpm_ = 0;
  lastOverride_ = 1;
  frozenOverride_ = 1;
  wasFrozen_ = false;
  ovBase_ = 1;
}

float KwSpindle::programBase(const KwSpindleIn& in) const {
  float rpm = in.progRpm;
  if (in.cssVc > 0) {
    float d = in.xDiaMm < in.minCssDiaMm ? in.minCssDiaMm : in.xDiaMm;
    if (d < 0.1f) d = 0.1f;
    rpm = in.cssVc * 1000.0f / (3.14159265f * d);
  }
  if (in.capRpm > 0 && rpm > in.capRpm) rpm = in.capRpm;
  if (rpm > in.maxRpm) rpm = in.maxRpm;
  return rpm < 0 ? 0 : rpm;
}

KwSpindleOut KwSpindle::update(const KwSpindleIn& in) {
  KwSpindleOut o = {0, 1, false, false, false};
  const bool hasPot = in.pot >= 0;
  const float pot = hasPot ? kwClamp(in.pot, 0, 1) : 0;
  const bool hasS = in.progRpm > 0 || in.cssVc > 0;

  if (in.program) {
    if (!wasProgram_) { anchorPot_ = pot; ovBase_ = 1; }   // przejecie: biezaca pozycja = 100 %
    if (wasFrozen_ && !in.threading) { anchorPot_ = pot; ovBase_ = frozenOverride_; }  // po gwincie bez skoku
    float ov = ovBase_;
    if (hasPot) {
      // od pozycji przejecia do konca pokretla: do 150 % w gore, do 50 % w dol
      if (pot >= anchorPot_) ov = anchorPot_ >= 0.999f ? ovBase_ : ovBase_ + (1.5f - ovBase_) * (pot - anchorPot_) / (1 - anchorPot_);
      else ov = anchorPot_ <= 0.001f ? ovBase_ : ovBase_ - (ovBase_ - 0.5f) * (anchorPot_ - pot) / anchorPot_;
    }
    if (in.threading) {
      if (!wasFrozen_) frozenOverride_ = lastOverride_;
      ov = frozenOverride_;
      o.frozen = true;
    }
    wasFrozen_ = in.threading;
    o.override = kwClamp(ov, 0.5f, 1.5f);
    float rpm = hasS ? programBase(in) * o.override : curve(pot, in.maxRpm);   // bez S pokretlo zadaje obroty wprost
    if (rpm < 0.01f * in.maxRpm) rpm = 0;
    o.rpm = kwClamp(rpm, 0, in.maxRpm);
    o.fromProgram = hasS && !in.off;
    wasProgram_ = true;
    lastOverride_ = o.override;
    lastRpm_ = o.rpm;
    if (in.off) o.rpm = 0;                 // lastRpm_ zostaje: po programie pokretlo reguluje od znanych obrotow
    return o;
  }

  // Po programie wrzeciono stoi i rusza dopiero od RESET, wiec pokretlo od razu znaczy to, co pokazuje.
  wasProgram_ = wasFrozen_ = false;
  lastOverride_ = 1;
  if (!hasPot) { o.rpm = 0; lastRpm_ = 0; return o; }
  o.rpm = curve(pot, in.maxRpm);
  if (o.rpm < 0.01f * in.maxRpm) o.rpm = 0;   // martwa strefa na dole
  lastRpm_ = o.rpm;
  return o;
}

void KwSpinRun::update(const KwSpinPanel& p) {
  bool permit = p.safe && !p.stop && !p.lock && (auto_ || !prog_);
  permit_ = permit;
  if (prog_ && cmd_ != 2) {                  // program rzadzi wrzecionem
    if (!taken_) { taken_ = true; switch_ = p.dir; trip_ = 0; resume_ = false; }
    if (resume_) { resume_ = false; trip_ = 0; switch_ = p.dir; }
    if (cmd_ != 0 && !permit) trip_ = 1;
    else if (p.dir != switch_ && cmd_ != 0 && !trip_) trip_ = 2;
    switch_ = p.dir;
    int want = trip_ || !permit ? 0 : cmd_;
    if (want && dir_ != want && rpm_ >= 30) want = 0;          // najpierw do zera, potem w druga strone
    run_ = want != 0;
    if (want) dir_ = want;
    used_ = p.reset;                         // RESET trzymany na koncu programu nie rusza wrzeciona
    wait_ = trip_ && !permit && !p.stop && !p.lock ? 1 : 0;
    jogBlocked_ = p.jog != 0;
    jog_ = 0;
    return;
  }
  if (taken_ && !prog_) { taken_ = false; run_ = false; trip_ = 0; used_ = p.reset; dir_ = p.dir; }   // po programie tylko RESET
  bool ok = p.safe && !p.stop && !p.lock && p.dir != 0;
  if (!ok || p.dir != dir_) run_ = false;
  dir_ = p.dir;
  // jedno nacisniecie RESET = najwyzej jeden start, w chwili, gdy plytka da zezwolenie (kilka ms po nacisnieciu)
  if (!p.reset) used_ = false;
  else if (p.safe && !used_) {
    used_ = true;
    if (ok && !p.jog) run_ = true;
  }
  wait_ = p.stop || p.lock ? 0 : p.dir ? p.dir : 2;
  // JOG trzymany w chwili puszczenia STOP, RESET albo w pracy nie rusza sam: musi najpierw wrocic na 0
  bool jogOk = p.safe && !p.stop && !p.lock && !run_ && !prog_;
  if (!p.jog) jogBlocked_ = false;
  else if (!jogOk) jogBlocked_ = true;
  jog_ = jogOk && !jogBlocked_ ? p.jog : 0;
}
