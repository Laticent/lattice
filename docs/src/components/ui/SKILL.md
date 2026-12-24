---
name: lattice-ui
description: "Use when building React UI from Laticent UI: which component does which job, how to compose them so the result looks and behaves right, how to theme the kit from your palette, and the keyboard and screen-reader rules each one keeps."
license: Apache-2.0
---

# Laticent UI

React components for application UI: buttons, fields, menus, dialogs, tabs, toasts and the rest. They are
built on Radix primitives and Tailwind v4 classes, and almost every color, size and ring reads a CSS variable,
so your palette themes all of them at once. The few fixed values: dialog and
sheet overlays are black at 50%, and `kbd` text is 11px. You copy the files into your app and own them.

**Every component has a manifest** (`<name>.manifest.json`) beside its source. It gives:
- its purpose, when to use it, and what to use instead
- its exports and props
- the npm packages and sibling files it imports
- the CSS variables and theme colors it reads
- its keyboard contract and the states it draws

Read the manifest before you use a component. Its exports, imports, CSS variables and theme colors are
checked against the code; the rest is written by hand.

## Set it up

1. **Copy the files.** Copy the component files you need, plus every sibling file their manifests
   list under `dependencies.ui`, into one folder: `components/ui/`. They import a `cn` helper as
   `@/lib/utils` (`clsx` plus `tailwind-merge`), so add it, or change that one import. Import each
   component from its file: `import { Button } from "@/components/ui/button"`, and `Tip` from
   `@/components/ui/tooltip`.
2. **Install the packages** their manifests list under `dependencies.npm`: usually `radix-ui`,
   `class-variance-authority`, `lucide-react`, plus `cmdk`, `sonner` and `react-resizable-panels`
   for the components that use them (`react-resizable-panels` at v4 or later). You need React 19,
   Tailwind v4 and `tw-animate-css`: it supplies the `animate-in`, `fade-*`, `zoom-*` and
   `slide-in-from-*` classes every manifest's `motion` relies on. The kit's built `tokens.css` imports it.
3. **Import `tokens.css`** after Tailwind. It holds the control layer (`--ctl-*`: sizes, radii,
   rings), the z scale (`--z-*`), the bridge from Tailwind theme colors to palette roles, and a
   reset scoped to `.lx-ui`. The reset stands in for Tailwind's Preflight: inside `.lx-ui`, headings,
   paragraphs, lists, `figure`, `blockquote`, `dl`, `dd`, `hr`, `fieldset` and `legend` have no margin
   or padding, controls inherit the page font, and a link takes the color of the text around it with no
   underline (give a link in running text `text-primary underline`). Your layouts look the same with or without Preflight.
   It also retunes Tailwind for the kit: the spacing unit is the control layer's (`--ctl-space`), so
   `p-4` and `gap-2` follow it, and `text-sm` and `text-xs` are the control sizes. It does not paint
   the page: give `html, body` the background, text color and font yourself
   (`background: var(--bg); color: var(--text-body); font-family: var(--font-body)`), or the edges
   stay white in dark mode.
   It is one file: the kit's build inlines the control layer and adds the block-text reset. In this
   repository its source is `components/ui/tokens.css`, which the site imports too, so the Studio runs
   the same stylesheet the kit ships.
4. **Put `class="lx-ui"` on the root** of every React tree that renders kit components: your app's
   root, or the element you mount a React island into on a page that is not a kit app. The page that
   mounts the tree adds it, never a component or panel you write. The kit's portaled surfaces (dialog,
   sheet, popover, tooltip, toaster) add it to their own portal; select and dropdown-menu portals sit
   outside it. The reset applies only inside it, so the rest of your page keeps its own styles.
5. **Turn on dark mode with `data-mode="dark"` on `<html>`.** The `dark:` classes and the toaster's theme
   key on it, not on a `.dark` class or `prefers-color-scheme`. To follow the system and remember a
   choice without a flash, set it in an inline script in `<head>`, before the app renders: read your
   saved choice (inside `try`, since storage can throw), else
   `matchMedia("(prefers-color-scheme: dark)").matches`, then set the attribute.

## Theme it

Set these palette roles on `:root` (or on any ancestor), once for light and once for dark:

