// suggest_feedback's kernel (use-case-layer.md §5.1): pure, no deck change. It turns the model's summary into the draft
// the person can bring to the feedback popup themselves: the host only points them to `/feedback`, and nothing opens on
// the model's word (owner, 2026-12-15: actions start with `/`, never a guess).

/** The longest draft carried: the manifest's bound, held here too for a host that skipped validation. */
export const MAX_PREFILL = 2000;

/**
 * @param {unknown} _model  No deck read: the popup is about the app, not the deck.
 * @param {{ summary: string }} args
 * @returns {{ ok: true, data: { prefill: string }, ops: [] } | { ok: false, code: 'EMPTY', message: string }}
 */
export default function suggestFeedback(_model, args) {
	const prefill = String(args?.summary ?? '').trim().slice(0, MAX_PREFILL);
	if (!prefill) return { ok: false, code: 'EMPTY', message: 'There is nothing to suggest: write a one-line summary of their feedback.' };
	return { ok: true, data: { prefill }, ops: [] };
}
