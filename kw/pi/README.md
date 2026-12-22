# KW ELS: aplikacja na Raspberry Pi

Ekran 7" (1280×720) na ramieniu tokarki. Grafika na żywo, prowadzenie po DRO, kreator części, gotowe programy,
import G-code z CAM, magazyn narzędzi, asystent (Claude albo mały model lokalny). Cały interfejs jest po angielsku.

Aplikacja **nigdy nie rusza maszyną sama**. Przygotowuje programy, cele prowadzenia i ustawienia, a ELS (H5) decyduje,
co wolno. START jest tylko na maszynie.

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
| H5 | wrzeciono i osie stają, bo sterowanie idzie przez H5 (fail-safe). Ręczne toczenie bez H5 wymaga sprzętowego przełącznika ELS/MANUAL, który podaje pokrętło wprost na wejście analogowe serwa (propozycja do szafy). |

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

Pendrive: Raspberry Pi OS montuje go sam w `/media/<user>/<nazwa>`. Zakładka **Import** pokazuje pliki
`.nc .ngc .gcode .gc .tap .txt .cnc` z pendrive'a i z wgranych przez przeglądarkę (`~/kw-programs/uploads`).

Dane: `~/kw-programs` (ustawienia, maszyna, narzędzia, programy; usunięte idą do `.trash`).

## 3. Asystent Claude (online)

Potrzebne: `pip install anthropic` (w systemie albo w venv) i jedna z dwóch opcji:

1. **Logowanie na Pi** (zalecane): `ant auth login --no-browser` w terminalu Pi. Potrzebne jest konto **Claude Console**, które jest osobne od claude.ai, a koszty idą na to konto. Klucz nie jest potrzebny.
2. **Klucz API**: *Machine → Set API key*. Klucz zostaje tylko na Pi (`~/kw-programs/config.json`), a przeglądarka widzi wyłącznie „ustawiony / nie”.

Konto claude.ai (Pro/Max) samo w sobie nie daje dostępu do API.

Asystent zna konfigurację tokarki, magazyn narzędzi, materiały i ograniczenia. Potrafi:

- dobrać obroty i posuw;
- zaproponować narzędzie;
- dopisać narzędzie do magazynu;
- zbudować program w kreatorze i pokazać podgląd.

Wysłanie programu do ELS wymaga potwierdzenia na ekranie. Ruchu nie wykonuje nigdy.

Model: `claude-opus-5-5` z adaptacyjnym myśleniem. Gdy model odmówi, włącza się zapasowy model po stronie serwera Anthropic.

## 4. Lokalne AI (offline, opcjonalne)

*Machine → Local AI on this Pi.* Nic się nie pobiera, dopóki nie klikniesz **Download**, i nic nie działa, dopóki nie włączysz **On**.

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

## 5. Testy (laptop, bez sprzętu)

```bash
node kw/pi/test/gen.test.mjs        # generator G-code z kreatora, plan prowadzenia, dane skrawania
node kw/pi/test/cam.test.mjs        # import z CAM (Fusion/Fanuc, LinuxCNC)
node kw/pi/test/stock.test.mjs      # model materiału (symulacja, live tool)
node kw/pi/test/dryrun.test.mjs     # Dry run: gotowe programy bez kolizji, celowe błędy wykryte
sh kw/sim/run.sh && node kw/pi/test/nextion.test.mjs   # Nextion w makiecie = ten sam rysunek co z firmware
node kw/pi/test/shots.mjs <adres> <folder> kw/pi/test/layout.json   # nic nie wychodzi poza ekran (wszystkie kroki i ekrany)
node kw/pi/test/shots.mjs <adres> <folder> kw/pi/test/guide.json    # operator robi całą część tylko joystickiem i START
node kw/pi/test/ws.test.mjs         # aplikacja ↔ udawany H5 po prawdziwym WebSocket
python3 kw/pi/test/agent_test.py    # pętla asystenta na udawanym kliencie (bez płatnych wywołań)
python3 kw/pi/test/local_test.py    # lokalne AI na udawanym Ollama
node kw/pi/test/shots.mjs http://127.0.0.1:8080 /tmp/shots   # przejście po ekranach w Chrome bez okna
```

Udawany H5 do ręcznych prób: `node kw/pi/test/ws_h5.mjs 8181`, potem `server.py --h5 ws://127.0.0.1:8181`.
W terminalu udawanego H5 wpisz `start`, `stop`, `estop`, `pot 0.7` itd., czyli to, co na maszynie robi się ręką.

## 6. Pliki

| Plik | Co robi |
|---|---|
| `server.py` | serwer HTTP (stdlib): ustawienia, programy, USB, upload, asystent (SSE), lokalne AI, mowa |
| `agent.py` | pętla asystenta (Messages API, narzędzia serwera i ekranu) |
| `localai.py`, `localai_worker.py` | instalacja i uruchamianie modeli lokalnych z limitami |
| `static/els.js` | klient protokołu v2 (WebSocket do H5 albo symulator) |
| `static/h5sim.js` | symulator H5 (demo, makieta, testy) |
| `static/dryrun.js`, `machine3d.js`, `views/dryrun.js` | Dry run: kolizje, model 3D tokarki, ekran |
| `static/gen.js`, `cutting.js`, `cam.js`, `stock.js` | kreator → G-code, dane skrawania, import CAM, model materiału |
| `static/views/*.js` | ekrany: Run, Create, Programs, Import, Tools, Machine, asystent |
| `static/data/*.json` | operacje, materiały, domyślna maszyna i narzędzia |
