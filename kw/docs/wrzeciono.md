# Wrzeciono: pokrętło SPEED + obroty z programu

Kod: `h5/kw_spindle.h/.cpp` (sama logika, bez sprzętu), podpięcie i zaślepki sprzętu w `h5/kw_glue.h`.
Symulator z tym samym zachowaniem: `kw/pi/static/h5sim.js`.

## Zasady

1. **Tryby ELS (TURN, FACE, THREAD, FEED…) prowadzi operator:** kierunek F/0/R, start RESET, obroty pokrętłem SPEED.
2. **PROGRAM prowadzi wrzeciono sam** (SPINDLE na AUTO): `M3` / `M4` / `S` / `G96` / `M5` włączają, zmieniają i zatrzymują. Położenie F/0/R nie ma wtedy znaczenia, a pokrętło jest override'em 50–150 %.
3. **Nic nie rusza samo.** Program zaczyna obracać uchwytem dopiero po drugim START (pierwszy pokazuje *Run bolt? The chuck will turn at 1500*), a po programie wrzeciono stoi, dopóki operator nie naciśnie RESET.

| Sytuacja | Co robi pokrętło |
|---|---|
| praca ręczna, tryby ELS | zadaje obroty bezwzględnie, krzywa kwadratowa (drobna regulacja nisko): `obr = pot² × maks` |
| działa program G-code (także w pauzie) | **override obrotów i posuwu naraz.** Pozycja przy starcie programu = 100 %, do końca w górę = 150 %, do końca w dół = 50 %. Zostaje taki przez cały program, także po `M0` i `M5`. |
| `G95` (posuw mm/obr) | posuw idzie za zmierzonymi obrotami, więc zmienia się razem z nimi, także w trakcie ruchu |
| `G94` (posuw mm/min) | `F` mnoży się przez ten sam override, także w trakcie ruchu. Przy live toolu (wrzeciono stoi po `M5`) pokrętło zmienia sam posuw |
| program bez `S` | pokrętło zadaje obroty wprost. Drugi START mówi: *No speed in the program: use SPEED knob* |
| `G0` | bez zmian |
| `G96` (stała prędkość skrawania) | obroty liczone ze średnicy X na żywo, ograniczone przez `G50 S`, maks. maszyny i uchwytu. Poniżej Ø 2 mm już nie rosną. |
| gwint (`G32` albo tryb THREAD włączony) | override **zamrożony**: obroty nie zmieniają się w trakcie przejścia (skok gwintu i tak trzyma ELS, ale stałe obroty to równe przejścia) |
| koniec programu, STOP, błąd, E-STOP | wrzeciono staje i rusza dopiero od RESET, także gdy F jest wybrane. Pokrętło znowu zadaje obroty wprost. |
| `M5` | program zatrzymuje wrzeciono, `M3` włącza je z powrotem |

Pi i Nextion pokazują obroty, override (%), źródło (pot / program / G96) i znacznik zamrożenia.
Na Pi wskaźnik wrzeciona ma pasmo 50–150 % i znacznik obrotów z programu.

## Sprzęt (KW-IO v4)

Sterownik płytki: `h5/kw_io.h/.cpp` (sama logika, testy w `kw/sim/io_test.cpp`) i `h5/kw_io_hw.h` (SPI: MCP23S17, ADC MCP3204, DAC MCP4922).
Płytka jest wykrywana przy starcie. Bez niej piny zostają jak w NanoELS, `sp.ctl = false`, a obroty z programu są tylko **zaleceniem**: gdy rzeczywiste różnią się o ponad 15 %, ekrany pokazują `Set speed ~N (now M)`.

Napisane i sprawdzone tylko w symulacji, jeszcze nie na prawdziwej płytce.

## RESET, STOP i JOG

Są dwie pary przycisków:

- **RESET / STOP** (obok SPEED) to tor sprzętowy: Pilz i przekaźniki na KW-IO. RESET daje zezwolenie maszyny i jest **jedynym**, który uruchamia wrzeciono w pracy ręcznej i w cyklach;
- **Cycle START / PAUZA / STOP** to sterowanie cyklem i programem w ELS. Cykle nigdy nie ruszają wrzeciona, robi to tylko PROGRAM po START.

Zasady (`KwSpinRun` w `kw_spindle.h`, testy w `kw/sim/spindle_test.cpp`):

