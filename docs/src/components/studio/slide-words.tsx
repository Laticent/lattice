// The slide panel's text fields, and what happens to typed words when their slide goes (#4711). A field's words belong to the
// slide they were started on, whatever slide the panel shows since. They are saved at each pause in the typing (in a live session they are kept aside then), and when the
// author leaves the field or the page (save-fields.ts): until 2027-01 only on leaving, and a reload lost them (#4929). When their
// slide was deleted, they wait (waiting-words.ts) in the same field, with two buttons: put them on the slide shown, or discard.

import * as React from 'react';
import { Button } from '@/components/ui/button';
import type { UnitId } from '@/lib/fuoco';
import { notify, notifyAction } from '@/lib/notify';
import { slideNote } from '../../../../lib/core/slide-notes.mjs';
import { splitSlides } from '../../lib/deck-lint';
import { stripFrontMatter } from '../../lib/front-matter';
import { onHideOrShow } from './save-fields';
import { addComment } from './slide-comments';
import { type NoteName, setSlideNote } from './slide-notes';
import { dropWords, holdWords, inAnotherTab, keepWords, onlyInThisTab, onWaitingWords, slideBack, type WaitingWords, type WordsField, waitingWords } from './waiting-words';
import { wordsArrived } from './words-arrived';

/** A slide as it was when an edit began: slide `at` of the deck text `on`, and the slide's own text. */
export type Start = { on: string; at: number; slide: string };
/** Writes a change to the slide at `from` (the slide shown, without it). False: it was refused. `typing`: the author is still
 *  at it, so it says nothing, and one Undo takes back all of it until `onWordsDone`. */
export type WriteSlide = (fn: (chunk: string) => string, from?: Start, typing?: boolean) => boolean;
/** Saves a field's words on a slide. What the slide then holds (its ends are trimmed), or false when they were refused. */
type Save = (text: string, from?: Start, typing?: boolean) => string | false;

/** A pause in the typing, as long as the editor's own before its text is stored (use-local-save.ts). */
const PAUSE_MS = 400;

/** The slide the panel shows, and the ways to find another. */
export type Here = {
	deckId: string;
	unit?: UnitId;
	chunk: string;
	source: string;
	slideNumber: number;
	/** In a live session: keep `source` findable, one for each `who`, so an edit started on it still lands on its slide
	 *  (live-controller.ts). */
	pin?: (source: string, who?: string) => void;
	/** Another person hosts this session: what a page sends as it closes may never reach them. */
	guest?: boolean;
	/** The place in the deck of the slide `unit`, or -1 when it was deleted. */
	placeOf: (unit: UnitId | undefined, start?: Start) => number;
};

let seq = 0;
const newKey = () => `${Date.now().toString(36)}-${(seq++).toString(36)}`;

type Owner = { unit?: UnitId; number: number; deckId: string; slide: string; was: string; from?: Start; typed?: boolean; /** The words the last pause saved, and how the slide holds them. */ sent?: { draft: string; saved: string }; /** A pause's save was refused: the words wait for the author to leave. */ refused?: boolean;
	/** A pause saved words here, and the author is still in the field: what they type next belongs to this slide too. */ kept?: boolean };

/**
 * One field's words: `saved` on the slide shown, and what is typed over it. `write` saves words on a slide. A field without it
 * (a new comment) is saved by its own button, and its words go with the author from slide to slide.
 */
