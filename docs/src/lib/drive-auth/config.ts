/**
 * The Google OAuth client the Studio signs in with (design §4.3): the owner's "Web application" client,
 * given 2026-12-11. A client ID is public by design: Google Identity Services puts it in every request, so it
 * is no secret and belongs in the bundle. The client SECRET never enters this repository (design §4.3, HARD
 * RULE #24's logic).
 *
 * Its Authorized JavaScript origins should be https://feybon.studio (the Studio's home), https://feybon.com and
 * http://localhost:4321 (design §4.3);
 * Google refuses any other origin with `origin_mismatch`, so previews cannot sign in.
 */
export const GOOGLE_CLIENT_ID = '859215269273-lpdp7gstogrpegodj09p4skpttee68hq.apps.googleusercontent.com';
