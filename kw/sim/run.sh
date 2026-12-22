#!/bin/sh
# Kompiluje KW UI na komputerze, zapisuje komendy Nextion i rysuje PNG do kw/sim/out.
# Wymaga: c++ (clang/gcc), python3 z Pillow (pip install pillow).
set -e
cd "$(dirname "$0")"
mkdir -p out
c++ -std=c++17 -Wall -Wextra -O1 -o out/sim sim_main.cpp ../../h5/kw_ui.cpp
./out/sim out
${PYTHON:-python3} render.py out
