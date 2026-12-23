# KW ELS: aplikacja na Raspberry Pi

Ekran 7" (1280×720) na ramieniu tokarki. Cały interfejs jest po angielsku. Sześć miejsc i szuflada asystenta:

| Miejsce | Co tam jest |
|---|---|
| **DRO** | czysty odczyt: duże X i Z, rysunek części i narzędzia, punkty do dojazdu ręką |
| **Lathe** | pozycje X i Z, cykle (Turn, Bore, Face, Groove, Cutoff, Thread, Taper, Chamfer, Feed), punkty, ZEROS & LIMITS, program w trakcie pracy z rysunkiem na żywo |
| **Part** | otwarta część w trzech krokach: *1 Shape* (operacje, wymiary na rysunku), *2 Check* (próba na modelu 3D tokarki), *3 Send* (cała część albo cięcie po cięciu) |
| **Library** | *My parts*, *Ready made*, *USB / CAM*, *On the lathe* (programy w pamięci ELS) |
| **Tools** | narzędzia w imaku i osobny magazyn konika, dojazd do Ø i do czoła, płytka, zużycie ostrza (*wear*), kreator nowego narzędzia z biblioteką |
| **Settings** | liczby tokarki, mocowanie, połączenie, ekrany, asystent, znane ograniczenia |
| **Assist** | asystent (Claude albo mały model lokalny), szuflada z prawej |

Aplikacja **nigdy nie rusza maszyną sama**. Przygotowuje programy i ustawienia, a ELS (H5) decyduje, co wolno.
START jest tylko na panelu. Gdy maszyna rusza, ekran sam przechodzi do Lathe.

```
python3 kw/pi/server.py --h5 ws://nanoels.local:81      # potem Chromium: http://127.0.0.1:8080
python3 kw/pi/server.py --h5 demo                       # bez tokarki: symulator H5 w przeglądarce
```

Na laptopie wystarczy otworzyć `http://127.0.0.1:8080/?demo=1`.

## 1. Sieć: co działa bez czego

```
 [panel + Nextion + pot SPEED] ── H5 (ESP32) ──Ethernet W5500── Raspberry Pi ──Wi-Fi── internet
                                     │                              (opcjonalnie)
                              serwa X, Z, wrzeciono
```

| Co padło | Co dalej działa |
|---|---|
| internet | wszystko oprócz asystenta Claude. Lokalny model, jeśli pobrany, działa dalej. |
| Pi (wyłączone, zawieszone, kabel) | cała tokarka: Nextion, panel, pokrętło SPEED, tryby ELS, programy już wgrane do H5. Przytrzymane z Pi ruchy zatrzymują się po 3 s ciszy. |
| H5 | wrzeciono i osie stają, bo sterowanie idzie przez H5 (fail-safe). Ręczne toczenie bez H5 wymaga sprzętowego przełącznika ELS/BYPASS, który podaje pokrętło wprost na wejście analogowe serwa (propozycja do szafy). |

- H5 ↔ Pi: osobny kabel Ethernet, stały adres (np. H5 `192.168.50.2`, Pi `192.168.50.1` na `eth0`). Bez routera i bez internetu.
- Pi ↔ internet: Wi-Fi z warsztatu. Potrzebne tylko do asystenta Claude, pobrania modeli lokalnych i aktualizacji.
- H5 nie potrzebuje internetu nigdy.

## 2. Instalacja na Pi (Raspberry Pi OS Bookworm 64-bit)

```bash
sudo apt install -y chromium-browser unclutter zstd python3-venv
git clone -b kaz-els https://github.com/kazdy/nanoels ~/nanoels
```

Adres na kablu do H5 (NetworkManager):

```bash
sudo nmcli con add type ethernet ifname eth0 con-name els ipv4.method manual ipv4.addresses 192.168.50.1/24 ipv6.method disabled
```

Serwer jako usługa użytkownika (`~/.config/systemd/user/kw-els.service`):

```ini
[Unit]
Description=KW ELS app
After=network-online.target

[Service]
ExecStart=/usr/bin/python3 %h/nanoels/kw/pi/server.py --h5 ws://192.168.50.2:81 --media /media/%u
Restart=always

[Install]
WantedBy=default.target
```

```bash
systemctl --user enable --now kw-els
sudo loginctl enable-linger $USER
```

Kiosk (Wayland / labwc, `~/.config/labwc/autostart`):

```bash
chromium-browser --kiosk --noerrdialogs --disable-infobars --touch-events=enabled \
  --overscroll-history-navigation=0 --use-fake-ui-for-media-stream http://127.0.0.1:8080 &
```

`--use-fake-ui-for-media-stream` pozwala na mikrofon bez okienka z pytaniem. Jest potrzebny tylko do mowy.

