---
status: in-progress
summary: How Lattice treats a deck written for an older LFM major. Upgrades are pure text steps keyed on retired spellings, run only at a major boundary; an ordinary save never changes a deck's version; no version changes what text means; and a second major ships only with the owner's consent. Ratified 2026-12-02; the spec wording and the malformed-line refusal landed; the upgrade library waits for a second major.
---

# LFM versions: migrate, don't emulate

**The decision.** A Lattice engine renders one LFM major: its own. Every older major reaches it through
`@laticent/lfm-migrate`, a separate library of upgrade steps, one per major boundary. A step rewrites only *tombstoned*
spellings, which no later version may ever reuse, so it is safe on any deck. The engine runs the steps in memory when a
deck contains a tombstoned spelling. The file changes only when the author asks for the upgrade. LFM 1 stays the default
forever, and a second major ships only with the owner's consent.

Provenance: owner, 2026-12-01 and 2026-12-02, 📜 Spec Desk session. Hardened by the adversarial trio (red team,
inversion, checker) on 2026-12-02; §10 lists what each lens changed. **Ratified** by the owner on 2026-12-02, answering
§9's three questions in the command center; §9 records the answers verbatim.

## 1. The problem

LFM 1.0 (#3554) says what happens across minor versions: a reader reads every minor of a major it implements and
ignores what it does not know (EXTENDING-1.0 §5, §6). It says a reader refuses a major it does not implement. It does
not say which majors a 2.0 engine implements, or what happens to a deck when a reader's interpretation changes. That gap
decides whether a user's deck survives our next breaking change.

The two failures to avoid:

- **Accumulated compatibility.** Every old behavior stays inside the product, nothing old can be fixed, and the test
  matrix grows with every release.
- **Abandonment.** Support ends with no path forward, and a user's files stop working.

This model does not make compatibility free. It moves the cost out of the renderer into a small library of text steps,
each pinned by conformance cases, and it keeps that cost small by making majors rare (rule 6).

## 2. The rules

1. **The renderer reads one major.** Lattice N.x has no renderer code for LFM N-1 or older. It calls `migrate()` first.
2. **Upgrade steps exist only at a major boundary.** Inside a major, `migrate()` is the identity, by rule. Today's lint
   fixes (`bold-lead`, `lattice migrate meta`, `lattice migrate notes`) are not upgrade steps. They stay author-invoked,
   and never run at render time or on save: run silently, they would change what a legal 1.0 deck shows, and the notes
   migration could publish a private comment.
3. **A step rewrites only tombstoned spellings.** When a major removes or renames a construct, its old spelling becomes
   a **tombstone**: listed in `spec/conformance/registry/tombstones.json`, which only grows, and never reused by any
   later major, minor, plugin or host key. A step matches tombstones only. (A registry name retired inside a major is
   *reserved* instead: no later entry may take it, and its own lint rule and fix handle it. It is not
   a tombstone, so it never triggers an upgrade.) So a step leaves alone any text with no tombstoned
   spelling in it, running it twice equals running it once, and running every step on a deck of unknown version is
   safe. This is the property that makes rules 4 and 5 work; it binds every version, not just majors.
4. **No version changes what existing text means.** No major, minor or registry change may keep a spelling and change
   what it shows. That covers a component's reading of its own lists, not only the core grammar: #3572 (bold as
   structure) and #3330 (`1.` and `-` per layout) were both reading changes made without a major. Allowed: rename
   `cover:` to `cover-layout:` and tombstone `cover:`. Forbidden: keep `cover:` and make it mean something else. A
   conformance render-diff on a frozen deck corpus runs at every minor and fails when a legal deck's render changes
   without a tombstone.
