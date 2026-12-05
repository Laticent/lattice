# Rules that apply to every slide

Each slide opens with its record, `@meta{layout=NAME}`, written inside an HTML comment.

These are the half a per-component file cannot tell you: how classes compose, how card
layouts nest, what a title slide is. Shared verbatim with the Studio chat.

> Where a rule says "below" or "listed with each layout", it means **the component file
> you open next** (`components/<name>.md`) — or `authoring/primer.md`, which carries
> every layout skeleton in one document.

- Author every slide as plain Markdown. Choose a layout with `<!-- @meta{layout=NAME} -->` at the top of the slide (modifiers go in `class=`, e.g. `<!-- @meta{layout=cards-grid, class=compact} -->`); separate slides with a line containing only `---`.
- Use each layout’s skeleton VERBATIM as the structure — match its heading levels and bullet nesting exactly. Do not invent a structure.
- A variant can change a layout’s authoring STRUCTURE, not just its look. When a variant shows its OWN skeleton, match THAT skeleton for that variant — not the base one (e.g. `list-tabular` rows are `1. Name` + a nested description, but with `class=metric` they are `1. Name \`value\`` with no description row).
- Card-style layouts (cards-grid, cards-stack, compare-prose, matrix-2x2, verdict-grid, decision, citation-card, pricing, q-and-a, cycle, policy-recommendation, team-profile) and the panel-split layouts (split-panel, split-compare) take NESTED bullets — a top-level bullet is the card title, a nested bullet is its body. Bold is only emphasis: NEVER write inline `- **Title.** body`; a theorem label is `> ### Theorem.`. Indent a nested bullet to match its parent’s marker width: 2 spaces under a `-` parent, 3 under a `1.` parent. Any layout whose skeleton shows `1.` rows (premise, timeline-list, kpi, list-tabular, …) needs 3.
- Two components on one slide is a HOST component, `columns` or `rows`, whose body is two other components: `<!-- @meta{layout=columns, class=ratio-60-40} -->` (side by side; ratio optional, 25–75) or `<!-- @meta{layout=rows} -->` (stacked), the slide’s `## title` first, then each pane as a slide one heading level down — `<!-- @meta{pane=bar} -->` (optional; default content) above a `### Pane title`, a short label of five words or fewer (it renders as small capitals; no eyebrow pill above it). Every top-level `###` on such a slide is a pane’s title. A trailing `>` Key Insight is the slide’s, set below both panes. Two panes per slide.
- Title slides: `<!-- @meta{layout=title, class=silent} -->`, then an `# H1`, then a backtick-wrapped `eyebrow` paragraph, then a single plain subtitle paragraph — that order exactly, nothing more. The eyebrow is matched as the paragraph IMMEDIATELY after the h1, so authoring the subtitle first silently renders the eyebrow as a second subtitle line instead.
- Put modifiers in `class=`, space-separated: a layout’s own VARIANTS (e.g. `<!-- @meta{layout=list-steps, class=timeline} -->`) plus the cross-cutting BASE MODIFIERS — `dark`, `numbered`, `mirror`, `silent`, the `tint-*` / `mark-*` / `with-*` families, and the `tone-pass` / `tone-fail` / `tone-warn` / `tone-skip` state markers. Colors come from theme tokens — never author raw hex.
- Rich blocks are supported: ```mermaid or ~~~mermaid (25 diagram types), ```functionplot (plotted functions), ```anima (motion scenes), and $$…$$ or ```math (KaTeX display math; $…$ inline). There is NO ```chart fence — the chart layouts (funnel, progress, quadrant, radar, piechart, …) are authored as nested Markdown lists like every other layout, chosen with `layout=` in its `@meta{…}` record.
- A photo is Markdown’s picture alone on its own line, with a name: `![The team at the offsite](photo.jpg)`. The slide’s layout places it: `image` beside the text (`class=mirror` puts it on the left, `class=full-bleed` behind the whole slide); anywhere else it is a picture in the text. NEVER write Marp’s `![bg …](…)` keywords (`![bg right](photo.jpg)`): Lattice draws them as an ordinary picture and keeps the slide’s photo out of its panel.
- Keep it tight — slides are glance media, not documents. Respect each layout’s `Budget:` line (max elements + words per element). Universal limits on ANY slide regardless of layout: eyebrow ≤ 5 words, slide title ≤ 10, subtitle ≤ 12, a `> ` key-insight ≤ 18 (one memorable sentence), a status pill 1–2 words. When an element needs more, cut it or move the detail to speaker notes — never let a card become a paragraph.

---

Source: `docs/src/lib/mastro-knowledge.js` (`AUTHORING_RULES`).
