import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildCommit } from './build-commit.mjs';
import { BUILD_META, buildContent, buildLine, parseBuild, runningBuild } from './running-build.mjs';

// Node's own `require`, so the helper's removal of a hook's GIT_DIR reaches `process.env` here.
const { scratchRepo } = createRequire(import.meta.url)('../../../test/helpers/scratch-git.js');

describe('the build tag', () => {
	it.each([
		{ version: '1.0.0', commit: '96eab81', date: '2027-01-01', changed: false },
		{ version: '1.0.0-rc.2', commit: '96eab81', date: '2027-01-01', changed: true },
		{ version: '1.0.0-rc.2', commit: '', date: '', changed: false },
	])('reads back what the page wrote: %j', (build) => {
		expect(parseBuild(buildContent(build))).toEqual(build);
	});

	it.each([null, undefined, '', 'undefined', '1.0', '1.0.0 96eab81', '1.0.0 xyz 2027-01-01'])('is null for %j, never a guess', (content) => {
		expect(parseBuild(content)).toBeNull();
	});

	it('says the build in words, with the same date in every time zone', () => {
		expect(buildLine({ version: '1.0.0', commit: '96eab81', date: '2027-01-01', changed: false })).toBe('Build 96eab81, January 1, 2027');
		expect(buildLine({ version: '1.0.0', commit: '96eab81', date: '2027-01-01', changed: true })).toBe('Build 96eab81, January 1, 2027, with local changes');
		expect(buildLine({ version: '1.0.0', commit: '', date: '', changed: false })).toBe('A development copy, with no build number.');
	});
});

describe('runningBuild', () => {
	afterEach(() => { document.head.querySelector(`meta[name="${BUILD_META}"]`)?.remove(); });

	it('reads the running page, and is null without the tag', () => {
		expect(runningBuild()).toBeNull();
		const meta = document.createElement('meta');
		meta.name = BUILD_META;
		meta.content = '1.0.0 96eab81 2027-01-01';
		document.head.append(meta);
		expect(runningBuild()).toEqual({ version: '1.0.0', commit: '96eab81', date: '2027-01-01', changed: false });
	});
});

describe('buildCommit', () => {
	const dirs: string[] = [];
	const folder = () => { const d = mkdtempSync(join(tmpdir(), 'build-commit-')); dirs.push(d); return d; };
	afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

	it("is the checked-out commit and its own date in UTC, and says when the files differ from it", () => {
		const { dir: repo, git } = scratchRepo('build-commit-', { env: { GIT_COMMITTER_DATE: '2026-12-31T20:00:00-05:00' } });
		mkdirSync(join(repo, 'desktop'));
		for (const f of ['a.txt', 'desktop/package.json']) writeFileSync(join(repo, f), 'one');
		git('add', '.');
		git('commit', '-q', '-m', 'one');
		const clean = { commit: git('rev-parse', 'HEAD').slice(0, 7), date: '2027-01-01', changed: false };
		expect(buildCommit(repo)).toEqual(clean);
		writeFileSync(join(repo, 'made-by-a-build.txt'), 'x');
		writeFileSync(join(repo, 'desktop/package.json'), 'the release version');
		expect(buildCommit(repo)).toEqual(clean);
		writeFileSync(join(repo, 'a.txt'), 'two');
		expect(buildCommit(repo)).toEqual({ ...clean, changed: true });
	});

	it('is empty in a folder with no git history', () => {
		expect(buildCommit(folder())).toEqual({ commit: '', date: '', changed: false });
	});
});
