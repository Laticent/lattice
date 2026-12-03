#!/usr/bin/env node
/**
 * Generate dist/README.md — the index for the distribution folder.
 *
 * dist/ holds the shipped, committed build artifacts: the CSS bundles, the
 * runtime bundle, the bundled emulator CLI, and the canonical component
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
// own row. Listing a font binary beside `lattice.css` as if a reader chooses
// between them is noise, and it is worse than noise when the row reads
// "TODO: describe this artifact": one feature nearly doubled this file's TODO
// count while adding a single deliverable.
const GROUPS = [
  {
    prefix: 'styles-min/',
    purpose:
      'The minified twin of `styles/`: the same ids, file names and order, each module minified. '
      + 'Concatenated with nothing between them the files are `lattice-min.css` byte for byte.',
    consume: 'Read `manifest.json`, then fetch the module files you need in order. Module files keep `lattice-min.css`\'s `fonts/` URLs, so resolve them against `dist/`.',
  },
  {
    prefix: 'styles/',
    purpose:
      '`lattice.css` cut into ordered style modules plus `manifest.json` (id, file, UTF-8 bytes, SHA-256, source). '
      + 'Joined in manifest order they are `lattice.css` byte for byte. The groundwork for loading only the CSS a deck uses.',
    consume: 'Read `manifest.json`, then fetch the module files you need in order. Module files keep `lattice.css`\'s `fonts/` URLs, so resolve them against `dist/`.',
  },
  {
    prefix: 'marp-kit/',
    purpose:
      'The copy-and-go Marp kit — engine, default palette, runtime, Mermaid, fonts, '
      + 'a marp-cli config, VS Code settings, LICENSE/NOTICE, and a self-documenting '
      + '`Sample-Deck.md`. Copy the folder, open it in VS Code, start editing.',
    consume: 'Copy `dist/marp-kit/` wholesale; see its own `README.md`. Not in the npm package: take it from a repo build, the release zip, or the `dist-kits` branch.',
  },
  {
    prefix: 'palettes/',
    purpose:
      'Two files per shipped palette. `<name>.css` is its tokens with every `@import` resolved (a dark '
      + 'variant carries its base), for a bundler or your own UI, since a bundler cannot resolve the Marp '
      + 'theme file\'s `@import \'lattice\'`; it is not a slide renderer. `<name>.slides.css` is the same '
      + 'tokens scoped to each slide, the second half of the packed slide form (with `slides.css`).',
    consume: '`import \'@laticent/lattice/palette/<name>.css\';` · `import \'@laticent/lattice/palette/<name>.slides.css\';`',
  },
  {
    prefix: 'engineering/',
    purpose:
      'The contributor indexes — `capabilities.md` (every npm script, tool and framework), '
      + '`codemap.md` (what lives where: every folder, code part, plugin and workspace library), '
      + '`decisions.md` (one row per decision note) and `gotchas.md` (one row per gotcha). Each is '
      + 'generated and never committed, so two PRs that each add an item never touch the same file '
      + '(engineering/decisions/2026-10-09-generated-indexes-uncommitted.md).',
    consume: '`grep` them in a repo checkout. Not in the npm package: their links point into `engineering/`. Also published on the `dist-kits` branch.',
  },
  {
    prefix: 'agent-kit/',
    purpose:
      'The LLM agent kit, organized by task — `authoring/` (the deck canon, the '
      + 'cross-cutting rules, the modifier catalog and the Studio\'s own primer), '
      + '`components/` (one file per component, plus an index to choose from), '
      + '`skills/` (creating a theme, component, finish or lens from blank), '
      + '`review/` (a runnable self-contained deck checker and its rubric) and '
      + '`reference/` (the machine catalogs). For a model or coding agent that has '
      + 'to author a deck; every folder has its own README.',
    consume: 'Copy `dist/agent-kit/` wholesale; see its own `README.md`. Not in the npm package: take it from a repo build, the release zip, or the `dist-kits` branch.',
  },
  {
    prefix: 'design-kit/',
    purpose:
      'The Laticent design kit: Lattice\'s design language as Claude Code skills. Foundations '
      + '(taste, tokens, type, color, space, voice) for any web app, review loops, the Lattice deck '
      + 'skills, a starter `tokens.css` and a plugin manifest (engineering/decisions/2026-12-02-design-kit.md).',
    consume: 'Copy `dist/design-kit/skills/*` into `~/.claude/skills/`; see its own `README.md`. Not in the npm package: take it from a repo build or the `dist-kits` branch.',
  },
];

// Keyed by dist-relative POSIX path. `consume` is the public entry point or
// a short note on how the file is used.
const DESCRIPTIONS = {
  'slides.css': {
    purpose: 'The packed slide form, engine half: the engine scaffold and CSS scoped to `article.lattice > section`, plus the 16:9 slide box. Pair it with one `palette/<name>.slides.css` around the markup `render()` returns. 16:9 only, no panes.',
    consume: '`@laticent/lattice/slides.css`',
  },
  'lattice.css': {
    purpose: 'Engine bundle — the palette-blind layout system (layouts + modifiers, no color tokens).',
    consume: '`@laticent/lattice/css`',
  },
  'lattice-min.css': {
    purpose: 'Minified `lattice.css` — same engine, comments/whitespace stripped (Marp `@theme`/`@size` directives preserved). Production / CDN drop-in.',
    consume: '`@laticent/lattice/css/min`',
  },
  'lattice-default.css': {
    purpose: 'Zero-config drop-in: the engine flattened together with the default palette (cuoio), `@import` resolved at build time. Browser-droppable.',
    consume: '`@laticent/lattice/default`',
  },
  'lattice-default-min.css': {
    purpose: 'Minified `lattice-default.css` — the zero-config themed drop-in, compressed. The leanest single-file `<link>` for browser use.',
    consume: '`@laticent/lattice/default/min`',
  },
  'lattice-emoji.css': {
    purpose: 'Retired: Noto Color Emoji now ships inside `lattice.css` as sliced woff2. This file is empty and stays only so existing imports resolve.',
    consume: '`@laticent/lattice/dist/lattice-emoji.css` (no longer needed)',
  },
  'lattice-runtime.js': {
    purpose: 'Browser runtime transforms (chart-family, structure post-processing) — powers the web export, the marp-vscode preview, and (bundled) the Export-to-Marp zip\'s full-fidelity HTML route. esbuild IIFE.',
    consume: '`@laticent/lattice/runtime`',
  },
  'lattice-runtime-min.js': {
    purpose: 'Minified `lattice-runtime.js` — no inline source map. Production / CDN runtime drop-in.',
    consume: '`@laticent/lattice/runtime/min`',
  },
  'THIRD-PARTY-LICENSES.txt': {
    purpose: 'The verbatim MIT and SIL OFL 1.1 texts for the third-party files Lattice redistributes: Mermaid, the KaTeX and text font faces, dagre-d3-es, Lodash and Tabler Icons. Generated from `assets/licenses/` by `tools/build-third-party-licenses.js`; the Export-to-Marp bundle and the Marp kit both carry it.',
    consume: 'Ship it beside any of those files you redistribute.',
  },
  'lattice-dagre-min.js': {
    purpose: 'The dagre graph-layout engine (`dagre-d3-es`, MIT), tree-shaken to `layout` + `Graph`, as a standalone IIFE that installs `globalThis.__latticeDagre`. Load it with a `<script src>` BEFORE `lattice-runtime-min.js` on any page whose deck has a state chart — the runtime\'s layout pass reads that global synchronously on its first draw. Absent, a state chart that BRANCHES falls back to the reading-order grid a chain uses, drawing each branch as a skip (a different layout, not a blank one; the runtime says so on the console). Split out of the runtime bundle so a reader with no state chart does not fetch 25.9 KiB gzipped of layout engine.',
    consume: '`<script src="lattice-dagre-min.js">`, beside the runtime',
  },
  'lattice.js': {
    purpose: 'Lattice\'s own engine, bundled as a CLI — renders PDF, PPTX, and PNG directly (no Marp involved); the local engine graph inlined, node_modules deps left external. This is the package `bin`; it is not an import path (the root import `@laticent/lattice` is the engine, `lib/engine/index.js`).',
    consume: '`lattice` bin',
  },
  'lattice-min.js': {
    purpose: 'Minified `lattice.js` — the same CLI bundle compressed, shebang + executable bit preserved. Leaner install footprint; the bin stays the unminified file. Not exported: run it directly.',
    consume: '`node dist/lattice-min.js`',
  },
  'docs/components.json': {
    purpose: 'Machine-readable component catalog (axes, tags, slots, skeletons, when/anti/related) — the JSON an agent or tool loads to pick a component. A new field keeps `schemaVersion`; removing or renaming a field, or changing what one means, bumps it (design/design-system.md §7).',
    consume: 'load as JSON / `@laticent/lattice/dist/docs/components.json`',
  },
  'docs/components.pick.md': {
    purpose:
      'The component PICK list — one line per component (bucket, axes, capacity + escalation target, tags, neighbors, purpose). Skim or grep it to CHOOSE a component; components.json is the full machine record, and the component\'s own docs.md is for authoring inside it.',
    consume: 'read directly / grep',
  },
  'docs/components.md': {
    purpose: 'Canonical single-file component reference (plain Markdown): every component\'s slots, variants, when/why, anti-patterns. The browsable edition — live previews + an in-browser editor — is the docs-site component pages.',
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

# \`dist/\` — Lattice distribution artifacts

This folder holds the **generated** build outputs that Lattice ships. They are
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
