// KW fork: sprzet plytki KW-IO v4 na SPI (3x MCP23S17, MCP3204, MCP4922). Dolaczane tylko z kw_glue.h.
// Piny H5 opisane jako KEYBOARD, MISC, ZPULSE, XPULSE i JSIGNAL dostaja nowe funkcje DOPIERO, gdy plytka odpowie przy starcie.
// Bez plytki zostaje zwykly NanoELS (klawiatura PS/2, pokretla, joystick na GPIO).
#include <SPI.h>
#include "kw_io.h"

#define KWIO_MOSI 37
#define KWIO_MISO 36
#define KWIO_SCK 11
#define KWIO_CS_MCP 10
#define KWIO_CS_ETH 18
#define KWIO_CS_DAC 8
#define KWIO_CS_ADC 47
#define KWIO_PILZ 38               // transoptor: LOW = 24 V z Pilza 41-42 = NIE uzbrojony

static bool kwZBusy();      // kw_glue.h
static SPIClass kwSpi(HSPI);
static bool kwIoOk = false;
static KwIoLogic kwIo;
static KwIoState kwIoState = {};
static KwSpinRun kwSpinRun;
static KwTap kwTap;                        // TAP / DIE: liczy obroty co 5 ms
static QueueHandle_t kwIoQ = NULL;
static portMUX_TYPE kwIoMux = portMUX_INITIALIZER_UNLOCKED;
static volatile float kwIoRpm = 0;        // obroty zadane, liczy kwSpindleTick()
static volatile unsigned long kwIoErrors = 0;

static bool kwProgOn();                    // program trwa, takze w pauzie
static int kwProgCmd();
static bool kwTapStep(float* rpm);         // true = wrzecionem rzadzi teraz TAP

static uint8_t kwMcp(uint8_t addr, uint8_t reg, uint8_t val, bool read) {
  kwSpi.beginTransaction(SPISettings(8000000, MSBFIRST, SPI_MODE0));
  digitalWrite(KWIO_CS_MCP, LOW);
  kwSpi.transfer(0x40 | addr << 1 | (read ? 1 : 0));
  kwSpi.transfer(reg);
  uint8_t r = kwSpi.transfer(val);
  digitalWrite(KWIO_CS_MCP, HIGH);
  kwSpi.endTransaction();
  return r;
}
static void kwMcpW(uint8_t addr, uint8_t reg, uint8_t val) { kwMcp(addr, reg, val, false); }
static uint8_t kwMcpR(uint8_t addr, uint8_t reg) { return kwMcp(addr, reg, 0, true); }

static uint16_t kwAdcRead(int ch) {
  kwSpi.beginTransaction(SPISettings(1000000, MSBFIRST, SPI_MODE0));
  digitalWrite(KWIO_CS_ADC, LOW);
  kwSpi.transfer(0x06 | ch >> 2);
  uint8_t hi = kwSpi.transfer(ch << 6);
  uint8_t lo = kwSpi.transfer(0);
  digitalWrite(KWIO_CS_ADC, HIGH);
  kwSpi.endTransaction();
  return (hi & 0x0F) << 8 | lo;
}

static void kwDacWrite(uint16_t v) {      // kanal A, wzmocnienie 1x, wlaczony
  kwSpi.beginTransaction(SPISettings(8000000, MSBFIRST, SPI_MODE0));
  digitalWrite(KWIO_CS_DAC, LOW);
  kwSpi.transfer16(0x3000 | (v & 0x0FFF));
  digitalWrite(KWIO_CS_DAC, HIGH);
  kwSpi.endTransaction();
}

// rejestry (IOCON.BANK = 0)
enum { MCP_IODIRA = 0x00, MCP_IODIRB = 0x01, MCP_DEFVALA = 0x06, MCP_IOCON = 0x0A, MCP_GPPUA = 0x0C, MCP_GPPUB = 0x0D, MCP_GPIOA = 0x12, MCP_GPIOB = 0x13, MCP_OLATA = 0x14 };

static void kwIoConfig() {
  kwMcpW(0, MCP_IOCON, 0x0C);             // HAEN + ODR; przed HAEN wszystkie trzy sluchaja adresu 0
  for (int a = 1; a < 3; a++) kwMcpW(a, MCP_IOCON, 0x0C);
  kwMcpW(2, MCP_OLATA, 0);                // najpierw stan 0, potem kierunek: wyjscia nie mrugna
  kwMcpW(2, MCP_IODIRA, 0x00);
  kwMcpW(2, MCP_GPPUB, 0xFF);
  kwMcpW(0, MCP_OLATA, 0x00);
  kwMcpW(0, MCP_IODIRA, 0xFF);
  kwMcpW(0, MCP_GPPUA, 0xFF);
  kwMcpW(0, MCP_GPPUB, 0xFF);
  kwMcpW(1, MCP_GPPUA, 0xFF);
  kwMcpW(1, MCP_GPPUB, 0xFF);
}

