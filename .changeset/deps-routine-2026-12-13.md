---
"@laticent/lattice": patch
---

An exported Webpage now embeds anime.js 5.0.1, which fixes four timing bugs in animations that start from a computed value or run for zero time.

The routine root and docs dependency groups (#4090, #4089), landed by hand. anime.js moves from 5.0.0 to 5.0.1 in the root, the anima workspace and the docs site together, so all three lock one version. It fixes a tween whose from and to values come from the same function, a zero-length animation inside a timeline that restarted before its turn, a set that took an object value, and a relative value (`+=`) in a setter. The rest is tooling and the docs site: dependency-cruiser 18.9.1, knip 6.54.0, lefthook 2.3.2, lucide-react 1.89.0, prosemirror-view 1.44.2, radix-ui 1.8.4 and fake-indexeddb 6.2.9. dagre-d3-es 7.1.0 still waits for its own change (`followups.d/3908-p2-dagre-d3-es-7-1.md`).
