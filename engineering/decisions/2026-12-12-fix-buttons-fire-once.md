---
status: shipped
summary: >
  A fix button fires once and is disabled from its first press: every linter returns through onceDiagnostics (one shot
  per card), one document guard disables every lint button and every [data-fire-once] button after a press, and
  FireOnceButton does the same for the buttons StudioShell renders, on an eager-byte allowance the owner granted.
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
  before a re-render, which state would let through). It is on the buttons `StudioShell.tsx` renders: the toolbar's
  "Fix all issues", the Coach's Fix all and Draft all (`rearm="settled"`: back when the run's promise settles; the
  editor's `fixAll` returns it) and Apply all (`key` on the proposal count). It adds no classes of its own.
- The Coach card's Fix, Re-draft, Pin and Apply carry `data-fire-once` and the card installs the guard itself (a Coach
  used without the editor on screen). A state change swaps in a fresh, keyed button; Pin keys on the finding's message.
- `lint-theme.js` draws a spent lint button dimmed, with no hover halo.

**Where it lives, and why: the route budget.** The Studio's eager JS is over its soft target (`docs/route-budget.json`),
so every eager byte must be declared, and its first HTML sits at its ceiling. The guard and `onceDiagnostics` load with
the editor and the Coach's cards (lazy chunks). Only `FireOnceButton` is eager, in the Studio's own chunk, on an
allowance the owner granted in session (2026-12-12, "Grant ~1 KB allowance now"): studio +212, playground +14
(`docs/route-budget.d/4064-fix-buttons-fire-once.md`). What it took to get there: `onceAll` in `editor-diagnostics.js`
(eager on every route) cost 907 bytes; `FireOnceButton` in `ui/button.tsx` reached every route (+228 each); in a module
the Coach card also imported, it became its own chunk with a `modulepreload` link 27 bytes past the HTML ceiling. With
`StudioShell` as its only importer, Rollup keeps it in the Studio's chunk and the HTML gains nothing.

**Evidence.** `docs/e2e/lint-fix-rule.spec.ts` (its new tests) double-presses the toolbar's "Fix all issues" (by mouse at
1440, by touch on WebKit at an iPad Pro's landscape width) and an editor lint Quick fix (a retired note key, a whole-deck fix
that loads the fix driver first, so its tooltip stays open with the button on screen), by mouse at 1440 and by touch on
WebKit's iPhone profile: the button must turn disabled after the first press and before the fix lands (an observer in
the page records it), and the fix must land once. `fire-once.test.ts` holds the DOM rules against a button wired the way
CodeMirror wires its own.

**A button that turns into its opposite.** The chat change card's Apply becomes Undo in the same place (and Apply all
becomes Undo all), so disabling the pressed button cannot help: the second tap of a double tap lands on a new button.
The card holds the pending state instead (`ChangeCard.tsx` `act`): every action on the card disables the card's action
buttons from the press until the action has run and the double-tap interval has passed (`SETTLE_MS`, 500 ms), and a
press meanwhile does nothing. Focus moves to the row's next button once they are back. Preview and Show source change
nothing and stay live. `docs/e2e/chat-change-card.spec.ts` double-presses a row's Apply and the card's Apply remaining,
by mouse and by touch, and requires both to end applied.

**Not covered yet.**

- The proposal diff's Apply (`diff-card.tsx`) has no caller today, so it stays a plain button.
- A spent button in the lint panel (`.cm-panel-lint`) keeps the browser's own disabled look; only the tooltip's is
  styled.
