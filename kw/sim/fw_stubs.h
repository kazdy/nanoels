// Arduino, FreeRTOS, ESP32 and library stubs for running the WHOLE h5.ino on a computer (see fw_test.cpp).
// Tasks are coroutines, time is simulated (kwNowUs), the flash is a map, the KW-IO board is emulated on SPI register level.
#pragma once
#ifndef _XOPEN_SOURCE
#define _XOPEN_SOURCE 700
#endif
#define _DARWIN_C_SOURCE
#include <ucontext.h>
#include <algorithm>
#include <climits>
#include <cmath>
#include <cstdarg>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <deque>
#include <functional>
#include <initializer_list>
#include <iostream>
#include <map>
#include <memory>
#include <random>
#include <sstream>
#include <string>
#include <type_traits>
#include <vector>
#include <ctype.h>
using std::abs; using std::round; using std::isnan;

#ifndef FW_ONLY_LONG                 // kw_ui.cpp has no Arduino in it
// ---------------------------------------------------------------- time and tasks
static uint64_t kwNowUs = 1000000;
struct HostTask { ucontext_t ctx; std::vector<char> stack; void (*fn)(void*); void* arg; std::string name; uint64_t wake = 0; bool done = false; };
static std::vector<HostTask*> hostTasks;
static HostTask* hostCur = nullptr;                 // the task that runs now, NULL = the motion loop / the test
static ucontext_t hostMain;
static bool hostFuzz = false;                       // true: tasks are also switched inside functions, to find races
static std::mt19937 hostRng(1);

static void hostEntry() { HostTask* t = hostCur; t->fn(t->arg); t->done = true; swapcontext(&t->ctx, &hostMain); }
static void hostResume(HostTask* t) {
  if (hostCur || t->done || t->wake > kwNowUs) return;
  hostCur = t;
  swapcontext(&hostMain, &t->ctx);
  hostCur = nullptr;
}
static void hostRunTasks() { for (size_t i = 0; i < hostTasks.size(); i++) hostResume(hostTasks[i]); }
static void hostYield() { if (hostCur) { HostTask* t = hostCur; swapcontext(&t->ctx, &hostMain); } }
static void hostSleep(uint64_t us) {
  if (hostCur) { hostCur->wake = kwNowUs + us; hostYield(); }
  else for (uint64_t end = kwNowUs + us; kwNowUs < end;) { kwNowUs += 50; hostRunTasks(); }
}
// a place where the other core may get in between two statements
static void hostRace() {
  if (!hostFuzz) return;
  static bool in = false;
  if (hostRng() % 23) return;
  if (hostCur) hostYield();
  else if (!in && !hostTasks.empty()) { in = true; hostResume(hostTasks[hostRng() % hostTasks.size()]); in = false; }
}