Pendrive: Raspberry Pi OS montuje go sam w `/media/<user>/<nazwa>`. *Library → USB / CAM* pokazuje pliki
`.nc .ngc .gcode .gc .tap .txt .cnc` z pendrive'a i z wgranych przez przeglądarkę (`~/kw-programs/uploads`).

Dane: `~/kw-programs` (ustawienia, maszyna, narzędzia, programy; usunięte idą do `.trash`). Stary `tools.json` jest przy
pierwszym uruchomieniu przerabiany na nowy układ (imak / konik), a oryginał zostaje jako `tools.json.v1`.

## 3. Od rysunku do wióra

1. **Shape.** Lista operacji z lewej, rysunek w środku, kilka pól z prawej, reszta pod *MORE*. Wymiar na rysunku można dotknąć i wpisać.
   Toczenie i wytaczanie składa się ze stopni; przy każdym opcjonalnie fazka, promień albo stożek. Operacje konika (nakiełek, wiercenie,
   rozwiercanie, gwintownik, kieł) robi się ręką: program staje i podaje głębokość i obroty. Narzędzie napędzane ma trzy położenia:
   *From the front* (wzdłuż Z, w czoło), *From the side* (wzdłuż X, w walec) i *At an angle* (obrócone o 5–85°, X i Z jadą razem wzdłuż
   narzędzia: otwory olejowe, wkręty w stożku, fazowanie krawędzi).
2. **Check.** Ten sam G-code jedzie po modelu tokarki: szczęki, uchwyt, tarcza, konik, sama część, szybki ruch w materiał, cięcie przy
   stojącym wrzecionie i granice ustawione na maszynie (ZEROS & LIMITS). To model uproszczony: pierwszą sztukę puszczaj powoli.
3. **Send.** *WHOLE PART*: program sam włącza i wyłącza wrzeciono (M3 S, M5), staje przy każdej zmianie narzędzia i mówi, co zamocować
   i czego dotknąć. *CUT BY CUT*: ELS robi jedno cięcie naraz, między cięciami mierzysz.

### Jeszcze raz, z poprawką (`static/rerun.js`)

Wyszło 20,012 zamiast 20,000? W Lathe → Program dotknij operacji, wybierz wymiar i wpisz, co zmierzyłeś. Aplikacja buduje z oryginału mały
program (`shaft_op2`): bezpieczny dojazd, ta sama operacja albo tylko ostatnie przejście, przesunięte dokładnie o poprawkę. Oryginał zostaje.
Działa też dla programów z CAM. Zawsze chodzi o wymiar części: „Ø 0,012 mniejsze”, na zewnątrz i w otworze tak samo. Cały kontur przesuwa się
razem. Gwint można poprawić tylko w głąb i tylko wtedy, gdy część nie była ruszana w uchwycie, a ELS nie był wyłączany.
Granice: 0,5 mm naraz, powyżej 0,2 mm pytanie.

*Wear* w Tools (zużycie ostrza, Ø i Z) wchodzi do każdego programu przy wysyłaniu. Program, który już jest w ELS, się nie zmienia.

### Nowe narzędzie (Tools → ADD)

Pięć pytań z obrazkami: rodzaj, do czego, trzonek 10 / 12 / 16, narzędzie z biblioteki, płytka. Albo *I KNOW THE CODE*: wpisz oznaczenie
z oprawki lub pudełka (`SCLCR 1212F09`, `S10K-SCLCR06`, `CCMT 09T304`, `16ER AG60`, `MGEHR 1212-2`, `ISO 6 R 1212`, `DIN 4951`), a ekran powie,
co znaczy każda część. Dotknięcie płytki pokazuje tylko te, które pasują do gniazda; niepasujące do materiału są szare z powodem.
Biblioteka: 45 narzędzi i 156 płytek w `static/data/*-library.json`. Pliki robi `node kw/pi/static/data/make-library.mjs` z krótkich tabel
w tym samym skrypcie, razem ze źródłami (Sumitomo, Korloy, Tungaloy, Hoffmann, Wilke/FORMAT, Vargus). Czego nie było w katalogu, ma `assumed`
i na ekranie „check on the tool”. Noże lutowane ISO 1–10 to po polsku: prosty, wygięty, odsadzony naroży, szeroki, czołowy, boczny,
przecinak, wytaczak przelotowy, wytaczak do otworów nieprzelotowych, spiczasty.

### Narzędzie napędzane na sankach pionowych

