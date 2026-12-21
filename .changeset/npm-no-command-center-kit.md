---
"@laticent/lattice": patch
---

The npm package no longer ships `dist/command-center-kit/`. Those 59 files (about 211 KB) are the fleet's own process kit, which is bound for its own Cabina repository, not the engine package. The tarball drops from 2,414 files to 2,355; no engine file, export or CLI changes.
