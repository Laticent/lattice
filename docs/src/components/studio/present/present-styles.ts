import { SMOKE_CSS } from './smoke.js';
import { STAGE_CHROME_CSS } from './stage-chrome.js';

/**
 * Present's two sheets in THIS document: the audience chrome's and the smoked glass. The Stage bakes the identical
 * strings into its own (buildStageDoc), which is what lets one PresentCaption and one PresentRail render correctly in
 * either.
 *
 * ONE ELEMENT, PUT IN THE PAGE ONCE AND LEFT THERE. Present used to render the sheets, so each open added them and each
 * close took them away, and the browser restyled every element of the Studio both times: `smoke.js` matches a bare
 * attribute, which the browser cannot narrow to the elements it could change (65-75 ms at 4x CPU;
 * engineering/decisions/2026-12-27-studio-open-freezes.md). It arrives with Present's code, which the Studio fetches
 * when idle, so no open pays for it.
 *
 * At the end of `<body>`, after every sheet in `<head>`, where they cascaded before. `textContent`, never `innerHTML`:
 * the text is a module constant, and a `</style>` a later edit let in would stay text (HARD RULE #22).
 */
let sheet: HTMLStyleElement | null = null;

export function ensurePresentStyles(): void {
	if (typeof document === 'undefined' || !document.body || sheet?.isConnected) return;
	sheet = document.createElement('style');
	sheet.dataset.presentCss = '';
	sheet.textContent = `${STAGE_CHROME_CSS}\n${SMOKE_CSS}`;
	document.body.append(sheet);
}
