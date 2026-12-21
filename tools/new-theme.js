#!/usr/bin/env node
/**
 * Scaffold a new Lattice palette from the indaco template.
 *
 * Usage:
 *   npm run new:theme <name>           # creates palettes/<name>/<name>.css
 *                                      # and    palettes/<name>-dark/<name>-dark.css
 *   node tools/new-theme.js <name>     # equivalent direct invocation
 *
 * The new files copy palettes/indaco/indaco.css and palettes/indaco-dark/indaco-dark.css verbatim,
 * with the @theme directive rewritten and a single TODO(palette) checklist
 * block inserted at the top of the light file. The DIAGRAM OVERRIDES
 * section in lattice.css references --diagram-* tokens by var(--token),
 * so it inherits the author's new values without selector edits.
 *
 * See palettes/README.md for the mental model and 5-minute path.
 * See design/theming.md for the variable contract and the --diagram-*
 * taxonomy.
 */


const fs   = require('fs');
const { themeEntries, themePath } = require('../lib/palette/files.js');
const path = require('path');

const ROOT          = path.join(__dirname, '..');
const THEMES_DIR    = path.join(ROOT, 'palettes');
const TEMPLATE      = path.join(THEMES_DIR, 'indaco', 'indaco.css');
const TEMPLATE_DARK = path.join(THEMES_DIR, 'indaco-dark', 'indaco-dark.css');

const NAME_RE  = /^[a-z][a-z0-9_-]{1,31}$/;
// A visibly-unset picker dot: the author replaces it, and it is obvious in the menu
// if they do not. Not a real palette color, deliberately.
const PLACEHOLDER_SWATCH = '#FF00FF';
// Every shipped palette, plus the engine itself. READ FROM THE MANIFESTS rather than
// hand-listed: the array this replaces had gone stale and omitted `carta`,
// `carta-dark` and all five `a11y-*`, so `new:theme carta` would have offered to
// scaffold over a shipped palette. A name list that has to be remembered is one that
// eventually is not. See engineering/decisions/2026-08-09-theme-token-contract.md.
const RESERVED = new Set([
  'lattice',
  ...themeEntries(THEMES_DIR)
    .filter((f) => f.endsWith('.manifest.json'))
    .map((f) => f.replace(/\.manifest\.json$/, '')),
]);

function bail(msg, code = 1) {
  process.stderr.write(`new-theme: ${msg}\n`);
  process.exit(code);
}

function capitalize(name) {
  return name.charAt(0).toUpperCase() + name.slice(1);
}

function checklistBlock(name) {
  return `\n/* TODO(palette) — author checklist for ${name}
 * ════════════════════════════════════════════════════════════════════════
 * grep this file for TODO(palette) to find each edit point. In order of
 * impact (see palettes/README.md for the rationale on each):
 *
 *   1. Brand axis        — 3-5 hex anchors along one hue. Single source
 *                          of truth; drives accent, bg-inverse, spectrum.
 *   2. Surfaces / ink    — light-dark() pairs for bg, bg-alt, border,
 *                          text-* tokens. Edit BOTH sides here: each pair
 *                          carries its dark value inline.
 *   3. Accent            — most-seen color after ink. Must clear 4.5:1
 *                          on --bg AND on --accent-soft.
 *   4. Categorical cycle  — --cat-1-pale..--cat-12-pale paired with
 *                          --cat-1-edge..--cat-12-edge, plus the inks
 *                          --on-cat-pale / --on-cat-edge. Each is a FLIPPING
 *                          light-dark() tier of one hue: fill = light-dark(
 *                          pale, jewel); mark = light-dark(deep, pale). The
 *                          inks FLIP too (--on-cat-pale: var(--text-heading)).
 *                          Holds the three-layer contract (mark-vs-bg >=3:1,
 *                          ink-vs-fill >=4.5:1, fill != mark) — checkCatContrast
 *                          gates it, both modes. See design/skills/palette.md.
 *   5. Diagram colors    — none. The Mermaid plugin names its colors as
 *                          aliases of the roles above (--mermaid-*, in
 *                          lib/plugins/mermaid/mermaid.global.css); a theme
 *                          may override one to tune its diagrams.
 *   6. Chart palette     — --cat-1..--cat-8 and --cat-neutral (deep
 *                          fills under white --on-mark), the deep status fills
 *                          --pass-mark … --mute-mark with their -vivid twins,
 *                          the --warn/--fail-signal
 *                          rings, all under the same --on-mark. Solve them
 *                          with node tools/curate-chart-solids.js. Verify
 *                          distinguishability with:
 *                            node tools/contrast-audit.js ${name}
 *   7. Semantic signals  — --pass / --fail / --warn. Usually inherit.
 *   8. Ramps             — --seq-1..9, --div-1..9 (each with its --on- ink)
 *                          and --seq-text-1..4 are BUILT, not authored: after
 *                          the chart palette above, run
 *                            node tools/curate-chart-solids.js --ramps
 *                          and it writes them from your ramp hue (--ramp-hue,
 *                          else --cat-1), pages and inks (lib/palette/ramps.js).
 *
 * The DIAGRAM OVERRIDES section in lattice.css consumes --diagram-*
 * by name, so per-diagram CSS picks up your values automatically.
 *
 * Delete this block when the palette ships.
 * ════════════════════════════════════════════════════════════════════════
 */
`;
}

