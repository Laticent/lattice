S=/tmp/claude-0/s/238973721128/scratchpad; cd $S; mkdir -p timings/last; T=timings/last; M=4431; N=4445
wk(){ timeout 900 node wkm/tools/webkit-memory/run.mjs "https://localhost:$2/studio/?tier=lite" wkm/$4 "$3" --size 1440x900 --set 'feybon-studio-settings={"posture":"craft","editMode":"source"}' --set 'feybon-studio-settings-tier="advanced"' > $T/$1.log 2>&1; }
chk(){ timeout 300 node check.mjs $1 $M:dist-before $N:dist-prod > $T/check-$1-$2.log 2>&1 || { cat $T/check-$1-$2.log; echo "STOPPED before $2"; exit 1; }; tail -1 $T/check-$1-$2.log; }
A=ready,warn,ten,warn,ten,warn,ten,ten,warn; B=ready,warn,ten,warn,ten,warn
chk firefox memory; echo "foundry $(date -u +%T)"; for x in $M $N; do timeout 300 node foundry.mjs $x > $T/foundry-$x.log 2>&1 & done; wait; grep -h "tab private" $T/foundry-*.log | cut -d'|' -f1
echo "firefox ten $(date -u +%T)"; for r in 1 2 3; do for d in dist-before dist-prod; do timeout 900 node alone.mjs firefox $S/$d 4 > $T/ff-$d-$r.log 2>&1 & done; [ $r = 2 ] && wait; done; wait
echo "firefox all $(date -u +%T)"; for d in dist-before dist-prod; do timeout 560 node all.mjs firefox $S/$d 2 > $T/ffall-$d.log 2>&1 & done; wait
for f in $T/ff-*.log $T/ffall-*.log; do echo "$(basename $f) $(grep 'after cleanup' $f | sed -E 's/.*(browser [0-9]+ tab|firefox [^ ]+) [^ ]* ?([0-9]+).*/\2/' | tr '\n' ' ')"; done
chk webkit memory; echo "webkit $(date -u +%T)"; for r in 1 2 3; do wk wk-new-$r $N $A steps.js & done; wait; wk wkall-main $M $B steps-all.js & wk wkall-new $N $B steps-all.js & wk wk-main-1 $M $A steps.js & wait
E80=ready,warn,ten,ten,ten,ten,warn,ten,ten,ten,ten,warn; wk wk80-main $M $E80 steps.js & wk wk80-new $N $E80 steps.js & wait
for f in $T/wk*.log; do echo "$(basename $f) $(grep "^warn" $f | awk '{printf "%s ",$5}')"; done
chk chromium memory; echo "chromium mem $(date -u +%T)"; node browsers.mjs chromium 3 $M,$N mem 2>&1 | grep SUM
sleep 10; for e in chromium firefox webkit; do chk $e timing; sleep 5; echo "$e $(date -u +%T)"; node browsers.mjs $e 7 $M,$N > $T/t-$e.log 2>&1; grep SUM $T/t-$e.log; done
chk webkit laguna; sleep 5; echo "laguna $(date -u +%T)"; BURSTS=5 node level-laguna.mjs webkit 10 $M,$N > $T/laguna-wk.log 2>&1; tail -8 $T/laguna-wk.log
echo "LASTDONE $(date -u +%T)"
