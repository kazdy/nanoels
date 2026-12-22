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
| koniec programu | obroty zostają. Pokrętło reguluje od tej wartości (w górę do maks., w dół do 0). Gdy dojdzie do końca zakresu, wraca zwykłe mapowanie bezwzględne. Po `M5` na końcu wrzeciono rusza dopiero od START. |
| `M5` | program zatrzymuje wrzeciono. Przełącznik F/0/R i STOP na panelu są zawsze nadrzędne. |

Pi i Nextion pokazują obroty, override (%), źródło (pot / program / G96) i znacznik zamrożenia.
Na Pi wskaźnik wrzeciona ma pasmo 50–150 % i znacznik obrotów z programu.

## Bez sprzętu (stan obecny)

Wyjście DAC (MCP4922 → 0–10 V do serwa A6) i odczyt pokrętła (MCP3204) na KW-IO są jeszcze zaślepkami w `kw_glue.h` (`kwSpinHwPot`, `kwSpinHwWrite`)
(`kwSpinHw()` zwraca `false`, w statusie `sp.ctl = false`). Wtedy:

- obroty z programu są **zaleceniem**: gdy rzeczywiste obroty różnią się o ponad 15 %, Nextion i Pi pokazują ostrzeżenie `Set speed ~N (now M)`, a operator kręci pokrętłem. Posuw `G95` (mm/obr) jest i tak liczony z enkodera, więc wiór się zgadza przy każdych obrotach;
- pokrętło steruje serwem bezpośrednio, jak dotąd.

## Start, stop i JOG

Jedna zasada (`KwSpinRun` w `kw_spindle.h`, testy w `kw/sim/spindle_test.cpp`): **F/0/R tylko wybiera kierunek, wrzeciono rusza wyłącznie od START.**

- STOP, 0, zmiana kierunku, E-STOP i Spindle Lock zatrzymują i kasują start.
- Pierwszy START uruchamia wrzeciono, następny należy do cyklu albo programu. Przy 0 (live tool, wrzeciono stoi) START od razu dotyczy programu.
- **Program, który potrzebuje wrzeciona** (`G95` albo podane `S`), nie rusza osiami, gdy wrzeciono stoi. STOP, 0 albo zmiana kierunku w trakcie programu zatrzymują też osie: START uruchamia wrzeciono, następny START puszcza program dalej.
- JOG kręci w wybranym kierunku, dopóki jest trzymany; na 0 nic. Przycisk trzymany przy wyborze kierunku albo po RESET nie działa, trzeba nacisnąć od nowa.
- `#` na klawiaturze panelu tylko potwierdza liczbę, nigdy nie uruchamia (**do zrobienia w obsłudze klawiatury KW-IO**; klawiatura PS/2 ma ENTER = START jak w NanoELS).

## SPINDLE AUTO / MANUAL

Jedyny przełącznik trybu, na panelu. W MANUAL serwo słucha panelu bezpośrednio według tych samych zasad, a wyjścia ELS są odcięte sprzętowo (KW-IO `R19`: 24 V = AUTO). Obsługa KW-IO musi (jeszcze niezrobione: `kwSpinPanelRead()` i `kwSpinAuto()` w `kw_glue.h` to zaślepki):

- czytać F/0/R, STOP, JOG i Lock, a z wyniku `KwSpinRun` ustawiać SP_RUN i SP_REV;
- przy MANUAL trzymać SP_RUN, SP_REV i SP_POS wyłączone, a DAC na 0; po powrocie na AUTO czekać na START.

## Status (protokół v2)

`"sp":{"auto":true,"wait":0,"cmd":600,"ov":100,"prog":true,"run":true,"frozen":false,"rel":false,"ctl":false,"css":0,"cap":0,"max":2000}`

| Pole | Znaczenie |
|---|---|
| `auto` | przełącznik SPINDLE: `true` = AUTO, `false` = MANUAL |
| `wait` | kierunek wybrany, wrzeciono czeka na START: 1 = F, −1 = R, 0 = nie |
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
