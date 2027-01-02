// What the panel and the session both know about a deck's size. Not in live-model.ts: the Studio loads that for everyone.

/** How much text a live session holds (#4874). A newcomer gets all of it in one message (Tavola's MAX_MESSAGE, 16 MB), with what
 *  Yjs keeps beside it. */
export const MAX_DECK_BYTES = 15 * 1024 * 1024;
/** The deck that is shared, or would be, is over what one message can carry. Making it smaller mends it: the members compare. */
export const DECK_TOO_BIG = { message: 'This deck is too big for a live session', description: "It's over 15 MB. New people may not be able to open it, and the others may not get your changes. Make the deck smaller and everyone gets everything." };

/** A letter is at most 3 bytes, so a common deck is never measured. */
export const overLimit = (text: string) => text.length * 3 > MAX_DECK_BYTES && new TextEncoder().encode(text).length > MAX_DECK_BYTES;
