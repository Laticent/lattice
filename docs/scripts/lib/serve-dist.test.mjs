// serveDist: a missing file is a 404, and any other read error is a 500 that names its code. A home bake that lost an
// engine chunk to a read error used to see a silent 404, which Chrome reports as `net::ERR_ABORTED` (PR #3904's build).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { serveDist } from './serve-dist.mjs';

let dir;
let server;
let origin;

beforeAll(async () => {
	dir = fs.mkdtempSync(path.join(os.tmpdir(), 'serve-dist-'));
	fs.writeFileSync(path.join(dir, 'chunk.js'), 'export const a = 1;\n');
	// A directory with a file's name: reading it fails with EISDIR, a read error that is not a missing file.
	fs.mkdirSync(path.join(dir, 'broken.js'));
	server = serveDist(dir, 0);
	await new Promise((resolve) => server.once('listening', resolve));
	origin = `http://127.0.0.1:${server.address().port}`;
});

afterAll(() => {
	server.close();
	fs.rmSync(dir, { recursive: true, force: true });
});

describe('serveDist', () => {
	it('serves a file with its type and the CORS header', async () => {
		const r = await fetch(`${origin}/chunk.js`);
		expect(r.status).toBe(200);
		expect(r.headers.get('content-type')).toBe('text/javascript');
		expect(r.headers.get('access-control-allow-origin')).toBe('*');
	});

	it('answers a missing file with 404', async () => {
		const r = await fetch(`${origin}/missing.js`);
		expect(r.status).toBe(404);
		expect(r.headers.get('x-serve-dist-error')).toBeNull();
	});

	it('answers a read error with 500 and its code, and says so on stderr', async () => {
		const err = vi.spyOn(console, 'error').mockImplementation(() => {});
		try {
			const r = await fetch(`${origin}/broken.js`);
			expect(r.status).toBe(500);
			expect(r.headers.get('x-serve-dist-error')).toBe('EISDIR');
			expect(await r.text()).toContain('EISDIR');
			expect(err).toHaveBeenCalledWith('serve-dist: /broken.js: EISDIR');
		} finally {
			err.mockRestore();
		}
	});

	it('answers a malformed escape with 400 and keeps serving', async () => {
		// decodeURIComponent throws on it; thrown in the request listener, that left the request unanswered.
		const bad = await fetch(`${origin}/%E0%A4%A`);
		expect(bad.status).toBe(400);
		expect((await fetch(`${origin}/chunk.js`)).status).toBe(200);
	});

	it('lets `first` set a header on a file, or answer in its place', async () => {
		const edited = serveDist(dir, 0, {
			first: (req, res) => {
				res.setHeader('cache-control', 'no-cache');
				if (req.url !== '/late.js') return false;
				res.writeHead(404).end('not yet');
				return true;
			},
		});
		await new Promise((resolve) => edited.once('listening', resolve));
		try {
			const at = `http://127.0.0.1:${edited.address().port}`;
			const file = await fetch(`${at}/chunk.js`);
			expect([file.status, file.headers.get('cache-control'), await file.text()]).toEqual([200, 'no-cache', 'export const a = 1;\n']);
			expect(await (await fetch(`${at}/late.js`)).text()).toBe('not yet');
		} finally {
			edited.close();
		}
	});
});
