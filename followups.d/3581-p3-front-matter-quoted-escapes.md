---
origin: 3581
priority: P3
recorded: 2026-12-13
area: engine
severity: low
swimlane: lib/core/front-matter-key.js
deferred: off-path — the AU PR changes only `author:`; decoding escapes in the engine's two front-matter readers changes how every text key reads (title, header, footer, meta), with its own lint and Marp-bundle checks
source: https://github.com/Laticent/lattice/issues/3581
---
# Front matter: the engine keeps the Studio writer's `\"` escapes

why now   — The Studio writes a value holding a quote or a backslash as a double-quoted scalar with `\"` and `\\`
            escapes (`docs/src/lib/front-matter.ts` `quoteIfNeeded`). The Studio's own reader (`getFrontMatter`)
            decodes them; the engine's readers (`lib/engine/directives.js` `parseFrontMatter`,
            `lib/core/front-matter-key.js` `frontMatterValue`) strip the outer quotes and keep the backslashes. So
            `title: "Q3 \"final\""` written from Settings ▸ General ▸ Title reaches the CLI's `<title>` and the PDF title
            as `Q3 \"final\"`. Found by the AU checker (the `author:` key PR), 2026-12-13.
done so far — `author:` decodes the two escapes in `lib/core/deck-author.js` `normalizeAuthor`, the one reader every
            host uses for it. Every other text key (`title:`, `header:`, `footer:`, `meta:`) still shows the backslashes.
next      — Decode `\"` and `\\` inside a double-quoted scalar in the engine's readers, as YAML does, then drop the
            special case in `normalizeAuthor`. Check `lint-core` and the Marp bundle split read the same value.
done when — A title, header or footer typed with a quote in the Studio exports with the quote and no backslash, from the
            CLI and the Studio alike; a unit test pins each reader against `quoteIfNeeded`'s output.