function transformPalette(src, name) {
  const Title = capitalize(name);

  // Fail loudly if indaco.css drifts away from the patterns this script
  // depends on; that's a signal to revisit the scaffolder rather than to
  // silently produce a half-rewritten file.
  const checks = [
    [/@theme\s+indaco(?!-)/,                                  'opening @theme directive'],
    [/Lattice · Indaco palette/,                              'header title line'],
    [/The default Lattice palette — cool indigo\./,           'indigo description block'],
    [/This file is the canonical palette template/,           'canonical-template block'],
    [/\*\/\s*\n@import\s+'lattice'/,                          'header-to-@import boundary'],
    // Checklist item 8 tells the author the ramps are built by the curation tool. That is a claim about this
    // template's shape (it carries the tool's block), so it is asserted rather than assumed.
    [/RAMPS — curated by tools\/curate-chart-solids\.js/,     'curated ramps block'],
  ];
  for (const [re, label] of checks) {
    if (!re.test(src)) {
      bail(`palettes/indaco/indaco.css no longer matches expected pattern: ${label}. ` +
           `Update tools/new-theme.js.`);
    }
  }

  const indigoDescription = / \* The default Lattice palette — cool indigo\. Pale-cool surfaces with\n \* saturated brand navy borders and dark slate ink\. Saturated red is\n \* reserved for alarm states \(gantt critical, error fills\) — every other\n \* surface in this palette stays pale so the deck reads as ink-on-paper\.\n/;
  const templateNote = / \*\n \* This file is the canonical palette template: copy it to\n \* palettes\/<name>\.css and edit the tokens to author a new palette\.\n/;

  return src
    .replace(/@theme\s+indaco(?!-)/g, `@theme ${name}`)
    .replace(/Lattice · Indaco palette/g, `Lattice · ${Title} palette`)
    .replace(indigoDescription,
      ` * TODO(palette): one-paragraph voice for ${Title}. Name the hue\n` +
      ` * family, the surface character, and any deviations from the default\n` +
      ` * pale-fill / saturated-border / alarm-only-red contract below.\n`)
    .replace(templateNote, '')
    .replace(/(\*\/\s*\n)(@import\s+'lattice')/, `$1${checklistBlock(name)}\n$2`);
}

