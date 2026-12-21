#!/bin/sh
# Tests the game in chess/ with the PodBox SDK in .podbox/ (CLAUDE.md says
# how to fetch it; pbgvm needs `sh host/build.sh` there once). From the
# repository's root:
#
#   sh test/run.sh engine          perft with key checks, tactics, a
#                                  self-play game, pondering
#   sh test/run.sh robot [level]   the cart played by a robot -- random
#                                  moves with take-backs, or with a level
#                                  (0 to 7) the engine itself -- checking
#                                  after every turn that the board shown is
#                                  the board played
#
# Each test is built as a cart of its own in test/build/.
set -e
cd "$(dirname "$0")/.."
SDK=.podbox/arcade/sdk
[ -f "$SDK/pbgc.js" ] || { echo "no SDK in .podbox: see CLAUDE.md"; exit 1; }
VM="$SDK/host/pbgvm"
[ -x "$VM" ] || [ -x "$VM.exe" ] || { echo "no pbgvm: run sh host/build.sh in $SDK"; exit 1; }

case "$1" in
engine)
    B=test/build/engine
    rm -rf "$B"; mkdir -p "$B"
    cp chess/chess.js chess/book.js test/engine/main.js test/engine/cart.json "$B"
    node "$SDK/pbgc.js" build "$B" -o test/build/engine.pbg >/dev/null
    "$VM" test/build/engine.pbg --ticks 3000000 | grep -vE "^(tick|ply|game:|hit|miss)"
    ;;
robot)
    B=test/build/robot
    rm -rf "$B"; mkdir -p "$B"
    cp -r chess/. "$B"
    sed -i 's/"id": "[0-9a-f]*"/"id": "d822059f594f8b39"/' "$B/cart.json"
    ROBOTLEVEL=${2:--1} python - "$B" <<'PY'
import os, sys
b = sys.argv[1]
s = open(os.path.join(b, "main.js")).read()
for old, new in [
    ("function playerinput() {", "function playerinput_real() {"),
    ("    else if (state == OVER && btnp(4)) newgame();",
     "    else if (state == OVER && ++robotwait > 30) {\n        robotwait = 0;\n"
     "        printh(\"over \" + why + \" \" + outcome + \" plies \" + nsan);\n"
     "        newgame();\n    }"),
    ("function beginturn() {", "function beginturn() {\n    robotcheck();"),
]:
    assert old in s, "main.js has changed: update test/run.sh at: " + old
    s = s.replace(old, new)
s += open("test/robot/robot.txt").read().replace(
    "var ROBOTLEVEL = -1;", "var ROBOTLEVEL = %s;" % os.environ["ROBOTLEVEL"])
open(os.path.join(b, "main.js"), "w", newline="\n").write(s)
PY
    node "$SDK/pbgc.js" build "$B" -o test/build/robot.pbg >/dev/null
    "$VM" test/build/robot.pbg --ticks "${TICKS:-200000}" --opt "0:0:0" > test/build/robot.txt 2>&1 || true
    echo "games: $(grep -c '^over' test/build/robot.txt)"
    grep '^over' test/build/robot.txt | cut -d' ' -f2- | sed 's/ plies.*//' | sort | uniq -c
    if grep -E "BAD|:[0-9]+:" test/build/robot.txt; then exit 1; fi
    echo "no errors"
    ;;
*)
    echo "usage: sh test/run.sh engine | robot [level]"; exit 1
    ;;
esac
