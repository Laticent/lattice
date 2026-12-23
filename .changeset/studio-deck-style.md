---
"@laticent/lattice": patch
---

The Studio now applies a deck's front-matter `style:`, as the CLI's exports do. The preview, Present, the Stage window,
thumbnails, print, Read · Article and the PDF, handout PDF, PowerPoint, OpenDocument and Images exports all show it, in the same order as
the CLI: the theme, then `style:`, then your saved finishes and components. A rule that picks a slide by its place lands
on the same slide everywhere, a hidden slide counted, and a lens keeps each slide's full-deck look. The sheet passes
through the same sanitizer as every other stylesheet, and in Read · Article it stays inside the article. An HTML `<style>` tag inside a slide still does nothing in the
Studio: put deck CSS in the front matter. The playground engine gains `deckStyleCss(markdown, html)`, the text the CLI
export writes for `style:`.
