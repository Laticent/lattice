---
"@laticent/lattice": minor
---

The agenda's section rail no longer floats after each title. By default, when the deck draws its rail, a contents-style agenda lights one dot of each row's dotted rule, at that row's place along it. Page numbers stay on. `with-rail` draws the full rail instead, lined up in a right-aligned column a gap left of the page number, or in the page number's place when there is none. `no-rail` draws neither, and the two never show together. `no-pages` and `with-pages` turn one agenda's page numbers off and on; `with-pages` also numbers an agenda you wrote, when its rows name the sections in order. The four words are switches, so `with-` beats `no-` as everywhere else.
