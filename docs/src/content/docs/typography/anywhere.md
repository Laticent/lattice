---
title: Typography anywhere
description: The same type system for a web page, an app, a report or a poster. Eight steps, each with the number that tells you it holds.
---

Nothing in [Type concepts](/typography/concepts/) is specific to slides. The
same model works for any text a person reads: a web page, an app screen, a
report, a dashboard, a poster. This page is the portable version.

## The model in four parts

| Part | The question it answers | Decided by |
|---|---|---|
| **Roles** | What job does this text do? | You, once, for the whole product |
| **Scale** | How big is each role? | One size per role, all on one ladder |
| **Voices** | Who is speaking: content, frame or data? | One face per voice, chosen as a set |
| **Measure** | How long does a line run? | A character count, per role |

Make each decision once, in one place, such as a design-token file or one CSS
custom property per role. Then no screen or page ever picks a size, a face or
a line length by hand.

## Eight steps

1. **Name the roles.** Title, section head, body, label, caption, data, plus
   whatever your medium adds. Give each role one size, from a token. *Check:*
   no hand-set font size anywhere.
2. **Keep one reading size.** Every paragraph, list row and table cell reads
   at the same size. *Check:* a reader never has to guess which text matters
   more.
3. **Rank the roles.** Blur a screenshot. The order you still see should be
   the order you meant. *Check:* each ranked pair stands at least 1.1× apart.
4. **Measure steps in x-height.** When two faces share a page, compare the
   height of their lowercase letters, not their font sizes. In CSS,
   `font-size-adjust` does this. Where it isn't available, bake the factor into
   the size. *Check:* levels a reader compares stand at least 1.25× apart.
5. **Give the frame one voice.** Navigation, headers, footers and timestamps
   share one face, one size, one weight and one ink. Content never borrows it.
   *Check:* content and frame differ on at least two of face, size, weight,
   case and ink.
6. **Group with space.** A label sits much closer to the thing it names than
   to anything else. *Check:* the gap inside a group is at most a quarter of
   the gap between groups.
7. **Check contrast on the worst background.** Every role, every theme, light
   and dark. *Check:* 4.5:1 for text, 3:1 for large text.
8. **Cap the lines.** Headings run 20–35 characters, and prose 45–75. Set the
   cap in `em` or `ch`, never in `%` or `vw`. *Check:* count a line.

## Scale the whole ladder, never one role

When text must grow for a larger screen, a farther reader or an accessibility
setting, grow every role together. If the body grows and the heading doesn't,
the tension you designed collapses. Lattice does this with one multiplier
picked by the room. On the web, scale the root font size and size every role
in `rem`.

## Curate the faces

Offer a few tested pairings, not a font picker. Lattice measured 54
combinations of faces and voices, and 30 of them blended content into the
frame or broke the reading order. Pick a heading face and a body face that
differ in kind (a serif over a sans adds tension that two weights of one
family can't). Then check the pairing against steps 3 to 5 before you ship it.