export function useWords(field: WordsField, saved: string, visit: number, here: Here, write?: Save, done?: () => void) {
	const [draft, setDraft] = React.useState(saved);
	const [key, setKey] = React.useState(newKey);
	const owner = React.useRef<Owner | undefined>(undefined);
	const isHere = (o: Owner) => o.unit === here.unit && o.deckId === here.deckId;
	/** Whether the field holds words of `o` that are not on its slide yet. A letter typed and deleted again is none. */
	const unsaved = (o?: Owner) => !!o?.typed && draft !== (o.sent?.draft ?? o.was) && !(isHere(o) && draft === saved);
	/** Whether the field is still about the slide of `o`, whatever slide the panel shows by now. */
	const holds = (o?: Owner) => unsaved(o) || !!o?.kept;
	/** The slide these words belong to, or -1 when it was deleted. */
	const place = () => {
		const o = owner.current;
		if (!o) return here.slideNumber - 1;
		return o.deckId === here.deckId ? here.placeOf(o.unit, here.pin && o.from) : -1;
	};
	const begin = () => {
		const before = owner.current;
		// Nothing waits to be saved, so the edit starts from the slide as it is shown now.
		if (unsaved(before) || before?.sent || (before?.kept && !isHere(before))) return;
		here.pin?.(here.source, field);
		const from = { on: here.source, at: here.slideNumber - 1, slide: here.chunk };
		owner.current = { unit: here.unit, number: here.slideNumber, deckId: here.deckId, slide: here.chunk, was: saved, from: here.pin ? from : undefined, kept: before?.kept };
	};
	const set = (text: string) => {
		if (owner.current?.kept) begin();
		owner.current ??= { unit: here.unit, number: here.slideNumber, deckId: here.deckId, slide: here.chunk, was: saved };
		owner.current.typed = true;
		// Deleted again, or put back as it was: nothing of it may come back after a reload.
		if (!text.trim() || text === owner.current.was) dropAside();
		setDraft(text);
	};
	const reset = (text: string) => {
		owner.current = undefined;
		dropAside();
		setDraft(text);
	};
	/** The slides whose words wait although nobody deleted them, to say so when somebody does. */
	const alive = React.useRef(new Map<string, Owner>());
	const wait = (o: Owner) => {
		const gone = o.deckId === here.deckId && place() < 0;
		if (draft.trim()) keepWords(o.deckId, { id: key, field, text: draft, slide: o.slide, was: o.was, gone });
		else dropAside();
		kept.current = false; // they wait in a box of their own now, and this field drops them no more
		if (!gone) alive.current.set(key, o);
		owner.current = undefined;
		done?.();
	};
	// KEPT ASIDE, in this browser, where a reload finds them, at each pause and when the page is hidden: a comment, which only its
	// own button saves, and in a live session every field's words. A pause does not write into a shared deck. A co-editor can be
	// moving this very slide, and the words would stay behind on the one before it. And a page that closes cannot send.
	const shared = !!here.pin && !!write;
	const away = React.useRef(false);
	const kept = React.useRef(false);
	const keepAside = () => {
		if (!draft.trim()) return dropAside();
		kept.current = true;
		keepWords(here.deckId, { id: key, field, text: draft, slide: owner.current?.slide ?? here.chunk, was: owner.current?.was ?? '', tab: hold.current?.name, guest: here.guest });
	};
	/** The words are on their slide, or nowhere: none wait. But those sent as the page closes may never arrive. */
	const dropAside = () => {
		if (!kept.current || away.current) return;
		kept.current = false;
		dropWords(here.deckId, key);
	};
	// While there are words to keep, they are this tab's.
	const hold = React.useRef<ReturnType<typeof holdWords> | undefined>(undefined);
	const holding = (!write || shared) && draft !== saved;
	React.useEffect(() => {
		if (!holding) return;
		const mine = holdWords();
		hold.current = mine;
		return () => {
			mine.release();
			hold.current = undefined;
		};
	}, [holding]);
	const hide = React.useRef((_away: boolean) => {});
	React.useLayoutEffect(() => {
		hide.current = (gone) => {
			away.current = gone;
			const typed = unsaved(owner.current);
			if (gone && (typed || !write)) keepAside();
			if (!gone && !typed) dropAside();
		};
	});
	const keeps = !write || shared;
	React.useEffect(() => {
		if (!keeps) return;
		const stop = onHideOrShow((gone) => hide.current(gone));
		return () => {
			stop();
			away.current = false;
		};
	}, [keeps]);
	/** Where the words go now: the slide and the text they were started on, or nothing for the slide shown. Null: nowhere. */
	const target = (o?: Owner): Start | null | undefined => {
		const at = place();
		if (at < 0) return null;
		// A slide the deck knows by its id is written in the text on screen. The text the edit began on won't do: to the session,
		// a slide that someone moved since is a deleted one and a new one.
		const from = here.pin && o?.from;
		const known = o && here.placeOf(o.unit) >= 0;
		return known && (from || !isHere(o)) ? { on: here.source, at, slide: o.slide } : from;
	};
	/** Save the words on their slide. False: they are still unsaved. */
	const commit = (): boolean => {
		const o = owner.current;
		if (!write) return true;
		if (o ? !unsaved(o) : draft === saved) {
			owner.current = undefined; // nothing was typed, so the field shows what comes next
			if (o && !isHere(o)) setDraft(saved);
			dropAside();
			return true;
		}
		const to = target(o);
		if (to === null) return false; // the effect below keeps them
		if (write(draft, to) === false) return false;
		owner.current = undefined;
		dropAside();
		// The panel shows another slide by now: the field is that slide's again.
		if (o && !isHere(o)) setDraft(saved);
		return true;
	};
	/** A pause in the typing: save, and leave the field as it is. The next pause waits until the slide shown has these words, so
	 *  nothing is ever written over them from an older text. */
	const pause = (): boolean => {
		const o = owner.current;
		if (!o || !unsaved(o) || !isHere(o) || o.refused) return true;
		// Half a composed word, or words still on their way to the panel.
		if (composing.current || o.sent) return false;
		// A phone can end a page without a word to it, so a comment does not wait for the page to hide.
		if (shared || !write) {
			keepAside();
			return true;
		}
		const to = target(o);
		if (to === null) return true;
		const now = write(draft, to, true);
		if (now === false) o.refused = true;
		else {
			o.sent = { draft, saved: now };
			o.kept = true;
			dropAside(); // kept in a session that has ended since
			if (now === saved) landed(o);
		}
		return true;
	};
	/** The slide shown has the words of the last pause: what is typed next starts from there. */
	const landed = (o: Owner) => {
		const typed = draft !== o.sent?.draft;
		// What was saved is what the next edit starts from.
		owner.current = { ...o, typed: false, sent: undefined };
		begin();
		owner.current.typed = typed;
	};
	const composing = React.useRef(false);
	const pausing = React.useRef(pause);
	React.useLayoutEffect(() => {
		pausing.current = pause;
	});
	// biome-ignore lint/correctness/useExhaustiveDependencies: each letter starts the wait again.
	React.useEffect(() => {
		if (!owner.current?.typed) return;
		const tick = () => {
			if (!pausing.current()) timer = setTimeout(tick, PAUSE_MS);
		};
		let timer = setTimeout(tick, PAUSE_MS);
		return () => clearTimeout(timer);
	}, [draft]);
	/** The author left the field. A save that was refused waits in a box of its own, where a reload keeps it. */
	const leave = () => {
		const o = owner.current;
		composing.current = false;
		const ok = commit();
		done?.();
		if (ok || !o || place() < 0) return;
		wait(o);
		setKey(newKey());
		setDraft(saved);
	};
	const leaving = React.useRef(() => {});
	React.useLayoutEffect(() => {
		leaving.current = () => {
			const o = owner.current;
			if (o && unsaved(o) && (!write || !commit())) wait(o);
			done?.();
		};
		for (const [id, w] of alive.current) {
			const known = w.deckId === here.deckId;
			if (known && here.placeOf(w.unit, here.pin && w.from) >= 0) continue;
			alive.current.delete(id);
			if (!known) continue; // another deck: when this one opens again, its slides have new ids
			const words = waitingWords(w.deckId).find((x) => x.id === id);
			if (words) keepWords(w.deckId, { ...words, gone: true });
		}
		const o = owner.current;
		if (!o || !holds(o)) return;
		if (isHere(o)) {
			// Its slide as it is now, so it is known again should it be deleted and come back.
			o.slide = here.chunk;
			o.number = here.slideNumber;
			return;
		}
		const gone = place() < 0;
		// The author went to another slide. (A co-editor who moved this one away leaves the number, and the field, as they are.)
		if (!gone && o.number === here.slideNumber) return;
		if (!gone && !write) {
			owner.current = undefined;
			set(draft);
			if (kept.current) keepAside();
			return;
		}
		if (gone || !commit()) wait(o);
		done?.();
		setKey(newKey());
		setDraft(saved);
	});
	// The panel closed, or was built again in another shape (a phone was turned), with words in the field.
	React.useEffect(() => () => leaving.current(), []);
	// Another slide, or new text on this one: show it, unless the field still holds words of a slide that was moved away, or
	// the author has just followed that slide.
	const seen = React.useRef(visit);
	// biome-ignore lint/correctness/useExhaustiveDependencies: only a new slide or new saved text fills the field again.
	React.useEffect(() => {
		const o = owner.current;
		const followed = seen.current !== visit;
		seen.current = visit;
		if (!write || (o && holds(o) && !isHere(o)) || (o && unsaved(o) && followed)) return;
		// The author's own words, back from the slide: the field keeps the caret, and the space they just typed.
		if (o?.sent && !followed && saved === o.sent.saved) return landed(o);
		// Someone else's text came into this field while the author typed: the author's waits beside it.
		if (o && unsaved(o)) {
			wait(o);
			setKey(newKey());
		}
		// The page was hidden while the author typed: the caret is still here, and so is the space before their next word.
		const field = document.activeElement;
		if (!followed && !unsaved(o) && draft.trim() === saved && field instanceof HTMLTextAreaElement && field.value === draft) {
			owner.current = undefined;
			begin();
			return;
		}
		reset(saved);
	}, [saved, visit]);
	return { field, saved, draft, key, set, reset, begin, commit, leave, place, composing };
}
export type Words = ReturnType<typeof useWords>;

