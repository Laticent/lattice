---
status: in-progress
summary: >
  Every logo stands on a rounded tile, in its own colors, on by default. One shared function looks at the logo's pixels once and answers which
  ground it needs; the sheet makes that ground from the deck's card color, leaning to the logo's main color. `bare` turns it off. Replaces the
  gray corner watermark and the one-color logo wall as the default. Closes #4849.
---

# Logo tiles (2027-01-01)

Asked for in [#4871](https://github.com/Laticent/feybon/issues/4871). The owner's words, all from the command center session:

- "a rounded square background much like our feybon brand kit", "on by default", "smart about contrast required for the logo to stand out"
- "the tiles need tk be on brand and if possible faithful to the logo. smart tiles means we know the color of the tile that complements the logo colors."
- "4. looks good / 5. tiles look good equal sized": the answer to "Should we build the logo tiles: equal size, logo centered, calm colors on logo walls?"
- "yes, build the first set of logo tiles", for [these pictures](https://claude.ai/artifact/A8a7fvxMzYbCVosWuNarJX)

## 1. What is settled

| | |
|---|---|
| Color | the deck's own card color. In the corner it leans halfway to the logo's main color; on a wall it does not lean |
| Logo | its own colors, always |
| Contrast | 3 to 1 for every color that touches the tile; a logo no single ground can serve gets the best there is (§2) |
| Shape | every tile on a wall has one size, with the logo in the middle (§5) |
| Default | on, for the corner logo and the logo wall; one word turns it off (§6) |

## 2. The rule

One look at the logo gives its **facts**. They do not depend on the palette or on light and dark, so a logo is measured once and never again when the theme changes.

1. Draw the logo off screen at about 58,000 pixels in all (240 × 240 for a square), so a long name keeps readable strokes. If all four corners are opaque and within 0.04 of each other in oklab, the file has its **own** background. They are read two pixels in: Firefox and Safari leave part of an SVG's last row clear.
2. Group its solid pixels into colors; partly clear pixels at a shape's rim are skipped. If under a tenth of the drawn pixels are solid, the logo is see-through: its pixels count as they look over the light tile, then over the deep one. A color counts when it is 2.5% of the logo or 4% of its edge. The edge is every solid pixel beside a clear one, holes included, because the tile shows through them. Colors on the edge **touch** the tile.
3. The **ground**, by the brightness (WCAG luminance, 0 to 1) of the colors that touch it:

| Ground | When | Lightness of the tile (oklab, 0 to 1) |
|---|---|---|
| `own` | the file has its own background | that background's color |
| `light` | no touching color is brighter than 0.21 | the card's, 0.91 or more |
| `deep` | no touching color is darker than 0.21 | the dark card's, 0.27 to 0.32 |
| `mid` | some are 0.025 or darker, the others 0.66 or brighter (black and white) | fixed, for a brightness of 0.18; no lean, so it cannot drift |
| best of the three | anything else | the ground that keeps the largest part of the logo in sight, by the area of the colors that touch it. By the length of the edge, Feybon's own logo got a deep tile for the thin cream rings around its dots, and its navy lines vanished |

4. The **lean**: the logo's main color, the one with the most (area × colorfulness), as two numbers in oklab. A gray logo has none.

**Why one number, 0.21, is enough.** Contrast is `(brighter + .05) / (darker + .05)`. I computed the tile for every palette we ship (33), with leans in 120 directions at three strengths. The darkest light tile gives 3 to 1 to every color up to 0.2148, and the brightest deep tile to every color from 0.2044. So every single color passes on one of them, in every palette.

Without the two lightness limits this fails: `concrete` has gray cards, and a color between 0.185 and 0.226 would pass on neither. The limits change its two tiles visibly and `atelier`'s light one by less than the eye can see. Every other palette keeps its card's lightness. The pictures asked the question once per palette; here one answer holds for all.

**What no tile can do.** A logo that draws two middle tones on its edge, say brightness 0.05 and 0.30, has no ground that gives both 3 to 1: one color would need a ground brighter than white. Photos are the usual case, flat logos a rare one. These get the best of the three, and the test lists each by name with the color that falls short.

`light` goes first, so a color that passes on both gets the light ground.

## 3. The ground's color is CSS

The stamp is an attribute and two numbers: `data-tile="light"` with `--tile-a` and `--tile-b`. The sheet does the rest:

- The tile sets `color-scheme: light` (or `dark`) on itself, so `var(--bg-alt)` reads as the card color of that side, on a light and on a dark slide. This is why one logo has one tile in a deck.
- Its color keeps the card's lightness, within the limits, takes half of the card's own tint and adds the lean. It is a relative color behind `@supports`, tested with a `light-dark()` origin because Safari 17.5 and 17.6 accept the simple form and fail on that one. Other browsers show two fixed tokens, one light and one deep, that pass everywhere.
- No color is written into the deck or the page, so a theme switch re-colors a tile without measuring (HARD RULE #3).
- On a black-and-white slide (`print`) the lean and the tint are zero.

**A file with its own dark mode.** An SVG can carry a second set of colors for dark mode. I drew one in all three browsers: Chromium and Firefox pick the set by the scheme of the `<img>`, Safari by the device, and a canvas by a third rule. So the file could be measured in one set and drawn in the other, and a shared page could show white on a light tile. The tile already decides light or dark for the logo, so that rule is switched off in the file (`steadySvg`), and the changed file is what gets measured, shown and exported. Every browser then draws the light set.

`own` is the one exception: the file's background is the author's color, so it is stamped as a number, like a photo's.

**A logo we cannot read gets no ground.** In the corner it keeps today's drawing. On a wall it keeps its place in the grid, as a mask; a logo from a site that does not share its files stays an image, because no browser draws a mask from such a file. That covers: one from another site, a file that does not load, or a browser that scrambles what a page reads back. The last is caught by reading one pixel of a known color first. A white logo from another site would otherwise vanish on a light tile.

## 4. One function, three callers

`lib/core/logo-tile.js` holds it: `factsOf(image)` reads pixels in a browser; `groundOf(colors)` is pure and unit-tested; `stampOf(facts)` writes the attribute.

| Path | How it gets the facts |
|---|---|
| Studio preview, VS Code, a page with the runtime | `logo-marks.js` and the corner logo's pass call it on the live slide, through the measuring kit that already holds a wall until its shapes are known |
| Studio exports | the page they lay out is new and has its own runtime, so the Studio writes the facts it already has into that page; only a logo it never showed is measured there |
| Command line, every format | shapes come from the file's header, where the wall is planned today. The colors come from the render browser: once it is open, each file is measured once from its bytes, and the stamp goes into the final page text before the first layout, so after the notes are stripped and before a slide splits |

The facts are kept per address in the page, in their own map: the measuring kit keeps only numbers and deletes anything else. The kit still says when the page has settled. A corner logo waits as `data-tile="measuring"`, hidden, and the export's existing backstop (`unhideMeasuringLists`) learns that attribute, so a logo never stays hidden. In one command-line run they are kept per file.

A page opened from disk may not read its own pictures, so the command line hands them over as `data:`.

The logo is an `<img>` in every path. On a wall the mask and the command line's inlined `<svg>` stay only for `bare` and `color` (§6). An SVG in an `<img>` stays vector in Chromium's PDF (checked with `pdfimages`), cannot restyle its neighbors, and needs #4793's check to be in the first export. So **#4793 lands first**.

A file that says `currentColor` has no color of its own. In an `<img>` it is black, as any browser shows it, and that is what it gets. Most of our sample logos are such files.

## 5. Layout

- **Wall.** Every tile is 5 wide by 2 high, whatever its logo, with one gap both ways. Up to four stand in a row, five or six in rows of three, more in rows of four (`dense`: six; `LOGO_COLS` has the narrow canvases). The tiles fill the width, or shrink together until their rows fit the stage. A short last row stands in the middle. One or two logos get the size of three. Only the number of logos matters, so `planTiles` lays the wall out before any logo is read, and nothing moves when the answer comes.
- **The logo in its tile.** The look also gives the box the logo draws inside its file and how much of that box is ink. `placeOf` puts the middle of that box in the middle of the tile, and scales it so every logo has the same weight: halfway between its box and its ink. A long name stops at the side margins, a tall crest at 72% of the height. An empty margin in the file changes nothing.
- **Names under 11 points** get a hint to use the company's stacked logo. The owner has not seen this or the corner tile yet; the next pictures show both.
- **Corner.** The tile is the image's own padding and background, so nothing else on the slide moves. Every tile is 4cqi high, the watermark's height, and as wide as its logo at a wall's weight needs, from 1 to 3.75 heights (`cornerBox`). The logo's drawn part is in the middle. `sm` and `lg` scale it, and the footer keeps clear of it through `--deck-logo-w`, as now.
- The wall's `<img>` must undo the sheet's general picture rule (`object-fit: cover`, rounded corners), which would crop it.

## 6. Words

The `plate` / `no-plate` pair becomes `tile` / `bare`, on the same axis of the `logo:` line.

| Word | Meaning |
|---|---|
| nothing, or `auto` | the logo in its own colors on its tile |
| `bare` | no tile: today's drawing, the faint watermark included |
| a color word (`accent`, `ink`, `brand` …) | today's drawing in that color, no tile. The author made that choice |
| `tile` | the tile, whatever else the line says. It is how one slide turns it back on in a `bare` or `accent` deck |

- On one slide: `logo-bare`, `logo-tile`. On a wall: `logo-wall bare`.
- **Old words.** `plate` becomes `tile` and `no-plate` becomes `bare`, on the deck line and as slide classes, by lint's one-click fix. `plate` beats a color word today and so does `tile`, so `brand plate` keeps its ground. The fix for the older `logo-style: brand` writes `tile`.
- **`color` on a wall** keeps painting the logos in the palette's hues, with no tile: a tile in real colors would make the word mean nothing.
- On a `bare` wall, a file with no clear part (a JPEG, a logo on a white fill) keeps its colors, drawn by `data-own-colors` in the mark's place. In a live page this covers every file but an SVG shown by an `.svg` address, which is not looked at: a wall seen before has to appear at once. It was a solid box (#4849).

Places that know these words: `resolve-logo.js`, `logo-words.ts`, `prose-projection.mjs`, `deck-settings.prose.js`, the wall's manifest and docs, `logo.docs.md`, `design/skill.md`, reserved classes, lint, and the plate and footer-band tests.

**A gap this leaves.** With `bare` or `color`, an SVG with colors of its own is one color in the Studio and keeps them from the command line, as on `main` today. That is #4851, and only those two words still show it.

## 7. What it must not cost

An export may not get slower. The Studio measures while the slide is shown and hands the facts on. The command line measures in the browser it has open, before the one layout it does anyway. Reported per logo, in three browsers, and as whole exports beside `main`.

First numbers, on Linux, for 15 test files: one look takes 1 to 4 ms in Chromium, 1 to 10 in Firefox and 1 to 5 in WebKit (the middle of nine tries; the photo is the slow one). The page's very first took 16 ms. All three browsers chose the same ground for every file.

## Proof plan

| # | Claim | Surface | Ceiling |
|---|---|---|---|
| 1 | Every color that touches a tile reaches 3 to 1: every palette, light and dark, for a sweep of single colors, of black-and-white pairs and the twelve test logos. Logos no ground can serve are listed with what they reach | unit, browser | VERY HIGH |
| 2 | One logo gets the same ground in Chromium, Firefox and WebKit, and in the Studio and the command line | browser | VERY HIGH |
| 3 | Wall and corner look right in light and dark, in every format: PDF, PowerPoint, images, print, LibreOffice, web page, player, command line | browser | VERY HIGH |
| 4 | On a phone, upright and sideways, the preview and an export show the tiles | iPhone Simulator; a real iPhone stays unverified | VERY HIGH |
| 5 | Every tile on a wall has the same size with its logo in the middle, and none leaves its slide, on every deck size | browser | VERY HIGH |
| 6 | `bare`, `color`, every color word and a corner logo that cannot be read draw what `main` draws, pixel for pixel | browser | VERY HIGH |
| 7 | No tile appears late or moves once a slide is shown, on a first visit and on a revisit | browser | VERY HIGH |
| 8 | Measuring costs no export time beyond noise: per logo and whole exports, beside `main` | browser | VERY HIGH |
| 9 | The stamp survives stripped notes, a split slide, panes and one page per step | unit, browser | VERY HIGH |
| 11 | A theme switch in the player and a web page without scripts re-color the tile with no measuring | browser | VERY HIGH |
| 12 | Print mode, a deck that sets its own `--bg-alt`, and a browser without relative colors still reach 3 to 1 | browser | VERY HIGH |
| 13 | An old deck with `plate` or `no-plate`, after lint's fix, has the same words' effect | unit | VERY HIGH |
| 14 | In PowerPoint and LibreOffice a logo and its tile are one picture | browser | VERY HIGH |
| 10 | The owner has seen real gallery decks before and after, light and dark, in PDF, PowerPoint, web and command line | person | VERY HIGH, on the owner's look |

Interaction to test: a tile on a slide with a `finish`, on a photo slide, on a split slide, and a tinted logo beside a wall.