Settings → Live tool → *height slide*. Wtedy otwory, wpusty i nacięcia mogą być poza osią, a ścięcia szersze niż frez (rzędami na kilku
wysokościach). Wysokość ustawia się ręką: program staje z tekstem „Set the height to +3.000”. ELS nie ma na to wolnego wyjścia silnika
(Z, X i C zajmują wszystkie trzy); w `gen.js` (`Path.height`) jest jedno miejsce, w które da się wstawić ruch.

Zasady, które warto znać:

- **Z noża do rowków to zawsze jego krawędź od strony uchwytu.** Dotknięcie czoła = Z 0, tak samo jak dla każdego innego narzędzia.
- Po każdej pauzie narzędzie wraca pojedynczymi osiami: X na zewnątrz, Z, X do środka (w otworze najpierw Z przed czoło).
- Przed gwintem wałek ma Ø mniejszą o 0,1 skoku (M16: 15,8), ta sama reguła na panelu, w Lathe i w Part.
- Ostry wierzchołek płytki (AG60, A60, szlifowana) tnie gwint głębiej niż płytka pełnozarysowa. Rodzaj wybiera się raz w Tools.
- Podcięcie pod gwint metryczny ma wymiary z DIN 76 forma A (przepisane z dwóch zgodnych źródeł, norma nie była otwierana).
- Założenia do zmierzenia u siebie (Settings): wysunięcie pinoli 75 mm, kieł obrotowy Ø44, moment wrzeciona 4,8 Nm.

Pauza w programie to dwie linie: znacznik dla ekranu i tekst dla człowieka. Opis znaczników: początek `static/stock.js`.

```
(@pause tool id=T3 kind=groove op=3 w=2 off=0)
M0 (Mount T3: grooving 2 mm. Touch the Ø, touch the face with the chuck side of the blade, then START)
```

## 4. Asystent Claude (online)

Potrzebne: `pip install anthropic` (w systemie albo w venv) i jedna z dwóch opcji:

1. **Logowanie na Pi** (zalecane): `ant auth login --no-browser` w terminalu Pi. Potrzebne jest konto **Claude Console**, które jest osobne od claude.ai, a koszty idą na to konto. Klucz nie jest potrzebny.
2. **Klucz API**: *Settings → Assistant → Set the key*. Klucz zostaje tylko na Pi (`~/kw-programs/config.json`), a przeglądarka widzi wyłącznie „ustawiony / nie”.

Konto claude.ai (Pro/Max) samo w sobie nie daje dostępu do API.

Asystent zna ustawienia tokarki, narzędzia, operacje, materiały i ograniczenia. Potrafi:

- dobrać obroty i posuw;
- zaproponować narzędzie;
- dopisać narzędzie do imaka albo konika (wartości dojazdu nie zmienia nigdy);
- ułożyć część i otworzyć ją w Part. Zapisanej części nie zastąpi bez zgody.

Wysłanie programu do ELS wymaga potwierdzenia na ekranie. Ruchu nie wykonuje nigdy.

Model: `claude-opus-5-5` z adaptacyjnym myśleniem. Gdy model odmówi, włącza się zapasowy model po stronie serwera Anthropic.

## 5. Lokalne AI (offline, opcjonalne)

*Settings → Assistant → Offline assistant.* Nic się nie pobiera, dopóki nie klikniesz **Download**, i nic nie działa, dopóki nie włączysz **On**.

| Część | Do wyboru | Rozmiar |
|---|---|---|
| Model językowy (Ollama) | Qwen 2.5 1.5B, Llama 3.2 1B, Qwen 2.5 3B, Llama 3.2 3B | 1–2 GB |
| Mowa → tekst (faster-whisper, int8) | tiny, base, small | 80–500 MB |
| Głos (Piper) | EN Lessac, EN-GB Alan, PL Gosia, PL Darkman | 70 MB |

Wszystko ląduje w `~/kw-ai` (bez sudo). *Remove* kasuje pliki.

Żeby nie zabić Pi:

- niski priorytet (`nice 15`) i, gdy jest dostępny, `systemd-run --user --scope` z `CPUQuota` i `MemoryMax`;
- model językowy dostaje najwyżej 3 rdzenie, mowa 2;
- jeden model naraz; po 5 min bezczynności model jest wyładowany z RAM;
- przed pobraniem i startem sprawdzane są wolny RAM i wolne miejsce na karcie;
- przy ≥ 80 °C prośby są odrzucane;
- opcja „Pause local AI while the ELS runs a program”.

Pi 5 8 GB: model 3B (~3–5 słów/s) mieści się obok aplikacji, razem ok. 5 GB. Pi 4 GB: tylko 1–1.5B.
Wymagane są aktywne chłodzenie i zasilacz 27 W.

Lokalny model odpowiada na krótkie pytania (obroty, narzędzia, „co to znaczy”) i ma okrojony zestaw narzędzi.
Budowanie programów zostaje dla Claude.

