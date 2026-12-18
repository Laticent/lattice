import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { fileUnderLib } from './lib/bake-harness.mjs';
import { puppeteerCached } from './lib/chrome-path.mjs';

// The docs build must pass on Windows as well (the desktop app's Windows installers embed it;
// two failures on windows-2025 found while proving #4114).

describe('fileUnderLib: the bake harness finds lib/ files on every OS', () => {
	it('matches a forward-slash Vite id against a Windows lib path', () => {
		// Vite hands ids like this on Windows; `path.join` gives the backslash root.
		expect(fileUnderLib('D:/a/lattice/lattice/lib/core/front-matter-key.js', 'D:\\a\\lattice\\lattice\\lib', '\\')).toBe('D:/a/lattice/lattice/lib/core/front-matter-key.js');
		expect(fileUnderLib('D:/a/lattice/lattice/lib/core/x.js?v=3', 'D:\\a\\lattice\\lattice\\lib', '\\')).toBe('D:/a/lattice/lattice/lib/core/x.js');
	});
	it('matches on POSIX as before, and refuses what is outside lib/', () => {
		expect(fileUnderLib('/repo/lib/core/a.js', '/repo/lib', '/')).toBe('/repo/lib/core/a.js');
		expect(fileUnderLib('/repo/library/a.js', '/repo/lib', '/')).toBeNull();
		expect(fileUnderLib('D:/a/lattice/lattice/docs/src/x.js', 'D:\\a\\lattice\\lattice\\lib', '\\')).toBeNull();
	});
});

describe('docs/package.json scripts run under cmd.exe', () => {
	it('sets no variable inline (`VAR=1 cmd`), which cmd.exe, npm\'s Windows shell, refuses', () => {
		const pkg = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8'));
		const inline = Object.entries(pkg.scripts).filter(([, cmd]) => /(?:^|&&|;|\|\|)\s*[A-Za-z_][A-Za-z0-9_]*=\S*\s+\S/.test(cmd));
		expect(inline.map(([name]) => name)).toEqual([]);
	});
});

describe('chromePath finds the Chrome Puppeteer cached, through the engine resolver', () => {
	it('picks the newest cached build for this platform from a home folder', () => {
		const home = fs.mkdtempSync(path.join(os.tmpdir(), 'chrome-home-'));
		const layout = { linux: ['chrome-linux64', 'chrome'], darwin: ['chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'], win32: ['chrome-win64', 'chrome.exe'] }[process.platform];
		const plat = { linux: 'linux', darwin: 'mac_arm', win32: 'win64' }[process.platform];
		const make = (v) => {
			const p = path.join(home, '.cache', 'puppeteer', 'chrome', `${plat}-${v}`, ...layout);
			fs.mkdirSync(path.dirname(p), { recursive: true });
			fs.writeFileSync(p, '');
			return p;
		};
		make('120.0.6099.109');
		const newest = make('131.0.6778.85');
		make('99.0.4844.51');
		const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
		process.env.HOME = home;
		process.env.USERPROFILE = home;
		try {
			expect(puppeteerCached()).toBe(newest);
		} finally {
			process.env.HOME = saved.HOME;
			if (saved.USERPROFILE === undefined) delete process.env.USERPROFILE;
			else process.env.USERPROFILE = saved.USERPROFILE;
			fs.rmSync(home, { recursive: true, force: true });
		}
	});
});
