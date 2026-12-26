---
marp: true
palette: indaco
pagination: true
header: "Feybon · callout marks"
---

<!-- @meta{layout=title, class=silent} -->

# Mark the control, not over it.

`image · callout marks`

A callout on a picture now picks its mark: a frame, a ring, corners, an underline or a dot. It can fade, take any of the palette's categorical colors, draw finer or bolder, and set its label three ways.

---

<!-- @meta{image, class=gallery, footer="A callout: its target on the picture, a mark drawn on it, a leader to its label, which starts with its number"} -->

`Parts of a callout`

## Each label names the part it shows.

![The Feybon Studio, writing a deck](media/studio-craft.png)

`@callout{[{"Mark, drawn on its target", x=82-90, y=0.3-5.7}, {"Leader, from mark to label", x=80-94, y=6-11}, {"Number, then the label", x=90-99.4, y=83.8-90.4}], mark=box}`

---

<!-- @meta{image, class=gallery, footer="style=pin: a number on each mark, and the labels in a key beside the picture"} -->

`Parts of a callout`

## The key lists each number's label.

![The Feybon Studio, writing a deck](media/studio-craft.png)

`@callout{[{"Number, on the mark", x=82-90, y=0.3-5.7}, {"Key, the numbered labels", x=3.6-47.6, y=12.5-99}], style=pin}`

---

<!-- @meta{image, class=gallery, footer="mark=box: a rounded frame just inside the span, a span's default"} -->

`mark=box`

## A frame holds a whole control.

![The Feybon Studio, writing a deck](media/studio-craft.png)

`@callout{[{Present, x=82-90, y=0.3-5.7}, {Compose or Source, x=3.8-16.8, y=6-11}, {Slide pager, x=80-94, y=6-11}], mark=box}`

---

<!-- @meta{image, class=gallery, footer="mark=ring: a circle on a point, the inscribed ellipse on a span; no center dot"} -->

`mark=ring`

## A ring leaves its middle clear.

![The Feybon Studio, writing a deck](media/studio-craft.png)

`@callout{[{"Light or dark, in the menu", x=97.9, y=3}, {Coach, x=1.8, y=11.6}, {New slide, x=90-99.4, y=83.8-90.4, mark=ring}]}`

---

<!-- @meta{image, class=gallery, footer="mark=brackets: four viewfinder corners, the sides open"} -->

`mark=brackets`

## Corners frame without a box.

![The Feybon Studio, writing a deck](media/studio-craft.png)

`@callout{[{The editor, x=3.6-47.6, y=12.5-99}, {The live preview, x=49.4-98.6, y=29-73.2}], mark=brackets}`

---

<!-- @meta{image, class=gallery, footer="mark=underline: one stroke under the span, its width"} -->

`mark=underline`

## An underline points at words.

![The Feybon Studio, writing a deck](media/studio-craft.png)

`@callout{[{The deck's name, x=14.3-27.9, y=1.6-4.4}, {The slide's title, x=58.2-89.9, y=48.9-53.6}], mark=underline}`

---

<!-- @meta{image, class=gallery, footer="mark=dot: a small solid dot, the one mark that covers its target"} -->

`mark=dot`

## A dot marks a spot too small to frame.

![The Feybon Studio, writing a deck](media/studio-craft.png)

`@callout{[{First line, x=4.6, y=13.9}, {Share, x=91.3, y=3}, {Hide the preview, x=97.9, y=8.4}], mark=dot}`

---

<!-- @meta{image, class=gallery, footer="opacity=: a whole percent, 10 to 100; the labels stay opaque"} -->

`opacity=`

## A quieter mark lets the picture lead.

![The Feybon Studio, writing a deck](media/studio-craft.png)

`@callout{[{"Present, at 100", x=82-90, y=0.3-5.7}, {"Pager, at 60", x=80-94, y=6-11, opacity=60}, {"Reshape, at 30", x=29.8-37.3, y=6.2-10.8, opacity=30}], mark=box}`

---

<!-- @meta{image, class=gallery, footer="color=: the palette's primary by default, or cat-1 to cat-12"} -->

`color=`

## One color per kind of control.

![The Feybon Studio, writing a deck](media/studio-craft.png)

`@callout{[{"Present, primary", x=82-90, y=0.3-5.7}, {"Pager, cat-2", x=80-94, y=6-11, color=cat-2}, {"Tabs, cat-3", x=3.8-16.8, y=6-11, color=cat-3}, {"New slide, cat-5", x=90-99.4, y=83.8-90.4, color=cat-5}], mark=brackets}`

---

<!-- @meta{image, class=gallery, footer="weight=: fine, regular or bold; every stroke of the mark, its edge and its leader"} -->

`weight=`

## A finer mark suits a busy screen.

![The Feybon Studio, writing a deck](media/studio-craft.png)

`@callout{[{"Present, fine", x=82-90, y=0.3-5.7, weight=fine}, {"Pager, regular", x=80-94, y=6-11}, {"New slide, bold", x=90-99.4, y=83.8-90.4, weight=bold}], mark=box}`

---

<!-- @meta{image, class=gallery, footer="label=: plate on a backing, plain words with an edge, or tag on a pill of the callout's color"} -->

`label=`

## Set each label the way the slide needs.

![The Feybon Studio, writing a deck](media/studio-craft.png)

`@callout{[{"Present, plate", x=82-90, y=0.3-5.7, label=plate}, {"Pager, plain", x=80-94, y=6-11}, {"New slide, tag", x=90-99.4, y=83.8-90.4, label=tag, color=cat-5}], mark=box}`

---

<!-- @meta{image, class=gallery, footer="dim=picture, the default: a spotlight dims the photo alone"} -->

`dim=picture`

## A spotlight dims the picture alone.

![The Feybon Studio, writing a deck](media/studio-craft.png)

`@callout{[{Present, x=82-90, y=0.3-5.7, spotlight}, {New slide, x=90-99.4, y=83.8-90.4, spotlight}], mark=box}`

---

<!-- @meta{image, class=gallery, footer="dim=slide: the whole slide dims, a stronger theater effect"} -->

`dim=slide`

## Or the whole slide, when the moment needs it.

![The Feybon Studio, writing a deck](media/studio-craft.png)

`@callout{[{Present, x=82-90, y=0.3-5.7, spotlight}, {New slide, x=90-99.4, y=83.8-90.4, spotlight}], mark=box, dim=slide}`
