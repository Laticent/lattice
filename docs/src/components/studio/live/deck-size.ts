// What the panel and the session both know about a deck's size. Not in live-model.ts: the Studio loads that for everyone.

/** How much text a live session holds (#4874). A newcomer gets all of it in one message (Tavola's MAX_MESSAGE, 16 MB), with what
 *  Yjs keeps beside it. */
export const MAX_DECK_BYTES = 15 * 1024 * 1024;
/** The deck that is shared, or would be, is over what one message can carry. In a session that has begun, a slide that is deleted is
 *  kept so that it can come back, so making the deck smaller helps only before the start. */
const TOO_BIG = "It's over 15 MB. New people may not be able to open it, and the others may not get your changes.";
export const DECK_TOO_BIG = {
	message: 'This deck is too big for a live session',
	before: `${TOO_BIG} Make the deck smaller and everyone gets everything.`,
	during: `${TOO_BIG} Slides deleted in the session still count, so end it, make the deck smaller and start again.`,
};

/** A letter is at most 3 bytes, so a common deck is never measured. */
export const overLimit = (text: string) => text.length * 3 > MAX_DECK_BYTES && new TextEncoder().encode(text).length > MAX_DECK_BYTES;
