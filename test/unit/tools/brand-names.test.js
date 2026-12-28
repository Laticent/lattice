const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { scratchRepo } = require('../../helpers/scratch-git.js');

const ROOT = path.join(__dirname, '..', '..', '..');
const load = () => import('../../../tools/rename-feybon-gate.mjs');

/**
 * The brand gate (tools/rename-feybon-gate.mjs, run by build:check). Two checks:
 *
 * 1. Laticent is the company; the desktop app has its own name (the owner, 2026-12-06,
 *    engineering/decisions/2026-12-06-brand-names.md). About ten live files, the home page footer among them, once
 *    called the desktop app "Laticent". Blocking.
 * 2. No old product name outside the rename's allowlist (#4223). Report-only until the rename's S7.
 *
 * The old name is built at run time below, so the second check's fixtures hold no literal of it.
 */
const OLD = ['l', 'attice'].join('');
const LAT = ['l', 'at'].join('');
const Old = OLD[0].toUpperCase() + OLD.slice(1);

test('the claim patterns catch each wording the docs used, and pass the company', async () => {
	const { findClaims } = await load();
	for (const bad of [
		'Get an email when <span className="x">Laticent</span>, the desktop app,',
		'The Laticent desktop app (Tauri, not built yet) will live',
		"head: 'Laticent desktop',",
		'- **From a desktop app.** **Laticent** is the editor application',
		'the developer door, the Laticent waitlist.',
		'// Laticent wrapper, which calls this and is not in this tree',
		`  it, and the desktop app (under development) that wraps the ${Old} engine`,
	])
		assert.equal(findClaims('f', bad).length, 1, bad);
	for (const good of [
		'Designed by humans. Refined with Claude. · Part of Laticent · AGPL-3.0-licensed',
		'Copyright 2026 Sharmarke Aden, doing business as Laticent.',
		`Get an email when ${Old} Studio Desktop ships.`,
		'**Laticent** — the company that makes it.',
	])
		assert.deepEqual(findClaims('f', good), [], good);
});

test('no live file calls Laticent the desktop app', async () => {
	const { gate } = await load();
	const { claims } = gate(ROOT);
	assert.deepEqual(claims, [], `Laticent is the company; the desktop app has its own name (engineering/decisions/2026-12-06-brand-names.md). Fix these lines:\n${claims.join('\n')}`);
});

/** A scratch git tree holding `files`, staged, so the gate reads it as it reads the repo (test/helpers/scratch-git.js). */
function tree(files) {
	const repo = scratchRepo('brand-gate-');
	for (const [rel, text] of Object.entries(files)) {
		fs.mkdirSync(path.dirname(path.join(repo.dir, rel)), { recursive: true });
		fs.writeFileSync(path.join(repo.dir, rel), text);
	}
	repo.git('add', '-A');
	return repo.dir;
}

test('the old-name check passes a clean tree, and the names the public move retired now fail, escaped or not', async () => {
	const { gate } = await load();
	const dir = tree({
		'a.md': 'Feybon, fey-pane, flat-top, latitude. github.com/Laticent/feybon, https://feybon.com/, --project-name=feybon-docs\n',
		'b.md': `github.com/Laticent/${OLD}\nhttps://${OLD}.style/\n--project-name=${OLD}-docs\n/home/user/${OLD}\n`,
		'c.js': `new RegExp(\`'self' https://${OLD}\\\\.style(?: |;|$)\`); referer = 'https://${OLD}.dev'\n`,
	});
	try {
		const { claims, oldNames, oldPaths, bareNpx } = gate(dir);
		assert.deepEqual({ claims, oldPaths, bareNpx }, { claims: [], oldPaths: [], bareNpx: [] });
		assert.deepEqual(
			oldNames.map((l) => l.split(': ')[0]),
			['b.md:1', 'b.md:2', 'b.md:3', 'b.md:4', 'c.js:1'],
			'the repository, the domain, the Pages project, the clone path and the .dev domain are no longer allowed',
		);
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
});

test('failing arm: one added old-name line, one old prefix and one old path are each reported', async () => {
	const { gate, main } = await load();
	const dir = tree({
		'clean.md': 'Feybon\n',
		'added.md': `ok\nnow ${Old} renders it\n`,
		'b.css': `.${LAT}-pane { }\n`,
		'c.js': `ok\nif (/\\b${LAT}-x/.test(t) || t === '${LAT.toUpperCase()}-PANE') go();\n`,
		'd.js': `#${LAT}t-rail { }\nok\nwindow.__${LAT}LinkOpen = 1;\n`,
		[`assets/${OLD}-x.txt`]: 'ok\n',
		'pkg.md': `npm i @laticent/${OLD}\n`,
		'e.js': `fetch('https://${OLD}.devices/x')\n`,
		'f.md': `npm i @slidewright/${OLD}\nok, github.com/SlideWright/${OLD}\na deck titled "Welcome to ${Old.slice(0, 5)}…"\n`,
		[`notes/3142-${LAT}t-npx-alias.md`]: 'ok\n',
	});
	try {
		const { oldNames, oldPaths } = gate(dir);
		assert.deepEqual(
			oldNames.map((l) => l.split(': ')[0]),
			['added.md:2', 'b.css:1', 'c.js:2', 'd.js:1', 'd.js:3', 'e.js:1', 'f.md:1', 'f.md:2', 'f.md:3', 'pkg.md:1'],
			'the old package name and the earlier owner\'s repository URL are both reported',
		);
		assert.deepEqual(oldPaths, [`assets/${OLD}-x.txt`, `notes/3142-${LAT}t-npx-alias.md`]);
		const log = console.log;
		console.log = () => {};
		try {
			assert.equal(main(['--root', dir]), 1, 'an old name fails the gate (blocking since S7)');
		} finally {
			console.log = log;
		}
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
});

test('the gate holds no literal of the old name', () => {
	assert.doesNotMatch(fs.readFileSync(path.join(ROOT, 'tools/rename-feybon-gate.mjs'), 'utf8'), new RegExp(OLD, 'i'));
});

test('npx with the short bin blocks; npx with the scoped package or the unscoped `feybon` passes', async () => {
	const { gate, main } = await load();
	const dir = tree({
		'ok.md': 'Run `npx @laticent/feybon deck.md`, or `feybon deck.md` once installed; `fey` too.\n',
		// The unscoped `feybon` package is ours (packages/feybon-alias/), so its npx line passes.
		'ok2.md': 'ok\nRun `npx feybon deck.md`.\n',
		'bad2.md': 'npx fey\n',
		'bad3.js': "expect(md).toContain('npm i\\\\nnpx fey a.md');\n",
	});
	try {
		assert.deepEqual(
			gate(dir).bareNpx.map((l) => l.split(': ')[0]),
			['bad2.md:1', 'bad3.js:1'],
		);
		const err = console.error;
		const log = console.log;
		console.error = () => {};
		console.log = () => {};
		try {
			assert.equal(main(['--root', dir]), 1, 'blocking even while the old-name check is report-only');
		} finally {
			console.error = err;
			console.log = log;
		}
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
});
