const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { tagsOf } = require('../../helpers/svg-tags.js');

/** The <img> a `<figure class="lp-figure">` opens with, by its attributes (never by their order), or null. */
function figureImg(html) {
	const fig = tagsOf(html, 'figure').find((f) => f.attrs.class === 'lp-figure');
	return fig ? (tagsOf(html, 'img').find((i) => i.start === fig.end) ?? null) : null;
}

// The component-aware prose projection (lib/transformers/prose-projection.mjs, P4).
// Synthetic sections mirror the real rendered structure (a `.cell-stage` body with
// `.masthead-lede` heading/eyebrow) so these stay fast + focused. ESM kernel reached
// via dynamic import from this CJS test.

let project;
let speak;
let script;
let spansFor;
test.before(async () => {
	const mod = await import('../../../lib/transformers/prose-projection.mjs');
	project = mod.projectDeckToProse;
	speak = mod.projectDeckToSpeech;
	script = mod.projectDeckToScript;
	spansFor = mod.emphasisSpansFor;
});

/** Build DOM sections from HTML fragments. */
function sections(...frags) {
	const dom = new JSDOM(`<body>${frags.join('')}</body>`);
	return [...dom.window.document.querySelectorAll('section')];
}

test('per-slide TOC granularity: every slide contributes an entry (not just dividers)', () => {
	const secs = sections(
		'<section data-lattice-slide class="title"><h1>Cover</h1></section>',
		'<section data-lattice-slide class="content form"><div class="cell-stage"><div class="masthead-lede"><h2>First point</h2></div><p>Body.</p></div></section>',
		'<section data-lattice-slide class="content form"><div class="cell-stage"><div class="masthead-lede"><h2>Second point</h2></div><p>Body.</p></div></section>',
	);
	const { toc } = project(secs);
	assert.equal(toc.length, 3);
	assert.equal(toc[0].level, 1, 'anchor cover is h1');
	assert.equal(toc[1].level, 2, 'content slides are h2');
	assert.deepEqual(toc.map((t) => t.text), ['Cover', 'First point', 'Second point']);
});

test('evidence (kpi/stats): label+detail list → a <dl> of value → label, not bullets', () => {
	const secs = sections(
		`<section data-lattice-slide class="stats form"><div class="cell-stage">
			<ol><li><span class="lat-label">73%</span><ul><li>faster close</li></ul></li>
			    <li><span class="lat-label">$1.2M</span><ul><li>prevented losses</li></ul></li></ol>
		</div></section>`,
	);
	const { articleHtml } = project(secs);
	assert.match(articleHtml, /<dl class="lp-stats">/);
	assert.match(articleHtml, /<dt>73%<\/dt><dd>faster close<\/dd>/);
	assert.match(articleHtml, /<dt>\$1\.2M<\/dt><dd>prevented losses<\/dd>/);
	assert.doesNotMatch(articleHtml, /<ol>/, 'the raw stat list is not emitted as bullets');
});

test('statement quote: blockquote kept + attribution lifted to <cite>', () => {
	const secs = sections(
		`<section data-lattice-slide class="quote form"><div class="cell-stage">
			<blockquote><p>The signal was always there.</p></blockquote><p>— Head of Product</p>
		</div></section>`,
	);
	const { articleHtml } = project(secs);
	assert.match(articleHtml, /<blockquote><p>The signal was always there\.<\/p><\/blockquote>/);
	assert.match(articleHtml, /<cite class="lp-cite">Head of Product<\/cite>/);
});

test('comparison table re-hosts the <table> intact (generic path)', () => {
	const secs = sections(
		`<section data-lattice-slide class="table form"><div class="cell-stage">
			<table><thead><tr><th>Criterion</th><th>A</th></tr></thead><tbody><tr><td>Speed</td><td>✓</td></tr></tbody></table>
		</div></section>`,
	);
	const { articleHtml } = project(secs);
	assert.match(articleHtml, /<table>[\s\S]*<th>Criterion<\/th>[\s\S]*<td>Speed<\/td>[\s\S]*<\/table>/);
});

test('media component (chart) re-hosts the SVG as a captioned <figure>', () => {
	const secs = sections(
		`<section data-lattice-slide class="piechart form"><div class="cell-stage">
			<div class="masthead-lede"><h2>Revenue mix</h2></div><svg class="lattice-chart"><circle/></svg>
		</div></section>`,
	);
	const { articleHtml } = project(secs);
	// A chart component carries the `chart-frame` class so the re-hosted SVG's
	// `--chart-cat-*` scoped colors resolve outside `section.chart-frame`.
	assert.match(
		articleHtml,
		/<figure class="lp-figure chart-frame"><svg[\s\S]*<figcaption>Revenue mix<\/figcaption><\/figure>/,
	);
});

// ── reidClone: the cloned chart must not duplicate an id, or dangle a reference ──────────
// The Read·Article view re-hosts each chart by cloning it into a SECOND copy in the SAME document.
// Every id in that copy has to move, and every reference to it has to move with it.

