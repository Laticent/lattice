// Which copy of Feybon is this? The page carries the answer in one tag, `<meta name="feybon-build">`:
// the engine's version, the commit the page was built from, and that commit's date (UTC).
//
// WHY A COMMIT TOO: the test address is published from `main` many times a day, and every one of those
// builds carries the same version number. Only the commit tells two of them apart.
//
// WHY A TAG IN THE PAGE: it is the running page's own, so an old page opened offline names itself and
// not what the server has now. And a commit written into a script would rename that script, and every
// script that imports it, on each publish, so a returning visitor would download them all again.
//
// No imports: studio.astro runs `buildContent` at build time and Settings runs the rest in the browser.

export const BUILD_META = 'feybon-build';

/** @typedef {{ version: string, commit: string, date: string, changed: boolean }} RunningBuild `commit` and `date` are '' when the build had no git history to ask; `changed` when the files were not exactly that commit's. */

/** The tag's content. PURE.
 *  @param {RunningBuild} b */
export const buildContent = ({ version, commit, date, changed }) => [version, commit, date, changed && 'changed'].filter(Boolean).join(' ');

/** The tag's content read back, or null for anything that is not one. PURE.
 *  @param {string | null | undefined} content
 *  @returns {RunningBuild | null} */
export function parseBuild(content) {
	const m = /^(\d+\.\d+\.\d+\S*)(?: ([0-9a-f]{7,40}) (\d{4}-\d{2}-\d{2})( changed)?)?$/.exec(content ?? '');
	return m && { version: m[1], commit: m[2] ?? '', date: m[3] ?? '', changed: Boolean(m[4]) };
}

/** The copy this page is, or null on a page without the tag. */
export const runningBuild = () => parseBuild(document.querySelector(`meta[name="${BUILD_META}"]`)?.getAttribute('content'));

/** Is this the test address's copy? docs/scripts/stage-studio-origin.mjs adds `+test` to its version. PURE.
 *  @param {RunningBuild} b */
export const isTestBuild = ({ version }) => version.endsWith('+test');

/** "Build 96eab81, January 1, 2027". The date is read in UTC, so everyone quotes the same one. PURE.
 *  @param {RunningBuild} b */
export function buildLine({ commit, date, changed }) {
	if (!commit) return 'A development copy, with no build number.';
	const day = new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { dateStyle: 'long', timeZone: 'UTC' });
	return `Build ${commit}, ${day}${changed ? ', with local changes' : ''}`;
}
