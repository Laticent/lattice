// The slide panel's text fields, and what happens to typed words when their slide goes (#4711). A field's words belong to the
// slide they were started on, whatever slide the panel shows since. They are saved when the author leaves the field. When their
// slide was deleted, they wait (waiting-words.ts) in the same field, with two buttons: put them on the slide shown, or discard.

import * as React from 'react';
import { Button } from '@/components/ui/button';
import type { UnitId } from '@/lib/fuoco';
import { notify, notifyAction } from '@/lib/notify';
import { slideNote } from '../../../../lib/core/slide-notes.mjs';
import { splitSlides } from '../../lib/deck-lint';
import { stripFrontMatter } from '../../lib/front-matter';
import { addComment } from './slide-comments';
import { type NoteName, setSlideNote } from './slide-notes';
import { dropWords, keepWords, onWaitingWords, slideBack, type WaitingWords, type WordsField, waitingWords } from './waiting-words';

/** A slide as it was when an edit began: slide `at` of the deck text `on`, and the slide's own text. */
export type Start = { on: string; at: number; slide: string };
/** Writes a change to the slide at `from` (the slide shown, without it). False: it was refused. */
export type WriteSlide = (fn: (chunk: string) => string, from?: Start) => boolean;

/** The slide the panel shows, and the ways to find another. */
export type Here = {
	deckId: string;
	unit?: UnitId;
	chunk: string;
	source: string;
	slideNumber: number;
	/** In a live session: keep `source` findable, so an edit started on it still lands on its slide (live-controller.ts). */
	pin?: (source: string) => void;
	/** The place in the deck of the slide `unit`, or -1 when it was deleted. */
	placeOf: (unit: UnitId | undefined, start?: Start) => number;
};

let seq = 0;
const newKey = () => `${Date.now().toString(36)}-${(seq++).toString(36)}`;

type Owner = { unit?: UnitId; number: number; deckId: string; slide: string; from?: Start; typed?: boolean };

/**
 * One field's words: `saved` on the slide shown, and what is typed over it. `write` saves words on a slide. A field without it
 * (a new comment) is saved by its own button, and its words go with the author from slide to slide.
 */
