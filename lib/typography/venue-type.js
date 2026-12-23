/**
 * lib/typography/venue-type.js — THE ONE TABLE of what a venue and a deck shape do to type.
 *
 * Every `--fs-*` role is `coefficient × 1cqi × --fs-scale` (lib/typography/scale.js, lib/typography/emit.js), and
 * three roles also take a lift: meta and h6 `--venue-meta-lift`, body-compact `--venue-compact-lift`; the running
 * chrome takes `--venue-chrome-cut`. A slide's venue and its deck shape set those four numbers. This file holds
 * them, and everything that needs them reads it:
 *
 *   - the CSS: tools/build-venue-type.js writes the rules into base.modifiers.css between the GENERATED markers
 *     (`venueTypeCss` below), and `build:check` fails on a hand edit;
 *   - the venue resolver (lib/core/resolve-venue.js `VENUE_SCALE_BY_FAMILY`, the capacity rungs);
 *   - the design voice (lib/palette/voice.js `textPx`), so a diagram's labels print at the slide's own `--fs-meta`
 *     on every shape, venue and `scale-*` (owner, #3829, 2026-12-05: "a scalable and sustainable solution that is
 *     correct when we release").
 *
 * The numbers and why each is what it is: engineering/typography.md §7 "Venue" and the comment above the region in
 * base.modifiers.css. Pure and dependency-free: the browser runtime bundles it.
 */

/** A step: the type scale and the three lifts. The designed size is all ones. */
const DESIGNED = Object.freeze({ scale: 1, metaLift: 1, compactLift: 1, chromeCut: 1 });
const step = (scale, metaLift = 1, compactLift = 1, chromeCut = 1) => Object.freeze({ scale, metaLift, compactLift, chromeCut });

/** The rooms, as measured for a 16:9 deck. A square deck's rooms are the same. */
const ROOMS = Object.freeze({
  huddle: step(1.15),
  conference: step(1.3, 1.15, 1.15, 0.85),
  hall: step(1.5, 1.3, 1.14, 0.85),
});
/** Tall and strip rooms rise less (x1.5 on a tall box left under 35 characters a line) and keep the rooms' lifts. */
const TALL_ROOMS = Object.freeze({
  huddle: step(1.1),
  conference: step(1.17, 1.15, 1.15, 0.85),
  hall: step(1.22, 1.3, 1.14, 0.85),
});

/**
 * The step each venue gives a slide, by its deck's shape family (lib/adaptive/families.js). Fully resolved: what the
 * cascade computes, not the rules that compute it. `phone` is the default on a square, tall or strip deck.
 */
const VENUE_TYPE = Object.freeze({
  wide: Object.freeze({ laptop: DESIGNED, ...ROOMS, phone: DESIGNED, tablet: DESIGNED }),
  square: Object.freeze({ laptop: DESIGNED, ...ROOMS, phone: step(1.4, 1.16, 1.14, 1.13), tablet: step(0.75, 1.04, 1.03, 1.03) }),
  tall: Object.freeze({ laptop: DESIGNED, ...TALL_ROOMS, phone: step(1, 1.2, 1.03, 1.15), tablet: step(0.6, 1.2, 1.03, 1.15) }),
  strip: Object.freeze({ laptop: DESIGNED, ...TALL_ROOMS, phone: step(1, 1.2, 1.03, 1.15), tablet: step(0.72, 1.2, 1.03, 1.15) }),
});

/** The `scale-*` rungs: each sets `--fs-scale` and keeps the venue's lifts. CSS order, so the last one present wins. */
const SCALE_STEPS = Object.freeze([['scale-l', 1.15], ['scale-xl', 1.3], ['scale-2xl', 1.5]]);

/**
 * The classes that keep a slide at the designed size on a handheld shape when it names no venue: a chart
 * (`chart-frame`, owner 2026-11-13) and code or math (`keeps-laptop`, owner 2026-11-16).
 */
const HANDHELD_EXEMPT = Object.freeze(['chart-frame', 'keeps-laptop']);

/** The narrowest a scannable code may be in each room, as a share of the slide width (tools/check-venue-conformance.js). */
const QR_MIN = Object.freeze({ huddle: 0.12, conference: 0.16, hall: 0.22 });

/** The venues whose class opts a slide out of its shape's handheld default (`venue-phone` IS that default). */
const OPT_OUT_VENUES = Object.freeze(['laptop', 'huddle', 'conference', 'hall', 'tablet']);
const FAMILIES = Object.freeze(['wide', 'square', 'tall', 'strip']);

/**
 * The venue a slide's type renders at, as the cascade decides it: a `venue-*` class other than phone wins; else a
 * square, tall or strip slide takes `phone` unless it is exempt; else the designed size, `laptop`.
 * @param {string} family  wide | square | tall | strip
 * @param {string[]} tokens  the section's class tokens
 */
function typeVenue(family, tokens) {
  const own = OPT_OUT_VENUES.filter((v) => tokens.includes(`venue-${v}`));
  // Two venue classes on one section (a deck's `venue:` and a `venue-*` in its `class:`): the rule the cascade applies
  // wins. `venue-laptop` sets nothing; a later room rule sets every property an earlier one does; a handheld shape's
  // tablet rule comes after the rooms, and a wide deck has no tablet rule.
  const ruled = own.filter((v) => v !== 'laptop' && !(v === 'tablet' && family === 'wide'));
  if (ruled.length) return ruled.includes('tablet') ? 'tablet' : ruled[ruled.length - 1];
  if (own.length) return own[0];
  if (family !== 'wide' && VENUE_TYPE[family] && !tokens.some((t) => HANDHELD_EXEMPT.includes(t))) return 'phone';
  return 'laptop';
}

