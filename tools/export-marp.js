#!/usr/bin/env node
/**
 * export-marp — produce a portable, self-contained bundle of a Lattice deck for
 * use outside Lattice ("Marp is an export target, not a live render path").
 *
 * See engineering/decisions/2026-06-13-export-to-marp.md. The bundle is a
 * MARP-NATIVE artifact (rendered with marp-cli / the VS Code extension, NOT
 * Lattice's engine):
 *   <name>/
 *     <name>.md            — splits BAKED into literal `---` (lib/core/bake-splits.js),
 *                            local image + front-matter `logo:` paths localized into
 *                            assets/, Marp's keys left in the front matter and every
 *                            Lattice key moved into the SETTINGS BLOCK under it, read
 *                            live by every host (lib/core/settings-block.js),
 *                            runtime <script> tags (mermaid + lattice-runtime)
 *                            plus this export's OWN settings block
 *                            (lib/core/export-settings.js — today the overflow-marker
 *                            level; producer choices, not deck front matter)
 *     lattice.css          — the palette-blind engine stylesheet (minified)
 *     fonts/*.woff2        — every face lattice.css's @font-face srcs point at
 *     palettes/<palette>.css — the deck's palette (+ -dark) and every palette either extends
 *                            (paletteClosure, from THEME_EDGES), minified (from dist/palettes-min/)
 *     lattice-runtime-min.js,
 *     mermaid-v11-min.js   — render diagrams + layouts when opened as HTML
 *     .vscode/settings.json — registers the themes for the Marp VS Code preview
 *     .vscode/extensions.json — makes VS Code offer to install Marp for VS Code
 *     .vscode/tasks.json   — the "Marp: export …" tasks under Terminal → Run Task…
 *     marp.config.cjs      — registers the themeSet for `marp-cli`
 *     package.json         — pins @marp-team/marp-cli (the only dep)
 *     assets/              — every local image the deck references
 *     README.md            — step-by-step VS Code + marp-cli quick starts, troubleshooting, fidelity
 *     AGENTS.md            — entrypoint for an AI agent (default; --no-agent omits)
 *     agent/layouts.json — the Lattice layout catalog (capacity included)
 *
 * Usage:
 *   node tools/export-marp.js <deck.md> <out-dir-or-zip> [palette]
 *                             [--no-agent] [--overflow-marker=author|reader|off]
 *                             [--default-plugins=a,b|none] [--disable-plugin=a,b]
 *
 * `--default-plugins` / `--disable-plugin` are the render CLI's plugin knobs (lattice.js),
 * in the `=` form only (a bare value would read as a positional argument):
 * the deck is admitted under them (lib/plugins/host-grammar.mjs `admitPlugins`) and the plugins left
 * off ride in the bundle's settings block (`pluginsOff`), which the bundled runtime reads before it
 * draws anything — Marp renders the deck, so the engine's own marker is never written. MATH is
 * typeset at export (lib/export/marp-bundle-math.js) and Marp's own typesetter is always off in the
 * bundle's marp.config.cjs; with the math plugin off, the TeX is left as written.
 *
 * `--overflow-marker` decides who the overflow signal in the rendered bundle is
 * addressed to — see lib/core/resolve-overflow-marker.js. It is an EXPORT setting,
 * never a deck key: the same source is previewed while authoring, exported for a
 * recipient, and printed to PDF, and those three want different answers. Resolution
 * is `--overflow-marker` (this export) → `LATTICE_OVERFLOW_MARKER` (every export
 * from this checkout) → `reader`. The console says which one won.
 *
 * The chosen level is recorded in the bundle's export-settings block, NOT in the
 * deck's front matter — so re-exporting a bundle's own `.md` starts from your
 * current inputs rather than inheriting the previous export's, and Lattice's own
 * render paths strip the block so a bundle-derived deck cannot inherit it either.
 *
 * Fidelity: the baked `.md` + themes + fonts split, style, and TYPESET correctly
 * in ANY Marp tool. The generated marp.config.cjs sets `html` to an allowlist of the
 * tags a deck may write, and an `engine:` plugin passes the deck's trailing runtime
 * <script> tags (lib/export/marp-bundle-html.js) — without them marp-core escapes the
 * tags into visible text and the runtime never loads, so Mermaid and every JS-driven
 * structural layout (split panels, the chart family) come out as bare markdown. WITH it,
 * marp-cli's own headless browser runs the runtime while rendering, so `npm run
 * pdf` / `npm run html` carry every layout, the deck-wide registers, and
 * Mermaid — with the exceptions `lib/export/marp-fidelity.js` enumerates (printed
 * into the generated README; not counted here, since the count moves). The
 * marp-vscode PREVIEW pane runs the runtime only at VS Code's **Disable** preview
 * security level; at the default (Strict) it shows palette + CSS layout only
 * (measured, engineering/gotchas/vscode.md). The generated README walks the reader to
 * Disable, and its every step was done on a real VS Code, not inferred.
 * Exit 0 on success, 1 on usage/IO error.
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { DEFAULT_PALETTE } = require('../lib/core/default-palette');
const { bakeSplits, bakeHidden, bakePositional, stripPaneMarkers } = require('../lib/core/bake-splits');
const { liftImageBgImages } = require('../lib/core/bg-image-lift');
const { recordsToComments } = require('../lib/core/meta-door.mjs');
const { withoutLegacySettings } = require('../lib/core/without-legacy-settings.mjs');
const { notesToMarp } = require('../lib/authoring/notes-core.js');
const { withMarpDirectivesOnly } = require('../lib/export/marp-directives.js');
const { sampleName } = require('../lib/core/remote-ref');
const { appendAutoGlossary } = require('../lib/core/glossary-auto.mjs');
const { fillAutoAgenda } = require('../lib/core/agenda-autofill');
const { isKnownOverflowMarker } = require('../lib/core/resolve-overflow-marker');
const { formatRefusedHtml } = require('../lib/export/marp-bundle-html');
const {
  STATIC_ASSETS, AGENT_ASSETS, MARP_SHEET, prepareMarpSheet, marpScopableCss, withoutEmojiFont, marpConfigCjs, withRuntimeScriptsReport, withImageRecordsAsMarp, packageJson,
  safeName, vscodeSettings, vscodeThemeStubs, vscodeStubPath, vscodeExtensions, vscodeTasks, readme, agentsMd, resolveExportOverflowMarker, OVERFLOW_MARKER_LEVELS,
  mapImageRefs, mapFrontMatterLogo,
} = require('../lib/export/marp-bundle');
const { withSlideOnlySpotted } = require('../lib/core/marp-slide-only');

const ROOT = path.join(__dirname, '..');

function die(msg) { console.error(`export-marp: ${msg}`); process.exit(1); }

/**
 * The deck read — this path's ONLY ingest of author markdown, and therefore a LINE-ENDING
 * BOUNDARY: LF endings, no leading BOM, made canonical here so no reader downstream has to
 * remember (`engineering/decisions/2026-08-04-line-endings-lf-boundaries.md`).
 *
 * It was missing, and that is #1388. `readTheme` below anchors on `^---`, which a BOM
 * defeats outright, so a deck saved by Notepad or PowerShell `>` exported to a Marp bundle
 * carrying the DEFAULT palette's theme files while its own front matter declared another —
 * #1349 recurring one file over, at the ninth ingest. Measured on a `theme: cuoio` deck:
 * before, the bundle shipped `palettes/indaco*.css`; after, `palettes/cuoio*.css`, and the
 * bundle is otherwise identical to the same deck's LF twin.
 *
 * `\r\n?` covers Windows CRLF and classic-Mac lone CR at identical cost; a reader-style
 * `\r?\n` structurally cannot match a lone CR. It is a no-op on an already-LF deck.
 *
 * Named rather than inlined so `test/unit/core/line-endings.test.js` can drive the real
 * boundary instead of a copy of it. Listed in SANCTIONED_EOL_BOUNDARIES
 * (tools/check-ownership.js) — the gate is what makes that list a fact rather than a claim.
 */
