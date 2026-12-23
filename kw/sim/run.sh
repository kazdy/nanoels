#!/bin/sh
# Kompiluje KW UI na komputerze, sprawdza zachowanie, zapisuje komendy Nextion i rysuje PNG do kw/sim/out.
# Ekrany z tego przebiegu wymienia out/list.txt (starsze pliki w out sa pomijane).
# Wymaga: c++ (clang/gcc), python3 z Pillow (pip install pillow; inny python: PYTHON=...).
set -e
cd "$(dirname "$0")"
mkdir -p out
c++ -std=c++17 -Wall -Wextra -O1 -o out/sim sim_main.cpp ../../h5/kw_ui.cpp
ok=0
./out/sim out || ok=1
${PYTHON:-python3} render.py out
exit $ok
