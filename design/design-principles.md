# Part 1: Design Principles

## 1.1 Visual Hierarchy (strict, never violated)

```text
Display title — --fs-h1 (48 pt)
  > Slide heading — --fs-h2 (28 pt)
    > Subheading / column header — --fs-h3 (23 pt)
      > Reading text — --fs-body (16 pt)  ← the one reading size
        > Code, chart keys — --fs-body-compact (13.5 pt)
          > Chrome: header, footer, page number — --fs-meta (11.25 pt)  ← orientation only
```

The eyebrow is content, not chrome: the heading face's italic at about 16 pt on a content
slide (`max(--fs-meta, --chrome-fs × 1.45)`), half of `--fs-h1` on a title, dark divider or
closing (`engineering/typography.md` § Type sets).

Sizes are pt at the 1280 × 720 slide; every one is a `--fs-*` token, and
`engineering/typography.md` §1 is the binding table.

Every level must be visibly distinct from adjacent levels. If two levels look the same size, the hierarchy is broken.
Measure the step in x-height, not px: levels a reader compares on one slide (chrome to body, body to
heading) stay at least 1.25× apart (`engineering/decisions/2026-11-09-type-hierarchy-study.md` §4,
rule 5; `design/type-concepts.md` §Tension).

`--fs-body` is the floor for readable text. Everything above it is bigger. Everything below it is not reading text: it is code, a label, navigation or decoration.

## 1.2 Spacing Scale

All spacing uses an 8px base scale:

| Token      | Size | Usage                                        |
| ---------- | ---- | -------------------------------------------- |
| `--sp-xs`  | 8px  | Tight: inside compact cards                  |
| `--sp-sm`  | 16px | Default: between related elements            |
| `--sp-md`  | 24px | Comfortable: between sections within a slide |
| `--sp-lg`  | 32px | Generous: between major blocks               |
| `--sp-xl`  | 48px | Dramatic: slide padding from edges           |
| `--sp-2xl` | 64px | Maximum: title slide breathing room          |

Never use arbitrary values. Pick from the scale.

## 1.3 Color Token System

Every deck defines these base tokens. Slide classes inherit from them — they never define colors from scratch.

| Token            | Purpose                                    |
| ---------------- | ------------------------------------------ |
| `--bg`           | Slide background (light)                   |
| `--bg-alt`       | Card / container background                |
| `--bg-dark`      | Dark slides (title, closing, dividers)     |
| `--border`       | Card borders, dividers                     |
| `--text-display` | Display titles on dark backgrounds         |
| `--text-heading` | Slide headings                             |
| `--text-body`    | Body content                               |
| `--text-muted`   | Labels, captions, page numbers             |
| `--accent`       | Stat numbers, key highlights, accent lines |
| `--accent-soft`  | Accent tint for backgrounds                |

Accent colors for categories, levels, or themes extend this palette — they don't replace it.

## 1.4 Typography Rules

- One font stack for all outputs (HTML, PDF, PPTX, images)
- Fonts are self-hosted: each face is listed in `lib/fonts/text-faces.js` and ships as a woff2 under `assets/fonts/`. No font loads from a CDN, and `tools/check-fonts.js` fails the build on a `fonts.googleapis.com` or `fonts.gstatic.com` URL
- PPTX and ODP exports embed the faces the deck draws; which cut ships is the fonts tier (`engineering/decisions/2026-10-26-fonts-policy.md`)
- Pick sizes by role, never by feel: 12 `--fs-*` tokens, one per role (`engineering/typography.md` §1–§4)
- Reading text has one size, `--fs-body` (16 pt): list rows, card bodies, table cells
- A slide's one statement reads at `--fs-message` (21 pt); code at `--fs-body-compact` (13.5 pt)
- Header, footer and page-number chrome sit at the meta tier, `--fs-meta` (11.25 pt); the eyebrow is content, a step above it (§1.1)
- Write a line-length cap in `em`, never `cqi` (`engineering/typography.md` §8)

### Font pairings — the `typography:` sets

Faces come in curated sets, chosen with the `typography:` front-matter key. Each set is
audited against the nine rules of `engineering/decisions/2026-11-09-type-hierarchy-study.md` §4.

| Set | Heading face | Body face | Use for |
| --- | --- | --- | --- |
| `classic` (default) | Playfair Display | Outfit | corporate, team |
| `editorial` | Newsreader | Inter | reports, government, academic |
| `condensed` | Barlow Condensed | Inter | launches, sales, brand |
| `festival` | Fraunces | Inter | culture, nonprofit, donor decks |

