/**
 * lib/core/resolve-venue.js
 *
 * The deck front-matter `venue:` register names WHERE the deck will be seen, and the
 * engine derives the type size from it. An author knows the room; they do not know
 * which font multiplier the back row needs. What decides legibility is the angle text
 * takes up in the eye, and for slide text that reduces to one number: how many
 * screen-heights away the back row sits (a bigger room gets a bigger screen, so the
 * screen's own size cancels out). The four venues are four bands of that number, one
 * per rung of the projection ladder `scale-l` / `scale-xl` / `scale-2xl` already name.
 *
 *   venue: laptop      → (no class)          ≤ 3 screen-heights  1.0x   the default
 *   venue: huddle      → `venue-huddle`      ~4.5                1.15x  4–6 people, a TV
 *   venue: conference  → `venue-conference`  5–7                 1.3x   10–30 people
 *   venue: hall        → `venue-hall`        7–10                1.5x   50–2,000 people
 *
 * Each class sets `--fs-scale` to its rung and `--venue-meta-lift`, which raises the
 * meta role (eyebrows, captions, labels, the running header and page number) by more
 * than the body, because the smallest text is the first to fail at distance. The CSS
 * is in lib/base/base.modifiers.css, declared BEFORE the `scale-*` classes, so a slide
 * that also carries `scale-*` gets that scale and keeps the venue's label lift.
 *
 * The rung is a SETTING, not a request (owner ruling 2026-09-27): every slide renders at
 * it, like desktop zoom, and a slide too full for it clips rather than shrinking.
 * `lint:deck` warns when a slide is over its budget at the venue, and the ring and the
 * export's OVERFLOW line name it.
 *
 * HANDHELD VENUES (owner ruling 2026-11-05, engineering/decisions/2026-10-28-fit-everywhere-model.md
 * §18). The four rooms are measured for a 16:9 deck on a projected screen. A square post or a
 * story is mostly seen in a hand, so two more venues name that:
 *
 *   venue: phone   → `venue-phone`    the slide fills a phone's width (about 390pt)
 *   venue: tablet  → `venue-tablet`   the slide sits upright on a tablet (about 820 x 1180pt)
 *
 * and the SHAPE decides what each venue's type step is (VENUE_SCALE_BY_FAMILY): `phone` is the
 * default for square, tall and strip decks, and `laptop` stays the default for a wide one. The
 * default is applied by the stylesheet off the section's `data-family` stamp, so it follows the
 * box a slide actually renders at; an explicit `venue: laptop` therefore stamps `venue-laptop`,
 * so a social deck can still ask for the designed size. Venue is the only thing that changes a
 * text size: the narrow-box exceptions that used to shrink or enlarge type are gone (§18).
 *
 * The derivation — the equation, the reading thresholds and the room table — is
 * engineering/typography.md §7 "Venue". Sibling of card-lift:/mode:/slide-corners: a thin map from
 * a value to a class token appended to every <section>, overridable per slide. Pure +
 * dependency-free so it bundles into the browser runtime; shared by plugins.js and
 * runtime/index.js so both render paths produce identical class lists.
 */

const { frontMatterName } = require('./front-matter-key');

const { frontMatterMatch } = require('./front-matter-fence.mjs');
// Recognized values → the class each stamps. Every venue stamps a class, `laptop` included: on a
// square, tall or strip deck the unstamped default is `phone`, so the designed size needs a name.
const VENUE_REGISTER = Object.freeze({
  laptop: 'venue-laptop',
  huddle: 'venue-huddle',
  conference: 'venue-conference',
  hall: 'venue-hall',
  phone: 'venue-phone',
  tablet: 'venue-tablet',
});

/** The recognized venue names (for the deck-lint vocabulary + docs). */
const VENUE_NAMES = Object.freeze(Object.keys(VENUE_REGISTER));

/** The per-slide class tokens a venue stamps. */
const VENUE_TOKENS = Object.freeze(Object.values(VENUE_REGISTER).filter(Boolean));

const { VENUE_TYPE } = require('../typography/venue-type');

/** The `--fs-scale` each venue requests by shape, read from the one table (lib/typography/venue-type.js), which also
 *  writes the CSS rules, so the two cannot drift. */
const scalesOf = (family) => Object.freeze(Object.fromEntries(Object.entries(VENUE_TYPE[family]).map(([v, s]) => [v, s.scale])));

/** The `--fs-scale` each venue class requests on a WIDE deck. */
const VENUE_SCALE = scalesOf('wide');

