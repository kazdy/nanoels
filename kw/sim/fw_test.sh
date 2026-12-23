#!/bin/sh
# Runs the whole firmware (h5.ino + kw_glue.h + kw_ui.cpp + kw_io + kw_spindle) on this computer and plays fw_scenarios.txt.
#   sh kw/sim/fw_test.sh            all scenarios, then again with random task switches (races)
#   sh kw/sim/fw_test.sh NAME       only scenarios whose title contains NAME, with every state printed
# kw/pi/test/fw.test.mjs plays the same file on h5sim.js and compares.
set -e
cd "$(dirname "$0")"
mkdir -p out/inc
for h in FS LittleFS WiFi WebServer Update WebSocketsServer Preferences PS2KeyAdvanced SPI driver/pulse_cnt soc/soc; do mkdir -p "out/inc/$(dirname $h)"; : > "out/inc/$h.h"; done
# what the Arduino builder does: prototypes of all functions before the first one
awk '/^[A-Za-z][A-Za-z0-9_*<> ]* \*?[A-Za-z0-9_]+\(.*\) \{$/ && !/^(struct|enum|class|static|else|if|for|while|switch)/ { l=$0; sub(/ \{$/, ";", l); gsub(/ *= *[^,)]+/, "", l); gsub(/IRAM_ATTR /, "", l); print l }' ../../h5/h5.ino > out/proto.inc
awk '/rawliteral\(/{ if (!skip) { print "const char indexhtml[] = \"\";"; skip=1 } } !skip{ if (!done && /^bool joystickAxisEnabled\(/) { print "#include \"proto.inc\""; print "#line " NR " \"h5.ino\""; done=1 } print } /^\)rawliteral";/{ skip=0; print "#line " NR+1 " \"h5.ino\"" }' ../../h5/h5.ino > out/h5_host.inc
printf '#define FW_ONLY_LONG\n#include "../fw_stubs.h"\n#define long int\n#include "../../../h5/kw_ui.cpp"\n' > out/kwui_host.cpp
for f in out/proto.inc out/h5_host.inc; do sed "s/^void appendConfigLine(String\* response, const char\* name, int value)/void appendConfigLine(String* response, const char* name, short value)/" $f > $f.t && mv $f.t $f; done   # long = int here
F="-std=c++17 -O2 -w -funsigned-char -I out/inc -I out -I ../../h5"
c++ $F -c -o out/kwui_host.o out/kwui_host.cpp
c++ $F -o out/fw_test fw_test.cpp out/kwui_host.o ../../h5/kw_io.cpp ../../h5/kw_spindle.cpp
[ "$FW_BUILD_ONLY" ] || { [ "$1" ] && out/fw_test fw_scenarios.txt -v -k "$1"; } || { [ -z "$1" ] && out/fw_test fw_scenarios.txt && out/fw_test fw_scenarios.txt --fuzz ${FW_FUZZ:-8}; }
