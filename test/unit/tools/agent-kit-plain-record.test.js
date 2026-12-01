/**
 * Every kit file that teaches the slide record keeps its name when a reader strips HTML comments
 * (#3736). Markdown previews, chat uploads, RAG loaders and copy from a rendered page delete
 * `<!-- … -->`; a raw strip deletes fenced ones too, so it removes everything a preview hides and
 * more, and one strip check covers both. Measured before the fix: 142 of the 164 files that teach
 * `@meta{…}` kept no mention of it.
 *
 * The kit is built in memory from the generator (about 0.6 s), not read from a built dist/, so the
 * test passes or fails on the code alone (HARD RULE #32).
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..', '..');
const kit = () => import(path.join(ROOT, 'tools', 'build-agent-kit.mjs'));

/** The hand-written sources the kit copies or sits beside. */
const SOURCES = [
	...fs.readdirSync(path.join(ROOT, 'design', 'skills')).filter((f) => f.endsWith('.md')).map((f) => `design/skills/${f}`),
	'AGENTS.md',
];

const teaches = (text) => text.includes('@meta{');

test('every kit file that teaches the record keeps @meta{layout= after a comment strip', async () => {
	const { buildKit, stripComments } = await kit();
	const files = await buildKit();
	const lost = [];
	let taught = 0;
	for (const [name, body] of files) {
		if (!name.endsWith('.md')) continue;
		const text = body.toString('utf8');
		if (!teaches(text)) continue;
		taught++;
		if (!stripComments(text).includes('@meta{layout=')) lost.push(name);
	}
	assert.ok(taught > 100, `expected the kit to teach the record in over 100 files, found ${taught}`);
	assert.deepEqual(lost, [], `${lost.length} kit files lose the record when comments are stripped`);
});

test('the hand-written skills and AGENTS.md keep @meta{layout= after a comment strip', async () => {
	const { stripComments } = await kit();
	const lost = SOURCES.filter((f) => {
		const text = fs.readFileSync(path.join(ROOT, f), 'utf8');
		return teaches(text) && !stripComments(text).includes('@meta{layout=');
	});
	assert.deepEqual(lost, []);
});

test('withPlainRecord places the line by shape and leaves a file that already names it', async () => {
	const { withPlainRecord } = await kit();
	const fenced = '```md\n<!-- @meta{layout=title} -->\n```\n';
	assert.match(withPlainRecord(`# agenda\n\n${fenced}`), /^# agenda\n\nEach slide opens with its record, `@meta\{layout=NAME\}`/);
	// A skill: after its H1, so a loader that drops the front matter still opens the body on it.
	assert.match(withPlainRecord(`---\nname: deck\n---\n# Skill\n${fenced}`), /^---\nname: deck\n---\n# Skill\n\nEach slide opens/);
	assert.match(withPlainRecord(`---\nname: deck\n---\n${fenced}`), /^---\nname: deck\n---\n\nEach slide opens/);
	// A deck takes a YAML comment, which no slide renders, and a CRLF fence is still a fence (#1349).
	assert.match(withPlainRecord('---\r\ntheme: indaco\r\n---\r\n<!-- @meta{layout=title} -->\r\n# Hi\r\n'), /^---\r\n# Each slide opens with its record, @meta\{layout=NAME\}, written inside an HTML comment\.\ntheme: indaco/);
	assert.match(withPlainRecord(`You author decks.\n\n${fenced}`), /^You author decks\.\n\nEach slide opens/);
	const named = `# x\n\nWrite \`@meta{layout=NAME}\`.\n${fenced}`;
	assert.equal(withPlainRecord(named), named);
	assert.equal(withPlainRecord('# no record here\n'), '# no record here\n');
});

test('the kit map applies the line as a file is set, so later budgets and READMEs read the shipped bytes', async () => {
	const { buildKit } = await kit();
	const files = await buildKit();
	const readme = files.get('README.md').toString('utf8');
	const { encode } = require('gpt-tokenizer/encoding/o200k_base');
	const start = encode(files.get('start.md').toString('utf8')).length;
	assert.ok(readme.includes(`(${start} tokens)`), `README.md quotes start.md at ${start} tokens, the size it ships at`);
});

test('a file derived from others carries the line at most once, and no plugin summary is the line', async () => {
	const { buildKit } = await kit();
	const files = await buildKit();
	const line = 'Each slide opens with its record';
	for (const [name, body] of files) {
		if (!name.endsWith('.md')) continue;
		const n = body.toString('utf8').split(line).length - 1;
		assert.ok(n <= 1, `${name} carries the record line ${n} times`);
	}
	const plugins = files.get('layouts.md').toString('utf8').split('\n').filter((l) => l.startsWith('- [`') && l.includes('](./plugins/'));
	assert.ok(plugins.length > 10, `expected over 10 plugin rows in layouts.md, found ${plugins.length}`);
	for (const row of plugins) assert.ok(!row.includes(line), `layouts.md plugin row is the record line: ${row}`);
});

test('every example deck has a byte-identical .txt twin that keeps its records through a preview', async () => {
	const { buildKit, stripComments } = await kit();
	const files = await buildKit();
	// A Markdown preview (GitHub, VS Code) renders front matter as data or not at all, so a YAML
	// comment does not survive it, and it hides every HTML comment. Model that on the .md deck:
	// it loses the record, which is why the twin exists.
	const preview = (text) => stripComments(text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, ''));
	const decks = [...files.keys()].filter((n) => n.startsWith('examples/') && n.endsWith('.md'));
	assert.equal(decks.length, 5);
	for (const deck of decks) {
		const twin = files.get(deck.replace(/\.md$/, '.txt'));
		assert.ok(twin, `${deck} has no .txt twin`);
		assert.ok(twin.equals(files.get(deck)), `${deck}'s .txt twin is not byte-identical`);
		assert.ok(twin.toString('utf8').includes('<!-- @meta{layout='), `${deck}'s twin shows the record as written`);
		assert.ok(!preview(files.get(deck).toString('utf8')).includes('@meta{layout='), `${deck} previewed: the case the twin covers`);
	}
});

test('stripComments removes a comment a single pass would splice back together', async () => {
	const { stripComments } = await kit();
	assert.equal(stripComments('a<!-<!-- x -->- y -->b'), 'ab');
});
