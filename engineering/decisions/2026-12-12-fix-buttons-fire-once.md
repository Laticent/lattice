---
status: shipped
summary: >
  A lint fix button fires once and is disabled from its first press: every linter returns through onceDiagnostics (one
  shot per card), one document guard disables every CodeMirror lint button after a press, and FireOnceButton does the
  same on the Coach's cards. The toolbar's Fix all is not covered yet: the Studio's eager JS has no bytes to spare.
---

# Fix buttons fire once

**Symptom.** A double tap or a double click on a button that applies a fix could run it twice. The owner, 2026-12-12,
testing the Coach's ink tooltip on an iPhone: "when these linting fix button are pressed we should absolutely not allow
double tap/click. the button needs to be disabled after touch or click. this type of guard needs to be global".

**Root causes, by surface.**

- **The editor's lint buttons** (`@codemirror/lint`, every editor: the Studio's and the Playground's, the tooltip and the
  panel). CodeMirror runs a button's action on `mousedown` and again on `click`, and drops only a repeat inside 100 ms.
  A second press 101 ms later finds the same diagnostic still in the state (the next lint pass has not replaced it yet)
  and applies it again. Most lint fixes are written against the text they read, so a second apply is usually a no-op, but
  nothing guaranteed it.
- **Our buttons inside a lint tooltip** (`thin-card-fix.ts`, the photo verdict's ink and pin) had no guard at all.
- **The toolbar's "Fix all issues" and the Coach's buttons** (Fix, Re-draft, Pin, Apply, Apply all, Fix all, Draft all)
  had none either. Fix and Draft all
  check "already working" in the render's own copy of the state, which only holds because React re-renders before the
  next press; Fix all stays on screen while its run loads and works, pressable throughout.

**The rule.** A button that applies a fix fires once, and shows it is spent (`disabled`) from the first press. It stays
spent until its card or tooltip is replaced; a button that stays on screen comes back when its work settles.

**How it is held.**

- `docs/src/lib/fire-once.js`:
  - `onceAll(actions)`: the actions of one diagnostic share one shot, whatever presses them (mouse, touch, Enter, the
    lint panel's access keys). `onceDiagnostics(list)` applies it to every card, and both linters return through it: the
    Studio's editor (its fallback and its real lint) and the Playground's. So no producer of lint actions can forget it.
    This is the guarantee: CodeMirror runs an action on a press's mousedown and again on its click, so one press held
    past 100 ms reaches it twice, and the DOM guard below lets a press's first mousedown and first click through.
  - `guardFireOnce(document)`: one capture-phase listener per document for every `.cm-diagnosticAction` and every
    `[data-fire-once]` element. The first press passes, the button is then disabled, and a later press is stopped before
    any handler sees it. Both editors install it when they build a view. Keyed on CodeMirror's own class, so a new lint
    button in any editor is shown spent and refuses a second press without opting in. Only the primary mouse button
    counts: a right-click delivers no click and must not spend a button that applies on click.
- `docs/src/components/ui/fire-once-button.tsx`: the same rule for React buttons, checked in a ref (two clicks can land
  before a re-render, which state would let through). `key` re-arms a button whose finding changed (Pin keys on the
  finding's message); `rearm="settled"` re-arms a button that stays on screen when its promise settles. It adds no
  classes of its own: the caller styles the spent look.
- `lint-theme.js` draws a spent lint button dimmed, with no hover halo.

**Where it lives, and why: the route budget.** Everything above loads with the editor or the Coach's cards, which are
lazy chunks. The Studio's eager JS is over its soft target (`docs/route-budget.json`), so a PR may add no eager bytes at
all, and its first HTML sits at its ceiling. The first cut put `FireOnceButton` in `StudioShell.tsx` and `onceAll` in
`editor-diagnostics.js` (both eager): it added 907 bytes of eager JS and a `modulepreload` link that pushed the HTML 27
bytes past its ceiling. Both CI checks failed, and the cut moved to the lazy side.

**Evidence.** `docs/e2e/lint-fix-rule.spec.ts` (its new tests) double-presses an editor lint Quick fix (a retired note key, a whole-deck fix
that loads the fix driver first, so its tooltip stays open with the button on screen), by mouse at 1440 and by touch on
WebKit's iPhone profile: the button must turn disabled after the first press and before the fix lands (an observer in
the page records it), and the fix must land once. `fire-once.test.ts` holds the DOM rules against a button wired the way
CodeMirror wires its own.

**Not covered yet.**

- The buttons rendered by `StudioShell.tsx`: the toolbar's "Fix all issues", the Coach's Fix all, Apply all and Draft
  all. Fix all cannot apply twice (the editor's `runFixAll` holds a running flag), and Draft all is disabled while it
  drafts, but none dims on the press. Covering them costs eager bytes: the owner's call (a raised soft target, or a
  plan's allowance).
- The chat change card's rows swap Apply for Undo in place, so the second tap of a double tap lands on a different
  button. Disabling the pressed button cannot catch that; it needs its own decision.
- The proposal diff's Apply (`diff-card.tsx`) uses `FireOnceButton`, but nothing passes it an `onApply` today.
- A spent button in the lint panel (`.cm-panel-lint`) keeps the browser's own disabled look; only the tooltip's is
  styled.