typedef uint8_t byte;
typedef uint32_t TickType_t;
typedef int BaseType_t;
#define pdTRUE 1
#define pdPASS 1
#define pdFALSE 0
#define portTICK_PERIOD_MS 1
#define portMAX_DELAY 0xFFFFFFFFu
#define pdMS_TO_TICKS(x) (x)
#define taskYIELD() hostYield()
struct portMUX_TYPE { int x; };
#define portMUX_INITIALIZER_UNLOCKED {0}
static inline void portENTER_CRITICAL(portMUX_TYPE*) {}
static inline void portEXIT_CRITICAL(portMUX_TYPE*) {}
static inline uint32_t millis() { hostRace(); return (uint32_t) (kwNowUs / 1000); }
static inline uint32_t micros() { hostRace(); return (uint32_t) kwNowUs; }
static inline void delay(uint32_t ms) { hostSleep(ms * 1000ull); }
static inline void vTaskDelay(uint32_t ms) { hostSleep(ms * 1000ull); }
static inline void delayMicroseconds(int) {}
static inline TickType_t xTaskGetTickCount() { return (TickType_t) (kwNowUs / 1000); }
static inline void vTaskDelayUntil(TickType_t* w, TickType_t d) { *w += d; int32_t left = (int32_t) (*w - xTaskGetTickCount()); if (left > 0) hostSleep(left * 1000ull); else hostYield(); }
typedef void* TaskHandle_t;
static inline TaskHandle_t xTaskGetCurrentTaskHandle() { return hostCur ? (void*) hostCur : (void*) 1; }      // the motion loop and the test are task 1
static inline void vTaskDelete(void*) { if (hostCur) { hostCur->done = true; hostYield(); } }
static inline BaseType_t xTaskCreatePinnedToCore(void (*fn)(void*), const char* name, int, void* arg, int, void*, int) {
  HostTask* t = new HostTask; t->fn = fn; t->arg = arg; t->name = name; t->stack.resize(512 * 1024);
  getcontext(&t->ctx); t->ctx.uc_stack.ss_sp = t->stack.data(); t->ctx.uc_stack.ss_size = t->stack.size(); t->ctx.uc_link = &hostMain;
  makecontext(&t->ctx, hostEntry, 0);
  hostTasks.push_back(t);
  return pdPASS;
}
struct HostSem { bool taken = false; };
typedef HostSem* SemaphoreHandle_t;
static inline SemaphoreHandle_t xSemaphoreCreateMutex() { return new HostSem; }
static inline BaseType_t xSemaphoreTake(SemaphoreHandle_t s, uint32_t ms) {
  hostRace();
  uint64_t end = kwNowUs + (ms == portMAX_DELAY ? 1000000000ull : ms * 1000ull);
  while (s->taken) {
    if (kwNowUs >= end) return pdFALSE;
    if (hostCur) hostYield(); else { kwNowUs += 20; hostRunTasks(); }
  }
  s->taken = true;
  return pdTRUE;
}
static inline void xSemaphoreGive(SemaphoreHandle_t s) { s->taken = false; }
struct HostQueue { size_t len, size; std::deque<std::vector<uint8_t>> q; };
typedef HostQueue* QueueHandle_t;
static inline QueueHandle_t xQueueCreate(int len, size_t size) { return new HostQueue{(size_t) len, size, {}}; }
static int hostQueueFull = 0;
static inline BaseType_t xQueueSend(QueueHandle_t q, const void* v, uint32_t) { if (q->q.size() >= q->len) { hostQueueFull++; return pdFALSE; } q->q.emplace_back((const uint8_t*) v, (const uint8_t*) v + q->size); return pdTRUE; }
static inline BaseType_t xQueueReceive(QueueHandle_t q, void* v, uint32_t) { hostRace(); if (q->q.empty()) return pdFALSE; memcpy(v, q->q.front().data(), q->size); q->q.pop_front(); return pdTRUE; }

