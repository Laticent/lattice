/**
 * lib/plugins/host-voice.js — the HOST builds the design voice a plugin reads as `ctx.voice`.
 *
 * The voice itself (its roles, its three states, the px a text role prints at) is lib/palette/voice.js. A plugin may
 * not import it (tools/structure.js keeps a plugin in its folder) and may not read a token itself
 * (`adapterReadsVoice`, tools/check-ownership.js), so each host hands it over, built from the reader that host has:
 *
 *   bake      `bakeVoice`: the CLI's offline reader over the slide's palette (lattice.js `readScopeToken`). A token the
 *             palette lacks is `missing`: the voice warns `voice/missing-token` once per token and the library gets ''
 *             (Mermaid then derives that color itself) instead of the `#000000` the bake used to ship.
 *   browser   `browserVoice`: the live section's reader (lib/palette/voice-reader.js). A miss is `pending`, the empty
 *             string a slow webview retries on.
 *   hydrate   `typeVoiceOf`: the type half only, for a per-placeholder hydrate (function-plot). Self-contained, because
 *             the CLI export page serializes the hydrate host with `toString()` (lib/plugins/hydrate-script.js).
 *
 * WHAT DECIDES THE SIZE, on every path: the slide's shape family (`data-family`, or the deck's `size:` on the CLI), its
 * venue as the cascade resolves it (a `venue-*` class, else the shape's handheld default unless the slide is exempt) and
 * its `scale-*` rung, all read through lib/typography/venue-type.js, the table that also writes the CSS rules. So a
 * role prints at the slide's own `--fs-<role>` (test/integration/voice/voice-type-parity.test.js).
 */

const { resolveVoice, textPx, VOICE_TEXT, REFERENCE_WIDTH } = require('../palette/voice');
const { openVoiceReader } = require('../palette/voice-reader');
const { VENUE_NAMES } = require('../core/resolve-venue');
const { OPT_OUT_VENUES, HANDHELD_EXEMPT, SCALE_STEPS } = require('../typography/venue-type');
const { FAMILY_NAMES, FAMILY_TO_ORIENTATION } = require('../adaptive/families');

const SCALE_KEYS = ['', ...SCALE_STEPS.map(([cls]) => cls.slice('scale-'.length))];

/**
 * Every text role's px, per shape family, venue and `scale-*` rung, as plain data: what `typeVoiceOf` looks up, so the
 * serialized export page and the runtime print the same numbers lib/palette/voice.js computes. `optOut`, `exempt` and
 * `scales` are lib/typography/venue-type.js's lists: `typeVoiceOf` restates its `typeVenue` and `typeScale` over them,
 * because it cannot require (test/unit/theme/voice.test.js holds the two equal).
 */
const VOICE_TYPE_TABLE = Object.freeze({
  fs: Object.fromEntries(Object.entries(VOICE_TEXT).map(([role, fs]) => [role, `fs-${fs}`])),
  ref: { ...REFERENCE_WIDTH },
  orientation: { ...FAMILY_TO_ORIENTATION },
  optOut: [...OPT_OUT_VENUES],
  exempt: [...HANDHELD_EXEMPT],
  scales: SCALE_STEPS.map(([cls]) => cls),
  px: Object.fromEntries(FAMILY_NAMES.map((family) => [family, Object.fromEntries(VENUE_NAMES.map((venue) => [
    venue,
    Object.fromEntries(SCALE_KEYS.map((scale) => [
      scale || '1',
      Object.fromEntries(Object.keys(VOICE_TEXT).map((role) => [role, textPx(role, { family, venue, scale })])),
    ])),
  ]))])),
});

/**
 * The voice's type half for the slide `sectionEl` belongs to: each text role's px at its shape, venue and `scale-*`,
 * and `slidePx`, the section's own px per reference px (1 on a 1280 px landscape slide), so a library that lays out in
 * page px can scale the role to the box it draws in; and `live.label`, the px the slide's own `--fs-meta` computes to
 * on this page. SELF-CONTAINED: no closure, no require; it is serialized.
 * @param {Element|null} sectionEl
 * @param {typeof VOICE_TYPE_TABLE} table
 */
function typeVoiceOf(sectionEl, table) {
  let family = sectionEl?.getAttribute?.('data-family') || 'wide';
  if (!table.px[family]) family = 'wide';
  const o = table.orientation[family];
  const tokens = sectionEl && typeof sectionEl.className === 'string' ? sectionEl.className.split(/\s+/) : [];
  const own = table.optOut.filter((v) => tokens.includes(`venue-${v}`));
  const ruled = own.filter((v) => v !== 'laptop' && !(v === 'tablet' && family === 'wide'));
  const venue = ruled.length ? (ruled.includes('tablet') ? 'tablet' : ruled[ruled.length - 1])
    : own.length ? own[0]
    : family !== 'wide' && !tokens.some((t) => table.exempt.includes(t)) ? 'phone' : 'laptop';
  let scale = '';
  for (const cls of table.scales) if (tokens.includes(cls)) scale = cls.slice('scale-'.length);
  const px = table.px[family][venue][scale || '1'];
  const type = {};
  for (const role of Object.keys(px)) type[role] = { fs: table.fs[role], px: px[role] };
  const w = sectionEl?.offsetWidth;
  // THE SLIDE'S OWN LABEL SIZE, live: the px its `--fs-meta` computes to on this page. The table gives the same number
  // at the reference width; this one is at the page's own width. A library that sets its text in the page's CSS beside
  // the slide's own labels (function-plot) sizes from this; 0 where there is no section to measure. Measured by the
  // HOST, so the plugin reads no token (`adapterReadsVoice`).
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
  return { orientation: o, family, venue, scale, type, slidePx: w > 0 ? w / table.ref[o] : 1, live: { label: livePx } };
}

/**
 * The voice for one bake scope. `read(name)` is the offline reader: a string, or null when the palette lacks the
 * token. The voice it returns carries `read`, the same reader with the miss policy applied (warn once, hand '').
 * @param {(name: string) => (string|null)} read
 * @param {{ family?: string, venue?: string, scale?: string, warn?: (message: string) => void, warned?: Set<string> }} [opts]
 *   where the slide is: its shape family, its venue and `scale-*` rung (lib/typography/venue-type.js `typeVenue`, `typeScale`)
 */
function bakeVoice(read, { family = 'wide', venue = 'laptop', scale = '', warn = (m) => console.warn(m), warned = new Set() } = {}) {
  const onMiss = (name) => {
    if (warned.has(name)) return;
    warned.add(name);
    warn(`  ⚠ voice/missing-token: the palette defines no --${name}; the library falls back to its own default for it`);
  };
  const voice = resolveVoice((name) => read(name), { family, venue, scale });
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
  const voice = resolveVoice(reader.token, { family: at.family, venue: at.venue, scale: at.scale });
  return Object.freeze({ ...voice, read: reader.read, raw: reader.raw, close: reader.close });
}

module.exports = { VOICE_TYPE_TABLE, typeVoiceOf, bakeVoice, browserVoice };
