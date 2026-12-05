/**
 * lib/plugins/host-voice.js — the HOST builds the design voice a plugin reads as `ctx.voice`.
 *
 * The voice itself (its roles, its three states, the px a text role prints at) is lib/theme/voice.js. A plugin may
 * not import it (tools/structure.js keeps a plugin in its folder) and may not read a token itself
 * (`adapterReadsVoice`, tools/check-ownership.js), so each host hands it over, built from the reader that host has:
 *
 *   bake      `bakeVoice`: the CLI's offline reader over the slide's palette (lattice.js `readScopeToken`). A token the
 *             palette lacks is `missing`: the voice warns `voice/missing-token` once per token and the library gets ''
 *             (Mermaid then derives that color itself) instead of the `#000000` the bake used to ship.
 *   browser   `browserVoice`: the live section's reader (lib/theme/voice-reader.js). A miss is `pending`, the empty
 *             string a slow webview retries on.
 *   hydrate   `typeVoiceOf`: the type half only, for a per-placeholder hydrate (function-plot). Self-contained, because
 *             the CLI export page serializes the hydrate host with `toString()` (lib/plugins/hydrate-script.js).
 *
 * WHAT DECIDES THE SIZE, on every path: the slide's orientation (`data-orientation`, or the deck's `size:` on the CLI)
 * and its venue (`venue-*` on the section, or the deck's `venue:` and the slide's own class on the CLI). The venue
 * factor is the chart family's (`chartTextGrowth`), so a diagram's labels grow with the chart labels beside them.
 */

const { resolveVoice, textPx, VOICE_TEXT, REFERENCE_WIDTH } = require('../theme/voice');
const { openVoiceReader } = require('../theme/voice-reader');
const { VENUE_REGISTER, VENUE_NAMES } = require('../core/resolve-venue');
const { chartTextGrowth } = require('../transformers/chart-text-venue');

/**
 * Every text role's px, per orientation and venue, as plain data: what `typeVoiceOf` looks up, so the serialized
 * export page and the runtime print the same numbers lib/theme/voice.js computes.
 */
const VOICE_TYPE_TABLE = Object.freeze({
  fs: Object.fromEntries(Object.entries(VOICE_TEXT).map(([role, fs]) => [role, `fs-${fs}`])),
  ref: { ...REFERENCE_WIDTH },
  // Register order, which is the order `venueOfTokens` (lib/core/resolve-venue.js) checks a class list in.
  venues: VENUE_NAMES.map((v) => [VENUE_REGISTER[v], v]),
  px: Object.fromEntries(Object.keys(REFERENCE_WIDTH).map((orientation) => [orientation, Object.fromEntries(VENUE_NAMES.map((venue) => [
    venue,
    Object.fromEntries(Object.keys(VOICE_TEXT).map((role) => [role, textPx(role, { orientation, textScale: chartTextGrowth(venue) })])),
  ]))])),
});

/**
 * The voice's type half for the slide `sectionEl` belongs to: each text role's px at its orientation and venue, and
 * `slidePx`, the section's own px per reference px (1 on a 1280 px landscape slide), so a library that lays out in
 * page px can scale the role to the box it draws in; and `live.label`, the px the slide's own `--fs-meta` computes to
 * on this page. SELF-CONTAINED: no closure, no require; it is serialized.
 * @param {Element|null} sectionEl
 * @param {typeof VOICE_TYPE_TABLE} table
 */
function typeVoiceOf(sectionEl, table) {
  let o = sectionEl?.getAttribute?.('data-orientation') || 'landscape';
  if (!table.px[o]) o = 'landscape';
  const cls = sectionEl && typeof sectionEl.className === 'string' ? sectionEl.className.split(/\s+/) : [];
  const hit = table.venues.find(([token]) => cls.includes(token));
  const venue = hit ? hit[1] : 'laptop';
  const px = table.px[o][venue] || table.px[o].laptop;
  const type = {};
  for (const role of Object.keys(px)) type[role] = { fs: table.fs[role], px: px[role] };
  const w = sectionEl?.offsetWidth;
  // THE SLIDE'S OWN LABEL SIZE, live: the px its `--fs-meta` computes to on this page, with every rule the cascade
  // applies (a deck shape's handheld default, `scale-*`, the venue lifts), which a table cannot know. A library that
  // sets its text in the page's CSS beside the slide's own labels (function-plot) sizes from this; 0 where there is
  // no section to measure. Measured by the HOST, so the plugin reads no token (`adapterReadsVoice`).
  let livePx = 0;
  const doc = sectionEl?.ownerDocument;
  const view = doc?.defaultView;
  if (view && sectionEl.appendChild) {
    const probe = doc.createElement('span');
    probe.style.cssText = 'position:absolute;visibility:hidden;font-size:var(--fs-meta)';
    sectionEl.appendChild(probe);
    livePx = parseFloat(view.getComputedStyle(probe).fontSize) || 0;
    probe.remove();
  }
  return { orientation: o, venue, type, slidePx: w > 0 ? w / table.ref[o] : 1, live: { label: livePx } };
}

/**
 * The voice for one bake scope. `read(name)` is the offline reader: a string, or null when the palette lacks the
 * token. The voice it returns carries `read`, the same reader with the miss policy applied (warn once, hand '').
 * @param {(name: string) => (string|null)} read
 * @param {{ orientation?: string, venue?: string, warn?: (message: string) => void, warned?: Set<string> }} [opts]
 */
function bakeVoice(read, { orientation = 'landscape', venue = 'laptop', warn = (m) => console.warn(m), warned = new Set() } = {}) {
  const onMiss = (name) => {
    if (warned.has(name)) return;
    warned.add(name);
    warn(`  ⚠ voice/missing-token: the palette defines no --${name}; the library falls back to its own default for it`);
  };
  const voice = resolveVoice((name) => read(name), { orientation, textScale: chartTextGrowth(venue) });
  for (const name of voice.missing) onMiss(name);
  return Object.freeze({
    ...voice,
    read: (name) => {
      const v = read(name);
      if (v == null) {
        onMiss(name);
        return '';
      }
      return v;
    },
  });
}

/**
 * The voice for one live section, with its reader open: `read` (a color), `raw` (a font stack, as written) and
 * `close()`, which the caller owes when its walk is done.
 * @param {Window} win
 * @param {Element|null} sectionEl
 */
function browserVoice(win, sectionEl) {
  const reader = openVoiceReader(win, sectionEl);
  const at = typeVoiceOf(sectionEl, VOICE_TYPE_TABLE);
  const voice = resolveVoice(reader.token, { orientation: at.orientation, textScale: chartTextGrowth(at.venue) });
  return Object.freeze({ ...voice, read: reader.read, raw: reader.raw, close: reader.close });
}

module.exports = { VOICE_TYPE_TABLE, typeVoiceOf, bakeVoice, browserVoice };
