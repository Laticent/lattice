/**
 * Integration: the `--player` self-contained HTML export. Renders a real
 * state-chart deck (dynamic components that draw their SVG in the BROWSER at load)
 * and asserts the shipped `.html` is a portable, offline, secure player:
 *   - dynamic components are BAKED to static SVG (§A2b) — the state-chart edges the
 *     browser drew are captured, not shipped as a dead script that leaves it blank;
 *   - zero `file://` references (fully self-contained / offline);
 *   - exactly ONE executable <script> (the player), under a sha256-pinned CSP;
 *   - the verbatim source rides in the lattice-doc envelope (lossless re-import).
 * Slow tier (spawns Chromium to render + inflate).
 */

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { JSDOM } = require('jsdom');

describe('html-player export (--player)', () => {
	const ROOT = path.join(__dirname, '..', '..', '..');
	const EMULATOR = path.join(ROOT, 'lattice.js');
	const DECK = path.join(ROOT, 'examples', 'state-chart.md');
	const TIMEOUT = 120000;

	let html;
	test.before(() => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-player-'));
		const out = path.join(dir, 'deck.pdf');
		const r = spawnSync(process.execPath, [EMULATOR, DECK, out, '--quiet', '--player'], {
			cwd: ROOT, encoding: 'utf8', env: { ...process.env }, timeout: TIMEOUT,
		});
		assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
		html = fs.readFileSync(out.replace(/\.pdf$/, '.html'), 'utf8');
	}, { timeout: TIMEOUT });

	test('state-chart figures are baked to static SVG (browser-drawn edges captured)', () => {
		const doc = new JSDOM(html).window.document;
		const figs = [...doc.querySelectorAll('.state-chart-figure')];
		assert.ok(figs.length >= 1, 'the deck has state-chart figures');
		const baked = figs.filter((f) => (f.querySelector('svg')?.querySelectorAll('path, line, polygon, rect').length || 0) > 0);
		assert.ok(baked.length >= figs.length - 1, `most state-charts baked (${baked.length}/${figs.length}); a script-stripped player would bake 0`);
	});

	test('the file is fully self-contained — zero file:// references', () => {
		assert.doesNotMatch(html, /file:\/\//, 'no file:// asset survives in the shipped player');
	});

	test('exactly one executable script, under a sha256-pinned CSP', () => {
		const exec = html.match(/<script(?![^>]*type="application\/lattice\+json")[^>]*>/gi) || [];
		assert.equal(exec.length, 1, 'only the single hashed player script executes (dynamic-component scripts stripped)');
		assert.match(html, /<meta http-equiv="Content-Security-Policy"[^>]*script-src 'sha256-/);
		assert.match(html, /default-src 'none'/);
	});

	test('the verbatim source envelope round-trips losslessly', () => {
		const { parseEnvelope } = require(path.join(ROOT, 'lib', 'core', 'lattice-doc.js'));
		const source = fs.readFileSync(DECK, 'utf8');
		assert.equal(parseEnvelope(html).source, source, 'the embedded source is byte-identical to the deck');
	});

	// P6 — used-selector CSS prune. This asserts the REAL end-to-end result: the
	// emulator matched selectors in Chromium, pruned, and its computed-style GATE
	// passed (a gate failure ships the FULL ~452 KB block, so a shrunk block IS the
	// gate's pass certificate — pruned CSS that renders identically).
	test('the inlined lattice CSS is pruned to the used selectors (gate passed)', () => {
		const { isPruneSkippedStyle } = require(path.join(ROOT, 'lib', 'export', 'player-prune.js'));
		const blocks = [...html.matchAll(/<style([^>]*)>([\s\S]*?)<\/style>/gi)];
		let css = '';
		for (const b of blocks) {
			if (/lattice-embedded-fonts/.test(b[1])) continue;
			// The dual-mode block is NOT the deck stylesheet and can be larger than it (it
			// repeats the token body once per scheme scope). Selecting the deck CSS by size
			// alone silently picked it up instead, and this assertion then measured the wrong
			// block. The non-deck blocks (this one, and the hoisted-asset block) are excluded by
			// id, through the same list the prune hosts use.
			if (isPruneSkippedStyle(b[1])) continue;
			if (b[2].length > css.length) css = b[2];
		}
		const fullMin = fs.readFileSync(path.join(ROOT, 'dist', 'lattice-min.css'), 'utf8');
		assert.ok(css.length > 3000, 'the deck still ships a real stylesheet');
		assert.ok(
			css.length < fullMin.length * 0.7,
			`pruned CSS (${css.length}) is well under the full contract (${fullMin.length}) — prune applied + gate passed`,
		);
		// Essentials survive: the token :root in the pruned block, and the embedded
		// @font-face faces (which live in the un-pruned #lattice-embedded-fonts block).
		assert.match(css, /:root\{/, 'the token :root block survives (all --tokens kept)');
		assert.match(html, /id="lattice-embedded-fonts"[^>]*>[\s\S]*?@font-face/, 'the CSS prune leaves the embedded font faces in place');
		assert.equal((css.match(/\/\*/g) || []).length, 0, 'still comment-free (minify held)');
	});

	// P6 — used-family FONT prune. A non-sketch deck must NOT ship the sketch hand
	// faces (Caveat / Shantell). The state-chart deck uses no sketch finish.
	test('a non-sketch deck drops the unused sketch font faces', () => {
		const fontBlock = (html.match(/id="lattice-embedded-fonts"[^>]*>([\s\S]*?)<\/style>/) || [])[1] || '';
		const faces = (fontBlock.match(/@font-face/g) || []).length;
		assert.ok(faces > 0 && faces < 17, `pruned to the used faces (${faces}/17), sketch pair dropped`);
		assert.doesNotMatch(fontBlock, /font-family:\s*['"]?Caveat/i, 'Caveat (sketch display) is not shipped');
		assert.doesNotMatch(fontBlock, /font-family:\s*['"]?Shantell/i, 'Shantell (sketch body) is not shipped');
	});
});

// The user contract, on the REAL surface: a deck that USES the sketch finish must
// keep its hand fonts. Renders examples/sketch.md and asserts Caveat + Shantell ship.
describe('html-player export — honors sketch fonts', () => {
	const ROOT = path.join(__dirname, '..', '..', '..');
	const EMULATOR = path.join(ROOT, 'lattice.js');
	const DECK = path.join(ROOT, 'examples', 'sketch.md');
	const TIMEOUT = 120000;
	let html;
	test.before(() => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-sketch-'));
		const out = path.join(dir, 'deck.pdf');
		const r = spawnSync(process.execPath, [EMULATOR, DECK, out, '--quiet', '--player'], {
			cwd: ROOT, encoding: 'utf8', env: { ...process.env }, timeout: TIMEOUT,
		});
		assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
		html = fs.readFileSync(out.replace(/\.pdf$/, '.html'), 'utf8');
	}, { timeout: TIMEOUT });

	test('the sketch hand faces (Caveat + Shantell) are kept', () => {
		const fontBlock = (html.match(/id="lattice-embedded-fonts"[^>]*>([\s\S]*?)<\/style>/) || [])[1] || '';
		assert.match(fontBlock, /font-family:\s*['"]?Caveat/i, 'Caveat (sketch display) IS shipped for a sketch deck');
		assert.match(fontBlock, /font-family:\s*['"]?Shantell/i, 'Shantell (sketch body) IS shipped for a sketch deck');
	});
});

// Mermaid reaches the shipped file as a SELF-STYLED svg with native <text> labels.
// The player sanitizes its slide DOM, and that sanitizer bars the two things a Mermaid
// svg leans on: the `<style>` mermaid injects into it, and `<foreignObject>` — which is
// where EVERY node/edge/cluster label lives. Unbaked, the diagram shipped as shapes and
// arrows with no words at all, on every deck, on both export hosts. So the assertion
// that matters is not "an svg is present" but "the label TEXT is present, and no
// foreignObject is left for the sanitizer to take."
describe('html-player export — Mermaid labels survive the sanitizer', () => {
	const ROOT = path.join(__dirname, '..', '..', '..');
	const EMULATOR = path.join(ROOT, 'lattice.js');
	const DECK = path.join(ROOT, 'examples', 'mermaid-diagram-surface.md');
	const TIMEOUT = 180000;
	let doc;
	test.before(() => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-mermaid-player-'));
		const out = path.join(dir, 'deck.pdf');
		const r = spawnSync(process.execPath, [EMULATOR, DECK, out, '--quiet', '--player'], {
			cwd: ROOT, encoding: 'utf8', env: { ...process.env }, timeout: TIMEOUT,
		});
		assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
		doc = new JSDOM(fs.readFileSync(out.replace(/\.pdf$/, '.html'), 'utf8')).window.document;
	}, { timeout: TIMEOUT });

	test('every diagram label is native SVG text, not a stripped foreignObject', () => {
		const svgs = [...doc.querySelectorAll('.mermaid-svg svg, .mermaid svg')];
		assert.ok(svgs.length >= 1, 'the deck ships rendered diagram SVGs');
		for (const svg of svgs) {
			assert.equal(svg.querySelectorAll('foreignObject').length, 0, 'no foreignObject survives into the player');
			assert.ok(svg.querySelectorAll('text').length > 0, 'the diagram carries <text> labels');
		}
		// The deck's own words, not just "some text node exists".
		const text = svgs.map((s) => s.textContent.replace(/\s+/g, ' ')).join(' ');
		assert.match(text, /Read the deck/, 'a node label from the deck source is readable in the shipped svg');
		assert.match(text, /Resolve the band/);
	});

	test('the diagram is self-styled — it does not depend on the <style> the sanitizer removes', () => {
		const svg = doc.querySelector('.mermaid-svg svg, .mermaid svg');
		assert.equal(svg.querySelectorAll('style').length, 0, "mermaid's own <style> does not survive (it never could)");
		const painted = [...svg.querySelectorAll('path, rect, polygon')].filter((el) => /(?:^|;)\s*(?:fill|stroke):/.test(el.getAttribute('style') || ''));
		assert.ok(painted.length > 0, 'paint is inlined on the shapes, so losing the <style> costs nothing');
	});
});

// P3c — Present geometry on the REAL surface. String-presence tests can't catch a
// clipped/off-screen slide (the box-sizing regression + the pre-existing mobile
// horizontal off-screen both hid behind "the CSS shipped"). Drive the actual player
// in Chromium and assert the active present slide sits WITHIN the stage at desktop
// AND mobile widths.
describe('html-player export — Present fits the viewport (P3c)', () => {
	const ROOT = path.join(__dirname, '..', '..', '..');
	const EMULATOR = path.join(ROOT, 'lattice.js');
	const DECK = path.join(ROOT, 'examples', 'html-player.md');
	const TIMEOUT = 120000;
	let file;
	let puppeteer;
	let browser;
	test.before(async () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-geom-'));
		const out = path.join(dir, 'deck.pdf');
		const r = spawnSync(process.execPath, [EMULATOR, DECK, out, '--quiet', '--player'], {
			cwd: ROOT, encoding: 'utf8', env: { ...process.env }, timeout: TIMEOUT,
		});
		assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
		file = require('node:url').pathToFileURL(out.replace(/\.pdf$/, '.html')).href;
		puppeteer = require('puppeteer');
		browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
	}, { timeout: TIMEOUT });
	test.after(async () => {
		if (browser) await browser.close();
	});

	async function activeSlideRect(w, h) {
		const page = await browser.newPage();
		await page.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: w < 800, hasTouch: w < 800 });
		await page.goto(file, { waitUntil: 'networkidle0' });
		// The signal the rect follows: the player's fit() has published the Present scale, and the fonts are in.
		await page.waitForFunction(() => document.fonts.status === 'loaded' && !!document.querySelector('.lp-frame.lp-active')
			&& getComputedStyle(document.documentElement).getPropertyValue('--lp-fit-present').trim() !== '');
		const rect = await page.evaluate(() => {
			// The active slide's FRAME wrapper is what present toggles visible (the section
			// inside keeps its own JS-driven transform:scale) — see player-core.mjs .lp-frame.
			const s = document.querySelector('.lp-frame.lp-active section[data-lattice-slide]');
			const r = s.getBoundingClientRect();
			return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, iw: window.innerWidth, ih: window.innerHeight };
		});
		await page.close();
		return rect;
	}

	test('the present slide is on-screen horizontally at desktop AND mobile widths', async () => {
		for (const [w, h] of [[1280, 800], [390, 844]]) {
			const r = await activeSlideRect(w, h);
			// A ~1px scale-rounding bleed is fine; a whole slide off-screen (the mobile bug) is not.
			assert.ok(r.left >= -1 && r.right <= r.iw + 1, `[${w}×${h}] slide is within the viewport horizontally (left ${r.left.toFixed(0)}, right ${r.right.toFixed(0)} of ${r.iw})`);
			assert.ok(r.top >= 47, `[${w}×${h}] slide sits below the 48px bar (top ${r.top.toFixed(0)})`);
		}
	}, { timeout: TIMEOUT });
});

// #1577 — a deck's OWN canvas survives the export, ON EVERY PR.
//
// The player hardcoded 1280×720, so any deck declaring a non-default `size:` exported laid out
// for its real canvas and then crushed into an HD box: ~3× oversized, unreadable. It survived
// from the player's first release across ~80 committed decks because it was INVISIBLE — the
// same run's PDF was correct, so nothing and nobody looked at the webpage.
//
// This cell exists because the fix's own real-surface proof lives in `tools/verify-player-input.mjs`,
// which is on-demand and gates nothing. A change whose entire lesson is "the defect survived
// because nothing automatically looked" must not leave its proof somewhere nothing automatically
// runs. The block above already spawns the real CLI and drives Chromium on every PR — it just
// did it against a DEFAULT-size deck, the one deck in the space that could never catch this.
//
// Mutation-checked: deleting `width: slideW, height: slideH` from the CLI host passes the entire
// unit suite AND the rest of this file. This is the cell that fails.
describe('html-player export — a declared `size:` reaches the player (#1577)', () => {
	const ROOT = path.join(__dirname, '..', '..', '..');
	const EMULATOR = path.join(ROOT, 'lattice.js');
	// A portrait deck: small, committed, and a canvas that differs from HD on BOTH axes.
	const DECK = path.join(ROOT, 'examples', 'social-portrait.md');
	const TIMEOUT = 120000;
	let html;
	test.before(() => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-canvas-'));
		const out = path.join(dir, 'deck.pdf');
		const r = spawnSync(process.execPath, [EMULATOR, DECK, out, '--quiet', '--player'], {
			cwd: ROOT, encoding: 'utf8', env: { ...process.env }, timeout: TIMEOUT,
		});
		assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
		html = fs.readFileSync(out.replace(/\.pdf$/, '.html'), 'utf8');
	}, { timeout: TIMEOUT });

	test('the exported player sizes its slides to the DECK canvas, not to 1280×720', () => {
		// social-portrait.md declares `size: portrait` → 1080×1350.
		assert.match(html, /section\[data-lattice-slide\]\{width:1080px!important;height:1350px!important/, 'the present rule carries the deck canvas');
		// The deck canvas is the fit's native divisor; the script divides by the canvas the screen chose (lpCW/lpCH,
		// lib/core/screen-canvas.mjs), which is the deck's own for every canvas but a 4K one on a small screen.
		assert.match(html, /LP_NW=1080,LP_NH=1350/, 'and so does the fit math the script runs');
		// The HD literal must not survive anywhere that sizes a slide. Scoped to the sizing
		// shape on purpose: `720px` legitimately appears elsewhere (the caption band's measure).
		assert.doesNotMatch(html, /width:1280px!important/, 'no HD canvas rule survives for a portrait deck');
		assert.doesNotMatch(html, /slideW:1280/, 'no HD divisor survives either');
	}, { timeout: TIMEOUT });
});

// P3d — speaker notes: default-in, with a --strip-notes privacy export that must
// scrub the note text from EVERY baked copy (the DOM aside AND the envelope source).
// The grep test is the whole point: a stripped file that leaks note text is a bug.
describe('html-player export — speaker notes + --strip-notes (P3d)', () => {
	const ROOT = path.join(__dirname, '..', '..', '..');
	const EMULATOR = path.join(ROOT, 'lattice.js');
	const { parseEnvelope } = require(path.join(ROOT, 'lib', 'core', 'lattice-doc.js'));
	const TIMEOUT = 120000;
	const NOTE_A = 'Pause here and make firm eye contact.';
	const NOTE_B = 'Land the Q3 revenue figure before moving on.';
	// NOTE_A is a speaker note; NOTE_B a plain comment, which reaches no channel but rides in the source like a code
	// comment (engineering/decisions/2026-11-20-four-notes.md N3, N5). `--strip-notes` takes both.
	const DECK = ['---', 'palette: indaco', '---', '', '# One', '', `<!-- @note{${NOTE_A}} -->`, '', 'Body A.', '', '---', '', '# Two', '', `<!-- ${NOTE_B} -->`, '', 'Body B.', ''].join('\n');

	function renderPlayer(strip) {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-notes-'));
		const deck = path.join(dir, 'deck.md');
		fs.writeFileSync(deck, DECK);
		const out = path.join(dir, 'deck.pdf');
		const args = [EMULATOR, deck, out, '--quiet', '--player'];
		if (strip) args.push('--strip-notes');
		const r = spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', env: { ...process.env }, timeout: TIMEOUT });
		assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
		return fs.readFileSync(out.replace(/\.pdf$/, '.html'), 'utf8');
	}

	test('by DEFAULT the notes ride: aside in the DOM + text in the envelope source', { timeout: TIMEOUT }, () => {
		const html = renderPlayer(false);
		assert.match(html, /<aside class="lattice-notes"[^>]*>[^<]*Pause here/, 'the note aside is baked in');
		assert.equal(parseEnvelope(html).source.includes(NOTE_A), true, 'the note rides in the envelope source');
		assert.doesNotMatch(html, /<aside class="lattice-notes"[^>]*>[^<]*Land the Q3/, 'a plain comment is no speaker note');
		assert.equal(parseEnvelope(html).source.includes(NOTE_B), true, 'but it rides in the source, like a code comment');
	});

	test('--strip-notes scrubs the note text from EVERY baked copy (the privacy grep)', { timeout: TIMEOUT }, () => {
		const html = renderPlayer(true);
		// The note text must appear NOWHERE in the shipped bytes — not the DOM, not the
		// base64 envelope (decode it), not anywhere.
		for (const note of [NOTE_A, NOTE_B]) {
			assert.equal(html.includes(note), false, `stripped player must not contain the note text: "${note}"`);
		}
		assert.doesNotMatch(html, /<aside class="lattice-notes"/, 'no note aside survives the strip');
		const src = parseEnvelope(html).source;
		assert.equal(src.includes(NOTE_A) || src.includes(NOTE_B), false, 'the envelope source is scrubbed of notes');
		// But the strip is surgical: the deck body + structure survive (still re-imports).
		assert.match(src, /# One/, 'the deck body is intact — a stripped file still re-imports (without notes)');
	});

	test('--strip-notes scrubs a note that itself contains a blank line (no shatter-leak)', { timeout: TIMEOUT }, () => {
		// Regression: a SINGLE note comment with an internal blank line must not survive
		// (the joined-then-split note-body recovery used to shatter and miss it).
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-blank-'));
		const deck = path.join(dir, 'd.md');
		fs.writeFileSync(deck, ['# S', '', '<!-- @note{First line.', '', 'Second line. LEAKMARK} -->', '', 'Body.'].join('\n'));
		const out = path.join(dir, 'd.pdf');
		const r = spawnSync(process.execPath, [EMULATOR, deck, out, '--quiet', '--player', '--strip-notes'], { cwd: ROOT, encoding: 'utf8', env: { ...process.env }, timeout: TIMEOUT });
		assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
		const html = fs.readFileSync(out.replace(/\.pdf$/, '.html'), 'utf8');
		assert.equal(html.includes('LEAKMARK'), false, 'the blank-line note is gone from the DOM/bytes');
		assert.equal(parseEnvelope(html).source.includes('LEAKMARK'), false, 'and from the decoded envelope source');
	});

	test('--strip-notes scrubs a MULTI-LINE note in a CRLF (Windows) deck, end to end', { timeout: TIMEOUT }, () => {
		// A CRLF source + a multi-line note leaked because the strip set was \n-normalized.
		// Author the deck with real \r\n endings.
		//
		// WHAT THIS TEST NOW PROVES, AND WHAT IT NO LONGER DOES. The CLI normalizes at its file
		// read, so the CRLF authored here never reaches `stripNotesFromSource` — this asserts the
		// BOUNDARY holds end to end, which is worth keeping, but it can no longer catch a
		// regression in the kernel's own `\r` handling. That discriminating assertion lives in
		// `test/unit/authoring/notes-core.test.js`, which hands the kernel raw CRLF directly —
		// the path `share-export.ts` still takes on byte-faithful Studio source.
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-crlf-'));
		const deck = path.join(dir, 'd.md');
		fs.writeFileSync(deck, ['# S', '', '<!-- @note{Pause here.', 'Then CRLFLEAK ask the room.} -->', '', 'Body.'].join('\r\n'));
		const out = path.join(dir, 'd.pdf');
		const r = spawnSync(process.execPath, [EMULATOR, deck, out, '--quiet', '--player', '--strip-notes'], { cwd: ROOT, encoding: 'utf8', env: { ...process.env }, timeout: TIMEOUT });
		assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
		const html = fs.readFileSync(out.replace(/\.pdf$/, '.html'), 'utf8');
		assert.equal(html.includes('CRLFLEAK'), false, 'CRLF multi-line note gone from the bytes');
		assert.equal(parseEnvelope(html).source.includes('CRLFLEAK'), false, 'and from the decoded envelope source');
	});
});

// The caption channel strips SEPARATELY from notes (`--strip-say`), and the two flags
// are orthogonal. This pins the HARD RULE #23 "verified on the real .vtt" claim with a
// committed artifact: caption text gone from the .vtt AND the envelope source, and the
// stripped slides falling back to the GENERATED caption rather than to the speaker note.
// (The old text here said "notes retained (the fallback)" and "both flags together → a
// silent track" — both describe the retired ladder and were contradicted by the four cells
// directly beneath them.)
describe('html-player export — captions + --strip-say (orthogonal to --strip-notes)', () => {
	const ROOT = path.join(__dirname, '..', '..', '..');
	const EMULATOR = path.join(ROOT, 'lattice.js');
	const { parseEnvelope } = require(path.join(ROOT, 'lib', 'core', 'lattice-doc.js'));
	const TIMEOUT = 120000;
	// Single distinctive tokens survive the .vtt's word-by-word cue split.
	// Slide 3 carries a note and NO say line — the shape the leak lived in. Its line in the RETIRED front-matter `say:`
	// map (MAPCAP, engineering/decisions/2026-11-20-four-notes.md N6) must not narrate either: the map is not read.
	const DECK = [
		'---', 'palette: indaco', 'say:', '  3: MAPCAP the retired map line', '---', '',
		'# One', '', '<!-- @say{FRONTCAP the first say line} -->', '<!-- @note{NOTEONE the first note} -->', '', 'BODYONE the first body.', '',
		'---', '', '# Two', '', '<!-- @say{INLINECAP the second say line} -->', '<!-- @note{NOTETWO the second note} -->', '', 'BODYTWO the second body.', '',
		'---', '', '# Three', '', '<!-- @note{NOTETHREE the third note} -->', '', 'BODYTHREE the third body.', '',
	].join('\n');

	function render(flags) {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-caps-'));
		const out = path.join(dir, 'deck.pdf');
		fs.writeFileSync(path.join(dir, 'deck.md'), DECK);
		const r = spawnSync(process.execPath, [EMULATOR, path.join(dir, 'deck.md'), out, '--quiet', '--player', '--captions', ...flags], { cwd: ROOT, encoding: 'utf8', env: { ...process.env }, timeout: TIMEOUT });
		assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
		const vttPath = out.replace(/\.pdf$/, '.vtt');
		return {
			vtt: fs.existsSync(vttPath) ? fs.readFileSync(vttPath, 'utf8') : '',
			source: parseEnvelope(fs.readFileSync(out.replace(/\.pdf$/, '.html'), 'utf8')).source,
		};
	}

	test('by DEFAULT (--captions) the caption text narrates and rides in the source', { timeout: TIMEOUT }, () => {
		const { vtt, source } = render([]);
		assert.ok(vtt.includes('FRONTCAP'), 'slide 1\'s say line narrates into the .vtt');
		assert.ok(vtt.includes('INLINECAP'), 'slide 2\'s say line narrates into the .vtt');
		assert.ok(source.includes('FRONTCAP') && source.includes('INLINECAP'), 'both say lines ride in the envelope source');
		assert.equal(vtt.includes('MAPCAP'), false, 'the retired front-matter map is not read');
		assert.ok(vtt.includes('BODYTHREE'), 'slide 3 narrates its own body, not the map line');
	});

	test('A SPEAKER NOTE NEVER REACHES THE .vtt — the caption is generated from CONTENT', { timeout: TIMEOUT }, () => {
		// THE REGRESSION CELL. A note used to outrank the slide's own content in the narration
		// ladder, so a deck with notes shipped the author's private talk track inside the
		// caption sidecar a recipient opens. `design/skills/speaker-notes.md` requires the two
		// channels never bleed into one another; this is that requirement, measured on real
		// exported bytes rather than on the ladder in isolation.
		const { vtt, source } = render([]);
		for (const tok of ['NOTEONE', 'NOTETWO', 'NOTETHREE']) {
			assert.equal(vtt.includes(tok), false, `${tok} — a speaker note must never appear in the caption track`);
		}
		// Slide 3 has a note and no caption: it narrates its OWN BODY, which is the whole point.
		// Without this the cell above would also pass on a deck that simply narrated nothing.
		assert.ok(vtt.includes('BODYTHREE'), 'a note-bearing slide narrates its own content');
		// And the notes still travel WITH the deck as comments, for the author.
		assert.ok(source.includes('NOTEONE') && source.includes('NOTETHREE'), 'notes ride in the envelope source as comments');
	});

	test('--strip-say scrubs the OVERRIDES; slides fall back to their generated content', { timeout: TIMEOUT }, () => {
		const { vtt, source } = render(['--strip-say']);
		// caption text gone from both surfaces
		assert.equal(vtt.includes('FRONTCAP'), false, 'slide 1\'s say line gone from the .vtt');
		assert.equal(vtt.includes('INLINECAP'), false, 'slide 2\'s say line gone from the .vtt');
		assert.equal(source.includes('FRONTCAP'), false, 'slide 1\'s say line gone from the source');
		assert.equal(source.includes('INLINECAP'), false, 'slide 2\'s say line gone from the source');
		assert.equal(source.includes('MAPCAP'), false, 'the retired map is scrubbed too, so an unmigrated deck does not ship it');
		// …and they fall back to the PROJECTION, not to the notes. This flag used to hand you
		// the private channel when you asked to scrub the public one, which is why its own help
		// text had to tell you to strip twice.
		assert.ok(vtt.includes('BODYONE'), 'slide 1 falls back to its own content');
		assert.ok(vtt.includes('BODYTWO'), 'slide 2 falls back to its own content');
		for (const tok of ['NOTEONE', 'NOTETWO', 'NOTETHREE']) {
			assert.equal(vtt.includes(tok), false, `${tok} is not a fallback — a note is never a narration source`);
		}
		assert.ok(source.includes('NOTEONE') && source.includes('NOTETWO'), 'the notes still ride in the source (only captions were stripped)');
	});

	test('--strip-say --strip-notes → both channels scrubbed, and the deck still narrates itself', { timeout: TIMEOUT }, () => {
		// This used to produce a SILENT track, because suppressing the projection was the only
		// way to stop `--strip-notes` leaking the notes it had just scrubbed. With captions
		// generated from slide content there is nothing private left in them to protect, so a
		// stripped deck keeps its caption track — which is what a recipient needs for a11y.
		const { vtt, source } = render(['--strip-say', '--strip-notes']);
		for (const tok of ['FRONTCAP', 'INLINECAP', 'MAPCAP', 'NOTEONE', 'NOTETWO', 'NOTETHREE']) {
			assert.equal(vtt.includes(tok), false, `no ${tok} in the fully-stripped .vtt`);
			assert.equal(source.includes(tok), false, `no ${tok} in the fully-stripped source`);
		}
		assert.ok(vtt.includes('BODYONE') && vtt.includes('BODYTHREE'), 'the slides still narrate their own content');
	});
});

// The baked diagram must FOLLOW the player's light/dark toggle rather than freeze at its
// export scheme. This is the only gate on `flattenSvgStyles`'s scheme handling: the function
// is browser-only, so a unit test cannot reach it, and reverting the whole feature previously
// left all 5995 unit tests green. It renders the real deck through the real emulator and
// inspects the shipped bytes.
describe('html-player export — a baked diagram follows the toggle', () => {
	const ROOT = path.join(__dirname, '..', '..', '..');
	const EMULATOR = path.join(ROOT, 'lattice.js');
	const DECK = path.join(ROOT, 'examples', 'mermaid-diagram-surface.md');
	const TIMEOUT = 180000;
	let html;
	test.before(() => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-diagram-follow-'));
		const out = path.join(dir, 'deck.pdf');
		const r = spawnSync(process.execPath, [EMULATOR, DECK, out, '--quiet', '--player'], {
			cwd: ROOT, encoding: 'utf8', env: { ...process.env }, timeout: TIMEOUT,
		});
		assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
		html = fs.readFileSync(out.replace(/\.pdf$/, '.html'), 'utf8');
	}, { timeout: TIMEOUT });

	test('the diagram is baked at all — labels as native text, no foreignObject', () => {
		// The guard for everything below: if the bake silently fell back, the assertions about
		// token emission would pass vacuously on markup that has no labels in it.
		assert.ok((html.match(/<text/g) || []).length > 20, 'the diagram ships its labels as SVG text');
		assert.equal((html.match(/<foreignObject/g) || []).length, 0, 'and no foreignObject survives the sanitizer');
	});

	test('scheme-varying paint rides as a TOKEN, so it re-themes with the viewer', () => {
		// Frozen literals here are what produced connector strokes at 1.09:1 on a dark canvas
		// (arrowheads re-themed through an !important rule, the lines did not) and container
		// labels at 1.34:1 (ink followed, the slab under it did not).
		assert.ok(html.includes('stroke:var(--mermaid-line)'), 'connector strokes follow the scheme');
		assert.ok(html.includes('fill:var(--mermaid-container)'), 'container surfaces follow the scheme');
		// The ink on them is `--mermaid-on-container`, an alias of `--text-heading` since token system 1.0
		// (#3562); the bake names a label ink by LABEL_INK_TOKENS order, so it rides as `--text-heading`.
		assert.ok(html.includes('fill:var(--text-heading)'), 'and so does the ink sitting on them');
	});

	test('a label the author did NOT color is not marked as author-owned', () => {
		// This deck contains no `classDef … color:` anywhere, so every `lp-own-ink` marker on it
		// is a false positive — and a marked span opts out of re-theming permanently.
		assert.equal(fs.readFileSync(DECK, 'utf8').includes('classDef'), false, 'guard: the deck really does set no author color');
		const marked = (html.match(/<tspan[^>]*lp-own-ink/g) || []).length;
		assert.equal(marked, 0, 'no label is frozen out of the theme on a deck that chose no colors');
	});
});

// The player's whole scheme contract in one assertion: NOTHING it ships may depend on the
// `light-dark()` CSS function — not a token, not an inline attribute, not a rule.
//
// The function only exists from WebKit 17.5, and where it does exist it resolves against the
// ELEMENT's `color-scheme`, which is not the signal the player's toggle drives. So every pair
// has to be split at export time into a light base plus an explicit, attribute-keyed dark
// override. That split had three holes, closed one at a time and each one invisible until a
// real artifact was opened:
//   · `<style>` TOKENS — `themeDualMode`, the original machine;
//   · inline `style` ATTRIBUTES — the chart family writes its gradient stops there, so they
//     shipped verbatim and the fill followed `color-scheme` while the page followed
//     `data-lp-scheme`. Reported from a real iPad as dark gantt/state-chart fills on a light
//     page; on a pre-17.5 engine the declaration is invalid outright and the fills go black
//     (#1643, `hoistInlineLightDark`);
//   · pairs written in a REAL PROPERTY of a rule — in neither set, so the base kept the light
//     arm and nothing restored the dark one. 18 declarations across 14 rules, including the
//     kanban card's four-layer elevation recipe, which is byte-identical before and after a
//     toggle without this (#1645, `hoistRuleLightDark`).
//
// The assertion is therefore a COUNT over the whole file rather than a DOM query over one
// sink: each of those three holes was invisible to a gate written for the previous one, and a
// substring count is the only shape that cannot be. The player script's own `//` comments
// EXPLAIN the mechanism and name the function, so they are stripped before counting — the one
// exemption, and a narrow one.
//
// `portrait-gantt-statechart` is the guard deck because it emits BOTH chart families'
// gradients; `kanban-chart-redesign` is the second because it carries the real-property pairs.
// The author-pinned-dark slide selector the player emits, written out LONGHAND on purpose.
// It could be imported from player-core's PINNED_TO_LIGHT, which is what builds it — and
// that is exactly why it is not: an assertion derived from the code under test follows
// that code wherever it goes, and certifies whatever it currently believes. Spelled here,
// widening the pin set is a deliberate two-file change with this line in the diff.
//
// It grew `:not(.light):not(.color-light)` in #2158. Before that the rule excluded only the
// print band, so it fired on a slide the author had ALSO pinned light — and the restore
// rules that would have corrected it exist only inside the player's dark scopes, so in
// light scheme nothing did. Measured: `dark light` came back rgb(0,29,51) where the PDF
// renders it rgb(255,255,255).
//
// Then it grew the `:where(…, .title, .closing)` re-admission, because subtracting the pin
// set WHOLESALE went too far: the engine keeps a bookend a dark panel even when the slide
// is pinned light, so a `title light dark` slide lost --bg and every ink while its ink
// stayed on-dark — white on white, 1.00:1, in the as-exported view.
//
// Then it grew `:not(.cover-light)`, on the pin arm and on both bookend arms: a light cover
// (`cover-layout: light`, lib/core/resolve-cover-layout.js) paints the light canvas, so it is pinned light, and
// a `title cover-light dark` slide is not a dark panel.
// THE SCOPE IS THREE ARMS, AND THIS FILE MUST CHECK ALL THREE. An earlier cut pinned the
// single-compound `:where(:not(.light):not(.color-light), .title, .closing)` spelling. That
// spelling is gone: the emitted block holds to a pre-selector-list vocabulary, because an
// engine that cannot PARSE the form drops the whole rule and a dropped rule there is silently
// un-themed dark mode. So `player-core` writes the disjunction as arms instead, and the pinned
// regex went on asserting a selector the emitter had stopped writing. No completed CI run
// caught it: the run on the previous head ended with GitHub's `cancelled` conclusion — the
// next push superseded it — so its green beacon reported a workflow that never ran this job.
//
// Checking ONE arm would restore green and still miss the defect this branch hit twice — a
// comma list binds a trailing suffix to its LAST arm alone (`a,b .x` is `a` and `b .x`), so a
// broken cross-product leaves arms 1 and 2 bare while arm 3 looks right. Each arm is therefore
// asserted for the suffix it owes. Measured on real `--player` exports at the time of writing:
// 12 `.lp-sd-N` hits per arm in portrait-gantt-statechart, 1 `.kanban-card` hit per arm in
// kanban-chart-redesign.
//
// Written against the SHIPPED export, which is minified — no spaces after the commas — while
// the unit tests read `themeDualMode`'s unminified return. A pattern taken from the unminified
// form passes upstairs and fails here, which is exactly what happened once already.
const DARK_SLIDE_ARMS = [
	String.raw`section\[data-lattice-slide\]\.dark:not\(\.print\):not\(\.light\):not\(\.color-light\):not\(\.cover-light\)`,
	String.raw`section\[data-lattice-slide\]\.dark:not\(\.print\)\.title:not\(\.cover-light\)`,
	String.raw`section\[data-lattice-slide\]\.dark:not\(\.print\)\.closing:not\(\.cover-light\)`,
];

describe('html-player export — nothing shipped depends on light-dark()', () => {
	const ROOT = path.join(__dirname, '..', '..', '..');
	const EMULATOR = path.join(ROOT, 'lattice.js');
	const TIMEOUT = 180000;
	/** @type {Record<string, string>} */
	const exported = {};
	const render = (deck) => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-scheme-'));
		const out = path.join(dir, 'deck.pdf');
		const r = spawnSync(process.execPath, [EMULATOR, path.join(ROOT, 'examples', `${deck}.md`), out, '--quiet', '--player'], {
			cwd: ROOT, encoding: 'utf8', env: { ...process.env }, timeout: TIMEOUT,
		});
		assert.equal(r.status, 0, `emulator failed on ${deck}: ${r.stderr}`);
		exported[deck] = fs.readFileSync(out.replace(/\.pdf$/, '.html'), 'utf8');
	};
	test.before(() => {
		render('portrait-gantt-statechart');
		render('kanban-chart-redesign');
	}, { timeout: TIMEOUT * 2 });

	// The player is ONE executable script and it is the only place a `//` comment can appear in
	// the shipped file, so stripping line comments there is both sufficient and bounded. Done on
	// the raw text rather than through the DOM because the count has to cover the stylesheets,
	// the attributes and the JSON envelope in one pass — which is the point of counting at all.
	// An @supports prelude may carry `light-dark(` as a FEATURE PROBE (the picked-ink guard): an engine
	// without light-dark() reads it as false and takes the plain ink, so it depends on nothing (#3312).
	const schemeFree = (html) => html.replace(/^[ \t]*\/\/.*$/gm, '').replace(/@supports[^{};]*\{/g, '');

	for (const deck of ['portrait-gantt-statechart', 'kanban-chart-redesign']) {
		test(`${deck}: the exported player carries no light-dark() outside the script's own comments and @supports probes`, () => {
			const hits = (schemeFree(exported[deck]).match(/light-dark\(/g) || []).length;
			assert.equal(hits, 0, `${hits} light-dark() occurrence(s) survive the export`);
		});
	}

	// THE GRADIENT STOPS READ A TOKEN NOW. Every chart paints one flat solid (chart-family § THE SOLID TIER), so a stop
	// is `stop-color:var(--state-X-hue)` and carries no inline pair; its dark arm reaches it through the token, which the
	// player collapses like every other. The inline-attribute hoist (#1643) still guards an author's raw `style=` and is
	// held by its unit tests (test/unit/export/html-player.test.js § hoistInlineLightDark); this asserts the shipped
	// deck's stops are the token-reading kind, so the hoist is not their only path to the dark scheme.
	test('the gradient stops read a token, and the token carries its dark arm under the viewer scheme', () => {
		const html = exported['portrait-gantt-statechart'];
		const doc = new JSDOM(html).window.document;
		// Guard the guard FIRST: without stops the assertions below pass on a document that never had any. Counted on
		// the raw markup: jsdom matches a camelCase SVG type selector (`linearGradient`) against nothing.
		const stops = html.match(/<stop\b[^>]*>/g) || [];
		assert.ok(stops.length > 0, 'the deck really does ship gradient stops');
		const inline = [...doc.querySelectorAll('[style]')].filter((el) => (el.getAttribute('style') || '').includes('light-dark('));
		assert.equal(inline.length, 0, `${inline.length} inline style attribute(s) still carry light-dark()`);
		for (const stop of stops) assert.match(stop, /style="stop-color:var\(--[a-z0-9-]+\)"/, `a stop reads a token: ${stop}`);
		// The status a gantt bar and a state tile paint has a dark arm of its own under the viewer's dark scheme.
		const dark = [...html.matchAll(/data-lp-scheme=dark\][^{]*\{[^}]*?--pass-mark:(#[0-9A-Fa-f]{6})/g)].map((m) => m[1]);
		const light = /:root[^{]*\{[^}]*?--pass-mark:(#[0-9A-Fa-f]{6})/.exec(html)?.[1];
		assert.ok(dark.length > 0, 'the status fill is re-declared under the dark viewer scheme');
		assert.ok(dark.some((d) => d !== light), 'and its dark arm differs from the light one');
	});

	// The real-property half (#1645). The kanban card is the guard because its `box-shadow` is
	// the case a token-only split cannot reach AND the case where the light arm is not merely a
	// wrong shade but a different set of shadow layers — a light-only export ships a contact
	// shadow and no inset rim, on a near-black canvas where only the rim reads.
	test('a pair written in a real property is routed through a private token, in its own rule', () => {
		const html = exported['kanban-chart-redesign'];
		assert.match(html, /box-shadow:var\(--lp-ld-[\d-]+,/, 'the base declaration keeps its place and reads the token');
		assert.match(html, /:root\[data-lp-scheme=dark\][^{]*\.kanban-card\{--lp-ld-[\d-]+:/, 'the dark arms are defined under the viewer scheme');
		// Two assertions, because one conflates two things. `[,{]` after the suffix is what proves
		// THIS arm carries it: in a minified comma list only the LAST arm is followed by `{`, the
		// others by `,`, and a pattern that let `[^{]*` run to the next brace would be satisfied by
		// some OTHER arm's suffix — passing on exactly the broken cross-product it is here to catch.
		for (const arm of DARK_SLIDE_ARMS) {
			assert.match(
				html,
				new RegExp(`${arm} \\.kanban-card[,{]`),
				`and on an author-pinned dark slide, in every player scheme — arm ${arm}`,
			);
		}
		assert.match(html, /\.kanban-card\{--lp-ld-[\d-]+:/, 'and the rule those arms head defines the token');
		// The indirection exists to leave the cascade alone: the base rule must NOT have been
		// re-emitted at a scope-boosted specificity, which is what silently un-flattened every
		// keyline card. A scoped copy would carry the real property, not just the token.
		assert.doesNotMatch(html, /:root\[data-lp-scheme=dark\][^{]*\.kanban-card\{box-shadow:/, 'no scope-boosted copy of the rule itself');
	});

	// …and the same thing again on the REAL surface, because the assertions above describe the
	// EMISSION and this one describes the BEHAVIOR. A count of `light-dark(` in the file cannot
	// see this defect at all — the light collapse already removes every occurrence, which is
	// precisely the bug: the dark arm is discarded, not left behind. Only driving the toggle and
	// reading back a computed value distinguishes "collapsed to light" from "switches".
	test('toggling the shipped player actually moves a real property, and lands on the dark arm', async (t) => {
		const puppeteer = require('puppeteer');
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-scheme-live-'));
		// The SAME deck twice: once as authored (light), once pinned `color-mode: dark`. The dark
		// export is the reference — what the deck's own dark render puts on the card — so the
		// assertion is fidelity to a real artifact, not to a literal transcribed into a test.
		const source = fs.readFileSync(path.join(ROOT, 'examples', 'kanban-chart-redesign.md'), 'utf8');
		const darkDeck = path.join(dir, 'dark.md');
		fs.writeFileSync(darkDeck, source.replace(/^---\n/, '---\ncolor-mode: dark\n'));
		assert.match(fs.readFileSync(darkDeck, 'utf8'), /^---\ncolor-mode: dark\n/, 'guard: the dark reference really is pinned dark');
		const out = path.join(dir, 'dark.pdf');
		const r = spawnSync(process.execPath, [EMULATOR, darkDeck, out, '--quiet', '--player'], {
			cwd: ROOT, encoding: 'utf8', env: { ...process.env }, timeout: TIMEOUT,
		});
		assert.equal(r.status, 0, `emulator failed on the dark reference: ${r.stderr}`);
		const lightFile = path.join(dir, 'light.html');
		fs.writeFileSync(lightFile, exported['kanban-chart-redesign']);

		const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
		t.after(async () => { await browser.close(); });
		const shadow = async (file, toggle) => {
			const page = await browser.newPage();
			await page.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: 'light' }]);
			await page.goto(require('node:url').pathToFileURL(file).href, { waitUntil: 'networkidle0' });
			if (toggle) {
				await page.click('#lp-mode');
				// The toggle has flipped the scheme attribute and the card has no transition still running.
				await page.waitForFunction(() => {
					const el = document.querySelector('.kanban-card');
					return document.documentElement.getAttribute('data-lp-scheme') === 'dark' && (!el || el.getAnimations().length === 0);
				});
			}
			// Only the COLOR components are compared. The lengths are `cqi`, so they track the
			// container the card happens to sit in, and the two exports lay out independently —
			// pinning the pixels would make this a geometry test that fails for the wrong reason.
			return page.evaluate(() => {
				const el = document.querySelector('.kanban-card');
				if (!el) return null;
				return (getComputedStyle(el).boxShadow.match(/(?:rgba?|oklab|oklch|color)\([^)]*\)|\btransparent\b/g) || []).join(' ');
			});
		};
		const asLoaded = await shadow(lightFile, false);
		const toggled = await shadow(lightFile, true);
		const reference = await shadow(out.replace(/\.pdf$/, '.html'), false);
		assert.ok(asLoaded, 'guard: the deck really does ship a kanban card');
		assert.notEqual(toggled, asLoaded, 'the toggle moves the card\u2019s elevation recipe at all');
		assert.equal(toggled, reference, 'and moves it to what the deck\u2019s own dark render paints');
	}, { timeout: TIMEOUT * 2 });
});

// Lattice 1.0 reads the deck color from `color-mode:` alone (#3873). The player's opening scheme
// used to read the pre-1.0 `class: dark` too, so such a deck rendered light but opened its player
// dark. Failing arm: put `|| classTokens(frontMatterValue(fm, 'class')).includes('dark')` back on
// the `deckScheme` dark branch in lattice.js and the first assertion fails.
describe('html-player export — the deck color comes from color-mode: (#3873)', () => {
	const ROOT = path.join(__dirname, '..', '..', '..');
	const EMULATOR = path.join(ROOT, 'lattice.js');
	const TIMEOUT = 120000;

test('the player opens in the deck color-mode, not the pre-1.0 class: dark', () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-scheme-legacy-'));
	const body = '# A\n\n---\n\n## B\n\nText.\n';
	const scheme = (fm) => {
		const deck = path.join(dir, `${fm.replace(/\W+/g, '-')}.md`);
		fs.writeFileSync(deck, `---\n${fm}\n---\n\n${body}`);
		const r = spawnSync(process.execPath, [EMULATOR, deck, deck.replace(/\.md$/, '.pdf'), '--quiet', '--player'], {
			cwd: ROOT, encoding: 'utf8', env: { ...process.env }, timeout: TIMEOUT,
		});
		assert.equal(r.status, 0, `export failed for ${fm}: ${r.stderr}`);
		return fs.readFileSync(deck.replace(/\.md$/, '.html'), 'utf8').match(/data-lp-scheme="([a-z]+)"/)?.[1];
	};
	assert.equal(scheme('class: dark'), 'light', 'the pre-1.0 class word no longer sets the player scheme');
	assert.equal(scheme('color-mode: dark'), 'dark', 'guard: the 1.0 key still does');
}, { timeout: TIMEOUT * 2 });
});

// The label HALO — the rect `foreignObjectToText` writes under the words — is the one paint
// that used to leave the bake as a raw literal, and it is the one directly beneath the ink.
// Mermaid paints an edge label's halo from the slide canvas, so an exported player froze it
// at the export scheme while the ink above kept following the theme rule: 1.09:1 measured on
// `seven-steps-problem-to-code` and 1.06:1 on `deck-class-register` after a toggle (#1635).
//
// Driven as a SYNTHETIC page rather than a deck render: both branches have to be pinned —
// including the author-background one, which no deck this repo ships produces — and the pair
// is the whole contract (ink and surface move together, or neither does). `flattenSvgStyles`
// is browser-only, so this injects it exactly as the CLI does, via `toString()`.
describe('html-player export — a baked label halo follows, or its ink freezes with it', () => {
	const ROOT = path.join(__dirname, '..', '..', '..');
	const TIMEOUT = 120000;
	let out;
	test.before(async () => {
		const { flattenSvgStyles } = require(path.join(ROOT, 'lib/plugins/chart-family/shared/standalone-svg.js'));
		const puppeteer = require('puppeteer');
		const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
		try {
			const page = await browser.newPage();
			// `--bg` and `--text-heading` VARY by scheme, so they enter the derived follow-set;
			// `--frozen-brand` does not, so a paint equal to it must ship as a literal.
			// `--decoy-on-mark` is the cuoio trap: declared BEFORE `--bg`, the same light value, a
			// light dark value. First match alone picks it, and the halo goes white after the toggle;
			// the halo must name its canvas role (`HALO_SURFACE_TOKENS`) instead.
			await page.setContent(`<!doctype html><html><head><style>
				:root { color-scheme: light dark;
					--decoy-on-mark: light-dark(#FFFFFF, #FAFAFA);
					--bg: light-dark(#FFFFFF, #101014);
					--text-heading: light-dark(#101014, #FFFFFF);
					--frozen-brand: #123456; }
				body { margin: 0; background: var(--bg); color: var(--text-heading); }
				.lbl { font: 14px/1.2 sans-serif; color: var(--text-heading); }
			</style></head><body>
			<svg id="s" width="400" height="200" viewBox="0 0 400 200">
				<g class="label"><foreignObject x="0" y="0" width="200" height="40">
					<div class="lbl" style="background:var(--bg)">themed halo</div>
				</foreignObject></g>
				<g class="label"><foreignObject x="0" y="60" width="200" height="40">
					<div class="lbl" style="background:var(--frozen-brand)">author halo</div>
				</foreignObject></g>
			</svg></body></html>`);
			await page.evaluate(`window.__flatten = ${flattenSvgStyles.toString()};`);
			out = await page.evaluate(() => {
				const svg = document.getElementById('s');
				const baked = window.__flatten(svg, window, { foreignObjectLabels: 'text' });
				return [...baked.querySelectorAll('g.label')].map((g) => ({
					rect: g.querySelector('rect')?.getAttribute('style') || '',
					span: g.querySelector('tspan')?.getAttribute('style') || '',
					marked: !!g.querySelector('tspan.lp-own-ink'),
					text: g.textContent.trim(),
				}));
			});
		} finally {
			await browser.close();
		}
	}, { timeout: TIMEOUT });

	test('a halo painted from a scheme token rides as that token, and its ink keeps following', () => {
		const themed = out.find((l) => l.text === 'themed halo');
		assert.ok(themed, 'guard: the themed label was baked at all');
		assert.match(themed.rect, /fill:var\(--bg\)/, 'the halo follows the toggle');
		assert.match(themed.span, /fill:var\(--text-heading\)/, 'and so does the ink on it');
		assert.equal(themed.marked, false, 'nothing is opted out of the theme');
	});

	test("a halo the author painted freezes — and takes its ink with it", () => {
		// The failure mode this pairing exists to prevent: a frozen surface under an ink that
		// still follows `.label tspan{fill:var(--text-heading)!important}` GUARANTEES divergence
		// on the toggle. Freezing the surface alone was measured as strictly worse than the bug.
		const own = out.find((l) => l.text === 'author halo');
		assert.ok(own, 'guard: the author-halo label was baked at all');
		assert.match(own.rect, /fill:rgb\(18, ?52, ?86\)/, 'the halo keeps the color the author chose');
		assert.doesNotMatch(own.span, /var\(/, 'so the ink is frozen to its bake-time literal');
		assert.equal(own.marked, true, 'and marked lp-own-ink, which takes the theme rule off it');
	});
});

// ── THE CHANNEL, NOT THE LADDER ──────────────────────────────────────────────
//
// The cells above pin the narration LADDER: no `note` rung, so a note cannot win.
// They passed — 29/29 — while a speaker note was still reaching the shipped `.vtt`
// through a completely different door, because every note in them is SINGLE-LINE and
// sits on a NON-CHART slide, which is the one shape that never leaked.
//
// The door was a line-prefix test (`/^<!--/`) in two places — `slideToSpeech` and
// `isCommonlyConsumed` — that recognizes only the line a comment OPENS on. A speaker
// note is a multi-line HTML comment, and the Studio's own note editor writes them that
// way, so every continuation line was spoken. `speakLeftover` feeds that flattener the
// lines a chart narrator did not consume, at projection precedence, from the raw source.
//
// Three measured leaks, one cause (2026-08-24-stage-console-split.md §10):
//   • default flags, chart slide → the note in the .vtt
//   • `--strip-notes` — the PRIVACY flag — → the note in the .vtt, while the player
//     HTML beside it was correctly scrubbed. A regression this branch created: before
//     it, that flag combination wrote no .vtt at all.
//   • `--strip-say` → a multi-line caption override survived its own strip.
//
// So these cells drive the SHAPES, on real bytes. A gate that cannot see the channel
// it is named for is worse than no gate: it certifies.
describe('html-player export — a MULTI-LINE note on a CHART slide (the leak the ladder cells could not see)', () => {
	const ROOT = path.join(__dirname, '..', '..', '..');
	const EMULATOR = path.join(ROOT, 'lattice.js');
	const TIMEOUT = 120000;

	// `funnel` narrates through `narrateFunnel` → `speakLeftover`, the path that reads
	// raw markdown. The note is multi-line, as the Studio's note editor writes one.
	const DECK = [
		'---', 'palette: indaco', '---', '',
		'# Cover', '', 'Opening body text for the cover slide.', '',
		'---', '<!-- @meta{layout=funnel} -->', '# Signup funnel', '',
		'<!-- @note{', 'PRIVATELEAK churn is forty percent and legal has not cleared it', '} -->', '',
		'- Visitors `1000`', '- Signups `500`', '- Paid `100`', '',
	].join('\n');

	const CAPDECK = DECK.replace('<!-- @note{', '<!-- @say{').replace('PRIVATELEAK churn is forty percent and legal has not cleared it', 'CAPLEAK the second line of a two line caption override');

	function render(deck, flags) {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-chartnote-'));
		const out = path.join(dir, 'deck.pdf');
		fs.writeFileSync(path.join(dir, 'deck.md'), deck);
		const r = spawnSync(process.execPath, [EMULATOR, path.join(dir, 'deck.md'), out, '--quiet', '--captions', ...flags], { cwd: ROOT, encoding: 'utf8', env: { ...process.env }, timeout: TIMEOUT });
		assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
		const vtt = out.replace(/\.pdf$/, '.vtt');
		// STRIP THE WORD TIMESTAMPS BEFORE ASSERTING. A read-along cue interleaves a
		// `<00:00:06.460>` tag between every pair of words, so a multi-word phrase never
		// appears contiguously in the raw bytes — a phrase assertion silently matches
		// nothing and a POSITIVE control written that way passes by being unfalsifiable.
		// (Caught the hard way: the first draft of these cells asserted /one thousand/ and
		// failed against a track that plainly said it.) The cells below therefore read the
		// spoken text, not the file format.
		const raw = fs.existsSync(vtt) ? fs.readFileSync(vtt, 'utf8') : '';
		return raw.replace(/<\d\d:\d\d:\d\d\.\d\d\d>/g, '');
	}

	test('DEFAULT flags: the note stays out of the .vtt, and the chart still narrates its own facts', { timeout: TIMEOUT }, () => {
		const vtt = render(DECK, []);
		assert.equal(vtt.includes('PRIVATELEAK'), false, 'a multi-line note must not reach the caption track');
		assert.equal(vtt.includes('cleared'), false, 'and neither may any word of its body');
		// The positive control. Without it this cell also passes on a deck that narrates
		// nothing at all — which is precisely how the leak survived the first review.
		assert.ok(/one thousand/i.test(vtt), 'the funnel still narrates its computed facts');
	});

	test('--strip-notes: the PRIVACY flag does not hand the note back through the sidecar', { timeout: TIMEOUT }, () => {
		const vtt = render(DECK, ['--strip-notes']);
		assert.equal(vtt.includes('PRIVATELEAK'), false, '--strip-notes must not leave the note in the .vtt');
		// The flag's whole promise is that captions SURVIVE it (they narrate content, not
		// notes). A cell that only asserted absence would pass on an empty file — which is
		// what the pre-fix behavior did, and calling that a pass would re-hide the bug.
		assert.ok(/one thousand/i.test(vtt), 'and the caption track still ships, generated from content');
	});

	test('--strip-say: a MULTI-LINE caption override is stripped whole, not half', { timeout: TIMEOUT }, () => {
		const vtt = render(CAPDECK, ['--strip-say']);
		assert.equal(vtt.includes('CAPLEAK'), false, 'the override must not survive its own strip');
		assert.ok(/one thousand/i.test(vtt), 'the slide falls back to the generated caption');
	});
});

// followup 2358-p3 — a slide's web link must not take the player's own tab away. The slide
// sanitizer drops `target`, so the video poster reached the player as a plain link and a click
// sent the reader's tab to YouTube (offline: an error page), losing the deck. The player now
// opens a slide's http(s) link in a new tab. Driven on the real CLI export in Chromium, because
// the defect is the browser's navigation, which no DOM-level test can see.
describe('html-player export — a slide link opens a new tab, the deck stays', () => {
	const ROOT = path.join(__dirname, '..', '..', '..');
	const EMULATOR = path.join(ROOT, 'lattice.js');
	const TIMEOUT = 120000;
	const WATCH = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';
	let file;
	let browser;
	test.before(async () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-link-'));
		const deck = path.join(dir, 'deck.md');
		fs.writeFileSync(deck, `---\nmarp: true\n---\n\n<!-- @meta{layout=video} -->\n\n## Watch the tour.\n\n\`@video{"${WATCH}"}\`\n`);
		const out = path.join(dir, 'deck.pdf');
		const r = spawnSync(process.execPath, [EMULATOR, deck, out, '--quiet', '--player'], { cwd: ROOT, encoding: 'utf8', env: { ...process.env }, timeout: TIMEOUT });
		assert.equal(r.status, 0, `emulator failed: ${r.stderr}`);
		file = require('node:url').pathToFileURL(out.replace(/\.pdf$/, '.html')).href;
		// NO HOST RESOLVES. The second tab is its own page, which the first page's request
		// interception never covers, so it used to load the real YouTube: on a CI runner YouTube
		// answered with Google's bot check, and the tab's URL became `google.com/sorry/...`,
		// failing the assertion on a player that had done the right thing. The navigation still
		// happens and still names its URL; it just cannot reach anything.
		browser = await require('puppeteer').launch({ headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage', '--host-resolver-rules=MAP * ~NOTFOUND'] });
	}, { timeout: TIMEOUT });
	test.after(async () => {
		if (browser) await browser.close();
	});

	test('clicking the video poster opens the clip in a second tab and leaves the player in place', async () => {
		const page = await browser.newPage();
		await page.setViewport({ width: 1280, height: 800 });
		await page.setRequestInterception(true);
		// Never reach the network: the assertion is WHERE the navigation happens, not the page.
		page.on('request', (req) => (req.url().startsWith('file:') ? req.continue() : req.respond({ status: 200, contentType: 'text/html', body: '' })));
		await page.goto(file, { waitUntil: 'load' });
		await page.waitForSelector('.lp-frame.lp-active a.video-poster', { visible: true });
		// Registered after the player's own handler, so it reads whether that handler kept the click from navigating.
		await page.evaluate(() => addEventListener('click', (e) => { window.__linkClick = { prevented: e.defaultPrevented }; }));
		// Wait for a new PAGE target that names the clip, not for the first new target: puppeteer 26
		// also reports a `tab` target per tab, whose URL is always '', and it arrives first. The
		// player's own page is excluded, so a player that navigates its own tab cannot pass here.
		const opened = browser
			.waitForTarget((t) => t.type() === 'page' && t !== page.target() && t.url() === WATCH, { timeout: 4000 })
			.then((t) => t.url(), () => null);
		await page.click('.lp-frame.lp-active a.video-poster');
		const second = await opened;
		assert.equal(second, WATCH, 'the clip opened in a new tab');
		// The positive signal that this tab will not navigate later: the click's default action was cancelled.
		assert.deepEqual(await page.evaluate(() => window.__linkClick), { prevented: true }, 'the player cancelled the click\'s own navigation');
		assert.equal(page.url(), file, 'the player tab still shows the deck');
		assert.equal(await page.$$eval('.lp-frame.lp-active section', (s) => s.length), 1);
		await page.close();
	}, { timeout: TIMEOUT });
});
