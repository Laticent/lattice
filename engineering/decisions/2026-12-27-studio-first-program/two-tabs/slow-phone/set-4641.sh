#!/bin/bash
# q41.sh <out> : #4641's head (fix6) beside main (main7), desktop, Chromium and WebKit; one phone-size control
cd /home/user/feybon/.scratch/p9/run/f; export O=/home/user/feybon/.scratch/p9/$1; mkdir -p $O
node arms-server.mjs 40 ../../arms/main7:4610:1 ../../arms/fix6:4611:1 >/dev/null 2>&1 & S=$!; node arms-server.mjs 500 ../../arms/main7:4612:1 ../../arms/fix6:4613:1 >/dev/null 2>&1 & S2=$!; sleep 1
J=(); add(){ local n=$1; shift; for i in $(seq 0 $((n-1))); do J+=("$i $*"); done; }
# runs name browser size arm port kind end wait settle pause cpu store
for b in chromium webkit; do for a in "main7 4610" "fix6 4611"; do
add 10 order-nostop $b desktop $a switch order 0 0 off 100 0; add 10 order-stop $b desktop $a switch order 0 6000 100 100 0; add 10 same $b desktop $a switch same 0 0 off 100 0
add 10 close-0 $b desktop $a switch close 0 0 off 100 0; add 10 close-1000 $b desktop $a switch close 1000 0 off 100 0; add 10 back-1000 $b desktop $a switch back 1000 0 100 60 150; add 10 killed-0 $b desktop $a switch killed 0 0 100 100 0; done
for a in "main7 4612" "fix6 4613"; do add 10 three-slow $b desktop $a three x 0 0 off 60 150; add 10 three-paused $b desktop $a three x 0 0 100,300,600,1000,2000 60 150; done; done
for a in "main7 4612" "fix6 4613"; do add 10 phone-three-slow webkit phone $a three x 0 0 off 60 150; done
printf '%s\n' "${J[@]}" | sort -n -s > $O/jobs.txt
one(){ read -r i n b size a port kind end wait settle pause cpu store <<< "$1"; [ $pause = off ] && pause=; ARM=$a PORT=$port BROWSER=$b SIZE=$size KIND=$kind END=$end WAIT=$wait SETTLE=$settle START=$i PAUSE=$pause CPU=$cpu STORE=$store timeout 620 node tabs-desktop.mjs >> $O/$n.$b.$a.txt 2>>$O/err.txt; }
export -f one; xargs -a $O/jobs.txt -d '\n' -P ${PAR:-4} -I{} bash -c 'one "{}"'
kill $S $S2; touch $O/all.done