Full table, the eyebrow and chart voices: `lib/base/base.registers.docs.md` § `typography:`.

## 1.5 Content Limits

- Maximum ~40 words of body text per slide
- If content overflows, split into two slides — never shrink font
- Diagrams should occupy at least 50% of slide area
- One main idea per slide
- Maximum 6 bullet points per list slide
- Maximum 4 cards per grid slide
- Maximum 6 steps per timeline
- Maximum ~25 words in a quote slide

## 1.6 Contrast & Readability

- All text must have sufficient contrast against its background
- Light text on dark backgrounds: use `--text-display`
- Dark text on light backgrounds: use `--text-heading` / `--text-body`
- Card text must contrast against `--bg-alt`, not just `--bg`
- Never place muted-color text on similarly muted background
- Test readability at actual presentation scale, not zoomed in

## 1.7 Slide Structure

- **Spectrum bar:** every content slide has a 4px rainbow gradient border at the very top (`border-top: 4px solid; border-image-source: var(--spectrum-bar); border-image-slice: 1`). Dark slides (`title`, `divider`, `closing`) suppress this (`border-top: none`) and instead render a 1px top spectrum line via `background` if the `dark` modifier is used.
- Dark bookend slides: title (first) and closing (last) use `--bg-dark`
- Section dividers may also use `--bg-dark` or a strong accent
- Content slides: light background using `--bg`
- Consistent slide padding: 48-64px from all edges
- Content must never overflow into page number zone
- Page numbers: bottom-right, `bottom:24px; right:30px` — same vertical anchor as footer (`bottom:24px; left:30px`)
- Page number font, size, weight, letter-spacing, and color are identical to the footer
- Header: top area, consistent across content slides
- Footer: bottom-left, consistent across content slides

## 1.8 Cards & Containers

- All cards use rounded corners (border-radius: 10-16px)
- Cards have visible but subtle borders using `--border`
- Cards have internal padding (16-24px)
- Optional subtle box-shadow (blur 8-16px, opacity 0.03-0.06)
- Diagram containers: at least 0.8" margin from slide edges
- Cards never touch slide edges — always padded inside
- Card headers are auto-bolded by CSS on all card layouts — no `**...**` required in the Markdown. Bold is emphasis, never structure: a `**bold**` word in a header is emphasis inside it, and it never splits a title or makes one (`lint:deck --fix` rewrites a bold lead to the nested form)
- Card body is regular weight

## 1.9 Centering & Alignment

- Title, divider, sub-topic, closing, quote, big-number slides: all content centered vertically and horizontally
- Content and list slides: left-aligned or centered, consistent within the deck
- Card grids: centered as a group on the slide
- Stats rows: centered with even spacing
- Diagrams: centered within their container
- Nothing should feel off-center or floating to one side unless the layout explicitly calls for asymmetry (e.g., split panel, image)

---

# Part 2: Deck Directives

## 2.1 Frontmatter

```yaml
---
theme: uncover
pagination: true
html: true
header: "Deck Title or Brand"
footer: "Subtitle or Date"
style: |
  /* Full CSS theme here */
---
```

## 2.2 Per-Slide Settings

A slide sets its own layout, classes and bands with one `<!-- @meta{…} -->` record.

| Record                                        | Scope           | Effect                  |
| --------------------------------------------- | --------------- | ----------------------- |
| `<!-- @meta{layout=X} -->`                    | This slide only | The slide's component   |
| `<!-- @meta{class=X} -->`                     | This slide only | CSS class on section    |
| `<!-- @meta{class=no-pagination} -->`         | This slide only | Hide page number        |
| `<!-- @meta{class=with-pagination} -->`       | This slide only | Show page number        |
| `<!-- @meta{class=no-header} -->`             | This slide only | Hide the deck header    |
| `<!-- @meta{header=""} -->`                   | This slide only | Hide header             |
| `<!-- @meta{footer=""} -->`                   | This slide only | Hide footer             |
| `<!-- @meta{header=New} -->`                  | This slide only | Change header           |
| `<!-- @meta{footer=New} -->`                  | This slide only | Change footer           |

Header and footer are set for every slide in front matter only; a record sets them for its own slide. Every record
applies to its own slide only. A record that should run onto every later slide says so with `carry`
(`<!-- @meta{class=dense, carry} -->`); `header` and `footer` never carry.

The engine reads only `@meta` records. Marp's directive comments (`<!-- _class: X -->`, `<!-- footer: New -->`) and the
bare `<!-- {…} -->` record are lint errors (`legacy-directive-comment`, `meta-opener-bare`), and
`lattice migrate meta deck.md` or `lint:deck --fix` rewrites a whole deck.

