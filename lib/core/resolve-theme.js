/**
 * resolve-theme.js — the deck-level `theme:` register: one word that sets a family of
 * look registers at once — the finish, headline alignment and the accent dials.
 *
 * WHY. The Accent and Look sections of the Studio's deck panel grew to ten dials that each
 * open on "Auto" or "None" — bar, bar placement, card rail, its placement, trim, heading
 * rule, eyebrow, headline, card lift, corners. An author choosing a look had to know which
 * of the ten mattered. A theme names a coherent look instead (`theme: editorial`), and the
 * dials become overrides of it. engineering/decisions/2026-09-26-deck-presets-and-settings-tiers.md.
 *
 * HOW IT RESOLVES — one kernel, every path (HARD RULE #1). `frontMatterValue`
 * (lib/core/front-matter-key.js) is the reader every RENDER path resolves a register through — the
 * markdown-it plugins, the browser runtime and the `resolve-*` kernels — and when a key in
 * `THEME_KEYS` is ABSENT (or written empty) it answers with the theme's value instead of null.
 * Two keys are read at column 0 instead (`palette:`, `color-mode:`), and their render
 * readers go through `topLevelRegisterValue`, which falls back by the same rule: the palette
 * (resolve-palette.js, and the engine's own `theme` directive, lib/engine/index.js `deckDirectives`)
 * and the color mode (resolve-color-mode.js `deckColorModeValue`). `finish:` falls back PER AXIS
 * (resolve-finish.js): an axis the deck leaves out takes the theme's word. Readers outside them, each on purpose:
 *   · the linter's `findUnknown*` finders check only what the deck WROTE (a theme's value
 *     is known-good);
 *   · the Studio cannot import this CJS reader by name, so
 *     docs/src/components/studio/theme-register.ts mirrors the rule (theme-register.test.ts pins
 *     the two), slide-provenance.ts reads the deck's finish through that mirror, and
 *     docs/src/lib/deck-theme.ts resolves the preview's palette and mode through the table;
 *   · the Playground's deck sheet (docs/src/playground/deck-config.js) reads the table's
 *     `themeEffective` for the keys it edits (`finish`, `card-lift`, `mode`, the look rows);
 *   · Export-to-Marp writes a theme's `palette:` into the bundle's front matter as Marp's `theme:`
 *     (lib/export/bundle-front-matter.js), because Marp, not Lattice, picks the bundle's palette.
 * So `theme: editorial` reads exactly as if the deck had written `heading-rule: short`, `eyebrow: stroke`, … and
 * every downstream kernel stamps the same class tokens it always did. An explicit key always wins over
 * the theme, which is what makes the per-register dials overrides. `finish:` and `headline-align:` joined
 * the family in round two of the design, because they are what visibly changes a title slide (the
 * note's §7).
 *
 * A theme lists only the keys it changes FROM the engine default, plus its default palette, so
 * `classic` names only `palette: cuoio`: it is the house default, named. `THEME_DEFAULTS` holds those engine defaults for callers
 * that need the value a key resolves to when neither the deck nor the theme sets it (the
 * Studio's "Editorial · 2 changes" count).
 *
 * WHAT A THEME SETS, AND WHAT IT DOES NOT. Since engineering/decisions/2026-11-20-deck-preset-study.md
 * §5 D1, a theme also RECOMMENDS the palette (`palette:`), the color mode (`color-mode:`), the
 * rendering hand (`drawing:`), the chart finish (`chart-finish:`), the status-color intensity (`color-intensity:`) and the finish's strength and mask (the second and third words of `finish:`). This
 * reverses the September rule that kept `palette:` and `drawing:` out ("the palette is a separate choice"):
 * a look is not coherent without them. They stay recommendations, three ways: a key the deck writes
 * wins; a deck that pins its scheme the legacy way (`class: dark`, a `-dark` palette) keeps it; and the
 * Studio never strips an author's `palette:` or `color-mode:` on a theme pick or a Reset. A theme
 * still does NOT set `claim:` / `align:` (how a layout composes — they do not even ride a split page,
 * see surface-registers.js), `stamp-shape:` / `status-shape:` (only decks that carry badges care), or any content
 * key (header, footer, logo, language).
 *
 * A THEME MAY CARRY TOKENS, which reverses "a theme is not a class token" (D10). Internal design
 * tokens no author key exposes (a rule weight, a rail weight, a cover composition) ride an optional
 * `tokens` map on the table entry. A deck on such a theme stamps `theme-<name>` on every section
 * (`themeTokenClassFromFrontMatter`, called beside every other deck register in
 * lib/integrations/markdown-it/plugins.js and lib/runtime/index.js), and tools/build-css.js generates
 * the `section.theme-<name>` rule from the same table (`themeTokensCss`, below — kept out of
 * front-matter-key.js, which the Studio and the Playground load up front and which needs none of it). A theme with no tokens
 * stamps nothing, so the four shipped themes render exactly as before.
 *
 * The table itself lives in lib/core/front-matter-key.js — that module must stay a leaf
 * (see its § Themes), and it is the reader that needs the table. This module is the
 * register's named home, like every other `resolve-*`.
 */

