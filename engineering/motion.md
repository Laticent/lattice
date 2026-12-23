# UI motion — how Studio and docs-site chrome moves

This is the contract for every piece of UI chrome that moves: sheets, drawers, side panels, panes,
dialogs, popovers, menus, toasts, hints, press feedback and gestures. It gives the shared tokens, the
rules, and the gate that holds them (`tools/check-chrome-motion.js`).

**Source.** The rules adapt Emil Kowalski's skills (MIT License, © 2026 Emil Kowalski,
[github.com/emilkowalski/skills](https://github.com/emilkowalski/skills)): `emil-design-eng`,
`animate`, `gestures`, `choreograph`, `interrupt-ui`, `review-animations` and `mobile-native`. We
cite them; we do not install the plugin.

**Decided by the owner, 2026-12-19:** this doc, the ratchet gate, and our own code (no new
dependency) for interruptible sheets.

---

## 1. Scope

**In scope: every piece of UI chrome that moves.**

| Surface | Where it lives today |
|---|---|
| Sheets and drawers: phone bottom sheets, `StudioDrawer`, `WorkspaceSheet`, `PanelSheet` | `ui/sheet.tsx` (`sheetBox`), `ui/panel.tsx` (`PanelSheet`), `studio/StudioDrawer.tsx`, `ui/persistent-surface.tsx`, `studio/lazy-panel.tsx` |
| Side panels opening and closing | `PanelSheet` on the right off the phone, `PersistentSurface` |
| Panes collapsing and expanding | `ui/resizable.tsx` (react-resizable-panels), the Studio header and deck-actions bar (`studio/StudioShell.tsx`) |
| Dialogs, popovers, menus, selects, tooltips, the command palette | `ui/dialog.tsx`, `popover.tsx`, `dropdown-menu.tsx`, `select.tsx`, `tooltip.tsx`, `command.tsx`, `studio/LayoutMenu.tsx` |
| Toasts and transient hints | `ui/sonner.tsx`, `lib/notify.ts`, `lib/cenno/` |
| Press feedback | `:active` rules |
| Swipe and drag dismiss | phone sheets; Sonner's built-in toast swipe |
| Reduced motion | all of the above |

Paths are under `docs/src/components/` unless they start with `lib/`, which means `docs/src/lib/`.
Toasts and hints belong to the 🍞 Toasts and hints line: this doc sets their numbers, and that line
applies them in its own files.

**Out of scope: deck and slide motion.** Motion an author writes into a deck (`lib/anima`, the
`motion-*` slide tokens, the Motion Sheet) follows its own contract,
[`engineering/decisions/2026-09-02-frame-model-for-motion.md`](decisions/2026-09-02-frame-model-for-motion.md).
Vetrina tours are content too, and the gate skips them. The exported player's controls
(`lib/ui/controls.tokens.css`, `--ctl-ease`) ship in exported files, so retiming them is an export
change and needs the owner's sign-off first (CLAUDE.md §Quality bar). They hold the house curves'
values: `--ctl-ease` is `--ease-out`'s and `--ctl-ease-move`, which the progress line runs on, is `--ease-in-out`'s.

## 2. Ask first: should it move at all?

Count how often a person sees the motion:

| How often | Motion |
|---|---|
| 100+ times a day, or from the keyboard (the command palette, slide navigation, editor commands) | **None.** It appears at once. |
| Tens of times a day (hover states, list changes) | Short or none. |
| Now and then (sheets, dialogs, toasts, panels) | The standard timings below. |
| Rare or first-time (onboarding, an empty state) | May add a little delight. |

Motion that repeats all day stops reading as polish and starts reading as delay.

## 3. Tokens

The tokens live in one stylesheet, the UI kit's `tokens.css`, inside `@theme static`. The three curves
replace Tailwind's own, so `ease-out` and `ease-in-out` classes read them, and a transition that names
no curve gets `--ease-out`; `ease-drawer` is new. In plain CSS, write `var(--ease-out)` and
`var(--dur-menu)`.

| Token | Value | Use |
|---|---|---|
| `--ease-out` | `cubic-bezier(0.23, 1, 0.32, 1)` | anything entering or leaving |
| `--ease-in-out` | `cubic-bezier(0.77, 0, 0.175, 1)` | something already on screen moving to a new place |
| `--ease-drawer` | `cubic-bezier(0.32, 0.72, 0, 1)` | sheets, drawers, side panels |
| `--dur-press` | `120ms` | press feedback |
| `--dur-tip` | `150ms` | tooltips, small popovers |
| `--dur-menu` | `200ms` | menus, selects, popovers |
| `--dur-dialog` | `250ms` | dialogs |
| `--dur-sheet` | `400ms` | sheets, drawers, side panels (enter) |
| `--dur-toast` | `400ms` | toasts |

**Exits run at about 80% of the enter time**: a 250 ms dialog leaves in 200 ms, a 400 ms sheet in
300 ms, a 200 ms menu in 150 ms.

**Keep the motion in one place.** Shared surfaces take their motion from a few classes in the
stylesheet, not from class strings repeated in every part: one place to read it, and no motion
bytes in every page's script. A time that code must also know (to wait for an exit, say) is copied
from the token and changed with it.

## 4. Rules

1. **Ease-out to enter and leave. Ease-in-out to move something already on screen. Never `ease-in`
   on UI**: it starts slow, so the interface feels late to answer.
2. **Exits are faster than entries.** The person has already decided; don't make them watch.
3. **UI motion stays under 300 ms.** Sheets, drawers, side panels and toasts may run to 400 ms
   because they cross the screen.
4. **No motion on keyboard actions or anything used 100+ times a day** (§2). A command palette
   opened from the keyboard appears and leaves at once.
5. **Never `scale(0)`.** Nothing real appears from nothing. Start at `scale(0.95)` or higher, with
   opacity 0.
6. **Grow from the trigger.** Popovers, menus, selects and tooltips set `transform-origin` to the
   Radix variable (`origin-(--radix-popover-content-transform-origin)` and its siblings). Dialogs
   keep the center.
7. **Animate `transform` and `opacity` only.** Never `width`, `height`, `max-height`, `top`, `left`,
   `margin` or `padding`, and never `transition-all`: each frame re-runs layout and the motion
   stutters. A pane collapses with a transform, or at once.
8. **Anything the person can reverse mid-flight uses transitions, not keyframes.** Sheets, drawers,
   side panels and panes can be closed while they open. A transition turns around from where it is;
   a keyframe animation restarts from zero and the panel jumps. Keyframes stay fine for spinners and
   one-time entrances.

   **How to build it:** slide on a `translate` transition and enter from `@starting-style`. Radix
   removes a closing node when its *animation* ends and never waits for a transition, so the closing
   box and its overlay also run a keyframe that draws nothing (a hold) for as long as their exit. A
   browser without `@starting-style` (Safari before 17.5) shows the surface at once on open; its
   close still slides.

   **The limit:** a long task on the main thread just before the reversal (about 100 ms or more)
   makes Chrome finish the reverse transition at once, so the panel snaps open instead of turning
   around. A production build opens a sheet in tens of milliseconds; a development build's slower
   React can take hundreds and shows the snap. Judge reversals on a production build.
9. **The overlay leaves last.** An overlay's exit outlasts its box (dialog overlay 300 ms over a
   200 ms box; sheet overlay 400 ms over a 300 ms sheet). Radix portals the two separately; an
   overlay that finished first was mounted again on top of a dialog reopened in the gap.
