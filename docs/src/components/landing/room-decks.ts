// The slides the home page draws with the engine. The venue scene ("Find out tonight, not in the
// room."): one five-number slide and the author's fix as two. The Thursday scene ("Slide two. They
// get it in seconds."): the memo's slide in three layouts. Every figure is illustrative. The hero
// draws its waterfall in CSS (HeroWalkthrough.tsx), so it needs no source here.
// Every slide follows its component's `.docs.md` contract (HARD RULE #6).
import { MEMO_LINES, MEMO_TITLE } from './memo-figures';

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
	`<!-- @meta{stats} -->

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

// The Thursday scene: change the design, keep the idea. ONE body (the headline the hero writes and
// the memo's six lines, memo-figures.ts) under three `@meta` lines: a waterfall, bars and a table.
// Nothing but that first line differs between the three, and design-slides.test.ts fails when anything
// else does, in the source or in what the engine draws from it. Each layout takes the list as its own contract writes it, the label and then the value
// in inline code: waterfall.docs.md `steps`, bar.docs.md `categories`, list-tabular.docs.md `metric`.

/** The slide's body: the same text in every layout. */
export const DESIGN_BODY = `## ${MEMO_TITLE}\n\n${MEMO_LINES.map(([label, value]) => `- ${label} \`${value}\``).join('\n')}\n`;

/** The three layouts, in the order the switch lists them. The first is the one a reader meets. */
export const DESIGN_LAYOUTS = [
	{ id: 'waterfall', label: 'Waterfall', meta: 'waterfall' },
	{ id: 'bars', label: 'Bars', meta: 'bar, class=row' },
	{ id: 'table', label: 'Table', meta: 'list-tabular, class=metric' },
] as const;

/** The frame's expand id: its server-rendered button (sections.tsx `MemoToSlide`) and the island name the same slide. */
export const DESIGN_EXPAND_ID = 'design';

/** One layout's whole slide: its `@meta` line, then the shared body. */
export const designSlide = (meta: string) => `<!-- @meta{${meta}} -->\n\n${DESIGN_BODY}`;
