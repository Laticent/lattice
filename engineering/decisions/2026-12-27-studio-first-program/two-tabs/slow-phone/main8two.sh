cd /home/user/feybon/.scratch/p9/run/f
until [ -f ../../ronly/done ]; do sleep 5; done; mkdir -p ../../main8two
node arms-server.mjs 0 ../../arms/main8:4651:1 >/dev/null 2>&1 & S=$!; sleep 2
one(){ B=$1 ARM=main8 PORT=4651 RELOADS=1 timeout 400 node one-window.mjs >> ../../main8two/$1.txt; }; export -f one
for i in $(seq 10); do echo webkit; echo chromium; done | xargs -P 4 -I{} bash -c 'one {}'
kill $S; touch ../../main8two/done
