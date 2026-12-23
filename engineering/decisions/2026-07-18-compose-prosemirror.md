---
status: in-progress
summary: Compose — a rich, calm editing MODE of the Studio editor pane (the "Quiet Page" design), rebuilt on ProseMirror as ONE continuous document (Option B) after an adversarial trio found the first Lexical version structurally unfit (lossy nested-list round-trip; corruption on selection; N stacked editors couldn't span slides). A DOM-less deck-model core (docs/src/lib/compose) round-trips a deck's markdown losslessly incl. the nested KPI/cards grammar; a quiet left-margin grammar gutter applies Lattice's registers to the caret's block, and a floating bar over a text selection applies inline marks (Bold/Italic/Code). Both modes read/write the same source (HARD RULE #1). Slices 1–3 + hardening + the selection bar + exact registers + math-lock + the real `--spectrum` trim + a mobile polish pass landed and verified on the real Studio. Authoring comments are a hidden node as of 2026-09-15 (a quiet `note` chip), which also closed a corruption: a multi-line comment used to parse as prose + an indented code block and re-serialize its `-->` inside a fence, putting an empty `pre` on the rendered slide.
---

# Compose — the rich-markdown editing mode, on ProseMirror

**Date:** 2026-07-18 · **Status:** in-progress (slices 1–3 landed; hardening + selection bar pending)
**Surface:** the docs-site Studio editor pane (`docs/src/components/studio`, `docs/src/lib/compose`)

## The problem

Markdown is a wall for the non-technical author (the literal "what is markdown?"
user). Compose is a second editing MODE of the Studio editor pane — a rich, calm
writing surface — beside the existing CodeMirror Markdown mode. Both read and write
the **same `source` string**, so the render engine keeps its single source of truth
(HARD RULE #1) and flipping modes never loses work.

## How we got here (so the next agent doesn't re-litigate it)

1. **Editing model.** We evaluated per-slide form-filling (rejected — "forms are an
   anti-pattern, we have AI now"), a per-slide WYSIWYG widget (rejected — "an
   absolute no-go"), and settled on: **rich-markdown text editing + toolbar-assisted
   assembly + AI-assisted refinement**, with the deck as **one continuous note**
   (Option B), not per-slide.
2. **First substrate — Lexical.** A working spike shipped, then an adversarial trio
   found it structurally unfit: the markdown round-trip **flattens nested lists**
   (KPI / cards / stats — most boardroom slide types, HARD RULE #5's card grammar),
   and it fired that lossy export on mere **selection** — read-only contact corrupting
   the deck. Its "one note" was really N stacked editors that could not do cross-slide
   select / copy / undo.
3. **The fork (mocked for the human pick).** A · stacked-containment (keep Lexical,
   prose-first); B · one true document; C · prose-only. Chosen: **B**, on
   **ProseMirror** — after proving (and this is the crux) that the round-trip loss was
   a *shortcut* (the generic `@lexical/markdown` transformer), **not** an ecosystem
   ceiling. ProseMirror's markdown-it layer round-trips nested lists losslessly; a
   custom contenteditable engine would be reinventing ProseMirror (HARD RULE #15).

## The architecture

Three layers, Cadenza-shaped at the bottom:

- **`lib/compose/deck-source.ts`** — pure deck split/join (front-matter + per-slide
  directives + prose), on the SHARED engine splitters, CRLF-normalized, fence-aware.
- **`lib/compose/deck-markdown.ts`** — the Lattice-configured ProseMirror markdown
  serializer (`-` bullets, HARD RULE #5) + slide-prose parse/serialize. The lossless
  round-trip lives here; it is DOM-less and framework-free (spin-off ready).
- **`lib/compose/deck-doc.ts`** — the ONE-document schema (`doc → slide+`, each slide
  carries its directives, front-matter on the doc) + `deckToDoc` / `docToDeck`.
- **`components/studio/ComposeView.tsx`** — the ProseMirror editor view, the Quiet
  Page chrome, and the `source` binding.

Because it is **one document**: selection / copy / undo span slides, and a stray
`---` typed in prose is just text — only the slide-node boundary makes a slide, so
boundaries can't be corrupted (the containment win of the stacked model, kept,
without its fragmentation).

## The design — the Quiet Page

The winner of the 5-way design competition (`calm`, 8.6), hardened toward 9.5. A
serif writing surface whose only chrome is a **quiet grammar gutter**: Lattice's
registers (H1 / H2 / Eyebrow / Key-insight / Below-note) as a faint left rail, LIT
for the block the caret is in, click-to-apply (the register transform). The empty
margin becomes the toolbar; restraint is the statement. Light + dark.

Inline formatting is the gutter's complement: a **floating selection bar** (Bold /
Italic / Code) rises over a non-empty text selection — portaled to `<body>` so it
clears the surface's `overflow:hidden` and `container-type` clipping — and flips below
the selection near the viewport top. The gutter owns BLOCK registers; the bar owns
INLINE marks, so the two never overlap. On **touch** the bar stands down entirely
(`canFloatBar` gates on `(hover:hover) and (pointer:fine)`): the OS selection menu
(Cut/Copy/Paste + Format B/I/U) owns formatting there — its Bold/Italic map to our marks,
Underline no-ops (the engine has no underline; it'd be off-model `<u>` HTML).

**Per-slide control bar.** Each slide is a ProseMirror NodeView carrying a control bar ON
its top divider line — collapse at the left edge, insert/delete centered, move up/down at
the right edge — shown only when the caret is inside that slide (a `cs-slide-active` node
decoration computed from the selection, so it works on touch without a hover). Structural
ops rebuild the doc from the SAME node instances — so every unmoved slide keeps its identity
and `emitDeck` re-emits its exact `raw` bytes (a locked table survives a reorder
byte-for-byte) — and carry a `slideOp` meta so the structural guard lets the intentional
count/lock change through. Collapse is view-only: it lives in a plugin as a node decoration
(NOT on the view instance, which a real click can make ProseMirror rebuild), so it maps
through edits and survives a nodeView recreation. The divider line spans the full slide
width and is painted with the deck's STRUCTURAL TRIM (`spectrum-trim:`, read from the
front-matter) — the same register that colors the rendered deck's `hr` rules and table
rails — so the Compose dividers preview the deck's chosen trim (off = accent hairline,
restrained = accent ramp, on = the deck's REAL `--spectrum` ribbon). `--spectrum` is now
emitted onto the generated per-palette token blocks (`tools/build-docs-portal.js` →
`lattice-tokens.generated.css`), so it's in the Studio's token scope and the `on` trim
shows the true palette rainbow rather than a fallback ramp. The control icons are lucide,
matching the filmstrip (ArrowUpToLine/ArrowDownToLine move, Plus/Trash2, chevrons collapse).

**Palette + responsive.** All chrome is on the studio's real tokens (`--bg`, `--bg-alt`,
`--border`, `--text-body`, `--text-heading`, `--text-muted`, `--accent`, `--accent-soft`),
so it palettes light+dark with the shell. (An earlier pass invented `--rule` / `--surface-*`
/ `--text-faint`, which don't exist in the Studio and silently fell back to light-only
colors — the cause of the invisible dark-mode divider, the muddy gutter gradient, and a
near-invisible selection bar; all rebound and the gradient removed.) On **mobile
(≤640px)** the left grammar rail becomes a thumb-reachable **bottom bar** (the cramped,
low-contrast left rail was the phone pain point); desktop/tablet keep the left rail.

## Hardening (two adversarial trios' findings, folded)

Two trios (red-team · Munger inversion · independent checker) ran against the ProseMirror
engine. Both confirmed it is safe as the opt-in mode (default is Markdown; no XSS / HARD
RULE #22 path; no gate violated; front-matter, directives, nesting, raw-HTML engine
content, and empty slides all round-trip **with evidence**). Findings, all fixed with tests
and verified on the real built Studio (HARD RULE #23):

- **Thematic-break slide split (was CRITICAL).** `***` / `___` / `- - -` (valid engine
  `<hr>` forms) serialized to a bare `---`, the deck's slide separator — the first Compose
  touch split the slide and dropped the next slide's `_class`. Fixed: the `horizontal_rule`
  serializer emits `***`, which `splitSlides`' `/\n-{3,}\n/` can never match.
- **Count-change corruption + accidental slide merge (was CRITICAL — 2nd trio, three
  independent reproductions).** Backspace at a slide start (`joinBackward`), Delete at its
  end, or a cross-slide selection-delete merged two slides into one, **silently dropping the
  merged-away slide's `_class`**; and because the slide count changed, the old positional
  `emitDeck` fell through to a whole-deck lossy reserialize that **flattened untouched table/
  HTML slides elsewhere**. Two fixes: (1) `emitDeck` reuse is now keyed on node IDENTITY via
  a `Map`, not position — an untouched slide stays byte-exact through ANY count change; (2) a
  `filterTransaction` structural guard blocks any transaction that changes the slide count,
  so an accidental merge/split can't happen (`deck-doc.ts`, `ComposeView.tsx`; tests in
  `deck-doc.test.ts`).
- **Editing a rich slide flattens it (was HIGH).** Edit-local emit only protects UNTOUCHED
  slides; directly editing a slide that carries a construct Compose can't round-trip (a
  table, block HTML, strikethrough, tasklist, footnote) reserialized it lossily. Fixed: such
  slides are detected (`hasLossyConstruct`) and marked `locked` — the structural guard blocks
  edits to them (identity never changes → always emits `raw`), and they render dimmed with an
  "edit in Markdown" badge. So every Compose slide is either fully-editable prose (lossless
  round-trip) or a byte-immutable locked slide.
- **Edit-local emit (the master mitigation).** `docToDeck` re-serialized the WHOLE deck on
  every keystroke; now `emitDeck` re-serializes only the slide whose node identity changed,
  and every untouched slide re-emits its ORIGINAL `raw` bytes verbatim.
- **Resync race (was HIGH — 2nd trio).** An external `source` change arriving while Compose
  held focus was parked and flushed on blur — but if the user kept typing after the park, the
  stale snapshot replayed over their edits on blur. Fixed: a local edit clears the pending
  park (favor the actively-typing author); the dead lossy-serializer dedupe guard was removed.
  **Superseded 2026-12-18 (#4264):** an outside change no longer parks while Compose has focus.
  It lands at once, in place: only the slides it changed are replaced, in one transaction, and
  the author's caret and selection map through it (`applyInPlace`, the path a Filo undo already
  took). A hidden tab keeps its focus, so the park waited for a blur that never came, and
  Compose went stale while every other view showed the edit (#4257). Two holds remain, each
  until it ends: an IME composition and a note field being written
  (2026-10-21-compose-point-and-click.md). The author's edits during either merge onto the
  held change (`applyOnto`) rather than superseding it. Folds follow their slides by text, and a
  caret in a moved slide follows that slide (same text, else the hub's slide).
- **Selection-bar throw could swallow a keystroke's emit (was LOW).** `computeSelBar`'s
  `coordsAtPos` now runs LAST and guarded, so it can never abort the transaction before the
  edit is emitted.
- **Sticky failure + register gaps + note register.** Parse failure no longer sticks across
  decks; the `note` register toggles and is paragraph-scoped.

## Known limits (tracked)

- Slides with block HTML / strikethrough / tasklist / footnote / **math** are **locked
  read-only** in Compose (edited in Markdown mode) — a deliberate guard, not a bug. Math uses
  the ENGINE's own currency-safe detector (`lib/engine/math-detect.mjs`'s `sourceHasMath`), so
  `$a_1$` locks a slide but a `$400M` figure does not — the lock matches what the engine
  actually renders. Making each of these editable-and-lossless (real schema nodes) is the
  path forward. **Tables took that path (2026-07-19):** GFM tables are now real, editable,
  losslessly-round-tripped nodes, so a table slide edits in place — see
  `2026-07-19-compose-table-editing.md`. (A cell that itself holds one of the still-unmodeled
  constructs above keeps the slide locked, so the guard degrades safely.)
- ~~Non-`_` HTML comments (speaker notes / captions) inside prose round-trip byte-stable but
  show as literal editable text — no dedicated hidden node yet.~~ **RESOLVED 2026-09-15** — and
  the claim it made was half wrong, which is the more useful half of this entry. Comments now
  take the same path tables did: a real schema node (`docs/src/lib/compose/comment-block.ts`),
  parsed by a markdown-it block rule, carrying the comment's SOURCE BYTES and writing them back
  verbatim.
  **A RUN of comments is ONE control.** Adjacent comments are the common case — a `caption:`, a
  `describe:` and a note all belong to the same slide — so they render as pills on one row, labeled
  by CHANNEL (`lib/authoring/notes-core.js`'s classification, mirrored with a parity test), with
  exactly one open and its words in a shared panel below. The open state is PLUGIN state keyed by
  document position and the panel is a WIDGET DECORATION after the run, not per-view state: a
  nodeView cannot see its siblings, and ProseMirror maps the decoration through every transaction,
  so the panel follows its own note through inserts, deletes and undo. The first version rendered
  one box per comment with its own Remove button, which on a three-comment slide was three
  identical stacked "NOTE" panels.
  **Removal is a second deliberate act** inside the opened panel. Letting the pill's mousedown reach
  ProseMirror was tried, because it enables the ordinary atom gesture (click, Backspace) — and
  reverted, because with an atom selected the next printed character REPLACES it, so reading a note
  and carrying on typing destroyed it. On a LOCKED slide the control is disabled and says to edit in
  Markdown rather than being filtered by the structural guard and looking like it worked; that is
  reachable by accident, because a note containing `~~` or `$math$` locks its own slide.
  **Two scope lines keep the node off text the slide renders.** `<!-->` and `<!--->` carry their
  terminator inside the opener, so the scan starts at the opener as markdown-it's does — skipping it
  swallowed the following prose into the comment. And the rule registers where the engine's own
  `html_block` sits (before `heading`), because after `lheading` a `---` inside a comment is read as
  a setext underline and the comment's first line becomes a visible `<h2>`. A comment inside a LIST
  ITEM stays prose: lifting it out splits the item's paragraph and markdown-it renders the list
  loose, which changes what ships.
  **"Round-trip byte-stable" held only for a ONE-LINE comment.** With `html: false` the parser
  does not drop HTML, it declines to model it — so a comment fell through as prose, and a
  multi-line one was reflowed onto a single line. A comment with a blank line inside was worse:
  its indented continuation parsed as an INDENTED CODE BLOCK, so the serializer emitted the
  closing `-->` inside a fence, and the engine (`commonmark` + `html: true`) then read the fence
  opener as part of the comment and left the closer as a block of its own — an empty
  `<pre><code></code></pre>` on the rendered slide. One keystroke on such a slide was enough. 25
  multi-line comments across 7 shipped decks were exposed, 14 of them the blank-line variant.
  **Two scope lines stayed as they were**, because both already behaved correctly: an INLINE
  comment (`text <!-- x --> more`) is part of its paragraph, and a comment with trailing content
  on its closing line is a paragraph too — annexing either would split the author's line. A
  comment inside a fence stays code (the rule registers after `fence`).
  **Inline HTML is NOT covered** and still shows as a raw tag; it round-trips byte-exact, so it
  is untidy rather than dangerous. Block HTML and entity-encoded tags still lock the slide.
- The grammar-gutter register read is now EXACT — it mirrors the engine's positional rules
  (`base.modifiers.css`) rather than pattern-matching: a code label is an Eyebrow before a
  heading / a Subtitle after one (the gutter gained a 6th **Subtitle** register); a blockquote
  is Key-insight ONLY when trailing; an em-dash paragraph is Below-note ONLY when trailing.
  **A comment is invisible to that read LOOKING FORWARD, and not looking back (2026-09-15).** The
  asymmetry is the whole finding, and it was got wrong twice before it was measured per register —
  each slide rendered twice, with and without a comment in the gap, and the output diffed:

  | register | comment in the gap | `slideContext` |
  |---|---|---|
  | eyebrow (label **before** h2) | still hoisted | SKIP (`next`) |
  | **subtitle** (label **after** h2) | **subtitle is lost** | **DO NOT SKIP** (`prev`) |
  | key-insight (trailing quote) | still harvested | SKIP (`isLast`) |
  | below-note (trailing em-dash) | still a note | SKIP (`isLast`) |

  Three of those are the TRANSFORM counting elements only (`harvestBody` in `lib/core/coda.js`
  peels the tail off `topLevelElements()`). The subtitle is different: `masthead.transform.js`
  hoists the label into `.masthead-lede` with a string match (`/^\s*<p[^>]*><code/` against the
  rest of the slide's HTML), and `^\s*` admits whitespace only, so an intervening comment defeats
  it and the label renders as ordinary stage prose.

  **Two drafts of this note got it wrong, in instructive ways.** The first credited pure CSS for
  all four registers. The second kept that claim for eyebrow and subtitle and "measured" it in real
  Chromium — confirming that `+` looks through a comment node, which is true and irrelevant: the
  element never reaches the position where that selector could match. Compose lit a Subtitle pill
  on a slide the engine renders without one until an independent check went to the transform. The
  lesson is not about comments; it is that measuring the mechanism you assumed confirms the
  assumption rather than testing it.
  Applying Key-insight / Below-note relocates the block to the slide's end (the "naturally
  goes to the end" model), since the engine renders them only there. (There is no register
  *class* to make first-class — the engine detects by position; matching that IS the fix.)
- Blank "spacer" slides are dropped by the shared `splitSlides` (filters empty chunks).
- **HARD RULE #23:** the interactive editor surface (typing, focus/blur resync, list
  Enter/Tab, gutter clicks) needs verifying on the real built Studio in a browser — the lib
  round-trip tests are pure/headless and do not exercise `EditorView`.

## What replaced what

The Lexical surface (`ComposeSurface`, `compose-lexical`) and the `/proto/compose`
spike are deleted; all `@lexical/*` dependencies removed.
