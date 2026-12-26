# Workflow — gallery and feature decks

## The gallery decks

Three top-level decks survive in `examples/` after the docs refactor.
Per-layout prose lives in `lib/layouts/<name>/<name>.manifest.json`
and is rendered into `<name>.gallery.pdf` per layout.

**The isolation rule reaches the two HAND-CURATED decks below, and only
those.** The third, `examples/data-viz-gallery.md`, is GENERATED from the live
chart + math manifests by `tools/build-showcase-galleries.js`, and
`test/unit/tools/showcase-galleries.test.js` blocks every PR on it matching the
generator. So a new chart layout **must** land in that deck in the same
change (a later graduation commit turns CI red, the opposite of HARD RULE #8).
Regenerate with `npm run build:showcase-galleries`; never hand-edit it.

**Regression baseline** — page counts asserted in CI (each test file
inlines its expected count; the 58 per-layout galleries derive
theirs from `expectedGallerySlideCount(manifest)`):

| Deck | npm script | Slides |
| --- | --- | --- |
| `test/integration/baseline-decks/gallery.md` | `npx @laticent/feybon test/integration/baseline-decks/gallery.md …` | 120 |


A page-count drift on either fails `npm run test:integration`.

**Editorial long-runner** — stable, hand-curated, not page-count
asserted (but still long-running and shared):

| Deck | npm script | Purpose |
| --- | --- | --- |
| `examples/gallery-jargon.md` | `build:gallery-jargon` | Decision-framework deck |

## Feature decks

**Every branch whose change a human can SEE ON A SLIDE ships a per-feature
demo deck** (HARD RULE #9): a small, focused deck reviewers open from the PR
body. The trigger is the rendered surface, not the word "feature": a layout,
modifier, token, palette or chart change owes one; tooling, infra, export
plumbing and docs work that renders no new or changed slide surface owes its
evidence in the PR body instead. It is independent of the six long-running
decks.

**Feature/fix content is isolated to the feature deck until merge.** No new
slides, modifiers or copy in any of the six long-running decks during
development: the baseline would churn (page counts, parity tests) every
iteration and the editorial decks would lose their coherence. They pick up the
layout in a separate "graduation" commit after review and approval.

### Authoring

*For a branch that owes a deck. One that renders no new or changed slide
surface skips this and carries its evidence in the PR body: before/after
numbers, the measured table, the arm that proves it can fail.*

1. Create `examples/<feature-slug>.md`. The slug matches the branch noun
   (e.g. branch `feat/legal-layouts` → `examples/legal-layouts.md`,
   branch `fix/mermaid-catdeep` → `examples/mermaid-catdeep.md`).
   Features whose primary purpose is "demonstrate a code-level feature"
   (rather than "showcase a real-world deck") should instead live with
   the feature implementation — see `lib/base/_logo/` for an example
   of a feature demo colocated with its docs and sample asset.
2. Keep the deck small — title slide, one slide per surface the work
   changes, closing. Six to ten slides is the comfortable cap.
3. Use the same front matter as the galleries (`marp: true`, `palette:
   indaco`, `pagination: true`, a deck-scoped `header:`).
4. Author the slides as you would any boardroom deck — the eyebrow
   above the heading, the heading itself, the demo, and a one-line
   below-note explaining the change.

### Build

Run the emulator directly — no npm script is added per feature:

```bash
node feybon.js examples/<feature-slug>.md .scratch/<feature-slug>.pdf
```

That render is for your own look, so it goes to `.scratch/`, which git ignores. **Commit the `.md` only, never the PDF:**
the `lint` job fails a pull request that adds or changes a PDF
(`tools/check-no-pdf-in-pr.mjs`). Moving a folder is fine: a rename whose bytes did not change passes. CI's golden-diff job renders the new
deck and links its PDF in the PR comment, and the nightly bless bot
commits it to `main` after the merge
(`engineering/decisions/2026-10-06-goldens-bot-blessed.md` §2.3).

### Iteration cycle

Three rules keep the cycle from churning:

**Design before code.** With a design decision open ("rethink the pill"),
write the model first: the axes, the candidate moves, one recommendation.
Confirm direction in one round trip before touching CSS, not "ship →
critique → re-ship" over three or more build cycles.

**Bundle adjacent decisions.** When one move depends on two or three
downstream picks, ask them all in one `AskUserQuestion`: one round trip, not
three build cycles.

**Atomic commits per design decision.** One thematic change ("swap pill
placement to meta-on-the-right") is one commit covering CSS, transforms,
examples and docs. A later mechanical fix (a typo in a `<name>.docs.md`) gets
its own commit.

### Share — during dev, `SendUserFile`; at PR end, the raw URL

The visual-iteration loop is **`npm run preview` + `SendUserFile`**
for every change. The preview tool auto-detects scope from
`git diff`:

| Level | What changed | What's built + diffed |
|---|---|---|
| **L0** | tests, docs, manifest, README | nothing |
| **L1** | one deck source, one `example.md` | that deck only |
| **L2** | per-layout CSS or transform | every deck using the layout |
| **L3** | shared CSS, engine, palette | all decks; top 5 diffs surfaced |

It prints file paths (PDFs and per-page diff PNGs); `SendUserFile` each
one, and the user reviews them in chat with no commit or push.

```
edit source  →  npm run preview [-- <deck>]  →  SendUserFile <files>
```

For desktop: `npm run preview:watch -- <deck>` runs a file watcher
that rebuilds on save and opens the PDF in the default viewer (which
auto-reloads). For VS Code users, the marp-vscode preview pane is the
fastest inner loop — no preview tool needed.

**No PDF in a pull request.** The nightly bless bot
(`.github/workflows/golden-bless.yml`) is the one writer of committed PDFs: it
re-renders every golden that drifted on `main`, renders the first PDF of a deck
or gallery merged without one, and opens one self-merging PR. A golden that
breaks the page-shape invariant is held and named in the digest and as a yellow
annotation every night, and the night stays green; one the check cannot vouch
for is held and turns the night red
(`engineering/decisions/2026-11-16-blessing-invariants-attribution.md`; the
owner's decision of 2026-11-29). A PR shows its change through golden-diff's
before/after and links any new deck's PDF. For a local look,
`node tools/build-staged-pdfs.js <deck.md>` renders without staging (the old
staging pre-commit hook is gone) and `npm run preview` shows the slides; put
any PDF it writes back (`git checkout -- '*.pdf'`) before committing.

**At PR end, paste the link to the rendered PDF** on its own line, plain text,
last paragraph of the reply, for reviewers without the `SendUserFile` feed: the
"New on this PR, rendered by CI" link in the golden-diff comment (the PDF is not
on the branch).

Use `raw.githubusercontent.com`, never `github.com/.../blob/...`
(lower-fidelity web preview) or `github.com/.../raw/...`
(302-redirects).

### Link the Cloudflare preview in the PR body

When a PR changes what the docs site renders, **end the PR body** with the
Cloudflare Pages preview link (last content line, before any footer) so
reviewers can open the live build:

```
🔍 Live preview: https://<alias>.feybon-docs.pages.dev/
```

**Only include it when the diff actually changes the site.** Cloudflare
rebuilds a preview for every PR, but it only differs from production when
the PR touches a path the docs deploy rebuilds from — `docs/`, `dist/`,
`palettes/`, or `lib/` (the same trigger set as
`.github/workflows/docs.yml`). A PR that touches none of those (tests,
`engineering/` docs, CI config) doesn't change the rendered site, so the
link is noise — omit it.

`<alias>` is the **deterministic branch alias**: the head branch name
lowercased, with every non-alphanumeric character replaced by `-`, then
**truncated to 28 characters with any trailing `-` stripped**. It always
points at the branch's latest preview and refreshes on every push.
`feybon-docs.pages.dev` is the project's preview host (`PREVIEW_ORIGIN` in `docs/scripts/csp.mjs`).

The 28-character truncation bites (#1292): `claude/default-slide-layout-1292-j05qci`
sanitizes to 39 characters, Cloudflare served it at `claude-default-slide-layout`
(27), and the un-truncated link 404s. **The `docs-preview` bot comments the real
alias on the PR within a minute or two: read it from there rather than deriving
it, and fix the body if they disagree.**

- The URL **404s until the first preview build finishes** (~1–2 min).
  That is expected timing, not a broken link — it resolves once
  Cloudflare deploys.
- The binding limit is Cloudflare's 28-character alias cap, not the DNS label's 63.
- The per-deployment URL (`<random-hash>.feybon-docs.pages.dev`) is
  **not** predictable — always use the branch alias, never the hash.

### When the deck retires

Feature decks are not deleted at merge: they stay in `examples/` as the record
of each feature at ship time and as source for folding into the long-running
decks when a layout graduates. Treat them like `chart-family-experiment.md` and
`image-concepts.md`.
