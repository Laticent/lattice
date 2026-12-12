---
"@laticent/lattice": patch
---

The slide camera reads a Studio frame's linked stylesheet from its own text, not from Chrome's read-back of its rules.

Chrome reads back a shorthand that holds a CSS variable and is followed by one of its own longhands as empty longhands (`border-top: 4px solid var(--c); border-top-width: 6px` comes back with no style or color), so a picture drawn from that text could lose a border, a background or a padding the slide shows. The camera now fetches a `blob:` stylesheet's source once per address, from its own page, since the Studio frame may not fetch it. It falls back to the rules when it cannot read the source, or when the sheet was edited and no longer matches it. On 96 Studio slides the PNGs are byte-identical to before, so no export changes today.
