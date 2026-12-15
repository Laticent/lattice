// open_feedback's kernel (use-case-layer.md §5.1): pure, no deck change. It turns the model's draft into what the popup
// starts from; whether the popup opens is the host's call, made on the person's own message (the guard in
// docs/src/lib/feedback-intent.ts), never on the model's word alone.

/** The longest draft the popup is handed: the manifest's bound, held here too for a host that skipped validation. */
export const MAX_PREFILL = 2000;

/**
 * @param {unknown} _model  No deck read: the popup is about the app, not the deck.
 * @param {{ summary: string }} args
 * @returns {{ ok: true, data: { prefill: string }, ops: [] } | { ok: false, code: 'EMPTY', message: string }}
 */
export default function openFeedback(_model, args) {
	const prefill = String(args?.summary ?? '').trim().slice(0, MAX_PREFILL);
	if (!prefill) return { ok: false, code: 'EMPTY', message: 'There is nothing to put in the popup: write a one-line summary of their feedback.' };
	return { ok: true, data: { prefill }, ops: [] };
}
