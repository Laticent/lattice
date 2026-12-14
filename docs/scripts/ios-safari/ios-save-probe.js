/**
 * THE iOS SAVE PROBE (PROBE=ios-save, #4158), run INSIDE the Studio by WebDriver (run.mjs) on Mobile Safari in the iOS
 * Simulator. It checks the iOS save path on the one engine Playwright cannot drive as itself: download.js hands the file
 * to download-ios.js (loaded only on iOS), which waits behind a "Save" notice whose state lives in download-pending.js,
 * and the Save tap opens the real share sheet with ONE named File and no title. docs/e2e/export-filenames.spec.ts checks
 * the same on Linux WebKit with `navigator.share` stubbed; here `navigator.share` stays Safari's own, wrapped only to
 * record what it was handed and how it answered, so the native sheet really opens (run.mjs screenshots the device).
 *
 * run.mjs drives the taps with WebDriver ELEMENT clicks, which Safari counts as real user gestures: Share, PDF,
 * Download PDF, then Save. These functions find each element, install the recorder, and read the state.
 * Plain browser JS on purpose: WebDriver's execute-script sends source text.
 */

const iosSaveText = (el) => (el?.textContent || '').replace(/\s+/g, ' ').trim();

/** The element the next tap goes to: `share`, `pdf`, `download` or `save`. Null until it is on screen. */
function latticeIosSaveElement(kind) {
	// Only a button a finger can reach: on screen, drawn, and not inside an inert or hidden subtree (the phone keeps some
	// toolbar controls in the DOM, hidden, and Safari refuses a WebDriver click on those as "not interactable").
	const reachable = (b) => {
		const r = b.getBoundingClientRect();
		const cs = getComputedStyle(b);
		return r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth && cs.visibility !== 'hidden' && cs.pointerEvents !== 'none' && !b.closest('[inert],[aria-hidden="true"]');
	};
	const buttons = (root) => [...(root || document).querySelectorAll('button')].filter(reachable);
	if (kind === 'share') return buttons().find((b) => b.getAttribute('aria-label') === 'Share' || iosSaveText(b) === 'Share') || null;
	if (kind === 'pdf') return buttons().find((b) => /^PDF\b/.test(iosSaveText(b))) || null;
	if (kind === 'download') return buttons().find((b) => /^Download PDF/.test(iosSaveText(b)) && !b.disabled) || null;
	if (kind === 'save') {
		const toaster = document.querySelector('[data-sonner-toaster]');
		return buttons(toaster).find((b) => iosSaveText(b) === 'Save') || null;
	}
	return null;
}

/** Install the recorder: every `navigator.share` call is kept (file names, data keys, whether the tap still counted)
 *  and passed on to Safari's own share, whose answer is kept too. */
// biome-ignore lint/correctness/noUnusedVariables: a global for WebDriver's execute-script
async function latticeIosSaveSetup() {
	const steps = [];
	const step = (name, pass, detail) => steps.push({ name, pass: !!pass, detail });
	const t0 = Date.now();
	while (!latticeIosSaveElement('share')) {
		if (Date.now() - t0 > 120000) {
			step('the Studio shows its Share button', false, 'not within 120 s');
			return { ok: false, error: 'no Share button', steps, ua: navigator.userAgent, width: innerWidth };
		}
		await new Promise((r) => setTimeout(r, 250));
	}
	step('the Studio shows its Share button', true);
	const share0 = navigator.share?.bind(navigator);
	const probeFile = new File(['x'], 'probe.pdf', { type: 'application/pdf' });
	const canShareFiles = !!navigator.canShare?.({ files: [probeFile] });
	step('Safari can share a PDF file (navigator.canShare)', canShareFiles, String(canShareFiles));
	window.__iosSave = { calls: [], answers: [] };
	if (share0) {
		navigator.share = (data) => {
			const at = window.__iosSave.calls.length;
			window.__iosSave.calls.push({
				names: (data?.files || []).map((f) => f.name),
				types: (data?.files || []).map((f) => f.type),
				sizes: (data?.files || []).map((f) => f.size),
				keys: Object.keys(data || {}),
				activation: !!navigator.userActivation?.isActive,
			});
			window.__iosSave.answers[at] = 'pending (the sheet is open)';
			return share0(data).then(
				(v) => {
					window.__iosSave.answers[at] = 'resolved';
					return v;
				},
				(e) => {
					window.__iosSave.answers[at] = `rejected: ${e?.name || e}`;
					throw e;
				},
			);
		};
	}
	step('the share recorder is in place', !!share0, share0 ? '' : 'navigator.share is missing');
	return { ok: !!share0 && canShareFiles, error: share0 ? (canShareFiles ? undefined : 'canShare refuses a PDF') : 'no navigator.share', steps, ua: navigator.userAgent, width: innerWidth };
}

/** What a finger could reach now, for a failed tap's report: each reachable button's text or label, and the open sheets. */
// biome-ignore lint/correctness/noUnusedVariables: a global for WebDriver's execute-script
function latticeIosSaveScreen() {
	const reach = [...document.querySelectorAll('button')].filter((b) => {
		const r = b.getBoundingClientRect();
		return r.width > 0 && r.height > 0 && r.top < innerHeight && r.bottom > 0 && !b.closest('[inert],[aria-hidden="true"]');
	});
	const label = (b) => (b.getAttribute('aria-label') || iosSaveText(b)).slice(0, 40);
	const dialogs = [...document.querySelectorAll('[role="dialog"]')].map((d) => `${d.getAttribute('aria-label') || d.getAttribute('data-state') || '?'}:${Math.round(d.getBoundingClientRect().width)}`);
	return `buttons: ${reach.map(label).join(' | ')} ; dialogs: ${dialogs.join(', ') || 'none'}`;
}

/** What the page shows and what Safari was handed, now. */
// biome-ignore lint/correctness/noUnusedVariables: a global for WebDriver's execute-script
function latticeIosSaveState() {
	const toasts = [...document.querySelectorAll('[data-sonner-toast]')].map((t) => iosSaveText(t));
	return { toasts, saveShown: !!latticeIosSaveElement('save'), calls: window.__iosSave?.calls || [], answers: window.__iosSave?.answers || [] };
}