| Role | What it colors |
|---|---|
| `--bg`, `--bg-alt` | `--bg`: the page, menus, popovers and tooltips; `--bg-alt`: cards, and toasts in dark |
| `--text-heading`, `--text-body`, `--text-muted` | strong, body and quiet text |
| `--accent`, `--accent-soft`, `--on-accent` | the brand fill, its pale wash, and text on the fill |
| `--border` | rules, field borders, dividers |
| `--fail`, `--fail-mark`, `--on-fail-mark` | errors and destructive actions |
| `--warn`, `--warn-mark`, `--on-warn-mark` | cautions: `text-warning`, and the filled `bg-warning-mark` under `text-warning-foreground` |
| `--info` | informational toasts |
| `--font-body` | the controls' typeface (`--ctl-font`) and Tailwind's `font-sans`: set it |
| `--on-bg-inverse` | text on a dark fill in either mode (Tailwind `text-on-dark`) |

For anything you draw yourself, use the Tailwind colors bridged to these roles, not
`text-[var(--text-muted)]`: `text-foreground`, `text-muted-foreground`, `bg-card`, `border-border`,
`bg-primary` with `text-primary-foreground`, `text-destructive`, `text-warning`, `text-heading` for strong
headings and `bg-accent-soft` for the brand's pale wash. **`bg-accent` is not your `--accent`:** in Tailwind's naming it is the hover surface (rows,
ghost buttons); the brand fill is `bg-primary`.

Every component derives the rest: hover surfaces, focus rings and disabled dimming come from the
control layer, which mixes these roles. Charts that use the `chart-*` colors also read `--cat-1` to
`--cat-5`. Check contrast in both modes: body text needs 4.5:1 on `--bg` and `--bg-alt`, and
`--on-accent` needs 4.5:1 on `--accent`.

## Set the type

- **Use the kit's sizes for text you add.** `text-lg font-semibold` for a dialog's title,
  `text-base font-semibold` for a card's or a section's, `text-sm font-medium` for a button or a
  label, `text-sm` for reading text, `text-xs` for a badge or a small note. The typeface is `--font-body`.
- **Names get title case, sentences get sentence case.** In title case, small words (a, the, and, to, of,
  in) stay small in the middle.

  | Title case: it names something | Sentence case: it says something |
  |---|---|
  | Button, menu item, tab: "Save Changes" | Checkbox or switch label, always, even a short one: "Dark mode", "Show line numbers" |
  | Icon button, both its `aria-label` and its tooltip: "Print Report" | Placeholder, in a field or a `select`: "Choose a view" |
  | Field label, group name: "Time Zone" | Help under a field, error, toast: "Changes saved" |
  | Choice in a list: "Match System" | Dialog title that asks: "Delete this project?" |
  | Dialog or window title: "Page Settings" | |
  | `help-tip`'s `label`: "About Time Zones" | |

  The full rule is the `design-style` skill in https://github.com/Laticent/skills. An app that already has its
  own convention keeps it.
- **Keep all capitals for small labels**, three words at most. Write the words normally and add
  `uppercase`: a screen reader may spell out typed capitals.
- **Do not shrink text to fit.** Cut words. Keep a line under about 75 characters (`max-w-prose`).

## Pick the component

