# Wrzeciono: pokrętło SPEED + obroty z programu

Kod: `h5/kw_spindle.h/.cpp` (sama logika, bez sprzętu), podpięcie i zaślepki sprzętu w `h5/kw_glue.h`.
Symulator z tym samym zachowaniem: `kw/pi/static/h5sim.js`.

## Zasady

1. **Tryby ELS (TURN, FACE, THREAD, FEED…; wyjątek: TAP / DIE niżej) prowadzi operator:** kierunek F/0/R, start RESET, obroty pokrętłem SPEED.
2. **PROGRAM prowadzi wrzeciono sam** (SPINDLE na ELS): `M3` / `M4` / `S` / `G96` / `M5` włączają, zmieniają i zatrzymują. Położenie F/0/R nie ma wtedy znaczenia, a pokrętło jest override'em 50–150 %.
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
- **Cycle START / PAUZA / STOP** to sterowanie cyklem i programem w ELS. Cykle nigdy nie ruszają wrzeciona, robią to tylko PROGRAM i TAP / DIE po START.

Zasady (`KwSpinRun` w `kw_spindle.h`, testy w `kw/sim/spindle_test.cpp`):

- F/0/R tylko wybiera kierunek. STOP, 0, zmiana kierunku, E-STOP i Spindle Lock zatrzymują i kasują zgodę: potem znowu RESET.
- Po E-STOP pierwszy RESET uzbraja Pilza, drugi uruchamia wrzeciono.
- Cykl nie rusza przy stojącym wrzecionie: ekran mówi, co zrobić (*Set F, then press RESET* albo *Spindle off: press RESET*).
- Gdy wrzeciono stanie w cyklu, osie czekają: RESET, potem START. W THREAD nóż najpierw wyjeżdża z rowka, a START powtarza przejście. W CUTOFF ostrze zostaje w rowku.
- FEED kończy się, gdy wrzeciono stanie.
- PAUZA działa od razu, tylko THREAD kończy przejście. START wznawia.
- JOG to przełącznik lewo / prawo, który wraca na 0. Ma własny kierunek, niezależny od F/0/R, i działa, dopóki jest trzymany. Tylko w położeniu ELS.

## PROGRAM

- **Zezwolenie** (przekaźnik PERM) jest potrzebne zawsze. Po włączeniu, czerwonym STOP i E-STOP trzeba raz nacisnąć RESET. Przy F/0/R na 0 RESET daje samo zezwolenie i nic się nie obraca. Bez niego START mówi *Machine is off: press RESET*.
- Program z ruchem skrawającym w `G95`, `S` albo `G32`, ale bez `M3`, włącza wrzeciono w przód przy pierwszym skrawaniu.
- Skrawanie czeka, aż wrzeciono osiągnie 80 % zadanych obrotów (najwyżej 6 s). Zmiana `M3` / `M4` idzie przez zero.
- **Czerwony STOP albo E-STOP** zatrzymuje wszystko. Po STOP: RESET, potem START. E-STOP kończy program.
- **Ruszenie F/0/R** w trakcie programu zatrzymuje wrzeciono i osie: *F/0/R was moved. START continues*.
- PAUSE zatrzymuje tylko osie. `M0` niczego nie zmienia: wrzeciono robi to, co kazał program (programy ze zmianą noża mają `M5` przed `M0`).
- Na BYPASS program, który potrzebuje wrzeciona, nie ruszy: *Set SPINDLE to ELS*.
- Program bez wrzeciona (live tool, oś C, sam `G94` po `M5`) nie potrzebuje RESET.

Pole statusu `prg:{spindle,rpm}` mówi, czy wybrany program kręci uchwytem i ile wynosi jego pierwsze `S` (0 = nie ma), a `reset:true`, że brakuje zezwolenia.

## TAP / DIE: gwintownik albo narzynka z konika

Tryb 13. Wrzeciono prowadzi ELS i liczy je enkoder, a X i Z stoją (joystick też). Narzędzie wciąga się samo, operator idzie za nim konikiem (hamulec konika zwolniony, olej). Logika: `KwTap` w `kw_spindle.h`, krok co 5 ms w wątku płytki KW-IO.

1. *turns forward* obrotów w głąb, *turns back* w tył (łamie wiór), i tak dalej. Domyślnie 2 i 0,5. `0` w tył = bez cofania.
2. Z podaną długością gwintu zawraca sam, gdy obroty netto dojdą do długość / skok (*Full depth. Backing out*), i staje 2 obroty przed początkiem. Bez długości jedzie do **BACK OUT** albo STOP.
3. Obroty 10–200, z gwintu wychodzi ok. 1,5 m/min (M8 = 60). SPEED jest override'em 50–150 % jak w programie. Gwint lewy odwraca kierunki.

| Sytuacja | Co się dzieje |
|---|---|
| START | pierwszy pyta (*The chuck will turn 2 forward, 0.5 back at 60. Tailstock free?*), drugi rusza. Potrzebne zezwolenie (RESET); F/0/R i pokrętło nie mają znaczenia. Kręcące się wrzeciono: *Stop the spindle first* |
| PAUZA | zatrzymuje **wrzeciono** od razu, START idzie dalej z tego miejsca |
| BACK OUT | w pracy i w pauzie od razu; na stojącej maszynie tylko pyta, a rusza zielony START |
| STOP w środku | wrzeciono staje, licznik obrotów zostaje. START jest odmówiony (*The tool is still in: BACK OUT first*), bo liczyłby od zera i wbił gwintownik w dno |
| czerwony STOP | pauza: RESET, potem START albo BACK OUT |
| E-STOP | koniec pracy; po dwóch RESET działa BACK OUT |
| ruszone F/0/R, BYPASS | jak w programie: pauza |
| enkoder stoi 1,5 s mimo rozkazu | pauza: *The spindle does not turn: is the tap stuck?* Obroty w złą stronę: *The spindle turns the wrong way* |
| wrzeciono pokręciło się potem ponad 5 obrotów do czegoś innego albo ELS był wyłączony | licznik jest nieważny, BACK OUT kręci aż do STOP |

