import { MAX_IMAGE_EDGE } from '../media-import';

// What a photo in a live session may cost (#4901). Sender and receiver read the same numbers: a receiver refuses what a
// sender of this version never makes.

/** The long edge of the copy that travels: a slide shows at most about 1920 pixels. */
export const SENT_EDGE = MAX_IMAGE_EDGE;
/** The most bytes one copy has. A phone photo's copy is about 1.3 MB; only a large screenshot or a very busy picture gets near. */
export const MAX_SENT_BYTES = 4 * 1024 * 1024;
/** The most photos one person takes in a session, and the most bytes of them: what a `.feybon` may carry. */
export const MAX_SESSION_PHOTOS = 200;
export const MAX_SESSION_PHOTO_BYTES = 128 * 1024 * 1024;