function readDeckSource(deckPath) {
  return fs.readFileSync(deckPath, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

/**
 * The theme files the bundle ships for `palette`: the palette and its `-dark`
 * companion, each preceded by every palette it extends (parent-first, deduped).
 * `lattice` is not a theme edge — it ships as lattice.css via STATIC_ASSETS.
 */
function paletteClosure(palette) {
  const { themeChain } = require('../lib/palette/chain.mjs');
  const { THEME_EDGES } = require('../lib/palette/edges.generated.mjs');
  const out = [];
  for (const root of [palette, `${palette}-dark`]) {
    for (const name of themeChain(root, THEME_EDGES)) if (!out.includes(name)) out.push(name);
  }
  return out;
}

/**
 * Read the deck's palette from its front matter, or null — through the shared top-level reader the
 * CLI and the engine use (`topLevelRegisterValue`), so a preset that recommends a
 * `palette:` (engineering/decisions/2026-11-20-deck-preset-study.md §5 D1) picks the palette the bundle
 * ships, and a trailing YAML comment (`palette: cuoio  # brand`) no longer drops the deck to the default
 * while the engine renders `cuoio`.
 */
function readTheme(src) {
  // A bundle deck being re-exported carries its palette as Marp's `theme:`: fold it back first, as the engine reads it.
  src = require('../lib/core/settings-block-fold').foldSettingsBlock(src);
  // The `^---\r?\n` anchor is deliberate: it reads the deck as `readDeckSource` hands it, so the
  // ingest boundary stays the one place a BOM or a lone CR is folded (test/unit/core/line-endings.test.js).
  const m = src.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
  if (!m) return null;
  const t = require('../lib/core/front-matter-key').topLevelRegisterValue(m[1].replace(/\r$/gm, ''), 'palette');
  return t && /^[A-Za-z0-9_-]+$/.test(t) ? t : null;
}

/**
 * Copy one local file reference into <dest>/assets and return its new relative
 * path, or null when there is nothing to copy (a remote URL, or a dangling ref —
 * left as authored). `copied` is the caller's dedupe map, shared across every
 * reference in the deck so the same file is copied once and a same-named
 * DIFFERENT file can't clobber it.
 */
function localizeOne(url, deckDir, destDir, copied) {
  if (/^(https?:|data:|\/\/)/i.test(url)) return null;
  // `decodeURI` THROWS on a lone `%` — and `logo: assets/logo-50%.png` is an
  // ordinary filename a designer produces. Unhandled, it killed the export with a
  // URIError after the bundle directory had already been created, leaving a
  // half-written bundle behind. An undecodable ref is treated as authored.
  let decoded;
  try { decoded = decodeURI(url); } catch (_e) { decoded = url; }
  // `sample:<name>` is Lattice's own sample art (lib/samples/), wherever the deck sits.
  // Marp cannot read the prefix, so the file is copied in like any other local picture.
  const sample = sampleName(url);
  const abs = sample ? path.join(ROOT, 'lib', 'samples', sample) : path.resolve(deckDir, decoded);
  // `isFile` rather than `existsSync`: `logo: .` resolved to a DIRECTORY and
  // `copyFileSync` threw EISDIR, same half-written-bundle outcome.
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return null;
  if (copied.has(abs)) return copied.get(abs);
  const assetsDir = path.join(destDir, 'assets');
  fs.mkdirSync(assetsDir, { recursive: true });
  let base = path.basename(abs);
  while (fs.existsSync(path.join(assetsDir, base)) && [...copied.values()].indexOf(`assets/${base}`) < 0) {
    base = `_${base}`;
  }
  // A picture leaves without its metadata (EXIF, a phone's location, XMP, text chunks, comments), cut by the image
  // library's cleaner, the one the Studio's intake, the `.lattice` packer, the PDF writer and the player use
  // (`@laticent/lastra` `cleanerFor`). The pixels are untouched; a picture already clean is copied byte for byte. One
  // the cleaner cannot parse is not copied at all, and is named: never shipped as it is. Other files (an SVG, a font)
  // are copied as they are.
  const { cleanerFor, imageFormat, IMAGE_MIME } = require('@laticent/lastra');
  const raw = fs.readFileSync(abs);
  const format = imageFormat(new Uint8Array(raw));
  const cleaner = format ? cleanerFor(IMAGE_MIME[format]) : undefined;
  let bytes = raw;
  if (cleaner) {
    const cleaned = cleaner(new Uint8Array(raw));
    if (!cleaned) {
      console.warn(`  ⚠ asset: ${path.relative(process.cwd(), abs)} is not copied: it does not read as a whole ${format.toUpperCase()} file, so its metadata cannot be removed`);
      copied.set(abs, null);
      return null;
    }
    bytes = Buffer.from(cleaned);
  } else if (format === 'svg') {
    // An SVG can carry pictures of its own (`<image href="data:image/jpeg;base64,…">`): each is cleaned by the player's
    // rule (lib/export/player-images.mjs `cleanSvgText`), and the SVG is otherwise copied byte for byte.
    const { cleanSvgText } = require('../lib/export/player-images.mjs');
    const svg = cleanSvgText(raw.toString('utf8'));
    for (const why of svg.refused) console.warn(`  ⚠ asset: ${path.relative(process.cwd(), abs)}: ${why}`);
    if (svg.cleaned || svg.refused.length) bytes = Buffer.from(svg.text, 'utf8');
  }
  fs.writeFileSync(path.join(assetsDir, base), bytes);
  const rel = `assets/${base}`;
  copied.set(abs, rel);
  // Name what was copied and WHERE IT CAME FROM. A deck's asset refs are paths,
  // and a path can point anywhere the exporting user can read — `logo:
  // ../.ssh/id_rsa` copies that file into a bundle they then forward. The
  // traversal predates front matter becoming a channel for it (a body
  // `![](../../secret)` did the same), and confining it would break the repo's own
  // decks, which legitimately reach out of their directory
  // (`logo: ../lib/base/_logo/acme-logo.svg`). What was missing is that the
  // summary said "assets: 1" and nothing else, so an unexpected file was
  // invisible. Now every copy is on stdout beside its resolved source.
  console.log(`  asset: ${path.relative(process.cwd(), abs)} → ${rel}`);
  return rel;
}

/**
 * Localize local image references into assets/ and rewrite their paths. Handles
 * Markdown images `![alt](path)` / `![bg ...](path)`; leaves remote URLs
 * (http/https/data:) untouched. Copies each unique local file into <dest>/assets.
 */
function localizeAssets(body, deckDir, destDir, copied = new Map()) {
  const out = mapImageRefs(body, (url) => localizeOne(url, deckDir, destDir, copied));
  return { body: out, count: [...copied.values()].filter(Boolean).length };
}

/**
 * Localize the asset a FRONT-MATTER register points at — today just `logo:`.
 *
 * Markdown image refs were localized from the start; front matter was not, so a
 * deck with `logo: brand/mark.svg` exported a bundle whose logo was a broken
 * image on every slide. That was invisible while the register itself never
 * survived the export at all; now that the baked front matter carries it, the
 * file has to come along too.
 */
function localizeFrontMatter(fm, deckDir, destDir, copied) {
  // `mapFrontMatterLogo` (lib/export/marp-bundle.js) matches the same shape the runtime and
  // the engine read, so the exporter never skips a ref the reader then resolves.
  return mapFrontMatterLogo(fm, (url) => localizeOne(url, deckDir, destDir, copied));
}

function copyInto(srcAbs, destAbs) {
  fs.mkdirSync(path.dirname(destAbs), { recursive: true });
  fs.copyFileSync(srcAbs, destAbs);
}

/**
 * Copy a stylesheet through `marpScopableCss` — the leading-`:is()` distribution
 * marp-core's scoper needs (see lib/export/marp-bundle.js). Every CSS file in the
 * bundle goes through it: lattice.css AND each palette, since a palette can lead
 * a rule with the same dual-surface head.
 */
function copyCssInto(srcAbs, destAbs) {
  fs.mkdirSync(path.dirname(destAbs), { recursive: true });
  fs.writeFileSync(destAbs, marpScopableCss(withoutEmojiFont(fs.readFileSync(srcAbs, 'utf8'))));
}

/**
 * The engine stylesheet ready for the bundle, and the font files it asks for. `npm run build` works both out once
 * (tools/build-marp-sheet.js, `MARP_SHEET`); this uses that pair when its fingerprints match the sheets on disk and the
 * lib/ code that prepares them, and works them out here when the pair is missing or stale, so the bundle is the same either way.
 * @param {string} [root]  the checkout whose dist/ it reads
 * @returns {{ css: string, fonts: {from: string, to: string}[] }}
 */
function marpSheet(root = ROOT) {
  const source = fs.readFileSync(path.join(root, MARP_SHEET.from));
  try {
    const facts = JSON.parse(fs.readFileSync(path.join(root, MARP_SHEET.facts), 'utf8'));
    const prepared = fs.readFileSync(path.join(root, MARP_SHEET.prepared));
    const { fingerprint, codeFingerprint } = require('./build-marp-sheet.js');
    const same = (buf, want) => buf.length === want?.bytes && fingerprint(buf.toString('utf8')).sha256 === want.sha256;
    const sameCode = Array.isArray(facts.code?.files) && codeFingerprint(facts.code.files).sha256 === facts.code.sha256;
    if (same(source, facts.source) && same(prepared, facts.prepared) && sameCode && Array.isArray(facts.fonts)) {
      return { css: prepared.toString('utf8'), fonts: facts.fonts };
    }
  } catch {}
  return prepareMarpSheet(source.toString('utf8'));
}

/**
 * Say — on the author's console, every export — which overflow policy the bundle
 * ships with and how to find out whether it will actually fire.
 *
 * WHY A DISCLOSURE AND NOT A MEASUREMENT. export-marp never renders: it bakes
 * source transforms and copies files, which is why it finishes in about a second.
 * Measuring overflow needs a real layout in a real browser, and the tool that
 * does that already exists — `lattice.js` prints the
 * "⚠ OVERFLOW — N slides … CLIPPED … pages X, Y" line from the same probe
 * (lib/core/overflow-probe.js) the runtime uses. So this line states what the
 * export KNOWS (the policy it just wrote) and names the command that knows the
 * rest, rather than implying a check it did not run (HARD RULE #23).
 *
 * `off` gets a louder line than the other two, because it is the only level where
 * the artifact itself will not tell anyone: a clipped slide looks finished.
 */
function printOverflowPolicy(marker, source, deckPath) {
  const WHAT = {
    author: 'the red ring, an "Overflows" tab, per-cell "Fix Me" overlays, and the type-floor alarm',
    reader: 'a calm "Content clipped" pill — the loss is stated plainly, with no QA chrome',
    off: 'nothing — a clipped slide will look finished',
  };
  console.log(`  overflow marker: ${marker} (${source}) — a reader sees ${WHAT[marker]}.`);
  if (marker === 'off') {
    console.warn('  ⚠ With `off`, this console is the ONLY channel that can tell you a slide clips,');
    console.warn('    and this export did not render, so it did not check.');
  }
  // Quoted: an unquoted `Q3 Board Review.md` printed a command that fails on its
  // first argument — the exact bug lib/export/marp-bundle.js's `safeName` records.
  console.log(`    export-marp does not render, so it cannot measure overflow. To check: `
    + `\`npx lattice "${deckPath}" /tmp/check.pdf\` — it prints the clipped pages.`);
}

/**
 * The bundle's Markdown with each `bleed` slide's ink baked in (lib/export/marp-bleed-ink.js decides what qualifies and writes
 * it; lib/core/bleed-ink.mjs picks the ink). The photos are the bundle's own files, confined to `dest`; their heading bands are
 * read in a headless Chromium by tools/bleed-ink-sampler.cjs, run only when a slide qualifies. Anything that fails leaves the
 * Markdown as it was: the slide keeps the ink its author gave it.
 */
function withBundledBleedInk(markdown, dest, fm) {
  const { bleedInkSlides, withBleedInk, keyOf } = require('../lib/export/marp-bleed-ink.js');
  const { bleedSampleRect, bleedBandFor, bleedInkOfPixels } = require('../lib/core/bleed-ink.js');
  const slides = bleedInkSlides(markdown);
  if (!slides.length) return markdown;
  const { readDimensions } = require('../lib/core/image-dimensions.js');
  const { sizeFor } = require('../lib/core/sizes');
  const size = /^size[ \t]*:[ \t]*["']?([\w:/.-]+)/m.exec(fm || '')?.[1];
  const geom = sizeFor(size);
  const types = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml' };
  const root = fs.realpathSync(dest);
  const jobs = [];
  const seen = new Set();
  // One job per band and photo: a centered layout reads the middle of the photo, the rest its top.
  for (const s of slides) {
    const key = keyOf(s.classes, s.url);
    if (seen.has(key)) continue;
    seen.add(key);
    let real;
    try { real = fs.realpathSync(path.resolve(dest, decodeURI(s.url))); } catch { continue; }
    if (!real.startsWith(root + path.sep)) continue;
    const mime = types[path.extname(real).toLowerCase()];
    const dims = mime ? readDimensions(real) : null;
    const rect = dims ? bleedSampleRect(dims.w, dims.h, parseFloat(geom.width), parseFloat(geom.height), bleedBandFor(s.classes)) : null;
    if (rect) jobs.push({ key, file: real, mime, rect, w: 32, h: Math.max(1, Math.round((32 * rect.h) / rect.w)) });
  }
  if (!jobs.length) return markdown;
  // Bounded: a browser that will not start costs the export at most this, and the slides keep their author's ink.
  const run = require('node:child_process').spawnSync(process.execPath, [path.join(__dirname, 'bleed-ink-sampler.cjs')], { input: JSON.stringify(jobs), encoding: 'utf8', timeout: 45000 });
  let pixels = {};
  try { pixels = JSON.parse(run.stdout || '{}'); } catch { pixels = {}; }
  const inkByKey = new Map(jobs.map((j) => [j.key, pixels[j.key] ? bleedInkOfPixels(pixels[j.key]) : null]));
  return withBleedInk(markdown, inkByKey);
}

function main(argv) {
  // The agent kit (AGENTS.md + the layout catalog) ships by DEFAULT so a
  // recipient's AI agent can extend the deck; `--no-agent` produces a lean,
  // Marp-only bundle.
  const includeAgent = !argv.includes('--no-agent');
  // `--overflow-marker=<level>` — this export's answer. `LATTICE_OVERFLOW_MARKER`
  // below is the standing one for this checkout. Neither reads the deck.
  const markerArgs = argv.filter((a) => a === '--overflow-marker' || a.startsWith('--overflow-marker='));
  const strayMarker = argv.find((a) => a.startsWith('--overflow-marker') && !markerArgs.includes(a));
  if (strayMarker) die(`unknown flag '${strayMarker}' (did you mean --overflow-marker=…?)`);
  if (markerArgs.length > 1) die('--overflow-marker given more than once');
  const markerFlag = markerArgs.length
    ? markerArgs[0].slice('--overflow-marker'.length).replace(/^=/, '')
    : null;
  // The plugin knobs, `=` form only (a bare value would read as a positional argument).
  const listFlag = (flag) => {
    const hits = argv.filter((a) => a === flag || a.startsWith(`${flag}=`));
    if (hits.some((a) => !a.startsWith(`${flag}=`))) die(`${flag} takes its value after '=' (${flag}=a,b)`);
    if (!hits.length) return undefined;
    return hits.flatMap((a) => a.slice(flag.length + 1).split(',')).map((n) => n.trim()).filter(Boolean);
  };
  const { PLUGIN_NAMES } = require('../lib/plugins/blocks.generated.mjs');
  const disabledPlugins = listFlag('--disable-plugin') || [];
  const rawDefaults = listFlag('--default-plugins');
  // As the render CLI: an empty list is a mistake, `none` is the empty set.
  if (rawDefaults && !rawDefaults.length) die("--default-plugins needs plugin names or 'none'");
  const defaultPlugins = rawDefaults && (rawDefaults.length === 1 && rawDefaults[0] === 'none' ? [] : rawDefaults);
  for (const n of disabledPlugins) {
    if (!PLUGIN_NAMES.includes(n)) die(`--disable-plugin: no plugin is named "${n}" (plugins: ${PLUGIN_NAMES.join(', ')})`);
  }
  {
    const { PLUGIN_GRAMMAR } = require('../lib/plugins/grammar.generated.mjs');
    const embedded = new Set(PLUGIN_GRAMMAR.filter((g) => g.embedded).map((g) => g.name));
    for (const n of disabledPlugins) if (embedded.has(n)) die(`--disable-plugin: "${n}" is an embedded plugin, part of how Lattice reads and draws a slide, and cannot be switched off`);
  }
  for (const n of defaultPlugins || []) {
    if (!PLUGIN_NAMES.includes(n)) die(`--default-plugins: no plugin is named "${n}" (plugins: ${PLUGIN_NAMES.join(', ')}; or none)`);
  }
  const [deckPath, outArg, paletteArg] = argv.filter((a) => !a.startsWith('--'));
  if (!deckPath || !outArg) {
    die('usage: node tools/export-marp.js <deck.md> <out-dir-or-zip> [palette] [--no-agent] '
      + `[--overflow-marker=${OVERFLOW_MARKER_LEVELS.join('|')}]`);
  }
  if (markerFlag !== null && !isKnownOverflowMarker(markerFlag)) {
    die(`--overflow-marker must be one of ${OVERFLOW_MARKER_LEVELS.join(', ')} (got '${markerFlag}')`);
  }
  // The CLI's WORKSPACE-level answer — the standing choice for every export from
  // this checkout, where the Studio has a settings toggle beside `pdfPages`. An env
  // var rather than a config file: there is no lattice config format to add a key
  // to, and inventing one for a single setting is the larger change. A stale value
  // here falls back rather than dying (unlike the flag, which you just typed).
  const resolvedMarker = resolveExportOverflowMarker({
    chosen: markerFlag,
    workspace: process.env.LATTICE_OVERFLOW_MARKER ?? null,
  });
  const marker = resolvedMarker.marker;
  // Name the INPUT, not the abstract tier. `resolveExportOverflowMarker` speaks in
  // tiers because the Studio shares it, but the CLI has no "workspace" — printing
  // that word sent a reader looking for a setting this tool does not have.
  const markerSource = { 'this export': '--overflow-marker', 'workspace setting': 'LATTICE_OVERFLOW_MARKER' }[resolvedMarker.source]
    || resolvedMarker.source;
  for (const bad of resolvedMarker.ignored) {
    const where = bad.tier === 'this export' ? '--overflow-marker' : 'LATTICE_OVERFLOW_MARKER';
    console.warn(`  ⚠ ${where}='${bad.value}' ignored — ${bad.reason || `not one of ${OVERFLOW_MARKER_LEVELS.join(', ')}`}.`);
  }
  if (!fs.existsSync(deckPath)) die(`deck not found: ${deckPath}`);
  // Validate the agent-kit inputs UP FRONT (before writing anything), so a
  // missing catalog can't leave an orphaned bundle whose README/AGENTS.md
  // advertise an `agent/layouts.json` that was never written.
  if (includeAgent) {
    for (const { from } of AGENT_ASSETS) {
      if (!fs.existsSync(path.join(ROOT, from))) {
        die(`agent kit needs ${from} — run \`npm run build\` (or pass --no-agent)`);
      }
    }
  }

  const src = readDeckSource(deckPath);
  // Every slide hidden: the bundle would render nothing, as Lattice's own exports refuse to (lattice.js).
  if (require('../lib/diagnostics/slice-equivalence-core.mjs').everySlideHidden(appendAutoGlossary(src))) die('every slide in this deck is hidden (`@meta{hide}`), so there is nothing to export. Show at least one slide.');
  // THE DECK'S ADMISSION under this run's knobs, decided once on the source as authored, as the
  // render CLI decides it. Its `off` set configures the boundary parser BEFORE the split bake below
  // (with math off, a `---` inside `$$` splits there as in the engine) and rides into the bundle.
  const admission = require('../lib/plugins/host-grammar.mjs').admitPlugins(src, { defaults: defaultPlugins, disabled: disabledPlugins });
  require('../lib/core/boundary-parser.mjs').setBoundaryPluginsOff(admission.off);
  const palette = (paletteArg || readTheme(src) || DEFAULT_PALETTE).toLowerCase();
  const name = path.basename(deckPath).replace(/\.md$/i, '');
  // Every PATH in the bundle — the directory, the deck file, and the commands the
  // generated package.json/README name it with — uses the sanitized slug, so a
  // deck title with a space can't produce a `marp My Deck.md …` script that fails
  // on its first argument. The raw `name` survives in README/AGENTS prose only.
  const file = safeName(name);
  const wantZip = /\.zip$/i.test(outArg);
  const workRoot = wantZip ? fs.mkdtempSync(path.join(require('os').tmpdir(), 'export-marp-')) : path.resolve(outArg);
  const dest = path.join(workRoot, file);
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });

  // 1) bake the SOURCE transforms the recipient's Marp will never run — the
  //    auto-glossary's generated slide first (it appends a whole slide and
  //    strips its own `glossary:` trigger, so it must precede the split bake),
  //    then splits → literal `---`. Both are idempotent and self-contained, so
  //    the emitted `.md` renders identically on any Marp tool and stays editable.
  //    Without the glossary bake the exported deck silently lost the generated
  //    Glossary slide while the slide before it still announced it (#1256).
  //    An empty agenda's fill (lib/core/agenda-autofill.js) is baked too: Marp would draw the
  //    heading and no list. It edits a slide in place, so it can run before or after the glossary.
  //    Slide-metadata records go back to directive comments first, before anything reads a class or a pane marker:
  //    Marp reads only comments, and an uncompiled record would be one of its speaker notes (record note §7).
  // The image plugin's records next, in Marp's spelling, so localization copies their pictures and the lift below makes a
  // panel record the layout's panel (lib/export/marp-bundle.js `withImageRecordsAsMarp`).
  // The passes run in the shared order (lib/export/marp-directives.mjs `MARP_PASSES`), each on the one before.
  // A record field that cannot reach Marp whole (a value holding `-->`) stops the export: never a silent truncation (§7).
  const recordReport = [];
  // An old setting comment sets nothing in Lattice since the cut, so it reaches Marp as nothing either.
  const compiled = recordsToComments(withoutLegacySettings(src), recordReport);
  const unsafe = recordReport.filter((d) => d.code === 'meta-comment-unsafe');
  if (unsafe.length) die(unsafe.map((d) => `${deckPath}:${d.line}: ${d.message}`).join('\n'));
  for (const d of recordReport) console.warn(`  ⚠ ${deckPath}:${d.line}: ${d.message}`);
  // The four notes in Marp's form: `@note` a plain comment (Marp's speaker note), `@handout` a `Handout:` note, `@say`
  // and `@alt` and every other private comment dropped, because Marp would show each as a speaker note
  // (engineering/decisions/2026-11-20-four-notes.md N5).
  const noted = notesToMarp(compiled);
  const imaged = withImageRecordsAsMarp(noted, admission.off);
  // Both run on the deck in Marp's comments: the agenda reads Marp's `_class:`, and the glossary slide is written
  // in Marp's comment like every other (the cut, record note §15 slice E).
  const agendaFilled = fillAutoAgenda(imaged, { marp: true });
  const glossed = appendAutoGlossary(agendaFilled, { marp: true });
  const glossedFm = glossed.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n/);
  const deckDir = path.dirname(path.resolve(deckPath));
  const copied = new Map(); // one dedupe map across body + front-matter refs
  const rawBody = glossedFm ? glossed.slice(glossedFm[0].length) : glossed;
  const localized = localizeAssets(rawBody, deckDir, dest, copied);
  // 2) the imagery bucket's `![bg]` → `.lattice-bg` panel, on the UNSPLIT body — the
  //    exact position the engine lifts at (lib/engine/index.js, before parsing).
  //    Ordering is load-bearing in BOTH directions:
  //      · AFTER localization, so the URL it embeds is the bundle's own `assets/…`
  //        path rather than the author's (a panel pointing at a file the bundle
  //        doesn't carry is the same defect as an un-localized `logo:`).
  //      · BEFORE bakeSplits, because the lift needs the `_class: …image…` comment
  //        and the `![bg]` in the SAME slide part. Once heading boundaries are
  //        literal `---`, an image slide with TWO top-level headings has its
  //        `_class` in the first part and its `![bg]` in the second — so the lift
  //        silently skipped it and Marp's advanced-background machinery took the
  //        image: photo full-bleed, prose unscrimmed on top, i.e. exactly the defect
  //        this bake exists to prevent, on the deck shape most likely to hit it.
  const withImagePanels = liftImageBgImages(localized.body, undefined);
  // 3) splits → literal `---`, LAST of the source bakes, so it sees the final body.
  //    (The glossary bake had to precede it too: it appends a whole slide and strips
  //    its own `glossary:` trigger.) Both are idempotent and self-contained, so the
  //    emitted `.md` renders identically on any Marp tool and stays editable.
  //    Then the pane markers go (`stripPaneMarkers`): Marp cannot carve a pane, and it would
  //    read every marker as a speaker note, so a panes slide exports as its panes, stacked.
  const split = bakeSplits((glossedFm ? glossedFm[0] : '') + withImagePanels);
  const unpaned = stripPaneMarkers(split);
  // A slide picked by its place in the deck lands where it lands in Lattice (bake-splits.js `bakePositional`).
  const unhidden = bakeHidden(unpaned);
  const baked = bakePositional(unhidden);
  const fmMatch = baked.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n/);
  const localizedFm = fmMatch ? localizeFrontMatter(fmMatch[0], deckDir, dest, copied) : '';
  const bakedBody = fmMatch ? baked.slice(fmMatch[0].length) : baked;
  const fm = localizedFm;
  // Append the runtime scripts + the baked front matter (the deck-wide registers
  // Marp strips and `fetch` can't recover over `file://`), so diagrams,
  // structural layouts, and the deck's own color mode / logo / meta all render
  // client-side when the deck is opened as HTML in a browser.
  // Lattice scopes a plain `<!-- header: H -->` (and `footer:`) to its own slide; Marp carries it onto
  // every later slide. Writing it as `_header:` makes Marp read the deck Lattice renders (lib/core/marp-slide-only.mjs).
  // Marp shows a comment of Lattice-only directives (`_focusSteps`, `_build`, `_track`) as a speaker note, so those go.
  const marpOnly = withMarpDirectivesOnly(fm + bakedBody);
  if (marpOnly.dropped.length) {
    const keys = [...new Set(marpOnly.dropped)];
    console.warn(`  left out ${marpOnly.dropped.length} comment(s) of settings Marp cannot use (${keys.join(', ')}): Marp would show them as speaker notes. Your source .md keeps them.`);
  }
  const bundled = withRuntimeScriptsReport(withSlideOnlySpotted(marpOnly.markdown), {
    overflowMarker: marker,
    pluginsOff: admission.off,
  });
  // A `bleed` slide's ink, decided from the photo this bundle carries and written into its `_class`: the bundle's runtime
  // cannot read a local picture's pixels over `file://` (lib/export/marp-bleed-ink.js).
  fs.writeFileSync(path.join(dest, `${file}.md`), withBundledBleedInk(bundled.markdown, dest, fm));
  // The bundle drops the deck's own executable HTML (lib/core/live-author-html.js), so say what
  // went: an author whose widget script vanished deserves to hear why.
  const { removed } = bundled;
  if (removed.scripts + removed.handlers + removed.urls) {
    console.log(`  removed the deck's own executable HTML (${removed.scripts} <script>, ${removed.handlers} on… handler, ${removed.urls} URL/frame/redirect):`
      + ' marp-cli would run it on the recipient\'s machine. Your source .md keeps it.');
  }
  if (bundled.math.failed) {
    console.log(`  ${bundled.math.failed} equation${bundled.math.failed === 1 ? '' : 's'} could not be typeset into the bundle and show${bundled.math.failed === 1 ? 's' : ''} as TeX (marp-bundle-math.js).`);
  }
  const refusedLine = formatRefusedHtml(bundled.refused);
  if (refusedLine) console.log(refusedLine);
  if (bundled.escaped) {
    console.log('  the deck\'s HTML could not be separated from what runs, so the bundle shows ALL of it as text. Remove the raw HTML and export again.');
  }

  // 3) the deck's palette (+ -dark) under palettes/, MINIFIED (from dist/palettes-min/),
  //    under the readable `<palette>.css` name marp/VS Code register by @theme —
  //    AND every palette either one extends, transitively. The recipient's Marp
  //    resolves `@import 'parent'` against its own theme set, so a missing ancestor
  //    renders the deck without its colors (atelier-dark → atelier; a11y-deuteranopia
  //    → a11y-base → onyx). The chain comes from the declared graph (THEME_EDGES,
  //    lib/palette/chain.mjs), the same one the Studio's producer walks.
  const themeFiles = paletteClosure(palette).map((n) => `${n}.css`);
  const bundledThemes = [];
  for (const f of themeFiles) {
    const min = path.join(ROOT, 'dist', 'palettes-min', f.replace(/\.css$/, '-min.css'));
    if (fs.existsSync(min)) { copyCssInto(min, path.join(dest, 'palettes', f)); bundledThemes.push(`palettes/${f}`); }
  }
  // The deck's OWN palette must ship, not just a parent of it: a palette declared in the
  // graph but missing from a stale dist/ would otherwise ship only its ancestor, and Marp
  // would fall back to its default theme without a word (the Studio producer throws here too).
  if (!bundledThemes.includes(`palettes/${palette}.css`)) die(`unknown palette '${palette}' — no dist/palettes-min/${palette}-min.css (run \`npm run build\`)`);
  const themesList = ['lattice.css', ...bundledThemes];

  // 4) the shared static assets — minified stylesheet (→ lattice.css), runtime,
  //    and mermaid. No engine: the bundle is rendered with Marp, not Lattice.
  let sheet = null;
  for (const { from, to } of STATIC_ASSETS) {
    const abs = path.join(ROOT, from);
    if (!fs.existsSync(abs)) continue;
    // Only the engine is prepared for Marp (`marpSheet`, built once): the VS Code-shaped stylesheet is already Marp's own output.
    if (to === 'lattice.css') {
      sheet = marpSheet();
      fs.mkdirSync(dest, { recursive: true });
      fs.writeFileSync(path.join(dest, to), sheet.css);
    } else copyInto(abs, path.join(dest, to));
  }

  // 4b) the font supply — every `url(fonts/<file>)` the bundled stylesheet
  //     references, copied to fonts/ beside it. Derived from the stylesheet we
  //     just wrote (`fontAssetsFor`, through `marpSheet`) rather than a second
  //     list, so it cannot drift from what the CSS actually asks for. Without it the @font-face srcs 404
  //     and the deck falls back to system serif/sans on every slide.
  let fontCount = 0;
  if (sheet) {
    for (const { from, to } of sheet.fonts) {
      const abs = path.join(ROOT, from);
      if (fs.existsSync(abs)) { copyInto(abs, path.join(dest, to)); fontCount += 1; }
    }
  }

  // 5) generated text files (from the shared bundle spec): marp-cli config,
  //    package.json, .vscode/settings.json (Marp VS Code theme registration),
  //    and the README.
  fs.writeFileSync(path.join(dest, 'marp.config.cjs'), marpConfigCjs());
  fs.writeFileSync(path.join(dest, 'package.json'), JSON.stringify(packageJson(name), null, 2) + '\n');
  fs.mkdirSync(path.join(dest, '.vscode'), { recursive: true });
  // VS Code registers directive-only stubs (.vscode/themes/), the styling comes from the linked lattice-vscode.css; marp-cli
  // (marp.config.cjs) keeps the full files.
  // The palettes' stubs are cut here; the engine's (VSCODE_ENGINE_STUB) was copied with the static assets.
  const stubs = vscodeThemeStubs(themesList.map((p) => ({ path: p, css: fs.readFileSync(path.join(dest, p), 'utf8') })));
  fs.mkdirSync(path.join(dest, '.vscode', 'themes'), { recursive: true });
  for (const st of stubs) fs.writeFileSync(path.join(dest, st.path), st.css);
  fs.writeFileSync(path.join(dest, '.vscode', 'settings.json'), vscodeSettings(themesList.map(vscodeStubPath)));
  fs.writeFileSync(path.join(dest, '.vscode', 'extensions.json'), vscodeExtensions());
  fs.writeFileSync(path.join(dest, '.vscode', 'tasks.json'), vscodeTasks());
  fs.writeFileSync(path.join(dest, 'README.md'), readme({ name, palette, themes: themesList, agent: includeAgent, overflowMarker: marker, vscodeStubs: true }));

  // 6) the agent kit (default on): a bundle-tailored AGENTS.md at the root +
  //    the layout catalog under agent/, so a recipient's AI agent can extend
  //    the deck with full Lattice knowledge (capacity included).
  if (includeAgent) {
    let version;
    try { version = require(path.join(ROOT, 'packages', 'lattice', 'package.json')).version; } catch { version = undefined; }
    fs.writeFileSync(path.join(dest, 'AGENTS.md'), agentsMd({ name, version }));
    // Inputs were validated up front, so every entry exists here.
    for (const { from, to } of AGENT_ASSETS) copyInto(path.join(ROOT, from), path.join(dest, to));
  }

  let result = dest;
  if (wantZip) {
    const zipAbs = path.resolve(outArg);
    fs.rmSync(zipAbs, { force: true });
    fs.mkdirSync(path.dirname(zipAbs), { recursive: true });
    execFileSync('zip', ['-rq', zipAbs, file], { cwd: workRoot });
    fs.rmSync(workRoot, { recursive: true, force: true });
    result = zipAbs;
  }
  console.log(`export-marp: wrote ${result}`);
  console.log(
    `  deck: ${file}.md (splits baked) · palette: ${palette} · assets: ${localized.count} · fonts: ${fontCount}`,
  );
  printOverflowPolicy(marker, markerSource, deckPath);
  return 0;
}

if (require.main === module) process.exit(main(process.argv.slice(2)));
module.exports = { paletteClosure, localizeAssets, localizeFrontMatter, readTheme, readDeckSource, marpSheet };