**Page numbers are not a slide directive.** Front matter `pagination:` numbers the deck and is on unless it says
`false`. A slide opts out with the `no-pagination` class and back in with `with-pagination`. A component opts its
slides out in its manifest (`"chrome": { "pagination": false }`), as title, divider, topic and closing do, so their
slides need nothing. A `paginate` or `pagination` key on a slide does nothing, and the deck lint says what to write instead.
Export to Marp writes Marp's own directive comments so a Marp render agrees (owner's rulings, 2026-10-20).

**Anchor slides keep a band unless they already do its job** (owner's ruling, 2026-11-08,
`engineering/decisions/2026-11-08-anchor-chrome.md`). Each band has one job. The header says which deck this is, so
only the title drops it (`"chrome": { "header": false }`). The footer is the deck's standing note (a
"Confidential", a copyright) and no slide does that job, so every anchor keeps it. The page number gives way on
title, divider, topic and closing: the divider's section marker and the topic's track say where the reader is. The
logo stays everywhere. An author writes nothing for the default, and overrides one slide with the band's switch:

```markdown
<!-- @meta{layout=title, class=with-header} -->
<!-- @meta{layout=divider, class=no-footer} -->
```

## 2.3 Header, Footer & Pagination CSS

All three chrome elements share the same font, size, weight, and color. They differ only in position.

```css
section header {
  position: absolute;
  top: 24px;
  left: 30px;
  right: 30px;
  font-family: var(--font-mono);
  font-size: var(--fs-meta);
  font-weight: 500;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--text-muted);
}

section footer {
  position: absolute;
  bottom: 24px;
  left: 30px;
  right: 80px;
  font-family: var(--font-mono);
  font-size: var(--fs-meta);
  font-weight: 500;
  letter-spacing: 0.06em;
  color: var(--text-muted);
}

/* Pagination — single mechanism across both rendering paths.
   The owned engine emits `data-lattice-pagination="N"` on each <section>
   (lib/engine/slides.js); the browser runtime reads the identical attribute. Both
   paths render the page number via the same `section::after` pseudo-element rule. */
section[data-lattice-pagination]::after {
  content: attr(data-lattice-pagination);
}
section::after {
  position: absolute !important;
  bottom: 24px !important;          /* same vertical anchor as footer */
  right: 30px !important;
  padding: 0 !important;            /* REQUIRED: cancels Marp scaffold's
                                       padding:inherit (would otherwise inherit
                                       section's padding-bottom:88px and push
                                       the number ~88px above its anchor) */
  margin: 0 !important;
  font-family: var(--font-mono) !important;
  font-size: var(--fs-meta) !important;
  font-weight: 500 !important;
  line-height: 1 !important;
  letter-spacing: 0.06em !important;
  color: var(--text-muted) !important;
}
```

**Critical — !important is deliberate.** Marp's scaffold CSS injects `section::after { padding: inherit; }` and font defaults that load *after* the theme stylesheet at equal specificity, so the cascade order favors the scaffold. `!important` on padding, position, and font properties is the override that makes the theme rule win regardless of load order. This is one of the few places in the system where `!important` is the right tool.

**Single mechanism — no DOM span.** Earlier versions of lattice.js injected a `<span class="marp-slide-pagination">N</span>` element with its own positioning CSS, creating two divergent pagination paths. That has been removed: the engine emits a single `data-lattice-pagination` attribute (`lib/engine/slides.js`) — the Lattice-namespaced counterpart of Marpit's own `data-marpit-pagination` — and the single `section::after` rule handles both paths. Any new pagination styling lives on `section::after` only.

**CSS variables:** `--marp-slide-pagination-color` and `--marp-slide-pagination-font-size` are defined in `:root` for reference but the values above are set directly so the !important overrides apply. Update both if the variables are ever wired through.

In the owned engine: parse header/footer from front matter, inject into each slide's HTML, position via CSS. Respect per-slide overrides.

---

# Part 3: Slide Hierarchy

Slides in a deck follow this nesting:

```text
Title (1 slide)
  └─ Section Divider (marks major section boundary)
       └─ Sub-Topic (introduces specific topic)
            └─ Content slides (the material)
       └─ Sub-Topic
            └─ Content slides
  └─ Section Divider
       └─ Sub-Topic
            └─ Content slides
Closing (1 slide)
```

Not every deck needs all levels. A short deck might just be: Title → Content → Content → Closing. A long deck with multiple sections needs dividers and sub-topics for orientation.

---
