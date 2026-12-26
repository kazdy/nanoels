# Interfejs operatora KW ELS: H5 + Nextion + Raspberry Pi

Fork `kazdy/nanoels`, gałąź `kaz-els`. Tokarka HBM 250×550 z serwami A6 na osiach X, Z i wrzecionie,
płytka rozszerzeń KW-IO (MCP23S17, W5500), panel operatora z fizycznymi przyciskami.
Opis sprzętu: repo `kaz_works_`, pliki `els/sterowanie-panel.md` i `els/nanoels-h5.md`.

## 1. Podział obowiązków

| Część | Odpowiada za | Nie robi |
|---|---|---|
| **H5 (ESP32-S3)** | jedyne źródło prawdy: stan maszyny, tryby, ruch (kroki), ograniczniki, bezpieczeństwo, ustawienia, przechowywanie i wykonanie G-code, cel prowadzenia (zatrzymanie osi na pozycji) | nie rysuje grafiki, nie liczy ścieżek z kreatora |
| **Nextion 5" (800×480)** na panelu | codzienna praca ręczna i tryby ELS: wymiary, tryb, skok, obroty, ograniczniki, krok, kreator trybu (przejścia, kierunek), komunikaty i alarmy. **Działa bez Pi.** | nie przechowuje stanu (wszystko rysuje H5) |
| **Raspberry Pi 5 + 7" (1280×720)** na ramieniu | grafika na żywo, kreator operacji (*conversational*), biblioteka szablonów i programów, prowadzenie przez DRO, podgląd ścieżki przed startem | **nigdy nie rusza osią sam**: wysyła programy, cele i akcje, a H5 sprawdza, czy są dozwolone |
| **Fizyczne przyciski** (przez MCP23S17) | RESET / STOP (tor sprzętowy), Cycle START / PAUZA / STOP, SPINDLE ELS / BYPASS, SPEED, F/0/R, JOG, joystick, klawiatura 4×4, Spindle Lock | — |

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
- `scale`: miejsce suportu z liniału, w tym samym układzie co `pos`; `null` gdy ta oś nie ma liniału. Oś z liniałem ma też `free`: `true` = silnik puszczony (albo serwo jeszcze się załącza), `pos` idzie za liniałem, H5 nie wysyła impulsów.
- `sc`: ustawienia liniałów, tylko gdy jest choć jeden: `{"x":200,"z":200,"xrev":false,"zrev":false,"sep":false,"limit":0.5,"wait":200}` (zliczenia na mm, odwrócony kierunek, X i Z puszczane osobno, dopuszczalna różnica liniał/silnik w mm ruchu osi, czekanie po załączeniu serwa w ms). Czy oś ma liniał, mówi jej `scale`.
- `promptKind`: 0 informacja, 1 pytanie (czeka na START), 2 ostrzeżenie, 3 alarm, 4 wpisywanie na Pi. `ctx`: przyciski kontekstowe (0 skok, 1 przejścia, 2 wejścia gwintu, 3 kierunek, 4 wybór programu, 5 brak).
- `num.text`: wpisana liczba tak, jak ją widać (`0.15`). `pick`: ostatnio wybrany gwint albo −1. `op`: numer przejścia.
- `kbd`: `els` albo `pi` (komu idą cyfry z klawiatury 4×4).
- `thick`: TAPER, podana Ø drugiego końca stożka (mm), tylko gdy `end Z` z niej wynika. `cone`: zmiana średnicy na mm długości.
- `hold`: 0 nic, 1 czeka na koniec przejścia (gwint), 2 pauza, START wznawia.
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
| `{"t":"scales","x":200,"z":200,"xrev":false,"zrev":false,"sep":false,"limit":0.5,"wait":200}` | liniały: zliczenia na mm (10 do 5000, `0` = brak liniału), reszta jak w `sc`; pola pominięte zostają bez zmian | gdy tryb wyłączony |
| `{"t":"ui","screen":"kw"}` / `"classic"` | wygląd ekranu Nextion (też `GET /kw?ui=kw`) | zawsze |
| `{"t":"prog","id":3,"name":"tuleja","gcode":"..."}` | zapis małego programu w H5 (LittleFS) jedną wiadomością | tylko gdy `idle` |
| `{"t":"prog","part":"begin","name":"tuleja","size":12345}` → `{"part":"data","gcode":"..."}` ×N → `{"part":"end"}` | duży program w częściach (Pi wysyła po 1024 znaki, `size` w bajtach UTF-8), zapis do pliku tymczasowego i zamiana na końcu; przerwane, gdy maszyna ruszy | tylko gdy `idle` |
| `{"t":"progs","id":7}` → `{"t":"progs","id":7,"free":123456,"list":[{"name":"tuleja","size":2345}]}` | lista programów w H5 i wolne miejsce | zawsze |
| `{"t":"progdel","id":8,"name":"tuleja"}` | usunięcie programu z H5 | tylko gdy `idle` |
| `{"t":"select","id":4,"name":"tuleja"}` | tryb GCODE i wybór programu; start dopiero START na maszynie | gdy tryb wyłączony |
| `{"t":"toolin","id":4,"name":"tuleja","tool":"T1"}` | narzędzie pierwszej pauzy `(@pause tool id=T1)` programu jest założone i dotknięte: START tnie od razu, bez tej pauzy (`prg.toolIn`). ELS sprawdza, że to wybrany program i że jego pierwsza pauza (program zaczyna się od M0, bez ruchu, M3/M4, live, C i G84.1) jest dla tego id; inaczej błąd. Gaśnie samo: start, inny wybór, wgranie albo skasowanie programu, nowe zero X lub Z, reset, E-STOP, alarm, zmiana trybu, utrata Pi. `"name":""` = zdejmij. Nigdy nie rusza osi | gdy tryb wyłączony |
| `{"t":"guide","id":5,"axis":"x","dia":24.0}` / `{"axis":"z","pos":-35.0}` | cel prowadzenia: ruch ręczny osi (joystick, przyciski) zatrzymuje się dokładnie na celu | gdy tryb wyłączony |
| `{"t":"guide","id":6,"axis":null}` | usunięcie celu | zawsze |
| `{"t":"stopset","id":9,"axis":"x","side":"a","pos":-12.0}` | ogranicznik osi na pozycji `pos` (mm, w układzie wyświetlanym; X jako promień). Bez `pos` = usuń. `a` = Z lewy / X+, `b` = Z prawy / X− | gdy tryb wyłączony |
| `{"t":"setup","mode":7,"pitch":1.5,"starts":1,"passes":12,"aux":true,"pick":17,"zr":-3,"zl":19,"xo":-5,"xi":-4.08}` | cały cykl jedną komendą; każde pole opcjonalne. `pitch` w mm (ujemny = lewy), `zr`/`zl` ogranicznik Z prawy / lewy, `xo`/`xi` X na zewnątrz / do osi (promień ze znakiem), `pick` indeks z tabeli gwintów. TAPER: `cone` = zmiana średnicy na mm, `thick` = Ø drugiego końca (H5 sam liczy `end Z` i poprawia go po zmianie kąta). START i tak tylko na maszynie | gdy tryb wyłączony |
| `{"t":"pos","axis":"z","pos":-12.5}` | to miejsce ma taką pozycję (X jako promień ze znakiem) | gdy tryb wyłączony |
| `{"t":"czero","id":10}` | zero kąta C w bieżącej pozycji wrzeciona | gdy tryb wyłączony |
| `{"t":"kbd","capture":true}` | klawiatura 4×4 do Pi (auto-zwolnienie po 30 s bez naciśnięcia) | gdy tryb wyłączony |
| `{"t":"ping"}` | utrzymanie połączenia (co 1 s); po 3 s ciszy H5 zwalnia przytrzymane akcje Pi i przechwyt klawiatury | zawsze |

