---
marp: true
palette: a11y-deuteranopia
pagination: true
header: "Lattice · accessibility in dark"
---

<!-- @meta{layout=title, class=silent} -->

`Feature demo · the a11y palettes in dark`

# Accessibility palettes, now in dark too.

Toggle the player to dark. Every label below should still read, and every
category should still carry its texture.

---

<!-- @meta{layout=diagram} -->

`Pie · legend and wedge labels`

## Each slice keeps its texture, on either canvas.

```mermaid
pie showData
  "Deck production" : 46
  "Meetings about meetings" : 22
  "Realigning on priorities" : 18
  "Stakeholder management" : 9
  "Actually deciding" : 5
```

> In dark, the chips turn deep gray and the labels on them turn white. The legend names sit on the slide, so they take the slide's ink.

---

<!-- @meta{layout=diagram} -->

`Journey · actors and sections`

## Steps and the mood at each one.

```mermaid
journey
  title Decision framework adoption
  section Discovery
    Read framework doc: 4: Product, Operator
    Talk to framework operator: 5: Product, Operator
  section Integration
    Add signal-sdk dependency: 4: Product
    Wire intake connectors: 2: Product
    First scored signal: 5: Product
  section Production
    Pass audit review: 3: Product, Auditor
    Run weekly cadence: 5: Product
```

---

<!-- @meta{layout=diagram} -->

`C4 · boxes from the category ramp`

## Who builds, who runs, what it logs.

```mermaid
C4Context
  Person(eng, "Engineer", "Builds SDK")
  Person(ops, "Framework operator", "Owns policy")
  System(platform, "Framework", "SDK + calibration loop")
  System_Ext(reg, "Decision Log", "Holds logged decisions")
  Rel(eng, platform, "Builds")
  Rel(ops, platform, "Manages")
  Rel(platform, reg, "Logs decisions")
```

---

<!-- @meta{layout=diagram} -->

`Packet · textured fields`

## A record header, field by field.

```mermaid
packet-beta
title TLS record header
0-7: "Content Type"
8-15: "Major Version"
16-23: "Minor Version"
24-39: "Length"
40-47: "Reserved"
```

---

<!-- @meta{layout=diagram, class=dark} -->

`One dark slide in a light deck`

## The same pie, on a slide set to dark.

```mermaid
pie showData
  "Deck production" : 46
  "Meetings about meetings" : 22
  "Realigning on priorities" : 18
  "Stakeholder management" : 9
  "Actually deciding" : 5
```

> A per-slide dark class flips this slide only. Its chips and labels follow the slide, in the PDF too.
