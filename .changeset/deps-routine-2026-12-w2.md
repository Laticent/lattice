---
"@laticent/lattice": patch
---

Code blocks formatted by Lattice keep the semicolon after a class property marked `prettier-ignore`.

The routine root dependency group (#3908), landed by hand. prettier moves from 3.10.1 to 3.10.2, which fixes that missing semicolon in JavaScript, stops reading a file named `.eslintrc` as YAML, and accepts Flow's definite-assignment assertions. The rest of the group is development tooling: Biome 2.4.16, Changesets 3.1, and the React type definitions. dagre-d3-es 7.1.0 waits for its own change: it swaps lodash-es for es-toolkit, and the bundles that lay out flowcharts still inline 7.0.14, the copy mermaid pins.
