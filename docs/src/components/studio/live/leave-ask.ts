/** The question up while leaving a live session, and what each answer runs (StudioShell `mayLeave`). */
export type LeaveAsk = { q: { title: string; body: string; verb: string }; retry: () => void; cancel?: () => void };

// A caller that needs the result of an action that may first have to ask about leaving a live session (the chat's
// Create, which must not say "could not be created" while the question is still up). `mayLeave(retry, cancel)` is the
// Studio's: true when the caller may go on now; false when the question is up, and it later runs `retry` (yes) or
// `cancel` (no). This settles once: `run()`'s result on yes or straight away, null on no.
export function afterLeaveAsk<T>(mayLeave: (retry: () => void, cancel: () => void) => boolean, run: () => T | null): Promise<T | null> {
	return new Promise((resolve) => {
		if (mayLeave(() => resolve(run()), () => resolve(null))) resolve(run());
	});
}
