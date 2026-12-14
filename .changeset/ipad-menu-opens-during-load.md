---
"@laticent/lattice": patch
---

The Studio's ☰ menu opens on the first tap while the Studio is still loading. Its rows used to load on demand, so on a first visit to an iPad, a tap during startup showed nothing for 15 seconds or more while the rows waited behind the rest of the Studio. The rows now ship with the Studio, at a cost of under 1 KB.
