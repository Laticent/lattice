---
origin: 3672
priority: P2
recorded: 2026-11-30
area: statement
severity: medium
deferred: off-path — the seam gate found it; changing how a hero numeral looks behind a heading is a design call with its own export sign-off, not part of a PR that fixes pairs with a clear answer
swimlane: engineering/decisions/2026-11-29-check-the-seam.md
source: https://github.com/Laticent/lattice/pull/3672
---

# split-panel `steps`: the phase number is words, inked in a border color

why now   — `section.split-panel.steps .panel-eyebrow` (lib/components/statement/split-panel/split-panel.styles.css:203)
            paints the author's phase number (`02`, lib/core/split-panels.js:222) at `--fs-hero` in
            `var(--border)`, a rung the contract never promises as text, and in `--on-bg-inverse-ghost` where a
            coda redefines `--border`. It is the only place the phase number appears and carries no
            `aria-hidden`, so WCAG 1.4.3's decoration exemption does not cover it. PR B first declared it
            decorative; the checker refuted that, and it stays frozen in seam.baseline.json (2 rows).
what      — Pick a promised ink for the numeral (`--text-label` or `--text-secondary` on `bg`; at hero size the
            ghost look may need a weight or size change instead of a pale color), or make the visible number
            a copy of a phase number the slide also states in words and mark this one `aria-hidden`.
done when — the two frozen rows leave seam.baseline.json, with dark and light renders of a steps slide
            signed off by the owner.
