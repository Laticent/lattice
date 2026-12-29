/**
 * What each slide's text gives (its title, its class), worked out once per text and kept only for the slides of the last
 * pass. A map that outlived its slides kept every version of a slide being typed in: 3 MB a key for one phone photo, and
 * with it the whole deck the text was sliced from.
 *
 * A kept slide moves to the text the new pass holds, never the old equal one, so an untouched slide does not keep the
 * deck it was first read from. The answers are copied for the same reason: a title is a slice of its slide. Through JSON,
 * which writes new strings in every browser; we know `structuredClone` does only in V8 (`unsliced`, lib/filo/patch.ts).
 */
export function slideMemo<T extends string | boolean | object>(derive: (text: string) => T): { pass: () => { get: (text: string) => T; done: () => void } } {
	let last = new Map<string, T>();
	return {
		pass() {
			const next = new Map<string, T>();
			return {
				get(text) {
					let v = next.get(text);
					if (v === undefined) {
						v = last.get(text) ?? (JSON.parse(JSON.stringify(derive(text))) as T);
						next.set(text, v);
					}
					return v;
				},
				done() {
					last = next;
				},
			};
		},
	};
}