/** The words waiting for a slide in this deck, read again when any tab changes them. */
export function useWaitingWords(deckId: string): WaitingWords[] {
	const [list, setList] = React.useState(() => ({ deckId, words: waitingWords(deckId) }));
	React.useLayoutEffect(() => {
		const read = () => setList({ deckId, words: waitingWords(deckId) });
		read();
		return onWaitingWords(deckId, read);
	}, [deckId]);
	return list.deckId === deckId ? list.words : [];
}

/** How the slide panel puts words on a slide: `at` of the deck, or the slide shown. False: refused. */
export type PutWords = (words: WaitingWords, at?: number) => boolean;

/** The slide panel's five text fields, for the slide it shows, and the words that wait for a slide. */
export function usePanelWords(panel: Omit<Here, 'deckId' | 'placeOf'> & { deckId?: string; query?: string; placeOf?: Here['placeOf']; onMutate: WriteSlide; onWordsDone?: () => void }, visit: number) {
	const { deckId = '', unit, chunk, source, slideNumber, pin, guest, onMutate, onWordsDone } = panel;
	const here: Here = { deckId, unit, chunk, source, slideNumber, pin, guest, placeOf: panel.placeOf ?? ((u) => (u === unit ? slideNumber - 1 : -1)) };
	const saved = React.useMemo(() => ({ note: slideNote(chunk, 'note'), say: slideNote(chunk, 'say'), alt: slideNote(chunk, 'alt'), handout: slideNote(chunk, 'handout') }), [chunk]);
	/** Write a field on a slide. False when it was refused, and when the slide could not take it (its own markup is broken). */
	const writeNote = (name: NoteName, make: (slide: string) => string, from?: Start, typing?: boolean): string | false => {
		let took = false;
		let now = '';
		const put = (c: string) => {
			const text = make(c);
			const next = setSlideNote(c, name, text);
			now = slideNote(next, name);
			took = !text.trim() || !!now;
			return took ? next : c;
		};
		const landed = typing ? onMutate(put, from, true) : onMutate(put, from);
		if (landed !== false && !took && !typing) notify("The words could not be saved: this slide's markup is broken.");
		return took && landed !== false ? now : false;
	};
	const saves = (name: NoteName): Save => (text, from, typing) => writeNote(name, () => text, from, typing);
	const note = useWords('note', saved.note, visit, here, saves('note'), onWordsDone);
	const say = useWords('say', saved.say, visit, here, saves('say'), onWordsDone);
	const handout = useWords('handout', saved.handout, visit, here, saves('handout'), onWordsDone);
	const alt = useWords('alt', saved.alt, visit, here, saves('alt'), onWordsDone);
	const comment = useWords('comment', '', 0, here);
	const all = useWaitingWords(deckId);
	const slides = React.useMemo(() => (all.length ? splitSlides(stripFrontMatter(source)) : []), [all.length, source]);
	// Not those a field keeps aside for itself: they are in it. And not those that did arrive, sent as the page closed.
	const mine = [note, say, handout, alt, comment].map((w) => w.key).join();
	const [list, arrived] = React.useMemo(() => {
		const others = all.filter((w) => !mine.split(',').includes(w.id) && !inAnotherTab(w, deckId));
		const there = others.filter((w) => wordsArrived(w, slides));
		return [others.filter((w) => !there.includes(w)), there];
	}, [all, mine, slides, deckId]);
	React.useEffect(() => {
		for (const w of arrived) dropWords(deckId, w.id);
	}, [arrived, deckId]);
	const onPut: PutWords = (w, at) => {
		if (w.field === 'comment') return putComment(deckId, at ?? slideNumber - 1, w.text);
		const name = w.field;
		// A slide that already has exactly these words needs no write.
		if (slideNote(at === undefined ? chunk : slides[at], name) === w.text) return true;
		return false !== writeNote(name, (c) => [slideNote(c, name), w.text].filter((t, i) => t && (i === 1 || t !== w.was)).join('\n\n'), at === undefined ? undefined : { on: source, at, slide: w.slide });
	};
	/** Whether the slide the words would go on has text of its own there, which they would follow. */
	const own = (w: WaitingWords, back: number) => {
		if (w.field === 'comment') return false;
		const text = back < 0 ? saved[w.field] : slideNote(slides[back], w.field);
		return !!text && text !== w.was;
	};
	/** A field's search words. One with words waiting is found by any search, so they are never filtered away. */
	const terms = (field: WordsField, words: string) => (list.some((w) => w.field === field) ? `${words} ${panel.query ?? ''}` : words);
	return { note, say, handout, alt, comment, waiting: { list, deckId, slides, own, onPut }, terms };
}

