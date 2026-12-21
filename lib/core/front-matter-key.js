/**
 * Read one KEY out of a deck's front matter — the linear-time way, in one place.
 *
 * The idiom this replaces was written twenty-odd times over:
 *
 *     fm.match(/^[ \t]*logo:[ \t]*["']?(.*?)["']?[ \t]*$/m)
 *
 * and it is polynomial. Three quantifiers — `[ \t]*`, the lazy `(.*?)`, and the
 * trailing `[ \t]*$` — can all match the same tab, so a long run of them makes the
 * engine try every split. Measured before this: a 128 KB run took 4.1 s in ONE
 * reader, and the runtime resolves ~20 of them. (An earlier round of this fix
 * bounded `\s` to `[ \t]`, which removed the NEWLINE dimension — the multiline
 * blowup — but left the single-line ambiguity behind. CodeQL was right to flag it
 * again.)
 *
 * The fix is the shape `lib/core/chart-narration.js` already uses and documents:
 * one GREEDY `(.*)` to end-of-line, which cannot fail and so never backtracks,
 * then trim and unquote in JS where those operations are linear by construction.
 *
 * The unquoting is deliberately two independent single-character strips, matching
 * the `["']?…["']?` it replaces: a value with one stray quote reads the same way it
 * always did, rather than newly failing to unquote.
 */

// ── Themes ──────────────────────────────────────────────────────────────────
//
// The `theme:` register's table lives HERE, not in resolve-theme.js, because this
// module must stay a LEAF: the docs dev server serves it verbatim to ESM importers
// (docs/src/plugins/vite-cjs-lib-dev.mjs refuses a lib module that requires anything
// but an import-free `.mjs` sibling, which it hoists to an `import`; the front-matter
// island below is one), and `frontMatterValue` below needs the table to resolve a theme.
// resolve-theme.js re-exports all of it and carries the why.

// THE KEYS ARE THE ISLAND'S (lib/core/front-matter-island.mjs): every reader here picks
// its line from the one key list, and only the picking differs between them.
const { frontMatterKeys, topLevelKey, looseKey } = require('./front-matter-keys.mjs');

/**
 * The keys a theme may set — the finish, alignment and accent family, in panel order, then the
 * type set (`typography:`, lib/core/resolve-typography.js). `minimal` names no set: its own
 * `minimal` set (Inter throughout) is not one of the first four, so it keeps classic type until
 * that set ships (engineering/decisions/2026-11-09-type-voices.md § Decided, item 3).
 *
 * Then the RECOMMENDATION keys (engineering/decisions/2026-11-20-deck-preset-study.md §5 D1): the
 * palette (`palette:`), the color mode (`color-mode:`), the rendering hand (`drawing:`), the chart finish
 * (`chart-finish:`) and the status-color intensity (`color-intensity:`). A theme recommends them; a key
 * the deck writes still wins, exactly as for the family above. Two of them are TOP-LEVEL keys
 * (`palette`, `color-mode`), so their readers resolve the theme through
 * `topLevelRegisterValue` below rather than `frontMatterValue`. Two take more than one word
 * (`chart-finish: tone ink`, `finish: ledger 40 clear`), and `palette` is case-sensitive (a saved palette's
 * name is matched as written), so a theme's value is read verbatim, never lower-cased. `finish:` falls back PER
 * AXIS: a deck that writes `finish: 40` keeps its theme's finish name and mask (lib/core/resolve-finish.js).
 */
const THEME_KEYS = Object.freeze([
  'finish', 'spectrum', 'card-spectrum', 'trim-spectrum',
  'heading-rule', 'eyebrow', 'headline-align', 'card-lift', 'slide-corners', 'typography',
  'palette', 'color-mode', 'drawing', 'chart-finish', 'color-intensity',
]);