export function useWords(field: WordsField, saved: string, visit: number, here: Here, write?: (text: string, from?: Start) => boolean) {
	const [draft, setDraft] = React.useState(saved);
	const [key, setKey] = React.useState(newKey);
	const owner = React.useRef<Owner | undefined>(undefined);
	const isHere = (o: Owner) => o.unit === here.unit && o.deckId === here.deckId;
	/** Whether the field holds words of `o` that are not on its slide yet. */
	const unsaved = (o?: Owner) => !!o?.typed && !(isHere(o) && draft === saved);
	/** The slide these words belong to, or -1 when it was deleted. */
	const place = () => {
		const o = owner.current;
		if (!o) return here.slideNumber - 1;
		return o.deckId === here.deckId ? here.placeOf(o.unit, o.from) : -1;
	};
	const begin = () => {
		if (unsaved(owner.current)) return;
		here.pin?.(here.source);
		const from = { on: here.source, at: here.slideNumber - 1, slide: here.chunk };
		owner.current = { unit: here.unit, number: here.slideNumber, deckId: here.deckId, slide: here.chunk, from: here.pin ? from : undefined };
	};
	const set = (text: string) => {
		owner.current ??= { unit: here.unit, number: here.slideNumber, deckId: here.deckId, slide: here.chunk };
		owner.current.typed = true;
		setDraft(text);
	};
	const reset = (text: string) => {
		owner.current = undefined;
		setDraft(text);
	};
	const wait = (o: Owner) => {
		if (draft.trim()) keepWords(o.deckId, { id: key, field, text: draft, slide: o.slide });
		owner.current = undefined;
	};
	/** Save the words on their slide. False: they are still unsaved. */
	const commit = (): boolean => {
		const o = owner.current;
		if (!write || (o ? !unsaved(o) : draft === saved)) return true;
		const at = place();
		if (at < 0) return false; // the effect below keeps them
		if (!write(draft, o?.from ?? (o && !isHere(o) ? { on: here.source, at, slide: o.slide } : undefined))) return false;
		owner.current = undefined;
		// The panel shows another slide by now: the field is that slide's again.
		if (o && !isHere(o)) setDraft(saved);
		return true;
	};
	const leaving = React.useRef(() => {});
	React.useLayoutEffect(() => {
		leaving.current = () => {
			const o = owner.current;
			if (o && unsaved(o) && (!write || !commit())) wait(o);
		};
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
	// Another slide, or new text on this one: show it, unless the field still holds words of a slide that was moved away.
	// biome-ignore lint/correctness/useExhaustiveDependencies: only a new slide or new saved text fills the field again.
	React.useEffect(() => {
		if (write && !(owner.current && !isHere(owner.current) && unsaved(owner.current))) reset(saved);
	}, [saved, visit]);
	return { field, saved, draft, key, set, reset, begin, commit, place };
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
export function usePanelWords(panel: Omit<Here, 'deckId' | 'placeOf'> & { deckId?: string; placeOf?: Here['placeOf']; onMutate: WriteSlide }, visit: number) {
	const { deckId = '', unit, chunk, source, slideNumber, pin, onMutate } = panel;
	const here: Here = { deckId, unit, chunk, source, slideNumber, pin, placeOf: panel.placeOf ?? ((u) => (u === unit ? slideNumber - 1 : -1)) };
	const saved = React.useMemo(() => ({ note: slideNote(chunk, 'note'), say: slideNote(chunk, 'say'), alt: slideNote(chunk, 'alt'), handout: slideNote(chunk, 'handout') }), [chunk]);
	const saves = (name: NoteName) => (text: string, from?: Start) => onMutate((c) => setSlideNote(c, name, text), from) !== false;
	const note = useWords('note', saved.note, visit, here, saves('note'));
	const say = useWords('say', saved.say, visit, here, saves('say'));
	const handout = useWords('handout', saved.handout, visit, here, saves('handout'));
	const alt = useWords('alt', saved.alt, visit, here, saves('alt'));
	const list = useWaitingWords(deckId);
	const slides = React.useMemo(() => (list.length ? splitSlides(stripFrontMatter(source)) : []), [list.length, source]);
	const onPut: PutWords = (w, at) => {
		if (w.field === 'comment') return !!addComment(deckId, (at ?? slideNumber - 1) + 1, w.text);
		const name = w.field;
		return onMutate((c) => setSlideNote(c, name, [slideNote(c, name), w.text].filter(Boolean).join('\n\n')), at === undefined ? undefined : { on: source, at, slide: w.slide }) !== false;
	};
	return { here, note, say, handout, alt, waiting: { list, deckId, slides, own: (f: WordsField) => f !== 'comment' && !!saved[f], onPut } };
}

/** The text fields on screen in the slide panel. Words waiting in any other are shown at its top. */
export function wordsFieldsShown({ query, tier, view, activeTab }: { query: string; tier: string; view: string; activeTab: string }): WordsField[] {
	if (!query && tier === 'basic') return ['note'];
	const all = !!query || view === 'list';
	return [...(all || activeTab === 'notes' ? (['note', 'say', 'alt', 'handout'] as const) : []), ...(all || activeTab === 'comments' ? (['comment'] as const) : [])];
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
				{back < 0 ? 'The slide you wrote this for was deleted. Your words are kept here.' : `The slide you wrote this for is back, as slide ${back + 1}. Your words are kept here.`}
				{back < 0 && own && ' This slide has its own text, so yours would go after it.'}
			</p>
			<div className="flex flex-wrap gap-2">
				<Button type="button" size="sm" disabled={!words.text.trim()} onClick={() => put(back < 0 ? undefined : back)}>{back < 0 ? 'Put on this slide' : `Put on slide ${back + 1}`}</Button>
				<Button type="button" size="sm" variant="outline" onClick={discard}>Discard</Button>
			</div>
		</div>
	);
}

type AreaProps = Omit<React.ComponentProps<'textarea'>, 'value' | 'onChange' | 'onBlur' | 'ref'>;
type WaitingProps = { deckId: string; slides: readonly string[]; own: (field: WordsField) => boolean; onPut: PutWords };

/** The waiting words of one field: each in a box of its own, still to be edited. */
function waitingFields(list: WaitingWords[], { deckId, slides, own, onPut }: WaitingProps, props: AreaProps, label: string) {
	// Flat, and keyed by where the words were typed: the box someone is typing in stays the same element when its slide goes.
	return list.flatMap((w) => [
		<textarea key={w.id} {...props} aria-label={`${label} for a deleted slide`} value={w.text} onChange={(e) => keepWords(deckId, { ...w, text: e.target.value })} />,
		<WaitingBar key={`${w.id}-bar`} words={w} deckId={deckId} back={slideBack(slides, w)} own={own(w.field)} onPut={onPut} />,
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
				<textarea key={words.key} aria-label={`${label} for this slide`} {...rest} value={words.draft} onFocus={words.begin} onChange={(e) => (onText ?? words.set)(e.target.value)} onBlur={onLeave ?? words.commit} />,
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
