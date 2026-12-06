const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { EXCLUDE_MIRRORS } = require('../../helpers/generated-mirrors.js');

const ROOT = path.join(__dirname, '..', '..', '..');

/**
 * Laticent is the company; the desktop app is Lattice Studio Desktop (the owner, 2026-12-06,
 * engineering/decisions/2026-12-06-brand-names.md). About ten live files, the home page footer
 * among them, called the desktop app "Laticent".
 *
 * This test fails when a tracked text file calls Laticent the desktop app. Dated decision notes
 * and changelogs keep their history, so they are skipped, as is the generated backlog mirror.
 */
const CLAIMS = [
	/Laticent(?:<\/[a-z]+>)?,? (?:the |a )?desktop/i,
	/Laticent desktop/i,
	/\*\*Laticent\*\* is the editor/i,
	/Laticent waitlist/i,
	/Laticent (?:wrapper|app)\b/i,
	/and the desktop app \(under development\)/i,
];
const SKIP = ['engineering/decisions/', 'changelog/', 'CHANGELOG.md'];
const SELF = 'test/unit/tools/brand-names.test.js';

/** Every line of `text` that calls Laticent the desktop app, as `file:line: text`. */
function findClaims(file, text) {
	const hits = [];
	text.split('\n').forEach((line, i) => {
		if (CLAIMS.some((re) => re.test(line))) hits.push(`${file}:${i + 1}: ${line.trim()}`);
	});
	return hits;
}

test('the claim patterns catch each wording the docs used, and pass the company', () => {
	for (const bad of [
		'Get an email when <span className="x">Laticent</span>, the desktop app,',
		'The Laticent desktop app (Tauri, not built yet) will live',
		"head: 'Laticent desktop',",
		'- **From a desktop app.** **Laticent** is the editor application',
		'the developer door, the Laticent waitlist.',
		'// Laticent wrapper, which calls this and is not in this tree',
		'  it, and the desktop app (under development) that wraps the Lattice engine',
	])
		assert.equal(findClaims('f', bad).length, 1, bad);
	for (const good of [
		'Designed by humans. Refined with Claude. · Part of Laticent · AGPL-3.0-licensed',
		'Copyright 2026 Sharmarke Aden, doing business as Laticent.',
		'Get an email when Lattice Studio Desktop ships.',
		'**Laticent** — the company that makes it.',
	])
		assert.deepEqual(findClaims('f', good), [], good);
});

test('no live file calls Laticent the desktop app', () => {
	const files = execFileSync('git', ['ls-files', '*.md', '*.mdx', '*.astro', '*.tsx', '*.ts', '*.css', '*.js', '*.mjs', '*.cjs', '*.json', ...EXCLUDE_MIRRORS], {
		cwd: ROOT,
		encoding: 'utf8',
	})
		.split('\n')
		.filter((f) => f && f !== SELF && !SKIP.some((s) => f.startsWith(s)));
	const hits = [];
	for (const f of files) {
		const full = path.join(ROOT, f);
		if (fs.existsSync(full)) hits.push(...findClaims(f, fs.readFileSync(full, 'utf8')));
	}
	assert.deepEqual(
		hits,
		[],
		`Laticent is the company; the desktop app is Lattice Studio Desktop (engineering/decisions/2026-12-06-brand-names.md). Fix these lines:\n${hits.join('\n')}`,
	);
});