10. **Swipe and drag to dismiss.** While the finger is down, the surface tracks it 1:1 with no
    transition. On release, it dismisses past 40% of its travel or above 0.11 px/ms (Sonner's
    threshold), and otherwise springs back. The settle starts from the release velocity. A button
    close never bounces.

    **How to build it on a bottom sheet:** start the drag only in the sheet's top 56 px (its
    header), never on a control, and only for touch and pen. While the finger is down, turn the
    transition off and set `translate` inline. On release, the sheet's own transition settles it,
    timed as the remaining distance at the release speed (120 ms up to the sheet's own time),
    because CSS cannot seed a velocity. A horizontal pan that starts in the header does not scroll,
    and a second finger ends the drag, so pinch-zoom still works.
11. **Reduced motion keeps the fade.** Under `prefers-reduced-motion: reduce`, drop translate and
    scale and keep a short opacity change. Fewer and gentler, not zero: a panel that just appears
    is harder to follow. Drag still tracks the finger. A keyframe overlay (dialog, popover, menu,
    select, tooltip) zeroes its zoom and slide and keeps its fade.
12. **Toasts run 400 ms**, the one exception to rule 3 outside sheets.
13. **Press feedback is `scale(0.97)` over `--dur-press` with `--ease-out`**, and only on controls
    that are pressed now and then: one class (the UI kit's `lx-press`), never on a disabled control,
    and none under reduced motion. Hover effects sit behind `@media (hover: hover) and (pointer: fine)`.
14. **A leaving element stays in the page until its exit ends.** Removing a node the moment its state
    changes (`{open && <Panel />}`) kills its exit: it just vanishes. Keep it mounted and mark it
    leaving, then remove it on `animationend` or `transitionend`, with a timer a little past the
    exit as a backstop. Radix parts do this for their own content, but only for an *animation* (rule 8).
    A panel you keep mounted and slide off screen still takes room in the page: clip its parent
    (`overflow: hidden`) and hide it once the exit ends (`visibility: hidden`, delayed by the exit's
    time). Otherwise the page grows sideways, and a dialog's scroll lock, which measures the
    scrollbar, can squeeze the whole layout to nothing on a phone.

## 5. The gate

`checkChromeMotion` (`tools/check-ownership.js`, pure checks in `tools/check-chrome-motion.js`) runs
in `npm run build`, `build:check`, lefthook and CI. It reads `docs/src` and `lib/ui`, and skips tests,
generated files, `docs/src/lib/anima`, `docs/src/lib/vetrina` and `docs/src/pages/proto`. Comments
don't count. It fails on:

| Hit | Rule |
|---|---|
| a `cubic-bezier(` outside a token file (`*.tokens.css`, `tailwind.css`, the kit's `ui/tokens.css`) | §3 |
| a bare `ease-in` | 1 |
| `transition-[…]` or a CSS `transition` naming a layout property, or `all` | 7 |
| a transition set from code naming a layout property, or `all`: an inline style object (`transition`, `transitionProperty`, a quoted or vendor key, across line breaks), `el.style.transition =` or `el.style['transition'] =`, or `setProperty('transition', …)`. A value held in a variable or built by concatenation is not read; a call or label with a layout word in a string (`transition: t('top.title')`) can read as one | 7 |
| `transition-all` | 7 |
| a class string with a `duration-*` and no `transition*` class in the same string, unprefixed or with the duration's own prefix: it runs over `transition: all` (#4363) | 7 |
| `scale(0)`, `zoom-in-0`, `scale-0` | 5 |
| a file with `animate-in` / `animate-out` and no reduced-motion variant (`motion-reduce:`, `motion-safe:`, or an `lx-*-motion` class) | 11 |

**No file holds a hit.** The gate began as a ratchet that grandfathered 34 hits in 22 files (#4379,
2026-12-19 and 12-20). The motion cleanup fixed every one (#4431, #4438, #4439, #4441), and the empty
budget was removed, so any hit in any file fails. Fix the motion; there is no count to raise.

Rules 2, 3, 4, 6, 8, 9 and 10 need judgment and are checked in review, with the recordings below.

## 6. Evidence for a motion change

A change to chrome motion ships recordings of the surface opening, closing, and being reversed
mid-flight, at 1440, 820 and 390 px, before and after (Playwright `recordVideo`). Add a
reduced-motion recording when the change touches it. A gesture claim names the device it ran on; a
desktop emulation of touch stays UNVERIFIED until the 📱 devices desk checks it on a phone (HARD
RULE #23).

## 7. Where it lives in Lattice

§2 to §4 hold the portable rules; the design kit's `web-motion` skill includes them word for word, so
they name no file of ours. This section maps them onto our code. Paths are under `docs/src/components/`
unless they start with `lib/` (`docs/src/lib/`) or `tools/`.

| Rule | Where |
|---|---|
| Tokens (§3) | the kit's `docs/src/components/ui/tokens.css` (`@theme static`), which `docs/src/styles/tailwind.css` imports and the ui kit publishes. It also sets `--default-transition-timing-function` to `--ease-out` |
| Times code must know (§3) | `studio/lazy-panel.tsx` mirrors the sheet's times as `SHEET_ENTER_MS` and `SHEET_EXIT_MS`; change them together |
| Motion in one place (§3) | the UI MOTION RULES block of `ui/tokens.css`: `lx-sheet`, `lx-scrim`, `lx-menu-motion`, `lx-dialog-motion`, `lx-tip-motion`, `lx-hold`, `lx-press` |
| Palette at once (rule 4) | `CommandDialog` (`ui/command.tsx`) passes `still` to `DialogContent`, which leaves `DIALOG_MOTION` off the box and the fade off the overlay: the site search. The Studio's palette is an inline dropdown with no motion off the phone (`studio/CommandPaletteBody.tsx`); on a phone, where a tap opens it, it is a `PanelSheet` and slides like any sheet |
| Panes (rule 7) | panes collapse at once today (`ui/resizable.tsx`), and that stays |
| Sheets (rule 8) | `sheetBox` in `ui/sheet.tsx`, classes `lx-sheet` and `lx-sheet-<side>`; the hold is `lx-hold`. Production builds open the Studio's sheets in about 30 ms; the dev server's development React takes about 200 ms and shows the snap. Copy this for any new surface that slides |
| Overlay last (rule 9) | `ui/dialog.tsx`, the note above `DialogOverlay`; `ui/persistent-surface.tsx` keeps its overlay until the overlay's own `animationend` |
| Swipe (rule 10) | `ui/swipe-dismiss.ts`, loaded on first use by `useSwipeDismiss` in `ui/swipe-dismiss-hook.ts`, wired in `SheetContent` for `side="bottom"` and in `PersistentSurface` with `swipe`. No header scrolls sideways today, so the header band can own a horizontal pan. A wired sheet carries `data-swipe-ready`, and `data-swiping` while the finger is down. No one has yet checked it with a real finger on a real phone |
| Reduced motion (rule 11) | the `lx-*-motion` classes' reduced-motion rule zeroes tw-animate's zoom and slide variables |
| Press (rule 13) | `lx-press` in `ui/tokens.css` |
| Kept until the exit ends (rule 14) | Radix Presence for the kit's parts; `ui/persistent-surface.tsx` (`scrimLeaving`) for its overlay |
