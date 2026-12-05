# regulatory-update

> Change log against a baseline — numbered list of statutes/cases/rules with citation, summary, and effective date.

**Function** progression · **Form** ledger · **Substance** structure

**Tags** `changelog` · `compliance` · `regulation`

Use when a quarter's regulatory motion needs a single-slide digest. Each row carries the change name, the citation (inline code), the summary, and the effective-date marker (inline code).

## Agent contract

**Capacity** ~4 items (crowds past 5, overflows past 6) — past that, split across slides (automatic) / list-tabular. Past six changes the vertical list overflows a portrait box.

**Density** aim ~14 words per item; past ~22 it reads as a wall of text — one clause per item.

**By venue** (`venue:`, ~14 words each) it holds laptop ~4 · huddle ~4 · conference ~3 · hall ~2 items. At ~6 words each: 4 · 4 · 3 · 3. Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `lattice lint` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured at a wide @size by `tools/calibrate-capacity.js`; see engineering/decisions/2026-09-25-font-scale-fit.md.

### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `heading` | a `## ` heading | yes | Slide heading framing the period or theme of the changes. |
| `scope` | a line of `inline code` | no | Optional inline-code scope label (e.g. 'Federal · State · International'). |
| `items` | a list | yes | A list of changes (`1.` or `-`). Each item leads with a plain text name; nested ul carries citation (code), summary, and effective date (code). |
| `details` | a list nested 1 level under an item | no | An item's details: its citation and effective date in inline code, and a one-line summary. |

### Variant decision rule

- **default (no modifier).** A plain numbered ledger of changes — the base look, order as authored.
- **`timeline`.** The changes should be read in effective-date order rather than authored or arbitrary order.
- **`priority`.** Only the changes with the highest exposure or impact matter and should be visually ranked, not just listed.
- **`cards`.** Each change deserves its own tile rather than a flowing numbered list — a more scannable, less document-like look.
- **`diff-bands`.** The changes fall into distinct categories of motion (Added/Amended/Repealed/Enforced) that should be visually grouped, not just listed chronologically.

### Common mistakes

- **Placing the scope label BEFORE the heading instead of after it, or leaving it unwrapped in plain text.** Immediately after the heading (the documented placement) the scope label stays in the flow and gets the component's own dedicated styling. Before the heading, it's captured as the shared masthead eyebrow instead — a different, generic treatment. It must also be backtick-wrapped, or it isn't recognized as a label at all. Keep it after the heading, matching the skeleton.
- **Using `diff-bands` without grouping items under `### ` category subheadings.** `diff-bands` expects the items split into separate ordered lists, each preceded by an `### Added`/`### Amended`/`### Repealed`/`### Enforced` subheading — a single flat list under `diff-bands` has no band to shade into.

## When to use

- **Period-bounded digest.** When a quarter or half of regulatory motion needs to land as a single scannable ledger. The audience sees what moved, when it took effect, and where to read it — without flipping through a multi-page memo.
- **Citation is the proof.** Each row anchors on its inline-code citation chip. Without the citation the row reads as opinion; with it, the row earns its place in a compliance brief.
- **Effective-date pill closes the row.** The trailing `{Effective Mon YYYY}` chip tells the audience whether the change is live, imminent, or final. The pill is the row's call-to-action signal.

## When NOT to use

- **Single rule's lineage.** If the slide walks one rule from statute through case, use `authority-chain`. regulatory-update is a period digest.
- **Past six rows.** More than six items compresses the row gap and the citation chips run out of room. Split by jurisdiction.
- **Missing summary or citation.** Each row needs all three sub-items — citation, summary, effective date. Otherwise the row reads as rumor.

## Authoring

```markdown
<!-- @meta{layout=regulatory-update} -->

## Headline naming the period or theme.

`Scope label · jurisdiction tier`

1. Change name
   - `Citation reference`
   - Summary in one sentence.
   - `{Effective Mon YYYY}`
2. Change name
   - `Citation reference`
   - Summary in one sentence.
   - `{Effective Mon YYYY}`
3. Change name
   - `Citation reference`
   - Summary in one sentence.
   - `{Effective Mon YYYY}`
```

## Anatomy

