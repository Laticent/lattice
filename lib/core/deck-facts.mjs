/**
 * lib/core/deck-facts.mjs
 *
 * LENTE'S DECK FACTS: every question about a deck answered from one place, with names that never change meaning
 * (engineering/decisions/2026-12-12-lente-deck-facts.md). A sibling of Lente's Feybon adapter (./lente-host.mjs); the
 * CLI and the Studio import this one file (HARD RULE #1).
 *
 * THE CATALOG (§3.2) is the list of hand-named facts. A row's name is permanent: it is never renamed and never reused;
 * a change of meaning is a new name, and the old row gains `retired` and `use` (§3 rule 1). `CATALOG_VERSION` counts
 * additions and retirements and never goes down; `CATALOG_HASH` covers every row, so a cache keyed on it never serves
 * facts computed under another catalog. ./deck-facts.lock.json locks every name's tier and type; `npm run build:check`
 * fails when a locked name is gone without a retirement, or changed its tier or type (tools/build-deck-facts-lock.js).
 * Rows added before the first release carry `since: 1`: version 1 is what 1.0 ships.
 * The rule binds from the first published catalog: before it, `deck.theme` took the whole look and the palette moved to
 * `deck.palette` (2026-12-21, the dated note under §3 rule 1).
 *
 * FIVE ANSWER STATES (§3 rule 4). Every answer is one of:
 *   { value }                    known, here it is;
 *   { absent: true }             known, and the deck does not have it;
 *   { unrecognized: true, raw }  the deck has it, in a form this catalog does not recognize (`size: 8k-future`);
 *   { unknown: true, catalog }   this catalog (version `catalog`) has no such name: an older reader cannot know which
 *                                later version added it, so it says which version it has;
 *   { retired: true, use }       the name was retired; ask `use`.
 * An answer is never `false` or `0` for a question this catalog cannot read.
 *
 * DECK FACTS (§2.1) are read from the front matter alone, so an edit that leaves it alone reuses them. Five have an
 * `effective` value, each through the engine's own resolver, never a copy of it. Any other key the registries know
 * answers through `setting(key)`: `{ declared, raw }` and no permanent name (§2.1, "The trade, plainly"). `raw` keeps
 * every top-level key as written, in a null-prototype object, so a key named `__proto__` is plain data.
 *
 * FACTS ARE PLAIN DATA (§2): strings, numbers, booleans, null, sorted arrays and plain objects, so they compare as
 * canonical JSON and cross to a worker by structured clone. Every string that came from the deck is author text
 * (HARD RULE #22): a host that renders one passes it through `sanitizeSlideHtml`.
 *
 * Pure and fs-free, like the rest of lib/core's kernel: Node and the browser run the same file.
 */

import { pages, parseLensRegistry, rendered, sha256Hex } from '@laticent/lente';
import { DETECT } from '../plugins/detect.generated.mjs';
import { PLUGIN_REGISTERS } from '../plugins/registers.generated.js';
import VARIANTS from './component-variants.generated.js';
import deckClassRegister from './deck-class-register.js';
import { deckPluginList } from './deck-plugins.mjs';
import { withPluginRegisters } from './deck-settings.js';
import { frontMatterScalar, isDeckTheme } from './front-matter-key.js';
import { frontMatterKeys, topLevelKey } from './front-matter-keys.mjs';
import { boundaryRulesGeneration, setDeckFactsRules, slideSettings } from './lente-host.mjs';
import { flatCopy, isRecordOpener, memoGet, memoSet } from './meta-door.mjs';
import { mayHavePanes, splitPaneMarkdown } from './pane-spec.js';
import { proseWordCount, stripAllComments } from './prose-words.js';
import { decodeEntities, scanHtml } from './remote-ref.js';
import { deckColorModeValue } from './resolve-color-mode.js';
import { isLayoutToken } from './resolve-component.js';
import { frontMatterLang } from './resolve-narration.mjs';
import { SPEAK_WPM } from './resolve-pace.mjs';
import { readFrontMatterTheme } from './resolve-palette.js';
import { DEFAULT_SIZE_NAME, isRegisteredSize, SIZES } from './sizes.js';
import { slideNoteNames, slideNotes } from './slide-notes.mjs';
import { blankCommentsAndFences, commentsOf, slideTitles } from './slide-title.mjs';
import { scanMarkdown } from './style-markdown-scan.mjs';
import { neededModules } from './style-needs-scan.mjs';

const { deckClassTokensFromFrontMatter } = deckClassRegister;

// ── The catalog ───────────────────────────────────────────────────────────────

/**
 * One catalog row (§3.2).
 * @typedef {object} FactDef
 * @property {string} name      permanent: 'deck.size', 'slide.component', 'slides.shown'
 * @property {'deck' | 'slide' | 'pane' | 'derived' | 'render'} tier
 * @property {'own' | 'resolved'} [part]  slide and pane facts
 * @property {'string' | 'number' | 'boolean' | 'list' | 'record'} type
 * @property {number} since     the catalog version that added it
 * @property {number} [retired] the catalog version that retired it
 * @property {string} [use]     the name that replaced it
 * @property {string} source    the reader it calls
 * @property {'union' | 'sum' | 'any' | 'count' | 'first'} [fold]
 * @property {true} [estimate]
 */

