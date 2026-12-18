---
status: in-progress
summary: An audit of every Studio surface that commits, confirms, dismisses or reverts. Studio mostly follows one sound idea, "edits are live and Undo takes them back", but six surfaces broke it when it was read. Deleting a deck with no photos lost it at once, and deleting a slide asked first and then offered Undo as well (both fixed in #4210). The Library details dialog drops typed work on a tap outside (the link editor did too, fixed in #4244), and the lint card drops a typed title when it closes. Four places use the browser's OK/Cancel box. Two places apply a change with no Undo on the toast. Proposed - one four-model vocabulary rule for design/editorial.md, a source-scan test to hold it, and four small PRs. Findings only - no code changed.
---

# Studio action semantics: one vocabulary for commit, dismiss and undo

> **Owner's ruling (2026-12-14, relayed by the command center):** adopt the rule (§6), and build all four fixes in §7,
> in order, one PR each from `main`. The rule now lives in `design/editorial.md` §Studio buttons that commit.
>
> **Escape, revised by the owner (#4212):** Escape cancels a live panel as one undoable step ("Changes discarded." with
> Undo), and a tap outside keeps, like Done. In a field you edit in place, Escape puts the old text back. A staged form
> keeps an unsaved draft when you leave it and never asks "Discard changes?"; a secret is never kept. What Back does on a
> phone keeps, like a tap outside (the owner, 2026-12-15; #4263 wires it for the Library details form). §3 to §7 below
> follow this rule; the Pentimento page (`docs/src/content/docs/pentimento.md` §4 and
> §6) tells it to readers. Shipped: deletes get Undo (#4210), the live link panel (#4244), and fixes 2 to 4 below (#4263).

Asked by the owner on 2026-12-14: "are we consistent across the studio in our semantics and are we using the right words and
concepts." **Findings only. No product code changed.** Decided the same day and taken as fixed here: the slide editor popup
(#4150) applies live, and Done, a tap outside and Back all keep the change, while Undo reverts it. The Library details window
(#4183) is a staged form with Cancel and Save. The goal: less friction, less to remember, fewer clicks.

## 1. The answer

**Studio already has the right core model, and most surfaces follow it.** Filo, the one undo history, records every write to
the deck source (`docs/src/components/studio/studio-filo.ts`, `2026-10-27-filo-undo-history.md`). Since anything that
touches the deck can be undone, the deck editors apply live and close with Done. That is the model Apple and Material
recommend for a non-modal editor, and the model Nielsen Norman Group backs: undo over confirmation (§3).

**The drift sits at the edges, in six places** (as read; fixed since: 1 and 3 in #4210, the link editor in #4244):

1. **Deleting a deck that holds no photos happens at once, with no confirm and no undo** (`StudioShell.tsx:3798-3830`). It
   is the one real data-loss path in this audit. `finishRemoveDeck` deletes the store and drops the deck's history, so the
   only way back is an older backup file. (A second caller, `StudioShell.tsx:3541`, deletes the tour's demo deck before a
   rerun; that one is intended.)
2. **A tap outside throws away typed work in two staged editors**: the Library details dialog (`MediaDetailDialog.tsx:211`,
   the default Dialog close, no dirty check) and the link editor (`LinkPanel.tsx`: Escape calls `back()` at line 124, and a
   tap outside closes through the Popover's `onOpenChange` at line 104; both drop the draft; fixed in #4244). Yet in the slide editor popup a tap outside *keeps* the work. One gesture, two opposite results.
3. **Deleting a slide from Compose asks first and then offers Undo too** (`ComposeView.tsx:1207`, "Delete slide 4?" with ✓ and ✗,
   while Filo already covers the delete). That is two safety nets and an extra tap.
4. **Four actions use the browser's native box**, whose buttons read OK and Cancel, not the action: rename deck
   (`window.prompt`, `StudioShell.tsx:3795`), delete a deck that owns photos (`StudioShell.tsx:3808`), delete a Library
   photo a deck uses (`Library.tsx:724`), and end or leave a live session (`live/live-controller.ts:1956`).
5. **Two live changes have no Undo on their toast**: Library Apply and Insert (`Library.tsx:1097-1247`, a plain `notify`),
   and chat Auto mode (`MastroChat.tsx:740`, which says "restore from History to undo"). The layout menu already shows how
   to do it right (`LayoutMenu.tsx:388`, `notifyAction(..., { label: 'Undo' })`).
6. **Three delete patterns for one job** in the Library: a two-tap "Sure?" (`delete-btn.tsx`) for themes and components, a
   native confirm for photos in use, and nothing for photos not in use.

**The fix is a rule, not a redesign:** four models with fixed words (§4), one sentence for `design/editorial.md` (§6), a
source-scan test, and four small PRs (§7).

## 2. Inventory

Read from the code on `main` at `6766ae34`. "Undo" means Filo unless a row says otherwise. Paths are under
`docs/src/components/studio/` unless a row says otherwise.

Shared primitives (`docs/src/components/ui/`):

| Primitive | Tap outside | Escape | Back |
|---|---|---|---|
| `Dialog` (Radix, not overridden) | closes | closes | not wired to `lib/overlay-back.ts`: UNVERIFIED, most likely leaves the page's history entry |
| `Sheet` | closes unless the caller prevents it | closes | not wired |
| `Popover` (Radix) | closes | closes | not wired |
| `Panel` / `PanelSheet` | calls `nav.onLeave` | closes | wired to `overlay-back` (one history entry for the overlay stack, #1226) |
| `PersistentSurface` | only a backdrop click closes | closes | per caller |

Surfaces:

| Surface (file:line) | Words today | Live or staged | Tap outside | Escape | Back | Undo |
|---|---|---|---|---|---|---|
| Slide editor popup (`InlineObjectEditor.tsx:256-279`), a Popover on desktop and a PanelSheet on a phone | Done | live (`editObject` on each change) | closes, keeps | closes, keeps | phone: closes, keeps | yes |
| Compose text field (`ComposeView.tsx:2053`) | none (blur or ⌘↵) | staged until blur | commits | restores the old text | n/a | yes |
| Lint card "title missing" (`Editor.tsx:841`, `editor-diagnostics.js` `titleFieldNode`) | Done | staged; Done or Enter writes it, and nothing else does | closes, **drops the typed title** (from the code: no blur or Escape handler; not reproduced) | closes, **drops the typed title** (same) | n/a | yes |
| Compose "Title · not shown" field (#4150, `ComposeView.tsx`), on a slide whose component draws no title | none | live; typing writes after a short pause | keeps | puts back what it held | n/a | yes |
| Link editor (`LinkPanel.tsx:105-178`) | Add link (new), Done (existing), Remove link | staged draft | closes, **drops the draft** | closes, **drops the draft** | not wired | yes, once written |
| Deck and slide settings (`StudioShell.tsx:7858`) | Reset deck settings, Reset slide settings | live | Panel | closes | closes | yes |
| Finish editor (`FinishStudio.tsx:390,479`) | Reset, Save, Export CSS | live tuning, explicit save to the Library | unknown | unknown | unknown | unknown |
| Library details (`MediaDetailDialog.tsx:211,360`) | Cancel, Save | staged; Save is disabled until something changes | closes, **drops edits** | closes, **drops edits** | UNVERIFIED (plain Dialog) | none |
| Photo format on add (`PhotoFormatDialog.tsx:94`) | Cancel + a confirm button | staged | cancels | cancels | not wired | n/a |
| Asset versions (`AssetVersions.tsx:143,151`) | Restore (per row), Close | Restore acts at once | closes | closes | not wired | asset history |
| History checkpoint (`StudioShell.tsx:9810`) | Restore | live | — | — | — | yes |
| Library cards (`Library.tsx:1097-1247`) | Apply (theme, finish), Insert (component, scene, drawing) | live | Panel | Panel | Panel | yes, but **no Undo on the toast** |
| Layout menu (`LayoutMenu.tsx:388`) | layout name; toast Undo | live | closes | closes | — | toast Undo + Filo |
| Table menu (`table-controls.tsx:94`) | Insert…, Delete… | live | closes | closes | — | yes |
| Chat change card (`ChangeCard.tsx:143-160`) | Apply, Discard, Preview; then Undo, Apply again, Bring back; Apply all, Undo all | proposal; Apply writes | inline | inline | inline | card Undo + Filo |
| Chat Auto mode (`MastroChat.tsx:740`) | none | live | — | — | — | Filo, but the toast says "restore from History" |
| Foundry (`Foundry.tsx:1028,1302`) | Apply refinement, Undo last change, Export | proposal regenerated in place | unknown | unknown | unknown | its own one-step undo |
| Export, images, web page (`ExportOptionsPanel.tsx:233`, `ImageSetOptionsPanel.tsx:219`, `WebpageOptionsPanel.tsx:302`) | `Download ${label}` (Download PDF, Download PowerPoint), Download images, Cancel export, back arrow | staged options; the verb acts | Panel | closes | closes | n/a |
| Rename deck (`StudioShell.tsx:3795`) | browser prompt: **OK, Cancel** | staged | — | cancels | — | none |
| Delete slide in Compose (`ComposeView.tsx:1207`); from the rail, deletes at once unless others are live (`StudioShell.tsx` `requestDelete`) | "Delete slide 4?" ✓ Confirm, ✗ Keep slide; resets after 4 s | asks, then acts | — | — | — | **yes, as well** (Filo records `remove()`; reasoned, not reproduced) |
| Delete deck (`StudioShell.tsx:3798,8935`) | trash icon; a browser confirm only when the deck owns photos | acts at once | — | — | — | **none** |
| Delete Library photo (`Library.tsx:724`) | browser confirm only when a deck uses it: **OK, Cancel** | acts | — | — | — | none |
| Delete theme or component (`Library.tsx:1203,1226`) | two-tap "Sure?"; resets after 3 s | acts on the 2nd tap | cancels | — | — | none |
| Delete everything (`WorkspaceSheet.tsx:1300-1321`) | Cancel + **Delete everything**, enabled once you type "delete" | staged | closes, cancels (Radix default; `alert` only sets the role) | closes, cancels | unknown | none |
| Delete a comment (`SlideComments.tsx:119`) | Delete | acts at once | — | — | — | unknown |
| Restore a backup (`BackupRestore.tsx:114`) | Restore backup (file pick) | adds decks and copies, then reloads | — | — | — | none needed, per the help text at line 138 ("Restoring never overwrites"); whether settings and the Library merge the same way is UNVERIFIED |
| End or leave live (`live/live-controller.ts:1956`, `live/LivePanel.tsx:578`) | browser confirm: **OK, Cancel**; a panel confirm with Cancel | asks, then acts | — | — | — | n/a |
| Model download (`TtsSettings.tsx:418`, `OnDeviceTier.tsx:118`) | Cancel (stops it) | — | — | — | — | n/a |

Not covered: the player (`PresentOverlay.tsx`, `studio/present/stage-window.js`) shows no commit surface beyond "Reset
zoom", and I did not inventory it in depth. Buttons whose label comes from a variable may be missing. Every Back cell for a
plain Dialog, Sheet or Popover is inferred from the imports, not tried on a phone: UNVERIFIED (#23).

## 3. Rubric: what the guidelines say

Paraphrased from the pages below, not quoted.

- **Apple HIG, Popovers.** Close a popover on a tap outside, and save the work when it closes that way. Use a popover for a
  small task tied to one element. <https://developer.apple.com/design/human-interface-guidelines/popovers>
- **Apple HIG, Sheets.** A sheet for a short task gets Cancel on one side and Done (or a specific verb) on the other. If a
  person who made edits tries to dismiss it, confirm before throwing the edits away.
  <https://developer.apple.com/design/human-interface-guidelines/sheets>
- **Apple HIG, Alerts.** Title buttons with the action ("Delete", "Erase"), not OK or Yes. Mark the destructive button as
  destructive. Use an alert only when it matters, and never as a substitute for undo.
  <https://developer.apple.com/design/human-interface-guidelines/alerts> ·
  <https://developer.apple.com/design/human-interface-guidelines/undo-and-redo>
- **Material 3, Dialogs.** A dialog interrupts, so keep it for a decision. Name its confirm button with a verb that says
  what happens. A full-screen dialog for a multi-field edit has Save and a close ×, and asks before it drops unsaved edits.
  <https://m3.material.io/components/dialogs/guidelines>
- **Material 3, Snackbar.** Confirm a done action briefly with one optional action, usually Undo, instead of asking first.
  <https://m3.material.io/components/snackbar/guidelines>
- **Nielsen Norman Group.** User control and freedom: give an undo, a clearly marked way out
  (<https://www.nngroup.com/articles/ten-usability-heuristics/>). Confirmation dialogs work only when they are rare; routine
  ones get clicked through (<https://www.nngroup.com/articles/confirmation-dialog/>). A toggle applies at once, while a
  form that needs a Save must look like a form (<https://www.nngroup.com/articles/toggle-switch-guidelines/>). Aza Raskin's
  rule is the short version: "never use a warning when you mean undo"
  (<https://alistapart.com/article/neveruseawarning/>).

Three rules fall out, in order:

1. **If Undo can take it back, don't ask, and don't stage.** Apply live, then offer Undo.
2. **A tap outside, Escape or Back never loses work.** In a live editor a tap outside keeps it, and Escape cancels as one
   step that Undo brings back. In a staged form, leaving keeps what you typed as a draft. (The guidelines ask "Discard
   changes?" here; the owner chose the kept draft instead, #4212.)
3. **A button says what it does.** No OK, no Yes, no "Sure?". The confirm word is the verb: Save, Apply, Delete deck,
   Download PDF, End session.

## 4. The four models and their words

| Model | Fits when | Words | Tap outside, Escape, Back |
|---|---|---|---|
| **Live + Done** | The change writes to the deck, so Filo undoes it. Every deck editor, panel and popup. An inline text field (slide text, deck title) is the small form of this model: blur or Enter keeps, Escape restores the field. | **Done** (closes). No Cancel. Reset only where a whole set of settings can be put back. | A tap outside: same as Done. Escape in a panel: cancel everything since it opened, as one step, with the note "Changes discarded." and **Undo**. Escape in an inline field: put its old text back. Back on a phone: same as a tap outside. |
| **Staged form + Cancel / Save** | The change writes somewhere Filo cannot undo (Library records and their names, account settings), several fields must be valid together, or a partial write would be wrong. | **Cancel** and **Save**. When the form starts an action, the verb replaces Save: **Download PDF**, **Restore**, **Rename**. | Escape and a tap outside close the form and keep what you typed as a draft: "Unsaved draft from 3:42", with **Discard**, when you return. Never "Discard changes?". A secret (a password, a key) is never kept. Back on a phone: the same, the draft kept. |
| **Proposal + Apply / Discard** | Someone else (the AI, the Foundry) offers a change the author has not made yet. | **Apply**, **Discard**; after either: **Undo**. **Apply all**, **Undo all** for a set. | Inline, so none. The proposal stays until answered. |
| **Destructive** | Something is removed. | Undoable: act at once, toast "Deleted X." with **Undo**. Not undoable: a dialog that says what is lost, with **Cancel** and the named verb (**Delete deck**, **Delete photo**, **End session**). Typed text only for "Delete everything". | Same as Cancel. |

Words that leave Studio: **OK**, **Yes**, **Sure?**, **Confirm** on its own, **Bring back** (it is Undo), and **Close** on a
surface that edits anything (it is Done).

## 5. Audit table

| Surface | Today | Recommended | Why | Severity |
|---|---|---|---|---|
| Slide editor popup | live + Done | keep | the reference model | fine |
| Compose text field | blur commits, Escape restores | keep | inline field: Escape is the field-level cancel everyone expects | fine |
| Lint card title | staged + Done | an inline field, like Compose's "Title · not shown" field (#4150): typing writes after a pause, Escape puts the old text back, Done confirms the guess as it stands | Done on a staged field implies that a tap outside keeps, but closing the card drops the typed title; make it true, the way #4150 did in Compose | inconsistent (loses work) |
| Compose "Title · not shown" | live; Escape puts back what it held | keep | the inline-field model | fine |
| Link editor | live + Done (#4244) | keep: a tap outside keeps a valid address; Escape cancels the panel as one undoable step | the owner's Escape rule (#4212) | fine (shipped) |
| Deck and slide settings | live; Reset | keep | Reset puts back a set, which Undo cannot do in one step | fine |
| Finish editor | live; Save; Export CSS | keep; check its dismiss behavior when built | saving to the Library is a real second store | fine (unknowns) |
| Library details | Cancel / Save; tap outside and Escape drop edits | keep Cancel / Save; keep an unsaved draft on dismiss ("Unsaved draft from 3:42", with Discard); no "Discard changes?" | the owner's rule (#4212): leaving is not a choice, so it never costs work | inconsistent |
| Photo format on add | Cancel + verb | keep; check the verb names the action | — | fine |
| Asset versions | Restore, Close | keep | Close is right on a list that only acts per row | fine |
| History Restore | Restore | keep | undoable, named | fine |
| Library Apply and Insert | live; toast without Undo | add Undo to the toast | same as the layout menu; one tap back | inconsistent |
| Layout menu | live; toast Undo | keep | the reference for a live change | fine |
| Chat change card | Apply, Discard, Undo, Bring back | Apply, Discard, Undo (Undo after Discard too) | one word for one idea; Undo after Discard stretches the word a little, and "Bring back" is a fair alternative | wrong word (minor) |
| Chat Auto mode | live; toast says "restore from History" | toast with Undo | a pointer to History is a chore; Undo is one tap | inconsistent |
| Foundry | Apply refinement, Undo last change | Apply, Undo | the shorter words match the chat card | wrong word |
| Export panels | options + Download X | keep | staged options, named verb | fine |
| Rename deck | browser prompt, OK | inline field, like the Compose text field: Enter or blur saves, Escape restores | the title lives in the deck source (`retitleSource`), so Filo undoes it; OK names nothing | wrong word |
| Delete slide | Compose asks, then Undo too; the rail and menus delete at once, with no Undo on the toast, and ask only when others are in a live session (`StudioShell.tsx` `requestDelete`) | delete at once from every door; toast "Deleted slide 4." with Undo; keep the live-session question, since a co-author's work is at stake | Filo already covers it; two doors, two behaviors | inconsistent |
| Delete deck | no ask, no undo (no photos); browser confirm (photos) | delete at once; toast "Deleted deck X." with Undo; hold the deck, its history and its photos outside Filo (Filo drops a deleted deck's history) until the toast ends or the tab closes | the one data-loss path; an undo is cheaper than a question | inconsistent (data loss) |
| Delete Library photo | browser confirm when used; no undo | delete at once with toast Undo, holding the bytes; or, if holding is too costly, an in-app dialog with **Delete photo** | the same rule as decks | wrong word |
| Delete theme or component | two-tap "Sure?" | toast Undo | a third delete pattern; "Sure?" is not a verb | inconsistent |
| Delete everything | typed confirm | keep | the one action that earns friction | fine |
| Delete a comment | acts at once | add toast Undo if Filo does not cover it | whether Undo covers it is UNVERIFIED | unknown |
| Restore backup | adds, then reloads | keep | it never overwrites | fine |
| End or leave live | browser confirm, OK | in-app dialog: **End session** or **Leave session**, and Cancel | it affects other people and cannot be undone, so it earns a named confirm | wrong word |

## 6. The rule for `design/editorial.md`

> **Buttons that commit.** If Undo can take it back, apply it live and close with **Done**; a tap outside does the same.
> Escape cancels: in a panel it takes back everything since the panel opened, as one step, and the note "Changes
> discarded." offers **Undo**; in a field you edit in place, a line of slide text or a title, it puts the old text back. If
> it writes where Undo cannot reach, stage it with **Cancel** and **Save** (or the action's own verb). Leaving that form
> keeps what you typed as a draft ("Unsaved draft from 3:42", with **Discard**), and nothing asks "Discard changes?"; a
> secret is never kept. An AI suggestion gets **Apply** and **Discard**, then **Undo**. A delete happens at once with
> **Undo** on the toast; only what cannot be undone asks first, with a button named for the act. Never OK, Yes or "Sure?".

**Holding it.** A cheap source-scan test in `test/unit/docs/` can catch most drift: it reads the Studio `.tsx` and `.ts`
files and fails on `window.confirm(`, `window.prompt(` and `window.alert(`, and on a button whose text is OK, Yes, Sure?,
Confirm or Bring back. It costs about 50 lines and runs in the unit tier. It cannot see behavior (whether a tap outside
keeps work), so a second, smaller arm could fail any `Dialog` in `docs/src/components/studio/` that has a Save button but
keeps no draft. The behavior itself is best held by one e2e spec per model, later, not now.

## 7. The changes it implies, as PR-sized fixes

Ordered by harm.

1. **Deletes get Undo** (shipped in #4210; `StudioShell.tsx` delete deck, `ComposeView.tsx` delete slide, `Library.tsx` photo, theme and
   component). Soft-delete a deck and its photos until the toast ends or the session closes; drop the slide question and
   the "Sure?" step. The biggest fix, and the only one that closes a data-loss path. About a day.
2. **No lost work on dismiss** (shipped in #4263; `MediaDetailDialog.tsx`, `Editor.tsx` lint card; `LinkPanel.tsx` shipped in #4244). A
   kept draft on a staged form, the lint card's title as an inline field like Compose's. As built, the lint card keeps a
   typed title when it closes rather than after a pause: a write mid-typing would answer the finding and close the card
   under the author. Back keeps, like a tap outside (the owner, 2026-12-15).
   Half a day.
3. **Undo on every live toast and one set of words** (shipped in #4263, with the AI fix and AI rewrite toasts too; `Library.tsx` Apply and Insert, `MastroChat.tsx` Auto mode,
   `ChangeCard.tsx` "Bring back" to Undo, `Foundry.tsx` labels). Half a day.
4. **No browser boxes, and the rule plus its test** (shipped in #4263, the test as `test/unit/docs/studio-button-words.test.js`; rename deck inline, live end/leave as an in-app dialog, the rule in
   `design/editorial.md`, the source-scan test). The test lands last, once 1 and 3 have removed what it bans. Half a day.

PRs 1, 2 and 4 change shared Studio chrome, so each must sweep `docs/e2e` for the old accessible names and run the smoke
suite (PR template, "Changing shared Studio UI chrome").
