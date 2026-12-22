# Interfejs operatora KW ELS: H5 + Nextion + Raspberry Pi

Fork `kazdy/nanoels`, gałąź `kaz-els`. Tokarka HBM 250×550 z serwami A6 na osiach X, Z i wrzecionie,
płytka rozszerzeń KW-IO (MCP23S17, W5500), panel operatora z fizycznymi przyciskami.
Opis sprzętu: repo `kaz_works_`, pliki `els/sterowanie-panel.md` i `els/nanoels-h5.md`.

## 1. Podział obowiązków

| Część | Odpowiada za | Nie robi |
|---|---|---|
| **H5 (ESP32-S3)** | jedyne źródło prawdy: stan maszyny, tryby, ruch (kroki), ograniczniki, bezpieczeństwo, ustawienia, przechowywanie i wykonanie G-code, cel prowadzenia (zatrzymanie osi na pozycji) | nie rysuje grafiki, nie liczy ścieżek z kreatora |
| **Nextion 5" (800×480)** na panelu | codzienna praca ręczna i tryby ELS: DRO, tryb, skok, obroty, ograniczniki, krok, kreator trybu (przejścia, kierunek), komunikaty i alarmy. **Działa bez Pi.** | nie przechowuje stanu (wszystko rysuje H5) |
| **Raspberry Pi 5 + 7" (1280×720)** na ramieniu | grafika na żywo, kreator operacji (*conversational*), biblioteka szablonów i programów, prowadzenie przez DRO, podgląd ścieżki przed startem | **nigdy nie rusza osią sam**: wysyła programy, cele i akcje, a H5 sprawdza, czy są dozwolone |
| **Fizyczne przyciski** (przez MCP23S17) | START, PAUZA, STOP, MODE M/A, joystick, klawiatura 4×4, JOG, F/0/R, Spindle Lock | — |

Zasady:

1. **Ruch zaczyna się tylko na maszynie.** Start trybu i programu wymaga START na panelu albo ▶ na Nextionie. Pi może tylko przygotować: wgrać program, wybrać go, ustawić cel prowadzenia.
2. **STOP działa zawsze i z każdego źródła** (panel, Nextion, Pi). Zatrzymanie z Pi jest dodatkiem, nie zastępuje E-Stopu.
3. **Wszystkie wejścia to te same kody akcji `B_*`.** Fizyczny przycisk, dotyk na Nextionie, klawiatura PS/2 i Pi wołają tę samą funkcję `processKeypadEvent()`. Nowe funkcje dodaje się raz.
4. **Pi jest opcjonalne.** Po wyłączeniu Pi albo zerwaniu sieci tokarka pracuje dalej z Nextionem. Utrata połączenia z Pi w czasie ruchu z akcji Pi (przytrzymany przycisk) zatrzymuje ten ruch, jak w obecnym Web UI.
5. **Klawiatura 4×4 należy do H5.** Gdy na Pi jest aktywne pole liczbowe, Pi prosi o przechwycenie klawiatury, a H5 przekazuje cyfry do Pi (tylko gdy tryb jest wyłączony). Nextion pokazuje wtedy „Klawiatura → ekran Pi”.

## 2. Protokół v2 (H5 ↔ Pi)

WebSocket na porcie 81 (ten sam co Web UI), po Ethernecie (W5500) albo Wi-Fi. Wiadomości JSON w jednej linii.
Stary protokół tekstowy (`UI.status=...`, `@kod:press`) zostaje dla istniejącego Web UI.

Klient przełącza się na v2 wiadomością `{"t":"hello","v":2,"client":"kw-pi"}`. Od tej chwili dostaje statusy JSON zamiast tekstowych.

### H5 → Pi

**Status** (`"t":"st"`), do 25 razy na sekundę, tylko gdy coś się zmieniło (najwyżej co 1 s, gdy nic):