/** @type {readonly FactDef[]} */
export const CATALOG = Object.freeze(
  /** @type {FactDef[]} */ ([
    { name: 'deck.size', tier: 'deck', type: 'record', since: 1, source: 'sizes:isRegisteredSize' },
    { name: 'deck.colorMode', tier: 'deck', type: 'record', since: 1, source: 'resolve-color-mode:deckColorModeValue' },
    { name: 'deck.theme', tier: 'deck', type: 'record', since: 1, source: 'resolve-theme:readFrontMatterDeckTheme' },
    { name: 'deck.palette', tier: 'deck', type: 'record', since: 1, source: 'resolve-palette:readFrontMatterTheme' },
    { name: 'deck.lang', tier: 'deck', type: 'record', since: 1, source: 'resolve-narration:frontMatterLang' },
    { name: 'deck.lenses', tier: 'deck', type: 'record', since: 1, source: 'lente:parseLensRegistry' },
    { name: 'deck.plugins', tier: 'deck', type: 'list', since: 1, source: 'deck-plugins:deckPluginList' },
    { name: 'slide.classWords', tier: 'slide', part: 'own', type: 'list', since: 1, source: 'lente-host:slideSettings' },
    { name: 'slide.title', tier: 'slide', part: 'own', type: 'string', since: 1, source: 'slide-title:slideTitles' },
    { name: 'slide.words', tier: 'slide', part: 'own', type: 'number', since: 1, source: 'prose-words:proseWordCount' },
    { name: 'slide.media', tier: 'slide', part: 'own', type: 'list', since: 1, source: 'slide-title:blankCommentsAndFences' },
    { name: 'slide.notes', tier: 'slide', part: 'own', type: 'record', since: 1, source: 'slide-notes:slideNotes' },
    { name: 'slide.fences', tier: 'slide', part: 'own', type: 'list', since: 1, source: 'slide-title:blankCommentsAndFences' },
    { name: 'slide.records', tier: 'slide', part: 'own', type: 'list', since: 1, source: 'meta-door:isRecordOpener' },
    { name: 'slide.component', tier: 'slide', part: 'resolved', type: 'string', since: 1, source: 'resolve-component:isLayoutToken' },
    { name: 'slide.variant', tier: 'slide', part: 'resolved', type: 'list', since: 1, source: 'component-variants.generated' },
    { name: 'slide.modifiers', tier: 'slide', part: 'resolved', type: 'list', since: 1, source: 'component-variants.generated' },
    { name: 'slide.unrecognized', tier: 'slide', part: 'resolved', type: 'list', since: 1, source: 'component-variants.generated' },
    { name: 'slide.hidden', tier: 'slide', part: 'resolved', type: 'boolean', since: 1, source: 'lente-host:slideSettings' },
    { name: 'slide.lens', tier: 'slide', part: 'resolved', type: 'list', since: 1, source: 'lente-host:slideSettings' },
    { name: 'slide.plugins', tier: 'slide', part: 'resolved', type: 'list', since: 1, source: 'plugins:DETECT' },
    { name: 'slide.tokens', tier: 'slide', part: 'resolved', type: 'record', since: 1, source: 'style-markdown-scan:scanMarkdown' },
    { name: 'slide.panes', tier: 'slide', part: 'resolved', type: 'list', since: 1, source: 'pane-spec:splitPaneMarkdown' },
    { name: 'pane.classWords', tier: 'pane', part: 'own', type: 'list', since: 1, source: 'lente-host:slideSettings' },
    { name: 'pane.title', tier: 'pane', part: 'own', type: 'string', since: 1, source: 'slide-title:slideTitles' },
    { name: 'pane.words', tier: 'pane', part: 'own', type: 'number', since: 1, source: 'prose-words:proseWordCount' },
    { name: 'pane.media', tier: 'pane', part: 'own', type: 'list', since: 1, source: 'slide-title:blankCommentsAndFences' },
    { name: 'pane.fences', tier: 'pane', part: 'own', type: 'list', since: 1, source: 'slide-title:blankCommentsAndFences' },
    { name: 'pane.records', tier: 'pane', part: 'own', type: 'list', since: 1, source: 'meta-door:isRecordOpener' },
    { name: 'pane.component', tier: 'pane', part: 'resolved', type: 'string', since: 1, source: 'resolve-component:isLayoutToken' },
    { name: 'pane.variant', tier: 'pane', part: 'resolved', type: 'list', since: 1, source: 'component-variants.generated' },
    { name: 'pane.modifiers', tier: 'pane', part: 'resolved', type: 'list', since: 1, source: 'component-variants.generated' },
    { name: 'pane.unrecognized', tier: 'pane', part: 'resolved', type: 'list', since: 1, source: 'component-variants.generated' },
    { name: 'pane.plugins', tier: 'pane', part: 'resolved', type: 'list', since: 1, source: 'plugins:DETECT' },
    { name: 'pane.tokens', tier: 'pane', part: 'resolved', type: 'record', since: 1, source: 'style-markdown-scan:scanMarkdown' },
    { name: 'slides.written', tier: 'derived', type: 'number', since: 1, source: 'deck-facts:DERIVED', fold: 'count' },
    { name: 'slides.shown', tier: 'derived', type: 'number', since: 1, source: 'deck-facts:DERIVED', fold: 'count' },
    { name: 'pages.written', tier: 'derived', type: 'number', since: 1, source: 'deck-facts:DERIVED', fold: 'count' },
    { name: 'pages.shown', tier: 'derived', type: 'number', since: 1, source: 'deck-facts:DERIVED', fold: 'count' },
    { name: 'words.written', tier: 'derived', type: 'number', since: 1, source: 'deck-facts:DERIVED', fold: 'sum' },
    { name: 'words.shown', tier: 'derived', type: 'number', since: 1, source: 'deck-facts:DERIVED', fold: 'sum' },
    { name: 'components', tier: 'derived', type: 'list', since: 1, source: 'deck-facts:DERIVED', fold: 'union' },
    { name: 'uses', tier: 'derived', type: 'boolean', since: 1, source: 'deck-facts:usesLayout', fold: 'any' },
    { name: 'has.closing', tier: 'derived', type: 'boolean', since: 1, source: 'deck-facts:DERIVED', fold: 'any' },
    { name: 'has.title', tier: 'derived', type: 'boolean', since: 1, source: 'deck-facts:DERIVED', fold: 'any' },
    { name: 'has.agenda', tier: 'derived', type: 'boolean', since: 1, source: 'deck-facts:DERIVED', fold: 'any' },
    { name: 'media', tier: 'derived', type: 'list', since: 1, source: 'deck-facts:DERIVED', fold: 'union' },
    { name: 'fences', tier: 'derived', type: 'list', since: 1, source: 'deck-facts:DERIVED', fold: 'union' },
    { name: 'plugins', tier: 'derived', type: 'list', since: 1, source: 'deck-facts:DERIVED', fold: 'union' },
    { name: 'sections', tier: 'derived', type: 'list', since: 1, source: 'deck-facts:DERIVED', fold: 'first' },
    { name: 'cssModules', tier: 'derived', type: 'list', since: 1, source: 'deck-facts:cssModulesEstimate', fold: 'union', estimate: true },
    { name: 'talkMinutes', tier: 'derived', type: 'number', since: 1, source: 'deck-facts:DERIVED', fold: 'sum', estimate: true },
  ]).map((r) => Object.freeze(r)),
);

/** Counts additions and retirements; never goes down (§3 rule 3). */
export const CATALOG_VERSION = 1;

/** Plain data as one string: object keys sorted, so two equal answers serialize the same (§2, §4.1). */
export function canonicalJson(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  return `{${Object.keys(v)
    .sort()
    .filter((k) => v[k] !== undefined)
    .map((k) => `${JSON.stringify(k)}:${canonicalJson(v[k])}`)
    .join(',')}}`;
}

/** SHA-256 over every row, hex: the cache key a reader carries (§3 rule 3). */
export const CATALOG_HASH = sha256Hex(canonicalJson({ version: CATALOG_VERSION, rows: CATALOG }));

const BY_NAME = new Map(CATALOG.map((r) => [r.name, r]));

/**
 * The catalog version a reader asked for, or the current one. A version this catalog does not have is refused in plain
 * words (§3 rule 6), as `factsRefusal` refuses a package's slide-facts version (./code-shape.mjs).
 * @param {number} [version]
 * @returns {number}
 */
export function pinnedVersion(version) {
  if (version === undefined) return CATALOG_VERSION;
  if (!Number.isInteger(version) || version < 1) throw new RangeError(`a deck-facts catalog version is a whole number from 1, not ${JSON.stringify(version)}`);
  if (version > CATALOG_VERSION) throw new RangeError(`deck-facts catalog version ${version} was asked for, and this Feybon has versions 1 to ${CATALOG_VERSION}: the reader was made for a newer Feybon`);
  return version;
}

/**
 * The row `name` has under catalog `version`, as a state: the row, `unknown` (no such name then), or `retired`.
 * @param {string} name
 * @param {number} [version]
 * @returns {{ def: FactDef } | Answer}
 */
export function lookup(name, version) {
  return lookupIn(BY_NAME, name, pinnedVersion(version));
}

/**
 * The same against any catalog, by name: a reader on catalog `v` sees a row added later as `unknown`, and a row retired
 * by then as `retired` (§3 rules 1, 4). Exported for the tests, which play an older reader on a newer catalog.
 * @param {ReadonlyMap<string, FactDef>} byName
 * @param {string} name
 * @param {number} v
 * @returns {{ def: FactDef } | Answer}
 */
export function lookupIn(byName, name, v) {
  const def = byName.get(name);
  if (!def || def.since > v) return unknown(v);
  if (def.retired !== undefined && def.retired <= v) return { retired: true, use: def.use ?? '' };
  return { def };
}

// ── The answer states ─────────────────────────────────────────────────────────

/**
 * @typedef {{ value: unknown } | { absent: true } | { unrecognized: true, raw: string } | { unknown: true, catalog: number } | { retired: true, use: string }} Answer
 */

/** @param {unknown} v @returns {Answer} */
export const value = (v) => ({ value: v });
/** @type {Answer} */
export const ABSENT = Object.freeze({ absent: true });
/** @param {string} raw @returns {Answer} */
export const unrecognized = (raw) => ({ unrecognized: true, raw });
/** @param {number} [catalog] @returns {Answer} */
export const unknown = (catalog = CATALOG_VERSION) => ({ unknown: true, catalog });

/**
 * A remembered answer, frozen all the way down. Every reader of a revision (and every revision a stepped fold leaves
 * unchanged) shares one answer object, so one reader's mutation would become every later reader's answer: frozen, it
 * throws instead. @template T @param {T} a @returns {T}
 */
function frozen(a) {
  if (a && typeof a === 'object' && !Object.isFrozen(a)) {
    for (const v of Object.values(a)) frozen(v);
    Object.freeze(a);
  }
  return a;
}

// ── The front matter, read once per text ──────────────────────────────────────

