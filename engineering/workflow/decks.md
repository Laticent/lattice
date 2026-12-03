# Workflow — gallery and feature decks

## The gallery decks

Three top-level decks survive in `examples/` after the docs refactor.
Per-component prose lives in `lib/components/<name>/<name>.manifest.json`
and is rendered into `<name>.gallery.pdf` per component.

**The isolation rule reaches the two HAND-CURATED decks below, and only
those.** The third top-level deck, `examples/data-viz-gallery.md`, is
GENERATED from the live chart + math manifest set by
`tools/build-showcase-galleries.js`, and
`test/unit/tools/showcase-galleries.test.js` blocks every PR on it matching
what the generator composes. So a new chart component **must** land in that
deck in the same change that adds the component — holding it back for a
post-review graduation commit turns CI red, which is the opposite of what
HARD RULE #8 asks for. Regenerate with `npm run build:showcase-galleries`;
never hand-edit it. This paragraph exists because the section said "three
decks", listed two, and never said the third was generated — which read as
a HARD RULE #8 violation in a PR that was correct.

**Regression baseline** — page counts asserted in CI (each test file
inlines its expected count; the 58 per-component galleries derive
theirs from `expectedGallerySlideCount(manifest)`):

| Deck | npm script | Slides |
| --- | --- | --- |
| `test/integration/baseline-decks/gallery.md` | `npx lattice test/integration/baseline-decks/gallery.md …` | 120 |


A page-count drift on either fails `npm run test:integration`.

**Editorial long-runner** — stable, hand-curated, not page-count
asserted (but still long-running and shared):

| Deck | npm script | Purpose |
| --- | --- | --- |
| `examples/gallery-jargon.md` | `build:gallery-jargon` | Decision-framework deck |

## Feature decks

