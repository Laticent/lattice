// A slide's place in a live deck: a key, and the slides stand in the order of their keys. There is always room for one more between two.

const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

/** `n` in the digits of a key. */
export const keyDigits = (n: number): string => (n < DIGITS.length ? '' : keyDigits(Math.floor(n / DIGITS.length))) + DIGITS[n % DIGITS.length];

/** The keys of the first `n` slides of a deck: short ones, with the same room between each two. */
export function firstKeys(n: number): string[] {
	let [width, all] = [1, DIGITS.length];
	for (; all < 10 * (n + 1); all *= DIGITS.length) width++;
	return Array.from({ length: n }, (_, i) => `${keyDigits(Math.floor(((i + 1) * all) / (n + 1))).padStart(width, DIGITS[0])}1`);
}

/** A key after `a` and before `b` (none: the end). `who` is in it, so two people who put a slide in one place at once get two keys. */
export function keyBetween(a: string, b: string | undefined, who: string): string {
	let key = '';
	let along = b !== undefined;
	for (let i = 0; ; i++) {
		const low = i < a.length ? DIGITS.indexOf(a[i]) : -1;
		const high = along && b && i < b.length ? DIGITS.indexOf(b[i]) : DIGITS.length;
		if (high - low > 1) return key + DIGITS[low + Math.ceil((high - low) / 2)] + who;
		const digit = low >= 0 ? a[i] : DIGITS[0];
		along &&= !!b && b[i] === digit;
		key += digit;
	}
}
