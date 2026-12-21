---
name: lattice-ui
description: "Use when building React UI from the Lattice ui kit: which component does which job, how to compose them so the result looks and behaves right, how to palette the kit from your palette, and the keyboard and screen-reader rules each one keeps."
license: Apache-2.0
---

# The Lattice ui kit

React components for application UI: buttons, fields, menus, dialogs, tabs, toasts and the rest. They are
built on Radix primitives and Tailwind v4 classes, and almost every color, size and ring reads a CSS variable,
so your palette colors all of them at once. The few fixed values: the switch thumb is white, dialog and
sheet overlays are black at 50%, and `kbd` text is 11px. You copy the files into your app and own them.

**Every component has a manifest** (`<name>.manifest.json`) beside its source. It gives:
- its purpose, when to use it, and what to use instead
- its exports and props
- the npm packages and sibling files it imports
- the CSS variables and palette colors it reads
- its keyboard contract and the states it draws

Read the manifest before you use a component. Its exports, imports, CSS variables and palette colors are
checked against the code; the rest is written by hand.

## Set it up

1. **Copy the files.** Copy the component files you need, plus every sibling file their manifests
   list under `dependencies.ui`, into one folder: `components/ui/`. They import a `cn` helper as
   `@/lib/utils` (`clsx` plus `tailwind-merge`), so add it, or change that one import. Import each
   component from its file: `import { Button } from "@/components/ui/button"`, and `Tip` from
   `@/components/ui/tooltip`.
2. **Install the packages** their manifests list under `dependencies.npm`: usually `radix-ui`,
   `class-variance-authority`, `lucide-react`, plus `cmdk`, `sonner` and `react-resizable-panels`
   for the components that use them. You need React 19, Tailwind v4 and `tw-animate-css`: it supplies
   the `animate-in`, `fade-*`, `zoom-*` and `slide-in-from-*` classes every manifest's `motion` relies on.
3. **Import `tokens.css`** after Tailwind. It holds the control layer (`--ctl-*`: sizes, radii,
   rings), the z scale (`--z-*`), the bridge from Tailwind theme colors to palette roles, and a
   small reset scoped to `.lx-ui`.
4. **Put `class="lx-ui"` on the root** of every React tree that renders kit components: your app's
   root, or the element you mount a React island into on a page that is not a kit app. The page that
   mounts the tree adds it, never a component or panel you write. The kit's portaled surfaces (dialog,
   sheet, popover, tooltip, toaster) add it to their own portal; select and dropdown-menu portals sit
   outside it. The reset applies only inside it, so the rest of your page keeps its own styles.
5. **Turn on dark mode with `data-mode="dark"` on `<html>`.** The `dark:` classes and the toaster's palette
   key on it, not on a `.dark` class or `prefers-color-scheme`.

## Palette it

Set these palette roles on `:root` (or on any ancestor), once for light and once for dark:

| Role | What it colors |
|---|---|
| `--bg`, `--bg-alt` | `--bg`: the page, menus, popovers and tooltips; `--bg-alt`: cards, and toasts in dark |
| `--text-heading`, `--text-body`, `--text-muted` | strong, body and quiet text |
| `--accent`, `--accent-soft`, `--on-accent` | the brand fill, its pale wash, and text on the fill |
| `--border` | rules, field borders, dividers |
| `--fail`, `--fail-mark`, `--on-fail-mark` | errors and destructive actions |
| `--info` | informational toasts |
| `--font-body` | the toolbar's typeface; other controls inherit the page font |

For anything you draw yourself, use the Tailwind colors bridged to these roles, not
`text-[var(--text-muted)]`: `text-foreground`, `text-muted-foreground`, `bg-card`, `border-border`,
`bg-primary` with `text-primary-foreground`, and `text-destructive`.

Every component derives the rest: hover surfaces, focus rings and disabled dimming come from the
control layer, which mixes these roles. Charts that use the `chart-*` colors also read `--cat-1` to
`--cat-5`. Check contrast in both modes: body text needs 4.5:1 on `--bg` and `--bg-alt`, and
`--on-accent` needs 4.5:1 on `--accent`.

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
| A short task that needs an answer | `dialog` (`alert` to confirm a destructive step) | a toast |
| A longer task beside the page | `sheet` | `dialog` |
| Content beside a control | `popover` | `dialog` |
| A hint on an icon-only control | `tooltip` (`Tip`), plus `aria-label` on the button | `help-tip` |
| A paragraph of help beside a label | `help-tip` | `tooltip` |
| Feedback that needs no answer | `sonner` (`toast()`) | `dialog` |
| A status or tag | `badge` | `kbd` |
| A shortcut | `kbd` | `badge` |
| A column of things | `stack` | margins on children |
| A bar of controls | `toolbar`, with a vertical `separator` (`h-5`) between groups | a plain `div` |
| A grouped topic | `card` | nested cards |
| Rows with shared columns | `table` | a grid of `div`s |
| Panels the reader sizes | `resizable` | your own drag code |
| A scroll region with quiet bars | `scroll-area` | the page scroll |

## Compose it

- **Name every control.** Put a `label` beside every field (`htmlFor` its `id`; on a `select`, the
  `id` goes on `SelectTrigger`). Give an icon-only button an `aria-label`. `Tip` shows a hint and
  adds it to the description; it does not name the button.
- **Name every group.** For a visible caption, wrap the group in `<Stack as="fieldset" className="m-0 p-0">`
  with a `<legend>` that has the `label` look (`text-sm font-medium`). The reset drops a fieldset's
  border but not its margin and padding, hence `m-0 p-0`. A legend sits outside the flex flow, so `gap`
  does not reach it, and the browser pads its sides: give it `px-0 pb-2`. Without a legend, give the
  `radio-group` or `toggle-group` an `aria-label`, or `pill-tabs` its `ariaLabel` prop.
- **A settings row** is a flex row, `flex items-center justify-between gap-4`: the `label` on the left
  (with any helper line under it, `text-sm text-muted-foreground`, tied to the control by
  `aria-describedby`), the control on the right.
- **Space with `gap`, never margins.** Use `stack` for a column and a flex row with `gap`
  (`flex items-center gap-2`) for a row. Use `gap-2` inside a group and `gap-4` to `gap-6` between
  groups. The reset leaves margins alone on elements that have them, so margins come out different
  from one element to the next.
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
- **Give a dialog a `DialogTitle`.** It is the dialog's name. A description is optional.
- **Make a `CardTitle` a heading with `role="heading"` and `aria-level`.** That keeps its look; a
  nested `<h2>` takes your page's heading styles instead.

## Keep the keyboard working

Each manifest's `a11y.keyboard` lists the keys that component answers. In short:
- **Activation:** buttons, toggles and switches answer Enter and Space.
- **Arrow keys:** they move through menus, selects, radio groups, toggle groups, tabs and pill tabs.
- **Escape:** it closes dialogs, sheets, popovers, menus and selects, and focus goes back to their
  Trigger. A dialog opened from state, with no Trigger, drops focus to the page; a sheet returns it to
  whatever opened it.
- **Focus rings:** they show on keyboard focus only (`:focus-visible`). Do not remove them. Most draw
  in the `ring` color (`--ctl-ring-edge`); button, input and textarea also read `--ctl-ring` and
  `--ctl-ring-width`, checkbox and switch `--ctl-focus-width`, and slider and help-tip outline in
  `--accent`. Two rely on the site's stylesheet today: pill-tabs and the command input have no focus
  style of their own (S3's `tokens.css` carries it).
- **Tooltips:** they open on hover or keyboard focus, never on a tap. Help that a phone user needs
  goes in `help-tip`.