- F/0/R tylko wybiera kierunek. STOP, 0, zmiana kierunku, E-STOP i Spindle Lock zatrzymują i kasują zgodę: potem znowu RESET.
- Po E-STOP pierwszy RESET uzbraja Pilza, drugi uruchamia wrzeciono.
- Cykl nie rusza przy stojącym wrzecionie: ekran mówi, co zrobić (*Set F, then press RESET* albo *Spindle off: press RESET*).
- Gdy wrzeciono stanie w cyklu, osie czekają: RESET, potem START. W THREAD nóż najpierw wyjeżdża z rowka, a START powtarza przejście. W CUTOFF ostrze zostaje w rowku.
- FEED kończy się, gdy wrzeciono stanie.
- PAUZA działa od razu, tylko THREAD kończy przejście. START wznawia.
- JOG to przełącznik lewo / prawo, który wraca na 0. Ma własny kierunek, niezależny od F/0/R, i działa, dopóki jest trzymany. Tylko w AUTO.

## PROGRAM

- **Zezwolenie** (przekaźnik PERM) jest potrzebne zawsze. Po włączeniu, czerwonym STOP i E-STOP trzeba raz nacisnąć RESET. Przy F/0/R na 0 RESET daje samo zezwolenie i nic się nie obraca. Bez niego START mówi *Machine is off: press RESET*.
- Program z ruchem skrawającym w `G95`, `S` albo `G32`, ale bez `M3`, włącza wrzeciono w przód przy pierwszym skrawaniu.
- Skrawanie czeka, aż wrzeciono osiągnie 80 % zadanych obrotów (najwyżej 6 s). Zmiana `M3` / `M4` idzie przez zero.
- **Czerwony STOP albo E-STOP** zatrzymuje wszystko. Po STOP: RESET, potem START. E-STOP kończy program.
- **Ruszenie F/0/R** w trakcie programu zatrzymuje wrzeciono i osie: *F/0/R was moved. START continues*.
- PAUSE zatrzymuje tylko osie. `M0` niczego nie zmienia: wrzeciono robi to, co kazał program (programy ze zmianą noża mają `M5` przed `M0`).
- Na MANUAL program, który potrzebuje wrzeciona, nie ruszy: *Set SPINDLE to AUTO*.
- Program bez wrzeciona (live tool, oś C, sam `G94` po `M5`) nie potrzebuje RESET.

Pole statusu `prg:{spindle,rpm}` mówi, czy wybrany program kręci uchwytem i ile wynosi jego pierwsze `S` (0 = nie ma), a `reset:true`, że brakuje zezwolenia.

## SPINDLE AUTO / MANUAL

Jedyny przełącznik trybu, na panelu. W MANUAL serwo słucha panelu bezpośrednio według tych samych zasad, a wyjścia ELS są odcięte przekaźnikami. ELS trzyma wtedy swoje wyjścia wyłączone i DAC na 0, a po powrocie na AUTO czeka na RESET.

## Status (protokół v2)

`"sp":{"auto":true,"wait":0,"cmd":600,"ov":100,"prog":true,"run":true,"frozen":false,"rel":false,"ctl":false,"css":0,"cap":0,"max":2000}`

| Pole | Znaczenie |
|---|---|
| `auto` | przełącznik SPINDLE: `true` = AUTO, `false` = MANUAL |
| `wait` | wrzeciono stoi i czeka (w programie 1 = brakuje RESET): 1 = RESET ruszy w F, −1 = w R, 2 = F/0/R stoi na 0, 0 = nic nie trzeba |
| `perm` | pozwolenie toru RESET / STOP |
| `cmd` | obroty zadane (obr/min) |
| `ov` | override obrotów i posuwu w % (100 w pracy ręcznej) |
| `prog` | obroty liczone z programu |
| `run` | działa program G-code: `ov` dotyczy obrotów i posuwu |
| `frozen` | override zamrożony (gwint) |
| `rel` | nieużywane, zawsze `false` |
| `ctl` | ELS steruje serwem (DAC). `false` = tylko zalecenie |
| `css` | `G96` Vc w m/min, 0 = wyłączone |
| `cap` | `G50 S`, 0 = brak |
| `max` | maks. obroty maszyny / uchwytu |