```json
{"t":"st","on":false,"sync":0,"mode":4,"modeName":"TURN","measure":0,
 "pitch":0.1,"starts":1,"step":0.1,"rpm":820,"angle":123.45,"turns":12.3,
 "x":{"pos":-12.3456,"act":true,"ena":true,"stopA":-5.0,"stopB":-15.0,"scale":null},
 "z":{"pos":-30.125,"act":true,"ena":true,"stopA":0.0,"stopB":-45.0,"scale":null},
 "y":null,
 "setup":1,"lastSetup":3,"passes":3,"op":0,"aux":true,"cone":0.0,"ctx":1,
 "num":{"active":true,"value":1.234,"raw":1234},
 "prompt":"3 passes?","promptKind":1,
 "gc":{"prog":"tuleja","cmd":"G1 X10 F0.1","count":4,"index":1,"progress":0.42},
 "guide":{"axis":"x","target":-12.0,"dist":-0.3456},
 "c":123.4,"paused":false,"idle":true,
 "sp":{"cmd":600,"ov":100,"prog":true,"frozen":false,"rel":false,"ctl":false,"css":0,"cap":0,"max":2000},
 "kbd":"els","estop":0,"ui":"kw","ip":"192.168.1.50","fw":"kw-20261222","seq":1234}
```

- Pozycje w **mm** (liczby zmiennoprzecinkowe), w układzie wyświetlanym (z zerami operatora). `x.pos` to **promień** ze znakiem, jak w NanoELS (średnica = 2·|x.pos|).
- `stopA` / `stopB`: ograniczniki (`leftStop` / `rightStop` w firmware: Z lewy / prawy, X górny / dolny), `null` gdy nie ustawione.
- `scale`: pozycja z liniału, `null` dopóki firmware nie czyta liniałów.
- `promptKind`: 0 informacja, 1 pytanie (czeka na START), 2 ostrzeżenie, 3 alarm, 4 wpisywanie na Pi. `ctx`: przyciski kontekstowe (0 skok, 1 przejścia, 2 wejścia gwintu, 3 kierunek, 4 wybór programu, 5 brak).
- `kbd`: `els` albo `pi` (komu idą cyfry z klawiatury 4×4).
- `c`: kąt wrzeciona / osi C w stopniach od zera operatora (`czero`). `paused`: program stoi na `M0`/`M1`. `idle`: wolno wgrywać programy (nic nie jedzie, brak pauzy).
- `sp`: wrzeciono, opis pól w [wrzeciono.md](wrzeciono.md).
- Teksty `prompt` i błędy są po angielsku (cały interfejs po angielsku).

**Klawisz przekazany do Pi**: `{"t":"key","k":"7"}` (`0`–`9`, `.`, `-`, `bksp`, `enter`, `esc`).

**Odpowiedź**: `{"t":"ok","id":17}` albo `{"t":"err","id":17,"msg":"..."}`, `id` z komendy.

### Pi → H5