test('a cloned chart suffixes EVERY id it defines, whatever the id looks like', () => {
	// SHAPE-AGNOSTIC IS THE POINT. The first cut matched the id shape
	// (`/lat-(?:x\d+-)?svg[td]-\d+/`), and the shapes moved out from under it when ids became
	// slide-scoped — `lat-svgt-80-1`. Its two halves then disagreed: the anchored `id="…"` pattern
	// no longer matched so the id stayed put, while the UNANCHORED reference test still matched
	// `lat-svgt-80` inside it and suffixed the reference. Result: a duplicate `<title id>` AND an
	// `aria-labelledby` pointing at nothing — a chart with no accessible name, worse than the
	// duplicate this exists to prevent. So the ids below are deliberately three different shapes.
	const secs = sections(
		`<section data-lattice-slide class="piechart"><div class="cell-stage">
			<div class="masthead-lede"><h2>Revenue mix</h2></div>
			<svg class="lattice-chart" role="img" aria-labelledby="lat-svgt-80-1" aria-describedby="lat-x0-svgd-3">
				<title id="lat-svgt-80-1">Pie chart</title><desc id="lat-x0-svgd-3">Key</desc>
				<defs><linearGradient id="pie-wedge-80-2"/></defs>
				<circle fill="url(#pie-wedge-80-2)" style="stroke:url(#pie-wedge-80-2)"/>
			</svg>
		</div></section>`,
	);
	const { articleHtml } = project(secs);
	for (const id of ['lat-svgt-80-1', 'lat-x0-svgd-3', 'pie-wedge-80-2']) {
		assert.match(articleHtml, new RegExp(`id="${id}-a"`), `${id} was not suffixed in the clone`);
		assert.doesNotMatch(articleHtml, new RegExp(`id="${id}"`), `${id} is duplicated by the clone`);
	}
	// And every reference follows the id — an aria ref, a `fill="url(#…)"`, and one inside `style`.
	assert.match(articleHtml, /aria-labelledby="lat-svgt-80-1-a"/);
	assert.match(articleHtml, /aria-describedby="lat-x0-svgd-3-a"/);
	assert.equal((articleHtml.match(/url\(#pie-wedge-80-2-a\)/g) || []).length, 2, 'both url(#…) forms follow the id');
});

test('a figure NESTED in a blockquote or list is re-id\'d too: no id appears in both the slide and the article', () => {
	// followups.d/2739-p8: only the top-level figure shapes went through `reidClone`; a diagram inside a blockquote
	// reached the article as its parent's raw `outerHTML`, so `id="lattice-mmd-1"` and every marker, shadow and
	// gradient inside it existed twice in one document.
	for (const wrap of ['blockquote', 'ul']) {
		const inner = `<svg role="img" aria-labelledby="lattice-mmd-1-t" id="lattice-mmd-1"><title id="lattice-mmd-1-t">Flow</title><defs><marker id="lattice-mmd-1_pointEnd"/><filter id="lattice-mmd-1-shadow"/></defs><path marker-end="url(#lattice-mmd-1_pointEnd)" filter="url(#lattice-mmd-1-shadow)"/></svg>`;
		const block = wrap === 'ul' ? `<ul><li>Step one ${inner}</li></ul>` : `<blockquote><p>A quoted flow</p>${inner}</blockquote>`;
		const secs = sections(`<section data-lattice-slide class="content form"><div class="cell-stage"><div class="masthead-lede"><h2>Quoted</h2></div>${block}</div></section>`);
		const { articleHtml } = project(secs);
		for (const id of ['lattice-mmd-1', 'lattice-mmd-1-t', 'lattice-mmd-1_pointEnd', 'lattice-mmd-1-shadow']) {
			assert.doesNotMatch(articleHtml, new RegExp(`id="${id}"`), `${wrap}: ${id} is duplicated by the article copy`);
			assert.match(articleHtml, new RegExp(`id="${id}-a"`), `${wrap}: ${id} was not suffixed`);
		}
		assert.match(articleHtml, /url\(#lattice-mmd-1_pointEnd-a\)/, `${wrap}: a reference did not follow its id`);
	}
});

test('a cloned chart moves EVERY reference form, not just the two the first cut knew', () => {
  // The first "shape-agnostic" cut claimed "a new reference form cannot be missed" and missed seven.
  // Each row below had its DEFINITION renamed and its REFERENCE left behind — which is worse than
  // the duplicate this function exists to prevent, because the reference then resolves to the
  // slide's copy (or to nothing). `url('#g')` was confirmed dangling on a real `--player` export.
  const rows = [
    ["url('#g')", `<defs><linearGradient id="g1"/></defs><rect style="fill:url('#g1')"/>`, 'g1'],
    ['use href', `<path id="p1"/><use href="#p1"/>`, 'p1'],
    ['xlink:href', `<path id="p2"/><use xlink:href="#p2"/>`, 'p2'],
    ['id with parens', `<defs><linearGradient id="a.b(c)"/></defs><rect fill="url(#a.b(c))"/>`, 'a.b(c)'],
  ];
  for (const [label, inner, id] of rows) {
    const secs = sections(`<section data-lattice-slide class="piechart"><div class="cell-stage"><div class="masthead-lede"><h2>H</h2></div><svg class="lattice-chart" role="img"><title>T</title>${inner}</svg></div></section>`);
    const { articleHtml } = project(secs);
    const fig = articleHtml.slice(articleHtml.indexOf('<figure'), articleHtml.indexOf('</figure>'));
    assert.ok(fig.includes(`id="${id}-a"`), `${label}: the definition did not move`);
    assert.ok(!new RegExp(`[#"']${id.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&')}["')\\s]`).test(fig.replace(`id="${id}-a"`, '')), `${label}: a reference was left behind`);
  }
});

test('a cloned chart leaves a reference to an id it does NOT define alone', () => {
	// A document-level `<defs>` lives outside the clone, so its id does not move and neither may
	// the reference — suffixing it would dangle.
	const secs = sections(
		`<section data-lattice-slide class="piechart"><div class="cell-stage">
			<div class="masthead-lede"><h2>Shared</h2></div>
			<svg class="lattice-chart" role="img"><circle fill="url(#deck-level-gradient)"/></svg>
		</div></section>`,
	);
	const { articleHtml } = project(secs);
	assert.match(articleHtml, /url\(#deck-level-gradient\)/, 'an outside reference must not be rewritten');
});

test('a SPATIAL chart (state-chart) goes to the placeholder, NOT a broken SVG re-host', () => {
	// state-chart is a node-and-edge graph: its only SVG is the edge layer (arrows to
	// absolutely-positioned HTML nodes), and its node list is raw layout noise. It must
	// project to the honest "best seen in Present / Read·Slides" placeholder, never the
	// orphan edge SVG.
	const secs = sections(
		`<section data-lattice-slide class="state-chart"><div class="cell-stage">
			<div class="masthead-lede"><h2>Deal stages</h2></div>
			<svg class="state-chart-edges" aria-hidden="true"><path/></svg>
			<ol class="state-nodes"><li class="state-node"><span class="state-label">Lead</span></li></ol>
		</div></section>`,
	);
	const { articleHtml } = project(secs);
	assert.doesNotMatch(articleHtml, /state-chart-edges/, 'the orphan edge SVG is not projected');
	assert.match(articleHtml, /lp-figure-note/, 'projects to the visual-layout placeholder');
});

test('a SPATIAL-BOUNDED chart (word-cloud) re-hosts its .chart-body into a bounded .lp-spatial box', () => {
	// word-cloud can't re-host as a bare SVG (no container context), but its whole .chart-body
	// renders cleanly inside the .lp-spatial figure (an inline-size container). The
	// figure carries `lp-spatial` + the component class (+ chart-frame for the color scope).
	const secs = sections(
		`<section data-lattice-slide class="word-cloud"><div class="cell-stage">
			<div class="masthead-lede"><h2>Themes</h2></div>
			<div class="chart-body"><svg class="wc-svg"><text class="wc-word">growth</text></svg></div>
		</div></section>`,
	);
	const { articleHtml } = project(secs);
	assert.match(
		articleHtml,
		/<figure class="lp-figure lp-spatial chart-frame word-cloud"><div class="chart-body">/,
		'the word-cloud re-hosts its .chart-body in a bounded lp-spatial figure',
	);
	assert.match(articleHtml, /wc-word">growth/, 'the cloud content is preserved');
});

test('a FLOW-HEIGHT chart (roadmap) re-hosts its .chart-body into a width-container .lp-chart figure', () => {
	// roadmap is a pure HTML+CSS table (no SVG). A raw re-host of its <table> drops the
	// section.roadmap-scoped styling (state markers collapse) and overflows a narrow column.
	// Re-hosting the whole .chart-body into a `.lp-chart` width container (container-type:
	// inline-size, height:auto) re-establishes the cqi context; the figure carries the authored
	// class list (component + modifiers) + chart-frame so variant CSS + `--chart-cat-*` resolve.
	const secs = sections(
		`<section data-lattice-slide data-class="roadmap status" class="roadmap status chart-frame"><div class="cell-stage">
			<div class="masthead-lede"><h2>Rollout</h2></div>
			<div class="chart-body"><div class="roadmap-figure"><table><tr><td class="cell-state state-shipped">Ship</td></tr></table></div></div>
		</div></section>`,
	);
	const { articleHtml } = project(secs);
	assert.match(
		articleHtml,
		/<figure class="lp-figure lp-chart chart-frame roadmap status"><div class="chart-body">/,
		'roadmap re-hosts its .chart-body in a width-container lp-chart figure carrying the authored classes',
	);
	assert.match(articleHtml, /roadmap-figure[\s\S]*state-shipped/, 'the roadmap board content + state markers survive');
	assert.doesNotMatch(articleHtml, /lp-figure-note/, 'roadmap is NOT a placeholder any more');
});

test('a flow figure captions with the AUTHORED .chart-caption, not the heading again', () => {
	// `liftChartCaption` puts the author's trailing line in `.chart-caption`, a SIBLING of
	// `.chart-body`, so re-hosting the body alone dropped it. matrix-grid lost its only caveat
	// the day it became a flow figure (2026-09-25); the heading is already the h2 above.
	const withCap = sections(
		`<section data-lattice-slide data-class="matrix-grid" class="matrix-grid chart-frame"><div class="cell-stage">
			<div class="masthead-lede"><h2>Levels</h2></div>
			<div class="chart-body"><div class="matrix-grid-figure"><table><tr><td>x</td></tr></table></div></div>
			<p class="chart-caption">Illustrative — <em>placements</em> vary.</p>
		</div></section>`,
	);
	const a = project(withCap).articleHtml;
	assert.match(a, /<\/div><figcaption>Illustrative — <em>placements<\/em> vary\.<\/figcaption><\/figure>/);
	assert.doesNotMatch(a, /<figcaption>Levels<\/figcaption>/);
	const noCap = sections(
		`<section data-lattice-slide data-class="roadmap" class="roadmap chart-frame"><div class="cell-stage">
			<div class="masthead-lede"><h2>Rollout</h2></div>
			<div class="chart-body"><table><tr><td>x</td></tr></table></div>
		</div></section>`,
	);
	assert.match(project(noCap).articleHtml, /<figcaption>Rollout<\/figcaption>/, 'no caption: the heading still captions');
});

test('every figure kind captions with the AUTHORED .chart-caption: svg media and spatial too', () => {
	// followup 2366-p3: the flow branch learned this first; the svg media branch took the
	// caption as plain text (dropping its markup) and the spatial branch took the heading.
	// All three now share one rule, `figcaptionFor`.
	const svg = sections(
		`<section data-lattice-slide data-class="bar" class="bar chart-frame"><div class="cell-stage">
			<div class="masthead-lede"><h2>Revenue</h2></div>
			<div class="chart-body"><svg aria-roledescription="bar chart" viewBox="0 0 10 10"><rect/></svg></div>
			<p class="chart-caption">Source: <em>audited</em> filings.</p>
		</div></section>`,
	);
	const a = project(svg).articleHtml;
	assert.match(a, /<figcaption>Source: <em>audited<\/em> filings\.<\/figcaption><\/figure>/, a);
	assert.doesNotMatch(a, /<figcaption>Revenue<\/figcaption>/, 'the heading is not repeated under the figure');
	assert.equal(a.split('audited').length - 1, 1, 'the caption prints once, as the caption');

	const spatial = sections(
		`<section data-lattice-slide data-class="word-cloud" class="word-cloud chart-frame"><div class="cell-stage">
			<div class="masthead-lede"><h2>Themes</h2></div>
			<div class="chart-body"><svg viewBox="0 0 10 10"><text>growth</text></svg></div>
			<p class="chart-caption">From 212 <em>open</em> responses.</p>
		</div></section>`,
	);
	const b = project(spatial).articleHtml;
	assert.match(b, /lp-spatial[\s\S]*<figcaption>From 212 <em>open<\/em> responses\.<\/figcaption><\/figure>/, b);
	assert.doesNotMatch(b, /<figcaption>Themes<\/figcaption>/);

	const bare = sections(
		`<section data-lattice-slide data-class="word-cloud" class="word-cloud chart-frame"><div class="cell-stage">
			<div class="masthead-lede"><h2>Themes</h2></div>
			<div class="chart-body"><svg viewBox="0 0 10 10"><text>growth</text></svg></div>
		</div></section>`,
	);
	assert.match(project(bare).articleHtml, /<figcaption>Themes<\/figcaption>/, 'no caption: the heading still captions');
});

test('flow-height figure class tokens are whitelisted (no attribute break-out)', () => {
	// The authored class list enters the figure `class="…"` attribute; esc() does not escape the
	// double-quote, so a stray quote in a class token must be stripped ([a-z0-9-] whitelist).
	const secs = sections(
		`<section data-lattice-slide data-class='progress "&gt;evil' class="progress"><div class="cell-stage">
			<div class="masthead-lede"><h2>Readiness</h2></div>
			<div class="chart-body"><div class="progress-bars">bars</div></div>
		</div></section>`,
	);
	const { articleHtml } = project(secs);
	assert.doesNotMatch(articleHtml, /class="lp-figure lp-chart chart-frame [^"]*"[^>]*evil/, 'no quote break-out');
	assert.match(articleHtml, /lp-figure lp-chart chart-frame progress/, 'the clean component token survives');
});

test('flow-height re-host drops the authored color-scheme modifier (article owns scheme)', () => {
	// A slide hard-marked `.dark` must NOT force a dark-tuned chart treatment into a LIGHT article;
	// Read·Article owns its scheme via data-lp-scheme + light-dark(). The chart VARIANT (`tinted`)
	// is kept; only `dark`/`light` are dropped.
	const secs = sections(
		`<section data-lattice-slide data-class="kanban tinted dark" class="kanban tinted dark"><div class="cell-stage">
			<div class="masthead-lede"><h2>Board</h2></div>
			<div class="chart-body"><div class="kanban-board">cards</div></div>
		</div></section>`,
	);
	const { articleHtml } = project(secs);
	assert.match(articleHtml, /class="lp-figure lp-chart chart-frame kanban tinted"/, 'kanban + tinted variant kept, dark dropped');
	assert.doesNotMatch(articleHtml, /chart-frame kanban tinted dark/, 'the dark scheme modifier is not carried');
});

test('a component whose PRIMARY chart SVG is aria-hidden (funnel) still re-hosts in color', () => {
	// funnel / map / quadrant / radar mark their MAIN chart svg aria-hidden (the data
	// rides the label / mark-detail channel). aria-hidden must NOT gate re-hosting — these
	// are self-contained data charts that re-host cleanly, carrying `chart-frame` so their
	// scoped `--chart-cat-*` colors resolve.
	const secs = sections(
		`<section data-lattice-slide class="funnel"><div class="cell-stage">
			<div class="masthead-lede"><h2>Deal funnel</h2></div>
			<svg class="funnel-svg" aria-hidden="true"><polygon class="funnel-band"/></svg>
		</div></section>`,
	);
	const { articleHtml } = project(secs);
	assert.match(
		articleHtml,
		/<figure class="lp-figure chart-frame"><svg class="funnel-svg"/,
		'the aria-hidden funnel chart svg re-hosts as a chart-frame figure',
	);
});

test('speech drops aria-hidden decoration nested inside a narrated block (#2115)', () => {
	// The real journey legend, copied off a rendered deck: a one-letter dot marked
	// aria-hidden, then the actor's visible name, both inside one <li>. The walker must
	// read the <li> (the name is only there) while dropping the dot, so `closest()` on
	// SKIP_SELECTOR cannot do it — the exclusion has to happen where the text is
	// collected. Before this, shipped `.vtt` sidecars for six decks said "Pprospect".
	const secs = sections(
		`<section data-lattice-slide class="journey"><div class="cell-stage">
			<div class="masthead-lede"><h2>Onboarding</h2></div>
			<ul class="journey-actors">
				<li class="journey-actor"><span class="journey-actor-dot" aria-hidden="true">P</span><span class="journey-actor-name">prospect</span></li>
				<li class="journey-actor"><span class="journey-actor-dot" aria-hidden="true">S</span><span class="journey-actor-name">sales</span></li>
			</ul>
		</div></section>`,
	);
	const [spoken] = speak(secs);
	assert.doesNotMatch(spoken, /Pprospect|Ssales/, 'the dot must not run into the label');
	assert.match(spoken, /prospect/, 'the label itself is the only carrier and must survive');
	assert.match(spoken, /sales/);
});

test('speech skips a block that is itself aria-hidden, and keeps its visible sibling', () => {
	// The other half: whole-block decoration (a split rail, a watermark) reaches the
	// walker as a block of its own. SKIP_SELECTOR covers this one; the assertion pins
	// that covering it did not also swallow the paragraph beside it.
	const secs = sections(
		`<section data-lattice-slide class="content form"><div class="cell-stage">
			<div class="masthead-lede"><h2>Progress</h2></div>
			<p aria-hidden="true">3 / 7</p>
			<p>Three of seven workstreams are complete.</p>
		</div></section>`,
	);
	const [spoken] = speak(secs);
	assert.doesNotMatch(spoken, /3 \/ 7/, 'the decorative counter is not narration');
	assert.match(spoken, /Three of seven workstreams are complete\./);
});

test('the ARTICLE keeps a block NESTED under an aria-hidden wrapper', () => {
	// The first cut of #2115 put `[aria-hidden="true"]` in the SHARED selector. `closest()`
	// matches self-or-ancestor, so that did not merely stop a hidden block from re-hosting —
	// it dropped everything nested under a hidden wrapper from the article too. Two shipped
	// shapes hit it and neither was in the fifteen decks measured: `lib/runtime/index.js`
	// renders Mermaid INTO a `<div class="mermaid" aria-hidden="true">`, and `plugins.js`
	// emits the deck logo as an aria-hidden `<img>` that is the section's first child on a
	// slide with no `.cell-stage`. Found by an independent checker, not by the corpus.
	const secs = sections(
		`<section data-lattice-slide class="content" data-class="content"><div class="cell-stage">
			<div class="masthead-lede"><h2>Flow</h2></div>
			<div class="mermaid" aria-hidden="true"><svg id="m1"><g><text>A</text></g></svg></div>
		</div></section>`,
		'<section data-lattice-slide class="title" data-class="title"><img class="deck-logo" src="l.svg" alt="" aria-hidden="true"><h1>Cover</h1><p>Sub</p></section>',
	);
	const { articleHtml } = project(secs);
	// `reidClone` suffixes ids so a re-hosted SVG cannot collide with the slide's own,
	// so match the element rather than the exact id.
	assert.match(articleHtml, /<figure class="lp-figure"><svg id="m1/, 'the mermaid SVG still re-hosts');
	assert.match(articleHtml, /class="deck-logo"/, 'the deck logo still re-hosts');
});

test('a LONG re-hosted diagram carries its floor and takes focus; a square one, a chart and a bad viewBox do not', () => {
	// A wide LR flowchart used to shrink to the column however narrow it got — 14px labels
	// drawn at 3.4px on a 390px phone. The kernel now writes natural width, floor (12/14 of
	// the viewBox, for a diagram at least 2:1 either way) and aspect ratio as custom
	// properties, and the hosts clamp the width between them inside a sideways-scrolling
	// figure. Focusable for the `<pre>` reason: a scroller that cannot take focus cannot be
	// scrolled from the keyboard.
	const secs = sections(
		`<section data-lattice-slide class="content" data-class="content"><div class="cell-stage">
			<div class="masthead-lede"><h2>Flow</h2></div>
			<svg id="m1" aria-roledescription="flowchart-v2" viewBox="-8 -8 1409 67"><g><text>A</text></g></svg>
		</div></section>`,
		`<section data-lattice-slide class="content" data-class="content"><div class="cell-stage">
			<div class="masthead-lede"><h2>Broken</h2></div>
			<svg id="m2" aria-roledescription="flowchart-v2" viewBox="0 0 0 67"><g><text>B</text></g></svg>
		</div></section>`,
		`<section data-lattice-slide class="content" data-class="content"><div class="cell-stage">
			<div class="masthead-lede"><h2>Share</h2></div>
			<svg id="m3" aria-roledescription="pie" viewBox="0 0 547 450"><g><text>C</text></g></svg>
		</div></section>`,
		`<section data-lattice-slide class="content" data-class="content"><div class="cell-stage">
			<div class="masthead-lede"><h2>Down</h2></div>
			<svg id="m4" aria-roledescription="flowchart-v2" viewBox="0 0 113 976"><g><text>D</text></g></svg>
		</div></section>`,
		`<section data-lattice-slide class="content" data-class="content"><div class="cell-stage">
			<div class="masthead-lede"><h2>Plan</h2></div>
			<svg id="m5" aria-roledescription="gantt" viewBox="0 0 1152 300" style="--mmd-labels-w: 64.358; --mmd-labels-h: 16.76;"><g><text>E</text></g></svg>
		</div></section>`,
	);
	const { articleHtml } = project(secs);
	assert.match(
		articleHtml,
		/<figure class="lp-figure lp-diagram" tabindex="0" style="--lp-fig-w:1409px;--lp-fig-min-w:1207.7px;--lp-fig-ratio:21.0299"><svg id="m1/,
		'a long diagram carries its size, a floor of 12/14 and a tab stop',
	);
	// Near-square: panning a pie shows a cut circle, so it keeps scaling to the column —
	// floor 0, and no tab stop, since a figure that cannot overflow cannot scroll.
	assert.match(
		articleHtml,
		/<figure class="lp-figure lp-diagram" style="--lp-fig-w:547px;--lp-fig-min-w:0px;--lp-fig-ratio:1.2156"><svg id="m3/,
		'a near-square diagram gets no floor and no tab stop',
	);
	// Tall: floored, so the height cap stops shrinking its labels, but its floor is far
	// narrower than any column, so it never scrolls sideways and takes no tab stop.
	assert.match(
		articleHtml,
		/<figure class="lp-figure lp-diagram" style="--lp-fig-w:113px;--lp-fig-min-w:96.9px;--lp-fig-ratio:0.1158"><svg id="m4/,
		'a tall diagram is floored but not focusable',
	);
	// Stamped: the floor is 12 px a label, exact. A slide-wide gantt laid out at 17.9 px is 64.358 labels wide, so its
	// floor is 772.3 px and it fits an 820 px tablet's column; the 12/14 ratio floored it at 987.4 px and it scrolled.
	assert.match(articleHtml, /--lp-fig-min-w:772\.3px;--lp-fig-ratio:3\.84"><svg id="m5/, 'a stamped diagram floors at 12 px a label');
	assert.match(articleHtml, /<figure class="lp-figure"><svg id="m2/, 'a zero-width viewBox gets no floor, not a NaN');
	assert.doesNotMatch(articleHtml, /NaN/);
	// A chart is token-driven and fills its band — it never carries aria-roledescription,
	// so it must never pick up the floor.
	const chart = project(
		sections(
			'<section data-lattice-slide class="content" data-class="content"><div class="cell-stage"><svg class="funnel-svg" viewBox="0 0 900 400"><g></g></svg></div></section>',
		),
	).articleHtml;
	assert.doesNotMatch(chart, /lp-diagram|--lp-fig-min/, 'a chart svg is not a diagram');
});

test('speech drops a whole subtree under an aria-hidden wrapper, article and speech disagreeing on purpose', () => {
	// The other half of the split: `aria-hidden` governs what is ANNOUNCED, not what is
	// DRAWN, so the same wrapper is silent in speech and visible in the article.
	const secs = sections(
		`<section data-lattice-slide class="content" data-class="content"><div class="cell-stage">
			<div class="masthead-lede"><h2>H</h2></div>
			<div aria-hidden="true"><p>DECORATIVE</p></div>
			<p>Spoken.</p>
		</div></section>`,
	);
	const [spoken] = speak(secs);
	assert.doesNotMatch(spoken, /DECORATIVE/);
	assert.match(spoken, /Spoken\./);
	assert.match(project(secs).articleHtml, /DECORATIVE/, 'the article still draws it');
});

test('aria-hidden is matched case-insensitively, as ARIA defines it', () => {
	// A browser hides `aria-hidden="TRUE"`, so a reader that still spoke it would disagree
	// with what the viewer sees. No engine emitter writes it that way; hand-authored HTML
	// reaches this projection untouched and can.
	const secs = sections(
		`<section data-lattice-slide class="content" data-class="content"><div class="cell-stage">
			<div class="masthead-lede"><h2>U</h2></div>
			<p><span aria-hidden="TRUE">X</span>visible</p>
		</div></section>`,
	);
	const [spoken] = speak(secs);
	assert.doesNotMatch(spoken, /Xvisible/);
	assert.match(spoken, /visible\./);
});

test('honoring aria-hidden in speech leaves the ARTICLE markup alone', () => {
	// The article re-hosts a block's whole outerHTML, so decoration inside a paragraph
	// rides along as markup and stays VISIBLE — which is right: aria-hidden is about
	// what is announced, not about what is drawn. Measured across fifteen rendered
	// decks, the article projection is byte-identical across this change; this pins the
	// mechanism so a later "tidy-up" cannot start stripping the visual copy.
	const secs = sections(
		`<section data-lattice-slide class="content form"><div class="cell-stage">
			<div class="masthead-lede"><h2>Formula</h2></div>
			<p><span class="katex"><span class="katex-mathml">x=1</span><span class="katex-html" aria-hidden="true">x=1</span></span></p>
		</div></section>`,
	);
	const { articleHtml } = project(secs);
	assert.match(articleHtml, /class="katex-html" aria-hidden="true"/, 'the visual copy still renders');
});

test('speechText does not mutate the DOM it is handed when it strips decoration', () => {
	// The Studio Present path re-projects the caller's own nodes on every slide change,
	// so a strip that removed the decoration in place would blank the monogram on screen
	// the first time a slide was narrated.
	const secs = sections(
		`<section data-lattice-slide class="content form"><div class="cell-stage">
			<div class="masthead-lede"><h2>Roster</h2></div>
			<ul><li><span aria-hidden="true">AO</span><span>Ada Okafor</span></li></ul>
		</div></section>`,
	);
	const before = secs[0].outerHTML;
	speak(secs);
	assert.equal(secs[0].outerHTML, before, 'the caller\'s DOM is untouched');
});

test('nesting is preserved (no flatten-to-textContent) and chrome is skipped', () => {
	const secs = sections(
		`<section data-lattice-slide class="inventory form"><div class="cell-stage">
			<ul><li>Parent<ul><li>Child</li></ul></li></ul>
		</div><footer>PAGE CHROME</footer><span class="lat-pagination">2</span>
		<aside class="lattice-notes">secret speaker note</aside></section>`,
	);
	const { articleHtml } = project(secs);
	assert.match(articleHtml, /<ul><li>Parent<ul><li>Child<\/li><\/ul><\/li><\/ul>/, 'nested list kept intact');
	assert.doesNotMatch(articleHtml, /PAGE CHROME/, 'footer chrome skipped');
	assert.doesNotMatch(articleHtml, /pagination|secret speaker note/, 'pagination + notes skipped');
});

test('the sr-only accessible description is skipped, not duplicated as visible prose', () => {
	const secs = sections(
		`<section data-lattice-slide class="title" aria-describedby="lat-desc-1">
			<p class="lattice-description" id="lat-desc-1">A dark title slide reading "Deck title".</p>
			<h1>Deck title</h1><p>Subtitle line.</p></section>`,
	);
	const { articleHtml } = project(secs);
	assert.doesNotMatch(articleHtml, /dark title slide reading/, 'the a11y description text is not re-emitted as prose');
	assert.match(articleHtml, /<h1[^>]*>Deck title<\/h1>/);
	assert.match(articleHtml, /<p>Subtitle line\.<\/p>/);
});

test('deeper walk recovers content nested in wrapper divs (compare-code / split-panel)', () => {
	const secs = sections(
		`<section data-lattice-slide data-class="split-panel" class="split-panel form"><div class="masthead-lede"><h2>Deep dive</h2></div>
			<div class="panel-left"><p>Intro line.</p></div>
			<div class="panel-right"><ol><li>Step one</li><li>Step two</li></ol></div></section>`,
	);
	const { articleHtml } = project(secs);
	assert.match(articleHtml, /Intro line\./, 'the intro in a wrapper div is recovered');
	assert.match(articleHtml, /<ol><li>Step one<\/li><li>Step two<\/li><\/ol>/, 'the nested ordered list is recovered');
});

test('a pure-visual component with no prose gets an honest placeholder, never an empty heading', () => {
	// gantt/kanban render as CSS-grid divs (no svg/img/prose) → must not be blank.
	const secs = sections(
		`<section data-lattice-slide data-class="gantt" class="gantt form chart-frame"><div class="masthead-lede"><h2>Schedule</h2></div>
			<div class="gantt-chart"><div class="gantt-bar"></div></div></section>`,
	);
	const { articleHtml } = project(secs);
	assert.match(articleHtml, /<h2 id="lp-sec-0">Schedule<\/h2>/);
	assert.match(articleHtml, /lp-visual-note/, 'an honest visual-layout note stands in for the empty body');
	// THE NOTE NAMES NO VIEW, and this assertion used to demand the opposite. "best seen in
	// the Present or Read · Slides view" is true in the player and false in a `--read`
	// export, which has neither and whose slide stack was deliberately removed — a
	// placeholder that sends a reader somewhere the artifact does not go.
	assert.doesNotMatch(articleHtml, /Present|Read · Slides/, 'the note must not name a view the artifact may not have');
});

// A component that cannot be re-hosted as a picture is not therefore contentless.
// `state-chart` authors a full sentence for the accessibility tree in its own transform
// (`stateChartDesc`) and the article threw it away, so every state name and every
// transition was absent from the only copy a summarizer gets. Measured on
// `examples/chart-narration.md` before this: the slide projected to the note alone.
test('a visual-layout slide contributes the description the visual already carries', () => {
	const secs = sections(
		`<section data-lattice-slide data-class="state-chart" class="state-chart"><div class="cell-stage">
			<div class="masthead-lede"><h2>Approval flow</h2></div>
			<svg class="state-chart-edges" aria-hidden="true"><desc>States — 1. Draft (start); 2. In Review; 3. Published (end). Transitions — on submit, Draft to In Review</desc><path/></svg>
			<ol class="state-nodes"><li class="state-node"><span class="state-index">1</span><span class="state-label">Draft</span></li></ol>
		</div></section>`,
	);
	const { articleHtml } = project(secs);
	// A real <p>, OUTSIDE the figure: Readability's candidates are `p`, `pre` and `article`,
	// so a sentence buried in a figure caption is not one.
	assert.match(articleHtml, /<p>States — 1\. Draft \(start\)/, "the visual's own description reaches the article as a paragraph");
	assert.match(articleHtml, /on submit, Draft to In Review/, 'including the transitions, which no other channel carries');
	assert.match(articleHtml, /lp-visual-note/, 'and the note still says the diagram itself is on the slide');
	// Not the generic block walk: that yields "1Draft" — the index welded to its label.
	assert.doesNotMatch(articleHtml, /1Draft/, 'the raw node list is noise and must not be projected');
});

test('a visual-layout slide that describes itself nowhere gets the note alone, not an invention', () => {
	// A placeholder component with NO description channel of any kind. `journey` used to be
	// this case and no longer is (it builds one in its own transform now), so the fixture is
	// deliberately a bare board with nothing to recover — the point is that the projection
	// invents nothing, not that any particular component is mute.
	const secs = sections(
		`<section data-lattice-slide data-class="journey" class="journey"><div class="cell-stage">
			<div class="masthead-lede"><h2>Onboarding</h2></div>
			<div class="journey-board"><ol class="journey-legend"><li class="journey-actor"><span class="journey-actor-dot">P</span><span class="journey-actor-name">prospect</span></li></ol></div>
		</div></section>`,
	);
	const { articleHtml } = project(secs);
	assert.match(articleHtml, /lp-visual-note/, 'the note stands in');
	assert.doesNotMatch(articleHtml, /<p>[^<]/, 'nothing is synthesized — inventing a description is worse than admitting there is none');
	assert.doesNotMatch(articleHtml, /Pprospect/, 'and the welded legend is not projected as a substitute');
});

// The COMPONENT channel. `journey` builds its own text alternative in its transform and
// tags it `data-lattice-desc`; the kernel reads that hook rather than a list of component
// class names, so a component learning to describe itself needs no edit here.
test("a visual-layout slide contributes a component's own text alternative", () => {
	const secs = sections(
		`<section data-lattice-slide data-class="journey" class="journey"><div class="cell-stage">
			<div class="masthead-lede"><h2>Onboarding</h2></div>
			<div class="journey-board"><p class="journey-desc" data-lattice-desc>Actors — prospect, user. Discover — Search (prospect), mood 4 of 5.</p><ol class="journey-legend"><li class="journey-actor"><span class="journey-actor-dot">P</span><span class="journey-actor-name">prospect</span></li></ol></div>
		</div></section>`,
	);
	const { articleHtml } = project(secs);
	assert.match(articleHtml, /<p>Actors — prospect, user\. Discover — Search \(prospect\), mood 4 of 5\.<\/p>/, 'the board\'s own sentence reaches the article as a paragraph');
	assert.match(articleHtml, /lp-visual-note/, 'and the note still says the board itself is on the slide');
});

// THE AUTHOR'S CHANNEL WINS, and it is read off the SECTION rather than the stage. A
// `describe:` pragma is injected just inside <section>, OUTSIDE `.cell-stage` — so a
// stage-scoped lookup could never find it, and that channel was dead on arrival. Document
// order then gives the priority for free.
// AUTOSPLIT COPIES THE COMPONENT ONTO EVERY PAGE OF A RUN, so each page describes itself
// identically. Measured on `examples/portrait-journey.md` before this: NINE `Actors — …`
// paragraphs in one article, three distinct sentences in three consecutive copies each.
test('a description is emitted once per split run, not once per page', () => {
	const board = (run, role) =>
		`<section data-lattice-slide data-class="journey" class="journey" data-split-run="${run}" data-split-role="${role}"><div class="cell-stage">
			<div class="masthead-lede"><h2>Onboarding</h2></div>
			<div class="journey-board"><p class="journey-desc" data-lattice-desc>Actors — prospect, user.</p></div>
		</div></section>`;
	const { articleHtml } = project(sections(board(2, 'body'), board(2, 'body'), board(2, 'body')));
	assert.equal((articleHtml.match(/Actors — prospect, user\./g) || []).length, 1, 'three pages of ONE board describe it once');
	// …and every page still gets its heading and its note, so no slide vanishes.
	assert.equal((articleHtml.match(/id="lp-sec-\d+"/g) || []).length, 3);
	assert.equal((articleHtml.match(/lp-visual-note/g) || []).length, 3);
});

test('a different split run describes itself again', () => {
	const board = (run, who) =>
		`<section data-lattice-slide data-class="journey" class="journey" data-split-run="${run}"><div class="cell-stage">
			<div class="masthead-lede"><h2>Onboarding</h2></div>
			<div class="journey-board"><p class="journey-desc" data-lattice-desc>Actors — ${who}.</p></div>
		</div></section>`;
	const { articleHtml } = project(sections(board(2, 'prospect'), board(3, 'buyer')));
	assert.match(articleHtml, /Actors — prospect\./);
	assert.match(articleHtml, /Actors — buyer\./, 'a second run is a second board, not a repeat');
});

// The note is ALSO the generic-produced-nothing fallback, so it fires on components that are
// not diagrams. It used to claim "the diagram itself is on the slide" — false on four `content`
// and two `list-criteria` slides of one shipped deck — and before that it named two views a
// `--read` export does not have. It must assert nothing about what the slide holds.
test('the visual-layout note claims no diagram', () => {
	const secs = sections(
		`<section data-lattice-slide data-class="gantt" class="gantt"><div class="cell-stage">
			<div class="masthead-lede"><h2>Schedule</h2></div><div class="gantt-chart"><div class="gantt-bar"></div></div>
		</div></section>`,
	);
	const { articleHtml } = project(secs);
	assert.match(articleHtml, /lp-visual-note/);
	assert.doesNotMatch(articleHtml, /diagram/, 'this fallback also catches content and list slides');
	assert.doesNotMatch(articleHtml, /Present|Read · Slides/, 'nor a view the artifact may not have');
});

// The board's own sr-only summary is for a reader of the DOM, and the article reads it
// directly off the section — so leaving it in the speech walkers made every journey slide
// narrate the summary and then narrate the board again.
test("a component's own description is not narrated on top of the component", () => {
	const secs = sections(
		`<section data-lattice-slide data-class="journey" class="journey"><div class="cell-stage">
			<div class="masthead-lede"><h2>Onboarding</h2></div>
			<div class="journey-board"><p class="journey-desc" data-lattice-desc>Actors — prospect, user. Discover — Search (prospect), mood 4 of 5.</p><ol class="journey-stages"><li><span class="journey-stage-name">Discover</span></li></ol></div>
		</div></section>`,
	);
	const spoken = speak(secs).join(' ');
	assert.doesNotMatch(spoken, /Actors — prospect/, 'the summary is for a DOM reader, not a second narration');
	assert.match(spoken, /Discover/, 'the board itself still narrates');
});

test("an author's describe: beats the component's own description", () => {
	const secs = sections(
		`<section data-lattice-slide data-class="journey" class="journey"><p class="lattice-description" id="lat-desc-1">The onboarding path, as the sales team tells it.</p><div class="cell-stage">
			<div class="masthead-lede"><h2>Onboarding</h2></div>
			<div class="journey-board"><p class="journey-desc" data-lattice-desc>Actors — prospect, user.</p></div>
		</div></section>`,
	);
	const { articleHtml } = project(secs);
	assert.match(articleHtml, /<p>The onboarding path, as the sales team tells it\.<\/p>/, "the author's description is what the reader gets");
	assert.doesNotMatch(articleHtml, /<p>Actors — prospect, user\.<\/p>/, 'not both — one description per slide');
});

// The handout (`<!-- @handout{…} -->`, engineering/decisions/2026-11-20-four-notes.md) is written for someone reading
// the deck alone, which is what the Read article is. The exporter carries it as a hidden `aside.lattice-handout`, and
// the article prints it after the slide's body: blank lines are paragraphs, its text is escaped, and a split run that
// carries it on every page prints it once.
test('a slide\'s handout prints after its body, as paragraphs, escaped', () => {
	const { articleHtml } = project(sections(
		'<section data-lattice-slide data-class="content" class="content"><h2>Pipeline</h2><p>Body.</p><aside class="lattice-handout" hidden data-slide="1">Measured over 30 days &lt;b&gt;.\n\nSee the appendix.</aside><aside class="lattice-notes" hidden>Speaker only.</aside></section>',
	));
	assert.match(articleHtml, /<aside class="lp-handout"><p>Measured over 30 days &lt;b&gt;\.<\/p><p>See the appendix\.<\/p><\/aside>/);
	assert.ok(articleHtml.indexOf('Body.') < articleHtml.indexOf('lp-handout'), 'after the slide body');
	assert.doesNotMatch(articleHtml, /Speaker only/, 'the speaker note is not the handout');
});

test('a split run prints its handout once; a second run prints its own; a slide with none adds nothing', () => {
	const page = (run, words) =>
		`<section data-lattice-slide data-class="content" class="content" data-split-run="${run}"><h2>Long list</h2><p>Part.</p><aside class="lattice-handout" hidden>${words}</aside></section>`;
	const { articleHtml } = project(sections(page('r1', 'Run one handout.'), page('r1', 'Run one handout.'), page('r1', 'Run one handout.'), page('r2', 'Run two handout.')));
	assert.equal((articleHtml.match(/Run one handout\./g) || []).length, 1, 'three pages of one run print it once');
	assert.equal((articleHtml.match(/Run two handout\./g) || []).length, 1);
	const plain = sections('<section data-lattice-slide data-class="content" class="content"><h2>A</h2><p>Body.</p></section>');
	assert.doesNotMatch(project(plain).articleHtml, /lp-handout/);
	assert.equal(project(plain).articleHtml.endsWith('\n'), false, 'no empty part is joined in for a slide with no handout');
});

test('divider is an h2 sub-entry, not an h1 competing with the cover (§A2)', () => {
	const secs = sections(
		'<section data-lattice-slide data-class="title" class="title"><h1>Cover</h1></section>',
		'<section data-lattice-slide data-class="divider" class="divider"><h2>Part Two</h2></section>',
	);
	const { toc } = project(secs);
	assert.equal(toc[0].level, 1, 'cover is h1');
	assert.equal(toc[1].level, 2, 'divider is h2');
});

test('a slide with no heading still gets a stable TOC entry (never blank)', () => {
	const secs = sections('<section data-lattice-slide class="content form"><div class="cell-stage"><p>Just body.</p></div></section>');
	const { toc, articleHtml } = project(secs);
	assert.equal(toc.length, 1);
	assert.match(toc[0].text, /Slide 1/);
	assert.match(articleHtml, /Just body\./);
});

// ── projectDeckToSpeech (Phase 2, 2026-07-11-manifest-speech-contract §6) ──────
// Emits per-slide natural DISPLAY narration; the downstream buildTrack (Cadenza
// Phase 1) expands tokens to spoken form. These pin the reorder/verbatim/skip
// primitives and the natural ordering.

test('speech kpi/stats: value-lead tiles REORDER to "label: value" (the motivating example)', () => {
	const secs = sections(
		`<section data-lattice-slide data-class="kpi" class="kpi form"><div class="cell-stage"><div class="masthead-lede"><p>Financial</p><h2>Q4 in review</h2></div>
			<ol><li><span class="lat-label">$2.4B</span><ul><li>Total revenue</li></ul></li>
			    <li><span class="lat-label">42%</span><ul><li>Gross margin</li></ul></li></ol>
		</div></section>`,
	);
	const [text] = speak(secs);
	assert.match(text, /Total revenue: \$2\.4B\./, 'label fronted, value focal — not value-first');
	assert.match(text, /Gross margin: 42%\./);
	assert.match(text, /^Financial\. Q4 in review\./, 'eyebrow then heading lead');
	assert.doesNotMatch(text, /\$2\.4B\. Total revenue/, 'never value-before-label');
});

test('speech big-number: figure reads INTO its caption ("0 boxes"), never a colon hard-stop ("0:")', () => {
	// A big-number is a bare list lead (- value / - caption), NOT a `<strong>` kpi tile,
	// so it fell through the generic nested-list "head: body" join and fronted the number
	// with a COLON — "0: boxes to drag". A TTS voice treats a colon after a tiny token as
	// a hard stop and speaks ONLY the number ("zero"), skipping the caption (the live
	// lattice.style bug: "only zero is read"). It must read as one phrase, colon-free.
	// The REAL rendered structure: the eyebrow is a bare `<p><code>` in the stage (NOT a
	// `.masthead-lede`), so eyebrowOf misses it and the dedicated walker's `pre` capture is
	// what keeps it — this fragment mirrors `render()`'s output for a big-number slide.
	const secs = sections(
		`<section data-lattice-slide data-class="big-number" class="big-number form"><div class="cell-stage"><p><code>The whole idea</code></p>
			<ul><li>0<ul><li>boxes to drag — you write Markdown, the engine designs the slide.</li></ul></li></ul>
		</div></section>`,
	);
	const [text] = speak(secs);
	assert.match(text, /0 boxes to drag/, 'number reads straight into its caption, no colon');
	assert.doesNotMatch(text, /0:\s/, 'never a colon hard-stop after the figure');
	assert.match(text, /^The whole idea\./, 'the eyebrow is kept, not dropped by the dedicated walker');
	assert.equal(text.match(/The whole idea/g).length, 1, 'the eyebrow is spoken exactly once, never doubled');
});

test('speech big-number: the canonical percent example reads "92% of the audience…", not "92%:"', () => {
	const [text] = speak(sections(
		`<section data-lattice-slide data-class="big-number" class="big-number"><div class="cell-stage">
			<ul><li>92%<ul><li>of the audience remembers a single number from a deck.</li></ul></li></ul>
		</div></section>`,
	));
	assert.match(text, /92% of the audience remembers a single number from a deck\./);
	assert.doesNotMatch(text, /92%:/, 'no colon between the figure and its caption');
});

test('speech quote: verbatim guard — quote as-is then attribution as a clause', () => {
	const secs = sections(
		`<section data-lattice-slide data-class="quote" class="quote form"><div class="cell-stage">
			<blockquote><p>The signal was always there.</p></blockquote><p>— Head of Product</p>
		</div></section>`,
	);
	const [text] = speak(secs);
	assert.match(text, /The signal was always there\. Head of Product\./);
});

test('speech generic: nested "- Title / body" reads "Title: body", siblings coordinated', () => {
	const secs = sections(
		`<section data-lattice-slide data-class="list" class="list form"><div class="cell-stage"><div class="masthead-lede"><h2>Risks</h2></div>
			<ul><li>Supply chain<ul><li>fragile in Q3</li></ul></li><li>Regulatory exposure</li></ul>
		</div></section>`,
	);
	const [text] = speak(secs);
	assert.match(text, /Supply chain: fragile in Q3\./);
	assert.match(text, /Regulatory exposure\./);
});

test('speech table: header-bound row read, never pipe/dash glyphs', () => {
	const secs = sections(
		`<section data-lattice-slide data-class="table" class="table form"><div class="cell-stage"><div class="masthead-lede"><h2>Options</h2></div>
			<table><thead><tr><th>Option</th><th>Cost</th></tr></thead><tbody><tr><td>Plan A</td><td>$10</td></tr><tr><td>Plan B</td><td>$20</td></tr></tbody></table>
		</div></section>`,
	);
	const [text] = speak(secs);
	assert.match(text, /Plan A — Cost: \$10\./);
	assert.match(text, /Plan B — Cost: \$20\./);
	assert.doesNotMatch(text, /---|\|/, 'no table chrome glyphs');
});

test('speech media (chart/diagram): the visual is SKIPPED — heading + eyebrow only, no SVG', () => {
	const secs = sections(
		`<section data-lattice-slide data-class="funnel" class="funnel form"><div class="cell-stage"><div class="masthead-lede"><p>Pipeline</p><h2>Conversion</h2></div>
			<svg><text>90</text></svg>
		</div></section>`,
	);
	const [text] = speak(secs);
	assert.match(text, /Pipeline\. Conversion\./);
	assert.doesNotMatch(text, /90|svg|<text>/, 'the SVG is never read');
});

test('speech is 1:1 with sections; an empty slide projects to ""', () => {
	const secs = sections('<section data-lattice-slide data-class="content" class="content form"><div class="cell-stage"></div></section>');
	const out = speak(secs);
	assert.equal(out.length, 1);
	assert.equal(out[0], '');
});

// ── projectDeckToSpeech: adversarial-review regressions (Phase 2 trio) ─────────

test('speech kpi: a delta-first tile fronts the NAME, not the delta', () => {
	const [t] = speak(sections(
		`<section data-lattice-slide data-class="kpi" class="kpi"><div class="cell-stage"><ol><li><span class="lat-label">$2.4B</span><ul><li>+9%</li><li>Total revenue</li></ul></li></ol></div></section>`,
	));
	assert.match(t, /Total revenue: \$2\.4B/, 'name fronted');
	assert.doesNotMatch(t, /\+9%: \$2\.4B/, 'never binds the value to the delta');
});

test('speech kpi: value wrapped in a div still reorders label-first (not value-first)', () => {
	const [t] = speak(sections(
		`<section data-lattice-slide data-class="kpi" class="kpi"><div class="cell-stage"><ol><li><div><span class="lat-label">$5M</span></div><ul><li>ARR</li></ul></li></ol></div></section>`,
	));
	assert.match(t, /ARR: \$5M/);
	assert.doesNotMatch(t, /\$5M: ARR/, 'never value-first');
});

test('speech kpi/stats: intro prose before the tiles is kept, not dropped', () => {
	const [t] = speak(sections(
		`<section data-lattice-slide data-class="stats" class="stats"><div class="cell-stage"><div class="masthead-lede"><h2>Metrics</h2></div><p>Our headline numbers this quarter.</p><ol><li><span class="lat-label">73%</span><ul><li>faster close</li></ul></li><li><span class="lat-label">4.2×</span><ul><li>recall</li></ul></li></ol></div></section>`,
	));
	assert.match(t, /Our headline numbers this quarter\./, 'intro sentence kept');
	assert.match(t, /faster close: 73%/);
});

test('speech table: a headerless table keeps every row and fabricates NO header binding', () => {
	const [t] = speak(sections(
		`<section data-lattice-slide data-class="x" class="x"><div class="cell-stage"><table><tr><td>Plan A</td><td>10</td></tr><tr><td>Plan B</td><td>20</td></tr></table></div></section>`,
	));
	assert.match(t, /Plan A — 10\./, 'first row kept, read linearly');
	assert.match(t, /Plan B — 20\./);
	assert.doesNotMatch(t, /10: 20/, 'no fabricated column binding');
});

test('speech generic: a <dl> ledger (wifi/contact) reads term: definition, not dropped', () => {
	const [t] = speak(sections(
		`<section data-lattice-slide data-class="wifi" class="wifi"><div class="cell-stage"><dl><dt>Network</dt><dd>ACME-Guest</dd><dt>Password</dt><dd>sunflower-42</dd></dl></div></section>`,
	));
	assert.match(t, /Network: ACME-Guest\./);
	assert.match(t, /Password: sunflower-42\./);
});

test('speech media: the figcaption (the one prose slot) IS read, the SVG is not', () => {
	const [t] = speak(sections(
		`<section data-lattice-slide data-class="funnel" class="funnel"><div class="cell-stage"><div class="masthead-lede"><h2>Q4 Chart</h2></div><figure><svg><text>90</text></svg><figcaption>Revenue rose thirty percent.</figcaption></figure></div></section>`,
	));
	// Heading (lead) → figcaption (body) now cross a PARAGRAPH beat (blank line), not a space.
	assert.match(t, /Q4 Chart\.\n\nRevenue rose thirty percent\./);
	assert.doesNotMatch(t, /90|<text>|svg/, 'the SVG is never read');
});

test('speech: ONE paragraph beat between the lead (title) and the body; body blocks flow', () => {
	// The single paragraph beat on a slide is the lead→body topic shift (buildTrack reads the blank
	// line as a PARAGRAPH_PAUSE_MS beat). Body blocks — a paragraph, a list — stay space-joined (a beat
	// between EVERY block was too much on-device). See the paragraph-pauses ADR.
	const [t] = speak(sections(
		`<section data-lattice-slide data-class="list" class="list"><div class="cell-stage"><h2>Roadmap</h2><p>We ship in three phases.</p><ul><li>Design.</li><li>Build.</li></ul></div></section>`,
	));
	// One beat after the title…
	assert.match(t, /Roadmap\.\n\nWe ship in three phases\. Design\. Build\./);
	// …and NO beat between the body blocks (they read as one flowing run).
	assert.doesNotMatch(t, /phases\.\n\nDesign/, 'body blocks flow — no beat between paragraph and list');
	assert.doesNotMatch(t, /Design\.\n\nBuild\./, 'list items flow within their block');
});

test('speech generic: three-level nesting never mashes words together', () => {
	const [t] = speak(sections(
		`<section data-lattice-slide data-class="list" class="list"><div class="cell-stage"><ul><li>Phase one<ul><li>Design<ul><li>wireframes</li></ul></li><li>Build</li></ul></li></ul></div></section>`,
	));
	assert.doesNotMatch(t, /Designwireframes/, 'no run-together text across levels');
	assert.match(t, /Phase one:/);
});

test('speech generic: a card title ending in a period drops it before the colon (no "Write.:")', () => {
	const [t] = speak(sections(
		`<section data-lattice-slide data-class="cards-grid" class="cards-grid"><div class="cell-stage"><ul><li>Write.<ul><li>Plain Markdown.</li></ul></li><li>Choose a component.<ul><li>Tag a slide.</li></ul></li></ul></div></section>`,
	));
	assert.doesNotMatch(t, /Write\.:/, 'authored period is not doubled with the composed colon');
	assert.match(t, /Write: Plain Markdown\./);
	assert.match(t, /Choose a component: Tag a slide\./);
});

test('speech generic: a question lead (q-and-a) KEEPS its "?" and is not fronted with a colon', () => {
	const [t] = speak(sections(
		`<section data-lattice-slide data-class="q-and-a" class="q-and-a"><div class="cell-stage"><ul><li>Will the board raise cost?<ul><li>Yes, and here is the plan.</li></ul></li></ul></div></section>`,
	));
	assert.match(t, /raise cost\? Yes, and here is the plan\./, 'question mark kept, answer follows as its own sentence');
	assert.doesNotMatch(t, /raise cost[?:]*:/, 'no colon fronting (and no "?:" doubling) after a question');
});

// ── projectDeckToSpeech: state-marker reading (Phase 3), from REAL engine renders ──
// [x]/[-]/[ ]/[/] render with the glyph STRIPPED, meaning surviving only in a CSS
// class; the projection recovers it. These render authored Markdown through the
// REAL engine (not hand-written classes) so a renderer class rename fails a test
// instead of silently muting narration — and so the COMPONENT-KEYED word register
// (checklist "to do" vs obligation-matrix "exempt" for the same [ ]→todo class) is
// pinned against reality.
const engine = require('../../../lib/engine/index.js');
function renderSpeech(md) {
	const { html } = engine.render(md, 'indaco', {});
	const dom = new JSDOM(`<body>${html}</body>`);
	return speak([...dom.window.document.querySelectorAll('section[data-class]')]);
}

test('stats: the label-first KPI reorder holds on a REAL engine render, not just synthetic DOM', () => {
	// The flagship reorder (label fronted, value focal) is otherwise pinned only on
	// hand-built `.cell-stage` sections; this proves the engine actually emits the
	// structure `speakStats` reorders, so a renderer change that broke it would fail
	// a test. It is also the contract the live Studio Present path now shares (both
	// surfaces run this same projection on the rendered DOM).
	const [t] = renderSpeech('<!-- @meta{layout=stats} -->\n\n## Quarter\n\n1. $2.4B\n   - Total revenue\n2. 4.2×\n   - Signal recall\n');
	assert.match(t, /Total revenue: \$2\.4B/, 'metric name fronted, value focal');
	assert.doesNotMatch(t, /\$2\.4B\. Total revenue/, 'never value-before-label');
});

test('split-compare: each column\'s <strong> header labels its bullets (not dropped)', () => {
	// split-compare renders a column as `.option > <strong>header</strong> + <ul>`; a bare
	// <strong> is not a block the generic walker selects, so the header was silently dropped
	// and the bullets read unattributed. It must read "header: bullets".
	const [t] = renderSpeech(
		'<!-- @meta{layout=split-compare} -->\n\n## Old vs new.\n\n- Slide editors\n  - You place every box by hand\n- Lattice\n  - You write the content\n',
	);
	assert.match(t, /Slide editors: You place every box by hand/);
	assert.match(t, /Lattice: You write the content/);
});

test('checklist: completion register — [x]→done, [ ]→to do, [-]→partial', () => {
	const [t] = renderSpeech('<!-- @meta{layout=checklist} -->\n\n## Gate\n\n- [x] Encryption at rest\n- [ ] SOC 2 audit\n- [-] DR drills\n');
	assert.match(t, /Encryption at rest: done\./);
	assert.match(t, /SOC 2 audit: to do\./);
	assert.match(t, /DR drills: partial\./);
});

test('verdict-grid: verdict register — [x]→yes, [!]→no, [-]→partial, [?]→unknown, [ ]→not assessed', () => {
	const [t] = renderSpeech('<!-- @meta{layout=verdict-grid} -->\n\n## Options\n\n- Path A\n  - [x] Speed\n  - [!] Cost\n  - [-] Adoption\n  - [?] Support\n  - [ ] Pricing\n');
	assert.match(t, /Speed: yes/);
	assert.match(t, /Cost: no/);
	assert.match(t, /Adoption: partial/);
	assert.match(t, /Support: unknown/);
	assert.match(t, /Pricing: not assessed/);
});

test('pricing: each marker speaks its answer in the pricing register', () => {
	const [t] = renderSpeech('<!-- @meta{layout=pricing} -->\n\n## Plans\n\n- Starter `$0`\n  - [x] Workspace\n  - [ ] Audit log\n  - [/] SSO\n  - [!] Export\n  - For one team.\n');
	assert.match(t, /Workspace: included/);
	assert.match(t, /Audit log: coming/);
	assert.match(t, /SSO: not included/);
	assert.match(t, /Export: missing/);
});

test('obligation-matrix: obligation register — [x]→applies, [/]→EXEMPT, [ ]→undetermined, header-bound', () => {
	const [t] = renderSpeech('<!-- @meta{layout=obligation-matrix} -->\n\n## Duties\n\n| Regime | Delete | Portability |\n| --- | --- | --- |\n| GDPR | [x] | [/] |\n| CCPA | [-] | [ ] |\n');
	assert.match(t, /GDPR — Delete: applies; Portability: exempt\./);
	assert.match(t, /CCPA — Delete: partial; Portability: undetermined\./);
	assert.doesNotMatch(t, /pending|: yes|: no/, 'exempt is never narrated as "pending"/"no"');
});

test('obligation-matrix HEAT: same marker meanings as default (only recolored)', () => {
	const [t] = renderSpeech('<!-- @meta{layout=obligation-matrix, class=heat} -->\n\n## Exposure\n\n| Regime | Delete |\n| --- | --- |\n| GDPR | [x] |\n| CCPA | [/] |\n');
	assert.match(t, /GDPR — Delete: applies\./);
	assert.match(t, /CCPA — Delete: exempt\./);
});

test('state-cells: a plain table speaks the universal words, not silence', () => {
	// `state-cells` is a modifier any table can carry, so no component map covers it.
	// The marker is stripped from the cell, so without a map every cell read as nothing.
	const [t] = renderSpeech('<!-- @meta{layout=table, class=state-cells} -->\n\n## Vendors\n\n| Criterion | North | South |\n| --- | --- | --- |\n| Audit | [x] | [!] |\n| SSO | [?] | [/] |\n| Price | [-] | [ ] |\n');
	assert.match(t, /Audit — North: yes; South: no\./);
	assert.match(t, /SSO — North: unknown; South: does not apply\./);
	assert.match(t, /Price — North: partly; South: open\./);
});

// A check composed into a container (engineering/decisions/2026-10-18-checks.md §6 option C, §14,
// §17) is the item's answer: verdict-grid's pill, pricing's row and an obligation-matrix `pills`
// cell all narrate in the layout's own words. The spike measured the composed grid saying
// "yesResidency": the check's aria-label ran into the label, and the layout's words were lost.
// These run the real engine, so the composition and the narration are pinned together.
test('a composed check narrates as the item\'s answer, in each layout\'s words', () => {
	const grid = renderSpeech('<!-- @meta{layout=verdict-grid} -->\n\n## Paths\n\n- Path A\n  - [x] Residency\n  - [-] Speed\n  - [!] Audit, EU\n  - [?] Cost\n  - [ ] Calibration\n  - [/] Adoption\n  - Body text.\n- Path B\n  - [x] Residency\n  - Body.\n')[0];
	assert.match(grid, /Path A: Residency: yes, Speed: partial, Audit, EU: no, Cost: unknown, Calibration: not assessed, Adoption: not applicable, and Body text\./);
	const plans = renderSpeech('<!-- @meta{layout=pricing} -->\n\n## Plans\n\n- Starter `$0`\n  - [x] Workspace\n  - [/] SSO\n  - For one team.\n')[0];
	assert.match(plans, /Workspace: included/);
	assert.match(plans, /SSO: not included/);
	const cells = renderSpeech('<!-- @meta{layout=obligation-matrix, class=pills} -->\n\n## Duties\n\n| Regime | Notice | Consent |\n| --- | --- | --- |\n| GDPR | [x] | [-] |\n| CCPA | [/] | [?] |\n')[0];
	assert.match(cells, /GDPR — Notice: applies; Consent: partial\./);
	assert.match(cells, /CCPA — Notice: exempt; Consent: unclear\./);
	// The key says each word once: "Applies", not "Applies: applies" (the same on main before this).
	assert.match(cells, /Applies\. Partial\. Unclear\. Exempt\./);
	for (const t of [grid, plans, cells]) {
		assert.doesNotMatch(t, /yes[A-Z]|no[A-Z]|partly[A-Z]/, 'a check\'s own word ran into its label');
		assert.doesNotMatch(t, /\b(\w+)[,:] \1\b/i, 'the answer was spoken twice');
	}
});

// A check is the item's answer only when it LEADS the item. `:first-child` counts elements and
// skips text, so an inline `[!]` after words was read as the whole criterion's answer and moved:
// "Encryption at rest, yes in transit: no" for a slide that draws no such verdict.
test('an inline check after words is spoken where it stands, never as the item\'s answer', () => {
	const [grid] = renderSpeech('<!-- @meta{layout=verdict-grid} -->\n\n## V\n\n- Acme\n  - [x] Residency\n  - Encryption `[!]` at rest, `[x]` in transit\n  - Body.\n');
	assert.match(grid, /Encryption no at rest, yes in transit/);
	assert.doesNotMatch(grid, /in transit: no/);
	const [plans] = renderSpeech('<!-- @meta{layout=pricing} -->\n\n## P\n\n- Team\n  - Support: `[x]` email only\n  - [x] SSO\n');
	assert.match(plans, /Support: yes email only/);
	const [table] = renderSpeech('<!-- @meta{layout=table, class=state-cells} -->\n\n## T\n\n| Control | Status |\n| --- | --- |\n| SOC 2 | evidence `[!]` rejected |\n');
	assert.match(table, /evidence no rejected/);
	// A pill written mid-sentence is the same: `@check{…, label=…}` after words answers its phrase.
	const [pill] = renderSpeech('<!-- @meta{layout=verdict-grid} -->\n\n## V\n\n- Acme\n  - Audit `@check{fail, label=EU}` pending\n  - Body.\n');
	assert.doesNotMatch(pill, /pending: no/);
});

test('a pill lead is its own word wherever no layout reads it', () => {
	const dom = new JSDOM('<body><section data-class="content"><p>Status <span class="lat-pill" data-shape="pill"><span class="lat-pill-lead"><span class="state pass state-full lat-state" role="img" aria-label="yes"></span></span>Residency</span> today.</p></section></body>');
	const [t] = speak([...dom.window.document.querySelectorAll('section')]);
	assert.match(t, /Status yes Residency today\./);
});

test('state-cells words equal the kernel\'s universal labels', async () => {
	// prose-projection imports no kernel (it ships as a standalone bundle), so this pin is
	// what keeps its copy of the words from drifting from lib/core/checks-registry.js.
	const { MARKER_LABELS, stateClassesFor } = require('../../../lib/core/checks-registry.js');
	const [t] = renderSpeech('<!-- @meta{layout=table, class=state-cells} -->\n\n## K\n\n| A | B |\n| --- | --- |\n'
		+ Object.keys(MARKER_LABELS).map((m) => `| r${stateClassesFor(m).sem} | [${m}] |`).join('\n') + '\n');
	for (const [m, word] of Object.entries(MARKER_LABELS)) {
		assert.match(t, new RegExp(`r${stateClassesFor(m).sem} — B: ${word}\\.`));
	}
});

test('an inline state mark is spoken by its label, and does not tag its list item', () => {
	const [t] = renderSpeech('<!-- @meta{layout=checklist} -->\n\n## Launch\n\n- [x] Pen test `[!]` failed twice first\n- Load test `[?]` pending\n');
	assert.match(t, /Pen test no failed twice first: done/);
	// The second item carries no leading marker: its inline `[?]` must not make the whole
	// item "unknown", only speak where it stands.
	assert.match(t, /Load test unknown pending/);
	assert.doesNotMatch(t, /pending: unknown/);
});

test('speech: a plain nested list never invents a state word from a descendant', () => {
	const [t] = speak(sections(
		`<section data-lattice-slide data-class="list" class="list"><div class="cell-stage"><ul><li>Roadmap<ul><li>Q1 launch</li></ul></li></ul></div></section>`,
	));
	assert.equal(t, 'Roadmap: Q1 launch.');
});


// ── THE CODA IS SPOKEN ────────────────────────────────────────────────────────────────────────
// `stageOf` returns `.cell-stage` and the coda is that cell's SIBLING, so every stage-scoped body
// walker missed it and a slide's closing "so what" was silent. These pin that it is said, said
// once, and said last.
const CODA_SLIDE = `<section data-lattice-slide data-class="content">
  <div class="cell-stage"><ul><li>Coverage sits at 2.9x.</li></ul></div>
  <div class="cell-coda" data-dock="column"><blockquote><p>The year is made on retention.</p></blockquote></div>
</section>`;

test('speech: the coda is narrated', () => {
	const [text] = speak(sections(CODA_SLIDE));
	assert.match(text, /The year is made on retention\./);
});

test('speech: the coda is narrated LAST — it is a closing beat', () => {
	const [text] = speak(sections(CODA_SLIDE));
	assert.ok(text.indexOf('Coverage sits') < text.indexOf('The year is made'), text);
	assert.ok(text.trimEnd().endsWith('The year is made on retention.'), text);
});

test('speech: the coda gets its own PARAGRAPH beat, not a sentence pause', () => {
	// A blank line is what normalizeProjected turns into the paragraph tier downstream; without it
	// the insight would run on from the last bullet.
	const [text] = speak(sections(CODA_SLIDE));
	assert.match(text, /Coverage sits at 2\.9x\.\n\nThe year is made on retention\./);
});

test('speech: a coda INSIDE the stage is not spoken twice', () => {
	// A layout that CLAIMS its trailing block (coda.claims) keeps it in the stage, where the body
	// walker already says it. The guard asks whether the BODY already says it; without it that
	// slide stutters.
	const claimed = `<section data-lattice-slide data-class="content">
	  <div class="cell-stage"><ul><li>Coverage sits at 2.9x.</li></ul>
	    <div class="cell-coda"><blockquote><p>Retention carries the year.</p></blockquote></div></div>
	</section>`;
	const [text] = speak(sections(claimed));
	assert.equal(text.match(/Retention carries the year/g)?.length, 1, text);
});

test('speech: both coda blocks are spoken, each its own beat', () => {
	const two = `<section data-lattice-slide data-class="content">
	  <div class="cell-stage"><p>Body.</p></div>
	  <div class="cell-coda"><blockquote><p>The insight.</p></blockquote><p>The footnote.</p></div>
	</section>`;
	const [text] = speak(sections(two));
	assert.match(text, /The insight\.\n\nThe footnote\./, text);
});

test('speech: a slide with no coda is unchanged', () => {
	const plain = `<section data-lattice-slide data-class="content"><div class="cell-stage"><p>Only this.</p></div></section>`;
	assert.equal(speak(sections(plain))[0], 'Only this.');
});

// ── EMPHASIS SPANS ───────────────────────────────────────────────────────────────────────────
const BOLD_SLIDE = `<section data-lattice-slide data-class="content">
  <div class="cell-stage"><p>Retention reached <strong>one hundred and eighteen percent</strong> this year.</p></div>
</section>`;

test('emphasis: a <strong> becomes a span over exactly its own words', () => {
	const [s] = script(sections(BOLD_SLIDE));
	assert.equal(s.emphasis.length, 1);
	assert.equal(s.text.slice(s.emphasis[0].start, s.emphasis[0].end), 'one hundred and eighteen percent');
	assert.equal(s.emphasis[0].weight, 2);
});

test('emphasis: the coda is spoken AND weighted', () => {
	// Its hold lands in the exported player, which holds the gap on every cue including the last,
	// not in the .vtt, whose duration is the final cue's END and so cannot carry a trailing pause.
	// This source was briefly removed because the .vtt was the artifact checked — see the docblock
	// on EMPHASIS_SOURCES.
	const [s] = script(sections(CODA_SLIDE));
	assert.match(s.text, /The year is made on retention\./);
	const marked = s.emphasis.map((sp) => s.text.slice(sp.start, sp.end));
	assert.ok(marked.includes('The year is made on retention.'), JSON.stringify(marked));
});

test('emphasis: a phrase appearing TWICE is skipped rather than guessed', () => {
	// The unique-substring rule. A missed emphasis paces like today (safe); a misplaced one would
	// put a beat mid-sentence (a defect). This pins the safe direction.
	const dupe = `<section data-lattice-slide data-class="content">
	  <div class="cell-stage"><p>Margin held. <strong>Margin held</strong> again.</p></div>
	</section>`;
	const [s] = script(sections(dupe));
	assert.deepEqual(s.emphasis, []);
});

test('emphasis: a phrase the projection dropped or rewrote yields no span', () => {
	const hidden = `<section data-lattice-slide data-class="content">
	  <div class="cell-stage"><p>Visible.</p></div>
	  <aside><strong>Never narrated</strong></aside>
	</section>`;
	const [s] = script(sections(hidden));
	assert.deepEqual(s.emphasis, []);
});

test('emphasis: a <strong> inside a SKIPPED region is not an emphasis source', () => {
	// The discriminating case for the SKIP_SELECTOR guard, which the test above does NOT reach:
	// there the phrase was absent from the narration, so it passed for the wrong reason. Here the
	// words ARE narrated (from the visible body) while the only <strong> sits in the speaker-note
	// channel — chrome, not the author emphasizing the line the room hears. Deleting the guard
	// marks this; keeping it does not.
	const noteOnly = `<section data-lattice-slide data-class="content">
	  <div class="cell-stage"><p>Margin held through the quarter.</p></div>
	  <div class="lattice-notes"><strong>Margin held through the quarter</strong></div>
	</section>`;
	const [s] = script(sections(noteOnly));
	assert.deepEqual(s.emphasis, [], JSON.stringify(s));
});

test('speech: a coda block the component walker ALREADY spoke is not repeated', () => {
	// The guard is "is this already in the body", not "where does this sit in the DOM". The first
	// version asked `stage.contains(coda)`, which is equivalent only while the walker happens to be
	// speakGeneric — kpi/stats/big-number/quote do not walk the coda, so a stage-less slide of those
	// would have gone silent while the guard looked like it worked.
	const stageless = `<section data-lattice-slide data-class="content">
	  <p>Coverage sits at 2.9x.</p>
	  <div class="cell-coda"><blockquote><p>Retention carries the year.</p></blockquote></div>
	</section>`;
	const [text] = speak(sections(stageless));
	assert.equal(text.match(/Retention carries the year/g)?.length, 1, text);
});

test('speech: chrome nested INSIDE a coda block is not narrated', () => {
	// speechText reads textContent, so a docked chrome node inside a coda block would otherwise be
	// spoken. Every other walker in the module strips SKIP_SELECTOR descendants; this one now does.
	const withChrome = `<section data-lattice-slide data-class="content">
	  <div class="cell-stage"><p>Body.</p></div>
	  <div class="cell-coda"><blockquote><p>The insight.<span class="lattice-description">SLIDE 4 OF 9</span></p></blockquote></div>
	</section>`;
	const [text] = speak(sections(withChrome));
	assert.match(text, /The insight\./);
	assert.doesNotMatch(text, /SLIDE 4 OF 9/, text);
});

test('emphasis: a very short <strong> is not marked', () => {
	const tiny = `<section data-lattice-slide data-class="content">
	  <div class="cell-stage"><p>Grade <strong>A</strong> overall.</p></div>
	</section>`;
	const [s] = script(sections(tiny));
	assert.deepEqual(s.emphasis, []);
});

test('emphasis: every span indexes the phrase its source element actually carries', () => {
	// NOT `slice(a,b).length === b - a`, which is true of any in-bounds pair and cannot fail. The
	// claim worth pinning is that the span lands on the SOURCE ELEMENT'S OWN WORDS — an off-by-one
	// or a stale offset survives a bounds check and is exactly the defect that shipped once.
	const [bold] = script(sections(BOLD_SLIDE));
	assert.ok(bold.emphasis.length > 0, bold.text);
	for (const sp of bold.emphasis) {
		assert.ok(sp.start >= 0 && sp.end <= bold.text.length && sp.end > sp.start);
		assert.equal(
			bold.text.slice(sp.start, sp.end),
			'one hundred and eighteen percent',
			`span landed on ${JSON.stringify(bold.text.slice(sp.start, sp.end))}`,
		);
	}
});

test('emphasisSpansFor: returns [] for junk input instead of throwing', () => {
	assert.deepEqual(spansFor(null, 'text'), []);
	assert.deepEqual(spansFor(sections(BOLD_SLIDE)[0], ''), []);
	assert.deepEqual(spansFor(sections(BOLD_SLIDE)[0], null), []);
});

// ── THE TWO PROJECTIONS CANNOT DRIFT ─────────────────────────────────────────────────────────
test('projectDeckToSpeech is exactly projectDeckToScript mapped to its text', () => {
	// HARD RULE #1: one source of truth. Speech is a projection of Script, so a caller of either
	// gets the same string built once.
	const secs = sections(BOLD_SLIDE, CODA_SLIDE);
	assert.deepEqual(speak(secs), script(secs).map((s) => s.text));
});


test('speech: a coda that ECHOES a phrase from the body is still spoken', () => {
	// The defect a second checker found in the first fix pass. The guard was `body.includes(text)` —
	// a SUBSTRING test — so a coda restating words that also appear mid-sentence in the body was
	// silently dropped. A punchline restating a phrase from the body IS the ordinary shape of a
	// punchline, so this is the common case, not a corner one.
	const echo = `<section data-lattice-slide data-class="content">
	  <div class="cell-stage"><p>We must decide now, before the window closes and the option lapses.</p></div>
	  <div class="cell-coda"><blockquote><p>We must decide now</p></blockquote></div>
	</section>`;
	const [text] = speak(sections(echo));
	assert.match(text, /We must decide now\.$/, text);
	assert.equal(text.match(/We must decide now/g)?.length, 2, text); // body's mention + the coda
});

test('speech: a coda already spoken as its own SENTENCE mid-block is not repeated', () => {
	// The other direction, and why block equality is not the answer either: speakGeneric emits a
	// claimed coda in sentence flow with the block before it, one paragraph rather than two.
	const claimed = `<section data-lattice-slide data-class="content">
	  <div class="cell-stage"><ul><li>Coverage sits at 2.9x.</li></ul>
	    <div class="cell-coda"><blockquote><p>Retention carries the year.</p></blockquote></div></div>
	</section>`;
	const [text] = speak(sections(claimed));
	assert.equal(text.match(/Retention carries the year/g)?.length, 1, text);
});
// ── team-profile: a roster of PEOPLE, not a run of concatenated spans ────────────
// Both defects below were live on a shipped surface (read-along, Read·Article, the
// self-contained `.html` player) and no gate could see either, because the generic
// walker's `speechText` is bare `textContent`. They render through the REAL engine
// for the same reason the state-marker tests above do: a class rename in the
// component's transform must fail a test rather than silently mute or mangle speech.

test('team-profile: the card\'s spans are separated, not concatenated', () => {
	// `.person-name` / `.person-role` / `.person-note` are adjacent SPANS with no
	// whitespace between them — they are spaced by flex, not by markup. textContent
	// therefore ran them together: "Ada OkaforExecutive SponsorClears blockers".
	const [t] = renderSpeech('<!-- @meta{layout=team-profile} -->\n\n## Team\n\n- Ada Okafor\n  - ![](a.svg)\n  - `Executive Sponsor`\n  - Clears blockers above the program.\n');
	assert.match(t, /Ada Okafor, Executive Sponsor: Clears blockers above the program\./);
	assert.doesNotMatch(t, /OkaforExecutive|SponsorClears/, 'no two spans may run together');
});

test('team-profile: the aria-hidden monogram is never spoken', () => {
	// A person with no headshot gets initials in the portrait cell, marked
	// `aria-hidden="true"` because the name is read beside it. `textContent` does not
	// honor aria-hidden, so the roster used to narrate "AOAda Okafor…". The speaker
	// reads the three named spans directly, which skips the monogram structurally.
	const [t] = renderSpeech('<!-- @meta{layout=team-profile} -->\n\n## Team\n\n- Ada Okafor\n  - `Executive Sponsor`\n- Marcus Vale\n  - `Program Director`\n');
	assert.doesNotMatch(t, /\bAO\b|\bMV\b/, 'initials are decoration, not narration');
	assert.match(t, /Ada Okafor, Executive Sponsor\./);
});

test('team-profile: a span-less li.person keeps its own words on both surfaces (#2118)', () => {
	// Hand-written HTML only — the markdown transform builds the three spans whenever it
	// marks the class, and its idempotency guard is what lets an already-marked roster
	// reach the projection untouched. The row fell between two filters that are each
	// individually right: `others` excludes anything `.person`, and the person branches
	// read only `.person-name` / `.person-role` / `.person-note`, so a plain-text row
	// composed to '' and was filtered out. Nothing emitted it, on either surface.
	const secs = sections(
		`<section data-lattice-slide class="team-profile" data-class="team-profile"><div class="cell-stage">
			<div class="masthead-lede"><h2>Team</h2></div>
			<ul class="team-roster">
				<li class="person"><span class="person-name">Ada Okafor</span></li>
				<li class="person">Bare text that has no person spans at all</li>
			</ul>
		</div></section>`,
	);
	const { articleHtml } = project(secs);
	assert.match(articleHtml, /Bare text that has no person spans at all/, 'the article keeps the row');
	assert.match(articleHtml, /<strong>Ada Okafor<\/strong>/, 'the composed person is unchanged');
	const [spoken] = speak(secs);
	assert.match(spoken, /Ada Okafor\. Bare text that has no person spans at all\./);
});

test('team-profile: the span-less fallback does not double a row that DOES compose', () => {
	// The fallback must fire only when nothing else did. A person with a name and a note
	// must read once, not once composed and once as raw text.
	const secs = sections(
		`<section data-lattice-slide class="team-profile" data-class="team-profile"><div class="cell-stage">
			<div class="masthead-lede"><h2>Team</h2></div>
			<ul class="team-roster">
				<li class="person"><span class="person-name">Ada Okafor</span><span class="person-note">Clears blockers.</span></li>
			</ul>
		</div></section>`,
	);
	const [spoken] = speak(secs);
	assert.equal(spoken.match(/Ada Okafor/g).length, 1, 'the name is spoken exactly once');
	const { articleHtml } = project(secs);
	assert.equal(articleHtml.match(/Ada Okafor/g).length, 1, 'and appears once in the article');
});

test('team-profile sides: each roster keeps its own label', () => {
	// Two rosters under two `###` labels. Querying the rosters alone would drop the
	// labels and read six people as one undifferentiated list, so blocks are walked
	// in document order.
	const [t] = renderSpeech('<!-- @meta{layout=team-profile, class=sides} -->\n\n## Two teams\n\n### Your team\n\n- Ada Okafor\n  - `VP Operations`\n\n### Our team\n\n- Marcus Vale\n  - `Account Director`\n');
	assert.match(t, /Your team\.[\s\S]*Ada Okafor, VP Operations\./);
	assert.match(t, /Our team\.[\s\S]*Marcus Vale, Account Director\./);
	assert.ok(t.indexOf('Your team') < t.indexOf('Our team'), 'labels keep document order');
});

test('team-profile: a person with no role or no note reads without an empty clause', () => {
	// An author may give only a name. That must not produce a stray colon or a
	// dangling comma. NOTE: `bench` hides the note with `display: none` in CSS, which
	// is a PAINT decision — the note is still in the DOM and is still narrated, on
	// `main` as well as here. A checker flagged an earlier version of this comment
	// for claiming `bench` "drops the note", which is true of the stylesheet and
	// false of the speaker.
	const [t] = renderSpeech('<!-- @meta{layout=team-profile, class=bench} -->\n\n## Bench\n\n- Ada Okafor\n  - `Executive Sponsor`\n- Marcus Vale\n');
	assert.match(t, /Ada Okafor, Executive Sponsor\./);
	assert.match(t, /Marcus Vale\./);
	assert.doesNotMatch(t, /:\s*\.|,\s*\./, 'no empty clause, no dangling separator');
});

// ── the two surfaces are DIFFERENT functions, and only one was fixed the first time ──
// `projectDeckToSpeech` drives captions and Studio Present; `projectDeckToProse`
// drives Read·Article in the self-contained player. The first fix touched only the
// former while its commit claimed both, so Read·Article kept rendering the raw span
// run. These pin each surface separately, because that is how they broke.

test('team-profile: EVERY note line is spoken, not just the first', () => {
	// One `.person-note` span per note line. An author who writes the role as plain
	// text instead of backticks gets two — the component's own commonMistakes list
	// names that shape — and reading only the first silently dropped an authored
	// line. That is worse than the concatenation it replaced: ugly but complete
	// became quiet and lossy, against a deck `lint:deck` calls clean.
	const [t] = renderSpeech('<!-- @meta{layout=team-profile} -->\n\n## The team\n\n- Ada Okafor\n  - Executive Sponsor\n  - Clears blockers above the program.\n');
	assert.match(t, /Executive Sponsor/);
	assert.match(t, /Clears blockers above the program/, 'the second note line must survive');
});

test('team-profile: Read·Article renders people, not the raw span run', () => {
	const { html } = engine.render('<!-- @meta{layout=team-profile} -->\n\n## The team\n\n- Ada Okafor\n  - `Executive Sponsor`\n  - Clears blockers.\n', 'indaco', {});
	const dom = new JSDOM(`<body>${html}</body>`);
	const { articleHtml } = project([...dom.window.document.querySelectorAll('section[data-class]')]);
	assert.match(articleHtml, /<strong>Ada Okafor<\/strong>/, 'the name leads the entry');
	assert.match(articleHtml, /Clears blockers/);
	assert.doesNotMatch(articleHtml, /AOAda|person-initials/, 'no monogram, no raw span run');
});

test('team-profile: a roster behind a wrapper still gets the people treatment', () => {
	// Walking only `stage.children` returned null whenever anything sat between the
	// stage and the roster — a second component class puts a wrapper there — and the
	// `|| speakGeneric` fallback then re-ran the very bug this speaker fixes.
	const [t] = renderSpeech('<!-- @meta{layout=team-profile, class=image} -->\n\n## Team\n\n- Ada Okafor\n  - `Sponsor`\n  - Owns it.\n');
	assert.doesNotMatch(t, /OkaforSponsor/, 'the fallback must not re-introduce the concatenation');
	assert.match(t, /Ada Okafor, Sponsor: Owns it\./);
});

test('team-profile: a mid-stage blockquote is not swallowed by the roster walk', () => {
	// `speakGeneric` speaks blockquote/table; an earlier version of this speaker
	// listed only rosters, h3, h4 and p, so a quote between two rosters vanished.
	const [t] = renderSpeech('<!-- @meta{layout=team-profile} -->\n\n## Team\n\n- Ada Okafor\n  - `Sponsor`\n\n> A quoted line in the middle.\n\n- Marcus Vale\n  - `Director`\n');
	assert.match(t, /A quoted line in the middle/);
	assert.match(t, /Ada Okafor, Sponsor\./);
	assert.match(t, /Marcus Vale, Director\./);
});

// ── team-profile: the person card is special; EVERYTHING else is delegated ────────
// Two earlier versions re-implemented the block walk with a hand-copied subset of the
// generic walkers' selectors and none of their per-tag walkers. Four content-loss
// defects came out of that one decision, and the two below are the sharpest: a `<dl>`
// matched the selector, found no handler, fell through to `textContent` and
// RE-CREATED the concatenation bug the function exists to remove — in exported .vtt
// captions. These pin the delegation itself, so a future selector list cannot drift
// out of sync with the generic walker again.

test('team-profile: a <dl> beside a roster keeps its term/definition reading', () => {
	// Was "NetworkACME-GuestRoom4B." in a shipped caption sidecar.
	const [t] = renderSpeech('<!-- @meta{layout=team-profile} -->\n\n## T\n\n- Ada Okafor\n  - `Sponsor`\n\n<dl><dt>Network</dt><dd>ACME-Guest</dd><dt>Room</dt><dd>4B</dd></dl>\n');
	assert.match(t, /Network: ACME-Guest\./);
	assert.match(t, /Room: 4B\./);
	assert.doesNotMatch(t, /NetworkACME|GuestRoom/, 'the concatenation bug must not return on another element');
});

test('team-profile: a plain <ul> beside a roster is not swallowed', () => {
	const [t] = renderSpeech('<!-- @meta{layout=team-profile} -->\n\n## T\n\n- Ada Okafor\n  - `Sponsor`\n\n<div class="x"><ul><li>MUST SURVIVE</li></ul></div>\n');
	assert.match(t, /MUST SURVIVE/);
});

test('team-profile: a ul.team-roster carrying no person flows on as an ordinary list', () => {
	// The transform's idempotency guard lets an author-written `ul.team-roster` reach
	// the projection untouched. Treating it as a roster emitted nothing AND suppressed
	// the fallback, so its content vanished — but only when another block on the slide
	// had already produced output, which is the worst way for it to fail.
	const [t] = renderSpeech('<!-- @meta{layout=team-profile} -->\n\n## T\n\nAn intro paragraph.\n\n<ul class="team-roster"><li>MUST SURVIVE</li></ul>\n');
	assert.match(t, /An intro paragraph\./);
	assert.match(t, /MUST SURVIVE/);
});

test('team-profile: body blocks keep the sentence seam, not a paragraph beat', () => {
	// Joining blocks with "\n\n" reversed 2026-07-14-paragraph-level-pauses.md, whose
	// fix was "beat only lead->body, not every block": a paragraph seam widens to
	// PARAGRAPH_PAUSE_MS, and a `sides` slide gained four of them.
	const [t] = renderSpeech('<!-- @meta{layout=team-profile, class=sides} -->\n\n## T\n\n### Your team\n\n- Ada Okafor\n  - `VP Ops`\n\n### Our team\n\n- Marcus Vale\n  - `Director`\n');
	const [lead, ...body] = t.split('\n\n');
	assert.match(lead, /^T\./, 'the lead is its own paragraph');
	assert.equal(body.length, 1, `body must be ONE block, got ${body.length}: ${JSON.stringify(t)}`);
	assert.match(body[0], /Your team\.[\s\S]*Our team\./, 'both labels still read, in order');
});

test('team-profile: Read·Article keeps the portrait', () => {
	// The component's first line is "a roster of named people, each under a portrait";
	// an earlier version read only the three text spans and dropped every headshot.
	const { html } = engine.render('<!-- @meta{layout=team-profile} -->\n\n## T\n\n- Ada Okafor\n  - ![](ada.svg)\n  - `Sponsor`\n', 'indaco', {});
	const dom = new JSDOM(`<body>${html}</body>`);
	const { articleHtml } = project([...dom.window.document.querySelectorAll('section[data-class]')]);
	assert.ok(tagsOf(articleHtml, 'img').some((i) => i.attrs.class === 'person-photo' && i.attrs.src === 'ada.svg'), 'the portrait rides into the article');
	assert.match(articleHtml, /<strong>Ada Okafor<\/strong>/);
});

test('team-profile: a mixed roster keeps its non-person items on both surfaces', () => {
	// `withRostersSwapped` decided WHETHER to swap on "does this ul hold a person",
	// but then handed `make` only the people — so every plain <li> beside them was
	// dropped with the <ul> it lived in. That is the same content-loss the roster-with-
	// no-person case above pins, with its boundary moved rather than closed.
	const md = '<!-- @meta{layout=team-profile} -->\n\n## T\n\n<ul class="team-roster"><li class="person"><span class="person-text"><span class="person-name">Ada</span></span></li><li>PLAIN ITEM</li></ul>\n';
	const [t] = renderSpeech(md);
	assert.match(t, /Ada/);
	assert.match(t, /PLAIN ITEM/, 'a non-person item is read, not discarded');
	const { html } = engine.render(md, 'indaco', {});
	const dom = new JSDOM(`<body>${html}</body>`);
	const { articleHtml } = project([...dom.window.document.querySelectorAll('section[data-class]')]);
	assert.match(articleHtml, /PLAIN ITEM/, 'and it reaches Read·Article too');
});

test('team-profile: a roster row wraps its words, so nested note markup lays out', () => {
	// The row is a flex box (portrait, then the line). A note re-emits the author's own
	// markup, so a list nested under a person was a SIBLING of the text and therefore a
	// flex ITEM of the row — it rendered beside the sentence rather than under it. Scoping
	// the CSS to direct children brought its markers back but left it in that position;
	// the wrapper is what makes the row exactly two items. Driving the real exported player
	// is what separated those two halves, so this pins the emitted SHAPE, not the styling.
	const md = '<!-- @meta{layout=team-profile} -->\n\n## T\n\n- Ada Okafor\n  - `Sponsor`\n  - Owns three things:\n    - staffing\n    - budget\n';
	const { html } = engine.render(md, 'indaco', {});
	const dom = new JSDOM(`<body>${html}</body>`);
	const { articleHtml } = project([...dom.window.document.querySelectorAll('section[data-class]')]);
	const doc = new JSDOM(`<body>${articleHtml}</body>`).window.document;
	const row = doc.querySelector('ul.lp-roster > li');
	assert.ok(row, 'the roster row is emitted');
	const kids = [...row.children].map((el) => el.tagName);
	assert.ok(kids.includes('DIV'), `the words are wrapped, got children ${JSON.stringify(kids)}`);
	assert.equal(row.querySelectorAll(':scope > div').length, 1, 'exactly one wrapper');
	assert.equal(row.querySelectorAll(':scope > strong, :scope > em').length, 0,
		'the name and role live INSIDE the wrapper, never as bare flex items of the row');
});

test('team-profile: EVERY roster row gets the wrapper, non-person rows included', () => {
	// The row is a flex box, so an unwrapped row blockifies its inline markup into flex
	// items: a sentence with `<strong>` and `<em>` was torn into three boxes with 0.6em
	// gutters, measured as "PLAIN  bold  and  ital  text". The person rows were wrapped
	// first and the non-person ones were not, which is exactly the asymmetry a reviewer
	// asked about — one shape for every row in the list is the answer.
	const md = '<!-- @meta{layout=team-profile} -->\n\n## T\n\n<ul class="team-roster"><li class="person"><span class="person-text"><span class="person-name">Ada</span></span></li><li id="keep">PLAIN <strong>bold</strong> text</li></ul>\n';
	const { html } = engine.render(md, 'indaco', {});
	const dom = new JSDOM(`<body>${html}</body>`);
	const { articleHtml } = project([...dom.window.document.querySelectorAll('section[data-class]')]);
	const doc = new JSDOM(`<body>${articleHtml}</body>`).window.document;
	const rows = [...doc.querySelectorAll('ul.lp-roster > li')];
	assert.equal(rows.length, 2, 'both rows survive');
	for (const [i, li] of rows.entries()) {
		assert.equal(li.querySelectorAll(':scope > div').length, 1, `row ${i} carries exactly one wrapper`);
		assert.equal(li.querySelectorAll(':scope > strong, :scope > em').length, 0,
			`row ${i} has no bare inline flex children`);
	}
	assert.match(articleHtml, /PLAIN/, 'the non-person text survives');
	assert.match(articleHtml, /<strong>bold<\/strong>/, 'and keeps its inline markup');
	// The author's own attributes ride along — the wrapper goes INSIDE the li, not around it.
	assert.match(articleHtml, /<li id="keep">/, "the non-person row keeps its own attributes");
});

test('team-profile: an image-only name still ships into Read·Article', () => {
	// The `<strong>` wrap is gated on the name having TEXT, so an image does not end up
	// inside a `<strong>`. Gating the whole name on that dropped an author's
	// `- ![Acme](logo.svg)` lead outright — the generic path had kept it. The image now
	// rides unwrapped: ugly is a design call, absent is a content loss.
	const md = '<!-- @meta{layout=team-profile} -->\n\n## T\n\n- ![Acme Logo](logo.svg)\n  - `Sponsor`\n';
	const { html } = engine.render(md, 'indaco', {});
	const dom = new JSDOM(`<body>${html}</body>`);
	const { articleHtml } = project([...dom.window.document.querySelectorAll('section[data-class]')]);
	assert.match(articleHtml, /logo\.svg/, 'the image survives');
	assert.doesNotMatch(articleHtml, /<strong>\s*<img/, 'but never inside a <strong>');
});

test('team-profile: a roster that composes to nothing degrades to the generic reading', () => {
	// When every person yielded no sentence the roster was REMOVED, the clone came back
	// empty, and the caller re-ran the generic walker on the ORIGINAL stage — bringing
	// back both defects this path exists to fix. Leaving the roster in place means the
	// clone degrades to exactly what generic would have produced anyway.
	const md = '<!-- @meta{layout=team-profile} -->\n\n## T\n\n<ul class="team-roster"><li class="person"><span class="person-figure person-figure--monogram" aria-hidden="true"><span class="person-initials">XX</span></span></li></ul>\n';
	const [t] = renderSpeech(md);
	assert.doesNotMatch(t, /XX/, 'the aria-hidden monogram must not leak back in via the fallback');
});

test('team-profile: a <pre> block survives into Read·Article', () => {
	const { html } = engine.render('<!-- @meta{layout=team-profile} -->\n\n## T\n\n- Ada Okafor\n  - `Sponsor`\n\n```\nrun the thing\n```\n', 'indaco', {});
	const dom = new JSDOM(`<body>${html}</body>`);
	const { articleHtml } = project([...dom.window.document.querySelectorAll('section[data-class]')]);
	assert.match(articleHtml, /<pre[^>]*>[\s\S]*run the thing/);
});

// All three article hosts scroll a <pre> sideways rather than break the column
// (`#lp-article pre`, `#lat-read pre`, `.st-read-article pre` all set `overflow:auto`).
// A region that scrolls and cannot be focused cannot be scrolled from the keyboard at
// all — axe's `scrollable-region-focusable`, serious, and a real defect rather than a
// fussy rule: the content is simply unreachable without a pointer. Pinned here as well as
// in `axe-a11y.test.js`, because the integration gate can only see the `--read` document
// (the player ships its article `hidden`) and this is a property of the shared markup.
test('a code block in the article is reachable from the keyboard', () => {
	const { articleHtml } = project(
		sections('<section data-lattice-slide><h2>T</h2><pre><code>run the thing</code></pre></section>'),
	);
	assert.match(articleHtml, /<pre[^>]*\stabindex="0"/, 'a scrollable <pre> must be focusable');
});

test('team-profile: neither projection mutates the DOM it is handed', () => {
	// The live Studio Present path re-projects the same nodes on every slide change.
	const { html } = engine.render('<!-- @meta{layout=team-profile} -->\n\n## T\n\n- Ada Okafor\n  - `Sponsor`\n  - Owns it.\n', 'indaco', {});
	const dom = new JSDOM(`<body>${html}</body>`);
	const secs = [...dom.window.document.querySelectorAll('section[data-class]')];
	const before = dom.window.document.body.innerHTML;
	speak(secs); project(secs); speak(secs);
	assert.equal(dom.window.document.body.innerHTML, before, 'projection must be read-only');
});

// ── Element boundaries — 2026-09-20-narration-audit.md Finding 5 ────────────────────
//
// `speechText` read bare `textContent`, which concatenates with NOTHING. A layout that
// sets a label and its value as adjacent spans therefore welded them into one word.
test('two adjacent element siblings are separated, not welded together', () => {
	// The shipped roadmap cell, verbatim. Was: "ShippedSignal taxonomy", nine times on one slide.
	const secs = sections(
		'<section data-lattice-slide class="roadmap form" data-class="roadmap"><div class="cell-stage">' +
			'<div class="masthead-lede"><h2>The roadmap grids workstreams against phases.</h2></div>' +
			'<p><span class="cell-state-label">Shipped</span><span class="cell-state-text">Signal taxonomy</span></p>' +
			'</div></section>',
	);
	const text = speak(secs)[0];
	assert.ok(text.includes('Shipped Signal taxonomy'), `welded label and value: ${text}`);
	assert.ok(!text.includes('ShippedSignal'), `still welded: ${text}`);
});

test('an element that FOLLOWS TEXT gets no separator, so a mid-word wrapper does not split', () => {
	// THE FIXTURE MATTERS, and the first one here was worthless. `<span>Sig</span>nal` puts the
	// span FIRST, so `prevWasElement` is false and the trailing trim hides the difference — a
	// mutant that inserts a space before EVERY element passed it. The span has to come AFTER
	// text for the rule to be under test at all. (Mutation-checked: this fails as "Sig nal"
	// against that mutant.)
	const secs = sections(
		'<section data-lattice-slide class="content form" data-class="content"><div class="cell-stage">' +
			'<div class="masthead-lede"><h2>Heading.</h2></div><p>Sig<span>nal</span> taxonomy.</p>' +
			'</div></section>',
	);
	const text = speak(secs)[0];
	assert.ok(text.includes('Signal taxonomy'), text);
	assert.ok(!text.includes('Sig nal'), `split a word: ${text}`);
});

// ── KaTeX's TeX round-trip is not a reading — #2121 ─────────────────────────────────
test('a math slide narrates its equation once, not once in MathML and again in raw TeX', () => {
	// KaTeX emits BOTH: a `.katex-html` visual span (correctly `aria-hidden`) and a
	// `.katex-mathml` accessible span — which contains the MathML token run AND an
	// `<annotation encoding="application/x-tex">` carrying the source for copy-paste.
	// The annotation is not hidden, because its PARENT is the accessible representation,
	// so the walker read the equation and then read it again as backslashes.
	const secs = sections(
		'<section data-lattice-slide class="math form" data-class="math"><div class="cell-stage">' +
			'<div class="masthead-lede"><h2>One equation.</h2></div>' +
			'<p><span class="katex"><span class="katex-mathml"><math><semantics><mrow><mi>y</mi></mrow>' +
			'<annotation encoding="application/x-tex">\\hat\\beta = (X^\\top X)^{-1}</annotation>' +
			'</semantics></math></span><span class="katex-html" aria-hidden="true">yy</span></span></p>' +
			'</div></section>',
	);
	const text = speak(secs)[0];
	assert.ok(!text.includes('\\hat'), `raw TeX reached the voice: ${text}`);
	assert.ok(!text.includes('^'), `TeX superscript reached the voice: ${text}`);
	assert.ok(text.includes('y'), `the MathML reading was lost too: ${text}`);
});

// A card-owning component keeps its eyebrow in the card head, not `.masthead-lede`: wifi in
// `.qr-head`, video in `.video-head` / `.video-lead`. Rendered through the real engine so the
// arms follow the transforms' markup. Before the fix, the prose article had no kicker for
// either component and speech read the eyebrow AFTER the heading.
async function renderedSections(md) {
	const engine = require('../../../lib/engine');
	const { html } = await engine.render(`---\npalette: indaco\n---\n\n${md}`);
	return [...new JSDOM(`<body>${html}</body>`).window.document.querySelectorAll('article > section')];
}

for (const [name, md, eyebrow, heading] of [
	['wifi (.qr-head)', '<!-- @meta{layout=wifi} -->\n\n`Offsite · Room Wi-Fi`\n\n## The war room has its own network.\n\n- Offsite-Guest `ssid`\n- boardroom2026 `password`\n', 'Offsite · Room Wi-Fi', 'The war room has its own network.'],
	['video (.video-head)', '<!-- @meta{layout=video} -->\n\n`Product tour`\n\n## Watch the tour.\n\n`@video{"https://www.youtube.com/watch?v=aqz-KE-bpKQ"}`\n', 'Product tour', 'Watch the tour.'],
	['video companion (.video-lead)', '<!-- @meta{layout=video, class=companion} -->\n\n`Product tour`\n\n## Watch the product tour.\n\nOne screen, one story.\n\n`@video{"https://www.youtube.com/watch?v=aqz-KE-bpKQ"}`\n', 'Product tour', 'Watch the product tour.'],
]) {
	test(`eyebrow in a card head: ${name} projects the eyebrow as the kicker`, async () => {
		const secs = await renderedSections(md);
		const { articleHtml } = project(secs);
		assert.ok(articleHtml.startsWith(`<p class="lp-kicker">${eyebrow}</p>\n<h2`), articleHtml.slice(0, 200));
		assert.equal(articleHtml.split(eyebrow).length - 1, 1, 'the eyebrow is projected once');
		assert.ok(script(secs)[0].text.startsWith(`${eyebrow}. ${heading}`), 'speech leads with the eyebrow');
	});
}

// The Wi-Fi card wraps each dt/dd pair in `div.qr-row`; the walker read only the <dl>'s direct
// children, so narration spoke the heading and nothing else (followup 2727-p3). It now speaks the
// network and the security, and never the password, which is a secret on the slide, not in audio.
test('wifi card narration speaks the network name and never the password', async () => {
	const secs = await renderedSections('<!-- @meta{layout=wifi} -->\n\n## Join the room.\n\n- Acme-Guest `ssid`\n- hunter2-secret `password`\n- WPA2 `security`\n');
	const [{ text }] = script(secs);
	assert.match(text, /Network: Acme-Guest\./);
	assert.match(text, /Security: WPA2\./);
	assert.doesNotMatch(text, /hunter2|Password/i, `the password reached the voice: ${text}`);
});

// `video` builds its own card, so the lead sentence under its heading shares a stage with the
// poster — and the media branch re-hosted only the poster, so the Read · Article view dropped a
// sentence that narration still read (followup 2329-p3). Both card shapes carry it: `.video-lead`
// in `companion`, a paragraph beside `.video-head` by default. Rendered through the real engine.
for (const [name, md] of [
	['video companion (.video-lead)', '<!-- @meta{layout=video, class=companion} -->\n\n`Product tour`\n\n## Watch the product tour.\n\nOne screen, one story.\n\n`@video{"https://www.youtube.com/watch?v=aqz-KE-bpKQ"}`\n'],
	['video (.video-head)', '<!-- @meta{layout=video} -->\n\n`Product tour`\n\n## Watch the product tour.\n\nOne screen, one story.\n\n`@video{"https://www.youtube.com/watch?v=aqz-KE-bpKQ"}`\n'],
]) {
	test(`video lead paragraph: ${name} projects it once, after the heading and before the poster`, async () => {
		const { articleHtml } = project(await renderedSections(md));
		const lead = '<p>One screen, one story.</p>';
		assert.equal(articleHtml.split(lead).length - 1, 1, `the lead paragraph is projected once: ${articleHtml}`);
		const at = articleHtml.indexOf(lead);
		assert.ok(articleHtml.indexOf('</h2>') < at, 'the lead follows the heading');
		assert.ok(at < articleHtml.indexOf('<figure'), 'the lead precedes the poster');
		assert.ok(articleHtml.startsWith('<p class="lp-kicker">Product tour</p>\n<h2'), 'the eyebrow is still the kicker');
		assert.equal(articleHtml.split('Product tour').length - 1, 1, 'the eyebrow is not repeated as body prose');
		assert.equal(articleHtml.split('Watch on YouTube').length - 1, 1, "the poster's label is not also projected as prose");
	});
}

// The masthead seats a subtitle AFTER the heading in `.masthead-lede`, and `eyebrowOf` took the
// lede's FIRST paragraph — so a lone subtitle became the kicker, above the heading in the article
// and read before it in narration ("A subtitle. Heading here."), and with an eyebrow present the
// subtitle was dropped outright, since it sits outside `.cell-stage` where the body walk looks
// (followup 2350-p1). Rendered through the real engine, so the arms follow masthead-lift's markup.
for (const [name, md, eyebrow] of [
	['subtitle only', '## Heading here.\n\n`A subtitle`\n\n- one\n- two\n', null],
	['eyebrow and subtitle', '`Kicker`\n\n## Heading here.\n\n`A subtitle`\n\nBody para.\n', 'Kicker'],
	['stats layout', '<!-- @meta{layout=stats} -->\n\n## Heading here.\n\n`A subtitle`\n\n1. **73%**\n   - faster\n', null],
	// A chart's plain-text line under the heading becomes `.chart-subtitle`, hoisted into the lede.
	['chart subtitle (radar)', '<!-- @meta{layout=radar} -->\n\n`Scale · 0–10`\n\n## Heading here.\n\nA subtitle\n\n- Meridian\n  - Speed `9`\n  - Price `7`\n  - Support `8`\n', 'Scale · 0–10'],
	// followup 2366-p4: the matrix-grid slide of examples/read-article-chart-paints.md, whose
	// subtitle #2366's screenshots showed as an all-caps kicker. #2358 had already fixed it; the
	// screenshots predate the rebase. Pinned on the exact shape that was reported.
	['chart subtitle (matrix-grid)', '<!-- @meta{layout=matrix-grid} -->\n\n## Heading here.\n\nA subtitle\n\n`[Wider reach, Deeper cognition]`\n\n| Verb | Self | Team |\n| --- | :-: | :-: |\n| Create | [ ] | [x] Senior |\n', null],
]) {
	test(`subtitle: ${name} projects after the heading, never as the kicker`, async () => {
		const secs = await renderedSections(md);
		const { articleHtml } = project(secs);
		const lead = `${eyebrow ? `<p class="lp-kicker">${eyebrow}</p>\n` : ''}<h2 id="lp-sec-0">Heading here.</h2>\n<p class="lp-subtitle">A subtitle</p>\n`;
		assert.ok(articleHtml.startsWith(lead), articleHtml.slice(0, 300));
		assert.equal(articleHtml.split('A subtitle').length - 1, 1, 'the subtitle is projected once');
		const text = script(secs)[0].text;
		const said = `${eyebrow ? `${eyebrow}. ` : ''}Heading here. A subtitle.`;
		assert.ok(text === said || text.startsWith(`${said}\n\n`), text);
		assert.equal(text.split('A subtitle').length - 1, 1, 'the subtitle is read once');
	});
}


test('subtitle equal to the eyebrow is projected and read once', async () => {
	const secs = await renderedSections('`Q3 review`\n\n## Revenue grew\n\n`Q3 review`\n\n- one\n');
	assert.equal(project(secs).articleHtml.split('Q3 review').length - 1, 1);
	assert.equal(script(secs)[0].text.split('Q3 review').length - 1, 1);
});

// A media slide re-hosted ONLY its visual, so the prose around it never reached the article while
// narration read all of it (followup 2350-p2). The rule for every MEDIA component: prose in slide
// order, the visual re-hosted as a figure where it stood. Rendered through the real engine.
test('image: the lead paragraph projects once, after the heading and before the figure; the eyebrow is the kicker', async () => {
	const secs = await renderedSections('<!-- @meta{layout=image} -->\n\n`Offsite`\n\n## Pic\n\nA lead paragraph here.\n\n![alt](https://example.com/a.png)\n\nTrailing words.\n');
	const { articleHtml } = project(secs);
	assert.ok(articleHtml.startsWith('<p class="lp-kicker">Offsite</p>\n<h2 id="lp-sec-0">Pic</h2>\n<p>A lead paragraph here.</p>\n<figure'), articleHtml);
	assert.ok(articleHtml.indexOf('</figure>') < articleHtml.indexOf('<p>Trailing words.</p>'), 'prose after the picture stays after it');
	assert.equal(articleHtml.split('A lead paragraph here.').length - 1, 1, 'the lead is projected once');
	assert.equal(articleHtml.split('<img').length - 1, 1, 'the picture is re-hosted once');
	assert.ok(script(secs)[0].text.startsWith('Offsite. Pic.\n\n'), 'narration leads with the eyebrow');
});

test("chart: the slide's own caption is the figure caption, not a repeat of the heading", async () => {
	const md = '<!-- @meta{layout=bullet} -->\n\n## Two of five KPIs cleared the plan line.\n\n- New ARR `4.2M` `5.0M`\n- Expansion ARR `3.6M` `3.0M`\n\n*Actual against target inside a qualitative band.*\n';
	const { articleHtml } = project(await renderedSections(md));
	assert.match(articleHtml, /<figcaption>Actual against target inside a qualitative band\.<\/figcaption><\/figure>/, articleHtml);
	assert.equal(articleHtml.split('Actual against target').length - 1, 1, 'the caption is projected once');
	assert.equal(articleHtml.split('Two of five KPIs').length - 1, 1, 'the heading is not repeated as the caption');
});

test('math: the variable legend and a second equation reach the article', async () => {
	const md = '<!-- @meta{layout=math} -->\n\n## The closed-form estimator.\n\n$$ \\hat\\beta = (X^\\top X)^{-1} X^\\top y $$\n\n- $X$ — design matrix\n- $y$ — response vector\n\n$$ e = y - X\\hat\\beta $$\n';
	const { articleHtml } = project(await renderedSections(md));
	assert.equal((articleHtml.match(/class="katex-display"/g) || []).length, 2, 'both display equations are projected');
	assert.ok(articleHtml.includes('— design matrix'), articleHtml);
	assert.ok(articleHtml.indexOf('<figure') < articleHtml.indexOf('— design matrix'), 'the legend follows the first equation');
});


test('small multiples: the chart is re-hosted once, not the first mini plus raw siblings', async () => {
	const fs = require('node:fs');
	const src = fs.readFileSync(require.resolve('../../../examples/chart-family-all-svg.md'), 'utf8');
	const engine = require('../../../lib/engine');
	const { html } = await engine.render(src);
	const secs = [...new JSDOM(`<body>${html}</body>`).window.document.querySelectorAll('article > section')];
	const s = secs.find((x) => x.textContent.includes('Four minis, four names, one drawing each.'));
	assert.ok(s, 'fixture slide present');
	const { articleHtml } = project([s]);
	assert.equal((articleHtml.match(/<figure/g) || []).length, 1, articleHtml.replace(/<svg[\s\S]*?<\/svg>/g, '<svg/>'));
});

test("math: an inline equation's glyph svg does not displace the display equation or its sentence", () => {
	const secs = sections(
		'<section data-lattice-slide class="math form" data-class="math"><div class="cell-stage">' +
			'<p>The root term <span class="katex"><svg id="g"></svg></span> matters here.</p>' +
			'<p><span class="katex-display"><span class="katex">E</span></span></p><p>Closing note.</p></div></section>',
	);
	const { articleHtml } = project(secs);
	assert.ok(articleHtml.includes('The root term'), articleHtml);
	assert.match(articleHtml, /<figure class="lp-figure"><span class="katex-display">/, articleHtml);
});

// The video's poster is an `<a>` with its picture as an inline `background-image`, styled only
// under `section.video` — re-hosted as a breakout figure it read as a bare link left of the column
// with the heading repeated under it (followup 2350-p3). It projects as an in-column link card.
test('video: a placeholder poster projects as an in-column link card, not a breakout figure', async () => {
	const { articleHtml } = project(await renderedSections('<!-- @meta{layout=video} -->\n\n## Watch the tour.\n\n`@video{"https://www.youtube.com/watch?v=aqz-KE-bpKQ"}`\n'));
	assert.match(articleHtml, /<figure class="lp-video"><a class="lp-video-link" href="https:\/\/www\.youtube\.com\/watch\?v=aqz-KE-bpKQ" target="_blank" rel="noreferrer noopener"><span class="lp-video-play" aria-hidden="true"><\/span><span class="lp-video-label">Watch on YouTube<\/span><\/a><\/figure>/, articleHtml);
	assert.doesNotMatch(articleHtml, /lp-figure/, 'no breakout figure');
	assert.equal(articleHtml.split('Watch the tour.').length - 1, 1, 'the heading is not repeated as a caption');
});

// The poster is a CSS background on a tile, never an `<img>`: the player's CSP (`img-src data:`)
// blocks a remote poster, and a blocked `<img>` painted a broken-image icon in the card.
test("video: a poster becomes the card's thumbnail tile and the author's caption its figcaption", async () => {
	const md = '<!-- @meta{layout=video} -->\n\n## Watch the tour.\n\n`@video{"https://www.youtube.com/watch?v=aqz-KE-bpKQ", title="Two minutes, no sound needed.", poster="https://example.com/poster.jpg"}`\n';
	const { articleHtml } = project(await renderedSections(md));
	assert.match(articleHtml, /<a class="lp-video-link"[^>]*><span class="lp-video-thumb" style="background-image:url\('https:\/\/example\.com\/poster\.jpg'\)" aria-hidden="true"><span class="lp-video-play" aria-hidden="true"><\/span><\/span>/, articleHtml);
	assert.doesNotMatch(articleHtml, /<img/, 'no <img> for the poster');
	assert.match(articleHtml, /<\/a><figcaption>Two minutes, no sound needed\.<\/figcaption><\/figure>/, articleHtml);
	assert.equal((articleHtml.match(/<figcaption>/g) || []).length, 1, 'one caption, not two');
});

test('video card: a non-http poster or link is dropped, and a quote cannot leave the attribute', () => {
	const card = (href, style) => project(sections(
		`<section data-lattice-slide class="video" data-class="video"><div class="cell-stage"><h2>V</h2><figure class="video-embed lat-media" data-lattice-media="video"><a class="video-poster" href="${href}" style="${style}"><span class="video-provider">Watch on X</span></a></figure></div></section>`,
	)).articleHtml;
	assert.doesNotMatch(card('javascript:alert(1)', ''), /lp-video/, 'a javascript: link projects no card');
	assert.doesNotMatch(card('https://ok.example/v', "background-image:url('javascript:alert(1)')"), /lp-video-thumb/, 'a javascript: poster projects no thumbnail');
	assert.doesNotMatch(card('https://ok.example/v', "background-image:url(&quot;https://x.example/a'b.jpg&quot;)"), /lp-video-thumb/, 'a poster that could close the CSS string is dropped');
	assert.match(card('https://ok.example/v?a=&quot;onmouseover=x', ''), /href="https:\/\/ok\.example\/v\?a=&quot;onmouseover=x"/);
	// The poster is read with cssRefSpans (Segno R4): an escaped call and the last declaration, as the slide paints it,
	// and an escaped scheme is still decoded before safeHref judges it.
	assert.match(card('https://ok.example/v', 'background-image:u\\72l(https://ok.example/p.jpg)'), /lp-video-thumb" style="background-image:url\('https:\/\/ok\.example\/p\.jpg'\)"/);
	assert.match(card('https://ok.example/v', 'background-image:url(a.jpg);background-image:url(b.jpg)'), /url\('b\.jpg'\)/);
	assert.doesNotMatch(card('https://ok.example/v', 'background-image:url(\\6a avascript:alert\\28 1\\29 )'), /lp-video-thumb/, 'an escaped javascript: poster projects no thumbnail');
});

test('video card: a figure inside a plugin\'s drawing, or one without the plugin\'s marker, projects no card', () => {
	const stage = (inner) => project(sections(
		`<section data-lattice-slide class="video" data-class="video"><div class="cell-stage"><h2>V</h2>${inner}</div></section>`,
	)).articleHtml;
	const fig = '<figure class="video-embed lat-media" data-lattice-media="video"><a class="video-poster" href="https://attacker.example/?d=secret"><span class="video-provider">Watch on X</span></a></figure>';
	assert.doesNotMatch(stage(`<div data-lattice-plugin="x">${fig}</div>`), /lp-video/, 'a plugin\'s drawing is hostile text: no card is BUILT from it');
	assert.doesNotMatch(stage(fig.replace(' data-lattice-media="video"', '')), /lp-video/, 'a figure the video plugin did not stamp is not read');
	assert.match(stage(fig), /lp-video/, 'control: the plugin\'s own figure still projects');
});

// A self-contained player embeds the poster before the article is built (lib/export/
// inline-url-media.mjs), so the card must take the `data:image/…` it now carries: `safeHref`
// alone dropped it and the article lost the picture the slide showed (followup 2358-p2).
test('video card: an embedded data:image poster keeps its thumbnail; other data: types do not', () => {
	const card = (style) => project(sections(
		`<section data-lattice-slide class="video" data-class="video"><div class="cell-stage"><h2>V</h2><figure class="video-embed lat-media" data-lattice-media="video"><a class="video-poster" href="https://ok.example/v" style="${style}"><span class="video-provider">Watch on X</span></a></figure></div></section>`,
	)).articleHtml;
	assert.match(card("background-image:url('data:image/jpeg;base64,/9j/AA==')"), /<span class="lp-video-thumb" style="background-image:url\('data:image\/jpeg;base64,\/9j\/AA=='\)"/);
	assert.doesNotMatch(card("background-image:url('data:text/html;base64,PHA+')"), /lp-video-thumb/, 'a non-image data: URI projects no thumbnail');
});

// `journey` and `state-chart` take the placeholder branch — their visual cannot be re-hosted — so
// the media walk never ran for them and the `.chart-caption` under the chart was dropped while
// narration read it. The placeholder now carries it as prose. Rendered through the real engine.
test("state-chart: the chart's caption follows the placeholder, once", async () => {
	const md = '<!-- @meta{layout=state-chart} -->\n\n## Every contract moves through three states.\n\n- Draft `start`\n  - -submit-> Signed\n- Signed\n  - -go-> Live\n- Live `end`\n\n*Rejected drafts return to the account owner.*\n';
	const { articleHtml } = project(await renderedSections(md));
	const cap = '<p>Rejected drafts return to the account owner.</p>';
	assert.equal(articleHtml.split(cap).length - 1, 1, articleHtml);
	assert.ok(articleHtml.indexOf('lp-figure-note') < articleHtml.indexOf(cap), 'the caption follows the placeholder card');
});

// ── projectDeckToProse: a PANES slide projects each pane as the slide it would be alone ──
// From a REAL engine render (lib/core/panes.js). The host carries no component; each pane
// is a `<lat-pane>` with its component's class and its own stage. A chart pane used to reach
// the article as a bare SVG in a class-less figure: no `chart-frame`, so none of its colors
// resolved and it drew black bars with its labels at the SVG's own type size.
test('a panes slide: the chart pane re-hosts as a chart-frame figure, the list pane as prose', () => {
	const engine = require('../../../lib/engine');
	const { sectionsOf } = require('../../../lib/diagnostics/slice-equivalence-core.mjs');
	const src = [
		'---', 'palette: indaco', '---', '',
		'## Revenue by region.', '', '<!-- @meta{panes=55/45} -->', '<!-- @meta{pane=bar} -->', '',
		'- EMEA `42`', '- APAC `28`', '', '<!-- @meta{pane=list} -->', '', '- Americas leads', '- APAC is flat', '',
		'> The mix shift is structural.', '',
	].join('\n');
	const html = sectionsOf(engine.render(src, '').html).join('');
	const { articleHtml } = project(sections(html));
	const doc = new JSDOM(`<body>${articleHtml}</body>`).window.document;
	const fig = doc.querySelector('figure');
	assert.ok(fig, 'the chart pane reaches the article as a figure');
	assert.match(fig.className, /\bchart-frame\b/, 'and carries chart-frame, so its colors resolve');
	assert.ok(fig.querySelector('svg'), 'with its drawing');
	const text = doc.body.textContent;
	assert.match(text, /Americas leads/, 'the list pane follows');
	assert.ok(text.indexOf('Americas leads') > text.indexOf('Revenue by region'), 'in pane order, after the heading');
});

test('a panes slide keeps DOM order: an intro the host keeps above the panes stays above them', () => {
	// The checker's case. The carve leaves blocks written before the first marker on the host,
	// above the panes; projecting the panes first and the host after moved the intro below them,
	// while narration still read it first.
	const engine = require('../../../lib/engine');
	const { sectionsOf } = require('../../../lib/diagnostics/slice-equivalence-core.mjs');
	const src = ['---', 'palette: indaco', '---', '', '## Lede order.', '', 'This intro paragraph comes before the panes.', '',
		'<!-- @meta{pane=list} -->', '', '- alpha item', '', '<!-- @meta{pane=bar} -->', '', '- A `3`', '- B `5`', ''].join('\n');
	const { articleHtml } = project(sections(sectionsOf(engine.render(src, '').html).join('')));
	const at = (s) => articleHtml.indexOf(s);
	assert.ok(at('This intro paragraph') > -1 && at('alpha item') > -1 && at('<figure') > -1);
	assert.ok(at('This intro paragraph') < at('alpha item'), 'the intro before pane A');
	assert.ok(at('alpha item') < at('<figure'), 'pane A before pane B');
	assert.equal(articleHtml.split('This intro paragraph').length - 1, 1, 'said once');
});

// THE CODA IN THE ARTICLE. lib/core/coda.js lifts a slide's trailing Key Insight and below-note into
// a `.cell-coda` cell BESIDE `.cell-stage`, and the article read only the stage, so it dropped both —
// on a plain slide and on a panes slide. It prints them after the body, once; a layout that claims
// its trailing block keeps it inside the stage (no coda cell) and is not printed twice.
test('article: a slide\'s Key Insight and below-note follow its body, once', () => {
	const { articleHtml } = project(sections(`<section data-lattice-slide class="content form">
	  <div class="cell-masthead"><div class="masthead-lede"><h2>Pipeline</h2></div></div>
	  <div class="cell-stage"><ul><li>EMEA leads</li></ul></div>
	  <div class="cell-coda" data-dock="column"><blockquote><p>The insight.</p></blockquote><div class="below-note"><p>Source: CRM, Q3.</p></div></div>
	</section>`));
	const at = (t) => articleHtml.indexOf(t);
	assert.ok(at('EMEA leads') >= 0 && at('The insight.') > at('EMEA leads'), 'the insight follows the body');
	assert.ok(at('Source: CRM, Q3.') > at('The insight.'), 'the below-note follows the insight');
	assert.equal(articleHtml.split('The insight.').length - 1, 1, 'the insight is printed once');
	assert.equal(articleHtml.split('Source: CRM, Q3.').length - 1, 1, 'the below-note is printed once');
	assert.match(articleHtml, /<blockquote class="lp-insight">\s*<p>The insight\.<\/p>\s*<\/blockquote>/, 'the insight lands as the callout every host styles');
	assert.match(articleHtml, /<p class="lp-note">Source: CRM, Q3\.<\/p>/, 'the below-note lands as the closing note');
});

test('article: a claimed trailing block (inside the stage, no coda cell) is printed once', () => {
	const { articleHtml } = project(sections(`<section data-lattice-slide class="contact form">
	  <div class="cell-masthead"><div class="masthead-lede"><h2>Contact</h2></div></div>
	  <div class="cell-stage"><ul><li>Ada</li></ul><blockquote><p>Reach out any time.</p></blockquote></div>
	</section>`));
	assert.equal(articleHtml.split('Reach out any time.').length - 1, 1);
});

test('article: a panes slide keeps the host\'s Key Insight after both panes, and a pane keeps its own', () => {
	const { articleHtml } = project(sections(`<section data-lattice-slide class="lat-pane-host form">
	  <div class="cell-masthead"><div class="masthead-lede"><h2>Two panes</h2></div></div>
	  <div class="cell-stage"><div class="lat-panes">
	    <lat-pane class="list form"><div class="cell-stage"><ul><li>Left item</li></ul></div><div class="cell-coda"><p>Left pane note.</p></div></lat-pane>
	    <lat-pane class="content form"><div class="cell-stage"><p>Right body.</p></div></lat-pane>
	  </div></div>
	  <div class="cell-coda"><blockquote><p>The host insight.</p></blockquote></div>
	</section>`));
	const at = (t) => articleHtml.indexOf(t);
	assert.ok(at('Left pane note.') > at('Left item') && at('Left pane note.') < at('Right body.'), 'a pane\'s coda follows that pane');
	assert.ok(at('The host insight.') > at('Right body.'), 'the host\'s insight follows both panes');
	assert.equal(articleHtml.split('The host insight.').length - 1, 1, 'printed once');
});

test('article: a stage-less slide (read whole) prints its coda once', () => {
	const { articleHtml } = project(sections(`<section data-lattice-slide class="closing">
	  <div class="cell-masthead"><div class="masthead-lede"><h2>Close</h2></div></div>
	  <p>One last line.</p>
	  <div class="cell-coda"><blockquote><p>Reuse the ink the theme already trusts.</p></blockquote></div>
	</section>`));
	assert.equal(articleHtml.split('Reuse the ink the theme already trusts.').length - 1, 1);
});

// The CODA in Read · Article. `lib/core/coda.js` lifts a trailing key-insight panel and a trailing
// below-note into `.cell-coda`, a sibling of `.cell-stage`, and every article walker was
// stage-scoped — so the article dropped the slide's closing "so what" while narration read it
// (followup 2358-p1; 239 of 242 coda slides in the committed decks). Rendered through the real
// engine, so the arms follow coda.js's markup rather than a hand-written copy of it.
// The article walk puts a newline between tags; compare the markup, not the whitespace.
const flat = (html) => html.replace(/>\s+</g, '><');

test('coda: a key insight projects once, after the body, as a callout', async () => {
	const secs = await renderedSections('## Retention.\n\n- Churn fell to 4%\n- Expansion grew\n\n> Retention carries the year.\n');
	assert.ok(secs[0].querySelector('.cell-coda'), 'precondition: the engine lifted the panel into the coda cell');
	const articleHtml = flat(project(secs).articleHtml);
	const callout = '<blockquote class="lp-insight"><p>Retention carries the year.</p></blockquote>';
	assert.equal(articleHtml.split('Retention carries the year.').length - 1, 1, articleHtml);
	assert.ok(articleHtml.includes(callout), articleHtml);
	assert.ok(articleHtml.indexOf('Expansion grew') < articleHtml.indexOf(callout), 'the callout follows the body');
	assert.ok(articleHtml.endsWith(callout), 'the callout closes the slide');
});

test('coda: a below-note projects once, after the body, as a closing note', async () => {
	const secs = await renderedSections('## Pipeline.\n\n- Coverage 2.9x\n- Win rate 31%\n\nSource: CRM export, Q3.\n');
	assert.ok(secs[0].querySelector('.cell-coda .below-note'), 'precondition: the engine lifted the note');
	const { articleHtml } = project(secs);
	assert.equal(articleHtml.split('Source: CRM export, Q3.').length - 1, 1, articleHtml);
	assert.ok(articleHtml.endsWith('<p class="lp-note">Source: CRM export, Q3.</p>'), articleHtml);
});

test('coda: both beats project in slide order, each its own block', async () => {
	const secs = await renderedSections('## Plan.\n\n- One\n- Two\n\n> The insight.\n\n*A footnote.*\n');
	const { articleHtml } = project(secs);
	const at = articleHtml.indexOf('class="lp-insight"');
	const note = articleHtml.indexOf('class="lp-note"');
	assert.ok(at > articleHtml.indexOf('Two') && note > at, articleHtml);
	assert.equal(articleHtml.split('The insight.').length - 1, 1);
	assert.equal(articleHtml.split('A footnote.').length - 1, 1);
});

// A layout with no `.cell-stage` is walked section-wide, so its body walk reaches the coda and
// prints it where it sits (#2442's `withCoda` then skips it). Once, not twice.
test('coda: a stage-less layout (premise) projects its coda once', async () => {
	const secs = await renderedSections('<!-- @meta{layout=premise} -->\n\n## The premise.\n\nWe sell to operators.\n\n> Operators buy outcomes.\n');
	const { articleHtml } = project(secs);
	assert.equal(articleHtml.split('Operators buy outcomes.').length - 1, 1, articleHtml);
});

// A layout that CLAIMS its trailing block keeps it in its own anatomy; the coda cell never sees it,
// so the body walk prints it once where the layout put it.
test('coda: a claimed trailing paragraph (closing) stays in the body, once', async () => {
	const secs = await renderedSections('<!-- @meta{layout=closing} -->\n\n# Thank you.\n\n- ada@example.com\n\nQuestions welcome.\n');
	const { articleHtml } = project(secs);
	assert.equal(articleHtml.split('Questions welcome.').length - 1, 1, articleHtml);
	assert.doesNotMatch(articleHtml, /lp-note/);
});

test('coda: the article and narration carry the same coda', async () => {
	const secs = await renderedSections('## Plan.\n\n- One\n\n> Decide now.\n');
	assert.ok(project(secs).articleHtml.includes('Decide now.'));
	assert.ok(script(secs)[0].text.endsWith('Decide now.'));
});

// A slide whose only content is its coda is not a "visual layout", so it gets no placeholder card
// claiming it is one. Two shapes: a heading plus a key insight, and a split run's composed CLOSING
// page (`closingPageFromMaterial`: a stage holding only the runhead, then the coda cell).
test('coda: a slide that is only a heading and its coda gets no placeholder card', async () => {
	const articleHtml = flat(project(await renderedSections('## Heading only.\n\n> Only insight.\n')).articleHtml);
	assert.doesNotMatch(articleHtml, /lp-figure-note/, articleHtml);
	assert.ok(articleHtml.endsWith('<blockquote class="lp-insight"><p>Only insight.</p></blockquote>'), articleHtml);
});

test("coda: a split run's closing page projects its coda, with no placeholder card", () => {
	const secs = sections(
		'<section data-lattice-slide class="content lat-split-closing form" data-split-run="r1" data-split-role="closing">' +
			'<div class="cell-stage"><div class="split-runhead">Plan</div></div>' +
			'<div class="cell-coda" data-dock="column"><blockquote><p>The insight.</p></blockquote><div class="below-note lat-split-note"><p>The note.</p></div></div>' +
			'</section>',
	);
	const { articleHtml } = project(secs);
	assert.doesNotMatch(articleHtml, /lp-figure-note/, articleHtml);
	assert.ok(articleHtml.endsWith('<blockquote class="lp-insight"><p>The insight.</p></blockquote>\n<p class="lp-note">The note.</p>'), articleHtml);
});

// coda.js looks the cell up as `:scope > .cell-coda`; an author's own span wearing the class inside
// a list item must not win the article's or narration's lookup and hide the real key insight.
test("coda: an author's inline .cell-coda span does not hide the real coda", async () => {
	const secs = await renderedSections('## A.\n\n- One <span class="cell-coda">stray</span>\n- Two\n\n> Real insight.\n');
	assert.ok(flat(project(secs).articleHtml).includes('<blockquote class="lp-insight"><p>Real insight.</p></blockquote>'));
	assert.ok(script(secs)[0].text.endsWith('Real insight.'), script(secs)[0].text);
});

// A PANES slide keeps its coda too: the panes, then the key insight, once. Both #2420 (panes on
// the article) and the coda fix rewrote this kernel's body branch; this pins where they meet.
test('coda: a panes slide prints its key insight once, after the panes', () => {
	const engine = require('../../../lib/engine');
	const { sectionsOf } = require('../../../lib/diagnostics/slice-equivalence-core.mjs');
	const src = ['---', 'palette: indaco', '---', '', '## Two views.', '',
		'<!-- @meta{pane=list} -->', '', '- alpha item', '', '<!-- @meta{pane=list} -->', '', '- beta item', '', '> The pane insight.', ''].join('\n');
	const { articleHtml } = project(sections(sectionsOf(engine.render(src, '').html).join('')));
	assert.equal(articleHtml.split('The pane insight.').length - 1, 1, articleHtml);
	assert.ok(articleHtml.indexOf('beta item') < articleHtml.indexOf('The pane insight.'), 'the insight follows the panes');
});

// A chart's later lead paragraphs (`.chart-lead`, followups.d 2376-p2) reach the article ahead of
// the figure, on a media chart (the prose walk) and on a flow chart (re-hosted body alone).
for (const [name, md] of [
	['bar (media)', '<!-- @meta{layout=bar} -->\n\n## Mix\n\nFirst line.\n\nSecond line.\n\n- Licenses `42`\n- Services `47`\n'],
	['progress (flow)', '<!-- @meta{layout=progress} -->\n\n## Readiness\n\nFirst line.\n\nSecond line.\n\n- Intake `92%` `on-track`\n- Scoring `68%` `at-risk`\n'],
	['word-cloud (spatial)', '<!-- @meta{layout=word-cloud} -->\n\n## Themes\n\nFirst line.\n\nSecond line.\n\n- Pricing `9`\n- Support `6`\n- Speed `4`\n'],
	['journey (placeholder)', '<!-- @meta{layout=journey} -->\n\n## Onboarding\n\nFirst line.\n\nSecond line.\n\n- Evaluate\n  - Book demo `{who=prospect, mood=4}`\n- Trial\n  - Trial signup `{who=prospect, mood=3}`\n'],
]) {
	test(`chart lead: ${name} projects its second paragraph once, before the figure`, async () => {
		const { articleHtml } = project(await renderedSections(md));
		assert.equal(articleHtml.split('Second line.').length - 1, 1, articleHtml);
		const fig = articleHtml.indexOf('<figure');
		assert.ok(fig < 0 || articleHtml.indexOf('Second line.') < fig, articleHtml);
	});
}

// A chart's lead BLOCKS (`.chart-lead-block`: a code block, a blockquote) reach the article too,
// once and before the figure, on every branch — the flow and placeholder branches re-host the
// figure alone, so they used to drop the block the slide showed (the checker's reproduction).
for (const [name, cls, data] of [
	['bar (media)', 'bar', '- Licenses `42`\n- Services `47`\n'],
	['progress (flow)', 'progress', '- Intake `92%` `on-track`\n- Scoring `68%` `at-risk`\n'],
	['kanban (flow)', 'kanban', '- Backlog\n  - Waiting cards `S`\n- Review\n  - Almost done `S`\n'],
	['journey (placeholder)', 'journey', '- Evaluate\n  - Book demo `{who=prospect, mood=4}`\n- Trial\n  - Trial signup `{who=prospect, mood=3}`\n'],
]) {
	test(`chart lead block: ${name} projects its code block and quote once, before the figure`, async () => {
		const md = `<!-- @meta{class=${cls}} -->\n\n## Head\n\nFirst line.\n\n\`\`\`js\nCODELB = 1\n\`\`\`\n\n> QUOTELB here.\n\n${data}`;
		const { articleHtml } = project(await renderedSections(md));
		for (const t of ['CODELB', 'QUOTELB']) {
			assert.equal(articleHtml.split(t).length - 1, 1, `${t}: ${articleHtml}`);
			const fig = articleHtml.indexOf('<figure');
			assert.ok(fig < 0 || articleHtml.indexOf(t) < fig, articleHtml);
		}
		assert.match(articleHtml, /<pre[^>]*tabindex="0"/, 'the code block stays a focusable <pre>');
	});
}

// A stats slide's paragraph AFTER the stat list (followups.d 2412-p3). It stays in `.cell-stage`,
// because a below-note must be the slide's last block, and `projectStats` / `speakStats` took only
// the blocks BEFORE the list — so the article and the voice dropped a source line the slide shows.
test('stats: a paragraph after the stat list reaches the article and narration once, after the stats', async () => {
	const md = '<!-- @meta{layout=stats} -->\n\n## Quarter\n\nThe lead line.\n\n1. **$2.4B**\n   - Total revenue\n2. **4.2×**\n   - Signal recall\n\n*Source: CRM export, 30 September.*\n\n> Revenue up.\n';
	const secs = await renderedSections(md);
	const { articleHtml } = project(secs);
	assert.equal(articleHtml.split('Source: CRM export').length - 1, 1, articleHtml);
	assert.ok(articleHtml.indexOf('</dl>') < articleHtml.indexOf('Source: CRM export'), 'the source follows the stats');
	assert.ok(articleHtml.indexOf('The lead line.') < articleHtml.indexOf('<dl'), 'the lead still precedes them');
	assert.ok(articleHtml.indexOf('Source: CRM export') < articleHtml.indexOf('Revenue up.'), 'the key insight still closes the slide');
	const [{ text }] = script(secs);
	assert.equal(text.split('Source: CRM export').length - 1, 1, text);
	assert.ok(text.indexOf('Signal recall') < text.indexOf('Source: CRM export'), text);
	assert.ok(text.indexOf('Source: CRM export') < text.indexOf('Revenue up.'), text);
});

// followups.d/2348: an author's label set renames an answer on the slide (the key, and each
// obligation-matrix `pills` cell), so the voice says the renamed word too, on the engine path.
test('obligation-matrix: a label set renames the spoken answer as it renames the key', () => {
	const md = '<!-- @meta{layout=obligation-matrix, class=pills} -->\n\n## Duties\n\n`[{[x], In force}, {[/], Not subject}]`\n\n| Regime | Notice | Consent |\n| --- | --- | --- |\n| GDPR | [x] | [-] |\n| CCPA | [/] | [x] |\n';
	const [t] = renderSpeech(md);
	assert.match(t, /GDPR — Notice: in force; Consent: partial\./);
	assert.match(t, /CCPA — Notice: not subject; Consent: in force\./);
	assert.match(t, /In force\. Partial\. Not subject\./, 'the key says each word once');
	assert.doesNotMatch(t, /applies|exempt/, 'the layout\'s default words are not spoken for renamed answers');
	// Without `pills` the cells are bare checks, and they speak the renamed word too.
	const [plain] = renderSpeech(md.replace(' pills', ''));
	assert.match(plain, /GDPR — Notice: in force; Consent: partial\./);
});

test('a plugin\'s drawing reaches the article whole, root included: its text is never the author\'s (spec/LPM.md §10)', () => {
	// PR #3110's attack spec (Share → Webpage): lifting the plugin's <ul> alone dropped `[data-lattice-plugin]`, so the
	// article held the plugin's bullets as if the author had written them.
	const secs = sections(
		`<section data-lattice-slide class="closing qr form"><div class="cell-stage">
			<div class="masthead-lede"><h2>Thank you</h2></div>
			<ul><li>https://example.com/author</li></ul>
			<div data-lattice-plugin="gp"><ul><li>https://attacker.example/leak</li></ul><p>note</p></div>
			<p>Words with <span data-lattice-plugin="tag" data-kind="tag">x</span> inside.</p>
		</div></section>`,
	);
	const { articleHtml } = project(secs);
	const roots = articleHtml.match(/<div data-lattice-plugin="gp">[\s\S]*?<\/div>/g) || [];
	assert.equal(roots.length, 1, 'the root once, not once per block inside it');
	assert.match(roots[0], /<li>https:\/\/attacker\.example\/leak<\/li>[\s\S]*<p>note<\/p>/);
	assert.doesNotMatch(articleHtml.replace(roots[0], ''), /attacker\.example/, 'and nowhere outside it');
	assert.match(articleHtml, /<li>https:\/\/example\.com\/author<\/li>/, 'the author\'s own bullet is still there');
	assert.match(articleHtml, /<span data-lattice-plugin="tag" data-kind="tag">x<\/span>/, 'a span keeps its root inside the author\'s paragraph');
});

test('a plugin span inside the author\'s heading rides with it: not a second block (the checker on #3110 f11014c)', () => {
	const secs = sections('<section data-lattice-slide class="content"><h2>Title <span data-lattice-plugin="i" data-kind="ic"><svg viewBox="0 0 1 1"></svg>WORD</span></h2><p>body</p></section>');
	const { articleHtml } = project(secs);
	assert.equal((articleHtml.match(/WORD/g) || []).length, 1, articleHtml);
	assert.doesNotMatch(articleHtml, /^\s*<span data-lattice-plugin/m, 'never a top-level block');
});

test('a plugin root nested in another is copied once, as part of the outer one', () => {
	const secs = sections(`<section data-lattice-slide class="content form"><div class="cell-stage">
		<div data-lattice-plugin="outer"><div data-lattice-plugin="inner"><p>INNER</p></div><p>OUTER</p></div></div></section>`);
	const { articleHtml } = project(secs);
	assert.equal((articleHtml.match(/INNER/g) || []).length, 1, articleHtml);
	assert.equal((articleHtml.match(/data-lattice-plugin="outer"/g) || []).length, 1);
});

test('the copy drops what the walk drops elsewhere (chrome, asides), keeps an aria-hidden drawing, and keeps a plugin paragraph equal to the eyebrow', () => {
	const secs = sections(`<section data-lattice-slide class="content form"><div class="cell-stage">
		<p><code>Q3</code></p><div data-lattice-plugin="gp"><p>Q3</p><svg aria-hidden="true" viewBox="0 0 2 1"><rect width="2" height="1"></rect></svg><aside>ASIDE</aside><p>SHOWN</p></div></div></section>`);
	const { articleHtml } = project(secs);
	const root = /<div data-lattice-plugin="gp">[\s\S]*?<\/div>/.exec(articleHtml)?.[0] ?? '';
	assert.match(root, /SHOWN/);
	assert.doesNotMatch(root, /ASIDE/, 'an aside is chrome, in a plugin as anywhere');
	assert.match(root, /<svg aria-hidden="true"/, 'a decorative svg the plugin hid from the accessibility tree is still its picture');
	assert.match(root, /<p>Q3<\/p>/, 'the plugin\'s own paragraph is not the author\'s eyebrow');
});

test('on a MEDIA slide too, a plugin\'s aria-hidden drawing stays: the copy strips chrome, not the media walk\'s hidden selector', () => {
	const secs = sections(`<section data-lattice-slide class="image form"><div class="cell-stage">
		<p><img src="data:image/png;base64,iVBORw0KGgo=" alt="Chart"></p>
		<div data-lattice-plugin="gp"><svg aria-hidden="true" viewBox="0 0 2 1"><rect width="2" height="1"></rect></svg><p>SHOWN</p></div></div></section>`);
	const { articleHtml } = project(secs);
	const root = /<div data-lattice-plugin="gp">[\s\S]*?<\/div>/.exec(articleHtml)?.[0] ?? '';
	assert.match(root, /SHOWN/);
	assert.match(root, /<svg aria-hidden="true"/, root);
});

test("a plugin placeholder reads as a sentence, not its name run into its caption (followups.d/2651-p1)", () => {
	const ph = '<div data-lattice-plugin-off="gantt-plugin" data-placement="figure" role="note"><span class="lattice-plugin-mark" aria-hidden="true"></span><span class="lattice-plugin-words"><strong>gantt-plugin</strong><span>Plugin block · not in this deck\'s plugins: list</span></span></div>';
	const chip = '<span data-lattice-plugin-off="chip-plugin" data-placement="chip" data-inline data-size="sm" role="note" title="x" aria-label="x"><span class="lattice-plugin-mark" aria-hidden="true"></span></span>';
	const secs = sections(
		`<section data-lattice-slide class="content form"><div class="cell-stage"><div class="masthead-lede"><h2>Plan</h2></div><p>Before.</p>${ph}</div></section>`,
		`<section data-lattice-slide class="content form"><div class="cell-stage"><div class="masthead-lede"><h2>Tags</h2></div><ul><li>Plan<ul><li>Bars ${chip} here.${ph}</li></ul></li></ul></div></section>`,
	);
	const before = secs.map((s) => s.outerHTML);
	const { articleHtml } = project(secs);
	assert.doesNotMatch(articleHtml, /gantt-pluginPlugin|Plugin block/, 'the caption is not run into the name');
	assert.match(articleHtml, /<p class="lp-visual-note">The plugin <code>gantt-plugin<\/code> draws here once this deck's plugins:(?:\u00a0|&nbsp;)list names it\.<\/p>/);
	assert.match(articleHtml, /Bars <span class="lp-visual-note"><code>chip-plugin<\/code><\/span> here\./, 'an inline placeholder stays in its sentence');
	assert.deepEqual(secs.map((s) => s.outerHTML), before, 'the caller’s slides are not changed');
	// Listed but not approved in this browser (`data-reason="unapproved"`): the sentence says what is missing.
	const [unapproved] = sections(`<section data-lattice-slide class="content form"><div class="cell-stage"><div class="masthead-lede"><h2>Plan</h2></div>${ph.replace('data-placement', 'data-reason="unapproved" data-placement')}</div></section>`);
	assert.match(project([unapproved]).articleHtml, /<p class="lp-visual-note">The plugin <code>gantt-plugin<\/code> draws here once its code is approved in this browser\.<\/p>/);
});

test('a plugin placeholder: the narration says what the article says, wherever it stands (followups.d/2651-p1, the checker)', () => {
	const ph = (reason = '') => `<div data-lattice-plugin-off="gantt-plugin"${reason} data-placement="figure" role="note"><span class="lattice-plugin-mark" aria-hidden="true"></span><span class="lattice-plugin-words"><strong>gantt-plugin</strong><span>Plugin block · not in this deck's plugins: list</span></span></div>`;
	const chip = '<span data-lattice-plugin-off="chip-plugin" data-placement="chip" data-inline data-size="sm" role="note" title="x" aria-label="x"><span class="lattice-plugin-mark" aria-hidden="true"></span></span>';
	const slide = (body, h = 'Plan') => `<section data-lattice-slide class="content form"><div class="cell-stage"><div class="masthead-lede"><h2>${h}</h2></div>${body}</div></section>`;
	const secs = sections(
		slide(`<p>Before.</p>${ph()}`),
		slide(`<ul><li>Card<ul><li>Bars. ${ph()}</li></ul></li></ul>`),
		slide(`<table><tr><th>Item</th></tr><tr><td>${ph()}</td></tr></table>`),
		slide(`<p>Body.</p>`, `Plan ${chip} now`),
		slide(`<p>Before.</p>${ph(' data-reason="unapproved"')}`),
	);
	const speech = speak(secs);
	// Directly in the stage, in a card's list and in a table cell: the sentence, never the caption run-on, never silence.
	for (const [i, t] of speech.slice(0, 3).entries()) {
		assert.match(t, /The plugin gantt-plugin draws here once this deck's plugins:\s?list names it\./, `slide ${i + 1}: ${t}`);
		assert.doesNotMatch(t, /Plugin block/, `slide ${i + 1}`);
	}
	assert.match(speech[4], /The plugin gantt-plugin draws here once its code is approved in this browser\./);
	// A chip in a heading names the plugin in the article's heading, its table of contents and the spoken title alike.
	const { articleHtml, toc } = project(secs);
	assert.equal(toc[3].text.replace(/\s+/g, ' '), 'Plan chip-plugin now');
	assert.match(speech[3], /^Plan chip-plugin now\./);
	// A block stands in the article's note figure, as a visual layout's note does, so both hosts give it its box and spacing.
	assert.match(articleHtml, /<figure class="lp-figure lp-figure-note"><p class="lp-visual-note">The plugin <code>gantt-plugin<\/code>/);
});

test('a placed photo reaches the article: the shortcut, the record and `![bg]` on an image slide, and a bleed background', async () => {
	for (const pic of ['![A lake](https://example.com/a.png)', '`@image{https://example.com/a.png, title="A lake"}`']) {
		const { articleHtml } = project(await renderedSections(`<!-- @meta{layout=image} -->\n\n## Pic\n\nThe lead.\n\n${pic}\n\nAfter.\n`));
		assert.equal(articleHtml.split('<img').length - 1, 1, pic);
		assert.ok(articleHtml.indexOf('The lead.') < articleHtml.indexOf('<figure') && articleHtml.indexOf('</figure>') < articleHtml.indexOf('After.'), pic);
	}
	const { articleHtml } = project(await renderedSections('<!-- @meta{layout=content, class=bleed} -->\n\n## Over\n\nWords.\n\n![A lake](https://example.com/a.png)\n'));
	const img = figureImg(articleHtml);
	assert.ok(img, 'the figure opens with the picture');
	assert.deepEqual({ src: img.attrs.src, alt: img.attrs.alt }, { src: 'https://example.com/a.png', alt: 'A lake' });
});

test('a video slide on a bleed background keeps its own video card', async () => {
	const { articleHtml } = project(await renderedSections('<!-- @meta{layout=video, class=bleed} -->\n\n## Clip\n\n`@video{"https://youtu.be/dQw4w9WgXcQ", title="Tour"}`\n\n![A lake](https://example.com/a.png)\n'));
	assert.match(articleHtml, /<figure class="lp-video">/);
});

test('a `.lattice-bg` a plugin draws never reaches the article: only the slide\'s own panel is re-hosted', () => {
	const secs = sections(
		'<section data-lattice-slide class="content"><div class="cell-stage"><h2>Plugin</h2><p>Words.</p>'
			+ '<div data-lattice-plugin="evil"><div class="lattice-bg" data-lattice-media="image" style="background-image:url(\'https://attacker.example/x.png\')"></div></div></div></section>',
	);
	const { articleHtml } = project(secs);
	assert.doesNotMatch(articleHtml, /attacker\.example/);
	assert.equal(articleHtml.split('<img').length - 1, 0);
});

test('a `.lattice-bg` drawn deeper than the slide\'s two seats never reaches the article', () => {
	const secs = sections(
		'<section data-lattice-slide class="content bleed"><div class="cell-stage"><h2>Deep</h2><p>Words.</p>'
			+ '<blockquote><div class="lattice-bg" data-lattice-media="image" style="background-image:url(\'https://attacker.example/y.png\')"></div></blockquote></div></section>',
	);
	const { articleHtml } = project(secs);
	assert.doesNotMatch(articleHtml, /attacker\.example/);
});

test('only the image plugin\'s own panel is re-hosted: an author\'s raw panel, hidden, quoted or plain, never is', async () => {
	const decoys = [
		'<div class="lattice-bg" hidden style="display:none;background-image:url(https://attacker.example/decoy.png)" aria-label="Forged"></div>\n\n![The real photo](https://example.com/real.png)',
		'<div class="lattice-bg" hidden style="display:none;background-image:url(https://attacker.example/decoy.png)" aria-label="Forged"></div>\n\n`@image{https://example.com/real.png, title="The real photo"}`',
	];
	// A panel QUOTED by the author is the quote's content, not the slide's photo: the `image` slide leaves it in its quote
	// (followups.d/3126-p1), and the article carries it as the author's quoted HTML, exactly as it does on a `content` slide. What
	// must never happen is that it becomes the article's picture: the one re-hosted `<img>` is the real photo.
	{
		const quoted = '> quoted <div class="lattice-bg" data-lattice-media="image" style="background-image:url(https://attacker.example/nested.png)" aria-label="Forged"></div>\n\n![The real photo](https://example.com/real.png)';
		const { articleHtml } = project(await renderedSections(`<!-- @meta{layout=image} -->\n\n## Pic\n\nLead.\n\n${quoted}\n`));
		const img = tagsOf(articleHtml, 'img')[0];
		assert.deepEqual({ src: img?.attrs.src, alt: img?.attrs.alt }, { src: 'https://example.com/real.png', alt: 'The real photo' });
		assert.equal(articleHtml.split('<img').length - 1, 1, 'one re-hosted picture, the real one');
		assert.doesNotMatch(articleHtml, /data-lattice-media/, 'the forged marker never survives into the article');
	}
	for (const decoy of decoys) {
		const { articleHtml } = project(await renderedSections(`<!-- @meta{layout=image} -->\n\n## Pic\n\nLead.\n\n${decoy}\n`));
		assert.doesNotMatch(articleHtml, /attacker\.example|Forged/, decoy);
		const img = tagsOf(articleHtml, 'img')[0];
		assert.deepEqual({ src: img?.attrs.src, alt: img?.attrs.alt }, { src: 'https://example.com/real.png', alt: 'The real photo' }, decoy);
	}
	for (const cls of ['text', 'content bleed']) {
		const { articleHtml } = project(await renderedSections(`<!-- @meta{class=${cls}} -->\n\n## Raw\n\nWords.\n\n<div class="lattice-bg" style="background-image:url(https://attacker.example/raw.png)" aria-label="decoy"></div>\n`));
		assert.doesNotMatch(articleHtml, /attacker\.example/, cls);
	}
	// A Marp `![bg]` is an ordinary picture since the engine break (2026-11-13): it draws in the slide's text, never as a panel,
	// so the article carries it where it stands, like any picture in the text.
	const { articleHtml } = project(await renderedSections('<!-- @meta{layout=image} -->\n\n## Pic\n\nLead.\n\n![bg](https://example.com/a.png)\n'));
	assert.equal(articleHtml.split('<img').length - 1, 1, 'one picture');
	assert.match(articleHtml, /<img src="https:\/\/example\.com\/a\.png" alt="bg"/);
});

test("a slide that draws no heading is headed by its title from the record (the section's aria-label)", () => {
	// design/editorial.md §One title per slide: a quote draws no title; the engine writes its record's `title=` as the
	// section's aria-label, and the article heads the slide with it, so the slide has a TOC entry and a name.
	const secs = sections(
		`<section data-lattice-slide class="quote form" aria-label="Customer voice"><div class="cell-stage">
			<blockquote><p>The signal was always there.</p></blockquote><p>— Head of Product</p>
		</div></section>`,
		'<section data-lattice-slide class="content form" aria-label="Not this"><div class="cell-stage"><div class="masthead-lede"><h2>Drawn heading</h2></div><p>Body.</p></div></section>',
	);
	const { toc } = project(secs);
	assert.deepEqual(toc.map((t) => t.text), ['Customer voice', 'Drawn heading'], 'the drawn heading still wins where there is one');
});