Przed zawróceniem ELS zwalnia do 15 obr/min i uczy się, ile wrzeciono jeszcze dobiega. W symulacji (rampa wrzeciona od 300 obr/min na sekundę w górę) zawraca z błędem do 0,1 obrotu przy 60 i do 0,2 przy 200 obr/min. Na maszynie trzeba to zmierzyć.

W programie: `G84.1 P2 Q0.5 R16 S60` (P w przód, Q w tył, R obrotów netto, S obroty, `K-1` = gwint lewy). Czeka, aż wrzeciono stanie, gwintuje i sam wyjeżdża; po nim wrzeciono stoi (jak po `M5`), więc przed dalszym toczeniem potrzebne są `S` i `M3`. Po STOP w środku: tryb TAP / DIE, BACK OUT.

Status: `"tap":{"fwd":2,"back":0.5,"rpm":60,"len":20,"turns":16,"at":3.42,"phase":"in|back|out|hold","go":"in","left":false,"stuck":false,"ask":"start|out"}` (`at` = obroty netto, `go` = co zrobi START po pauzie), poza trybem 13 i `G84.1` `null`. Ustawianie: `{"t":"setup","mode":13,"pitch":1.25,"pick":16,"tapFwd":2,"tapBack":0.5,"tapRpm":60,"tapLen":20}`. Kody: 290 tryb, 291–294 wpisana liczba (w przód, w tył, obroty, długość), 295 BACK OUT, 296 ręka.

### Ogranicz moment serwa

Wykrycie zakleszczenia trwa 1,5 s, a zerwać gwintownik M3–M6 serwo potrafi od razu. **Jedyną szybką ochroną jest limit momentu w serwie wrzeciona A6-RS**:

- `C03.42` = 0: limit wewnętrzny (tylko na postoju); `C03.43` / `C03.44`: limit w przód / w tył, 0–4000, jednostka 0,1 % momentu znamionowego, fabrycznie 3000 = 300 %, zmiana także w ruchu (instrukcja `A6-RS_series_servo_drive_manual.pdf`, str. 161–164).
- Zacznij nisko, np. 300 (30 %), i podnoś, aż gwintuje bez stawania. Potem **wróć do wartości do toczenia**: za niski limit wydłuża rozpędzanie i hamowanie, a wrzeciono zwalnia pod nożem (str. 161). ELS tego nie przełącza.
- Str. 160 mówi, że limit działa też na wyjście regulatora prędkości (nasz tryb, prędkość z AI1), a opis parametru na str. 326 mówi o samym trybie momentu. Sprawdź na maszynie, zanim zaufasz: przytrzymaj pasek na małych obrotach z niskim limitem.
- `C03.22` / `C03.24` (rampy, jednostka 10 ms na 1000 obr/min silnika, str. 142) nie mogą być długie: przy wolnej rampie zawraca za późno. Zacznij od 100 (1 s) lub mniej.

Numery to strony drukowane; w pliku PDF są o 2 dalej.

Napisane i sprawdzone tylko w symulacji (firmware na komputerze z modelem wrzeciona), bez prawdziwego serwa i gwintownika.

## SPINDLE ELS / BYPASS

Jedyny przełącznik trybu, na panelu. W BYPASS serwo słucha panelu bezpośrednio według tych samych zasad, a wyjścia ELS są odcięte przekaźnikami. ELS trzyma wtedy swoje wyjścia wyłączone i DAC na 0, a po powrocie na ELS czeka na RESET.

## Status (protokół v2)

`"sp":{"auto":true,"wait":0,"cmd":600,"ov":100,"prog":true,"run":true,"frozen":false,"rel":false,"ctl":false,"css":0,"cap":0,"max":2000}`

| Pole | Znaczenie |
|---|---|
| `auto` | przełącznik SPINDLE: `true` = ELS, `false` = BYPASS |
| `wait` | wrzeciono stoi i czeka (w programie 1 = brakuje RESET): 1 = RESET ruszy w F, −1 = w R, 2 = F/0/R stoi na 0, 0 = nic nie trzeba |
| `perm` | pozwolenie toru RESET / STOP |
| `cmd` | obroty zadane (obr/min) |
| `ov` | override obrotów i posuwu w % (100 w pracy ręcznej) |
| `prog` | obroty liczone z programu |
| `run` | działa program G-code albo TAP / DIE: `ov` dotyczy obrotów i posuwu |
| `frozen` | override zamrożony (gwint) |
| `rel` | nieużywane, zawsze `false` |
| `ctl` | ELS steruje serwem (DAC). `false` = tylko zalecenie |
| `css` | `G96` Vc w m/min, 0 = wyłączone |
| `cap` | `G50 S`, 0 = brak |
| `max` | maks. obroty maszyny / uchwytu |
