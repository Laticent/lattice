// Facts the home page prints about the engine, DERIVED from the engine at build time so
// the page cannot drift from what ships (copy doc §7.3, counts policy: exact where
// generated). index.astro calls these in its frontmatter; engine-facts.test.ts pins them.
//
//   venueFindings() — the real `lint:deck` findings for the one-slide deck and the two-slide
//                     fix, at each of the four rooms.
//   venueScene()    — the one room the page shows (a conference screen), with lint's verdict
//                     restated in plain words: "Too full for a conference screen: 5 tiles,
//                     room for 4." Its numbers are lint's own, parsed from its message, so a
//                     change to the budget changes the sentence (and fails the test).
//
// Node-only (it reads lib/ through CommonJS), so it never reaches a client bundle: the
// islands receive the plain results as props.
import { createRequire } from 'node:module';
import { VENUE_ONE, VENUE_SPLIT, VENUE_SPLIT_SLIDES, VENUES, venueDeck } from './room-decks';

const require = createRequire(import.meta.url);
const { lintText } = require('../../../../lib/authoring/lint.js');

export type VenueFinding = { rule: string; message: string; fix: string };
export type VenueVerdict = {
	venue: string;
	label: string;
	who: string;
	/** The whole one-slide deck at this venue, and its warnings (empty = clean). */
	oneDeck: string;
	one: VenueFinding[];
	/** The author's fix: the same content as two slides, and its warnings. */
	splitDeck: string;
	/** Each slide of the fix alone, with the same front matter (DeckPreview's fallback). */
	splitSlides: string[];
	split: VenueFinding[];
};

const warnings = (src: string): VenueFinding[] =>
	(lintText(src) as { rule: string; severity: string; message: string; fix?: string }[])
		.filter((f) => f.severity === 'warning' || f.severity === 'error')
		.map((f) => ({ rule: f.rule, message: f.message, fix: f.fix ?? '' }));

export function venueFindings(): VenueVerdict[] {
	return VENUES.map((v) => {
		const oneDeck = venueDeck(v.venue, VENUE_ONE);
		const splitDeck = venueDeck(v.venue, VENUE_SPLIT);
		return {
			...v,
			oneDeck,
			one: warnings(oneDeck),
			splitDeck,
			splitSlides: VENUE_SPLIT_SLIDES.map((s) => venueDeck(v.venue, s)),
			split: warnings(splitDeck),
		};
	});
}

/** The room the home page shows the venue story in: the first one the slide is too full for. */
export const SCENE_VENUE = 'conference';

export type VenueScene = {
	venue: string;
	label: string;
	/** lint's verdict on the one-slide deck, in plain words. */
	warning: string;
	fix: string;
	/** The rule behind it, and lint's own words, for anyone who wants them (the title attribute). */
	rule: string;
	message: string;
	/** The two-slide fix is clean. */
	clean: boolean;
};

export function venueScene(): VenueScene {
	const v = venueFindings().find((x) => x.venue === SCENE_VENUE);
	const f = v?.one.find((x) => x.rule === 'capacity-scale');
	const m = f?.message.match(/fits about (\d+) items\b.*\bthis slide has (\d+)/);
	// The plain fix restates lint's own "split the slide"; a lint that stops offering it fails here.
	if (!v || !f || !m || !/split the slide/.test(f.fix)) {
		throw new Error(`engine-facts: the ${SCENE_VENUE} verdict changed; rewrite the venue scene on purpose (${f?.message ?? 'no warning'})`);
	}
	return {
		venue: v.venue,
		label: v.label,
		warning: `Too full for ${v.label.replace(/^A /, 'a ')}: ${m[2]} tiles, room for ${m[1]}.`,
		fix: 'Split it into two slides.',
		rule: f.rule,
		message: f.message,
		clean: v.split.length === 0,
	};
}
