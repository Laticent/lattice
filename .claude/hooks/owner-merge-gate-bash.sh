#!/bin/sh
# The merge gate's Bash entry: hand a call to owner-merge-gate.mjs only when its text may touch
# auto-merge, so the other Bash calls skip a node start. The gate decides; this only filters.
# engineering/workflow/merging.md §Merging.
input=$(cat)
case "$input" in
  *auto_merge* | *arm-batch* | *LATTICE_ARM_FROM_GATE*) printf '%s' "$input" | exec node "$(dirname "$0")/owner-merge-gate.mjs" ;;
esac
exit 0
