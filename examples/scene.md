---
marp: true
palette: indaco
pagination: true
header: "Lattice · scene"
---

<!-- @meta{layout=title, class=silent} -->

# The scene layout — motion, frozen for paper

`Imagery · Anima poster still`

A `scene` puts an Anima motion scene on a slide as its poster still. The PDF shows the still; the live surfaces animate it. Like `image`, it reads the poster's shape and resolves the composition for you.

---

<!-- @meta{layout=divider, header="", footer=""} -->



`The premise`

## The poster is an inline, palette-blind SVG — so it recolors with the palette and bakes crisp into the PDF.

---

<!-- @meta{layout=scene, footer="wide poster becomes clean — a card shaped to the scene"} -->


## The rotor turns inside its fixed housing.

A moderate-aspect scene gets the **clean** default — a card shaped to the poster, the claim running alongside. In the deck it turns; on paper it holds the hero frame.

<svg viewBox="0 0 240 150" xmlns="http://www.w3.org/2000/svg"><ellipse cx="120" cy="82" rx="86" ry="30" fill="none" stroke="var(--cat-2-edge)" stroke-width="9"/><polygon points="120,40 156,100 84,100" fill="var(--accent)"/><circle cx="120" cy="82" r="9" fill="var(--bg)" stroke="var(--text-heading)" stroke-width="4"/><circle cx="206" cy="82" r="11" fill="var(--cat-4-edge)"/><rect x="70" y="118" width="100" height="10" rx="3" fill="var(--text-muted)"/></svg>

---

<!-- @meta{layout=scene, footer="tall poster becomes split — the scene gets its own full-height column"} -->


## The pipeline assembles, stage by stage.

An extreme aspect would waste a card, so the resolver upgrades to **split** — a full-height column that shows the whole tall scene, the argument leading beside it.

<svg viewBox="0 0 150 230" xmlns="http://www.w3.org/2000/svg"><rect x="46" y="18" width="58" height="52" rx="9" fill="none" stroke="var(--cat-2-edge)" stroke-width="7"/><path d="M75 70 V96 M64 86 L75 98 L86 86" fill="none" stroke="var(--text-muted)" stroke-width="6"/><rect x="46" y="98" width="58" height="52" rx="9" fill="none" stroke="var(--cat-4-edge)" stroke-width="7"/><path d="M75 150 V176 M64 166 L75 178 L86 166" fill="none" stroke="var(--text-muted)" stroke-width="6"/><rect x="46" y="178" width="58" height="52" rx="9" fill="var(--accent)"/></svg>

---

<!-- @meta{layout=scene, footer="panorama poster becomes full-bleed — the scene owns the frame"} -->


## The signal flows left to right, gated at each hop.

When the scene already matches the canvas, **full-bleed** lets it own the frame — the message rides a solid card, so legibility never depends on the art.

<svg viewBox="0 0 360 150" xmlns="http://www.w3.org/2000/svg"><rect x="18" y="56" width="86" height="40" rx="9" fill="none" stroke="var(--cat-2-edge)" stroke-width="6"/><path d="M104 76 H150 M139 68 L152 76 L139 84" fill="none" stroke="var(--text-muted)" stroke-width="5"/><rect x="150" y="56" width="86" height="40" rx="9" fill="none" stroke="var(--cat-4-edge)" stroke-width="6"/><path d="M236 76 H282 M271 68 L284 76 L271 84" fill="none" stroke="var(--text-muted)" stroke-width="5"/><rect x="282" y="56" width="60" height="40" rx="9" fill="var(--cat-6-edge)"/></svg>

---

<!-- @meta{layout=scene, class=gallery, footer="opt-in · gallery — the whole scene matted like an exhibit"} -->


## Exhibit 1 — the mechanism, contained.

**gallery** stays opt-in: it mats the whole scene on a wall with a placard below — the natural exhibit look when the shape itself is the point.

<svg viewBox="0 0 240 150" xmlns="http://www.w3.org/2000/svg"><ellipse cx="120" cy="80" rx="82" ry="30" fill="none" stroke="var(--cat-2-edge)" stroke-width="9"/><polygon points="120,42 152,96 88,96" fill="var(--accent)"/><circle cx="202" cy="80" r="11" fill="var(--cat-4-edge)"/><rect x="76" y="112" width="88" height="11" rx="3" fill="var(--text-muted)"/></svg>

---

<!-- @meta{layout=scene, class=statement, footer="opt-in · statement — the title rides a themed band"} -->


## Order is the argument.

**statement** rides the title on a themed band below the scene — the editorial moment you reach for when the motion itself is the headline.

<svg viewBox="0 0 360 200" xmlns="http://www.w3.org/2000/svg"><circle cx="90" cy="100" r="34" fill="none" stroke="var(--cat-2-edge)" stroke-width="10"/><path d="M124 100 H196 M182 88 L200 100 L182 112" fill="none" stroke="var(--text-muted)" stroke-width="7"/><circle cx="234" cy="100" r="34" fill="none" stroke="var(--cat-4-edge)" stroke-width="10"/><path d="M268 100 H316" stroke="var(--text-muted)" stroke-width="7"/><circle cx="322" cy="100" r="16" fill="var(--accent)"/></svg>

---

<!-- @meta{layout=scene, class=mirror, footer="mirror — the scene anchors from the left"} -->


## Read the depth before the label.

`mirror` flips the sides: the scene anchors from the left, the text leads from the right — the same resolution, the other hand.

<svg viewBox="0 0 240 150" xmlns="http://www.w3.org/2000/svg"><ellipse cx="120" cy="82" rx="86" ry="30" fill="none" stroke="var(--cat-2-edge)" stroke-width="9"/><polygon points="120,40 156,100 84,100" fill="var(--accent)"/><circle cx="120" cy="82" r="9" fill="var(--bg)" stroke="var(--text-heading)" stroke-width="4"/><circle cx="206" cy="82" r="11" fill="var(--cat-4-edge)"/><rect x="70" y="118" width="100" height="10" rx="3" fill="var(--text-muted)"/></svg>

---

<!-- @meta{layout=closing, class=silent} -->

## One markdown. Six compositions. Recolors to any palette.

`<!-- @meta{layout=scene} -->` + an inline poster SVG. The layout reads its shape and does the rest; the live animation waits in the HTML deck.
