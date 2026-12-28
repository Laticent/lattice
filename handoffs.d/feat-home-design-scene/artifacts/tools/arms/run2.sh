#!/bin/bash
# Run every arm's copy of its spec on the arm's projects, then delete the copies.
D=/tmp/claude-0/s/295132634508/scratchpad/s2/mut2
cd /home/user/feybon-s2/docs || exit 1
export E2E_RECORD=off
rm -f $D/applied.log $D/status.log $D/m*.log $D/n*.log
node $D/make2.mjs > $D/make.log 2>&1 || { echo "make failed" > $D/status.log; exit 1; }
echo "start $(date -u +%H:%M:%SZ)" > $D/status.log
while IFS=$'\t' read -r n projects want; do
  f=e2e/tmp-mutant-$n.spec.ts; [ -f "$f" ] || continue
  P=""; for p in ${projects//,/ }; do P="$P --project=$p"; done
  npx playwright test $f $P --reporter=list > $D/$n.log 2>&1; x=$?
  clean=$(sed 's/\x1b\[[0-9;]*m//g' $D/$n.log)
  per=""; for p in ${projects//,/ }; do per="$per $p:$(echo "$clean" | grep -cE "^\s+✘\s+[0-9]+ \[$p\]")f/$(echo "$clean" | grep -cE "^\s+✓\s+[0-9]+ \[$p\]")p"; done
  echo "$n exit=$x$per" >> $D/status.log
done < $D/list.tsv
rm -f e2e/tmp-mutant-*.spec.ts
echo "DONE $(date -u +%H:%M:%SZ)" >> $D/status.log