5. **The `lfm:` line gates refusal only.** Steps key on syntax, not on the line. The line tells a reader whether the
   deck needs a *newer* reader than it is; an older major or no line at all routes through `migrate()`. A malformed line
   (`lfm: two`) is refused at render with a message naming the line, never read as 1.0. A deck with no line is LFM 1.0,
   forever (EXTENDING-1.0 §6, unchanged). Lint reports a tombstoned spelling in any deck as an error naming the upgrade,
   so text pasted, merged or generated from an older version is visible, not silently converted.
6. **LFM 1 is the default forever. A second major ships only with the owner's consent.** The pre-1.0 churn (four breaking
   changes in six months: `@meta`, the four notes, the key renames, bold) is spent before 1.0. After it, the default is Go 1's promise:
   a 1.x deck renders in every later Lattice. A major is the exception: it ships only with the owner's consent, on a
   written case for why its gain beats the cost of a step, its tombstones and an upgrade for every user. New concepts
   (word processing, spreadsheets) are additive, so by rule 4 they never need a major (§12).

## 3. Saving never changes a deck's version

- **An ordinary save keeps the deck's major.** Autosave, vault sync, download, share and save-to-repository write the
  author's text as it is, with the `lfm:` line it had. A collaborator on an older engine keeps reading it.
- **Only an explicit upgrade raises it.** "Upgrade this deck" in the Studio or `lattice upgrade <deck>` on the command
  line runs the steps, writes the result, and sets the new `lfm:` line.
- **The original is kept.** An upgrade keeps the old text: a vault revision in the Studio, `<deck>.md.orig` on the
  command line. Its report lists every edit, and anything a step could not map is marked in the text, never dropped.
- **Tools write the line only on text they know.** A new deck gets the current `lfm:` line at creation. An upgrade sets
  the new one. Lint's "add the line" fix inserts `lfm: 1.0` into an unmarked deck, never a newer major, because the
  line is a claim about the text.
- **PDF, PowerPoint and player exports carry no line**: they hold rendered output, not LFM.

## 4. The library

