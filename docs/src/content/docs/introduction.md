---
title: What is Feybon?
description: Write what you mean, like a memo. Feybon designs each slide. Share one palette, and every deck your team sends matches.
---

You have been on the receiving end of slide decks where every slide is
slightly different from the one before. The headline is in one font on
page 4 and another on page 5. The accent blue drifts between two
shades. A chart copied from a 2022 deck still says "FY22" in the
corner. Nobody planned the drift — it happens because slide tools
make every slide a blank canvas, and no one owns consistency the night
before the meeting.

**Feybon is what you build when you want to stop that from happening.**

You write the deck in **Compose** the way you write a memo: a headline
and the points under it, one slide at a time. For each slide you pick a
layout from a menu ("split panel", "verdict grid", "big number"), and
Feybon handles the design: your team's colors and type and the spacing,
and it checks each slide as you go. Every deck comes out of the same frame,
so every deck reads like one team made it.

Start in the [Studio](https://feybon.studio/). It runs in your browser, with no Feybon
account and nothing to install, and it exports PowerPoint and PDF. Underneath,
every deck is an open plain-text file in Markdown, the format GitHub
READMEs use. You own it, Git shows what changed, and the same file builds
from a terminal.

## See it first

For a finished deck, open the [board update](/examples/board-update.pdf):
twelve pages a board would read. For every layout the engine knows,
open the gallery at [/gallery.pdf](/gallery.pdf). Together they answer
"what does this actually produce?" For an interactive tour of every layout —
themable in any palette — see the [layout reference](/layouts/).

## What you get

- **Words in, a finished deck out.** No dragging, no nudging, no
  alignment guides. Export a PDF, a PowerPoint or a web page.
- **One palette, every deck.** The brand colors live in one file.
  Change them once; every deck picks them up on the next build.
- **Themed diagrams.** Flowcharts and other diagrams render with the
  deck's palette automatically — no per-diagram styling.
- **Version control.** Underneath, a deck is text. A normal `git diff`
  shows what changed between revisions, the way it does for code.
- **Accessibility built in.** Every palette's text colors meet WCAG AA,
  checked on every change. Each night, the shipped decks that changed are
  checked against a list of known misses that can only shrink.
- **No Feybon account, no cookies.** Feybon runs in your browser tab,
  on your laptop or in your build system. The AI features use your own
  provider account. Once you have opened the Studio online, it keeps
  working offline. The website counts page visits, without cookies
  ([what that sends](/privacy/#page-counts)).

## A native vocabulary for every field

The layouts aren't generic boxes. You write a list, a table, a block
of code or an inline equation, and Feybon renders it in the notation
your discipline already uses:

- **Mathematicians, quants, and ML researchers** — KaTeX equations with
  Definition / Theorem / Proof cards, derivation chains that justify
  every step, matrix decompositions, and an equation set beside its plot.
- **Project leads** — gantt charts, kanban boards, roadmaps, journeys,
  and step ladders, rendered as native SVG from a list. No Visio, no
  pasted screenshots.
- **Engineers and architects** — all 25 Mermaid diagram types, themed to
  the deck, plus state charts and side-by-side code diffs.
- **Lawyers and compliance teams** — statute stacks, authority chains,
  obligation matrices, citation cards, and regulatory-update layouts.
- **Analysts** — radar, quadrant, KPI, stats, progress, pie, and
  word-cloud layouts that turn numbers into an argument.

More than seventy layouts in all — and you reach every one of them
from the same layout menu, never a new tool to learn.

## What changes for…

**Boards and executives** receive decks that look like one team made
them — whether the author sat in finance, engineering, or legal. The
argument lands without formatting drift competing for attention.

**Authors** stop fiddling with text boxes. They write the words, pick
a layout, and the engine does the rest.

**Brand and design** set the visual system once, in one file, and
every layout follows it.

**Architects and SREs** see a repeatable transform: same Markdown
and same version in, same slides out. Standard Node.js runtime. Nothing to run in
production.

**InfoSec, risk, and procurement** see a rendering engine that takes
no credentials, reads no network, and keeps no data on a server. The
Studio's optional AI features call the provider you pick, with your own
key; the [privacy page](/privacy/) lists what leaves the device. It's open source
(AGPL-3.0), and everyday use is obligation-free: the license governs
redistributing or serving the engine itself, not rendering decks with
it — the files it produces are yours outright.
The output is a standard PDF or PowerPoint. No lock-in: if your
organization ever moves away from Feybon, every deck it produced still
opens in any PDF reader.

## What it isn't

Feybon produces documents, not stage performances. It has no fly-ins,
no spinning transitions and no per-object animation timeline. What moves
is there to carry meaning: a chart can build as you present, a slide can
reveal its points one at a time, and Present mode has speaker notes and a
rehearsal clock. The PDF is always still. Use Keynote or Google Slides when
you need stagecraft. Use Feybon when the deck has to *read* as well as
it *presents* — board memos, briefing books, regulatory submissions,
anything that gets emailed and stands on its own.

## Two ways to use it

- **Feybon Studio, in your browser.** Write in Compose, pick a layout
  for each slide, refine the deck with Chat and check it with Coach, then
  present or export. Reader views cut a shorter version of a deck for another
  audience. No sign-up, nothing to install. Your decks stay in that
  browser, on that device
  ([where are my decks kept?](/faq/#where-are-my-decks-kept)).
  **Feybon Studio Desktop**, the same Studio in a native window, is on
  its way for teams that want an installed app.
- **Source, CLI and automation.** Every deck is a plain-text Markdown file
  you can open in Source view or any editor. Keep it in Git, render it
  with one command in a build, or let an AI agent write it from the
  [agent contract](/agents/start.md). See
  [For developers and CI](/getting-started/#for-developers-and-ci).

## Where to go next

- [Open the Studio](https://feybon.studio/) — write your first deck in the browser.
- [Get started](/getting-started/) — your first deck in the Studio, or
  the command line for builds and CI.
- [Author decks](/guides/authoring/) — how slides, layouts and deck
  settings work, and the Markdown underneath.
- [Browse layouts](/layouts/) — every layout,
  themable in any palette.
