---
name: before-after
description: "Use when proving what a change did to a deck: render the old and new versions, diff them page by page, and look at only the slides that moved, old above new."
kind: operate
studio: false
---

# Skill — Show exactly what a change moved

> Render the deck before and after the change, find the pages whose pixels differ,
> and look at those pages stacked old above new. Everything else is proven unchanged.

**Read this when** you edited a deck, a palette or a shared file and need to say what
moved, or when someone asks "did this change anything else?". **You'll produce** a
count ("23 pages, 2 changed") and one old-above-new image per changed page, each with a
one-line verdict.

Looking at every slide (`review-slides`) tells you a deck is good. This skill tells you
what a change did, and proves the rest stayed put.

---

## The 10/10 bar

- **Every page is compared**, by pixels, not by eye.
- **Only the pages you meant to change moved.** Each one that moved has a reason.
- **Each changed page is looked at**, old above new, at full size.
- **The verdict names what moved**: "the command text is longer; same line breaks; no
  reflow". "Looks fine" is not a verdict.

Falls short: comparing two PDFs by eye, a diff that reports 300 changed pages because
the two renders came from different machines or settings, a change claimed as
"text only" that also moved a line break.

## Mental model

- **Same machine, same command, same settings.** The two renders must differ only by the
  change. Fonts, the renderer version or a palette flag that differs between the two
  runs shows up as drift on every page. That drift is noise, not a finding.
- **Pixels decide which pages to look at. Eyes decide whether the move is right.** A diff
  that is zero is proof. A diff that is not zero is a question you answer by looking.
- **Text edits can reflow.** One longer word can push a line, then a card, then a whole
  slide onto a second page. Check the page count first.

## Recipe

1. **Get the before version, beside the deck.** From git, `git show HEAD:deck.md >
   deck-before.md`, or copy the file before you edit. Keep it in the same folder as the
   deck, so both renders find the same images at the same relative paths.
2. **Render both, the same way.**

   ```sh
   npx @laticent/lattice deck-before.md before/s.png
   npx @laticent/lattice deck.md after/s.png
   ```

   Add `--image-mode dark` to both if the change could touch dark mode.
3. **Compare the page counts.** `ls before | wc -l` against `ls after | wc -l`. A
   different count means a slide split or merged. Say which one.
4. **Diff each page.** With ImageMagick:

   ```sh
   for f in after/*.png; do
     b=$(basename "$f")
     cmp -s "$f" "before/$b" || echo "$b $(compare -metric AE "$f" "before/$b" null: 2>&1)"
   done
   ```

   This prints only the pages that differ, with the count of changed pixels. Without
   ImageMagick, any pixel diff works: a short script with `pngjs` and `pixelmatch`, or
   Python with Pillow.
5. **Stack each changed page, old above new**, and open it:

   ```sh
   convert before/s.004.png after/s.004.png -append -resize 50% ab-004.png
   ```

6. **Write the verdict** per changed page: what moved, whether it was meant to, and
   whether a line break, a card or a page boundary moved with it.

## The contract — the report

```markdown
**23 pages before, 23 after. 2 changed.**

| Page | Changed pixels | What moved | Meant to? |
|---|---|---|---|
| 11 | 9,773 | the command in card 1 reads `lattice lint --fix`; same line breaks | yes |
| 8  | 15,467 | the command in card 2; same line breaks, no overflow | yes |

The other 21 pages are pixel-identical.
```

## What good looks like / What bad looks like

| Good | Bad |
|---|---|
| "2 of 23 pages changed; both meant to; no reflow." | "I checked a few slides, looks the same." |
| Both renders from the same machine, minutes apart | A golden from last month against a render today |
| The page count checked before the pixels | A split slide missed because page 9 now holds page 8's tail |
| Old above new, at full size | Two images described from memory |

## Ship checklist

- [ ] Both versions rendered by the same command on the same machine.
- [ ] Page counts compared and explained.
- [ ] Every page diffed; the changed list is complete.
- [ ] Every changed page opened, old above new, with a verdict.
- [ ] Dark mode compared too, when the change could touch it.

## Common mistakes

| Mistake | Fix |
|---|---|
| Every page "changed" | The two renders differ by machine, fonts or flags. Render both again, here, the same way |
| Copying the deck to a new folder | Relative image paths break; keep `deck-before.md` beside the deck |
| Trusting a zero diff on a different page count | Compare counts first; a shifted page compares against the wrong neighbor |
| Calling a reflow "text only" | Check the line breaks in the stacked image |
| Diffing the PDF bytes | PDFs carry dates and IDs; diff the rendered images |

<!-- repo-only -->
## Canonical sources

- `tools/pixel-check.js` and `npm run preview`: the repo's pixel diff against the last commit.
- `tools/regression-gate.mjs` with `--control`: tells cross-machine drift from a source change.
- `engineering/visual-review.md`: the review loop this sits inside.
<!-- /repo-only -->
