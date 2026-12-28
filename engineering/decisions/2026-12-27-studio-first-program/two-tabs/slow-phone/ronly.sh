cd /home/user/feybon/.scratch/p9/run/f
until [ -f ../../lock5r/done ]; do sleep 3; done; mkdir -p ../../ronly
node arms-server.mjs 0 ../../arms/main8:4641:1 ../../arms/lock5:4642:1 >/dev/null 2>&1 & S=$!; sleep 2
one(){ KIND=guestplain B=webkit PORT=$1 RAW=1 timeout 300 node reload-only.mjs >> ../../ronly/$1.txt; }; export -f one
for i in $(seq 30); do echo 4641; echo 4642; done | xargs -P 5 -I{} bash -c 'one {}'
kill $S; touch ../../ronly/done
