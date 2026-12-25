---
title: Using the command line
description: Render, share and check Feybon decks from a terminal — copy-and-paste recipes for everyday tasks and for the advanced ones.
---

The `feybon` command turns a Markdown deck into a PDF, a PowerPoint, images,
or a web page. This page is a set of recipes: find the task, copy the command,
change the file names. Every flag is listed in the
[CLI reference](/reference/cli/).

The one rule to learn first: **the output file's extension picks the format.**

```sh
npx @laticent/feybon deck.md deck.pdf
```

Change `deck.pdf` to `deck.pptx` and you get a PowerPoint instead. Everything
else is an option you add after the two file names.

## Before you start

You need **Node 22.17 or newer**. Install Feybon into your project:

```sh
npm install @laticent/feybon
```

Or clone the repository, which also gives you the helper scripts in
[Check a deck before you render it](#check-a-deck-before-you-render-it):

```sh
git clone https://github.com/Laticent/lattice.git
cd lattice
npm install
```

Either way, `npm install` downloads the headless Chromium that Feybon renders
with. The render itself needs no network and no account.

Every command on this page runs the copy installed in your project, which is
what `npx @laticent/feybon` finds. Outside a project, use `npx @laticent/feybon` (or
install it globally with `npm install -g @laticent/feybon` and type `feybon`):
the unscoped `feybon` package on npm belongs to someone else, so a bare
`npx @laticent/feybon` in an empty folder downloads that package instead.

Installed, the command also answers to `fey`, for less typing: `fey deck.md deck.pdf`.
The same caution applies, since `fey` on npm is someone else's package too. Type `fey`
after an install, never `npx @laticent/feybon` in a folder without Feybon.

To check it works, ask for the version:

```sh
npx @laticent/feybon --version
```

`npx @laticent/feybon --help` prints one screen: the output formats and the options most
decks need. `npx @laticent/feybon --help all` prints every option, the same list as the
[CLI reference](/reference/cli/).

### Turn on Tab completion

With `feybon` on your `PATH` (a global install, or `npx @laticent/feybon` replaced by a
shell alias), one line makes Tab complete subcommands, every option, the values
an option takes (palettes, `--size` canvases, `--paper` sheets, plugin names)
and the packages you installed:

| Shell | Add this line |
|---|---|
| bash (3.2 or newer) | `eval "$(feybon completion bash)"` in `~/.bashrc` |
| zsh | `source <(feybon completion zsh)` in `~/.zshrc`, after `compinit` |
| fish | run `mkdir -p ~/.config/fish/completions && feybon completion fish > ~/.config/fish/completions/feybon.fish` once |
| PowerShell | `feybon completion powershell \| Out-String \| Invoke-Expression` in your `$PROFILE` |

`feybon completion <shell>` only prints a script; it never edits a file. Paths
still complete as before, narrowed to the files that fit: `.md` for the deck,
the output formats for the output. Open a new shell after you reinstall
Feybon somewhere else, so the script finds the new copy.

## Everyday tasks

### Render a PDF

```sh
npx @laticent/feybon deck.md deck.pdf
```

The PDF keeps real text: you can select it, search it, and copy from it. The
first render of a session takes longer while Chromium starts.

Every format except `.html` also writes an HTML copy beside the output
(`deck.html` here). You can open it in a browser or delete it.

### Render on another canvas

A deck's `size:` sets its canvas. To render one deck on a different canvas
without editing it, pass `--size`. Try `square`, `portrait`, `story`,
`mobile-landscape` or `4K`:

```sh
npx @laticent/feybon deck.md square.pdf --size square
npx @laticent/feybon deck.md story.png --size story
```

### Pick a palette

The deck's front matter usually names its palette (`palette: cuoio`). To render
the same deck in a different palette without editing it, name one on the
command line:

```sh
npx @laticent/feybon deck.md deck.pdf cuoio
```

The same thing with a named flag, which reads better in scripts:

```sh
npx @laticent/feybon deck.md -o deck.pdf -p cuoio
```

To see every palette you can name:

```sh
npx @laticent/feybon packages list --type palette
```

A palette on the command line beats the `FEYBON_PALETTE` environment variable,
which beats the deck's `palette:`. The default is `cuoio`.

### Make a PowerPoint

```sh
npx @laticent/feybon deck.md deck.pptx
```

Each slide becomes one full-bleed image, so the PowerPoint looks exactly like
the PDF. The trade-off is that the text is not editable in PowerPoint.

To edit the text, add `--editable`. Every paragraph becomes a real text box in
the deck's font, over a picture of the slide with the text removed:

```sh
npx @laticent/feybon deck.md deck.pptx --editable
```

Charts, diagrams and equations stay part of the picture. The `.pptx` carries the
deck's fonts, but an app that ignores embedded fonts (LibreOffice, Keynote, Google
Slides) shows the deck's fonts only where they are installed. Without them every
word is measured in a substitute font, so lines run wider or narrower than the
slide's picture, and a small picture set inside a sentence (an icon, a spark or an
avatar) can sit off its words. Install the deck's fonts, or use the picture
`.pptx` or the PDF when the layout must hold exactly.

