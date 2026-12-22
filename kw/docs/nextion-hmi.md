# Projekt HMI dla interfejsu KW (Nextion NX8048P050-011C)

Nowy interfejs rysuje firmware (`h5/kw_ui.cpp`), więc projekt HMI jest prawie pusty: jedna strona, pięć czcionek i dźwięk.
Robi się go raz w Nextion Editorze (Windows, darmowy) i wgrywa jako `.tft` przez Web UI H5.
Każdą późniejszą zmianę wyglądu robi się w kodzie firmware, bez Nextion Editora.

## 1. Nowy projekt

1. Nextion Editor → **File → New** → nazwa `kw.HMI`.
2. Model: **NX8048P050_011** (Intelligent 5"), orientacja **0° (pozioma)**, kodowanie znaków **utf-8**.
3. Strona `page0`: kolor tła `2178` (RGB565 dla `#0D1117`), **bez żadnych komponentów**.
4. `page0` → zdarzenie **Preinitialize Event**:
   ```
   sendxy=1
   thsp=0
   thup=1
   ```
   (firmware i tak wysyła `sendxy=1` przy starcie, wpis w HMI tylko przyspiesza pierwsze dotknięcie).
5. Program.s (zakładka *Program.s*): bez zmian (`baud=115200` zostaje domyślny; firmware pracuje na 115200).

## 2. Czcionki (kolejność ma znaczenie)

**Tools → Font Generator**, kodowanie **utf-8**. Czcionki dodawać do projektu dokładnie w tej kolejności, bo firmware odwołuje się do nich numerem:

| Nr | Nazwa w kodzie | Krój (propozycja, licencja OFL) | Wysokość | Znaki |
|---|---|---|---|---|
| 0 | `KW_F_S` | Inter Regular | 20 | ASCII + `Ø°×·−` |
| 1 | `KW_F_M` | Inter Medium | 28 | jw. |
| 2 | `KW_F_L` | JetBrains Mono Medium | 40 | jw. |
| 3 | `KW_F_XL` | JetBrains Mono Medium | 64 | ASCII + `Ø°` |
| 4 | `KW_F_XXL` | JetBrains Mono SemiBold | 80 | cyfry, `.`, `-`, `+`, spacja (DRO) |

Cały interfejs jest po angielsku, więc polskie litery nie są potrzebne. Jeśli generator nie pozwala wybrać pojedynczych znaków, wygeneruj pełny zakres Latin (rozmiar pliku nie ma znaczenia, ekran ma dużo pamięci).
Kroje: Inter (rsms.me/inter) i JetBrains Mono (jetbrains.com/lp/mono), oba wolne do użytku.
Symulator (`kw/sim`) używa podobnych czcionek systemowych; po zmianie kroju sprawdź na ekranie, czy napisy mieszczą się w polach.

## 3. Dźwięk

**Tools → Audio** (albo zakładka *Audio*): dodaj krótki plik WAV (ok. 50 ms, „klik”) jako **audio 0**.
Firmware odtwarza go komendą `play 0,0,0` przy błędzie i po dojściu do celu prowadzenia.

## 4. Kompilacja i wgranie

1. **Compile**, potem **File → TFT file output** → `kw.tft`.
2. Web UI H5 → **Nextion TFT Upload** → wybierz `kw.tft` (odznacz „First upload”, bo ekran działa już na 115200).
3. Po restarcie ekranu włącz interfejs KW: w przeglądarce `http://<IP H5>/kw?ui=kw` (albo z aplikacji na Pi: *Ustawienia → Ekran Nextion → KW*).
4. Powrót do klasycznego wyglądu: na ekranie KW *MENU → KLASYCZNY EKRAN*, potem wgraj z powrotem `h5.tft`.

## 5. Dlaczego tak

- Wygląd, układ i logika ekranu są w gicie i w symulatorze, a nie w binarnym pliku HMI.
- Klasyczny ekran NanoELS ma 40 komponentów, a połowa z nich (cyfry, strzałki, START/STOP) jest u nas na fizycznym panelu.
- Dotyk jako współrzędne (`sendxy`) pozwala zmieniać przyciski bez ponownego wgrywania `.tft`.
