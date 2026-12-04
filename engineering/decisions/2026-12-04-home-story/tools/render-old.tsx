// Renders the two home-page pictures cut in #3765 (the drift picture and the memo card) from
// commit 210be186 to static HTML, for the home-story prototype (prototype.mjs reads pictures.json).
// Run from a scratch folder holding that commit's docs/src and lib (paths match this import):
//
//   mkdir -p .scratch/old && git archive 210be186 docs/src lib | tar -x -C .scratch/old
//   cp engineering/decisions/2026-12-04-home-story/tools/render-old.tsx .scratch/old/render.tsx
//   ln -sfn "$PWD/docs/node_modules" .scratch/old/node_modules
//   printf '{"compilerOptions":{"jsx":"react-jsx","baseUrl":".","paths":{"@/*":["docs/src/*"]}}}' > .scratch/old/tsconfig.json
//   (cd .scratch/old && ../../docs/node_modules/.bin/esbuild render.tsx --bundle --platform=node \
//     --format=cjs --jsx=automatic --loader:.css=empty --tsconfig=tsconfig.json --outfile=render.cjs \
//     && node render.cjs) > engineering/decisions/2026-12-04-home-story/tools/pictures.json
//   git show 210be186:docs/src/styles/landing.css | sed -n '482,600p' \
//     > engineering/decisions/2026-12-04-home-story/tools/drift.css
import { renderToStaticMarkup } from 'react-dom/server';
// @ts-expect-error resolved inside the scratch folder above, not from this directory.
import { HeroBeforeAfter } from './docs/src/components/landing/HeroCopy.tsx';
// @ts-expect-error resolved inside the scratch folder above, not from this directory.
import { DriftDemo } from './docs/src/components/landing/sections.tsx';

console.log(JSON.stringify({ drift: renderToStaticMarkup(<DriftDemo />), memo: renderToStaticMarkup(<HeroBeforeAfter />) }));