### Make a LibreOffice deck

```sh
npx @laticent/feybon deck.md deck.odp             # one picture per slide
npx @laticent/feybon deck.md deck.odp --editable  # real text boxes, fonts embedded
```

Feybon writes the `.odp` itself, so you do not need LibreOffice to export. The
editable `.odp` carries the deck's fonts, so it looks the same on any machine
with LibreOffice Impress.

### Export slides as images

One PNG per slide, numbered `deck.001.png`, `deck.002.png`, and so on:

```sh
npx @laticent/feybon deck.md deck.png
```

For JPEG or WebP, or for thumbnails and chart files in one download, ask for a
`.zip` image set:

```sh
npx @laticent/feybon deck.md slides.zip
npx @laticent/feybon deck.md slides.zip --image-format webp --image-size 1x
npx @laticent/feybon deck.md slides.zip --image-format jpeg --image-quality 80 --no-svg
```

By default the zip holds full-size PNGs, a `thumbnails/` folder, and an
`assets/` folder with each chart and diagram as its own SVG. There is no loose
`.jpg` or `.webp` output. Asking for `deck.webp` stops with an error that
names the `.zip` command above.

### Print a handout

Print mode draws the deck in black ink on white, and gives chart series
hatching and dot patterns so they still read in grayscale:

```sh
npx @laticent/feybon deck.md handout.pdf --print
```

To fit each slide onto office paper with a safe margin, add `--paper`. Use
`auto` to let Feybon pick the sheet, or name `letter`, `legal` or `a4`:

```sh
npx @laticent/feybon deck.md handout.pdf --print --paper a4
npx @laticent/feybon deck.md handout.pdf --paper letter --orientation portrait
```

`--paper` pages are images, so the text is no longer selectable.

### Present from a PDF

`--present` marks the PDF to open full screen in Acrobat and most desktop
viewers, with a soft fade between slides. You still advance the slides
yourself:

```sh
npx @laticent/feybon deck.md talk.pdf --present
```

## Sharing a deck

### Send one file that plays anywhere

The player is a single `.html` file with everything inside it. It works
offline, opens with a double-click, and offers three views: Present, Read
Slides and Read Article.

```sh
npx @laticent/feybon deck.md deck.html --player
```

The player's bar reads, left to right: the deck's title, the three views, Speaker
notes, light or dark, and fullscreen. A thin line along the bar's bottom edge fills as
you move through the deck. On a phone the line replaces the "1 / 7" count; tap it to
see "3 of 7" for a moment.

Send the player, not a plain `.html`. A plain `.html` (and the one written
beside every PDF) keeps any `<script>` or `onerror=` in your deck live, so it
runs in whoever opens it, and the CLI warns when a deck has any. The player
drops both.

Your speaker notes travel with the player so that you can present from it. If
you are sending it to someone else, strip them first:

```sh
npx @laticent/feybon deck.md deck.html --player --strip-notes
```

The player shows a deck's motion when the deck turns it on. To ship still
slides in a file you forward, add `--no-player-motion`.

