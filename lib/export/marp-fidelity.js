/**
 * THE FIDELITY LEDGER — what a Marp render of an exported deck does and does not
 * reproduce, one entry per engine-only transform.
 *
 * WHY A LEDGER AND NOT PROSE. Every defect in #1256 was the same defect: a
 * structural transform that exists ONLY as a markdown-it plugin, on a route where
 * marp-core never runs our plugins. Three of them (premise, matrix-grid cells, the
 * glossary slide) had silently had no counterpart for months, and the export's own
 * README promised fidelity it did not have. Fixing the three instances does not
 * stop the fourth: nothing forces a new plugin to declare whether the export
 * covers it.
 *
 * So the classification is DATA, and two things read it:
 *   - `test/unit/core/marp-fidelity.test.js` — the gate. Every markdown-it plugin in
 *     lib/integrations/markdown-it/plugins.js must appear here, every entry must
 *     still exist there, every registry transformer must keep its DOM adapter, and
 *     every claim of coverage must point at code that really exists.
 *   - the generated bundle README (lib/export/marp-bundle.js) — it prints the
 *     `unmirrored` rows, so what a recipient is told matches what the repo knows.
 *     A gap can't be quietly dropped from the docs while staying in the code.
 *
 * WHAT THE GATE DOES NOT COVER, stated plainly, because an overclaimed gate is
 * worse than a narrow one: it reads ONE file. A rule-registering plugin defined in
 * `lib/engine/**`, and the engine's HTML-stage post-processors
 * (`applyFormToHtml`, `applyBackdropToHtml`, `applyDeckLogoToHtml`,
 * `metaTile.applyToHtml`, `svgA11yNames.applyToHtml`) are engine-only too and carry
 * no row. Nor does the vocabulary have a word for a divergence the OTHER way — the
 * runtime doing something the engine does not. `form: off` was exactly that until
 * the front matter reached the DOM, and it was found by inversion, not by this
 * gate. Widen the enumeration when the next one turns up; don't read the current
 * green as coverage of everything.
 *
 * COVERAGE VOCABULARY — four values, and the difference between them is WHERE the
 * work happens:
 *   `baked`      the export rewrites the SOURCE, so plain Marp needs no plugin.
 *   `mirrored`   the browser runtime redoes it on the live DOM (`via` names the
 *                symbol in lib/runtime/index.js).
 *   `unmirrored` it does not happen on a Marp render. `note` says what the
 *                recipient actually sees — that sentence ships in the README.
 *   `moot`       nothing to reproduce on this route.
 *
 * Every `unmirrored` note here was observed on a real marp-cli render of an
 * exported bundle, not inferred from the code (HARD RULE #23).
 */