// ---------------------------------------------------------------- Arduino
class String {
 public:
  std::string s;
  String() {}
  String(const char* c) : s(c ? c : "") {}
  String(const std::string& c) : s(c) {}
  String(char c) : s(1, c) {}
  String(unsigned char v) : s(std::to_string(v)) {}
  String(int v) : s(std::to_string(v)) {}
  String(unsigned int v) : s(std::to_string(v)) {}
  String(long v) : s(std::to_string(v)) {}
  String(unsigned long v) : s(std::to_string(v)) {}
  String(double v, int d = 2) { char b[64]; ::snprintf(b, sizeof(b), "%.*f", d, v); s = b; }
  String(float v, int d = 2) : String((double) v, d) {}
  size_t length() const { return s.size(); }
  const char* c_str() const { return s.c_str(); }
  char charAt(size_t i) const { return i < s.size() ? s[i] : 0; }
  char operator[](size_t i) const { return charAt(i); }
  void reserve(size_t n) { s.reserve(n); }
  void concat(const char* b, size_t n) { s.append(b, n); }
  String substring(size_t a) const { return a >= s.size() ? String() : String(s.substr(a)); }
  String substring(size_t a, size_t b) const { if (a > b) std::swap(a, b); if (a >= s.size()) return String(); return String(s.substr(a, b - a)); }
  int indexOf(char c, size_t from = 0) const { size_t p = s.find(c, from); return p == std::string::npos ? -1 : (int) p; }
  int indexOf(const char* c, size_t from = 0) const { size_t p = s.find(c, from); return p == std::string::npos ? -1 : (int) p; }
  bool endsWith(const String& e) const { return s.size() >= e.s.size() && s.compare(s.size() - e.s.size(), e.s.size(), e.s) == 0; }
  bool startsWith(const String& e) const { return s.compare(0, e.s.size(), e.s) == 0; }
  int toInt() const { return atoi(s.c_str()); }
  float toFloat() const { return (float) atof(s.c_str()); }
  void trim() { size_t a = 0, b = s.size(); while (a < b && isspace((unsigned char) s[a])) a++; while (b > a && isspace((unsigned char) s[b - 1])) b--; s = s.substr(a, b - a); }
  void toLowerCase() { for (char& c : s) c = tolower(c); }
  void toUpperCase() { for (char& c : s) c = toupper(c); }
  bool equalsIgnoreCase(const String& o) const { return strcasecmp(s.c_str(), o.s.c_str()) == 0; }
  void replace(const String& a, const String& b) { size_t p = 0; while (a.s.size() && (p = s.find(a.s, p)) != std::string::npos) { s.replace(p, a.s.size(), b.s); p += b.s.size(); } }
  void remove(size_t i) { if (i < s.size()) s.resize(i); }
  void remove(size_t i, size_t n) { if (i < s.size()) s.erase(i, n); }
  template <class T> String& operator+=(const T& v) { s += String(v).s; return *this; }
  bool operator==(const String& o) const { return s == o.s; }
  bool operator!=(const String& o) const { return s != o.s; }
  explicit operator bool() const { return true; }
};
template <class S, class T, class = typename std::enable_if<std::is_same<S, String>::value>::type> static inline String operator+(const S& a, const T& b) { String r(a); r += b; return r; }
template <class T, class = typename std::enable_if<std::is_same<T, String>::value>::type> static inline String operator+(const char* a, const T& b) { String r(a); r += b; return r; }
#define HALF_PI 1.5707963267948966
template <class A, class B> static inline typename std::common_type<A, B>::type min(A a, B b) { return b < a ? b : a; }
template <class A, class B> static inline typename std::common_type<A, B>::type max(A a, B b) { return a < b ? b : a; }
static inline bool isDigit(int c) { return isdigit(c); }
static inline bool isAlphaNumeric(int c) { return isalnum(c); }
static inline char* dtostrf(double v, int w, int p, char* b) { sprintf(b, "%*.*f", w, p, v); return b; }
#define PROGMEM
#define PSTR(x) x
#define IRAM_ATTR
#define F(x) x
#define LOW 0
#define HIGH 1
#define INPUT 0
#define OUTPUT 1
#define INPUT_PULLUP 2
#define INPUT_PULLDOWN 3
#define MSBFIRST 1
#define SPI_MODE0 0
#define HSPI 1
#define SERIAL_8N1 0
#define ESP_ERROR_CHECK(x) (void) (x)
#define APB_CLK_FREQ 80000000
static int hostPins[64], hostFalls[64];              // hostFalls: how often a pin went low (STEP pulses)
static void hostPinWrite(int p, int v);
static inline void digitalWrite(int p, int v) { hostPinWrite(p, v); if (!v && hostPins[p & 63]) hostFalls[p & 63]++; hostPins[p & 63] = v; }
static inline int digitalRead(int p) { return hostPins[p & 63]; }
static inline void pinMode(int, int) {}
static inline int analogRead(int) { return 2048; }
static inline void analogReadResolution(int) {}

struct HostSerial {
  int baud = 0;
  std::string out, line; std::deque<uint8_t> in; std::function<void(const std::string&)> onCmd;
  int ff = 0;
  template <class T> void print(const T& v) { put(String(v).s); }
  template <class T> void println(const T& v) { put(String(v).s + "\n"); }
  void println() {}
  void put(const std::string& v) { hostRace(); if (onCmd) line += v; }
  void write(uint8_t b) { if (!onCmd) return; if (b == 0xFF) { if (++ff == 3) { ff = 0; onCmd(line); line.clear(); } } else line += (char) b; }
  void write(const uint8_t*, size_t) {}
  void begin(int b, int = 0, int = 0, int = 0) { baud = b; }
  void flush() {}
  void updateBaudRate(int b) { baud = b; }
  int available() { return (int) in.size(); }
  int read() { if (in.empty()) return -1; int b = in.front(); in.pop_front(); return b; }
};
static HostSerial Serial, Serial1;
struct { void restart() {} int getFreeHeap() { return 200000; } } ESP;

