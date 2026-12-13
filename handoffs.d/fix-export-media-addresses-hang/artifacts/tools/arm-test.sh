#!/bin/bash
# Run the test file and SIGSTOP the process group of the 2nd Chrome it starts (the first export's CSS-prune browser).
cd /home/user/lattice
s=$(date +%s)
node --test test/unit/cli/export-media-addresses.test.js > /tmp/claude-0/s/495252350371/scratchpad/arm.out 2>&1 & P=$!
seen=""; frozen=""
while kill -0 $P 2>/dev/null; do
  for c in $(pgrep -f 'chrome-linux64/chrome .*--remote-debugging' ); do
    pg=$(ps -o pgid= $c | tr -d ' '); [ "$pg" = "$c" ] || continue
    case " $seen " in *" $c "*) ;; *) seen="$seen $c";; esac
  done
  if [ -z "$frozen" ] && [ $(echo $seen | wc -w) -ge 2 ]; then c2=$(echo $seen | awk '{print $2}'); sleep 0.3; kill -STOP -$c2; frozen=$c2; echo "froze group $c2 at $(( $(date +%s)-s ))s"; fi
  sleep 0.1
done
wait $P; echo "exit $? after $(( $(date +%s)-s ))s"
[ -n "$frozen" ] && { kill -CONT -$frozen; kill -9 -$frozen; } 2>/dev/null
