# Wrzeciono: pokrętło SPEED + obroty z programu

Kod: `h5/kw_spindle.h/.cpp` (sama logika, bez sprzętu), podpięcie i zaślepki sprzętu w `h5/kw_glue.h`.
Symulator z tym samym zachowaniem: `kw/pi/static/h5sim.js`.

## Zasady

1. **Pokrętło działa zawsze.** Nie ma trybu, w którym program „zabiera” operatorowi obroty.
2. **Nigdy nie ma skoku obrotów** przy przejęciu przez program ani przy oddaniu pokrętłu.
3. **Program tylko proponuje**, a pokrętło jest override'em.

| Sytuacja | Co robi pokrętło |
|---|---|
| praca ręczna, tryby ELS | zadaje obroty bezwzględnie, krzywa kwadratowa (drobna regulacja nisko): `obr = pot² × maks` |
| działa program G-code (także w pauzie) | **override obrotów i posuwu naraz.** Pozycja przy starcie programu = 100 %, do końca w górę = 150 %, do końca w dół = 50 %. Zostaje taki przez cały program, także po `M0` i `M5`. |
| `G95` (posuw mm/obr) | posuw idzie za zmierzonymi obrotami, więc zmienia się razem z nimi, także w trakcie ruchu |
| `G94` (posuw mm/min) | `F` mnoży się przez ten sam override, także w trakcie ruchu. Przy live toolu (wrzeciono stoi po `M5`) pokrętło zmienia sam posuw |
| program bez `S` | 100 % = obroty sprzed startu |
| `G0` | bez zmian |
| `G96` (stała prędkość skrawania) | obroty liczone ze średnicy X na żywo, ograniczone przez `G50 S`, maks. maszyny i uchwytu. Poniżej Ø 2 mm już nie rosną. |
| gwint (`G32` albo tryb THREAD włączony) | override **zamrożony**: obroty nie zmieniają się w trakcie przejścia (skok gwintu i tak trzyma ELS, ale stałe obroty to równe przejścia) |
| koniec programu | obroty zostają. Pokrętło reguluje od tej wartości (w górę do maks., w dół do 0). Gdy dojdzie do końca zakresu, wraca zwykłe mapowanie bezwzględne. Po `M5` na końcu wrzeciono rusza dopiero od RESET. |
| `M5` | program zatrzymuje wrzeciono. Przełącznik F/0/R i STOP na panelu są zawsze nadrzędne. |

Pi i Nextion pokazują obroty, override (%), źródło (pot / program / G96) i znacznik zamrożenia.
Na Pi wskaźnik wrzeciona ma pasmo 50–150 % i znacznik obrotów z programu.

## Sprzęt (KW-IO v4)

Sterownik płytki: `h5/kw_io.h/.cpp` (sama logika, testy w `kw/sim/io_test.cpp`) i `h5/kw_io_hw.h` (SPI: MCP23S17, ADC MCP3204, DAC MCP4922).
Płytka jest wykrywana przy starcie. Bez niej piny zostają jak w NanoELS, `sp.ctl = false`, a obroty z programu są tylko **zaleceniem**: gdy rzeczywiste różnią się o ponad 15 %, ekrany pokazują `Set speed ~N (now M)`.

Napisane i sprawdzone tylko w symulacji, jeszcze nie na prawdziwej płytce.

## RESET, STOP i JOG

Są dwie pary przycisków:

- **RESET / STOP** (obok SPEED) to tor sprzętowy: Pilz i przekaźniki na KW-IO. RESET jest **jedynym**, który uruchamia wrzeciono;
- **Cycle START / PAUZA / STOP** to sterowanie cyklem i programem w ELS. Wrzeciona nigdy nie uruchamia.

Zasady (`KwSpinRun` w `kw_spindle.h`, testy w `kw/sim/spindle_test.cpp`):

- F/0/R tylko wybiera kierunek. STOP, 0, zmiana kierunku, E-STOP i Spindle Lock zatrzymują i kasują zgodę: potem znowu RESET.
- Po E-STOP pierwszy RESET uzbraja Pilza, drugi uruchamia wrzeciono.
- Cykl nie rusza przy stojącym wrzecionie: ekran mówi, co zrobić (*Set F or R, then RESET* albo *Spindle off: press RESET*).
- Program, który potrzebuje wrzeciona (`G95` albo podane `S`), zatrzymuje osie, gdy wrzeciono stanie: RESET, potem START.
- PAUZA działa od razu, tylko THREAD kończy przejście. START wznawia.
- JOG to przełącznik lewo / prawo, który wraca na 0. Ma własny kierunek, niezależny od F/0/R, i działa, dopóki jest trzymany. Tylko w AUTO.

## SPINDLE AUTO / MANUAL

Jedyny przełącznik trybu, na panelu. W MANUAL serwo słucha panelu bezpośrednio według tych samych zasad, a wyjścia ELS są odcięte przekaźnikami. ELS trzyma wtedy swoje wyjścia wyłączone i DAC na 0, a po powrocie na AUTO czeka na RESET.

## Status (protokół v2)

`"sp":{"auto":true,"wait":0,"cmd":600,"ov":100,"prog":true,"run":true,"frozen":false,"rel":false,"ctl":false,"css":0,"cap":0,"max":2000}`

| Pole | Znaczenie |
|---|---|
| `auto` | przełącznik SPINDLE: `true` = AUTO, `false` = MANUAL |
| `wait` | wrzeciono stoi i czeka: 1 = RESET ruszy w F, −1 = w R, 2 = F/0/R stoi na 0, 0 = nic nie trzeba |
| `perm` | pozwolenie toru RESET / STOP |
| `cmd` | obroty zadane (obr/min) |
| `ov` | override obrotów i posuwu w % (100 w pracy ręcznej) |
| `prog` | obroty liczone z programu |
| `run` | działa program G-code: `ov` dotyczy obrotów i posuwu |
| `frozen` | override zamrożony (gwint) |
| `rel` | pokrętło w trybie względnym (po programie) |
| `ctl` | ELS steruje serwem (DAC). `false` = tylko zalecenie |
| `css` | `G96` Vc w m/min, 0 = wyłączone |
| `cap` | `G50 S`, 0 = brak |
| `max` | maks. obroty maszyny / uchwytu |