- **Standalone.** `@laticent/lfm-migrate` imports nothing from the engine. A step's signature is
  `step(text, snapshot) → { text, report }`, where the snapshot is the frozen registry of the major it upgrades from
  (`spec/conformance/registry/<major>.json`), shipped inside the step. So two hosts migrate a deck the same way whatever
  plugins they load (HARD RULE #1).
- **Bound by EXTENDING-1.0 §5.** A step keeps every unknown key, record field, note and fence it does not own.
- **Reports and line maps.** The report lists each edit and each spelling it could not map, and carries a line map
  (one old line may become several) so lint positions and quick fixes land on the author's own lines.
- **Steps are append-only, and patchable.** A released step is never silently edited. A defect is fixed by a new patch
  of that step, `1→2 @ 1.0.1`, with a conformance case for the defect. The patch is safe to re-run because the step
  only reads tombstones.
- **Pinned by conformance cases.** Each step ships, under `spec/conformance/`, old documents, the text they must
  become, and a render check that the upgraded deck shows what the old one meant.
- **Scope.** Core syntax and the core registry. A plugin's prefixed keys and fences pass through untouched unless the
  plugin ships its own prefixed steps. Theme CSS and a deck's `<style>` blocks are out of scope: lint flags a selector
  that names a tombstoned construct.
- **Lint calls it.** Lint offers a step as a fix through the library, so there is one source for each rewrite.

## 5. Where it runs

- **At render time, only when needed.** A cheap detector looks for tombstoned spellings. If there are none, which is
  every current deck, `migrate()` does nothing. If there are, the steps run in memory, the result is cached by content
  hash, and the deck renders with a notice ("upgraded in memory; Upgrade this deck to save it").
- **On every render path.** `lib/engine` (canonical), the markdown-it integration and `lib/runtime` all gate the version
  and call `migrate()` at the same point. `lib/engine`, the command line and `lib/runtime` all refuse another major or a malformed line (#3770); the
  markdown-it plugins run only inside the engine, so the engine's gate covers them. The migrated text must reach every rule that reads raw source
  (`state.env.markdown`), not only the parser.
- **Not inside stock Marp.** Lattice has no Marp render path to hook (`engineering/marp-independence.md`); stock
  Marp for VS Code runs its own parser. A deck the author also renders with stock Marp is upgraded on disk first.
  Export-to-Marp writes the upgraded text.

The honest trade-off: an old deck shows its upgraded text, which can differ from the old engine's pixels. Exports
already made stay as they are; a player that loads web pictures on the author's consent can still show a changed
picture. Keeping old engines installable is a release promise this model needs, and RELEASE.md does not make it yet.

## 6. Decks made before 1.0

Bold was structure until #3572 (2026-11-30). A `v1.0.0` tag and release zip shipped on 2026-08-09, and the public Studio
kept decks in browsers through November. Those decks have no `lfm:` line, so this model reads them as 1.0, and their
bold leads now render as emphasis. That is a meaning change rule 4 forbids from now on, made once, before general
availability. Lattice has no outside users yet, so no upgrade step and no runtime notice ship for it: the `bold-lead`
lint finding flags each bold lead and its fix rewrites it (`lattice lint --fix --rule bold-lead`). That is enough before
general availability (owner, 2026-12-02, §9).

**Amended 2026-12-06 (owner).** Pre-1.0 names are not reserved either. The 1.0 registries and
`spec/conformance/registry/reserved.json` carry 1.0 alone, so `reserved.json` starts empty. Each pre-1.0 key or
comment (`paginate:`, `guards:`, `lexicon:`, `<!-- _paginate: … -->` and the rest) lives only in the linter
(`lib/authoring/retired-deck-keys.js`), whose rule reports it and whose fix rewrites it. Those rules leave after 1.0.
Rule 3's *reserved* clause applies from 1.0 on: a name a 1.x registry retires is reserved from then.

## 7. The spec wording (draft)

**Landed in the spec PR after #3554; the spec files are now canonical.** The landed text differs from these drafts in
wording (the checker's fixes; reserved names limited to entries a registry marks `deprecated`). The text below
lands once #3554 (which brings EXTENDING-1.0 and LFM-1.0 to `main`) merges, in `spec/EXTENDING-1.0.md`,
`spec/LFM-1.0.md`, `spec/SEGNO-1.0.md`, `spec/diagnostics.md`, `spec/LATTICE-FILE-1.0.md`, `spec/README.md`, `RELEASE.md`
and `lib/core/lfm-version.js`. Each block is the exact wording; section numbers are EXTENDING-1.0's.

**EXTENDING §6, replacing its last paragraph:**

> A reader MUST read a document of any minor version of a major version it implements, applying rule 5 to whatever it
> does not know. A reader *implements* an older major when it first upgrades the document with a conforming upgrade
> library (§8) and reads the result. A reader MUST refuse a document of a newer major version, with a message that says
> a newer reader is needed, rather than render it wrong; it MUST refuse a document of an older major it cannot upgrade,
> with a message that names the upgrade. A version line that is not a version (`lfm: two`) MUST be refused, with a
> message naming the line; it is never read as a default. A document that states no version is version 1.0, in every
> later reader.

**EXTENDING §7, two paragraphs after the table:**

> **No version changes what existing text means.** No major, minor, patch or registry change may keep a spelling and
> change what a conforming reader shows for it. A construct is renamed or removed instead: its old spelling becomes a
> *tombstone*, listed in `spec/conformance/registry/tombstones.json`, and no later version, registry entry, plugin or
> host key may use it again. A conformance render check on a frozen corpus of documents runs at every minor and fails
> when a legal document's render changes without a tombstone.
>
> **A major ships only with the owner's consent,** on a written case for why its gain beats the cost of an upgrade for
> every user. Adding a concept is a minor or a profile, never a major.

**EXTENDING §1 and §7's table, the major row:** "change the core" becomes "change the core by renaming or removing a
construct, each old spelling tombstoned". §1's "the core changes only in a new major" gains "and only by renaming or
removing". LFM §9's copy of the table changes the same way.

**EXTENDING §3, removing a retired entry:** removing an entry is a registry major, which ships with an LFM major, so
the removed name becomes a tombstone and the major's upgrade step rewrites it; a name only retired stays reserved; `tombstones.json` and the reserved
names are append-only files, never regenerated from the live registry.

**SEGNO-1.0 §8, replacing "A change that would alter or refuse a span 1.0 reads is a 2.0":** "No version alters a span
1.0 reads. Refusing one is a 2.0, which ships only with the owner's consent (EXTENDING §7)."

**EXTENDING, new §8, "Upgrades"** (the change log becomes §9; the intro and `spec/README.md` say "eight rules"; the
change log gains a row for this change):

> An upgrade library conforms when (1) each of its steps rewrites only tombstoned spellings, so a step leaves alone any
> text that has none and running it twice equals running it once; (2) a step keeps every unknown key, record field,
> note and fence it does not own (§5); (3) a step reports each edit and each spelling it could not map, and maps old
> lines to new; (4) a step reads the frozen registry of the major it upgrades from, never a live one; and (5) it passes
> the published upgrade cases in `spec/conformance/`. A released step is fixed by a new patch of that step with a case
> for the defect, never by a silent edit. A tool writes a version line only on a document it created or upgraded; an
> ordinary save keeps the document's version.

**LFM §3.4, replacing "A `meaning` read added to a component that already exists changes what an existing deck shows, so
it is a registry **major**.":**

> A `meaning` read is never added to a component that already exists: it would change what an existing deck shows
> (EXTENDING §7). A new meaning gets a new spelling, a new component or a new variant, which is a registry minor.

**LFM §2.1, the version line, appended:** "A version line that is not a version is refused (EXTENDING §6)."

**`spec/diagnostics.md`, the `lfm-version` row:** an error in both cases. A line naming a major this tool does not read
or upgrade is refused; a line that is not a version (`lfm: one`) is refused with a message naming the line. The code
change lands in the same PR: `lfmRefusalOf` in `lib/core/lfm-version.js` refuses `malformed`, and lint's `lfm-version`
finding becomes an error.

**EXTENDING §3, on retired entries, appended:**

> A retired entry's name is reserved: no later entry may take it, and `spec/conformance/registry/reserved.json` lists
> it. A core spelling a major removed is a tombstone, listed in `spec/conformance/registry/tombstones.json`, and only a
> tombstone drives an upgrade (§8). Both files only grow.

**`.lattice` files (LATTICE-FILE-1.0):** a project file embeds a deck byte for byte, so an upgrade rewrites the embedded
deck and its `lfm:` line and changes nothing else in the file.

**LFM §9, appended:**

> Every LFM version follows EXTENDING §7's two rules: no version changes what existing text means, and a major ships
> only with the owner's consent. A deck written for an older major is upgraded first (EXTENDING §8).

**RELEASE.md, a release promise:** every published version of `@laticent/lattice` stays installable from npm; a version
with a defect is deprecated, never unpublished.

**The command:** `lattice upgrade`, since `lattice migrate <arg>` already dispatches to `migrate meta` for any argument
but `notes`.

## 8. Cost and timing

- The spec PR brought rules 3, 4 and 5 into the specs, `reserved.json` and `tombstones.json`, and the refusal of a
  malformed line, or of another major, on every render path: `lib/engine`, the command line and `lib/runtime` (a Marp
  render and the VS Code preview). Still to build, filed in `followups.d/`: the render-check CI job on a frozen corpus
  (a new CI job is the owner's call).
- The render-diff gate on a frozen corpus (rule 4) is the one new standing cost: a CI job at each minor.
- Measured on a 200-slide pre-1.0 deck, today's fixes took 1,181 ms against a 60–110 ms render, and a no-op pass 90 ms.
  The tombstone detector and the content-hash cache exist so that no current deck pays that.

## 9. The owner's answers (2026-12-02, command center)

1. **Pre-1.0 decks with bold leads:** "we are not ga. the only people we serve now is me and my decks. a lint working and
   ability to fix is sufficient". So no upgrade step and no runtime notice; the lint and its fix (§6).
2. **Rule 4 for minors:** "Yes, render-checked (Recommended)". Rule 4 binds every version, gated by the render check.
3. **A second major:** "only with my consent. it will evolve to 2 and 3 when we start adding concepts for word
   processing, spreadsheet. Or maybe those should be separate specs under the same umbrella?" Rule 6 now says consent;
   §12 answers the question.
4. **Ratify:** "Yes, ratify (Recommended)".

## 10. What the trio changed

- **Red team.** Today's fixes run on legal 1.0 decks rewrote bold, dropped a period and renamed Marp's `paginate:`,
  so fixes and upgrade steps are now separate (rule 2) and steps match tombstones only (rule 3). A merged or pasted deck
  holds mixed text, so the line gates refusal only and lint reports old spellings (rule 5). Any save upgraded the deck
  and locked out older collaborators (§3). A step needs a frozen registry snapshot (§4). Render-time cost and the
  missing version gate on two render paths (§5). Frozen steps with bugs and lost originals (§4, §3).
- **Inversion.** Ordinary saves keep the major (§3). Retired spellings are tombstoned forever (rule 3). Plugins get a
  rule (§4). The strongest rival, Go 1 with Rust-style editions, is folded in as rule 6 rather than rejected.
- **Checker.** There is no Marp render path to hook (§5). Rule 4 belongs in EXTENDING §7 (§7). "Majors are rare" was a
  wish, now a rule (rule 6). The npm promise is forward-looking (§5). `lattice migrate` collides (§7). The pre-1.0
  claim was true only of npm (§6).

## 11. Options not taken

- **"Engine N renders every major below it."** Each old major's quirks stay live in the renderer forever.
- **A dated support window.** Ties cleanup to the calendar instead of a working upgrade path, and still ends with files
  that stop opening.
- **Migration inside the engine.** Every old step would live in engine code and import its internals.
- **Rewrite on every save.** Simple, but it locks out collaborators on older engines and makes a lossy step permanent.

## 12. Word processing and spreadsheets: majors, or sibling specs?

**Recommendation: sibling specs under one umbrella, not LFM 2 and 3.** EXTENDING-1.0 is already that umbrella: it
governs LFM, the Diagnostic Protocol, LTT and the `.lattice` file, each versioned on its own, and THEME joins it on the
owner's token-system answer.

- **As LFM 2 and 3.** Every slide author pays an upgrade for concepts they never use; LFM's core grows to hold page
  flow, cells and formulas; and every reader must implement all of it or refuse the deck. Adding concepts is additive,
  so by rule 4 it would not even need a major: it would be a minor bloating one spec.
- **As sibling specs (recommended).** Factor the shared part out of LFM once: CommonMark + GFM, the slide record's
  `@meta{…}` grammar, the four notes and the inline notation become a **core** every Laticent text format reuses. A
  word-processing spec is a second profile on that core (page flow, sections, footnotes), with its own version. A
  spreadsheet is a different data model (cells and formulas), so its spec is likely JSON-based, as LTT is, and a deck
  or document embeds a sheet by reference or fence. The `.lattice` project file holds any mix. Cost: the shared core is
  a new sibling spec that LFM 1.x cites, which is additive and needs no major, and a conformance suite per spec.
  (Moving constructs out of LFM's own core would be a major, even one no deck notices; citing a sibling core avoids it.)
  SEGNO already works this way: a separately versioned spec outside LFM.
- **What it buys.** A deck never upgrades because spreadsheets arrived; each format evolves at its own pace; and a
  second implementation can support slides without supporting sheets.

This is a direction, not a decision: the core split is planned when the first non-slide format starts.
