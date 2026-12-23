# Gotchas — VS Code / marp-vscode

One topic of the gotchas. Find a symptom in the generated index, `dist/engineering/gotchas.md`;
this file is the detail. Entry shape and the rule for adding one are in the [guide](../gotchas.md).

## The VS Code Marp preview runs marp-core directly, without Lattice's markdown-it plugins

- **Symptom:** Lattice's authoring plugins (e.g., `splitPanelCounter`,
  `verdictGridBadges`, `deckClassPropagate`) work in the owned engine
  and the lattice pipeline but never fire in the VS Code Marp
  preview.
- **Cause:** marp-vscode 3.5.1 has no `markdown.marp.engine` setting.
  It loads palettes via `markdown.marp.themes` but uses the bare Marp
  Core engine for rendering. There is no extension point for engine
  plugins from the workspace, so the preview never runs Lattice's
  `lib/integrations/markdown-it/plugins.js`.
- **Mitigation:** Behaviors that need to fire in VS Code preview must
  be mirrored as DOM transforms in
  [lattice-runtime.js](../dist/lattice-runtime.js) (loaded into the
  preview via `<script src="../lattice-runtime.js">` at the end of
  every deck). Maintained as a separate code path; see the
  comments above each `transform*()` function.
- **Triggered by:** Any deck opened in VS Code Marp preview.
- **Removable when:** marp-vscode adds engine config support.
- **Commits:** Original `lattice-runtime.js` design.

## Known preview gaps — transforms shipped without a `lattice-runtime.js` mirror

Since `engineering/workflow.md`'s Two-renderer rule was demoted to opt-in
(2026-07-09, `engineering/decisions/2026-07-09-marp-legacy-audit.md` §5(a)),
a new transform is not required to get a `lattice-runtime.js` DOM mirror —
only add one when an author actually needs it to look right in the VS Code
preview. Nothing automated catches the case where a mirror *would* have been
worth adding and nobody did it, so this register is the discipline-only
substitute: **when you ship a transform engine-only and know it won't render
correctly (or will render differently) in the VS Code preview, add one line
below.** Nothing enforces this — an empty table means either "no known gaps"
or "nobody's logged one," and there's no way to tell which from the table
alone. Don't read empty as reassurance — **and don't wait for a calendar,
because there isn't one.** This paragraph used to say "the real backstop is the
calendar … a fixed 90-day mark"; that was already stale when written. The
90-day/5-row trigger lives inside a `<details>` block the audit marked
"superseded 2026-07-10," and the decision above it retires the timer explicitly
("not as a live plan … **not on a timer**"). Revisiting marp-vscode is
condition-driven — the preview genuinely stops working, or Studio/Playground
readiness becomes a live question on its own merits. So this list has **no**
backstop behind it: a gap nobody logs is a gap nobody knows about. Corrected
2026-08-02 (`engineering/decisions/2026-08-02-marp-reference-register.md` §5).

| Transform | Symptom on a Marp-rendered surface | Added |
|---|---|---|
| whatever `lib/export/marp-fidelity.js` lists as `unmirrored` | The constructs a Marp render genuinely does not reproduce. (Math is no longer one: the export typesets it with KaTeX, `lib/export/marp-bundle-math.js`.) Each is built while the deck is PARSED — earlier than any Marp tool lets a plugin in — so a browser runtime cannot cover for it. **This row deliberately names no list.** It carried one for a day and was wrong within a day: it said five-plus-math while the ledger shipped seven (the imagery `![bg]` gap was found after the row was written), and then imagery was CLOSED by baking the lift, taking it back to six. The ledger is the list: `lib/export/marp-fidelity.js` is the ledger, `test/unit/core/marp-fidelity.test.js` fails when a new markdown-it plugin is added without a coverage verdict, and the generated bundle README prints the gaps from the same rows — so what a recipient is told cannot drift from what the repo knows. | 2026-07-29 |

**Deck-wide front-matter registers: row retired 2026-07-29.** `color-mode:` / `class:` /
`logo:` / `meta:` (and the whole finish / mode / claim / spectrum family) used to be
absent from an exported PDF, because the runtime recovered them by FETCHING the
source `.md` and `fetch` cannot read a `file://` URL — which is how both marp-cli
and a recipient double-clicking the HTML load the deck. The export now BAKES the
front matter into the document (`lib/core/deck-front-matter.js`) and the runtime
reads it from the DOM. Measured on a `file://` open with default Chrome flags:
**0 → 10 of 10** sections carrying the deck's color mode.

