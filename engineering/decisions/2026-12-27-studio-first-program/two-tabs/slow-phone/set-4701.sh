cd /home/user/feybon; npm run build > .scratch/p9/b-lock2.log 2>&1 && bash .scratch/p9/arm.sh lock2 > .scratch/p9/a-lock2.log 2>&1 || { touch .scratch/p9/lock/all.done; echo BUILD FAILED > .scratch/p9/lock/err; exit 1; }
cd .scratch/p9/run/f; node arms-server.mjs 0 ../../arms/lock2:4620:1 >/dev/null 2>&1 & S=$!; cd /home/user/feybon/.scratch/p9/run/f; sleep 1; O=../../lock
one(){ case $1 in r) B=$2 ARM=lock2 PORT=4620 RELOADS=20 SHOT=../../lock timeout 1500 node one-window.mjs >> ../../lock/reload-$2.txt;; t) B=$2 ARM=lock2 PORT=4620 RELOADS=1 OTHER=1 timeout 500 node one-window.mjs >> ../../lock/two-$2.txt;; g) KIND=guestplain B=webkit PORT=4620 RAW=1 timeout 400 node live-pair.mjs >> ../../lock-gp-webkit.txt;; esac; }; export -f one
{ echo r webkit; echo r chromium; for i in $(seq 20); do echo t webkit; echo t chromium; [ $i -le 10 ] && echo g webkit; done; } | xargs -P 3 -I{} bash -c 'one {}'
kill $S; touch $O/all.done
