---
"@laticent/lattice": patch
---

The release zip now includes the engine bundles that are built into `lib/` rather than committed: the dagre and callout-placer strings, the picture-callouts page, and the anima, chart-reveal, guide and speech-projection player bundles. Before, the zip was missing three of them, so the `lib/` folder in an unzipped release was incomplete. The four player bundles are no longer committed to the repository; `npm install` builds them, as it already built the other three. If a checkout is missing one, `--player` still warns and keeps the plain render, and the warning now says to run `npm run build`.
