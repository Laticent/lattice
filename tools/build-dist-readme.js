#!/usr/bin/env node
/**
 * Generate dist/README.md — the index for the distribution folder.
 *
 * dist/ holds the shipped, committed build artifacts: the CSS bundles, the
 * runtime bundle, the bundled emulator CLI, and the canonical layout
 * reference. This README is itself one of those artifacts — a map of what
 * the folder contains and how each file is consumed — generated so it can
 * never drift from reality.
 *
 * It scans dist/ for the files actually present and renders a table from a
 * known description map. A file with no description entry still appears (so
 * the README never silently omits something that ships) with a placeholder
 * note — that surfaces as a visible TODO and, under --check, as drift that
 * fails CI until a description is added here.
 *
 * Byte sizes are intentionally omitted: they'd make every unrelated CSS or
 * doc edit churn this file. The README tracks STRUCTURE (what ships, why),
 * not content bytes.
 *
 * Flags:
 *   --check    Generate in memory and diff against the committed
 *              dist/README.md. Exits 1 on drift. CI / build:check gate.
 *   --silent   Suppress the success log line (implied by --check).
 */

const fs   = require('fs');
const path = require('path');

const ROOT     = path.resolve(__dirname, '..');
const DIST     = path.join(ROOT, 'dist');
const OUT_FILE = path.join(DIST, 'README.md');

const argv   = process.argv.slice(2);
const check  = argv.includes('--check');
const silent = argv.includes('--silent') || check;

// Directories that are ONE deliverable, not a pile of files. Everything under
// the prefix collapses to a single row.
//
// Without this, a folder-shaped artifact enumerates every member — `marp-kit/`
// alone is 48 files, 37 of them fonts — and each one lands in the table as its
// own row. Listing a font binary beside `feybon.css` as if a reader chooses
// between them is noise, and it is worse than noise when the row reads
// "TODO: describe this artifact": one feature nearly doubled this file's TODO
// count while adding a single deliverable.
const GROUPS = [
  {
    prefix: 'styles-min/',
    purpose:
      'The minified twin of `styles/`: the same ids, file names and order, each module minified. '
      + 'Concatenated with nothing between them the files are `feybon-min.css` byte for byte.',
    consume: 'Read `manifest.json`, then fetch the module files you need in order. Module files keep `feybon-min.css`\'s `fonts/` URLs, so resolve them against `dist/`.',
  },
  {
    prefix: 'styles/',
    purpose:
      '`feybon.css` cut into ordered style modules plus `manifest.json` (id, file, UTF-8 bytes, SHA-256, source). '
      + 'Joined in manifest order they are `feybon.css` byte for byte. The groundwork for loading only the CSS a deck uses.',
    consume: 'Read `manifest.json`, then fetch the module files you need in order. Module files keep `feybon.css`\'s `fonts/` URLs, so resolve them against `dist/`.',
  },
  {
    prefix: 'marp-kit/',
    purpose:
      'The copy-and-go Marp kit — engine, default palette, runtime, Mermaid, fonts, '
      + 'a marp-cli config, VS Code settings, LICENSE/NOTICE, and a self-documenting '
      + '`Sample-Deck.md`. Copy the folder, open it in VS Code, start editing.',
    consume: 'Copy `dist/marp-kit/` wholesale; see its own `README.md`. Not in the npm package: take it from a repo build, the release zip, or Laticent/kits (`marp/`).',
  },
  {
    prefix: 'palettes/',
    purpose:
      'Two files per shipped palette. `<name>.css` is its tokens with every `@import` resolved (a dark '
      + 'variant carries its base), for a bundler or your own UI, since a bundler cannot resolve the Marp '
      + 'theme file\'s `@import \'feybon\'`; it is not a slide renderer. `<name>.slides.css` is the same '
      + 'tokens scoped to each slide, the second half of the packed slide form (with `slides.css`).',
    consume: '`import \'@laticent/feybon/palettes/<name>.css\';` · `import \'@laticent/feybon/palettes/<name>.slides.css\';`',
  },
  {
    prefix: 'engineering/',
    purpose:
      'The contributor indexes — `capabilities.md` (every npm script, tool and framework), '
      + '`codemap.md` (what lives where: every folder, code part, plugin and workspace library), '
      + '`decisions.md` (one row per decision note) and `gotchas.md` (one row per gotcha). `capabilities.md`, '
      + '`decisions.md` and `gotchas.md` are one-screen roots that list pages in `capabilities/`, `decisions/` '
      + 'and `gotchas/`, which hold the rows. Each is generated and never committed, so two PRs that each add an item never touch the same file '
      + '(engineering/decisions/2026-10-09-generated-indexes-uncommitted.md).',
    consume: '`grep -r` them in a repo checkout. Not in the npm package: their links point into `engineering/`.',
  },
  {
    prefix: 'agent-kit/',
    purpose:
      'The LLM agent kit, organized by task — `authoring/` (the deck canon, the '
      + 'cross-cutting rules, the modifier catalog and the Studio\'s own primer), '
      + '`layouts/` (one file per layout, plus an index to choose from), '
      + '`skills/` (creating a palette, layout, finish or lens from blank), '
      + '`review/` (a runnable self-contained deck checker and its rubric) and '
      + '`reference/` (the machine catalogs). For a model or coding agent that has '
      + 'to author a deck; every folder has its own README.',
    consume: 'Copy `dist/agent-kit/` wholesale; see its own `README.md`. Not in the npm package: take it from a repo build, the release zip, or Laticent/kits (`ai/`).',
  },
  {
    prefix: 'ui-kit/site/',
    purpose: 'The demo site for the React ui kit, from `tools/build-ui-kit.mjs`.',
    consume: 'Not in the npm package: the site is published from Laticent/kits.',
  },
  {
    prefix: 'ui-kit/ui/',
    purpose: 'The React ui kit to copy into an app: components, helpers and tokens.',
    consume: 'Read its own `README.md`.',
  },
  {
    prefix: 'design-kit/',
    purpose:
      'The Laticent design kit: Feybon\'s design system as Claude Code skills. A medium-neutral core '
      + '(taste, tokens, type, color, space, voice), review loops, and a web adapter (rem + clamp() type, '
      + 'a starter `tokens.css`) (engineering/decisions/2026-12-02-design-kit.md).',
    consume: 'Copy `dist/design-kit/skills/*` into `~/.claude/skills/`; see its own `README.md`. Not in the npm package: take it from a repo build or Laticent/skills (`plugins/design/`).',
  },
];

