---
name: import
description: "Use when bringing outside content into Lattice: pasted Markdown, a Marp deck, a PowerPoint or PDF, then cleaning the result into the house deck shape."
kind: operate
studio: false
---

# Skill — Bring outside content into Lattice

Each slide opens with its record, `@meta{NAME}`, written inside an HTML comment.

> Get someone's existing material — a Markdown doc, a Marp deck, a PowerPoint
> — into a Lattice deck that lints clean and argues like a Lattice deck.

**Read this when** the ask starts from content that already exists somewhere
else: "turn these notes into slides", "port my Marp deck", "import this
PowerPoint". **You'll produce** one `.md` deck in house shape: front matter,
one claim per slide, a component per slide, `lattice lint` clean.

The honest summary first: **Lattice opens Markdown and its own exports
losslessly. It does not convert a foreign PowerPoint or PDF.** Everything else
is getting text into Markdown and then shaping it.

---

## The 10/10 bar

- **Nothing the author wrote is lost.** Every point in the source lands on a
  slide or in a speaker note. You reshape; you don't summarize away.
- **House shape, not a transcript.** Each slide has a `<!-- @meta{…} -->`
  record, a `##` heading that is a full sentence making a claim, and a body
  sized to its component.
- **Foreign syntax is gone.** No Marp theme names, Marp directive comments
  (`<!-- _class: … -->`, `<!-- paginate -->`), `![bg …]` keywords or remote images left for the linter to
  find.
- **Clean bytes.** LF line endings, no byte-order mark.
- **Lint-clean**: zero errors and zero warnings.

Mediocre looks like: a pasted document where every `##` became a slide titled
"Background", a Marp deck that still picks Marp's theme with the old key (`theme: gaia`), or a PowerPoint
"import" that is really a screenshot per slide.

---

## Mental model

Import is two steps, and only the first one is mechanical:

1. **Ingest** — get the content into a Lattice deck file. The format decides
   how (table below).
2. **Shape** — turn that text into one claim per slide with the right
   component. This is authoring, and it follows the `deck` and
   `edit-deck` skills.

**What opens directly.** The Studio's "Import deck…" (in the deck switcher and
the command palette) and dropping a file anywhere on the Studio both go
through one reader. It sniffs the file's bytes, not its name:

| You have | What happens | Fidelity |
|---|---|---|
| `.md` (also `.markdown`, `.mdx`, `.txt`) | Opens as the deck source | Lossless |
| `.lattice` (or one saved as `.zip`) | Opens with its comments and saved packages | Lossless |
| `.html` exported from Lattice ("Download as webpage") | Reads the deck out of the page | Lossless |
| `.pdf` / `.pptx` exported with "Re-openable in Lattice" (CLI: `--reopenable`) | Reads the `.lattice` carried inside | Lossless |
| A PDF or PowerPoint made anywhere else | **Refused**: "This PowerPoint has no editable deck inside…" | — |
| An image, Keynote file or other binary | Refused | — |

<!-- repo-only -->
The reader is `docs/src/components/studio/deck-import.ts`.
<!-- /repo-only -->

The refusal is deliberate: the reader never scrapes a rendered page into a
lossy draft. A PowerPoint importer that re-expresses slides as components is
a proposal, not a shipped feature.

<!-- repo-only -->
The refusal is recorded in `engineering/decisions/2026-06-16-lattice-export-format.md`;
the importer proposal is `engineering/decisions/2026-06-14-presentation-import.md`.
<!-- /repo-only -->

**How Markdown becomes slides.** The default `split: headings` starts a new
slide at the first `#` and at every `##`, and at every `---`. So a pasted
document already splits into slides — one per section — but each one is a
plain slide with a label heading. That is the starting point, not the result.

