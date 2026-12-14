---
title: Getting started
description: Make your first deck in the Studio in a minute, with nothing to install. Developers can install the command line for builds and CI.
---

There are two ways in. Most people start in the Studio, in the browser. The
second track is for developers who render decks on their own machine or in a
build.

## Start in the Studio

The [Studio](/studio/) runs in your browser tab. You don't need an account
or an install, and your decks stay in that browser, on that device.

1. **Open the [Studio](/studio/)** and start a deck: press ⌘K (Ctrl+K on
   Windows) and choose **New deck**. It opens in **Compose**, with a line to
   write on and a choice of four starting slides.
2. **Write like a memo.** Type a headline, then the points under it. Text you
   paste into Compose arrives as slides.
3. **Pick a layout.** The layout button above each slide lists the layouts
   that fit it, each with a note on when to use it. A pick applies at once, and Undo
   takes it back.
4. **Ask Chat, if you like.** Open **Chat** and say what you want: draft the
   slides from your notes, tighten the wording, turn numbers into a chart. In
   the default Review mode, each change waits for your **Apply**. Chat runs on
   your own AI account; everything else works without it.
5. **Choose the look.** The **Deck** panel sets the palette, color mode and
   finish for the whole deck.
6. **Check it.** **Coach** flags slides that break a layout's rules or won't
   fit, and **Fix all issues** applies its fixes.
7. **Export.** **Share…** gives you a PDF, a PowerPoint, a web page and more.

For a guided tour with the keyboard shortcuts, open the sample deck "Your
first deck, in the Studio" in the Studio, or
[read it as a PDF](/examples/getting-started.pdf).

## Supported browsers

The website and the Studio need a browser from 2023 or later:

| Browser | Oldest supported |
|---|---|
| Chrome | 111 |
| Edge | 111 |
| Firefox | 128 |
| Safari (Mac) | 16.4 |
| iPhone and iPad (every browser) | iOS 16.4 |
| Samsung Internet | 22 |
| Opera | 97 |

An older browser sees a notice that names what it is missing and how to
update. Older browsers also stop getting security fixes, so updating protects
more than Lattice. On an iPhone or iPad every browser runs on Safari's engine,
so updating iOS is what updates them. Windows 7 and 8 can't run any browser
this new; Lattice needs Windows 10 or later there. The original Edge (versions 12 to
18) stopped updating in 2021; Windows Update replaces it with the current Edge. On a
work computer, your IT team manages these updates.

The command line renders with the Chrome or Chromium installed on your machine
(`CHROME_PATH`), not with your web browser, so this list does not apply to it.

## For developers and CI

Every deck is a plain-text Markdown file, the same one Source view shows in
the Studio. The command line renders that file on your own machine or in a
build. You need **Node 22.17 or newer**; `npm install` pulls in everything
else, including a headless Chromium for rendering. You won't need an account
or any configuration.

### Install

```sh
git clone https://github.com/Laticent/lattice.git
cd lattice
npm install
```

### Render the gallery deck

The repository ships a gallery deck, a long tour of the layouts, that
serves as the ground-truth fixture for what the renderer produces. Render it with the bundled `lattice` CLI
(no network required):

```sh
npx lattice test/integration/baseline-decks/gallery.md gallery.pdf
```

Open `gallery.pdf` — that is the fastest answer to "what does this
produce?" (Prefer not to render it yourself? The same deck is served on
this site at [/gallery.pdf](/gallery.pdf).)

The output extension picks the format — the same render, delivered as a
vector PDF, a PowerPoint, or a PNG set:

```sh
npx lattice test/integration/baseline-decks/gallery.md gallery.pptx   # PowerPoint (image slides)
npx lattice test/integration/baseline-decks/gallery.md gallery.png    # → gallery.001.png, gallery.002.png, …
```

### Render your own deck

On disk, a deck is a Markdown file with a small front-matter block selecting a
palette. Each slide is separated by `---`, and a `@meta{NAME}` record picks the layout by its name. You
write the record inside an HTML comment: `<!-- @meta{NAME} -->`.

```markdown
---
theme: indaco
pagination: true
---

<!-- @meta{title} -->

# From Signal to Strategy

`Product Strategy · Q3 2025`

A decision framework for product leaders.

---

<!-- @meta{big-number} -->

- 38%
  - of pipeline stalls trace to a single approval step.
```

Build it with the same CLI — same rule, the extension picks the format:

```sh
npx lattice deck.md deck.pdf     # vector PDF
npx lattice deck.md deck.pptx    # PowerPoint (image slides)
npx lattice deck.md deck.png     # → deck.001.png, deck.002.png, …
```

Need a copy someone can render with Marp? In the Studio, use **Share → Marp
bundle** (or `npm run export:marp`) to produce a self-contained `.zip` — splits
baked to literal `---`, themes, assets, and a zero-install bundled renderer.
Lattice itself never renders through Marp, and its front matter never needs
`marp: true` — add that key only if you preview decks with the VS Code Marp
extension, which activates on it. That preview also needs the copy-and-go kit's
stylesheet and scripts, and its security level set to *Disable*, or most layouts
show as plain Markdown (`dist/marp-kit/README.md`).

Every render option — palettes, handouts, the shareable player, speaker notes,
image sets, packages — is a recipe in [Using the command line](/guides/cli/).

## What to read next

- [Using the command line](/guides/cli/) — copy-and-paste commands for
  everyday and advanced tasks.
- [Authoring decks](/guides/authoring/) — how slides, layouts and deck
  settings work, and the Markdown underneath.
- [Themes & palettes](/guides/themes/) — pick a palette, or author your
  own.
- [Component reference](/components/) — every layout (a *component*, in
  the catalog's vocabulary), each slot and modifier, browsable in any
  palette.
