#!/bin/bash
# Every browser arm in one Playwright run; writes summary.txt. ONLY=a,b picks arms. OUTNAME names the summary.
D=/tmp/claude-0/s/295132634508/scratchpad/s2/mut3; N=${OUTNAME:-summary}
cd /home/user/feybon-s2/docs || exit 1
export E2E_RECORD=off PLAYWRIGHT_JSON_OUTPUT_NAME=$D/$N.json
rm -f $D/applied.log $D/$N.txt
node $D/make3.mjs > $D/make.log 2>&1 || { echo "DONE make failed" > $D/$N.txt; exit 1; }
P=$(node -e 'const p=require(process.argv[1]);console.log([...new Set(p.flatMap(x=>x.projects))].map(x=>"--project="+x).join(" "))' $D/plan.json)
echo "start $(date -u +%H:%M:%SZ) $P" > $D/$N.status
npx playwright test e2e/tmp-mutant- $P --workers=${W:-4} --reporter=json > $D/$N.out 2>&1
rm -f e2e/tmp-mutant-*.spec.ts
python3 $D/read.py $N > $D/$N.txt 2>&1
echo "DONE $(date -u +%H:%M:%SZ)" >> $D/$N.status
