/** Bytes as base64, in pieces: one `fromCharCode` call takes only about 124 KB in Chromium. */
export function b64(u: Uint8Array): string {
	let s = '';
	for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
	return btoa(s);
}
export const unb64 = (s: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
