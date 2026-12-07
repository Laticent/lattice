---
status: in-progress
summary: Compose's point-and-click editors are drawn from what each record kind's fields mean, not from a form schema. A kind gives every field one role (subject, words, placement, look, access, more) and picks one of four layouts (object, media, value, source); the layout places the roles in a fixed order, picks each control from the field's type and size, and shows the right preview. No per-field layout knobs exist, so every editor reads the same way and none can be laid out badly.
---

# Compose editors drawn from field roles (2026-12-07)

**Status: approved by the owner, 2026-12-07 ("looks good", after the mockups), with the audit in §8 folded in. Build is S4 and S5 of the Compose polish plan.**

Mockups: https://claude.ai/artifact/3EuMVDwnRmoAAAzpDgbLcp

## 1. The ask

The owner, 2026-12-07, after the plan's S4 was set to "one record popover, video first":

> what about the other issues like allowing for more click based editing? qr code editor, video editor, image editor?
> there is so many opportunities to edit things in a systematic and scalable way. maybe a descriptor based editor
> creation so we don't have to hand craft every editor ui?

and, once descriptor-driven editors were chosen:

> we need to design it well because most descriptor based ui frameworks suck. We should have specific layout semantics
> that is deterministic and exceptionally well designed based on the use case patterns. we should have preview
> capability in the layouts that need preview. design first

## 2. Why descriptor UIs usually fail, and the rule this design keeps

A typical descriptor framework maps each field to a widget and lays the widgets out in declaration order, one per row,
each with the same weight. The result is a form: the one thing the author came to change sits among ten things they
never touch, nothing previews, and the only way to make it look right is per-field layout props (`width`, `columns`,
`order`, `hidden`), which every author then sets differently. Two kinds end up with two different shapes for the same
job.

**The rule here: a field says what it MEANS, never where it GOES.** Placement, order, control choice, grouping and
preview come from a small closed set of layouts that were designed once, from how Compose's editors are actually used.
There is no width, column, order or style property on a field. A kind that cannot be expressed is a reason to add a
layout through design review, not to add a knob.

## 3. What the hand-built panels already agree on

The six panels that work today (pill, spark, avatar, icon, image, plugin kind) were built separately and converged on
one shape:

| Step | Pill | Spark | Avatar | Icon | Image | Plugin kind |
|---|---|---|---|---|---|---|
| A preview of the thing | the pill | the spark | the face | the tile | the photo | none |
| The thing itself, with a way to change it | label | data points | name | icon + "Change icon" | photo + "Replace photo" | the record |
| Its visible words | label | total | name | | | text fields |
| Where it sits | | | | | background side | |
| How it looks, as chips or swatches | color, shape | type, color, size, marks | traits, tile, color | color, size, frame, look, corners | | vocabularies |
| What a screen reader hears | | | | spoken name | description | |
| Footer | Edit as text · Done | same | same | same | Remove · Done | same |

Every row of that table becomes a **role** below, and the order of the rows becomes the **fixed section order**. The
design does not invent a shape; it names the one the panels found, and makes it the only one.

## 4. The model: fields, roles, layouts

### 4.1 Fields: the data, already declared

A record kind's fields come from one of two readers, and the editor adds no third. Most kinds use their Segno slot spec (`contributes.inline.<kind>.slot`), which the reader and the one-word
writer (`lib/core/segno-edit.js` `editRecord`) already compile. Types: `text`, `number`, `oneOf`, `indexed` (a deck
color), `flag`. The editor adds no second copy of a field's type or vocabulary.

