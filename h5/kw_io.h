// KW fork: plytka KW-IO v4 (els/pcb w repo kaz_works_). Czysta logika: surowe stany wejsc -> zdarzenia przyciskow i stan panelu,
// stan sterowania -> wyjscia i DAC. Bez sprzetu, testy: kw/sim/io_test.cpp. Obsluga SPI: kw_io_hw.h.
#pragma once
#include <stdint.h>
#include "kw_spindle.h"

// Bity wejsc: MCP #1 port B, MCP #2 porty A i B, MCP #3 port B. Styki zwieraja do masy, transoptory tez: 0 = wcisniety / 24 V.
enum { KW1B_JBTN = 0, KW1B_SPL = 1 };
enum { KW2A_START = 0, KW2A_PAUSE, KW2A_CSTOP, KW2A_SPSTOP, KW2A_FWD, KW2A_REV, KW2A_JOGF, KW2A_RST };
enum { KW2B_JOGB = 0, KW2B_CL, KW2B_MQL, KW2B_ESTOP, KW2B_T3, KW2B_T4, KW2B_T5, KW2B_T6 };
enum { KW3B_KALM = 0, KW3B_R18, KW3B_AUT, KW3B_PERM };
// Wyjscia: MCP #3 port A (1 = zalaczone)
enum { KW3A_SPRUN = 0, KW3A_SPREV, KW3A_SPPOS, KW3A_AXEN, KW3A_ALMRST, KW3A_MQL, KW3A_CL, KW3A_LSPL };

struct KwIoRaw {
  uint8_t keyCols[4];    // MCP #1 port A bity 4..7 (kolumny) przy aktywnym wierszu 0..3; 0 = wcisniety
  uint8_t b1, a2, b2, b3;
  bool pilz;             // Pilz uzbrojony (GPIO38: 41-42 podaje 24 V, gdy NIE jest uzbrojony)
  uint16_t adc[4];       // SPEED, X, Z, Y: 0..4095
};

enum KwIoEventType { KW_EV_NONE = 0, KW_EV_KEY, KW_EV_START, KW_EV_CSTOP, KW_EV_PAUSE, KW_EV_NOELS };
struct KwIoEvent { uint8_t type; char key; bool press; };

struct KwIoState {       // stan panelu po odfiltrowaniu drgan
  KwSpinPanel spin;
  bool autoMode;         // przelacznik SPINDLE: ELS
  bool manual;           // dzwignia MODE (KW2B_T3): zwarta = MANUAL, otwarta = AUTO
  bool pilz, alarm, estopPressed, joyButton, mql, carriage;
  float pot;             // 0..1
  uint16_t joy[3];       // X, Z, Y
};

struct KwIoCmd {         // co ma robic wrzeciono i reszta (ELS); w BYPASS wyjscia wrzeciona sa wylaczone
  int runDir;            // 1, 0, -1 (praca albo JOG)
  float rpm, maxRpm;
  int rpmNow;            // z enkodera: Spindle Lock dopiero, gdy wrzeciono stoi
  bool axesOn;
  bool hold;             // program indeksuje os C (po M5): serwo w trybie pozycji jak przy Spindle Lock
  bool zBusy;            // Z jedzie: blokada suportu zaciska sie dopiero, gdy stanie
};

class KwIoLogic {
 public:
  void step(const KwIoRaw& r, uint32_t ms);           // co ok. 5 ms
  bool event(KwIoEvent* e);                           // kolejne zdarzenie przycisku
  const KwIoState& state() const { return s_; }
  uint8_t outputs(const KwIoCmd& c, uint32_t ms);     // port A MCP #3
  uint16_t dac(const KwIoCmd& c) const;               // 0..4095 dla 0..9,9 V

 private:
  void push(uint8_t t, char k, bool p);
  KwIoState s_ = {};
  KwIoEvent q_[16];
  uint8_t head_ = 0, tail_ = 0;
  uint32_t in_ = 0xFFFFFFFF, stable_ = 0xFFFFFFFF, keys_ = 0xFFFF, keyStable_ = 0xFFFF;
  uint8_t cnt_ = 0, keyCnt_ = 0;
  bool first_ = true, lock_ = false, clamp_ = false;
  float pot_ = -1;
  bool running_ = false, pos_ = false, still_ = true, rev_ = false;
  uint32_t almUntil_ = 0;
};
