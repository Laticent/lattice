// The slide panel's text fields, and what happens to typed words when their slide goes (#4711). A field's words belong to the
// slide they were started on, whatever slide the panel shows since. They are saved when the author leaves the field. When their
// slide was deleted, they wait (waiting-words.ts) in the same field, with two buttons: put them on the slide shown, or discard.
// When Undo brings their slide back, they go on it by themselves.

import * as React from 'react';
import { Button } from '@/components/ui/button';
import type { UnitId } from '@/lib/fuoco';
import { notify, notifyAction } from '@/lib/notify';
import { slideNote } from '../../../../lib/core/slide-notes.mjs';
import { splitSlides } from '../../lib/deck-lint';
import { stripFrontMatter } from '../../lib/front-matter';
import { comments, NOTE_NAME_LIST } from '../../lib/slide-directives';
import { NEW_SLIDE } from './deck-ops';
import { addComment } from './slide-comments';
import { type NoteName, setSlideNote } from './slide-notes';
import { lookSample } from './slide-variants';
import { changeWords, dropWords, keepWords, onlyInThisTab, onWaitingWords, type WaitingWords, type WordsField, waitingWords } from './waiting-words';

/** A slide as it was when an edit began: slide `at` of the deck text `on`, and the slide's own text. */
export type Start = { on: string; at: number; slide: string };
/** Writes a change to the slide at `from` (the slide shown, without it). False: it was refused. */
export type WriteSlide = (fn: (chunk: string) => string, from?: Start) => boolean;

/** The slide the panel shows, and the ways to find another. */
export type Here = {
	shared?: Shared;
	deckId: string;
	unit?: UnitId;
	chunk: string;
	source: string;
	slideNumber: number;
	/** In a live session: keep `source` findable, one for each `who`, so an edit started on it still lands on its slide
	 *  (live-controller.ts). */
	pin?: (source: string, who?: string) => void;
	/** The place in the deck of the slide `unit`, or -1 when it was deleted. */
	placeOf: (unit: UnitId | undefined, start?: Start) => number;
	/** The slide that the waiting words `id` were typed for has just gone. */
	went?: (id: string, slide: string) => void;
};

let seq = 0;
const newKey = () => `${Date.now().toString(36)}-${(seq++).toString(36)}`;

type Owner = { unit?: UnitId; number: number; deckId: string; slide: string; was: string; from?: Start; typed?: boolean };

/**
 * One field's words: `saved` on the slide shown, and what is typed over it. `write` saves words on a slide. A field without it
 * (a new comment) is saved by its own button, and its words go with the author from slide to slide.
 */
