---
status: proposed
summary: How a Lattice engine treats a deck written for an older LFM major. The engine renders one version; a separate, append-only migration library upgrades every older one, at render time and on disk.
---

# LFM versions: migrate, don't emulate

**The decision.** A Lattice engine renders exactly one LFM major: its own. Every older major reaches it through
`@laticent/lfm-migrate`, a separate library of pure text-to-text steps (1→2, 2→3, …). The engine runs those steps in
memory before it renders, and `lattice migrate` runs the same steps to rewrite the file. Old majors are supported
forever by the library, never by the renderer. Owner, 2026-12-01 and 2026-12-02, in the 📜 Spec Desk session ("I'm very
aligned with the good strategy you spelled out"). Status: proposed, for the owner's ratification after the adversarial
trio.

## 1. The problem

LFM 1.0 (#3554) says what happens across minor versions: a reader reads every minor of a major it implements and ignores
what it does not know (EXTENDING-1.0 §5, §6). It says a reader refuses a major it does not implement. It does not say
which majors a 2.0 engine implements. That gap decides whether a user's deck survives our next breaking change.

The two failures to avoid:

- **Accumulated compatibility.** Every old behavior stays inside the product, so each release carries every earlier
  release's quirks, nothing old can be fixed, and the test matrix grows with every version.
- **Abandonment.** Support ends with no path forward, and a user's files stop working.

## 2. The model: five rules

1. **The engine renders one major.** Lattice N.x implements LFM N. It holds no code for reading LFM N-1 or older.
2. **The migration library owns every older major, forever.** `@laticent/lfm-migrate` holds one step per major
   boundary. A step, once released, is frozen: maintaining the library means adding the next step, never revising an old
   one. A deck from any major ever shipped reaches the current one by running the steps in order.
3. **Every step is safe on any deck.** A step changes nothing on a document that is already at or past its target
   major, and running it twice equals running it once. So running every step on a deck of unknown version is always
   correct.
4. **A major never gives existing syntax a new meaning.** A major may remove a construct, rename one, or add one. It may
   not keep a construct's spelling and change what it means, because then no tool can tell which meaning an unmarked deck
   intends, and rule 3 cannot hold. (Bold is emphasis, #3572, was exactly such a change; it landed before 1.0 so no 1.x
   reader ever saw the old meaning.)
5. **Tools write `lfm:` only on text they know is current.** A deck with no `lfm:` line is LFM 1.0, forever. A tool sets
   the line when it creates a deck, when it writes a deck out as Markdown, and after it migrates one. It never stamps a
   deck it has not migrated, because the line is a claim that tells later tools to skip the upgrade.

## 3. The library

- **Pure and standalone.** Text in, text out, plus a report: what each step changed, and a line map from old to new
  lines. No file access, no DOM, no import from the engine. The same discipline as `lib/authoring/lint-core.js`.
- **One function for every surface.** `migrate(text) → { text, report }`. The engine, the runtime, the CLI and the Studio
  all call it, so no surface migrates differently (HARD RULE #1).
- **Pinned by conformance cases.** Each step ships cases under `spec/conformance/`: an old document, the new text it must
  become, and a render check that the migrated deck shows what the old one meant.
- **Lint offers the steps as fixes.** Today's upgrades live as lint fixes (`lattice lint --fix --rule bold-lead`,
  `lattice migrate meta`). Under this model the library owns the version steps and lint-core calls it to offer them, so
  there is one source for each rewrite.

## 4. Where it runs: at render time and on disk

The same `migrate()` runs in two modes.

- **In memory, before every render.** The engine never renders an old major; it renders the migrated text. The CLI warns
  ("rendered as LFM 2; run `lattice migrate` to save the upgrade"). The Studio shows the migrated deck and offers
  "Upgrade this deck", which writes the file and can be undone.
- **On disk, by request.** `lattice migrate <deck>` rewrites the file and sets `lfm:`.
- **Under Marp.** A step is a plain text transform, so the markdown-it plugin runs it before parsing. The report's line
  map keeps the editor's scroll sync and lint positions on the author's own lines.

The trade-off, stated plainly: an old deck renders the way it migrates, not pixel-identical to the old engine.
Everything a user already exported (PDF, PowerPoint, the player) is self-contained and never changes, and every old
engine stays installable from npm.

## 5. A deck with no `lfm:` line

No detection by guessing. A deck with no line is LFM 1.0 (EXTENDING-1.0 §6, unchanged), and rule 3 makes running every
step on it safe: a 1.0 deck is upgraded, and a newer deck that lost its line passes through unchanged. Rule 5 makes
unmarked decks rarer over time. Lint suggests adding the line to a deck that has none.

## 6. What the Studio writes

- **A new deck** gets `lfm:` (the current major) in its front matter at creation.
- **Writing Markdown out** (download, share, save to a repository) adds the line if it is missing, after migrating.
- **"Upgrade this deck"** writes the migrated text with the current line.
- **PDF, PowerPoint and player exports** need no line: they carry rendered output, not LFM.

All three Markdown writes go through one function, `writeDeck(text)`: migrate, then set the line. The CLI uses the same
function.

## 7. What changes in the specs

EXTENDING-1.0 §6 keeps "a reader MUST refuse a document of a major version it does not implement". It gains: a reader
implements an older major when it migrates that document to its own major first, with a conforming migration library.
LFM 1.0 §9 gains rule 4 as a constraint on every future major. The exact wording ships with the owner's ratification.

## 8. Cost and timing

- One migration step per major, with its conformance cases. Majors are rare by design (EXTENDING-1.0 §7).
- Nothing is needed before 2.0. The library is an issue for after 1.0; until a second major exists, the one function is
  the identity plus today's 1.x fixes.
- The rule that binds now is rule 4: every change before 2.0 must keep it.

## 9. Options not taken

- **"Engine N renders every major below it."** Each old major's quirks stay live in the renderer forever, and the test
  matrix grows with every release. This is the accumulated-compatibility failure in §1.
- **A dated support window ("majors are supported for N years").** Easy to promise, but it ties cleanup to the calendar
  instead of to a working upgrade path, and it still ends with files that stop opening. Under this model a document
  never loses support; only the renderer's own reading is limited to one major.
- **Migration inside the engine.** Keeps one package, but every old step then lives in engine code, imports engine
  internals, and is maintained with it. A separate library can be frozen per step and tested on its own.