**Marp decks need one migration.** A Marp deck already uses `---` separators,
but its `<!-- _class: … -->`, `<!-- paginate: … -->` and other directive comments
are Marp's form, and the Lattice engine no longer reads them: each is a
`legacy-directive-comment` error. `lattice migrate meta deck.md` (or
`lattice lint --fix`, or the Studio's fix button) rewrites them all as
`<!-- @meta{…} -->` records. Marp's themes, its background-image size syntax and
the `marp: true` key do not carry over either. `lattice lint` names each one.

---

## Where it lives

- **Studio**: "Import deck…" (⌘K / Ctrl+K, or the deck switcher); drag a file
  onto the Studio. Pasting into the editor also works: the editor normalizes
  line endings on paste. Neither file picker filters by type, on any device:
  iOS grays out a `.lattice` under any `accept` list, so the reader sniffs the
  bytes instead and names a file that is not a deck.
- **Library**: its one Import (or a drop on the Library) takes a deck too:
  `.lattice`, a deck saved as `.zip`, `.pptx`, a Lattice webpage (`.html`,
  `.htm`), `.mdx` and a Lattice PDF. The deck lands on the Files tab as
  reference material, its slide text and speaker notes, so the chat can read it.
  Its card's "Open as deck" opens it through the same reader as "Import deck…".
  A `.zip` that holds a package still imports as a package; the bytes decide
  which. A webpage that holds no Lattice deck is refused with the reader's own
  message. The Library keeps a copy of a deck up to 50 MB; a bigger one is
  refused with a pointer to "Import deck…". A `.md` stays a plain reference
  file and gets "Open as deck": rebuilt from its stored text when that text is
  the file byte for byte, else from a copy of the file the Library keeps (a long
  deck cut at the reference cap, a BOM), and only when the file has slides:
  front matter or a `---` break. A long notes `.md` stays one copy with no DECK
  badge. A plain PDF, and a PowerPoint made
  elsewhere, land as reference only; a PowerPoint's pictures and audio never
  count toward the limit, since only its slides and notes are read.
- **CLI**: `npx @laticent/lattice deck.md deck.pdf` reads a Markdown file and strips a
  BOM and CRLF/CR line endings on the way in (`readFileOrDie` in `lattice.js`).
- **Lint**: `lattice lint <file>`; `--fix` applies the machine fixes.
<!-- repo-only -->
- **Line endings**: `.gitattributes` keeps the repo LF;
  `engineering/decisions/2026-08-04-line-endings-lf-boundaries.md` lists every
  place author text enters and is normalized.
<!-- /repo-only -->
- **The other direction**: the Studio's Share sheet writes a Marp bundle — that's export, not import.
<!-- repo-only -->
  In this repository, `npm run export:marp` writes one too.
<!-- /repo-only -->

---

## Recipe

1. **Identify the source** and pick the ingest route from the table above. For
   a foreign PowerPoint or PDF, get its text out first (copy each slide's
   title and body, or export an outline from the tool that made it) and paste
   it as Markdown. Pictures come across as files saved beside the deck.

2. **Normalize the bytes** if any tool other than the Lattice CLI or Studio will
   read the file:
   ```bash
   perl -0pi -e 's/\A\xEF\xBB\xBF//; s/\r\n?/\n/g' deck.md
   ```
   That strips a leading UTF-8 BOM and turns CRLF and lone CR into LF. The
   Lattice CLI and Studio already do this at the door, but a BOM has cost a
   wrong palette, a lost `size:` and an extra slide in tools that did not.

3. **Add the front matter** if the source has none, or replace a Marp one:
   ```yaml
   ---
   size: 4k
   palette: indaco
   pagination: true
   header: "Short deck name · Audience"
   ---
   ```

4. **Lint once, raw**, to see what the source brought with it:
   `lattice lint deck.md`. Typical findings on a Marp deck:

   | Rule | Source of it | Fix |
   |---|---|---|
   | `key-renamed`, then `unknown-palette` | the old key `theme:` (`theme: gaia` / `default`) | `--fix` writes `palette:`; then a Lattice palette name from the message |
   | `legacy-directive-comment` | every `<!-- _class: … -->`, `<!-- _footer: … -->` or other directive comment | `lattice migrate meta deck.md`, or `--fix`: each becomes a `<!-- @meta{…} -->` record |
   | `pagination-comment-retired` | `<!-- paginate: false -->` / `<!-- _paginate: … -->` | `no-pagination` in the slide's `@meta{class=…}` |
   | `image-marp-keyword` | any `![bg …](…)` line | `--fix`: Markdown's picture, `![A name](…)`, with the slide's `image` (`mirror` for left) or `bleed`; then name the photo |
   | `web-image` | a picture loaded from a URL | save it beside the deck, link by relative path |
   | `unknown-class` | a Marp class such as `invert` | a Lattice component, or delete it |
   | `card-style-inline-title` | `- **Title.** body` bullets | `--fix`, or nested `- Title` / `  - body` |

5. **Shape each slide.** For every slide: write the claim as the `##` heading,
   count the items, pick the component from `lattice layouts`,
   read its docs with `lattice layouts docs <name>` (HARD RULE #6), and
   pour the source's words into its skeleton. Long paragraphs become a short
   body plus a speaker note (`<!-- @note{…} -->` after the content). A Marp
   deck's plain-comment notes become `@note` with `lattice migrate notes deck.md`.

6. **Add the bookends** — a `title silent` slide and a one-sentence `closing
   silent` slide — if the source had none.

7. **Lint to clean, render, look.** `lattice lint deck.md`, then
   `npx @laticent/lattice deck.md deck.pdf`.

---

## The contract / skeleton

A pasted planning doc, as it arrives:

```markdown
# Onboarding plan

We want new hires productive in 30 days.

## Week 1

- Laptop setup
- Meet the team

## Week 2

- First ticket
```

The same content in house shape (lint-clean). The weeks became one
`cards-grid three` with a claim-heading, and the source's goal became the
title subtitle:

```markdown
---
size: 4k
palette: indaco
pagination: true
header: "Onboarding plan · Engineering"
---

<!-- @meta{title, class=silent} -->

# Onboarding Plan

`Engineering · 2027`

New engineers ship their first change in their second week, and own a service by day thirty.

---

<!-- @meta{cards-grid, class=three} -->

## Each week of the first month ends in something the new hire shipped.

- Week one
  - Laptop, accounts and a first pairing session with the team.
- Week two
  - A first ticket merged, reviewed by their buddy.
- Weeks three and four
  - On-call shadowing, then one small service of their own.

---

<!-- @meta{content} -->

## A named buddy answers the questions a wiki cannot.

Each new hire gets one engineer for the month who reviews their code and joins their first on-call shift.

---

<!-- @meta{closing, class=silent} -->

## Name a buddy before the start date.

`People team · onboarding@example.com`

We recommend assigning every buddy a week before the hire starts.
```

When the source is thin, ask the author for the missing facts rather than
inventing them. The example above assumes the author supplied weeks three and
four and the buddy detail.

---

## What good looks like

- A 40-section Markdown doc became 12 slides, because sections that made one
  point were merged and the rest went into speaker notes.
- A Marp deck kept every slide and every word; only front matter, directive
  comments (now `@meta` records) and image syntax changed, and lint is clean.
- A foreign PowerPoint was rebuilt from its text outline, and the author was
  told plainly that layout and pictures were not carried over automatically.
- Remote images were downloaded once and linked by relative path.

---

## What bad looks like

- **The transcript.** Every `##` of the source became a slide headed
  "Background", "Goals", "Next steps" — `label-title` on each. Fix: rewrite
  each heading as the claim that section makes.
- **The promised PowerPoint import.** Telling the author a `.pptx` from another
  tool will open. It will be refused. Fix: say so, and rebuild from its text.
- **Screenshots as slides.** Pasting a picture of each old slide. Nothing is
  searchable, lintable or restylable. Fix: rebuild from text.
- **Marp leftovers.** The old key `theme:` (`theme: gaia`), `<!-- _paginate: false -->`, `![bg
  left:30%]` still in the file. Fix: the table in step 4.
- **A slide with 140 words.** A pasted paragraph left whole. Fix: one claim on
  the slide, the rest in a speaker note.
- **Invented facts** to fill a component's slots. Fix: leave the slot out or
  ask.

---

## Ship checklist

- [ ] Ingest route matches the source format; a foreign PPTX/PDF was rebuilt
      from text, not "imported".
- [ ] LF endings, no BOM.
- [ ] Front matter is Lattice's: a real `palette:`, `size: 4k`, `pagination`,
      `header`.
- [ ] Every slide has a `<!-- @meta{…} -->` record and a claim-heading.
- [ ] Every point from the source is on a slide or in a speaker note.
- [ ] No remote images; no Marp-only directives or theme names.
- [ ] Title and closing bookends present, both `silent`.
- [ ] `lattice lint <file>`: no errors or warnings.
- [ ] Rendered and looked at.

---

## Common mistakes

1. **Trusting the file extension.** The Studio reads bytes; a `.pptx` mailed as
   `.zip` opens if Lattice made it, and a renamed foreign file is refused for
   what it is.
2. **Forgetting `split: headings`.** A source with `#` and `##` inside one
   `---` section becomes several slides. To keep a Marp deck's `---`-only
   splits exactly, either keep one heading per section or set `split: rule`.
3. **Skipping the raw lint.** It is the fastest list of what the source
   brought with it.
4. **Keeping a Marp class because it renders.** A class Lattice doesn't know
   gets no layout from it (`unknown-class`); pick the component the content needs.
5. **Leaving the author's labels as headings.** The import is where a
   document's section names turn into slide claims.
<!-- repo-only -->
6. **Writing your own ingest tool** without normalizing line endings and the
   BOM. Read the line-endings decision first; ingests are listed in
   `SANCTIONED_EOL_BOUNDARIES` in `tools/check-ownership.js`.
<!-- /repo-only -->

---

## Canonical sources

<!-- repo-only -->
- `docs/src/components/studio/deck-import.ts` — what "Import deck…" reads and
  refuses, and why.
- `docs/src/components/studio/library-deck-ref.ts` — how the Library keeps a
  deck as reference text and opens it with "Open as deck".
- `engineering/decisions/2026-08-04-line-endings-lf-boundaries.md` — LF, BOM
  and the ingest boundary list.
- `engineering/decisions/2026-10-05-reopenable-exports.md` — how a Lattice PDF
  or PPTX carries its own source.
- `engineering/decisions/2026-06-14-presentation-import.md` — the proposed
  (not shipped) importer for foreign decks.
- `spec/LFM-1.0.md` §2 and §6 — slide separators, front matter, and the Marp
  relationship.
<!-- /repo-only -->
- `lattice layouts docs registers` § The `split:` front-matter divider.
- The `deck` and `edit-deck` skills — shaping the
  imported text into a deck.