/** Add a comment to the slide at `at`. False: it was not stored, and its author was told. */
export function putComment(deckId: string, at: number, text: string): boolean {
	if (addComment(deckId, at + 1, text)) return true;
	notify("The comment was not added: this browser's storage is full.");
	return false;
}

/** The text fields on screen in the slide panel. Words waiting in any other are shown at its top. */
export function wordsFieldsShown({ query, tier, view, activeTab }: { query: string; tier: string; view: string; activeTab: string }): WordsField[] {
	if (!query && tier === 'basic') return ['note'];
	const all = !!query || view === 'list';
	return [...(all || activeTab === 'notes' ? (['note', 'say', 'alt', 'handout'] as const) : []), ...(all || activeTab === 'comments' ? (['comment'] as const) : [])];
}

/** What the words wait for, in a sentence or two. `back`: the slide they were typed for, or -1. */
function whyWaiting({ gone }: WaitingWords, back: number, own: boolean, tabOnly: boolean): string {
	const slide = back < 0 ? 'This slide' : `Slide ${back + 1}`;
	const why = !gone
		? back < 0 ? "These words aren't on the slide you wrote them for." : `These words aren't on slide ${back + 1} yet.`
		: back < 0 ? 'The slide you wrote this for was deleted.' : `The slide you wrote this for is back, as slide ${back + 1}.`;
	const kept = tabOnly ? "Your words are kept until you close this tab, because this browser's storage is full." : 'Your words are kept here.';
	return [why, kept, own && `${slide} has its own text, so yours would go after it.`].filter(Boolean).join(' ');
}

