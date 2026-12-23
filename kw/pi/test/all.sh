#!/bin/sh
# everything in one command: the *.test.mjs files (model, firmware, shapes ...), then the browser tests (Playwright). Short output; exit 1 when something is wrong.
# first time: (cd kw/pi/test && npm install)     FULL=1 = every state of every bar case, SHEETS=all = a picture of every state
cd "$(dirname "$0")" || exit 1
bad=0
for f in *.test.mjs; do
  out=$(node "$f" 2>&1) && echo "ok   $f: $(echo "$out" | grep -v -i warning | tail -1 | cut -c1-90)" || { echo "FAIL $f"; echo "$out" | grep -v -i warning | tail -6 | cut -c1-200; bad=1; }
done
[ -d node_modules ] || npm install --silent --no-audit --no-fund >/dev/null 2>&1
npx playwright test || bad=1
exit $bad