// Czy plytka jest: trzy uklady musza zapamietac trzy rozne wartosci (nieuzywany rejestr DEFVAL).
static bool kwIoProbe() {
  static const uint8_t cs[4] = {KWIO_CS_MCP, KWIO_CS_ETH, KWIO_CS_DAC, KWIO_CS_ADC};
  for (uint8_t p : cs) { digitalWrite(p, HIGH); pinMode(p, OUTPUT); }
  kwSpi.begin(KWIO_SCK, KWIO_MISO, KWIO_MOSI, -1);
  kwMcpW(0, MCP_IOCON, 0x0C);
  bool ok = true;
  for (int a = 0; a < 3; a++) kwMcpW(a, MCP_DEFVALA, 0x51 + a * 0x15);
  for (int a = 0; a < 3; a++) ok = ok && kwMcpR(a, MCP_DEFVALA) == 0x51 + a * 0x15;
  if (ok) return true;
  kwSpi.end();
  for (uint8_t p : cs) pinMode(p, INPUT);
  pinMode(KWIO_SCK, INPUT); pinMode(KWIO_MISO, INPUT); pinMode(KWIO_MOSI, INPUT);
  return false;
}

static void kwIoTask(void*) {
  TickType_t wake = xTaskGetTickCount();
  uint8_t out = 0; uint16_t dac = 0xFFFF; int n = 0;
  while (true) {
    KwIoRaw r;
    for (int row = 0; row < 4; row++) {     // jeden wiersz na 0 V, reszta jako wejscia z podciaganiem
      kwMcpW(0, MCP_IODIRA, 0xFF & ~(1 << row));
      delayMicroseconds(5);
      r.keyCols[row] = kwMcpR(0, MCP_GPIOA);
    }
    kwMcpW(0, MCP_IODIRA, 0xFF);
    r.b1 = kwMcpR(0, MCP_GPIOB);
    r.a2 = kwMcpR(1, MCP_GPIOA);
    r.b2 = kwMcpR(1, MCP_GPIOB);
    r.b3 = kwMcpR(2, MCP_GPIOB);
    r.pilz = digitalRead(KWIO_PILZ) == HIGH;
    for (int ch = 0; ch < 4; ch++) r.adc[ch] = kwAdcRead(ch);
    kwIo.step(r, millis());
    float want = kwIoRpm;
    bool tap = kwTapStep(&want);
    kwSpinRun.program(kwProgOn(), kwProgCmd(), tap ? kwTap.speed() : getApproxRpm(), kwIo.state().autoMode);
    kwSpinRun.update(kwIo.state().spin);
    int run = kwSpinRun.runDir(), jog = kwSpinRun.jogDir();
    KwIoCmd c = {run ? run : jog, run ? want : 30.0f, KW_MAX_RPM, getApproxRpm(), kwAxesOn(), kwSpinStopped && ACTIVE_Y, kwZBusy()};
    uint8_t o = kwIo.outputs(c, millis());
    uint16_t v = kwIo.dac(c);
    if (o != out || n % 40 == 0) kwMcpW(2, MCP_OLATA, out = o);
    if (v != dac || n % 40 == 0) kwDacWrite(dac = v);
    // co 200 ms: czy uklady pamietaja konfiguracje (zanik 3,3 V, zaklocenie); wyjscia 0 do czasu naprawy
    if (++n % 40 == 0 && (kwMcpR(2, MCP_IODIRA) != 0x00 || kwMcpR(1, MCP_GPPUA) != 0xFF || kwMcpR(0, MCP_GPPUA) != 0xFF)) { kwIoErrors = kwIoErrors + 1; kwIoConfig(); out = 0; }
    portENTER_CRITICAL(&kwIoMux);
    kwIoState = kwIo.state();
    portEXIT_CRITICAL(&kwIoMux);
    KwIoEvent e;
    while (kwIo.event(&e)) xQueueSend(kwIoQ, &e, 0);
    vTaskDelayUntil(&wake, pdMS_TO_TICKS(5));
  }
}

static KwIoState kwIoGet() {
  portENTER_CRITICAL(&kwIoMux);
  KwIoState s = kwIoState;
  portEXIT_CRITICAL(&kwIoMux);
  return s;
}

// setup(): przed joystickiem i klawiatura
bool kwIoBegin() {
  if (!kwIoProbe()) return false;
  kwIoConfig();
  kwDacWrite(0);
  for (int p : {4, 5, 6, KWIO_PILZ}) pinMode(p, INPUT);   // wyjscia transoptorow z podciaganiem na plytce
  kwIoQ = xQueueCreate(24, sizeof(KwIoEvent));
  kwIoOk = true;
  xTaskCreatePinnedToCore(kwIoTask, "kwIo", 4096, NULL, 2, NULL, 0);
  return true;
}
bool kwIoPresent() { return kwIoOk; }
int kwIoJoy(int axis) { return kwIoGet().joy[axis]; }      // 0 X, 1 Z, 2 Y
bool kwIoJoyButton() { return kwIoGet().joyButton; }
