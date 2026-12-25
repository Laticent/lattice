---
name: cli
description: "Use when rendering, exporting, sharing or checking a finished deck from a terminal: PDF, PowerPoint, images, player, handouts."
kind: operate
studio: false
---

# Skill — Render, share and check a deck with the `feybon` CLI

> Turn a finished `.md` deck into the artifact someone asked for — a PDF, a
> PowerPoint, images, a shareable player, a handout — with the right command
> the first time, and prove it rendered clean before you hand it over.

**Read this when** you are asked to render, export, print, share or package a
Feybon deck from a terminal, or to script those steps. **You'll produce** one
or more output files from a deck, plus the evidence that each is clean (a quiet
render, a clean lint, and a look at the result).

This skill does not teach you to write the deck. For that, read `deck.md`.

---

## The 10/10 bar

A 10/10 export is one where the recipient gets exactly what they need and
nothing they should not have:

| The recipient needs… | 10/10 | Falls short |
|---|---|---|
| to read or forward it | a vector `.pdf` with selectable text | a `--raster` PDF when no viewer asked for one |
| to present it | `--present` PDF, or a `--player` `.html` | a PowerPoint when they never open PowerPoint |
| to print it | `--print`, plus `--paper` for office paper | the screen palette, which wastes ink and loses series in grayscale |
| to receive it from you | `--strip-notes` on anything that leaves your hands | your speaker notes riding in the file |
| images for a site or doc | a `.zip` image set in the format they asked for | loose PNGs renamed to `.jpg` |

And a 10/10 run is **quiet**: no `OVERFLOW` warning, no placeholder count from a
blocked web image, no "palette not found". A render that exits 0 while it warns
is not done.

## Mental model

- **One command, one deck, one output.** `feybon <deck.md> <output>`. There is
  no batch mode; loop in the shell.
- **The output extension picks the format** — `.pdf`, `.pptx`, `.png`, `.zip`,
  `.html`. Nothing else chooses it. An unknown extension (`.webp`, `.jpg`) is
  refused, never guessed.
- **Every format is the same render.** Feybon lays the deck out once in
  headless Chromium, then writes that layout as a PDF, a PowerPoint of slide
  images, PNGs or HTML. So a PowerPoint looks exactly like the PDF, and its text
  is not editable.
- **Every format except `.html` also writes `<output>.html`.** Expect the extra
  file; delete it if nobody needs it.
- **Flags and front matter do the same jobs.** `--player` is `player: true`,
  `--print` is `color-mode: print`, `--present` is `present: true`. A flag is for
  this one render; a front-matter key is for every render of the deck.
- **The render is offline by default.** A web image becomes a placeholder until
  you pass `--allow-remote`.

## Where it lives

| What | Where |
|---|---|
| The command | `npx @laticent/feybon` — the `bin` of `@laticent/feybon` (`npm install @laticent/feybon`) |
| Its short alias | `fey`, once installed (`fey deck.md deck.pdf`). npm's unscoped `fey` package is someone else's, so in a folder without Feybon never run it through npx. |
| Its full option list | `npx @laticent/feybon --help all` (`--help` alone is one screen) |
| Package store | `$FEYBON_HOME/packages`, else `~/.feybon/packages` |
| The linter | `npx @laticent/feybon lint <deck.md>` |
| Layouts, skeletons, layout docs | `npx @laticent/feybon layouts` · `layouts skeleton <layout>` · `layouts docs <layout>` |
| The agent kit's checker (no clone) | `node review/check.mjs deck.md` |

<!-- repo-only -->
The Marp hand-off is clone only: `npm run export:marp -- <deck.md> <out.zip>`.
<!-- /repo-only -->

Node 22.17 or newer. `npm install` downloads the Chromium the render uses. If a
render says it cannot find a browser, set `CHROME_PATH`.

`npx @laticent/feybon` runs the copy installed in the current project, and with no install
it downloads ours from npm. **Always write the scoped name.** The unscoped `feybon` package on
npm belongs to an unrelated publisher, so a bare-name run outside a Feybon project (via npx)
downloads and runs someone else's code. In a clone of this repository, run `node feybon.js`.

## Recipe

1. **Lint first, when you can.** `npx @laticent/feybon lint deck.md`.
   From the agent kit: `node review/check.mjs deck.md`. Fix every error. The
   linter runs in about a second, while a render takes tens of seconds, so this
   is the cheap place to catch a mistake.
2. **Pick the output from what the recipient will do with it.** Use the table in
   the 10/10 bar. When nobody said, render a `.pdf`.
3. **Pick the palette.** The deck's `palette:` applies unless you override it with
   `-p <name>`. Check a name with `npx @laticent/feybon packages list --type palette`.
