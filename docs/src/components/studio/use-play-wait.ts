import * as React from 'react';
import { PLAY_WAIT_MS, type PlayWait, readingIsFinal, textRead } from './present-play-wait';
import type { ReadAloudState } from './read-aloud';

// Present's side of the wait: the held start, its 6 s, and what takes it back. The rule and the reason are in
// present-play-wait.ts. Two hooks, because the release must run after the effects PresentOverlay registers between them.

interface Resolved {
	text: string;
	emphasis?: unknown;
}

export interface PlayWaitDeck {
	open: boolean;
	/** The slide on screen, what a slide is read from as this render resolves it, and the record the reader holds. */
	slide: number;
	resolve: (slide: number) => Resolved & { ownWords: boolean };
	record: Resolved & { idx: number };
	/** The slides being presented, those the full reading has landed for, and those it is no longer waited for. */
	set: string[];
	projectedSet: string[] | null;
	unwaitedSet: string[] | null;
	giveUp: (set: string[]) => void;
	reader: ReadAloudState;
	/** A greeting or a closing is up: it has words of its own. */
	bookend: boolean;
	/** The deck has a greeting, and it has been said or used up. */
	greeting: boolean;
	greeted: boolean;
	/** A room member gets the presenter's narration here; `muted` is their own switch. */
	listening: boolean;
	muted: boolean;
	following: boolean;
	/** Start the presentation: PresentOverlay's Play. */
	start: () => void;
	/** Stop the running deck. */
	stopDeck: () => void;
}

/** While Present is closed nothing is resolved: the editor re-renders it as someone types. */
const NOT_READING: Resolved & { ownWords: boolean } = { text: '', ownWords: true };

export function usePlayWait(deck: PlayWaitDeck) {
	const { open, slide, record, set, following } = deck;
	const reading = open ? deck.resolve(slide) : NOT_READING;
	const [kind, setKind] = React.useState<PlayWait | null>(null);
	const kindRef = React.useRef<PlayWait | null>(null);
	const hold = React.useCallback((next: PlayWait | null) => {
		kindRef.current = next;
		setKind(next);
	}, []);

	const landed = deck.projectedSet === set;
	const adopted = record.text === reading.text && record.emphasis === reading.emphasis;
	const stopWaiting = deck.unwaitedSet === set;
	const final = readingIsFinal({ landed, adopted, arrived: record.idx === slide, stopWaiting, ownWords: reading.ownWords });
	// The greeting asks what the other slides say too, so with one to come a slide's own words are not enough.
	const greetingFinal = landed || stopWaiting || deck.greeted || !deck.greeting || slide !== 0;
	const now = React.useRef({ deck, final, greetingFinal });
	now.current = { deck, final, greetingFinal };

	// A listening member's slide waits as well; nobody pressed anything, so nothing shows it.
	const counting = open && (kind !== null || (deck.listening && !deck.muted && !deck.bookend && !final));
	React.useEffect(() => {
		if (!counting) return;
		// Again if it is still waiting: a new set of slides can arrive as the 6 s end, and only the old set was given up.
		const id = window.setInterval(() => now.current.deck.giveUp(now.current.deck.set), PLAY_WAIT_MS);
		return () => window.clearInterval(id);
	}, [counting]);

	// Between a held start going and the commit that shows it, nothing is held and nothing is playing yet, while the button
	// still says Pause. A press landing there means stop: read as a Play, it started the slide again.
	const going = React.useRef(false);
	React.useLayoutEffect(() => {
		going.current = false;
	});
	const leavingFull = React.useRef(false);
	const verbs = React.useMemo(() => {
		/** Take a held start back. True when there was one. */
		const takeBack = () => {
			if (going.current) {
				going.current = false;
				now.current.deck.reader.pause();
				now.current.deck.stopDeck();
				return true;
			}
			if (!kindRef.current) return false;
			if (kindRef.current === 'slide') now.current.deck.stopDeck();
			hold(null);
			return true;
		};
		return {
			takeBack,
			/** Escape: a Play still waiting is the newest thing asked for, so it goes first. */
			handleKey: (e: KeyboardEvent) => e.key === 'Escape' && takeBack(),
			/** The held start goes now. */
			go: () => {
				hold(null);
				going.current = true;
			},
			/** Forget a held start: the deck is being stopped some other way. */
			clear: () => hold(null),
			/** Another slide arrived. A start held for the slide just left is over; the new slide starts itself. */
			arrive: () => {
				if (kindRef.current === 'slide') hold(null);
			},
			/** The presenter's Play. A slide paused partway goes on at once. */
			press: () => {
				const { deck: d, final: f, greetingFinal: g } = now.current;
				if (d.reader.paused() || (f && g)) return d.start();
				d.reader.prime();
				hold('press');
			},
			/** Read the slide that is up as part of the running deck: now, or as soon as its reading is final. */
			playSlide: () => {
				if (now.current.deck.bookend || now.current.final) now.current.deck.reader.play();
				else hold('slide');
			},
			/** Must a listening member's slide keep waiting? Also while a Play of their own is held: from then on the slide is `theirs`. */
			keepsRoomWaiting: (theirs: () => void) => {
				if (kindRef.current === 'press') theirs();
				return kindRef.current !== null || !(now.current.final || now.current.deck.reader.paused());
			},
			/**
			 * Chromium and Firefox keep the Escape that leaves full screen to themselves, so a Play still waiting would go
			 * off after it. Leaving by our own button (`leaveFull`) is not an Escape.
			 */
			fullChanged: (on: boolean) => {
				if (!on && !leavingFull.current) takeBack();
				leavingFull.current = false;
			},
			leaveFull: (leaving: boolean) => {
				leavingFull.current = leaving;
			},
		};
	}, [hold]);

	// A member who starts following hands the deck to the presenter, so a Play of their own is dropped.
	React.useEffect(() => {
		if (following) verbs.takeBack();
	}, [following, verbs]);

	return { kind, kindRef, final, greetingFinal, landed, adopted, stopWaiting, text: textRead(landed, adopted && !deck.bookend), verbs };
}

/** Let the held start go. Call it after the reader's own effects, so the reader is already rebuilt for the new reading. */
export function usePlayWaitRelease(wait: ReturnType<typeof usePlayWait>, deck: { open: boolean; slide: number; record: { idx: number }; reader: ReadAloudState; adopt: () => void; start: () => void; running: () => boolean }) {
	const { kind, kindRef, final, landed, adopted, stopWaiting, greetingFinal, verbs } = wait;
	const { open, slide, record } = deck;
	// biome-ignore lint/correctness/useExhaustiveDependencies: these are what can make the reading final; the reader, the start and the slide's reading are read as they are now.
	React.useEffect(() => {
		const held = kindRef.current;
		if (!held || !open || record.idx !== slide) return;
		if (landed && !adopted) return deck.adopt(); // the running deck does not take it by itself (#904)
		if (!final || (held === 'press' && !greetingFinal)) return;
		verbs.go();
		if (held === 'press') deck.start();
		else if (deck.running() && !deck.reader.playing) deck.reader.play();
	}, [open, kind, landed, adopted, stopWaiting, final, record, slide]);
}