/** The `scale-*` rung a slide carries ('' for none): the last in CSS order, which is the one that wins. */
function typeScale(tokens) {
  let hit = '';
  for (const [cls] of SCALE_STEPS) if (tokens.includes(cls)) hit = cls.slice('scale-'.length);
  return hit;
}

/**
 * The step a slide's type renders at.
 * @param {{ family?: string, venue?: string, scale?: string }} at  venue as `typeVenue` gives it; scale 'l'|'xl'|'2xl'|''
 */
function typeStep({ family = 'wide', venue = 'laptop', scale = '' } = {}) {
  const fam = VENUE_TYPE[family] ? family : 'wide';
  const base = VENUE_TYPE[fam][venue] || VENUE_TYPE[fam].laptop;
  const rung = SCALE_STEPS.find(([cls]) => cls === `scale-${scale}`);
  return rung ? Object.freeze({ ...base, scale: rung[1] }) : base;
}

// ── The CSS ─────────────────────────────────────────────────────────────────────────────────────────────────────

const PROPS = Object.freeze([['scale', '--fs-scale'], ['metaLift', '--venue-meta-lift'], ['compactLift', '--venue-compact-lift'], ['chromeCut', '--venue-chrome-cut']]);

/** The declarations of `next` that differ from `base` (`--fs-scale` always, when `always`). */
function decls(next, base, always = false) {
  return PROPS.filter(([k]) => (always && k === 'scale') || next[k] !== base[k]).map(([k, prop]) => `${prop}: ${next[k]};`);
}

const familyWhere = (fams) => `:where(${fams.map((f) => `[data-family="${f}"]`).join(', ')})`;

/** Group families that need the same declarations into one rule, in FAMILIES order. */
function grouped(entries) {
  const out = [];
  for (const [fam, body] of entries) {
    if (!body.length) continue;
    const same = out.find((g) => g.body.join(' ') === body.join(' '));
    if (same) same.fams.push(fam);
    else out.push({ fams: [fam], body });
  }
  return out;
}

/**
 * The rules base.modifiers.css carries between its GENERATED VENUE TYPE markers, in cascade order: the rooms, then
 * each handheld shape's default, then each venue's per-shape step, then the `scale-*` rungs, which must come last
 * (a slide with a venue and a `scale-*` takes the rung and keeps the venue's lifts). The family part sits in
 * `:where()`, so every rule weighs what `section.scale-l` weighs and source order decides.
 */
function venueTypeCss() {
  const lines = [];
  for (const room of Object.keys(ROOMS)) {
    const body = decls(VENUE_TYPE.wide[room], DESIGNED, true);
    lines.push(`section.venue-${room} { ${[...body, `--qr-min: ${QR_MIN[room]};`].join(' ')} }`);
  }
  const notList = [...OPT_OUT_VENUES.map((v) => `.venue-${v}`), ...HANDHELD_EXEMPT.map((c) => `.${c}`)].join(', ');
  for (const g of grouped(FAMILIES.filter((f) => f !== 'wide').map((f) => [f, decls(VENUE_TYPE[f].phone, DESIGNED)]))) {
    lines.push(`section${familyWhere(g.fams)}:not(${notList}) { ${g.body.join(' ')} }`);
  }
  // Tablet after the rooms, so a section with both on a handheld shape takes tablet, as `typeVenue` says.
  for (const venue of [...Object.keys(ROOMS), 'tablet']) {
    const base = venue === 'tablet' ? DESIGNED : VENUE_TYPE.wide[venue];
    const own = decls(VENUE_TYPE.wide[venue], DESIGNED);
    if (venue === 'tablet' && own.length) throw new Error('venue-type: a wide tablet step needs its own rule; add one before the family rules');
    for (const g of grouped(FAMILIES.filter((f) => f !== 'wide').map((f) => [f, decls(VENUE_TYPE[f][venue], base)]))) {
      lines.push(`section.venue-${venue}${familyWhere(g.fams)} { ${g.body.join(' ')} }`);
    }
  }
  lines.push('');
  for (const [cls, s] of SCALE_STEPS) lines.push(`section.${cls} { --fs-scale: ${s}; }`);
  return lines.join('\n');
}

const REGION_BEGIN = '/* ── BEGIN GENERATED VENUE TYPE';
const REGION_HEAD_TAIL = 'DO NOT EDIT: change the table and rebuild. ── */';
const REGION_END = '/* ── END GENERATED VENUE TYPE ── */';

/** `css` (base.modifiers.css) with its generated region rewritten. Throws when the markers are gone. */
function withVenueTypeRegion(css) {
  const begin = css.indexOf(REGION_BEGIN);
  const head = begin < 0 ? -1 : css.indexOf(REGION_HEAD_TAIL, begin);
  const end = css.indexOf(REGION_END);
  if (begin < 0 || head < 0 || end < head) {
    throw new Error(`venue-type: base.modifiers.css has lost its markers ("${REGION_BEGIN}" … "${REGION_END}")`);
  }
  const bodyStart = head + REGION_HEAD_TAIL.length;
  return `${css.slice(0, bodyStart)}\n${venueTypeCss()}\n${css.slice(end)}`;
}

module.exports = {
  DESIGNED,
  VENUE_TYPE,
  SCALE_STEPS,
  HANDHELD_EXEMPT,
  QR_MIN,
  OPT_OUT_VENUES,
  typeVenue,
  typeScale,
  typeStep,
  venueTypeCss,
  withVenueTypeRegion,
  REGION_BEGIN,
  REGION_END,
};
