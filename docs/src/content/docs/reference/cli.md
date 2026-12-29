---
title: CLI reference
description: Every command, flag, environment variable and exit code of the feybon command line.
---

Every option the `feybon` command accepts. To learn the command through
worked tasks, start with [Using the command line](/guides/cli/). In the
terminal, `--help` prints one screen (the formats and the common options) and
`--help all` prints every option, the same list as this page:

```sh
npx @laticent/feybon --help
npx @laticent/feybon --help all
```

The command is `feybon`; the package is `@laticent/feybon`. Inside your project, each
`npx @laticent/feybon` below runs the copy you installed. Outside a project, npx fetches
the package first (once it is published).

`fey` is the same command, shorter: `fey deck.md deck.pdf`. It exists after a global
install, or inside your `package.json` scripts after a local one. Never run it through
`npx`: the unscoped `fey` package on npm is someone else's.

## Command shapes

```sh wrap hangingIndent=4
npx @laticent/feybon <deck.md> <output> [palette] [options]
npx @laticent/feybon <deck.md> <layouts.css> <output> [palette] [options]
npx @laticent/feybon -o <output> [-p palette] [-c layouts.css] <deck.md>
npx @laticent/feybon packages <command> [options]
npx @laticent/feybon video <deck.md | narrated-export.html> [out.mp4] [options]
npx @laticent/feybon lint <deck.md> [more.md …] [options]
npx @laticent/feybon fmt <deck.md> [more.md …] [options]
npx @laticent/feybon migrate meta <deck.md> [more.md …] [options]
npx @laticent/feybon migrate notes <deck.md> [more.md …] [options]
npx @laticent/feybon layouts [list | skeleton <name> | docs <name>] [options]
npx @laticent/feybon facts <deck.md> [--json] [--lens <id>] [--version <N>]
npx @laticent/feybon css <deck.md> [-o out.css] [--fonts] [--lens <id>]
npx @laticent/feybon completion <bash | zsh | fish | powershell>
npx @laticent/feybon mcp
```

Named flags win over positional arguments when you give both. Flags that take
a value accept `--flag value` and `--flag=value`.

The input is a Markdown deck or a `.feybon` project file from the Studio. The
CLI tells them apart by their bytes, not their names: a zip is read as a
`.feybon`, with the Studio's own checks, and any other binary file is refused.
A `.feybon` brings its photos (as the Library stored them) and its packages,
which are used for that render only and never installed.

## Output formats

The output file's extension picks the format. There is no other way to choose
it.

