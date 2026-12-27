// A RENDER WAITING FOR A PART OF THE PREVIEW RUNTIME (lib/runtime/parts/table.mjs) IS WORTH WAITING FOR ONLY WHILE IT IS
// THE NEWEST. Both preview hosts give each render an AbortSignal and abort it when a newer change arrives. The signal
// remembers, so a change that arrives while the render is still in the engine, before it waits at all, counts too.

/** Wait for `part`, or until `stale` aborts. True when the render is out of date and must draw nothing. */
export async function overtakenWhile(part: Promise<unknown>, stale: AbortSignal | undefined): Promise<boolean> {
	if (!stale) return part.then(() => false);
	if (stale.aborted) return true;
	let wake = () => {};
	const aborted = new Promise<void>((resolve) => (wake = resolve));
	stale.addEventListener('abort', wake, { once: true });
	await Promise.race([part, aborted]);
	stale.removeEventListener('abort', wake);
	return stale.aborted;
}
