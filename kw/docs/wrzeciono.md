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
| program podaje `S` (G97) albo `G96` | staje się override. **Pozycja w chwili przejęcia = 100 %**, do końca w górę = 150 %, do końca w dół = 50 %. Obroty = obroty programu × override. |
| `G96` (stała prędkość skrawania) | obroty liczone ze średnicy X na żywo, ograniczone przez `G50 S`, maks. maszyny i uchwytu. Poniżej Ø 2 mm już nie rosną. |
| gwint (`G32` albo tryb THREAD włączony) | override **zamrożony**: obroty nie zmieniają się w trakcie przejścia (skok gwintu i tak trzyma ELS, ale stałe obroty to równe przejścia) |
| pauza `M0`, koniec programu | obroty zostają. Pokrętło reguluje od tej wartości (w górę do maks., w dół do 0). Gdy dojdzie do końca zakresu, wraca zwykłe mapowanie bezwzględne. |
| `M5` | program zatrzymuje wrzeciono (gdy jest sprzęt). Przełącznik F/0/R na panelu jest zawsze nadrzędny. |

Pi i Nextion pokazują obroty, override (%), źródło (pot / program / G96) i znacznik zamrożenia.
Na Pi wskaźnik wrzeciona ma pasmo 50–150 % i znacznik obrotów z programu.

## Bez sprzętu (stan obecny)

Wyjście DAC (MCP4922 → 0–10 V do serwa A6) i odczyt pokrętła (MCP3204) na KW-IO są jeszcze zaślepkami w `kw_glue.h` (`kwSpinHwPot`, `kwSpinHwWrite`)
(`kwSpinHw()` zwraca `false`, w statusie `sp.ctl = false`). Wtedy:

- obroty z programu są **zaleceniem**: gdy rzeczywiste obroty różnią się o ponad 15 %, Nextion i Pi pokazują ostrzeżenie `Set speed ~N (now M)`, a operator kręci pokrętłem. Posuw `G95` (mm/obr) jest i tak liczony z enkodera, więc wiór się zgadza przy każdych obrotach;
- pokrętło steruje serwem bezpośrednio, jak dotąd.

## Przełącznik ELS / MANUAL (szafa)

W pozycji MANUAL serwo wrzeciona słucha panelu bezpośrednio, a wyjścia ELS są odcięte sprzętowo. Sygnał o trybie wchodzi na KW-IO `R19` (24 V = MANUAL). Obsługa KW-IO musi (jeszcze niezrobione):

- przy MANUAL trzymać SP_RUN, SP_REV i SP_POS wyłączone, a DAC na 0;
- po powrocie na ELS nie ruszać, dopóki F/0/R nie był na 0;
- pokazać „MANUAL” zamiast źródła obrotów; posuw i gwinty dalej liczyć z enkodera.

## Status (protokół v2)

`"sp":{"cmd":600,"ov":100,"prog":true,"frozen":false,"rel":false,"ctl":false,"css":0,"cap":0,"max":2000}`

| Pole | Znaczenie |
|---|---|
| `cmd` | obroty zadane (obr/min) |
| `ov` | override w % (100 w pracy ręcznej) |
| `prog` | obroty liczone z programu |
| `frozen` | override zamrożony (gwint) |
| `rel` | pokrętło w trybie względnym (po programie) |
| `ctl` | ELS steruje serwem (DAC). `false` = tylko zalecenie |
| `css` | `G96` Vc w m/min, 0 = wyłączone |
| `cap` | `G50 S`, 0 = brak |
| `max` | maks. obroty maszyny / uchwytu |
