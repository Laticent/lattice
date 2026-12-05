---
"@laticent/lattice": major
---

**Breaking:** every JSON Schema's `$id` now starts with `https://lattice.style/schemas/`, and the site serves each file at that URL.

Nine schemas used `https://lattice.laticent.io/…`, which does not resolve, and the theme manifest schema used `https://laticent.io/schema/…`, which returned a web page. The new ids: `component.manifest.schema.json`, `theme.manifest.schema.json`, `base.manifest.schema.json`, `finish.manifest.schema.json`, `motion.manifest.schema.json`, `plugin.schema.json`, `use-case.schema.json` and `forms/{cell,frame,tile}.schema.json`, beside the existing `front-matter.schema.json`, `diagnostics-1.0.schema.json` and `ltt-1.0.schema.json`. A validator that fetches a schema by its `$id` now finds it (#3776).
