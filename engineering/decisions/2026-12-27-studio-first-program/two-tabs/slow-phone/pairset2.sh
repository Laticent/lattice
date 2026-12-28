cd /home/user/feybon/.scratch/p9/run/f
node arms-server.mjs 0 ../../arms/main8:4631:1 ../../arms/lock5:4632:1 >/dev/null 2>&1 & S=$!; sleep 2
mkdir -p ../../pair ../../lock5r; one(){ KIND=guestplain B=webkit PORT=$1 RAW=1 timeout 400 node live-pair.mjs >> ../../pair/$1.txt; }; export -f one
for i in $(seq 12); do echo 4631; echo 4632; done | xargs -P 4 -I{} bash -c 'one {}'; touch ../../pair/done
two(){ B=$1 ARM=$2 PORT=$3 RELOADS=$4 OTHER=1 timeout 500 node one-window.mjs >> ../../lock5r/$2-$1.txt; }; export -f two
{ for i in 1 2 3; do echo webkit lock5 4632 3; echo chromium lock5 4632 3; done; echo webkit main8 4631 1; echo webkit main8 4631 1; } | xargs -P 3 -I{} bash -c 'two {}'
for b in chromium webkit; do B=$b ARM=lock5 PORT=4632 HOLD=4000 N=10 timeout 400 node one-window.mjs > ../../lock5r/held-$b.txt 2>&1; done
kill $S; touch ../../lock5r/done