To open the player in a set mode, whatever the deck says, add
`--player-mode light`, `dark` or `system`. To give it a spoken voice-over,
add `--narrate`. It uses the same optional voice install as
[a narrated video](#render-a-narrated-video):

```sh
npx @laticent/feybon deck.md deck.html --player --player-mode dark
npx @laticent/feybon deck.md deck.html --player --narrate --strip-notes
```

A player loads nothing from the web, so a picture from a web address ships as
a placeholder. To let the reader choose, name the sites with
`--player-consent`. The player then shows a banner that names them, and loads
their pictures only when the reader presses **Load pictures**. It asks again
each time the file opens. With JavaScript off nothing loads, and the banner
lists each picture as a link instead:

```sh
npx @laticent/feybon deck.md deck.html --player --player-consent https://images.example.com
```

Only pictures drawn as `<img>` are offered. A web photo that a slide places
as its panel or background (an `image` or `bleed` slide) stays a placeholder, and the run says so. The site must allow pages to read its
pictures from another origin (it sends an `Access-Control-Allow-Origin`
header). If it does not, the banner says the pictures could not be loaded and
lists their links. To put the pictures in the file itself instead, so the reader
is never asked, export with `--allow-remote`: the player then embeds every web
picture it can fetch.

### Publish the deck as an article

`--read` writes the deck as a web article instead of a slide stack: real
headings, paragraphs and lists, with charts and tables as figures. Reader
modes and "summarize this page" tools can read it.

```sh
npx @laticent/feybon deck.md article.html --read
```

### Make the deck readable on a phone

`--fluid` writes a viewer where each slide fills the screen and reflows to
portrait on a phone. Readers swipe between slides.

```sh
npx @laticent/feybon deck.md deck.html --fluid
```

If you pass both `--fluid` and `--player`, `--player` wins.

### Send one reader view as its own file

A reader view hides slides in the Studio and the player, but the file still holds
them. `--lens` exports one view with the other slides left out of the file. The
view must be approved in the Studio's Reader views panel, and unchanged since:

```sh
npx @laticent/feybon deck.md board.pdf --lens brief
```

Speaker notes and say lines stay home; add `--lens-notes` for your own copy. A slide
your CSS picks by its place in the deck (`section:nth-of-type(3)`) keeps that styling in
the view, wherever the view shows it. CSS that picks a slide by its neighbor
(`section + section`) would move onto another slide once slides drop, so the export
refuses and names the page. Select the slide by a class instead. A `.feybon` is the deck itself, not an export, so
`--lens` refuses one: export the view as a PDF, PowerPoint, HTML or images.

### Send one file with every reader view

`--lenses` builds one player that holds every approved view, so each reader picks
their own from the View menu in the player's bar. Name the views, or say `all`:

```sh
npx @laticent/feybon deck.md deck.html --player --lenses all
npx @laticent/feybon deck.md deck.html --player --lenses full,board
```

`all` is every approved view; the full deck goes only when you name it, as in the
second line. A view that is not approved and unchanged is left out and named. Each view
is its own deck, but the file holds them all: send it only to people who may read every
view in it.

### Keep the source inside the PDF

`--embed-source` attaches the deck's Markdown to the PDF. Anyone with the PDF
can re-render the deck. The source includes your speaker notes, so combine it
with `--strip-notes` if the notes are private:

```sh
npx @laticent/feybon deck.md deck.pdf --embed-source
npx @laticent/feybon deck.md deck.pdf --embed-source --strip-notes
```

### Send a PDF or PowerPoint someone can edit

`--reopenable` puts the whole deck inside a `.pdf` or `.pptx` as a `.feybon`
project. Whoever you send it to opens the Studio, picks **Import deck…** in the
deck switcher, and gets the deck back to edit, exactly as you wrote it. It is
the same file the Studio's "Re-openable in Feybon" switch writes, so the two
tools' exports open the same way.

Review comments never go in. Hidden slides do, and so do speaker notes unless
you add `--strip-notes`. A palette or layout you installed with
`feybon packages add` travels with the deck.

The deck travels as written, so its palette is the one in its front matter.
If you pick the export's palette with `-p` instead, the PDF shows that palette but the
deck re-opens in its own, and the CLI warns you. Put `palette: <name>` in the
deck to make the palette travel.

```sh
npx @laticent/feybon deck.md deck.pdf --reopenable --strip-notes
npx @laticent/feybon deck.md deck.pptx --reopenable
```

### Render a Feybon project from the Studio

A `.feybon` file renders like a deck. Pass it where the `.md` would go:

```sh
npx @laticent/feybon deck.feybon deck.pdf
npx @laticent/feybon deck.feybon deck.pptx
```

The CLI reads the file with the same checks the Studio uses when you open one.
The photos the deck names come from the file as the Library stored them, so
`asset:` pictures draw without an `assets/` folder. The export then treats them
like any other picture, so `--images original` keeps them exactly as stored.

The saved palettes, layouts and plugins the file carries are used for this
render only. Nothing is installed into `~/.feybon`, and the packages you did
install still work alongside them. A package the file carries wins over an
installed one of the same name, and the CLI says so. A
layout that runs code still needs your approval: approve it at its exact
code with `feybon packages trust`, or add `--trust` to run the code the file
carries for this one render.

```sh
npx @laticent/feybon deck.feybon deck.pdf --trust
```

The CLI also writes one. Name the output `.feybon` and you get the project file
without a render: the deck, the installed palette and layouts it uses, and its
photos.

```sh
npx @laticent/feybon deck.md deck.feybon
npx @laticent/feybon deck.feybon copy.feybon
```

Photos that came in a `.feybon` go through the same cleaner on the way in, so a
photo the Studio made comes back out exactly as it was, and a camera original
someone packed by hand loses its location. Photos from an
`assets/` folder go the way the Studio keeps an original when you add it to the
Library: a photo straight from a camera can record where it was taken, so that and
the rest of its metadata (camera, text, comments) are removed, and the pixels,
transparency and rotation stay. A photo the CLI cannot clean, such as a HEIC, an
AVIF, a damaged file, or a link that points outside the deck's folder, is left
out and named with the reason; add it to the
Studio's Library instead, which converts it. `--reopenable` follows the same rule
for the copy it puts inside a PDF or PowerPoint, up to 32 MB of photos.

## Notes and captions

A slide carries up to four asides: words that travel with the slide but are not drawn on
it, each named for where it shows up:

```markdown
<!-- @note{Open with the one number that matters.} -->
<!-- @say{Revenue grew eighteen percent, led by Asia-Pacific.} -->
<!-- @alt{Bar chart of revenue by region; Asia-Pacific is the tallest bar.} -->
<!-- @handout{Figures are unaudited until the Q4 close.} -->
```

`@note` is your speaker note, `@say` is what the slide says aloud and in its
captions, `@alt` is the slide's alt text for a screen reader, and `@handout` is
for someone reading the deck alone. A plain `<!-- comment -->` is none of them:
it reaches no export, like a comment in code. A deck written with the old
`say:`, `describe:` or `reader:` comments, or with plain comments as speaker
notes, is rewritten by `npx @laticent/feybon migrate notes deck.md`.

Speaker notes stay in by default, so you can present your own file from any
computer. They ride inside every PDF (hidden), the PowerPoint notes pane, and
the web page and player. Anyone you send the file to can read them, so every
export that keeps notes says so on the console and names `--strip-notes`. Three
switches change what ships:

```sh
# Write the notes to deck.notes.txt as well
npx @laticent/feybon deck.md deck.pdf --notes

# Show a clickable note icon on every slide that has one
npx @laticent/feybon deck.md deck.pdf --notes-icon

# Draw the A1–H8 grid over every picture, to read the cell a callout names (for=C3)
npx @laticent/feybon deck.md draft.pdf --grid

# Remove every @note, and every plain comment, from every copy:
# the PDF, the HTML and any embedded source
npx @laticent/feybon deck.md deck.pdf --strip-notes
```

`--strip-notes` keeps the three public notes: `@say`, `@alt` (the recipient's
accessibility) and `@handout`.

`--captions` writes WebVTT read-along captions: one `deck.vtt` for the whole
deck, plus one `deck.01.vtt` per slide. Each slide reads its own content
unless you wrote an `@say` for it.

```sh
npx @laticent/feybon deck.md deck.pdf --captions
```

`--strip-say` removes the `@say` lines you wrote yourself and keeps the
generated narration. It does not touch any other note, and `--strip-notes`
does not touch `@say` lines.

## Check a deck before you render it

The lint and overflow commands below run from a clone of the repository;
`feybon layouts` runs anywhere Feybon is installed.

### Lint the deck

The linter finds authoring mistakes in about a second, with no browser. Each
finding names the slide, says what will go wrong, and shows the fix.

```sh
npm run lint:deck -- deck.md
```

The options, one per line:

```sh
npm run lint:deck -- 'decks/*.md'          # every deck matching a glob (keep the quotes)
npm run lint:deck -- --strict deck.md      # warnings fail too
npm run lint:deck -- --fix deck.md         # apply every automatic fix, in place
npm run lint:deck -- --fix --rule bold-lead deck.md   # apply only one rule's fixes
npm run lint:deck -- --json deck.md        # machine-readable, for scripts and agents
```

The linter exits with `1` when it finds an error (or any finding, with
`--strict`), so it can guard a CI job or a commit hook.

### Start a slide from a skeleton

`feybon layouts` lists every layout, grouped by what it is for, with how many
items each holds; `--charts` lists only the chart kinds. `skeleton` prints a
working slide of any layout, ready to paste into a deck, and `docs` prints its
full guide: when to use it, its slots and its variants. `docs` also prints a
plugin's guide, such as `plugin/mermaid`.

```sh
npx @laticent/feybon layouts
npx @laticent/feybon layouts --charts
npx @laticent/feybon layouts skeleton kpi
npx @laticent/feybon layouts docs kpi
npx @laticent/feybon layouts docs plugin/mermaid
```

The skeleton starts at the layout comment, so add a `---` line before it when
you append it to a deck:

```sh wrap hangingIndent=4
{ printf '\n---\n\n'; npx @laticent/feybon layouts skeleton kpi; } >> deck.md
```

In a clone of the repository, `node tools/new-slide.js kpi` prints the same.

### Find overflow while you write

A slide with more content than fits is clipped, and the render prints an
`OVERFLOW` warning that names the page. To see the problem marked on the page
itself, render a proof with the author marker:

```sh
npx @laticent/feybon deck.md proof.pdf --overflow-marker author
```

The marker draws a red ring and an "Overflows" flag on each clipped slide.
The default, `reader`, draws a calm "Content clipped" tag instead, and `off`
draws nothing. The terminal warning prints at every level.

To make `author` your standing default, set `FEYBON_OVERFLOW_MARKER=author`
in your shell.

## Advanced tasks

### Render every deck in a folder

The command renders one deck at a time, so loop in the shell. `-q` keeps the
output to errors only, and Feybon creates the `out/` folder if it is missing:

```sh
for f in decks/*.md; do
  npx @laticent/feybon "$f" "out/$(basename "${f%.md}").pdf" -q || echo "FAILED: $f"
done
```

### Render one deck in several palettes

```sh
for p in indaco cuoio ardesia; do
  npx @laticent/feybon deck.md "out/deck-$p.pdf" -p "$p" -q
done
```

### Use a palette for a whole session

Set `FEYBON_PALETTE` once and every render in that shell uses it:

```sh
export FEYBON_PALETTE=cuoio
npx @laticent/feybon deck.md deck.pdf
```

### Install a palette or layout made in the Studio

Palettes, layouts, finishes and motion made in the Studio are **packages**.
Install one once, and any deck can name it:

```sh
npx @laticent/feybon packages check brand.zip   # test the package without installing it
npx @laticent/feybon packages add brand.zip     # install it
npx @laticent/feybon packages list              # everything shipped and installed
```

A palette named after a shipped one installs under a new name, and `add` tells
you which. A package that carries code asks you to approve it during `add`;
`--trust` approves it without asking. Replace an installed package with `--replace`, and remove one by
type and name:

```sh
npx @laticent/feybon packages add brand.zip --replace
npx @laticent/feybon packages remove palette/brand
```

To share a package, export it to a zip. This works for shipped packages too:

```sh
npx @laticent/feybon packages export palette/brand -o brand.zip
```

Feybon ships a small motion library: `npx @laticent/feybon packages list --type motion`
names the scenes. A deck never names a motion package. The Studio's Library
lists the shipped scenes on its Motion tab, and Insert copies one into the deck,
so the deck still renders on a machine without it.

Packages live in `~/.feybon/packages`. Set `FEYBON_HOME` to move the store,
or pass `--packages <folder>` to use a different store for one run, renders
included:

```sh
npx @laticent/feybon deck.md deck.pdf --packages ./team-packages
```

### Approve a layout that runs code

Some layouts carry code. Feybon runs that code only after you approve
it, in a browser with no network. A deck that uses an unapproved layout
stops with the layout's name and the command to approve it:

```sh
npx @laticent/feybon packages trust component/org-chart     # show the code, then ask
npx @laticent/feybon packages trust component/org-chart --yes
npx @laticent/feybon packages untrust component/org-chart
```

If the code changes, Feybon asks again. Run without a terminal, `packages add`
cannot ask, so it installs the package unapproved; approve it afterward with
`trust`.

When Chromium's OS sandbox is off for that code, the approval prompt says so,
with the reason and the fix, and every render repeats that it is off. If
Feybon runs as root, as it often does in a container, the fix is to set
`CHROME_PATH` to a Chromium that an unprivileged user can run. On Ubuntu 23.10
and later, AppArmor stops the sandbox of a browser it has no profile for, such
as the Chrome that puppeteer downloads, even for an ordinary user. There the
fix is an AppArmor profile that lets the browser create user namespaces, or
setting the `kernel.apparmor_restrict_unprivileged_userns` sysctl to 0. Inside a
Docker container, Docker's default seccomp profile is what blocks the sandbox,
whatever the host's AppArmor says: start the container with a seccomp profile
that allows user namespaces.

To write a layout that carries code, see
[Writing a code package](/guides/code-packages/).

### Start a plugin

In a clone of the repository, `packages new plugin` scaffolds a plugin in
`lib/plugins/<name>/`: a manifest, a render script, styles, docs and test
fixtures. Then rebuild and run the plugin tests, as the command tells you:

```sh
npx @laticent/feybon packages new plugin demo-plot
npm run build
npm run test:plugins
```

To write it somewhere else for review, add `--dir`. The plugin lands in
`<dir>/<name>/`:

```sh
npx @laticent/feybon packages new plugin demo-plot --dir ./review
```

### Render a narrated video

`feybon video` turns a deck into an MP4 with a spoken voice-over and a caption
track, plus a `.vtt` caption file beside it. It voices the deck with Kokoro, the
same on-device voice the Studio uses, so you need no account and no key.

The voice is an optional install. The first video also downloads the voice
model once (about 80 MB):

```sh
npm i --no-save kokoro-js@1.2.1 @breezystack/lamejs@1.2.7
```

Then render:

```sh
npx @laticent/feybon video deck.md talk.mp4
npx @laticent/feybon video deck.md talk.mp4 --mode dark --fps 60
npx @laticent/feybon video deck.md phone.mp4 --size mobile-landscape   # fills a phone held sideways
npx @laticent/feybon video deck.md talk.mp4 --no-guide --no-captions
```

By default the video follows the narration with the Guide, the focus and
gestures you see in Present mode. `--no-guide` leaves them out.

Already have a narrated export from the Studio (**Share → Webpage**, with
**Include narration audio** turned on)? Pass the `.html` instead, and nothing
is voiced again:

```sh
npx @laticent/feybon video talk.html talk.mp4 --lead-in 2000 --outro 3000
```

Video needs a Chrome that can encode H.264, such as Chrome for Testing. Point
`CHROME_PATH` at it if Feybon picks the wrong browser.

### Check a deck, and move it to new spellings

`feybon lint` checks a deck without rendering it, and `--fix` rewrites what it
can, in place. Run it after an upgrade that renames a key or a class:

```sh
npx @laticent/feybon lint deck.md
npx @laticent/feybon lint --fix deck.md
```

Each finding names the slide, the rule and the fix. The exit code is 1 when an
error is left, so it also works as a check in CI (`--strict` fails on warnings
too).

### Format the code in a deck

`feybon fmt` pretty-prints a deck's fenced code blocks in place, with
Prettier, ruff (Python) or sql-formatter (SQL), whichever reads the block's
language:

```sh
npx @laticent/feybon fmt deck.md
npx @laticent/feybon fmt deck.md --check    # exit 1 if a block would change, for CI
```

A block whose `@code{…}` record says `format=off` keeps its text, and
`width=48` in a record sets that block's line width. The formatters are
optional dependencies; if one is missing, `feybon fmt` names the package to
install.

### Allow web images

By default a render stays off the network. An image or font from a web
address shows as a placeholder, and the run tells you how many it left out.
To fetch them:

```sh
npx @laticent/feybon deck.md deck.pdf --allow-remote
```

Fetching an image tells its server that someone opened the deck. Local files
and the bundled fonts, diagrams and math always work offline.

### When a PDF viewer shows something wrong

Feybon writes the PDF itself: one photo of each slide's background, with the
words, charts and links drawn on top as real text and shapes. If a viewer
still gets something wrong, try these one at a time:

```sh
# One full-page image per slide. The most compatible, but the text is not selectable.
npx @laticent/feybon deck.md deck.pdf --raster

# Print with Chrome's own PDF printer instead of Feybon's writer
npx @laticent/feybon deck.md deck.pdf --chrome-pdf

# Keep SVG images as vectors (they are converted to 2x PNG by default)
npx @laticent/feybon deck.md deck.pdf --keep-vector-images
```

### A very large deck times out

Each render step has a 90-second watchdog. On slow hardware with a very large
deck, raise it:

```sh
FEYBON_RENDER_WATCHDOG_MS=300000 npx @laticent/feybon deck.md deck.pdf
```

### Hand a deck to someone who uses Marp

From a clone, `export:marp` writes a self-contained bundle that renders with
the recipient's own `marp-cli`. It bakes the page splits into the Markdown and
includes the palettes, fonts and assets:

```sh
npm run export:marp -- deck.md deck-marp.zip
npm run export:marp -- deck.md deck-marp.zip cuoio
```

The export does not render, so it cannot find overflow. Render a PDF first to
check.

## When something goes wrong

| What you see | What to do |
|---|---|
| `error: palette not found: brand` | Check the spelling against `npx @laticent/feybon packages list --type palette`, or install the theme with `packages add` |
| `error: unsupported output extension` | Use `.pdf`, `.pptx`, `.odp`, `.png`, `.zip` or `.html`. For JPEG or WebP, use a `.zip` with `--image-format` |
| `error: unknown option` | Check the flag in the [CLI reference](/reference/cli/). Flags that take a value accept `--flag value` and `--flag=value` |
| The render says it cannot find a browser | Set `CHROME_PATH` to a Chrome or Chromium on your machine |
| Installing Feybon fails to download Chrome behind a company proxy | Install `proxy-agent` next to Feybon (`npm install proxy-agent`) so the download uses your `HTTPS_PROXY`, or install with `PUPPETEER_SKIP_DOWNLOAD=1` and set `CHROME_PATH` to a Chrome you already have |
| A web image shows as a placeholder | Add `--allow-remote` |
| `OVERFLOW — 1 slide exceed the frame` | The slide holds more than fits. Render with `--overflow-marker author` to see it, then cut or split the content |

## What to read next

- [CLI reference](/reference/cli/) — every flag, variable and exit code.
- [Deck settings](/guides/deck-settings/) — the front-matter keys, including
  `player:`, `read:`, `fluid:` and `present:`, which do the same job as the
  flags on this page.
- [Palettes](/guides/themes/) — the palettes you can name with `-p`.