const LEDGER = Object.freeze([
  {
    topic: 'steps',
    what: 'a stepping slide (`_focusSteps`, `_build`): one slide walked step by step in Present',
    coverage: 'unmirrored',
    note: 'stays one slide, shown at rest; Marp has no step walker, and the directive is left out of the bundle, because Marp shows a comment of keys it does not know as a speaker note (lib/export/marp-directives.mjs)',
  },
  {
    topic: 'panes',
    what: 'a panes slide (`<!-- pane: X -->`): two components side by side or stacked on one slide',
    coverage: 'unmirrored',
    note: 'Marp cannot lay out two components on one slide, so both panes\' content is stacked, ' +
      'and a slide Lattice would split into one slide per pane stays one slide. The export drops ' +
      'the pane markers (Marp would show them as speaker notes), so this deck opened in Lattice ' +
      'again keeps its panes\' content but not their layout',
  },
  {
    plugin: 'headingSplit',
    what: 'slide boundaries computed from headings (`split: headings`)',
    coverage: 'baked',
    via: 'bakeSplits',
  },
  {
    plugin: 'deckClassPropagate',
    what: 'deck-wide `class:` / `color-mode:` / finish / mode / claim / spectrum registers',
    coverage: 'mirrored',
    via: 'applyDeckClassFromFrontMatter',
  },
  {
    plugin: 'defaultComponent',
    what: 'the catch-all `content` layout on a slide that names no component',
    coverage: 'mirrored',
    via: 'applyDefaultComponent',
  },
  {
    plugin: 'componentSpectrum',
    what: "a component's manifest `spectrum` answer (no spectrum, or a pinned style), and its `chrome` defaults stamped as the band's `no-X` switch (lib/core/component-chrome.js; `title` drops the header, which marp-bundle-scope.js also writes as `_header: ''`)",
    coverage: 'mirrored',
    via: 'applyComponentSpectrum',
  },
  {
    plugin: 'switchSettle',
    what: 'the switch precedence on each slide (`with-X` over `no-X` over `silent`)',
    coverage: 'mirrored',
    via: 'settleSwitchesOn',
  },
  {
    plugin: 'verdictGridBadges',
    what: 'verdict-grid and pricing checks, composed into a pill or a row',
    coverage: 'mirrored',
    via: 'transformVerdictGridBadges',
  },
  {
    plugin: 'obligationMatrixBadges',
    what: 'obligation-matrix state badges',
    coverage: 'mirrored',
    via: 'transformObligationMatrixBadges',
  },
  {
    plugin: 'matrixGridCells',
    what: 'matrix-grid `[x]` / `[-]` / `[ ]` swatch cells',
    coverage: 'mirrored',
    via: 'matrixGridCells.applyToDom',
  },
  {
    plugin: 'tableRowLabels',
    what: 'the `lat-row-label` stamp that turns first-column row-label emphasis on',
    coverage: 'mirrored',
    via: 'transformTableRowLabels',
  },
  {
    plugin: 'tableReflow',
    what: 'each table\'s narrow layout (`lat-reflow-<layout>`) and its cells\' `data-lat-col` and `data-lat-row`',
    coverage: 'mirrored',
    via: 'tableShapeDom.applyToDom',
  },
  {
    plugin: 'checklistItemStates',
    what: 'checklist item state marks',
    coverage: 'mirrored',
    via: 'transformChecklistItemStates',
  },
  {
    plugin: 'inlinePills',
    what: 'the `{LABEL, shape, c4}` inline-pill grammar',
    coverage: 'mirrored',
    via: 'transformInlinePills',
  },
  {
    plugin: 'proseCodeMark',
    what: 'the `data-prose` mark that keeps a sentence holding one code span out of the eyebrow/subtitle rules',
    coverage: 'mirrored',
    via: 'transformProseCode',
  },
  {
    plugin: 'escapeMarks',
    what: 'the mark on a backslash-escaped arrow character (`\\->`, `\\&`) that a flowchart reads as text',
    coverage: 'unmirrored',
    note: 'the character shows as typed; a flowchart there reads an escaped `->` as an arrow',
  },
  {
    plugin: 'slotLabelLift',
    what: 'the corner slot label on card-style layouts',
    coverage: 'mirrored',
    via: 'transformSlotLabels',
  },
  {
    plugin: 'glossaryListToTable',
    what: "the glossary slide's list → two-column table",
    coverage: 'mirrored',
    via: 'glossarySlide.applyToDom',
  },
  {
    plugin: 'glossaryRange',
    what: "the glossary slide's `A – N` range pill",
    coverage: 'mirrored',
    via: 'glossarySlide.applyToDom',
  },
  {
    plugin: 'stripHeadingPeriods',
    what: 'a `no-period` heading — the trailing period removed',
    coverage: 'mirrored',
    via: 'syncHeadingPeriods',
  },
  {
    plugin: 'addHeadingPeriods',
    what: 'a `with-period` heading — a trailing period added',
    coverage: 'mirrored',
    via: 'syncHeadingPeriods',
  },
  {
    plugin: 'listContract',
    what: 'the list contract: `1.` and `-` render the same on a layout whose marker means nothing, and `1.` turns a card layout\'s number tags on',
    coverage: 'mirrored',
    via: 'normalizeListsDom',
    // Mirrored wherever the runtime runs: the exported HTML, marp-cli (driven on a real export,
    // 2026-11-20, test/integration/export/marp-list-contract.test.js) and the VS Code preview at the
    // Disable security level Lattice requires (2026-10-15-bridges-and-two-hosts.md).
  },
  {
    plugin: 'safeLinks',
    what: 'deck links: an address that is not another slide, https, mailto or tel draws as plain text, and a kept link shows its real address on hover and opens a web page in a new tab',
    coverage: 'unmirrored',
    note: 'a link keeps whatever address it was written with, and shows no address tooltip',
  },
  {
    plugin: 'orderedListStart',
    what: 'an ordered list that starts past 1 — a counter layout continues its number',
    coverage: 'unmirrored',
    note: 'a counter layout (list-steps, q-and-a) numbers from 01 again',
  },
  // PLUGIN PACKAGES (lib/plugins/). A fence a plugin renders is engine-only in exactly the way the
  // markdown-it plugins above are, so every plugin that contributes a fence carries a `package`
  // row; test/unit/core/marp-fidelity.test.js reads the manifests to hold the rows to the plugins.
  {
    package: 'function-plot',
    what: 'a `functionplot` fence — the plotted SVG',
    coverage: 'unmirrored',
    note: 'renders as a code block showing its JSON config',
  },
  {
    package: 'anima',
    what: 'an `anima` fence — the composed scene',
    coverage: 'unmirrored',
    note: 'renders as a code block showing its JSON scene',
  },
  // Mermaid is the one plugin whose fence survives a PLAIN parse as the node it needs, so the
  // bundle ships its library and the runtime draws it (manifest `render.surfaces.marp: "figure"`).
  // Without this row the derived one claimed "renders as a code block" — false on every Marp
  // render since the bundle started carrying the runtime.
  {
    package: 'mermaid',
    what: 'a `mermaid` fence — the drawn diagram',
    coverage: 'moot',
    note: 'The bundled runtime draws the diagram on the Marp page, as it does in Lattice.',
  },
  // The export typesets every equation the engine would — `$…$`, `$$…$$` and the `math` fence —
  // with the engine's own KaTeX, and writes the markup into the deck (lib/export/marp-bundle-math.js).
  {
    package: 'math',
    what: 'a `math` fence — the typeset display equation',
    coverage: 'baked',
    via: 'bakeMath',
  },
  {
    topic: 'the mermaid plugin\'s highlight grammar',
    what: 'syntax highlighting for an unrendered `mermaid` fence',
    coverage: 'moot',
    note: 'The bundled runtime renders the diagram itself, so there is no '
      + 'unrendered fence left to highlight.',
  },
  {
    topic: "the code plugin's shell grammar",
    what: "Lattice's augmented shell grammar — modern CLI tools as built-ins and "
      + '`--flags` as params, on ```bash / ```sh / ```zsh',
    coverage: 'baked',
    via: 'htmlConfigSource',
    note: 'A Marp render highlights with marp-core\'s OWN highlight.js, whose stock bash '
      + 'colors a command list (npm / docker / kubectl) with ZERO tokens. The bundle\'s '
      + 'marp.config.cjs rebuilds bash on that instance from the same grammar '
      + '(lib/export/marp-bundle-html.js `ownShell`); held by a real marp-cli render in '
      + 'test/integration/export/marp-bundle-shell-grammar.test.js. VS Code\'s preview reads '
      + 'no engine config, so there a shell fence is stock bash.',
  },

  {
    package: 'code',
    topic: "the code plugin's `@code{…}` record",
    what: 'line numbers, focus, marks, diff bands, a title and wrapping on one block',
    coverage: 'unmirrored',
    note: 'the block renders as a plain highlighted code block; the record line itself is '
      + 'removed so it does not print as text',
  },
  {
    package: 'video',
    topic: "the video plugin's `@video{…}` record (or its short form `>{…}`)",
    what: 'the poster, play badge and provider label of a video, drawn from the record at parse time',
    coverage: 'unmirrored',
    note: 'the bundle rewrites a record that stands alone on its line into a plain Markdown link to the clip '
      + '(lib/plugins/video/shared/video-marp-export.js), so the recipient gets a working link and no poster, with or '
      + 'without the runtime. A record the export left as code (in a list or a quote), or one typed after export, draws '
      + 'the poster where the runtime runs: the bundle\'s marp config hands the runtime the records from the Markdown, '
      + 'and the VS Code preview reads the saved file (lib/plugins/video/shared/video-marp-dom.js). The runtime never '
      + 'draws an address it finds only on the page, by design',
  },
  {
    package: 'image',
    topic: "the image plugin's `@image{…}` record",
    what: 'a picture\'s frame, finish, tone and size (the shared display layer)',
    coverage: 'unmirrored',
    note: 'the bundle rewrites a record that stands alone on its line into Marp\'s own spelling '
      + '(lib/plugins/image/shared/image-marp-export.js): `![bg](…)` on an `image` or `bleed` slide, which the bundle\'s '
      + 'lift turns into the layout\'s panel, and `![title](src "description")` elsewhere. The picture and its words cross; '
      + 'the display words do not',
  },
  // Not plugins — engine passes that have no markdown-it plugin to key on, which is
  // itself the honest reason the gate above cannot be read as a class-wide net.
  //
  // The imagery pair took TWO mechanisms, and neither half is sufficient: baking
  // only the lift renders the photo correctly and scatters the prose (eyebrow
  // floating, heading over the canvas edge); mirroring only the fold leaves Marp's
  // advanced-background machinery holding the `![bg]`, which is the full-bleed
  // unscrimmed version. Both, and the slide matches the engine.
  {
    topic: 'imagery `![bg]` → the .lattice-bg panel',
    what: 'an `image` slide\'s `![bg]` as a positioned panel rather than a page background',
    coverage: 'baked',
    via: 'liftImageBgImages',
  },
  {
    topic: 'imagery prose → the .image-text panel',
    what: 'an `image` slide\'s prose in its text column',
    coverage: 'mirrored',
    via: 'bgImage.wrapImageTextToDom',
  },
  {
    topic: 'code-packages',
    what: "an installed code package's transform (a component someone else wrote)",
    coverage: 'unmirrored',
    note: 'A code package runs only in a sandbox after its user approved its code '
      + '(the CLI\'s locked Chromium page; contract note 2026-09-24 §9), and a Marp '
      + 'render has no sandbox and no approval, so it never runs one: the slide renders '
      + 'as the component\'s CSS draws the authored content. A Marp export carries no '
      + "code packages at all (portable-packages §4: an export carries the user's "
      + 'packages as data).',
  },
  {
    topic: 'code-fences',
    what: "a data plugin's fence (a `render.js` someone else wrote, run by the fence door)",
    coverage: 'unmirrored',
    note: 'A plugin fence runs only in a sandbox after its user approved the code '
      + '(plugin-system §9 decisions 3 and 14), and a Marp render has no sandbox and no '
      + 'approval, so it never runs one: the fence renders as the code block the engine '
      + 'writes for any fence. A Marp export carries no plugin code (§4.11).',
  },
  // Marp's own typesetter (MathJax) is off in the bundle: it ran a deck's `\style{…"/on…}` as a
  // handler. The export writes the engine's KaTeX markup instead, MathML included
  // (engineering/decisions/2026-08-17-theme-css-is-a-preview-sink.md § 15).
  {
    topic: 'math typesetting',
    what: 'display + inline math',
    coverage: 'baked',
    via: 'bakeMath',
  },
  {
    topic: 'math accessibility',
    what: 'the MathML alternative behind a rendered equation',
    coverage: 'baked',
    via: 'bakeMath',
  },
]);