export function useWords(field: WordsField, saved: string, visit: number, here: Here, write?: (text: string, from?: Start) => boolean) {
	const [draft, setDraft] = React.useState(saved);
	const [key, setKey] = React.useState(newKey);
	const owner = React.useRef<Owner | undefined>(undefined);
	const isHere = (o: Owner) => o.unit === here.unit && o.deckId === here.deckId;
	/** Whether the field holds words of `o` that are not on its slide yet. A letter typed and deleted again is none. */
	const unsaved = (o?: Owner) => !!o?.typed && draft !== o.was && !(isHere(o) && draft === saved);
	/** The slide these words belong to, or -1 when it was deleted. */
	const place = () => {
		const o = owner.current;
		if (!o) return here.slideNumber - 1;
		return o.deckId === here.deckId ? here.placeOf(o.unit, here.pin && o.from) : -1;
	};
	const begin = () => {
		if (unsaved(owner.current)) return;
		here.pin?.(here.source, field);
		const from = { on: here.source, at: here.slideNumber - 1, slide: here.chunk };
		owner.current = { unit: here.unit, number: here.slideNumber, deckId: here.deckId, slide: here.chunk, was: saved, from: here.pin ? from : undefined };
	};
	const set = (text: string) => {
		owner.current ??= { unit: here.unit, number: here.slideNumber, deckId: here.deckId, slide: here.chunk, was: saved };
		owner.current.typed = true;
		setDraft(text);
	};
	const reset = (text: string) => {
		owner.current = undefined;
		setDraft(text);
	};
	/** The slides whose words wait although nobody deleted them, to say so when somebody does. */
	const alive = React.useRef(new Map<string, Owner>());
	const wait = (o: Owner) => {
		const gone = o.deckId === here.deckId && place() < 0;
		if (gone) here.went?.(key, o.slide);
		if (draft.trim()) keepWords(o.deckId, { id: key, field, text: draft, slide: o.slide, was: o.was, gone });
		if (!gone) alive.current.set(key, o);
		owner.current = undefined;
	};
	/** Save the words on their slide. False: they are still unsaved. */
	const commit = (): boolean => {
		const o = owner.current;
		if (!write) return true;
		if (o ? !unsaved(o) : draft === saved) {
			owner.current = undefined; // nothing was typed, so the field shows what comes next
			return true;
		}
		const at = place();
		if (at < 0) return false; // the effect below keeps them
		// A slide the deck knows by its id is written in the text on screen. The text the edit began on won't do: to the session,
		// a slide that someone moved since is a deleted one and a new one.
		const from = here.pin && o?.from;
		const known = o && here.placeOf(o.unit) >= 0;
		if (!write(draft, known && (from || !isHere(o)) ? { on: here.source, at, slide: o.slide } : from)) return false;
		owner.current = undefined;
		// The panel shows another slide by now: the field is that slide's again.
		if (o && !isHere(o)) setDraft(saved);
		return true;
	};
	/** The author left the field. A save that was refused waits in a box of its own, where a reload keeps it. */
	const leave = () => {
		const o = owner.current;
		if (commit() || !o || place() < 0) return;
		wait(o);
		setKey(newKey());
		setDraft(saved);
	};
	const leaving = React.useRef(() => {});
	React.useLayoutEffect(() => {
		leaving.current = () => {
			const o = owner.current;
			if (o && unsaved(o) && (!write || !commit())) wait(o);
		};
		for (const [id, w] of alive.current) {
			const known = w.deckId === here.deckId;
			const at = known ? here.placeOf(w.unit, here.pin && w.from) : -1;
			const words = waitingWords(w.deckId).find((x) => x.id === id);
			if (at >= 0) {
				// As it reads now, so its words know it. Its place is that in the newest text, which may not be drawn yet.
				if (here.shared && here.shared.seed() !== here.source) continue;
				const slide = slidesIn(here.source)[at];
				if (words && slide && slide !== words.slide) keepWords(w.deckId, { ...words, slide });
				continue;
			}
			alive.current.delete(id);
			if (!known || !words) continue; // another deck: when this one opens again, its slides have new ids
			here.went?.(id, words.slide);
			keepWords(w.deckId, { ...words, gone: true });
		}
		const o = owner.current;
		if (!o || !unsaved(o)) return;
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
			return;
		}
		if (gone || !commit()) wait(o);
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
		if (!write || (o && unsaved(o) && (followed || !isHere(o)))) return;
		// Someone else's text came into this field while the author typed: the author's waits beside it.
		if (o && unsaved(o)) {
			wait(o);
			setKey(newKey());
		}
		reset(saved);
	}, [saved, visit]);
	return { field, saved, draft, key, set, reset, begin, commit, leave, place };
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

/** How the slide panel puts words on a slide: `at` of the deck, or the slide shown. `own`: only if that is still their own
 *  slide. False: refused. */
export type PutWords = (words: WaitingWords, at?: number, own?: boolean) => boolean;

/** Whether the slide of waiting words came back whole. `now`: nobody has tried to put them on it since, and its field was as their
 *  author found it. Somebody else's words that are in it by the time it is drawn were put there in the same moment. */
type Came = boolean | 'now';
/** A live session, for its panel. `between`: every shared text after `from` up to `to`, oldest first. `seed`: the newest. */
export type Shared = { between: (from: string, to: string) => string[]; seed: () => string };
const slidesIn = (source: string): string[] => splitSlides(stripFrontMatter(source));

/** A slide without its four notes: two people can have words for it, and the first to go back change its text. */
const bare = (slide: string) => (slide.includes('@') ? NOTE_NAME_LIST.reduce((s, name) => setSlideNote(s, name, ''), slide) : slide).trim();
/** A slide without its comments, so two looks of one layout read the same. */
const plain = (slide: string) => comments(slide).reduceRight((s, c) => s.slice(0, c.start) + s.slice(c.end), slide).replace(/\s+/g, ' ').trim();

