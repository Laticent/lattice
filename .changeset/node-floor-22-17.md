---
"@laticent/lattice": minor
---

Lattice now needs Node 22.17 or later.

`engines.node` rises from `>=22.13.0` to `>=22.17.0` (owner, 2026-11-30). The package's entry is now an ES module that `require()` also loads, and Node 22.13 to 22.16 mishandle an ES module that imports both the package and a CommonJS file requiring it: 22.13 and 22.14 throw `ERR_REQUIRE_CYCLE_MODULE`, and 22.15 and 22.16 hand the CommonJS file `undefined`. 22.17.0 is the first 22.x that gets it right. No version of the package has been published below this floor, so the bump is `minor`.
