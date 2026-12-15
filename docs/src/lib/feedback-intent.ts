// Feedback for the Lattice team, from the Studio chat (studio-watch PR6, owner 2026-12-15).
//
// Two doors into the one feedback popup (components/site/FeedbackSheet.tsx):
//   - `/feedback` typed in the chat. Handled here, on the device: it never reaches the model.
//   - the chat's `open_feedback` tool, when the person's own message reads as feedback for US. Its guard lives in
//     feedback-guard.ts, which only the chat agent loads, so this module stays small in the Studio's boot bundle.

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
