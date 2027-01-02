import type { Extension, Transaction } from '@codemirror/state';
import type { TermEntry } from '@/lib/front-matter';
import type { FocusHub } from '@/lib/fuoco/hub';
import type { Known } from './text-carry';

// The always-loaded part of the Studio's live session: the types the shell speaks, and the few
// storage reads the shell needs before deciding whether to load the session code at all. Keep it
// tiny — everything here ships with the Studio's first paint (docs/route-budget, check-route-budget).

const NAME_KEY = 'feybon-live-name';
/** sessionStorage: the link's `live=` value, SEALED (secret-box.ts), so a join survives OAuth and a reload. */
export const JOIN_KEY = 'feybon-live-join';
/** sessionStorage: a hosting session, so a reload resumes it (live-controller.ts writes it). */
export const HOST_KEY = 'feybon-live-host';

export type LiveDeps = {
	source: string;
	/** The open deck still waits for its text (studio-store `textAwaited`): `source` is not the deck's. */
	awaitingText: boolean;
	deckId: string;
	deckTitle: string;
	slideCount: number;
	theme: string;
	/** The site's light or dark mode, frozen with the palette into the session's look. */
	mode: 'light' | 'dark';
	activeSlide: number;
	/** This browser's own Library records the open deck uses now. A host shares only the ones the deck
	 *  used when sharing started, and asks before any other (2026-10-20 note §6, rule 6). */
	records: LiveRecords;
	/** This browser's site palette as a saved theme, when it is one: what a host may offer to share
	 *  as the session's look (§5.1). */
	siteTheme: LiveTheme | null;
	/** What this browser is doing, as presence carries it: the open panel (the AI Chat panel never
	 *  shows), the view, and whether it is presenting (§7.6). */
	panel: 'coach' | 'lenses' | 'library' | 'live' | null;
	view: 'compose' | 'foundry' | 'article';
	presenting: boolean;
	/** An AI chat turn is in flight here (shown as "asking the AI"; never what is asked). */
	asking: boolean;
	/** The comments on the open deck (slice 6): what is not shared yet is offered to share. */
	comments: Array<{ id: string; slide: number; body: string; createdAt: number; author: string }>;
};

/** A saved theme as a session carries it: its name and its CSS. */
export type LiveTheme = { name: string; css: string };
/** A saved finish as a session carries it: its recipe, never its CSS (each browser regenerates it). */
export type LiveFinish = { name: string; label: string; recipe: unknown };
/** The Library records a deck uses: themes and finishes travel; custom components travel by name
 *  only, so a member can say why those slides fall back. */
export type LiveRecords = { themes: LiveTheme[]; finishes: LiveFinish[]; components: string[] };
export const NO_RECORDS: LiveRecords = { themes: [], finishes: [], components: [] };

/** The look every member's preview gives a deck that names no `palette:`. The host freezes it when the
 *  session starts and it does not change after that, through a host drop or a takeover
 *  (engineering/decisions/2026-10-20-live-uniform-experience.md §5.1). `palette` is a built-in name, or
 *  null when the host's own palette is a saved theme, which is not shared: members then use the default. */
export type LiveLook = { palette: string | null; mode: 'light' | 'dark' };

