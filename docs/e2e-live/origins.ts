import { STUDIO_ORIGIN } from '../src/lib/studio-home.mjs';

// The two origins the live check reads. The Studio lives only on its own origin; feybon.com serves the site and no
// Studio (src/lib/studio-home.mjs). A hand run can point either one elsewhere.
// LIVE_URL: the site (default https://feybon.com). LIVE_STUDIO_URL: the Studio (default https://feybon.studio).
export const LIVE_URL = (process.env.LIVE_URL || 'https://feybon.com').replace(/\/$/, '');
export const LIVE_STUDIO_URL = (process.env.LIVE_STUDIO_URL || STUDIO_ORIGIN).replace(/\/$/, '');
