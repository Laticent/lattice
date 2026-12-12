# AGENTS.md — authoring Lattice decks with an AI agent

Each slide opens with its record, `@meta{NAME}`, written inside an HTML comment.

Lattice renders boardroom-quality PDFs from Markdown. A deck is a Lattice
Flavored Markdown (LFM) file, rendered by Lattice's own engine, and each
slide opts into a **component** with a `<!-- @meta{<name>} -->` record
and fills its slots with ordinary Markdown. The engine reads only `@meta`
records: an old `<!-- _class: <name> -->` comment is a lint error, and
`lattice migrate meta` rewrites a whole deck. This file orients any AI agent (Claude Code, Copilot, Cursor, an
SDK agent) toward authoring decks correctly. For engine/contributor work,
read `CLAUDE.md` and the `engineering/` docs instead. To find **where code lives**,
grep `dist/engineering/codemap.md` first: one line per folder, code part, plugin and
workspace library, with its purpose and layer (no clone? it is on the
[`dist-kits`](https://github.com/Laticent/lattice/blob/dist-kits/engineering/codemap.md)
branch). It stops at folders, so grep inside the folder it names. And before building any
script or tool, **grep** `dist/engineering/capabilities/` (the generated index of
every script, tool, and framework, one page per purpose; `dist/engineering/capabilities.md`
lists the pages) for what you were about to build, then open
the script or tool the row names — its own header is the long form. Extend what
exists rather than reinvent it; don't read the index top-to-bottom.

## Read these first

- **`design/skill.md`** — the deck-authoring contract. Read before writing
  any slide.
- **`design/design-system.md`** — the Function · Form · Substance · Finish
  model (§2) and how to discover components (§7). One read explains the
  whole catalog's shape.
- **`design/skills/`** — when the task is to *create a new* deck, theme,
  component, chart, finish, lens, or notes/reviews/captions from scratch: one
  self-contained skill per artifact (what good/bad looks like, the recipe, the
  gates). `design/skills/deck.md` is the from-blank deck walkthrough.

## The catalog — pick the right component

Every component is described in generated, always-current files. **Start with the
pick list** — the other two are bigger and answer later questions.

> **`dist/` is built, not committed.** `npm install` runs `prepare`, which generates
> these, and the SessionStart hook does the same — so in a normal checkout they are
> simply there. If they are missing, run `npm run build`. Working without a clone?
> The same files are published on the [`dist-kits`](https://github.com/Laticent/lattice/tree/dist-kits/agent) branch, inside a
> kit that routes by where you are putting it — start at its `README.md`, which costs each
> path in tokens. The Studio chat's own authoring primer is `authoring/primer.md`
> there, and `review/check.mjs` is a runnable, self-contained deck checker.

- **`dist/docs/components.pick.md`** — **the one to read when choosing.** One line
  per component: axes, **search tags**, **`capacity`**, its escalation target, and a
  one-line purpose. The whole 80-component catalog is ~6k tokens, so you can hold all
  of it, and one line per component means `grep -i comparison` returns rows rather
  than a walk through a 95k-token JSON document.
- **`dist/docs/components.json`** — the full machine record: slots, authoring
  skeleton, effective variants, **`density`** (how many WORDS each element gets
  before it overflows), `whenToUse` / `antiPatterns` / `related` prose, and the
  controlled vocabularies. This is what TOOLS read (the Studio's picker, deck export,
  the playground). **Don't load it to choose a component** — that is what the pick
  list is for, and the per-component detail you need after choosing is in that
  component's own `.docs.md` (HARD RULE #6).
- **`dist/docs/components.md`** — human-readable, the browsable edition (the
  docs-site component pages) adds a live filter by name, description, or tag, plus a
  live preview and an in-browser editor.

**Selecting by intent.** Each component carries 3–5 search tags — the
*searcher's* vocabulary (e.g. `swimlane`, `board-deck`, `percentage`,
`prioritize`). Match the author's intent words to tags in
`components.pick.md`, then confirm with the shortlisted component's `whenToUse` /
`antiPatterns` — in its `.docs.md`, or in `components.json` if you want several at
once. Don't pick from memory; the catalog is the source of truth.

**Count first, then filter by capacity.** A component overflows when you pour
more elements into it than it holds — the single most common authoring slip.
Before committing to a layout, **count your content** (how many items / rows
/ columns / code lines) and check the component's **`capacity`** in
`components.pick.md` (the `capacity` column is `axis:sweet/soft/hard`, with its
escalation target beside it; `components.json` carries the same as
`{ axis, sweet, soft, hard, escalateTo }`). `sweet` is the
ideal count; past `soft` it crowds; past `hard` it overflows. If your count
exceeds `hard`, **don't pick that component** — use one of its `escalateTo`
targets or split the content across slides. `lint:deck` flags a slide past
capacity (`capacity-crowd` suggests, `capacity-overflow` warns), but choosing
by capacity up front is the fix; the warning is the backstop. See
`engineering/decisions/2026-06-17-content-capacity-contract.md`.

**Then budget the words.** The right component with the right number of elements
still fails if each element is a paragraph. Where `capacity` bounds the element
COUNT, **`density`** bounds the WORDS per element: `{ axis, soft, hard }` — `soft`
is the brevity target (aim here), `hard` the ceiling past which it overflows.
Write each card / row / step to ~`soft` words; push detail to speaker notes.
**Universal chrome has its own word budgets** regardless of component — keep the
**eyebrow ≤ 5 words** (a label, not a sentence), the **slide title ≤ 10**, the
**subtitle ≤ 12**, a **key-insight ≤ 18** (one memorable sentence), and a
**status pill to one or two words**. The deterministic reviewer flags overruns as
suggestions (`density-crowd` / `density-overflow`, `verbose-eyebrow` /
`verbose-subtitle` / `verbose-key-insight`); writing tight up front is the fix.
See `engineering/decisions/2026-06-30-prose-density-budget.md`.

## Once you've picked one — read its agent contract

`components.pick.md` is for *picking* and `components.json` is the full machine
record behind it; each component's generated
`lib/components/<bucket>/<name>/<name>.docs.md` (a chart kind's:
`lib/plugins/chart-family/kinds/<name>/<name>.docs.md`) is for *authoring inside* the
one you picked (HARD RULE #6 in `CLAUDE.md`: open it before writing or editing
that slide). Its `## Agent contract` section, right after the header, is the
dense, scannable part — read it before the narrative below. In order, it
carries: the same `capacity`/`density` budgets already summarized above,
the **Slots** table you already see in `components.json`, then three
subsections that only appear where the manifest declares them:

- **Variant decision rule** — for components with more than one variant, the
  concrete signal that should drive the pick (e.g. audience, data shape),
  not just what each variant looks like.
- **Common mistakes** — authoring-time errors specific to this component
  (wrong nesting, a slot's exact structural requirement, a variant paired
  with the wrong data), distinct from `antiPatterns`, which is about whether
  to reach for the component at all.
- **Data shape** — for data-driven components, terse constraints on the data
  itself (cardinality, sort order, label length, unit consistency) beyond the
  generic `capacity`/`density` item-count budgets.

Not every component has all three yet — they're being backfilled
incrementally; when absent, fall back to the narrative `whenToUse` /
`antiPatterns` sections below the contract.

## Author, then lint, then render

```text
edit deck.md  →  npm run lint:deck -- deck.md  →  fix  →  render
```

- **`npm run lint:deck -- <file.md>`** — fast, no-render check for many of
  the markdown footguns the docs warn about. Run it on every draft and fix all
  errors before rendering. Rules include: card-style slides forbid the inline
  `- **Title.** body` shape (use the nested `- Title` / `  - body` shape);
  ordered-list "statement" components forbid `**bold**` inside items; unknown
  class words are flagged. `--json` gives machine-readable output; `--strict`
  fails on warnings too. **A clean lint is not a correct slide:** it does not
  yet check a slide against its component's slots (a missing `##` heading, `#`
  in place of `##`, or `-` where the layout reads `1.` all lint clean), so
  follow the component's `.docs.md` for those.
