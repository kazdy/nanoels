// KW fork: deklaracje hakow wolanych z h5.ino. Implementacja w kw_glue.h (dolaczony przed setup()).
#pragma once
#include <stdint.h>
#include <stddef.h>
struct Axis;

bool kwUiActive();                                     // nowy interfejs Nextion wlaczony
void kwSetup();                                        // setup(): preferencje, kolejki
void kwUiTick();                                       // taskDisplay: dotyk, rysowanie, status dla Pi
void kwUiFinal();                                      // taskDisplay: po zatrzymaniu awaryjnym
bool kwNextionMessage(const uint8_t* buf, int len);    // processNextionMessage(): zdarzenia dotyku sendxy
bool kwReadAction(int* code, bool* press);             // processKeypadEvent(): akcje z ekranu KW i z Pi
void kwKeypadTick();                                   // processKeypadEvent(): zadania czekajace na zmiane trybu
bool kwKbdForward(int keyCode, bool isPress);          // klawiatura fizyczna -> Pi (gdy Pi przechwycilo)
long kwGuideClamp(Axis* a, long posCopy, long delta);  // taskMoveZ/X: zatrzymanie na celu prowadzenia
void kwGuideIdle(Axis* a);                             // taskMoveZ/X: przyciski puszczone
bool kwHandleWsText(uint8_t num, uint8_t* payload, size_t length);  // WebSocket: protokol v2 (JSON)
void kwWsConnected(uint8_t num, bool connected);
void kwWifiLoop();                                     // taskWiFi: wysylka statusu do klientow v2
void kwRegisterRoutes();                               // registerWebRoutes(): /kw
