import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { fileUnderLib } from './lib/bake-harness.mjs';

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
