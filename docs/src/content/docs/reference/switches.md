---
title: Switches
description: Every on/off a deck or a slide can set, spelled no-X to turn it off and with-X to turn it back on for one slide.
---

A **switch** is anything a slide can show or hide: the page number, the section
rail, callouts, motion, the spectrum accent and so on. Every switch is spelled
the same way:

- `no-X` turns it **off**.
- `with-X` turns it back **on** for one slide.

Turn a switch off for the whole deck with `class: no-X` in the front matter (or,
for a setting that has its own key, its plain word, such as `motion: off`). A
deck's `class:` reaches every slide, including one that sets its own
`class=` in its `<!-- @meta{…} -->` record. One slide then brings it back:

```markdown
---
class: no-progress
---

<!-- @meta{content, class=with-progress} -->

# This slide keeps its section rail
```

**The rule, everywhere:** a slide's `with-X` wins over a `no-X`, which wins over
`silent`, which wins over the layout's own default. It holds the same in the
Studio, the Playground, the command line and an exported Marp bundle.

## Chrome — the frame around the slide

| Switch | Off | Back on | Notes |
|---|---|---|---|
| Running header | `no-header` | `with-header` | `silent` turns it off too. |
| Running footer | `no-footer` | `with-footer` | `silent` turns it off too. |
| Page number | `no-pagination` | `with-pagination` | Also `pagination: false` for the deck. Title, divider and closing slides have none unless `with-pagination`. `silent` turns it off too. |
| Section rail | `no-progress` | `with-progress` | Appears once the deck has a `divider`. `silent` turns it off too. |
| Deck logo | `no-logo` | `with-logo` | Appears once the deck sets `logo:`. |

`silent` is the one word for a clean slide: it turns the header, footer, page
number and rail off together. Any one comes back with its own `with-X`:
`<!-- @meta{content, class=silent with-pagination} -->`.

## Content

| Switch | Off | Back on | Notes |
|---|---|---|---|
| Below-note | `no-note` | `with-note` | Keeps a trailing paragraph as body copy instead of a ruled note. |
| Heading period | `no-period` | `with-period` | `no-period` removes a trailing period from the headings; `with-period` adds one. |
| Table row label | `no-row-label` | `with-row-label` | Overrules the measured first-column label, either way. |
| Pane spine | `no-spine` | `with-spine` | The line between the panes of a `columns` or `rows` slide. An exported Marp bundle stacks the panes, so it draws no spine. |
| Callouts | `no-callout` | `with-callout` | Also `callout: off` for the deck. |
| Motion | `no-motion` | `with-motion` | Also `motion: off` / `motion: on` for the deck. |
| Agenda rail | `no-rail` | `with-rail` | On an agenda with one row per section. By default, when the deck draws its rail, a contents-style agenda lights one dot of each row's dotted rule at that row's place. `with-rail` draws the full rail instead, in a column beside the page number, in any deck with two or more sections, even one whose rail is off. `no-rail` draws neither. |
| Agenda page numbers | `no-pages` | `with-pages` | The page number at the end of each agenda row. A filled agenda shows them by default (`agenda: no-pages` for the deck). `with-pages` also numbers an agenda you wrote, when its rows name the sections in order. |

## Look

| Switch | Off | Back on | Notes |
|---|---|---|---|
| Spectrum | `no-spectrum` | `with-spectrum` | Also `spectrum: off` for the deck. `with-spectrum` is the rainbow default. |
| Card spectrum | `no-card-spectrum` | `with-card-spectrum` | `card-spectrum: rainbow` stamps `with-card-spectrum`. |
| Heading rule | `no-heading-rule` | `with-heading-rule` | Also `heading-rule: none` for the deck. |
| Finish | `no-finish` | `with-finish` | Also `finish: none` for the deck. |
| Tints and marks | `no-treatment` | `with-treatment` | Clears every `tint-*` and `mark-*` on the slide. |

## In the Studio

Every switch has a control in **Deck Settings** and **Slide Settings**, under
the same tab name in both. **Chrome** holds the frame. The new **Content** tab
holds the below-note, the heading period, the table row label, the pane spine
and callouts. **Accent** holds the spectrum family and the heading rule, **Look**
holds the finish, and **Motion** holds Play. On a slide, **Auto** follows the
deck. **On** writes `with-X`, and **Off** writes `no-X`. When the deck itself says
**On**, a slide's Off cannot win (`with-X` beats `no-X`), so the Studio
disables it there. **Marks** holds tints and marks, and a slide hides the deck's
own with **Hide the deck's tints** (`no-treatment`).

## Old spellings

These were renamed, and the old spelling no longer does anything.
`npm run lint:deck` flags each one and fixes it in place, and the Studio offers
the same fix.

| Old | New |
|---|---|
| `callout-off` · `callout-on` | `no-callout` · `with-callout` |
| `motion-off` · `motion-on` | `no-motion` · `with-motion` |
| `spectrum-off` · `spectrum-on` | `no-spectrum` · `with-spectrum` |
| `spectrum-edge-off` | `no-spectrum` |
| `spectrum-card-off` · `spectrum-card` | `no-card-spectrum` · `with-card-spectrum` |
| `spectrum-trim-off` · `spectrum-trim` | `trim-spectrum-quiet` · `trim-spectrum-rainbow` |

The spectrum classes were renamed again on 2026-11-21, to follow the keys `spectrum:`, `card-spectrum:` and `trim-spectrum:` (`spectrum-edge-left` → `spectrum-left`, `with-spectrum-card` → `with-card-spectrum`, `with-spectrum-trim` → `trim-spectrum-rainbow`). Trim is no longer a switch: its words are styles (`quiet`, `rainbow`, `solid`, `duo`, `mono`), and no key copies another's style. The full map is in `lib/base/base.registers.docs.md`.
| `row-label` | `with-row-label` |
| `no-rule` (pane spine) | `no-spine` |
| `rule-none` (heading rule) | `no-heading-rule` |
| `finish-none` | `no-finish` |
| `backdrop-none` | `no-finish` |
| `treatment-none` | `no-treatment` |
| `tag-none`, `card-tag: none` | `card-tag-bare`, `card-tag: bare` (the tag's bare-text style, not a switch) |