Mowa: przytrzymaj przycisk mikrofonu w szufladzie asystenta. *Voice on* czyta odpowiedzi na głos.

## 6. Testy (laptop, bez sprzętu)

```bash
node kw/pi/test/gen.test.mjs        # G-code z Part, dane skrawania, gwinty, DIN 76, teksty pauz
node kw/pi/test/cam.test.mjs        # import z CAM (Fusion/Fanuc, LinuxCNC)
node kw/pi/test/stock.test.mjs      # model materiału, czytanie programu do rysunku na żywo
node kw/pi/test/rerun.test.mjs      # operacja jeszcze raz z poprawką, zużycie narzędzi: przesuwa się dokładnie ta powierzchnia
node kw/pi/test/toollib.test.mjs    # biblioteka narzędzi i płytek, czytanie oznaczeń, gniazda, kształty
node kw/pi/test/dryrun.test.mjs     # Check: gotowe części bez kolizji, celowe błędy i granice wykryte
python3 kw/pi/test/tools_test.py    # przeróbka starego tools.json, zapis bez cichego nadpisywania
node kw/pi/test/shots.mjs <adres> <folder> kw/pi/test/part.json     # Part, Library, Tools, Settings: nic nie ucięte, przyciski dość duże
sh kw/sim/run.sh && node kw/pi/test/nextion.test.mjs   # Nextion w makiecie = ten sam rysunek co z firmware
node kw/pi/test/shots.mjs <adres> <folder> kw/pi/test/layout.json   # nic nie wychodzi poza ekran (wszystkie kroki i ekrany)
node kw/pi/test/shots.mjs <adres> <folder> kw/pi/test/guide.json    # operator robi całą część tylko joystickiem i START
node kw/pi/test/ws.test.mjs         # aplikacja ↔ udawany H5 po prawdziwym WebSocket
python3 kw/pi/test/agent_test.py    # pętla asystenta na udawanym kliencie (bez płatnych wywołań)
python3 kw/pi/test/local_test.py    # lokalne AI na udawanym Ollama
node kw/pi/test/shots.mjs http://127.0.0.1:8080 /tmp/shots   # przejście po wszystkich ekranach w Chrome bez okna
```

Udawany H5 do ręcznych prób: `node kw/pi/test/ws_h5.mjs 8181`, potem `server.py --h5 ws://127.0.0.1:8181`.
W terminalu udawanego H5 wpisz `start`, `stop`, `estop`, `pot 0.7` itd., czyli to, co na maszynie robi się ręką.

## 7. Pliki

| Plik | Co robi |
|---|---|
| `server.py` | serwer HTTP (stdlib): ustawienia, programy, USB, upload, asystent (SSE), lokalne AI, mowa |
| `agent.py` | pętla asystenta (Messages API, narzędzia serwera i ekranu) |
| `localai.py`, `localai_worker.py` | instalacja i uruchamianie modeli lokalnych z limitami |
| `static/els.js` | klient protokołu v2 (WebSocket do H5 albo symulator) |
| `static/h5sim.js` | symulator H5 (demo, makieta, testy) |
| `static/gen.js`, `cutting.js`, `templates.js` | część → G-code, dane skrawania, gotowe części |
| `static/stock.js` | model materiału, czytanie dowolnego programu (`readProgram`, `Player`), znaczniki pauz, wspólny zegar |
| `static/rerun.js` | operacje programu i ich wymiary, mały program z poprawką, zużycie narzędzi przy wysyłaniu |
| `static/toollib.js`, `toolgeo.js` | biblioteka: oznaczenia, gniazda i płytki, z biblioteki do moich narzędzi / prawdziwe kształty do rysunków |
| `static/angle2d.js` | narzędzie napędzane pod kątem i jego wysokość na rysunkach 2D |
| `static/dryrun.js`, `machine3d.js` | kolizje i granice, model 3D tokarki |
| `static/cam.js` | import z CAM: co zmienione, co usunięte, co blokuje |
| `static/draw.js`, `tooldraw.js` | rysunek części z wymiarami, kształty narzędzi |
| `static/views/lathe.js`, `views/lathe/*.js` | Lathe |
| `static/views/part.js`, `create.js`, `dryrun.js` | Part: ramka i Send, Shape, Check |
| `static/views/library.js`, `import.js`, `tools.js`, `toolwizard.js`, `machine.js`, `assist.js` | Library, USB / CAM, Tools, Settings, asystent |
| `static/part.css`, `app.css` | wygląd Part, Library, Tools, Settings / wygląd reszty |
| `static/data/*.json` | operacje, materiały, domyślna maszyna i narzędzia, biblioteka narzędzi i płytek (`make-library.mjs`) |