/**
 * What each key resolves to when neither the deck nor a theme sets it (each resolver's own default).
 * `''` is "unset": `palette` falls to the renderer's palette (the CLI's `cuoio`, lib/core/default-palette.js; the site's own in the
 * Studio) and `color-mode` to the palette's own scheme. `finish`'s strength and mask axes, left out, fall to the
 * finish's own baked values.
 */
const THEME_DEFAULTS = Object.freeze({
  finish: 'none',
  spectrum: 'rainbow',
  'card-spectrum': 'off',
  'trim-spectrum': 'quiet',
  'heading-rule': 'auto',
  eyebrow: 'plain',
  'headline-align': 'auto',
  'card-lift': 'off',
  'slide-corners': 'square',
  typography: 'classic',
  palette: '',
  'color-mode': '',
  drawing: 'clean',
  'chart-finish': 'pigment',
  'color-intensity': 'muted',
});

/**
 * The built-in themes. Four, on purpose: people choose well from three to five options that
 * look clearly different. Each must differ at a glance on EVERY slide — the title slide
 * included, which shows no bar and no heading rule — so each owns a distinct alignment and
 * (Editorial, Brand-forward) a finish. A first cut varied only the bar, rule and kicker, and
 * rendered side by side the four title slides were identical and three content rows nearly so.
 *
 * EVERY THEME SETS A DEFAULT PALETTE (engineering/decisions/2026-12-16-vocabulary-rename.md §3.2): a theme is the
 * whole look, so it names the colors too, and an explicit `palette:` overrides it like any other key. All four name
 * `cuoio`, the house default (lib/core/default-palette.js `DEFAULT_PALETTE`, which this leaf cannot require; the
 * theme-register test holds the two equal), so a deck renders in the same palette with or without its theme. Giving
 * a theme its own palette is a later, visible change.
 */
const THEME_PALETTE = 'cuoio';
const DECK_THEMES = Object.freeze({
  classic: Object.freeze({
    label: 'Classic',
    desc: 'The house default — centered title, rainbow bar, a hairline rule, flat cards.',
    values: Object.freeze({ palette: THEME_PALETTE }),
  }),
  editorial: Object.freeze({
    label: 'Editorial',
    desc: 'Left-aligned, a ruled ledger finish with a rail, a short rule and lifted cards.',
    values: Object.freeze({ palette: THEME_PALETTE, finish: 'ledger', 'headline-align': 'left', 'heading-rule': 'short', eyebrow: 'stroke', 'trim-spectrum': 'mono', 'card-lift': 'on', typography: 'editorial' }),
  }),
  brand: Object.freeze({
    label: 'Brand-forward',
    desc: 'Centered, the accent everywhere — solid bar, card rails, full trim, corner marks.',
    values: Object.freeze({ palette: THEME_PALETTE, finish: 'strata', 'headline-align': 'center', spectrum: 'solid', 'card-spectrum': 'solid', 'trim-spectrum': 'solid', 'heading-rule': 'accent', eyebrow: 'dot', 'card-lift': 'on', typography: 'condensed' }),
  }),
  minimal: Object.freeze({
    label: 'Minimal',
    desc: 'Left-aligned, no bar, no rule, rounded corners — the content and nothing else.',
    values: Object.freeze({ palette: THEME_PALETTE, 'headline-align': 'left', spectrum: 'off', 'heading-rule': 'none', 'slide-corners': 'rounded' }),
  }),
});

// THEME TOKENS (D10): a table entry may carry an optional `tokens` map. The class stamp, the validation
// and the CSS generator live in lib/core/resolve-theme.js, NOT here: this module is loaded up front by the
// Studio and the Playground, and they need none of it (docs/route-budget, `eagerJsGz`).

const THEME_NAMES = Object.freeze(Object.keys(DECK_THEMES));
const THEME_KEY_SET = new Set(THEME_KEYS);