/** @typedef {{ keys: ReturnType<typeof frontMatterKeys>, raw: Record<string, string>, answers: Map<string, Answer> }} Front */

let lastText = /** @type {string | null} */ (null);
let lastFront = /** @type {Front | null} */ (null);
/** @param {string} front the front matter between its fences ('' when none) @returns {Front} */
function readFront(front) {
  const text = String(front ?? '');
  if (text === lastText && lastFront) return lastFront;
  const keys = frontMatterKeys(text);
  /** @type {Record<string, string>} */
  const raw = Object.create(null);
  // The last column-0 line of a key wins, as the engine reads it (#3050, D1).
  for (const k of keys) if (!k.indent) raw[k.name] = k.raw.trim();
  lastText = text;
  lastFront = { keys, raw: Object.freeze(raw), answers: new Map() };
  return lastFront;
}

/** What the deck wrote for `key` at column 0, unquoted, or null when it wrote nothing. */
function declared(f, key) {
  const line = topLevelKey(f.keys, key);
  return line ? frontMatterScalar(line.raw) : null;
}

/**
 * Every top-level front-matter key as written (the text after the colon), keys this catalog does not know included,
 * in a null-prototype object (§2.1, §3 rule 5).
 * @param {string} front
 * @returns {Readonly<Record<string, string>>}
 */
export function deckRaw(front) {
  return readFront(front).raw;
}

// ── setting(key): any key the registries know ─────────────────────────────────

let settingKeySet = /** @type {Set<string> | null} */ (null);
/** Every key the registries know, read from them, so a new row answers with no code here (§2.1). @returns {Set<string>} */
function settingKeys() {
  settingKeySet ??= new Set(withPluginRegisters(PLUGIN_REGISTERS).map((r) => r.key));
  return settingKeySet;
}

/**
 * Any key a registry knows: `{ value: { declared, raw } }` when the deck writes it, `absent` when not, `unknown` for a
 * key no registry knows. No `effective`: a key that needs one earns a named fact and a resolver (§2.1).
 * @param {string} front
 * @param {string} key
 * @returns {Answer}
 */
export function deckSetting(front, key) {
  if (!settingKeys().has(key)) return unknown();
  const f = readFront(front);
  const line = topLevelKey(f.keys, key);
  if (!line) return ABSENT;
  return value({ declared: frontMatterScalar(line.raw), raw: line.raw.trim() });
}

// ── The named deck facts ──────────────────────────────────────────────────────

/** The front matter as a whole-source reader wants it. @param {string} front */
const fenced = (front) => `---\n${front}\n---\n`;
const px = (s) => Number.parseFloat(String(s));
/** @param {{ width: string, height: string }} s */
const familyOf = (s) => (px(s.width) > px(s.height) ? 'wide' : px(s.width) < px(s.height) ? 'tall' : 'square');

/** @type {Record<string, (front: string, f: Front) => Answer>} */
const DECK = {
  'deck.size': (_, f) => {
    const d = declared(f, 'size');
    if (d && !isRegisteredSize(d)) return unrecognized(d);
    const name = d || DEFAULT_SIZE_NAME;
    const s = SIZES[name];
    return value({ declared: d, effective: { name, width: px(s.width), height: px(s.height), family: familyOf(s) } });
  },
  'deck.colorMode': (front, f) => value({ declared: declared(f, 'color-mode'), effective: deckColorModeValue(front) }),
  // The deck's whole look (engineering/decisions/2026-12-16-vocabulary-rename.md §6.3): the `theme:` it names, else the
  // house default `classic`. A name no theme has (a typo, or a palette under the key's old meaning) is unrecognized,
  // the way an unknown `size:` is. Until 2026-12-21 this fact answered the palette: §3 rule 1 binds from the first
  // published catalog (the dated note there), and the palette moved to `deck.palette`.
  'deck.theme': (front, f) => {
    const d = declared(f, 'theme');
    if (d && !isDeckTheme(d)) return unrecognized(d);
    return value({ declared: d, effective: d ? d.toLowerCase() : 'classic' });
  },
  // The deck's colors: the `palette:` it names, else the one its theme recommends; null when neither names one.
  'deck.palette': (front, f) => value({ declared: declared(f, 'palette'), effective: readFrontMatterTheme(fenced(front)) }),
  // The deck default when absent is the settings table's (`lang`, 'en').
  'deck.lang': (front, f) => value({ declared: declared(f, 'lang'), effective: frontMatterLang(fenced(front)) ?? 'en' }),
  'deck.lenses': (front, f) => {
    if (!topLevelKey(f.keys, 'lenses')) return ABSENT;
    const reg = parseLensRegistry(front);
    // The registry always holds `full`; the deck declared it only when it wrote a `full:` line of its own (#4141 checker).
    const writesFull = /^[ \t]+full[ \t]*:/m.test(front);
    return value({ declared: reg.lenses.map((l) => l.id).filter((id) => id !== 'full' || writesFull).sort(), default: reg.default ?? null });
  },
  'deck.plugins': (front, f) => (topLevelKey(f.keys, 'plugins') ? value(deckPluginList(fenced(front))) : ABSENT),
};

/**
 * A deck fact by name, from the front matter alone.
 * @param {string} front the front matter between its fences ('' when none)
 * @param {string} name
 * @param {{ version?: number }} [o]
 * @returns {Answer}
 */
export function deckFact(front, name, o = {}) {
  const l = lookup(name, o.version);
  if (!('def' in l)) return l;
  if (l.def.tier !== 'deck') return unknown(pinnedVersion(o.version));
  // Remembered per front-matter text: a key that leaves the front matter alone gets the same answer object back, which a
  // watcher skips without serializing it.
  const f = readFront(front);
  let a = f.answers.get(name);
  if (a === undefined) f.answers.set(name, (a = frozen(DECK[name](String(front ?? ''), f))));
  return a;
}

// ── Slide and pane facts (§2.2) ───────────────────────────────────────────────
//
// One record per written slide, in two parts. OWN facts read the slide's text alone, so they are cached on it: two
// identical slides share one entry, and an edit recomputes the slide it touched. RESOLVED facts add what other slides
// pass in (`inputs`, the class a `carry` runs on) and the deck's own `class:` (the context), so a carried class never
// goes stale. The Doc caches the whole record on (text, context, inputs); the own part is cached here once per text.
// Each fact reads the engine's or the linter's own reader, named in its catalog row.

const LAYOUT_VARIANTS = /** @type {Record<string, readonly string[]>} */ (VARIANTS.variants);
const MODIFIER_WORDS = new Set(/** @type {string[]} */ (VARIANTS.modifiers));
const ANY_VARIANT = new Set(Object.values(LAYOUT_VARIANTS).flat());
const PLUGIN_NAMES = Object.keys(DETECT).sort();
const sorted = (/** @type {Iterable<string>} */ xs) => [...new Set(xs)].sort();
const wordsOf = (/** @type {string} */ s) => String(s ?? '').split(/\s+/).filter(Boolean);