| Komenda | Znaczenie | Kiedy dozwolona |
|---|---|---|
| `{"t":"hello","v":2,"client":"kw-pi"}` | przełączenie na v2 | zawsze |
| `{"t":"act","code":90,"press":true}` | akcja `B_*` (jak przycisk) | jak przycisk na maszynie, ale **bez `B_ON`** (start tylko na maszynie; H5 odpowiada błędem) |
| `{"t":"stop"}` | STOP (`B_OFF`) | zawsze |
| `{"t":"num","value":1.234}` / `{"t":"num","raw":3}` | wpisanie liczby do numpada H5 (jak cyfry z klawiatury): `value` jako długość w bieżących jednostkach, `raw` jako same cyfry (np. liczba przejść) | gdy tryb wyłączony |
| `{"t":"ui","screen":"kw"}` / `"classic"` | wygląd ekranu Nextion (też `GET /kw?ui=kw`) | zawsze |
| `{"t":"prog","id":3,"name":"tuleja","gcode":"..."}` | zapis małego programu w H5 (LittleFS) jedną wiadomością | tylko gdy `idle` |
| `{"t":"prog","part":"begin","name":"tuleja","size":12345}` → `{"part":"data","gcode":"..."}` ×N → `{"part":"end"}` | duży program w częściach (Pi wysyła po 1024 znaki, `size` w bajtach UTF-8), zapis do pliku tymczasowego i zamiana na końcu; przerwane, gdy maszyna ruszy | tylko gdy `idle` |
| `{"t":"progs","id":7}` → `{"t":"progs","id":7,"free":123456,"list":[{"name":"tuleja","size":2345}]}` | lista programów w H5 i wolne miejsce | zawsze |
| `{"t":"progdel","id":8,"name":"tuleja"}` | usunięcie programu z H5 | tylko gdy `idle` |
| `{"t":"select","id":4,"name":"tuleja"}` | tryb GCODE i wybór programu; start dopiero START na maszynie | gdy tryb wyłączony |
| `{"t":"guide","id":5,"axis":"x","dia":24.0}` / `{"axis":"z","pos":-35.0}` | cel prowadzenia: ruch ręczny osi (joystick, przyciski) zatrzymuje się dokładnie na celu | gdy tryb wyłączony |
| `{"t":"guide","id":6,"axis":null}` | usunięcie celu | zawsze |
| `{"t":"stopset","id":9,"axis":"x","side":"a","pos":-12.0}` | ogranicznik osi na pozycji `pos` (mm, w układzie wyświetlanym; X jako promień). Bez `pos` = usuń. `a` = Z lewy / X+, `b` = Z prawy / X− | gdy tryb wyłączony |
| `{"t":"czero","id":10}` | zero kąta C w bieżącej pozycji wrzeciona | gdy tryb wyłączony |
| `{"t":"kbd","capture":true}` | klawiatura 4×4 do Pi (auto-zwolnienie po 30 s bez naciśnięcia) | gdy tryb wyłączony |
| `{"t":"ping"}` | utrzymanie połączenia (co 1 s); po 3 s ciszy H5 zwalnia przytrzymane akcje Pi i przechwyt klawiatury | zawsze |

Cel prowadzenia dla X podaje się jako **średnicę** (`dia`). H5 zamienia ją na promień ze znakiem aktualnej pozycji X (przy zerze: ujemny, jak po zerowaniu z średnicy w NanoELS).

## 3. Nextion: nowy interfejs

Interfejs rysuje firmware (`kw_ui.cpp`) prostymi komendami Nextion (`fill`, `xstr`, `cirs`, `line`). Projekt HMI ma tylko pustą stronę i czcionki.
Dotyk przychodzi jako współrzędne (`sendxy=1`), a firmware sam sprawdza, który przycisk naciśnięto.
Dzięki temu cały wygląd jest w kodzie, w gicie, testowany w symulatorze (`kw/sim`), bez Nextion Editora przy każdej zmianie.
Stary interfejs (`h5.tft`) zostaje jako opcja w Web UI (`Machine config` → `Screen: classic / KW`) i w aplikacji Pi (*Machine → Nextion look*).

Zasady wyglądu:

- ciemne tło (mniej odblasków nad tokarką), jeden kolor na znaczenie: zielony = pracuje, bursztynowy = czeka na decyzję, czerwony = alarm, niebieski = wybór;
- DRO cyframi 96 px (czytelne z ok. 1,5 m), X jako **średnica Ø**;
- pola dotykowe min. 80 px (ok. 11 mm), odstęp 8 px;
- cyfr i strzałek nie ma na stałe: są na klawiaturze 4×4 i joysticku. Na ekranie pojawia się numpad tylko po dotknięciu pola liczby (zapas, gdy klawiatura nie działa);
- napisy po angielsku (krótkie, bez polskich znaków: czcionki Nextion mają ASCII + `Ø°×·−`).

Ekrany:

1. **Główny**: pasek trybu (tryb, stan ON/OFF/SYNC, skok, jednostki, połączenie z Pi), dwa wiersze DRO (X Ø, Z) z ogranicznikami po prawej, pasek obrotów (obr/min, kąt, obroty, krok), pasek kreatora trybu (pytanie + ◀ − + ▶).
2. **Tryby**: kafelki 4×3 z nazwą i krótkim opisem.
3. **Liczba**: wpisana wartość dużymi cyframi i przyciski „użyj jako”: skok, Ø X, zero Z, zero X, krok, ogranicznik, przejazd o wartość. To zastępuje ukryte „Use 1.234?” z oryginału.
4. **Oś** (dotknięcie litery X albo Z): zero, włącz / wyłącz oś, ograniczniki, Ø z pomiaru.
5. **Ustawienia**: jednostki, krok, pokaz kąta / obrotów, IP, wersja, przełącznik interfejsu.

