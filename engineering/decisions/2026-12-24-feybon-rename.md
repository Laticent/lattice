---
status: in-progress
summary: How the product took its new name, Feybon, in one mechanical codemod pass (S0 of #4223): the rules and their counts, the forms kept on purpose, what was regenerated or re-stamped, and the few rename defects fixed by hand.
---

# The Feybon rename: one mechanical pass (S0)

**Status:** applied in PR #4534 (S0 of #4223). **Owner's plan:** #4223, plan v2 and round 2.

The product took a new name: **Feybon**. The npm package is `@laticent/feybon`, the commands are `feybon` and
`fey`, a deck file is `.feybon` (`application/vnd.feybon+zip`), and the file spec is `FEYBON-FILE-*`. Laticent stays
the company. The old name is written nowhere in this record on purpose: the brand gate reads this file too.

## How it was done

One codemod, `tools/rename-feybon.mjs`, runs its map (`tools/rename-feybon.map.json`) on the shared engine in
`tools/rename-vocabulary.mjs`, over every tracked text file. Rules run longest match first, and every case of every
compound takes the new name in the same case. Paths move with `git mv`. A second run changes 0 bytes.

| Rule | What it renames | Hits | Files |
|---|---|---:|---:|
| `product-style` | the product-line name, also across a line break | 30 | 11 |
| `cli-npx` | npx with the bare command, which always names the scoped package now | 171 | 31 |
| `cli-bin` | the short bin in `package.json` | 2 | 2 |
| `cli-short` | the short command, wherever it is named as one | 45 | 16 |
| `short-prefix-double` | the stage window's double-t prefix → `fey-` | 1,136 | 96 |
| `short-prefix` | the short class, id and attribute prefix → `fey-`, after a non-letter or a regex escape, any case | 7,099 | 662 |
| `short-prefix-encoded` | the same prefix with its hyphen as an entity | 7 | 4 |
| `short-camel` | window globals in camelCase → `__fey…` | 39 | 9 |
| `old-name` | the old name in every case and compound | 32,865 | 5,223 |
| `old-name-paths` | file and folder names | 107 | 107 |

Counted on 6e8e678e, the tree the apply ran on. `reword` (6 hits, plain English and other firms' names) and
`short-bare` (110 bare words: local variables, and command forms left for a hand) are counted and never applied.

## What stays

The map's `allow` list names each kept form with its reason: the repository, the domain, the Cloudflare Pages
project, the clone path, a GitHub Actions runner's checkout path in a quoted CI log, the repository's retired GitHub Pages URLs and its earlier owner's URL, the folder a clone
makes, the Buttondown list the landing waitlist posts to (an outside account), the old `.dev` domain and its subdomains (an origin fallback, and the attribution header
outside services see), the repository's name as a GitHub API field (`repo: '…'`) and its short name passed right after one of its
URLs. The repository, the domains, the GitHub Pages URLs and the earlier owner's URL also match regex-escaped, with one backslash or with the two a regex built in a template
literal needs (`\/`, `\\.`). All of them follow the repository's name or its domains, which move in S8.

Saved data does not move (the owner, 2026-12-25, command center events 512ee08f and e4153447: Feybon is not yet
generally available, and its one user moves their own data by hand). The Studio's storage, Drive root and Library, the
desktop vault and the CLI home all use the new names from the first start, with no code that reads the old ones. An
earlier version of this PR carried one-time moves for each; they were removed before merge, with their tests, their
`allow` entries and the `acronym-markdown` excludes that kept the old deck key inside them.

## What was regenerated in the same commit

The tree builds, lints and passes `npm test` on the apply commit, so every slice starts green.

- Role-card stamps (`npm run role-cards -- --stamp`): the cited rules changed by the rename only.
- The icon font (`npm run icons:font`): the glyph outlines and the character map are identical to the old font's, by
  fontTools; only the `name` table moved.
- Glyph coverage (`npm run fonts:symbols -- --coverage`) and every generated file `npm run build` writes.
- Import order in 8 files, where a renamed path sorts to a new place.
- The plugin consent digests, in the CLI test and in four plugin conformance cases (the consent text opens with the
  product's name), and the three demo lens approvals. No old approval carries over (the owner: no backward
  compatibility); each is made again.
- The content hashes beside the 29 ids in `tools/style-needs-common.json` whose CSS carries a renamed prefix. The ids
  stay main's: a fresh `--write` would also renumber two finish ids, which is drift on main, not the rename.
- The Cadenza engine hash (`npm run engine-hash:build`), and the lente-speed pin: the pre-rename code gives the same
  two hashes on the renamed gallery deck, so only the deck's text moved.
- The html-player frozen golden, diffed before and after: only renamed text and the CSP hash that follows it moved.

Four rename defects the codemod cannot see were fixed by hand:

- A regex literal in `test/unit/tools/export-marp.test.js` gained a slash from the scoped package name; it is escaped.
- `test/unit/cli/code-door.test.js` asked about the old class stem as a bare word, which the codemod leaves; it asks
  about `fey`.
- The command-center kit's check for text naming this repository split the old word, so the codemod never saw it. It
  now refuses `feybon` as well, and keeps refusing the repository's own name until S8.
- Texture ids had their own double-t prefix; both short prefixes are `fey-` now. The runtime's attribute scan only
  gathers text for the kernel, which matches exact texture set names, so a wider match changes nothing it draws. The
  textures test now counts a texture id by its shape instead of by the prefix alone, and its check for a templated
  texture id asks for `tex` in the name, so the description ids (`fey-desc-…`) no longer read as one.

## The brand gate

`tools/rename-feybon-gate.mjs` runs in `build:check`. It blocks the desktop app being given the company's name, and npx
followed by a bare command name instead of `@laticent/feybon`: the unscoped npm names are not ours. The old-name check was report-only
until S7, and has blocked since (2026-12-25): an old name outside the allowlist fails `build:check`.

## A branch cut before the rename

Run this at the branch's root. It takes the codemod from `origin/main`, renames only the branch's own changes, commits,
and merges main. The gate prints the same command when it fails.

```sh
T=$(mktemp -d) && git fetch -q origin main && git show origin/main:tools/rename-vocabulary.mjs > "$T/rename-vocabulary.mjs" && git show origin/main:tools/rename-feybon.mjs > "$T/rename-feybon.mjs" && git show origin/main:tools/rename-feybon.map.json > "$T/rename-feybon.map.json" && node "$T/rename-feybon.mjs" --root "$(git rev-parse --show-toplevel)" --apply --diff origin/main && git add -A && git commit -m "chore(rename): run the Feybon codemod on this branch's changes" && git merge origin/main
```

A line the branch itself edited that also holds the old name still conflicts, because base, branch and main all differ.
Keep the branch's side. Every other line merges cleanly.

## Evidence

- Baseline: 715 PDFs rendered from the pre-rename tree (3895f381) by `tools/rename-feybon-baseline.mjs`, 0 failed.
  (S0 wrote 716: `--list` prints a summary line after the 715 units.)
- Render parity (S7, 2026-12-25): the same tool rendered all 715 units from the pre-rename tree and from ac2a7b81, 0
  failed on either side, and every page was compared at 50 dpi:
  - 187 units are pixel-identical.
  - 528 differ. In 511 the page text differs only by the name; in the other 17 only by renamed words the map or a
    slice wrote (the short class prefix now `fey-`, FTT, FFM, the package name, the old texture id now `weave`, and
    sentences reworded where the old word was a noun).
  - In 508 of the 528, every differing pixel lies on a text line that shows a name. The other 20 were read by eye:
    3 embed Studio screenshots that show the name, 6 draw a QR code that encodes the old sample network name or a
    renamed URL, 10 reflow a letter-spaced header or a paragraph around the shorter name, and 1 (`examples/chart-billion-spellings.md`
    slide 4) moves its right-aligned axis labels 0.035 pt (the same text measures 0.1% narrower once the header
    changes; peak 56 of 255 on 5 pixels at 150 dpi; it repeats on every render).
  - No unit changes its page count, and none differs anywhere else.
- Raster images: an OCR pass over all 380 found the old name in 98. S7 redraws or re-renders them.
- The adversarial trio ran the apply on scratch clones before it ran here. Their findings (missed prefix forms, the
  codemod rewriting its own fixtures, a tree that did not build) are fixed in this PR, each with a failing-arm test.

The earlier npm name under the `@slidewright` scope is not the repository: it joined the hand-review census (`reword`),
so the codemod leaves it and both `--check` and the gate report it. The history slices reword it where it is a fact
about a past registry. The gate also reports the short prefixes in a path, and the name cut short (`…`).

## Merged from main after S0

- **#4535 (011cded0)**, golden content drift: the codemod renamed 3 of its files. Its tests describe the rename's own
  drift (Creator from the old name to Feybon), which the codemod made a non-change. The fixtures now use a neutral
  earlier name, `Before`, and its note names the old name in words.

## Pending at S0

- **Five lesson-voice tests are red on purpose** (`docs/src/components/studio/lessons/lesson-voice.test.ts`: tour,
  playground-tour, tour-share, share-html, share-pptx). Seven spoken lines now say Feybon, and their recorded clips
  still say the old name, so each test finds no current clip. No clip plays wrong: the narrator falls back to the silent
  caption. Re-recording spends our OpenRouter key (HARD RULE #24): 7 lines, 677 characters. Pending clip re-record,
  owner spend decision, S7. If the owner says yes, S7 records them with `--limit 1` first. PR #4534 never goes ready
  with them red.

  **Resolved at S7 (2026-12-25).** The owner approved the spend for these clips only (event c3d441a4). S7 recorded
  one clip first (the tour's welcome line, 5.6 s), then the other six, with `OPENROUTER_ALLOW_SPEND=1`. The key
  appears in no log, commit or test. `record-lesson-voice.mjs --check` reports every line has its clip, and the
  lesson-voice test passes 30/30.

## The public move (S8, #4552)

S8 moved every name the `allow` list above held back, so that list is now empty. A test fails if any name comes
back to it. Where each name went:

- The Buttondown list the landing waitlist posts to is `feybon`; the owner renames it before the merge (owner,
  2026-12-26).
- The repository is `Laticent/feybon`; the owner renames it in GitHub, which forwards the old URLs. Its earlier
  owner's URL, its GitHub Pages URLs, the clone path, the runner path and the folder a clone makes follow it.
- The site, the docs and the Playground are at feybon.com (GitHub Pages). The Studio is at the root of
  feybon.studio, its own Cloudflare Pages project, built from the same site by
  `docs/scripts/stage-studio-origin.mjs` and published by `studio-publish.yml`. feybon.com serves no Studio: its
  deploy drops the Studio page and every build file only it uses (`docs/scripts/stage-site-origin.mjs`), so
  feybon.com/studio/ is a plain 404, with no forward (the owner, 2026-12-26: "it can't be a thing. no forwarding").
- The old domain and feybon.org forward each page to the same path on feybon.com with a 301, once the owner and the
  command center set their Cloudflare redirect rules; `npm run check:domain-redirects` checks every sitemap page.
  **Changed 2026-12-26:** the old domain's forward was cancelled (the owner: "it is best to avoid the old url. i dont
  want the legal trouble of forwarding"), and its web records were deleted on 2026-12-26. Only feybon.org forwards;
  the old domain answers nothing. feybon.org's home page goes to feybon.com/overview/ (the owner, 2026-12-26: "i am
  also wanting feybon.org to point to https://feybon.com/overview/"); `check:domain-redirects` expects it.
- The old `.dev` domain was never ours: every mention is feybon.com.
- PR previews deploy to the `feybon-docs` Pages project on the Laticent account; its host is one constant,
  `PREVIEW_ORIGIN` in `docs/scripts/csp.mjs`.

The codemod gained four S8 rules, so a branch cut before the move gets the same addresses: the old domain and any
`.dev` host become feybon.com, the old preview host becomes `feybon-docs`, and the earlier owner's repository URL
becomes `Laticent/feybon`. The published routes ledger keeps the old spec acronyms for good, because a published
address never changes; the acronym rules' excludes say so.
