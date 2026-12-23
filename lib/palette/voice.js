/**
 * THE DESIGN VOICE: the type and color a library adapter sees, as one port.
 *
 * A plugin that hands a third-party library its theme (Mermaid's `themeVariables`, function-plot's tick size, the
 * chart family's text-width table) used to work out each value on its own: a px literal here, a `getComputedStyle`
 * probe there, a hand list of class names somewhere else. The voice is the one place those values come from. The
 * HOST builds it (the bake host, the browser host, the runtime's pass context) and hands it to the plugin as
 * `ctx.voice`; a plugin never imports this file (tools/structure.js keeps a plugin inside its folder) and never
 * reads a token itself (`adapterReadsVoice`, tools/check-ownership.js).
 *
 * THREE HALVES, resolved three ways.
 *
 *   color   read by token: each role is an `{ink, ground}` pair, and every pair is one the theme contract promises
 *           (lib/palette/contract.js `contractPairs`, held by test/unit/theme/voice.test.js). So no library is handed
 *           a pair the theme never promised. It does not prove what a library PAINTS: that is the rendered-cell
 *           matrix's job (engineering/decisions/2026-11-29-check-the-seam.md).
 *   face    read by token (`--font-body`, `--font-mono`), which every reader can resolve.
 *   size    derived, not read. `--fs-meta` is `calc(1.17 * cqi * --fs-scale * --venue-meta-lift)`, which the CLI's
 *           offline reader has no layout to resolve. So a text role names its `--fs-*` role, and the px a library
 *           receives is the same product the CSS computes, from the same two sources: the role's coefficient
 *           (lib/typography/scale.js, the source of every `--fs-*` value) at the shape's reference width, times the
 *           step the slide's venue, shape and `scale-*` give it (lib/typography/venue-type.js, the table that also
 *           writes the CSS rules). So a role prints at the slide's own `--fs-<role>` on every path, every shape,
 *           every venue and every `scale-*` (test/integration/voice/voice-type-parity.test.js holds it).
 *
 * THREE STATES. `resolveVoice(read, opts)` takes the host's reader. A read returns one of:
 *   a string   resolved;
 *   ''         pending: the preview's load-bearing empty string. A webview that has not applied its stylesheet
 *              yet reads every token empty, and the pass retries rather than painting black
 *              (lib/plugins/mermaid/mermaid.hydrate.js, the theme-resolved wait);
 *   null       missing: the theme does not define the token. The CLI's reader says so (lattice.js
 *              `readPaletteToken`), and the voice records a `voice/missing-token` diagnostic. It replaced the bake's
 *              `#000000` sentinel, which shipped: a missing token painted its element black.
 *
 * Pure, no DOM, no fs, CommonJS: it bundles into the browser runtime. The browser's reader is ./voice-reader.js.
 * Design: engineering/decisions/2026-11-29-studio-reaches-plugins-through-the-contract.md §5 and §8.7.
 */

const { SCALES, NO_FS_SCALE } = require('../typography/scale');
const { typeStep } = require('../typography/venue-type');
const { FAMILY_TO_ORIENTATION } = require('../adaptive/families');
const { TYPOGRAPHY_SETS } = require('../core/resolve-typography');
const { writesBodyByHand } = require('../core/resolve-drawing');

/** Each color role a library paints, as the (ink, ground) pair the contract promises. */
const VOICE_COLOR = Object.freeze({
  text: Object.freeze({ ink: 'text-body', ground: 'bg' }),
  heading: Object.freeze({ ink: 'text-heading', ground: 'bg' }),
  muted: Object.freeze({ ink: 'text-muted', ground: 'bg' }),
  label: Object.freeze({ ink: 'text-label', ground: 'bg' }),
  // The error ink every plugin error surface already uses (math, function-plot): `--warn`, not `--fail`.
  error: Object.freeze({ ink: 'warn', ground: 'bg' }),
});

/**
 * Each text role a library sets, by the `--fs-*` role it reads at. Chosen for the job the text does, and each lands
 * within a pixel of the literal it replaced on a 1280 px laptop slide:
 *   label  axis ticks, a plot's own labels                  meta          15 px  (Mermaid's 14)
 *   node   a diagram's node and edge labels                 body-compact  17.9   (owner, 2026-12-07: "make the labels
 *          bigger"; 15 px drew ER, class and ishikawa labels at 11.5-13.5 px once the diagram shrank to fit)
 *   title  a figure's own title, drawn inside the figure    body-compact  17.9   (Mermaid's pie title, 18)
 *   key    a legend entry                                    body          21.4   (Mermaid's pie legend, 20)
 *   value  a value printed on a mark (a pie slice)           body          21.4   (Mermaid's pie slice, 22)
 */
const VOICE_TEXT = Object.freeze({
  label: 'meta',
  node: 'body-compact',
  title: 'body-compact',
  key: 'body',
  value: 'body',
});

/**
 * Each face a library may set, by the token that names it. NOT `--font-label` yet: the sketch finish re-points it on
 * `sketch` AND `sketch-headings` slides (lib/base/base.sketch.css), and the CLI's offline reader re-points only for a
 * hand-BODY scope (lattice.js `SKETCH_TOKEN_REPOINTS`), so the two paths would disagree on a sketch-headings slide. It
 * joins with its first consumer, together with that re-point.
 */