/** The one slide of `slides` that reads like `slide`, its notes aside, or -1. */
function alike(slides: readonly string[], slide: string, read = bare): number {
	const mine = read(slide);
	const same = slides.flatMap((s, i) => (read(s) === mine ? [i] : []));
	return mine && same.length === 1 ? same[0] : -1;
}
/** The slide `words` were typed for, or -1. It reads exactly like it: one that differs in its notes can be another slide. */
const slideBack = (slides: readonly string[], { slide }: WaitingWords): number => alike(slides, slide, (s) => s.trim());

/** The box and buttons of waiting words, marked with the words' id. */
const boxOf = (id: string) => ({ 'data-words-box': id });

/** How long after a press its click can still come. Nothing may move in between, or the click lands on something else. */
const PRESS_MS = 400;

/**
 * Put words back on their own slide when Undo has brought it back, once their author has left them. Only for words whose slide
 * went while this panel was there, as before they were kept at all: after a reload the deck shown can be an old copy, which the
 * session is about to replace. And only when it is surely that slide:
 * - no other slide read like it when it went, and one does now
 * - it came back whole, notes and all: another slide can read the same but for its notes, and somebody typing the same words makes
 *   no slide more. From then on its notes may change: others have words for it too
 * - somebody had written on it: a slide nobody has reads like every new one of its layout (`starters`)
 * - its field is as the author found it, or was when the slide came back just now
 * A comment is only ever added by its button.
 */
function useGoBack(deckId: string, gone: React.RefObject<Map<string, Came>>, list: WaitingWords[], source: string, slides: readonly string[], shared: Shared | undefined, starters: readonly Starter[] | undefined, put: PutWords) {
	const drawn = React.useRef(source);
	const pressed = React.useRef(false);
	const [, again] = React.useReducer((n: number) => n + 1, 0);
	React.useEffect(() => {
		const from = drawn.current;
		drawn.current = source;
		const mine = list.filter((w) => gone.current.has(w.id));
		if (from === source || !mine.length) return;
		// In a session one draw can show several changes: the slide is back, and someone's words are on it already.
		const texts = [from, ...(shared?.between(from, source) ?? [source])].map(slidesIn);
		for (const w of mine) {
			let slide = w.slide;
			for (const [i, now] of texts.entries()) {
				if (!i) continue;
				const before = texts[i - 1];
				const at = alike(now, slide);
				if (at < 0) gone.current.set(w.id, false);
				else if (slideBack(now, { ...w, slide }) >= 0 && now.length > before.length && alike(before, slide) < 0) gone.current.set(w.id, w.field !== 'comment' && !w.was && !slideNote(now[at], w.field) ? 'now' : true);
				if (gone.current.get(w.id)) slide = now[at];
			}
			if (slide !== w.slide) changeWords(deckId, w.id, { slide });
		}
	});
	const waits = list.length > 0;
	React.useEffect(() => {
		if (!waits) return;
		let timer = 0;
		const press = () => {
			window.clearTimeout(timer);
			pressed.current = true;
		};
		const lift = () => {
			window.clearTimeout(timer);
			timer = window.setTimeout(() => {
				pressed.current = false;
				again();
			}, PRESS_MS);
		};
		const on = { capture: true };
		document.addEventListener('pointerdown', press, on);
		document.addEventListener('pointerup', lift, on);
		document.addEventListener('pointercancel', lift, on);
		return () => {
			window.clearTimeout(timer);
			pressed.current = false;
			document.removeEventListener('pointerdown', press, on);
			document.removeEventListener('pointerup', lift, on);
			document.removeEventListener('pointercancel', lift, on);
		};
	}, [waits]);
	const go = () => {
		const hand = document.activeElement?.closest<HTMLElement>('[data-words-box]')?.dataset.wordsBox;
		const back = pressed.current || !starters ? [] : list.filter((w) => w.id !== hand && gone.current.get(w.id) && w.field !== 'comment' && w.text.trim());
		const now = new Set([...gone.current].flatMap(([id, came]) => (came === 'now' ? [id] : [])));
		for (const id of now) gone.current.set(id, true);
		for (const w of back) {
			const at = alike(slides, w.slide);
			if (at < 0 || (!now.has(w.id) && slideNote(slides[at], w.field as NoteName) !== (w.was ?? ''))) continue;
			const mine = plain(w.slide);
			if ([NEW_SLIDE, ...(starters ?? []).flatMap((c) => (c.skeleton ? [c.skeleton, ...(c.variants ?? []).map((v) => lookSample({ skeleton: '', ...c }, v))] : []))].some((s) => plain(s) === mine)) continue;
			// Taken from the store first: another tab with this deck open finds them gone, and does not put them there again.
			if (!waitingWords(deckId).some((x) => x.id === w.id)) continue;
			gone.current.delete(w.id); // tried once
			dropWords(deckId, w.id);
			if (put(w, at, true)) notify(`Your words are on slide ${at + 1}.`);
			else keepWords(deckId, w);
			return; // the deck has changed: the rest are looked at in it
		}
	};
	React.useEffect(() => {
		if (!waits) return;
		// Not in the effects of this draw: the live session hears in one of them what is on screen, and refuses a write before that.
		// And a box that is left by Tab has not yet passed the focus on to its button.
		const timer = window.setTimeout(() => {
			// A session that has a change which is not drawn yet could refuse the words. Its draw is on the way, and looks again.
			if (!shared || shared.seed() === source) go();
		}, 0);
		return () => window.clearTimeout(timer);
	});
	return { left: () => again(), forget: (id: string) => { gone.current.delete(id); } };
}
/** A layout of the insert catalog: the slides it starts with. */
export type Starter = { skeleton?: string; variants?: string[]; variantSamples?: Readonly<Record<string, string>> };

