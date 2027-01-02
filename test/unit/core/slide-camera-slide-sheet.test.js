// The slide camera's `sheet: 'slide'` (lib/core/slide-camera.mjs `slideCss`): the rules of the page's sheet that can reach
// one slide's picture, cut from the source text and copied byte for byte. The picture-level oracle is
// test/integration/export/slide-camera-slide-sheet.test.js; these hold each rule of the cut, in jsdom.
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');

// A page with one empty <style> (`cut` fills it) and the slide `slide` inside `.feybon`; the slide is the second section, so a rule
// for the first one only must be left out.
function pageWith(slide = '<h2>Title</h2><ul><li>One</li></ul>', beside = '') {
	const dom = new JSDOM(`<!doctype html><html class="mode-dark"><head><style></style></head><body><div class="feybon"><section class="title">Cover</section><section class="cards">${slide}</section></div>${beside}</body></html>`);
	return dom.window.document.querySelectorAll('.feybon > section')[1];
}
const cut = async (css, slide, beside) => {
	const { pictureOf, slideCss } = await import('../../../lib/core/slide-camera.mjs');
	const section = pageWith(slide, beside);
	// Handed over unparsed: jsdom's own CSS reader throws on some of the typos below.
	Object.defineProperty(section.ownerDocument.querySelector('style'), 'textContent', { value: css });
	return slideCss(section.ownerDocument, pictureOf(section, section.cloneNode(true), 1280, 720).picture);
};

test('keeps the rules that reach the slide, as written, and leaves out the rest', async () => {
	// The shorthand with a var() is the case Chrome's cssText loses (`border-top-color: ;`): the cut must keep it as written.
	const keep = 'section.cards li{border-top:4px solid var(--accent)}';
	const out = await cut(`${keep}\nsection.title h1{color:red}\n.feybon > section.cards h2{font-size:2em}\n.nowhere{color:blue}`);
	assert.ok(out.includes(keep), 'a matching rule is copied byte for byte');
	assert.ok(out.includes('.feybon > section.cards h2{font-size:2em}'));
	assert.ok(!out.includes('section.title h1'), "another slide's rule is left out");
	assert.ok(!out.includes('.nowhere'));
});

test('keeps rules for the ancestors, re-pointed at the camera wrappers like the page sheet', async () => {
	const out = await cut(':root{--accent:#c33}\nhtml.mode-dark{--paper:#111}\nhtml.mode-light{--paper:#fff}\nbody{margin:0}');
	assert.ok(out.includes('--accent:#c33'), ':root reaches every slide');
	assert.ok(out.includes('--paper:#111'), 'the mode on <html> is kept');
	assert.ok(!out.includes('--paper:#fff'), 'the other mode is not');
	assert.ok(!/(^|[\s,}])html\.mode-dark/.test(out), '<html> is re-pointed at its wrapper, as pageCss does');
});

test('matches a pseudo-element rule on its element: the paper, the ribbon and the counters are ::before and ::after', async () => {
	const out = await cut('section.cards::before{content:"";background:var(--paper)}\nsection.cards li::marker{color:red}\nsection.title::after{content:"x"}\nsection.cards p::first-line{color:blue}');
	assert.ok(out.includes('section.cards::before'), 'the slide\'s own ::before is kept');
	assert.ok(out.includes('li::marker'), 'a ::marker of an <li> that is there is kept');
	assert.ok(!out.includes('section.title::after'), "another slide's pseudo-element is left out");
	assert.ok(!out.includes('p::first-line'), 'no <p> on the slide');
});

