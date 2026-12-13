#!/bin/bash
# Freeze the SECOND Chrome a plain .html export launches (the CSS-prune browser) and time the export.
cd /home/user/lattice
D=$(mktemp -d); mkdir $D/deck $D/out; printf '# T\n\n![a](sample:photo-pano.jpg)\n' > $D/deck/d.md
s=$(date +%s)
node lattice.js $D/deck/d.md -o $D/out/x.html & P=$!
seen=""; frozen=""
while kill -0 $P 2>/dev/null; do
  for c in $(pgrep -P $P -f chrome-linux64/chrome); do
    case " $seen " in *" $c "*) ;; *) seen="$seen $c";;
    esac
  done
  n=$(echo $seen | wc -w)
  if [ -z "$frozen" ] && [ "$n" -ge 2 ]; then c2=$(echo $seen | awk '{print $2}'); sleep ${FREEZE_DELAY:-0.3}; pkill -STOP -g $(ps -o pgid= $c2 | tr -d ' ') 2>/dev/null || kill -STOP $c2; frozen=$c2; echo "froze $c2 at $(( $(date +%s)-s ))s"; fi
  if [ $(( $(date +%s)-s )) -gt ${LIMIT:-300} ]; then echo "STILL RUNNING at ${LIMIT:-300}s"; kill -CONT $frozen; kill $P; break; fi
  sleep 0.1
done
wait $P; echo "exit $? after $(( $(date +%s)-s ))s"
