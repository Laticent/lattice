/**
 * lib/core/switches.js — EVERY on/off switch a slide can carry, and the one rule that settles them.
 *
 * THE OWNER'S RULE (2026-11-04). A switch is spelled `no-X` (turn it off) and `with-X` (turn it
 * back on for this slide), and nothing else: no `X-off` / `X-on`, no bare `X` that means "on", no
 * `X-none`. A deck turns a switch off with `class: no-X` (or the front-matter setting's own plain
 * word, `motion: off`, which the setting's resolver turns into the same `no-X` class), the deck class
 * reaches every slide, and one slide brings it back with `with-X`.
 *
 * THE PRECEDENCE, in one place: `with-X` > `no-X` > `silent` (for the four chrome bands it covers) >
 * the caller's default (a component's manifest, the deck's setting). The deck's `class:` is on every
 * slide, so a slide that brings a switch back carries BOTH tokens; `with-X` has to win.
 *
 * TWO WAYS TO ASK, because two kinds of reader exist:
 *   · JS that decides something — `switchOn(name, tokens, fallback)`. It reads the raw class list
 *     and applies the precedence itself, so it is right whether or not the list was settled.
 *   · CSS, which cannot apply a precedence — `settleSwitches(tokens)` rewrites the list so a
 *     switch carries at most ONE of its tokens: `with-X` removes `no-X`, and `silent` adds the
 *     `no-X` of each band it covers that the slide did not bring back. Every stylesheet rule can
 *     then key on `.no-X` alone. The engine settles each slide after every class source has
 *     landed (lib/integrations/markdown-it/plugins.js `switchSettle`), and the runtime does the
 *     same in a Marp bundle (lib/runtime/index.js), so the two render paths agree (HARD RULE #1).
 *
 * The old spellings are retired outright (a hard rename, the owner's choice): `RETIRED_SWITCHES`
 * (lib/authoring/switches-retired.mjs, a module of its own so the boot bundles do not carry it) maps
 * each to its replacement for the lint that reports it and fixes it in place. Nothing reads an old
 * name as the new one.
 *
 * Pure and dependency-free, so the engine, the runtime bundle, lint, the Studio and the CSS gate
 * share it. ESM, so the Studio imports it as source; CJS callers `require('./switches')`, a door
 * onto this file (the meta-keys.mjs pattern). Decision note: engineering/decisions/2026-11-04-switch-vocabulary.md.
 */

/**
 * Every switch. Each name makes the pair `no-<name>` / `with-<name>`; `silent: true` marks the four
 * chrome bands the `silent` token turns off. Kept to names on purpose: this table ships in the engine
 * AND the runtime boot bundles (docs/route-budget.json `engineJsGz`), so what each switch is lives in
 * the comments below and on the reference page (docs/src/content/docs/reference/switches.md).
 */
const SILENCED_NAMES = [
  'header', //        the running header band
  'footer', //        the running footer band
  'pagination', //    the page number
  'progress', //      the section rail (progress dots)
];
export const SWITCHES = Object.freeze([
  ...SILENCED_NAMES,
  'logo', //          the deck logo
  'note', //          the below-note (a trailing paragraph promoted to a ruled note)
  'period', //        the heading period
  'row-label', //     the first-column row label in a table
  'spine', //         the line between the panes of a columns or rows slide
  'heading-rule', //  the underline beneath a slide heading
  'callout', //       callouts (drawn, described and narrated)
  'motion', //        motion (the slide plays its animation)
  'spectrum', //      the stripe on the slide edge (`spectrum:`)
  'card-spectrum', // the stripe on each card (`card-spectrum:`)
  'treatment', //     tints and marks (the atmospheric treatments)
  'finish', //        the finish (backdrop preset)
  'rail', //          an agenda's section rail (by default one lit dot on each row's rule; `with-rail`, the full rail)
  'pages', //         an agenda's page numbers (the right column of a filled agenda)
].map((name) => Object.freeze({ name, silent: SILENCED_NAMES.includes(name), no: `no-${name}`, with: `with-${name}` })));