// Keyed by dist-relative POSIX path. `consume` is the public entry point or
// a short note on how the file is used.
const DESCRIPTIONS = {
  'slides.css': {
    purpose: 'The packed slide form, engine half: the engine scaffold and CSS scoped to `article.feybon > section`, plus the 16:9 slide box. Pair it with one `palette/<name>.slides.css` around the markup `render()` returns. 16:9 only, no panes.',
    consume: '`@laticent/feybon/slides.css`',
  },
  'feybon.css': {
    purpose: 'Engine bundle — the palette-blind layout system (layouts + modifiers, no color tokens).',
    consume: '`@laticent/feybon/css`',
  },
  'feybon-min.css': {
    purpose: 'Minified `feybon.css` — same engine, comments/whitespace stripped (Marp `@theme`/`@size` directives preserved). Production / CDN drop-in.',
    consume: '`@laticent/feybon/css/min`',
  },
  'feybon-default.css': {
    purpose: 'Zero-config drop-in: the engine flattened together with the default palette (cuoio), `@import` resolved at build time. Browser-droppable.',
    consume: '`@laticent/feybon/default`',
  },
  'feybon-default-min.css': {
    purpose: 'Minified `feybon-default.css` — the zero-config themed drop-in, compressed. The leanest single-file `<link>` for browser use.',
    consume: '`@laticent/feybon/default/min`',
  },
  'feybon-runtime.js': {
    purpose: 'Browser runtime transforms (chart-family, structure post-processing) — powers the web export, the marp-vscode preview, and (bundled) the Export-to-Marp zip\'s full-fidelity HTML route. esbuild IIFE.',
    consume: '`@laticent/feybon/runtime`',
  },
  'feybon-runtime-min.js': {
    purpose: 'Minified `feybon-runtime.js`. Production / CDN runtime drop-in.',
    consume: '`@laticent/feybon/runtime/min`',
  },
  'THIRD-PARTY-LICENSES.txt': {
    purpose: 'The verbatim MIT and SIL OFL 1.1 texts for the third-party files Feybon redistributes: Mermaid, the KaTeX and text font faces, dagre-d3-es, Lodash and Tabler Icons. Generated from `assets/licenses/` by `tools/build-third-party-licenses.js`; the Export-to-Marp bundle and the Marp kit both carry it.',
    consume: 'Ship it beside any of those files you redistribute.',
  },
  'feybon-dagre-min.js': {
    purpose: 'The dagre graph-layout engine (`dagre-d3-es`, MIT), tree-shaken to `layout` + `Graph`, as a standalone IIFE that installs `globalThis.__feybonDagre`. Load it with a `<script src>` BEFORE `feybon-runtime-min.js` on any page whose deck has a state chart — the runtime\'s layout pass reads that global synchronously on its first draw. Absent, a state chart that BRANCHES falls back to the reading-order grid a chain uses, drawing each branch as a skip (a different layout, not a blank one; the runtime says so on the console). Split out of the runtime bundle so a reader with no state chart does not fetch 25.9 KiB gzipped of layout engine.',
    consume: '`<script src="feybon-dagre-min.js">`, beside the runtime',
  },
  'feybon.js': {
    purpose: 'Feybon\'s own engine, bundled as a CLI — renders PDF, PPTX, and PNG directly (no Marp involved); the local engine graph inlined, node_modules deps left external. This is the package `bin`; it is not an import path (the root import `@laticent/feybon` is the engine, `lib/engine/index.js`).',
    consume: '`feybon` bin',
  },
  'feybon-runtime-preview-min.js': {
    purpose: 'The minified runtime as the website\'s slide preview loads it.',
    consume: 'Not in the npm package: the website build reads it.',
  },
  'feybon-glow-bake-min.js': {
    purpose: 'The part of the website\'s preview runtime that draws glows, loaded on demand.',
    consume: 'Not in the npm package: the website build reads it.',
  },
  'feybon-marp-min.css': {
    purpose: '`feybon-min.css` prepared for a Marp bundle.',
    consume: 'Not in the npm package: Export to Marp reads it.',
  },
  'feybon-marp-min.json': {
    purpose: 'The font files `feybon-marp-min.css` asks for, and checksums that show whether it is stale.',
    consume: 'Not in the npm package: Export to Marp reads it.',
  },
  'feybon-vscode-min.css': {
    purpose: 'The engine and every palette, shaped the way the VS Code Marp preview shapes them.',
    consume: 'Not in the npm package: the Marp kit carries it.',
  },
  'feybon-vscode-stub.css': {
    purpose: 'The theme name and slide sizes VS Code registers for the Marp kit.',
    consume: 'Not in the npm package: the Marp kit carries it.',
  },
  'feybon-vscode-bundle-min.css': {
    purpose: '`feybon-vscode-min.css` for an Export-to-Marp bundle.',
    consume: 'Not in the npm package: Export to Marp carries it.',
  },
  'feybon-vscode-bundle-stub.css': {
    purpose: '`feybon-vscode-stub.css` for an Export-to-Marp bundle.',
    consume: 'Not in the npm package: Export to Marp carries it.',
  },
  'feybon-min.js': {
    purpose: 'Minified `feybon.js` — the same CLI bundle compressed, shebang + executable bit preserved. Leaner install footprint; the bin stays the unminified file. Not exported: run it directly.',
    consume: '`node dist/feybon-min.js`',
  },
  'docs/layouts.json': {
    purpose: 'Machine-readable layout catalog (axes, tags, slots, skeletons, when/anti/related) — the JSON an agent or tool loads to pick a layout. A new field keeps `schemaVersion`; removing or renaming a field, or changing what one means, bumps it (design/design-system.md §7).',
    consume: 'load as JSON / `@laticent/feybon/layouts.json`',
  },
  'docs/layouts.pick.md': {
    purpose:
      'The layout PICK list — one line per layout (bucket, axes, capacity + escalation target, tags, neighbors, lead line). Skim or grep it to CHOOSE a layout; layouts.json is the full machine record, and the layout\'s own docs.md is for authoring inside it.',
    consume: 'read directly / grep',
  },
  'docs/layouts.md': {
    purpose: 'Canonical single-file layout reference (plain Markdown): every layout\'s slots, variants, when/why, anti-patterns. The browsable edition — live previews + an in-browser editor — is the docs-site layout pages.',
    consume: 'read directly / link from docs',
  },
};

