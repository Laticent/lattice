---
title: Questions and answers
description: Short answers about Feybon — how it compares with other slide tools, working in plain text, what the AI can and can't do, where your decks are kept, what you can export, and the licenses.
---

Short answers to what people ask most, in three groups. Each one links to the page with the full
story.

## Authoring and workflow

### How is Feybon different from PowerPoint, Google Slides, Marp or Slidev?

PowerPoint and Google Slides give every author a blank canvas of boxes to move, so a team's decks
drift off-brand and lining things up by hand is slow. In the Studio you write the words and choose
a layout for each slide. The engine sets the type, the spacing and the contrast.

Marp and Slidev are Markdown tools for developers. Feybon doesn't ask your teammates to write
Markdown or maintain CSS, yet every deck is still a plain-text file underneath. Feybon adds named
layouts, checks that know each layout's rules, reader views for different audiences, and
PowerPoint export. The [comparison](/comparison/#vs-marp) says where Feybon wins and where it
loses.

### Do I need to know Markdown?

No. In the Studio you write in **Compose**, which works like a document: type the words, and
pick a layout for each slide from its menu. **Source** shows the same deck as Markdown text, for
anyone who wants it. Neither is the "real" one; they are two views of one deck.

### Can I still work in plain text, Git or my own editor?

Yes. Every deck is stored as readable Markdown. Switch to **Source** in the Studio at any time,
or export the deck as a `.md` file and open it in any editor. Keep it in Git, where a normal diff
shows what changed. The [command line](/getting-started/) renders the same
file in a build or a CI job.

### How do the preview and the exported file stay the same?

One engine draws both. A slide's layout comes from its structure and the deck's design tokens,
not from boxes placed by hand, so the same text and palette always give the same design. The
Studio's preview, its exports and the command line all use that engine, and every layout has
regression tests that must pass before each release.

### Do I need an account, or to install anything?

No. The [Studio](https://feybon.studio/) runs in your browser tab, with no sign-up. To render decks on your own
machine or in a build, the [command line](/getting-started/) needs Node 22.17
or newer.

### Can several people work on one deck?

Yes. Share a live link and up to four people can edit together, with a voice call if you want
one. See the [privacy page](/privacy/) for how a live session connects.

### Can I bring in a PowerPoint or a PDF?

Feybon opens Markdown, and the PDFs and PowerPoints it exported with **Re-openable in Feybon**
on. It doesn't convert someone else's PowerPoint or PDF. Paste the text into a new deck instead,
and ask Chat to shape it into slides.

## AI and reader views

### What does the AI do, and what can't it do?

The Studio's **Chat** works on the deck you have open. It can draft slides, tighten wording, find
and replace across the deck, turn numbers into a chart, and run the deck's checks. It has three
modes:

- **Talk** reads and answers, and changes nothing.
- **Review**, the default: each change arrives as a card and waits for your **Apply**.
- **Auto** applies a clean change at once for this visit; you can undo it from History. A change
  that deletes slides or rewrites most of the deck still waits for Apply.

It can't export, share, present, or change your settings, and it can't create a deck without
your confirmation. It runs on your own AI account or on a model you download to your device.
Set up neither and no AI runs: you can still write, check, present and export your deck.

### Will the AI make up numbers or break my brand?

Not the design. Chat changes a deck only through a short list of tools: it edits slide text,
picks from the layouts Feybon ships, and can switch the deck to another of Feybon's palettes.
The engine then lays out every slide by fixed rules, so no model sets the type, the spacing or a
color.

Numbers and facts are another matter. A model can get one wrong, so in Review mode every change
shows you what it would edit before you press **Apply**. What a slide says is
still yours to check.

### Can I make a shorter version of a deck for a different audience?

Yes, with **Reader views**. A reader view is a set of slides you pick from the deck, such as the
bottom line for an executive or the evidence for a reviewer, saved under a name. It never edits
or rewrites a slide; it only chooses which ones a reader sees. You approve each view, and if a
slide in it changes later, the view asks for your approval again before a reader sees it. Reader
views need no AI.

## Privacy, formats and licensing

### Where are my decks kept?

In this browser, on this device. Nothing is stored on a server. That also means clearing your
browser's site data, a private window, or a browser that clears storage on its own can lose them,
so keep a copy: in the Studio, **Settings › Storage and backup** downloads your whole workspace as
one file. The backup leaves out your AI key.

### Does my deck ever leave my device?

Not unless you turn on a feature that sends it. Each one, and where it sends data:

- **Chat**, on your own key, sends the deck text it needs to the AI provider you chose:
  OpenRouter, OpenAI, Anthropic or Google. Describing a new layout to the AI also downloads a
  small search model, once, from Hugging Face and jsDelivr, so the Studio can spot one you
  already have.
- **An on-device model** is downloaded once, from Hugging Face, jsDelivr and GitHub; after that it runs on
  your device. While it stays selected, the Studio loads its code from jsDelivr again each time
  you open the Studio.
- **A live link** connects the browsers in the session directly. Public servers help them
  find each other but never see the deck.
- **A video** on a slide loads from its site (YouTube, Vimeo, Instagram or TikTok) when you play
  it.

The Studio counts visits with Cloudflare Web Analytics, which sets no cookie and never gets a deck
or a key (the [privacy page](/privacy/#page-counts) lists what it does get). It has no other
analytics and no telemetry, and it loads its fonts and code from this site. With these features off,
you can check this yourself: your browser's Network tab shows the Studio talking only to this site
and to Cloudflare's page counter. An image linked from another site is blocked, not fetched,
until you choose **Import them**. The [privacy page](/privacy/) covers live sessions in full.

### What can I export?

From **Share…** in the Studio: a PDF, a PowerPoint, a LibreOffice (ODP) file, a single web page that works offline, a
print, a set of images, a `.feybon` project, or a Marp bundle. For a PDF or a PowerPoint, turn
on **Re-openable in Feybon** and the file carries the deck inside it, so Feybon can open it
again and you can keep editing.

### Can someone edit the PowerPoint without Feybon?

Yes, if you turn on **Editable text** when you export. Each paragraph then becomes a text box
anyone can edit in PowerPoint, with the deck's fonts built in; charts and diagrams stay pictures.
With it off, which is the default, each slide is one picture: it looks like the PDF, but
the text can't be edited. The command line does the same with `--editable`. The person you send
it to needs only PowerPoint.

### Is it free? What are the licenses?

Yes, it's free. The engine is open source under
[AGPL-3.0-only](https://github.com/Laticent/feybon/blob/main/LICENSE). Most of the separate
`@laticent` libraries are under Apache-2.0, and the specs for the deck format are CC-BY-4.0.
[LICENSING.md](https://github.com/Laticent/feybon/blob/main/LICENSING.md) lists which part is
under which license.

### Does the AGPL apply to the decks I make?

No. The AGPL doesn't cover your words, images or data, and using Feybon to write and export
decks puts no obligation on them. A PDF, PowerPoint or ODP export carries no engine code. An HTML
export does carry engine code, and the
[Feybon Output Exception](https://github.com/Laticent/feybon/blob/main/LICENSE-EXCEPTIONS) lets
you share it on any terms you choose. A Marp bundle carries engine code too: the exception covers
a deck that Marp renders from it, but not the bundle itself, which stays under the AGPL.

The AGPL's conditions apply to the engine itself: if you redistribute it, serve it to browsers in
your own web app, or run a modified version as a network service, you must make the engine
source available under the same license. To build Feybon into a closed-source product on
different terms, ask Laticent about a commercial license; the
[license section of the README](https://github.com/Laticent/feybon#license) says how.
