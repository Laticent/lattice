#!/bin/bash
# Compare main's and the branch's pictures of every scene but the Thursday one, and the footer.
# usage: others-compare.sh <dir>   (exit 0: all identical)
D=$1; cd /home/user/feybon-s2 || exit 2
same=0; diff=0; skipped=0
for a in $D/main-*.png; do
  f=$(basename $a); b=$D/branch-${f#main-}
  part=${f%.png}; key=${f#main-}
  if node -e "const i=require('$D/index.json');process.exit(i.find(x=>x.file==='$f').thursday?0:1)"; then skipped=$((skipped+1)); continue; fi
  if node tools/pixel-check.js png $a $b --tolerance 0 > $D/cmp-${key%.png}.txt 2>&1; then same=$((same+1)); else diff=$((diff+1)); echo "DIFFERENT $key: $(tail -1 $D/cmp-${key%.png}.txt | cut -c1-160)"; fi
done
echo "identical=$same different=$diff thursday-skipped=$skipped"
[ $diff -eq 0 ]
