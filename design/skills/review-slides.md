---
name: review-slides
description: "Use when checking how a deck actually looks: render every slide to an image, open each one, score it against the boardroom bar in light and dark, fix what falls short and look again."
kind: operate
studio: true
---

# Skill — Look at every slide before you say it is done

> A deck is done when someone has looked at every slide as an image, not when the
> render exited 0. Render, open each page, score it, fix the cause, render again.

**Read this when** a deck is about to leave your hands, the author asks "how does it
look?", or you changed anything a reader can see. **You'll produce** a short table, one
row per slide, with a verdict and the fix for each slide that falls short, plus the
fixed deck rendered again and looked at again.

A lint pass reads the source. Only an image shows a clipped line, a dark-mode label you
cannot read, or half a slide left empty. This skill is the look.

---

## The 10/10 bar

| Axis | 10/10 | Falls short |
|---|---|---|
| **Fits** | every word inside the frame; nothing tagged "Content clipped" | a line cut at the bottom edge; a card running off the slide |
| **Balance** | the content fills the slide with intent | 35–60% of the slide empty, everything piled at the top |
| **Hierarchy** | the heading reads first, then the evidence, then the detail | three things the same size fighting for the eye |
| **Legibility** | every label readable at a desk and from the back row | chart labels too small to read; gray text on a gray panel |
| **Both modes** | light and dark each read cleanly | a label that vanishes, or a white box glaring, in dark mode |
| **Consistency** | the same role looks the same on every slide | two arrows, two bullet styles or two card shapes for one job |

Score each slide out of 10. Ship at 9 or above. A slide at 8 or below gets a fix and a
second look.

## Mental model

- **The image is the evidence.** The source tells you what you meant. The image tells
  you what the reader gets. When they disagree, the image wins.
- **Look at every page.** Defects hide on the slide you skipped. A deck of 20 slides is
  20 looks, and dark mode is 20 more.
- **Fix the cause, not the symptom.** A clipped slide wants a split or fewer words,
  never smaller type. A dead half wants a layout that fits the content, not padding.
- **Score after you look, never before.** Write what you see on the page first, then
  the number.

## Recipe

1. **Render each slide to an image, in both modes.**

   ```sh
   npx @laticent/lattice deck.md review/light.png                     # light.001.png, light.002.png, …
   npx @laticent/lattice deck.md review/dark.png --image-mode dark    # dark.001.png, …
   ```

   Read the command's output first. An `OVERFLOW` line names a clipped slide before
   you open anything.
2. **Open every image.** One at a time, at full size. Do not judge from a contact sheet
   of thumbnails: a clipped descender or a 6-point label does not show at that size.
3. **Write what you see, then score.** For each slide, one line on what is wrong (or
   "clean"), then a score against the six axes above.
4. **Fix at the root**, one slide at a time:
   - Clipped: split the slide, or cut words. Run `npx @laticent/lattice lint deck.md`
     to see the capacity finding.
   - Empty half: pick a layout that matches the content count
     (`npx @laticent/lattice layouts`).
   - Unreadable in dark mode: a color the author set by hand. Remove it, so the palette's
     tokens apply.
5. **Render again and look again**, at every slide you changed and the slides next to
   it. Stop when every slide scores 9 or above, or after three rounds. Then report what
   is still short and why.
6. **Report** the table below, with the images that prove it.

## The contract — the review table

```markdown
| Slide | Light | Dark | What I saw | Fix |
|---|---|---|---|---|
| 1 Title | 10 | 10 | clean | — |
| 4 Q3 revenue | 6 | 6 | bars end above a 45% empty band | switched to `kpi` with three numbers |
| 7 Risks | 8 | 5 | dark: the "High" pill text is unreadable | removed the hand-set color |
```

## What good looks like / What bad looks like

| Good | Bad |
|---|---|
| "Slide 7, dark: the 'High' pill is dark red text on navy; unreadable." | "Looks good overall." |
| Every slide opened, light and dark | Three slides spot-checked |
| A clipped slide split into two | The font shrunk until it fit |
| Rendered again after the fix, and looked at | "Fixed" claimed from the source edit alone |

## Ship checklist

- [ ] Every slide rendered and opened, in light and in dark.
- [ ] The render printed no `OVERFLOW` line.
- [ ] `npx @laticent/lattice lint deck.md` is clean.
- [ ] Every slide scores 9 or above, or the report says why one does not.
- [ ] The final images are the ones you looked at, rendered after the last edit.

## Common mistakes

| Mistake | Fix |
|---|---|
| Judging from the source, not the image | Render and open the image; the source cannot show a clip |
| Checking light mode only | Render `--image-mode dark` too; dark mode fails in different places |
| Shrinking type to make a slide fit | Split the slide or cut words; type size is the palette's job |
| Looking at thumbnails | Open each image at full size |
| Stopping at exit 0 | Read the render output; `OVERFLOW` exits 0 too |
| Reviewing your own fix only | Look at the neighbors; a split moves the slides after it |

<!-- repo-only -->
## Canonical sources

- `engineering/visual-review.md`: the maker, checker and lead loop, and the tools.
- `engineering/decisions/2026-06-06-layout-audit/`: the axes and the 10 systemic palettes.
- `npm run look -- deck.md`: inside this repo, every slide light and dark as PNGs at most 1920px wide (`engineering/visual-review.md`).
<!-- /repo-only -->
