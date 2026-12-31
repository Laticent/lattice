---
title: Getting started
description: Make your first slide in the Studio in a minute, with nothing to install. Developers can install the command line for builds and CI.
---

There are two ways in. Most people start in the Studio, in the browser. The
second track is for developers who render decks on their own machine or in a
build.

## Start in the Studio

The [Studio](https://feybon.studio/) runs in your browser tab. You don't need an account
or an install, and your decks stay in that browser, on that device.

1. **Open the [Studio](https://feybon.studio/)** and start a deck: click the deck's
   name at the top and choose **New deck**. It opens in **Compose**, with a line to
   write on and a choice of four starting slides.
2. **Write like a memo.** Type `#`, a space and a headline. Press Enter, then
   type `-`, a space and your first point. Each Enter after that starts the next
   point. Markdown you paste into Compose arrives as slides.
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
more than Feybon. On an iPhone or iPad every browser runs on Safari's engine,
so updating iOS is what updates them. Windows 7 and 8 can't run any browser
this new; Feybon needs Windows 10 or later there. The original Edge (versions 12 to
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
git clone https://github.com/Laticent/feybon.git
cd feybon
npm install
```

### Render the gallery deck

The repository ships a gallery deck, a long tour of the layouts, that
serves as the ground-truth fixture for what the renderer produces. Render it with the bundled `feybon` CLI
(no network required):

```sh
npx @laticent/feybon test/integration/baseline-decks/gallery.md gallery.pdf
```

Open `gallery.pdf` — that is the fastest answer to "what does this
produce?" (Prefer not to render it yourself? The same deck is served on
this site at [/gallery.pdf](/gallery.pdf).)

### Render your own deck

On disk, a deck is a Markdown file with a small front-matter block selecting a
palette. Each slide is separated by `---`, and a `@meta{NAME}` record picks the layout by its name. You
write the record inside an HTML comment: `<!-- @meta{NAME} -->`.

```markdown
---
palette: indaco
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

Build it with the same CLI. The output extension picks the format:

```sh
npx @laticent/feybon deck.md deck.pdf     # vector PDF
npx @laticent/feybon deck.md deck.pptx    # PowerPoint (image slides)
npx @laticent/feybon deck.md deck.png     # → deck.001.png, deck.002.png, …
```

Need a copy someone can render with Marp? In the Studio, use **Share**, then **Marp
bundle** (or `npm run export:marp`) to produce a self-contained `.zip` — splits
baked to literal `---`, palettes, assets, and a zero-install bundled renderer.
Feybon itself never renders through Marp, and its front matter never needs
`marp: true` — add that key only if you preview decks with the VS Code Marp
extension, which activates on it. That preview also needs the copy-and-go kit's
stylesheet and scripts, and its security level set to *Disable*, or most layouts
show as plain Markdown (`dist/marp-kit/README.md`).

Every render option — palettes, handouts, the shareable player, speaker notes,
image sets, packages — is a recipe in [Using the command line](/guides/cli/).

### Use the engine from code

Install the package into your project:

```sh
npm install @laticent/feybon
```

`@laticent/feybon` is an ES module. You can load it three ways:
`import { render } from '@laticent/feybon'`, `import feybon from '@laticent/feybon'`,
or `require('@laticent/feybon')`. The default import and `require` both return
the engine object, which carries the six exports: `render`, `geometry`,
`addThemes`, `hasTheme`, `languages` and `createEngine`.

```js
import { render } from '@laticent/feybon';

const { html, css } = render('# Hello, Feybon');
```

Four limits to know:

- **Load the package one way at a time.** If a `require` of the package runs
  while an `import` of it is still loading, Node can throw. Node 24 throws
  `ERR_REQUIRE_ESM_RACE_CONDITION` even when both start in the same tick; Node
  22 throws when you start both in one `Promise.all`. Await the import first,
  or use one form.
- **Bundlers differ on what a CommonJS file gets.** With esbuild it gets the
  module namespace, whose properties are read-only: read `.default` instead, or
  switch the file to `import`. Rolldown 1.3 (Vite 8's bundler) and webpack 5
  give it the engine object. Rollup 4 gives it the six exports plus `default`
  and `'module.exports'`, so `Object.keys` returns eight names, not six.
- **Deleting the package from `require.cache` does not reload it.** Call
  `createEngine()` for a fresh engine.
- **Jest cannot load the package,** in either module mode. In CommonJS mode it
  refuses an ES module (Jest 29: `Cannot use import statement outside a module`;
  Jest 30: `Must use import to load ES Module`). In ES-module mode it fails
  inside the engine, which loads ES-only libraries with `require`. Use Node's
  own test runner, or mock the package in Jest.

## What to read next

- [Using the command line](/guides/cli/) — copy-and-paste commands for
  everyday and advanced tasks.
- [Authoring decks](/guides/authoring/) — how slides, layouts and deck
  settings work, and the Markdown underneath.
- [Palettes](/guides/themes/) — pick a palette, or author your
  own.
- [Layout reference](/layouts/) — every layout, each slot and
  modifier, browsable in any palette.