/**
 * A row for every fence plugin that has NO hand-written `package` row above — derived from its
 * manifest, so a newly scaffolded plugin (`lattice packages new plugin`) is classified the day it
 * lands instead of failing the gate and blocking its author's push (HARD RULE #25 checker). No
 * Marp tool runs Lattice's plugins, so a plugin fence is a code block there: the row says so, from
 * the manifest's own `render.surfaces.marp`. The hand rows stay where a note was OBSERVED on a
 * real marp-cli render and says more. Node-only (it reads lib/plugins); a bundle that cannot read
 * the disk gets the hand rows alone.
 */
function pluginPackageRows() {
  let fs;
  let path;
  try {
    fs = require('node:fs');
    path = require('node:path');
  } catch (_e) {
    return [];
  }
  const dir = path.join(__dirname, '..', 'plugins');
  if (!fs.existsSync?.(dir)) return [];
  const handled = new Set(LEDGER.map((e) => e.package).filter(Boolean));
  const rows = [];
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!d.isDirectory() || d.name.startsWith('_') || handled.has(d.name)) continue;
    let m;
    try {
      m = JSON.parse(fs.readFileSync(path.join(dir, d.name, `${d.name}.manifest.json`), 'utf8'));
    } catch (_e) {
      continue;
    }
    for (const fence of Object.keys(m.contributes?.fences || {})) {
      const marp = m.render?.surfaces?.marp;
      rows.push({
        package: m.name,
        derived: true,
        what: `a \`${fence}\` fence — ${m.title}`,
        coverage: marp === 'none' ? 'moot' : 'unmirrored',
        note: 'renders as a code block showing its source',
      });
    }
  }
  return rows;
}

/** Every row: the hand-written ledger plus the rows derived for unlisted fence plugins. */
function allEntries() {
  return [...LEDGER, ...pluginPackageRows()];
}

/** The gaps a recipient will actually notice, in ledger order. */
function unmirroredEntries() {
  return allEntries().filter((e) => e.coverage === 'unmirrored');
}

/**
 * The `unmirrored` rows as a markdown TABLE — the single source for what the
 * bundle tells a recipient is missing. Two columns, because the pair "what you
 * authored" / "what you get" is the only thing a recipient needs to read.
 */
function fidelityNotes() {
  return [
    '| What you authored | What a Marp render gives you |',
    '|---|---|',
    ...unmirroredEntries().map((e) => `| ${e.what} | ${e.note} |`),
  ];
}

module.exports = { LEDGER, allEntries, pluginPackageRows, unmirroredEntries, fidelityNotes };
