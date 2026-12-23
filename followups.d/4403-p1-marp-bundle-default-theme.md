---
origin: 4403
priority: P1
recorded: 2026-12-22
area: engine
severity: high
deferred: blocked — changes exported bytes for every default-palette bundle, so it needs the owner's export sign-off (dark and light renders of a demo deck) and is not part of the vocabulary rename
swimlane: engineering/decisions/2026-11-03-marp-bundle-live-front-matter.md
source: https://github.com/Laticent/lattice/pull/4403
---

# A Marp bundle whose deck names no palette renders with Marp's own theme under marp-cli

```text
  P1 · [no ticket] the bundle's Marp `theme:` must always name the palette the bundle ships
       why now   — measured on main d14a10c7: a deck with no `palette:` exports with no Marp
                   `theme:` line ("the default needs no line", lib/export/bundle-front-matter.js
                   withBundleFrontMatter). marp.config.cjs sets no default theme, so the bundle's
                   own `npm run html` renders with marp-core's `@theme default`: not lattice.css, and
                   with marp-core's auto-scaling, whose script and the Lattice runtime then re-queue
                   about 70 animation frames a second forever (282 in 4 s; a palette deck: 4).
       where     — lib/export/bundle-front-matter.js withBundleFrontMatter (top `theme:`);
                   tools/export-marp.js (the shipped palette). Same root: a deck with a leftover
                   `theme: <palette>` and no `palette:` keeps that line on top, naming a palette
                   the bundle does not ship (it ships the default, as the engine renders it).
       repro     — `printf -- '---\nmarp: true\n---\n\n# Plain\n' > p.md`;
                   `node tools/export-marp.js p.md out --no-agent`; in out/p run the pinned
                   marp-cli (test/fixtures/marp-cli) with `--config-file marp.config.cjs`; the
                   html carries `@theme default` and `<pre is="marp-pre">`.
       fix       — pass the shipped palette into withBundleFrontMatter and always write it as the
                   top `theme:`; move a leftover `theme: <palette>` into the settings block, where
                   it folds back unchanged and the lint still names it.
       done when — every bundle's top `theme:` is a palette in its themeSet; marp-admission's
                   settle wait holds for a deck with no `palette:`.
       evidence  — dark and light renders of a demo deck through the bundle (export sign-off).
       verify    — tier 1 checker.
```