**Three rows retired 2026-07-29 (#1256)**, all closed by adding the mirror
rather than by dropping the transform: `matrixGridCells` (cells rendered as raw
`[x]`/`[-]`/`[ ]` text; now the shared kernel `lib/core/matrix-grid-cells.js`,
run on both paths) and `premise` (the claim never grouped, so the ledger
collapsed; now `lib/core/premise.js` `applyToDom`), plus the auto-glossary (its
generated slide was missing from the export outright; now baked at source like
splits, with `lib/core/glossary-slide.js` mirroring its table + range pill). All
were found by rendering a real deck through the export rather than by anyone
logging them here — which is the standing caveat above, demonstrated.

**Read this register with the CSP entry below in mind.** A mirror makes a
transform work on the *runtime* route — the exported HTML, `npm run pdf`,
`npm run html`. The marp-vscode PREVIEW pane is believed to execute no scripts,
in which case a mirror does not make anything appear there. **Status of this claim: SETTLED 2026-09-06 — it holds at the DEFAULT preview security level and not otherwise.** Measured against a real VS Code (see the entry below): the deck's `<script>` tags carry no CSP nonce, so at the default they never run and the register is right; set the level to Disable and they all run and it is wrong. The 2026-07-29 field report describing structural layouts rendering in the preview is reconciled by that — it was a Disable preview. The safe advice is unchanged, and now for a stated reason: the default is Strict and you cannot assume a reader has changed it, so render the bundle for anything you need to trust. An empty table
means "no gap logged for the runtime route", never "the preview is complete.

- **Removable when:** never fully — it's a living list, not a one-time
  migration. Individual rows retire if the underlying transform is dropped
  or a mirror is later added for it.

## An Export-to-Marp bundle's equations lose their layout in Restricted Mode

- **Symptom:** In an untrusted folder, a bundle's fractions and superscripts collapse onto one line,
  and a square root or stretchy arrow prints as escaped `<svg…` text.
- **Cause:** The bundle's math is typeset at export (KaTeX markup, `lib/export/marp-bundle-math.js`),
  and its `.vscode/settings.json` turns the extension's own math off. `markdown.marp.html` is a restricted
  setting and `mathTypesetting` is not, so in Restricted Mode the math stays off while the HTML
  filter strips each equation's `style` and its `<svg>`.
- **Mitigation:** Trust the folder, or render with `npm run pdf`. The bundle README says so.
- **Triggered by:** Opening a bundle with math in VS Code without granting workspace trust.
- **Removable when:** never: turning the extension's MathJax back on is the injection surface the
  bake closes (`engineering/decisions/2026-08-17-theme-css-is-a-preview-sink.md` § 15).

## `git worktree` doesn't share `node_modules`

- **Symptom:** Inspecting a historical commit via
  `git worktree add ../inspect <sha>` and opening the deck in
  preview, mermaid never renders. The same commit checked out in
  the main directory works fine.
- **Cause:** Worktrees share `.git` but not working files. `node_modules/`
  isn't tracked, so the worktree has no installed deps. The script
  tag `<script src="../node_modules/mermaid/...">` 404s.
- **Mitigation:** Mermaid is vendored and committed: the Mermaid
  plugin owns the copy, `lib/plugins/mermaid/vendor/mermaid.min.js`
  (it was `mermaid-v11-min.js` at the repo root until 2026-10-06). A
  deck in the tree loads it by its relative path (the diagram gallery:
  `../../../../lib/plugins/mermaid/vendor/mermaid.min.js`), so worktrees
  and fresh clones see it without `npm install`. See
  [engineering/decisions/2026-04-30-mermaid-theming.md](decisions/2026-04-30-mermaid-theming.md)
  for the full rationale.
- **Triggered by:** Any worktree or clone where `npm install` hasn't
  been run; any deck not under `examples/`.
- **Removable when:** Never — worktrees are designed not to share
  build deps.
- **Commits:** `8607e65`.

## Does the marp-vscode webview execute `<script>`? — SETTLED: it depends on the preview security level

> **Status: settled 2026-09-06, by opening a real VS Code.** Every earlier version
> of this entry said the answer was unknown and unreachable. Both halves were
> wrong: the answer is "it depends on a setting nobody had named", and the host
> IS reachable from a headless sandbox. The earlier attempt tried **code-server**,
> whose GitHub release this sandbox's egress policy answers with a 403; the VS
> Code **desktop** tarball is a different route and it runs fine under `xvfb-run`.

**The answer.** The webview carries `script-src 'nonce-…'`. The extension's own
scripts carry that nonce; **the deck's do not** — `mermaid-v11-min.js` and
`lattice-runtime-min.js` both read back with `nonce: null`. So at the default
security level the deck's scripts sit in the DOM and never execute. Set the level
to **Disable** and they all run.

It is not a settings-file key. It is a per-resource memento reached only through
the command palette: **Markdown: Change Preview Security Settings**.

**The bootstrap breadcrumb still prints here, with no flag.** In a VS Code webview (desktop
`vscode-webview:`, or code-server and vscode.dev under `…/webview/browser/pre/`) the runtime keeps logging
`[lattice-runtime] bootstrap {…}` on boot, because there its ABSENCE is the diagnostic: no line means the
`<script>` never ran. Every other host prints it only behind `lattice-runtime-debug`
(`lib/runtime/runtime-debug.js`; engineering/gotchas/studio-playground.md). `<html data-lattice-runtime="loaded">`
answers the same question on every host.

**The four markers, both ways.** This is the entry's own protocol, run as written —
`cp -r dist/marp-kit <ws>`, open the folder as workspace root, preview
`Sample-Deck.md` — against VS Code 1.136.1 / marp-vscode 3.6.1 / Chromium 148 /
Electron 42.10.0:

| marker | Strict (the default) | Disable |
|---|---|---|
| `<html data-lattice-runtime>` | `null` | `"loaded"` |
| `typeof window.mermaid` | `undefined` | `object` |
| `_class: diagram` — a drawn flowchart | **0 SVGs**, fence VISIBLE | **0 SVGs**, fence hidden |
| `_class: split-panel` — `.panel-left` / `.panel-right` | 0 / 0 | **1 / 1** |
| `_class: progress` — drawn bars | 0 | **present** |
| `_class: obligation-matrix` — literal `[x]` / `[ ]` still in the text | **yes** | **no** (marks built) |
| palette registered (`--accent` resolves) | yes | yes |

So the decision rule this entry used to end on — "all four flat ⇒ CSS-only; any
one composed ⇒ the webview executes scripts" — **returns both answers, selected by
the security level.** At Strict all four are flat and the CSS-only reading is
right. At Disable three of the four compose and it is wrong. Any future run of
this protocol has to record the level, or it is measuring a coin flip.

- **Mitigation — unchanged, and now for a stated reason.** Treat the preview as
  **palette + CSS layout, and everything the runtime builds as UNKNOWN there** —
  because the default is Strict and you cannot assume a reader has changed it.
  Anything a reader must trust gets rendered: `npm run pdf` / `npm run html` and
  marp-cli's own `--pdf`/`--html` DO execute the runtime, because they drive a
  real headless browser.
- **A separate thing that IS settled:** marp-vscode renders with raw marp-core and
  never runs `lib/integrations/markdown-it/plugins.js` (see the entry above), so
  there is no build-time plugin pass on that surface regardless of the script
  question. Do not let the two questions merge again.
- **The 2026-07-29 field report is reconciled.** It described structural
  layouts rendering in the preview, which the CSS-only reading could not
  explain. It is explained now: that reporter's preview was at Disable, or their
  workspace was trusted into it. It was not wrong, and neither was the register.
- **THE BLANK DIAGRAM — SOLVED 2026-10-16: a built-in VS Code extension strips our SVGs.**
  The symptom was a fence at `data-lattice-settle="rendered"` beside an EMPTY `.mermaid`
  container: the source hidden, no SVG, a blank where the diagram belongs. It was
  intermittent, which is why two runs saw it and the owner's VS Code did not. The cause is
  VS Code's built-in **`mermaid-markdown-features`** extension (present in VS Code 1.142.0
  desktop and code-server 4.141.0). It adds a Markdown preview script, and every pass of
  that script opens with
  `for (const svg of document.querySelectorAll(".mermaid > svg")) svg.remove()`. The pass
  runs once on load, after an async library setup, and again on every
  `vscode.markdown.updateContent`. Our render target is `<div class="mermaid">`, so when
  that setup finished after the runtime had drawn, every diagram was removed. Our fences
  are already defanged (`language-mermaid-source`), so the extension's own pass then drew
  nothing in their place.
  - **How it was pinned down:** a tracer prepended to the bundle's runtime (in the harness
    copy only) logged every write to and removal from a `.mermaid`, with stacks. In the
    blank runs, all seven SVGs were drawn and connected, and then all seven were removed
    in one batch by `Element.remove()` called from
    `mermaid-markdown-features/markdown-preview-out/index.js`. It was not Mermaid's own
    `startOnLoad` pass: `window.load` came later, with `config.startOnLoad=false`.
  - **How often:** on code-server with marp-vscode 3.6.1, after a live Strict → Disable
    switch, it happened in 4 of 19 runs, headless and headed alike. It did not happen on a
    fresh open of the preview. So it is a race, not a painting artifact of a headless frame.
  - **The fix is ours:** the Mermaid pass now redraws a target that loses its SVG while
    its fence reads `rendered` (`restoreStrippedDiagrams`,
    `lib/plugins/mermaid/mermaid.hydrate.js`). It uses the cached SVG, or returns the fence
    to `pending` for the next pass. `test/integration/mermaid/mermaid-host-strip.test.js`
    runs the extension's exact line against the real runtime and fails without the fix.
    **After the fix, on the same code-server harness: 12 of 12 live switches drew all
    seven diagrams.** The extension's strip fired in 5 of those runs, and each time the
    runtime wrote all seven back (14 writes: 7 draws, 7 restores).
  - **Mermaid `click` behavior in the preview (#2734).** Two hosts, both at Disable with
    marp-vscode 3.6.1: VS Code **desktop** 1.142.0 (the Electron binary under xvfb, edits made
    by the launcher extension through `WorkspaceEdit`, because CDP keystrokes do not reach the
    window) and **code-server** 4.141.0 (Code 1.141.0, real keystrokes). A real pointer probed
    a deck with a `click A "url" "tooltip"` flowchart and two linked gantts, on first paint and
    after each of three edits; every edit made the built-in extension strip all three SVGs.
    - `main`'s runtime, desktop: first paint had the tooltip and the second gantt's link, but
      the FIRST gantt's link was dead (two gantts in one band, see `takeGanttTurn`); after
      every edit the tooltip and all four gantt targets were dead (the cache hand-back).
    - `main`'s runtime, code-server: dead on first paint too, because there the strip and
      the hand-back land before a reader can point.
    - #2734's runtime: everything held on both hosts, first paint and after every edit.
    Rerun it with `tools/vscode-preview-probe.mjs` and its `mermaid-click` deck and probe
    (below); `--runtime` with a runtime built at 9e3644aa9 (on `main`, the parent of #2734's 61e76411b)
    reproduces the failures.
  - **The `bierner.markdown-mermaid` clue is not explained.** Installing it shifts what
    loads into the preview and when, which would change who wins the race, but that is a
    guess and was not tested.
- **`bierner.markdown-mermaid` installs no `window.mermaid` at 1.32.1** — not a
  stub with `.render` missing, no global at all, in both preview hosts. Three
  comments in `lib/runtime/index.js` said otherwise; they are corrected. The
  guards were always safe either way.

**HOW TO REPRODUCE IT — run `tools/vscode-preview-probe.mjs`.** It is the harness below,
committed: pinned VS Code desktop 1.142.0, code-server 4.141.0 and marp-vscode 3.6.1, a
launcher extension (`tools/vscode-harness/launcher`), a seeded security level, a real
pointer, N real edits, JSON and screenshots out. A probe is a small module
(`tools/vscode-harness/probes/`); the tool's header has the usage. It is on-demand, not a
CI job. The by-hand route it automates, for when the tool itself needs debugging: Download the official Linux tarball
(`https://update.code.visualstudio.com/latest/linux-x64/stable`, ~354MB), extract,
install the extension from **Open VSX** (`npm view @marp-team/marp-vscode` is a
404 — it is a VSIX, never published to npm), then:

```sh
xvfb-run -a --server-args="-screen 0 1600x1200x24" ./VSCode-linux-x64/bin/code \
  --no-sandbox --disable-gpu --disable-workspace-trust \
  --user-data-dir=<ud> --extensions-dir=<ed> \
  --remote-debugging-port=9333 --new-window <workspace>
```

Then `puppeteer.connect({ browserURL })` and find the frame whose
`document.body.classList` contains `marp-vscode`. **`browser.targets()` does not
surface the webview; `page.frames()` does**, because the webview is out-of-process.
A screenshot of the workbench page DOES show the webview on VS Code 1.142.0 under
xvfb (this entry used to say it came back black). Dismiss the first-run Copilot
sign-in modal first, or it covers the preview. Opening the preview needs a command
(`markdown.showPreview`), which a twenty-line development extension can issue on
`onStartupFinished` (pass it with `--extensionDevelopmentPath`).

**What the harness needed (2026-10-16), and the traps that cost time:**
- **Count the preview frames before believing a result (2026-11-03).** VS Code restores the last
  window's editors, preview tabs included, from `<user-data-dir>/User/globalStorage/storage.json`,
  which survives clearing `workspaceStorage` and `Backups`. A restored preview is a SECOND
  `marp-vscode` frame that never receives an update, and a probe that reads the first frame it finds
  reports a stale slide. Four runs looked like the runtime breaking VS Code's patch of the preview;
  every one had two frames. Delete `storage.json` between runs.
- **Saving does not re-render the preview (2026-11-03).** VS Code re-renders when the TEXT changes,
  not on save, so anything the runtime reads from the saved file (the bundle's top front matter,
  `readDeckText`) needs its own trigger: the runtime re-reads while the preview is visible.
- **Run the Electron binary, not `bin/code`.** `bin/code` hands off to a launcher, and
  `--remote-debugging-port` never opens.
- **Install outside `/tmp/claude-0/…`.** From the scratchpad path, VS Code refuses its
  own `workbench.html` ("Blocked vscode-file request") and the renderer dies with code 1002.
  `/root/vsc` works.
- **Seed the security level instead of clicking it.** The level lives in the markdown
  extension's globalState under `preview_security_level:<folder URI>`, and Disable is `2`.
  Before launch, write it into `<user-data-dir>/User/globalStorage/state.vscdb`
  (`ItemTable`, key `vscode.markdown-language-features`, a JSON object). That gives a
  preview that opens AT Disable. To reproduce the live switch, run
  `markdown.showPreviewSecuritySelector` from the extension, then
  `workbench.action.quickOpenSelectNext` three times and
  `workbench.action.acceptSelectedQuickOpenItem`. CDP keystrokes do not reach the
  Electron window.
- **code-server is the faster loop for a race.** `code-server-4.141.0-linux-amd64.tar.gz`
  downloads from the GitHub release now, with no 403. Drive it with puppeteer's own Chrome
  (headless or headed under xvfb): open the file with Ctrl+P, toggle the preview with
  Ctrl+Shift+V, and change the level through the command palette. The web host keeps its
  globalState in the browser profile, so the seeded `state.vscdb` does not apply there.
- **Never `pkill -f` a pattern that your own shell command contains.** It kills the
  calling shell. Kill the process group of the `xvfb-run` you started instead.

- **No dot-directory and no symlink in the workspace path.** With the workspace under
  `~/.cache/…`, or reached through a symlinked directory, marp-vscode never registered the
  workspace's `markdown.marp.themes`. The preview still rendered, without Lattice, and VS
  Code's built-in Mermaid extension drew the diagrams with its OWN click handling, so a click
  probe passed against the wrong renderer. The tool defaults to `~/lattice-vscode`, refuses
  either kind of path, and fails any step where our runtime settled fewer fences than the
  probe expects.

**Committed 2026-10-16 as the on-demand tool above (the owner's call). It is not a CI job:**
adding one is a separate CI-contract decision, and each fresh runner would download about
470MB.

**Re-run 2026-11-21 on `main` at 015a0108, when the tool landed** (written 2026-10-16 in #2740,
carried over by its successor PR). Both hosts passed all four steps, first paint and three edits,
with three diagrams settled and the host's strips handed back (6, 12 and 18 strips). The same run
at `--level strict`, where the webview blocks the runtime, failed all four steps as hollow ("only 0
fence(s) settled by the Lattice runtime; expected 3") and exited 1, so the tool can fail.
With `--runtime` pointed at a runtime built from 9e3644aa9, the commit before #2734, both hosts failed
all four steps and exited 1, and not as hollow runs: the runtime loaded and settled all three diagrams,
and the click and tooltip checks failed (the tooltip read empty after the first edit). So the probe
catches the regression it was written for. One difference from the 2026-10-16 run above: on first paint,
code-server now matched desktop (the tooltip and the second gantt's link alive, the first gantt's
links gone) rather than being dead outright.

**The runtime-off notice, 2026-11-22 (PR 3362), desktop host, VS Code 1.142.0, marp-vscode 3.6.1.**
`decks/runtime-off-notice.md` with `probes/runtime-off-notice.mjs` (the command is in the probe's header).
At `--level strict` the notice drew across the top of the preview, opacity 1, `Mark` on `MarkText`, 127px,
with the runtime absent: 3 of 3 runs passed. With the runtime allowed (`--level disable`) the notice was gone and
the runtime drew 6 coda cells with 4 key insights: 2 of 2, and 3 of 3 earlier. Two traps, both met on the way:
- **The deck needs the kit's `<link rel="stylesheet" href="lattice-vscode-min.css">` line.** The tool appends the
  kit's scripts but not that line, and the kit registers palette stubs only (§ the palette, on every keystroke, below), so
  a deck without it renders with no Lattice CSS at all, notice included. That run is also the probe's failing arm:
  without the line, strict exits 1 with no notice.
- **The notice fades in 1.5 s after load, and VS Code re-created the preview frame during that wait.** The probe waits
  for opacity 1 and re-finds the live frame for each read; the tool's state read after the probe now does the same
  (`step()` in the tool). Before that, the screenshot caught the band empty and the state read threw on a detached frame.

## `markdown.marp.html` / `html: true` is required or the runtime `<script>` tags print as TEXT

- **Symptom:** The last slide of a deck (or an Export-to-Marp bundle) shows a
  literal `<script src="mermaid-v11-min.js"></script> <script
  src="lattice-runtime-min.js"></script>` across the page, and no
  runtime-built layout renders anywhere in the deck.
- **Cause:** marp-core defaults to `html: false`, which ESCAPES raw HTML
  rather than dropping it — so the tags survive as visible text and the
  runtime is never fetched. The owned engine parses with `html: true`
  (`lib/engine/index.js`), so nothing on our own render path ever showed it.
- **Mitigation:** marp-cli needs raw HTML on. An Export-to-Marp bundle's
  `marp.config.cjs` turns it on as an allowlist plus an engine that passes the
  runtime tags (`lib/export/marp-bundle-html.js`), so render a bundle with its
  config and never `--html`, which replaces the list with "everything". The Marp
  kit's config sets `html: true`, and a bare deck needs `--html`. marp-vscode
  needs `markdown.marp.html: "all"` (the generated
  `.vscode/settings.json` sets it, and so does the repo's own). That key replaced
  the boolean `markdown.marp.enableHtml` in marp-vscode 3.0.0; 3.6.1 still honors
  the old key but shows a deprecation warning, so nothing we generate writes it. Note this is
  necessary but NOT sufficient in the vscode preview — the webview still
  won't execute the scripts (entry above).
- **Triggered by:** Any Marp render of a deck carrying the runtime tags.
- **Removable when:** Never — it's marp-core's documented default.
- **Commits:** #1256.

## A rule that LEADS with `:is(section…)` is dead in every Marp render

- **Symptom:** A whole layout renders unstyled through marp-cli or the
  marp-vscode preview while looking perfect on the owned engine — the chart
  family especially (matrix-grid cells with no swatch, a roadmap with no
  track, `--map-base` undefined so every map/quadrant/radar fill falls back
  to SVG's black initial value).
- **Cause:** Marpit scopes a palette rule off its LEFTMOST compound: a literal
  leading `section` IS the slide and is root-replaced (`… > section.foo`);
  anything else is treated as a slide DESCENDANT and prefixed. Lattice's
  dual-surface head `:is(section.x, figure.x)` is not a literal `section`, so
  marp-core emits `… > section :is(section.x, …)` — a slide nested inside a
  slide, which cannot exist. Roughly **835 rules** died this way. Same root
  cause as "`:where(:root)` token blocks are dropped from every rendered slide"
  in `mermaid.md`.
- **Mitigation:** the distribution runs at BUILD time —
  `tools/build-css.js` `bundle()` pipes the assembled sheet through
  `distributeLeadingIs` (`lib/core/leading-is.js`), so **every stylesheet dist/
  ships is already scopable**: `lattice.css`, `lattice-min.css`, the
  `lattice-default` pair, and `dist/palettes/*`. `lib/engine/css.js` distributes
  again at pack time (harmless — the pass is idempotent), and the
  Export-to-Marp bundle's `marpScopableCss` is now a belt-and-braces no-op for
  a current dist. Authors keep writing the readable dual-surface
  `:is(section.x, figure.x)` head in source; only the artifact is rewritten.
  **This started as an export-only rewrite and that was wrong** — it left the
  manual marp-vscode recipe (`markdown.marp.themes` pointing straight at
  `dist/lattice.css`, which is what this repo's own `.vscode/settings.json`
  does) still carrying every dead rule. Measured against real marp-core: **835
  dead selectors across 518 blocks**, of which 465 are `:is(section, figure)`
  heads over MERMAID diagram internals and the rest are the chart bucket. Only
  the chart half shows without a diagram on the slide — hence the misleading
  "only the charts are broken" symptom. Gated by
  `test/unit/core/shipped-css-marp-scopable.test.js`, which asserts the
  ARTIFACT. `:where()` heads are deliberately NOT rewritten: unwrapping them
  would change the zero specificity they're chosen for, and distributing them
  wouldn't help.
- **Triggered by:** Any engine CSS rule whose selector STARTS with
  `:is(section…)`. A mid-selector `:is()` is already in descendant position
  and scopes fine.
- **Removable when:** marp-core distributes leading `:is()` itself.
- **Commits:** #1256 (export-only, incomplete) → #1259 follow-up (build-time,
  every shipped stylesheet); engine-side fix predates both (the `--map-base` bug).

## A slide is right in Marp for VS Code 3.6 and off in 3.0–3.5 (or the reverse)

- **Symptom:** The kit's VS Code preview looks right on one Marp for VS Code
  release and slightly off on another: a heading's margin, a font size, a box
  a few dozen pixels out of place. marp-cli renders are fine.
- **Cause:** Each release bundles its own marp-core and marpit, and Marp's own
  CSS (its scaffold and resets) is not the same in all of them. marpit before
  3.2.2 writes its `h1` reset as `section :is(h1, marp-h1)`; 3.2.2 writes
  `:where(…)`, one type selector weaker. The linked stylesheet's rules are one
  type selector weaker than a registered palette's (so an author's CSS keeps
  winning), so a rule that tied the old reset lost to it: the title slide's
  paragraphs moved 43 px on 3.0.0–3.5.1.
- **Mitigation:** `tools/build-marp-vscode-css.js` checks ties against Marp's
  earlier rules under every bundled pair (`VSCODE_CORES`, exact aliases with
  their marpit pinned by `overrides`), and the parity test runs under each.
  When a new Marp for VS Code release bundles a pair the table does not list,
  add a row and its alias. To check a release by hand, install its `.vsix`
  from Open VSX into its own `--extensions-dir` and compare the preview with
  the setup before (full palettes registered, no link):
  `engineering/decisions/2026-11-10-marp-vscode-theme-stubs.md`.
- **Harness note:** the preview's script security (Strict / Disable) is saved
  per WORKSPACE FOLDER. A fresh folder starts Strict, the runtime never runs,
  and every probe reports "not ready": reuse a folder whose security you set.

## Custom `logo:` front-matter directive shows nothing in marp-vscode preview

- **Symptom:** A deck with `logo: ./acme-logo.svg` in front matter
  builds a correct PDF (logo visible top-right of every slide) and
  appears correctly in exported HTML viewed in a browser, but the
  marp-vscode preview pane shows no logo at all.
- **Cause:** The convenience `logo:` directive is handled by
  `applyDeckLogoToHtml` in `lib/integrations/markdown-it/plugins.js`
  (run by the owned engine) plus the post-render hook in
  [lattice.js](../lattice.js) and the runtime
  mirror `applyDeckLogoFromFrontMatter` in
  [lattice-runtime.js](../dist/lattice-runtime.js). The owned-engine and
  emulator paths run at build time; the runtime path fetches the
  source `.md` from the same origin as the rendered HTML. The VS Code
  Marp preview runs marp-core directly, without Lattice's markdown-it
  plugins, so the build-time hook never fires there, AND the runtime's
  `fetch()` can't reach workspace files in
  the `vscode-webview://` sandbox — same limitation
  `applyDeckClassFromFrontMatter` documents at
  [lattice-runtime.js:3463-3465](../dist/lattice-runtime.js#L3463-L3465).
  Net result: no path works in the marp-vscode preview.
- **Mitigation:** None inside marp-vscode preview today. The author
  sees the logo only when they build the PDF or view the exported
  HTML in a browser. Authors who need live-preview validation can
  manually add `<img class="deck-logo" src="…" style="--deck-logo-src:url('…')">`
  as the first child of a single slide for spot-checking.
- **Triggered by:** Any `logo: <path>` in deck front matter when
  authoring inside marp-vscode.
- **Removable when:** marp-vscode adds workspace-config plugin
  loading. Unlikely in the near term.
- **Commits:** This branch.

## marp-cli timeouts under load (60-90s on small fixtures)

- **Symptom:** Rendering an Export-to-Marp bundle with `npx marp ...`
  runs for >60s on a fixture with two slides and times out.
- **Cause:** marp-cli fetches Google Fonts on cold starts (the
  Playfair / Outfit / JetBrains-Mono imports we use). Slow network or
  DNS resolution makes this multiply. The lattice pre-emits
  the font links the same way but doesn't block on them at render time
  (and self-hosts the woff2 for offline renders — see "A rendered PDF shows
  serif/fallback type" in `fonts.md`), so the owned engine doesn't hit this.
- **Mitigation:** Run with longer timeouts (`timeout 90`) when testing a
  marp-cli render. For a deterministic owned-engine render, the fonts are
  already vendored and inlined.
- **Triggered by:** Cold marp-cli runs against an Export-to-Marp bundle,
  slow networks.
- **Removable when:** N/A for the owned engine (fonts already vendored);
  inherent to marp-cli's CDN font fetch.
- **Commits:** Observed in dev; not yet addressed.

## VS Code's built-in PDF preview hue-shifts our gradients (pink/magenta)

- **Symptom:** A chart-frame's accent-tinted gradient header (or any
  CSS gradient using `color-mix(in oklab, …)` and `transparent` stops)
  reads pink/magenta in VS Code's built-in PDF preview, in both light
  and dark mode. Same PDF in Chrome / Firefox / macOS Preview /
  Acrobat looks correct (blue-tinted).
- **Cause:** VS Code's built-in preview is PDF.js. PDFs don't carry
  CSS — Chromium resolves gradients at print time to PDF shading
  objects (Type 2/3 axial-radial, plus soft-mask groups when stops
  are transparent). PDF.js implements those operators in pure
  JavaScript with no native color management. Wide-gamut color spaces
  (oklab, p3) and alpha across shading boundaries hit known gaps —
  the bytes get sRGB-misread and produce hue shifts. We're not doing
  anything wrong; we're using standards-compliant CSS that produces
  a standards-compliant PDF a behind-the-spec viewer can't render.
- **Mitigation:** Don't review in VS Code's built-in preview. Open
  the PDF in Chrome, install the "vscode-pdf" extension (different
  renderer), or use the marp-vscode preview pane for visual checks
  (CLAUDE.md's documented inner loop). The chart-frame's lucent-strip
  gradient was retired for design reasons (treatments are opt-in via
  the universal `tint-*` / `mark-*` modifiers); that incidentally
  removed one source of the symptom, but other gradients in the
  codebase (`--spectrum`, `.below-note::before`, the `tint-*`
  treatments themselves) keep exercising the same PDF.js gap.
- **Triggered by:** Any CSS gradient that uses `color-mix(in oklab,
  …)` or `transparent` stops. Affects only PDF.js-based viewers.
- **Removable when:** PDF.js gains real color-management and improves
  shading + transparency rendering. Don't hold your breath.
- **Commits:** `39e3351` (chart-header refactor that incidentally
  removed one source).

## Mermaid on a 4K deck renders at HD size in the VS Code preview

- **Filed under Lattice internals, on purpose.** The full entry is
  [Mermaid diagrams render at HD size inside 4K slides in VS Code
  preview](lattice-internals.md#mermaid-diagrams-render-at-hd-size-inside-4k-slides-in-vs-code-preview).
- **Why it is not here:** it is one finding with one cause shared with the docs-site
  4K entry — `GEOM` globals plus a fixed-box FIT scale — and the trap catalog cites
  the two as a pair. Splitting them across the surface files where each was *observed*
  costs more than the mis-filing does
  (`engineering/decisions/2026-08-17-gotchas-topic-refile.md`). This stub exists so the
  VS Code section of the symptom index still names it, which was the one thing that
  decision gave up.

## Typing is slow in the VS Code preview, and diagrams blink

**Symptom:** about a second between a keystroke and the preview changing, the preview stuttering while you type, a diagram or a
chart flashing empty on every keystroke.

**Two causes, measured in VS Code 1.145.2 with Marp for VS Code 3.6.1** (a real editor under xvfb, keystrokes applied through
the extension API, every frame in the preview sampled; 2026-11-10):

1. **The palette, on every keystroke.** Marp re-processes every registered palette on each render: our 1.1 MB `lattice-min.css`
   costs 700–1,200 ms per render in marp-core (its default theme: ~100 ms), and the 1.5 MB of scoped CSS it emits is shipped to
   the preview again. With the same deck on Marp's default palette a keystroke reaches the preview in ~550 ms; with ours,
   ~1,330 ms (p50). Fixed: the kit and an Export-to-Marp bundle register directive-only palette stubs with VS Code and the deck
   links a stylesheet packed at build time (p50 ~1.0 s → ~0.3 s, slides pixel-identical), see
   engineering/decisions/2026-11-10-marp-vscode-theme-stubs.md. **If the preview is plain but a marp-cli export is styled**,
   the deck lost its `<link rel="stylesheet" …>` line (the kit's `lattice-vscode-min.css`, a bundle's `lattice-vscode.css`):
   put it back above the scripts. A bundle carrying a Studio library palette registers the full palettes and stays slow.
2. **The runtime redid every slide.** The preview diffs Marp's raw HTML into the page, which takes every laid-out slide back to
   raw, and the runtime waited for its 150 ms debounce while Mermaid's cache missed: fixed, see
   engineering/decisions/2026-09-05-diagram-fence-flash.md §10. Typing INSIDE a diagram's source left its slot empty for a
   render on every keystroke; the runtime now holds the previous drawing (§10.1).

**VS Code's built-in Mermaid script removes every `.mermaid > svg` on every preview update** (`mermaid-markdown-features`,
`go()` on `vscode.markdown.updateContent`). Lattice's drawings sit in `.mermaid` boxes, so it strips them all; the runtime puts a
finished drawing back from its cache and a held one back as it is (`restoreStrippedDiagrams`). If a diagram vanishes in the VS
Code preview and nothing in Lattice removed it, look there first.

**Not the cause:** VS Code's built-in `mermaid-markdown-features` (disabling it changed nothing measurable), and an idle preview
(zero mutations in 5 s at rest).
