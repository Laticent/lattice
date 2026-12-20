---
marp: true
palette: indaco
pagination: true
header: "Lattice · a photo in a pane is fitted, never cropped"
---

<!-- @meta{layout=title, class=silent} -->

# A photo in a pane fits its box

`Panes · photo fit`

A picture beside text is scaled to fit its pane and centered, at any share and any shape. Nothing is cropped, and no slide is stamped "Content clipped".

---

<!-- @meta{layout=columns, class=ratio-75-25} -->

## A wide photo takes most of a wide pane.

<!-- @meta{pane=content, title=Wide photo} -->

![A figure on a hill at sunset](sample:photo-wide.jpg)

<!-- @meta{pane=content, title=How it fits} -->

- Fitted to the pane's box
- Centered in it

---

<!-- @meta{layout=columns, class=ratio-75-25} -->

## A tall photo stops at the pane's height.

<!-- @meta{pane=content, title=Tall photo} -->

![A figure on a hill at sunset](sample:photo-tall.jpg)

<!-- @meta{pane=content, title=How it fits} -->

- It was cropped here, the sun cut off
- Now the whole picture shows

---

<!-- @meta{layout=columns, class=ratio-50-50} -->

## A square photo fits an even split.

<!-- @meta{pane=content, title=Square photo} -->

![A figure on a hill at sunset](sample:photo-square.jpg)

<!-- @meta{pane=content, title=How it fits} -->

- Before: the lower third ran past the pane
- After: the square sits whole

---

<!-- @meta{layout=columns, class=ratio-25-75} -->

## A narrow pane takes a small, whole picture.

<!-- @meta{pane=content, title=Panorama} -->

![A figure on a hill at sunset](sample:photo-pano.jpg)

<!-- @meta{pane=content, title=How it fits} -->

- A panorama at 25% is a strip
- It is never scaled past its own pixels

---

<!-- @meta{layout=columns, class=ratio-50-50} -->

## A caption under the photo keeps its place.

<!-- @meta{pane=content, title=Photo with caption} -->

![A figure on a hill at sunset](sample:photo-wide.jpg)

A caption line under the photo.

<!-- @meta{pane=content, title=How it fits} -->

- The picture takes the height the caption leaves

---

<!-- @meta{layout=columns, class=ratio-50-50} -->

## An image pane still fills its box and crops.

<!-- @meta{pane=image, title=Cropped photo} -->

![A figure on a hill at sunset](sample:photo-tall.jpg)

<!-- @meta{pane=list} -->

### What changes

- Nothing here: the cover crop is deliberate
