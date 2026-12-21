---
marp: true
palette: indaco-dark
pagination: true
header: "Lattice · Deck logo on a dark THEME"
meta: "Deck logo · the palette is a canvas too"
logo: sample:logo-acme-mark.svg
---

<!-- @meta{layout=title, class=silent} -->

`Deck mark · the palette decides too`

# A dark palette is a dark canvas

This whole deck is `palette: indaco-dark` — a wrapper whose entire content is `color-scheme: dark` at the root. **No slide here carries a `dark` class.** Every mark you see still reads, because the engine reaches the canvas through the palette's own name.

---

<!-- @meta{layout=content} -->

`The gap this closes`

## A palette touches no class, so no class rule could see it

Before this, the mark took the **light**-canvas treatment on every slide of a dark-theme deck — a dark watermark on a dark ground.

- What it looked like
  - Not an error, and nothing missing. The slide simply looked as though it had no logo.
- Measured
  - Separation between the mark and its ground fell to **0.0015**, against **0.1382** on the same deck in the light palette.
- Why no gate caught it
  - The contrast checkers audit **text runs**. This mark is a decorative, `aria-hidden` watermark, so it sits outside all of them.

---

<!-- @meta{layout=content} -->

`How it is reached`

## The palette's own name is the hook

- The rule
  - `section[data-theme$="-dark"]` sets the same token the per-slide `dark` modifier does.
- Why not the palette file
  - A `variant-dark` palette is declared to be a thin wrapper that **only pins the canvas**. A wrapper declaring tokens of its own would be a different kind of palette, and the ownership gate says so.
- Why the suffix is safe
  - All 14 dark palettes carry `role: variant-dark` and all 14 are named `*-dark` — the same 14. A test holds those two sets equal, so an off-convention name fails there instead of shipping a deck with an invisible mark.

---

<!-- @meta{layout=content, class=light} -->

`A light slide inside a dark deck`

## One slide can still opt out

This slide is `content light`. The ground went white, so the mark went **dark** — the per-slide modifier outranks the deck-wide default.

- Order is the whole mechanism
  - The palette rule and `light` have the same weight, so the one declared later wins. The palette rule is declared first, deliberately, which is what makes it a *default*.

---

<!-- @meta{layout=content, class=dark light} -->

`Stacked modifiers`

## `dark light` resolves once, not twice

Stack both and the later one wins: this slide is light, and so is its mark.

- What used to happen
  - The scheme and the ground went light while the **inverse** filter survived — a brightened mark at 0.45 opacity on white.
- And in the exported player
  - The player has no cascade for the ground; it rebuilds dark from flat rules. Its dark rule excluded only the print band, so it fired here too and the ground stayed dark while the PDF went light.

---

<!-- @meta{layout=divider} -->

`Bookends`

## A divider is dark whatever the palette

---

<!-- @meta{layout=content} -->

`What to take away`

## The canvas decides — and there are three ways to set one

- A slide class
  - `dark`, `light`, the bookends, the print band. A bookend stays a dark panel even when the slide is also pinned `light`.
- A palette
  - A `-dark` wrapper, reached by name. `color-mode: inherited` rides on it, because the root it inherits from **is** that palette.
- The receiver, for `color-mode: system`
  - The deck defers the side to the reader's OS, and the mark defers with it — a media query, not a pin. The PDF resolves light; a player takes whichever side its reader is on.

---

<!-- @meta{layout=content} -->

`The honest gap`

## And a fourth way, which we cannot read

Every route on the previous slide resolves to a token the mark can be derived from. This one does not.

- A cover photograph
  - No token describes how light a full-bleed image is, so nothing can derive the mark from it. An author who puts a pale logo over a pale photograph gets exactly that.
- What we do instead
  - Nothing automatic. The author picks the treatment, and the engine stays out of a judgment it has no signal for.