// ---------------------------------------------------------------- flash
static std::map<std::string, std::string> hostFs;
class File {
 public:
  std::string p_; size_t p = 0; bool ok = false, dir = false, w = false; std::vector<std::string> list;
  explicit operator bool() const { return ok; }
  String name() const { size_t i = p_.rfind('/'); return String(i == std::string::npos ? p_ : p_.substr(i + 1)); }
  String path() const { return String(p_); }
  bool isDirectory() const { return dir; }
  size_t size() const { auto i = hostFs.find(p_); return i == hostFs.end() ? 0 : i->second.size(); }
  int available() const { return (int) (size() - p); }
  bool seek(size_t i) { p = i; return i <= size(); }
  size_t read(uint8_t* b, size_t n) { auto i = hostFs.find(p_); if (i == hostFs.end() || p >= i->second.size()) return 0; n = std::min(n, i->second.size() - p); memcpy(b, i->second.data() + p, n); p += n; return n; }
  size_t readBytes(char* b, size_t n) { return read((uint8_t*) b, n); }
  size_t print(const String& v) { hostFs[p_] += v.s; return v.length(); }
  void close() { ok = false; }
  File openNextFile() { File f; while (p < list.size()) { f.p_ = list[p++]; if (hostFs.count(f.p_)) { f.ok = true; return f; } } return f; }
};
struct HostLittleFs {
  bool begin(bool) { return true; }
  File open(const String& path, const char* m = "r") {
    hostRace();
    File f; f.p_ = path.s;
    if (path.s == "/") { f.ok = f.dir = true; for (auto& i : hostFs) f.list.push_back(i.first); return f; }
    if (*m == 'w') { hostFs[f.p_] = ""; f.ok = f.w = true; } else f.ok = hostFs.count(f.p_) > 0;
    return f;
  }
  bool exists(const String& p) { return hostFs.count(p.s) > 0; }
  bool remove(const String& p) { return hostFs.erase(p.s) > 0; }
  bool rename(const String& a, const String& b) { auto i = hostFs.find(a.s); if (i == hostFs.end()) return false; hostFs[b.s] = i->second; hostFs.erase(a.s); return true; }
  size_t totalBytes() { return 7000000; }
  size_t usedBytes() { size_t n = 0; for (auto& i : hostFs) n += i.second.size(); return n; }
};
static HostLittleFs LittleFS;

static std::map<std::string, std::string> hostPrefs;
class Preferences {
  std::string ns;
  std::string k(const char* key) { return ns + "." + key; }
  template <class T> void put(const char* key, T v) { std::ostringstream o; o.precision(12); o << v; hostPrefs[k(key)] = o.str(); }
  double num(const char* key, double d) { auto i = hostPrefs.find(k(key)); return i == hostPrefs.end() ? d : atof(i->second.c_str()); }
 public:
  bool begin(const char* n, bool = false) { ns = n; return true; }
  void end() {}
  void clear() { for (auto i = hostPrefs.begin(); i != hostPrefs.end();) if (i->first.compare(0, ns.size() + 1, ns + ".") == 0) i = hostPrefs.erase(i); else ++i; }
  bool isKey(const char* key) { return hostPrefs.count(k(key)) > 0; }
  void remove(const char* key) { hostPrefs.erase(k(key)); }
  int getInt(const char* key, int d = 0) { return (int) num(key, d); }
  int getLong(const char* key, long d = 0) { return (int) num(key, d); }
  bool getBool(const char* key, bool d = false) { return num(key, d) != 0; }
  float getFloat(const char* key, float d = 0) { return (float) num(key, d); }
  String getString(const char* key, const String& d = "") { auto i = hostPrefs.find(k(key)); return i == hostPrefs.end() ? d : String(i->second); }
  void putUChar(const char* key, int v) { put(key, v); }
  int getUChar(const char* key, int d = 0) { return (int) num(key, d); }
  void putInt(const char* key, int v) { put(key, v); }
  void putLong(const char* key, long v) { put(key, v); }
  void putBool(const char* key, bool v) { put(key, v ? 1 : 0); }
  void putFloat(const char* key, float v) { put(key, v); }
  void putString(const char* key, const String& v) { hostPrefs[k(key)] = v.s; }
  size_t getBytes(const char*, void*, size_t) { return 0; }
  size_t putBytes(const char*, const void*, size_t n) { return n; }
  size_t getBytesLength(const char*) { return 0; }
};

