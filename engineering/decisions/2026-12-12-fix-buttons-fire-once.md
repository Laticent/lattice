---
status: shipped
summary: >
  A button that applies a fix fires once and is disabled from its first press: each lint diagnostic's actions share one
  shot (onceAll), one document guard disables every CodeMirror lint button after a press, and FireOnceButton does the
  same for the Coach and the toolbar's Fix all.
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
spent until its card or tooltip is replaced; a toolbar button that stays on screen comes back when its work settles.

**How it is held.**

- `docs/src/lib/fire-once.js`:
  - `onceAll(actions)`: the actions of one diagnostic share one shot, whatever presses them (mouse, touch, Enter, the
    lint panel's access keys). `findingsToDiagnostics` and the Studio's fallback lint wrap every card's actions in it.
    This is the guarantee, and a new producer of lint actions must use it: CodeMirror runs an action on a press's
    mousedown and again on its click, so one press held past 100 ms reaches it twice, and the DOM guard below lets a
    press's first mousedown and first click through.
  - `guardFireOnce(document)`: one capture-phase listener per document for every `.cm-diagnosticAction` and every
    `[data-fire-once]` element. The first press passes, the button is then disabled, and a later press is stopped before
    any handler sees it. Both editors install it when they build a view. Because it is keyed on CodeMirror's own class,
    a new lint button in any editor is shown spent and refuses a second press without opting in. Only the primary
    mouse button counts: a right-click delivers no click and must not spend a button that applies on click.
- `docs/src/components/ui/fire-once-button.tsx`: the same rule for React buttons, checked in a ref (two clicks can land
  before a re-render, which state would let through). `key` re-arms a button whose finding changed (Pin keys on the
  finding's message); `rearm="settled"` re-arms a button that stays on screen when its promise settles (both Fix all buttons, Draft all), so a run
  that fixed nothing, or could not load, leaves the button usable.
- `lint-theme.js` draws a spent lint button dimmed, with no hover halo.

**Evidence.** `docs/e2e/fix-once.spec.ts` double-presses the toolbar's "Fix all issues", by mouse at 1440 and by touch
on WebKit at an iPad Pro's landscape width: the button must turn disabled after the first press and before the fixes land
(an observer in the page records it), and the fixes must land once. On `main` it failed 10 of 10 on that check. `fire-once.test.ts` holds the DOM rules against a button wired the way CodeMirror wires its own.

**Not covered here.** The proposal diff's Apply (`diff-card.tsx`) uses `FireOnceButton`, but nothing passes it an
`onApply` today. A spent button in the lint panel (`.cm-panel-lint`) keeps the browser's own disabled look; only the
tooltip's is styled. The chat change card's row buttons swap Apply for Undo in place, so the second tap of a double tap
lands on a different button. Disabling the pressed button cannot catch that; it needs its own decision.