test('keeps every non-grouping at-rule whole, and a grouping rule with only what it keeps', async () => {
	const css = [
		"@font-face{font-family:Outfit;src:url(data:font/woff2;base64,AAA) format('woff2')}",
		'@keyframes pulse{from{opacity:0}to{opacity:1}}',
		'@property --k{syntax:"<number>";inherits:true;initial-value:0}',
		'@layer base, layout;',
		'@layer base{section.title{color:red}}',
		'@layer layout{section.cards h2{margin:0}}',
		'@media (min-width: 10px){section.cards ul{gap:1px} .nowhere{x:y}}',
		'@media print{.nowhere{x:y}}',
		'@supports (display:grid){section.cards{display:grid}}',
	].join('\n');
	const out = await cut(css);
	for (const whole of ['@font-face{font-family:Outfit', '@keyframes pulse{from{opacity:0}to{opacity:1}}', '@property --k', '@layer base, layout;']) assert.ok(out.includes(whole), `${whole} is kept whole`);
	assert.match(out, /@layer base\s*\{\s*\}/, 'an emptied @layer block is kept, empty: a layer sits where it first appears');
	assert.match(out, /@layer layout\s*\{\s*section\.cards h2\{margin:0\}/);
	assert.match(out, /@media \(min-width: 10px\)\s*\{\s*section\.cards ul\{gap:1px\}\s*\}/, 'a group keeps only its matching rules');
	assert.ok(!out.includes('@media print'), 'an emptied @media is left out');
	assert.match(out, /@supports \(display:grid\)\s*\{\s*section\.cards\{display:grid\}/);
});

test('reads braces inside strings and url() bodies as text, and a comment inside a selector as nothing', async () => {
	const css = 'section.cards h2::after{content:"} .nowhere {"}\nsection.cards /* a note { */ li{color:red}\n.x{background:url(a{b}.png)}\nsection.cards ul{gap:2px}';
	const out = await cut(css);
	assert.ok(out.includes('content:"} .nowhere {"'), 'the string stays in its rule');
	assert.ok(out.includes('section.cards /* a note { */ li{color:red}'), 'the rule with a comment in its selector is matched and kept as written');
	assert.ok(out.includes('section.cards ul{gap:2px}'), 'the rule after them is still found');
});

test('a rule that holds nested blocks is kept whole, even when its own selector reaches nothing', async () => {
	const css = ['section.cards{& h2{color:red} .x &{color:blue}}', '.nope{section:not(&) h2{color:green}}', '.nope{@layer late{color:red}}'];
	const out = await cut(css.join('\n'));
	for (const rule of css) assert.ok(out.includes(rule), rule);
});

test('keeps a selector with an escape, a pseudo-element inside parentheses, or a :ROOT the re-pointing leaves', async () => {
	const css = ['.x\\:after h2{color:red}', '.nope:not(:is(.a) p::before){color:red}', ':ROOT{--k:1px}'];
	const out = await cut(css.join('\n'));
	for (const rule of css) assert.ok(out.includes(rule), rule);
	assert.ok(!(await cut('.nope:not(.a)::before{color:red}')).includes('.nope'), 'a pseudo-element after the parentheses is still asked');
});

test('answers null, so the whole sheet is used, when a bracket is left open across a block or a semicolon', async () => {
	for (const css of ['.nope{width:calc(1px } h2{color:red}', '.nope:not(.title {color:red} h2{color:red}', '.nope[data-x {color:red} h2{color:red}', '.nope{--x:(} h2{color:red}', '.nope{width:calc(1px; color:red} h2{color:red}']) {
		assert.equal(await cut(css), null, css);
	}
	assert.ok((await cut('section.cards h2:not([title=")"]){width:calc((1px + 2px) * 3)} .nope) h2{color:red}')).includes('h2:not('), 'balanced brackets, and one closed twice, are read');
});

test('keeps a rule whose selector it cannot read', async () => {
	const out = await cut('section.cards:unknown-state(1) li{color:red}');
	assert.ok(out.includes(':unknown-state(1) li{color:red}'));
});

test('matches the picture, not the live slide: the clone is an only child', async () => {
	// The whole sheet is matched on that same picture, so these are the rules it applies there. On the page, .cards is the last
	// child of two and has a sibling before it.
	const out = await cut('section:first-child h2{color:red}\nsection:only-of-type h2{color:blue}\nsection:nth-child(2) h2{color:gold}\nsection.title + section h2{color:green}');
	assert.ok(out.includes('section:first-child h2'));
	assert.ok(out.includes('section:only-of-type h2'));
	assert.ok(!out.includes(':nth-child(2)'));
	assert.ok(!out.includes('section.title + section'));
});

test('keeps the rules of a page-level drawing the slide points at, which sits outside the slide', async () => {
	const beside = '<svg><defs><pattern id="px"><rect class="texr"/></pattern></defs></svg><svg class="loose"><rect/></svg>';
	const out = await cut('.texr{fill:#f00}\n.loose rect{fill:blue}', '<i></i>', beside);
	assert.ok(out.includes('.texr{fill:#f00}'));
	assert.ok(!out.includes('.loose'), 'a drawing with no <defs> is not carried');
});

test('keeps a selector whose answer in the picture is not known here', async () => {
	const css = [
		'section.cards a:not(:link){color:red}', // inside an image a link is no link
		'section.cards input:checked{color:red}',
		'section.cards img[src$=".svg"]{width:1px}', // the camera writes `src` after the rules are chosen
		'section.cards [style*="url("]{height:1px}',
	];
	const out = await cut(css.join('\n'));
	for (const rule of css) assert.ok(out.includes(rule), rule);
});

test('the class key skips only a part that names a class no element carries', async () => {
	const css = [
		'section.cards .no-such-class li{color:blue}', // no element carries it: skipped
		'.no-such-class, section.cards li{color:green}', // one part can match: kept
		'section.cards:not(.no-such-class) li{color:gold}', // inside :not(), not a key: matched and kept
	].join('\n');
	const out = await cut(css);
	assert.ok(!out.includes('.no-such-class li{color:blue}'));
	assert.ok(out.includes('.no-such-class, section.cards li{color:green}'));
	assert.ok(out.includes(':not(.no-such-class) li{color:gold}'));
});

test('a class name with a letter outside ASCII gets no key, so its rule is matched and kept', async () => {
	const out = await cut('section.cards .café h2{color:red}\nsection.résumé h2{color:blue}', '<div class="café"><h2>T</h2></div>');
	assert.ok(out.includes('.café h2{color:red}'), 'not keyed as `caf`, which no element carries');
	assert.ok(!out.includes('section.résumé'), 'no element is `résumé`: matched, and left out by the match');
});

test('a pseudo-element spelled inside a string is not stripped', async () => {
	const out = await cut('section.cards h2[title="a::before"]{color:red}\nsection.cards h2[title="b"]{color:blue}', '<h2 title="a::before">T</h2>');
	assert.ok(out.includes('[title="a::before"]{color:red}'));
	assert.ok(!out.includes('[title="b"]'));
});

test('keeps a last rule left open at the end of the text, as the browser does', async () => {
	const out = await cut('section.cards ul{gap:2px}\nsection.cards li{color:red');
	assert.ok(out.includes('section.cards li{color:red'));
});

const collect = () => {
	require('node:v8').setFlagsFromString('--expose-gc');
	require('node:vm').runInNewContext('gc')();
	const { heapUsed, external } = process.memoryUsage(); // Node keeps a long string outside its heap
	return heapUsed + external;
};

test('forty shots of one page keep one copy of its sheet, not one each', async () => {
	const { pictureOf, slideCss } = await import('../../../lib/core/slide-camera.mjs');
	// Slide n is the first to use rule n. The page hands over its sheet as a new string each time, as a browser does.
	const SHOTS = 40;
	const source = Buffer.from(`${Array.from({ length: SHOTS }, (_, n) => `.only-${n} .first-used-here{color:red}`).join('\n')}\n/*${'x'.repeat(3e6)}*/`);
	const sections = Array.from({ length: SHOTS }, (_, n) => {
		const section = pageWith(`<div class="only-${n}"><i class="first-used-here">x</i></div>`);
		Object.defineProperty(section.ownerDocument.querySelector('style'), 'textContent', { get: () => source.toString('latin1') });
		return section;
	});
	const shoot = (section) => slideCss(section.ownerDocument, pictureOf(section, section.cloneNode(true), 1280, 720).picture);
	assert.ok(shoot(sections[0]).includes('.only-0 '));
	const one = collect();
	for (const [n, section] of sections.entries()) assert.ok(shoot(section).includes(`.only-${n} `), `slide ${n} has its rule`);
	const kept = (collect() - one) / source.length;
	// Measured in copies of the sheet. What else 40 small pages leave behind is under 10 of them.
	assert.ok(kept < 15, `${kept.toFixed(1)} more copies of the sheet are still held`);
});

test('a caller done with its slides can let the parsed sheet go', async () => {
	const { forgetRules } = await import('../../../lib/core/slide-camera.mjs');
	const RULES = 20_000;
	const sheet = Array.from({ length: RULES }, (_, n) => `.rule-${n}{color:red}`).join('\n');
	await cut(sheet);
	const parsed = collect();
	forgetRules();
	const freed = (parsed - collect()) / RULES;
	// Bytes for each rule: about 600 when the tree goes, about 110 when it stays.
	assert.ok(freed > 300, `${Math.round(freed)} bytes a rule were let go`);
});

// Parsed and matched in one task, the engine's sheet froze the page for the first slide of an export (#4597).
test('the sheet is parsed in a task of its own, once: the page gets a turn before its rules are matched', async () => {
	const { forgetRules, readRulesAhead } = await import('../../../lib/core/slide-camera.mjs');
	forgetRules();
	const doc = pageWith().ownerDocument;
	doc.querySelector('style').textContent = 'section.cards li{color:red}';
	const turns = async () => {
		let turn = false;
		setTimeout(() => {
			turn = true;
		});
		await readRulesAhead(doc);
		return turn;
	};
	assert.equal(await turns(), true, 'the first slide gives the page a turn');
	assert.equal(await turns(), false, 'the next one, its sheet already parsed, waits for nothing');
});
