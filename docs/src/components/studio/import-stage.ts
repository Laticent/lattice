// Where a deck import has got to, on `<html data-deck-import-stages>`: the last few stages, each with the ms since the
// import started. Nothing in the app reads it. It is there so a device probe that sees an import never finish can say
// which step it stopped at (the iOS present-memory probe's 4K re-import, which stalls on iPhone only and nowhere else
// it was tried: #4296's 🧪 hand-off). Cheap by design: one attribute write per stage, at most 16 entries kept.
let started = 0;
const KEEP = 16;

/** Start a new import's record. */
export function importStageStart(): void {
	started = performance.now();
	document.documentElement.dataset.deckImportStages = '';
	importStage('start');
}

/** Record that the import reached `stage`. Safe outside a browser (does nothing without a document). */
export function importStage(stage: string): void {
	if (typeof document === 'undefined') return;
	const el = document.documentElement;
	const ms = Math.round(performance.now() - started);
	const list = (el.dataset.deckImportStages || '').split(' ').filter(Boolean);
	list.push(`${stage}@${ms}`);
	el.dataset.deckImportStages = list.slice(-KEEP).join(' ');
}
