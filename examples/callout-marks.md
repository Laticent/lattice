---
marp: true
theme: indaco
pagination: true
header: "Lattice · callout marks"
---

<!-- @meta{layout=title, class=silent} -->

# Mark the control, not over it.

`image · callout marks`

A callout on a picture now picks its mark: a frame, a ring, corners, an underline or a dot. It can fade, and it can take any of the theme's categorical colors.

---

<!-- @meta{image, class=gallery, footer="mark=box: a rounded frame inside the span's edge, a span's default"} -->

`mark=box`

## A frame holds a whole control.

![The Lattice Studio, writing a deck](media/studio-craft.png)

`@callout{[{Present, x=79-87, y=0.3-5.7}, {Compose or Source, x=3.8-16.8, y=6-11}, {Slide pager, x=80-94, y=6-11}], mark=box}`

---

<!-- @meta{image, class=gallery, footer="mark=ring: a circle on a point, the inscribed ellipse on a span; no center dot"} -->

`mark=ring`

## A ring leaves its middle clear.

![The Lattice Studio, writing a deck](media/studio-craft.png)

`@callout{[{Light or dark, x=73, y=3}, {Coach, x=1.8, y=11.6}, {New slide, x=90-99.4, y=83.8-90.4, mark=ring}]}`

---

<!-- @meta{image, class=gallery, footer="mark=brackets: four viewfinder corners, the sides open"} -->

`mark=brackets`

## Corners frame without a box.

![The Lattice Studio, writing a deck](media/studio-craft.png)

`@callout{[{The editor, x=3.6-47.6, y=12.5-99}, {The live preview, x=49.4-98.6, y=29-73.2}], mark=brackets}`

---

<!-- @meta{image, class=gallery, footer="mark=underline: one stroke under the span, its width"} -->

`mark=underline`

## An underline points at words.

![The Lattice Studio, writing a deck](media/studio-craft.png)

`@callout{[{The deck's name, x=14-27.6, y=1.6-4.4}, {The slide's title, x=58.2-89.9, y=48.9-53.6}], mark=underline}`

---

<!-- @meta{image, class=gallery, footer="mark=dot: a small solid dot, the one mark that covers its spot"} -->

`mark=dot`

## A dot marks a spot too small to frame.

![The Lattice Studio, writing a deck](media/studio-craft.png)

`@callout{[{First line, x=4.6, y=13.9}, {Share, x=88.3, y=3}, {Hide the preview, x=97.9, y=8.4}], mark=dot}`

---

<!-- @meta{image, class=gallery, footer="opacity=: a whole percent, 10 to 100; the labels stay opaque"} -->

`opacity=`

## A quieter mark lets the picture lead.

![The Lattice Studio, writing a deck](media/studio-craft.png)

`@callout{[{"Present, at 100", x=79-87, y=0.3-5.7}, {"Pager, at 60", x=80-94, y=6-11, opacity=60}, {"Reshape, at 30", x=29.8-37.3, y=6.2-10.8, opacity=30}], mark=box}`

---

<!-- @meta{image, class=gallery, footer="color=: the theme's primary by default, or cat-1 to cat-12"} -->

`color=`

## One color per kind of control.

![The Lattice Studio, writing a deck](media/studio-craft.png)

`@callout{[{"Present, primary", x=79-87, y=0.3-5.7}, {"Pager, cat-2", x=80-94, y=6-11, color=cat-2}, {"Tabs, cat-3", x=3.8-16.8, y=6-11, color=cat-3}, {"New slide, cat-5", x=90-99.4, y=83.8-90.4, color=cat-5}], mark=brackets}`