/** What the words of a deleted slide wait for, under their field: two buttons, and nothing happens until one is pressed. */
function WaitingBar({ words, deckId, back, own, onPut }: { words: WaitingWords; deckId: string; back: number; own: boolean; onPut: PutWords }) {
	const put = (at?: number) => {
		if (!onPut(words, at)) return;
		dropWords(deckId, words.id);
		notify(at === undefined ? 'Your words are on this slide.' : `Your words are on slide ${at + 1}.`);
	};
	const discard = () => {
		dropWords(deckId, words.id);
		notifyAction('Words discarded.', { label: 'Undo', onClick: () => keepWords(deckId, words) });
	};
	return (
		<div className="flex flex-col gap-2 rounded-lg border border-[var(--accent)] bg-[var(--accent-soft)] px-3 py-2 text-[12px] leading-snug text-[var(--text-heading)]" data-waiting-words={words.field}>
			<p role="status" className="m-0">
				{whyWaiting(words, back, own, onlyInThisTab(deckId))}
			</p>
			<div className="flex flex-wrap gap-2">
				<Button type="button" size="sm" disabled={!words.text.trim()} onClick={() => put(back < 0 ? undefined : back)}>{back < 0 ? 'Put on this slide' : `Put on slide ${back + 1}`}</Button>
				<Button type="button" size="sm" variant="outline" onClick={discard}>Discard</Button>
			</div>
		</div>
	);
}

