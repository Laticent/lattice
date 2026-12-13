/**
 * lib/core/deck-facts.mjs
 *
 * LENTE'S DECK FACTS: every question about a deck answered from one place, with names that never change meaning
 * (engineering/decisions/2026-12-12-lente-deck-facts.md). A sibling of Lente's Lattice adapter (./lente-host.mjs); the
 * CLI and the Studio import this one file (HARD RULE #1).
 *
 * THE CATALOG (§3.2) is the list of hand-named facts. A row's name is permanent: it is never renamed and never reused;
 * a change of meaning is a new name, and the old row gains `retired` and `use` (§3 rule 1). `CATALOG_VERSION` counts
 * additions and retirements and never goes down; `CATALOG_HASH` covers every row, so a cache keyed on it never serves
 * facts computed under another catalog. ./deck-facts.lock.json locks every name's tier and type; `npm run build:check`
 * fails when a locked name is gone without a retirement, or changed its tier or type (tools/build-deck-facts-lock.js).
 * Rows added before the first release carry `since: 1`: version 1 is what 1.0 ships.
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

import { parseLensRegistry, sha256Hex } from '@laticent/lente';
import { PLUGIN_REGISTERS } from '../plugins/registers.generated.js';
import { deckPluginList } from './deck-plugins.mjs';
import { withPluginRegisters } from './deck-settings.js';
import { frontMatterScalar } from './front-matter-key.js';
import { frontMatterKeys, topLevelKey } from './front-matter-keys.mjs';
import { deckColorModeValue } from './resolve-color-mode.js';
import { frontMatterLang } from './resolve-narration.mjs';
import { readFrontMatterTheme } from './resolve-palette.js';
import { DEFAULT_SIZE_NAME, isRegisteredSize, SIZES } from './sizes.js';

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
    { name: 'deck.theme', tier: 'deck', type: 'record', since: 1, source: 'resolve-palette:readFrontMatterTheme' },
    { name: 'deck.lang', tier: 'deck', type: 'record', since: 1, source: 'resolve-narration:frontMatterLang' },
    { name: 'deck.lenses', tier: 'deck', type: 'record', since: 1, source: 'lente:parseLensRegistry' },
    { name: 'deck.plugins', tier: 'deck', type: 'list', since: 1, source: 'deck-plugins:deckPluginList' },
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
  if (version > CATALOG_VERSION) throw new RangeError(`deck-facts catalog version ${version} was asked for, and this Lattice has versions 1 to ${CATALOG_VERSION}: the reader was made for a newer Lattice`);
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

// ── The front matter, read once per text ──────────────────────────────────────

/** @typedef {{ keys: ReturnType<typeof frontMatterKeys>, raw: Record<string, string> }} Front */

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
  lastFront = { keys, raw: Object.freeze(raw) };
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
  'deck.theme': (front, f) => value({ declared: declared(f, 'theme'), effective: readFrontMatterTheme(fenced(front)) }),
  // The deck default when absent is the settings table's (`lang`, 'en').
  'deck.lang': (front, f) => value({ declared: declared(f, 'lang'), effective: frontMatterLang(fenced(front)) ?? 'en' }),
  'deck.lenses': (front, f) => {
    if (!topLevelKey(f.keys, 'lenses')) return ABSENT;
    const reg = parseLensRegistry(front);
    return value({ declared: reg.lenses.map((l) => l.id).sort(), default: reg.default ?? null });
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
  return DECK[name](String(front ?? ''), readFront(front));
}
