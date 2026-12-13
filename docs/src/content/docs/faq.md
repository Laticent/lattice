---
title: Questions and answers
description: Short answers about Lattice — where your decks are kept, what you can export, what the AI can and can't do, working together, and the licenses.
---

Short answers to what people ask most. Each one links to the page with the full story.

## Do I need to know Markdown?

No. In the Studio you write in **Compose**, which works like a document: type the words, and
pick a layout for each slide from its menu. **Source** shows the same deck as Markdown text, for
anyone who wants it. Neither is the "real" one; they are two views of one deck.

## Do I need an account, or to install anything?

No. The [Studio](/studio/) runs in your browser tab, with no sign-up. To render decks on your own
machine or in a build, the [command line](/getting-started/) needs Node 22.17 or newer.

## Where are my decks kept?

In this browser, on this device. Nothing is stored on a server. That also means clearing your
browser's site data, a private window, or a browser that clears storage on its own can lose them,
so keep a copy: in the Studio, **Settings › Storage and backup** downloads your whole workspace as
one file. The backup leaves out your AI key.

## Does my deck ever leave my device?

Only when you send it somewhere: when you share a live editing link, or when you use an AI
feature on your own AI account. The [privacy page](/privacy/) says who can see what in a live
session.

## What can I export?

From **Share…** in the Studio: a PDF, a PowerPoint, a single web page that works offline, a
print, a set of images, a `.lattice` project, or a Marp bundle. For a PDF or a PowerPoint, turn
on **Re-openable in Lattice** and the file carries the deck inside it, so Lattice can open it
again and you can keep editing.

## What does the AI do, and what can't it do?

The Studio's chat works on the deck you have open. It can draft slides, tighten wording, find
and replace across the deck, turn numbers into a chart, and run the deck's checks. It has three
modes:

- **Talk** reads and answers, and changes nothing.
- **Review**, the default: each change arrives as a card and waits for your **Apply**.
- **Auto** applies a clean change at once for this visit; you can undo it from History. A change
  that deletes slides or rewrites most of the deck still waits for Apply.

It can't export, share, present, or change your settings, and it can't create a deck without
your confirmation. It runs on your own AI account or on a model you download to your device;
switch it off and nothing else in the Studio changes.

## Does an AI design my slides?

No. Lattice's engine lays out every slide by fixed rules, and no model picks the layout: the
same text and palette give the same design. The AI can suggest words and slides; Lattice
designs them. What a slide says is still yours to check.

## Can several people work on one deck?

Yes. Share a live link and up to four people can edit together, with a voice call if you want
one. See the [privacy page](/privacy/) for how a live session connects.

## Can I bring in a PowerPoint or a PDF?

Lattice opens Markdown, and the PDFs and PowerPoints it exported with **Re-openable in Lattice**
on. It doesn't convert someone else's PowerPoint or PDF. Paste the text into a new deck instead,
and ask the chat to shape it into slides.

## I use Marp or Slidev. What changes?

You keep writing Markdown, and gain named layouts, checks that know each layout's rules, and
design that stays the same from deck to deck. The [comparison](/comparison/#vs-marp) says where
Lattice wins and where it loses.

## Is it free? What are the licenses?

Yes. The engine is open source under
[AGPL-3.0-only](https://github.com/Laticent/lattice/blob/main/LICENSE). The specs for the deck
format are CC-BY-4.0. The
[Lattice Output Exception](https://github.com/Laticent/lattice/blob/main/LICENSE-EXCEPTIONS)
means the decks you make are yours to share on any terms.