4. **Render.** Copy the matching line from the contract below.
5. **Read the whole terminal output.** Treat each of these as a failure even when
   the exit code is 0:
   - `OVERFLOW — N slide exceed the frame` — content is clipped. Cut or split the
     slide and render again. Render with `--overflow-marker author` to see which
     part is lost.
   - a count of remote images left out — pass `--allow-remote`, or use a local
     file.
   - `WARNING: --strip-notes left N comment(s)` — speaker text may still be in
     the embedded source. Find the comment and fix it before you send the file.
6. **Look at the result.** Open the PDF or a PNG of a slide and check it. A
   clean exit proves the render finished, not that it is right.
7. **Strip before you share.** Anything that leaves the author's hands gets
   `--strip-notes` (every `@note` and every plain comment), and `--strip-say` too if
   the `@say` lines are private.

## The contract — copy, then change the names

```sh
# Everyday
npx @laticent/feybon deck.md deck.pdf                        # vector PDF
npx @laticent/feybon deck.md deck.pdf cuoio                  # same, in another palette
npx @laticent/feybon deck.md -o deck.pdf -p cuoio            # same, with named flags
npx @laticent/feybon deck.md deck.pptx                       # PowerPoint, one image per slide
npx @laticent/feybon deck.md deck.png                        # deck.001.png, deck.002.png, …
npx @laticent/feybon deck.md talk.pdf --present              # opens full screen

# Print
npx @laticent/feybon deck.md handout.pdf --print             # ink on white, textured series
npx @laticent/feybon deck.md handout.pdf --print --paper a4  # fit to paper (letter|legal|a4|auto)

# Share
npx @laticent/feybon deck.md deck.html --player --strip-notes    # one offline file, three views
npx @laticent/feybon deck.md deck.html --player --no-player-motion
npx @laticent/feybon deck.md article.html --read                 # the deck as a web article
npx @laticent/feybon deck.md deck.html --fluid                   # phone-friendly viewer
npx @laticent/feybon deck.md deck.pdf --embed-source --strip-notes
npx @laticent/feybon deck.md deck.pptx --reopenable --strip-notes  # the Studio's Import deck reopens it

# Images
npx @laticent/feybon deck.md slides.zip                                  # PNG + thumbnails + chart SVGs
npx @laticent/feybon deck.md slides.zip --image-format webp --image-size 1x
npx @laticent/feybon deck.md slides.zip --image-format jpeg --image-quality 80 --no-svg
npx @laticent/feybon deck.md slides.zip --image-mode dark --svg-background print

# Notes and captions
npx @laticent/feybon deck.md deck.pdf --notes                # + deck.notes.txt
npx @laticent/feybon deck.md deck.pdf --notes-icon           # visible note icons
npx @laticent/feybon deck.md draft.pdf --grid                # A1–H8 grid over every picture, for @callout{for=…}
npx @laticent/feybon deck.md deck.pdf --captions             # + deck.vtt and deck.NN.vtt

# Checking
npx @laticent/feybon deck.md proof.pdf --overflow-marker author
npx @laticent/feybon lint deck.md
npx @laticent/feybon lint --json deck.md          # for a script or an agent
npx @laticent/feybon lint --fix deck.md           # apply automatic fixes in place

# Find a layout, start a slide, read its docs
npx @laticent/feybon layouts                                    # every layout: capacity and what it is for
npx @laticent/feybon layouts --charts                           # only the chart kinds
npx @laticent/feybon layouts skeleton cards-grid >> deck.md     # the slide, ready to paste (add a --- line first)
npx @laticent/feybon layouts docs cards-grid                    # slots, variants, when not to use it
npx @laticent/feybon layouts docs plugin/mermaid                # a plugin's docs; also base, registers

# Many decks, or many palettes
for f in decks/*.md; do npx @laticent/feybon "$f" "out/$(basename "${f%.md}").pdf" -q || echo "FAILED: $f"; done
for p in indaco cuoio ardesia; do npx @laticent/feybon deck.md "out/deck-$p.pdf" -p "$p" -q; done

# Packages made in the Studio
npx @laticent/feybon packages check brand.zip
npx @laticent/feybon packages add brand.zip
npx @laticent/feybon packages list --type palette
npx @laticent/feybon packages export palette/brand -o brand.zip
npx @laticent/feybon packages remove palette/brand
npx @laticent/feybon packages trust component/org-chart
npx @laticent/feybon packages fetch --trust                     # the npm plugins feybon-plugins.json lists, pinned by SHA-256
npx @laticent/feybon deck.md deck.pdf --packages ./team-packages

# Pretty-print the code blocks (Prettier, ruff, sql-formatter; optional deps)
npx @laticent/feybon lint deck.md                               # authoring mistakes, no render
npx @laticent/feybon lint --fix deck.md                         # apply every machine fix, in place
npx @laticent/feybon fmt deck.md
npx @laticent/feybon fmt deck.md --check                        # exit 1 if a block would change

# Narrated video and voiced player (optional voice install, once:
#   npm i --no-save kokoro-js@1.2.1 @breezystack/lamejs@1.2.7)
npx @laticent/feybon video deck.md talk.mp4                           # voiced on-device, + talk.vtt
npx @laticent/feybon video deck.md phone.mp4 --size mobile-landscape --mode dark
npx @laticent/feybon video studio-export.html talk.mp4                # a narrated Studio export
npx @laticent/feybon deck.md deck.html --player --narrate --strip-notes

# Another canvas, or a fixed player mode
npx @laticent/feybon deck.md square.pdf --size square
npx @laticent/feybon deck.md deck.html --player --player-mode dark

# Viewer trouble
npx @laticent/feybon deck.md deck.pdf --raster               # image pages, maximum compatibility
npx @laticent/feybon deck.md deck.pdf --chrome-pdf           # Chrome's printer instead of Feybon's
npx @laticent/feybon deck.md deck.pdf --keep-vector-images
FEYBON_RENDER_WATCHDOG_MS=300000 npx @laticent/feybon big.md big.pdf
```

