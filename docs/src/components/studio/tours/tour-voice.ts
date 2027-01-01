// TOUR VOICE — the page's one narrator for the first-run tour, and the start card's sound test.
//
// The tour speaks from clips recorded ahead of time (tours/lines.ts, folder `tour`), played by the
// same `clipNarrator` the lessons use, so a visitor hears one engine and one stage. This module is
// imported lazily (the start card and the tour both `import()` it), which keeps Suono, Cadenza and
// the clip loader out of the Studio's startup bundle.
//
// THE GESTURE. An AudioContext only plays if it was unlocked inside a user gesture, and
// `clipNarrator()` unlocks as it is built. So `prepareTourVoice()` is synchronous and is called from
// the click that starts the tour or the test; the module itself is already loaded by then because
// the card preloads it.
//
// Design record: engineering/decisions/2026-10-20-first-run-onboarding.md.

import { findCueWord } from '../../../lib/vetrina/index.js';
import { cadenzaNarrator } from '../../../lib/vetrina-narration/cadenza-narrator';
import { type ClipNarrator, clipNarrator, warmVoiceList } from '../lessons/lesson-voice';
import { TOUR_LINES, TOUR_VOICE_DIR } from './lines';

/** How far the voice leans toward the cursor: a lean, never one ear. */
export const TOUR_PAN_STRENGTH = 0.5;

let voice: ClipNarrator | null = null;
/** Folders already asked for: the shared test line's, plus a tour's own. */
const folders = new Map<string, Promise<void>>();

/** Build the page's tour narrator if it is not built yet, and unlock audio. Call inside a gesture.
 *  `dir` names a tour's own clip folder, fetched alongside the shared test line. */
export function prepareTourVoice(dir?: string): ClipNarrator {
	if (!voice) {
		voice = clipNarrator({ panStrength: TOUR_PAN_STRENGTH });
		addEventListener('pagehide', disposeTourVoice, { once: true });
	} else {
		voice.unlock();
	}
	// Only the folder asked for. The welcome folder holds the sound-test line and the welcome tour; a tour
	// that is not the welcome tour must not fetch its 16 clips (about 600 KB) to speak. The sound test asks
	// for that folder itself (`tourVoiceReady()` with no folder).
	const d = dir ?? TOUR_VOICE_DIR;
	if (!folders.has(d)) folders.set(d, voice.load(d));
	return voice;
}

/** Fetch the clip lists of these folders (the welcome folder when none is named) before anyone presses start. Call it
 *  when a tour's button comes on screen. */
export function warmTourVoice(...dirs: string[]): void {
	for (const d of dirs.length ? dirs : [TOUR_VOICE_DIR]) warmVoiceList(d);
}

/** Resolves once the clip list of `dir` (the welcome folder when omitted) has been read. Never rejects. */
export const tourVoiceReady = (dir?: string): Promise<void> => (prepareTourVoice(dir), folders.get(dir ?? TOUR_VOICE_DIR) ?? Promise.resolve());

/** The narrator the tour runs with: the recorded voice, or the silent one (captions and timing only). */
export function tourNarrator(sound: boolean, dir?: string) {
	return sound ? prepareTourVoice(dir) : cadenzaNarrator({ pace: 'moderate' });
}

/** True when the tour's clips loaded, so the test and the tour will be heard. */
export function tourVoiceAvailable(): boolean {
	return !!voice?.has(TOUR_LINES.test);
}

/**
 * The start card's Test button: one sentence, panned hard left and then right, so the visitor
 * hears that sound works AND what the stereo does. The sweep is full strength on purpose (the tour
 * itself only leans), and the tour's strength comes back afterwards.
 */
export async function testTourSound(): Promise<boolean> {
	const n = prepareTourVoice();
	await tourVoiceReady();
	if (!n.has(TOUR_LINES.test)) return false;
	const ac = new AbortController();
	n.setPanStrength(1);
	n.setPan(-1, 0);
	const now = findCueWord(n.plan?.(TOUR_LINES.test), 'now');
	const sweep = setTimeout(() => n.setPan(1, 300), Math.max(0, (now?.startMs ?? 1900) - 150));
	try {
		await n.speak(TOUR_LINES.test, { signal: ac.signal }).done;
	} finally {
		clearTimeout(sweep);
		n.setPan(0, 0);
		n.setPanStrength(TOUR_PAN_STRENGTH);
	}
	return true;
}

export function disposeTourVoice(): void {
	voice?.dispose?.();
	voice = null;
	folders.clear();
}
