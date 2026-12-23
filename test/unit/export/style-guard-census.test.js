/**
 * THE GUARD CENSUS — HARD RULE #22, stylesheet channel.
 *
 * WHY THIS FILE EXISTS, AND WHY IT IS A CENSUS RATHER THAN A BEHAVIORAL TEST.
 *
 * `sanitizeStyleText` is called at a handful of sites across the export surface. Some of
 * those calls are killed by a real behavioral test (delete the call, a test goes red);
 * several are NOT, and the governing note says so plainly rather than pretending otherwise
 * (`engineering/decisions/2026-08-17-theme-css-is-a-preview-sink.md` §9.5). The unkilled ones
 * are the look-diagram scratch page (it needs a mermaid `look:` deck no fixture has), the
 * player's base64 font re-wrap, and `player-core.mjs`'s three re-serialization points.
 *
 * "No test kills it" is a real hazard here and not a theoretical one:
 *
 *   - The three gates that enforce #22 are all TEXT MATCHERS over a file or an element body.
 *     Deleting one call in a file that still calls the guard elsewhere produces ZERO gate
 *     errors — measured, twice, by two independent reviewers.
 *   - This very PR called two of these sites "depth" and was WRONG about one of them: css-tree
 *     normalizes `<\/style` back into a live terminator, so the prune re-wrap turned out to be
 *     a second real breakout. A judgment that a guard is unnecessary has a bad track record on
 *     exactly this code.
 *   - One "depth" argument rests on a THIRD-PARTY behavioral contract — DOMPurify dropping a
 *     `style=` attribute whose value carries the terminator, which closes the
 *     `hoistInlineLightDark` path upstream of `player-core.mjs`. `package.json` pins DOMPurify
 *     with a caret and the repo auto-merges semver-minor dependency bumps without a human
 *     reading the diff. So that assumption can change overnight, unattended, against a suite
 *     that stays green with all three of those guards removed.
 *
 * So this file pins the guard COUNT per file, by value. It cannot tell you a guard is in the
 * right place — that is what the behavioral tests do — but it makes "a guard quietly
 * disappeared" impossible to land silently, which is the failure mode the gates cannot see.
 * Adding or removing a sink is then a deliberate edit here, with a reason, in review.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..', '..');

/**
 * file → { guards, why }
 *
 * `guards` — how many `sanitizeStyleText(` CALL sites the file has (comments and the import
 *            line excluded; see `countGuards`).
 * `why`    — what those calls are, and which `<style>` in the file deliberately has none, so
 *            an unguarded sink is a stated decision rather than an oversight.
 */