/**
 * The table every lookup below reads. It is `DECK_THEMES` everywhere but inside `withThemeTable`, which a
 * TEST uses to prove the plumbing for keys no shipped theme sets yet (`color-mode`, a palette other than
 * the default, a finish's strength and mask, theme tokens): those ship in later waves, and a reader that is never exercised until
 * then is a reader nobody has tested.
 */
let activeTable = DECK_THEMES;

/**
 * Run `fn` with `table` (`{ name: { label, desc, values, tokens? } }`) standing in for `DECK_THEMES`, and
 * restore the real table afterwards, even on a throw. Synchronous on purpose: an `await` inside `fn`
 * would leak the stand-in to whatever else runs meanwhile. TEST-ONLY; no product code calls it.
 */
function withThemeTable(table, fn) {
  const saved = activeTable;
  activeTable = table;
  try {
    return fn();
  } finally {
    activeTable = saved;
  }
}

/** True if `key` is one a theme may set. */
function isThemeKey(key) {
  return THEME_KEY_SET.has(key);
}

/** True if `value` names a built-in theme (case-insensitive). */
function isDeckTheme(value) {
  return typeof value === 'string' && Object.hasOwn(activeTable, value.trim().toLowerCase());
}

/**
 * The value theme `name` gives `key`, or null when the theme is unknown or leaves the key
 * at its engine default. This is the fallback `frontMatterValue` uses — null keeps every
 * reader's own default behavior exactly as it was.
 */
function themeValue(name, key) {
  if (!isDeckTheme(name) || !isThemeKey(key)) return null;
  const v = activeTable[name.trim().toLowerCase()].values[key];
  return v === undefined ? null : v;
}

/**
 * What theme `name` recommends for `key` on a surface whose own palette ranks above the house default: the Studio and
 * the Playground render a deck that names no palette in the site's palette. `themeValue`, except a `palette:` that is
 * the house default (`THEME_PALETTE`), which leaves the palette to that surface, so `theme: editorial` alone follows the
 * site there as it did before each theme named its palette. The command line has no site palette, and there the house
 * default is what renders anyway.
 */
function themeValueOverSite(name, key) {
  const v = themeValue(name, key);
  return key === 'palette' && v === THEME_PALETTE ? null : v;
}

/** What `key` resolves to under theme `name` when the deck does not set it — never null for a theme key. */
function themeEffective(name, key) {
  return themeValue(name, key) ?? THEME_DEFAULTS[key] ?? null;
}

/** The theme table in force (`DECK_THEMES`, or a test's stand-in inside `withThemeTable`). */
function themeTable() {
  return activeTable;
}

/**
 * Clean ONE front-matter scalar — the single rule every reader in the repo has to
 * agree on, because the readers that DISAGREE are how a deck renders two ways.
 *
 * The defect this closes: a trailing YAML comment was kept as part of the value.
 * `palette: cuoio  # our brand palette` read as the literal string
 * `"cuoio  # our brand palette"`, which matches no registered palette — so the deck
 * silently fell back to the default while an Export-to-Marp of the same bytes (real
 * YAML, which strips the comment) kept `cuoio`. Two different decks from one source,
 * which is the failure #1416 exists to end.
 *
 * Three rules, and the second and third are load-bearing against real decks:
 *
 *  1. A QUOTED value is the quoted span. Anything after the closing quote is a
 *     comment and is dropped — `footer: 'Q3' # draft` → `Q3`.
 *  2. A `#` INSIDE a quoted span survives, because a quoted `#` is not a comment.
 *     `examples/default-slide-layout.md` ships `meta: "Default layout · #1292"`;
 *     a naive comment strip truncates it to `Default layout ·`. This is the one
 *     corpus deck that proves the quote-awareness is not theoretical.
 *  3. In an UNQUOTED value, only a WHITESPACE-PRECEDED `#` starts a comment. A `#`
 *     that opens the value, or that follows a non-space, is data:
 *       · `backgroundColor: #ffffff` → `#ffffff`. Strict YAML calls that a comment
 *         and demands quotes, but `color`/`backgroundColor` are real directives that
 *         take colors, so an unquoted hex is a deck someone would plausibly write
 *         and it works today. Breaking it to gain YAML purity would be a
 *         self-inflicted regression (HARD RULE #18) for no one's benefit.
 *       · `logo: /brand/mark.svg#icon` → kept, for the same reason.
 *
 * MALFORMED input (one stray quote) keeps the legacy single-character strip rather
 * than inventing a new behavior. `frontMatterValue` and `parseFrontMatter` used to
 * differ here — the former stripped a lone leading quote, the latter kept it — and
 * this unifies them on the former. Unobservable on every committed deck: a scan of
 * the corpus finds ZERO front-matter values with unbalanced quotes.
 *
 * @param {string} raw the text after `key:` to end-of-line
 * @returns {string} the cleaned scalar
 */
