#!/bin/bash
# The pictures of build12, two scripts at a time; status in shots-g/status.log.
S=/tmp/claude-0/s/295132634508/scratchpad/s2; F=$S/shots-g; K=$S/shotkit; B=http://localhost:4321/; M=http://localhost:4323/
export CHROME_PATH=${CHROME_PATH:-/opt/pw-browsers/chromium}
echo "start $(date -u +%H:%M:%SZ)" > $F/status.log
step() { n=$1; shift; timeout 280 "$@" > $F/$n.log 2>&1; echo "$n exit=$? $(tail -1 $F/$n.log | cut -c1-140)" >> $F/status.log; }
(step new-1440 node $S/shoot-s2.mjs $B $F/new new 2 cuoio --layouts --widths=1440; step new-820 node $S/shoot-s2.mjs $B $F/new new 2 cuoio --layouts --widths=820; step new-390 node $S/shoot-s2.mjs $B $F/new new 2 cuoio --layouts --widths=390; step today node $S/shoot-s2.mjs $M $F/today today 2 cuoio) &
(step states node $K/states2.mjs $B $F/states) &
wait
echo "DONE $(date -u +%H:%M:%SZ)" >> $F/status.log
