---
"@laticent/lattice": patch
---

Every component page on the ui kit's site (laticent.github.io/kits) now runs the real component, live, with its copy-paste code beside it. A switch on each demo flips light and dark, and a Copy button takes the code. Each page loads only its own demo's script and styles; React and the kit files two pages share are cached once.
