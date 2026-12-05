# policy-recommendation

> A legislative recommendation — a stance verdict beside the recommendation, its evidence, and the specific ask to lawmakers.

**Function** statement · **Form** panel · **Substance** structure

**Tags** `recommendation` · `regulation` · `risk` · `takeaway`

Use to put ONE policy recommendation before lawmakers. The stance variant (`adopt` / `amend` / `oppose` / `defer`) colors the verdict badge and the rail; the `## ` heading states the recommendation as a claim; a framing line names the stakes; two-to-four evidence-grounded reasons substantiate it; and a closing blockquote carries the specific legislative ask (sponsor / vote / amend, with the bill reference). For weighing options before landing a pick, use `split-compare`; for a flat requirements list, `list takeaway` over a `1.` list.

## Agent contract

**Capacity** ~3 items (over 3 overflows) — past that, list takeaway / split across slides. Past three reasons the panel reads as a memo, not a recommendation — move the evidence to a `list takeaway` slide written as a `1.` list and keep the recommendation slide to its strongest three.

**Density** aim ~20 words per item; past ~28 it reads as a wall of text — one reason + its cited evidence per row, ~18-20 words; the citation rides a nested inline-code chip.

**By venue** (`venue:`, ~20 words each) it holds laptop ~3 · huddle ~3 · conference ~2 · hall ~2 items. At ~6 words each: 3 · 3 · 3 · 3. No venue goes past the Capacity max of 3, which holds in every room. Past the room's number the slide still renders at the venue's size, because a venue is a fixed setting the engine never shrinks to fit, so it clips: `lattice lint` warns first (`capacity-scale`), and the export's `OVERFLOW` line and the Studio's ring name it. Measured at a wide @size by `tools/calibrate-capacity.js`; see engineering/decisions/2026-09-25-font-scale-fit.md.

### Slots

| Slot | Write | Required | Description |
|---|---|---|---|
| `eyebrow` | a line of `inline code` | no | Inline-code bill or docket reference above the recommendation (e.g. `HB 214 · Consumer Data Protection`). |
| `recommendation` | a `## ` heading | yes | The recommendation as a complete declarative sentence — the action you want taken, not a topic label. |
| `impact` | a paragraph | no | One-sentence framing of the problem or stakes the recommendation addresses. |
| `rationale` | a list | yes | Two-to-three evidence-grounded reasons. Each li leads with the reason (rendered bold automatically — no `**…**`); a nested `- ` line carries the evidence, ideally ending in a citation chip, written `{FTC 2025}` in inline code. |
| `ask` | a `>` blockquote | no | The specific legislative action — the closing call to action (e.g. 'Vote YES on HB 214 § 3, or sponsor the floor amendment'). Rendered as the accent ask bar. |
| `evidence` | a list nested 1 level under an item | no | The reason's supporting line, nested under it. `-` or `1.` read the same here. |

### Variant decision rule

- **`adopt`.** The recommendation is in support of the measure — green verdict badge and rail.
- **`amend`.** Support is conditional on a specific change — amber badge and rail.
- **`oppose`.** The recommendation is against the measure — red badge and rail.
- **`defer`.** The evidence base is incomplete and the ask is to study first, not decide yet — neutral badge and rail.

### Common mistakes

- **Writing a reason's evidence line without a trailing citation chip (`{source}` in inline code).** Without the trailing citation chip, the evidence line reads as unsupported assertion rather than record-grade evidence — the nested evidence bullet should end in a `{source}` citation chip, not just prose.
- **Placing the bill/docket eyebrow after the heading instead of before it, or leaving it unwrapped in backticks.** A code-only paragraph immediately before the heading is lifted into the masthead and picked up by the shared eyebrow rule — it must be the section's first line, wrapped in backticks, or it either stays a plain paragraph (if unwrapped) or becomes an italic subtitle instead (if placed after the heading).

## When to use

- **One recommendation, put to lawmakers.** When a brief must land a single policy ask — adopt, amend, oppose, or defer — with the evidence that earns it and the exact legislative move to make. The stance badge is the verdict; the ask is the call to action.
- **The stance sets the color.** Pick the variant by the posture: `adopt` (support, green), `amend` (conditional, amber), `oppose` (against, red), `defer` (study first, neutral). The badge, rail, and ask bar all take the stance color, so the reader sees the position before reading a word.
- **Reasons carry a citation.** Each reason leads with a bold claim and a nested evidence line ending in a citation chip, written `{FTC 2025}` in inline code. Without the chip the reason reads as opinion; with it, it earns its place in a legislative record.