Cel prowadzenia dla X podaje się jako **średnicę** (`dia`). H5 zamienia ją na promień ze znakiem aktualnej pozycji X (przy zerze: ujemny, jak po zerowaniu z średnicy w NanoELS).

## 3. Nextion: nowy interfejs

Interfejs rysuje firmware (`kw_ui.cpp`) prostymi komendami Nextion (`fill`, `xstr`, `cirs`, `line`). Projekt HMI ma tylko pustą stronę i czcionki.
Dotyk przychodzi jako współrzędne (`sendxy=1`), a firmware sam sprawdza, który przycisk naciśnięto.
Dzięki temu cały wygląd jest w kodzie, w gicie, testowany w symulatorze (`kw/sim`), bez Nextion Editora przy każdej zmianie.
Stary interfejs (`h5.tft`) zostaje jako opcja w Web UI (`Machine config` → `Screen: classic / KW`) i w aplikacji Pi (*Machine → Nextion look*).

**Zasada: ekran mówi, co teraz, i ma jeden główny przycisk.** Nie ma „ograniczników”: są wymiary, a ograniczniki H5 są tylko ich realizacją.

Jeden układ we wszystkich trybach:

| Miejsce | Co tam jest |
|---|---|
| góra | tryb (dotknij, żeby zmienić), obroty i co zrobić z wrzecionem, DRO, MENU |
| rząd 1 | średnice |
| rząd 2 | Z |
| rząd 3 | jak: posuw albo gwint, przejścia, strona albo kierunek, rzecz właściwa dla trybu |
| rząd 4 | po lewej co zrobić, po prawej **zawsze w tym samym miejscu** główny przycisk |