const VOICE_FACE = Object.freeze({
  body: 'font-body',
  mono: 'font-mono',
});

/** The width `1cqi` is a hundredth of, per orientation (lib/typography/scale.js: landscape 1280, the rest 1080). */
const REFERENCE_WIDTH = Object.freeze({ landscape: 1280, square: 1080, portrait: 1080 });

const round1 = (n) => Math.round(n * 10) / 10;

/** The lift each `--fs-*` role takes on top of `--fs-scale` (lib/typography/emit.js `declFor`). */
const liftOf = (fs, step) => (fs === 'meta' || fs === 'h6' ? step.metaLift : fs === 'body-compact' ? step.compactLift : 1);

/**
 * The px a text role prints at on a slide of this shape, venue and `scale-*`, at the shape's reference width: the
 * product the role's `--fs-*` token computes to there.
 * @param {keyof VOICE_TEXT} role
 * @param {{ family?: string, venue?: string, scale?: string }} [at]  family wide|square|tall|strip; venue as
 *   lib/typography/venue-type.js `typeVenue` resolves it (the handheld default included); scale ''|'l'|'xl'|'2xl'
 */
function textPx(role, { family = 'wide', venue = 'laptop', scale = '' } = {}) {
  const fs = VOICE_TEXT[role];
  if (!fs) throw new Error(`voice: no text role "${role}" (roles: ${Object.keys(VOICE_TEXT).join(', ')})`);
  const cat = FAMILY_TO_ORIENTATION[family] || 'landscape';
  const step = typeStep({ family, venue, scale });
  const factor = NO_FS_SCALE.has(fs) ? 1 : step.scale * liftOf(fs, step);
  return round1((SCALES[cat][fs] * REFERENCE_WIDTH[cat] * factor) / 100);
}

/** The `voice/missing-token` diagnostic for a token the theme does not define. */
function missingTokenDiagnostic(name) {
  return Object.freeze({
    code: 'voice/missing-token',
    token: name,
    message: `voice/missing-token: the theme defines no --${name}, so the library falls back to its own default for it`,
  });
}

/**
 * Resolve the voice through a host's reader.
 * @param {(name: string, kind: 'color'|'text') => (string|null|undefined)} read  the host's token reader: a string,
 *   '' while pending, null when the theme does not define it
 * @param {{ family?: string, venue?: string, scale?: string }} [opts]  where the slide is (`textPx`)
 * @returns {{ state: 'resolved'|'pending'|'missing', color: object, face: object, type: object,
 *   pending: string[], missing: string[], diagnostics: object[] }}
 */
function resolveVoice(read, opts = {}) {
  const pending = [];
  const missing = [];
  const get = (name, kind) => {
    const v = read(name, kind);
    if (v == null) {
      if (!missing.includes(name)) missing.push(name);
      return '';
    }
    const s = String(v).trim();
    if (!s && !pending.includes(name)) pending.push(name);
    return s;
  };
  const color = {};
  for (const [role, pair] of Object.entries(VOICE_COLOR)) color[role] = Object.freeze({ ink: get(pair.ink, 'color'), ground: get(pair.ground, 'color') });
  const face = {};
  for (const [role, token] of Object.entries(VOICE_FACE)) face[role] = get(token, 'text');
  const type = {};
  for (const role of Object.keys(VOICE_TEXT)) type[role] = Object.freeze({ fs: `fs-${VOICE_TEXT[role]}`, px: textPx(role, opts), face: face.body });
  return Object.freeze({
    state: missing.length ? 'missing' : pending.length ? 'pending' : 'resolved',
    color: Object.freeze(color),
    face: Object.freeze(face),
    type: Object.freeze(type),
    pending: Object.freeze(pending),
    missing: Object.freeze(missing),
    diagnostics: Object.freeze(missing.map(missingTokenDiagnostic)),
  });
}

/** The first family of a CSS font stack, unquoted: `'Outfit', 'Lattice Symbols', …` → `Outfit`. */
function firstFamily(stack) {
  const head = String(stack || '').split(',')[0].trim();
  return head.replace(/^["']|["']$/g, '');
}

/**
 * The body face a slide's class list resolves `--font-body` to, read OFFLINE, as the cascade does: the sketch finish
 * re-points it to the hand (lib/base/base.sketch.css, except under `sketch-headings`), a type set to its own body face
 * (lib/core/resolve-typography.js, the table base.typography.css is built from), and a slide's own
 * `typography-classic` takes it back to the default. For a host with no live cascade: the chart transforms.
 * @param {string[]} [classTokens]
 * @returns {string} a family name, e.g. `Outfit`
 */
function bodyFamilyOf(classTokens = []) {
  const tokens = Array.isArray(classTokens) ? classTokens : String(classTokens || '').split(/\s+/);
  if (writesBodyByHand(tokens)) return 'Shantell Sans';
  if (tokens.includes('typography-classic')) return TYPOGRAPHY_SETS.classic.body;
  const set = Object.values(TYPOGRAPHY_SETS).find((s) => s.cls && tokens.includes(s.cls));
  return (set || TYPOGRAPHY_SETS.classic).body;
}

module.exports = {
  VOICE_COLOR,
  VOICE_TEXT,
  VOICE_FACE,
  REFERENCE_WIDTH,
  textPx,
  resolveVoice,
  missingTokenDiagnostic,
  firstFamily,
  bodyFamilyOf,
};
