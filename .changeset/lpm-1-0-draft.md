---
"@laticent/lattice": patch
---

A plugin added from a zip or the Studio's Library that declares `live` is now refused, like the other fields only a plugin that ships with Lattice may hold.

A plugin's manifest can now say which minor of the plugin contract it needs, as `api: "1.0"`. A plugin written for a newer minor is refused with a message that says a newer Lattice is needed, instead of an unknown-field error.

The plugin contract, LPM 1.0, is ratified: `spec/LPM-1.0.md`, with shared test cases in `spec/conformance/plugin/`, and on the docs site at /spec/plugins/.