Kolory: pełny niebieski = zrób to teraz; granatowe pole = tego brakuje; zielony = START; czerwony = STOP; bursztyn = uwaga. Jaśniejsze pole można dotknąć, ciemne jest tylko do czytania.

DRO nie jest na stałe, bo od tego jest duży ekran. Przycisk DRO włącza je, gdy Raspberry nie działa.

| Tryb | Kroki | Rząd 3, ostatnie pole |
|---|---|---|
| TURN | narożnik startowy, end Z, final Ø | wyczyść wymiary albo „then M8” |
| FACE | narożnik startowy, end Ø (0 = środek), final Z | wyczyść wymiary |
| GROOVE | start Ø, bottom Ø | wyczyść wymiary |
| THREAD | gwint (daje skok, obie Ø i przejścia), start Z, thread end Z | wałek albo otwór pod gwint na wymiar |
| TAPER | narożnik startowy, thin end Ø (0 = ostry), thick end Ø albo end Z | kąt stożka |
| FEED, FEED X | nic | wyczyść granice |
| PROGRAM | program z listy | lista programów |

**TAPER** to cykl z przejściami, taki jak TURN:

- wymiary: *bar Ø* (co jest teraz), *thin end Ø* (przy start Z), *thick end Ø*, *start Z*, *length of the taper*, *end Z*;
- podajesz obie średnice, a ekran liczy długość i end Z. Po zmianie kąta przelicza je sam. Można też podać end Z, wtedy wychodzi średnica;
- *UP TO THE BAR* prowadzi stożek do Ø pręta. Długość widać przed zatwierdzeniem;
- sam środek stożka albo stożek bez czubka: thin end Ø większe od 0 i start Z tam, gdzie ma się zacząć;
- do środka to samo z otworem: *hole Ø*, *wide end Ø*, *narrow end Ø*;
- zawsze idzie od konika do uchwytu, grubszym końcem przy uchwycie (w otworze szerszym przy wejściu);
- cykl to `modeTurn()` z `h5.ino`; test na tym samym kodzie: `sh kw/sim/taper_test.sh`. W klasycznym interfejsie zostaje dawny tryb CONE.

Strony:

