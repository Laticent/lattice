// DIAGNOSTIC ONLY (diag/first-render-repeat, never merged): what studio-probe's setDeck does to the phone pane.
// biome-ignore lint/correctness/noUnusedVariables: called through WebDriver
async function latticeRepeatA() {
	const visible = (el) => !!el && !el.closest('[inert]') && el.getClientRects().length > 0;
	const button = (label) => [...document.querySelectorAll(`button[aria-label="${label}"]`)].find(visible);
	const t0 = Date.now();
	while (!window.__latticeRenderMetrics && Date.now() - t0 < 150000) await new Promise((r) => setTimeout(r, 100));
	await latticeShowDeckEditor();
	if (innerWidth <= 699) {
		let tapped = 0;
		const t1 = Date.now();
		while (button('Preview')?.getAttribute('aria-pressed') !== 'true' && Date.now() - t1 < 30000) {
			if (Date.now() - tapped > 2000) { tapped = Date.now(); button('Preview')?.click(); }
			await new Promise((r) => setTimeout(r, 50));
		}
	}
	return { ok: true, steps: [], pane: localStorage.getItem('lattice-studio-phone-pane') };
}
