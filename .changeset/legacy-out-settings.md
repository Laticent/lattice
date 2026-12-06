---
"@laticent/lattice": patch
---

The settings table and the published front-matter schema list Lattice 1.0's keys alone.

- The 31 pre-1.0 deck keys (`paginate`, `guards`, `mode`, `tone`, `lexicon`, `acronyms`, `say` and the rest) leave
  `lib/core/deck-settings.js` and `front-matter.schema.json`. The linter keeps its own list, so `lint:deck` still
  reports each one and `--fix` rewrites it.
- `spec/conformance/registry/reserved.json` starts empty: 1.0 has retired nothing.
- A `paginate` slide comment is a plain comment to the engine. `lint:deck` reports it once, as
  `pagination-comment-retired`; `--fix` deletes it and never turns it into a speaker note. The Marp export still
  drops it so Marp numbers slides as Lattice does.
- A plugin may not register a pre-1.0 key name (`tone`, `rule`, `cover`, …) while the linter still rewrites it.
- The Studio's deck settings write only the 1.0 key; they no longer delete an old key on the side.