```text
┌─────────────────────────────────────────┐
│  header                                 │
│  Regulatory update heading.             │
│                                         │
│  01  Name   §cite   gloss   [eff]       │
│  02  Name   §cite   gloss   [eff]       │
│  03  Name   §cite   gloss   [eff]       │
│                                         │
│  footer                           1/19  │
└─────────────────────────────────────────┘
```

## Variants (component-specific)

### `timeline` — timeline

Ordered by effective date.

```markdown
<!-- @meta{layout=regulatory-update, class=timeline} -->

## timeline orders the changes by effective date.

`Federal · State · International`

1. EU AI Act
   - `Title III`
   - Conformity-assessment pre-market obligation took effect.
   - `{Effective Feb 2026}`
2. Colorado AI Act
   - `SB 24-205`
   - Developer and deployer duties for covered systems.
   - `{Effective Feb 2026}`
3. FTC v. Avast
   - `§5 unfairness`
   - $16.5M consent order; clarifies the deception standard.
   - `{Final Mar 2026}`
4. Texas DPSA
   - `§541.151`
   - DSAR opt-out portal mandatory; safe-harbor narrowed.
   - `{Effective Mar 2026}`
```

### `priority` — priority

Ranked by exposure.

```markdown
<!-- @meta{layout=regulatory-update, class=priority} -->

## priority ranks the changes by exposure.

`Top three · by ARR at risk`

1. EU AI Act
   - `Title III`
   - High-risk system inventory due before April.
   - `{Effective Feb 2026}`
2. Colorado AI Act
   - `SB 24-205`
   - Deployer disclosures required; copy in flight.
   - `{Effective Feb 2026}`
3. Texas DPSA
   - `§541.151`
   - DSAR opt-out portal mandatory.
   - `{Effective Mar 2026}`
```

### `cards` — cards

One tile per change.

```markdown
<!-- @meta{layout=regulatory-update, class=cards} -->

## cards deals each change its own tile.

`Federal · State · International`

1. EU AI Act
   - `Title III`
   - Conformity-assessment pre-market obligation took effect.
   - `{Effective Feb 2026}`
2. Colorado AI Act
   - `SB 24-205`
   - Developer and deployer duties for covered systems.
   - `{Effective Feb 2026}`
3. FTC v. Avast
   - `§5 unfairness`
   - $16.5M consent order; clarifies the deception standard.
   - `{Final Mar 2026}`
4. Texas DPSA
   - `§541.151`
   - DSAR opt-out portal mandatory; safe-harbor narrowed.
   - `{Effective Mar 2026}`
```

### `diff-bands` — diff-bands

Changed versus stayed.

```markdown
<!-- @meta{layout=regulatory-update, class=diff-bands} -->

## diff-bands shades what changed versus stayed.

### Added

1. Colorado AI Act
   - `SB 24-205`
   - New duties for consequential-decision systems.

### Amended

2. CCPA regulations
   - `§7027`
   - Opt-out signal handling clarified.

### Repealed

3. Small-business carve-out
   - `§541.107`
   - The blanket exemption was narrowed.

### Enforced

4. FTC v. Avast
   - `§5 unfairness`
   - $16.5M consent order finalized.
```

## Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the base modifier reference](../../../base/base.modifiers.docs.md), generated from `lib/base/base.manifest.json`.

## Related components

- [`timeline-list`](../../../plugins/chart-family/kinds/timeline-list/timeline-list.docs.md) — dated entries with a status read and a sentence each, but no citation per row
- [`authority-chain`](../../legal/authority-chain/authority-chain.docs.md) — single rule walked from statute to regulation to guidance to case
- [`list`](../../inventory/list/list.docs.md) — `list takeaway` over a `1.` list: flat enumeration of requirements without dates or citations
- [`list-steps`](../../progression/list-steps/list-steps.docs.md) — lighter dots-on-a-spine sequence — the `timeline` variant
- [`list-tabular`](../../inventory/list-tabular/list-tabular.docs.md) — structured metadata per row but no regulatory framing

## Demo deck

See [regulatory-update.gallery.light.pdf](./regulatory-update.gallery.light.pdf) for rendered examples of every variant.
