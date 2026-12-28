#!/bin/bash
# The final pictures of build9, one batch after another; status in shots-f/status.log.
S=/tmp/claude-0/s/295132634508/scratchpad/s2; F=/tmp/claude-0/s/295132634508/scratchpad/s2/shots-f; K=$S/shotkit
export CHROME_PATH=${CHROME_PATH:-/opt/pw-browsers/chromium}
echo "start $(date -u +%H:%M:%SZ)" > $F/status.log
step() { n=$1; shift; "$@" > $F/$n.log 2>&1; echo "$n exit=$? $(tail -1 $F/$n.log | cut -c1-140)" >> $F/status.log; }
step new node $S/shoot-s2.mjs http://localhost:4321/ $F/new new 2 cuoio --layouts
step today node $S/shoot-s2.mjs http://localhost:4323/ $F/today today 2 cuoio
step states node $K/states.mjs http://localhost:4321/ $F/states
step palettes node $K/palettes.mjs http://localhost:4321/ $F/palettes
step narrow node $K/narrow.mjs $F/narrow
step ring node $K/ring.mjs
step others node $K/others.mjs $F/others
step compare $K/others-compare.sh $F/others
step hero node $S/hero-same.cjs /home/user/feybon-main/docs/dist/index.html /home/user/feybon-s2/docs/dist/index.html
step contrast node $S/probe/contrast.mjs
echo "DONE $(date -u +%H:%M:%SZ)" >> $F/status.log
