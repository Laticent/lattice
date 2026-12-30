import { keyIndex, type SceneRef, sceneOf } from './present-guide';

/** A reading that has landed: its text, and the refs whose offsets count into it. */
type Landed = { text: string; refs?: readonly SceneRef[] };
/** What a beat plays with: the refs, and where its sentence starts in THEIR text. */
type Bound = { refs: readonly SceneRef[]; at: number };

const words = (text: string) => text.trim().split(/\s+/).join(' ');

/**
 * Where `at` in `read` falls in `landed`, two texts with the same words and different spacing: the quick reading runs
 * a slide together with spaces, the full one breaks its paragraphs. Counted in characters that are not space.
 */
function carry(read: string, at: number, landed: string): number {
	let left = read.slice(0, at).replace(/\s/g, '').length;
	for (let i = 0; i < landed.length; i++) {
		if (/\s/.test(landed[i])) continue;
		if (left === 0) return i;
		left--;
	}
	return landed.length;
}

/**
 * THE BINDING THAT LANDS WHILE ITS SLIDE IS BEING READ.
 *
 * Present opens on a quick reading of the Markdown; the full one, which knows which sentence is which bullet, lands
 * about half a second later. A Play pressed before that kept the slide unbound to its end, and somber then lit the
 * slide's biggest figure instead of its key beat. When the words are the same, the binding can still be taken.
 *
 * It is asked once per beat, so the light never moves inside a sentence, and it holds no React state: the narration
 * record's identity is what auto-advance runs on, and a new record mid-read can end the chain (#904, #1394).
 *
 * It is NOT taken when the slide already shows the Guide's light, or when its key beat has been read: that slide plays
 * on as it began, and the next one is bound from its start.
 */
export function createLateBinding() {
	let of: object | null = null;
	let taken: Landed | null = null;
	let lit = false;
	/** The sentence last left unbound: a pause, or the Stage opening, asks about it again partway through. */
	let refused = -1;
	return {
		/** The binding this beat plays with. `at` is its sentence's offset in `record.text`, or -1 once the reading has ended. */
		take(record: { text: string }, landed: Landed, at: number, section: Element | null): Bound | null {
			if (of !== record || at < 0) {
				// Another slide, or this one's next Play: nothing is lit or bound yet.
				of = record;
				taken = null;
				lit = false;
				refused = -1;
			}
			if (at < 0) return null;
			if (!taken) {
				if (at === refused) return null;
				refused = at;
				if (lit || !landed.refs?.length || words(landed.text) !== words(record.text)) return null;
				const scene = sceneOf(section);
				if (!scene) return null;
				const key = landed.refs[keyIndex(landed.refs, scene.key)];
				if (key && key.start < carry(record.text, at, landed.text)) return null;
				taken = landed;
			}
			return { refs: taken.refs as readonly SceneRef[], at: carry(record.text, at, taken.text) };
		},
		/** Told after each beat whether the Guide is on something. */
		after(record: object, aimed: boolean) {
			if (of === record && aimed) lit = true;
		},
	};
}
