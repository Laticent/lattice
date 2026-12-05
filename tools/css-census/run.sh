#!/usr/bin/env bash
# css-census — which rules in dist/lattice.css never match any deck, and what could produce the ones that don't.
#
# The census behind engineering/decisions/2026-12-05-css-architecture.md §2.7. It renders every deck in the repo
# (examples, exemplars, the 120-slide gallery, every component gallery and fixture, the test decks) through the
# engine, in 8 variants each (as authored; square, portrait, story, mobile, standard and card shapes; dark), and
# tests every selector arm of the reading copy against each rendered document in jsdom. Then it classifies each arm
# that never matched by what could produce its missing classes: code (a literal or a template), the runtime, a
# manifest or doc, or nothing.
#
# Usage:   tools/css-census/run.sh [out-dir] [jobs]
#          out-dir defaults to .scratch/css-census; jobs (parallel renderers) defaults to 2.
# Needs:   npm run build (it reads dist/lattice.css and dist/lattice-min.css).
# Cost:    about an hour at 2 jobs on a 4-core sandbox; each renderer can reach ~5 GB on the 120-slide gallery, so
#          keep jobs at 2 under a 15 GB limit. One deck per process: the engine's caches grow with every deck.
#
# What it cannot see (classify these before deleting anything):
#   - classes the runtime adds after load (auto-split, focus steps, legend, chart callouts): "code-produced";
#   - what the CLI stamps from files (image compositions read from image sizes) and host modes (Studio, player,
#     fluid view, print, export);
#   - palettes other than indaco (accessibility textures);
#   - Mermaid and KaTeX output (rendered by their libraries in a browser): treat those sheets as external.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="${1:-$ROOT/.scratch/css-census}"
JOBS="${2:-2}"
HERE="$ROOT/tools/css-census"
mkdir -p "$OUT"
rm -f "$OUT"/shard*.json "$OUT"/shard*.log

node "$HERE/extract-arms.cjs" "$OUT/arms.json"
(
  cd "$ROOT"
  ls examples/*.md
  find exemplars -name '*.md' ! -name README.md
  echo test/integration/baseline-decks/gallery.md
  find lib -name '*.gallery.md' -o -name '*.fixtures.md'
  find test/fixtures test/integration/invariants -name '*.md'
) | sort -u > "$OUT/decks.txt"
n=$(wc -l < "$OUT/decks.txt")
echo "css-census: $n decks, $JOBS at a time, one deck per process"

seq 0 $((n - 1)) | xargs -P "$JOBS" -I{} sh -c \
  "node --max-old-space-size=5500 '$HERE/render-shard.cjs' '$OUT/arms.json' '$OUT/decks.txt' {} $n '$OUT/shard{}.json' > '$OUT/shard{}.log' 2>&1 || echo 'deck {} failed: see $OUT/shard{}.log'"

node "$HERE/classify.cjs" "$OUT"
echo "css-census: never-matched arms with their class and producers in $OUT/classified.json"
