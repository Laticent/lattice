#!/bin/bash
# Compare two captures' pictures of every scene but the Thursday one, and the footer.
# usage: others-compare2.sh <dir> <a> <b>   (exit 0: all identical)
D=$1; A=$2; B=$3; cd /home/user/feybon-s2 || exit 2
same=0; diff=0
for a in $D/$A-*.png; do
  f=$(basename $a); key=${f#$A-}; b=$D/$B-$key
  if node tools/pixel-check.js png $a $b --tolerance 0 > $D/cmp-$A-$B-${key%.png}.txt 2>&1; then same=$((same+1)); else diff=$((diff+1)); echo "DIFFERENT $key: $(tail -1 $D/cmp-$A-$B-${key%.png}.txt | cut -c1-160)"; fi
done
echo "$A vs $B: identical=$same different=$diff"
[ $diff -eq 0 ]