- **Render** (needs a Chromium; set `CHROME_PATH` in the cloud sandbox —
  see `engineering/gotchas.md`):

  ```bash
  CHROME_PATH=$(ls /root/.cache/puppeteer/chrome/linux-*/chrome-linux64/chrome | sort -V | tail -1) \
    npx lattice deck.md deck.pdf
  ```

  `npx lattice` finds the clone's own install. Outside a clone or a project with
  `@laticent/lattice` installed, write `npx @laticent/lattice`: the unscoped `lattice`
  package on npm is unrelated.

## The rules agents most often break

- **Card-style components use nested bullets, not inline bold.**
  `- Title` then `  - body`, never `- **Title.** body`. The linter catches
  this; so does the commit gate.
- **Bold is emphasis, never structure.** No layout reads `**bold**` as a
  title, label, term or value: the lead line is the title and the body nests
  under it; a `math theorem` card's label is its `### heading`. A bold lead on a
  structural layout is a `bold-lead` warning that `lint:deck --fix` rewrites.
- **Title slides:** `title silent` + a backtick-wrapped `` `eyebrow` `` +
  a plain subtitle paragraph. See `components.json` → `title`.
- **No hand-editing generated files** (`dist/**`, `<name>.docs.md`,
  `<name>.gallery.md`, the snippets file). Edit the manifest and regenerate.
- **Tags, slots, and skeletons come from the catalog**, not from training
  memory — they change as the engine evolves.
- **A raw `<script>` in a deck must do its work synchronously.** The export
  captures the page at the `load` event (plus an explicit wait for deferred
  media) and does **not** wait on `setTimeout` / `fetch` / a `Worker` reply — a
  slide painted from one of those ships empty into the PDF. (`requestAnimationFrame`
  is fine: it runs at the next paint, before the capture.) `lint:deck` flags it
  (`author-script-defers`) and the render names what had not run at capture. Only a
  plain `.html` export keeps your script live.
  See `design/skill.md` § Raw HTML in a deck.
