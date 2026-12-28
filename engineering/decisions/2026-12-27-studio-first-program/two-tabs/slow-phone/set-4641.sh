#!/bin/bash
# q41b.sh <out> : #4641 (fix7, afa4c90ff) beside main (main7, 534d56f31); one case at a time, both sides, both browsers
cd /home/user/feybon; if [ ! -d .scratch/p9/arms/fix7 ]; then git switch -q --detach refs/p9/4641b && npm run build > .scratch/p9/b-fix7.log 2>&1 && bash .scratch/p9/arm.sh fix7 > .scratch/p9/a-fix7.log 2>&1; R=$?; git checkout -q -- .; git switch -q fix/live-one-guest-window; [ $R = 0 ] || { echo BUILD FAILED > .scratch/p9/$1.fail; exit 1; }; fi
cd .scratch/p9/run/f; export O=/home/user/feybon/.scratch/p9/$1; mkdir -p $O
node arms-server.mjs 40 ../../arms/main7:4610:1 ../../arms/fix7:4611:1 >/dev/null 2>&1 & S=$!; node arms-server.mjs 500 ../../arms/main7:4612:1 ../../arms/fix7:4613:1 >/dev/null 2>&1 & S2=$!; sleep 1
one(){ read -r i n b size a port kind end wait settle pause cpu store <<< "$1"; [ $pause = off ] && pause=; ARM=$a PORT=$port BROWSER=$b SIZE=$size KIND=$kind END=$end WAIT=$wait SETTLE=$settle START=$i PAUSE=$pause CPU=$cpu STORE=$store timeout 620 node tabs-desktop.mjs >> $O/$n.$b.$a.txt 2>>$O/err.txt; }; export -f one
# case <runs> <name> <browsers> <size> <fast|slow link> kind end wait settle pause cpu store
case_(){ local n=$1 name=$2 bs=$3 size=$4 link=$5; shift 5; [ -f $O/$name.done ] && return; local p=4610; [ $link = slow ] && p=4612
for i in $(seq 0 $((n-1))); do for b in ${bs//,/ }; do echo "$i $name $b $size main7 $p $*"; echo "$i $name $b $size fix7 $((p+1)) $*"; done; done | xargs -d '\n' -P ${PAR:-2} -I{} bash -c 'one "{}"'; touch $O/$name.done; }
C=chromium,webkit
case_ 10 order-nostop $C desktop fast switch order 0 0 off 100 0
PAR=1 case_ 10 order-nolimit chromium,webkit desktop fast switch order 0 0 off 0 0 # one at a time, no processor limit
case_ 10 same $C desktop fast switch same 0 0 off 100 0
case_ 10 close-0 $C desktop fast switch close 0 0 off 100 0
case_ 10 close-1000 $C desktop fast switch close 1000 0 off 100 0
case_ 10 three-slow $C desktop slow three x 0 0 off 60 150
case_ 10 order-stop $C desktop fast switch order 0 6000 100 100 0
case_ 10 killed-0 $C desktop fast switch killed 0 0 100 100 0
case_ 10 back-1000 $C desktop fast switch back 1000 0 100 60 150
case_ 10 three-paused $C desktop slow three x 0 0 100,300,600,1000,2000 60 150
case_ 10 phone-three-slow webkit phone slow three x 0 0 off 60 150
kill $S $S2; touch $O/all.done