- **Wpisywanie** (wymiar, stożek, liczba bez kontekstu): wartość u góry, klawiatura z lewej, wybór z prawej. Główny przycisk to *SET HERE* (tam, gdzie stoi nóż), a po wpisaniu liczby *SET THE NUMBER*. *CLEAR* usuwa tylko ten wymiar.
- **Posuw / gwint:** 12 posuwów i „inny”, 16 gwintów metrycznych, 16 calowych i G, lewy / prawy.
- **Tryby:** osiem używanych, rzadkie pod MORE.
- **Programy:** lista programów zapisanych w ELS, bez Pi.
- **MENU:** jednostki, średnica / promień, krok, sieć.

Wymiary bez sensu są odrzucane z wyjaśnieniem (Ø ponad 250, końcowa Ø po złej stronie, stożek dłuższy niż tokarka).

**Liczby wpisuje się po ludzku:** `48` to 48 mm. Kropka: klawisz `D` podczas wpisywania. W oryginalnym NanoELS (i w klasycznym ekranie) `48` to 0,048 mm.

**START** nie pyta o przejścia i kierunek, bo widać je na ekranie: pierwsze naciśnięcie pokazuje dojazd, drugie rusza.

Średnice wymagają prawdziwego zera X (*MEASURED Ø* po pierwszym pomiarze) i noża po stronie operatora (X ujemne).

## 4. Raspberry Pi: aplikacja `kw/pi`

Instalacja, sieć, asystent i lokalne AI: [kw/pi/README.md](../pi/README.md).
Strona w Chromium (kiosk) i mały serwer Python (`kw/pi/server.py`, sama biblioteka standardowa). Biblioteka programów jest w `~/kw-programs`.
Łączy się z H5 przez WebSocket (protokół v2). Bez tokarki działa symulator H5 w przeglądarce (`?demo=1`)
albo udawany H5 po prawdziwym WebSocket (`node kw/pi/test/ws_h5.mjs`).

Pasek po lewej (pola dotykowe ≥ 64 px) prowadzi do zakładek.

**DRO** (w stylu TouchDRO): X i Z dużymi cyframi, ABS / INC na oś, zero, wpisanie wartości, lista punktów. Szybkie klawisze: Measured Ø, Z = 0, Go to Ø, Go to Z, Turn to size, Thread, Feed, Tool (korekcje noży). Wczytana część zamienia listę w przejścia, a cyfry pokazują, ile jeszcze na obu osiach.

Rysunki przekroju pokazują tylko połowę części, od osi w dół, bo nóż jest po stronie operatora.

Pozostałe:

1. **Run**:
   - DRO, zerowanie, wrzeciono i tarcza C po lewej;
   - po prawej panel trybu (TURN, FACE, GROOVE, THREAD, TAPER, FEED) z rysunkiem i tą samą zasadą co na Nextionie: dokąd jechać i jeden przycisk. Podpowiada obroty, posuw i liczbę przejść dla materiału (*Use these*);
   - wybór posuwu (z teoretycznym Ra) i gwintu dużymi kafelkami;
   - **GUIDE ME**: prowadzenie na cały ekran. Jedna liczba „ile jeszcze”, strzałka kierunku, pasek dojazdu. Oś zatrzymuje się na wymiarze, a ekran sam przechodzi do następnego kroku. *ELS cuts*: aplikacja wysyła wymiary (`setup`), a przejścia robi ELS po START; *By hand*: każde przejście prowadzi operator. *GO TO Ø / Z* to samo dla jednego wymiaru.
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
| `#` | potwierdza wpisaną liczbę; wrzeciona ani cyklu nie uruchamia |
| `A` | krok (`B_STEP`) |
| `B` | odwrócenie skoku (`B_REVERSE`) |
| `C` | Ø z pomiaru (`B_DIAMETER`) |
| `D` | jednostki (`B_MEASURE`), podczas wpisywania kropka |

Gdy Pi przechwyci klawiaturę: cyfry, `*` (kasowanie) i `#` (enter) idą do Pi.