| Extension | What you get |
|---|---|
| `.pdf` | A vector PDF with selectable text |
| `.pptx` | A PowerPoint, one full-bleed slide image per slide |
| `.odp` | A LibreOffice Impress (OpenDocument) deck, one full-bleed slide image per slide |
| `.png` | One PNG per slide, named `<output>.001.png`, `<output>.002.png`, … |
| `.zip` | An image set: one image per slide, plus thumbnails and chart SVGs. See [Image set](#image-set) |
| `.html` | The rendered HTML as the deliverable, with no PDF. See [HTML output](#html-output) |
| `.feybon` | A project file the Studio opens: the deck, the installed palette and layouts it uses, and its photos. Written without a render. Photos from a `.feybon` input and from an `assets/` folder are carried the way the Studio keeps an original: the location, camera data, text and comments are removed and the pixels are kept, so a photo the Studio made comes out byte for byte. A photo the CLI cannot clean (a HEIC, an AVIF, a damaged file), or an `assets/` link that points outside the deck's folder, is left out and named with the reason |
| no extension | A PDF, plus the HTML sidecar as the deliverable |

For a `.pdf`, `.pptx`, `.odp`, `.png` or `.zip`, the render captures from an
HTML file, `<output>.html`, and then deletes it — it keeps the deck's own raw
HTML and runs it when opened. Pass `--keep-html` (or set `FEYBON_KEEP_HTML=1`)
to keep it. An extensionless output path is the exception: there the `.html` is
the deliverable and stays. Any other extension stops with an error. For
`.webp`, `.jpg` or `.jpeg`, the error also prints the `.zip` command to use
instead.

## General options

| Option | What it does |
|---|---|
| `-h`, `--help` | Print one screen of help (the formats and the common options) and exit |
| `--help all`, `--help=all` | Print every option and exit |
| `-v`, `--version` | Print the version and exit |
| `-o`, `--output <path>` | The output file, instead of the second positional argument |
| `-p`, `--palette <name>` | The palette, instead of the positional one |
| `-c`, `--css <path>` | Replace the bundled `feybon.css` layout sheet. For engine development, not for decks |
| `-q`, `--quiet` | Print errors only |
| `--size <name>` | Render on another canvas, over the deck's `size:` — for example `square`, `portrait`, `story`, `mobile-landscape`, `4K`. With no `--size`, an export keeps the deck's own `size:`; `--size deck` says so explicitly. A 4K deck's PDF, PPTX or ODP is typically 1.6x (PDF) or 2x (PowerPoint) the size of the same deck at HD, so the command says so and `--size hd` makes the smaller file. It prints the finished file's size |
| `--print` | Render in print mode: black ink on white, with textures on chart series. Any format. Same as `color-mode: print` |
| `--allow-remote` | Let the render fetch web images, media and fonts, and let the plain `.html` keep remote scripts, frames and stylesheets. Off by default, so web images show as placeholders and a remote `<script src>`, `<iframe>` or `<link rel=stylesheet>` in the `.html` is refused |
| `--keep-html` | Keep the `<output>.html` sidecar beside a `.pdf`/`.pptx`/`.odp`/`.png`/`.zip` instead of deleting it on success. Also via `FEYBON_KEEP_HTML=1` |
| `--packages <dir>` | Use `<dir>` as the package store for this run |
| `--trust` | With a `.feybon` input, run the code in the layouts and plugins the file carries, for this render only. Nothing is written to the trust store; an installed code package still needs `feybon packages trust` |
| `--disable-plugin <names>` | Switch plugins off for this run, comma-separated (`mermaid,math`) or repeated. The engine and the plugins' bakes both skip them, so the PDF, images and PowerPoint show their source, and a deck's `plugins:` list cannot turn them back on. A `--fluid` or `--player` page shows their source too. An unknown name fails the run |
| `--default-plugins <names>` | Narrow the default plugin set for this run, comma-separated, or `none` (default: every shipped plugin). A plugin outside it loads only when the deck lists it in `plugins:` or a layout the deck uses requires it; one that does not load exports as source on every output. An unknown name fails the run |
| `--overflow-marker <level>` | What a clipped slide shows: `reader` (default, a "Content clipped" tag), `author` (red ring and "Overflows" flag) or `off` |
| `--no-split` | Never paginate an overflowing slide. For measurement rigs that need page N to stay slide N |
| `--fit-pack NAME` | Measured split, on the boxes that split (square, portrait, story, mobile): a slide stays whole when it fits at its box and venue, and one that overflows packs as many items a page as fit, measured. `NAME` is the packer: `greedy`, `balanced` or `knuth-plass`. Without it, the split puts one item on each page. A 16:9 slide is unaffected, and `--no-split` turns it off with the rest of the split |
| `--fit-memory FILE` | With `--fit-pack`: read the last render's split decisions from `FILE` and write this render's back. A slide that was split keeps its pages while they still fit, and goes back to one page only when the whole slide fits with 30% of its room spare, so re-rendering after a small edit does not move items between pages. A missing file is no memory |

## PDF options

| Option | What it does |
|---|---|
| `--present` | Open full screen in Acrobat and most desktop viewers, with a fade between slides. Same as `present: true` |
| `--raster` | Print each page as one full-page image. Most compatible; text is not selectable |
| `--paper <size>` | Fit each slide onto `auto`, `letter`, `legal` or `a4` paper with a 9 mm margin. Text is not selectable |
| `--orientation <o>` | `auto`, `landscape` or `portrait` for `--paper`. On its own, implies `--paper auto` |
| `--embed-source` | Attach the deck's Markdown to the PDF. Includes speaker notes unless you add `--strip-notes` |
| `--reopenable` | Carry the deck inside the `.pdf` or `.pptx` as a `.feybon`, so the Studio's **Import deck…** opens it for editing. The same payload as the Studio's "Re-openable in Feybon" switch. No comments; hidden slides and speaker notes ride along unless you add `--strip-notes`. Photos ride along the way a `.feybon` output carries them, up to 32 MB |
| `--steps` | One page per step of every `_build` or `_focusSteps` slide, each lit or revealed at its step. Every page keeps its slide's page number, and speaker notes and alt text ride on each. Also applies to `.pptx`, `.odp` and images; a `.html` player walks the steps live instead. The Studio's "One page per step" switch |
| `--chrome-pdf` | Print with Chrome's PDF printer instead of Feybon's writer |
| `--keep-vector-images` | Keep SVG images as vectors. By default they become 2x PNG, because some viewers mishandle clipped SVG |
| `--font-embedding WORDS` | How much of each typeface the file carries (this is not CSS; it never changes which font a slide asks for). `exact` cuts to the characters the deck shows, `used` (default for text) keeps the whole face as we ship it (the full Latin range) so edited text never hits a missing glyph, `full` keeps the whole face, `system` embeds nothing and lets the viewer's fonts draw the text. A word ending in `-emoji` sets the emoji font instead (default `exact`): `--font-embedding "used exact-emoji"`. Same words as the `font-embedding:` front-matter line. Replaces `--fonts`, which never shipped in a release and now stops with a message naming this flag. In a PDF, `system` embeds no font file, so words in the engine's faces stay in the page picture (not selectable). `system-emoji` applies in every format: a PDF or picture export draws its emoji with the computer that makes it (a machine with no emoji font draws boxes), while `exact-emoji`, `used-emoji` and `full-emoji` draw the same picture because no emoji font file rides in a PDF. In PowerPoint and LibreOffice files every tier but `system` embeds the whole face, and PowerPoint cannot use the emoji font, so emoji added there use that machine's own |
| `--images WORDS` | Pictures in PDF, `--player`, PPTX and ODP. `optimized` (default) caps a large photo to 2560 px and re-encodes it as JPEG when that saves at least 10-30%; `original` embeds every file as added and keeps PPTX/ODP slides as lossless PNG. A number 1-100 sets the JPEG quality: `--images "optimized 90"`. Same words as the `images:` front-matter line |

## Office options

For `.odp` and `.pptx`.

| Option | What it does |
|---|---|
| `--editable` | Make every paragraph a real text box in the deck's own font, over a picture of the slide with its text removed. Charts, diagrams and equations stay part of the picture. Both files embed the fonts (the `.pptx` as EOT). To view a deck on an iPhone, send the PDF or the plain `.pptx`: iPhone Preview can draw shapes from one slide of an editable file on another |

## HTML output

These change what the `.html` file holds. The PDF, PowerPoint and image bytes
stay the same.

| Option | What the HTML becomes |
|---|---|
| (none) | The rendered slide stack, with only the styles the deck uses: rules no slide matches are left out, after a check that every element looks the same, so the file is smaller and opens faster |
| `--player` | A self-contained, offline player with Present, Read Slides and Read Article views, and the deck source inside for re-import. Same as `player: true` |
| `--read` | The deck as a web article: headings, paragraphs, lists, and charts as figures. Same as `read: true` |
| `--fluid` | A viewer where each slide fills the screen and reflows on a phone. Same as `fluid: true` |
| `--no-player-motion` | Ship still slides in the player even when the deck sets `motion: on`. Same as `player-motion: off` |
| `--player-mode <m>` | Open the player in `light`, `dark` or `system` mode, over the deck's `color-mode:` |
| `--player-consent <origins>` | Let the player load web pictures from these origins (comma-separated, such as `https://images.example.com`), but only after the reader presses **Load pictures** in a banner. Until then each picture is a placeholder, and with JavaScript off it stays one, listed as a link. The site must allow cross-origin reads (CORS); if it does not, the banner says so and lists the links. Off by default |
| `--narrate` | Voice the player with Kokoro, the Studio's on-device voice. Needs the optional voice install (see [`feybon video`](#feybon-video)) |
| `--no-guide` | Leave the Guide (the focus and gestures that follow the narration) out of a narrated player |

`--player-mode`, `--player-consent` and `--narrate` apply to `--player` only; without it, the render
prints a note and ignores them.

When several apply, `--player` wins. Between `--read` and `--fluid`, a flag
beats a front-matter key; with both as flags, or both as keys, `--fluid`
wins. When `--read` loses or `--player` overrides it, the render says so.

## Image set

These apply to `.zip` output only, except `--image-mode`, which also sets the color mode of `.png` output.

| Option | Values | Default |
|---|---|---|
| `--image-format <f>` | `png`, `jpeg`, `webp` | `png` |
| `--image-size <s>` | `max`, `2x`, `1x`, `half` | `max` (2x for HD, 1x for 4K) |
| `--image-quality <n>` | `1`–`100`, for `jpeg` and `webp` | `92` |
| `--image-mode <m>` | `inherit`, `light`, `dark`, `print` — `light` and `dark` render as the deck would with that `color-mode:`; a palette with no dark version stays light | `inherit` |
| `--svg-background <b>` | `inherit`, `light`, `dark`, `print` — the look of each standalone chart SVG | `inherit` |
| `--thumb-width <n>` | Thumbnail width in pixels | `480` |
| `--no-thumbnails` | Leave out the `thumbnails/` folder | |
| `--no-svg` | Leave out the `assets/` folder of chart and diagram SVGs | |

## Reader views

| Option | What it does |
|---|---|
| `--lens ID` | Export one approved reader view and nothing else: the other slides are left out of the file, not hidden. Refuses, and writes nothing, when the view is unknown, staged, unapproved, empty or changed since approval, or when the deck's CSS would make a kept slide look different once the others are gone (it selects slides by position), or when the output is a `.feybon`, which runs no browser for that check. Speaker notes and say lines are removed, as `--strip-notes` and `--strip-say` remove them |
| `--lens-notes` | With `--lens`, keep speaker notes and say lines: the presenter's own copy |
| `--lenses IDS` | With `--player` and a `.html` output: one file holding every approved reader view (`all`) or the ids named, comma-separated, behind a View menu in the player's bar. The full deck is never approved, so it goes only when named (`full,board`). Each view is exported as `--lens` exports it, so each is its own deck and passes the same checks; a view that is not approved and current is left out and named; one that fails stops the file. The file holds every view in it, so anyone who has it can read them all |

## Speaker notes and captions

| Option | What it does |
|---|---|
| `--notes` | Also write the notes to `<output>.notes.txt`, one block per slide |
| `--notes-icon` | Show a clickable note icon on each slide with a note. Notes are embedded but hidden by default |
| `--grid` | Draw the A1–H8 grid over every picture, so a render shows which cell `@callout{for=C3}` names. Every output rendered with it carries the grid (PDF, images, PowerPoint, the player): leave it off for a deck you ship |
| `--strip-notes` | Remove every `@note` and every plain comment from every copy: the HTML, the PDF annotations, the PowerPoint notes pane and any embedded source. `@say`, `@alt` and `@handout` stay. Without it, an export that keeps notes prints a warning saying so |
| `--captions` | Also write WebVTT captions: `<output>.vtt` for the deck and `<output>.NN.vtt` per slide |
| `--strip-say` | Remove the spoken lines you wrote (`<!-- @say{…} -->`), keeping the generated narration. Replaces the retired `--strip-captions` |
| `--no-grace` | Skip the overflow suggestion. When a slide clips, the export normally re-renders it under `claim-quiet` and `claim-hero` and names the smallest that fits; this saves that render. `FEYBON_FIT_GRACE=off` does the same, and the export skips it on its own when `CI` is set to anything but `false` or `0` |

## Palette resolution

The first of these that is set wins:

1. The palette on the command line (`-p`, or the positional argument)
2. The `FEYBON_PALETTE` environment variable
3. The deck's `palette:` front-matter key
4. The default palette, `cuoio`

List the palettes you can name with `npx @laticent/feybon packages list --type palette`.

## `feybon packages`

Palettes, layouts, finishes and motion made in the Studio are packages.

| Command | What it does |
|---|---|
| `packages list [--type <t>]` | List shipped and installed packages. `<t>` is `theme`, `component`, `finish` or `motion` |
| `packages add <file.zip \| folder>` | Check a package, then install it. `--replace` overwrites an installed one. A package with code asks for approval; `--trust` approves it without asking. With no terminal to ask in, it installs unapproved |
| `packages check <file.zip \| folder>` | Check a package without installing it |
| `packages export <type>/<name> [-o file.zip]` | Zip one package, shipped or installed. A shipped layout that carries code cannot be exported |
| `packages remove <type>/<name>` | Remove an installed package |
| `packages trust component/<name> [--yes]` | Approve the code in an installed layout. `--yes` skips the prompt |
| `packages untrust component/<name>` | Withdraw that approval |
| `packages new plugin <name> [--dir <dir>]` | Scaffold a plugin: a manifest, render script, styles, docs and fixtures. In a Feybon checkout it writes `lib/plugins/<name>/`; `--dir <dir>` writes `<dir>/<name>/` instead |

The store is `$FEYBON_HOME/packages`, or `~/.feybon/packages` when
`FEYBON_HOME` is not set. `--packages <dir>` overrides it for one run.

## `feybon lint`

Checks a deck for authoring mistakes without rendering it: a key or class the
engine no longer reads, a layout's slots in the wrong shape, a value no register
knows. Each finding names its slide, the rule, the line and the fix. With
`--fix` it applies every fix it can make by machine, in place, then reports what
is left. That is how a deck written before a rename moves to the new spelling in
one command: `marks: tone ink vivid` becomes `chart-finish: tone ink` and
`color-intensity: vivid`, and `marks-etch` becomes `chart-finish-etch`. Line
endings and a byte-order mark stay as the file had them.

| Option | What it does |
|---|---|
| `--fix` | Apply every machine fix in place, then lint what is left |
| `--rule <id>` | With `--fix`, apply only that rule's fixes (a comma list works). `--fix --rule bold-lead` moves a deck off bold-as-title in one command |
| `--strict` | Exit 1 on a warning too, not only on an error |
| `--json` | Print the findings as JSON |
| `--no-review` | Leave out the advisory presentation suggestions |
| `--fit` | Render each deck and, for every slide that clips, name the smallest `claim` that makes it fit, checked by rendering it again. Advisory: it never changes the exit code |

Exit codes: 0 when there is no error (no warning either, under `--strict`), 1
when there is, 2 for a usage error: no file matched, a named file does not
exist, or an option is unknown. A suggestion never changes the exit code.
The Studio shows the same findings in its editor, and **Fix all** applies the
same fixes.

## `feybon fmt`

Pretty-prints a deck's code blocks, in place: every top-level fenced block a
formatter reads, except one whose `@code{…}` record says `format=off`. Prettier
formats JavaScript, TypeScript, JSON, CSS, SCSS, Less, HTML, Vue, Markdown,
YAML, GraphQL, PHP, XML and Java; ruff formats Python; sql-formatter formats SQL
(PostgreSQL unless the record names another `dialect=`). A record's `width=`
sets the line width, `indent=2|4|tab` the indentation and `quotes=single|double`
the string quote (the deck's `code:` default sets them for every block). A block a formatter cannot parse keeps its text and is
reported. Line endings and a byte-order mark stay as the file had them.

The formatters are optional dependencies: an install without them still renders
every deck, and `feybon fmt` names the package a block needs.

| Option | What it does |
|---|---|
| `--check` | Write nothing; exit 1 when a block would change (for CI) |
| `--stdout` | Print the formatted deck instead of writing it (one file only) |
| `--quiet` | Print no per-block notes |

The Studio formats the same way: **Format code blocks** in the command palette,
and a block whose record says `format` (or a deck with `code: format`) is
formatted when you leave the editor.

## `feybon migrate notes`

Rewrites a deck's notes in the form Feybon reads, in place:

| Before | After |
|---|---|
| `<!-- A plain comment -->` (it was the speaker note) | `<!-- @note{A plain comment} -->` |
| `<!-- say: … -->` | `<!-- @say{…} -->` |
| `<!-- describe: … -->` | `<!-- @alt{…} -->` |
| `<!-- reader: … -->` | `<!-- @handout{…} -->` |
| a record's `note=`, `say=`, `describe=` or `reader=` field | the record without it, then the note's own comment |
| a front-matter `say:` map | each line as `@say` at the end of its slide |

Directives, a record's other fields and anything in code stay as written. Line
endings and a byte-order mark stay as the file had them.

To change only the old keyed comments and the `say:` map, and leave plain comments
as they are, run the linter's fix instead: `feybon lint --fix --rule note-key-retired`,
or the Studio lint card's **Fix all N in this deck**. It writes the same text, one
comment at a time.

| Option | What it does |
|---|---|
| `--check` | Write nothing; exit 1 when a file would change (for CI) |
| `--stdout` | Print the rewritten deck instead of writing it (one file only) |
| `--back` | The reverse, back to the old forms, for a Feybon from before the four asides: `@note` becomes a plain comment, a slide's `@say` asides one `say:` line, `@alt` `describe:` and `@handout` `reader:` |

Run `--back` before you move a deck to a Feybon from before the four asides, with a build that has it. `--back` lists, for review, what that engine reads differently: a plain comment and an `@word{…}` that is no aside (it shows both as speaker notes), and an aside it would read as a directive or a record, which `--back` writes with a `Note:` label.

## `feybon layouts`

The layout catalog, for writing a deck without a clone of the repository.

```sh wrap hangingIndent=4
npx @laticent/feybon layouts [list] [--purpose <p>] [--charts | --no-charts] [--json]
npx @laticent/feybon layouts skeleton <name>
npx @laticent/feybon layouts docs <name>
```

| Command | What it prints |
|---|---|
| `list` (the default) | Every layout, grouped by function, one line each: its name, its capacity and the first sentence of what it is for. Chart kinds are marked `chart`. A `→` at the end of a line names where to go past the hard capacity: another layout, or `split` across slides (`split (auto)`: the engine splits it). Capacity is `axis:sweet/soft/hard`, the count that fits best, starts to crowd and overflows; `*` means it varies by deck size, `—` that it has no count. The same numbers as the layout pick list |
| `skeleton <name>` | The slide to paste into a deck: its `@meta` record and its body, and nothing else on stdout |
| `docs <name>` | The layout's or chart kind's docs, the shipped `<name>.docs.md` unchanged (some are long: `registers` is about 135 KB). `plugin/<name>` prints a plugin's docs (`plugin/mermaid`, `plugin/math`, `plugin/chart-family`); a bare plugin name works when no layout has that name. `base` prints the modifiers every layout takes, and `registers` the front-matter keys |

| Option | What it does |
|---|---|
| `--purpose <p>` | List one purpose only: `anchor`, `statement`, `inventory`, `comparison`, `progression`, `evidence`, `imagery` or `arrangement` |
| `--charts` | List only the chart kinds |
| `--no-charts` | Leave the chart kinds out (give one of the two) |
| `--json` | One record per layout: `name`, `purpose`, `bucket`, `chart`, `capacity`, `escalateTo`, `lead` (what it is for) and `docs`, the path of its docs file in the package |

Exit codes: 0 on success, 1 for a name no layout, plugin or base doc has (it
suggests near names), 2 for a usage error.

## `feybon facts`

Every fact Feybon knows about a deck: its size, color mode, palette, language and lenses; its slide, page and word
counts, written and shown; the layouts it uses; each slide's layout, title, words, media and notes.

```sh wrap hangingIndent=4
npx @laticent/feybon facts <deck.md> [--json] [--lens <id>] [--version <N>]
```

| Option | What it does |
|---|---|
| `--json` | One record: `catalog` and `catalogHash` (which names it can hold), then `deck`, `derived` and `slides` |
| `--lens <id>` | The counts and layouts of one reader lens's slides; the deck facts stay the deck's |
| `--version <N>` | Answer as an older catalog version defines each name. A version this Feybon does not have is refused |

Every answer is one of five states: a value; `absent` (the deck does not set it); `unrecognized` with the raw text (the
deck sets it in a form this version does not know, such as an unknown size); `unknown` with the catalog version (this
version has no such name); or `retired` with the name to ask instead. A fact's name never changes meaning, so a script
that reads `--json` today reads the same answers from a later Feybon. Exit codes: 0 on success, 1 when the deck cannot
be read, 2 for a usage error or a catalog version this Feybon does not have.

## `feybon css`

The exact CSS one deck uses, as a file to ship beside it.

```sh wrap hangingIndent=4
npx @laticent/feybon css <deck.md> [-o out.css] [--fonts] [--lens <id>]
```

It renders the deck the way the `.html` export does and keeps only the rules the deck's own elements match. Before it
keeps the cut, it checks the cut page against the full one, and gives the whole sheet if any style differs. The sheet
carries the deck's palette. A typical deck keeps about 180 of 6,100 rules, about 60 KB.

| Option | What it does |
|---|---|
| `-o <file>` | Write the CSS to a file, and print its size and the rules it kept (default: standard output) |
| `--fonts` | Add the embedded font faces the deck uses |
| `--lens <id>` | The CSS of one approved reader lens. Like `--lens` on an export, it refuses a lens that is unapproved or changed since its approval |

Exit codes: 0 on success, 1 when the render fails or a lens is refused, 2 for a usage error.

## `feybon video`

Renders a narrated deck to an MP4 (H.264 video, AAC audio, a caption track) and
a `.vtt` beside it.

- **`deck.md`** — voiced here with Kokoro, the Studio's on-device voice. Needs
  the optional voice install; the first run downloads its model (about 80 MB)
  once:

  ```sh wrap hangingIndent=4
  npm i --no-save kokoro-js@1.2.1 @breezystack/lamejs@1.2.7
  ```

- **A narrated `.html` export** — one made in the Studio (**Share → Webpage**
  with **Include narration audio**). Nothing is voiced again.

| Option | What it does | Default |
|---|---|---|
| `--mode <m>` | `light`, `dark` or `system`, for a `deck.md` | the deck's `color-mode:` |
| `--size <name>` | The canvas a `deck.md` is laid out on. `mobile-landscape` fills a phone held sideways | the deck's `size:` |
| `--no-guide` | Leave the Guide out of a `deck.md`'s video | Guide on |
| `--no-captions` | Write no caption track and no `.vtt` | captions on |
| `--fps <n>` | Frames per second | `30` |
| `--lead-in <ms>` | Hold on slide 1 before narration starts, when slide 1 is silent | `1000` |
| `--outro <ms>` | Hold on the last slide after narration ends | `1000` |
| `-q`, `--quiet` | No progress output | |

It needs a Chromium that encodes H.264 with WebCodecs, such as Chrome or
Chrome for Testing. Set `CHROME_PATH` to choose one.

## `feybon mcp`

The verb is reserved for an MCP server, which is not available in this version.
`feybon mcp` prints one line saying so, with a link to this section, and exits
`1`. It renders nothing.

To render a deck file named `mcp`, write its path: `feybon ./mcp out.pdf`.

## `feybon completion`

Prints a Tab-completion script for one shell to stdout. It completes the
subcommands, every option above, the closed-set values (palettes, `--size`,
`--paper`, `--orientation`, `--player-mode`, the image-set options,
`--overflow-marker`, plugin names) and installed package names, and leaves
paths to the shell, narrowed by extension.

Install it with the line for your shell:

- **bash**, in `~/.bashrc` (bash 3.2 or newer):

  ```sh wrap hangingIndent=4
  eval "$(feybon completion bash)"
  ```

- **zsh**, in `~/.zshrc`, after `compinit`:

  ```sh wrap hangingIndent=4
  source <(feybon completion zsh)
  ```

- **fish**, once:

  ```sh wrap hangingIndent=4
  mkdir -p ~/.config/fish/completions && feybon completion fish > ~/.config/fish/completions/feybon.fish
  ```

- **PowerShell**, in `$PROFILE`:

  ```powershell wrap hangingIndent=4
  feybon completion powershell | Out-String | Invoke-Expression
  ```

The script calls the installed `lib/cli/complete.js` directly, so a Tab press
costs one Node start (about 50 ms here), not a load of the CLI bundle. If that file
has moved, it falls back to `feybon __complete`, the hidden command that
serves the candidates. cmd.exe has no programmable completion.

## Environment variables

- `FEYBON_PALETTE`: the palette, below the command line and above the deck's `palette:`.
- `FEYBON_OVERFLOW_MARKER`: the standing `--overflow-marker` level (`reader` or `author`; `off` is per render only).
- `FEYBON_KEEP_HTML`: `1` keeps the `<output>.html` sidecar beside a non-HTML export, same as `--keep-html`.
- `FEYBON_CSS_TRIM`: `off` keeps the whole stylesheet in a plain `.html` export, for tools that read or swap the full sheet. It also lays every slide out at once, instead of the first slide first.
- `FEYBON_HOME`: the folder that holds the package store, `<dir>/packages`.
- `CHROME_PATH`: the Chrome or Chromium binary to render with. `PUPPETEER_EXECUTABLE_PATH` wins when both are set.
- `FEYBON_RENDER_WATCHDOG_MS`: how long one render step may take before it is stopped. Default `90000`.

## Exit codes

| Code | Meaning |
|---|---|
| `0` | Success |
| `1` | A usage error, a missing file, a palette named by `-p`, the positional argument or `FEYBON_PALETTE` that doesn't exist, a failed render, or `feybon mcp` |
| `2` | A usage error in `feybon lint`, `fmt`, `migrate` or `layouts`, such as an unknown option or a missing file |

## Helper scripts in the repository

These run from a clone of the repository, not from the installed package.

| Command | What it does |
|---|---|
| `npm run lint:deck -- <deck.md …>` | Check decks for authoring mistakes, with no browser. `--strict`, `--fix`, `--json`. Exits `1` on an error, `2` on a usage error |
| `node tools/new-slide.js <layout>` | Print a working skeleton of a layout. `--list` shows them all. The same skeletons and list as `feybon layouts skeleton` and `feybon layouts` |
| `npm run export:marp -- <deck.md> <out.zip> [palette]` | Write a self-contained bundle that renders with `marp-cli` |
| `npm run new:theme -- <name>` | Start a new palette: `palettes/<name>/<name>.css`, its `<name>-dark.css` twin and their manifests |