## 4. Raspberry Pi: aplikacja `kw/pi`

Instalacja, sieć, asystent i lokalne AI: [kw/pi/README.md](../pi/README.md).
Strona w Chromium (kiosk) i mały serwer Python (`kw/pi/server.py`, sama biblioteka standardowa). Biblioteka programów jest w `~/kw-programs`.
Łączy się z H5 przez WebSocket (protokół v2). Bez tokarki działa symulator H5 w przeglądarce (`?demo=1`)
albo udawany H5 po prawdziwym WebSocket (`node kw/pi/test/ws_h5.mjs`).

Pasek po lewej (pola dotykowe ≥ 64 px) prowadzi do zakładek:

1. **Run**:
   - DRO (X jako Ø) z ogranicznikami i drogą do celu;
   - szybkie akcje: ZERO X / MEASURED Ø / ZERO Z / Z = value / TARGET Ø / TARGET Z / CLEAR / STEP;
   - wskaźnik wrzeciona (pasmo override 50–150 %, obroty z programu) i tarcza C (dotknięcie = zero C);
   - prowadzenie krok po kroku z planu operacji. Każdy krok ustawia cel `guide`, więc joystick zatrzyma oś dokładnie na wymiarze. Przy pracy korbami prowadzenie tylko pokazuje drogę;
   - przekrój z narzędziem na żywo.
2. **Create**: kreator części (conversational):
   - operacje: planowanie, kontur (punkty Ø/Z z fazką i promieniem, przeciągane na rysunku), rowek, przecinanie, gwint, wiercenie na osi; live tool: otwory na czole po okręgu, otwory poprzeczne, płaszczyzny / sześciokąt, rowek na czole, rowek wpustowy;
   - parametry „auto” liczone z materiału, narzędzia i mocy wrzeciona (pasek mocy);
   - przekrój, 3D i symulacja z suwakiem (materiał znika jak w programie);
   - Save / Guide (praca ręczna po krokach) / Send to ELS.
3. **Programs**:
   - moje programy;
   - gotowe programy pod materiał. Materiał wybiera się przy otwarciu, a obroty i posuwy przeliczają się same;
   - lista programów w H5 z wolnym miejscem (wybór, usuwanie).
4. **Import**:
   - G-code z CAM z pendrive'a albo wgrany z przeglądarki;
   - konwersja do podzbioru H5 z raportem: przeliczone / usunięte / blokujące / do sprawdzenia;
   - przekrój ścieżki; zapis albo wysłanie, tylko gdy nic nie blokuje.
5. **Tools**: magazyn narzędzi (rodzaj, płytka, oprawka, promień naroża, szerokość, Ø freza, korekcje). Kreator i asystent proponują tylko to, co jest w magazynie.
6. **Machine**:
   - parametry tokarki (obroty, moc, uchwyt, posuwy, oś C serwo/ręcznie, live tool);
   - połączenie z H5 i wygląd Nextiona;
   - asystent Claude, lokalne AI (pobierz / włącz);
   - **lista ograniczeń**.
7. **Assistant** (szuflada z prawej):
   - Claude albo model lokalny; klawiatura ekranowa, mowa (przytrzymaj mikrofon), czytanie odpowiedzi;
   - widzi stan maszyny i ekran, liczy dane skrawania, buduje programy w kreatorze;
   - wysyła do ELS dopiero po potwierdzeniu na ekranie i nie rusza maszyną.

Wysłanie do ELS: tylko gdy `idle`, z potwierdzeniem i paskiem postępu. Potem `select`, a START naciska się na maszynie.

## 4a. Ograniczenia (świadome)

To jest elektroniczna śruba pociągowa z pomocnikami CNC, a nie pełne CNC. Ta sama lista jest w aplikacji (*Machine → Known limits*).