const {
  DECK_THEMES, THEME_NAMES, THEME_KEYS, THEME_DEFAULTS, isThemeKey, isDeckTheme, themeValue, themeEffective,
  themeTable,
  frontMatterName, topLevelFrontMatterValue,
} = require('./front-matter-key');

/** Extract the raw `theme:` value from a deck source's front matter, or null. */
function readFrontMatterDeckTheme(md) {
  if (!md) return null;
  const m = md.match(/^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/);
  if (!m) return null;
  return frontMatterName(m[1], 'theme');
}

/**
 * THEME TOKENS (engineering/decisions/2026-11-20-deck-preset-study.md §5 D10). A theme may also set
 * INTERNAL design tokens — custom properties no author key exposes (a rule weight, a rail weight, a
 * cover composition) — through an optional `tokens` map on its table entry: `{ '--rule-w': '2px' }`.
 * The render paths stamp `theme-<name>` on every section of a deck on such a theme
 * (`themeTokenClass`), and tools/build-css.js generates one `section.theme-<name> { … }` rule per
 * theme from the same table (`themeTokensCss`). A theme with no `tokens` stamps nothing and adds no
 * CSS, which is why the four shipped themes render byte-identically.
 *
 * The values are validated where they are read, so a table entry that breaks a house rule fails the
 * build rather than reaching a slide: a name is a custom property (`--x`) outside the 12-token type
 * scale (`--fs-*`, HARD RULE #4); a value is a plain CSS value with no hex literal (HARD RULE #3: a
 * color goes through `var(--token)`), and nothing that could end the rule or the `<style>` it is
 * written into (`{` `}` `;` `<` `>` `!` — HARD RULE #22).
 */
const THEME_TOKEN_NAME = /^--[a-z][a-z0-9-]*$/;
const THEME_TOKEN_UNSAFE = /[{};<>!\\]|\/\*|#[0-9a-f]{3,8}\b/i;

/** Why `[name, value]` may not be a theme token, or null when it may. */
function themeTokenProblem(name, value) {
  if (!THEME_TOKEN_NAME.test(String(name))) return `\`${name}\` is not a custom-property name (--lower-kebab)`;
  if (String(name).startsWith('--fs-')) return `\`${name}\` is a type-scale token (HARD RULE #4); a theme picks a type set with \`typography:\``;
  if (typeof value !== 'string' || !value.trim()) return `\`${name}\` has no value`;
  if (THEME_TOKEN_UNSAFE.test(value)) return `\`${name}: ${value}\` carries a hex literal or a character that could end the rule`;
  return null;
}

/** The validated `[name, value]` pairs `entry.tokens` sets, in authored order; throws on a bad one. */
function themeTokenPairs(themeName, entry) {
  const tokens = entry && entry.tokens;
  if (!tokens) return [];
  return Object.entries(tokens).map(([name, value]) => {
    const problem = themeTokenProblem(name, value);
    if (problem) throw new Error(`theme ${themeName}: ${problem}`);
    return [name, value.trim()];
  });
}


/**
 * The class token a deck on theme `name` stamps on every section — `theme-<name>` — or '' when the
 * theme is unknown or sets no tokens (so the four shipped themes stamp nothing). D10, above.
 */
function themeTokenClass(name) {
  if (!isDeckTheme(name)) return '';
  const key = name.trim().toLowerCase();
  return themeTokenPairs(key, themeTable()[key]).length ? `theme-${key}` : '';
}

/** True when `token` is a theme-token class some theme in the table stamps. */
function isThemeTokenClass(token) {
  const t = String(token || '');
  return t.startsWith('theme-') && themeTokenClass(t.slice('theme-'.length)) === t;
}

/**
 * The generated CSS for every theme that sets tokens: one `section.theme-<name> { … }` rule each, in
 * table order, or '' when none does. tools/build-css.js appends it to the bundle, so an empty answer
 * leaves dist/lattice.css byte-identical. `(0,1,1)` beats the bare `section { --token: … }` default a
 * token is declared with, wherever the default sits in the bundle or a palette.
 */
function themeTokensCss(table = themeTable()) {
  const rules = [];
  for (const [name, entry] of Object.entries(table)) {
    const pairs = themeTokenPairs(name, entry);
    if (!pairs.length) continue;
    if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new Error(`theme ${name}: a theme with tokens needs a lower-kebab name`);
    rules.push(`section.theme-${name} {\n${pairs.map(([k, v]) => `  ${k}: ${v};`).join('\n')}\n}`);
  }
  return rules.join('\n');
}


/**
 * The theme-token class a deck stamps on every section (`theme-<name>`), from a front-matter BODY,
 * as a list of zero or one token — the shape every deck-register reader in the render paths returns.
 * TOP-LEVEL, as `frontMatterValue` reads `theme:` for the fallback.
 */
function themeTokenClassFromFrontMatter(fm) {
  const token = themeTokenClass(topLevelFrontMatterValue(fm, 'theme') || '');
  return token ? [token] : [];
}

module.exports = {
  DECK_THEMES,
  THEME_NAMES,
  THEME_KEYS,
  THEME_DEFAULTS,
  isThemeKey,
  isDeckTheme,
  themeValue,
  themeEffective,
  readFrontMatterDeckTheme,
  themeTokenClass,
  isThemeTokenClass,
  themeTokensCss,
  themeTokenProblem,
  themeTokenClassFromFrontMatter,
};
