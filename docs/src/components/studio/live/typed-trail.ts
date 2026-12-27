// Where a Compose edit goes in a live session's shared text. Its own module, so the arithmetic is tested without a session.
import { ChangeSet, Text } from '@codemirror/state';
import { diffSplitBy } from 'lib0/diff/patience';
import { span } from './text-rebase';

/** One change to the shared text, as Yjs reports it (`YTextEvent.delta`). */
export type SharedDelta = ReadonlyArray<{ retain?: number; delete?: number; insert?: unknown }>;

/** A change of `length` characters' text. The inserted string is kept whole: CodeMirror would rewrite a CR in it. */
const replace = (from: number, to: number, insert: string, length: number) => ChangeSet.of({ from, to, insert: Text.of([insert]) }, length);

/** Lines, each with its break (the last may have none); then words, a photo's data as one word, spaces and single characters. */
const LINES = /[^\n]*\n|[^\n]+/g;
const WORDS = /[A-Za-z0-9+/=]{64,}|[\p{L}\p{N}]+|[^\p{L}\p{N}]/gu;
/** The word pass can take the square of its words: a longer passage replaced goes as one edit. */
const MOST_WORDS = 4000;

/**
 * The edit from `base` to `next` in its smallest parts. A phrase made bold changes two places; taken as one span it would
 * rewrite everything between them, with a co-editor's words in it.
 */
function parts(base: string, next: string): ChangeSet {
	const [head, tail] = span(base, next);
	const [removed, added] = [base.slice(head, base.length - tail), next.slice(head, next.length - tail)];
	if (!removed || !added) return replace(head, base.length - tail, added, base.length);
	const many = (text: string) => (text.match(WORDS)?.length ?? 0) > MOST_WORDS;
	return ChangeSet.of(
		diffSplitBy(removed, added, LINES).flatMap((line) =>
			(many(line.remove) || many(line.insert) ? [{ index: 0, remove: line.remove, insert: line.insert }] : diffSplitBy(line.remove, line.insert, WORDS)).map((word) => {
				const from = head + line.index + word.index;
				return { from, to: from + word.remove.length, insert: Text.of([word.insert]) };
			}),
		),
		base.length,
	);
}

/**
 * The shared text's recent states, oldest first, each with the change that led to the next. Compose shows one of them, or
 * one plus the keys typed since, and it can be behind: a co-editor's change is on screen only after a render. A key typed
 * in that gap is carried through the changes Compose has not shown, by position. Nothing is searched for, so an edit is
 * never refused, however close together two people type.
 */
export class TypedTrail {
	private at: Array<{ text: string; step: ChangeSet | null }> = [];

	/** The session starts, or ends (no text). */
	reset(text?: string): void {
		this.at = text === undefined ? [] : [{ text, step: null }];
	}

	/** The shared text changed, by anyone, and is now `text`. */
	changed(delta: SharedDelta, text: string): void {
		const last = this.at.at(-1);
		if (!last) return;
		let pos = 0;
		let step = ChangeSet.empty(last.text.length);
		for (const op of delta) {
			if (op.retain) pos += op.retain;
			else if (op.delete) step = step.compose(replace(pos, pos + op.delete, '', step.newLength));
			else if (typeof op.insert === 'string') {
				step = step.compose(replace(pos, pos, op.insert, step.newLength));
				pos += op.insert.length;
			}
		}
		last.step = step;
		this.at.push({ text, step: null });
	}

	/** The Studio rendered `text`: Compose shows it, or something newer, so what came before is not needed. */
	rendered(text: string): void {
		const i = this.find(text);
		if (i > 0) this.at.splice(0, i);
	}

	/**
	 * The edit that turned `base` into `next` in Compose, as edits to the shared text to make one after another, or null
	 * when the session never had `base`. Call `took` once they are made.
	 */
	place(base: string, next: string): { edits: Array<{ from: number; remove: number; insert: string }>; took: (text: string) => void } | null {
		const i = this.find(base);
		if (i < 0) return null;
		let missed = ChangeSet.empty(base.length);
		for (const { step } of this.at.slice(i)) if (step) missed = missed.compose(step);
		const typed = parts(base, next);
		const edits: Array<{ from: number; remove: number; insert: string }> = [];
		// `fromB` is where a change lands once the ones before it are made, which is the order they are made in.
		typed.map(missed).iterChanges((fromA, toA, fromB, _toB, insert) => edits.push({ from: fromB, remove: toA - fromA, insert: insert.toString() }), true);
		return {
			edits,
			took: (text) => {
				// Compose shows `next` until the shared text renders, and the next key can be made on it.
				this.at = missed.empty ? [{ text, step: null }] : [{ text: next, step: missed.map(typed, true) }, { text, step: null }];
			},
		};
	}

	private find(text: string): number {
		for (let i = this.at.length - 1; i >= 0; i--) if (this.at[i].text === text) return i;
		return -1;
	}
}