const BY_NAME = new Map(SWITCHES.map((s) => [s.name, s]));
const SILENCED = Object.freeze(SWITCHES.filter((s) => s.silent));

/** Every switch token, both halves (the reserved-class vocabulary reads this). */
export const SWITCH_TOKENS = Object.freeze(SWITCHES.flatMap((s) => [s.no, s.with]));

/**
 * The front-matter SETTINGS whose value list includes an off (or a restore-on) word, and the switch
 * that word now stamps. The setting keeps its plain words (`spectrum: off`, `heading-rule: none`, `motion:
 * on`); the CLASS a deck or slide carries is the switch's. Every other value keeps `<key>-<value>`.
 * `on` is the restore word where the setting has one (a slide inside a `spectrum: solid` deck goes
 * back to the rainbow with `with-spectrum`, and `card-spectrum: rainbow` turns the card stripe on with `with-card-spectrum`).
 */
export const REGISTER_SWITCHES = Object.freeze({
  spectrum: Object.freeze({ name: 'spectrum', off: 'off', on: 'rainbow' }),
  'card-spectrum': Object.freeze({ name: 'card-spectrum', off: 'off', on: 'rainbow' }),
  'heading-rule': Object.freeze({ name: 'heading-rule', off: 'none' }),
  callout: Object.freeze({ name: 'callout', off: 'off', on: 'on' }),
  motion: Object.freeze({ name: 'motion', off: 'off', on: 'on' }),
  finish: Object.freeze({ name: 'finish', off: 'none' }),
});

/**
 * The class a setting's VALUE stamps: the switch token for its off / on word, `<key>-<value>`
 * otherwise. `prefix` defaults to `<key>-`.
 */
export function registerToken(key, value, prefix = `${key}-`) {
  const sw = Object.hasOwn(REGISTER_SWITCHES, key) ? REGISTER_SWITCHES[key] : null;
  if (sw && value === sw.off) return `no-${sw.name}`;
  if (sw?.on && value === sw.on) return `with-${sw.name}`;
  return `${prefix}${value}`;
}

/**
 * The setting VALUE a class names, or null when the class is not one of `values` for that setting
 * — the inverse of `registerToken`, for a reader that shows which value a slide picked.
 */
export function registerValue(key, token, values, prefix = `${key}-`) {
  for (const v of values) if (registerToken(key, v, prefix) === token) return v;
  return null;
}

const has = (tokens, t) => (typeof tokens.contains === 'function' ? tokens.contains(t) : tokens.includes(t));

/**
 * Is switch `name` on for a slide with these class tokens? `with-X` → on; `no-X` → off; `silent`
 * (for the bands it covers) → off; otherwise `fallback` — the component's or the deck's default,
 * which the caller knows and this module does not.
 * @param {string} name                       a SWITCHES name (`progress`, `motion`, …)
 * @param {string[]|{contains(t: string): boolean}} tokens  the slide's classes, or a classList
 * @param {boolean} [fallback=true]
 */
export function switchOn(name, tokens, fallback = true) {
  const s = BY_NAME.get(name);
  if (!s) throw new Error(`switches: unknown switch "${name}"`);
  if (has(tokens, s.with)) return true;
  if (has(tokens, s.no)) return false;
  if (s.silent && has(tokens, 'silent')) return false;
  return fallback;
}

/**
 * The class list a stylesheet can read without a precedence: each switch keeps at most one of its
 * two tokens. `with-X` removes `no-X`; `silent` adds the `no-X` of every band it covers that the
 * slide did not bring back with `with-X` (and stays, for the readers that key on it as a whole).
 * Returns the SAME array when nothing changes, so a caller can test `next !== cur`.
 * @param {string[]} tokens
 */
export function settleSwitches(tokens) {
  let out = null;
  const list = () => out || (out = tokens.slice());
  for (const s of SWITCHES) {
    if (tokens.includes(s.with) && tokens.includes(s.no)) list().splice(list().indexOf(s.no), 1);
  }
  if (tokens.includes('silent')) {
    for (const s of SILENCED) {
      const cur = out || tokens;
      if (!cur.includes(s.with) && !cur.includes(s.no)) list().push(s.no);
    }
  }
  return out || tokens;
}