type AreaProps = Omit<React.ComponentProps<'textarea'>, 'value' | 'onChange' | 'onBlur' | 'ref'>;
type WaitingProps = { deckId: string; slides: readonly string[]; own: (words: WaitingWords, back: number) => boolean; onPut: PutWords };

/** The waiting words of one field: each in a box of its own, still to be edited. */
function waitingFields(list: WaitingWords[], { deckId, slides, own, onPut }: WaitingProps, props: AreaProps, label: string) {
	// Flat, and keyed by where the words were typed: the box someone is typing in stays the same element when its slide goes.
	return list.map((w) => ({ w, back: slideBack(slides, w) })).flatMap(({ w, back }) => [
		<textarea key={w.id} data-kept-words={w.id} {...props} aria-label={w.gone ? `${label} for a deleted slide` : `${label}, not saved`} value={w.text} onChange={(e) => keepWords(deckId, { ...w, text: e.target.value })} />,
		<WaitingBar key={`${w.id}-bar`} words={w} deckId={deckId} back={back} own={own(w, back)} onPut={onPut} />,
	]);
}

/** A text field of the slide panel, below any words of its own that wait for a slide. */
export function WordsArea({ words, waiting, label, onText, onLeave, ...rest }: { words: Words; waiting: { list: WaitingWords[] } & WaitingProps; label: string; onText?: (text: string) => void; onLeave?: () => void } & AreaProps) {
	const kept = waiting.list.filter((w) => w.field === words.field);
	// One list with the waiting words, so React moves the box being typed in from this field to those, and it keeps the caret.
	return (
		<div className="flex flex-col gap-2">
			{[
				...waitingFields(kept, waiting, { className: rest.className }, label),
				kept.length > 0 && <span key="own" aria-hidden="true" className="pt-1 text-[11px] font-semibold text-muted-foreground">On this slide</span>,
				<textarea key={words.key} aria-label={`${label} for this slide`} {...rest} value={words.draft} onFocus={words.begin} onCompositionStart={() => { words.composing.current = true; }} onCompositionEnd={() => { words.composing.current = false; }} onChange={(e) => (onText ?? words.set)(e.target.value)} onBlur={onLeave ?? words.leave} />,
			]}
		</div>
	);
}

const FIELD_NAMES: Record<WordsField, string> = { note: 'Speaker notes', say: 'Say (voice and captions)', alt: 'Alt text', handout: 'Handout', comment: 'New comment' };

/** Waiting words whose field is not on screen, at the top of the panel, so they are found on any tab. */
export function WaitingElsewhere({ waiting, shown, className }: { waiting: { list: WaitingWords[] } & WaitingProps; shown: readonly WordsField[]; className: string }) {
	const list = waiting.list.filter((w) => !shown.includes(w.field));
	if (!list.length) return null;
	return (
		<div className="flex flex-col gap-3 pt-3">
			{list.map((w) => (
				<div key={w.id} className="flex flex-col gap-2">
					<span className="text-[12.5px] font-semibold text-foreground">{FIELD_NAMES[w.field] ?? 'Words'}</span>
					{waitingFields([w], waiting, { className }, FIELD_NAMES[w.field] ?? 'Words')}
				</div>
			))}
		</div>
	);
}
