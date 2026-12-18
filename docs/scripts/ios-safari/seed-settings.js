// Seed the Studio settings a first visit lacks, before the island hydrates: the Craft posture (the full surface,
// as docs/e2e/studio-fixture.ts `gotoStudio` seeds it), and the Source editor, because every probe here drives the
// Markdown editor (`Deck source`) and the Studio opens in Compose since 2026-11-10 (2026-11-10-compose-first.md).
// A stored `editMode` wins, as in the fixture. Plain browser JS: Playwright passes it to addInitScript,
// run.mjs runs it through WebDriver on the Studio's origin before loading /studio/.
try {
	const k = 'lattice-studio-settings';
	const cur = JSON.parse(localStorage.getItem(k) || '{}');
	localStorage.setItem(k, JSON.stringify({ editMode: 'source', ...cur, posture: 'craft' }));
} catch {
	/* a blocked store: the Studio opens on its default posture, and the probe still finds the editor */
}
// Forget the phone's remembered pane, so each probe page boots by the rule (a deck with text opens on the preview), as
// every probe's first wait assumes. A phone reopens a deck on the pane it was left on (boot-pane.ts `readPhonePane`), and
// a preview that boots hidden owes no render until it is shown, so a page that inherits "edit" from the probe before it
// never paints: the box is there, with no frame, no sample and no gate, which is `followups.d/3368-p1`'s stall (reproduced
// on Playwright WebKit at iPhone size, 2026-12-12). The probes share one Safari session, so this is shared state (F7).
try {
	localStorage.removeItem('lattice-studio-phone-pane');
} catch {
	/* as above */
}
