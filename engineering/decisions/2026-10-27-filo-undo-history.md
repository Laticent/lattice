---
status: proposed
summary: >
  The Studio has seven separate undo mechanisms and no global one: CodeMirror and Compose keep
  stacks that cannot see each other, Compose loses its stack on any outside change, deck settings
  get a one-step toast, version history stores full copies in localStorage (and a failed save is
  silent), and ⌘Z does nothing when focus is outside an editor. Proposed: Filo, a framework-free
  history library. It records every change to a document as an invertible patch, keeps one stack
  per document whoever made the change, holds the whole capped stack in memory so undo is always
  synchronous, survives reload in IndexedDB, and caps each document at 100 steps by default (500 at
  most) under a cross-document byte budget. The Studio routes every source write through one
  commit path; one keymap at the Studio root plus `beforeinput` makes undo work from any focus and
  any input method; Fuoco reveals the slide each undo changed. Measured in three real browser
  engines: a few-slide diff costs 1.5-4 ms and a whole-deck diff 260-721 ms, so broad changes are
  committed without a diff on the main thread. Reviewed by the adversarial trio and two further
  checker passes (section 12).
companion:
  - ./2026-10-15-fuoco-focus-sync.md
  - ./2026-10-06-studio-live-collaboration.md
  - ./2026-07-08-library-shape-cadenza-vetrina.md
  - ./2026-07-18-sibling-brand-system.md
---

# Filo: one undo history for every way a deck changes (2026-10-27)

*Filo* is Italian for **thread**: the thread Ariadne gave Theseus so he could walk back out of
the labyrinth the way he came in. Every change leaves a length of thread, and ⌘Z walks back along
it, whichever room you are standing in.

**The answer.** Undo should track **the document, not the editor**. Every way a deck changes
(typing in Markdown, typing in Compose, a deck-settings row, a preview pill, a rail move, an AI
edit, a lint fix, a restore) ends as a new deck source string in `StudioShell`. Filo sits at that
point, which this note calls **the commit path**, and records each change as a small invertible
patch with a label, an origin and a caret offset. The editors stop keeping their own stacks and
ask Filo instead. The Studio turns the offset into a slide through Fuoco, so every undo shows you
what it undid.

**Terms used below.** A **patch** is a list of retain / insert / delete steps that stores the
deleted text, so it can be reversed. A **keyframe** is one full copy of a document. The **epoch**
is `StudioShell`'s counter that marks a source change as a replacement rather than an edit
(`StudioShell.tsx:470-478`). **LRU** (least recently used) is the eviction order across documents.
A **broad change** is one that rewrites much of the deck (§4.3).

## 1. The audit: how undo works today

Seven mechanisms, each written for one surface, none aware of the others.

| # | Mechanism | Where | What it covers | Survives reload | Bound |
|---|---|---|---|---|---|
| 1 | CodeMirror `history()` | `Editor.tsx:794` | Markdown typing, plus every outside write that reaches the editor while it is mounted (`Editor.tsx:1046`/`:1048` dispatch the value sync with no `addToHistory: false`) | No | 100-120 events |
| 2 | Module-scoped carry of #1 | `Editor.tsx:125-180` | Keeps #1 across a switch to Compose and back, guarded on deck id **and** document bytes | No | One deck |
| 3 | ProseMirror `history()` | `ComposeView.tsx:1943-1944` | Compose typing and structural ops; also the pane-pick toast (`undoPane`, `:2224`) | No | 100-120 events |
| 4 | Settings toast | `StudioShell.tsx:1561-1602` | The **last** deck-settings write only, withdrawn the moment the source moves | No | One step |
| 5 | Checkpoints | `studio-store.ts:628` (`SNAP_CAP = 25`) | "Saved version" (`StudioShell.tsx:4751`) and the safety net under AI applies, fixes, restores and a profile change (`saveCheckpoint` at `:3549, 3774, 3817, 4755, 4823, 4978`) | Yes (localStorage) | 25 **full copies** per deck |
| 6 | `CodeField`'s own CodeMirror `history()` | `CodeField.tsx:79-80` | Code fields in Fabricate, FinishStudio, LayoutStudio, CraftLab | No | 100-120 events |
| 7 | Local one-shots | `Fabricate.tsx:295` (draft stash), `asset-history.js` (`VERSION_CAP = 20`, IndexedDB) | A layout draft's last overwrite; a saved Library asset's versions | Asset versions only | One step / 20 versions |

Live sessions replace #1 with Yjs's `Y.UndoManager` (`live/live-controller.ts:1075`), so undo
there is per-person (`2026-10-06-studio-live-collaboration.md` §6.1).

### What breaks, concretely

