// The slides the home page's venue scene renders live ("Find out tonight, not in the room."):
// one five-number slide and the author's fix as two. Every figure is illustrative. The hero and
// the memo scene draw their waterfall in CSS (HeroWalkthrough.tsx), so they need no source here.
// Every slide follows its component's `.docs.md` contract (HARD RULE #6).

// The venue demo (owner's next-round brief, item 3). ONE five-tile slide, shown in the four
// rooms a 16:9 deck is presented in (lib/core/resolve-venue.js `venue:`). A bigger room sets
// bigger type and the engine never shrinks it back, so the same slide that fits a laptop
// is too full for a conference screen: `lint:deck` warns (`capacity-scale`) and whatever does
// not fit is cut off. The fix is the author's: the same five numbers as two slides.
// engine-facts.ts lints both decks at every venue at BUILD time and the page prints the engine's
// own words; engine-facts.test.ts pins which venues warn, so a change to the
// `stats` budgets fails a test instead of quietly changing what the page claims.
const VENUE_TILES: [string, string][] = [
	['$14.6M', 'revenue, up 22% on last year'],
	['31%', 'gross margin, up four points'],
	['118%', 'net revenue retention'],
	['9 days', 'median time to close a deal'],
	['4.2%', 'annual churn, down from 6%'],
];
const statsSlide = (title: string, tiles: [string, string][]) =>
	`<!-- @meta{layout=stats} -->

## ${title}

${tiles.map(([n, c], i) => `${i + 1}. ${n}\n   - ${c}`).join('\n')}
`;

/** The four rooms, in the engine's order, named as viewing conditions (never as audiences). */
export const VENUES: { venue: string; label: string; who: string }[] = [
	{ venue: 'laptop', label: 'A laptop screen', who: 'one or two people at a desk' },
	{ venue: 'huddle', label: 'A meeting-room TV', who: 'four to six people at a table' },
	{ venue: 'conference', label: 'A conference screen', who: '10 to 30 people in rows' },
	{ venue: 'hall', label: 'An auditorium', who: '50 people or more' },
];

/** The slide body (no front matter): one slide, and the author's fix as two. */
export const VENUE_ONE = statsSlide('The year in five numbers.', VENUE_TILES);
export const VENUE_SPLIT_SLIDES = [
	statsSlide('The year in five numbers: growth.', VENUE_TILES.slice(0, 3)),
	statsSlide('The year in five numbers: efficiency.', VENUE_TILES.slice(3)),
];
export const VENUE_SPLIT = VENUE_SPLIT_SLIDES.join('\n---\n\n');

/** A whole deck at one venue: the `venue:` front matter is the only line that changes. */
export const venueDeck = (venue: string, body: string) => `---\nvenue: ${venue}\n---\n\n${body}`;
