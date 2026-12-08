---
"@laticent/lattice": patch
---

The Studio and Playground editors no longer complete an old `<!-- _class: … -->` comment, which the engine does not
read. Completion and type-ahead open inside a slide record (`<!-- @meta{…} -->`) instead, and a record's `class=` value
re-asks for the menu when the typed word stops naming a component, as the old line did.
