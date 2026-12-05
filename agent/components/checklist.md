# checklist

Each slide opens with its record, `@meta{layout=NAME}`, written inside an HTML comment.

> Items with state markers — done, partial, failed, unknown, to do, skipped.

**Function** inventory · **Form** stack · **Substance** structure

**Tags** `status` · `stoplight` · `process` · `requirements`

Use for completion reports, readiness audits, or pre-flight checks. State markers [x]/[-]/[!]/[?]/[ ]/[/] produce status-colored circles carrying a distinct mark — check / dash / cross / question / ring / slash — so the shape reads independently of color (color-blind-safe).

## Agent contract

**Capacity** ~6 items (crowds past 8, overflows past 9) — past that, split across slides. Past eight items the checklist overflows.

**Density** aim ~10 words per item; past ~16 it reads as a wall of text — a short readiness line.

**By venue** (`venue:`, ~10 words each) it holds laptop ~9 · huddle ~9 · conference ~9 · hall ~9 items. At ~6 words each: 9 · 9 · 9 · 9. Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `lint:deck` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured at a wide @size by `tools/calibrate-capacity.js`; see engineering/decisions/2026-09-25-font-scale-fit.md.

### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `title` | a `## ` heading | yes | Slide heading. |
| `items` | a list | yes | Each item prefixed with a state marker — [x] done, [-] partial, [!] failed, [?] unknown, [ ] to do, or [/] skipped (struck through). Plain text follows the marker; an optional trailing pill, written `{status}` in inline code, floats right as a status tag. |

### Common mistakes

- **Writing the status pill as plain trailing text instead of `{status}` in inline code.** The optional trailing status tag must be a pill in inline code (e.g. `` `{blocked}` ``) to render as a floated pill — plain trailing text just becomes part of the line's prose.
- **Confusing `[/]` (out-of-scope, struck through) with `[-]` (partial / in-progress).** `[-]` marks partial progress (amber dash); `[/]` marks an item explicitly descoped (muted, struck through) — using `[/]` for 'in progress' mis-signals the row as cut rather than underway.

## When to use

- **Completion reports.** Use when the audience needs to see what's done, what's in progress, and what's outstanding. The state marks are the load-bearing signal.
- **Readiness audits.** Pre-launch, pre-release, pre-flight. A short list where the mix of green / amber / red tells the room whether to proceed.
- **Five to eight items.** Short enough that the audience can take in the state mix at a glance. Past eight, split into two checklists by phase or owner.

## When NOT to use

- **All-done lists.** If every item is `[x]` the state markers are decoration. Use `list` (or its `takeaway` variant) for celebratory recaps; checklist earns its weight when the mix matters.
- **Long per-item prose.** Each item is one short line. If a row needs a sentence of explanation, the right home is cards-stack or list-tabular.
- **Custom state markers.** Only the six markers — `[x]` `[-]` `[!]` `[?]` `[ ]` `[/]` — map to the mark palette. Anything else in brackets (`[X]`, `[~]`, `[>]`) renders as literal text and breaks the visual contract. `[X]` is the trap: GitHub-flavored markdown reads it as a checked box, and it does not draw a mark here.

## Authoring

```markdown
<!-- @meta{layout=checklist} -->

## Pre-launch readiness.

- [x] First item that is fully done.
- [x] Second item that is fully done.
- [-] Third item that is partially complete with a caveat.
- [!] Fourth item that was checked and failed.
- [?] Fifth item nobody can settle yet.
- [ ] Sixth item that is not yet started.
```

## Anatomy

```text
┌─────────────────────────────────────────┐
│  header                                 │
│  Checklist heading.                     │
│                                         │
│  [x] Completed item — green tint        │
│  [-] Partial item — amber tint          │
│  [ ] Open item — red tint               │
│  [x] Another completed item             │
│                                         │
│  footer                           1/19  │
└─────────────────────────────────────────┘
```

## Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the universal modifier catalog](../authoring/modifiers.md), generated from `lib/base/base.manifest.json`.

## Related components

- [`list`](./list.md) — items have no state — just bullets
- [`list-tabular`](./list-tabular.md) — rows need a label-plus-description structure, not state
- [`cards-stack`](./cards-stack.md) — each item needs two sentences of body

## Demo deck

Every variant rendered, with a live preview and an in-browser editor:
<https://lattice.style/components/inventory/checklist>