const CENSUS = {
	'lattice.js': {
		guards: 5,
		why:
			'page scaffold, look-diagram scratch page, and the --read reading-article sheet are guarded ' +
			'(the two --player prune re-wraps moved into lib/export/player-prune.js on 2026-10-16). ' +
			"The reading-article one is belt and braces rather than a live " +
			'sink — READING_ARTICLE_CSS is a fixed module constant with no interpolation, so it is in ' +
			'the same class as embeddedFontsStyle() below. It is guarded anyway because it is the one ' +
			'of the two a future change is likely to make dynamic (a palette or measure threaded into ' +
			'it), and a guard already at the call site is cheaper than noticing that it is now needed. ' +
			'The sheet that stays UNGUARDED is embeddedFontsStyle() — a fixed face manifest from ' +
			'lib/fonts/text-faces.js plus base64, neither of which can contain `<`. The fourth and ' +
			'fifth are KaTeX\'s stylesheet, inlined on a math deck (followups.d/2439): its rules ' +
			'(`#lattice-katex`) and its faces (appended to the font block as data: URIs). Package ' +
			'bytes read off disk rather than author text, but a file the page did not write, so each ' +
			'half is guarded where it is embedded.',
	},
	'lib/export/lens-guard.js': {
		guards: 1,
		why:
			'the #2053 check (lens export) renders the deck and the lens deck in the export\'s browser to compare computed ' +
			'style; its page embeds the export\'s own stylesheet, which carries author CSS, so the one sheet is guarded.',
	},
	'lib/export/lens-handover.js': {
		guards: 1,
		why:
			'the hand-over page (--player --lenses) carries one fixed sheet of its own; it is a constant, guarded where it is ' +
			'embedded anyway, so a later change that threads a value into it is already covered. The players it holds are ' +
			'finished player documents in a sandboxed frame, each sanitized by its own export.',
	},
	'lib/export/player-core.mjs': {
		guards: 3,
		why:
			'the KaTeX block, the deck block rebuilt after themeDualMode+minifyCss, and the dual-mode ' +
			'block. The fourth is playerCss(), this file\'s own chrome, interpolating only canvas numbers. ' +
			'The fifth, the Read·Article math overflow guard added beside an already-inline KaTeX sheet, ' +
			'is a fixed constant (`mathArticleCss`) with no interpolation — keep it one.',
	},
	'lib/export/player-prune.js': {
		guards: 2,
		why:
			'both post-prune re-wraps in prunePlayerHtml, the one orchestration the CLI and the Studio ' +
			'share since 2026-10-16 (it replaced a guarded twin in each host) — css-tree undoes the ' +
			'escape, so these own the terminator outright.',
	},
	'docs/src/components/studio/share-export.ts': {
		guards: 5,
		why: 'the self-contained doc (fonts, the composed deck sheet, and KaTeX made self-contained as the CLI makes it: its rules in #lattice-katex and its faces in the font block) and the finish block spliced into shared markdown.',
	},
	'docs/src/components/studio/export/deck-export.js': {
		guards: 1,
		why:
			'exportMarp — a saved library theme written as palettes/<name>.css in the Marp bundle, which the ' +
			"recipient's Marp wraps in a <style>. (The Markdown export embeds nothing since 2026-11-16.)",
	},
	'lib/layout/bridge.js': {
		guards: 1,
		why: 'layoutBlock — model-authored layout CSS spliced into markdown handed to a recipient.',
	},
	'docs/src/playground/deck-preview.js': {
		guards: 2,
		why:
			'the Playground preview builder: the font-face <style> and the composed theme block. ' +
			'TWO sinks in one file, which is exactly the shape `checkPreviewHtmlSinks` cannot pin — ' +
			'it is file-scoped, so either call could be deleted and the gate would still certify it.',
	},
	'docs/src/playground/single-slide-render.ts': {
		guards: 1,
		why:
			'the single-slide preview builder (landing islands, specimens, the Studio editor): ' +
			'styleElementText(), the ONE funnel every resident <style> passes through — the composed ' +
			'theme CSS (whose comment header carries a model-populated description), the deck\'s front-matter ' +
			'`style:` (#4485) and the author\'s live layout styles, inlined on the fallback path and swapped on the restyle path. ' +
			'Joined the census when the file moved into docs/src/playground with the other preview ' +
			'code (engineering/decisions/2026-10-11-codebase-structure.md); one call, so deleting it ' +
			'leaves both channels raw, which `checkPreviewHtmlSinks` (file-scoped) would not see.',
	},
	'docs/src/playground/snapshot-cache.js': {
		guards: 3,
		why:
			'both captures and the storage boundary, mirroring the html channel in the same file. ' +
			'The CSSOM TWIN of the css-tree re-wrap: `rule.cssText` normalizes `<\\/style` back into a ' +
			'live terminator (measured in Chromium 131), so the snapshot owes the guard at the ' +
			're-serialization however the preview document upstream was assembled. Neither a preview ' +
			'builder nor a document assembler, so NEITHER text-matching gate can see this file — the ' +
			'census is the only pin it has.',
	},
	'docs/src/components/studio/article-projection.ts': {
		guards: 1,
		why:
			'scopedArticleCss — the Reading view\'s deck sheet, a <style> in the app\'s TOP-LEVEL document ' +
			'built from theme and author CSS. It follows a css-tree parse→generate (scopeReHostedCss), which ' +
			'normalizes `<\\/style` back into a live terminator, so the guard runs last. ReadArticle.tsx ' +
			'renders it as a React text child, which is structural safety on top, not instead.',
	},
	'docs/src/components/studio/saved-slide.ts': {
		guards: 1,
		why:
			'captureSavedSlide — the saved slide (#3644): the live preview frame\'s stylesheet rules, re-serialized from ' +
			'the CSSOM (`rule.cssText`, which can turn `<\\/style` back into a live terminator) into the one <style> of a ' +
			'copy the Studio shell paints before any module loads. Neither a preview builder nor an export path, so the ' +
			'census is its pin; the copy also renders in a sandbox without scripts, which is defense in depth, not instead.',
	},
	'docs/src/components/studio/deck-render.ts': {
		guards: 1,
		why:
			'buildDeckRender: deckPart() guards the deck\'s front-matter `style:` (#4485) before it joins the composed ' +
			'sheet every Studio surface reads (preview frames, Present, the Stage window, the PDF/Images/PPTX exports). ' +
			'One call serves both the scoped and the flat sheet; author text, so deleting it would hand a `</style>` ' +
			'in the front matter straight to every export.',
	},
	'docs/src/components/studio/present/stage-window.js': {
		guards: 1,
		why:
			'buildStageDoc — the Stage window / rehearsal stage embeds the deck\'s composed CSS, and under ' +
			'`standalone` that document is a WINDOW the room reads rather than an iframe. ' +
			'A #1718 preview builder rather than an export path, censused here because the anti-vacuity ' +
			'arm below found it and a census that skipped it would not describe the surface it claims to.',
	},
};

