/** Numbers from 0 to 1, the same ones each run (mulberry32). */
export function random(seed: number) {
	return () => {
		seed = (seed + 0x6d2b79f5) | 0;
		let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
		return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
	};
}
/** Whole numbers below `n`, the same ones each run. */
export function seeded(seed: number) {
	const next = random(seed);
	return (n: number) => (next() * 4294967296) % n;
}