A kind whose syntax is not a Segno record (a flowchart's edge `-ships via->`) uses its own pure grammar kernel in `lib/core`
(here `flowchart-grammar.js`), which offers the same two operations: read the fields, and write one field so it reads
back, or refuse.

Three field types join: `address` (a URL or a Library name, validated by the kind's own address rule), `asset` (a
Library photo or icon, picked from the Library) and `list` (an ordered list of records of one shape, such as a chart's
axes `[{Effort, 0..10}, {Reach, 0..100}]`).

### 4.2 Roles: what each field is for

A kind's manifest gains one `panel` block beside its slot. (Not `editor`: three plugin fences already use `editor.layout` for the slide layout they pair with.) Each field gets exactly one role:

| Role | Means | Examples |
|---|---|---|
| `subject` | the thing itself: what you would change to make it a different thing | video address, photo, icon, chart value, pill label |
| `words` | words the audience reads on the slide | title, caption, a pill's label when it is not the subject |
| `placement` | where it sits on the slide | background side, focus point, lead photo |
| `look` | how it looks, from the deck's own vocabulary | size, frame, finish, tone, color, corners |
| `access` | what a reader who cannot see it is told | description, spoken name |
| `more` | rare and expert; folded until opened | start time, crop, a plugin's extra parameters |

Plus two optional hints, both closed vocabularies:

- `label` and `help`: the field's name and one line of help in the author's words. Without them, the name is the
  field's name with its first letter raised and no help line.
- `control`, only where the type alone cannot choose: `photo` (opens the Library photo picker), `icon` (opens the icon
  grid), `face` (the avatar designer). These are the three hand-built pickers worth keeping. They plug into the same
  layout as controls. A kind cannot supply its own interface code, so an installed plugin stays inside the sandbox
  (HARD RULE #22).

A field with no role is `more`. A kind with no `panel` block still gets an editor: every field in `more`, opened, in
the `object` layout. It works, but it reads as the plain form a kind gets until someone gives it roles.

### 4.3 Layouts: four, from the use cases

A kind picks one with `panel.layout`. Each is a fixed composition, at desktop popover width (21rem) and in the phone's
bottom sheet.

| Layout | For | Preview | Shape |
|---|---|---|---|
| `object` | inline tokens: pill, spark, avatar, icon, check, plugin kinds | the token, drawn by the engine, centered in a 72px band | preview, subject, words, look, access, more, footer |
| `media` | a figure on its own line: image, video, a collage photo, a future embed | the figure at its true aspect, full width, max 160px tall, poster and badge drawn by the engine | preview, subject row (the address or photo with Replace), words, placement, look, access, more, footer |
| `value` | a data row: a chart's record, a timeline entry, a kanban card, an axis or key list | linked: the slide preview pane scrolls to the chart and marks the row being edited; the panel shows no picture of its own | subject as a grid of labeled cells (numbers with units, dates, spans, short words), then status chips, then words; a `list` field shows as rows that can be added, removed and reordered; no look section |
| `source` | text the engine draws: math, HTML, a diagram | live: the drawing, beside the source on desktop and above it on a phone | preview, source field (monospace, grows to 12 lines), more, footer |

### 4.4 The deterministic layout rules

Given a kind's fields, roles and layout, the panel is fully decided. Nothing below is configurable per kind.

1. **Section order is fixed**: Preview, Subject, Words, Placement, Look, Access, More, Footer. An empty section takes no
   space and no divider.
2. **Inside a section, fields keep the order the slot spec declares them.**
3. **The control comes from the type and the size of the vocabulary:**

   | Field | Control |
   |---|---|
   | `oneOf` with up to 4 short values | a segmented row, full width, one tap |
   | `oneOf` with 5 to 12 values | chips that wrap, the default chip in its place in the order (#3979) |
   | `oneOf` with more than 12 values | a menu with type-to-find |
   | `indexed` (a deck color) | the shared color row: Default, then the deck's swatches (#3979) |
   | `flag` | a switch at the end of its label's row |
   | `number` | a number field with its unit after it and steppers; in `value`, a grid cell |
   | `text`, short | a one-line field that writes on leaving it or on Enter |
   | `text`, long (`help` says it is prose, or the value is over 60 characters) | a field of 3 lines that grows |
   | `address` | a one-line field with the provider or Library name shown after it once read |
   | `asset` with `control: photo` or `icon` | the thing's name, with Replace opening the picker |
   | `list` | a row per item, each row the item's fields as cells; Add below, a drag handle and Remove per row |
   | a run of numbers (a spark's points) | one line of number cells, Add at the end |

4. **Labels**: in the desktop popover, a label sits in a fixed 64px column to the left of chips, swatches and
   segmented rows, and above text fields. In the phone sheet, every label sits above its control. Labels are sentence
   case, never tracked capitals in one panel and serif in another.
5. **Sizes**: every control is 28px tall or more on a phone and 24px with a pointer, from one shared style (`ITEM`).
6. **The subject leads**: in `object` and `media` the subject's first field has focus when the panel opens with a
   keyboard. On a touch screen nothing is focused, so the keyboard does not cover the slide (owner, 2026-10-23).
7. **More stays folded** until opened, and says how many fields it holds ("More · 3").
8. **The footer is always the same**: Edit as text on the left, Done on the right. A destructive verb (Delete image)
   sits at the far left of the footer, set apart, in the note panel's style (#3965).

### 4.5 Preview

| Kind of preview | Where it is drawn | When it changes |
|---|---|---|
| Self (`object`, `media`) | by the engine's own drawing, through the pill sheet for tokens and the preview pool for figures, so it is the slide's own pixels | after each write: a chip or swatch writes at once, a text field on leaving it |
| Linked (`value`) | in the slide preview pane, which scrolls to the chart and outlines the row's mark | the same, the pane re-renders as it does on any edit |
| Live (`source`) | the engine's renderer on the field's current text, before it is written | on each pause in typing (250ms), and the write happens on leaving the field, as today |

A preview never shows something the deck does not say: `self` and `linked` show the written deck. Only `source` shows
the unwritten draft, because there the drawing is the point of the field. Where the engine cannot draw (no network
for a web poster, an unknown plugin), the preview shows the stand-in the slide would show, named.

### 4.6 What a pick does

Unchanged from today, and shared by every layout: one pick writes one word through `editRecord`. A write that would not
read back is refused, and the refusal shows under its control in the author's words, with Edit as text as the way on.
Undo is one step. Typing in the source stays first-class: the same record, the same bytes.

## 5. The kinds, expressed

| Kind | Layout | Subject | Words | Placement | Look | Access | More |
|---|---|---|---|---|---|---|---|
| video | media | address | title | | size, frame, finish, tone | | poster (photo), start |
| video slide's QR | (a look on the `video` slide, already in the layout menu) | | | | | | |
| image | media | photo (`photo`) | title | side, focus | size, frame, finish, tone | description | |
| collage photo | media | photo (`photo`) | | lead photo | | description | |
| pill | object | label | | | color, shape, size | | icon |
| spark | object | points | total | | type, color, size, marks | | |
| avatar | object | name | | | face (`face`), tile, color, size | | |
| icon | object | icon (`icon`) | | | color, size, frame, look, corners | spoken name | |
| chart row | value | the row's values from the chart's row schema | label | | | | the row's named parameters |
| chart axis or key | value | the list of `{name, range}` records | | | | | |
| flowchart node | object | shape | label | | color, status | | id |
| flowchart edge | object | target | label | | line, heads, color | | |
| contact, gift-card, wifi field tag | object | which field (a chip choice) | | | | | |
| math, HTML | source | the source | | | | | |

Every hand-built panel above re-expresses as a declaration, except the three pickers, which become controls. A panel is
retired only when the declared editor matches it in screenshots at 1440, 820 and 390, light and dark.

Note: a spark is an `object` (the token), and its points are its subject, drawn as a run of number cells inside that
panel; the spark does not use the `value` layout.

## 6. What this deliberately leaves out

- **No per-field layout properties** (width, columns, order, hidden, style). §2.
- **No kind-supplied interface code.** A plugin declares; the host draws.
- **No conditional fields** ("show B only when A is X"). The deck's vocabularies already say which values combine; the
  writer refuses a combination that would not read back, and says why. If a real case needs it, it comes back to design.
- **No new layout without design review.** Four is the set. The fifth is added when a kind cannot be expressed in
  these, with screenshots.

## 7. Plan, within the approved 6 PRs

- **S4**: the `editor` block (roles, labels, help, the three controls) read from manifests; the panel engine with the
  `object` and `media` layouts; video as the first `media` kind. The pill panel re-expressed as the `object` parity
  check.
- **S5**: image and the collage photo (`media`), and chart rows (`value`, the linked preview). Avatar, icon, spark and
  plugin kinds move over as their parity screenshots match.
- **S6**: reshape between layouts without AI (unchanged).

Verified on the real Studio at 1440, 820 and 390, light and dark, in Chromium, WebKit and Gecko, as every Compose PR is.

## 8. The audit: every component and plugin, against the four layouts

The owner asked, on seeing the mockups, "are we missing anything? we audited all the components?" Every slide component
(52, from each `.docs.md` Slots table), chart kind (28) and plugin with a record or fence (11) was classed by how its
content is written. Table: `/tmp/…/component-edit-audit.csv` in the session; summary here.

| Class | Count | Who |
|---|---|---|
| Nothing to add (prose, lists, tables; looks already in the layout menu) | 27 | most layouts |
| `object` | 13 | the four `[x]` state-marker components, the pill-carrying ones (kpi, actors, cards-stack, policy-recommendation), and the avatars, checks, icons, pills and sparks plugins |
| `media` | 7 | collage, image, video, logo-wall, team-profile, and the image and video plugins |
| `source` | 9 | code, compare-code, diagram, scene, math, and the anima, function-plot, math and mermaid fences |
| `value` | 26 | the chart kinds |
| Gaps before this section | 9 | below |

How each gap is closed:

| Gap | Close |
|---|---|
| An axis or key written as one list in a span (`[{Effort, 0..10}, …]`), in 11 kinds | the `list` field type and its rows in the `value` layout (§4.1, §4.4) |
| flowchart and state-chart arrows (`-ships via->`, `=ship=>`) | the edge is an `object` kind read and written by `flowchart-grammar.js` (§4.1); nodes `{#kyc, diamond, c2}` are records already |
| contact, gift-card, wifi field tags (`` `name` ``, `` `ssid` ``) | an `object` kind with one `oneOf` field: which field this row is |
| columns, rows (`pane=component`) | nothing new: the pane picker already edits it (`pane-model.ts`) |
| topic's `track=` list | slide settings, not a record: outside this design, logged |
| redline's `<del>`/`<ins>` | inline markup, not a record: outside this design, logged |
| 8 chart kinds with no row schema (ep-curve, gantt, histogram, kanban, risk-matrix, roadmap, timeline-list, tower) | they take the `value` layout once their schema exists; that belongs to the chart authoring model (`2026-10-14-chart-authoring-uniform-model.md`, followups.d/2690-p1). S5 ships the 14 that have one |

Also found: three fences already declare `editor.layout` meaning a slide layout, so this design's key is `panel`.