/** dist-relative POSIX paths of every file under dist/, except README.md. */
function listDistFiles(dir, base = DIST) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listDistFiles(abs, base));
    } else {
      const rel = path.relative(base, abs).split(path.sep).join('/');
      if (rel !== 'README.md') out.push(rel);
    }
  }
  return out.sort();
}

function render() {
  const files = listDistFiles(DIST);
  const seenGroups = new Set();
  const rows = [];
  for (const rel of files) {
    const group = GROUPS.find((g) => rel.startsWith(g.prefix));
    if (group) {
      // One row for the whole folder, at the position of its first member.
      if (seenGroups.has(group.prefix)) continue;
      seenGroups.add(group.prefix);
      rows.push(`| \`${group.prefix}\` | ${group.purpose} | ${group.consume} |`);
      continue;
    }
    const d = DESCRIPTIONS[rel];
    const purpose = d ? d.purpose : '**TODO: describe this artifact in tools/build-dist-readme.js.**';
    const consume = d ? d.consume : '—';
    rows.push(`| \`${rel}\` | ${purpose} | ${consume} |`);
  }

  return `<!-- Auto-generated by tools/build-dist-readme.js — DO NOT EDIT.
     Regenerate: npm run dist-readme:build (part of npm run build). -->

# \`dist/\` — Feybon distribution artifacts

This folder holds the **generated** build outputs that Feybon ships. They are
produced by \`npm run build\` (~16s, no browser), each behind the ownership gate.
**Do not hand-edit anything in this folder** — including this README; edit the
generators in \`tools/\` instead.

**\`dist/\` is NOT COMMITTED.** It is in \`.gitignore\`: two PRs that both regenerated
these files conflicted in the merge queue with certainty, and the loser was ejected
with its auto-merge flag silently cleared. Build it; don't expect a checkout to have
it. The npm package is unaffected — \`files\` in package.json whitelists \`dist/\`,
which takes precedence over \`.gitignore\`, and \`prepack\` builds it at publish time.
See \`engineering/decisions/2026-08-17-generated-bundles-uncommitted.md\`.

The package \`exports\` map most named subpaths to these files — see the repo
\`README.md\` for the full entry-point table.

| File | Purpose | Consume via |
|---|---|---|
${rows.join('\n')}

> Regression-baseline PDFs and \`*.gallery.md\` files are **not** part of the
> distribution — they stay in git but are excluded from the npm tarball. See
> the \`files\` allowlist in \`package.json\`.
`;
}

function main() {
  const content = render();

  if (check) {
    const current = fs.existsSync(OUT_FILE) ? fs.readFileSync(OUT_FILE, 'utf8') : '';
    if (current !== content) {
      console.error('✗ dist/README.md is stale relative to dist/ contents');
      console.error('  Run: npm run dist-readme:build');
      console.error('  Bypass (last resort): git commit --no-verify');
      process.exit(1);
    }
    process.exit(0);
  }

  fs.writeFileSync(OUT_FILE, content);
  if (!silent) console.log(`[build-dist-readme] ${path.relative(ROOT, OUT_FILE)}`);
}

main();