/**
 * The `--fs-scale` each venue requests, by the deck's shape family (lib/adaptive/families.js), from
 * lib/typography/venue-type.js:
 *
 *  - wide: the room ladder as measured. A 16:9 deck is not read in a hand, so phone and tablet
 *    are the designed size.
 *  - square: `phone` (the default) is x1.4, which reads at about 15.4pt on a 390pt phone (owner,
 *    2026-11-13: x1.5 clipped 291 slides at a phone square that fit at laptop, x1.4 166; see
 *    fit-everywhere-model.md §23). A capacity budget reads the hall rung (x1.5), the smallest
 *    measured rung at or above it, so a budget never promises room the slide does not have. The
 *    rooms keep their ladder: a square deck holds 44+ characters a line even at hall.
 *  - tall / strip: the designed size already reads at 17pt on a phone, so `phone` is x1. The rooms
 *    rise less than on 16:9 (x1.1 / x1.17 / x1.22), because x1.5 on a tall box left under 35
 *    characters a line; x1.22 keeps about 35. `tablet` steps DOWN: a tablet held at reading distance
 *    shows a tall slide larger than a phone does (the strip shape least, so it keeps more).
 */
const VENUE_SCALE_BY_FAMILY = Object.freeze({ wide: VENUE_SCALE, square: scalesOf('square'), tall: scalesOf('tall'), strip: scalesOf('strip') });

/** The venue a deck of this family gets when `venue:` is absent or unknown. */
function defaultVenue(family) {
  return family === 'square' || family === 'tall' || family === 'strip' ? 'phone' : 'laptop';
}

/** The venue a slide renders at: its own (`venue-*` class or `venue:` value) or its family's default. */
function effectiveVenue(value, family = 'wide') {
  const key = typeof value === 'string' ? value.trim().toLowerCase().replace(/^venue-/, '') : '';
  return Object.hasOwn(VENUE_REGISTER, key) ? key : defaultVenue(family);
}

/** The type step a slide renders at, from its venue and its family. */
function venueScale(value, family = 'wide') {
  const fam = VENUE_SCALE_BY_FAMILY[family] ? family : 'wide';
  return VENUE_SCALE_BY_FAMILY[fam][effectiveVenue(value, fam)];
}

/**
 * The MEASURED rung ('1' designed, 'l' x1.15, 'xl' x1.3, '2xl' x1.5) a capacity budget reads for
 * this venue and family: the smallest measured rung at or above the venue's real step, so a budget
 * never promises room the slide does not have. A step under x1 reads the designed rung.
 */
function venueRung(value, family = 'wide') {
  const s = venueScale(value, family);
  if (s <= 1) return '1';
  if (s <= 1.15) return 'l';
  if (s <= 1.3) return 'xl';
  return '2xl';
}

/**
 * The class tokens a CAPACITY table reads for a slide's `tokens` on a deck of `family` (lint-core's
 * scale rules). The tables are keyed by ROOM venue class (`venue-huddle` …) and, where a table is
 * measured per canvas (the code-pane columns, the venue-prose families), each room row is measured
 * with that shape's real step, so a ROOM venue reads its own row unchanged. `phone`, `tablet`,
 * `laptop` and the shape's default read the ROOM row at or above their step (`venueRung`), so a
 * budget never promises room the slide does not have (a square deck's phone default, x1.4, reads
 * the hall row; a tablet, under x1, reads the designed one). A wide deck reads exactly as before.
 */
const RUNG_ROOM = Object.freeze({ l: 'venue-huddle', xl: 'venue-conference', '2xl': 'venue-hall' });
function capacityVenueTokens(tokens, family = 'wide') {
  const rest = tokens.filter((t) => !t.startsWith('venue-'));
  const venue = tokens.filter((t) => t.startsWith('venue-')).pop() || '';
  if (Object.values(RUNG_ROOM).includes(venue)) return [...rest, venue];
  const rung = venueRung(venue, family);
  return rung === '1' ? rest : [...rest, RUNG_ROOM[rung]];
}

const ROOM_VENUES = ['laptop', 'huddle', 'conference', 'hall'];
/** The meta role's label lift each room venue class sets (`--venue-meta-lift`), from lib/typography/venue-type.js. */
const VENUE_META_LIFT = Object.freeze(Object.fromEntries(ROOM_VENUES.map((v) => [v, VENUE_TYPE.wide[v].metaLift])));

/** The `--venue-compact-lift` each room venue class sets on the body-compact role, from the same table. */
const VENUE_COMPACT_LIFT = Object.freeze(Object.fromEntries(ROOM_VENUES.map((v) => [v, VENUE_TYPE.wide[v].compactLift])));