/**
 * `sanitizeStyleText(` CALL sites, with comments and the import/require line removed first.
 *
 * Stripping comments is not cosmetic here: the gates that enforce #22 are text matchers over
 * a whole file or a whole element body, and a mention inside a comment satisfies them — a
 * measured evasion. A census that counted comment mentions would inherit the same blind spot
 * it exists to cover for.
 */
function countGuards(src) {
	const code = src
		.replace(/\/\*[\s\S]*?\*\//g, '')          // block comments
		.replace(/^\s*\/\/.*$/gm, '')                // line comments
		.replace(/^\s*(?:import|const)\b[^\n]*sanitize-style-text[^\n]*$/gm, ''); // the import itself
	return (code.match(/sanitizeStyleText\s*\(/g) || []).length;
}

for (const [rel, expected] of Object.entries(CENSUS)) {
	test(`${rel} — guard census (HARD RULE #22)`, () => {
		const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
		assert.equal(
			countGuards(src),
			expected.guards,
			`${rel} has ${countGuards(src)} sanitizeStyleText call sites, the census says ${expected.guards}. ` +
				`If you REMOVED one: a </style> in caller CSS ends the element and the remainder is parsed as ` +
				`markup — in an export that is a beacon in every copy the recipient opens. If you ADDED a sink: ` +
				`update this census with the reason. Never "fix" this by editing the number alone.\n` +
				`Census reason for this file: ${expected.why}`,
		);
	});
}

// A WORKING TREE IS NOT A FROZEN TREE, and this walk reads one. `tools/check-lint-coverage.js`
// used to write its probe files into every directory Biome checks and remove them within the
// same run, so a `npm run build` overlapping this suite made a file exist at `readdirSync` and
// be gone at `readFileSync`; this test failed exactly that way on
// `docs/src/components/studio/lint-teeth-probe-20d718e66ed4.ts` (#2117). The probes now go into
// a temp mirror; other processes (builders, editors) can still delete a file mid-walk.
//
// Only ENOENT is swallowed, and only for a path the walk itself just listed. The census
// keeps every tooth: a file that EXISTS and is unreadable still throws, and a file that
// disappeared cannot be a call site anyone needs to census.
const statOrNull = (p) => {
	try {
		return fs.statSync(p);
	} catch (e) {
		if (e.code === 'ENOENT') return null;
		throw e;
	}
};
const readdirOrNull = (p) => {
	try {
		return fs.readdirSync(p, { withFileTypes: true });
	} catch (e) {
		if (e.code === 'ENOENT') return null;
		throw e;
	}
};
const readOrNull = (p) => {
	try {
		return fs.readFileSync(p, 'utf8');
	} catch (e) {
		if (e.code === 'ENOENT') return null;
		throw e;
	}
};

test('the census covers every file that calls the guard outside docs/src preview builders', () => {
	// Anti-vacuity: if a new export-surface file starts calling sanitizeStyleText and is not in
	// the census, the census stops describing the surface it claims to describe.
	// `docs/src/playground` joined these roots with the CSSOM twin (snapshot-cache.js): the
	// snapshot's css crosses localStorage and is replayed into the TOP docs document, and the
	// file is invisible to all three text-matching gates (it is not a preview builder and it
	// assembles no document), so the census is its only durable pin.
	const roots = ['lattice.js', 'lib/export', 'lib/layout', 'docs/src/components/studio', 'docs/src/playground'];
	const found = [];
	const walk = (abs) => {
		// Every step is vanish-tolerant, not just the read: an optional chain on the stat
		// alone falls straight through into `readdirSync`, which then throws the ENOENT the
		// guard was there to absorb.
		const st = statOrNull(abs);
		if (!st) return;
		if (st.isFile()) return void check(abs);
		const entries = readdirOrNull(abs);
		if (!entries) return;
		for (const e of entries) {
			if (e.name === 'node_modules' || e.name === 'dist') continue;
			const p = path.join(abs, e.name);
			if (e.isDirectory()) walk(p);
			// `*.generated.js` / `*.generated.mjs` are BUNDLER OUTPUT (esbuild inlines lib/core/sanitize-style-text.mjs
			// into several of them). A count there tracks a build step rather than a decision, and
			// churns on every re-bundle — the census is about call sites someone chose to write.
			else if (/\.generated\.[cm]?js$/.test(e.name)) continue;
			else if (/\.(?:js|ts|tsx|mjs|cjs)$/.test(e.name)) check(p);
		}
	};
	const check = (p) => {
		const rel = path.relative(ROOT, p).split(path.sep).join('/');
		if (/\.test\.(?:ts|js)$/.test(rel)) return;
		const src = readOrNull(p);
		if (src !== null && /sanitizeStyleText\s*\(/.test(src)) found.push(rel);
	};
	for (const r of roots) walk(path.join(ROOT, r));
	const uncensused = found.filter((f) => !CENSUS[f]);
	assert.deepEqual(
		uncensused,
		[],
		`these files guard a stylesheet sink but are not in the census — add them with their reason: ${uncensused.join(', ')}`,
	);
});

/**
 * THE THIRD-PARTY ASSUMPTION the census cannot pin by counting.
 *
 * `player-core.mjs`'s three guards are called "depth" in the governing note (§9.3) on the
 * strength of one measured fact: the only route that survives an HTML parse with a live
 * terminator intact is `hoistInlineLightDark`, which lifts an inline `style=` ATTRIBUTE (not
 * RAWTEXT, so a `</style>` in it is preserved) into the dual-mode block — and DOMPurify drops
 * that attribute outright when its value carries the payload, one layer upstream.
 *
 * That is a THIRD-PARTY behavioral contract, not a property of our code. `package.json` pins
 * DOMPurify with a caret, and a green semver-minor bump merges in a batch on the owner's word
 * with no one reading the package's diff. So the assumption holding three guards'
 * necessity at bay can change with one routine merge. This arm turns that from a silent
 * regression into a red dependency PR.
 *
 * If this test ever fails: DO NOT relax it. It means the attribute channel is live again and
 * `player-core.mjs`'s guards stopped being depth and became the fix.
 */
test('DOMPurify still drops a `style=` attribute carrying the element terminator', async () => {
	const [{ createSlideSanitizer }, DOMPurify, { JSDOM }] = await Promise.all([
		import('../../../lib/core/sanitize-slide-html.mjs'),
		import('dompurify').then((m) => m.default ?? m),
		import('jsdom'),
	]);
	const sanitize = createSlideSanitizer(DOMPurify, new JSDOM('').window);

	// Control: a benign light-dark() attribute must SURVIVE, or the arm below proves nothing —
	// a sanitizer that dropped every style attribute would pass it vacuously.
	const benign = sanitize('<section data-lattice-slide="1" style="color:light-dark(#fff,#000)"><h1>x</h1></section>');
	assert.match(benign, /style="color:light-dark\(#fff,#000\)"/, 'a benign inline style must survive — else the payload arm is vacuous');

	// Every shape that would reach hoistInlineLightDark carrying a live terminator.
	const payloads = [
		`--a:light-dark(#fff,#000);--b:"</style><img src=x>"`,
		`--a:light-dark(#fff,'</style><img src=x>')`,
		`--a:light-dark(#fff,#000);--b:"</STYLE><img src=x>"`,
		`--a:light-dark(#fff,#000);--b:"</style/"`,
		`--a:light-dark(#fff,#000);background:url("</style><img src=x>")`,
	];
	for (const p of payloads) {
		const out = sanitize(`<section data-lattice-slide="1" style="${p.replace(/"/g, '&quot;')}"><h1>x</h1></section>`);
		assert.doesNotMatch(out, /<\/style/i, `DOMPurify let a live terminator through an inline style attribute: ${p}`);
		assert.doesNotMatch(out, /style=/, `the style attribute survived carrying a payload — the hoist path is live again: ${p}`);
	}
});