| The job | Use | Not |
|---|---|---|
| An action | `button` (one `default` per view; `outline` or `ghost` beside it) | a `badge`, a link styled as a button |
| An action that must not run twice | `fire-once-button` | `button` with your own guard |
| Short text | `input` | `textarea` |
| Several lines | `textarea` (`autosize` to grow) | `input` |
| One yes or no, saved later | `checkbox` | `switch` |
| One yes or no, applied at once | `switch` | `checkbox` |
| One of a few, all visible | `radio-group` (`chip` or `radio`) | `select` |
| One of many | `select`; with search, `command` | `radio-group` |
| A mode or a filter | `toggle-group` (`segment`, or `chip` with `type="multiple"`) | `radio-group` |
| Switching views the caller renders | `pill-tabs` | `tabs` |
| Tabs that each own a panel | `tabs` | `pill-tabs` |
| Several actions behind one button | `dropdown-menu` | `select` |
| The app's main menu | `app-menu` (one definition: a dropdown from 768px up, a bottom drawer on a phone; rows drill in) | two menus, side submenus |
| A short task that needs an answer | `dialog` (`alert` to confirm a destructive step) | a toast |
| A longer task beside the page | `sheet` | `dialog` |
| An app's settings | `settings-window` (sections beside the open one; a pushed section with Back on a phone) | `tabs`, one long page |
| A modal of live previews that must survive close and reopen | `persistent-surface` (with `keep-mounted`'s helpers) | `dialog` kept open with CSS |
| Content beside a control | `popover` | `dialog` |
| A hint on an icon-only control | `tooltip` (`Tip`), plus `aria-label` on the button | `help-tip` |
| A paragraph of help beside a label | `help-tip` | `tooltip` |
| Feedback that needs no answer | `sonner` (`toast()`) | `dialog` |
| A status or tag | `badge` | `kbd` |
| A shortcut | `kbd` | `badge` |
| A column, or a row, of things | `stack` (`direction="row"` for a row) | margins on children |
| Equal columns: cards, tiles, a two-column form | `grid` (`cols`, or `min` to fit by width) | a wrapping row |
| A page's centered content column | `container` | `mx-auto` with a max width |
| A bar of controls | `toolbar`, with a vertical `separator` (`h-5`) between groups and `ToolbarSpacer` to push the last group to the end | a plain `div`, a `flex-1` div |
| A grouped topic | `card` | nested cards |
| Rows with shared columns | `table` | a grid of `div`s |
| Panels the reader sizes | `resizable` | your own drag code |
| A scroll region with quiet bars | `scroll-area` | the page scroll |

## Compose it

- **Name every control.** Put a `label` beside every field (`htmlFor` its `id`; on a `select`, the
  `id` goes on `SelectTrigger`). Give an icon-only button an `aria-label`. `Tip` shows a hint and
  adds it to the description; it does not name the button.
- **Name every group.** For a visible caption, wrap the group in `<Stack as="fieldset">` with a
  `<legend>` that has the `label` look (`text-sm font-medium`). A legend sits outside the flex flow, so
  `gap` does not reach it: give it `pb-2`. Without a legend, give the `radio-group` or `toggle-group` an
  `aria-label`, or `pill-tabs` its `ariaLabel` prop.
- **A settings row** is `<Stack direction="row" justify="between" gap="4">`: the `label` on the left
  (with any helper line under it, `text-sm text-muted-foreground`, tied to the control by
  `aria-describedby`), the control on the right.
- **A sheet's footer at the bottom.** Give the body `flex-1 min-h-0` (a `ScrollArea` for a long body) and put
  `SheetFooter` after it; nothing needs a margin to push it down.
- **Space with `gap`, never margins.** Use `stack` for a column or a row (`direction="row"` centers the
  children across; `align="baseline"` lines up text of different sizes), `grid` for equal columns, and
  `container` once around a page's content. Use `gap="2"` inside a group and `gap="4"` to `gap="6"`
  between groups. A margin can lose to a reset the host page owns, so it comes out different from one
  page to the next; a gap cannot.
- **Know the defaults.** An icon inside a `button` is 16px (12px at `xs` and `icon-xs`) unless it
  sets its own `size-*`; the other `icon` sizes set the button, not the icon. A `select` trigger is as wide as its value (`w-fit`);
  add `w-48` or similar for a column of fields. `CardHeader` puts a `CardAction` in a right-hand
  column. `CardFooter` is already a flex row: add `justify-end gap-2`, and put the primary
  action last, at the right.
- **`Tip` wraps its trigger.** Its one child is the control it describes, usually a `button`.
- **Props not in a manifest pass through.** A manifest lists the props the kit adds. Every other
  prop goes to the Radix primitive or the HTML element underneath, so read the Radix docs for those,
  such as `value` and `onValueChange` on the groups.
- **A vertical `separator` needs a length.** It sets only its thickness: give it `h-5` or `self-stretch`
  in a row, or it draws nothing.
- **One `.lx-ui` root, not one per component.** The page or app that mounts the tree adds it (Set it up,
  step 4); your components never add it.
- **`Tip` needs no provider:** every tooltip brings its own. Change its delay with `delayDuration` on `Tip`.
- **One primary action per view.** One `default` button; the rest `outline` or `ghost`, or `secondary`
  off a card. On a `card`, `secondary` fills with the card's own color and reads as plain text.
- **Let the z scale order the layers.** Dialogs sit at `--z-modal` (sheets at the same value, `z-50`), every popup (menu,
  select, popover, tooltip) at `--z-popup`, above toasts. A new popup you write uses `--z-popup`.
- **A `segment` group in a column stretches.** Inside a `stack` the group fills the width while its
  items stay at the left. Add `self-start` to keep it compact, or `flex-1` on each item to share the
  width evenly.
- **Keep the variants.** Pick a `variant` or `size` before you add classes. Extra classes merge
  through `tailwind-merge`, so a caller's class wins over the component's own.
- **Do not wrap a `radio`-variant item around its label.** It has no room for text: its children
  become a hidden name. Put the visible label beside it.
- **Lay out a sheet's body yourself.** `SheetContent` is a flex column with `gap-4` and no padding;
  `SheetHeader` and `SheetFooter` pad themselves (`p-4`), and the footer sits at the bottom. Give the
  body `px-4 flex-1 min-h-0 overflow-y-auto` so it scrolls between them. On a phone, a bottom sheet
  (`side="bottom"`) with `max-h-[92dvh]`.
- **Give a dialog a `DialogTitle`.** It is the dialog's name. A description is optional.
- **Make a `CardTitle` a heading with `role="heading"` and `aria-level`.** That keeps its look; a
  nested `<h2>` takes your page's heading styles instead.

## Move it

- **The parts already move.** Each manifest's `motion` says how (dialogs fade and zoom, sheets slide,
  menus grow from their trigger), all on the kit's motion tokens. Do not add your own animation classes to them.