/** How far the back row sits, in screen-heights: each band's typical `k` in engineering/typography.md §7. */
const VENUE_BACK_ROW = Object.freeze({ laptop: 3, huddle: 4.5, conference: 6, hall: 8 });

/** The venue a section's class list names ('laptop' when none). */
function venueOfTokens(classTokens) {
  const tokens = Array.isArray(classTokens) ? classTokens : String(classTokens || '').trim().split(/\s+/);
  const hit = Object.keys(VENUE_REGISTER).find((v) => VENUE_REGISTER[v] && tokens.includes(VENUE_REGISTER[v]));
  return hit || 'laptop';
}

/** True when `token` is a venue class. */
function isVenueToken(token) {
  return VENUE_TOKENS.includes(String(token || ''));
}

/**
 * CODE AND MATH KEEP LAPTOP (owner, 2026-11-16; fit-everywhere-model.md §25), the chart ruling of 2026-11-13
 * extended. At the x1.4 square phone step a code block wrapped nearly every line and a long equation ran off the
 * slide's side, and a line of code is read as a unit. So a `code`, `compare-code` or `math` slide that names no
 * venue, after the deck's `venue:` is merged in, takes the class `keeps-laptop`, and every handheld default rule
 * skips it exactly as it skips a chart (`:not(..., .chart-frame, .keeps-laptop)`): the slide renders as it did
 * before handheld venues. A venue the author writes, on the deck or the slide, still applies.
 *
 * NOT `venue-laptop`. A first cut stamped that, and it is not what the slide had before: a room venue also turns
 * off the narrow-canvas code wrap (lib/plugins/code/code.styles.css), so code that wrapped on a portrait or square
 * slide clipped instead (the checker measured 6 code slides on portrait, 4 on square). The marker is not a venue
 * token, so nothing that reads a venue sees it, and the live runtime's `slideHasOwnVenue` is unaffected.
 *
 * Returns the class to add, or null. Both class mergers call it, the markdown-it kernel
 * (lib/integrations/markdown-it/plugins.js) and the live runtime (lib/runtime/index.js), so they cannot drift.
 */
const LAPTOP_KEEPING_COMPONENTS = Object.freeze(['code', 'compare-code', 'math']);
const KEEPS_LAPTOP_CLASS = 'keeps-laptop';
function laptopKeepingToken(classTokens) {
  const tokens = Array.isArray(classTokens) ? classTokens : String(classTokens || '').trim().split(/\s+/);
  if (tokens.includes(KEEPS_LAPTOP_CLASS) || tokens.some((t) => isVenueToken(t))) return null;
  return tokens.some((t) => LAPTOP_KEEPING_COMPONENTS.includes(t)) ? KEEPS_LAPTOP_CLASS : null;
}

/** Extract the raw `venue:` value from a deck source's front matter, or null. */
function readFrontMatterVenue(md) {
  if (!md) return null;
  const m = frontMatterMatch(md);
  if (!m) return null;
  return frontMatterName(m[1], 'venue');
}

/** True if `value` is a recognized venue. */
function isKnownVenue(value) {
  return typeof value === 'string' && Object.hasOwn(VENUE_REGISTER, value.trim().toLowerCase());
}

/** Map a venue value to its class token ('' for empty and unknown: the family's default applies). */
function venueClass(value) {
  if (typeof value !== 'string') return '';
  const key = value.trim().toLowerCase();
  return Object.hasOwn(VENUE_REGISTER, key) ? VENUE_REGISTER[key] : '';
}

/** Convenience: read `venue:` from a full deck source + map it to its class token. */
function venueClassFromSource(md) {
  return venueClass(readFrontMatterVenue(md) || '');
}

module.exports = {
  VENUE_REGISTER,
  VENUE_NAMES,
  VENUE_TOKENS,
  VENUE_SCALE,
  VENUE_SCALE_BY_FAMILY,
  defaultVenue,
  effectiveVenue,
  venueScale,
  venueRung,
  capacityVenueTokens,
  VENUE_META_LIFT,
  VENUE_COMPACT_LIFT,
  VENUE_BACK_ROW,
  venueOfTokens,
  isVenueToken,
  LAPTOP_KEEPING_COMPONENTS,
  KEEPS_LAPTOP_CLASS,
  laptopKeepingToken,
  readFrontMatterVenue,
  isKnownVenue,
  venueClass,
  venueClassFromSource,
};
