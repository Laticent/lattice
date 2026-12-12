// DIAGNOSTIC ONLY (diag/first-render-repeat, never merged): panes-probe.js's first wait, and the pane this page booted from.
// biome-ignore lint/correctness/noUnusedVariables: called through WebDriver
async function latticeRepeatB() {
	const booted = localStorage.getItem('lattice-studio-phone-pane');
	const frameDoc = () => { try { return document.querySelector('[aria-label="Live deck preview"] iframe.live')?.contentDocument; } catch { return null; } };
	const t0 = Date.now();
	while (Date.now() - t0 < 150000) {
		if (window.__latticeRenderMetrics?.latest?.() && frameDoc()?.querySelector('.lattice section')) return { ok: true, steps: [], ms: Date.now() - t0, booted };
		await new Promise((r) => setTimeout(r, 100));
	}
	const pressed = [...document.querySelectorAll('button[aria-label="Preview"]')].map((b) => b.getAttribute('aria-pressed')).join(',');
	return { ok: false, steps: [], error: `STALL: no first render in 150 s; booted pane ${booted}; Preview pressed ${pressed}; gate ${document.querySelector('[data-lattice-gate]')?.getAttribute('data-lattice-gate') ?? 'none'}`, booted };
}
