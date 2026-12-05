# actors

> Roster of responsibilities owned by named actors.

**Function** inventory · **Form** ledger · **Substance** structure

**Tags** `ownership` · `onboarding` · `reference`

Use to show 'who owns what' across a process, scoring policy, or org chart. Two-column layout: actor on left, responsibilities on right.

## Agent contract

**Capacity** ~4 items (crowds past 6, overflows past 7) — past that, list-tabular / split across slides. The ledger reads cleanly up to about six rows; from five each row collapses to one line, so seven fit when each body is one line (about 10 words).

**Density** aim ~12 words per item; past ~18 it reads as a wall of text — one short responsibility per row, not a job description.

**By venue** (`venue:`, ~12 words each) it holds laptop ~7 · huddle ~6 · conference ~3 · hall ~3 items. At ~6 words each: 7 · 6 · 5 · 4. Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `lattice lint` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured at a wide @size by `tools/calibrate-capacity.js`; see engineering/decisions/2026-09-25-font-scale-fit.md.

### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `title` | a `## ` heading | yes | Slide heading. |
| `rows` | a list | yes | One row per responsibility. Each li leads with the responsibility label — rendered bold automatically (no `**…**` needed) — then a trailing actor-name pill, written `{Name}` in inline code (rendered as a right-aligned categorical pill), then an optional nested bullet carrying a one-line body. |
| `body` | a list nested 1 level under an item | no | Body lines nested under an item. `-` or `1.` read the same here: the layout draws them as the item's plain body lines, so the engine hands it a `ul` either way. A list nested a level below is not part of the design: lint warns (`list-depth-unsupported`). |

### Common mistakes

- **Putting the actor name as the first word of the row instead of a trailing inline-code chip.** The row reads responsibility-then-actor: the label leads (auto-bold), and the actor name must be a TRAILING, direct-child pill on the same line — `- Owns the first part \`{First actor}\`` — not the other way around, or it won't render as the right-aligned pill.

## When to use

- **Who owns what.** Each row pairs a named actor with the slice of work they own. Use when the audience needs to know accountability, not process flow.
- **Three to six actors.** The ledger reads cleanly up to about six rows. Past that, split the roster across two slides or roll up adjacent roles.
- **One-line responsibilities.** Each actor's body is a short responsibility summary, not a job description. Detail belongs on a follow-up slide or in an appendix.

## When NOT to use

- **Process sequence.** If the rows describe stages in order, use list-steps or process-flow. actors is for parallel ownership, not handoff sequence.
- **Long per-actor prose.** More than one sentence per row crowds the ledger. Move the detail to a dedicated slide and keep actors as the index.
- **Roles without names.** If the labels are job titles in the abstract ("the engineer"), reach for cards-stack or list. The actors layout earns its weight when the names are named.

## Authoring

```markdown
<!-- @meta{layout=actors} -->

## Who owns each part of the process.

- Owns the first part `{First actor}`
  - One-line note on what that ownership covers.
- Owns the second part `{Second actor}`
  - One-line note.
- Owns the third part `{Third actor}`
  - One-line note.
```

## Anatomy

```text
┌─────────────────────────────────────────┐
│  header                                 │
│  Actors heading.                        │
│                                         │
│  Role A    Owner name                   │
│            - responsibility one         │
│  Role B    Owner name                   │
│            - responsibility two         │
│                                         │
│  footer                           1/19  │
└─────────────────────────────────────────┘
```

## Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the base modifier reference](../../../base/base.modifiers.docs.md), generated from `lib/base/base.manifest.json`.

## Related components

- [`list-tabular`](../../inventory/list-tabular/list-tabular.docs.md) — rows are reference entries, not owners
- [`cards-stack`](../../inventory/cards-stack/cards-stack.docs.md) — each item needs two sentences of body text
- [`list`](../../inventory/list/list.docs.md) — declared statements — the `principles` variant
- [`glossary`](../../inventory/glossary/glossary.docs.md) — the left column is a term, not an actor

## Demo deck

See [actors.gallery.light.pdf](./actors.gallery.light.pdf) for rendered examples of every variant.
