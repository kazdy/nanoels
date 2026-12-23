# Projekt HMI dla interfejsu KW (Nextion NX8048P050-011C)

Ekran rysuje firmware (`h5/kw_ui.cpp`), więc projekt HMI jest prawie pusty: jedna strona, pięć czcionek i dźwięk.
Robi się go raz w Nextion Editorze (Windows, darmowy) i wgrywa jako `.tft` przez Web UI H5.
Każdą późniejszą zmianę wyglądu robi się w kodzie firmware, bez Nextion Editora.

## 1. Nowy projekt

1. Nextion Editor → **File → New** → nazwa `kw.HMI`.
2. Model: **NX8048P050_011** (Intelligent 5"), orientacja **0° (pozioma)**, kodowanie znaków **utf-8**.
3. Strona `page0`: kolor tła `2146` (RGB565 dla `#080C10`), **bez żadnych komponentów**.
4. `page0` → zdarzenie **Preinitialize Event**:
   ```
   sendxy=1
   thsp=0
   thup=1
   ```
   (firmware i tak wysyła `sendxy=1` przy starcie, wpis w HMI tylko przyspiesza pierwsze dotknięcie).
5. *Program.s*: bez zmian (`baud=115200` zostaje, zob. rozdział 5).

## 2. Czcionki: jeden krój, pięć wysokości

Krój: **Roboto Condensed Medium**. Plik jest w repozytorium: `kw/docs/fonts/RobotoCondensed-Medium.ttf`, licencja SIL OFL 1.1 w `kw/docs/fonts/OFL.txt`.
To odmiana Medium (500) wycięta bez innych zmian z czcionki zmiennej `ofl/robotocondensed` z repozytorium Google Fonts. Generator Nextion wybiera z listy zainstalowanych krojów, a czcionki zmiennej nie pokazałby jako Medium.

1. W Windows zainstaluj plik `.ttf` (prawy klawisz → *Zainstaluj*). Uruchom Nextion Editor ponownie.
2. **Tools → Font Generator**, kodowanie **utf-8**, krój *Roboto Condensed Medium*, bez pogrubienia. Wygeneruj pięć plików według tabeli.
3. Dodaj je do projektu **dokładnie w tej kolejności**: firmware odwołuje się do nich numerem.

| Nr | W kodzie | Wysokość | Do czego | Znaki |
|---|---|---|---|---|
| 0 | `KW_F_S` | **26** | podpisy, drugi wiersz przycisku | ASCII + `Ø ° · × −` |
| 1 | `KW_F_M` | **34** | nazwy wymiarów, pytania, przyciski | ASCII + `Ø ° · × −` |
| 2 | `KW_F_L` | **46** | START, STOP, posuw, przejścia, wartość na przycisku SET | ASCII + `Ø ° · × −` |
| 3 | `KW_F_XL` | **68** | wymiary w prawej kolumnie | ASCII + `Ø ° · × −` |
| 4 | `KW_F_XXL` | **92** | X i Z po naciśnięciu DRO | cyfry, spacja, `. − - +` |

`−` to prawdziwy minus (U+2212), `×` to znak mnożenia (U+00D7), nie litera x. Bez nich ujemne wartości i pole *passes* będą niepełne.
Jeśli generator nie pozwala podać własnej listy znaków, wybierz cały zakres; pamięci w ekranie wystarczy.

Po wgraniu sprawdź na ekranie trzy rzeczy, bo szerokości znaków w `kw_ui.cpp` (tablica `ADV`) są policzone z pliku TTF:
- szare zera stoją tuż przy białych cyfrach: `30.600`, `24.000`;
- *SET SMALL END Ø HERE* mieści się na niebieskim przycisku;
- `−123.456` mieści się w polu DRO.

Gdy generator robi znaki szersze o piksel, popraw `FE` (wielkość pisma) w `kw_ui.cpp`, a nie układ.

## 3. Dźwięk

**Tools → Audio** (albo zakładka *Audio*): dodaj krótki plik WAV (ok. 50 ms, „klik”) jako **audio 0**.
Firmware odtwarza go komendą `play 0,0,0` przy odmowie i po dojściu do celu.

## 4. Kompilacja i wgranie

1. **Compile**, potem **File → TFT file output** → `kw.tft`.
2. Web UI H5 → **Nextion TFT Upload** → wybierz `kw.tft` (odznacz „First upload”, bo ekran działa już na 115200).
3. Po restarcie ekranu włącz interfejs KW: w przeglądarce `http://<IP H5>/kw?ui=kw`.
4. Powrót do klasycznego wyglądu: `http://<IP H5>/kw?ui=classic`, potem wgraj z powrotem `h5.tft`.

## 5. Ile trwa rysowanie

Policzone z komend symulatora (10 bitów na bajt). To sam przesył; czas malowania w ekranie trzeba zmierzyć na sprzęcie.

| Ekran | Komendy | Bajty | 115200 | 921600 |
|---|---|---|---|---|
| TURN, gotowe | 89 | 2997 | 260 ms | 33 ms |
| TURN, w pracy | 71 | 2350 | 204 ms | 25 ms |
| THREAD, gotowe | 129 | 4073 | 354 ms | 44 ms |
| TAPER, gotowe | 136 | 4464 | 388 ms | 48 ms |
| TAP / DIE, w pracy | 93 | 2991 | 260 ms | 32 ms |
| lista trybów | 119 | 3862 | 335 ms | 42 ms |
| pauza programu | 47 | 1819 | 158 ms | 20 ms |
| średnio (244 ekrany) | | 3000 | 260 ms | 33 ms |
| najwięcej (stożek za granicą maszyny) | | 4720 | 410 ms | 51 ms |

Cały ekran rysuje się tylko przy zmianie układu. W pracy idą same zmiany:

| Zmiana | Bajty | 115200 | 921600 |
|---|---|---|---|
| Z przesunęło się o 0,02 mm | 50 | 4 ms | 0,5 ms |
| Z przesunęło się o 5 mm (liczby i pasek przejść) | 123 | 11 ms | 1 ms |
| następne przejście | 384 | 33 ms | 4 ms |
| TAP: licznik obrotów | 100 | 9 ms | 1 ms |
| następna linia programu | 183 | 16 ms | 2 ms |
| następna strona komunikatu | 339 | 29 ms | 4 ms |

Na 115200 ekran działa, ale zmianę strony widać. Zalecane **921600**, włączane przez firmware po starcie, a nie w pliku HMI (wgrywanie `.tft` zostaje na 115200):
- w `kwUiTick()` (`kw_glue.h`), w bloku `kwNeedInit`: `toScreen("baud=921600")`, 50 ms przerwy, `beginNextionSerial(921600)`;
- przed wgraniem `.tft` i przed powrotem do klasycznego wyglądu: `toScreen("baud=115200")` i `beginNextionSerial(115200)`;
- gdy zrestartuje się tylko ekran, znów słucha na 115200, więc po komunikacie startu ekranu trzeba powtórzyć przełączenie;
- sprawdź z włączonymi serwami, czy nie ma błędów; gdy są, zejdź do 256000.

## 6. Zmiana wyglądu

1. Popraw `h5/kw_ui.cpp`.
2. `python3 kw/mockup/port.py`: rdzeń makiety (`kw/mockup/kwui.js`) powstaje z tego pliku. Ręcznie pisane są tam tylko dotyk, formatowanie liczb i płótno.
3. `sh kw/sim/run.sh`: przechodzi przez wszystkie stany, sprawdza dotyk i rysuje PNG do `kw/sim/out` prawdziwą czcionką. Napis szerszy niż pole to błąd. Potrzebny jest Pillow.
4. `node kw/pi/test/nextion.test.mjs`: makieta i firmware muszą wysłać te same komendy.
5. Przegląd wszystkich ekranów na jednym obrazie: `python3 kw/sim/render.py kw/sim/out arkusz.png '^04-turn'` (trzeci argument to filtr nazw).

Obrazek na głównym ekranie to mały nieruchomy piktogram (400 × 120): stały dla trybu i strony, świeci na nim tylko wymiar, o który pyta ekran. Nic się w nim nie rusza; animacje są tylko na dużym ekranie. W pracy zmieniają się liczby i pasek przejść.

Kolory są w jednej tabeli (`DARK`, `LIGHT`). Jeden kolor ma jedno znaczenie: pełny niebieski = naciśnij to teraz, niebieska ramka = o to pyta ekran, zielony = START i praca, bursztyn = uwaga, czerwony = STOP i alarm.

## 7. Dlaczego tak

- Wygląd, układ i logika ekranu są w gicie i w symulatorze, a nie w binarnym pliku HMI.
- Klasyczny ekran NanoELS ma 40 komponentów, a połowa z nich (cyfry, strzałki, START/STOP) jest u nas na fizycznym panelu.
- Dotyk jako współrzędne (`sendxy`) pozwala zmieniać przyciski bez ponownego wgrywania `.tft`.
- Wąski krój daje przy tej samej szerokości pola wyższe cyfry, a wszystkie cyfry mają jednakową szerokość, więc liczby nie skaczą.
