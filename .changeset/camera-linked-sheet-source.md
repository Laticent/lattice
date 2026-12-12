---
"@laticent/lattice": patch
---

The slide camera reads a Studio frame's linked stylesheet from its own text, not from Chrome's read-back of its rules.

Chrome reads back a shorthand that holds a CSS variable and is followed by one of its own longhands as empty longhands (`border-top: 4px solid var(--c); border-top-width: 6px` comes back with no style or color), so a picture drawn from that text could lose a border, a background or a padding the slide shows. The camera now fetches a `blob:` stylesheet's source once per address and falls back to the rules only when it cannot. On 97 Studio slides the pictures are byte-identical to before, so no export changes today, and each shot is about 7 ms faster.