## When NOT to use

- **Weighing two options.** If the slide compares alternatives before choosing, use `split-compare` — its right zone is a 2-option grid plus a verdict card. policy-recommendation states one already-chosen position.
- **More than four reasons.** Past four the panel reads as a memo and the ask loses force. Keep the three strongest reasons here and move the full evidence to `list takeaway` over a `1.` list.
- **A recommendation with no ask.** Omitting the closing blockquote leaves the reader with a position but no action. Always name the specific legislative move — the bill, the section, the vote.
- **A topic-label heading.** `## Breach Notification` is a topic, not a recommendation. Say the action: `## Adopt a 30-day breach-notification deadline.`

## Authoring

```markdown
<!-- @meta{layout=policy-recommendation, class=adopt} -->

## The recommendation as a complete sentence.

One line naming the problem or the stakes.

- First reason
  - The evidence for it, with a `{Citation}` chip.
- Second reason
  - The evidence for it, with a `{Citation}` chip.
- Third reason
  - The evidence for it, with a `{Citation}` chip.

> The specific legislative ask — sponsor, vote, or amend, with the section.
```

## Variants (component-specific)

### `adopt` — adopt

Support — green verdict badge and rail.

```markdown
<!-- @meta{layout=policy-recommendation, class=adopt} -->

`HB 214 · Consumer Data Protection`

## Adopt a 30-day deadline for breach notification.

Consumers now learn of a breach 78 days late on average.

- Faster notice cuts identity-theft losses
  - 22% lower per-victim costs where the rule exists `{FTC 2025}`.
- Already industry practice
  - 14 of the top 20 processors notify within 30 days `{IAPP}`.

> Vote YES on HB 214 § 3.
```

### `amend` — amend

Conditional support — amber badge and rail.

```markdown
<!-- @meta{layout=policy-recommendation, class=amend} -->

`SB 88 · Algorithmic Hiring`

## Amend SB 88 to require bias audits before deployment.

Post-hoc audits catch bias only after applicants are screened out.

- Pre-deployment testing is preventive
  - Later audits cannot un-reject candidates `{EEOC 2025}`.
- The change is one clause
  - Move the trigger from § 4(b) to § 3 `{Leg. counsel}`.

> Adopt the § 4(b) to § 3 move in the committee substitute.
```

### `oppose` — oppose

Against — red verdict badge and rail.

```markdown
<!-- @meta{layout=policy-recommendation, class=oppose} -->

`AB 402 · Encryption Backdoors`

## Oppose AB 402's mandated key-escrow provision.

A state-held decryption key is a single point of failure for every resident's data.

- It weakens security for everyone
  - A mandated backdoor is exploitable by any attacker who finds it `{NIST}`.
- It won't stop determined actors
  - Open-source encryption stays available outside the state's reach `{EFF}`.

> Vote NO on AB 402, or strike the § 5 escrow mandate.
```

### `defer` — defer

Study first — neutral badge and rail.

```markdown
<!-- @meta{layout=policy-recommendation, class=defer} -->

`HR 19 · Municipal Facial Recognition`

## Defer HR 19 pending an independent accuracy study.

Error rates for the proposed system are unpublished for the populations it would scan.

- The evidence base is missing
  - No demographic accuracy audit exists for this vendor `{GAO request}`.
- A study is already funded
  - The oversight office can report within one session `{fiscal note}`.

> Refer HR 19 to interim study; revisit with the audit in hand.
```

## Universal modifiers

Universal modifiers (`dark`, `compact`, `accent`, state markers, treatments) compose onto this component's class. Every one, by group, is in [the base modifier reference](../../../base/base.modifiers.docs.md), generated from `lib/base/base.manifest.json`.

## Related components

- [`split-compare`](../../comparison/split-compare/split-compare.docs.md) — two options weighed before a verdict card
- [`decision`](../../comparison/decision/decision.docs.md) — naming a chosen path among options already presented
- [`list`](../../inventory/list/list.docs.md) — `list takeaway` over a `1.` list: a flat enumeration of requirements without a stance or an ask
- [`regulatory-update`](../../legal/regulatory-update/regulatory-update.docs.md) — a period digest of what changed, not a recommendation on one measure

## Demo deck

See [policy-recommendation.gallery.light.pdf](./policy-recommendation.gallery.light.pdf) for rendered examples of every variant.
