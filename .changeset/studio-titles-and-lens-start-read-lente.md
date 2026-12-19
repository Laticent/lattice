---
"@laticent/lattice": patch
---

In the Studio, picking a lens that selects whole sections now starts the preview on that lens's first slide; before, it found no slide to start on. Slide titles in Present's section names, the chat agent's deck outlines, the Lenses panel, the motion sheet and the chat's change card now follow Lente's one title rule (lib/core/slide-title.mjs): the first heading above the panes outside comments and fences, else the record's `title=`, with link, code and emphasis marks removed. Six hand-written title readers are gone, so the chat agent's two deck outlines now agree.
