// KW fork: zob. kw_spindle.h
#include "kw_spindle.h"
#include <math.h>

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

// ---- TAP / DIE
static const float KW_TAP_DECEL = 4;       // obr/s2: z 60 obr/min staje w 1/8 obrotu
static const float KW_TAP_CREEP = 15;      // obr/min tuz przed zmiana kierunku
static const float KW_TAP_CLEAR = 2;       // tyle obrotow za poczatkiem gwintownik jest na pewno wolny

void KwTap::go(int phase, int32_t count, uint32_t ms) {
  if (phase == BACK) target_ -= set_.back;
  else if (phase == IN) target_ += set_.fwd;
  else limit_ = known_ && at_ > 0;
  if (phase == IN && set_.turns > 0 && (target_ > set_.turns || set_.back <= 0)) target_ = set_.turns;
  if (phase == OUT) target_ = -KW_TAP_CLEAR;
  phase_ = phase; ref_ = count; refMs_ = ms;
}

int KwTap::step(const KwTapIn& in) {
  if (in.ms != lastMs_) { speed_ = speed_ + 0.25f * ((int32_t) ((uint32_t) in.count - (uint32_t) last_) / in.perRev * 60000.0f / (in.ms - lastMs_) - speed_); last_ = in.count; lastMs_ = in.ms; }
  if (in.on && req_) {
    bool other = set_.left != next_.left;
    set_ = next_;
    if (!set_.out) { base_ = in.count; known_ = true; at_ = 0; }
    else if (other) known_ = false;        // inna reka: nie wiadomo, gdzie jest poczatek
    full_ = false; stuck_ = 0; learn_ = 0; target_ = 0; outReq_ = false; wasRun_ = false;
    go(set_.out ? OUT : IN, in.count, in.ms);
    req_ = false;
  }
  const int sign = set_.left ? -1 : 1;
  if (known_) at_ = sign * (float) (int32_t) ((uint32_t) in.count - (uint32_t) base_) / in.perRev; else at_ = 0;
  if (!in.on) {
    if (wasOn_) { wasOn_ = false; idleAt_ = at_; }
    if (known_ && (at_ > idleAt_ + 5 || at_ < idleAt_ - 5)) known_ = false;   // wrzeciono pracowalo do czegos innego: juz nie wiadomo
    if (!req_) phase_ = IDLE; outReq_ = false; rpm_ = 0; wasRun_ = false; return 0;
  }
  wasOn_ = true;
  if (outReq_) { outReq_ = false; if (phase_ == IN || phase_ == BACK) { full_ = false; learn_ = 0; go(OUT, in.count, in.ms); } }
  if (!in.run || phase_ == IDLE || phase_ == DONE) { rpm_ = 0; wasRun_ = false; learn_ = 0; held_ = held_ || !in.run; return 0; }
  if (stuck_ && !held_) return 0;          // najpierw PAUZA i START
  if (!wasRun_) { wasRun_ = true; stuck_ = 0; ref_ = in.count; refMs_ = in.ms; }

  // wybieg po poprzedniej zmianie kierunku: o tyle wczesniej nastepnym razem
  if (learn_) {
    if ((at_ - peak_) * learn_ > 0) peak_ = at_;
    else if ((peak_ - at_) * learn_ > 0.03f) { coast_ = kwClamp(coast_ + 0.6f * (peak_ - turnAt_) * learn_, 0, 0.25f); learn_ = 0; }
  }
  int way = phase_ == IN ? 1 : -1;
  bool aim = phase_ == IN ? set_.back > 0 || set_.turns > 0 : phase_ == BACK || limit_;    // dokads, nie bez konca
  float left = (target_ - at_) * way;
  if (aim && left <= coast_) {
    if (phase_ == OUT) { phase_ = DONE; rpm_ = 0; return 0; }
    turnAt_ = target_; peak_ = at_; learn_ = way;
    if (phase_ == BACK) go(IN, in.count, in.ms);
    else if (set_.turns > 0 && target_ >= set_.turns - 0.001f) { full_ = true; go(OUT, in.count, in.ms); }
    else go(BACK, in.count, in.ms);
    way = -way;
    left = (target_ - at_) * way;
  }
  float want = kwClamp(set_.rpm * in.override, KW_TAP_RPM_MIN, KW_TAP_RPM_MAX);
  if (phase_ != OUT || limit_) {
    float v = 60 * sqrtf(2 * KW_TAP_DECEL * (left > coast_ ? left - coast_ : 0));
    if (aim && v < want) want = v > KW_TAP_CREEP ? v : want < KW_TAP_CREEP ? want : KW_TAP_CREEP;
  }
  rpm_ = want;

  float moved = (float) (int32_t) ((uint32_t) in.count - (uint32_t) ref_) / in.perRev * sign * way;
  if (moved >= 0.02f) { ref_ = in.count; refMs_ = in.ms; }
  else if (moved < -0.5f) stuck_ = 2;
  else if (in.ms - refMs_ >= 1500) stuck_ = moved < -0.1f ? 2 : 1;
  if (stuck_) { rpm_ = 0; wasRun_ = held_ = false; return 0; }
  return way * sign;
}
