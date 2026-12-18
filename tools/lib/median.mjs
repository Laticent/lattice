/** The median of a list of numbers (the upper middle for an even count), or null for an empty list.
 *  Shared by the benches and spikes that report a median of repeated timings. */
export const median = (xs) => {
	const s = [...xs].sort((a, b) => a - b);
	return s.length ? s[Math.floor(s.length / 2)] : null;
};