/** The slide panel's five text fields, for the slide it shows, and the words that wait for a slide. */
export function usePanelWords(panel: Omit<Here, 'deckId' | 'placeOf'> & { deckId?: string; query?: string; placeOf?: Here['placeOf']; starters?: readonly Starter[]; shared?: Shared; onMutate: WriteSlide }, visit: number) {
	const { deckId = '', unit, chunk, source, slideNumber, pin, onMutate } = panel;
	/** The words whose slide went while this panel was there, and whether it came back whole. */
	const gone = React.useRef(new Map<string, Came>());
	const went = (id: string, slide: string) => {
		const mine = bare(slide);
		const alone = slidesIn(source).every((s) => bare(s) !== mine);
		if (alone) gone.current.set(id, false);
	};
	const here: Here = { shared: panel.shared, deckId, unit, chunk, source, slideNumber, pin, went, placeOf: panel.placeOf ?? ((u) => (u === unit ? slideNumber - 1 : -1)) };
	const saved = React.useMemo(() => ({ note: slideNote(chunk, 'note'), say: slideNote(chunk, 'say'), alt: slideNote(chunk, 'alt'), handout: slideNote(chunk, 'handout') }), [chunk]);
	/** Write a field on a slide. False when it was refused, and when the slide could not take it (its own markup is broken). */
	const writeNote = (name: NoteName, make: (slide: string) => string, from?: Start, is = (_slide: string) => true): boolean => {
		let [took, right] = [false, true];
		const landed = onMutate((c) => {
			right = is(c);
			if (!right) return c;
			const text = make(c);
			const next = setSlideNote(c, name, text);
			took = !text.trim() || !!slideNote(next, name);
			return took ? next : c;
		}, from);
		if (landed !== false && right && !took) notify("The words could not be saved: this slide's markup is broken.");
		return took && landed !== false;
	};
	const saves = (name: NoteName) => (text: string, from?: Start) => writeNote(name, () => text, from);
	const note = useWords('note', saved.note, visit, here, saves('note'));
	const say = useWords('say', saved.say, visit, here, saves('say'));
	const handout = useWords('handout', saved.handout, visit, here, saves('handout'));
	const alt = useWords('alt', saved.alt, visit, here, saves('alt'));
	const comment = useWords('comment', '', 0, here);
	const list = useWaitingWords(deckId);
	const slides = React.useMemo(() => (list.length ? slidesIn(source) : []), [list.length, source]);
	const onPut: PutWords = (w, at, own) => {
		if (w.field === 'comment') return putComment(deckId, at ?? slideNumber - 1, w.text);
		const name = w.field;
		// A slide that already has exactly these words needs no write.
		if (slideNote(at === undefined ? chunk : slides[at], name) === w.text) return true;
		return writeNote(name, (c) => [slideNote(c, name), w.text].filter((t, i) => t && (i === 1 || t !== w.was)).join('\n\n'), at === undefined ? undefined : { on: source, at, slide: slides[at] }, own ? (c) => bare(c) === bare(w.slide) : undefined);
	};
	const hands = useGoBack(deckId, gone, list, source, slides, panel.shared, panel.starters, onPut);
	/** Whether the slide the words would go on has text of its own there, which they would follow. */
	const own = (w: WaitingWords, back: number) => {
		if (w.field === 'comment') return false;
		const text = back < 0 ? saved[w.field] : slideNote(slides[back], w.field);
		return !!text && text !== w.was;
	};
	/** A field's search words. One with words waiting is found by any search, so they are never filtered away. */
	const terms = (field: WordsField, words: string) => (list.some((w) => w.field === field) ? `${words} ${panel.query ?? ''}` : words);
	return { note, say, handout, alt, comment, waiting: { list, deckId, slides, own, onPut, hands }, terms };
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
		? back < 0 ? 'These words were not saved on the slide you wrote them for.' : `These words are not saved on slide ${back + 1} yet.`
		: back < 0 ? 'The slide you wrote this for was deleted.' : `The slide you wrote this for is back, as slide ${back + 1}.`;
	const kept = tabOnly ? "Your words are kept until you close this tab, because this browser's storage is full." : 'Your words are kept here.';
	return [why, kept, own && `${slide} has its own text, so yours would go after it.`].filter(Boolean).join(' ');
}