function frontMatterScalar(raw) {
  const t = String(raw ?? '').trim();
  if (!t) return '';
  const quote = t[0];
  if (quote === '"' || quote === "'") {
    // Find the CLOSING quote, honoring `\"` inside a double-quoted scalar the way YAML
    // does. A plain `indexOf` stops at the escaped quote and truncates the value — which
    // silently disarms `logo: "./acme.svg\"><script>…"` by throwing the payload away
    // instead of passing it to the escaper that is supposed to neutralise it. Safer by
    // accident is still a reader that disagrees with YAML, and the security property
    // belongs to the HTML escaper downstream, not to an accident here.
    let end = -1;
    for (let i = 1; i < t.length; i++) {
      if (quote === '"' && t[i] === '\\') { i++; continue; } // skip the escaped character
      if (t[i] === quote) { end = i; break; }
    }
    // Terminated: the quoted span IS the value; a trailing comment is not part of it.
    // The span is returned RAW (escapes not unfolded), exactly as the readers this
    // replaces returned it — unfolding would be a second behavior change riding along.
    if (end !== -1) return t.slice(1, end);
    // Unterminated: fall through to the legacy lone-quote strip (see MALFORMED above).
    return t.slice(1);
  }
  // Unquoted: cut at the first whitespace-preceded `#`. `search` returns the index of
  // the WHITESPACE, so the value keeps nothing of the comment or the space before it.
  const cut = t.search(/[ \t]#/);
  const body = (cut === -1 ? t : t.slice(0, cut)).trim();
  // The legacy independent single-character strips, preserved so a value carrying one
  // stray quote reads exactly the way it always did.
  return body.replace(/^['"]/, '').replace(/['"]$/, '');
}

/**
 * The island's key lines of `fm`, keeping the last answer: a render reads ~20 registers
 * from the same block. The list is frozen (`frontMatterKeys`), so a reader cannot change it.
 */
let lastKeysFm = null;
let lastKeys = [];
function keysOf(fm) {
  const text = String(fm ?? '');
  if (text !== lastKeysFm) {
    lastKeys = frontMatterKeys(text);
    lastKeysFm = text;
  }
  return lastKeys;
}


/**
 * The value of `key` in a front-matter block, trimmed and unquoted — or null when
 * the key is absent. `fm` is the YAML BODY (no `---` fences).
 *
 * @param {string} fm front-matter body
 * @param {string} key the key name, without the colon
 * @returns {string|null}
 */
function ownFrontMatterValue(fm, key) {
  // What the deck itself WROTE for `key` (the loose read `frontMatterValue` starts from), with no
  // theme fallback: the linter's question, never a render's.
  const line = looseKey(keysOf(fm), key);
  return line ? frontMatterScalar(line.raw) : null;
}

/**
 * The value of `key` in a front-matter block, trimmed and unquoted — or null when
 * the key is absent — WITH the theme fallback for a theme-family key. A linter asking what
 * the deck WROTE reads `ownFrontMatterValue` (above) instead.
 */
function frontMatterValue(fm, key) {
  // A TOP-LEVEL line wins over a nested one, and of repeated top-level lines the LAST wins, as the
  // engine reads them (#3050, D1: the owner's ruling; `lint:deck` warns with `duplicate-key`).
  // `key :` is the same key. Only a key that appears NOWHERE at column 0 falls back to the loose,
  // any-indent read this function has always had, so a read-only key nested by habit still reads.
  const own = ownFrontMatterValue(fm, key);
  // `heading-rule: # todo` is YAML for an empty value; the scalar rule only strips a comment that
  // FOLLOWS a value, so a comment-only value is treated as empty here.
  if (own !== null && ((own !== '' && !own.startsWith('#')) || !isThemeKey(key))) return own;
  // A theme-family register that is ABSENT — or written EMPTY (`heading-rule:`, `heading-rule: # todo`),
  // which says nothing — falls back to the deck's `theme:`. This is the one place a theme
  // resolves, so the plugins, the runtime and the resolvers agree on it. An explicit value
  // never reaches here, which is what makes the dials overrides. The Studio mirrors this
  // rule in docs/src/components/studio/theme-register.ts. lib/core/resolve-theme.js.
  if (!isThemeKey(key)) return own;
  return themeFallback(fm, key, own);
}

/**
 * What a theme-family key that the deck left ABSENT or EMPTY resolves to: the deck's theme's value,
 * else `own` (null for absent, '' for empty) when the deck names no theme, else null. Shared by
 * `frontMatterValue` and `topLevelRegisterValue`, so the loose and the top-level readers fall back by
 * one rule.
 */
function themeFallback(fm, key, own) {
  // TOP-LEVEL only, like every register something WRITES (see `topLevelFrontMatterValue`):
  // the Studio's theme picker writes column 0, so a nested `pptx:\n  theme: brand` read
  // here would drive a render the picker can neither see nor change.
  const theme = topLevelFrontMatterValue(fm, 'theme');
  // A name that is no theme (a typo, or a palette under the key's old meaning) is no theme at all: the key reads as it
  // would with no `theme:` line, so the stale `theme: indaco` a deck carried before the vocabulary rename changes nothing. // rename-vocabulary: keep
  return theme === null || !isDeckTheme(theme) ? own : themeValue(theme, key);
}

/**
 * What the deck's `theme:` gives `key`, or null when the deck names no theme (or a name that is no theme) or the theme
 * leaves the key at its engine default. For a key whose value has AXES (`finish: atrium 40 clear`), where an axis the
 * deck leaves out falls back to the theme's word on that axis alone (lib/core/resolve-finish.js), so the reader needs
 * the theme's value even when the deck wrote one.
 */
function deckThemeValue(fm, key) {
  const theme = topLevelFrontMatterValue(fm, 'theme');
  return theme === null || !isDeckTheme(theme) ? null : themeValue(theme, key);
}

/**
 * `topLevelFrontMatterValue` with the theme fallback: the RENDER reader for a theme key that is read
 * at column 0 — `palette:`, `color-mode:` (D1). The deck's own top-level line wins whenever it
 * says something; an absent, empty or comment-only line falls back to the deck's `theme:`, exactly as
 * `frontMatterValue` does for the loose family. A non-theme key reads exactly as
 * `topLevelFrontMatterValue` reads it.
 *
 * NOT for a linter or a writer. Those ask what the deck WROTE (a theme's value is known-good, and a
 * writer must never mistake a recommendation for a line it can rewrite), so they keep calling
 * `topLevelFrontMatterValue`.
 *
 * @param {string} fm front-matter body
 * @param {string} key the key name, without the colon
 * @returns {string|null}
 */
function topLevelRegisterValue(fm, key) {
  const own = topLevelFrontMatterValue(fm, key);
  if (!isThemeKey(key)) return own;
  if (own !== null && own !== '' && !own.startsWith('#')) return own;
  return themeFallback(fm, key, own);
}

/**
 * The same read, restricted to a TOP-LEVEL key — column 0, no leading whitespace.
 *
 * `frontMatterValue`'s `^[ \t]*` matches a NESTED key too, and for most registers
 * that is harmless: nobody writes `foo:` with a `logo:` under it. It stops being
 * harmless for a register that something also WRITES, because every writer in this
 * repo anchors at column 0 (an indented `class:` may be a nested key or a line of
 * a `style: |` block scalar, and rewriting either corrupts the deck). Reader and
 * writer then disagree about which line is the register:
 *
 *     ---
 *     foo:
 *       color-mode: light      # the loose READ finds this…
 *     class: dark              # …and drops the author's real register,
 *     ---                      # while the WRITER, at column 0, sees no key at all
 *
 * The render path resolved that deck without `dark`; an Export-to-Marp of the same
 * bytes kept it. Two different decks from one source, which is the whole failure
 * #1416 exists to end — so the two registers with a writer, `class:` and
 * `color-mode:`, read top-level-only, and so does every engine directive, because the
 * engine reads directives at column 0 (#2050). A repeated key reads as its LAST line, as
 * the engine does (#3050, D1). The looser reader stays the default for read-only keys.
 *
 * @param {string} fm front-matter body
 * @param {string} key the key name, without the colon
 * @returns {string|null}
 */
function topLevelFrontMatterValue(fm, key) {
  // THE LAST LINE WINS, and `key :` is the key — the engine's own rule (`parseFrontMatter`,
  // lib/engine/directives.js, overwrites as it reads and allows whitespace before the colon),
  // and YAML's reading of `key :`. Owner's ruling on #3050 (D1): a repeated key is read as its
  // LAST value everywhere, and `lint:deck` warns on the repeat (`duplicate-key`). Reading the
  // first here while the engine painted the last is how `class: kpi` / `class: dark` rendered
  // dark while this reader refused `kpi`.
  const line = topLevelKey(keysOf(fm), key);
  return line ? frontMatterScalar(line.raw) : null;
}

/**
 * A front-matter value that must be a bare NAME — the shape a dozen deck registers
 * (`finish:`, `drawing:`, `split:`, `stamp-shape:`, `claim:`, `heading-rule:`, `eyebrow:`, …) share.
 *
 * Each of those used to inline `/^[ \t]*<key>:[ \t]*["']?([A-Za-z0-9_-]+)["']?[ \t]*$/m`,
 * which did two jobs in one pattern: READ the value, and CONSTRAIN it to a bare name.
 * The constraint is right and is preserved here verbatim. The read was wrong in one
 * specific way — the `$` anchor meant a trailing YAML comment made the whole pattern
 * fail to match, so `finish: sketch  # for review` silently resolved to NO finish while
 * the engine's own parse read `sketch`. Every one of those registers had it.
 *
 * Splitting the two jobs is what fixes it: read through the one shared scalar rule, then
 * apply the constraint as its own predicate. An out-of-shape value still returns null,
 * exactly as before, so a linter that reports an unknown name keeps reporting it.
 *
 * @param {string} fm front-matter body
 * @param {string} key the key name, without the colon
 * @returns {string|null} the bare name, or null when absent or not name-shaped
 */
function frontMatterName(fm, key) {
  const value = frontMatterValue(fm, key);
  if (value === null) return null;
  return BARE_NAME.test(value) ? value : null;
}

/** The bare-name shape every register above constrained its value to. Unchanged. */
const BARE_NAME = /^[A-Za-z0-9_-]+$/;

module.exports = {
  frontMatterValue, ownFrontMatterValue, topLevelFrontMatterValue, topLevelRegisterValue, frontMatterScalar, frontMatterName, deckThemeValue,
  DECK_THEMES, THEME_NAMES, THEME_KEYS, THEME_DEFAULTS, isThemeKey, isDeckTheme, themeValue, themeValueOverSite, themeEffective,
  themeTable, withThemeTable,
};
