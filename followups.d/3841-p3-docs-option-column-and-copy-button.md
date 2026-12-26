---
origin: 3841
priority: P3
recorded: 2026-12-05
area: website
severity: low
swimlane: engineering/visual-review.md (the polish desk's visual sweeps of the docs site)
deferred: off-path — found while screenshotting #3841's CLI reference and guide; both are site-wide styles, not this PR's text
source: https://github.com/Laticent/lattice/pull/3841
---

# Docs tables break a flag at its hyphen, and the copy button covers a long code line

why now   — At 820 and 390 px, the CLI reference's option tables break flags across lines at the hyphen: `--` /
            `strict`, `--no-` / `review` in `feybon lint`, the same in `feybon layouts`. A reader copies a flag that
            looks like two words. Separately, a code block without `wrap` puts its last characters under the copy
            button: `npx @laticent/feybon deck.md proof.pdf --overflow-marker author` in guides/cli.md, "Find overflow while
            you write", at 820 px.
where     — the docs site's table and code-block styles (docs/src/components/ui/, the Starlight overrides): keep
            inline code in a table's first column on one line, and reserve the copy button's width at the end of a
            code block's lines.
done when — screenshots of reference/cli/#feybon-lint and guides/cli/#find-overflow-while-you-write at 1440, 820
            and 390 px show every flag whole and no text under the copy button.