**Every branch whose change a human can SEE ON A SLIDE ships a per-feature
demo deck.** This is how reviewers see the work: a small, focused PDF on the
branch, linked directly from the PR body. The trigger is the rendered
surface, not the word "feature" — a layout, modifier, token, theme or chart
change owes one; tooling, infra, export plumbing and docs work that renders
no new or changed slide surface does not, and owes its evidence in the PR
body instead (HARD RULE #9). It is independent of all six long-running
decks listed above.

**Feature/fix content is isolated to the feature deck until merge.** Do
not add new slides, new modifiers, or new copy into any of the six
long-running decks while the feature is in development — the
regression baseline would churn (page counts, parity tests) on every
iteration, and the editorial decks would lose their hand-curated
coherence. The long-running decks pick up the new layout in a separate
"graduation" commit after the feature has been reviewed and approved.

### Authoring

*These steps are for a branch that owes a deck by the trigger above. A branch
that renders no new or changed slide surface skips this section entirely and
carries its evidence in the PR body instead — the before/after numbers, the
measured table, the arm that proves the thing can fail.*

1. Create `examples/<feature-slug>.md`. The slug matches the branch noun
   (e.g. branch `feat/legal-layouts` → `examples/legal-layouts.md`,
   branch `fix/mermaid-catdeep` → `examples/mermaid-catdeep.md`).
   Features whose primary purpose is "demonstrate a code-level feature"
   (rather than "showcase a real-world deck") should instead live with
   the feature implementation — see `lib/base/_logo/` for an example
   of a feature demo colocated with its docs and sample asset.
2. Keep the deck small — title slide, one slide per surface the work
   changes, closing. Six to ten slides is the comfortable cap.
3. Use the same front matter as the galleries (`marp: true`, `theme:
   indaco`, `pagination: true`, a deck-scoped `header:`).
4. Author the slides as you would any boardroom deck — the eyebrow
   above the heading, the heading itself, the demo, and a one-line
   below-note explaining the change.

### Build

Run the emulator directly — no npm script is added per feature:

```bash
node lattice.js examples/<feature-slug>.md .scratch/<feature-slug>.pdf
```

That render is for your own look, so it goes to `.scratch/`, which git ignores. **Commit the `.md` only, never the PDF:**
the `lint` job fails a pull request that adds or changes a PDF
(`tools/check-no-pdf-in-pr.mjs`). CI's golden-diff job renders the new
deck and links its PDF in the PR comment, and the nightly bless bot
commits it to `main` after the merge
(`engineering/decisions/2026-10-06-goldens-bot-blessed.md` §2.3).

### Iteration cycle

Feature decks are built to iterate fast. Three rules keep the cycle
from churning:

**Design before code.** When a design decision is open ("rethink the
pill," "what glyphs make sense?"), write the model first: name the
axes you're working on, list the candidate moves, recommend one.
Confirm direction in a single round trip before touching CSS. This
avoids the "ship → critique → re-ship" loop that ends up costing
three or more build cycles to land what could be done in one.

**Bundle adjacent decisions.** When one design move depends on two
or three downstream picks, surface all of them in one
`AskUserQuestion`, not sequentially as each becomes evident. A
bundled question costs one round trip; three sequential ones cost
three build cycles.

**Atomic commits per design decision.** One thematic change (e.g.
"swap pill placement to meta-on-the-right") ships in one commit that
covers CSS + transforms + examples + docs together. The commit is
the unit of "this design move." Smaller mechanical splits (a typo in
a `<name>.docs.md` after the design ships) get their own commit.

### Share — during dev, `SendUserFile`; at PR end, the raw URL

The visual-iteration loop is **`npm run preview` + `SendUserFile`**
for every change. The preview tool auto-detects scope from
`git diff`:

| Level | What changed | What's built + diffed |
|---|---|---|
| **L0** | tests, docs, manifest, README | nothing |
| **L1** | one deck source, one `example.md` | that deck only |
| **L2** | per-component CSS or transform | every deck using the component |
| **L3** | shared CSS, engine, theme | all decks; top 5 diffs surfaced |

Output is a list of file paths (PDFs + per-page diff PNGs). The
agent reads the list and `SendUserFile`s each one. The user reviews
the bytes directly in chat — no commit, no push, no remote round-trip.

```
edit source  →  npm run preview [-- <deck>]  →  SendUserFile <files>
```

For desktop: `npm run preview:watch -- <deck>` runs a file watcher
that rebuilds on save and opens the PDF in the default viewer (which
auto-reloads). For VS Code users, the marp-vscode preview pane is the
fastest inner loop — no preview tool needed.

**No PDF in a pull request.** The nightly bless bot
(`.github/workflows/golden-bless.yml`) is the one writer of committed
PDFs: it re-renders every golden that drifted on `main`, renders the
first PDF of a deck or gallery merged without one, and opens one PR that
merges itself; a golden that breaks the page-shape invariant is held and
named in the digest and as a yellow run annotation every night, and the night stays green; a golden the check cannot vouch for
is held and turns the night red (`engineering/decisions/2026-11-16-blessing-invariants-attribution.md`;
the owner's decision of 2026-11-29). A pull request shows its visual change through
golden-diff's rendered before/after, and links the PDF of any new deck.
The pre-commit hook that used to render and stage PDFs is gone; for a
local look, `node tools/build-staged-pdfs.js <deck.md>` renders without
staging, and `npm run preview` shows the slides. Put any PDF it writes
back (`git checkout -- '*.pdf'`) before committing.

**At PR end, paste the link to the rendered PDF** on its own line, plain
text, last paragraph of the reply — for external reviewers who don't have
the `SendUserFile` deliverable in their feed. It is the "New on this PR,
rendered by CI" link in the PR's golden-diff comment (the PDF is not on
the branch: pull requests do not commit PDFs).

Use `raw.githubusercontent.com`, never `github.com/.../blob/...`
(lower-fidelity web preview) or `github.com/.../raw/...`
(302-redirects).

### Link the Cloudflare preview in the PR body

When a PR changes what the docs site renders, **end the PR body** with the
Cloudflare Pages preview link (last content line, before any footer) so
reviewers can open the live build:

```
🔍 Live preview: https://<alias>.lattice-docs-5ji.pages.dev/
```

**Only include it when the diff actually changes the site.** Cloudflare
rebuilds a preview for every PR, but it only differs from production when
the PR touches a path the docs deploy rebuilds from — `docs/`, `dist/`,
`themes/`, or `lib/` (the same trigger set as
`.github/workflows/docs.yml`). A PR that touches none of those (tests,
`engineering/` docs, CI config) doesn't change the rendered site, so the
link is noise — omit it.

`<alias>` is the **deterministic branch alias**: the head branch name
lowercased, with every non-alphanumeric character replaced by `-`, then
**truncated to 28 characters with any trailing `-` stripped**. It always
points at the branch's latest preview and refreshes on every push.
`lattice-docs-5ji` is the project's fixed preview host.

The 28-character truncation is the part that bites, and this doc got it wrong
until #1292: `claude/default-slide-layout-1292-j05qci` sanitizes to
`claude-default-slide-layout-1292-j05qci` (39 chars), and Cloudflare served it
at `claude-default-slide-layout` (27) — so the link built from the un-truncated
name 404s. The example this section used to carry,
`claude/live-preview-l2eb0c` → `claude-live-preview-l2eb0c`, is 26 characters
and therefore never revealed it. **The `docs-preview` bot comments the real
alias on the PR within a minute or two — read it from there rather than
deriving it, and fix the body if they disagree.**

- The URL **404s until the first preview build finishes** (~1–2 min).
  That is expected timing, not a broken link — it resolves once
  Cloudflare deploys.
- The DNS-label limit (63) is NOT the binding constraint — Cloudflare's own
  28-character branch-alias cap is, and it applies long before 63. Truncate as
  above, or take the alias from the `docs-preview` bot comment.
- The per-deployment URL (`<random-hash>.lattice-docs-5ji.pages.dev`) is
  **not** predictable — always use the branch alias, never the hash.

### When the deck retires

Feature decks live on the branch. They are not deleted when the branch
merges — they stay in `examples/` as a permanent record of what each
feature looked like at ship time, and as ready-made source for the
gallery editor to fold into the long-running decks if the layout
graduates from "new" to "documented". Treat them like
`chart-family-experiment.md` and `image-concepts.md`.
