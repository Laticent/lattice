---
"@laticent/lattice": patch
---

An exported Webpage now embeds anime.js 5, the same version the docs site runs, and the export no longer changes depending on which folders were installed when it was built.

The anima player bundle resolved anime.js from the nearest `node_modules`, so a build with the docs dependencies installed embedded 5.0.0 while CI's root-only install embedded 4.5.0. The root and the anima workspace now declare `^5.0.0` like the docs site, and `tools/build-anima-player.js` resolves `animejs` and `zdog` from the root install only. A unit test holds the root, docs and anima manifests and lockfiles on one version.
