// The SPOKEN form of a Studio line: what the recorder sends to the voice, when that has to differ
// from what the caption shows. A caption always shows the line as written ("Feybon"); the voice may
// need another spelling to say it right. Shared by the recorder (tools/record-lesson-voice.mjs) and
// the clip key (lesson-voice-key.mjs), so a changed spoken form reads as a stale clip.
//
// It also says how each TWO-WAY word must sound. English spells "decks live here" and "a live link"
// the same, and a voice model guesses, differently from take to take. Every use of a word in
// TWO_WAY needs a rule here, which the recorder's listening model confirms, and
// test/unit/tools/spoken-form.test.js fails on a use no rule matches. Some rules cover a whole word
// because our lines use it one way ("read" is always REED): a line that means the other sound
// ("once you have read it") needs its own rule above that one, and no test can tell.
//
// Pure data and string work, no imports: Node and the docs tests both load it.

/**
 * `word` finds the uses (global flag; the match is the word itself), `sound` is how it must be
 * heard, and `say` is the one-word respelling sent to the voice where the plain spelling fails.
 * The first rule that matches a use wins.
 * @typedef {{ word: RegExp, sound: string, say?: string }} SpokenRule
 */

/** @type {readonly SpokenRule[]} */
export const SPOKEN_RULES = [
	// The owner's own recording: first syllable strong, second short and weak, as in "ribbon". The
	// owner picked this spelling by ear on 2027-01-01. About one take in four still misses.
	{ word: /\bFeybon\b/g, sound: "FAY-b'n, the ending short and weak like the end of ribbon, not a full bon", say: 'Faybun' },
	// On these surfaces "present" is always the verb, and the button named after it.
	// In these wordings the voice says the noun every time (6 takes of 6), so they are respelled.
	{ word: /(?<=\b(?:That is|straight into) )Present\b|\bPresent(?= (?:link|and Share)\b)/g, sound: 'pre-ZENT, the verb, not PREZ-ent like a gift', say: 'Pre-zent' },
	{ word: /\b[Pp]resents?\b/g, sound: 'pre-ZENT, the verb, not PREZ-ent like a gift' },
	{ word: /(?<=\b(?:decks|[Nn]otes|slides|clips|controls|panels|settings) )live\b/g, sound: 'LIV, rhymes with give' },
	{ word: /\blives\b/g, sound: 'LIVZ, the verb, rhymes with gives' },
	{ word: /\bLive\b|\blive(?= (?:link|editor|deck|preview))|\blive(?=, )|(?<=Collaborate )live\b/g, sound: 'LYVE, rhymes with five' },
	{ word: /\b[Rr]ead\b/g, sound: 'REED, present tense' },
	{ word: /\b[Uu]se\b/g, sound: 'YOOZ, the verb' },
	// The voice runs this into "wanna" in most takes.
	{ word: /(?<=\bWant )to\b/g, sound: 'a separate word after Want, not run together as "wanna"', say: 'too' },
	{ word: /\bcontent\b/g, sound: 'CON-tent, the noun' },
];

/** Words with two pronunciations that our lines use or are likely to. */
const TWO_WAY = /\b(?:presents?|lives?|read|uses?|closes?|records?|contents?|leads?|winds?|tears?|minute|objects?|separates?|consoles?)\b/gi;

/** Every rule's uses in `text`, left to right; the first rule to claim a use keeps it. */
function uses(text, rules) {
	const found = [];
	for (const rule of rules) {
		for (const m of text.matchAll(rule.word)) {
			const end = m.index + m[0].length;
			if (!found.some((f) => m.index < f.end && end > f.start)) found.push({ start: m.index, end, word: m[0], rule });
		}
	}
	return found.sort((a, b) => a.start - b.start);
}

/** What the voice is given for `text`. The same string when no rule respells a word of it. */
export function spokenForm(text, rules = SPOKEN_RULES) {
	let out = '';
	let at = 0;
	for (const u of uses(text, rules)) {
		if (!u.rule.say) continue;
		out += text.slice(at, u.start) + u.rule.say;
		at = u.end;
	}
	return out + text.slice(at);
}

/** The words of `text` a listener must confirm, in order, each with the sound it must have. */
export function soundsToCheck(text, rules = SPOKEN_RULES) {
	return uses(text, rules).map((u) => ({ word: u.word, sound: u.rule.sound }));
}

/** Uses of a two-way word that no rule classifies. */
export function unclassified(text, rules = SPOKEN_RULES) {
	const claimed = uses(text, rules);
	return [...text.matchAll(TWO_WAY)].filter((m) => !claimed.some((c) => m.index >= c.start && m.index < c.end)).map((m) => m[0]);
}

/** The listener's answer, a JSON array of "yes"/"no" in the order asked. Anything else is a no for
 *  every word: a garbled answer must cost another take, never pass one. */
export function readVerdicts(answer, count) {
	try {
		const list = JSON.parse(/\[[^\]]*\]/.exec(answer)?.[0] ?? '');
		if (Array.isArray(list) && list.length === count) return list.map((v) => v === 'yes');
	} catch {
		// Not JSON: falls through to "not heard".
	}
	return Array(count).fill(false);
}

/** The listener's answer to "did the narrator say exactly these words?". Only a bare OK is a yes. */
export function heardWhole(answer) {
	return /^\s*OK\.?\s*$/.test(answer);
}

/**
 * Speak a line until the listener hears every word of `checks` right. The same text comes out
 * differently from take to take, so a miss is recorded again; after `takes` misses the line needs
 * another respelling, and that is a person's call.
 * @template A
 * @param {{ checks: {word: string, sound: string}[], speak: () => Promise<A>, listen: (audio: A) => Promise<boolean[]>, takes: number }} o
 * @returns {Promise<{ audio: A, takes: number }>}
 */
export async function takeThatSoundsRight({ checks, speak, listen, takes }) {
	let missed = [];
	for (let n = 1; n <= takes; n++) {
		const audio = await speak();
		if (!checks.length) return { audio, takes: n };
		const heard = await listen(audio);
		missed = checks.filter((_, i) => !heard[i]);
		if (!missed.length) return { audio, takes: n };
	}
	throw new Error(`${takes} takes and still not heard right: ${missed.map((m) => `"${m.word}" (${m.sound})`).join(', ')}. Change its rule in tools/lib/spoken-form.mjs.`);
}
