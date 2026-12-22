#!/bin/sh
# TAPER cycle test on the real modeTurn() of h5.ino
cd "$(dirname "$0")" && mkdir -p out
awk '/^void modeTurn\(/{p=1} p{print} p&&/^}/{exit}' ../../h5/h5.ino > out/modeturn.inc
c++ -std=c++17 -O2 -Wno-unused -I out -o out/taper_test taper_test.cpp && out/taper_test
