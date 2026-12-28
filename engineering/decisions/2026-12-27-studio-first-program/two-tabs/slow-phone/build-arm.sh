#!/bin/bash
# arm.sh <name>: fast production-shaped docs build of the current tree into .scratch/p9/arms/<name>
set -e; cd /home/user/feybon/docs
export npm_lifecycle_event=build ASTRO_TELEMETRY_DISABLED=1
npx astro build && cp dist/chunk-graph.json ../.scratch/p9/$1.graph.json
for s in bake-newcomer-frame bake-studio-newcomer inject-modulepreload hoist-stylesheets stable-island-uids csp; do node scripts/$s.mjs; done
rm -rf ../.scratch/p9/arms/$1; cp -a dist ../.scratch/p9/arms/$1