- Dwie osie liniowe X i Z oraz C, gdy serwo wrzeciona pracuje w trybie pozycji. **Nie ma osi Y**: płaszczyzny i rowki robi czoło freza, więc frez musi być szerszy niż płaszczyzna (ER11: do 7 mm).
- H5 nie ma cykli (G71, G76…). Kreator rozpisuje je sam, a w CAM trzeba je wyłączyć w postprocesorze.
- Brak kompensacji promienia naroża: CAM musi dać ścieżkę już skompensowaną.
- Tylko gwinty proste (`G32` wzdłuż Z, dosuw promieniowy). Stożkowy gwint w programie nie, ale tryb TAPER na panelu tak.
- W jednym konturze nie ma podcięć (średnica nie może maleć w stronę uchwytu): podcięcie to osobna operacja rowka.
- Brak zmieniacza narzędzi: każda zmiana to pauza z komunikatem. Bez korekcji w magazynie trzeba dotknąć i wyzerować.
- Kreator nie ma jeszcze toczenia wewnętrznego. Wiercenie z konika i wytaczanie robi się ręcznie z prowadzeniem DRO albo z CAM.
- Obroty: pokrętło działa zawsze, a `S` z programu to override (50–150 %). Bez DAC na KW-IO obroty z programu są tylko zaleceniem.
- Obroty live toola ustawia się ręcznie na jego wrzecionie; program robi pauzę i podaje wartość.
- Programy wgrywa się tylko na stojącej maszynie, a H5 wykonuje je z własnej pamięci (zerwanie sieci nie przerywa programu).
- Lekka tokarka 1 kW: kreator ogranicza głębokość skrawania mocą wrzeciona.

## 4b. Dry run: sprawdzenie programu przed wysłaniem

Ekran *Dry run* odtwarza **ten sam G-code, który dostaje ELS**, na modelu tokarki i pokazuje, co w co uderzy. Nic się przy tym nie rusza na maszynie. Wejście: menu, *Create*, *Import* i lista programów.

- **Ustawienie podaje operator:** uchwyt 3-szczękowy, 4-szczękowy, tarcza tokarska albo kły; średnica i długość pręta, wysięg ze szczęk, naddatek na czole, kieł konika i wysunięcie tulei. Pierwsza propozycja jest zgadywana z programu, potem ustawienie jest pamiętane dla programu.
- **Kolizje:** ostrze, trzonek, oprawka, głowica Multifix, baza, suport i sanie kontra szczęki, korpus uchwytu, tarcza z dociskami, zabierak, kieł, tuleja, konik i sam detal; ruch G0 w materiał; program głębszy niż wysięg.
- **Ostrzeżenia:** za głębokie przejście, obroty ponad limit mocowania, za duży wysięg, krótki chwyt, skrawanie przed M3, ruch przecinaka w bok, nóż za osią.
- **Geometria:** łoże, sanie i konik z modelu Fusion „Tokarka HBM 250x550”; suport, baza z mimośrodem i Multifix z projektu Foremki „Toolpost baza mimośród” (Multifix uproszczony do walca, oprawki i dźwigni). Uchwyt K11-125 z katalogu.
- **Do zmierzenia** (`workholding` i `tailstock` w `machine.json`): uchwyt 4-szczękowy, tarcza, zabierak i kieł obrotowy mają wymiary założone.
- **Czego nie widzi:** prawdziwego kształtu szczęk (są liczone jako walec), geometrii płytki, ugięć i miejsca, z którego nóż rusza (zakłada start przed czołem). Brak kolizji to nie gwarancja: pierwszą sztukę puszcza się powoli.

## 5. Klawiatura 4×4 (KW-IO, MCP23S17)

| Klawisz | Akcja |
|---|---|
| `0`–`9` | cyfry (`B_0`–`B_9`) |
| `*` | kasowanie (`B_BACKSPACE`) |
| `#` | ▶ / potwierdź (`B_ON`) |
| `A` | krok (`B_STEP`) |
| `B` | odwrócenie skoku (`B_REVERSE`) |
| `C` | Ø z pomiaru (`B_DIAMETER`) |
| `D` | jednostki (`B_MEASURE`) |

Gdy Pi przechwyci klawiaturę: cyfry, `*` (kasowanie) i `#` (enter) idą do Pi.