- **Your own motion uses the tokens.** `tokens.css` defines `--ease-out`, `--ease-in-out`, `--ease-drawer`
  and the `--dur-*` times. A `transition-*` class that names no curve gets `--ease-out`; add `ease-in-out`
  when something already on screen moves, such as a chevron turning. The design kit's `web-motion` skill
  has the full rules.
- **Press feedback is one class.** Add `lx-press` to a control pressed now and then (a Compose button, not
  every list row): it shrinks to 0.97 while held and keeps its color fade.
- **A palette appears at once.** `CommandDialog` does not fade or zoom. For your own surface opened from the
  keyboard many times a day, pass `still` to `DialogContent`.
- **Keep a closing view in the page until its exit ends.** `{open && <View />}` removes it at once, so
  its exit never plays. The kit's parts handle this themselves; a view of your own stays mounted, marked as
  leaving, until its `animationend` or `transitionend`.

## Keep the keyboard working

Each manifest's `a11y.keyboard` lists the keys that component answers. In short:
- **Activation:** buttons, toggles and switches answer Enter and Space.
- **Arrow keys:** they move through menus, selects, radio groups, toggle groups, tabs and pill tabs.
- **Escape:** it closes dialogs, sheets, popovers, menus and selects, and focus goes back to what
  opened them: their Trigger, or, for a dialog or sheet opened from state, whatever held focus when it
  opened (`useFocusHandBack` in `focus-return`, for a surface of your own).
- **Focus rings:** they show on keyboard focus only (`:focus-visible`). Do not remove them. Most draw
  in the `ring` color (`--ctl-ring-edge`); button, input and textarea also read `--ctl-ring` and
  `--ctl-ring-width`, checkbox and switch `--ctl-focus-width`, and slider and help-tip outline in
  `--accent`. `tokens.css` draws the rest: an outline on any button, tab or `[tabindex]` inside
  `.lx-ui` that has no ring of its own (pill-tabs), and an accent rule under the command input's
  wrapper.
- **Shortcuts:** `useShortcut("mod+k", open)` (from `use-shortcut`) listens on the page; `mod` is ⌘ on
  Apple platforms and Ctrl elsewhere. A shortcut with a modifier fires even in a text field; a bare key
  (`"/"`) does not, so typing is never stolen. Show the keys with `kbd`.
- **Tooltips:** they open on hover or keyboard focus, never on a tap. Help that a phone user needs
  goes in `help-tip`.

## Phones

