/**
 * The agent kit's structure — the routing file, the four folders, and the
 * verbatim-copy guarantees.
 *
 * WHY IT EXISTS. The kit is the surface an outside LLM reads to author Feybon
 * artifacts, and its failure modes are all SILENT: an index that points at a
 * missing file, a copied skill that has drifted from the repo's own, a canon that
 * quietly stopped shipping. None of those break a build; they just make the kit
 * quietly wrong for its only audience.
 *
 * The kit has already shipped two dangling pointers — `layouts.pick.md`
 * routing readers to a `lib/layouts/...` path a kit consumer does not have,
 * and the shared `chart-family` contract that 8 chart docs reference being absent
 * — so the index/file agreement below is a regression test, not a hypothetical.
 */

const test = require('node:test');
const { spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..', '..');
const KIT = path.join(ROOT, 'dist', 'agent-kit');
const BOOTSTRAP = path.join(KIT, 'README.md');
const built = fs.existsSync(BOOTSTRAP);

const skip = built ? false : 'dist/agent-kit not built — run `npm run build`';

test('agent kit structure', { skip }, async (t) => {
	const text = fs.readFileSync(BOOTSTRAP, 'utf8');
	/**
	 * The LAYOUT INDEX, which is no longer the front door.
	 *
	 * The root README used to carry all 61 names; it now routes by DESTINATION
	 * (which product you are setting up) and hands the catalog to the picker. The
	 * two reachability checks below still matter exactly as much — an index that
	 * names a missing file costs a fetch and returns nothing — so they follow the
	 * list to where it lives rather than being deleted with the table.
	 */
	const indexText = fs.readFileSync(path.join(KIT, 'layouts', 'README.md'), 'utf8');

	await t.test('the four task folders exist and are non-empty', () => {
		for (const dir of ['authoring', 'layouts', 'skills', 'reference', 'review']) {
			const p = path.join(KIT, dir);
			assert.ok(fs.existsSync(p), `${dir}/ is missing from the kit`);
			assert.ok(
				fs.readdirSync(p).length > 0,
				`${dir}/ is empty — the kit is organized by task, and an empty folder is a task ` +
					'the kit claims to answer and does not.',
			);
		}
	});

	await t.test('the nightly skill scan has a target for every kit file', () => {
		// A renamed folder once stopped that scan for nine nights (tools/scan-skills.sh).
		const r = spawnSync('bash', [path.join(ROOT, 'tools', 'scan-skills.sh'), KIT, '--list'], { encoding: 'utf8' });
		assert.equal(r.status, 0, `the target list in tools/scan-skills.sh no longer matches the kit:\n${r.stderr}`);
	});

	await t.test('every layout the index names has a file', () => {
		const named = new Set();
		for (const line of indexText.split('\n')) {
			if (!/^- \*\*`/.test(line)) continue; // the per-layout bullet in each family
			const m = /^- \*\*`([a-z0-9-]+)`\*\*/.exec(line);
			if (m) named.add(m[1]);
		}
		assert.ok(named.size >= 50, `only ${named.size} layouts parsed out of the index`);
		const missing = [...named].filter(
			(n) => !fs.existsSync(path.join(KIT, 'layouts', `${n}.md`)),
		);
		assert.deepEqual(
			missing,
			[],
			'The index names layouts with no file in layouts/. An index that points at ' +
				'a missing file costs the agent a fetch and returns nothing.',
		);
	});

	await t.test('every layouts/ file is reachable from the index', () => {
		const onDisk = fs
			.readdirSync(path.join(KIT, 'layouts'))
			.filter((f) => f.endsWith('.md') && f !== '_index.md' && f !== 'README.md')
			.map((f) => f.replace(/\.md$/, ''));
		const unreferenced = onDisk.filter(
			(n) => !indexText.includes(`\`${n}\``) && !indexText.includes(`${n}.md`),
		);
		assert.deepEqual(
			unreferenced,
			[],
			'These layout files ship but nothing in the bootstrap points at them, so an agent ' +
				'reading the bootstrap never learns they exist.',
		);
	});

	await t.test('skills are byte-identical to the cli view of design/skills/', () => {
		// They are HAND-WRITTEN, not generated, so copying them creates a second
		// copy that can drift. Everything else in the kit is derived from a
		// generator and cannot. This is the pin that keeps the copy honest.
		const srcDir = path.join(ROOT, 'design', 'skills');
		const src = fs.readdirSync(srcDir).filter((f) => f.endsWith('.md')).sort();
		const kit = fs
			.readdirSync(path.join(KIT, 'skills'))
			.filter((f) => f.endsWith('.md') && f !== 'README.md')
			.sort();
		assert.deepEqual(
			kit,
			src.filter((f) => f !== 'README.md'),
			'the kit ships a different set of skills than design/skills/',
		);
		// The kit ships each skill's `cli` view: repo-only blocks stripped (lib/authoring/skill-surface.js).
		const { forSurface } = require('../../../lib/authoring/skill-surface.js');
		const { verbs } = JSON.parse(fs.readFileSync(path.join(srcDir, 'verbs.json'), 'utf8'));
		for (const f of src.filter((f) => f !== 'README.md')) {
			assert.equal(
				fs.readFileSync(path.join(KIT, 'skills', f), 'utf8'),
				forSurface(fs.readFileSync(path.join(srcDir, f), 'utf8'), verbs, 'cli', `design/skills/${f}`),
				`skills/${f} has drifted from design/skills/${f}. The kit ships its cli view; ` +
					'edit the source and rebuild rather than the copy.',
			);
		}
	});

	await t.test('every skill the index offers actually ships', () => {
		// This read the ROOT README, which names no skill file — so the loop body
		// never ran and the arm passed unconditionally. The index that DOES name
		// them is skills/README.md, and the count assertion below is what stops
		// this from silently going hollow again.
		const index = fs.readFileSync(path.join(KIT, 'skills', 'README.md'), 'utf8');
		const named = [...index.matchAll(/`([a-z-]+\.md)`/g)].map((m) => m[1]).filter((f) => f !== 'README.md');
		assert.ok(named.length >= 5, `skills/README.md names ${named.length} skills — the arm is not looking at anything`);
		for (const f of new Set(named)) {
			assert.ok(fs.existsSync(path.join(KIT, 'skills', f)), `the index offers skills/${f}, which is not in the kit`);
		}
		// ...and the other direction: a skill that ships but is not offered is
		// invisible to the reader who is choosing one.
		const shipped = fs.readdirSync(path.join(KIT, 'skills')).filter((f) => f.endsWith('.md') && f !== 'README.md');
		for (const f of shipped) {
			assert.ok(named.includes(f), `skills/${f} ships but skills/README.md never names it`);
		}
	});

	await t.test('the deck canon ships, with its traps', async () => {
		const canonPath = path.join(KIT, 'authoring', 'deck-canon.md');
		assert.ok(fs.existsSync(canonPath), 'authoring/deck-canon.md is missing');
		const doc = fs.readFileSync(canonPath, 'utf8');
		const { DECK_CANON, DECK_CANON_SHORT } = require(
			path.join(ROOT, 'lib', 'authoring', 'deck-canon.js'),
		);
		assert.ok(
			doc.includes(DECK_CANON.trim()),
			'authoring/deck-canon.md does not carry DECK_CANON verbatim. This is what the Studio ' +
				'sends itself every turn; a paraphrase is a second source of truth.',
		);
		assert.ok(doc.includes(DECK_CANON_SHORT.trim()), 'the short canon is missing');
		// The traps are the half that turns the canon from prose into a checklist.
		assert.ok(
			(doc.match(/^\s+- /gm) || []).length >= 15,
			'the canon shipped without its trap list — that is the part a reviewer actually flags',
		);
	});

	await t.test('all three generator canons ship', () => {
		const doc = fs.readFileSync(path.join(KIT, 'reference', 'studio-prompts.md'), 'utf8');
		const { THEME_CANON } = require(path.join(ROOT, 'lib', 'palette', 'ai.js'));
		const { LAYOUT_CANON } = require(path.join(ROOT, 'lib', 'layout', 'ai.js'));
		assert.ok(doc.includes(String(THEME_CANON).trim()), 'THEME_CANON missing or altered');
		assert.ok(doc.includes(String(LAYOUT_CANON).trim()), 'LAYOUT_CANON missing or altered');
		// FINISH_SYSTEM is deliberately NOT shipped: it lives in mastro.ts, which
		// imports minisearch and react from the docs workspace, and loading that in a
		// root-only `npm ci` broke the whole install. The kit must SAY so rather than
		// leave a reader wondering why three of four canons are here.
		assert.match(
			doc,
			/FINISH_SYSTEM — not shipped, and why/,
			'studio-prompts.md no longer explains the absent finish prompt. Silently shipping ' +
				'three of four canons leaves a reader unable to tell absence from oversight.',
		);
		assert.match(doc, /skills\/finish\.md/, 'the finish prompt section must route to the skill');
		assert.match(
			doc,
			/the skill is the safer bet/,
			'studio-prompts.md no longer states which source wins when a prompt and a skill ' +
				'disagree. 2026-07-19 found these prompts had silently drifted twice; without the ' +
				'precedence note a reader may follow the drifted one.',
		);
	});

	await t.test('every folder has its own README — the local bootstrap', () => {
		// "Ala carte": you open a folder and it tells you what is inside and in what
		// order to read it. GitHub renders these automatically, so a human browsing
		// lands oriented with no clicks.
		for (const dir of ['authoring', 'layouts', 'skills', 'reference', 'review']) {
			assert.ok(
				fs.existsSync(path.join(KIT, dir, 'README.md')),
				`${dir}/README.md is missing — every folder is meant to be its own entry point.`,
			);
		}
		assert.ok(
			!fs.existsSync(path.join(KIT, 'BOOTSTRAP.md')),
			'BOOTSTRAP.md is back alongside README.md. One front door: two is how they drifted ' +
				'into redundancy last time.',
		);
	});

	await t.test('the checker carries the slot contract, so slot-contract fires inside the kit', () => {
		// lint-core reads the contract from the vocabulary (`slotContract`), and the kit builds its own
		// vocabulary from layouts.json: without the packed string it ran with the rule silently off.
		const { execFileSync } = require('node:child_process');
		const os = require('node:os');
		const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-slot-'));
		const deck = path.join(tmp, 'd.md');
		// `#` where agenda reads `##`: a slot-contract error. (A `-` list was the fixture until W2 made either marker valid.)
		fs.writeFileSync(deck, ['---', 'palette: cuoio', '---', '', '<!-- @meta{layout=agenda} -->', '', '# What we cover', '', '1. Pipeline', '2. Hiring', ''].join('\n'));
		const out = execFileSync(process.execPath, [path.join(KIT, 'review', 'check.mjs'), deck, '--json'], { encoding: 'utf8' });
		fs.rmSync(tmp, { recursive: true, force: true });
		const rules = JSON.parse(out).files[0].findings.map((f) => f.rule);
		assert.ok(rules.includes('slot-contract'), `the kit's checker no longer reports slot-contract: ${rules.join(', ')}`);
	});

	await t.test('the checker ships, runs, and finds real defects', () => {
		const check = path.join(KIT, 'review', 'check.mjs');
		assert.ok(fs.existsSync(check), 'review/check.mjs is missing — the kit has no checker');
		const { execFileSync } = require('node:child_process');
		const os = require('node:os');
		const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-check-'));
		const deck = path.join(tmp, 'd.md');
		fs.writeFileSync(
			deck,
			['---', 'palette: cuoio', '---', '', '## Next Steps', '', '- Continue monitoring', ''].join('\n'),
		);
		// A SECOND deck, whose heading carries a period qualifier. `## Q2 Results` is
		// the deck canon's own worked example of a bad heading and the checker used
		// to pass it clean, because the digit guard fired on the `2`.
		const dated = path.join(tmp, 'q.md');
		fs.writeFileSync(
			dated,
			['---', 'palette: cuoio', '---', '', '## Q2 Results', '', '- Continue monitoring', ''].join('\n'),
		);
		const out = execFileSync(process.execPath, [check, deck, dated, '--json'], { encoding: 'utf8' });
		const report = JSON.parse(out);
		fs.rmSync(tmp, { recursive: true, force: true });

		// ONE envelope shape, always, and it carries `partial`. The bare-array form
		// suppressed the partial marker in exactly the mode a machine reads, so a
		// check that skipped a whole rule class came back as [] and read as clean.
		assert.equal(typeof report, 'object', '--json must emit an envelope, not a bare array');
		assert.equal(report.partial, false, 'the kit ships its own catalog, so a check inside it is complete');
		assert.equal(report.files.length, 2, 'every file passed on the command line must be checked');

		for (const { file, findings } of report.files) {
			assert.ok(
				findings.some((f) => f.rule === 'label-title'),
				`the shipped checker did not flag the label heading in ${file}. It is the kit's only ` +
					'independent quality gate; if it stops biting, an agent grades its own work.',
			);
			assert.ok(findings.every((f) => f.message), 'findings must carry a human-readable message');
		}
	});

	await t.test('mdCell escapes what would break a table row', async () => {
		// CodeQL flagged the missing backslash escape as two high-severity alerts.
		// The arm that replaced this one asserted on the OUTPUT of the real docs —
		// and no live input carries a backslash OR a pipe, so removing the fix left
		// it green. Measured: 0 of 58 real cells differ with the fix reverted. That
		// is not a pin, so test the function against the inputs that would break it.
		const { mdCell } = await import('../../../tools/build-agent-kit.mjs');
		const cases = [
			['a | b', 'a pipe would split the cell into two'],
			['ends in a backslash \\', 'a trailing backslash escapes the delimiter that follows'],
			['\\| already escaped', 'a pre-escaped pipe must not double-unescape'],
			['multi\nline\n  text', 'a newline ends the row early'],
		];
		for (const [input, why] of cases) {
			const cell = mdCell(input);
			assert.doesNotMatch(cell, /\n/, `${why} — mdCell left a newline in`);
			// Every `|` must be escaped, and no backslash may be left dangling at
			// the end where it would consume the delimiter.
			assert.doesNotMatch(cell, /(^|[^\\])\|/, `${why} — mdCell left an unescaped pipe`);
			assert.doesNotMatch(cell, /(^|[^\\])\\$/, `${why} — mdCell left a trailing lone backslash`);
			// The row must still parse as three cells.
			const row = `| ${cell} | x |`;
			assert.equal(row.split(/(?<!\\)\|/).length - 2, 2, `${why} — the rendered row does not have 2 cells`);
		}
	});

	await t.test('the checker bundle is byte-stable across builds', () => {
		// esbuild writes each module's path as a comment, and the CLI entry lives in a
		// randomly named temp dir — so two builds of identical source differed by one
		// line, and the freshness gate would have failed on every CI run. The generator
		// normalizes that banner; this is the pin.
		const body = fs.readFileSync(path.join(KIT, 'review', 'check.mjs'), 'utf8');
		assert.doesNotMatch(
			body,
			/feybon-review-[A-Za-z0-9]+/,
			'check.mjs carries its build-time temp path, so it differs between builds and the ' +
				'freshness gate will fail spuriously. Normalize the banner in build-agent-kit.mjs.',
		);
		assert.match(body, /<CLI entry, generated by tools\/build-agent-kit\.mjs>/);
	});

	await t.test('the rubric ships every check the reviewer runs', () => {
		const doc = fs.readFileSync(path.join(KIT, 'review', 'rubric.md'), 'utf8');
		const { RUBRIC } = require(path.join(ROOT, 'lib', 'authoring', 'review-core.js'));
		for (const r of RUBRIC) {
			assert.ok(
				doc.includes(String(r.trap)),
				`rubric.md is missing the "${r.id}" trap. It must list what check.mjs actually ` +
					'applies, or a human following it looks for a different set.',
			);
		}
	});

	await t.test('layouts/README carries when-NOT-to-use, not just when-to-use', () => {
		// The pick list truncates to a first sentence and says so. Choosing between
		// two plausible layouts is where an agent goes wrong, and the deciding
		// fact is the anti-pattern.
		const doc = fs.readFileSync(path.join(KIT, 'layouts', 'README.md'), 'utf8');
		const notFor = (doc.match(/^\s+- \*not for:\*/gm) || []).length;
		const instead = (doc.match(/^\s+- \*use `[a-z0-9-]+` when\*/gm) || []).length;
		assert.ok(notFor >= 50, `only ${notFor} "not for" lines — expected one per component`);
		assert.ok(instead >= 50, `only ${instead} "use X instead when" lines — the disambiguation edges`);
	});

	await t.test('the skills index resolves the rules the skills cite', () => {
		const doc = fs.readFileSync(path.join(KIT, 'skills', 'README.md'), 'utf8');
		const cited = new Set();
		for (const f of fs.readdirSync(path.join(KIT, 'skills'))) {
			if (!f.endsWith('.md') || f === 'README.md') continue;
			const body = fs.readFileSync(path.join(KIT, 'skills', f), 'utf8');
			for (const m of body.matchAll(/HARD RULE #(\d+)/g)) cited.add(m[1]);
		}
		assert.ok(cited.size > 0, 'no HARD RULE citations found — has the glossary become unnecessary?');
		for (const n of cited) {
			assert.match(
				doc,
				new RegExp(`\\| #${n} \\|`),
				`the skills cite HARD RULE #${n} and the index does not resolve it. A kit reader ` +
					'has no CLAUDE.md, so an unresolved citation is a dead reference.',
			);
		}
	});

	await t.test('the routing file stays cheap', () => {
		const bytes = Buffer.byteLength(text, 'utf8');
		assert.ok(
			bytes < 16000,
			`BOOTSTRAP.md is ${bytes} B (~${Math.round(bytes / 4)} tokens). It is the file an agent ` +
				'reads INSTEAD of the catalog; past ~4k tokens the saving it exists for is eroding.',
		);
	});

	await t.test('the cross-cutting rules ship in full', async () => {
		const rules = fs.readFileSync(path.join(KIT, 'authoring', 'rules.md'), 'utf8');
		const { AUTHORING_RULES } = await import(
			path.join(ROOT, 'docs', 'src', 'lib', 'mastro-knowledge.js')
		);
		for (const rule of AUTHORING_RULES) {
			assert.ok(
				rules.includes(rule),
				'A shared authoring rule is missing from authoring/rules.md. These are the half a ' +
					`per-component file cannot supply:\n  ${rule.slice(0, 90)}…`,
			);
		}
		assert.match(
			rules,
			/you open next/,
			'rules.md no longer explains what the shared rules mean by "below" — those rules were ' +
				'written for the primer, where every skeleton is printed inline, and dangle here.',
		);
	});
	/**
	 * LICENSING. `review/check.mjs` is an esbuild bundle, and esbuild strips the
	 * comments from every package it inlines — including the copyright notices
	 * MIT and BSD-2-Clause both require to travel with the code. The kit shipped
	 * six such packages, no notices, and no LICENSE of its own, to a PUBLIC
	 * branch. These arms are the reason that cannot recur.
	 */
	await t.test('every package bundled into the checker has its notice reproduced', () => {
		const bundle = fs.readFileSync(path.join(KIT, 'review', 'check.mjs'), 'utf8');
		const notices = fs.readFileSync(path.join(KIT, 'THIRD-PARTY-LICENSES.txt'), 'utf8');
		const bundled = [
			...new Set(
				[...bundle.matchAll(/^\/\/ node_modules\/((?:@[^/\n]+\/)?[^/\n]+)\//gm)].map((m) => m[1]),
			),
		];
		assert.ok(
			bundled.length > 0,
			'no bundled packages detected — if esbuild stopped emitting path banners the license ' +
				'list is no longer derivable and this arm is blind, which is worse than a red build.',
		);
		for (const name of bundled) {
			assert.ok(
				notices.includes(name),
				`${name} is inlined into review/check.mjs but its license text is not reproduced ` +
					'in THIRD-PARTY-LICENSES.txt. Redistributing it without the notice breaks its terms.',
			);
		}
		// A heading per package is not the notice — the copyright line is the part
		// both licenses actually require.
		const copyrights = (notices.match(/Copyright/gi) || []).length;
		assert.ok(
			copyrights >= bundled.length,
			`${bundled.length} packages bundled but only ${copyrights} copyright lines reproduced`,
		);
	});

	await t.test('the kit carries its own license files', () => {
		for (const f of ['LICENSE', 'LICENSE-EXCEPTIONS', 'NOTICE.md', 'THIRD-PARTY-LICENSES.txt']) {
			const p = path.join(KIT, f);
			assert.ok(fs.existsSync(p), `${f} is missing — the kit publishes to a public branch`);
			assert.ok(fs.statSync(p).size > 200, `${f} is present but too short to be the real text`);
		}
		// NOTICE.md has to say the one thing a reader cannot infer: check.mjs is
		// engine code handed over loose, so the output exception does not reach it.
		const notice = fs.readFileSync(path.join(KIT, 'NOTICE.md'), 'utf8');
		assert.match(notice, /review\/check\.mjs/, 'NOTICE.md does not name the one file that is engine code');
		assert.match(notice, /exception/i, 'NOTICE.md does not address the output exception');
	});

	/**
	 * THE LINK CENSUS — the arm that would have caught 428 dead references.
	 *
	 * The layout docs are written for someone standing in the repo, and the kit
	 * copied them verbatim: every `[x](../../<bucket>/<name>/<name>.docs.md)`,
	 * every `design/design-system.md §6.5` pointer and every gallery-PDF link
	 * pointed at a file no kit consumer has. A note explaining the mapping is not
	 * a fix and did not scale past the one pointer it was written for; resolving
	 * every link mechanically is, and this is what holds it.
	 *
	 * `skills/` is exempt BY DECISION: those files ship verbatim so they
	 * stay byte-identical to `design/skills/`, and `skills/README.md` carries a
	 * glossary for what they cite. Everything else in the kit must stand alone.
	 */
	await t.test('every relative link outside skills/ resolves inside the kit', () => {
		const dead = [];
		const walk = (dir) => {
			for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
				const p = path.join(dir, entry.name);
				if (entry.isDirectory()) {
					if (entry.name !== 'skills') walk(p);
					continue;
				}
				if (!entry.name.endsWith('.md')) continue;
				const body = fs.readFileSync(p, 'utf8');
				for (const m of body.matchAll(/\]\((\.[^)]*|[a-z][A-Za-z0-9_./-]*\.(?:md|json|mjs|pdf|css|js))\)/g)) {
					const target = m[1].split('#')[0];
					if (!target || /^(https?:|mailto:)/.test(target)) continue;
					const resolved = path.resolve(path.dirname(p), target);
					if (!fs.existsSync(resolved)) {
						dead.push(`${path.relative(KIT, p)} -> ${target}`);
					}
				}
			}
		};
		walk(KIT);
		assert.deepEqual(
			dead,
			[],
			`${dead.length} link(s) in the kit point at a file the kit does not contain. A reader ` +
				'with no clone cannot follow them, and that reader is the kit\'s entire audience.',
		);
	});

	await t.test('the kit does not tell its reader to open a repo path or obey a HARD RULE', () => {
		const offenders = [];
		const walk = (dir) => {
			for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
				const p = path.join(dir, entry.name);
				if (entry.isDirectory()) {
					if (entry.name !== 'skills') walk(p);
					continue;
				}
				if (!entry.name.endsWith('.md')) continue;
				const body = fs.readFileSync(p, 'utf8');
				// An instruction to OPEN a repo doc, and the repo's internal rule
				// index — neither resolves for a reader with no clone and no CLAUDE.md.
				// Keyed on the PATH SHAPE, not a verb: the first draft of this arm
				// matched /open `?lib\/layouts\// and a capital "Open" walked
				// straight past it. A kit file has no business naming a repo
				// `.docs.md` at all, whatever sentence wraps it.
				for (const re of [/lib\/layouts\/[^`\s)]*\.docs\.md/, /HARD RULE #\d+/]) {
					const hit = body.match(re);
					if (hit) offenders.push(`${path.relative(KIT, p)}: ${hit[0]}`);
				}
			}
		};
		walk(KIT);
		assert.deepEqual(offenders, [], 'the kit routes its reader somewhere they cannot go');
	});

	/**
	 * THE LINTER HALF. The kit shipped only the presentation reviewer, so an
	 * invented `_class` — the single most likely mistake a model makes writing a
	 * Feybon deck — came back "No findings. The checkable half is clean" while
	 * the deck would not render. An independent checker that passes a broken deck
	 * is worse than none: it certifies the failure.
	 */
	await t.test('the checker rejects a layout name that does not exist', () => {
		const { execFileSync } = require('node:child_process');
		const os = require('node:os');
		const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-lint-'));
		const deck = path.join(tmp, 'bad.md');
		fs.writeFileSync(
			deck,
			['---', 'marp: true', '---', '', '<!-- @meta{class=totally-not-a-component} -->', '', '## A claim.', '', '- one', ''].join('\n'),
		);
		const out = execFileSync(process.execPath, [path.join(KIT, 'review', 'check.mjs'), deck, '--json'], {
			encoding: 'utf8',
		});
		fs.rmSync(tmp, { recursive: true, force: true });
		const [{ findings }] = JSON.parse(out).files;
		const unknown = findings.find((f) => f.rule === 'unknown-class');
		assert.ok(unknown, 'an invented class passed the checker clean');
		// lint-core writes for a repo reader; its fix strings name two paths a kit
		// consumer does not have, and the CLI rewrites them to the kit's own.
		assert.doesNotMatch(unknown.fix, /dist\/docs|design\/design-system/, 'the fix routes outside the kit');
		assert.match(unknown.fix, /reference\/layouts\.json/);
	});

	/**
	 * THE PUBLISH FILTER — derived, not maintained by eye.
	 *
	 * publish-kits.yml republishes the kit on a push to `main` that touches an
	 * input. An input MISSING from that list is the worst kind of defect here:
	 * nothing errors, no check goes red, the kit just quietly serves stale
	 * content until someone happens to touch a different input. The workflow's
	 * own comment claimed the list had been verified while CLAUDE.md and
	 * build-bucket-galleries.js were both absent from it.
	 *
	 * So this reads the generator's `path.join(ROOT, ...)` literals — every
	 * repo-relative file it opens — and checks each against the filter.
	 */
	await t.test('every input the generator reads is in the publish filter', () => {
		const gen = fs.readFileSync(path.join(ROOT, 'tools', 'build-agent-kit.mjs'), 'utf8');
		const wf = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'publish-kits.yml'), 'utf8');
		const patterns = [...wf.matchAll(/^\s+- '([^']+)'$/gm)].map((m) => m[1]);
		assert.ok(patterns.length > 10, 'could not parse the path filter — the arm would pass blind');

		// `design/skills/**` covers both the directory the generator opens and every
		// file under it; an exact pattern covers only itself.
		const covered = (file) =>
			patterns.some((pat) =>
				pat.endsWith('/**')
					? file === pat.slice(0, -3) || file.startsWith(pat.slice(0, -2))
					: pat === file,
			);

		const uncovered = [];
		// Two shapes, and the second one was a blind spot until `exemplars/` was
		// read with a variable tail: `path.join(ROOT, 'exemplars', rel)` matched
		// NEITHER the all-literal pattern nor anything else, so a new top-level
		// source directory could be read without the filter ever being asked about
		// it. The leading literal is enough to check coverage — a directory whose
		// own `**` glob is present covers every path under it.
		const reads = [
			...[...gen.matchAll(/path\.join\(ROOT, ((?:'[^']*'|\s|,)+)\)/g)].map((m) =>
				[...m[1].matchAll(/'([^']*)'/g)].map((x) => x[1]),
			),
			...[...gen.matchAll(/path\.join\(ROOT, '([^']+)'\s*,\s*[A-Za-z_$]/g)].map((m) => [m[1]]),
		];
		for (const parts of reads) {
			if (!parts.length) continue; // a computed segment (bucket, m.name) — the lib/** glob covers those
			const file = parts.join('/');
			// node_modules rides on package-lock.json; dist/ is this build's own output.
			if (file.startsWith('node_modules') || file.startsWith('dist')) continue;
			if (!covered(file)) uncovered.push(file);
		}
		assert.deepEqual(
			uncovered,
			[],
			'build-agent-kit.mjs reads these, but a push changing one would NOT republish the ' +
				'kit — it would serve stale content silently until the nightly backstop ran.',
		);
	});

	/**
	 * A cold-consumer agent could not find front matter anywhere on the
	 * "writing a deck" path. It is the one thing a deck CANNOT render without,
	 * and it lived only in `skills/deck.md` — a file the root README routes to
	 * for "creating a theme, layout, finish or lens", not for writing one.
	 * The agent got it right by going off-path.
	 */
	await t.test('the deck-writing path teaches front matter and the modifier catalog', () => {
		const readme = fs.readFileSync(path.join(KIT, 'authoring', 'README.md'), 'utf8');
		assert.match(readme, /pagination:\s*true/, 'the authoring README never shows front matter');
		assert.doesNotMatch(readme, /marp:\s*true/, 'the authoring README teaches Marp front matter (2026-11-17-agent-pack.md)');
		assert.match(readme, /palette:/, 'the authoring README never shows how to pick a palette');
		assert.match(readme, /modifiers\.md/, 'the authoring README never points at the modifier catalog');
	});

	/**
	 * The budget table is what an agent sizes its context against. Every cell in
	 * it is computed from real bytes EXCEPT where someone types one, and the one
	 * typed cell was wrong by up to 87%. A deck also needs one layout file per
	 * layout, so a single figure for "writing a deck" describes a one-slide deck:
	 * a cold agent measured a real nine-slide deck at 2.9x the quoted number.
	 */
	await t.test('the budget table quotes a per-layout cost, not one flat figure', () => {
		const row = text.split('\n').find((l) => l.includes('per layout you use'));
		assert.ok(row, 'the table has no per-layout row — the fixed figure alone understates a real deck');
		assert.match(row, /\+ ~[\d.]+k each/, 'the per-layout row does not carry a measured cost');
		const skills = text.split('\n').find((l) => l.includes('creating a theme'));
		assert.doesNotMatch(skills, /~3k each/, 'the skills row is hand-typed again; measure it');
		assert.match(skills, /[\d.]+k–[\d.]+k each/, 'the skills row should quote the measured range');
	});

	/**
	 * A fixed ``` wrapper splits the moment its payload carries one at the start
	 * of a line, and the rest then parses as markup instead of the quoted text it
	 * is meant to be. The canons this kit wraps — DECK_CANON, THEME_CANON,
	 * LAYOUT_CANON — are prose anyone may edit, and LAYOUT_CANON already
	 * carries inline ``` runs. Latent, not live, which is exactly the kind that
	 * ships.
	 */
	await t.test('fenced picks a rail longer than anything inside the payload', async () => {
		const { fenced } = await import('../../../tools/build-agent-kit.mjs');
		const plain = fenced('no fences here');
		assert.equal(plain[0], '```', 'a payload with no fence should not escalate');
		assert.equal(plain[2], plain[0], 'the closer must match the opener');

		for (const [payload, why] of [
			['before\n```\nafter', 'a bare line-leading fence'],
			['before\n```js\ncode\n```\nafter', 'a full nested block'],
			['before\n````\nfour\n````\nafter', 'a four-tick block'],
			['   ```\nindented up to three spaces still opens a fence', 'an indented fence'],
		]) {
			const [open, body, close] = fenced(payload);
			assert.equal(open, close, `${why}: opener and closer must match`);
			assert.ok(open.length >= 4, `${why}: the rail did not escalate past the payload`);
			// The decisive property: no line in the body may open or close the rail.
			const rail = new RegExp(`^ {0,3}\\\`{${open.length},}`, 'm');
			assert.doesNotMatch(body, rail, `${why}: the payload can still break out of the fence`);
		}
	});

	/**
	 * THE DESTINATION EDITIONS — `paste/`, `upload/`, `start/`, `repo/`, `plugin/`.
	 *
	 * These arms exist because the recut shipped five defects that every existing
	 * arm passed over, and each one below is the regression test for a specific
	 * one of them. The pattern is worth naming: the old arms all check the LIBRARY
	 * (does every layout have a file, do the skills match byte-for-byte), and
	 * the editions are a different artifact with different failure modes — a
	 * heading with no text, a skill naming a file it does not carry, a paste text
	 * contradicting the kit around it.
	 */
	/**
	 * Matches the OPENING tag only, and deliberately never the end tag. A pattern that
	 * spans `<script …></script>` is an HTML tag filter as far as CodeQL's
	 * bad-HTML-filtering query is concerned, and widening it to accept `</script >` did
	 * not satisfy the query — correctly, because the answer for reading a list of
	 * sources is not a more permissive tag regex. The expected side now comes from
	 * `RUNTIME_SCRIPT_SRCS`, so this only has to FIND the tags a file carries.
	 */
	const SCRIPT_SRC_RE = /<script[^>]+src="([^"]+)"[^>]*>/g;

	const readKit = (rel) => fs.readFileSync(path.join(KIT, rel), 'utf8');
	const kitMarkdown = () => {
		const out = [];
		const walk = (dir, prefix) => {
			for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
				const rel = prefix ? `${prefix}/${e.name}` : e.name;
				if (e.isDirectory()) walk(path.join(dir, e.name), rel);
				else if (e.name.endsWith('.md')) out.push(rel);
			}
		};
		walk(KIT, '');
		return out;
	};

	/**
	 * `demote()` rebuilt each heading from its hash run and dropped the text, so
	 * all ten bundles shipped 972 headings reading `## ` with nothing on them —
	 * and every in-bundle anchor pointed at one. It is the cheapest possible
	 * check and it would have caught the worst defect in the change.
	 */
	await t.test('no generated file ships a heading with no text', () => {
		const bad = [];
		for (const rel of kitMarkdown()) {
			let inFence = false;
			readKit(rel).split('\n').forEach((line, i) => {
				if (/^ {0,3}(?:`{3,}|~{3,})/.test(line)) inFence = !inFence;
				else if (!inFence && /^#{1,6}\s*$/.test(line)) bad.push(`${rel}:${i + 1}`);
			});
		}
		assert.deepEqual(
			bad.slice(0, 10),
			[],
			`${bad.length} heading(s) have no text. A bundle whose sections are all untitled is ` +
				'worse to retrieve from than no bundle at all.',
		);
	});

	await t.test('every in-bundle anchor resolves to a heading in that bundle', () => {
		const slug = (h) => h.trim().toLowerCase().replace(/[^a-z0-9 -]/g, '').replace(/\s+/g, '-');
		const dead = [];
		for (const f of fs.readdirSync(path.join(KIT, 'upload'))) {
			const text = readKit(`upload/${f}`);
			const heads = new Set([...text.matchAll(/^#{1,6}\s+(.+)$/gm)].map((m) => slug(m[1])));
			for (const m of text.matchAll(/\]\(#([a-z0-9-]+)\)/g)) {
				if (!heads.has(m[1])) dead.push(`upload/${f} -> #${m[1]}`);
			}
		}
		assert.deepEqual(dead.slice(0, 10), [], `${dead.length} in-bundle anchor(s) point at nothing.`);
	});

	/**
	 * The skill shipped telling the model to read three `references/` files while
	 * no `references/` directory existed anywhere in the kit — so the plugin whose
	 * entire pitch is progressive disclosure had nothing to disclose.
	 */
	await t.test('every file a SKILL.md names travels with it', () => {
		for (const home of ['repo/skills/feybon-decks', 'plugin/skills/feybon-decks']) {
			const text = readKit(`${home}/SKILL.md`);
			const named = [...text.matchAll(/`(references\/[a-z0-9-]+\.md)`/g)].map((m) => m[1]);
			assert.ok(named.length >= 1, `${home}/SKILL.md names no reference file — the arm is looking at nothing`);
			for (const ref of new Set(named)) {
				assert.ok(
					fs.existsSync(path.join(KIT, home, ref)),
					`${home}/SKILL.md tells the model to read ${ref}, which does not ship. The skill ` +
						'activates, the read fails, and the catalog it promises is not there.',
				);
			}
		}
	});

	/**
	 * Every theme a generated deck or skeleton names has to be a palette Feybon ships.
	 * This test used to pin the three palettes the Marp kit registers, because the kit's
	 * render route was marp-cli. It is now `npx @laticent/feybon`, which knows every
	 * palette under palettes/ (2026-11-17-agent-pack.md §4.2).
	 */
	await t.test('no generated file names a theme Feybon does not ship', () => {
		const shipped = new Set(fs.readdirSync(path.join(ROOT, 'palettes')).flatMap((d) => [d, `${d}-dark`]));
		const offenders = [];
		for (const rel of kitMarkdown()) {
			if (rel.startsWith('skills/') || rel.startsWith('library/')) continue; // verbatim copies
			for (const m of readKit(rel).matchAll(/^palette:\s*([a-z0-9-]+)\s*$/gm)) {
				if (!shipped.has(m[1])) offenders.push(`${rel}: palette: ${m[1]}`);
			}
		}
		assert.deepEqual(offenders, [], 'A generated deck or skeleton names a theme Feybon does not ship; the render stops with "unknown palette".');
	});

	/**
	 * Two files advertised `solo` as carrying "a worked example" while it held 20
	 * isolated single-slide skeletons and never once demonstrated the `---`
	 * separator its own rules are about.
	 */
	await t.test('the solo paste text carries a multi-slide worked deck', () => {
		const text = readKit('paste/feybon-instructions-solo.md');
		const blocks = [...text.matchAll(/```markdown\n([\s\S]*?)\n```/g)].map((m) => m[1]);
		const best = Math.max(0, ...blocks.map((b) => (b.match(/^<!--\s*@meta\{(?:layout=)?[a-z]/gm) || []).length));
		assert.ok(
			best >= 3,
			`the largest fenced block in solo holds ${best} slide(s). A model that has never seen ` +
				'two slides in sequence has never seen the separator rule applied.',
		);
	});

	/** Every path a start/ page hands the reader has to exist. */
	await t.test('every kit file a start/ page names exists', () => {
		const missing = [];
		for (const f of fs.readdirSync(path.join(KIT, 'start'))) {
			for (const m of readKit(`start/${f}`).matchAll(/\]\(\.\.\/([^)#]+)\)/g)) {
				if (!fs.existsSync(path.join(KIT, m[1]))) missing.push(`start/${f} -> ${m[1]}`);
			}
		}
		assert.deepEqual(missing, [], 'a start page routes the reader to a file the kit does not contain');
	});

	/**
	 * The render page is the kit's only bridge from "a model wrote a deck" to "a
	 * human looked at it", and every way to get it wrong is SILENT. It shipped
	 * teaching one route — copy the Marp kit folder, put your deck inside it —
	 * which an agent handed a path inside someone else's repository cannot take,
	 * and it named neither the stylesheets, the runtime scripts, nor anywhere to
	 * get either. So the second route, and the three asset rules that make it
	 * work, are load-bearing text rather than nice-to-have prose.
	 *
	 * Each assertion below stands for a render that produces a PLAUSIBLE DECK
	 * rather than an error: a URL in `--theme-set` yields default Marp styling,
	 * fonts away from the output yield a system serif, and a missing script
	 * yields a layout flattened to a list.
	 */
	await t.test('the Marp export page teaches a route that does not move the deck', () => {
		const doc = readKit('render/feybon-export-to-marp.md');
		for (const [re, why] of [
			[/--theme-set/, 'never shows how to hand marp-cli the stylesheets directly'],
			[/--html/, 'never says to pass --html, without which marp-core escapes the script tags'],
			[/--allow-local-files/, 'never passes --allow-local-files'],
			[/Laticent\/kits/, 'never says where to get the engine CSS, the palettes or the runtime'],
			[/fonts/, 'never mentions the typefaces, which fall back to a system serif in silence'],
			[/cdn\.jsdelivr\.net/, 'never gives a script URL that a browser will actually execute'],
			[/raw\.githubusercontent\.com/, 'never warns that the raw host serves JS as text/plain'],
		]) {
			assert.match(doc, re, `render/feybon-export-to-marp.md ${why}`);
		}
	});

	/**
	 * The two hosts are NOT interchangeable and the difference is invisible until a
	 * slide comes up flat: raw.githubusercontent serves `text/plain` with
	 * `nosniff`, so Chrome downloads the script and refuses to run it. jsDelivr
	 * mirrors the same branch as `application/javascript`. A `<script src>`
	 * pointing at the raw host is the exact shape this page exists to prevent, so
	 * it must never appear in one — here or in any deck the kit ships.
	 */
	await t.test('no generated file loads a script from the raw host', () => {
		// Match on the parsed HOST, never on a substring of the URL: `includes(RAW_HOST)`
		// also matches a URL that merely mentions it in a path or query
		// (`https://evil.example/?r=raw.githubusercontent.com`), which is the shape CodeQL's
		// incomplete-URL-sanitization query flags. Same treatment as the CDN host check in
		// tools/bench-preview-diagrams.mjs. A relative src has no host and is not this arm's
		// business, so it parses to '' and falls through.
		const RAW_HOST = 'raw.githubusercontent.com';
		const hostOf = (u) => {
			try {
				return new URL(u).hostname;
			} catch {
				return '';
			}
		};
		const offenders = [];
		for (const rel of kitMarkdown()) {
			for (const m of readKit(rel).matchAll(SCRIPT_SRC_RE)) {
				if (hostOf(m[1]) === RAW_HOST) offenders.push(`${rel}: ${m[1]}`);
			}
		}
		assert.deepEqual(
			offenders,
			[],
			'a <script src> points at raw.githubusercontent.com, which serves text/plain with ' +
				'nosniff. The browser refuses to execute it and the layout renders flat, silently.',
		);
	});

	/**
	 * The README said "the two runtime `<script>` tags" while every deck in the kit
	 * emitted three — the count was typed once and the list grew under it when
	 * dagre was split out of the runtime bundle. Both numbers now derive from
	 * `RUNTIME_SCRIPT_SRCS` in lib/export/marp-bundle.js, which the tag block is generated
	 * from as well, so a fourth engine cannot desynchronise them; this arm says so.
	 */
	await t.test('every stated runtime-script count matches the real tag list', () => {
		const { RUNTIME_SCRIPT_SRCS: names } = require('../../../lib/export/marp-bundle.js');
		const word = ['zero', 'one', 'two', 'three', 'four', 'five', 'six'][names.length];
		assert.ok(word, `${names.length} runtime scripts — extend the word list`);

		const wrong = [];
		for (const rel of kitMarkdown()) {
			if (rel.startsWith('skills/') || rel.startsWith('library/')) continue; // verbatim copies
			for (const m of readKit(rel).matchAll(/\b(zero|one|two|three|four|five|six) runtime `?<script/g)) {
				if (m[1] !== word) wrong.push(`${rel}: "${m[1]}" but there are ${names.length}`);
			}
		}
		assert.deepEqual(wrong, [], 'a generated file states a runtime-script count that is no longer true');
	});

	/**
	 * A deck that carries the tags in the wrong ORDER renders every branching state
	 * chart as a numbered column: both are classic scripts, so they execute in
	 * document order, and the runtime reads the dagre global synchronously on its
	 * first draw. The kit's own decks are what a reader copies, so the order has to
	 * hold in each of them.
	 *
	 * Checks ORDER, not well-formedness: `SCRIPT_SRC_RE` matches the opening tag alone,
	 * so a deck carrying an unclosed `<script src="x">` would pass here. Unreachable
	 * while the decks are generated from `RUNTIME_TAGS`, which always closes.
	 */
	await t.test('every kit deck carries the runtime tags in execution order', () => {
		const { RUNTIME_SCRIPT_SRCS: names } = require('../../../lib/export/marp-bundle.js');
		const bad = [];
		for (const f of fs.readdirSync(path.join(KIT, 'examples'))) {
			const got = [...readKit(`examples/${f}`).matchAll(SCRIPT_SRC_RE)].map((m) => m[1]);
			if (got.length && got.join(',') !== names.join(',')) bad.push(`examples/${f}: ${got.join(', ')}`);
		}
		assert.deepEqual(bad, [], `a shipped deck's runtime tags differ from ${names.join(', ')}`);
	});

	/** The caps are the only thing standing between a paste text and a box that truncates silently. */
	await t.test('every paste text is inside its platform budget', () => {
		for (const [f, cap] of [
			['feybon-instructions-standard.md', 6000],
			['feybon-instructions-max.md', 8000],
			['feybon-instructions-solo.md', 10000],
		]) {
			const n = [...readKit(`paste/${f}`)].length;
			assert.ok(n <= cap, `paste/${f} is ${n} chars, over its ${cap} budget`);
			assert.ok(n > 500, `paste/${f} is ${n} chars — suspiciously empty`);
		}
	});

	/**
	 * start.md is the one file an agent reads first, at most 990 o200k tokens: the owner's 1,500
	 * on Claude's count, at the measured 1.51× ratio (tools/build-agent-kit.mjs START_TOKEN_MAX). It
	 * teaches Feybon's own front matter, the slide record, the engine version it describes,
	 * leads to the render route, and hands every layout on to layouts.md.
	 */
	await t.test('start.md holds its token budget, names its engine and hands on to layouts.md', () => {
		const { encode } = require('gpt-tokenizer/encoding/o200k_base');
		const start = readKit('start.md');
		const tokens = encode(start).length;
		assert.ok(tokens <= 990, `start.md is ${tokens} o200k tokens, over its 990 budget (1,500 on Claude's count)`);
		const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, 'packages', 'feybon', 'package.json'), 'utf8'));
		assert.ok(start.startsWith(`# Write a Feybon deck (engine ${version})\n`), 'start.md names the engine version it describes');
		assert.match(start, new RegExp(`^palette: ${require('../../../lib/core/default-palette').DEFAULT_PALETTE}$`, 'm'), 'start.md teaches the default palette');
		assert.doesNotMatch(start, /^marp:/m);
		assert.doesNotMatch(start, /_class/, 'start.md teaches the slide record, not the retired directive');
		assert.match(start, /`<!-- @meta\{NAME\} -->`/);
		assert.match(start, /npx @laticent\/feybon/);
		assert.ok(start.includes('](./layouts.md)'), 'start.md links layouts.md');
		for (const name of ['note', 'say', 'alt', 'handout']) assert.ok(start.includes(`\`<!-- @${name}{…} -->\``), `start.md teaches @${name}`);
		assert.ok(start.includes('](./render/feybon-render-a-deck.md)'), 'start.md leads a web reader to the render page');
		assert.ok(start.includes('](./authoring/deck-canon.md)'), 'start.md links the full canon');
	});

	/**
	 * start.md shows a model, which cannot open layouts/<name>.md, where content goes on every
	 * listed layout whose slot contract has no heading slot. The 2026-11-27 eval wrote `big-number`'s
	 * number as `# 3.8 days` and a `kpi` row as `- Label: 91%`; the rule is generated from the slot
	 * contracts and NUMBER_SLOT_LAYOUTS, so this test derives the same set and checks each is named.
	 */
	await t.test('start.md names where content goes on every listed layout with no heading slot', () => {
		const { unpackContract } = require(path.join(ROOT, 'lib', 'authoring', 'slot-contract.js'));
		const contract = unpackContract(require(path.join(ROOT, 'lib', 'authoring', 'slot-contract.generated.js')));
		const start = readKit('start.md');
		const listed = [...start.split(/^## \d+\. The \d+ common layouts/m)[1].split(/^## /m)[0].matchAll(/^- ([a-z0-9-]+):/gm)].map((m) => m[1]);
		assert.ok(listed.length >= 15, `start.md lists ${listed.length} layouts`);
		const headingless = listed.filter((n) => !Object.values(contract[n].slots).some((code) => code.split(',').some((alt) => alt.startsWith('h'))));
		assert.ok(headingless.includes('big-number'), `headingless: ${headingless.join(', ')}`);
		const rule = start.split('\n').find((l) => l.startsWith('- Content is never a heading:'));
		assert.ok(rule, 'start.md carries the content-is-never-a-heading rule');
		const unnamed = headingless.filter((n) => !rule.includes(`\`${n}\` is \``));
		assert.deepEqual(unnamed, [], 'a listed layout with no heading slot is not named in the rule');
		const { NUMBER_SLOT_LAYOUTS } = require(path.join(ROOT, 'lib', 'core', 'list-shapes.js'));
		for (const n of NUMBER_SLOT_LAYOUTS) assert.ok(rule.includes(`\`${n}\``), `the rule names ${n}'s number row`);
	});

	/**
	 * The canon says both bookends carry `silent` (lib/authoring/deck-canon.js), so every whole deck
	 * the pack writes in its own words writes it: start.md's deck and the paste texts' worked decks.
	 * The skeletons leave it to the author. A 2026-11-27 draft dropped it from the examples while
	 * the canon beside them still said it.
	 */
	await t.test('every worked deck writes `silent` on its bookends, as the canon says', () => {
		const { DECK_CANON, DECK_CANON_SHORT } = require(path.join(ROOT, 'lib', 'authoring', 'deck-canon.js'));
		for (const canon of [DECK_CANON, DECK_CANON_SHORT]) assert.match(canon, /(?:both|both the title and the closing) carry `silent`/, 'the canon no longer says bookends carry silent; update this test and the worked decks together');
		for (const rel of ['start.md', 'paste/feybon-instructions-solo.md', 'paste/feybon-instructions-standard.md', 'paste/feybon-instructions-max.md']) {
			const decks = [...readKit(rel).matchAll(/```markdown\n([\s\S]*?)\n```/g)].map((m) => m[1]).filter((b) => /^---\n/.test(b));
			if (rel === 'start.md') assert.equal(decks.length, 1, 'start.md carries one whole deck');
			for (const deck of decks) {
				// Either spelling: the paste texts still write directives until the @meta cut reaches them.
				const bare = [...deck.matchAll(/^<!-- (?:@meta\{(?:layout=)?(title|closing)\}|_class: (title|closing)) -->$/gm)].map((m) => m[1] || m[2]);
				assert.deepEqual(bare, [], `${rel} writes a bookend without \`silent\``);
			}
		}
	});

	/**
	 * layouts.md is the full reference behind start.md (it was start.md's body until the owner
	 * set start.md's budget in tokens, 2026-11-27). It must name every layout (a layout it leaves
	 * out is one an agent never picks), with its variants, every plugin, every universal part and
	 * every front-matter register.
	 */
	await t.test('layouts.md names every layout, plugin, universal part and register', () => {
		const start = readKit('layouts.md');
		const { layouts: components } = JSON.parse(readKit('reference/layouts.json'));
		const missing = components.map((c) => c.name).filter((n) => !start.includes(`[\`${n}\`](./layouts/${n}.md)`));
		assert.deepEqual(missing, [], 'layouts.md leaves layouts out of its catalog');
		// Variants and plugins: an agent that reads only start.md must know both exist.
		const withVariants = components.filter((c) => (c.variants || []).length);
		const noVariants = withVariants.filter((c) => !new RegExp(`\\[\`${c.name}\`\\][^\n]*Variants: [^\n]*\`${c.variants[0]}\``).test(start)).map((c) => c.name);
		assert.deepEqual(noVariants, [], 'layouts.md leaves a layout\'s variants off its line');
		const plugins = fs.readdirSync(path.join(ROOT, 'lib', 'plugins')).filter((n) => fs.existsSync(path.join(ROOT, 'lib', 'plugins', n, `${n}.docs.md`)));
		assert.ok(plugins.length >= 10, `found ${plugins.length} plugin docs`);
		const unshipped = plugins.filter((n) => !fs.existsSync(path.join(KIT, 'plugins', `${n}.md`)) || !start.includes(`(./plugins/${n}.md)`));
		assert.deepEqual(unshipped, [], 'a plugin doc is missing from the pack or from layouts.md');
		// The universal parts and the front-matter registers (the owner: "agents also need to know
		// universal stuff too like below note, key insights").
		for (const rel of ['authoring/universal.md', 'authoring/registers.md']) assert.ok(fs.existsSync(path.join(KIT, rel)), `the pack does not carry ${rel}`);
		const base = fs.readFileSync(path.join(ROOT, 'lib', 'base', 'base.docs.md'), 'utf8').replace(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1[ \t]*$/gm, '');
		const patterns = base.split(/^## Auto-detected authoring patterns\s*$/m)[1].split(/^## /m)[0].split(/^### /m).slice(1).map((c) => c.split('\n')[0].trim());
		assert.ok(patterns.includes('Key Insight panel') && patterns.includes('Below-Note'), `base.docs.md's patterns: ${patterns.join(', ')}`);
		const unlisted = patterns.filter((h) => !start.includes(`[${h}](./authoring/universal.md#`));
		assert.deepEqual(unlisted, [], 'layouts.md leaves a universal part out');
		const keys = [...fs.readFileSync(path.join(ROOT, 'lib', 'base', 'base.registers.docs.md'), 'utf8').matchAll(/^## .*?`([a-z-]+):`/gm)].map((m) => m[1]);
		const unlistedKeys = keys.filter((k) => !start.includes(`\`${k}:\``));
		assert.deepEqual(unlistedKeys, [], 'layouts.md leaves a front-matter register out');
		const noInsight = components.filter((c) => !(c.authoring?.blocks || []).includes('key-insight')).map((c) => c.name);
		const unmarked = noInsight.filter((n) => !new RegExp(`\\[\`${n}\`\\][^\\n]*No key insight`).test(start));
		assert.deepEqual(unmarked, [], 'a layout that takes no key insight does not say so on its line');
	});

	/**
	 * Every skeleton start.md tells an agent to copy, and every example deck, lints with
	 * zero errors and zero warnings. The starter deck's kpi pills carried a pre-2026-10
	 * bare span for a month: three warnings in the one file the kit says to copy, and the
	 * pills printed as plain code.
	 */
	await t.test('start.md\'s deck, layouts.md skeletons and the example decks lint clean', () => {
		const { execFileSync } = require('node:child_process');
		const os = require('node:os');
		const layouts = readKit('layouts.md');
		const section = layouts.split(/^## \d+\. Skeletons/m)[1].split(/^## \d+\./m)[0];
		const blocks = [...section.matchAll(/```\n([\s\S]*?)\n```/g)].map((m) => m[1]);
		assert.ok(blocks.length >= 15, `layouts.md's skeleton section holds ${blocks.length} skeletons`);
		// start.md's own example deck is a whole file: front matter and three slides.
		const startDeck = readKit('start.md').match(/```markdown\n([\s\S]*?)\n```/)?.[1];
		assert.ok(startDeck && /^---\n/.test(startDeck), 'start.md carries a whole example deck');
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-pack-'));
		try {
			const deck = path.join(dir, 'skeletons.md');
			fs.writeFileSync(deck, `---\npalette: indaco\npagination: true\n---\n\n${blocks.join('\n\n---\n\n')}\n`);
			const startFile = path.join(dir, 'start-deck.md');
			fs.writeFileSync(startFile, `${startDeck}\n`);
			const examples = fs.readdirSync(path.join(KIT, 'examples')).filter((f) => f.endsWith('.md')).map((f) => path.join(KIT, 'examples', f));
			for (const file of [deck, startFile, ...examples]) {
				let out;
				try {
					out = execFileSync(process.execPath, [path.join(ROOT, 'tools', 'lint-deck.js'), '--json', file], { encoding: 'utf8' });
				} catch (e) {
					out = e.stdout;
				}
				const r = JSON.parse(out);
				const bad = r.findings.filter((f) => f.severity === 'error' || f.severity === 'warning').map((f) => `${path.basename(file)} slide ${f.slide}: ${f.rule}`);
				assert.deepEqual(bad, [], `${path.basename(file)} has lint errors or warnings`);
			}
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
	});

	/**
	 * The pack's flattened docs keep their code examples byte for byte, and every GitHub link
	 * they gain resolves. Until 2026-11-19 the link flattener rewrote links inside code too:
	 * `![](asset:team-offsite)` shipped as a GitHub URL, the avatars example's `![](marcus.jpg)`
	 * pointed at a file that never existed, and folder links went out as `blob/` URLs, which
	 * GitHub answers with 400.
	 */
	await t.test('flattened docs keep code examples verbatim and link only real repo paths', () => {
		assert.match(readKit('authoring/universal.md'), /`!\[\]\(asset:team-offsite\)`/);
		assert.match(readKit('plugins/avatars.md'), /^ {2}- !\[\]\(marcus\.jpg\)$/m);
		const files = ['start.md', 'layouts.md', 'authoring/universal.md', 'authoring/registers.md', ...fs.readdirSync(path.join(KIT, 'plugins')).map((f) => `plugins/${f}`)];
		for (const rel of files) {
			for (const m of readKit(rel).matchAll(/https:\/\/github\.com\/Laticent\/feybon\/(blob|tree)\/main\/([^)#\s]+)/g)) {
				const abs = path.join(ROOT, m[2]);
				assert.ok(fs.existsSync(abs), `${rel} links ${m[2]}, which is not in the repo`);
				assert.equal(m[1], fs.statSync(abs).isDirectory() ? 'tree' : 'blob', `${rel} links ${m[2]} as ${m[1]}/`);
				assert.ok(!m[2].endsWith('/'), `${rel} links ${m[2]} with a trailing slash, which GitHub answers with 400`);
			}
		}
	});

	/**
	 * What a model writing from start.md alone needed and did not find (the no-spend stand-in
	 * eval, 2026-11-19): speaker notes need their syntax, a kpi pill's color comes from the row,
	 * and a data deck needs a chart skeleton.
	 */
	await t.test('layouts.md teaches what a model writing from the pack needs', () => {
		const start = readKit('layouts.md');
		const skel = start.split(/^## \d+\. Skeletons/m)[1].split(/^## \d+\./m)[0];
		// The bookend skeletons carry no `silent`: each manifest's `chrome` field sets the frame it
		// wants (`title` drops the header and page number, `closing` the page number), and an author
		// who wants the whole frame gone adds `silent`, as the worked decks do.
		assert.match(skel, /^<!-- @meta\{title\} -->$/m, 'title skeleton defers to its manifest chrome');
		assert.match(skel, /^<!-- @meta\{closing\} -->$/m, 'closing skeleton defers to its manifest chrome');
		// The four notes, named (engineering/decisions/2026-11-20-four-notes.md); a plain comment reaches nothing.
		assert.match(start, /`<!-- @note\{Pause here for questions\.\} -->` is the speaker note/);
		for (const name of ['say', 'alt', 'handout']) assert.ok(start.includes(`\`<!-- @${name}{…} -->\``), `layouts.md teaches @${name}`);
		assert.doesNotMatch(start, /<!-- (?:say|describe|reader): /, 'layouts.md teaches no retired note key');
		assert.doesNotMatch(readKit('start.md'), /<!-- (?:say|describe|reader): /, 'start.md teaches no retired note key');
		assert.match(start, /`kpi` row.s first pill takes its color from the row.s POSITION/);
		assert.doesNotMatch(skel, /`\{(Board|Audit|Investor)\}`/, 'kpi skeleton carries no decorative pills');
		for (const chart of ['bar', 'piechart']) assert.match(skel, new RegExp(`^### ${chart}$`, 'm'), `a ${chart} skeleton`);
		// Which kpi rows draw the warning color is kpi.styles.css's nth-child hooks. The first
		// real-model run put `{Breaching}` on a row `kpi attention` draws green with a check.
		const css = fs.readFileSync(path.join(ROOT, 'lib', 'layouts', 'evidence', 'kpi', 'kpi.styles.css'), 'utf8');
		const warnRows = (variant) =>
			[...css.matchAll(/((?:section\.kpi\.[a-z]+ > \.cell-stage > ol > li:nth-child\(\d\),?\s*)+)\{[^}]*--fey-pill-bg: var\(--state-warn-hue\)/g)]
				.flatMap((m) => [...m[1].matchAll(new RegExp(`kpi\\.${variant} > \\.cell-stage > ol > li:nth-child\\((\\d)\\)`, 'g'))].map((r) => Number(r[1])))
				.sort();
		assert.deepEqual(warnRows('attention'), [1]);
		assert.deepEqual(warnRows('ops'), [1, 3]);
		assert.deepEqual(warnRows('compliance'), [3]);
		assert.match(start, /`kpi attention` draws row 1 in\s+the warning color; `kpi ops` rows 1 and 3; `kpi compliance` row 3/);
		assert.match(start, /`big-number` and `quote` take an optional `## ` claim/);
		assert.match(start, /A `kpi` key insight \(`>`\) fits only with 3 rows, and never on `kpi ops`/);
		assert.match(start, /^- `profile:` \(`general` · `teaching` · `mission`\)/m, 'the profile key the canon names');
		const solo = readKit('paste/feybon-instructions-solo.md');
		// The bodied-row rule names exactly the layouts lint holds to a nested body (split slots and
		// number slots), never `agenda`, which reads one list level (eval run 46032981944).
		const ls = require(path.join(ROOT, 'lib', 'core', 'list-shapes.js'));
		const bodied = [...ls.SPLIT_SLOT_LAYOUTS, ...ls.NUMBER_SLOT_LAYOUTS];
		for (const text of [solo, readKit('start.md')]) {
			// start.md folds this rule into its nest line, so read only the "a row on … always has a body" clause.
			const clause = text.match(/a row on ((?:`[a-z0-9-]+`(?:, )?)+) always has a body/i);
			assert.ok(clause, 'the bodied-row rule is present');
			const named = [...clause[1].matchAll(/`([a-z0-9-]+)`/g)].map((m) => m[1]);
			assert.ok(named.length && named.every((n) => bodied.includes(n)), `the bodied-row rule names ${named.join(', ')}; lint requires a body only on ${bodied.join(', ')}`);
			assert.ok(!named.includes('agenda'), 'agenda reads one list level; its rows take no body');
		}
		// The nest rule names every listed layout where lint makes `- **Title.** body` an error
		// (card-style-inline-title: CARD_STYLE_LAYOUTS and LEDGER_LAYOUTS), less agenda. Until
		// 2026-11-27 start.md said only "card layouts", which does not reach list-tabular.
		const startText = readKit('start.md');
		const listedHere = [...startText.split(/^## \d+\. The \d+ common layouts/m)[1].split(/^## /m)[0].matchAll(/^- ([a-z0-9-]+):/gm)].map((m) => m[1]);
		const inlineError = new Set([...ls.CARD_STYLE_LAYOUTS, ...ls.LEDGER_LAYOUTS]);
		const want = listedHere.filter((n) => inlineError.has(n) && n !== 'agenda');
		const nestLine = startText.split('\n').find((l) => /nest the body under the title/.test(l));
		assert.ok(nestLine, 'start.md carries the nest rule');
		const missing = want.filter((n) => !nestLine.includes(`\`${n}\``));
		assert.deepEqual(missing, [], 'a listed layout where inline bold is a lint error is not in the nest rule');
		// And the one-level layouts in that set (list contract depth 1, e.g. agenda) are named as
		// plain rows: a nested body is dropped there, and inline bold is still an error.
		const { listContractFor } = require(path.join(ROOT, 'lib', 'core', 'list-contract.js'));
		const oneLevel = listedHere.filter((n) => inlineError.has(n) && listContractFor([n])?.depths === 1);
		assert.ok(oneLevel.includes('agenda'), `one-level: ${oneLevel.join(', ')}`);
		const plainClause = nestLine.match(/; ((?:`[a-z0-9-]+`(?:, )?)+) rows are one plain line/);
		assert.ok(plainClause, 'the nest rule says which rows are one plain line');
		const unplain = oneLevel.filter((n) => !plainClause[1].includes(`\`${n}\``));
		assert.deepEqual(unplain, [], 'a one-level layout is not named as plain rows');
		assert.doesNotMatch(solo, /statement layout|ledger or split row/, 'no rule names a class of layout it never lists');
	});
});
