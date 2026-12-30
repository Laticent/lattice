import { keyIndex, type SceneRef, sceneOf } from './present-guide';

/** A reading that has landed: its text, and the refs whose offsets count into it. */
type Landed = { text: string; refs?: readonly SceneRef[] };
/** What a beat plays with: the refs, and where its sentence starts in THEIR text. */
type Bound = { refs: readonly SceneRef[]; at: number };

/** One beat, as Present sees it. `landed` and `section` are asked only when they are needed. */
type Beat = {
	record: Landed;
	bookend: boolean;
	delivery: string;
	landed: () => Landed;
	at: number;
	starts: readonly number[];
	section: () => Element | null;
};

const WORD = /[\p{L}\p{N}\p{M}]+/gu;
const words = (text: string) => text.match(WORD) ?? [];
/** How many words come before `offset`: a place in the text that a different stop, colon or space cannot shift. */
const wordAt = (text: string, offset: number) => words(text.slice(0, offset)).length;

function sameWords(a: string, b: string): boolean {
	const one = words(a);
	const two = words(b);
	return one.length === two.length && one.every((w, i) => w === two[i]);
}

/** Where the word at `at` in `read` starts in `landed`, two texts with the same words in the same order. */
function carry(read: string, at: number, landed: string): number {
	let left = wordAt(read, at);
	for (const m of landed.matchAll(WORD)) if (left-- === 0) return m.index;
	return landed.length;
}

/**
 * THE BINDING THAT LANDS WHILE ITS SLIDE IS BEING READ.
 *
 * Present opens on a quick reading of the Markdown; the full one, which knows which sentence is which bullet, lands
 * about half a second later. A Play pressed before that kept the slide unbound to its end, and somber then lit the
 * slide's biggest figure instead of its key beat. When the words are the same, in the same
 * order, the binding can still be taken. The two readings may punctuate differently ("Draft." against "Draft:"), so a
 * place is carried from one to the other by counting words, never sentences or characters.
 *
 * It is asked once per beat, so the light never moves inside a sentence, and it holds no React state: the narration
 * record's identity is what auto-advance runs on, and a new record mid-read can end the chain (#904, #1394).
 *
 * It is NOT taken when the slide already shows the Guide's light, when it has no key beat or has read it, or when no
 * sentence being read starts where the key beat does (the quick reading ran it into the one before): that slide plays on as it
 * began, and the next one is bound from its start.
 */
export function createLateBinding() {
	const late = createTaker();
	return {
		after: late.after,
		/** The binding a beat plays with: the slide's own; else, in somber, one that landed since its reading began. Somber
		 *  alone needs that: it lights one part of a slide and holds it, where the others light each bullet from its words. */
		boundFor(b: Beat): Bound | null {
			if (b.bookend) return null;
			if (b.record.refs) return { refs: b.record.refs, at: b.at };
			return b.delivery === 'somber' ? late.take(b.record, b.landed(), b.at, b.starts, b.section()) : null;
		},
	};
}

/** The rule itself, apart from which beats ask it. */
export function createTaker() {
	let of: object | null = null;
	let taken: Landed | null = null;
	let lit = false;
	/** The sentence last left unbound: a pause, or the Stage opening, asks about it again partway through. */
	let refused = -1;
	/** Another slide, or this one's next Play: nothing is lit or bound yet. */
	const start = (record: object) => {
		of = record;
		taken = null;
		lit = false;
		refused = -1;
	};
	return {
		/** The binding this beat plays with. `at` is its sentence's offset in `record.text`, or -1 once the reading has
		 *  ended; `starts` are the offsets of every sentence in it. */
		take(record: { text: string }, landed: Landed, at: number, starts: readonly number[], section: Element | null): Bound | null {
			if (of !== record || at < 0) start(record);
			if (at < 0) return null;
			if (!taken) {
				if (at === refused) return null;
				refused = at;
				if (lit || !landed.refs?.length || !sameWords(landed.text, record.text)) return null;
				const scene = sceneOf(section);
				if (!scene) return null;
				const key = landed.refs[keyIndex(landed.refs, scene.key)];
				if (!key) return null;
				const keyWord = wordAt(landed.text, key.start);
				if (keyWord < wordAt(record.text, at) || !starts.some((s) => wordAt(record.text, s) === keyWord)) return null;
				taken = landed;
			}
			return { refs: taken.refs as readonly SceneRef[], at: carry(record.text, at, taken.text) };
		},
		/** Told after each beat, in every delivery, whether the Guide is on something: the deck can turn to somber mid-slide. */
		after(record: object, aimed: boolean) {
			if (of !== record) start(record);
			if (aimed) lit = true;
		},
	};
}
