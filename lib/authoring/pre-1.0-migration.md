# Pre-1.0 migration rules — to be removed

These lint rules catch forms that Lattice read before 1.0: renamed and retired deck keys, old
directive comments, old note keys, Marp's `![bg]` picture keywords and the old chart spellings.
Most can autofix (`lattice lint --fix`, `lattice migrate meta`, `lattice migrate notes`).

**They are not part of any spec.** The specs in `spec/` describe Lattice 1.0 only. These rules are
the owner's private backstop for decks written before 1.0, and the owner will remove them, with
this file, after the 1.0 release (owner, 2026-12-04, on #3449: "clean break with linting
backstop for me. i will eventually remove the linting and fixing after 1.0 release").

`test/unit/authoring/diagnostics-registry.test.js` reads this file beside `spec/diagnostics.md` §3:
every rule ID the code emits has one row, in one of the two. A new rule for a 1.0 form goes in the
spec. A rule ID listed here must never appear in a spec (the same test checks).

## Slide structure

| Rule ID | Severity | Autofix | What it catches |
|---|---|---|---|
| `agenda-retired-style` | warning | ✓ | An `agenda` slide naming the retired `rail` or `cards` style; it renders as the default contents style. The fix rewrites `rail` to `circles` and removes `cards`. |
| `collage-bg` | warning | — | A `collage` that writes a photo as Marp's retired `![bg](…)`, which draws an ordinary picture; a collage lists inline photos one per bullet. |
| `tag-alias` | info | — | `banner-tag`, the old name for `card-tag-band`. |

## Inline notation

| Rule ID | Severity | Autofix | What it catches |
|---|---|---|---|
| `callout-spelling` | info | — | A `@legend{…}` span that pins a mark: a callout written the way it was before callouts had a plugin of their own. It still draws; `@callout{…}` is the spelling now. |
| `bare-row-pill` | warning | — | A bare code span where a component used to draw a pill from one (cards, kpi, actors, a register, a roadmap header and the others): it is plain inline code now, and the pills plugin's `{…}` draws the pill. |
| `image-marp-keyword` | warning | ✓ | A Marp alt-text keyword line (`![bg left](x)`, `![bg](x)`): retired (media note §8 decision 2). The fix writes Markdown's picture, `![title](x)` (the record's shortcut, which the slide places), and moves the placement to the slide: `left` becomes `mirror` on an `image` slide, and on any other slide the slide gains `bleed`. Keywords that were never drawn (a share, the filters) are named and dropped. |

## Front matter