/** What the session code calls back into the shell for. */
export type LiveHost = {
	/** Mirror the shared text into the Studio's source (not a deck switch). */
	setSource: (next: string) => void;
	/** The text the Studio holds this moment (its source ref), ahead of the render the controller was last fed. Optional:
	 *  without it the controller compares against its last feed, which lags a render. */
	currentSource?: () => string;
	goToSlide: (fullIndex: number) => void;
	/** Guest: open (or re-open) the linked copy of the shared deck. Returns its deck id. `on`: the text its save
	 *  stands on, after a reload. */
	openSharedDeck: (opts: { deckId?: string; title: string; source: string; on?: string }) => string;
	/** The text deck `id` has in this browser now, with what was typed here last. */
	deckText?: (id: string) => string | null;
	/** Keep `source` as a deck of its own in the list, without opening it: this person's text, when it can't go into the session.
	 *  `deckId`: into this copy, made a moment ago. Returns the copy's deck id, or undefined when it could not be saved. */
	keepCopy?: (source: string, deckId?: string) => string | undefined;
	notify: (message: string) => void;
	notifyAction: (message: string, opts: { label: string; onClick: () => void }) => void;
	/** Stays until the person closes it or presses its button. Returns what closes it, if it is still the one up. */
	notifySticky?: (message: string, opts: { label?: string; onClick?: () => void; description?: string; type?: 'warning' }) => () => void;
	/** Whether such a notice is up now, whoever raised it: another would take its place. */
	stickyLive?: () => boolean;
	rerender: () => void;
	/** Each front-matter key's text (deck-reset.ts). Passed in: importing it here would move it out of the Studio's own chunk,
	 *  and the page would load more at startup. */
	keys(source: string): Map<string, string>;
	/** Whether a Studio write is a structural slide op (2026-10-27-slide-structure-strip.md §7). It goes on this
	 *  browser's Live undo stack as a step of its own, never merged with typing just before or after it, so one ⌘Z, or
	 *  the strip's Undo, takes back exactly the op. */
	structural?: (next: string) => boolean;
	/** Follow: open the panel and view of the person followed. The shell decides what fits its width
	 *  (a phone follows the slide only). Optional: a shell without panels follows slides alone. */
	followDoing?: (d: { panel: 'coach' | 'lenses' | 'library' | 'live' | null; view: 'compose' | 'foundry' | 'article' }) => void;
	/** Whether this shell mirrors a panel and view at its current width (a phone or tablet does not). */
	canFollowDoing?: () => boolean;
	/** Whether the one action toast slot holds something Follow must not replace (an Undo the person just earned). */
	actionBusy?: () => boolean;
	/** Present together (§7.2): open Present following the presenter, or close a Present the room opened. */
	openRoomPresent?: () => void;
	closeRoomPresent?: () => void;
	/** Show me together (§7.5): start this shipped tour now, on a practice deck. */
	startTour?: (tourId: string) => void;
	/** Comments (slice 6): put shared comments on this browser's copy of `deckId`, and take deleted ones off. */
	applyComments?: (deckId: string, set: Array<{ id: string; slide: number; author: string; body: string; createdAt: number; resolved: boolean; owner: string; sharedBy?: string }>, del: Array<{ id: string; owner: string }>, me: string | null) => void;
};

/** What the shell hands the session each render: its state, and what the session may do to it. */
export type LiveShell = LiveDeps & Omit<LiveHost, 'rerender' | 'notify' | 'notifyAction' | 'notifySticky' | 'stickyLive'>;

/** Slide `at` (a written slide, or a part of one) of the text a click was aimed at, in the text it runs on. `exact`: only while its words are all on screen. */
export type Placer = <T extends number | { unit: number; part: number; on?: string }>(at: T, exact?: 'exact') => T;
/** What a click makes of `text`. Null refuses it. */
export type Click = (text: string, now: Placer) => string | null;
/** `click` makes a click aimed at `on` again on the newest text (session-click.ts), null when that is refused, and
 *  `mergeTerms` puts a saved Terms list over it. `write` puts a Studio change into the shared text: `next`, made on the text `on`, where `known` names the slide it put in, took out or moved (live-controller.ts). `shows` is the
 *  text on screen, `slideNow` the number a slide on it has in the newest text (-1 when it is gone, which the session has
 *  then said, unless `quiet`), `pin` keeps a text a gallery opened on (one for each `who`), and `catchUp` gives the slide index every shared text before `to`, one by one (text-carry.ts `between`). */
/** `undo` / `redo` step this browser's own changes in the session (the binding's Y.UndoManager), for
 *  the Studio root's ⌘Z when focus is outside the editor (Filo note §6.2). */
/** What the editor needs to bind to the shared text. `key` changes when it must rebuild. */
export type LiveCollab = { extension: Extension; key: string; readOnly: boolean; seed: () => string; isPeer: (tr: Transaction) => boolean; look: LiveLook | null; records: LiveRecords; undo: () => boolean; redo: () => boolean; write: (on: string, next: string, who?: string, known?: Known) => boolean; shows: () => string; click: (make: Click, loose?: boolean, on?: string) => string | null; mergeTerms: (now: string, on: string, entries: Iterable<[string, TermEntry]>) => string | null; slideNow: (i: number, text?: string, quiet?: boolean) => number; pin: (text: string, who?: string) => void; catchUp: (hub: FocusHub, to: string) => void };

const read = (s: Storage, k: string): string | null => {
	try {
		return s.getItem(k);
	} catch {
		return null;
	}
};

/**
 * The connected Google account's name, or '' (ruling 14 of the local-first storage design). Read here, not imported
 * from `@/lib/drive-auth/account-store`: an eager import split that module into a chunk of its own, and its preload
 * hint put the Studio page over its HTML ceiling. `live-name.test.ts` pins these keys and this reading to that module.
 */
