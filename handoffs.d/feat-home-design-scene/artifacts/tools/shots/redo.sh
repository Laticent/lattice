#!/bin/bash
S=/tmp/claude-0/s/295132634508/scratchpad/s2; F=/tmp/claude-0/s/295132634508/scratchpad/s2/shots-f; K=/tmp/claude-0/s/295132634508/scratchpad/s2/shotkit
export CHROME_PATH=${CHROME_PATH:-/opt/pw-browsers/chromium}
echo "start $(date -u +%H:%M:%SZ)" > $F/status2.log
step() { n=$1; shift; "$@" > $F/$n.log 2>&1; echo "$n exit=$? $(tail -1 $F/$n.log | cut -c1-140)" >> $F/status2.log; }
step new node $S/shoot-s2.mjs http://localhost:4321/ $F/new new 2 cuoio --layouts
step today node $S/shoot-s2.mjs http://localhost:4323/ $F/today today 2 cuoio
step states node $K/states.mjs http://localhost:4321/ $F/states
step narrow node $K/narrow.mjs $F/narrow
echo "DONE $(date -u +%H:%M:%SZ)" >> $F/status2.log
