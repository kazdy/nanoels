// KW fork: zob. kw_spindle.h
#include "kw_spindle.h"

static float kwClamp(float v, float lo, float hi) { return v < lo ? lo : (v > hi ? hi : v); }

void KwSpindle::reset() {
  wasProgram_ = false;
  relative_ = false;
  anchorPot_ = 0;
  anchorRpm_ = 0;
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
    if (!wasProgram_) { anchorPot_ = pot; ovBase_ = 1; relative_ = false; baseRpm_ = lastRpm_; }   // przejecie: biezaca pozycja = 100 %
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
    float rpm = hasS ? programBase(in) * o.override : baseRpm_ > 0 ? baseRpm_ * o.override : curve(pot, in.maxRpm);
    if (rpm < 0.01f * in.maxRpm) rpm = 0;
    o.rpm = kwClamp(rpm, 0, in.maxRpm);
    o.fromProgram = hasS && !in.off;
    wasProgram_ = true;
    lastOverride_ = o.override;
    lastRpm_ = o.rpm;
    if (in.off) o.rpm = 0;                 // lastRpm_ zostaje: po programie pokretlo reguluje od znanych obrotow
    return o;
  }

  if (wasProgram_) {                       // program sie skonczyl: trzymaj obroty, pokretlo wzgledne
    wasProgram_ = false;
    wasFrozen_ = false;
    if (hasPot) { relative_ = true; anchorPot_ = pot; anchorRpm_ = lastRpm_; }
  }
  lastOverride_ = 1;
  if (!hasPot) { o.rpm = 0; lastRpm_ = 0; return o; }

  if (relative_) {
    float r;
    if (pot >= anchorPot_) r = anchorPot_ >= 0.999f ? anchorRpm_ : anchorRpm_ + (in.maxRpm - anchorRpm_) * (pot - anchorPot_) / (1 - anchorPot_);
    else r = anchorPot_ <= 0.001f ? anchorRpm_ : anchorRpm_ * pot / anchorPot_;
    if (pot <= 0.005f || pot >= 0.995f) relative_ = false;   // koniec zakresu: wracamy do mapowania bezwzglednego
    o.rpm = kwClamp(r, 0, in.maxRpm);
    o.relative = relative_;
  } else {
    o.rpm = curve(pot, in.maxRpm);
  }
  if (o.rpm < 0.01f * in.maxRpm) o.rpm = 0;   // martwa strefa na dole
  lastRpm_ = o.rpm;
  return o;
}

void KwSpinRun::update(const KwSpinPanel& p) {
  bool ok = p.safe && !p.stop && !p.lock && p.dir != 0;
  if (!ok || p.dir != dir_ || halt_) run_ = false;
  halt_ = false;
  dir_ = p.dir;
  // jedno nacisniecie RESET = najwyzej jeden start, w chwili, gdy plytka da zezwolenie (kilka ms po nacisnieciu)
  if (!p.reset) used_ = false;
  else if (p.safe && !used_) {
    used_ = true;
    if (ok && !p.jog) run_ = true;
  }
  wait_ = p.stop || p.lock ? 0 : p.dir ? p.dir : 2;
  // JOG trzymany w chwili puszczenia STOP, RESET albo w pracy nie rusza sam: musi najpierw wrocic na 0
  bool jogOk = p.safe && !p.stop && !p.lock && !run_;
  if (!p.jog) jogBlocked_ = false;
  else if (!jogOk) jogBlocked_ = true;
  jog_ = jogOk && !jogBlocked_ ? p.jog : 0;
}