Each claim says where it was checked: in WebKit only (Playwright's iPhone profile), or on a real iPhone.

- **Inputs are 16px below 768px.** `input` and `textarea` use `text-base md:text-sm`, because iPhone
  Safari zooms the page when a field under 16px takes focus. A `text-sm` or `text-xs` you add wins
  through `tailwind-merge` and brings the zoom back; use `md:text-sm` if you want smaller text on wide
  screens only. Checked in WebKit only.
- **The software keyboard.** `useKeyboardInset(true)` (from `keyboard-inset`) publishes three variables
  on `<html>` while it is on: `--kb`, the keyboard's height; `--vvh`, the visible height; and `--vv-top`,
  where the visible area starts. Size a bottom panel from `--vvh` and lift it by `--kb`; `100dvh` still
  runs behind the keyboard on iOS. A bottom `sheet` and a `dialog` do this themselves. The sheet is the Studio's phone
  drawer, from the same definition (`PHONE_DRAWER` in `sheet`): full width on the bottom edge, rounded on
  top, standing on the keyboard while a field in it has focus, 16px under its last row, up to the screen
  less a 54px band of the page and scrolling past that. It lands in the same place every time it opens.
  The dialog is a card centered in the visible area (`visualViewport`), 16px from every edge, keyboard up
  or down, and it glides when the keyboard opens or closes. If you give a dialog with fields its
  own `max-h`, keep the visible area in it (`max-h-[min(90dvh,calc(var(--vvh)-2rem))]`), or its top goes off
  the screen above a keyboard. Pad a sheet's rows at the sides (`px-4`, as
  `SheetHeader` does). Checked in WebKit and Chromium with a simulated keyboard
  (`e2e/sheet-phone-fit.spec.ts`) and in Simulator Safari with the keyboard down.
- **A drawer you type in is never taller than what is visible.** `tokens.css` caps it at `--vvh` while a field in it has
  focus, outside any cascade layer, so a `max-h` class of yours applies only at rest.
- **The page holds still while you type in a drawer or dialog.** On a touch screen a tapped field in an open
  bottom `sheet` or `dialog` takes focus without iOS sliding the view to it, so nothing jumps as you move between
  fields. If typing moved the page behind anyway, it goes back when the surface closes. A scroll your
  app makes as it closes (a search result that jumps down the page) is kept; start a SMOOTH one after the close. Radix's scroll lock does
  neither. Call `useTouchHold(open, "page")` (in `touch-overlay`) for an overlay of your own. Checked in WebKit on a long page
  (`e2e/sheet-phone-fit.spec.ts`).
- **Inside an iframe.** Safari does not tell a framed page about the keyboard, so there a drawer or dialog
  assumes one of 46% of the frame while a text field has focus. It is an estimate, for a phone held upright
  in a frame that fills most of the screen; on an iPhone held sideways, or in a smaller frame, nothing moves.
- **No keyboard on open.** On a touch screen a drawer, dialog or popover with a text field
  focuses its box, not the field, so the keyboard comes up on the user's tap. A search field or combobox (the command menu) still takes focus, since typing is why it opened. With a mouse or a key, the
  field takes focus as before. Put the field last in a drawer, or in its footer, with a line of guide text
  above it, as the Studio's panels do; a phone drawer keeps the keyboard up through a tap on its chrome
  (`useTouchHold` in `touch-overlay`). Checked in WebKit only.
- **One focus ring on a field.** `input` and `textarea` draw their own ring, so the site's global
  focus outline skips them by `data-slot`. Checked in WebKit and Chromium.
- **Tap targets are 44px on a phone.** Most controls are 36px tall (`h-9`); `dialog`'s close button is
  the one that grows to 44px on a coarse pointer by itself. For a control a thumb taps often, add
  `pointer-coarse:min-h-11` (and `pointer-coarse:min-w-11` on an icon button). Checked in WebKit only.
- **Never put needed information in a `Tip`.** A tap does not open a tooltip. Name icon-only buttons with
  `aria-label` and put the help a phone user needs in `help-tip`, which opens on a tap. Checked on a
  real iPhone, upright, 2026-12-20: a tap on a `Tip` button acts with no tooltip, and a tap on a
  `help-tip` opens its help.
- **One breakpoint: 768px (`md:`).** Below it, a side-by-side split becomes a tap-through list with a
  Back button. A short form stays a `dialog` on a phone: a centered card that keeps to the middle of what
  you can see, above the keyboard. Menus, lists and pickers go in a bottom `sheet` (`side="bottom"`), a
  drawer that rides the keyboard full width. A long form or settings is a full-height panel. Read it in
  React with `usePhone()` (from `use-phone`), which follows the window as it resizes.
- **One layout from 360px up.** Wrap the page in `container` (16px gutter on a phone), use `grid` with
  `min` for card galleries, and `stack` with `wrap` for rows of chips, so nothing scrolls sideways.