/** What the words of a deleted slide wait for, under their field: two buttons, and nothing happens until one is pressed. */
function WaitingBar({ words, deckId, back, own, onPut, hands }: { words: WaitingWords; back: number; own: boolean } & Pick<WaitingProps, 'deckId' | 'onPut' | 'hands'>) {
	const put = (at?: number) => {
		if (!onPut(words, at)) return;
		dropWords(deckId, words.id);
		notify(at === undefined ? 'Your words are on this slide.' : `Your words are on slide ${at + 1}.`);
	};
	const discard = () => {
		hands.forget(words.id); // its Undo brings them back here, not to the slide
		dropWords(deckId, words.id);
		notifyAction('Words discarded.', { label: 'Undo', onClick: () => keepWords(deckId, words) });
	};
	return (
		<div className="flex flex-col gap-2 rounded-lg border border-[var(--accent)] bg-[var(--accent-soft)] px-3 py-2 text-[12px] leading-snug text-[var(--text-heading)]" data-waiting-words={words.field} {...boxOf(words.id)}>
			<p role="status" className="m-0">
				{whyWaiting(words, back, own, onlyInThisTab(deckId))}
			</p>
			<div className="flex flex-wrap gap-2">
				<Button type="button" size="sm" onBlur={hands.left} disabled={!words.text.trim()} onClick={() => put(back < 0 ? undefined : back)}>{back < 0 ? 'Put on this slide' : `Put on slide ${back + 1}`}</Button>
				<Button type="button" size="sm" variant="outline" onBlur={hands.left} onClick={discard}>Discard</Button>
			</div>
		</div>
	);
}

type AreaProps = Omit<React.ComponentProps<'textarea'>, 'value' | 'onChange' | 'onBlur' | 'ref'>;
type WaitingProps = { deckId: string; slides: readonly string[]; own: (words: WaitingWords, back: number) => boolean; onPut: PutWords; hands: ReturnType<typeof useGoBack> };

/** The waiting words of one field: each in a box of its own, still to be edited. */
function waitingFields(list: WaitingWords[], { deckId, slides, own, onPut, hands }: WaitingProps, props: AreaProps, label: string) {
	// Flat, and keyed by where the words were typed: the box someone is typing in stays the same element when its slide goes.
	return list.map((w) => ({ w, back: slideBack(slides, w) })).flatMap(({ w, back }) => [
		<textarea key={w.id} {...props} {...boxOf(w.id)} onBlur={hands.left} aria-label={w.gone ? `${label} for a deleted slide` : `${label}, not saved`} value={w.text} onChange={(e) => changeWords(deckId, w.id, { text: e.target.value })} />,
		<WaitingBar key={`${w.id}-bar`} words={w} deckId={deckId} back={back} own={own(w, back)} onPut={onPut} hands={hands} />,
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
				<textarea key={words.key} aria-label={`${label} for this slide`} {...rest} value={words.draft} onFocus={words.begin} onChange={(e) => (onText ?? words.set)(e.target.value)} onBlur={onLeave ?? words.leave} />,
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