| Rule ID | Severity | Autofix | What it catches |
|---|---|---|---|
| `key-renamed` | error | ✓ | A deck key renamed with no alias, one row per rename in `KEY_RENAMES` (lib/authoring/lint-core.js): `paginate:` → `pagination:`, `fonts:` → `font-embedding:`, `guards:` → `fit:` (`strict` becomes `trim`; any other value, the default, drops the line), `cover:` → `cover-layout:`, and `logo-finish:`, whose words fold into `logo:` after the file (when `logo:` is set, the fix first adds the words its axes lack, then deletes the old line). The engine reads only the new key. The fix renames the key and keeps the value; when the deck also sets the new key and it decides, it deletes the old line; when the new key is there but decides nothing (empty, a comment, or for `font-embedding:` no tier), there is no fix, because either edit would lose the words. |
| `image-card-renamed` | error / warning / info | ✓ | An image card's old per-slide class. `card-*` (`card-soft`, `card-o65`, `card-sm`, `card-regular`, `card-float`) and `ink-light` / `ink-dark` are an error on any slide; `band` is an error on any `image` slide, and `at-*` is one on an `image` slide with no `tint-corner` or `tint-edge` (the slide's own or the deck's `class:`). Each names its `image-card-<word>` class, and the fix rewrites it. Beside a tint, `at-*` still places the tint but no longer moves the card: a warning on a `full-bleed` or `statement` slide, info on one that names no composition, whose fix adds the card's word next to it (`at-tr image-card-top-right`); with two `at-*` words the finding carries no fix, because the stylesheet, not the author, picked the card's corner. `compact` on an `image` slide without `image-card-compact` still tightens the slide's spacing but no longer the card: a warning on a slide that names `full-bleed` or `statement`, info on one that names no composition (the engine picks it from the photo, which lint cannot see), and nothing on `clean`, `split` or `gallery`, which have no card. The fix adds `image-card-compact` so the slide renders as before. |
| `marks-split` | error | ✓ | The old `marks:` key, which split into `chart-finish:` (finish and tone's source) and `color-intensity:` (muted, vivid); the engine reads neither from it. The fix writes the new lines in its place, leaving out an intensity the deck already sets with `color-intensity:`. A deck that also sets the old `chart-finish:` rendered `marks:` before the split, so the fix first deletes that line and then splits `marks:`. A `marks:` written as a YAML block list has no fix. Also an intensity word under `chart-finish:` (the spelling before #2887), which sets nothing; the fix moves it to `color-intensity:`, or drops it when that key already decides. An old `marks-*` or `chart-finish-muted` / `-vivid` slide class is an `unknown-class` error whose fix writes the new class. |
| `retired-backdrop-key` | warning | — | The retired multi-line `backdrop:` block, which is no longer read. |
| `retired-spectrum-key` | error | ✓ | `spectrum-edge:`, `spectrum-card:`, `spectrum-card-edge:`, `spectrum-trim:` or `spectrum: on`, which no longer render (LFM-1.0 §4.2). The fix moves each word onto `spectrum:`, `card-spectrum:` or `trim-spectrum:` (`auto` and the trim's `on`, which copied the slide edge, become the style the deck was showing; the trim's `off` / `restrained` become `quiet` / `mono`) and deletes the old keys. |
| `retired-logo-key` | warning | ✓ | `logo-style:`, `logo-on:`, `logo-x:`, `logo-y:` or `logo-scale:`, which no longer render. The fix folds them into the `logo:` line after the file (`title`, a size word, the nearest of six placements, `brand plate`) and deletes them. |
| `retired-form-key` | warning | — | `form: off`, which no longer works; slides now show the title band and progress bar. |
| `retired-form-token` | warning | — | The retired `no-form` class token. |
| `retired-token` | error | ✓ | A token THEME 1.0 renamed (crosswalk `PAIRS_1_0`, the print band included), declared or read in a deck's CSS (the front matter's `style:`, a `<style>` body, a `style` attribute) or in a theme file; the old name paints nothing. The fix writes the new name. Only CSS is read, through the CSS tokenizer: prose, backticks, comments, strings and fenced code are never reported or rewritten, and an older Lattice name (`--dark-bg`) is left alone as the author's own token. `lattice lint --fix theme.css` runs this rule, `dropped-token` and `on-mark-split` alone on a theme file. |
| `dropped-token` | warning | — | A token THEME 1.0 dropped with no successor (`--bg-warm-mid`, the `--scheme-dark-*` inputs, the old `--seq-50`…`--seq-900` stops and their poles, the heatmap's `--heatmap-stepN` pairs; crosswalk `DROPPED_1_0`), declared or read in a deck's CSS or a theme file. The engine no longer sets it, so a read paints nothing unless the CSS declares it; there is nothing to rename it to. |
| `on-mark-split` | warning | ✓ | A `--on-mark` declaration in a theme or deck that declares `--on-cat` nowhere. Since THEME 1.0 `--on-mark` inks the status solids and `--on-cat` the category solids, so setting `--on-mark` alone no longer moves the category ink. The fix declares `--on-cat` beside it at the same value; a file that declares `--on-cat` anywhere is never reported or changed. |
| `autosplit-retired` | error / suggestion | — | `autosplit:`, which no longer controls splitting. An error for `off` at a size that splits anyway; otherwise a suggestion (the line is stale). |
| `pagination-unsupported-value` | suggestion | — | `pagination: skip` or `pagination: hold` in front matter, Marp values Lattice treats as `false`. |
| `pagination-comment-retired` | warning | ✓ | A `paginate:` or `pagination:` slide comment (with or without `_`), which does nothing: front matter, the `no-pagination` / `with-pagination` classes and the component manifest set page numbers. Autofixable only where deleting it changes nothing. |
| `stray-overflow-marker` | warning | — | `overflow-marker:` in the deck; it is an export setting, so the line does nothing. |

## Speaker notes and terms

| Rule ID | Severity | Autofix | What it catches |
|---|---|---|---|
| `note-key-retired` | error / warning | — | An old note key, which the engine no longer reads, so the line reaches nothing: a `say:` or `caption:` comment (now `@say`), a `describe:` comment (now `@alt`), a `reader:` comment (now `@handout`), or a front-matter `say:` / `captions:` map (each line now `@say` on its slide), all errors; a lowercase `note:` comment (now `@note`) is a warning, because it is also how an author opens a comment to themselves. `lattice migrate notes` rewrites a deck. |
| `plain-comment-notes` | info | ✓ | A deck with no named note and two or more plain comments: the shape of an LFM 1.x deck whose plain comments were its speaker notes, which now exports with none. The fix runs the notes migration over the whole deck (`lattice migrate notes`), turning each plain comment into `@note`. |
| `terms-key-renamed` | error | ✓ | An `acronyms:` or `lexicon:` block, the two retired names for `terms:`, which the engine no longer reads. The fix moves the entries under `terms:` (joining the deck's `terms:` block when it has one) and writes each plain `acronyms:` value as `{ expansion: … }`. It is refused where the move would change what the deck says: a term `terms:` already sets, an entry the old reader skipped, or an old key written inline or twice. |

## Charts: gantt, journey and quadrant

| Rule ID | Severity | Autofix | What it catches |
|---|---|---|---|
| `gantt-retired-delimiter` | error | ✓ | A gantt span using a retired delimiter; the only delimiter is `..`. Autofixes. |
| `journey-actor-shortcut` | warning | ✓ | A journey actor in the retired `@sales` shortcut, which renders as code and drops the actor. Autofixes to `{who=sales}`. |
| `quadrant-retired-axis` | error | ✓ | The retired quadrant axis format. Autofixes to the bracketed list. |

## Charts: state chart

| Rule ID | Severity | Autofix | What it catches |
|---|---|---|---|
| `state-chart-v1-transition` | warning | — | The retired v1 state-chart transition or self-loop form. |
| `state-chart-v1-tint` | warning | — | The retired v1 `:::token` tint, which is read as part of the name. |

## Slide metadata comments

| Rule ID | Severity | Autofix | What it catches |
|---|---|---|---|
| `meta-opener-bare` | error | ✓ | A bare record (`<!-- {layout=cards} -->`), or a bare `<!--` with the record on the next line: a plain comment that sets nothing. The fix (on the one-line form) writes `@meta` before the `{` with the rest of the deck's migration. |
| `legacy-directive-comment` | error | ✓ | An old setting comment (`<!-- _class: x -->`, a pane marker such as `<!-- _pane: bar -->` or `<!-- panes: 60/40 -->`, the bare marker `<!-- stress-slide -->`), on every deck. The engine reads none of them, so the slide renders its default. The fix rewrites every old comment in the deck as a `<!-- @meta{…} -->` record, the same text `lattice migrate meta` writes. |
