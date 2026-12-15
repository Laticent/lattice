// Feedback for the Lattice team, from the Studio chat (studio-watch PR6, owner 2026-12-15).
//
// The chat's door into the feedback popup (components/site/FeedbackSheet.tsx) is `/feedback`, typed by the person.
// It is handled here, on the device, and never reaches the model. The chat's `suggest_feedback` tool only tells the
// person to type it: nothing opens on the model's word (owner, 2026-12-15: an action starts with `/`, never a guess).

/** The window event that opens the feedback popup; `detail.prefill` seeds its text. */
export const OPEN_FEEDBACK_EVENT = 'lattice:open-feedback';

/** Open the feedback popup, with `prefill` in its text box. */
export function openFeedback(prefill = ''): void {
	if (typeof dispatchEvent !== 'function') return;
	dispatchEvent(new CustomEvent(OPEN_FEEDBACK_EVENT, { detail: { prefill } }));
}

/** `/feedback` or `/feedback <text>`: the text to prefill, or null when the message is not the command. */
export function feedbackCommand(message: string): { prefill: string } | null {
	const m = /^\s*\/feedback(?:\s+([\s\S]*))?$/i.exec(message);
	return m ? { prefill: (m[1] ?? '').trim() } : null;
}