1. **⌘Z has no owner outside the editors.** Nothing at the Studio root handles it; the only
   bindings are inside CodeMirror (#1, #6) and Compose (`ComposeView.tsx:1944`). Change a palette
   and press ⌘Z without clicking into an editor: nothing happens.
2. **Two deck stacks that cannot see each other.** A Compose edit is not in CodeMirror's history,
   so the carry (#2) is discarded on any Compose edit. The guard is correct; it also proves this
   design cannot answer "undo the last thing I did".
3. **Compose forgets everything on an outside change.** `resyncFrom` (`ComposeView.tsx:2504`)
   rebuilds the state with `EditorState.create`, which re-runs `prosemirror-history`'s `init`.
   (While Compose has focus the outside change is parked and the wipe happens on blur,
   `:2726-2730`.) One settings write, rail move or AI apply, and every earlier Compose edit is out
   of ⌘Z's reach.
4. **The toasts promise a ⌘Z that depends on the open pane.** "applied — ⌘Z or restore from
   History to undo" (`StudioShell.tsx:3551`, `:3778`, `:4981`) is true in Markdown and false in
   Compose.
5. **Settings undo is one step, and it dies on the next keystroke.** `settingsWrite` takes no
   checkpoint, so after two palette changes the first is reachable only by ⌘Z inside the Markdown
   editor.
6. **Version history is full copies, and a failed save is silent.** `write()`
   (`studio-store.ts:37-44`) swallows quota errors. Measured in real engines (Playwright, an empty
   origin, the checkpoint array as stored):

   | Deck | Size | Checkpoints that fit: Chromium · Firefox · WebKit |
   |---|---|---|
   | `gallery.md` | 60 KB | 60+ · 60+ · 42 |
   | `system-design-foundations.md` | 134 KB | 37 · 37 · **18** |

   Chromium and Firefox allow about 5.2 M characters. WebKit counts 2 bytes per character once a
   string holds any non-Latin-1 character (an em dash is enough), so it holds half as much. In
   Safari and in the Tauri app's WebKit webview a large deck's 19th checkpoint fails without a
   word, and in every engine it fails once other decks, chats and settings fill the shared quota.
   A scattered three-slide rewrite plus one front-matter edit of the 134 KB deck is a 4.0 K
   character patch, **about 33x** smaller than the 134 K character copy.
7. **Code fields have an undo the root does not know about.** #6 works only inside a focused code
   field.

## 2. What Filo tracks

**One history per document, and the record is a patch.** A document is a deck, a Library asset or
a draft, named by a stable id. An entry is:

```ts
interface Entry<M = unknown> {
  id: number;                    // monotonic per document
  patch: Patch;                  // invertible: stores the deleted text
  hash: number;                  // hash of the document AFTER this entry; chains the history
  label: string;                 // "Typing", "Theme → Cuoio", "Fix all (4)", "AI: tighten slide 3"
  origin: string;                // 'markdown' | 'compose' | 'settings' | 'preview' | 'rail' | 'ai' | 'lint' | 'restore' | 'import' | 'gap'
  group?: number;                // entries sharing a group undo as one step
  before: number; after: number; // caret offsets around the change, mapped through later entries
  meta?: M;                      // opaque to Filo; the host's own extra
  ts: number;
}
```

Marks live beside the entries, not in them (§2.3).

**Locations are offsets, never slide ids or indexes.** Fuoco's `Place.unit` is an index into the
outline (`fuoco/place.ts:68-74`) and its `UnitId` is a page-global counter that restarts on reload
(`fuoco/outline.ts:77-80`). Either one, stored, points at the wrong slide after a rail move or a
reload. An offset maps exactly through every later patch, and the Studio resolves it to a slide
with `placeAt(outline, offset)` when the undo happens.

**What goes in:** every change to the deck source. Front matter is source, so every deck setting
takes the same path as typing, as do AI edits, lint fixes, rail moves, pane picks, imports into an
open deck and restores. A restore is a patch like any other, so it can be undone.

**What stays out:**

| Not tracked | Why |
|---|---|
| Loading or switching decks, the demo's blank canvas | A load is not an edit; it goes through `load`, never `commit` (§3.2 rule 3) |
| Palette preview, light/dark toggle | Runtime view state, instant to reverse, not in the source |
| Folds, scroll, caret, open panels | View state; Filo keeps only offsets |
| Chat threads | A conversation, with its own regenerate and compact flow |
| Remote collaborators' edits | Undo is "undo **my** edits" (§6.2) |

### 2.1 Grouping, so one ⌘Z is one intention

- **Typing coalesces**: same origin, adjacent offset, under 500 ms apart (both editors' own
  `newGroupDelay`), and never across a boundary the host names. The Studio passes a
  `boundary(offset)` callback that answers from Fuoco's outline, so typing never merges across
  slides while Filo itself knows nothing about slides.
- **A command is one step**: `batch(label, fn)` wraps the tag-every-slide and reader-view
  removals (`StudioShell.tsx:1732`, `:1747`, which already promise "ONE undo step") and fix-all's
  apply. `fn` must be synchronous; `batch` throws if it returns a Promise, because an open async
  group would swallow whatever the author types meanwhile. An async command (fix-all drafts in an
  awaited loop, `:3800`) collects its result first and commits once.
- **A slider drag is one step**: the gesture opens a group on pointer-down and closes it on
  pointer-up, `pointercancel`, `lostpointercapture`, blur, a commit from another origin, or 2 s of
  quiet. iOS cancels a pointer when a scroll takes over, and a group that never closed would fold
  later typing into one "Theme" step.
- **An edit session is one step, and Escape can take it back** (added 2026-12-14, the owner's
  Escape rule from #4212, option A). A live-edit panel calls `begin(label, origin)` and gets
  `done()` and `cancel()`. Unlike a drag, a session has no quiet timeout, and another origin's
  commit (or a mark) does not end it: that commit is its own step, and the session's later commits
  start a new step under the same label, so a session can show as more than one step. `done()` keeps everything. `cancel()` puts back exactly the
  session's own changes as one new step ("Discard link edit"), so Undo brings them back, and
  keeps every other origin's writes, moved past as they landed. When another write touched the
  session's text (overlapping it or sitting right against it), or an undo, redo, restore or outside
  change moved the history under it, `cancel()` refuses and changes nothing: a partial revert would
  leave text nobody wrote. A session that wrote nothing still standing cancels as a no-op, whatever
  moved meanwhile. The tracker is `session.ts`; its reference model is `session.test.ts`.

### 2.2 Redo is not a trap door

Typing after an undo drops the redo branch. Filo keeps **one** automatic mark for it, "Before you
undid 6 changes", which stores an anchor: the composed patch from the fork point to the dropped
tip. A newer automatic mark replaces it, and its anchor counts against the byte cap. "I undid too
far and then typed" becomes a restore instead of a loss.

### 2.3 Version history becomes marks

"Saved version" stops storing a copy. `mark(label)` names a point on the history, and `restore`
walks the patches to it. Filo keeps a **floor keyframe** at the oldest retained point. When the
oldest entries are trimmed (by the entry cap or the byte cap) they fold into it, which moves it
forward. A mark that falls out of the window therefore keeps its own **anchor**: the composed
patch from the mark to the next retained mark, or to the floor keyframe. Restoring an old mark
walks those anchors back. The floor keyframe is exempt from the byte cap; anchors are not.

**Photo renames.** Today a restore that renames a photo rewrites every stored checkpoint so it
keeps the new name (`mapCheckpointSources`, `studio-store.ts:652`, called from
`workspace-backup.ts:549`). Patches cannot be rewritten that way, and walking back through a rename
would restore the old name. So the Studio maps the **restored text** through the renames made
since the mark, with the same function, once, at restore time, and commits the result.

## 3. How the parts of the Studio talk to it

```
 Markdown ─┐                                   ┌─ patch → the open editor, at once
 Compose  ─┤  intent (+ patch)                 │
 Settings ─┼──────────► commit path ──► FILO ──┤
 Preview  ─┤  (one effect, after React settles)└─ offset → Studio glue → Fuoco hub.go → every pane reveals it
 Rail, AI ─┘
```

### 3.1 Every writer, listed

`StudioShell` has four write paths, and all of them must reach the commit path:

| Path | Who uses it | Today |
|---|---|---|
| `setSourceFromEditor` (= `setSourceRaw`, `StudioShell.tsx:480`) | Both editors' typing, live remote edits (`:4044`), the shared-text bind (`:4100`), and `:3021`, `:4266`, `:6103` | Skips the epoch bump on purpose |
| `setSource` (19 call sites) | Deck loads, restores, AI and fix applies, structural slide ops (`:4672`), Library rename, `setDebug` (`:2410`), the settings toast's undo (`:1577`), practice start and end, the demo (`:3118`) | Bumps the epoch |
| `settingsWrite` (56 call sites, plus children's `onWrite`: `PluginsSettings`, `CodePackagesNotice`, `ShareSheet` and the panels it hosts) | Every settings row | Functional updater, then `setSource` |
| `onRetire → saveSourceGuarded` (`:6096`) | Compose's final emit for the deck being left | Writes another deck's source directly |

### 3.2 The rules

1. **One effect commits, after React settles.** `settingsWrite` and `setDebug` pass functional
   updaters, and StrictMode runs updaters twice, so nothing commits inside one. A writer stamps an
   **intent** into a ref: `{ label, origin }`, plus the precise `patch` when it has one (CodeMirror
   has a `ChangeSet`; Compose diffs its changed slides). One effect keyed on `source` then commits
   once: the attached patch if there is one, otherwise a patch it computes (§4.3). A write that
   turns out to be a no-op clears its intent, so the next keystroke never inherits a stale label.
2. **Every commit names its base.** `h.commit({ base: h.head, … })`. Filo refuses a commit whose
   base is not its head, and the effect recomputes. This catches two writers racing inside one
   document.
3. **A load switches documents; it is never a commit.** Every deck change calls
   `filo.load(doc, text)` before or with its text, including the shared-text bind at `:4100`
   (`setDeck(d); setSourceFromEditor(shared)`), which would otherwise reach the effect as typing.
   The effect skips any source whose deck id differs from the active history's document, because
   `setDeck` and `setSource` are separate state updates. The demo canvas also calls `load`. A
   practice deck in a live tour gets a memory-only history, discarded when the tour ends, so the
   tour never touches the real deck's stack.
4. **Changes that bypass the commit path become one gap entry.** The shell keeps a revision
   counter; any change to `source` that arrived through neither a commit nor a load marks the
   stack stale (a live session that ended, a write the gate missed). The next ⌘Z records the gap
   as one entry, origin `gap`, using the no-diff broad patch of §4.3, **and stops there**. The
   Studio announces "Changed outside this history. ⌘Z again to undo it." A second ⌘Z undoes it.
   An old patch is never applied to text it was not recorded against.
5. **Live sessions: the shared deck delegates.** During a session the effect does not commit for
   the shared deck: remote edits arrive through `setSourceFromEditor` (`:4044`) and would
   otherwise be recorded as the author's own typing. Undo goes to the session's `Y.UndoManager`
   (§6.2). A practice deck still commits to its own memory-only history, because the practice
   editor runs without the binding (`collab={null}`, `:6103`).
6. **A gate keeps it that way.** A `check-ownership` rule fails on a write to deck source outside
   the commit path, and on `history()` from `@codemirror/commands` or `prosemirror-history`,
   `closeHistory`, or a `Mod-z` binding outside the Filo glue. Its sanctioned list starts with
   the live `Y.UndoManager` path plus the code that has not moved yet (`ComposeView.tsx` and
   `lib/compose/*` until slice 4, `CodeField.tsx` until slice 7). Each later slice removes its
   entries, and the gate fails on a stale entry. Without it, the next modal ships its own stack.

### 3.3 Surfaces apply an undo at once

An undo produces a patch. The shell applies it as a source change tagged `origin: 'history'`, so
nothing records it twice.

- **CodeMirror** applies it as one dispatch with `addToHistory: false` and maps the caret through
  it.
- **Compose** needs five changes:
  1. **A history patch bypasses the focus park.** Today an outside change that arrives while
     Compose has focus is parked (`ComposeView.tsx:2726-2730`), and the next keystroke emits from
     the stale document (`:2604-2615`). Under Filo that would make ⌘Z in Compose look like it does
     nothing, and the next keystroke would silently put back everything just undone. A history
     patch is applied immediately and sets `lastEmittedRef`. It waits only while an IME
     composition runs (`view.composing`) and applies on `compositionend`.
  2. **One meta flag replaces `isHistoryTransaction`.** The structural guard (`:156`), the pane
     marker guard (`lib/compose/pane-model.ts:377`) and the inline-object `afterHistory` flag
     (`lib/compose/inline-objects.ts:918`) all wave history transactions through. Without a
     replacement, the guard refuses the undo of a slide deletion (the red team ran it: the slide
     count stayed at 1), which brings back the deck wipe the comment at `:145-151` records as
     fixed. Filo's apply sets `filoHistory`, all three guards test it, and `undoPane` (`:2224`)
     moves to Filo.
  3. **Compose commits per-slide patches, not whole strings.** `emitDeck` returns the whole deck
     (`:2612`), and its serializer normalizes neighboring text (one keystroke rewrote `* one` to
     `- one`). Compose knows which slides changed, so it diffs those slides locally and attaches
     the narrow patch to its intent.
  4. **Resync touches only the slides a patch covers**, keeping the byte-exact emit baseline for
     every other slide. This is the hardest change and is unproven, so it is slice 1's spike. If
     the spike fails, the fallback keeps one stack: Compose applies an undo with a full resync,
     which costs folds and caret on undo only, never the history.
  5. **The rest of Compose's history API moves to Filo.** The five `closeHistory` callers
     (`lib/compose/raw-objects.ts:66,97`, `image-objects.ts:127,142`, `pane-model.ts:325`,
     `inline-objects.ts:650`) become `h.closeGroup()`, and the Undo/Redo pill's enabled state
     (`undoDepth`/`redoDepth`, `ComposeView.tsx:661-662`) reads `canUndo`/`canRedo` from Filo.

### 3.4 The location becomes a reveal

Filo returns the entry's `after` offset. The Studio glue (about twenty lines) resolves it with
`placeAt(hub.outline(), offset)` and calls `hub.go('history', { unitIndex, part }, { after: text })`.
The rail, the preview and the open editor all land on the slide that changed, and Compose's
`change-flash` marks it; an undone settings write also flashes its row. An `Announce` live region
(`lib/announce.tsx:80`, which the Studio mounts for this) reads the label: "Undid: Theme → Cuoio".
**An undo you cannot see is a bug**: it is how people press ⌘Z three times looking for a change
that already went back.

**Filo knows nothing about Fuoco.** It stores offsets and an opaque `meta`, asks the host for
`boundary`, and takes a `scheduler` for idle work, as Fuoco does. Both stay zero-dependency.

### 3.5 Undo from any focus and any input method

One keymap at the Studio root decides who gets ⌘Z / Ctrl+Z (undo) and ⌘⇧Z / Ctrl+Shift+Z /
Ctrl+Y (redo):

| Focus is in… | The keys do |
|---|---|
| A native `<input>` or `<textarea>` whose value differs from the value it was given (a settings field mid-edit, the chat composer, a pill popup's field) | The browser's own field undo, until the field commits |
| Either deck editor, a code field Filo owns, the preview, the rail, a settings panel, the page body | Filo undo/redo on the active document |
| A modal that edits its own document (palette editor, Fabricate, Motion Studio) | Filo on **that** document's history |
| Present mode | Nothing; presenting never edits the deck behind the overlay |
| An IME composition (`e.isComposing`) | Nothing; the composition owns the keys |

The active document is a stack of scopes: opening a modal editor pushes its document, and closing
it pops. A code field Filo does not own yet keeps its own `history()` and the root keymap ignores
key events from inside it, so the same typing is never undone twice.

**Keys are not the only way to ask for undo.** The macOS Edit menu, iOS shake and three-finger
swipe, the iPad shortcut bar and Android keyboard keys arrive as `beforeinput` with `inputType`
`historyUndo` / `historyRedo`. Both history plugins handle those today, so dropping them without a
replacement would let the browser change the editor's DOM behind its model. The Filo glue installs
the same handler on both editors, sends it to Filo and calls `preventDefault`. On a phone, and on a
touch-first tablet (the CSS query `(hover: none) and (pointer: coarse)`, so an iPad with no keyboard),
the shell shows Undo and Redo buttons for every pane. The tablet needs them as much as the phone:
WebKit offers its own undo (the Edit menu, the shake, the keyboard bar's key) only while its own
undo list holds something, so after a reload it has nothing to send, and the stored history is
reachable only through the shell (measured in Mobile Safari 26.5 by `ios-safari-undo`; added
2026-10-29 at the owner's call). macOS Safari 26.6 answers one undo command with two `historyUndo`
events (measured by `ios-safari-undo` through `execCommand`), so the shell refuses both but runs one:
two requests created within 50 ms are one. From a real menu click React can render between the two
events (12-19 ms measured in Chromium), which is why the window is 50 ms and not 16; a person's separate
presses, Undo then Redo included, are further apart, and a held ⌘Z comes through keydown, not this path.
A real menu click is UNVERIFIED: no runner here drives the macOS menu. Tried and dropped: a 100 ms window
(it swallowed a fast Redo in Compose) and a same-task flag (it could swallow a press queued behind a long
undo). On a Mac after a reload, ⌘Z reaches it and WebKit's undo command, sent through `execCommand`,
does not; the menu is presumed the same, untested (followups.d/2959-p3-mac-edit-menu-undo-after-reload.md). The Tauri app sends its Edit menu's two items to the
same calls.

The preview iframe takes no keys today (the Studio box is `pointer-events: none`). When the pill
editor opens inside the frame, forwarding its keys to the parent is a runtime markup sink under
HARD RULE #22 and goes through that review.

## 4. The library

### 4.1 API

```ts
import { createFilo, idbStore } from '@laticent/filo';

const filo = createFilo({
  store: idbStore('lattice-filo'),       // or memoryStore(); persistence is optional
  limits: { entries: 100, bytes: 2e6 },  // entries: default 100, clamped to the hard maximum of 500
  scheduler,                             // where idle work runs; requestIdleCallback by default
  boundary,                              // optional: offsets typing must not merge across
});
const h = filo.load('deck:abc123', text); // one history per document; this one becomes active
// Editing is live at once. ⌘Z waits for h.ready: synchronous with memoryStore(),
// one IndexedDB read with idbStore().
h.commit({ base: h.head, patch, label: 'Typing', origin: 'markdown', before, after });
h.batch('Fix all (4)', () => { /* synchronous commits, one step */ });
h.closeGroup();
h.undo();  h.redo();  h.mark('Saved version');  h.restore(markId);
h.subscribe((s) => s.canUndo, (canUndo) => (button.disabled = !canUndo));
```

`h.head` is the id of the newest entry (0 for none). The one patch-making helper the host needs,
`broadPatch(before, after)`, is exported for the commit effect (§4.3).

**Text first; generic later.** v1 ships one document shape: text. Every Studio document is text,
including Library assets (their CSS and Markdown). The adapter interface (`apply`, `invert`,
`compose`, `map`, `size`, `diff`) stays internal until a second shape has a real user; a `json`
adapter (RFC 6902 JSON Patch with stored inverses) is the expected second. This narrows the
owner's "generic" requirement and is listed in §11.

### 4.2 Undo is synchronous, always

**An undo lands in the same frame as the key press.** A worker round trip or an IndexedDB read
would make ⌘Z asynchronous and racy against typing. So Filo holds **the whole capped stack in
memory**, up to the 500-entry maximum, and reads storage once, at `load`. It never pages entries in
later. The cost is small: a typing entry is tens of bytes, and the byte cap bounds the rest.

### 4.3 Main-thread budget, and broad changes

The owner asked for work off the main thread. The measurements say most history work is cheap, so
the requirement is written as a budget, **no history step over 16 ms on the main thread**, and the
one step that cannot meet it, diffing a broad change, never runs there.

Measured on the 134 KB deck, median of 7, in Playwright's Chromium, Firefox and WebKit:

| Work | Measured | Where it runs |
|---|---|---|
| Line diff of a **local** change (a few slides) | Chromium 1.5 ms, Firefox 4 ms, WebKit 2 ms | Main thread |
| Line diff of a **broad** change (every third line edited; an unrelated deck) | Chromium 260-265 ms, Firefox 590-721 ms, WebKit 650-688 ms | Never on the main thread (below) |
| Prefix/suffix trim (what `Editor.tsx:1025` already does) | One linear scan | Main thread |
| Hash of the document (cyrb53, a 53-bit zero-dependency JS hash) | Chromium 0.3 ms; Firefox and WebKit under 1 ms (their timers are coarse). Web Crypto's `digest` is async-only, so it cannot serve | Main thread, so the hash is known at undo time |
| Gzip of a keyframe (134 KB to 46 KB) | 4-7 ms in Node; `CompressionStream` is async in a browser | Idle callback |
| IndexedDB writes, trimming, LRU eviction | Async I/O | Idle callback |

**Local or broad.** The commit effect calls a change **broad** when its origin is `ai`, `import`,
`restore` or `gap`, or when the span left after the prefix/suffix trim covers more than a quarter
of the document. A broad change is committed at once as `broadPatch`: one replace of the trimmed
span, which needs no diff. In slice 5 a worker narrows stored broad patches into line diffs before
they are persisted. Until then a broad entry stays a trimmed replace; it is larger, and the byte
cap counts it as it is.

**The acceptance test.** A Playwright e2e on the 134 KB deck wraps Filo's main-thread entry points
in `performance.mark` / `measure` and asserts every measure is under 16 ms, in Chromium, Firefox
and WebKit, across typing, an undo, a settings write, an AI apply and an import. In Chromium a
`PerformanceObserver('longtask')` also asserts no task of 50 ms or more during the same run (the
Long Tasks API reports only tasks of 50 ms or more, and only Chromium supports it). Work other than
the broad diff moves to the worker only if this test fails. Filo falls back to an in-thread
scheduler where there is no `Worker` (Node, tests, a strict CSP).

**Amended 2026-11-16: the budget is a bench row, not an e2e verdict.** As a pass/fail assertion in the
browser, the 16 ms failed on load alone: on `main` 18bb745e the slowest step was about 1 ms in a quiet
run and up to 83 ms in Chromium and 30 ms in WebKit with four test workers sharing the machine, and
WebKit's `performance.measure` reads whole milliseconds. That is a stopwatch assertion, which HARD
RULE #32 bans, so the owner moved the budget to `npm run bench` (the Filo tier's `filo · studio
commit` rows, the Studio's own `commitSource` on this deck, in Node). There the milliseconds are a cost
record under HARD RULE #19, reported and not gated, and the rows gate on the characters each step stores. The e2e, `docs/e2e/filo-undo.spec.ts`, still drives every kind of step in all three engines
and checks each was measured, and it logs the slowest step without failing on it.

### 4.4 Bounds

- **Entry cap, per document:** default **100**, configurable up to a hard maximum of **500**
  (owner's call; a larger value is clamped, and a test pins that). Past it, the oldest entries fold
  into the floor keyframe, first in, first out.
- **Byte cap, per document:** default 2 MB, counted on stored entries and anchors, each including
  the deleted text its inverse needs. The floor keyframe is exempt, and so is the newest entry: an
  oversized paste stays one ⌘Z away until the next change, then folds into the keyframe and remains
  reachable as a restore.
- **LRU, across documents:** by total stored bytes (default 50 MB of IndexedDB, shared with the
  Studio's media store). "Recent" means last **written**, not last opened, so a deck edited all
  day in one tab is never evicted by browsing in another. On overflow, the least recently written
  deck's history is trimmed to its keyframe and marks first, then dropped. A named mark is never
  dropped silently; its eviction is reported.

The owner asked for "an LRU cache with a max-changes limit". This note reads that as two bounds: the
per-document entry cap is the max-changes limit, and the LRU is the cross-document byte budget. §11
lists the reading for confirmation.

## 5. Survives reload, safely

Filo writes to IndexedDB on the idle callback and when the page hides. The Studio already writes
the deck source synchronously to localStorage on `pagehide` and on a hide `visibilitychange`
(`StudioShell.tsx:2083-2101`), after a 400 ms debounce otherwise. The two stores land on different
clocks, so beside the source, in the same synchronous localStorage write, the Studio stores a
**sidecar**: the hash of the source it just wrote. On `load`, Filo compares three hashes: the
source's, the sidecar's and its stored head's.

| Case | How it is recognized | What Filo does |
|---|---|---|
| In step | source = stored head | The stack is live; ⌘Z after a reload undoes the edit before it |
| The Studio wrote ahead of IndexedDB (an iOS tab kill between the two writes) | source = sidecar ≠ stored head | One entry, "Unsaved changes", as a broad patch. Nothing is lost; only the step-by-step grouping of the last idle interval (about a second) collapses into that one entry |
| Changed outside the Studio (another tab, an older build, a restored backup, the desktop app's file changed on disk) | source ≠ sidecar | One gap entry, "Changed outside the Studio", as a broad patch; the stack is never applied to text it was not recorded against |

**Acceptance test.** A real-browser e2e that edits, reloads, presses ⌘Z and checks the text; one
that kills the page between the source write and the IndexedDB write; and one that edits the
stored source behind the Studio's back.

## 6. Things easy to miss

1. **Two tabs, one deck: one writer.** The Studio never syncs source between tabs (StudioShell has
   no `storage` listener), so each tab holds its own text and their entries cannot chain. The
   first tab to open a deck holds a Web Lock on its history for the session. A second tab gets a
   memory-only stack and a one-line notice that its undo will not survive reload. `load`
   verifies the entry hash chain. (As built in slice 5: a full replay of every stored step against
   the text it was recorded on, in the worker; see "Slice 5 as built".)
2. **Live collaboration** (owner's call: wrap `Y.UndoManager`). During a session the keys, buttons
   and `beforeinput` go through Filo's adapter to the session's `Y.UndoManager`, so undo stays
   per-person. The Studio's own writes to the shared text use the null origin
   (`live-controller.ts:1769`), which `Y.UndoManager` tracks by default, so settings writes, AI
   applies and rail moves are undoable in a session; an e2e pins it. When the session ends, rule 4
   turns the session's changes into one gap entry.
3. **History never crosses decks.** It is keyed by deck id, never by content, for the reason
   `carryApplies` records (`Editor.tsx:138-180`): every new deck starts from the same template
   bytes.
4. **Deleting and clearing.** "Delete deck" deletes its history. "Clear all"
   (`DECKS_CLEARED_EVENT`) writes a per-document generation tombstone, and Filo refuses any later
   write from an older generation, including the flush the reload's `pagehide` and
   `visibilitychange` would otherwise send. Without it the built-in decks, whose ids are fixed,
   would reopen with a gap entry, and ⌘Z would bring back what the author just deleted. Deck
   delete, rename and import as undoable workspace operations are out of scope for v1.
5. **Privacy and backup.** History holds text the author deleted. Delete and Clear all remove it,
   the workspace backup does not carry it (§11), and share and export never include it.
6. **The preview pill editor (future)** is one more writer through the commit path with
   `origin: 'preview'`. Nothing in Filo changes for it.

## 7. Where else it helps

Inside Lattice: the Library asset editors (palettes, layouts, finishes), Motion Studio,
Fabricate's drafts and code fields, the Lexicon and Acronym editors, and the Tauri app (file-backed
decks, the Edit menu, and a file changing on disk, which is the gap path of §5). Outside it, any app
with one document and more than one way to change it: notes and Markdown apps, config editors,
form and survey builders, and, once the `json` adapter exists, diagram and canvas editors and design
tools where a panel and a canvas edit the same model. Filo and Fuoco make a small kit for "many
views, one document": one knows where you are, the other knows how you got there.

## 8. The library bar

Filo follows its siblings' shape (`2026-07-08-library-shape-cadenza-vetrina.md`): `docs/src/lib/filo`,
`@laticent/filo`, zero runtime dependencies, an optional `./react` adapter (`useHistory`), CJS +
ESM + `.d.ts` in `dist/`, an ownership-boundary gate, a README with a sixty-second start, a
`/libraries/filo/` demo and a `/libraries/filo/learn/` guide, and a mark in the sibling brand
system (`2026-07-18-sibling-brand-system.md`): a thread that loops back on itself into the
family's ringed hub, in a palette none of the siblings uses. The package is published only after
slices 3 and 4 are merged and in use, so what Compose teaches us never becomes a breaking change.

## 9. Every requirement has a mechanism, a test and a slice

| Requirement (owner, 2026-10-27) | Mechanism | Acceptance test | Slice |
|---|---|---|---|
| ⌘Z / Ctrl+Z and ⌘⇧Z / Ctrl+Y work at all times | Root keymap, `beforeinput`, Compose bypassing the park, scope stack (exceptions in §3.5, listed in §11) | An e2e that presses each chord with focus on each Studio surface in turn, including Compose with focus, a code field, the preview and the page body; the gate (§3.2 rule 6) | 3, 4 |
| Survives reload | IndexedDB, sidecar hash (§5) | The three reload e2es of §5 | 5 |
| Off the main thread | The 16 ms budget; broad diffs never on the main thread (§4.3) | The `npm run bench` Filo rows (since 2026-11-16): their milliseconds are a cost record in Node, reported and not gated, and they gate on what a step stores; the `performance.measure` e2e in three browsers checks every step happens and is measured | 3, 5 |
| A max-changes limit with an LRU | Entry cap default 100, max 500; cross-document LRU by bytes (§4.4) | Unit tests: 501 clamps to 500; the 101st entry folds; eviction by last write | 2, 5 |
| Diff/patch, not copies | Patches; marks with anchors instead of copies | Property tests (apply then invert is identity; compose agrees with sequential apply; map is consistent); a scripted trace on the 134 KB deck (300 edits: typing bursts, 10 settings writes, 5 AI applies, 25 marks spread evenly) stores at least 10x less than 25 copies | 2, 6 |
| Used wherever undo is needed | The commit path and the gate | The gate; this list: deck source (both editors, settings, rail, AI, lint, restores, pane picks), Library asset editors, Fabricate, Motion Studio, Lexicon, Acronyms | 3, 4, 7 |
| A docs site and a logo | §8 | The site builds; `tools/screenshot.js` at three widths | 8 |

`npm run bench` gains a scenario for commit, undo and the broad diff on the 134 KB deck
(HARD RULE #19).

## 10. Build order

Each slice builds and tests against `main` alone (HARD RULE #17). The order puts the riskiest
unknown first, and each slice leaves the Studio no worse than today if the next one stalls.

**0. Stop the silent loss (a standalone PR, before any Filo code).**
- Report a failed checkpoint write: a toast, "Couldn't save this version: storage is full", with
  a link to the storage overlay.
- Move checkpoints to IndexedDB; migrate existing `SNAP_PREFIX` localStorage keys on first boot
  and delete them after.
- `saveCheckpoint` becomes async; its six call sites stop using its return value and read the list
  from the store's subscription.
- The workspace backup's export and import (`studio-store.ts:1190-1236`) move to the async store.
- Done when: an e2e fills the quota in WebKit and sees the toast, an e2e restores a backup that
  holds checkpoints, and no `SNAP_PREFIX` key remains after migration.

**1. Compose spike (throwaway code on a branch; the deliverable is a go/no-go section in this
note).**
- Inputs: a minimal patch format (`{ from, to, insert }` triples in source offsets), and a map
  from Compose slide nodes to source offsets taken from the emit baseline.
- It proves, or fails to prove: (a) applying a patch to only the slides it covers keeps the emit
  byte-identical for every untouched slide, on every deck in `test/integration/baseline-decks/`;
  (b) folds and caret survive; (c) a patch applies while Compose has focus without parking;
  (d) per-slide patches can be emitted from a ProseMirror transaction.
- **Go** when (a) through (d) hold and an apply costs 5 ms or less on the 134 KB deck in all three
  engines. **No-go** writes the full-resync fallback (§3.3, change 4) into this note before slice 2.

**Slice 0 as built (#2929).** One deviation from the plan above, for a smaller and safer change:
`saveCheckpoint` stayed synchronous. `checkpoint-store.ts` keeps an in-memory cache in front of
IndexedDB, so the call sites and the backup code did not change. Each checkpoint is its own record,
every change is one read-modify-write transaction, other tabs re-read over a `BroadcastChannel`, and
each change returns a promise that settles once it is durable (the Library's rename awaits it). An
independent checker found that the first cut's whole-list writes let two tabs erase each other's
versions; the per-record design is the fix. The quota e2e fakes the failure by making `put` throw
(in Chromium, Firefox and WebKit); a real full quota was not reached.

**Slice 1 result: GO** (2026-10-27; evidence on branch `claude/filo-slice1-compose-spike`,
`docs/src/lib/compose/scoped-resync.ts` and its `.spike.test.ts`, never to be merged).

| Criterion | Result |
|---|---|
| (a) Untouched slides stay byte-identical | Every deck in `examples/` plus the gallery (326 decks; the baseline folder holds only one). Edit, delete, insert and front-matter changes around the first, middle and last slide: **3,890 cases, 0 failures, 0 fallbacks**. Each emit equals the target exactly, every untouched slide keeps its node identity, and the undo back to the original text is exact too |
| (b) Folds and caret survive | The caret on an untouched slide keeps its text and offset, and a fold (the collapse plugin's node decoration) maps through the transaction onto the same slide, in all 3,890 cases |
| (c) Applies while focused, without parking | A real `EditorView`, focused, with a character typed before and after the apply: focus, caret and both keystrokes intact in Chromium, Firefox and WebKit |
| (d) Per-slide patches from a transaction | `emitPatch` trims two emits (both built from cached per-slide bytes) to `{ from, to, insert }`; applying it reproduces the emit in every case |
| Cost: 5 ms or less on the 134 KB deck in all three engines | **Patch-driven** apply, median of 7: Chromium 1.5 ms, Firefox 2 ms, WebKit 3 ms (max 3.5 / 4 / 10 ms). Node: 0.18 ms, against 9.25 ms for today's full rebuild |

What the spike changed in the design: re-parsing the whole new source cost 4-7 ms in the browsers,
so the apply is **driven by the patch**. It splits and parses only the slides the patch overlaps
(`scopedResyncPatch`), takes the whole-source path for a front-matter change, and checks that the
edited run still ends at the next slide's separator. That check is load-bearing: an edit that opens
an unclosed code fence swallows the slides after it, and removing the check fails the test that
compares the patch path with the whole-source path. On all 3,890 cases the two paths produce
identical slides.

Not proven by the spike, so slice 4 carries it: IME composition during an apply (the design waits
for `compositionend`), the real `ComposeView` with its guards and plugins (the spike used a plain
`EditorView` and the deck schema), and the `filoHistory` flag that replaces `isHistoryTransaction`.

**2. Filo core, in memory.** The text patch algebra, history, grouping, marks and anchors, limits;
property tests; the trace of §9. No Studio change.

**3. The commit path, with Markdown.**
- Every writer through the intent and the effect; `load` on every deck change.
- The deck editor's CodeMirror drops `history()`. The root keymap, `beforeinput`, shell Undo/Redo
  buttons, the reveal, the `Announce` region, the gate with its sanctioned list, the budget e2e.
- **Compose keeps its own history until slice 4.** While Compose has focus it owns the keys and the
  root keymap yields; its edits are committed to Filo as `origin: 'compose'`, and an emit produced
  by its own undo is committed as an entry labeled "Compose undo". The residual: in the Markdown
  pane, ⌘Z steps back through that entry, which re-applies the edit Compose undid. That step is
  labeled and revealed, so nothing is lost or hidden, and slice 4 removes it. The toasts drop "⌘Z"
  from their text while Compose is the open pane.
- Retires #1, #2 and #4. Slices 3 and 4 should land close together.

**Slice 3 as built.** The glue is `docs/src/components/studio/studio-filo.ts` and the
`filo:commit-path` block of `StudioShell.tsx`; `checkFiloCommitPath` gates both halves of rule 6.
Where it differs from the plan above, and why:

- **An intent carries the text it produced**, not just a label. The commit effect uses an intent
  only when its text is the new source, so an intent left behind by a write that turned out to be a
  no-op can never label a later change; the plan's "a no-op clears its intent" needed every writer
  to know it was a no-op. One trap the e2e found: the editor's `value` sync calls `onChange` with
  the shell's own text, and child effects run before the shell's, so that echo re-stamped "Typing"
  over a settings write. The editor setter keeps the writer's intent when it already names the text.
- **No line diff on the main thread at all.** A change commits with the editor's own edits when it
  has them (CodeMirror's `ChangeSet`), otherwise as Filo's trimmed replace. Both are the narrow patch
  for every local change, so the line diff the plan budgeted for is not needed until slice 5 narrows
  broad entries.
- **The trim had to get faster.** On the 134 KB deck in Chromium on the Studio page, an undo or a
  settings write cost 4-17 ms, almost all of it `trimPatch`'s character loop over an unchanged end.
  It now compares 512-character chunks natively first: worst step **1.1 ms in Chromium, 1.0 ms in
  Firefox, 3.0 ms in WebKit** across typing, undo, redo, a settings write and a whole-deck replace
  (`docs/e2e/filo-undo.spec.ts`, 16 measures per engine). The Chromium `longtask` arm is not in the
  test: a long task on that page contains the React commit and the preview render around the Filo
  call, so it cannot attribute anything to history work; the `performance.measure` arm can.
- **A native text field always keeps the browser's undo**, rather than only "while its value
  differs from the value it was given". React's controlled inputs rewrite that given value on every
  keystroke, so the test could not tell the chat composer mid-draft from a committed field, and a ⌘Z
  in the composer would have undone the deck. After the field loses focus, ⌘Z is Filo's again.
- **Scopes.** The registry's modal scope stack is unused until slice 7; Fabricate, a full-screen
  surface, takes the keys away from Filo entirely, and Present does too. Focus inside any dialog
  (a photo's details, a picker, the drawer) yields as well: an undo there would change a slide the
  author cannot see.
- **The independent check** (one checker, per the brief) found, and this slice fixes: forward
  typing never split at a slide break (Filo asks `boundary` with two equal offsets, and the first
  cut returned early on them); the ⌘Z flush could commit a not-yet-rendered deck load against the
  deck being left; `beforeinput` undo ignored IME composition; non-Latin layouts missed the chord
  (now read from the physical key, as CodeMirror does); and the gate missed `Mod-Shift-z`,
  `Ctrl-y`, `UndoManager`, namespace imports and an unclosed block. Two limits stay, both slice-3
  interim or live-only: an undo made by Compose's own stack is recorded as a new "Compose undo"
  step (slice 4 removes it), and in a live session the settings toast's Undo goes to
  `Y.UndoManager`, which merges a write made within its 500 ms capture window with the typing
  before it.
- **Live sessions.** The root ⌘Z reaches the session's `Y.UndoManager` through `LiveCollab.undo` /
  `redo`, so undo outside the editor works in a session too; the shared deck's changes reach Filo
  as one outside change when the session ends. `tools/live-session-check.mjs` (on demand, two
  Chromium processes over the real relays) now has the host press Ctrl+Z with focus on the page
  body: on 2026-10-28 its own edit went, the guest's stayed on both sides, and Ctrl+Shift+Z brought
  it back. The same run then typed in Compose and pressed Ctrl+Z with focus there: the edit went on
  both sides, the guest's stayed, and focus stayed in Compose. The pill's Undo and settings writes
  in a session are pinned in CI by `docs/e2e/filo-live.spec.ts` (added 2026-10-28; nightly, in
  Chromium, Firefox and WebKit): two browser contexts in one real session, real WebRTC between
  them, and `docs/e2e/live-relay.ts`, a Nostr relay inside the test process that
  `routeWebSocket` puts in place of the public relays. The host renames the deck (a settings
  write), the guest then types, and ⌘Z with focus on the Studio chrome takes back the rename while
  the guest's newer line stays on both sides; in Compose each person's pill Undo takes back that
  person's edit past a newer edit of the other's. A mutation that lets the undo manager track the
  other person's edits too (`trackedOrigins: [null, REMOTE]`) fails both tests. Not covered: AI
  applies and rail moves in a session (the same null-origin path), and the settings toast's Undo,
  which can still merge a write made within 500 ms with the typing before it
  (`followups.d/2940-p7-live-undo-toast-and-ai.md`).
- **The phone's Undo and Redo** sit in the header beside the mode toggle, in every pane. The
  pre-paint skeleton (`StudioChromeSkeleton.tsx`) draws the same two buttons, disabled, because it
  paints before the stored pane is known and `studio-smoke`'s shell-parity tests fail on any control
  the app adds at hand-off (a first cut hid them in Compose and shrank the deck switcher from 182 px
  to 106 px on hydration). At 390 px the deck switcher's title truncates sooner; below 360 px both
  drop the pair, because at 320 px it left the deck title no width at all. Those phones keep Undo
  in Compose's pill and have none in the Markdown pane, which is filed as a follow-up.
- **The carry is gone** (#2), with `editor-carry.test.ts`; `studio-filo.test.ts` pins the same
  invariant (two new decks with identical bytes keep separate histories), and the e2e oracles in
  `markdown-stress.spec.ts` now assert that a Compose edit is on the one history.

**4. Compose on Filo.** The five Compose changes of §3.3, with the spike's answer for change 4;
remove Compose's gate entries. Retires #3.

**Slice 4 as built.** Compose keeps no undo of its own. `docs/src/lib/compose/filo-history.ts`
holds the `FILO_HISTORY` mark, `closeFiloGroup`, and `historyTransaction`, which turns the text an
undo produced into one transaction over only the slides that differ (the spike's
`scoped-resync.ts`, now production, with its 326-deck test kept as the guard). The five changes:

1. **No park for an undo.** The shell calls `ComposeView.applyHistory(text)` before it sets the
   source, so the undo lands at once, focused or not, and `lastEmittedRef` moves with it; the
   source effect then sees its own text and does nothing. An undo asked for during an IME
   composition waits for `compositionend` (`composing` / `afterComposition`) instead of running.
2. **One mark replaces `isHistoryTransaction`** in the structural guard, the pane-marker guard and
   the inline-object `afterHistory` flag. The guard tests drive the restore of a deck wipe through
   Filo and `historyTransaction`; on the pre-slice guard four of them fail, which is the deck wipe
   coming back.
3. **Per-slide patches.** Compose's emit commits as a trimmed replace. Untouched slides re-emit
   their cached bytes, so the trim is already the edited slides' narrow patch; no second diff runs.
4. **Scoped apply** with a fallback: if the transaction's emit is not exactly the undo's text, the
   full `resyncFrom` runs, so a deck shape the spike missed costs folds and caret, never the text.
5. **The rest of the history API.** The `closeHistory` callers mark `closeFiloGroup`; the shell
   closes Filo's open step when that mark arrives (with an emit, as `{ close }`, or alone, as
   `onCloseGroup`). The pill's Undo and Redo, and the pane toast's Undo, go through one module
   bridge to the shell's `runHistory`, enabled from Filo's `canUndo` / `canRedo`.

Compose's five gate entries are gone; the sanctioned list holds the live binding and `CodeField`.
The slice-3 residual ("Compose undo" steps) and the toast wording that depended on the open pane
are gone with them.

What the build and the independent check found, all fixed in this slice:

- **ProseMirror swallows Mod-Z and Mod-Y itself** (`captureKeyDown` calls `preventDefault` so the
  browser's native undo never touches its DOM), so the chord never reached the root keymap, which
  skips a prevented event. Compose sends the chord to Filo from its own keydown handler, through
  the same `undoChord` / `undoOwner` the root uses. Only the e2e caught it; every unit test passed.
- **A parked outside change came back on blur after its own undo**: `applyHistory` now clears the
  parked change first (pinned in `ComposeView.sync.test.tsx`; the test fails without the fix).
- **⌘Z in a note being written undid the deck**: `undoOwner` now checks for a text field before
  the `data-filo-owned` surface around it, so the note keeps the browser's undo.
- **Live session**: the session's undo is mirrored into Compose at once too, or a focused Compose
  parked it and the next keystroke pushed the undone text back.
- **IME**: several undos asked for during one composition queue as one (the last one asked for).
- **A real IME pipeline** (added 2026-10-28): `filo-compose.spec.ts` also drives Chromium's own
  IME through the DevTools protocol (`Input.imeSetComposition`, then `Input.insertText`), so the
  composing text is real and the browser fires its own composition events. An undo pressed
  mid-composition leaves the deck and the composition alone, and lands on the commit, taking back
  exactly that step. It passes on the e2e build, also at 6x CPU throttling. On the slower dev
  server the queued undo once failed to land, alongside timing failures in four unrelated Compose
  tests there; it did not reproduce on the build that ships, so no change was made for it. A
  device's IME is still unverified (P3).
- **WebKit's own undo command** (added 2026-10-28): Safari's Edit menu and iOS's shake reach the
  page as a `historyUndo` beforeinput, not as ⌘Z. `filo-undo.spec.ts` raises it with
  `document.execCommand('undo')` in WebKit, with focus in the editor, and Filo undoes the last
  change. In Chromium and Firefox that call raises no event (measured), so the test runs in WebKit
  only; Chrome's own Edit menu and the device gestures themselves are still not driven (P3).
- **The caret after an undo** sat at the edge of the slide the undo replaced (and the reveal then
  moved it to the slide's first line), so the next keystroke landed there. The undo now puts the
  caret at the end of the change, using the replaced slide's own `findDiffEnd`, and a reveal from
  `history` keeps a caret that is already in the slide it reveals.

**Cost, measured on the 134 KB deck** (`docs/e2e/filo-compose.spec.ts`). The history's own work
in applying an undo to Compose (the transaction, the change diff, the emit check, the object pass:
`filo:compose-work`) is **3-9 ms in Chromium and Firefox and 6-11 ms in WebKit**, run alone; the
spike's apply alone stays at 1-4 ms. Two changes got it there: the change flash rides in the undo's
own transaction instead of a second dispatch (that dispatch alone cost WebKit 38-57 ms), and the
chip that points at an off-screen change reads layout on the next frame. What is left is
ProseMirror re-rendering the slide it replaced: 8-16 ms in Chromium and Firefox and 50-240 ms in
WebKit per undo, against 6-24 ms and 17-28 ms for an ordinary keystroke on the same deck. That is
Compose's render cost on a deck this size, which typing pays too; it is recorded as a follow-up,
not budgeted here. The e2e first held the median of the history work to 16 ms and its worst to 50;
that bar failed on runner load (19 ms in Firefox beside other engines, 2026-11-12), so it now holds
the WORK instead (HARD RULE #32): each undo or redo replaces exactly one slide node, leaves no
`filo:compose-resync` mark (the full rebuild), and its split and parse read under a sixteenth of the
deck (`scanned` on `ScopedResync`, measured 1,363 and 1,861 of 134,372 characters; the whole-source
path reads all of it). The milliseconds are logged by the e2e and recorded by `npm run bench`'s
Compose row, which gates on the same characters read.

The tests that pinned "one undo step" with prosemirror-history (inline objects, images, raw
blocks, the pane pick) now pin it on a Filo history through `filo-harness.test-util.ts`, which
drives Compose the way the shell does. Known limits: an object, image or raw-block edit is
announced as "Undid: Typing", and the pane toast's Undo reports success even when the history has
nothing left to undo.

**5. Persistence.** The IndexedDB store, the sidecar and the reload path, tombstones, the two-tab
lock, the LRU, and the worker that narrows broad patches.

**Slice 5 as built** (2026-10-28). The library half is `docs/src/lib/filo`: `snapshot.ts` (`toSnapshot`,
`restoreSnapshot` in place so every writer's head and every subscriber stay valid,
`compactHistory`, `replaySnapshot`), `narrow.ts` and `store.ts`. The storage half is functions
outside the `History` class, so a bundler can drop it where only the in-memory history is used, and
the Studio loads it and its glue after the first paint, importing the source modules rather than
the package entry. The first cut imported the package entry from the lazy glue too; the package is
one built module, so the store and the diff stayed in the eager chunk, 2.1 KB past the Studio's
route-budget ceiling (`check:route-budget`). Now 540.8 KB against a 542.3 KB ceiling. The Studio half is
`docs/src/components/studio/studio-filo-persist.ts` and its worker, `filo-narrow.worker.ts`. Where
it differs from the plan above, and why:

- **The sidecar is written only by the Studio's own save of the open deck** (`saveSourceGuarded`,
  beside the source, key `lattice-studio-filo-sum-<id>`), never by the Library's rename, a backup
  restore, an import or a save for another deck (`onRetire`). Those writes did not go through the
  history, so on the next open they read as changed outside the Studio, which is what they are.
  During a live session the sidecar is removed, so the session's text also comes back as one
  outside change, as rule 5 says. Another Studio tab's save of the same deck does write the
  sidecar, so its text comes back as "Unsaved changes" rather than a gap. That is safe: in every
  case the stored stack first replays to its own text and the step bridges from there to the
  source, so the case chooses the label and whether the undo stops, never which text a patch
  meets.
- **A deck changed before storage answers keeps its undo in memory.** The stored history arrives a
  moment after the Studio paints (an IndexedDB read, then the worker's replay). The first cut
  refused the stored past when the author had already changed the deck, and the next write
  overwrote it (the checker reproduced it). The second cut merged the stored past under the early
  steps; that raced the author's own undo, and main's `studio.controls.test.tsx` strip test (two
  slide ops, two ⌘Z) failed on loaded CI runners at a rate no local delay sweep or interleaving
  test reproduced. As built, the Studio records the history's revision when it asks to open the
  deck, and if the revision moved before storage answered and something is stored, that session
  does not merge and does not write: its undo stays in memory, and the stored past is left intact
  for the next load (`createFiloPersistence` reports `touched`). A deck with nothing stored is
  owned as usual. `adoptStored` keeps its early-step handling for a caller that wants it.
- **A failed write is retried** by the next idle write or the `pagehide` flush, a generation read that failed is read again at the next write (a store that ran Clear all refuses its own writes outright, so the retry cannot let its flush through), a worker request that gets no answer falls back after 15 s, and a deck deleted
  in one tab leaves a tombstone, so a tab that still shows it (and holds its lock) cannot write it
  back. A tab holds the lock of every deck it opened for the session, and a tab that started
  memory-only stays so.
- **A restore is verified in the worker.** The new bench tier found that replaying a 100-step
  history on the 134 KB deck costs 16-34 ms in Node (19.5 ms median, 64 ms worst in the bless run),
  over the 16 ms budget of §4.3. The worker replays it (`replaySnapshot`, every step checked against
  the text it was recorded on) and the main thread restores it with `verified`, which costs 0.35 ms.
  With no worker the restore replays in place.
- **Broad steps are narrowed only for storage.** Before an idle write the worker splits each change
  of 1,024 characters or more into the lines that differ (a bounded Myers line diff that checks its
  own result). In memory the step keeps its trimmed replace; every step the worker has seen is
  remembered by identity, narrowed or not, so each step crosses to the worker once. On the bench's 100-step history the stored size
  falls from 2.18 M characters to 280 K. A write on `pagehide` does not wait for the worker.
- **The generation is store-wide**, not per document: Clear all empties every document at once, so
  one number does the same job. The tab that cleared keeps its old number, so its own `pagehide`
  flush on the reload is refused; governance awaits the clear before it reloads, and a clear that
  did not reach storage is reported as "decks" failing.
- **An empty history is not stored.** The first cut wrote one for every deck opened, at every boot.
  The Chromium real-quota test in `checkpoint-storage.spec.ts` caught it: the extra write moved the
  measured usage it sets its quota from, and the checkpoint it expects to be refused was saved.
- **Measured cost, and what it leaves out.** The main-thread restore (0.35 ms) does not count the
  IndexedDB read's deserialize or the copy to the worker, which grow with the stored size; narrowing
  is what keeps that size small (280 K characters instead of 2.18 M on the bench's history).
- **Not built:** the gzip of the floor (stored as text; the budget counts it at that size), and
  reporting a dropped history's marks to the author (the store calls `onEvict` with the count; the
  Studio does not use Filo marks until slice 6).

Evidence. `docs/e2e/filo-reload.spec.ts` runs the three tests of §5 and the two-tab rule in Chromium,
Firefox and WebKit (24 of 24 over two repeats). Two mutations fail it: never adopting the stored
history fails all three reload tests, and ignoring the sidecar fails the killed-page test.
Under load (four workers, ten repeats, three engines) the first cut of the spec failed 28 of 120
runs, and every failure was the test's: a retry of ⌘Z fired before the previous press had resolved
and undid one step too many; ` MARK` typed key by key split into several steps whenever a loaded
Firefox paused past the 500 ms grouping window (Filo grouping correctly); the second tab could
claim the lock before the first tab's storage module loaded; and the second-tab notice closed
before a slow assertion looked. The spec now waits for each press to resolve, inserts each edit as
one step, waits for the first tab's claim, and samples the status pill from before the boot; the
notice itself now dwells 8 s, since it arrives while the tab is still loading. After the fixes:
120 of 120 under the same load, and `filo-live.spec.ts` 30 of 30. The one unexplained failure the
first pre-merge card reported is the first of these (the double ⌘Z).
`npm run bench` has a Filo tier, blessed in `test/benchmark/baseline.json` (`filoDatasets`):

The 100-step rows commit 100 steps; the 2 MB byte cap keeps 90 of them, which is the `steps: 90`
the baseline records.

| Row (134 KB deck, Node, median) | Before (main, be19565) | After |
|---|---|---|
| Type 200 characters, per keystroke | 0.171 ms | 0.17 ms |
| An AI apply (two distant slides) | 0.042 ms | 0.03 ms |
| Its undo and redo | 0.473 ms | 0.31 ms |
| Snapshot, 100 steps | — | 0.57 ms |
| Restore after a reload, main thread | — | 0.35 ms |
| Verify, in the worker | — | 21.7 ms |
| Narrow the broad steps, in the worker | — | 29.0 ms, 2.18 M to 280 K characters |

**6. Checkpoints become marks.** Migrate the slice-0 checkpoint store into marks; restores use the
rename mapping of §2.3. Retires #5.

**7. Other documents.** Library assets, Fabricate, Motion Studio, Lexicon, Acronyms; `CodeField`
drops its `history()` and its gate entry. Retires #6 and #7.

**8. Docs site, mark and package**, after slice 4 is merged.

## 11. Decisions

Settled by the owner on 2026-10-27:

| Question | Decision |
|---|---|
| Who owns undo | **Filo.** The editors drop their own `history()` |
| Entry cap | **Default 100 steps per document, hard maximum 500** |
| Live sessions | **Wrap `Y.UndoManager`** behind a Filo adapter |
| Name | **Filo** |
| Build order (D1) | **Risk first, as in §10**: the checkpoint fix, then the Compose spike, then the core |

Open, with the default that applies if nobody objects. The first five narrow or interpret a stated
requirement, so they are the owner's to confirm:

| Question | Default |
|---|---|
| "Off the main thread" | A measured budget: no history step over 16 ms on the main thread, and broad diffs never on it (§4.3) |
| "Generic" | v1 handles text only; the `json` adapter waits for a second user (§4.1) |
| "At all times" | Except inside a native field mid-edit, during IME composition and in present mode; and, if the Compose spike fails, an undo in Compose costs folds and caret (§3.5, §3.3) |
| "LRU with a max-changes limit" | Two bounds: a per-document entry cap and a cross-document LRU by bytes (§4.4) |
| Docs site, logo and package timing | After slice 4 is merged (§8) |
| Cross-document byte budget | 50 MB of IndexedDB |
| Per-document byte cap | 2 MB |
| Workspace backup carries history | No |

## 12. Review record

Three review rounds shaped this note (2026-10-27):

- **The adversarial trio** (red team, Munger inversion, independent checker) reviewed the first
  draft. The checker re-measured the localStorage quota in three engines; the red team ran two
  findings as throwaway tests. They corrected the facts (seven mechanisms, a WebKit-specific
  overflow, a 33x not 69x ratio, `Place.unit` as an index) and found the Compose hazards (the focus
  park, the `isHistoryTransaction` guards, lossy emits), the four write paths, the async-undo trap,
  and the two-tab and Clear-all holes. They also reordered the build to put the Compose spike first.
- **A second checker pass** re-read the revision. It measured broad diffs at 150-375 ms in Node
  (later 260-721 ms in browsers), showed that old marks could not restore, that the slice-3
  interim could double-undo, that `CodeField` lost its undo too early, and that a deck switch
  needs `load` rather than the base check.
- **A holistic checker pass** read the result end to end against the owner's requirements. It
  found the contradictions this rewrite removes: when the worker is built, an acceptance test the
  Long Tasks API cannot run, who commits a patch, a gate that would fail on code the build order
  keeps, a restore that would undo photo renames, an unreachable redo-branch mark, practice decks
  losing undo, reload cases that could not be told apart, and requirements narrowed without
  saying so. This version is a rewrite rather than a patch on the previous one, and slices 0 and 1
  now carry exit criteria.