export const DRIVE_KEYS = { flag: 'feybon:drive', account: 'feybon:drive-account' } as const;
export function driveAccountName(): string {
	try {
		if (localStorage.getItem(DRIVE_KEYS.flag) !== 'on') return '';
		const a = JSON.parse(localStorage.getItem(DRIVE_KEYS.account) ?? 'null');
		return a?.v === 1 && typeof a.name === 'string' && a.name.length <= 200 ? a.name : '';
	} catch {
		return '';
	}
}

/** The name this person last used in a Live session. Never used one: the connected Google account's name
 *  (ruling 14 of the local-first storage design), which the start card and the lobby still let them edit. */
export const storedLiveName = (): string => read(localStorage, NAME_KEY) ?? driveAccountName();
/** Saves a name the person chose. The account's own name is not saved: it stays a default, so Disconnect,
 *  which deletes the account's name, leaves no copy of it behind (and a change of account changes it). */
export const saveName = (name: string) => {
	try {
		if (name && name === driveAccountName() && read(localStorage, NAME_KEY) === null) return;
		localStorage.setItem(NAME_KEY, name);
	} catch {}
};

/** What a host is asked before the session ends, with nobody else in it or before it is back after a reload. */
export const END_QUESTION = { title: 'End the live session?', body: 'The deck stays as it is. A session cannot be reopened.', verb: 'End session' } as const;
export const ENDED = 'Live session ended. The deck stays as it is.';

/** Whether this tab's own saved session is for this deck. With no session running, it is one a reload is about to bring
 *  back: a switch of deck ends it, so the Studio asks first, even before the session code is here. */
export function hostsSaved(deckId: string): boolean {
	try {
		const save = JSON.parse(read(sessionStorage, HOST_KEY) || 'null');
		return save?.deckId === deckId && !save.ended;
	} catch {
		return false;
	}
}

/** The host ended that session before it was back. The save stays, marked, until the session code has told the others. */
export function endSaved(): void {
	try {
		sessionStorage.setItem(HOST_KEY, JSON.stringify({ ...JSON.parse(sessionStorage.getItem(HOST_KEY) || 'null'), ended: true }));
	} catch {}
}

const LIVE_FRAGMENT = /(?:^#|&)live=([^&]*)/;

/** A link taken from the address bar this page load, held in memory until the session code seals it. */
let freshJoin: string | null = null;

/**
 * If the address bar carries a `#live=` link, take it into memory, without loading any session code
 * (`scrubLiveFragment` takes it out of the address bar once the session code has it). Nothing is written in the
 * clear: the session code seals it before it reaches sessionStorage. Returns whether this tab has
 * anything live to resume: a link, a carried join, or a session it was hosting.
 */
export function takeLiveIntent(): boolean {
	if (typeof location === 'undefined') return false;
	const m = LIVE_FRAGMENT.exec(location.hash);
	if (m) {
		try {
			freshJoin = decodeURIComponent(m[1]);
		} catch {
			freshJoin = m[1];
		}
	}
	return !!(freshJoin || read(sessionStorage, JOIN_KEY) || read(sessionStorage, HOST_KEY));
}

/** Whether the address bar carries a `#live=` link right now (a link pasted into an open tab). */
export const hasLiveFragment = (): boolean => typeof location !== 'undefined' && LIVE_FRAGMENT.test(location.hash);

/** Take the `#live=` link out of the address bar. The session code calls this once the link is in
 *  its memory, so a failed load leaves the link where a reload can find it. */
export function scrubLiveFragment(): void {
	if (typeof location === 'undefined' || !LIVE_FRAGMENT.test(location.hash)) return;
	try {
		history.replaceState(history.state, '', location.pathname + location.search);
	} catch {}
}

/** The link taken this page load, once. */
export const takeFreshJoin = (): string | null => {
	const j = freshJoin;
	freshJoin = null;
	return j;
};
/** Whether a link taken from the address bar is still waiting for the session code. */
export const hasFreshJoin = (): boolean => freshJoin !== null;
/** A sealed join carried from an earlier page load (OAuth, a reload). */
export const readSealedJoin = (): string | null => (typeof sessionStorage === 'undefined' ? null : read(sessionStorage, JOIN_KEY));
export const storeSealedJoin = (sealed: string) => {
	try {
		sessionStorage.setItem(JOIN_KEY, sealed);
	} catch {}
};
export const clearJoinIntent = () => {
	try {
		sessionStorage.removeItem(JOIN_KEY);
	} catch {}
};
