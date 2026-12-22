// @vitest-environment node
// This file touches no DOM. Under the suite default it paid for a jsdom window it
// never used; see engineering/decisions/2026-09-20-dom-library-bakeoff.md.
import { createHash } from 'node:crypto';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { fallbackUtf8, sha256Hex } from './hash';

describe('sha256Hex — NIST vectors', () => {
	it('hashes the empty string', () => {
		expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
	});
	it('hashes "abc"', () => {
		expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
	});
	it('hashes a multi-block message (896 bits)', () => {
		expect(sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).toBe(
			'248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
		);
	});
	it('is deterministic and unicode-safe', () => {
		expect(sha256Hex('Revenue up 38% — café ☕')).toBe(sha256Hex('Revenue up 38% — café ☕'));
		expect(sha256Hex('a')).not.toBe(sha256Hex('b'));
	});
	it('encodes an astral pair as 4-byte UTF-8 (matches node:crypto)', () => {
		expect(sha256Hex('😀')).toBe('f0443a342c5ef54783a111b51ba56c938e474c32324d90c3a60c9c8e3a37e2d9');
	});
	it('does NOT collide a lone high surrogate with a doubled one (the maker-checker fix)', () => {
		// Before the fix, `\uD800` and `\uD800\uD800` hashed identically (a `++i`-past-NaN bug).
		expect(sha256Hex('\uD800')).not.toBe(sha256Hex('\uD800\uD800'));
		// A lone surrogate is treated as U+FFFD, so it equals the replacement char.
		expect(sha256Hex('\uD800')).toBe(sha256Hex('�'));
	});
});

describe('sha256Hex — the same digest as node:crypto on any string', () => {
	it('every length across the block and padding edges (0 to 300 bytes)', () => {
		for (let n = 0; n <= 300; n++) {
			const s = 'é'.repeat(n % 7) + 'x'.repeat(n);
			expect(sha256Hex(s), String(n)).toBe(createHash('sha256').update(s, 'utf8').digest('hex'));
		}
	});
	it('random strings, astral pairs and lone surrogates included (a lone one is U+FFFD in both)', () => {
		fc.assert(
			fc.property(fc.string({ unit: 'binary', maxLength: 400 }), (s) => sha256Hex(s) === createHash('sha256').update(s, 'utf8').digest('hex')),
			{ numRuns: 2000 },
		);
	});
	it('a long input after a short one, and a short after a long (the shared buffer holds no stale bytes)', () => {
		const long = 'deck '.repeat(20000);
		for (const s of ['a', long, 'b', long.slice(3), '']) expect(sha256Hex(s)).toBe(createHash('sha256').update(s, 'utf8').digest('hex'));
	});
});

describe('the fallback encoder writes the bytes the platform encoder writes', () => {
	it('random strings, lone surrogates included', () => {
		fc.assert(
			fc.property(fc.string({ unit: 'binary', maxLength: 300 }), (s) => Buffer.from(fallbackUtf8(s)).equals(Buffer.from(s, 'utf8'))),
			{ numRuns: 1000 },
		);
	});
});
