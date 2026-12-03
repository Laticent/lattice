---
title: Typography anywhere
description: The same ideas Lattice uses for slides, as a short checklist for any web page, app, report or document.
---

The ideas in [How we think about type](/typography/concepts/) aren't specific to
slides. They work for a web page, an app screen, a report, a dashboard or a
poster. Here they are as a checklist.

## Decide once, then reuse

Give every kind of text a name for the job it does: title, section heading,
body, label, caption, numbers. Decide its size, typeface and line length once,
and reuse it everywhere. On the web, a CSS variable per job is enough. In a
document, use named styles. Then you never pick a size by eye again.

## The checklist

1. **One size for reading text.** Paragraphs, list items and table cells all
   use the same size, so nothing looks more important by accident.
2. **A clear order.** Squint at the page. The title should stand out first,
   then headings, then body, then labels.
3. **Clear steps between levels.** Each level should be clearly bigger than
   the one below it. When you mix typefaces, compare the height of their
   lowercase letters, not their point sizes, because some typefaces look
   bigger than others at the same size.
4. **A quiet frame.** Navigation, headers, footers and timestamps share one
   plain look, and your content never borrows it.
5. **Two differences, not one.** When two kinds of text must read as
   different things, change at least two of these: typeface, size, weight,
   capitals, color.
6. **Labels close to what they name.** A label should sit much closer to its
   heading than to anything else.
7. **Enough contrast.** Check text on its darkest and lightest backgrounds,
   in light and dark mode. Body text needs a contrast ratio of at least 4.5:1.
8. **Short lines.** About 45 to 75 characters for reading text, about 20 to 35
   for titles. Set the width in characters (`ch` or `em` in CSS), not as a
   percentage of the screen.

## When text needs to grow

For a bigger screen, a viewer farther away or an accessibility setting, grow
all the text together. If only the body grows, your titles stop standing out.
Lattice does this with one setting, `venue:`. On the web, scale the root font
size and size everything in `rem`.

## Pick tested pairings

Offer a few typeface pairings that you've checked, rather than a free font
picker. A title face and a body face that are clearly different in style, such
as a serif title over a sans-serif body, usually work well together. Check each
pairing against steps 2 to 5 before you use it.
