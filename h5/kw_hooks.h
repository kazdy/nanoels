// KW fork: deklaracje hakow wolanych z h5.ino. Implementacja w kw_glue.h (dolaczony przed setup()).
#pragma once
#include <stdint.h>
#include <stddef.h>
struct Axis;

bool kwUiActive();                                     // nowy interfejs Nextion wlaczony
void kwSetup();                                        // setup(): preferencje, kolejki
void kwUiTick();                                       // taskDisplay: dotyk, rysowanie, status dla Pi
void kwUiFinal();                                      // taskDisplay: po zatrzymaniu awaryjnym
void kwNextionSlow();                                  // przed TFT: wyswietlacz z powrotem na 115200
bool kwNextionMessage(const uint8_t* buf, int len);    // processNextionMessage(): zdarzenia dotyku sendxy
bool kwReadAction(int* code, bool* press);             // processKeypadEvent(): akcje z ekranu KW i z Pi
void kwKeypadTick();                                   // processKeypadEvent(): zadania czekajace na zmiane trybu
bool kwKbdForward(int keyCode, bool isPress);          // klawiatura fizyczna -> Pi (gdy Pi przechwycilo)
bool kwManualStart();                                  // buttonOnOffPress: zielony START w MANUAL powtarza ostatnia os i kierunek
bool kwSpinMoved(int delta);                           // processSpindleCounter(): kazdy ruch enkodera; true = MANUAL czeka na kat zapamietanego gwintu
long kwGearPos(Axis* a);                               // modeGearbox(): miejsce osi za wrzecionem
bool kwHoldStart();                                    // buttonOnOffPress: START puszcza program po PAUZIE albo zatrzymanym wrzecionie
bool kwIoBegin();                                      // setup(): plytka KW-IO; false = nie ma jej, piny zostaja jak w NanoELS
bool kwConeCycle();
long kwLimitStep(Axis* a, long to);                    // stepTo(): granice maszyny dla kazdego ruchu
long kwJogSpeed(Axis* a, int sign, long v);            // taskMoveZ/X: zwalnia przed granica
bool kwMovePast(long xTo, long zTo);                   // G0/G1/G32: cel za granica = blad, zanim cos ruszy
void kwPositionLost();                                 // reset(): kroki maszyny od nowa
bool kwTripLoop();                                     // loop(): TOOL AWAY jedzie; true = cykl w tym obiegu nic nie robi
bool kwTripWaits();                                    // modeTurn: noz wyszedl z rowka, dalej jedzie odjazd
bool kwTripPress(bool on);                             // buttonOnOffPress(): START i STOP po pytaniu o odjazd
long kwFirstOp();                                      // modeTurn / modeCut: po podjezdzie to przejscie (po powrocie nastepne)
long kwRapidLimit(long prev, long start, long end);    // dosuw szybko najwyzej do zmierzonej powierzchni
long kwThreadAt(Axis* a);                              // zwoj liczony od czesci: nowe zero Z po zmianie noza
bool kwGcHeld();                                       // taskGcode(): najpierw przejazd, potem nastepna komenda
void kwGcTick();                                       // taskGcode(): odjazd z pauzy M0 albo powrot
bool kwGcBreak();                                      // G00_01(): przerwij ruch, noz odjezdza
void kwGcTrip();                                       // taskGcode(): po komendzie
void kwGcReset();                                      // resetGcodeState(): slad od nowa
void kwGcCommand();                                    // handleGcodeCommand(): poczatek komendy
void kwGcMove(bool thread);                            // G0 / G1 / G32: przed ruchem
void kwGcEnter();                                      // G00_01(): zaczyna sie odcinek
void kwGcMoved(bool thread);                           // odcinek doszedl do konca
bool kwCutZ(long* steps);                              // CUTOFF: Z ostrza
void kwCutCycle(long startStop, long endStop);         // modeCut(): GROOVE i CUTOFF na ekranie KW
int kwRoughPasses(int passes, long depthDu);           // modeTurn(): TAPER, ile pierwszych przejsc to walce
long kwStopClamp(Axis* a, long pos, long delta);       // taskMoveZ/X: wymiary cyklu nie blokuja joysticka, odjazd nigdy nie zmienia kierunku
bool kwStopJog();                                      // STOP podczas jazdy joystickiem: tylko zatrzymanie (false = klasyczny ekran)
bool kwNumOn();                                        // START albo # przy otwartej liczbie: liczba idzie do pola, nigdy do posuwu
bool kwRunningStart();                                 // START w trakcie pracy: nic nie robi
bool kwThreadLeaving(bool done = false);                // modeTurn: trwa odjazd z rowka po STOP
bool kwStopThread();                                   // STOP w gwincie: najpierw odjazd z rowka
bool kwModeLocked();                                   // praca albo pauza programu: bez zmiany trybu, zer i jednostek
void kwCycleEnd();                                     // cykl albo program doszedl do konca sam
void kwGcodeError(const String& what, const char* why = NULL);   // program przerwany bledem: tekst z numerem linii zostaje na ekranach
void kwOnOff(bool on, bool was);                       // setIsOnFromLoop(): poczatek i koniec pracy
void kwAxisMarked(Axis* a, long pos);                  // markAxisOrigin(): cel prowadzenia liczony w tym samym ukladzie
void kwProgsChanged();                                 // getGcodeProgramCount(): pliki sie zmienily
String kwRunName();                                    // START programu: po nazwie, nie po numerze
bool kwModeKey(int m);                                 // wybor trybu: kazda robota ma swoje wymiary
bool kwNumEmpty();                                     // skasowana ostatnia cyfra zamyka wpisywanie
bool kwThreadStalled();                                // modeTurn: wrzeciono stanelo w srodku zwoju
bool kwPassRedo();                                     // modeTurn: to przejscie od poczatku
bool kwZeroLocked();                                   // praca: zera zablokowane (w pauzie M0 wolno)
long kwRelPos(Axis* a, const String& command);          // G91 po pauzie M0: od miejsca z programu
bool kwSplitMove(const String& command);               // pierwszy szybki ruch po pauzie M0: nigdy po skosie
bool kwInchCode();                                     // G20 / G21 niezaleznie od jednostek ekranu
void kwGcodeUnits(bool inch);
void kwOriginSet(int axis);                            // nowe zero osi (0 X, 1 Z): wpisane wymiary zostaja liczbami
bool kwPitchStep(bool plus);                           // + / -: nastepny posuw z listy, nigdy przez zero
float kwPassLeft(int pass, int passes, long depthDu, float stock);  // ile glebokosci zostaje po tym przejsciu (1..0)
long kwPlungeSpeed(Axis* a);                           // dosuw noza w materiale: posuw roboczy zamiast szybkiego
bool kwStartRefused();                                 // START cyklu przy stojacym wrzecionie: podpowiedz na ekranie zamiast startu
bool kwCycleHold();                                    // modeTurn / modeCut: PAUZA miedzy przejsciami
bool kwIoPresent();
void kwJoyTry(bool deflected);                         // taskJoystick: the stick leaves the middle: where the matrix says no, it says why
bool kwEstopStart();                                   // buttonOnOffPress: START with E-STOP on says why (the red band)
bool kwIoBlocked();                                    // E-STOP albo alarm serwa: zadnych ruchow
int kwIoJoy(int axis);                                 // joystick z ADC plytki: 0 X, 1 Z, 2 Y
bool kwIoJoyButton();
bool kwSkipSetup();                                    // buttonOnOffPress: START od razu do ostatniego kroku
// Liczby na ekranie KW wpisuje sie po ludzku: 48 = 48 mm, kropka klawiszem D (units) podczas wpisywania.
bool kwNumDecimal();                                   // czy obowiazuje zapis dziesietny (ekran KW)
bool kwNumDigit();                                     // numpadPress: false = za duzo miejsc po kropce
bool kwNumBackspace();                                 // numpadBackspace: true = skasowana kropka
void kwNumReset();
int kwNumFracDigits();                                 // -1 = bez kropki
float kwNumValue();
long kwNumDu();
long kwGuideClamp(Axis* a, long posCopy, long delta);  // taskMoveZ/X: zatrzymanie na celu prowadzenia
void kwGuideIdle(Axis* a);                             // taskMoveZ/X: przyciski puszczone
bool kwHandleWsText(uint8_t num, uint8_t* payload, size_t length);  // WebSocket: protokol v2 (JSON)
void kwWsConnected(uint8_t num, bool connected);
void kwWifiLoop();                                     // taskWiFi: wysylka statusu do klientow v2
void kwRegisterRoutes();                               // registerWebRoutes(): /kw
size_t kwProgLoad(const String& name);                 // START w trybie programu: zwraca dlugosc (0 = blad)
size_t kwProgLength();
char kwProgCharAt(size_t i);
void kwCommentChar(char c);                            // taskGcode: znaki komentarza (0 = poczatek)
void kwGcodePause();                                   // M0/M1
bool kwGcodeOnOff(bool on);                            // buttonOnOffPress: obsluga pauzy
void kwProgBegin();                                    // buttonOnOffPress: program rusza (pierwsza pauza moze byc miniona)
void kwToolInDrop();                                   // reset(): aplikacja musi powiedziec o narzedziu jeszcze raz
bool kwFlashWriteAllowed();                            // saveGcode(): zapis programow tylko gdy maszyna stoi
bool kwFeedPerRevSet(float feed);                      // setFeedRate(): w G95 zapamietuje F jako mm/obr
void kwSetFeedMode(bool perRev);                       // G94/G95
void kwBeforeMove(const String& command, int op);      // G0/G1: predkosc z obrotow w G95
bool kwG29(const String& command);                     // G29.1 P Q: odsun noz od materialu, od miejsca, w ktorym stoi
bool kwG84(const String& command);                     // G84.1 P Q R S: gwintownik albo narzynka z konika
void kwG32Mark();                                      // G32: znacznik gwintowania
void kwSpindleM(int op);                               // M3/M4/M5
void kwGcodeWords(const String& command);              // S, G96/G97/G50
bool kwMotionHold();                                   // gcodeWaitEpsilon(): czekaj na wrzeciono, gdy program go potrzebuje
bool kwFeedRefresh();                                  // G00_01(): posuw zmieniony pokretlem albo obrotami w trakcie ruchu
bool kwScaleStart(Axis* a);                            // taskAttachInterrupts(): linial osi; true = zajal licznik jej pokretla
void kwScaleTick();                                    // loop(): odczyt linialow, pozycja puszczonej osi, roznica w ruchu
bool kwAxisTake(Axis* a, const bool* held = NULL);     // taskMoveZ/X: serwo osi z linialem trzyma; false = nie ruszac
bool kwAxesOn();                                       // plytka: AX_EN