<!-- repo-only -->
In a checkout, `npx @laticent/feybon packages new plugin demo-plot` scaffolds `lib/plugins/demo-plot/`.
<!-- /repo-only -->

Palette precedence, highest first: the command line (`-p` or the positional
palette), then `FEYBON_PALETTE`, then the deck's `palette:`, then `indaco`.

## What good looks like / What bad looks like

**Good** — a client deck, sent by email:

```sh
npx @laticent/feybon lint q3-review.md
npx @laticent/feybon q3-review.md q3-review.pdf --strip-notes
```

The lint is clean, the render log is free of warnings, and the PDF has selectable text
and no notes.

**Bad** — the same request:

```sh
npx @laticent/feybon q3-review.md q3-review.pdf --raster --embed-source
```

The text is no longer selectable, for no reason anyone gave. The Markdown source
rides inside the PDF with every speaker note in it. And nothing was checked.

**Good** — images for a web page:

```sh
npx @laticent/feybon deck.md slides.zip --image-format webp --image-size 1x --no-svg
```

**Bad** — `npx @laticent/feybon deck.md slides.webp`. It is refused, because a loose
`.webp` is not a format. The `.zip` route above is the one that exists.

## Ship checklist

- [ ] The lint is clean (`npx @laticent/feybon lint`, or `review/check.mjs` from the kit).
- [ ] The render printed no `OVERFLOW`, placeholder or palette warning.
- [ ] The output format matches what the recipient will do with it.
- [ ] Anything that leaves the author's hands carries `--strip-notes`.
- [ ] `--embed-source` / `--reopenable` appear only when someone asked for the source or an editable file.
- [ ] You opened the result and looked at it.
- [ ] You told the person which file is the deliverable, and whether the `.html`
      sidecar matters.

## Common mistakes

| Mistake | What happens | Fix |
|---|---|---|
| Naming a format by extension that is not one (`out.webp`, `out.jpg`) | The run is refused | `out.zip --image-format webp` |
| Forgetting that each render writes `<output>.html` | Stray files in the output folder | Expect it, or render `.html` on purpose |
| Sharing a player or PDF without `--strip-notes` | Speaker notes reach the recipient | Add `--strip-notes` to anything you send |
| Adding `--embed-source` to "be helpful" | The whole source, notes included, ships in the PDF | Add it only on request, with `--strip-notes` |
| Passing `-p` to fix a typo in the deck's `palette:` | This render is right; the next one is not | Fix `palette:` in the deck |
| Treating exit 0 as "done" | A clipped slide ships with a "Content clipped" tag | Read the output; fix every `OVERFLOW` |
| Reaching for `--raster` or `--paper` by default | Text stops being selectable | Use them only for a viewer that needs it, or for paper |
| Expecting a web image to load | It renders as a placeholder | `--allow-remote`, or a local copy |
| Passing a value to a boolean switch (`--print true`) | `true` is read as a palette name and the run fails | Boolean switches take no value |
| Rendering a batch with no failure report | A failure scrolls past unseen | `-q`, plus an `echo` on failure, as in the loop above |

## Canonical sources

- `npx @laticent/feybon --help all` — the command's own list, printed from the code that
  parses it. When this skill and the help disagree, the help wins.
- The docs site: **Using the command line** (`/guides/cli/`) and **CLI
  reference** (`/reference/cli/`).
<!-- repo-only -->
- `engineering/pipeline.md` — how the render pipeline works inside.
<!-- /repo-only -->
- `npx @laticent/feybon layouts docs registers` — the front-matter keys that match the flags.
- The `deck` skill — writing the deck this skill renders.