// What the slide shows and what it says, from the text with its comments and fences blanked (slide-title.mjs).
// Linear: alt text holds no bracket, so no `![` restarts a scan another one began (HARD RULE #32).
const IMAGE_MD = /!\[([^[\]\n]*)\]\(<?([^)\s<>]+)/g;
// A reference image, `![alt][label]` (or `![alt][]`, the label being the alt), and a definition on the same slide.
const IMAGE_REF = /!\[([^[\]\n]*)\]\[([^[\]\n]*)\]/g;
const LINK_DEF = /^ {0,3}\[([^[\]\n]+)\]:[ \t]*<?([^\s<>]+)/gm;
// A code span on one line: what it shows is code, never an image (the #4141 checker).
const CODE_SPAN = /`[^`\n]*`/g;
const MEDIA_LINE = /^[ \t]*@(image|video|audio)[ \t]+(\S+)/gm;
const MEDIA_TAGS = new Map([
  ['img', 'image'],
  ['video', 'video'],
  ['audio', 'audio'],
]);
// Any indent: a fence inside a list item sits past the item's marker (the #4141 checker).
const FENCE_OPEN = /^[ \t]*(`{3,}|~{3,})[ \t]*([^\s`{]*)/;

/** Every image, video or audio the slide shows, `{ kind, src, alt }`, in source order. @param {string} text */
function mediaOf(text) {
  const t = blankCommentsAndFences(text)
    .join('\n')
    .replace(CODE_SPAN, (c) => ' '.repeat(c.length));
  /** @type {{ at: number, kind: string, src: string, alt: string }[]} */
  const out = [];
  for (const m of t.matchAll(IMAGE_MD)) out.push({ at: m.index, kind: 'image', src: m[2], alt: m[1] });
  if (t.includes('![')) {
    // A label the slide does not define is defined on another slide; the image is still the slide's, its source unknown here.
    const defs = new Map([...t.matchAll(LINK_DEF)].map((d) => [d[1].trim().toLowerCase(), d[2]]));
    for (const m of t.matchAll(IMAGE_REF)) out.push({ at: m.index, kind: 'image', src: defs.get((m[2] || m[1]).trim().toLowerCase()) ?? '', alt: m[1] });
  }
  for (const m of t.matchAll(MEDIA_LINE)) out.push({ at: m.index, kind: m[1], src: m[2], alt: '' });
  // Author HTML is read by the security spine's own tag reader (HARD RULE #22), never by a private pattern.
  if (t.includes('<')) {
    for (const tag of scanHtml(t).tags) {
      const kind = !tag.closing && MEDIA_TAGS.get(tag.name);
      if (!kind) continue;
      const attr = (/** @type {string} */ n) => {
        const a = tag.attrs.find((/** @type {any} */ x) => x.name === n);
        return a ? decodeEntities(t.slice(a.vFrom, a.vTo)) : '';
      };
      const src = attr('src');
      if (src) out.push({ at: tag.from, kind, src, alt: attr('alt') });
    }
  }
  return out.sort((a, b) => a.at - b.at).map(({ kind, src, alt }) => ({ kind, src, alt }));
}

/** Each fenced block's language, sorted and unique; a fence with none names nothing. @param {string} text */
function fencesOf(text) {
  const langs = [];
  /** @type {string | null} */
  let open = null;
  // A fence written inside an HTML comment is no fence (the #4141 checker).
  for (const line of stripAllComments(String(text)).split('\n')) {
    const m = FENCE_OPEN.exec(line);
    if (!m) continue;
    if (open === null) {
      open = m[1];
      if (m[2]) langs.push(m[2].toLowerCase());
    } else if (m[1][0] === open[0] && m[1].length >= open.length && !m[2]) open = null;
  }
  return sorted(langs);
}

/** The slide's comments (fences skipped), each split once: its raw text, and whether it is a record or a note. */
function commentFacts(/** @type {string} */ text) {
  /** @type {string[]} */
  const records = [];
  /** @type {Record<string, number>} */
  const notes = {};
  for (const c of commentsOf(text)) {
    const body = c.slice(4, c.endsWith('-->') ? -3 : undefined);
    if (isRecordOpener(body)) records.push(c);
  }
  // Each note's words, in the order the slide first names them, from the one reader the Studio shows
  // (lib/core/slide-notes.mjs): a note shown inside a code block is content, never a note.
  const texts = slideNotes(text);
  for (const name of slideNoteNames(text)) notes[name] = wordsOf(texts[/** @type {'note'} */ (name)]).length;
  return { records, notes };
}

/** The plugins a text's content needs, by each plugin's own detector (lib/plugins/detect.generated.mjs), over the text
 *  with its comments taken out: a record's braces or a note's words are never content. */
const pluginsOf = (/** @type {string} */ text) => {
  const t = stripAllComments(text);
  return PLUGIN_NAMES.filter((n) => DETECT[n](t));
};

/** The style tokens a text will carry (the `scanDocument` shape, sorted arrays), with resolved class words added. */
function tokensOf(/** @type {string} */ text, /** @type {readonly string[]} */ classes) {
  const t = scanMarkdown(text);
  return { c: sorted([...t.c, ...classes]), a: sorted(t.a), t: sorted(t.t), i: sorted(t.i) };
}

/**
 * Class words split by the catalog: the layout (the engine's rule, `content` when none is named), its own variants,
 * every other word a catalog knows (modifiers), and the words no catalog knows (`unrecognized`, §3.1).
 * @param {readonly string[]} words
 */
function splitClass(words) {
  const component = words.find((w) => isLayoutToken(w)) ?? 'content';
  const own = new Set(LAYOUT_VARIANTS[component] ?? []);
  const rest = words.filter((w) => w !== component);
  return {
    component,
    // Whether the resolved words name a layout at all, or `component` is the engine's default: `slide.component`
    // answers `unrecognized` only when they name none and hold a word nothing knows (the #4141 checker: a slide's own
    // words were tested, so a layout a carry brought in still read as unrecognized).
    named: words.some((w) => isLayoutToken(w)),
    variant: sorted(rest.filter((w) => own.has(w))),
    modifiers: sorted(rest.filter((w) => !own.has(w) && (MODIFIER_WORDS.has(w) || ANY_VARIANT.has(w) || isLayoutToken(w)))),
    unrecognized: sorted(rest.filter((w) => !own.has(w) && !MODIFIER_WORDS.has(w) && !ANY_VARIANT.has(w) && !isLayoutToken(w))),
  };
}

/** Words of `a`, then the words of `b` it lacks: the deck's `class:` is appended to a slide's own, as the engine does. */
const merged = (/** @type {readonly string[]} */ a, /** @type {readonly string[]} */ b) => [...a, ...b.filter((w) => !a.includes(w))];

/** The own facts of one text (a slide's, or a pane's markdown). */
function ownOf(/** @type {string} */ text) {
  const { records, notes } = commentFacts(text);
  return { title: null, words: proseWordCount(text), media: mediaOf(text), fences: fencesOf(text), records, notes };
}

// Two memories, each under a flat copy of the slide's text. `deckMemo` holds the slides of the deck `recordsOf` last read,
// whatever their size, and forgets a slide when it leaves that deck. The Studio reads each pause's deck as a new Doc with no
// link to the one before, so a limit on this one read every photo slide again at every pause: the slides of a deck are asked
// in order, and each one dropped the next. `ownMemo` holds what is asked without a deck, up to OWN_CHARS characters.
const OWN_CHARS = 2_000_000;
/** @type {Map<string, any>} */
const ownMemo = new Map();
/** @type {Map<string, { k: string, own: Readonly<Record<string, any>> }>} */
let deckMemo = new Map();
/** How many texts `deckMemo` held after the last read. */
let deckHeld = 0;
/** Forget the slides `doc` no longer has. @param {any} doc @param {any} link its change from the revision before
 *  @param {SlideRecord[] | undefined} before that revision's records, when `doc` reused them
 *  @param {typeof deckMemo} seen the slides `doc` just asked for */
function keepDeck(doc, link, before, seen) {
  if (!before) {
    // Every slide was asked for, so `seen` is the deck. Asking again would hash every photo a second time, about 5 ms in Firefox.
    deckMemo = seen;
    deckHeld = seen.size;
    return;
  }
  for (const [k, entry] of seen) deckMemo.set(k, entry);
  const { slides } = link.change;
  if (!slides.added.length && !slides.removed.length && !slides.moved.length) {
    // Letters typed: drop the versions they replaced, and ask about no other slide. A slide added, removed or moved takes the
    // whole pass below: it can change the blank lines, and so the text, of a neighbor the change does not name.
    const gone = new Set(slides.edited);
    for (let j = 0; j < link.prev.units.length; j++) if (gone.has(link.prev.units[j].id)) deckMemo.delete(link.prev.unitText(j));
    // More texts than before: the map holds another deck, or an old version was not found.
    if (deckMemo.size <= deckHeld) {
      deckHeld = deckMemo.size;
      return;
    }
  }
  const kept = new Map();
  for (let i = 0; i < doc.units.length; i++) {
    const hit = deckMemo.get(doc.unitText(i));
    if (hit) kept.set(hit.k, hit);
  }
  deckMemo = kept;
  deckHeld = kept.size;
}
/** A slide's own facts, cached on its text (§2.2). @param {string} slide @param {typeof deckMemo} [seen] where `recordsOf` gathers the
 *  slides of the deck it reads */
function slideOwn(slide, seen) {
  followRules();
  const held = deckMemo.get(slide) ?? seen?.get(slide);
  if (held) {
    seen?.set(held.k, held);
    return held.own;
  }
  const hit = memoGet(ownMemo, slide, OWN_CHARS);
  if (hit) return hit;
  factsStats.reads++;
  // A FLAT COPY first: the slide is usually a slice of the deck, which in V8 is a view that keeps the whole deck alive,
  // and every string the record keeps (records, notes, titles, media) would be a view of it too. A record outlives its
  // revision (an untouched slide keeps it), so it would pin that revision's text (test/unit/core/lente-host-memory.test.js).
  const text = flatCopy(slide);
  const st = slideSettings(text);
  const titles = slideTitles(text);
  const { notes, ...rest } = ownOf(text);
  const split = mayHavePanes(text) ? splitPaneMarkdown(text) : null;
  const panes = (split?.panes ?? []).map((p, k) => {
    const words = [p.cls, ...p.modifiers].filter(Boolean);
    const { notes: _n, ...own } = ownOf(p.markdown);
    return { ...own, classWords: words, title: titles.panes[k] ?? null, plugins: pluginsOf(p.markdown) };
  });
  const own = Object.freeze({ ...rest, title: titles.title, notes, classWords: [...(st.spot ?? st.carry ?? [])], hidden: st.hidden, lens: wordsOf(st.lens ?? '').sort(), plugins: pluginsOf(text), panes });
  if (seen) seen.set(text, { k: text, own });
  else memoSet(ownMemo, text, own, OWN_CHARS);
  return own;
}

/**
 * One slide's facts: its own part, plus the resolved part from what slides before it pass in and the deck's `class:`.
 * A pane's class is its marker's words with the deck's `class:` appended; a carry does not reach into a pane.
 * @param {string} text
 * @param {{ context: string, inputs: string }} from
 * @param {typeof deckMemo} [seen] where `recordsOf` gathers the slides of the deck it reads
 * @returns {Readonly<Record<string, unknown>>}
 */
export function slideFacts(text, from, seen) {
  const own = slideOwn(text, seen);
  const st = slideSettings(text);
  // The deck's `class:` as the engine stamps it (lib/engine/slides.js): no layout names, no color words (#4141 checker).
  const deckWords = deckClassTokensFromFrontMatter(String(from.context ?? ''));
  const slideWords = st.spot ?? st.carry ?? (from.inputs ? wordsOf(from.inputs) : []);
  const classes = merged(slideWords, deckWords);
  const panes = own.panes.map((/** @type {any} */ p) => {
    // `named` stays internal to the slide (`slide.component`); a pane's facts print as the catalog defines them.
    const { named: _named, ...split } = splitClass(merged(p.classWords, deckWords));
    return { ...p, ...split };
  });
  return { ...own, ...splitClass(classes), panes };
}

/**
 * A slide's style tokens (the `scanDocument` shape, sorted arrays), and each pane's: computed on request, never in the
 * slide record, because the Markdown scan is the costliest reader and only the CSS path asks (§4.1, §5).
 * @param {string} text the slide's text
 * @param {any} f its record (`slideFacts`)
 */
export function slideTokens(text, f) {
  const words = (/** @type {any} */ r) => [r.component, ...r.variant, ...r.modifiers, ...r.unrecognized];
  const split = f.panes.length ? splitPaneMarkdown(text) : null;
  return { ...tokensOf(text, words(f)), panes: f.panes.map((/** @type {any} */ p, /** @type {number} */ k) => tokensOf(split?.panes[k]?.markdown ?? '', words(p))) };
}

/** Every deck fact of a front matter, by name: what the Doc caches as its deck facts. @param {string} context */
export function deckFactsOf(context) {
  /** @type {Record<string, Answer>} */
  const out = {};
  for (const r of CATALOG) if (r.tier === 'deck' && r.retired === undefined) out[r.name] = DECK[r.name](String(context ?? ''), readFront(context));
  return out;
}

// What slides before unit `i` pass in: the class the last `carry` on or before `i - 1` runs on, as the adapter's
// settle walk counts it (lib/core/lente-host.mjs). `doc.facts()` asks for i = 0, 1, 2… on one `unitText`, so the run
// is kept between calls and the walk is linear in the deck; any other order starts the walk over.
/** @type {((j: number) => string) | null} */
let runOf = null;
let runAt = -1;
/** @type {readonly string[] | null} */
let run = null;
/** @param {number} i @param {(j: number) => string} unitText */
export function carriedInto(i, unitText) {
  if (runOf !== unitText || runAt >= i) {
    runOf = unitText;
    runAt = -1;
    run = null;
  }
  while (runAt < i - 1) {
    runAt++;
    const s = slideSettings(unitText(runAt));
    if (s.carry) run = s.carry;
  }
  return run ? run.join(' ') : '';
}

/** The readers `doc.facts()` asks: installed into this module's lente-host as it loads, and exported for a host whose
 *  Doc comes from another lente-host copy. The Studio loads this module from the engine build (`esm/deck-facts.js`)
 *  and installs them into its own copy (docs/src/components/studio/deck-facts-store.ts), so that copy's `doc.facts()`
 *  answers. They read only the unit text and the context Lente hands them. */
export const DECK_FACTS_RULES = Object.freeze({ inputs: carriedInto, facts: slideFacts, deckFacts: deckFactsOf });
setDeckFactsRules(DECK_FACTS_RULES);

/** The plugin admission of the boundary parser these readers parse each slide with (its classes, hide mark, heading
 *  splits). A host that loads this module as its own copy (the Studio, from `esm/deck-facts.js`) sets it to the deck's,
 *  as it sets its own copy's: a `$$` read as math under one admission and as text under another holds different
 *  comments. */
export { setBoundaryPluginsOff as setFactsPluginsOff } from './lente-host.mjs';

// ── Derived facts: folds over the slides, for the deck or one lens (§2.3) ─────
//
// Computed on request and remembered per revision (a Doc is one revision). A fold over a lens folds only the lens's
// members, in author order. `written` counts every slide; `shown` leaves hidden ones out, and every other fold (the
// layouts, the media, `has.*`) reads the shown slides, the ones a reader meets.

/** @type {WeakMap<object, Map<string, Answer>>} */
let derivedMemo = new WeakMap();

// THE FOLDS READ THEIR OWN RECORDS, one per slide per revision, not `doc.facts()`: that call fingerprints every slide
// (SHA-256 over its text) and keys its cache on each revision, about 1.5 ms at 1,000 slides, which a key with a watched
// fact would pay every time. Here a slide's incoming carry is the adapter's own `state.carry[i - 1]` (no walk), and a
// revision the host advanced reuses every record whose slide the change did not touch and whose incoming carry held,
// so a key costs the slide it edited. The records equal `doc.facts()`'s (test/unit/core/deck-facts.test.js holds them
// to it over random edits).

/** Work counters for the tests and the bench: slide records computed for the folds, folds stepped (not walked), and slide
 *  texts read whole (not remembered). */
export const factsStats = { records: 0, steps: 0, reads: 0 };

/** @typedef {{ id: string, f: any }} SlideRecord */
/** @type {WeakMap<object, SlideRecord[]>} */
let recordsMemo = new WeakMap();
/** What `advance` saw: the revision before `next`, and the change between them; read once by `recordsOf`, and dropped
 *  when a newer revision arrives. @type {WeakMap<object, { prev: any, change: any }>} */
let lineage = new WeakMap();
const sameWords = (/** @type {readonly string[] | null | undefined} */ a, /** @type {readonly string[] | null | undefined} */ b) => a === b || (!!a && !!b && a.join(' ') === b.join(' '));

/** Every slide's record of one revision. @param {any} doc @returns {SlideRecord[]} */
function recordsOf(doc) {
  followRules();
  const hit = recordsMemo.get(doc);
  if (hit) return hit;
  const context = doc.frontMatter().text;
  const carry = /** @type {(readonly string[] | null)[]} */ (doc.state.carry);
  const link = lineage.get(doc);
  // Read once: the link is dropped here, so no revision keeps its predecessor alive past its own records.
  lineage.delete(doc);
  const before = link && !link.change.context.changed ? recordsMemo.get(link.prev) : undefined;
  const touched = before ? new Set([...link.change.slides.edited, ...link.change.slides.added]) : null;
  /** @type {SlideRecord[]} */
  const out = new Array(doc.units.length);
  /** @type {typeof deckMemo} */
  const seen = new Map();
  for (let i = 0; i < doc.units.length; i++) {
    const id = doc.units[i].id;
    const incoming = i ? carry[i - 1] : null;
    if (before && !touched?.has(id)) {
      // The records of a revision line up with its units, so the slide's old record is at its old index: after a typed
      // key that is usually the same index, and `indexOf` (a map Lente builds per revision) answers only for a moved one.
      const j = link.prev.units[i]?.id === id ? i : link.prev.indexOf(id);
      if (j >= 0 && sameWords(j ? link.prev.state.carry[j - 1] : null, incoming)) {
        out[i] = before[j];
        continue;
      }
    }
    factsStats.records++;
    out[i] = { id, f: slideFacts(doc.unitText(i), { context, inputs: incoming ? incoming.join(' ') : '' }, seen) };
  }
  recordsMemo.set(doc, out);
  keepDeck(doc, link, before, seen);
  rememberSteps(doc, link?.prev, before, out);
  return out;
}

/**
 * What a fold needs to step from the last revision: the positions whose record changed, and the last revision's folds.
 * Only when the revision has as many records as the last: each whole-deck fold is a sum (or a set) over positions, so it
 * steps exactly by the positions whose record changed, a moved slide included.
 * @param {any} doc @param {any} prev @param {SlideRecord[] | undefined} before @param {SlideRecord[]} out
 */
function rememberSteps(doc, prev, before, out) {
  if (!before || before.length !== out.length) return;
  /** @type {Array<[SlideRecord, SlideRecord]>} */
  const pairs = [];
  for (let i = 0; i < out.length; i++) if (out[i] !== before[i]) pairs.push([before[i], out[i]]);
  // The last revision's folds by reference, not the revision itself: a Doc never holds its predecessor alive here.
  stepsMemo.set(doc, { answers: answersOf(prev), pairs });
}

// STEPPED FOLDS. A typed key changes one slide's record, so a whole-deck fold over 1,000 slides need not walk 1,000
// records: when a revision has as many records as its predecessor (`stepsMemo`), a fold steps the predecessor's answer
// by the positions whose record changed, and hands back the SAME answer object when nothing moved, which a watcher then
// skips without serializing it. A lens fold, an added or removed slide and a front-matter change fold whole. The stepped
// answers equal the whole folds (test/unit/core/deck-facts.test.js, over random edits).

/** @type {WeakMap<object, { answers: Map<string, Answer>, pairs: Array<[SlideRecord, SlideRecord]> }>} */
let stepsMemo = new WeakMap();
/** A revision's remembered folds, by key. @param {object} doc @returns {Map<string, Answer>} */
function answersOf(doc) {
  followRules();
  let m = derivedMemo.get(doc);
  if (!m) derivedMemo.set(doc, (m = new Map()));
  return m;
}
const shownOf = (/** @type {any} */ f) => (f.hidden ? 0 : 1);
const shownWords = (/** @type {any} */ f) => (f.hidden ? 0 : f.words);
/** @param {Answer} a @param {number} n */
const countStep = (a, n) => (n === /** @type {any} */ (a).value ? a : value(n));
/** @param {any} a @param {any} b */
const sameComponents = (a, b) => {
  if (a.hidden !== b.hidden) return false;
  if (a.hidden) return true;
  if (a.component !== b.component || a.panes.length !== b.panes.length) return false;
  for (let k = 0; k < a.panes.length; k++) if (a.panes[k].component !== b.panes[k].component) return false;
  return true;
};
/** @param {number} words */
const minutesOf = (words) => Math.round((words / SPEAK_WPM) * 10) / 10;

/** Each steppable fold: (last answer, changed records, doc) → the answer, or undefined to fold whole. */
/** @type {Record<string, (a: any, pairs: Array<[SlideRecord, SlideRecord]>, doc: any) => Answer | undefined>} */
const STEPS = {
  'slides.written': (a) => a,
  'slides.shown': (a, pairs) => countStep(a, pairs.reduce((n, [o, c]) => n + shownOf(c.f) - shownOf(o.f), a.value)),
  'words.written': (a, pairs) => countStep(a, pairs.reduce((n, [o, c]) => n + c.f.words - o.f.words, a.value)),
  'words.shown': (a, pairs) => countStep(a, pairs.reduce((n, [o, c]) => n + shownWords(c.f) - shownWords(o.f), a.value)),
  components: (a, pairs) => (pairs.every(([o, c]) => sameComponents(o.f, c.f)) ? a : undefined),
  talkMinutes: (a, _pairs, doc) => {
    const m = minutesOf(/** @type {number} */ (/** @type {any} */ (derivedFact(doc, 'words.shown')).value));
    return m === a.value ? a : { value: m, estimate: true };
  },
};

/** A whole-deck fold stepped from the last revision's answer, or undefined when it must fold whole. @param {any} doc @param {string} name */
function stepped(doc, name) {
  const step = STEPS[name];
  if (!step) return undefined;
  recordsOf(doc);
  const s = stepsMemo.get(doc);
  const last = s?.answers.get(`${name}|`);
  if (!s || !last || !('value' in last)) return undefined;
  const a = step(last, s.pairs, doc);
  if (a !== undefined) factsStats.steps++;
  return a;
}

/** One revision's slide records as `[id, facts]` pairs: what the tests hold equal to `doc.facts()`. @param {any} doc */
export const recordsFor = (doc) => recordsOf(doc).map((r) => [r.id, r.f]);

/** @type {WeakMap<object, Map<string, Set<string>>>} */
let lensMemo = new WeakMap();
/** The ids of a lens's members, by Lente's own membership rule (`doc.facts(lens)`), remembered per revision. */
function lensIds(/** @type {any} */ doc, /** @type {string} */ lens) {
  followRules();
  let m = lensMemo.get(doc);
  if (!m) lensMemo.set(doc, (m = new Map()));
  let ids = m.get(lens);
  if (!ids) m.set(lens, (ids = new Set(doc.facts(lens).units.map((/** @type {{ id: string }} */ u) => u.id))));
  return ids;
}

/** @type {WeakMap<object, Map<string, { written: SlideRecord[], shown: SlideRecord[] }>>} */
let membersMemo = new WeakMap();

/** The boundary rules generation every cache above was filled under. A slide's classes, hide mark and heading splits are
 *  parsed with the boundary parser, so its plugin admission changes them: a `$$` read as math under one admission and
 *  as text under another holds different comments. When the generation moves (`setBoundaryPluginsOff`, which the
 *  Studio calls with each deck's admission as `setFactsPluginsOff`), every cache starts over, as lente-host's do. */
let cachesGeneration = boundaryRulesGeneration();
function followRules() {
  const g = boundaryRulesGeneration();
  if (g === cachesGeneration) return;
  cachesGeneration = g;
  ownMemo.clear();
  deckMemo = new Map();
  deckHeld = 0;
  derivedMemo = new WeakMap();
  recordsMemo = new WeakMap();
  lineage = new WeakMap();
  stepsMemo = new WeakMap();
  lensMemo = new WeakMap();
  membersMemo = new WeakMap();
}
/** The shown slides' records of a lens (or the whole deck), and the written ones, remembered per revision. @param {any} doc @param {string} [lens] */
function membersOf(doc, lens) {
  followRules();
  let m = membersMemo.get(doc);
  if (!m) membersMemo.set(doc, (m = new Map()));
  let hit = m.get(lens ?? '');
  if (!hit) {
    const all = recordsOf(doc);
    const written = lens ? all.filter((r) => lensIds(doc, lens).has(r.id)) : all;
    let shown = /** @type {SlideRecord[] | null} */ (null);
    // `shown` is built on first read: the hot folds walk `written` and skip hidden slides in place.
    m.set(lens ?? '', (hit = { written, get shown() { return (shown ??= written.filter((r) => !r.f.hidden)); } }));
  }
  return hit;
}

/** The words of some slides, the hidden ones left out when `shown`. @param {SlideRecord[]} rs @param {boolean} [shown] */
const sumWords = (rs, shown = false) => {
  let n = 0;
  for (const r of rs) if (!shown || !r.f.hidden) n += r.f.words;
  return n;
};

/** Every layout a slide and its panes use. @param {any} f */
const layoutsOf = (f) => [f.component, ...f.panes.map((/** @type {any} */ p) => p.component)];

/** @type {Record<string, (doc: any, lens: string | undefined) => Answer>} */
const DERIVED = {
  'slides.written': (doc, lens) => value(membersOf(doc, lens).written.length),
  'slides.shown': (doc, lens) => {
    let n = 0;
    for (const r of membersOf(doc, lens).written) if (!r.f.hidden) n++;
    return value(n);
  },
  'pages.written': (doc, lens) => {
    const ids = new Set(membersOf(doc, lens).written.map((u) => u.id));
    return value(rendered(doc).filter((p) => ids.has(p.slide)).length);
  },
  'pages.shown': (doc, lens) => value(pages(doc, lens ? { lens } : {}).length),
  'words.written': (doc, lens) => value(sumWords(membersOf(doc, lens).written)),
  'words.shown': (doc, lens) => value(sumWords(membersOf(doc, lens).written, true)),
  components: (doc, lens) => {
    const seen = new Set();
    for (const u of membersOf(doc, lens).written) {
      if (u.f.hidden) continue;
      seen.add(u.f.component);
      for (const p of u.f.panes) seen.add(p.component);
    }
    return value([...seen].sort());
  },
  'has.closing': (doc, lens) => value(membersOf(doc, lens).shown.some((u) => layoutsOf(u.f).includes('closing'))),
  'has.title': (doc, lens) => value(membersOf(doc, lens).shown.some((u) => layoutsOf(u.f).includes('title'))),
  'has.agenda': (doc, lens) => value(membersOf(doc, lens).shown.some((u) => layoutsOf(u.f).includes('agenda'))),
  media: (doc, lens) => value(membersOf(doc, lens).shown.flatMap((u) => [...u.f.media, ...u.f.panes.flatMap((/** @type {any} */ p) => p.media)])),
  fences: (doc, lens) => value(sorted(membersOf(doc, lens).shown.flatMap((u) => u.f.fences))),
  plugins: (doc, lens) => value(sorted(membersOf(doc, lens).shown.flatMap((u) => u.f.plugins))),
  sections: (doc, lens) => {
    const ids = new Set(membersOf(doc, lens).shown.map((u) => u.id));
    const groups = doc.outline({ reader: true }).groups.map((/** @type {any} */ g) => ({ title: g.title, slides: g.units.filter((/** @type {any} */ u) => ids.has(u.id)).length }));
    return value(groups.filter((/** @type {{ slides: number }} */ g) => g.slides));
  },
  talkMinutes: (doc, lens) => ({ value: minutesOf(sumWords(membersOf(doc, lens).written, true)), estimate: true }),
};

/**
 * A derived fact by name, for the whole deck or one lens: a fold over the Doc's slide facts, remembered per revision.
 * @param {any} doc a Lente Doc opened on Lente's Feybon adapter
 * @param {string} name
 * @param {{ lens?: string, version?: number }} [o]
 * @returns {Answer}
 */
export function derivedFact(doc, name, o = {}) {
  const l = lookup(name, o.version);
  if (!('def' in l)) return l;
  if (l.def.tier !== 'derived') return unknown(pinnedVersion(o.version));
  if (!DERIVED[name]) throw new TypeError(`deck-facts: ${name} is asked with its own arguments (usesLayout, cssModulesEstimate)`);
  const lens = o.lens && o.lens !== 'full' ? o.lens : undefined;
  if (lens && !doc.registry.lenses.some((/** @type {{ id: string }} */ x) => x.id === lens)) return ABSENT;
  return remembered(doc, `${name}|${lens ?? ''}`, () => (lens ? undefined : stepped(doc, name)) ?? DERIVED[name](doc, lens));
}

/**
 * Does the deck (or a lens) use `component`? `true` or `false`, or `unknown` when a shown slide carries a class word no
 * catalog knows, which might be it (§2.3, §3.1): never `false` for a question this catalog cannot read.
 * @param {any} doc
 * @param {string} layout
 * @param {{ lens?: string, version?: number }} [o]
 * @returns {Answer}
 */
export function usesLayout(doc, component, o = {}) {
  const l = lookup('uses', o.version);
  if (!('def' in l)) return l;
  const lens = o.lens && o.lens !== 'full' ? o.lens : undefined;
  if (lens && !doc.registry.lenses.some((/** @type {{ id: string }} */ x) => x.id === lens)) return ABSENT;
  return remembered(doc, `uses|${component}|${lens ?? ''}`, () => {
    const shown = membersOf(doc, lens).shown;
    if (shown.some((u) => layoutsOf(u.f).includes(component))) return value(true);
    const unread = shown.some((u) => u.f.unrecognized.length || u.f.panes.some((/** @type {any} */ p) => p.unrecognized.length));
    return unread ? unknown() : value(false);
  });
}

/**
 * THE CSS ESTIMATE (§5): the style modules a deck (or a lens) may need, read from its source before any render. Always
 * `{ value, estimate: true }`, and it FAILS CLOSED: a host loads the floor and this, then the rest of the sheet when the
 * render's own scan finds a miss; the exact CSS of a render is `feybon css`. It folds what a per-slide scan misses: the
 * front matter's own tokens (a `finish:` class), each pane's tokens, a member's carried class (its resolved words), and
 * every shown slide's text, where an inline style may name a defined custom property or keyframe. Computed on request,
 * never watched (§4.1): the module scan is linear in text times names.
 * @param {any} doc
 * @param {{ index: object[], runtime?: { c?: string[], a?: string[], t?: string[], i?: string[] }, lens?: string }} o
 *   `index`: the style index the host serves (tools/style-needs-feybon.js `buildFeybonIndex`, the Studio's `needs.json`)
 * @returns {Answer} the indexes into `o.index` of the modules the deck may need
 */
export function cssModulesEstimate(doc, o) {
  const l = lookup('cssModules');
  if (!('def' in l)) return l;
  if (!Array.isArray(o?.index)) throw new TypeError('deck-facts: cssModules needs the style index the host serves (o.index)');
  const lens = o.lens && o.lens !== 'full' ? o.lens : undefined;
  if (lens && !doc.registry.lenses.some((/** @type {{ id: string }} */ x) => x.id === lens)) return ABSENT;
  /** @type {{ c: Set<string>, a: Set<string>, t: Set<string>, i: Set<string> }} */
  const tok = { c: new Set(), a: new Set(), t: new Set(), i: new Set() };
  const add = (/** @type {{ c: Iterable<string>, a: Iterable<string>, t: Iterable<string>, i: Iterable<string> }} */ x) => {
    for (const k of /** @type {const} */ (['c', 'a', 't', 'i'])) for (const v of x[k]) tok[k].add(v);
  };
  const front = scanMarkdown(fenced(doc.frontMatter().text));
  add(front);
  const text = [front.s];
  for (const r of membersOf(doc, lens).shown) {
    const t = doc.unitText(doc.indexOf(r.id));
    const st = slideTokens(t, r.f);
    add(st);
    for (const p of st.panes) add(p);
    text.push(t.toLowerCase());
  }
  const s = text.join('\n');
  const flags = neededModules(o.index, { ...tok, s }, undefined, o.runtime ? { ...o.runtime, text: s } : undefined);
  /** @type {number[]} */
  const out = [];
  for (let k = 0; k < flags.length; k++) if (flags[k]) out.push(k);
  return { value: out, estimate: true };
}

/** @param {object} doc @param {string} key @param {() => Answer} make */
function remembered(doc, key, make) {
  const m = answersOf(doc);
  let a = m.get(key);
  if (a === undefined) m.set(key, (a = frozen(make())));
  return a;
}

// ── The host API: one object per open deck (§4) ──────────────────────────────
//
// `createDeckFacts(doc)` sits beside the host's one writer (2026-12-11 §2.2): the writer calls `advance(next, change)`
// after each `type()` or `apply()`, and watchers hear the names that moved. Listener semantics (§4.1):
//   · only watched names are computed, for each watched lens; an unwatched name costs nothing;
//   · a watcher is called only when a watched answer differs from the last revision's, compared as canonical JSON, once
//     per revision, with every name that moved;
//   · `watch()` stores the current answers as the baseline and does not call back for them;
//   · a callback that advances the deck does not re-enter: that revision is queued and delivered after the current
//     dispatch, in revision order;
//   · a deleted lens answers `absent`, which its watchers hear as a move.

/**
 * @typedef {{ name: string, lens?: string, before: Answer, after: Answer }} Moved
 * @typedef {{ names: readonly string[], lens: string | undefined, cb: (moved: Moved[], revision: string) => void, last: string[], answers: Answer[] }} Watcher
 */

/**
 * The facts of one open deck.
 * @param {any} doc a Lente Doc opened on Lente's Feybon adapter (`openDeck`)
 */
export function createDeckFacts(doc) {
  let current = doc;
  /** @type {Set<Watcher>} */
  const watchers = new Set();
  /** @type {Array<[any, any]>} */
  const queue = [];
  let dispatching = false;
  /** @type {unknown[]} what watchers threw during one `advance`, rethrown (the first) when it is done */
  const thrown = [];

  /** @param {string} name @param {{ lens?: string, version?: number, layout?: string, index?: object[], runtime?: object }} [o] @returns {Answer} */
  function get(name, o = {}) {
    const l = lookup(name, o.version);
    if (!('def' in l)) return l;
    const { tier } = l.def;
    if (tier === 'deck') {
      const lens = o.lens && o.lens !== 'full' ? o.lens : undefined;
      if (lens && !current.registry.lenses.some((/** @type {{ id: string }} */ x) => x.id === lens)) return ABSENT;
      return deckFact(current.frontMatter().text, name, o);
    }
    if (name === 'uses') {
      // A usage error, not a fact about the deck: `uses` asks about one layout (#4141 checker).
      if (!o.component) throw new TypeError('deck facts: `uses` needs a layout: get("uses", { layout })');
      return usesLayout(current, o.component, o);
    }
    if (name === 'cssModules') return cssModulesEstimate(current, /** @type {any} */ (o));
    if (tier === 'derived') return derivedFact(current, name, o);
    // A slide or pane fact names one slide: ask `slide(id)`.
    return unknown(pinnedVersion(o.version));
  }

  /** @param {string} id @param {{ version?: number }} [o] @returns {Record<string, Answer> | null} */
  function slide(id, o = {}) {
    const v = pinnedVersion(o.version);
    const unit = current.facts().units.find((/** @type {{ id: string }} */ u) => u.id === id);
    if (!unit) return null;
    /** @type {Record<string, Answer>} */
    const out = {};
    for (const row of CATALOG) {
      if (row.tier !== 'slide') continue;
      const l = lookupIn(BY_NAME, row.name, v);
      const key = row.name.slice('slide.'.length);
      if (!('def' in l)) out[key] = l;
      else if (key === 'tokens') out[key] = value(slideTokens(current.unitText(current.indexOf(id)), unit.facts));
      else if (key === 'component' && unit.facts.unrecognized.length && !unit.facts.named) out[key] = unrecognized(unit.facts.unrecognized[0]);
      else out[key] = value(unit.facts[key]);
    }
    return out;
  }

  // Every watcher of one name and lens hears the same answer: asked once per revision, whatever the watcher count.
  /** @type {Map<string, Answer>} */
  let asked = new Map();
  let askedOf = current;
  const ask = (/** @type {string} */ n, /** @type {string | undefined} */ lens) => {
    if (askedOf !== current) {
      asked = new Map();
      askedOf = current;
    }
    const k = `${n}|${lens ?? ''}`;
    let a = asked.get(k);
    if (a === undefined) asked.set(k, (a = get(n, lens ? { lens } : {})));
    return a;
  };
  /** @param {Watcher} w */
  const answersOf = (w) => w.names.map((n) => ask(n, w.lens));
  // Watchers share answer objects (a fold is remembered per revision), so each one is serialized once, not per watcher.
  /** @type {WeakMap<object, string>} */
  const keys = new WeakMap();
  const keyOf = (/** @type {Answer} */ a) => {
    let k = keys.get(a);
    if (k === undefined) keys.set(a, (k = canonicalJson(a)));
    return k;
  };

  /**
   * Watch `names` (deck and derived facts) for one lens, or the whole deck. Returns the unsubscribe.
   * @param {readonly string[]} names
   * @param {{ lens?: string }} o
   * @param {(moved: Moved[], revision: string) => void} cb
   */
  function watch(names, o, cb) {
    for (const n of names) if (n === 'cssModules') throw new TypeError('deck-facts: cssModules is computed on request, never watched on the typing path (§4.1)');
    const w = /** @type {Watcher} */ ({ names: [...names], lens: o?.lens && o.lens !== 'full' ? o.lens : undefined, cb, last: [], answers: [] });
    w.answers = answersOf(w);
    w.last = w.answers.map(keyOf);
    watchers.add(w);
    return () => void watchers.delete(w);
  }

  /**
   * Call one watcher. A watcher that throws stops neither the others nor the revisions queued behind it (the #4141
   * checker): the error is kept, and `advance` throws it once the deck is current.
   * @param {Watcher} w @param {Moved[]} moved @param {string} revision
   */
  function tell(w, moved, revision) {
    try {
      w.cb(moved, revision);
    } catch (e) {
      thrown.push(e);
    }
  }

  /** One revision, delivered to every watcher. @param {any} next @param {any} change @returns {Moved[]} */
  function deliver(next, change) {
    if (next !== current) {
      // One link, from the newest revision to the one before it. The older link goes: a revision whose records were never
      // read folds whole when asked, and a chain of links would keep every revision of the session alive (each holds
      // its whole text; test/unit/core/lente-host-memory.test.js).
      lineage.delete(current);
      lineage.set(next, { prev: current, change });
    }
    current = next;
    const quiet = !change.slides.added.length && !change.slides.removed.length && !change.slides.moved.length && !change.slides.edited.length && !change.context.changed;
    if (quiet) return [];
    /** @type {Moved[]} */
    const all = [];
    for (const w of [...watchers]) {
      /** @type {Moved[] | null} */
      let moved = null;
      const now = answersOf(w);
      for (let k = 0; k < now.length; k++) {
        const a = now[k];
        if (a === w.answers[k]) continue;
        const key = keyOf(a);
        if (key === w.last[k]) continue;
        (moved ??= []).push({ name: w.names[k], ...(w.lens ? { lens: w.lens } : {}), before: w.answers[k], after: a });
        w.last[k] = key;
      }
      w.answers = now;
      if (moved) {
        all.push(...moved);
        if (watchers.has(w)) tell(w, moved, change.revision);
      }
    }
    return all;
  }

  /**
   * The host's writer advanced the deck: `next` is the new Doc, `change` what its `type()` or `apply()` changed.
   * @param {any} next
   * @param {any} change
   * @returns {{ change: any, moved: Moved[] }}
   */
  function advance(next, change) {
    if (dispatching) {
      queue.push([next, change]);
      return { change, moved: [] };
    }
    dispatching = true;
    thrown.length = 0;
    let moved;
    try {
      moved = deliver(next, change);
      while (queue.length) {
        const [n, c] = /** @type {[any, any]} */ (queue.shift());
        deliver(n, c);
      }
    } finally {
      dispatching = false;
    }
    if (thrown.length) throw thrown[0];
    return { change, moved };
  }

  return Object.freeze({
    get,
    setting: (/** @type {string} */ key) => deckSetting(current.frontMatter().text, key),
    slide,
    watch,
    advance,
    get doc() {
      return current;
    },
  });
}