// ---------------------------------------------------------------- network, never connected: the test calls kwHandleWsText() itself
enum { WL_CONNECTED = 3, WL_NO_SSID_AVAIL = 1, WL_CONNECT_FAILED = 4, WL_CONNECTION_LOST = 5, WL_DISCONNECTED = 6, WIFI_STA = 1, WIFI_AP = 2, HTTP_GET = 1, HTTP_POST = 2, U_FLASH = 0 };
enum WStype_t { WStype_CONNECTED, WStype_DISCONNECTED, WStype_TEXT };
struct IPAddress { String toString() const { return "10.0.0.2"; } };
struct { void mode(int) {} void begin(const char*, const char*) {} int status() { return WL_NO_SSID_AVAIL; } IPAddress localIP() { return {}; } IPAddress softAPIP() { return {}; } void disconnect(bool = false) {} bool softAP(const char*, const char*) { return true; } } WiFi;
enum { UPLOAD_FILE_START, UPLOAD_FILE_WRITE, UPLOAD_FILE_END, UPLOAD_FILE_ABORTED };
struct HTTPUpload { int status; String filename; size_t totalSize, currentSize; uint8_t buf[1]; };
struct WebServer {
  WebServer(int) {}
  HTTPUpload u;
  template <class... A> void on(A...) {}
  template <class... A> void send(A...) {}
  template <class... A> void send_P(A...) {}
  template <class... A> void sendHeader(A...) {}
  void begin() {} void handleClient() {}
  bool hasArg(const char*) { return false; } String arg(const char*) { return ""; } HTTPUpload& upload() { return u; }
};
static std::function<void(int, const std::string&)> hostWsOut;
struct WebSocketsServer {
  WebSocketsServer(int) {}
  void begin() {} void loop() {} template <class T> void onEvent(T) {}
  void broadcastTXT(const String&) {}
  void sendTXT(int n, const String& t) { if (hostWsOut) hostWsOut(n, t.s); }
  void sendTXT(int n, const char* t) { if (hostWsOut) hostWsOut(n, t); }
};
struct { bool begin(size_t, int) { return false; } size_t write(uint8_t*, size_t) { return 0; } bool end(bool) { return false; } void abort() {} const char* errorString() { return ""; } } Update;
#define PS2_BREAK 0x8000
struct PS2KeyAdvanced { std::deque<int> q; void begin(int, int) {} int available() { return (int) q.size(); } int read() { int v = q.front(); q.pop_front(); return v; } void echo() {} };

// ---------------------------------------------------------------- timers and pulse counters
struct hw_timer_t {};
static inline hw_timer_t* timerBegin(int) { return new hw_timer_t; }
static inline void timerStart(hw_timer_t*) {} static inline void timerStop(hw_timer_t*) {}
static inline void timerAlarm(hw_timer_t*, uint64_t, bool, uint64_t) {} static inline void timerWrite(hw_timer_t*, uint64_t) {}
static inline void timerAttachInterrupt(hw_timer_t*, void (*)()) {}
// like the real counter: it goes to 0 by itself at its limits; a pulse that comes between the reading and the clearing is lost (dir: the last one)
struct HostPcnt { int count = 0, lo = -32767, hi = 32767, dir = 0, gpio = -1, chans = 0; void add(int n) { dir = n < 0 ? -1 : 1; count += n; if (count >= hi) count -= hi; else if (count <= lo) count -= lo; } };
typedef HostPcnt* pcnt_unit_handle_t; typedef int* pcnt_channel_handle_t;
struct pcnt_unit_config_t { int low_limit, high_limit; }; struct pcnt_glitch_filter_config_t { uint64_t max_glitch_ns; }; struct pcnt_chan_config_t { int edge_gpio_num, level_gpio_num; };
enum { PCNT_CHANNEL_EDGE_ACTION_INCREASE, PCNT_CHANNEL_EDGE_ACTION_DECREASE, PCNT_CHANNEL_LEVEL_ACTION_KEEP, PCNT_CHANNEL_LEVEL_ACTION_INVERSE };
static std::vector<HostPcnt*> hostPcnt;             // [0] = the spindle encoder
static inline int pcnt_new_unit(pcnt_unit_config_t* c, pcnt_unit_handle_t* u) { *u = new HostPcnt; (*u)->lo = c->low_limit; (*u)->hi = c->high_limit; hostPcnt.push_back(*u); return 0; }
static inline int pcnt_new_channel(pcnt_unit_handle_t u, pcnt_chan_config_t* c, pcnt_channel_handle_t*) { if (!u->chans++) u->gpio = c->edge_gpio_num; return 0; }
template <class... A> static inline int pcnt_unit_set_glitch_filter(A...) { return 0; }
template <class... A> static inline int pcnt_channel_set_edge_action(A...) { return 0; }
template <class... A> static inline int pcnt_channel_set_level_action(A...) { return 0; }
static inline int pcnt_unit_enable(pcnt_unit_handle_t) { return 0; } static inline int pcnt_unit_start(pcnt_unit_handle_t) { return 0; }
static inline int pcnt_unit_clear_count(pcnt_unit_handle_t u) { u->count = -u->dir; return 0; }
static inline int pcnt_unit_get_count(pcnt_unit_handle_t u, int* c) { *c = u->count; return 0; }