function transformDarkWrapper(src, name) {
  const Title = capitalize(name);

  const checks = [
    [/@theme\s+indaco-dark\b/,         'opening @theme directive (dark)'],
    [/@import\s+'indaco'/,             '@import target (dark wrapper)'],
    [/Lattice · Indaco \(dark canvas\)/, 'header title line (dark)'],
  ];
  for (const [re, label] of checks) {
    if (!re.test(src)) {
      bail(`palettes/indaco-dark/indaco-dark.css no longer matches expected pattern: ${label}. ` +
           `Update tools/new-theme.js.`);
    }
  }

  return src
    .replace(/@theme\s+indaco-dark\b/g, `@theme ${name}-dark`)
    .replace(/@import\s+'indaco'/g,     `@import '${name}'`)
    .replace(/Lattice · Indaco \(dark canvas\)/g, `Lattice · ${Title} (dark canvas)`)
    .replace(/Thin wrapper over indaco/g, `Thin wrapper over ${name}`)
    .replace(/indaco's light-dark\(\)/g, `${name}'s light-dark()`);
}

function main() {
  const name = process.argv[2];
  if (!name) bail('usage: npm run new:theme <name>');
  if (!NAME_RE.test(name)) {
    bail(`invalid name "${name}". Use lowercase letters, digits, _ and -; ` +
         `start with a letter; 2-32 chars.`);
  }
  if (RESERVED.has(name)) bail(`name "${name}" is reserved or already in use.`);

  const outLight = path.join(THEMES_DIR, name, `${name}.css`);
  const outDark  = path.join(THEMES_DIR, `${name}-dark`, `${name}-dark.css`);

  if (fs.existsSync(outLight)) bail(`palettes/${name}/${name}.css already exists — refusing to overwrite.`);
  if (fs.existsSync(outDark))  bail(`palettes/${name}-dark/${name}-dark.css already exists — refusing to overwrite.`);

  const tmplLight = fs.readFileSync(TEMPLATE, 'utf8');
  const tmplDark  = fs.readFileSync(TEMPLATE_DARK, 'utf8');

  // One folder per theme (portable-packages phase 5): the light face and the dark one each get their own.
  fs.mkdirSync(path.dirname(outLight), { recursive: true });
  fs.mkdirSync(path.dirname(outDark), { recursive: true });
  fs.writeFileSync(outLight, transformPalette(tmplLight, name));
  fs.writeFileSync(outDark,  transformDarkWrapper(tmplDark, name));

  // Every theme declares its identity in a manifest, and `checkThemeManifestCoverage`
  // fails the build on a palette that has none — so the scaffolder writes them. The
  // starter is a two-face brand palette in the "more" group (the same shape it copies
  // from indaco); `swatch` is the one field a human must fill, so it is stamped with
  // the template's placeholder accent and listed in the next-steps below.
  // `order` is position WITHIN the picker group, not across all themes — a new palette
  // lands at the end of `more`, so it is the count of existing `more` entries.
  const moreCount = themeEntries(THEMES_DIR)
    .filter((f) => f.endsWith('.manifest.json'))
    .map((f) => JSON.parse(fs.readFileSync(themePath(THEMES_DIR, f), 'utf8')))
    .filter((m) => m.role === 'base' && m.tier === 'more').length;
  fs.writeFileSync(path.join(THEMES_DIR, name, `${name}.manifest.json`), `${JSON.stringify({
    $schema: '../theme.schema.json',
    name,
    type: 'palette',
    format: 1,
    role: 'base',
    family: 'brand',
    tier: 'more',
    modes: ['light', 'dark'],
    darkCounterpart: `${name}-dark`,
    order: moreCount,
    swatch: PLACEHOLDER_SWATCH,
  }, null, 2)}\n`);
  fs.writeFileSync(path.join(THEMES_DIR, `${name}-dark`, `${name}-dark.manifest.json`), `${JSON.stringify({
    $schema: '../theme.schema.json',
    name: `${name}-dark`,
    type: 'palette',
    format: 1,
    role: 'variant-dark',
    extends: name,
    family: 'brand',
    modes: ['dark'],
  }, null, 2)}\n`);

  process.stdout.write(
    `Created palettes/${name}/${name}.css\n` +
    `        palettes/${name}-dark/${name}-dark.css\n` +
    `        palettes/${name}/${name}.manifest.json\n` +
    `        palettes/${name}-dark/${name}-dark.manifest.json\n` +
    `\n` +
    `Next:\n` +
    `  1. Open palettes/${name}/${name}.css; the TODO(palette) checklist at the top\n` +
    `     lists every edit point in order of impact.\n` +
    `  1b. Set \`swatch\` in palettes/${name}/${name}.manifest.json to the palette's picker dot\n` +
    `     (it is stamped ${PLACEHOLDER_SWATCH} for now), and \`tier\`/\`order\` if it\n` +
    `     should sit in the curated group. Then run \`npm run theme-catalog:build\`.\n` +
    `  2. Edit the brand axis first; everything else hangs off it.\n` +
    `  3. Build a deck:\n` +
    `       node lattice.js examples/gallery.md /tmp/${name}.pdf ${name}\n` +
    `  4. Verify diagrams:\n` +
    `       node lattice.js examples/mermaid-gallery.md /tmp/${name}-mermaid.pdf ${name}\n` +
    `  5. Audit contrast:\n` +
    `       node tools/contrast-audit.js ${name}\n` +
    `\n` +
    `Reference: palettes/README.md (mental model), design/theming.md (depth).\n`
  );
}

main();
