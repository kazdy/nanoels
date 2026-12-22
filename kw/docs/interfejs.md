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
 "prompt":"3 przejścia?","promptKind":1,
 "gc":{"prog":"tuleja","cmd":"G1 X10 F0.1","count":4,"index":1,"progress":0.42},
 "guide":{"axis":"x","target":-12.0,"dist":-0.3456},
 "kbd":"els","estop":0,"ui":"kw","ip":"192.168.1.50","fw":"kw-20261222","seq":1234}
```

- Pozycje w **mm** (liczby zmiennoprzecinkowe), w układzie wyświetlanym (z zerami operatora). `x.pos` to **promień** ze znakiem, jak w NanoELS (średnica = 2·|x.pos|).
- `stopA` / `stopB`: ograniczniki (`leftStop` / `rightStop` w firmware: Z lewy / prawy, X górny / dolny), `null` gdy nie ustawione.
- `scale`: pozycja z liniału, `null` dopóki firmware nie czyta liniałów.
- `promptKind`: 0 informacja, 1 pytanie (czeka na START), 2 ostrzeżenie, 3 alarm, 4 wpisywanie na Pi. `ctx`: przyciski kontekstowe (0 skok, 1 przejścia, 2 wejścia gwintu, 3 kierunek, 4 wybór programu, 5 brak).
- `kbd`: `els` albo `pi` (komu idą cyfry z klawiatury 4×4).

**Klawisz przekazany do Pi**: `{"t":"key","k":"7"}` (`0`–`9`, `.`, `-`, `bksp`, `enter`, `esc`).

**Odpowiedź**: `{"t":"ok","id":17}` albo `{"t":"err","id":17,"msg":"..."}`, `id` z komendy.

### Pi → H5

| Komenda | Znaczenie | Kiedy dozwolona |
|---|---|---|
| `{"t":"hello","v":2,"client":"kw-pi"}` | przełączenie na v2 | zawsze |
| `{"t":"act","code":90,"press":true}` | akcja `B_*` (jak przycisk) | jak przycisk na maszynie, ale **bez `B_ON`** (start tylko na maszynie) |
| `{"t":"stop"}` | STOP (`B_OFF`) | zawsze |
| `{"t":"num","value":1.234}` / `{"t":"num","raw":3}` | wpisanie liczby do numpada H5 (jak cyfry z klawiatury): `value` jako długość w bieżących jednostkach, `raw` jako same cyfry (np. liczba przejść) | gdy tryb wyłączony |
| `{"t":"ui","screen":"kw"}` / `"classic"` | wygląd ekranu Nextion (też `GET /kw?ui=kw`) | zawsze |
| `{"t":"prog","id":3,"name":"tuleja","gcode":"..."}` | zapis programu w H5 (LittleFS) | gdy G-code nie jest wykonywany |
| `{"t":"select","id":4,"name":"tuleja"}` | tryb GCODE i wybór programu; start dopiero START na maszynie | gdy tryb wyłączony |
| `{"t":"guide","id":5,"axis":"x","dia":24.0}` / `{"axis":"z","pos":-35.0}` | cel prowadzenia: ruch ręczny osi (joystick, przyciski) zatrzymuje się dokładnie na celu | gdy tryb wyłączony |
| `{"t":"guide","id":6,"axis":null}` | usunięcie celu | zawsze |
| `{"t":"kbd","capture":true}` | klawiatura 4×4 do Pi (auto-zwolnienie po 30 s bez naciśnięcia) | gdy tryb wyłączony |
| `{"t":"ping"}` | utrzymanie połączenia (co 1 s); po 3 s ciszy H5 zwalnia przytrzymane akcje Pi i przechwyt klawiatury | zawsze |

Cel prowadzenia dla X podaje się jako **średnicę** (`dia`). H5 zamienia ją na promień ze znakiem aktualnej pozycji X (przy zerze: ujemny, jak po zerowaniu z średnicy w NanoELS).

## 3. Nextion: nowy interfejs

Interfejs rysuje firmware (`kw_ui.cpp`) prostymi komendami Nextion (`fill`, `xstr`, `cirs`, `line`). Projekt HMI ma tylko pustą stronę i czcionki.
Dotyk przychodzi jako współrzędne (`sendxy=1`), a firmware sam sprawdza, który przycisk naciśnięto.
Dzięki temu cały wygląd jest w kodzie, w gicie, testowany w symulatorze (`kw/sim`), bez Nextion Editora przy każdej zmianie.
Stary interfejs (`h5.tft`) zostaje jako opcja w Web UI (`Machine config` → `Screen: classic / KW`).

Zasady wyglądu:

- ciemne tło (mniej odblasków nad tokarką), jeden kolor na znaczenie: zielony = pracuje, bursztynowy = czeka na decyzję, czerwony = alarm, niebieski = wybór;
- DRO cyframi 96 px (czytelne z ok. 1,5 m), X jako **średnica Ø**;
- pola dotykowe min. 80 px (ok. 11 mm), odstęp 8 px;
- cyfr i strzałek nie ma na stałe: są na klawiaturze 4×4 i joysticku. Na ekranie pojawia się numpad tylko po dotknięciu pola liczby (zapas, gdy klawiatura nie działa);
- polskie napisy.

Ekrany:

1. **Główny**: pasek trybu (tryb, stan ON/OFF/SYNC, skok, jednostki, połączenie z Pi), dwa wiersze DRO (X Ø, Z) z ogranicznikami po prawej, pasek obrotów (obr/min, kąt, obroty, krok), pasek kreatora trybu (pytanie + ◀ − + ▶).
2. **Tryby**: kafelki 4×3 z nazwą i krótkim opisem.
3. **Liczba**: wpisana wartość dużymi cyframi i przyciski „użyj jako”: skok, Ø X, zero Z, zero X, krok, ogranicznik, przejazd o wartość. To zastępuje ukryte „Use 1.234?” z oryginału.
4. **Oś** (dotknięcie litery X albo Z): zero, włącz / wyłącz oś, ograniczniki, Ø z pomiaru.
5. **Ustawienia**: jednostki, krok, pokaz kąta / obrotów, IP, wersja, przełącznik interfejsu.

## 4. Raspberry Pi: aplikacja `kw/pi`

Strona w Chromium (kiosk) + mały serwer Python (`kw/pi/server.py`) z biblioteką programów w `~/kw-programs`.
Łączy się z H5 przez WebSocket (protokół v2). Działa też na laptopie z symulatorem H5 (`kw/pi/mock_h5.py`).

Zakładki (pasek po lewej, ikony 64 px):

1. **Podgląd**: zarys uchwytu, materiał, nóż w pozycji, ścieżka programu i wykonana część, aktualna linia; obok mały DRO i stan.
2. **Kreator**: operacje (planowanie, toczenie, stożek, fazka i promień, rowek / przecinanie, gwint, wiercenie, kontur) → formularz z rysunkiem → podgląd przejść → lista operacji (zadanie) → zapis i wysłanie do H5.
3. **Programy**: szablony (tuleja, sworzeń, …) i zapisane programy; wartości w formularzu, podgląd od razu, wysłanie do H5.
4. **Prowadzenie**: te same operacje jako lista kroków dla pracy ręcznej; duża droga do celu, pasek zbliżania; „Ustaw cel” wysyła `guide`, więc joystickiem oś zatrzyma się dokładnie na pozycji; korbami (serwa wyłączone) tylko pokazuje.
5. **Ustawienia**: materiał (Ø, długość, wysięg), nóż (promień naroża, kąt), połączenie z H5.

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
