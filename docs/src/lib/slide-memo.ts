/**
 * What each slide's text gives (its title, its class), worked out once per text and kept only for the slides of the last
 * deck. A map that outlived its slides kept every version of a slide being typed in: 3 MB a key for one phone photo, and
 * with it the whole deck the text was sliced from.
 *
 * Call it with every slide of the deck, then ask for the ones you show: a slide is read when it is first asked for, and an
 * answer stays while its slide is in the deck, shown or not. A kept slide moves to the text the new deck holds, never the
 * old equal one, so an untouched slide does not keep the deck it was first read from. The answers are copied for the same
 * reason: a title is a slice of its slide. Through JSON, which writes new strings in every browser; we know
 * `structuredClone` does only in V8 (`unsliced`, lib/filo/patch.ts).
 */
export function slideMemo<T extends string | boolean | object>(derive: (text: string) => T): (deck: readonly string[]) => (text: string) => T {
	let last = new Map<string, T>();
	return (deck) => {
		const kept = new Map<string, T>();
		for (const text of deck) {
			const v = last.get(text);
			if (v !== undefined) kept.set(text, v);
		}
		last = kept;
		return (text) => {
			let v = kept.get(text);
			if (v === undefined) {
				v = JSON.parse(JSON.stringify(derive(text))) as T;
				kept.set(text, v);
			}
			return v;
		};
	};
}
