// KW fork: zob. kw_io.h
#include "kw_io.h"

static const uint8_t DEBOUNCE = 3;            // tyle jednakowych odczytow z rzedu (3 x 5 ms)
static const char KEYS[17] = "123A456B789C*0#D";

void KwIoLogic::push(uint8_t t, char k, bool p) {
  uint8_t n = (head_ + 1) % 16;
  if (n == tail_) return;
  q_[head_].type = t; q_[head_].key = k; q_[head_].press = p;
  head_ = n;
}

bool KwIoLogic::event(KwIoEvent* e) {
  if (tail_ == head_) return false;
  *e = q_[tail_];
  tail_ = (tail_ + 1) % 16;
  return true;
}

void KwIoLogic::step(const KwIoRaw& r, uint32_t ms) {
  uint32_t in = (uint32_t) r.b1 | (uint32_t) r.a2 << 8 | (uint32_t) r.b2 << 16 | (uint32_t) r.b3 << 24;
  if (in != in_) { in_ = in; cnt_ = 0; } else if (cnt_ < DEBOUNCE) cnt_++;
  uint32_t old = stable_;
  if (cnt_ >= DEBOUNCE - 1) stable_ = in;
  auto down = [&](int port, int bit) { return !(stable_ >> (port * 8 + bit) & 1); };
  auto fell = [&](int port, int bit) { return !first_ && down(port, bit) && (old >> (port * 8 + bit) & 1); };
  auto rose = [&](int port, int bit) { return !first_ && !down(port, bit) && !(old >> (port * 8 + bit) & 1); };

  // przyciski cyklu: miekkie sterowanie programem
  if (fell(1, KW2A_START)) push(KW_EV_START, 0, true);
  if (rose(1, KW2A_START)) push(KW_EV_START, 0, false);
  if (fell(1, KW2A_CSTOP)) push(KW_EV_CSTOP, 0, true);
  if (rose(1, KW2A_CSTOP)) push(KW_EV_CSTOP, 0, false);
  if (fell(1, KW2A_PAUSE)) push(KW_EV_PAUSE, 0, true);

  // klawiatura 4x4: jeden klawisz naraz (dwa i wiecej: ignoruj, membrana nie ma diod)
  uint16_t keys = 0;
  for (int row = 0; row < 4; row++) for (int c = 0; c < 4; c++) if (!(r.keyCols[row] >> (4 + c) & 1)) keys |= 1u << (row * 4 + c);
  if (keys & (keys - 1)) keys = keyStable_ == 0xFFFF ? 0 : keyStable_;
  if (keys != keys_) { keys_ = keys; keyCnt_ = 0; } else if (keyCnt_ < DEBOUNCE) keyCnt_++;
  if (keyCnt_ >= DEBOUNCE - 1 && keys != keyStable_) {
    for (int i = 0; i < 16 && keyStable_ != 0xFFFF; i++) if (keyStable_ >> i & 1) push(KW_EV_KEY, KEYS[i], false);
    for (int i = 0; i < 16 && !first_ && keyStable_ != 0xFFFF; i++) if (keys >> i & 1) push(KW_EV_KEY, KEYS[i], true);
    keyStable_ = keys;
  }

  // stan maszyny
  s_.pilz = r.pilz;
  s_.alarm = !down(3, KW3B_KALM);
  s_.estopPressed = !down(2, KW2B_ESTOP);          // styk NC: rozwarty = wcisniety
  s_.spin.stop = down(1, KW2A_SPSTOP);
  s_.spin.dir = down(1, KW2A_FWD) ? 1 : down(1, KW2A_REV) ? -1 : 0;
  s_.spin.jog = down(1, KW2A_JOGF) ? 1 : down(2, KW2B_JOGB) ? -1 : 0;
  s_.spin.reset = down(1, KW2A_RST);
  s_.spin.safe = down(3, KW3B_PERM) && r.pilz && !s_.alarm;
  // +24 V dla przelacznika S9 jest dopiero za Pilzem i za STOP: bez niego nie wiadomo, gdzie stoi, wiec zostaje ostatni znany stan
  if (first_) s_.autoMode = true;
  if (r.pilz && !s_.spin.stop && cnt_ >= DEBOUNCE - 1) s_.autoMode = down(3, KW3B_AUT);
  if (!first_ && !s_.autoMode && (fell(1, KW2A_JOGF) || fell(2, KW2B_JOGB) || fell(0, KW1B_SPL))) push(KW_EV_NOELS, 0, true);      // JOG and Spindle Lock need the ELS: say so
  if (fell(0, KW1B_SPL) && (lock_ || (!running_ && still_ && s_.spin.safe && s_.autoMode))) lock_ = !lock_;
  if (!s_.spin.safe || !s_.autoMode) lock_ = false;
  s_.spin.lock = lock_;
  s_.joyButton = down(0, KW1B_JBTN);
  s_.mql = down(2, KW2B_MQL);
  s_.carriage = down(2, KW2B_CL);
  s_.manual = down(2, KW2B_T3);
  if (fell(1, KW2A_RST) && s_.alarm) almUntil_ = ms + 200;

  // pokretlo: filtr i 1 % martwej strefy na koncach
  float p = r.adc[0] / 4095.0f;
  pot_ = pot_ < 0 ? p : pot_ + 0.2f * (p - pot_);
  float q = (pot_ - 0.01f) / 0.98f;
  s_.pot = q < 0 ? 0 : q > 1 ? 1 : q;
  for (int i = 0; i < 3; i++) s_.joy[i] = r.adc[i + 1];
  if (cnt_ >= DEBOUNCE - 1) first_ = false;
}

uint8_t KwIoLogic::outputs(const KwIoCmd& c, uint32_t ms) {
  uint8_t o = 0;
  bool el = s_.autoMode && s_.spin.safe;
  int dir = el ? c.runDir : 0;
  // tryb pozycji (SP_POS -> DI3 serwa, C00.00 = 3) wlacza sie tylko na stojacym wrzecionie; wylaczony = predkosc 0-10 V
  pos_ = el && !dir && (lock_ || c.hold) && (pos_ || c.rpmNow < 10);
  if (dir || pos_) o |= 1 << KW3A_SPRUN;
  running_ = dir != 0;
  still_ = c.rpmNow < 10;
  if (dir) rev_ = dir < 0;                    // po zatrzymaniu zostaje ostatni kierunek, zeby serwo hamowalo normalnie
  if (rev_ && el) o |= 1 << KW3A_SPREV;
  if (pos_) o |= 1 << KW3A_SPPOS;
  if (el && lock_) o |= 1 << KW3A_LSPL;
  if (c.axesOn && s_.pilz) o |= 1 << KW3A_AXEN;
  if ((int32_t) (almUntil_ - ms) > 0) o |= 1 << KW3A_ALMRST;
  if (s_.mql) o |= 1 << KW3A_MQL;
  clamp_ = s_.carriage && (clamp_ || !c.zBusy);       // nigdy nie zaciska jadacego suportu; raz zacisnieta trzyma do puszczenia dzwigienki
  if (clamp_) o |= 1 << KW3A_CL;
  return o;
}

uint16_t KwIoLogic::dac(const KwIoCmd& c) const {
  if (!s_.autoMode || !s_.spin.safe || pos_ || c.runDir == 0 || c.maxRpm <= 0) return 0;
  float v = c.rpm / c.maxRpm * 10.0f / 9.9f * 4095.0f;      // 10 V = obroty maks. (C04.4B), pelna skala DAC = 9,9 V
  return v < 0 ? 0 : v > 4095 ? 4095 : (uint16_t) (v + 0.5f);
}