// ---------------------------------------------------------------- KW-IO v4 on SPI: 3x MCP23S17, MCP3204, MCP4922
struct SPISettings { SPISettings(int, int, int) {} };
struct HostBoard {
  bool present = true;
  uint8_t reg[3][0x20] = {};
  uint8_t cols[4], b1 = 0xFF, a2 = 0xFF, b2 = 0xFF, b3 = 0xFF; uint16_t adc[4] = {0, 2048, 2048, 2048}, dac = 0;   // set by the panel model
  int cs = -1, n = 0; uint8_t b[3];
  uint8_t outputs() const { return reg[2][0x14]; }
  uint8_t read(int a, int r) const {
    if (r == 0x12 && a == 0) { uint8_t v = 0xFF; for (int i = 0; i < 4; i++) if (!(reg[0][0] >> i & 1)) v &= cols[i]; return v; }   // the row at 0 V
    if (r == 0x13) return a == 0 ? b1 : a == 1 ? b2 : b3;
    if (r == 0x12 && a == 1) return a2;
    return reg[a][r & 0x1F];
  }
  uint8_t byteIn(uint8_t v) {
    uint8_t out = 0;
    if (n < 3) b[n] = v;
    if (cs == 10 && n == 2 && present) { int a = b[0] >> 1 & 3; if (a < 3) { if (b[0] & 1) out = read(a, b[1]); else reg[a][b[1] & 0x1F] = v; } }
    if (cs == 47) { int ch = (b[0] & 1) << 2 | (n >= 1 ? b[1] >> 6 : 0); if (n == 1) out = adc[ch & 3] >> 8; if (n == 2) out = adc[ch & 3] & 255; }
    n++;
    return out;
  }
};
static HostBoard hostBoard;
static void hostPinWrite(int p, int v) { if (p == 10 || p == 8 || p == 47) { if (!v) { hostBoard.cs = p; hostBoard.n = 0; } else if (hostBoard.cs == p) hostBoard.cs = -1; } }
struct SPIClass {
  SPIClass(int) {}
  void begin(int, int, int, int) {} void end() {}
  void beginTransaction(SPISettings) {} void endTransaction() {}
  uint8_t transfer(uint8_t v) { return hostBoard.byteIn(v); }
  uint16_t transfer16(uint16_t v) { if (hostBoard.cs == 8) hostBoard.dac = v & 0x0FFF; return 0; }
};

#endif
// the ESP32 has a 32 bit long: the same overflows and the same LONG_MAX here. After this file: #define long int.
static inline int host_vsnprintf(char* b, size_t n, const char* f, va_list a) {
  std::string g;
  for (bool in = false; *f; f++) { if (*f == '%') in = !in; else if (in && *f == 'l') continue; else if (in && isalpha((unsigned char) *f)) in = false; g += *f; }
  return vsnprintf(b, n, g.c_str(), a);
}
static inline int host_snprintf(char* b, size_t n, const char* f, ...) { va_list a; va_start(a, f); int r = host_vsnprintf(b, n, f, a); va_end(a); return r; }
#undef LONG_MAX
#undef LONG_MIN
#define LONG_MAX INT_MAX
#define LONG_MIN INT_MIN
#define snprintf host_snprintf
#define vsnprintf host_vsnprintf
