/**
 * lib/transformers/prose-projection.mjs
 *
 * The component-aware PROSE PROJECTION (P4 of the HTML player,
 * engineering/decisions/2026-07-07-html-lattice-player.md §A). Projects the
 * SEMANTIC slide DOM into a flowing Typora-style article — the substance behind
 * Read·Article. A SHARED kernel (HARD RULE #1): the self-contained `.html` export
 * (Node/jsdom) and, later, the app-hosted player (browser) both consume it, so it
 * operates on injected DOM nodes and imports nothing but the generated projection
 * catalog (pure frozen data, no DOM, no fs — see the import below).
 *
 * The insight from the rendered DOM: every component shares a layout skeleton —
 * `.masthead-lede` (eyebrow `p` + `h2`), `.cell-stage` (the real content), and
 * chrome to skip (`header`/`footer`/`.cell-footer`/`.lat-pagination`/`aside`). So
 * the projection extracts heading + body generically and preserves list/table
 * NESTING (never flattening to textContent — the shell's failure), with
 * component-specific prose forms for the buckets where slide layout ≠ prose (§A2):
 *   - anchor  → the article's h1/h2 heading spine (every slide → a TOC entry: the
 *     granularity fix from §A4, not just dividers).
 *   - evidence (kpi/stats) → a <dl> (value → label), not bullets-of-bullets.
 *   - comparison table / any <table> → re-hosted <table>.
 *   - statement `quote` → <blockquote> + a <cite> attribution.
 *   - chart / diagram / imagery / math → a <figure> re-hosting the SVG/img with the
 *     slide title as <figcaption>.
 *   - everything else → its block content cloned in order (lists keep nesting).
 *
 * ESM (`.mjs`) for the same three-toolchain reason as the sanitizer (rollup/docs,
 * esbuild/emulator, node --test via dynamic import).
 *
 * SECURITY: this READS already-sanitized slide DOM and re-emits its markup. The
 * caller MUST sanitize before projecting (the export does — html-player.js sanitizes
 * each section, then projects). This kernel adds no new sink.
 */

import cssRefReader from '../core/css-ref-reader.js';
import cssEscapeReader from '../core/css-token-readers.js';
import { cssParser as cssRefParser, eachCssToken } from '../core/css-tokens.js';
// The five sets below are VIEWS over one generated catalog, projected from each
// component manifest's `projection` block. They used to be five hand-written literals
// here, and four other files carried the same twelve names under three other names —
// none of them going red when a chart was missing. The comments stayed: they are the
// reasoning for each kind, and the reasoning is what a manifest cannot carry.
// See engineering/decisions/2026-09-13-projected-rosters.md.
import {
	FLOW_CHART_COMPONENTS as CATALOG_FLOW,
	MEDIA_COMPONENTS as CATALOG_MEDIA,
	SPATIAL_BOUNDED_COMPONENTS as CATALOG_SPATIAL_BOUNDED,
	SPATIAL_PLACEHOLDER_COMPONENTS as CATALOG_SPATIAL_PLACEHOLDER,
	SVG_CHART_LAYOUTS as CATALOG_SVG,
} from '../core/projection-catalog.generated.mjs';
import marks from '../core/resolve-chart-finish.js';
import { ordinalsOf, STRUCTURE_UNITS } from '../core/scene-resolve.mjs';

const { cssEscape, cssString } = cssEscapeReader;
const { isValidUrlToken } = cssRefReader;
// The CSS reference reader the scanner and the export use (Segno R4), assembled from its three require-free parts.
const cssRefSpans = cssRefReader.makeCssRefSpans(cssRefParser, { cssEscape, cssString });

// .lattice-description is the slide's sr-only WCAG 1.1.1 text alternative
// (player-core.mjs's playerCss) — a synonym for the content this projection
// already renders as real, readable prose. Read Article needs the article, not
// its own screen-reader summary duplicated ahead of it.
// `[data-lattice-desc]` — a component's own sr-only text alternative (journey's board today).
// It belongs here for exactly the reason `.lattice-description` does: the article reads it
// DIRECTLY off the section, so leaving it in the walkers made every journey slide narrate its
// own summary and then narrate the board again. Measured in the exported `.vtt` for
// `examples/portrait-journey.md`: "Actors — prospect, sales… Evaluate — Read case study…"
// followed by "Evaluate: Read case study, Book demo, and Live demo." — the same stage twice.
// `.masthead-lede` is lifted whole — its eyebrow as the kicker, its heading, its subtitle after the
// heading (`ledeParts`) — so no body walk may read it a second time.
const SKIP_SELECTOR = 'header, footer, .cell-footer, .deck-logo-tint, .masthead-lede, .masthead-bay, .lat-pagination, .slide-bar, aside, script, style, .lattice-notes, .lattice-description, [data-lattice-desc]';

// SPEECH skips one more thing: anything marked `aria-hidden="true"`. A speech projection is
// precisely the consumer that attribute is written for, so what the engine has marked "not
// for assistive technology" must not be narrated. Whether that was safe was measured rather
// than assumed (#2115): across fifteen rendered decks exercising every one of the seventeen
// emitting modules, exactly three aria-hidden shapes carry text a speech walker can reach,
// and all three are decoration duplicated by a visible sibling — journey's actor-dot initial
// (the label follows it in the same `<li>`, which is how the shipped `.vtt` read
// "Pprospect"), team-profile's monogram (the name is in `.person-name`), and KaTeX's
// `.katex-html` (the same expression is also the MathML and the TeX annotation). Every other
// emitter puts the attribute on an empty node or on an SVG `<g>` no walker selects.
//
// IT IS DELIBERATELY NOT IN THE SHARED SELECTOR, and the first cut of this change got that
// wrong. `closest()` matches SELF-OR-ANCESTOR, so putting the attribute in `SKIP_SELECTOR`
// did not merely stop a hidden block from being re-hosted — it dropped every block NESTED
// under a hidden wrapper from the ARTICLE too. Two of those are real and shipped:
// the Mermaid plugin's pass renders INTO a `<div class="mermaid" aria-hidden="true">`,
// so a mermaid fence on a non-`diagram` slide lost its whole SVG and kept only the raw
// fence; and `plugins.js` emits the deck logo as an `aria-hidden` `<img>` that is the
// section's first child, which `stageOf` walks when a slide has no `.cell-stage`. Neither
// was in the fifteen decks measured, which is exactly why the split is stated here rather
// than trusted to a corpus. The attribute governs what is ANNOUNCED, not what is DRAWN.
// One spelling of "hidden", shared by the selector above and `speechText`'s node-level
// strip, so the two can never disagree about what counts. Declared HERE rather than beside
// `speechText` because the template literal below evaluates at module load.
// `<annotation encoding="application/x-tex">` is KaTeX's SOURCE round-trip, carried inside the
// MathML for copy-paste and for tools that want the original TeX. It is not a reading of the
// equation, and it sits INSIDE `.katex-mathml` — the one part of a KaTeX span that is NOT
// `aria-hidden`, because it is the accessible representation. So the walker read the MathML
// token run AND the raw TeX right after it, and every math slide narrated its equation twice,
// the second time as backslashes. Measured on `main` by rendering examples/adaptive-sweep.md
// through Chromium and running its projection:
//   "β^=(X⊤X)−1X⊤y\hat\beta = (X^\top X)^{-1} X^\top y. XX — design matrix, n×pn \times p."
// An earlier version of this note quoted that string SPACED ("β ^ = ( X ⊤ X ) …"), which main
// does not produce — the spacing comes from `boundaryText`, added in the same PR, so the quote
// had been taken from an intermediate state of the branch and attributed to shipped code.
// Skipping the annotation leaves the MathML token run, which is what a screen reader reads and
// what this walker should speak. (#2121; 2026-09-20-narration-audit.md Finding 5.)
const HIDDEN_SELECTOR = '[aria-hidden="true" i]';
// A media figure's VISIBLE words (`.lat-media-caption`) are never spoken: what the slide shows depends on `show=`, and narration
// must not (engineering/decisions/2026-10-16-media-plugins.md §4.7, what the test found). The figure is spoken from its
// `data-lattice-title` / `data-lattice-description` instead, as two sentences, whatever is visible (`mediaSentences`).
const SPEECH_SKIP_SELECTOR = `${SKIP_SELECTOR}, ${HIDDEN_SELECTOR}, annotation, .lat-media-caption`;
// What `speechText` strips out of a subtree before reading it: decoration that is hidden from
// the a11y tree, plus the TeX round-trip above — which is NOT hidden, and so needs naming here
// rather than riding on `aria-hidden`.
const SPEECH_STRIP_SELECTOR = `${HIDDEN_SELECTOR}, annotation`;

/**
 * The component name — the FIRST token of the authoritative `data-class` (what the
 * author wrote, component always first by engine convention), falling back to
 * `class`. More robust than denylisting modifiers out of the engine-augmented class.
 */
// The deck logo's own words (the `logo:` line's axis words, lib/core/resolve-logo.js) and `no-logo` ride every
// section as classes, ahead of the default component. They are not the slide's layout.
const LOGO_WORD = /^(?:no-logo|logo-(?:top-left|top-center|top-right|bottom-left|bottom-center|bottom-right|auto|accent|ink|muted|canvas|inverse|brand|accent-ink|accent-canvas|ink-canvas|no-plate|plate|sm|md|lg|all|title))$/;

function componentOf(section) {
	const dc = section.getAttribute('data-class') || section.getAttribute('class') || '';
	return dc.split(/\s+/).filter((t) => t && !LOGO_WORD.test(t))[0] || '';
}

/**
 * The slide's heading text + level. Full-bleed COVERS (title/closing) are the
 * article's h1 spine; a `divider` is an h2 sub-entry (§A2), and content slides are
 * h2 — so the TOC nests correctly instead of every divider competing as an h1.
 */
function headingOf(section, component) {
	const cover = component === 'title' || component === 'closing';
	const h = section.querySelector('.masthead-lede h1, .masthead-lede h2, .masthead-lede h3, :scope > h1, :scope > h2, :scope > h3, h1, h2');
	// A slide that draws no heading (a quote, a big number) is headed by its title from the record, which the engine
	// writes as the section's `aria-label` (lib/engine/slides.js; design/editorial.md §One title per slide).
	const text = h ? h.textContent.trim() : (section.getAttribute('aria-label') || '').trim();
	return { text, level: cover ? 1 : 2 };
}

// A component that builds its own card keeps its title inside the card, so its eyebrow
// never reaches `.masthead-lede`: wifi seats it in `.qr-head`, video in `.video-head`
// (default) or `.video-lead` (`companion`). An image-split slide (`image`,
// `scene`) keeps its text column in `.image-text` with no masthead at all. In each, the eyebrow
// is the paragraph BEFORE the head's `h2`; a paragraph after it is a subtitle or lead sentence,
// not the kicker.
const CARD_HEAD_SELECTOR = '.qr-head, .video-head, .video-lead, .image-text';

// The masthead seats up to three things in `.masthead-lede`: an eyebrow BEFORE the heading, the
// heading, and a subtitle AFTER it (masthead-lift.js). Position is what tells the two paragraphs
// apart — both are a code-only `<p>` — so the lede is split at its heading, never searched for its
// first paragraph. Taking the first one made a lone subtitle the kicker: above the heading in the
// article, and read before it in narration ("A subtitle. Heading here.").
function ledeParts(section) {
	const lede = section.querySelector('.masthead-lede');
	if (!lede) return { before: null, after: null };
	const kids = [...lede.children];
	const at = kids.findIndex((el) => /^H[1-6]$/.test(el.tagName));
	if (at < 0) return { before: null, after: null };
	const isP = (el) => el?.tagName === 'P';
	return { before: kids.slice(0, at).find(isP) || null, after: isP(kids[at + 1]) ? kids[at + 1] : null };
}

/**
 * The subtitle — the paragraph the masthead seats right AFTER the heading (a code-only `<p>`, or
 * a chart's `.chart-subtitle`), or ''. It lives in `.masthead-lede`, outside `.cell-stage`, so no
 * body walk reaches it: without this lift it vanished from the article and the narration.
 */
function subtitleOf(section) {
	const p = ledeParts(section).after;
	return p ? p.textContent.trim() : '';
}

/** The eyebrow/kicker (small label above the heading), if any. */
function eyebrowOf(section) {
	let p = ledeParts(section).before;
	if (!p) {
		const h2 = section.querySelector(`:is(${CARD_HEAD_SELECTOR}) > h2`);
		const prev = h2 ? h2.previousElementSibling : null;
		p = prev && prev.tagName === 'P' ? prev : null;
	}
	const t = p ? p.textContent.trim() : '';
	return t;
}

/** The content root — `.cell-stage` when present, else the section itself. */
function stageOf(section) {
	return section.querySelector('.cell-stage') || section;
}

// Components whose meaning is a rendered visual (chart / diagram / imagery / math):
// re-host the SVG/img as a captioned <figure>, not a flattened list. (A2c's fuller
// data-table projection for spatial charts — map/quadrant/radar — is a refinement
// where the source data survives to the DOM; a figure+caption is the honest v1.)
const MEDIA_COMPONENTS = new Set(CATALOG_MEDIA);

// FLOW-HEIGHT charts — table / bar / card / track layouts (roadmap, progress, kanban,
// gantt, timeline-list) that are pure HTML+CSS (no SVG) and reflow at any width: their
// only sizing units are `cqi` (inline), never `cqh`/`cqb`. A raw re-host of their inner
// table/list drops the `section.<comp>`-scoped CSS (state pills collapse, lanes vanish)
// and the bare table overflows a narrow column. Re-hosting the WHOLE `.chart-body` into a
// width-container figure (`container-type: inline-size`, `height: auto` — .lp-chart in
// player-core) re-establishes the `cqi` context, and each component's CSS is broadened
// `section.<comp>` → `:is(section.<comp>, figure.<comp>)` so the layout paints in the
// figure exactly as on the slide. Height is content-driven (no aspect lock, unlike the
// SPATIAL-BOUNDED word cloud). The figure carries `chart-frame` + the authored class list
// so `--chart-cat-*` tokens and variant modifiers resolve.
const FLOW_CHART_COMPONENTS = new Set(CATALOG_FLOW);

/**
 * evidence (kpi / stats): `ol/ul > li > .lat-label + ul(label lines)` → a <dl> of
 * value → label. The value is the engine's label (the slot-label lift), never an author's
 * `<strong>`: bold is emphasis (R4, W3). Returns null if the stage isn't shaped like a stat list.
 */
function projectStats(stage) {
	const list = stage.querySelector(':scope > ol, :scope > ul') || stage.querySelector('ol, ul');
	if (!list) return null;
	const items = [...list.children].filter((li) => li.tagName === 'LI' && li.querySelector(':scope > .lat-label'));
	if (items.length < 2) return null;
	// Keep the stage's subhead / intro prose around the stat list, each on its own side of it: a
	// source line typed AFTER the list stays in `.cell-stage` (a below-note must be the slide's last
	// block), so taking only the blocks before the list dropped a line the slide shows.
	const prose = [...stage.querySelectorAll('h3, h4, p')].filter((el) => !el.closest(SKIP_SELECTOR) && !list.contains(el) && el.textContent.trim());
	const side = (bit) => prose.filter((el) => list.compareDocumentPosition(el) & bit).map((el) => el.outerHTML).join('\n');
	const pre = side(0x02);
	const post = side(0x04);
	const rows = items.map((li) => {
		const value = li.querySelector(':scope > .lat-label').textContent.trim();
		// Labels keep inline markup (`<code>` pills, `<em>`) — innerHTML of already-
		// sanitized nodes, not textContent.
		const labels = [...li.querySelectorAll(':scope > ul > li')].map((x) => x.innerHTML.trim()).filter(Boolean);
		const label = labels.length ? labels.join(' — ') : esc(li.textContent.replace(value, '').trim());
		return `<dt>${esc(value)}</dt><dd>${label}</dd>`;
	});
	return `${pre}<dl class="lp-stats">${rows.join('')}</dl>${post ? `\n${post}` : ''}`;
}

// Chart components whose SELF-CONTAINED data SVG re-hosts cleanly into a prose figure,
// but whose colors resolve through custom properties scoped to `section.chart-frame`
// (the `--chart-cat-*` spectrum etc.). Re-hosting the SVG into a bare <figure> strips
// that ancestor, so `color-mix(var(--chart-cat-N-hue) …)` collapses to an undefined var
// → the fill falls to its black initial value. The figure carries `chart-frame` back
// (see the `figure.chart-frame` selectors in chart-family.styles.css + each component's CSS) so
// the tokens resolve. Diagram / image / video / math don't ride the chart spectrum, so
// they stay bare. SPATIAL charts (below) don't re-host cleanly and are NOT listed here.
const CHART_TOKEN_COMPONENTS = new Set(CATALOG_SVG);

// SPATIAL-BOUNDED charts — an absolutely-positioned / `cqi`-sized layout (the spiral word
// cloud) that can't re-host as a BARE svg (it overflows/overlaps with no container context)
// but DOES render cleanly when its whole `.chart-body` is re-hosted into a `.lp-spatial`
// figure: an inline-size container whose one viewBox SVG fills the width and takes its height
// from the viewBox (see projectSpatial + `rehostContainerCss` in player-core, and the
// `figure`-scoped component CSS). The
// figure carries `chart-frame` + the component class so colors resolve.
const SPATIAL_BOUNDED_COMPONENTS = new Set(CATALOG_SPATIAL_BOUNDED);

// SPATIAL-PLACEHOLDER charts — a node-and-edge / affect-contour layout that a STATIC re-host
// can't reconstruct, so each keeps the honest "best seen in Present / Read·Slides" placeholder:
//   - state-chart: its EDGES are drawn at runtime by JS measuring the laid-out nodes and baked
//     to the SLIDE's pixel geometry at export; re-hosting at another size reflows the `cqi`
//     nodes but leaves the baked edges pointing at old coordinates (orphan arrows). Fixing it
//     needs the runtime to re-measure in the article box — a player-JS change.
//   - journey: its affect-contour fill is height-relative and doesn't translate from the
//     slide's bounded cell-stage to an article box without ballooning/clipping — needs
//     per-component proportional sizing. (Both tracked follow-ups.)
const SPATIAL_PLACEHOLDER_COMPONENTS = new Set(CATALOG_SPATIAL_PLACEHOLDER);

// The attributes that carry an id REFERENCE, by shape. Named explicitly rather than guessed: the
// first cut of `reidClone` handled only `aria-labelledby`/`aria-describedby` and the bare `url(#…)`,
// and a red-team pass found seven forms whose definition it renamed while leaving the reference
// behind — `url('#g')`, `<use href>`, `<textPath href>`, `label for`, `aria-controls`, an `<a>`
// anchor, and an id containing `)`.
//
// WHAT IS STILL NOT COVERED, stated instead of claimed away: an id SELECTOR inside a `<style>`
// element (mermaid scopes its entire injected stylesheet by the svg's root id that way). That is
// inert here only because the shared sanitizer lists `style` in FORBID_TAGS, so the stylesheet is
// gone before this runs — a security config, not something this function knows. If `<style>` is
// ever allowed through, this needs a CSS-selector pass. `docs/src/lib/anima/chart.ts`'s
// `namespaceInternalRefs` is the nearest prior art (HARD RULE #15).
const IDREF_LIST_ATTRS = ['aria-labelledby', 'aria-describedby', 'aria-controls', 'aria-owns', 'aria-flowto', 'aria-details', 'aria-errormessage', 'headers'];
const SINGLE_IDREF_ATTRS = ['href', 'xlink:href'];
/**
 * `url(#id)` in every spelling that reaches this function: bare, `'`-quoted, `"`-quoted, and the
 * ENTITY-quoted forms. The last matter because an author's `style='fill:url("#g")'` is re-serialized
 * to `style="fill:url(&quot;#g&quot;)"` before it gets here, and a pattern that knows only literal
 * quotes leaves that reference behind while renaming its definition. Found by testing the forms
 * rather than by reasoning about them.
 * Ids carrying regex metacharacters are handled separately, by literal match against the known set.
 */
const URL_REF = /url\(\s*(["']|&quot;|&#0*34;|&#0*39;|&apos;)?#([^)"'&\s]+)\1?\s*\)/g;

/**
 * Re-id a CLONED subtree so the copy's ARIA references stay unique and self-consistent.
 *
 * The Read·Article view re-hosts each chart by cloning its `outerHTML` into a second
 * copy in the SAME document. Once `lib/core/svg-a11y-names` gives a chart's
 * `<title>`/`<desc>` ids and points `aria-labelledby`/`aria-describedby` at them, that
 * clone duplicates every one of them — 14 duplicated ids in the shipped player, which
 * axe reports as `duplicate-id-aria` (critical). It "works" only because
 * `getElementById` returns the first match and both copies happen to carry identical
 * text; it is correct by luck, and it breaks the moment the two views diverge or are
 * built separately.
 *
 * Note this defect did not exist before those ids did: cloning an id-less `<title>` had
 * no ARIA consequence. It is therefore ours to fix here, not a pre-existing condition.
 *
 * Suffixing (rather than stripping) keeps the re-hosted chart NAMED in the reading view,
 * which is the surface an assistive-technology user is most likely to be on.
 */
function reidClone(html) {
	if (!html || html.indexOf('svg') === -1) return html;
	// SHAPE-AGNOSTIC, and that is the whole point of this version. The first cut matched the id
	// SHAPE — `/lat-(?:x\d+-)?svg[td]-\d+/` — and the shapes moved out from under it the moment ids
	// became slide-scoped (`lat-svgt-80-1`). It then failed in the WORST possible way, because its
	// two halves disagreed: `id="lat-svgt-80-1"` no longer matched the anchored `id="…"` pattern and
	// was left alone, while the unanchored `MINTED.test` still matched `lat-svgt-80` INSIDE the
	// reference and suffixed it. So the clone kept a duplicate `<title id>` AND pointed its
	// `aria-labelledby` at an id that existed nowhere — a chart with no accessible name at all,
	// which is worse than the duplicate this function exists to prevent.
	//
	// So: take every id this subtree DEFINES, suffix those, and rewrite every reference to them.
	// Nothing here knows what an id looks like, so the next shape change cannot break it.
	//
	// `url(#…)` is now rewritten too, which fixes a defect that PREDATES the slide-scoped ids: the
	// clone carries the chart's `<defs>` gradients (`pie-wedge-…`, `gantt-fill-…`, `chart-spine-…`)
	// and duplicated all of them — 45 in the shipped player, invisible to axe because
	// `duplicate-id-aria` only sees ids used in ARIA, and harmless-by-luck because SVG's
	// first-def-wins rule happened to resolve both copies to identical gradients. That is precisely
	// the "correct by luck" this function's header objects to, and it is the same line to fix.
	//
	// An id DEFINED outside the clone (a document-level `<defs>`) is not in the set, so a reference
	// to it is left pointing where it always did.
	const defined = new Set();
	for (const m of html.matchAll(/\sid\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
		const id = m[1] ?? m[2];
		if (id) defined.add(id);
	}
	if (!defined.size) return html;
	const suffixed = (id) => `${id}-a`;
	const move = (id) => (defined.has(id) ? suffixed(id) : id);

	let out = html
		// 1. The DEFINITIONS. Quote-aware: an author's `id='x'` defines an id just as much as `id="x"`,
		//    and a definition we rename must be one we also collected above, or the reference passes
		//    below would move references to an id that never moved.
		.replace(/(\sid\s*=\s*)(["'])([^"']*)\2/g, (m, lead, q, id) => (defined.has(id) ? `${lead}${q}${suffixed(id)}${q}` : m))
		// 2. IDREF-LIST attributes — space-separated, so each token moves on its own.
		.replace(new RegExp(`\\b(${IDREF_LIST_ATTRS.join('|')})\\s*=\\s*(["'])([^"']*)\\2`, 'g'), (_m, attr, q, refs) =>
			`${attr}=${q}${refs.split(/\s+/).filter(Boolean).map(move).join(' ')}${q}`)
		// 3. SINGLE-IDREF attributes. `for=` names an id bare; `href` / `xlink:href` name it with `#`.
		.replace(new RegExp(`\\b(${SINGLE_IDREF_ATTRS.join('|')})\\s*=\\s*(["'])#([^"']*)\\2`, 'g'), (m, attr, q, id) =>
			(defined.has(id) ? `${attr}=${q}#${suffixed(id)}${q}` : m))
		.replace(/\b(for)\s*=\s*(["'])([^"']*)\2/g, (m, attr, q, id) => (defined.has(id) ? `${attr}=${q}${suffixed(id)}${q}` : m))
		// 4. CSS `url(#…)`, in all three spellings — driven by the ids we KNOW rather than by a pattern
		//    for what an id looks like. QUOTE-AWARE: `url('#g')` is legal CSS and DOMPurify keeps inline
		//    `style`, and the first cut matched only the bare form, so it renamed the gradient and left
		//    the reference pointing at the slide's copy (seen on a real `--player` export). Driving from
		//    `defined` also settles ids carrying regex metacharacters — `url(#a.b(c))` defeats any
		//    `[^)]+` pattern at the first paren, and an exact literal cannot be defeated at all.
		//    LONGEST FIRST, so an id that is a prefix of another cannot claim its reference.
		.replace(URL_REF, (m, q, id) => (defined.has(id) ? `url(${q ?? ''}#${suffixed(id)}${q ?? ''})` : m));
	for (const id of [...defined].sort((a, b) => b.length - a.length)) {
		if (!/[()[\]{}*+?.^$|\\]/.test(id)) continue; // the pattern above already handled it
		for (const q of ['', "'", '"']) out = out.split(`url(${q}#${id}${q})`).join(`url(${q}#${suffixed(id)}${q})`);
	}
	return out;
}

const MEDIA_VISUAL_SELECTOR = ':scope svg, :scope img, :scope .katex-display, :scope figure';

/**
 * The slide's visual: the first media node that is not an INLINE equation's glyph. KaTeX draws
 * some inline symbols (a √, a stretchy brace) as an `svg` inside `.katex`, and a prose sentence
 * holding `$\sqrt{n}$` then won over the display equation below it.
 */
function mediaVisualOf(stage) {
	const inlineMath = (el) => {
		const k = el.closest('.katex');
		return !!k && !k.closest('.katex-display');
	};
	return [...stage.querySelectorAll(MEDIA_VISUAL_SELECTOR)].find((el) => !inlineMath(el)) || null;
}

/**
 * The attributes a re-hosted DIAGRAM's `<figure>` carries, or '' for anything else.
 *
 * A wide Mermaid diagram used to shrink to fit the column however narrow it got: a
 * 1409x67 LR flowchart drew its 14px labels at 3.4px on a 390px phone. The hosts size a
 * diagram with the `<img>` contract (natural size, scaled DOWN to the column), which has no
 * floor. This writes one: the diagram never draws below DIAGRAM_FLOOR of its natural size,
 * and past that the figure scrolls sideways and the reader pans.
 *
 * The natural size is the svg's own viewBox, which every Mermaid family writes on both
 * render paths (see mermaid.css § THE RE-HOSTED FIGURE), so the kernel reads it straight
 * off the markup and no host has to measure anything. Three custom properties — natural
 * width, floor width, aspect ratio — and each host computes the width outright:
 *   width: clamp(floor, min(100%, 78vh * ratio), natural); aspect-ratio: ratio
 * That is the column, or the height cap, whichever binds first, never above natural size
 * and never below the floor. Computed rather than left to `width:auto` + `min-width`,
 * because WebKit resolves an auto-width svg against a min-* to the MIN: a 264x67 diagram
 * that fits drew at its 226px floor, measured on an iPhone 15 Pro profile. A ratio height
 * floor falls out of the same formula, so a tall diagram stops at the floor too.
 *
 * `tabindex="0"` for the reason the `<pre>` below carries it: a region that scrolls and
 * cannot take focus cannot be scrolled from the keyboard (axe `scrollable-region-focusable`).
 * The kernel cannot see the column, so every WIDE floored figure is focusable, exactly as
 * every `<pre>` is. A near-square one (no floor) and a tall one (a floor far narrower than
 * any column) never scroll sideways and get no tab stop.
 */
// 12/14: Lattice's Mermaid labels set at 14px, and 12px is the smallest the owner accepted
// as legible (2026-09-24). A ratio, not a pixel size, so a family that sets larger labels
// keeps its proportions.
const DIAGRAM_FLOOR = 12 / 14;
// The same 12px floor, exact: a baked diagram carries its natural width IN LABELS (`--mmd-labels-w`, written by
// stampNaturalSize from the font size Mermaid laid it out at), so 12 px a label is 12 x that. The ratio above assumed
// 14 px labels; since labels lay out at 17.9 px (#3981) it floored a slide-wide gantt at 987 px, past an 820 px
// tablet's column, where main fit it (checker, 2026-12-08). The ratio stays for an svg without the stamp.
const DIAGRAM_FLOOR_PX = 12;
// Only a LONG diagram gets the floor: at least 2:1 either way. Panning a flat LR flowchart
// reads it in order; panning a near-square pie shows a cut circle with its legend off-screen,
// which is worse than small labels (measured: a 547x450 pie, 2026-09-24). So a diagram
// between 1:2 and 2:1 keeps scaling to the column, gets floor 0, and takes no tab stop,
// because it can never scroll. A tall one's floor only lengthens the page.
const DIAGRAM_FLOOR_ASPECT = 2;
function diagramFigureAttrs(visual) {
	const svg = visual?.matches?.('svg[aria-roledescription]') ? visual : visual?.querySelector?.('svg[aria-roledescription]');
	const vb = (svg?.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
	if (vb.length !== 4 || !(vb[2] > 0) || !(vb[3] > 0)) return '';
	const r1 = (n) => Math.round(n * 10) / 10;
	const ratio = Math.round((vb[2] / vb[3]) * 1e4) / 1e4;
	const floored = ratio >= DIAGRAM_FLOOR_ASPECT || ratio <= 1 / DIAGRAM_FLOOR_ASPECT;
	const style = svg.getAttribute('style') || '';
	const stamp = style.indexOf('--mmd-labels-w:');
	const labelsW = stamp < 0 ? 0 : Number.parseFloat(style.slice(stamp + '--mmd-labels-w:'.length));
	const minW = floored ? r1(labelsW > 0 ? labelsW * DIAGRAM_FLOOR_PX : vb[2] * DIAGRAM_FLOOR) : 0;
	// Only a WIDE floored figure can scroll: a tall one's floor is far narrower than any
	// column, so a tab stop there would be a keyboard stop that does nothing.
	const scrolls = ratio >= DIAGRAM_FLOOR_ASPECT;
	return `${scrolls ? ' tabindex="0"' : ''} style="--lp-fig-w:${r1(vb[2])}px;--lp-fig-min-w:${minW}px;--lp-fig-ratio:${ratio}"`;
}

/**
 * The chart's AUTHORED caption, if it has one: the visible `.chart-caption` outside the re-hosted
 * `body`. `liftChartCaption` re-homes a chart's trailing paragraph there, a SIBLING of
 * `.chart-body`, so a figure that re-hosts the body alone drops it.
 */
function authoredCaptionOf(stage, body = null) {
	return [...stage.querySelectorAll('.chart-caption')].find((el) => !body?.contains(el) && !el.closest(SKIP_SELECTOR) && !el.closest(HIDDEN_SELECTOR) && el.textContent.trim()) || null;
}

/**
 * Every re-hosted figure's `<figcaption>`, from ONE rule: the author's caption when the slide has
 * one, else the heading. All three figure kinds (svg media, spatial, flow) used to pick their own,
 * and two of them captioned with the heading already printed as the h2 above while the author's
 * caveat line vanished. The caption keeps its inline markup — the engine's already-sanitized
 * innerHTML, the same trust the stats labels rely on — and the heading, plain text, is escaped.
 */
function figcaptionFor(authored, heading) {
	if (authored) return `<figcaption>${authored.innerHTML.trim()}</figcaption>`;
	return heading ? `<figcaption>${esc(heading)}</figcaption>` : '';
}

/** chart/diagram/imagery/math: re-host the visual as a captioned <figure>. */
function projectMedia(stage, heading, component, authored = null) {
	const visual = mediaVisualOf(stage);
	if (!visual) return null;
	const node = reidClone(visual.tagName === 'FIGURE' ? visual.innerHTML : visual.outerHTML);
	const cap = figcaptionFor(authored, heading);
	// Restore the chart token scope (see CHART_TOKEN_COMPONENTS) so the re-hosted SVG's
	// custom-property colors resolve outside `section.chart-frame`. Charts / diagram (mermaid,
	// now colored in-figure via the `:is(section, figure)` guard in mermaid.css) / math / images
	// all break out via the breakout grid in player-core.
	const cls = CHART_TOKEN_COMPONENTS.has(component) ? 'lp-figure chart-frame' : 'lp-figure';
	const diagram = diagramFigureAttrs(visual);
	return `<figure class="${cls}${diagram ? ' lp-diagram' : ''}"${diagram}>${node}${cap}</figure>`;
}

/**
 * Every other media slide: its prose in slide order, with the visual re-hosted as a figure where
 * it stood. The media branch used to re-host ONLY the visual, so everything the author wrote around
 * it never reached the article while narration read all of it: an image's lead paragraph, a
 * chart's `.chart-caption`, a math slide's variable legend and its second equation, a state
 * chart's note (followup 2350-p2).
 *
 * The visual's HOST is the block it stands in — a chart's `.chart-body`, the `<p>` an image or a
 * display equation is wrapped in — and that block becomes the figure. The prose walk skips what
 * narration skips (aria-hidden decoration), so the article gains the words the voice already
 * says, and no chart legend narration was told to ignore. It re-hosts no second picture: a stray
 * `svg`/`img` elsewhere in the stage is left out rather than guessed at.
 *
 * The figure's caption is the slide's own caption when it has one. It used to repeat the
 * heading printed just above it, while the caption the author wrote was dropped.
 */
function projectMediaSlide(stage, heading, component, eyebrow) {
	const visual = mediaVisualOf(stage);
	if (!visual) return null;
	// `.chart-body` FIRST: a small-multiples chart nests one `figure` per mini inside it, and the
	// nearest-block rule made the first mini the host and emitted the rest as raw figures.
	const found = visual.closest('.chart-body') || visual.closest('p, figure');
	const host = found && found !== stage && stage.contains(found) ? found : visual;
	const caption = authoredCaptionOf(stage);
	const figure = projectMedia(stage, heading, component, caption);
	const skip = `${SKIP_SELECTOR}, ${HIDDEN_SELECTOR}, annotation`;
	return projectGeneric(stage, eyebrow, skip, { host, figure, caption });
}

/**
 * collage: the prose in slide order, then EVERY photo as its own figure.
 *
 * The media branch (`projectMediaSlide`) re-hosts the first picture and leaves any other
 * `img` out "rather than guessed at", which is right for one visual and wrong for a collage,
 * where the photos ARE the slide. The packed grid is built from `section.collage` CSS the
 * article does not carry, so the photos go out as plain image figures in written order, which
 * the article's existing `.lp-figure` styling already lays out. The alt text rides on each
 * `<img>`, which is how a screen reader reaches it.
 */
function projectCollage(stage, eyebrow) {
	const prose = projectGeneric(stage, eyebrow, `${SKIP_SELECTOR}, .collage-fit`);
	const figures = [...stage.querySelectorAll('.collage-list > li > img')]
		.filter((img) => !img.closest(HIDDEN_SELECTOR))
		.map((img) => `<figure class="lp-figure">${reidClone(img.outerHTML)}</figure>`);
	return [prose, ...figures].filter((part) => part?.trim()).join('\n') || null;
}

/**
 * video: the card's prose, then the video as a link card in the prose column. `video` builds its
 * own card, so the lead sentence the author wrote under the heading (`.video-lead > p` in
 * `companion`, a paragraph beside `.video-head` by default) sits in the same stage as the poster.
 * The generic walk collects that prose with the embed skipped; the eyebrow is dropped by the walk
 * because it is already the kicker.
 *
 * The embed is NOT re-hosted as a figure. Its poster is an `<a>` whose picture is an inline
 * `background-image` (there is no `<img>`), and everything that sizes it is scoped to
 * `section.video`, so in the article it collapsed to a bare "Watch on YouTube" link sitting left
 * of the column in a breakout-width figure, with a caption repeating the heading centered under
 * it (followup 2350-p3). The card rebuilds it from what the embed carries — the link, the
 * provider label, the poster, the author's own `caption` — and styles it as `.lp-video` in each
 * article host. The QR tile is left out: the article's link is live.
 *
 * The poster is a CSS background on a tile, the way the slide draws it, never an `<img>`. The
 * self-contained player bakes only local `file://` assets and its CSP is `img-src data:`
 * (lib/core/subresource-csp.mjs: a deck must not beacon on open), so a remote poster is blocked
 * there. A blocked `<img>` painted a broken-image icon in the card; a blocked background leaves a
 * dark 16:9 tile with the play mark on it — the same fallback the slide itself shows.
 */
function projectVideo(stage, eyebrow) {
	const prose = projectGeneric(stage, eyebrow, `${SKIP_SELECTOR}, .video-embed`);
	return [prose, videoCard(stage)].filter((part) => part?.trim()).join('\n') || null;
}

function videoCard(stage) {
	// Only the video plugin's own figure, and never one inside a plugin's drawing: that is hostile text, whatever classes it wears
	// (engineering/decisions/2026-10-16-media-plugins.md § 4.5, rule 3).
	const embed = [...stage.querySelectorAll('figure.video-embed[data-lattice-media="video"]')].find((f) => !f.closest('[data-lattice-plugin]'));
	const a = embed?.querySelector('a[href]');
	if (!a) return '';
	const href = safeHref(a.getAttribute('href'));
	if (!href) return '';
	const label = a.querySelector('.video-provider')?.textContent.trim() || 'Watch the video';
	const poster = safePosterUrl(posterInStyle(a.getAttribute('style')));
	// Written back inside `url('…')`, so a character that could close the string or the call
	// drops the poster rather than being escaped into CSS. The transform's `safeUrl` already strips
	// them; this holds for a hand-authored embed too.
	const cssSafe = poster && !/['"()\\<>\s]/.test(poster);
	const play = '<span class="lp-video-play" aria-hidden="true"></span>';
	const lead = cssSafe
		? `<span class="lp-video-thumb" style="background-image:url('${attr(poster)}')" aria-hidden="true">${play}</span>`
		: play;
	// The record's title, from the attribute the plugin stamped (never the visible caption, which `show=` may have hidden).
	const cap = (embed.getAttribute('data-lattice-title') || '').trim();
	return (
		`<figure class="lp-video"><a class="lp-video-link" href="${attr(href)}" target="_blank" rel="noreferrer noopener">` +
		`${lead}<span class="lp-video-label">${esc(label)}</span></a>` +
		`${cap ? `<figcaption>${esc(cap)}</figcaption>` : ''}</figure>`
	);
}

/**
 * SPATIAL-BOUNDED chart (word-cloud): re-host the WHOLE `.chart-body` (not the bare svg) into a
 * `.lp-spatial` figure. That figure (styled by `rehostContainerCss` in player-core) is an
 * inline-size container as wide as the article column, and the cloud's one viewBox SVG fills its
 * width and takes its height from the viewBox, so the figure is exactly as tall as the cloud plus
 * its caption. `chart-frame` + the component
 * class restore the color scope (the component CSS is `figure`-broadened). Returns null if the
 * stage has no `.chart-body` (defensive — a word-cloud always has one); the caller then falls
 * through to the generic clone and, failing that, the honest placeholder.
 *
 * Known gap: a word-cloud slide the author explicitly marked `.dark` gets a vivid-ink palette
 * override (`section.dark.word-cloud`) that a plain-selector broadening can't carry to the
 * figure; the re-host falls back to the (still legible) pastel inks. Niche; a real fix keys on
 * the article's own dark mechanism (`data-lp-scheme=dark`) rather than a `.dark` selector. Tracked.
 */
function projectSpatial(stage, heading, component) {
	const bodyEl = stage.querySelector(':scope .chart-body') || stage.querySelector('.chart-body');
	if (!bodyEl) return null;
	const cap = figcaptionFor(authoredCaptionOf(stage, bodyEl), heading);
	// `component` is a CSS class token (SPATIAL_BOUNDED_COMPONENTS, e.g. "word-cloud"), but it
	// derives from a slide `class`/`data-class` attribute, so whitelist it to `[a-z0-9-]` before
	// it enters the `class="…"` attribute — `esc()` escapes <&> but NOT `"`, so a stray quote could
	// otherwise break out of the attribute (CodeQL: incomplete HTML attribute sanitization).
	const cls = String(component).replace(/[^a-z0-9-]/gi, '');
	return `<figure class="lp-figure lp-spatial chart-frame ${cls}">${reidClone(bodyEl.outerHTML)}${cap}</figure>`;
}

// The author's per-slide COLOR-SCHEME modifiers. Read·Article owns its own scheme
// (`data-lp-scheme` + `light-dark()` tokens), so a slide the author hard-marked `.dark`
// must NOT drag a dark-tuned chart treatment (e.g. kanban's `.tinted.dark`) into a LIGHT
// article — the re-host should follow the article. These are dropped from the carried
// class list; every other modifier (chart variants like `status`/`swimlane`/`tinted`) is kept.
const SCHEME_MODIFIERS = new Set(['dark', 'light']);

/**
 * The slide's authored class tokens, each whitelisted to `[a-z0-9-]` before entering the
 * figure's `class="…"` attribute (same reason as projectSpatial — `esc()` doesn't escape
 * the double-quote, CodeQL). Carries the component AND its variant modifiers (e.g. roadmap
 * `status`, `swimlane`) so the broadened `:is(section.<comp>, figure.<comp>).<mod>` variant
 * CSS resolves in the re-host, but drops the color-scheme modifiers (see SCHEME_MODIFIERS)
 * so the article's own scheme wins. Reads `data-class` (what the author wrote) then `class`.
 */
function classTokens(section) {
	const dc = section.getAttribute('data-class') || section.getAttribute('class') || '';
	return dc
		.split(/\s+/)
		.map((t) => t.replace(/[^a-z0-9-]/gi, ''))
		.filter((t) => t && !SCHEME_MODIFIERS.has(t))
		.join(' ');
}

/**
 * FLOW-HEIGHT chart (roadmap / progress / kanban / gantt / timeline-list): re-host the WHOLE
 * `.chart-body` into a `.lp-chart` figure — a WIDTH container (`container-type: inline-size`,
 * `height: auto`, styled in player-core), which re-establishes the `cqi` context the layout
 * needs while letting height flow with the content (these layouts have no `cqh`/`cqb`, so a
 * definite height isn't required — unlike the aspect-locked word cloud). `chart-frame` + the
 * authored class list restore the color tokens + variant modifiers (each component's CSS is
 * `figure`-broadened). Returns null if the stage has no `.chart-body` (the caller then falls
 * through to the generic clone).
 */
function projectFlow(stage, section, heading) {
	const bodyEl = stage.querySelector(':scope .chart-body') || stage.querySelector('.chart-body');
	if (!bodyEl) return null;
	// The AUTHORED caption wins over the heading (`figcaptionFor`): the heading is already the
	// h2 above, and matrix-grid's one caveat line ("Illustrative — placements vary by company")
	// used to vanish from the article.
	const cap = figcaptionFor(authoredCaptionOf(stage, bodyEl), heading);
	return `<figure class="lp-figure lp-chart chart-frame ${classTokens(section)}">${reidClone(bodyEl.outerHTML)}${cap}</figure>`;
}

/** statement `quote`: blockquote + an attribution line as <cite>. */
function projectQuote(stage) {
	const bq = [...stage.querySelectorAll(':scope > blockquote, blockquote')].find((el) => !el.closest('.cell-coda'));
	if (!bq) return null;
	const attrib = [...stage.querySelectorAll(':scope > p')].map((p) => p.textContent.trim()).find((t) => /^[—–-]/.test(t));
	return `${bq.outerHTML}${attrib ? `<cite class="lp-cite">${esc(attrib.replace(/^[—–-]\s*/, ''))}</cite>` : ''}`;
}

/**
 * Generic: collect the stage's TOP-MOST content blocks wherever they live —
 * descending THROUGH layout wrapper divs (`.panel-right`, `.code-cols`, …) so
 * components that nest their body (split-panel, compare-code) aren't projected to
 * an empty heading. `querySelectorAll` (not `:scope >`) reaches nested blocks; the
 * `emitted.contains` dedup keeps only the outermost of each, so list/table NESTING
 * is preserved once (a container precedes its descendants in document order).
 */
function projectGeneric(stage, eyebrow, skip = SKIP_SELECTOR, media = null) {
	const blocks = [...stage.querySelectorAll('p, ul, ol, blockquote, pre, table, dl, figure, svg, img, h3, h4')];
	const out = [];
	const emitted = [];
	// `media` (projectMediaSlide): emit `media.figure` in place of `media.host`, at its position in
	// the walk, and read no other picture or the caption the figure already carries.
	let placed = !media;
	const place = () => {
		if (!placed) out.push(media.figure);
		placed = true;
	};
	for (const el of blocks) {
		if (media) {
			if (el === media.host || media.host.contains(el)) {
				place();
				continue;
			}
			if (media.host.compareDocumentPosition(el) & 0x04) place(); // el FOLLOWS the host
			// No second picture: a bare svg/img, or a figure holding one, stays on the slide.
			if (el === media.caption || /^(svg|img)$/i.test(el.tagName) || (el.tagName === 'FIGURE' && el.querySelector('svg, img'))) continue;
		}
		if (el.closest(skip)) continue;
		if (emitted.some((e) => e.contains(el))) continue;
		// A PLUGIN's drawing is copied whole, root and all, the first time the walk reaches a block inside it: lifting its
		// <ul> or <p> alone dropped the `[data-lattice-plugin]` root, so the article held the plugin's text as if the author
		// had written it, and the address rule (spec/LPM.md §10) could no longer tell the two apart (PR #3110's attack spec,
		// Share → Webpage). The reading hosts contain the root's paint as a slide does (base.modifiers.css, ReadArticle.tsx).
		// Decisions, each deliberate (the checker on f11014c):
		//   · an INLINE span (`span[data-lattice-plugin]`) rides with the author's block that holds it, never as a block of
		//     its own: a heading or a card's <strong> holding a span with an <svg> emitted the span twice;
		//   · the OUTERMOST block root is copied once, so a root nested in another is not copied twice;
		//   · the copy drops the base chrome list (`SKIP_SELECTOR`: chrome, asides, script, style) on every slide, and
		//     NOT `[aria-hidden]`, even where a media slide's walk skips it: a plugin that marks its decorative <svg> hidden
		//     keeps its picture;
		//   · a plugin paragraph that happens to equal the eyebrow is KEPT: it is the plugin's text, not the author's kicker.
		if (el.closest('span[data-lattice-plugin]')) continue;
		let plugin = el.closest('div[data-lattice-plugin]');
		for (let up = plugin?.parentElement?.closest('div[data-lattice-plugin]'); up && stage.contains(up); up = up.parentElement?.closest('div[data-lattice-plugin]')) plugin = up;
		if (plugin && stage.contains(plugin) && plugin !== stage) {
			emitted.push(plugin);
			const copy = plugin.cloneNode(true);
			// SKIP_SELECTOR, not `skip`: a media slide's walk adds the hidden selector, and a plugin's aria-hidden drawing stays.
			for (const dropped of copy.querySelectorAll(SKIP_SELECTOR)) dropped.remove();
			out.push(reidClone(copy.outerHTML));
			continue;
		}
		const isVisual = /^(svg|img)$/i.test(el.tagName);
		const txt = el.textContent.trim();
		if (!txt && !isVisual) continue;
		// Drop a leading eyebrow paragraph we already lift as the kicker.
		if (el.tagName === 'P' && eyebrow && txt === eyebrow) continue;
		emitted.push(el);
		if (isVisual) {
			const diagram = diagramFigureAttrs(el);
			out.push(`<figure class="lp-figure${diagram ? ' lp-diagram' : ''}"${diagram}>${reidClone(el.outerHTML)}</figure>`);
			continue;
		}
		// A `<pre>` reaches the article as a SCROLLABLE region — all three hosts set
		// `overflow:auto` on it (`#lp-article pre`, `#lat-read pre`, `.st-read-article pre`)
		// so a long code line scrolls sideways instead of breaking the column. A region that
		// scrolls and cannot be focused cannot be scrolled from the keyboard at all, which is
		// axe's `scrollable-region-focusable` (serious) and a real defect rather than a rule
		// being fussy: the content is simply unreachable without a pointer.
		//
		// Fixed HERE, in the kernel, because the markup is the shared thing and the defect is
		// on all three surfaces — axe only ever saw it on the `--read` document, because that
		// is the one where the article is visible at load. The player's article ships
		// `hidden`, so its identical `<pre>` was invisible to the same gate.
		//
		// On a CLONE. The caller's nodes are its own; the emulator and the Studio hand over
		// throwaway parses, but the player hands over live DOM, and a projection that mutates
		// its input would be writing an attribute onto the slide a reader is looking at.
		if (el.tagName === 'PRE') {
			const focusable = el.cloneNode(true);
			focusable.setAttribute('tabindex', '0');
			out.push(focusable.outerHTML);
			continue;
		}
		// A figure nested in a quote, a list or a table is a CLONE too: re-id it, or every id in it exists twice
		// in the document (the slide's copy and this one). A no-op for a block with no `<svg>`.
		out.push(reidClone(el.outerHTML));
	}
	if (media) place();
	return out.join('\n');
}

/**
 * The words a visual already says about itself, or null.
 *
 * A component that cannot be re-hosted as a picture is not therefore contentless: several
 * of them author a full sentence for the accessibility tree and then the article throws it
 * away. `state-chart` builds one in its own transform (`stateChartDesc`) — "States — 1.
 * Draft (start); 2. In Review; 3. Published (end). Transitions — on submit, Draft to In
 * Review; …" — which is exactly the content a summarizer was being denied.
 *
 * THREE CHANNELS, and they are read off the SECTION, not the stage. The author's `describe:`
 * pragma is injected just inside `<section>`, OUTSIDE `.cell-stage` — so a `stage`-scoped
 * query could never find it and that channel was dead on arrival. Document order then gives
 * the priority for free: the author's element precedes the stage, so an authored description
 * wins over a component's own.
 *
 *   1. `.lattice-description` — the author's `describe:` pragma.
 *   2. `[data-lattice-desc]` — a COMPONENT's own text alternative. A general hook rather than
 *      a list of component class names, so the kernel does not need editing every time one
 *      learns to describe itself. `journey` is the first (`journeyDesc`).
 *   3. `svg desc` — a component that hangs its description on its SVG, which is what
 *      `state-chart` and the keyed charts already do.
 *
 * All three are prose somebody wrote on purpose. Nothing is synthesized here — a component
 * that describes itself nowhere gets the note alone, because inventing a description is
 * worse than admitting there isn't one.
 *
 * NOT the generic block walk, and this was measured before it was ruled out. A `journey`
 * or `state-chart` stage holds its content in `<ol>`s of adjacent spans, so
 * `projectGeneric` over one yields "PprospectSsalesUuserOonboarding" and
 * "1Draft2In Review3Published" — the index welded to its label, six blocks of it. That is
 * the "raw component lists are noise" this placeholder was written to avoid, and it is
 * still true.
 */
function describedText(section) {
	const written = section.querySelector('.lattice-description, [data-lattice-desc]');
	const raw = written?.textContent?.trim() || section.querySelector('svg desc')?.textContent?.trim() || '';
	const text = raw.replace(/\s+/g, ' ').trim();
	return text.length > 1 ? text : null;
}

/**
 * The description, but ONCE PER SPLIT RUN.
 *
 * Autosplit turns one slide into N rendered sections, each carrying a full copy of the
 * component — so each one describes itself identically, and the article printed the same
 * paragraph N times in a row. Measured on `examples/portrait-journey.md`: NINE `Actors — …`
 * paragraphs, three distinct sentences in three consecutive copies each. `split-structure.md`
 * and `chart-family-coverage.md` show the same shape.
 *
 * Keyed on `data-split-run` + the text, not on `data-split-role`, and the difference matters:
 * a journey's run has a `content` COVER page and the boards are the `body` pages, so
 * suppressing every `body` would drop the description entirely for that deck. Keying on the
 * run means the first page that actually has something to say gets it, and the rest of the
 * same run stay quiet. A section with no run is its own run, so an unsplit deck is unaffected.
 */
function takeDescription(section, seen) {
	const text = describedText(section);
	if (!text || !seen) return text;
	const key = `${section.getAttribute('data-split-run') || ''}\u0000${text}`;
	if (seen.has(key)) return null;
	seen.add(key);
	return text;
}

/**
 * Honest fallback when a component reduces to NO prose (a pure visual layout with no
 * SVG/img — gantt, kanban): the visual's own description where it has one, plus a
 * captioned note, never an empty heading.
 *
 * THE NOTE NAMES NO VIEW. It used to read "best seen in the Present or Read · Slides
 * view", which is true in the player and false in a `--read` export — that document has
 * neither view, and the slide stack it points at was deliberately removed. A placeholder
 * that sends a reader somewhere the artifact does not go is worse than one that just says
 * what the slide is.
 *
 * The description is emitted as a real `<p>` OUTSIDE the figure, not inside the note: the
 * whole point is that an extractor counts it. Readability's candidates are `p`, `pre` and
 * `article`, each needing ≥140 characters — a sentence buried in a figure caption is not
 * one.
 */
function projectPlaceholder(section, component, heading, seen) {
	const described = takeDescription(section, seen);
	// ASSERTS NOTHING ABOUT WHAT THE SLIDE HOLDS. This is also the generic-produced-nothing
	// fallback (see the caller), so it fires for components that are not diagrams at all —
	// measured on `examples/split-structure.md`, four `content` slides and two `list-criteria`
	// slides (that component has since folded into `list takeaway`). "the diagram itself is on the slide" was false on all six. It previously named
	// the Present and Read · Slides views, which a `--read` export does not have; the lesson
	// both times is that this sentence is read in more places than the one it was written for.
	const note = `<figure class="lp-figure lp-figure-note"><p class="lp-visual-note">This slide's <code>${esc(component)}</code> is a visual layout — it is laid out on the slide itself.</p>${heading ? `<figcaption>${esc(heading)}</figcaption>` : ''}</figure>`;
	return described ? `<p>${esc(described)}</p>\n${note}` : note;
}

/**
 * A placeholder chart's own caption, as prose after the placeholder card. `journey` and
 * `state-chart` cannot re-host their visual, so the placeholder stands in for it, and the
 * `.chart-caption` the author wrote under the chart used to go with it while narration still read
 * it. Visible captions only: what the a11y tree hides, the article does not print.
 */
function chartCaptions(stage) {
	return [...stage.querySelectorAll('.chart-caption')]
		.filter((el) => !el.closest(HIDDEN_SELECTOR) && el.textContent.trim())
		.map((el) => `<p>${esc(el.textContent.trim())}</p>`)
		.join('\n');
}

/**
 * A chart's visible leads, as prose, in slide order: its lead paragraphs (`.chart-lead`) and its
 * lead BLOCKS (`.chart-lead-block` — a code block, blockquote, table or raw HTML the author wrote
 * before the figure). A block goes through the same walk as any stage (`projectGeneric`), so a
 * code block stays a focusable `<pre>` and a table stays a table; one that walk finds nothing in
 * (a raw `<div>` of bare text) falls back to its text. Without the blocks, a flow chart's article
 * dropped them while the slide showed them.
 */
function chartLeads(stage) {
	return [...stage.querySelectorAll('.chart-lead, .chart-lead-block')]
		.filter((el) => !el.closest(HIDDEN_SELECTOR) && el.textContent.trim())
		.map((el) => (el.classList.contains('chart-lead-block')
			? projectGeneric(el, null) || `<p>${esc(el.textContent.trim())}</p>`
			: `<p>${esc(el.textContent.trim())}</p>`))
		.join('\n');
}

/** A re-hosted figure with the chart's leads ahead of it; null stays null (the caller falls through). */
function withLeads(stage, figure) {
	if (!figure) return figure;
	const leads = chartLeads(stage);
	return leads ? `${leads}\n${figure}` : figure;
}

function esc(s) {
	return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** `esc` for an attribute value: quotes too, so a value cannot close the attribute it sits in. */
function attr(s) {
	return esc(s).replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// Placeholders for a span inside a declaration whose spans are blanked out (`posterInStyle`).
/** `css` with each comment one space, read by the CSS tokenizer (an unclosed comment runs to the end, as CSS reads it). */
function withoutComments(css) {
	let out = '';
	eachCssToken(css, (type, a, b) => {
		out += type === 'comment' ? ' ' : css.slice(a, b);
	});
	return out;
}

const URL_SLOT = '\u0001';
const STRING_SLOT = '\u0002';
const IMAGE_FUNCTION = /^(?:-webkit-|-moz-)?(?:(?:repeating-)?(?:linear|radial|conic)-gradient|image-set|cross-fade|image|element|paint)\(/i;

/** Is a `background-image` value (spans replaced by the slots above) a comma list of images? A `var()` anywhere passes, as in the browser at parse time. */
function isImageList(value) {
	if (/\bvar\(/i.test(value)) return true;
	const items = [];
	let depth = 0;
	let item = '';
	for (const c of value) {
		if (c === '(') depth++;
		else if (c === ')') depth--;
		if (depth < 0) return false;
		if (c === ',' && depth === 0) {
			items.push(item);
			item = '';
		} else item += c;
	}
	// A function left open at the end is accepted: the browser closes it at the end of input.
	items.push(item);
	return items.every((it) => {
		const t = it.trim();
		return t === URL_SLOT || /^none$/i.test(t) || IMAGE_FUNCTION.test(t);
	});
}

/**
 * The picture an inline style paints as the element's background: the first `url(…)` of the LAST
 * `background-image` or `background` declaration, which is the one the browser applies, or ''.
 *
 * The CSS is read by `cssRefSpans` (css-ref-reader.js, Segno R4), the reader the export and the
 * scanner use, so a `url(` is found the way the browser tokenizes it: an escaped `u\72l(`, an
 * uppercase `URL(`, a comment between the colon and the call, a `;` or `)` inside a quoted address.
 * Here only the declarations are split: a `;` outside every span, comment and `(` block ends one.
 * A property name is read with its escapes decoded, and `!important` beats a later declaration, as
 * in the cascade. A declaration the browser drops is skipped where that is cheap to tell: an empty
 * value, a bad url token, a `background-image` value that is not a list of images. The `background`
 * shorthand's grammar is not checked, so an invalid shorthand may still give a poster. An unclosed
 * `url("…"` at the end of the style is a string span to `cssRefSpans`, so it gives none, though the
 * browser closes and paints it.
 * `safePosterUrl` and the card's `cssSafe` check still decide what may be written back.
 * (It replaced `/background-image\s*:\s*url\((['"]?)(.*?)\1\)/i`, which took the first declaration
 * and missed every spelling above; test/unit/transformers/prose-projection-poster.test.js.)
 */
export function posterInStyle(style) {
	const s = String(style ?? '');
	if (!s) return '';
	const spans = cssRefSpans(s).filter((sp) => !sp.selector);
	let poster = '';
	let important = false;
	let from = 0;
	let depth = 0;
	let k = 0;
	let first = 0; // the first span of the declaration being read: spans come in source order
	const declaration = (to) => {
		let last = first;
		while (last < spans.length && spans[last].to <= to) last++;
		const inside = spans.slice(first, last);
		first = last;
		// The declaration with every span blanked out, so a `:` or `!` inside an address is not read.
		let bare = '';
		for (let i = from, j = 0; i < to; i++) {
			if (j < inside.length && i === inside[j].from) {
				bare += inside[j].kind === 'url' ? URL_SLOT : STRING_SLOT;
				i = inside[j++].to - 1;
			} else bare += s[i];
		}
		// Comments out, each one space. Every string and address is a slot by now, so a token read is exact.
		bare = withoutComments(bare);
		const colon = bare.indexOf(':');
		if (colon < 0) return;
		// A property name may be spelled with escapes (`backgr\6f und-image`), and the browser decodes them.
		let prop = '';
		const raw = bare.slice(0, colon).trim();
		for (let i = 0; i < raw.length; i++) {
			if (raw[i] !== '\\') prop += raw[i];
			else {
				const [d, next] = cssEscape(raw, i);
				prop += d;
				i = next - 1;
			}
		}
		prop = prop.toLowerCase();
		if (prop !== 'background-image' && prop !== 'background') return;
		// A declaration the browser drops: an empty value, a bad url token in either property, or a `background-image`
		// value that is not a list of images. (The shorthand's grammar is not checked.)
		if (!bare.slice(colon + 1).replace(/!\s*important\s*$/i, '').trim()) return;
		if (inside.some((sp) => sp.kind === 'url' && !isValidUrlToken(s.slice(sp.from, sp.to)))) return;
		if (prop === 'background-image' && !isImageList(bare.slice(colon + 1).replace(/!\s*important\s*$/i, ''))) return;
		// `!important` wins over a later declaration that lacks it, as in the browser's cascade.
		const isImportant = /!\s*important\s*$/i.test(bare.slice(colon + 1));
		if (important && !isImportant) return;
		important = isImportant;
		poster = inside.find((sp) => sp.kind === 'url')?.value ?? '';
	};
	for (let i = 0; i < s.length; i++) {
		while (k < spans.length && spans[k].to <= i) k++;
		if (k < spans.length && spans[k].from <= i) {
			i = spans[k].to - 1;
			continue;
		}
		const c = s[i];
		if (c === '\\') i++;
		else if (c === '/' && s[i + 1] === '*') {
			const close = s.indexOf('*/', i + 2);
			i = close < 0 ? s.length : close + 1;
		} else if (c === '(') depth++;
		else if (c === ')') depth = Math.max(0, depth - 1);
		else if (c === ';' && depth === 0) {
			declaration(i);
			from = i + 1;
		}
	}
	declaration(s.length);
	return poster;
}

/**
 * A poster address the card may paint: a web or relative URL, as `safeHref` allows, or an image
 * the export already embedded as a `data:image/…` URI. A self-contained player bakes every poster
 * it can into the file (lib/export/inline-url-media.mjs, and the CLI's `file://` inliner), and
 * `safeHref` alone dropped each baked one, so the card lost the picture the slide showed.
 */
function safePosterUrl(u) {
	const t = String(u ?? '').trim();
	return /^data:image\/[a-z0-9.+-]+[;,]/i.test(t) ? t : safeHref(t);
}

/**
 * A URL the projection may write into an `href` / `src` it BUILT (the video card), or ''. Only
 * http(s) or a scheme-less (relative) reference: the section was sanitized, but this string is
 * lifted out of an inline style, which the sanitizer does not read as a URL.
 */
function safeHref(u) {
	const t = String(u ?? '').trim();
	if (!t) return '';
	// Read the scheme the way the URL parser does, which drops tabs, newlines and control characters
	// first — `java\tscript:` IS `javascript:`. The URL itself is returned untouched.
	const bare = [...t].filter((c) => c.charCodeAt(0) > 0x20 && c.charCodeAt(0) !== 0x7f).join('');
	const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(bare);
	return !scheme || /^https?$/i.test(scheme[1]) ? t : '';
}

/**
 * A plugin's PLACEHOLDER (lib/packages/code-door-fence.mjs `fencePlaceholder` / `inlinePlaceholder`: the Studio draws
 * one where a plugin the deck does not list would have drawn) is a picture of "a plugin goes here", painted by slide
 * CSS the article does not carry. Read as prose it ran its name and its caption together ("gantt-pluginPlugin
 * block…", followups.d/2651-p1). The article AND the narration say it in a sentence instead, as the article does for a
 * visual layout (`lp-figure-note`); an inline chip, which stands for a word, becomes the plugin's name, so a chip in a
 * heading names the plugin in the table of contents and in the spoken title alike. On a CLONE, and only when the slide
 * holds one: the player hands over live slides.
 */
function withPlaceholderNotes(section) {
	if (!section.querySelector?.('[data-lattice-plugin-off]')) return section;
	const clone = section.cloneNode(true);
	const doc = clone.ownerDocument;
	for (const el of [...clone.querySelectorAll('[data-lattice-plugin-off]')]) {
		const name = el.getAttribute('data-lattice-plugin-off') || 'plugin';
		const inline = el.localName === 'span';
		const note = doc.createElement(inline ? 'span' : 'p');
		note.setAttribute('class', 'lp-visual-note');
		// A block stands in the article's note figure, as a visual layout's note does (`lp-figure-note`): both hosts style
		// it, and a bare note paragraph took the note's `margin: 0` with none of the box around it (the checker).
		let replacement = note;
		if (!inline) {
			replacement = doc.createElement('figure');
			replacement.setAttribute('class', 'lp-figure lp-figure-note');
			replacement.append(note);
		}
		const code = doc.createElement('code');
		code.textContent = name;
		// The placeholder's two states (code-door-fence.mjs `fencePlaceholder` `reason`): the deck does not list the
		// plugin, or it lists it and this browser has not approved its code.
		const missing = el.getAttribute('data-reason') === 'unapproved' ? ' draws here once its code is approved in this browser.' : " draws here once this deck's plugins:\u00a0list names it.";
		note.append(inline ? '' : 'The plugin ', code, inline ? '' : missing);
		el.replaceWith(replacement);
	}
	return clone;
}

/**
 * Project an array of slide `<section>` elements into a Typora-style article.
 *
 * @param {Element[]} sections  sanitized `<section data-lattice-slide>` nodes
 * @returns {{ articleHtml: string, toc: Array<{id:string,level:number,text:string}> }}
 */
export function projectDeckToProse(sections) {
	const toc = [];
	const parts = [];
	// See `takeDescription`: one description per split run, not one per rendered page.
	const describedRuns = new Set();
	const handoutRuns = new Set();
	sections.forEach((slide, idx) => {
		const section = withPlaceholderNotes(slide);
		const component = componentOf(section);
		const { text: heading, level } = headingOf(section, component);
		const eyebrow = eyebrowOf(section);
		const stage = stageOf(section);
		const id = `lp-sec-${idx}`;
		const headingText = heading || `Slide ${idx + 1}`;
		toc.push({ id, level, text: headingText });

		if (eyebrow && eyebrow !== heading) parts.push(`<p class="lp-kicker">${esc(eyebrow)}</p>`);
		parts.push(`<h${level} id="${id}">${esc(headingText)}</h${level}>`);
		const subtitle = subtitleOf(section);
		if (subtitle && subtitle !== heading && subtitle !== eyebrow) parts.push(`<p class="lp-subtitle">${esc(subtitle)}</p>`);

		// A PANES slide (lib/core/panes.js) holds two components, each in its own `<lat-pane>`
		// with the component's class and its own stage. Each pane projects as the slide it would
		// be alone, so a chart pane takes the chart path and its figure carries `chart-frame`
		// (a bare re-host drew black bars at the SVG's own type size); what the host keeps
		// outside the panes — its Key Insight, a note — follows, read by the generic walk.
		const panes = [...stage.querySelectorAll('lat-pane')].filter((p) => !p.parentElement?.closest('lat-pane'));
		if (panes.length) {
			// In DOM order: what the host keeps ABOVE the panes (an intro the carve left on the host),
			// the panes, then what it keeps below them. The two host halves are read from clones cut
			// at the panes' row, so each is the generic walk over exactly its side.
			// A pane with a head sits in a `.lat-pane-cell` with it (lib/core/panes.js `embed`), so
			// the row is the `.lat-panes` element either way.
			const row = panes[0].closest('.lat-panes') || panes[0].parentElement;
			const half = (keepBefore) => {
				const clone = stage.cloneNode(true);
				const at = clone.querySelector('.lat-panes') || clone.querySelector('lat-pane')?.parentElement;
				if (!at?.parentNode) return '';
				let el = at;
				while (el && el !== clone) {
					const sib = keepBefore ? 'nextSibling' : 'previousSibling';
					while (el[sib]) el[sib].remove();
					el = el.parentNode;
				}
				at.remove();
				return projectGeneric(clone, eyebrow, `${SKIP_SELECTOR}, lat-pane`);
			};
			// A pane's head — its eyebrow, title and subtitle — reads before its body, a level under
			// the slide's heading. A `no-title` head is hidden from the eye, not from the article.
			const paneHead = (p) => {
				const head = p.parentElement?.classList?.contains('lat-pane-cell') ? p.parentElement.querySelector(':scope > .lat-pane-head') : null;
				if (!head) return '';
				const text = (el) => (el?.textContent || '').replace(/\s+/g, ' ').trim();
				const title = text(head.querySelector('h3'));
				const pills = [...head.querySelectorAll(':scope > p')];
				const h3 = head.querySelector('h3');
				const before = pills.filter((x) => h3 && (x.compareDocumentPosition(h3) & 4)).map(text).find(Boolean);
				const after = pills.filter((x) => h3 && (x.compareDocumentPosition(h3) & 2)).map(text).find(Boolean);
				const lvl = Math.min(6, level + 1);
				return [before ? `<p class="lp-kicker">${esc(before)}</p>` : '', title ? `<h${lvl}>${esc(title)}</h${lvl}>` : '', after ? `<p class="lp-subtitle">${esc(after)}</p>` : ''].join('');
			};
			const body = row ? [half(true), ...panes.map((p) => paneHead(p) + withCoda(p, stageOf(p), projectBody(p, stageOf(p), componentOf(p), headingText, eyebrow, describedRuns), eyebrow)), half(false)] : [];
			parts.push(withCoda(section, stage, body.filter((x) => x?.trim()).join('\n'), eyebrow));
			pushHandout(parts, slide, handoutRuns);
			return;
		}
		// A slide whose only content IS its coda (a heading and a key insight; a split run's closing
		// page) is not a visual layout, so it gets no placeholder card claiming it is one.
		parts.push(withCoda(section, stage, projectBody(section, stage, component, headingText, eyebrow, describedRuns, hasOwnCoda(section, stage)), eyebrow));
		pushHandout(parts, slide, handoutRuns);
	});
	return { articleHtml: parts.join('\n'), toc };
}

/** Append the slide's handout when it has one, so a deck with none keeps its article byte for byte. */
function pushHandout(parts, section, seenRuns) {
	const handout = handoutOf(section, seenRuns);
	if (handout) parts.push(handout);
}

/**
 * The slide's HANDOUT note (`<!-- @handout{…} -->`, engineering/decisions/2026-11-20-four-notes.md), read into the
 * article after the slide's body: text for someone reading the deck alone, which is what the Read view is. The exporter
 * carries it as a hidden `aside.lattice-handout` on the slide; a split run carries it on each page, so it prints once
 * per run, as the description does. Blank lines are paragraphs. Every article host styles `.lp-handout`.
 * @param {Element} section
 * @param {Set<string>} seenRuns
 * @returns {string}
 */
function handoutOf(section, seenRuns) {
	const text = (section.querySelector('aside.lattice-handout')?.textContent || '').trim();
	if (!text) return '';
	const run = section.getAttribute('data-split-run');
	if (run) {
		if (seenRuns.has(run)) return '';
		seenRuns.add(run);
	}
	return `<aside class="lp-handout">${text.split(/\n\s*\n/).map((p) => `<p>${esc(p.trim())}</p>`).join('')}</aside>`;
}

/**
 * The CODA, read: a slide's closing Key Insight and below-note, after its body, once.
 *
 * `lib/core/coda.js` lifts a trailing `> …` key-insight panel and a trailing below-note into one
 * `.cell-coda` cell BESIDE `.cell-stage`, and every body walker here reads only the stage, so the
 * article printed a slide's heading and list and dropped its "so what" — 52 of 156 committed decks
 * carry one. The speech projection had the same blind spot and closed it (`speakCoda`, below).
 *
 * Only a coda that is a DIRECT CHILD of the host is read — the section, or a `<lat-pane>`, which
 * carries its own. A layout that CLAIMS its trailing block (`coda.claims` in its manifest) keeps it
 * inside the stage and gets no coda cell, so the body walk already printed it. And a slide with NO
 * `.cell-stage` (closing, compare-code) is read whole — `stageOf` falls back to the section — so its
 * body walk already reached the coda too: a coda inside the element the body was read from is
 * skipped, or it prints twice (measured: 3 slides across the committed decks). Each block goes through the generic walk, so the key insight lands
 * as the `<blockquote>` and the below-note as the `<p>` every article host already styles.
 */
function withCoda(host, stage, body, eyebrow) {
	const blocks = [];
	for (const cell of host.children) {
		if (!isOwnCoda(cell, stage)) continue;
		// Block by block, so each lands as what it is: the key insight as a callout
		// (`blockquote.lp-insight`), a below-note as a closing note (`p.lp-note`). Every article host
		// styles both (player-core.mjs, lattice.js, ReadArticle.tsx).
		for (const el of cell.children) {
			const one = cell.ownerDocument.createElement('div');
			one.appendChild(el.cloneNode(true));
			let out = projectGeneric(one, eyebrow).trim();
			if (!out) continue;
			if (el.tagName === 'BLOCKQUOTE') out = out.replace(/^<blockquote\b/, '<blockquote class="lp-insight"');
			else if (el.tagName === 'P' || el.classList.contains('below-note')) out = out.replace(/<p\b(?![^>]*\bclass=)/g, '<p class="lp-note"');
			blocks.push(out);
		}
	}
	return [body, ...blocks].filter((x) => x?.trim()).join('\n');
}

function isOwnCoda(cell, stage) {
	return cell.classList.contains('cell-coda') && !cell.closest(SKIP_SELECTOR) && !stage.contains(cell);
}

/** Does this host carry a coda its body walk will not print? (`withCoda` prints it.) */
function hasOwnCoda(host, stage) {
	for (const cell of host.children) if (isOwnCoda(cell, stage) && cell.textContent.trim()) return true;
	return false;
}

/**
 * One slide's (or one pane's) body. Component-specific prose form, falling back to the generic
 * clone, then to an honest placeholder — a slide NEVER projects to an empty heading. A SPATIAL
 * chart goes straight to the placeholder: its SVG re-hosts as orphan fragments or an overflowing
 * overlap, and its raw component lists are noise — better an honest "see the slide" pointer than
 * a broken visual.
 */
/**
 * The photo an `image` slide's panel or a `bleed` slide's background shows, put back where the reader expects it: a copy of
 * the stage with `<p><img></p>` after the lead paragraph, or the stage itself when there is no such panel or the stage already
 * holds a picture. The panel draws its photo as a CSS background beside the stage, so the media walk found no picture and the
 * article dropped it (an `![…](…)` on an `image` slide is that panel since 2026-11-10, and used to reach the article). The
 * address is the one the engine already resolved and wrote into the panel's own style; its name is the panel's `aria-label`.
 * The live slide is never touched: the copy is what the walk reads.
 */
function withPanelPicture(section, stage) {
	if (!section || stage.querySelector(MEDIA_VISUAL_SELECTOR)) return stage;
	// The SLIDE's own photo only: a panel the image plugin drew from the author's record (or its `![…](…)` shortcut), in one of
	// the two seats the engine puts it: the section's direct child (an `image` slide) or the stage's (a `bleed` slide). The
	// plugin's `data-lattice-media` marker is what makes it the record's: author HTML cannot forge it (`author-markup.js` renames
	// it `data-author-lattice-media`), and a plugin's drawing never carries the class (the door hands a fence none). Without
	// the marker, an author's raw `<div class="lattice-bg">` (the red team on this change: a hidden decoy beat the real photo)
	// or a Marp `![bg]` panel is not re-hosted, as on `main`. A hidden panel is decorative (an untitled picture).
	const seats = [...section.children, ...[...section.children].filter((el) => el.classList?.contains('cell-stage')).flatMap((el) => [...el.children])];
	const panel = seats.find((el) => el.classList?.contains('lattice-bg') && el.getAttribute('data-lattice-media') === 'image' && !el.matches(HIDDEN_SELECTOR));
	// Read with the sanctioned CSS reader (`posterInStyle`, the video card's), and written back only through the poster's own
	// check, plus a `blob:` URL of the page's own origin: the Studio's Library photo, which the page itself made.
	const raw = panel ? posterInStyle(panel.getAttribute('style')) : '';
	const lower = raw.trim().toLowerCase();
	const src = lower.startsWith('blob:https://') || lower.startsWith('blob:http://') ? raw.trim() : safePosterUrl(raw);
	if (!src) return stage;
	const copy = stage.cloneNode(true);
	const doc = stage.ownerDocument;
	const img = doc.createElement('img');
	img.setAttribute('src', src);
	img.setAttribute('alt', panel.getAttribute('aria-label') || '');
	const wrap = doc.createElement('p');
	wrap.appendChild(img);
	const heading = copy.querySelector('h1, h2, h3');
	const lead = heading ? [...copy.querySelectorAll('p')].find((el) => heading.compareDocumentPosition(el) & 4) : null;
	if (lead) lead.after(wrap);
	else if (heading) heading.after(wrap);
	else copy.appendChild(wrap);
	return copy;
}

function projectBody(section, stage, component, headingText, eyebrow, describedRuns, hasCoda = false) {
	let body = null;
	// A chart's lead paragraphs (`.chart-lead`, every paragraph after its subtitle) stand above
	// the figure. The media branch's prose walk reads them; these three re-host or replace the
	// figure alone, so the leads are written ahead of it.
	if (SPATIAL_PLACEHOLDER_COMPONENTS.has(component)) body = [chartLeads(stage), projectPlaceholder(section, component, headingText, describedRuns), chartCaptions(stage)].filter(Boolean).join('\n');
	else if (SPATIAL_BOUNDED_COMPONENTS.has(component)) body = withLeads(stage, projectSpatial(stage, headingText, component));
	else if (FLOW_CHART_COMPONENTS.has(component)) body = withLeads(stage, projectFlow(stage, section, headingText));
	else if (component === 'kpi' || component === 'stats') body = projectStats(stage);
	else if (component === 'quote') body = projectQuote(stage);
	else if (component === 'team-profile') body = projectTeamProfile(stage, eyebrow);
	else if (component === 'video') body = projectVideo(stage, eyebrow);
	// collage is a MEDIA component, but its visual is SEVERAL photos: the media branch re-hosts only the
	// first and leaves the rest out, so a six-photo slide would read as one photo in the article.
	else if (component === 'collage') body = projectCollage(stage, eyebrow);
	// A placed photo (an `image` slide's panel, a `bleed` background) joins the stage the walk reads, in the media branch and in
	// the generic walk only: a slide with a projection of its own (a video card, a collage, a chart) keeps it.
	else if (MEDIA_COMPONENTS.has(component)) body = projectMediaSlide(withPanelPicture(section, stage), headingText, component, eyebrow);
	if (!body?.trim()) {
		const pictured = withPanelPicture(section, stage);
		body = pictured !== stage ? projectMediaSlide(pictured, headingText, component, eyebrow) || projectGeneric(pictured, eyebrow) : projectGeneric(stage, eyebrow);
	}
	if (!body?.trim() && !hasCoda) body = projectPlaceholder(section, component, headingText, describedRuns);
	return withMarks(body, section);
}

/**
 * Carry the slide's CHART FINISH onto every re-hosted chart figure. The finish CSS keys on a
 * `chart-finish-*` / `color-intensity-*` class (lib/core/resolve-chart-finish.js), and a deck-wide
 * `chart-finish:` stamps it into the section's `class`, never its authored `data-class` — so `classTokens`
 * drops it, and a finished deck's charts would fall back to their shipped paint in the article.
 */
const MARKS_TOKEN = new RegExp(`(?:^|\\s)(${[...marks.CHART_FINISH_TOKENS, ...marks.COLOR_INTENSITY_TOKENS, ...marks.CHART_FINISH_SOURCE_TOKENS].join('|')})(?=\\s|$)`, 'g');
function withMarks(body, section) {
	const tokens = [...(section?.getAttribute?.('class') || '').matchAll(MARKS_TOKEN)].map((m) => m[1]);
	if (!body || !tokens.length) return body;
	return body.replace(/<figure class="(lp-figure[^"]*\bchart-frame\b[^"]*)"/g, (_all, cls) => `<figure class="${cls} ${tokens.join(' ')}"`);
}

// ─────────────────────────────────────────────────────────────────────────────
// SPEECH PROJECTION — projectDeckToSpeech (2026-07-11-manifest-speech-contract.md
// §6 Phase 2). A sibling of projectDeckToProse that emits, per slide, the natural
// spoken NARRATION as DISPLAY text (e.g. "Total revenue: $2.4B, up +9%.") — the
// display→spoken token expansion (units, deltas, currency) happens DOWNSTREAM in
// Cadenza's buildTrack (the Phase 1 normalizer), so this kernel imports nothing
// external, exactly like the prose projection.
//
// Two census-driven design points (§13):
//   F-B — key on the FULL class (variant), not just componentOf's first token: a
//         component's spoken shape can flip by variant.
//   F-C — the per-component PRIMITIVE is one of {reorder | inject | skip |
//         verbatim-guard | generic}, selected by class — not a single reorder.
//
// It NEVER reads a chart/diagram/math visual aloud (skip); the full JS narrator
// tail (table-walkers, state-marker class-readers, chart/diagram/video narrators)
// is Phase 3 and is explicitly out of scope here — this projection degrades those
// to heading + any prose, never SVG gibberish.

/**
 * Collapsed, trimmed textContent of a node (the spoken words, markup dropped) — minus
 * anything marked `aria-hidden="true"`.
 *
 * SPEECH_SKIP_SELECTOR alone cannot do this. The walkers test `closest()` on whole BLOCKS,
 * and the decoration that leaks is a `<span>` INSIDE a block that must still be read:
 * journey's actor dot sits in the same `<li>` as its label, so `textContent` ran the two
 * together and the shipped caption said "Pprospect" (#2115). The exclusion has to happen
 * where the text is collected.
 *
 * The attribute match is CASE-INSENSITIVE on both paths (`[aria-hidden="true" i]` there, a
 * lowercased compare here). ARIA defines the value as ASCII case-insensitive, so a browser
 * hides `aria-hidden="TRUE"` — a reader that still spoke it would disagree with what the
 * viewer sees. No engine emitter writes it that way; hand-authored HTML reaches this
 * projection untouched and can.
 *
 * The fast path is a single `boundaryText` walk (it replaced bare `textContent`, which welded
 * adjacent element siblings into one word). A clone-and-strip runs only for a subtree that
 * actually contains hidden decoration, which the census above puts at three shapes across
 * fifteen decks — everything else pays one `querySelector` and nothing more. Cloning (not
 * mutating) matters for the same reason `withRostersSwapped` clones: the live Studio
 * Present path re-projects the caller's own nodes on every slide change.
 */
/**
 * `textContent`, but with a separator where two ELEMENT siblings touch.
 *
 * `textContent` concatenates with nothing, and a layout that sets a label and its value as
 * adjacent spans therefore welded them into one word. Measured on the shipped roadmap, whose
 * cell is `<span class="cell-state-label">Shipped</span><span class="cell-state-text">Signal
 * taxonomy</span>`: the voice said "ShippedSignal taxonomy", nine times on one slide. Kanban
 * did the same with its size chip ("Shipped workL"), and contact with its field key ("AdaSlide").
 *
 * The rule is deliberately narrow — a space goes in ONLY between two adjacent element
 * siblings with no text node between them. An element followed by TEXT (`<span>Sig</span>nal`,
 * a highlight wrapped mid-word) is left alone, which a blanket "space before every element"
 * would break. A whitespace-only text node already separates, so it clears the flag; an EMPTY
 * one does not, because it contributed no separation to clear.
 */
function boundaryText(node) {
	if (!node) return '';
	if (node.nodeType === 3) return node.nodeValue || '';
	if (node.nodeType !== 1) return '';
	// An INLINE state mark (`[x]` in inline code → lib/core/checks-registry.js stateHtml) is an
	// empty `role="img"` span whose whole meaning is its `aria-label`. Read as text it is
	// silent, so "SOC 2 evidence [!] rejected" narrated as "SOC 2 evidence rejected".
	if (node.classList?.contains('lat-state')) return node.getAttribute('aria-label') || '';
	// A pill's LEAD (lib/plugins/pills/pills.inline.js `lead`) is content the caller handed the
	// pill, drawn before the label with no text between: a check's `aria-label` ran into the
	// label as one word ("yesResidency"). The lead is always its own word.
	if (node.classList?.contains('lat-pill-lead')) {
		const lead = [...node.childNodes].map(boundaryText).join(' ').trim();
		return lead ? `${lead} ` : '';
	}
	let out = '';
	let prevWasElement = false;
	for (const child of node.childNodes) {
		if (child.nodeType === 1) {
			if (prevWasElement) out += ' ';
			out += boundaryText(child);
			prevWasElement = true;
		} else if (child.nodeType === 3) {
			const t = child.nodeValue || '';
			if (t) {
				out += t;
				prevWasElement = false;
			}
		}
	}
	return out;
}

export function speechText(el) {
	if (!el) return '';
	if (el.nodeType === 1 && (el.getAttribute('aria-hidden') || '').toLowerCase() === 'true') return '';
	const hidden = el.querySelector ? el.querySelector(SPEECH_STRIP_SELECTOR) : null;
	if (!hidden) return boundaryText(el).replace(/\s+/g, ' ').trim();
	const clone = el.cloneNode(true);
	for (const dec of clone.querySelectorAll(SPEECH_STRIP_SELECTOR)) dec.remove();
	return boundaryText(clone).replace(/\s+/g, ' ').trim();
}

/** Add a sentence terminator unless `t` already ends in one. '' stays ''. */
function terminate(t) {
	const s = String(t || '').trim();
	if (!s) return '';
	return /[.!?;:…]$/.test(s) ? s : `${s}.`;
}

/**
 * Compose a "label: value" narration phrase WITHOUT doubled punctuation. Two cases:
 *
 *  • A label ending in a STRONG terminator — `?` or `!` — is a complete utterance
 *    (a `q-and-a` question "…will they raise?", an authored "Ship it!"). Its mark
 *    carries meaning + intonation, so it is KEPT and the value follows as its own
 *    sentence ("…raise? The prepared answer."), never fronted with a colon that would
 *    both double the punctuation ("raise?:") and mute the question.
 *  • Otherwise a trailing terminator/separator run — a card title's period ("Write."),
 *    a dash ("Design —"), a stray colon ("Q3:") — is dropped before the colon is added,
 *    so the caption reads "Write: value", never "Write.: value".
 *
 * An empty label yields the value alone. The single home for every label:value join
 * below, so the rule can't drift between the stats / table / list / definition-list
 * walkers. NOTE: `?`/`!` are deliberately EXCLUDED from the strip class — they are
 * kept, not peeled (see the q-and-a regression in prose-projection.test.js).
 */
function labelValue(label, value) {
	const raw = String(label ?? '').trim();
	const v = String(value ?? '');
	if (!raw) return v;
	// A question/exclamation stands on its own; the value is a following sentence.
	if (/[?!]$/.test(raw)) return v ? `${raw} ${v}` : raw;
	const l = raw.replace(/[.;:…,—–-]+\s*$/, '').trim();
	return l ? `${l}: ${v}` : v;
}

/** "A", "A and B", "A, B, and C" — coordinate a peer list for natural intonation. */
function coordinate(items) {
	const xs = items.filter(Boolean);
	if (xs.length <= 1) return xs.join('');
	if (xs.length === 2) return `${xs[0]} and ${xs[1]}`;
	return `${xs.slice(0, -1).join(', ')}, and ${xs[xs.length - 1]}`;
}

/** A token that is NOT a metric name — a delta / value / currency / percent lead
 *  ("+9%", "$2.2B", "42%", "−2pp"). Used to keep such a line from being fronted as
 *  the label in a value-lead tile (which would bind the value to the wrong thing). */
function isValueLike(t) {
	return /^[+\-−]?[\d$£€]/.test(String(t || '').trim()) || /%$/.test(String(t || '').trim());
}

/**
 * team-profile — the ONE thing that is special here is the person CARD. Everything
 * else on the slide is delegated, and that split is the whole design.
 *
 * WHY THE CARD NEEDS HELP. `speechText` is bare `textContent`, and a person is a flat
 * run of SPANS — `.person-name`, `.person-role`, `.person-note` — separated by flex,
 * not by markup. So `textContent` ran them together ("Ada OkaforExecutive
 * SponsorClears blockers"), and the `aria-hidden` MONOGRAM leaked in on top of that
 * ("AOAda Okafor…"), because `textContent` does not honor `aria-hidden`.
 *
 * WHY IT IS DONE BY SUBSTITUTION. The first two attempts re-implemented the block
 * walk — a hand-copied SUBSET of the generic walker's selectors, and none of its
 * per-tag walkers. Four content-loss defects came straight out of that one decision:
 * a `<dl>` and a nested `<ol>` matched the selector, found no handler, fell through
 * to `textContent` and RE-CREATED the exact concatenation bug this function exists to
 * remove — shipping it in exported `.vtt` captions ("NetworkACME-GuestRoom4B"); a
 * plain `<ul>` and a `<pre>` were dropped from the article outright; a
 * `ul.team-roster` carrying no `li.person` swallowed its own content; and joining
 * blocks with `\n\n` reversed a documented ADR fix, adding 600ms of dead pause to a
 * deck we ship (2026-07-14-paragraph-level-pauses.md).
 *
 * So: SWAP each roster for a node carrying the composed person text, then hand the
 * whole stage to the generic walker that already knows every tag. New markup on a
 * slide is handled the day the generic walker learns it, with nothing to remember
 * here. A roster with no `li.person` is deliberately NOT swapped — it is not a
 * roster, so it flows on as the ordinary list it is.
 *
 * Operates on a CLONE. These projections must not mutate the caller's DOM: the live
 * Studio Present path re-projects the same nodes on every slide change.
 */
function personSentence(li) {
	const name = speechText(li.querySelector('.person-name'));
	const role = speechText(li.querySelector('.person-role'));
	// EVERY note span, not the first: one span per note line, and an author who writes
	// the role as plain text instead of backticks gets two — a shape the component's
	// own `commonMistakes` list names. Reading one dropped an authored line, which is
	// worse than the concatenation it replaced: ugly-but-complete became quiet-and-lossy.
	const notes = [...li.querySelectorAll('.person-note')].map((n) => speechText(n)).filter(Boolean);
	const note = notes.map(terminate).join(' ');
	const who = [name, role].filter(Boolean).join(', ');
	// NONE of the three spans present → read the row's own words (#2118). A `.person`
	// carrying plain text composed to '' and was then filtered out of `rows`, while the
	// `others` branch excludes anything marked `.person` — so nothing emitted it and the
	// row vanished from the script entirely. Only hand-written HTML reaches this shape
	// (the transform builds the spans whenever it marks the class), but silence is the
	// wrong failure: the same "ugly but complete beats quiet and lossy" call this
	// function already makes for multi-note people and image-only names.
	if (!who && !note) return terminate(speechText(li));
	if (!who) return note;
	return terminate(note ? labelValue(who, note) : who);
}

/**
 * Clone `stage`, replacing every PEOPLE-BEARING roster with `make(people, roster)`.
 * Returns null when no roster carries a person — the caller then has nothing special
 * to do and delegates unchanged.
 */
function withRostersSwapped(stage, make) {
	const rosters = [...stage.querySelectorAll('ul.team-roster')].filter((ul) => ul.querySelector('li.person'));
	if (!rosters.length) return null;
	const clone = stage.cloneNode(true);
	const clonedRosters = [...clone.querySelectorAll('ul.team-roster')].filter((ul) => ul.querySelector('li.person'));
	for (const ul of clonedRosters) {
		const people = [...ul.querySelectorAll('li.person')];
		// `make` gets the roster's OTHER top-level items too. A `ul.team-roster` is not
		// guaranteed to hold only people — an author writing the roster as raw HTML
		// reaches the projection untouched, because the transform's idempotency guard
		// leaves an already-marked roster alone — and reading only `li.person` dropped
		// every plain `<li>` beside them on both surfaces. That is the same content-loss
		// this function exists to end, with its boundary moved rather than closed.
		const others = [...ul.children].filter((el) => el.tagName === 'LI' && !el.classList.contains('person'));
		const replacement = make(people, others, ul);
		// NOTHING BACK MEANS DEGRADE, not delete. A roster that composes to nothing still
		// reaches a generic walker — the article path's fallback (`if (!body?.trim())`)
		// is shared by every component and cannot be made team-profile-specific the way
		// the speech dispatch's `??` was. Deleting the roster handed that walker the
		// ORIGINAL stage, where it re-read the aria-hidden monogram this function exists
		// to silence. Left in the clone minus its decoration, the walker reads whatever
		// real content is actually there and nothing leaks.
		//
		// The kernel now honors `aria-hidden` too — `speechText` drops it, and
		// SKIP_SELECTOR carries it (#2115, measured across fifteen decks). This strip is
		// NOT therefore redundant: it serves the ARTICLE path, which re-hosts a block's
		// whole `outerHTML` and so would carry a monogram span that no text-level rule
		// can reach. Speech is covered twice over, which is the cheap direction to be
		// wrong in.
		if (replacement) ul.replaceWith(replacement);
		else for (const dec of ul.querySelectorAll('[aria-hidden="true"]')) dec.remove();
	}
	return clone;
}

/** team-profile → speech. One sentence per person, then the generic walker. */
function speakTeamProfile(stage, eyebrow, wordMap = null) {
	const doc = stage.ownerDocument;
	const clone = withRostersSwapped(stage, (people, others) => {
		const said = [...people.map(personSentence), ...others.map((li) => terminate(speechText(li)))]
			.filter(Boolean)
			.join(' ');
		if (!said) return null;
		// A <p> so the generic walker treats the roster as ONE body block — which is
		// also what keeps the block seam at its sentence pause instead of the
		// paragraph pause the ADR above removed.
		const p = doc.createElement('p');
		p.textContent = said;
		return p;
	});
	return clone ? speakGeneric(clone, eyebrow, wordMap) : null;
}

/**
 * team-profile → Read·Article. A roster in an article is a list of people, so it stays
 * a `<ul>`: the portrait, then the name in `<strong>`, the role, then each note.
 *
 * The PORTRAIT is kept. An earlier version read only the three text spans, which
 * dropped every headshot from the article of a component whose first line is "a roster
 * of named people, each under a portrait". `#lp-article .lp-roster img` sizes it in
 * `player-core.mjs` — before this component existed the generic path re-hosted the
 * image with no rule at all, so it rendered at natural size.
 */
function projectTeamProfile(stage, eyebrow) {
	const doc = stage.ownerDocument;
	const clone = withRostersSwapped(stage, (people, others) => {
		const rows = people.map((li) => {
			const photo = li.querySelector('img.person-photo');
			const name = li.querySelector('.person-name');
			const role = li.querySelector('.person-role');
			const notes = [...li.querySelectorAll('.person-note')].map((n) => n.innerHTML.trim()).filter(Boolean);
			// `innerHTML` of already-sanitized nodes, the way `projectStats` keeps its
			// labels — inline pills, marks and emphasis survive.
			//
			// `<strong>` wraps the name only when there IS text to embolden — a person
			// whose only line is an image must not emit an image inside a `<strong>`.
			// But the image still SHIPS, unwrapped: gating the whole name on its text
			// dropped an author's `- ![Acme](logo.svg)` lead outright, which the generic
			// path had kept. Ugly is a design call; absent is a content loss.
			const nameHtml = name?.innerHTML.trim() || '';
			const head = [
				name?.textContent.trim() ? `<strong>${nameHtml}</strong>` : nameHtml,
				role?.textContent.trim() ? `<em>${role.innerHTML.trim()}</em>` : '',
			].filter(Boolean).join(' — ');
			const body = [head, ...notes].filter(Boolean).join(' — ');
			const img = photo ? photo.outerHTML : '';
			// NONE of the three spans and no portrait → keep the row's own markup (#2118).
			// Same defect as `personSentence`'s fallback, on the other surface: the row
			// composed to '' here and `.filter(Boolean)` dropped it, so a hand-written
			// `<li class="person">Bare text</li>` was absent from Read·Article. Its own
			// `innerHTML` is already-sanitized author markup, kept the way a note is.
			const own = img || body ? '' : li.innerHTML.trim();
			// The words go in their OWN wrapper, so the row is exactly TWO flex items:
			// portrait, then everything else. A note carries the author's markup verbatim,
			// and block markup inside it — a list nested under a person — would otherwise
			// be a SIBLING of the text and therefore a flex item of the row: measured on
			// the real exported player, that list rendered at x=991 on the same baseline
			// as the sentence, floated to its right instead of indented under it.
			// Scoping the row's rules to direct children brought the markers back but not
			// the position, because the sub-list was still a flex item. The wrapper is
			// what actually fixes the layout.
			return img || body || own ? `<li>${img}<div>${body || own}</div></li>` : '';
		}).filter(Boolean);
		// The roster's non-person items keep their own markup and their place after the
		// people — and they get the SAME wrapper, so every row in the list has one shape.
		// Without it the row's `display:flex` blockified their inline markup into flex
		// items: a sentence with `<strong>` and `<em>` was torn into three boxes with
		// 0.6em gutters, measured as `PLAIN  bold  and  ital  text`. That predates the
		// wrapper (the flex row is older), but it is squarely on this change's path and
		// one line to close, so it is closed here rather than filed.
		const rest = others.map((li) => {
			const wrapped = li.cloneNode(false); // keep the author's own attributes
			const div = doc.createElement('div');
			while (li.firstChild) div.appendChild(li.firstChild);
			wrapped.appendChild(div);
			return wrapped.outerHTML.trim();
		}).filter(Boolean);
		if (!rows.length && !rest.length) return null;
		const ul = doc.createElement('ul');
		ul.className = 'lp-roster';
		ul.innerHTML = [...rows, ...rest].join('');
		return ul;
	});
	return clone ? projectGeneric(clone, eyebrow) : null;
}

/**
 * kpi / stats — REORDER: value-lead `li > .lat-label (value) + ul(labels)` spoken as
 * "name: value" (the motivating example). The metric NAME is the first label line
 * that reads as a name (not a delta/target/number — a review found a delta-first
 * tile like `+9% / Total revenue` was binding the value to "+9%"); the value
 * follows it, and every other label line trails as a secondary clause. A tile whose
 * label isn't value-like (a stray sentence on a stats slide) is NOT
 * reordered — it reads plainly. Returns null when nothing is a value-lead tile.
 */
function speakStats(stage) {
	const list = stage.querySelector(':scope > ol, :scope > ul') || stage.querySelector('ol, ul');
	if (!list) return null;
	const items = [...list.children].filter((li) => li.tagName === 'LI');
	// A tile is an li carrying a value in the engine's label (at ANY depth — some layouts wrap
	// it in a div). Bail only when NO item is a tile (then it isn't a stat list). An author's
	// `<strong>` is emphasis, never the value (R4, W3).
	if (!items.some((li) => li.querySelector('.lat-label'))) return null;
	// Preserve the intro/subhead prose BEFORE the list and the source line AFTER it (mirrors
	// projectStats' `pre` / `post`), so neither is dropped when speakStats short-circuits.
	const prose = [...stage.querySelectorAll('h3, h4, p')].filter((el) => !el.closest(SPEECH_SKIP_SELECTOR) && !list.contains(el) && speechText(el));
	const side = (bit) => prose.filter((el) => list.compareDocumentPosition(el) & bit).map((el) => terminate(speechText(el)));
	const pre = side(0x02);
	const post = side(0x04);
	const sentences = items.map((li) => {
		const label = li.querySelector('.lat-label');
		if (!label) return terminate(speechText(li)); // a non-tile li (a footnote) — kept, never dropped
		const value = speechText(label);
		// Residual inline text on the li (a label typed after the value, or a tail
		// qualifier) — the li's text minus the value and any nested list.
		const clone = li.cloneNode(true);
		for (const n of [...clone.querySelectorAll('.lat-label'), ...clone.querySelectorAll(':scope > ul, :scope > ol')]) n.remove();
		const inline = speechText(clone);
		const nested = [...li.querySelectorAll(':scope > ul > li')].map((x) => speechText(x)).filter(Boolean);
		const labels = [inline, ...nested].filter(Boolean);
		if (!isValueLike(value) || !labels.length) {
			// Not a metric value, or a value with no label — read plainly, no false binding.
			return terminate([value, ...labels].join(', '));
		}
		// Front the first NAME-like label; deltas/targets/pills stay as trailing clauses.
		const nameIdx = labels.findIndex((l) => !isValueLike(l));
		const idx = nameIdx >= 0 ? nameIdx : 0;
		const name = labels[idx];
		const rest = labels.filter((_, i) => i !== idx);
		let s = labelValue(name, value);
		if (rest.length) s += `, ${rest.join(', ')}`;
		return terminate(s);
	});
	return [...pre, ...sentences, ...post].join(' ');
}

/**
 * big-number — a headline figure + its caption read as ONE phrase ("92% of the audience
 * remembers a single number", "0 boxes to drag — you write Markdown"), NOT "92%: of the
 * audience…". The value is a bare list lead (not a `<strong>` like a kpi tile), so the
 * generic nested-list "head: body" join fronted it with a COLON — which is both wrong
 * grammar (the number reads INTO its label as a quantity) and a real TTS hazard: a voice
 * treats the colon after a short token as a hard stop and speaks ONLY the number ("zero"),
 * skipping the rest (#big-number-narration). Reads each `- value` / `  - label` as
 * "value label" instead. Returns null when the stage isn't shaped like a big-number.
 */
function speakBigNumber(stage) {
	const list = stage.querySelector(':scope > ul, :scope > ol') || stage.querySelector('ul, ol');
	if (!list) return null;
	const items = [...list.children].filter((li) => li.tagName === 'LI');
	if (!items.length) return null;
	// Intro/eyebrow prose BEFORE the figure (the `Optional eyebrow`, a lead sentence) —
	// kept so switching off the generic walker doesn't drop it (mirrors speakStats' `pre`).
	// A big-number's eyebrow renders as a bare `<p><code>` in the stage (not a `.masthead-lede`,
	// which the engine lifts into a SIBLING band that this stage-scoped scan never sees), so
	// eyebrowOf misses it and this `pre` capture is what keeps it.
	const pre = [...stage.querySelectorAll('h3, h4, p')]
		.filter((el) => !el.closest(SPEECH_SKIP_SELECTOR) && !list.contains(el) && list.compareDocumentPosition(el) & 0x02 && speechText(el))
		.map((el) => terminate(speechText(el)));
	const parts = items
		.map((li) => {
			const sub = li.querySelector(':scope > ul, :scope > ol');
			const clone = li.cloneNode(true);
			for (const n of [...clone.querySelectorAll(':scope > ul, :scope > ol')]) n.remove();
			// The figure itself; a trailing separator glyph is dropped so it can't land a
			// stray colon/dash between the number and its caption.
			const value = speechText(clone).replace(/[:—–-]\s*$/, '');
			const label = sub
				? [...sub.children]
						.filter((x) => x.tagName === 'LI')
						.map((x) => speechText(x))
						.filter(Boolean)
						.join(' ')
				: '';
			return terminate([value, label].filter(Boolean).join(' '));
		})
		.filter(Boolean);
	return [...pre, ...parts].length ? [...pre, ...parts].join(' ') : null;
}

/** statement `quote` — VERBATIM-GUARD: the quote as-is, then "— attribution" as a clause. */
function speakQuote(stage) {
	const bq = [...stage.querySelectorAll(':scope > blockquote, blockquote')].find((el) => !el.closest('.cell-coda'));
	if (!bq) return null;
	const quote = terminate(speechText(bq));
	const attrib = [...stage.querySelectorAll(':scope > p')]
		.map((p) => speechText(p))
		.find((t) => /^[—–-]/.test(t));
	return attrib ? `${quote} ${terminate(attrib.replace(/^[—–-]\s*/, ''))}` : quote;
}

/**
 * A `<table>` — a HEADER-BOUND row read ("Row X — Col: value; Col: value"), but
 * ONLY when a real header row exists (a `<thead>` row, or a first row of `<th>`);
 * otherwise there is NO column binding (reading a headerless table's first row as
 * "headers" fabricated column facts — a review finding), so every row is read
 * linearly. The richer per-component table-walkers (roadmap, obligation-matrix,
 * gantt, …) and reading the state-marker CSS classes are Phase 3. Returns '' when
 * the table has no usable rows.
 */
function speakTable(table, wordMap = null) {
	return tableRowSentences(table, wordMap)
		.map((r) => r.sentence)
		.join(' ');
}

/** `speakTable`'s read, one entry per body row: the row and the sentence it is spoken as. The
 *  binder (`bindingRefsFor`) finds each row's sentence in the finished text by this. */
function tableRowSentences(table, wordMap = null) {
	// Own rows/cells only (`:scope`-scoped), so a NESTED table's rows/cells are never
	// pulled into this table's read. jsdom/HTML parsing wraps bare `<tr>` in a tbody.
	const ownRows = (root) => [...root.querySelectorAll(':scope > tr, :scope > thead > tr, :scope > tbody > tr, :scope > tfoot > tr')];
	const allRows = ownRows(table).filter((tr) => tr.querySelector(':scope > th, :scope > td'));
	if (!allRows.length) return [];
	const headerRow = table.querySelector(':scope > thead > tr') || (allRows[0].querySelector(':scope > th') ? allRows[0] : null);
	// A cell's text; a list inside a cell is coordinated ("hire, and train"), not
	// concatenated ("hiretrain"); a stripped state marker becomes its state word
	// ("yes"/"no"/"partial") — a bare-marker cell (obligation-matrix) would else
	// read as empty and lose the whole obligation mapping.
	const cellText = (c) => {
		const inner = c.querySelector(':scope > ul, :scope > ol');
		if (inner) return coordinate([...inner.children].filter((x) => x.tagName === 'LI').map((x) => speechText(x)));
		const txt = markedText(c, wordMap);
		const sw = stateWordOf(c, wordMap);
		if (sw) return txt ? `${txt}, ${sw}` : sw;
		return txt;
	};
	const headers = headerRow ? [...headerRow.querySelectorAll(':scope > th, :scope > td')].map(cellText) : [];
	const body = headerRow ? allRows.filter((r) => r !== headerRow) : allRows;
	return body.map((tr) => {
		const cells = [...tr.querySelectorAll(':scope > th, :scope > td')].map(cellText);
		const key = cells[0] || '';
		const rest = cells
			.slice(1)
			.map((v, i) => (headers[i + 1] ? labelValue(headers[i + 1], v) : v))
			.filter((s) => s && !/:\s*$/.test(s));
		return { tr, sentence: terminate(rest.length ? `${key} — ${rest.join('; ')}` : key) };
	});
}

// State markers render with the GLYPH STRIPPED, their meaning surviving only in a
// CSS class (lib/core/checks-registry.js stateClassesFor) — on the `<li>` (checklist), a
// check composed into a pill or a row (verdict-grid, pricing, obligation-matrix `pills`;
// lib/plugins/checks/shared/compose.js), or a `.state` span in a `<td>` (obligation-matrix). Without reading the class, "passes Residency, fails SOC 2"
// narrates as just "Residency. SOC 2." — the whole point silently dropped.
//
// Each marker has ONE meaning in every layout (yes, partly, no, unknown, open, does
// not apply); the map is COMPONENT-KEYED only for the WORDS, so each layout speaks the
// same answer in its own register — completion, verdict, inclusion, obligation.
// These rows are the §5 table of engineering/decisions/2026-09-24-six-state-marks.md.
// obligation-matrix's `heat` variant only recolors, so it uses the same map. A
// component with no map here reads no state (returns '').
const WORD_MAPS = {
	checklist: { pass: 'done', warn: 'partial', fail: 'failed', unknown: 'unknown', todo: 'to do', skip: 'skipped' },
	'verdict-grid': { pass: 'yes', warn: 'partial', fail: 'no', unknown: 'unknown', todo: 'not assessed', skip: 'not applicable' },
	pricing: { pass: 'included', warn: 'limited', fail: 'missing', unknown: 'ask sales', todo: 'coming', skip: 'not included' },
	'obligation-matrix': { pass: 'applies', warn: 'partial', fail: 'not required', unknown: 'unclear', todo: 'undetermined', skip: 'exempt' },
	// `state-cells` is a MODIFIER, not a component: any table can carry it, so it speaks the
	// universal words. They must equal lib/core/checks-registry.js MARKER_LABELS (this module
	// imports no kernel, so the test suite pins the two equal).
	'state-cells': { pass: 'yes', warn: 'partly', fail: 'no', unknown: 'unknown', todo: 'open', skip: 'does not apply' },
};
const STATE_SHAPE_RE = /\bstate-(full|half|empty|slashed|todo|unknown)\b/;
const STATE_SEM_RE = /\b(pass|warn|skip|todo|fail|unknown)\b/;

/** Resolve the component's state word map (or null → don't read state). */
function stateWordMapFor(component, section = null) {
	const base = WORD_MAPS[component]
		// A plain table that opted into drawn state cells: without this its cells narrated as
		// nothing at all, because the marker is stripped and only the class carries the answer.
		|| (section?.classList?.contains('state-cells') ? WORD_MAPS['state-cells'] : null);
	return base ? withKeyWords(base, section) : null;
}

/**
 * THE SLIDE'S OWN WORDS, from the key it draws (lib/transformers/label-set-key.js). An author's
 * label set (`[{[x], In force}]`) renames an answer on the slide: in the key, and on an
 * obligation-matrix `pills` cell. The voice must say the same word, so a key entry overrides the
 * layout's word for its answer. The key is drawn on both render paths, so reading it here needs no
 * second resolution of the set (followups.d/2348). A word is spoken in sentence case: "In force"
 * becomes "in force", while an acronym ("GDPR scope") keeps its capitals.
 */
const KEY_SEM_RE = /\b(pass|warn|fail|unknown|todo|skip)\b/;
function withKeyWords(base, section) {
	const items = section?.querySelectorAll?.('.label-set-key .label-set-key-item');
	if (!items?.length) return base;
	const words = { ...base };
	for (const item of items) {
		const mark = item.querySelector('.label-set-key-mark');
		const sem = mark && typeof mark.className === 'string' ? mark.className.match(KEY_SEM_RE)?.[1] : null;
		const label = speechText(item.querySelector('.label-set-key-label'));
		if (sem && label) words[sem] = /^[A-Z][^A-Z]/.test(label) ? label[0].toLowerCase() + label.slice(1) : label;
	}
	return words;
}

/** The spoken state word for an element carrying a state-marker class, mapped
 *  through this component's `wordMap`, or '' when it carries none / has no map. */
function stateWordOf(el, wordMap) {
	if (!wordMap || !el || typeof el.className !== 'string') return '';
	// The marker is on the element itself (checklist `<li>`), a DIRECT-child `.state`
	// span (an obligation-matrix cell), or a check leading the element's content in a
	// pill or a row — also one `<p>` wrapper deep, because a LOOSE inner list wraps the
	// item's inline content in `<p>`. Never a descendant in a nested sub-item (which
	// would tag a parent with its child's state): a parent card's `:scope > p` holds
	// only its text, never a check.
	const marked = STATE_SHAPE_RE.test(el.className)
		? el
		: el.querySelector?.(':scope > .state:not(.lat-state), :scope > p > .state:not(.lat-state)')
			|| leadCheckOf(el);
	const cls = marked && typeof marked.className === 'string' ? marked.className : '';
	if (!STATE_SHAPE_RE.test(cls)) return '';
	const m = cls.match(STATE_SEM_RE);
	return m ? wordMap[m[1]] : '';
}

// A check that LEADS the element's content, composed by lib/plugins/checks/shared/compose.js
// (engineering/decisions/2026-10-18-checks.md §6 option C): in a pill sitting directly in the
// element (`li > .lat-pill > .lat-pill-lead > .lat-state`, a verdict-grid criterion or an
// obligation-matrix `pills` cell), or first in a row (`li > .lat-state:first-child`, a pricing
// feature). Either one is the item's answer, read through the layout's word map, so a grid says
// "Residency: yes". Also one `<p>` deep, for a loose list. It must LEAD: only blank text may come
// before it. An inline check after words (`Encryption [!] at rest`) answers that phrase, not the
// item, and `:first-child` alone cannot tell, because it counts elements and skips text.
const LEADS = (node, stop) => {
	for (let n = node; n && n !== stop; n = n.parentNode) {
		for (let p = n.previousSibling; p; p = p.previousSibling) {
			if (p.nodeType !== 3 || p.textContent.trim()) return false;
		}
	}
	return true;
};
const LEAD_CHECK_SELECTOR = [
	':scope > .lat-pill > .lat-pill-lead > .lat-state',
	':scope > p > .lat-pill > .lat-pill-lead > .lat-state',
	':scope > .lat-state:first-child',
	':scope > p > .lat-state:first-child',
].join(', ');
function leadCheckOf(el) {
	const check = el?.querySelector?.(LEAD_CHECK_SELECTOR);
	return check && LEADS(check.closest('.lat-pill') || check, el) ? check : null;
}

/** `speechText`, minus the leading check `stateWordOf` read as this element's answer, so the
 *  answer is spoken once, in the layout's words, and not a second time as the check's own
 *  `aria-label`. A label that IS the answer's word (an obligation-matrix `pills` cell reads
 *  "Applies") is dropped too, so the cell says "applies" once rather than "Applies, applies". */
function markedText(el, wordMap) {
	const word = wordMap ? stateWordOf(el, wordMap) : '';
	if (!word || !leadCheckOf(el)) return speechText(el);
	const clone = el.cloneNode(true);
	const lead = leadCheckOf(clone);
	(lead.closest('.lat-pill-lead') || lead).remove();
	const text = speechText(clone);
	return text.toLowerCase() === word.toLowerCase() ? '' : text;
}

/** "label: word" for an item and its answer — unless the label IS the answer's word, which a
 *  key entry always is ("Applies" beside the applies disc): then it is said once. A RENAMED entry
 *  is said once too ("In force", never "In force: applies"): `withKeyWords` gave the answer the
 *  author's word, and the layout's default is the word the author renamed away from, so speaking
 *  it would bring back the word they rejected (a legislative roadmap has no "shipped"). */
function answered(label, word) {
	if (!label) return word;
	return label.replace(/[.;:…,—–-]+\s*$/, '').trim().toLowerCase() === word.toLowerCase() ? label : labelValue(label, word);
}

/** Render a list's items to an ARRAY of "lead" or "lead: body" strings, recursing
 *  through nesting WITHOUT mashing text: each item's own lead is read from a clone
 *  with its sub-lists removed (so a 3-level list never runs "Design" into
 *  "wireframes"), and a nested list is coordinated (all leaves) or recursed. When
 *  `wordMap` (a component's state map, or null), an item's stripped state marker
 *  is appended ("Encryption: done"). */
function renderListItems(list, wordMap = null) {
	const lis = [...list.children].filter((li) => li.tagName === 'LI');
	return lis.map((li) => {
		const sub = li.querySelector(':scope > ul, :scope > ol');
		const clone = li.cloneNode(true);
		for (const n of [...clone.querySelectorAll(':scope > ul, :scope > ol')]) n.remove();
		const lead = markedText(clone, wordMap).replace(/[:—–-]\s*$/, '');
		const sw = stateWordOf(li, wordMap);
		if (!sub) {
			if (sw) return lead ? answered(lead, sw) : sw;
			return lead;
		}
		const subLis = [...sub.children].filter((x) => x.tagName === 'LI');
		const allLeaves = subLis.every((x) => !x.querySelector(':scope > ul, :scope > ol'));
		const body = allLeaves
			? coordinate(subLis.map((x) => (stateWordOf(x, wordMap) ? answered(markedText(x, wordMap), stateWordOf(x, wordMap)) : speechText(x))))
			: renderListItems(sub, wordMap).join(', ');
		const head = sw ? `${lead} (${sw})` : lead;
		return head ? labelValue(head, body) : body;
	});
}

/**
 * A media figure's words as narration speaks them (decision 13): the title, then the description, each its own sentence, from the
 * `data-lattice-*` attributes the plugin filled from the author's record. A QR code's payload, a video address and a provider label
 * are never spoken.
 */
function mediaSentences(fig) {
	const words = [fig.getAttribute('data-lattice-title'), fig.getAttribute('data-lattice-description')]
		.map((t) => String(t || '').replace(/\s+/g, ' ').trim())
		.filter(Boolean);
	return words.map(terminate).join(' ');
}

/** collage: the generic prose, then each photo named by its alt text, one sentence apiece. */
function speakCollage(stage, eyebrow, wordMap = null) {
	const prose = speakGeneric(stage, eyebrow, wordMap);
	const alts = [...stage.querySelectorAll('.collage-list > li > img')]
		.filter((img) => !img.closest(SPEECH_SKIP_SELECTOR))
		.map((img) => (img.getAttribute('alt') || '').trim())
		.filter(Boolean);
	if (!alts.length) return prose;
	// One sentence per photo, each OPENING with its alt text: the Present Guide lands its pointer on
	// the tile whose `data-label` leads the sentence being read (`findMarkTarget`), so the pointer
	// walks the photos as the voice names them.
	const sentences = alts.map((a) => `${a.replace(/[.\s]+$/, '')}.`).join(' ');
	return [prose, sentences].filter(Boolean).join('\n\n');
}

/**
 * GENERIC walker — the fallback for every component without a dedicated primitive.
 * Walks the stage's top-most blocks in document order and speaks them naturally:
 * a paragraph as a sentence; a `<dl>` as "term: definition" pairs (wifi/contact
 * ledgers); a nested `- Title` / `  - body` list item as "Title: body" (HARD RULE
 * #5) with sibling coordination; a table via speakTable. Descends through layout
 * wrapper divs but is text-only. Never emits table-pipe or bullet glyphs.
 */
function speakGeneric(stage, eyebrow, wordMap = null) {
	// `figcaption` is included so a media component's caption (its one prose slot,
	// the visual itself being skipped) is still narrated.
	// `[role="heading"]` too: a layout that draws a heading from spans (roadmap's horizon card
	// head) declares it with the ARIA role, and a heading is a block the listener needs — without
	// it the three horizons of a roadmap read as one unlabeled run of rows.
	const blocks = [...stage.querySelectorAll('p, ul, ol, dl, blockquote, table, figcaption, h3, h4, [role="heading"], figure[data-lattice-media]')];
	const out = [];
	const consumed = [];
	for (const el of blocks) {
		if (el.closest(SPEECH_SKIP_SELECTOR)) continue;
		if (consumed.some((e) => e.contains(el))) continue;
		// A media figure speaks its record's words from the attributes Lattice stamped, never its visible caption, and never
		// one inside a plugin's drawing (forged words, §4.11).
		if (el.tagName === 'FIGURE' && el.hasAttribute('data-lattice-media')) {
			consumed.push(el);
			const said = el.closest('[data-lattice-plugin]') ? '' : mediaSentences(el);
			if (said) out.push(said);
			continue;
		}
		const txt = speechText(el);
		if (!txt) continue;
		if (el.tagName === 'P' && eyebrow && txt === eyebrow) continue; // lifted as kicker
		consumed.push(el);
		if (el.tagName === 'TABLE') {
			const t = speakTable(el, wordMap);
			if (t) out.push(t);
			continue;
		}
		if (el.tagName === 'DL') {
			// term → definition ("Network: ACME-Guest.") — a dt with no dd reads alone. Every <dt> in the
			// list, not only its direct children: wifi wraps each pair in `div.qr-row`, and a walk of
			// direct children found no <dt> at all, so the card was silent (followup 2727-p3).
			// A Wi-Fi password is a secret on the slide, never a sentence in a room's audio or caption
			// file: the card marks it `.qr-mono`, and a listener hears the network and the security only.
			const pairs = [];
			const wifi = !!el.closest('.wifi-card');
			for (const dtEl of el.querySelectorAll('dt')) {
				const next = dtEl.nextElementSibling;
				const ddEl = next && next.tagName === 'DD' ? next : null;
				if (wifi && ddEl?.classList.contains('qr-mono')) continue;
				const dt = speechText(dtEl);
				const dd = ddEl ? speechText(ddEl) : '';
				pairs.push(terminate(dd ? labelValue(dt, dd) : dt));
			}
			if (pairs.length) out.push(pairs.join(' '));
			continue;
		}
		if (el.tagName === 'UL' || el.tagName === 'OL') {
			const items = renderListItems(el, wordMap).map(terminate).join(' ');
			// A bare <strong> heading immediately before the list LABELS it. split-compare
			// (and other option-group layouts) render a column as `.option > <strong>header
			// </strong> + <ul>bullets`; a bare <strong> is not a block this walker selects on
			// its own, so without this the column header ("Slide editors", "Lattice") is
			// dropped and its bullets read unattributed. Reads "header: bullets". Only a BARE
			// strong sibling triggers it — an author's inline bold sits inside a <p>, whose
			// previousElementSibling is the <p>, not the <strong>, so prose is unaffected.
			const prev = el.previousElementSibling;
			// The engine's label (`span.lat-label`, the slot-label lift) is the header since W3. An
			// author's bare `<strong>` before a list is emphasis, never a header (R4).
			const isHeader = prev && prev.tagName === 'SPAN' && prev.classList.contains('lat-label');
			const label = isHeader && !prev.closest(SPEECH_SKIP_SELECTOR) ? speechText(prev) : '';
			if (label) consumed.push(prev);
			out.push(label ? labelValue(label, items) : items);
			continue;
		}
		out.push(terminate(txt));
	}
	// Body blocks stay SENTENCE-flow (space-joined). The only paragraph beat on a slide is the ONE
	// between the lead (title) and the body — see projectDeckToSpeech. A beat between every body block
	// proved too much on-device (many ~1 s dark pauses per slide read as the highlight lagging), so the
	// paragraph tier is reserved for the single title→body topic shift. See the paragraph-pauses ADR.
	return out.join(' ');
}

/** Normalize a projected fragment: split on blank lines into blocks, collapse ALL whitespace within
 *  each block to single spaces (a lone newline inside a block is just a space), drop empties, and
 *  rejoin with a single paragraph break. Preserves the `\n\n` block beats speakGeneric emits while
 *  keeping every other whitespace clean for the caption engine. */
function normalizeProjected(s) {
	return String(s || '')
		.split(/(?:\r?\n[ \t]*){2,}/) // blank-line-separated blocks
		.map((b) => b.replace(/\s+/g, ' ').trim())
		.filter(Boolean)
		.join('\n\n');
}

/**
 * Project each slide `<section>` to its natural spoken narration (DISPLAY text;
 * the downstream buildTrack normalizes tokens to spoken form). Aligned 1:1 with
 * `sections`; a slide with nothing to say projects to ''. The caller pairs this
 * with the author's say overrides (say line ?? projected) and feeds buildReadAlong.
 * NOT with speaker notes — a note is never narrated (2026-08-24).
 *
 * @param {Element[]} sections  sanitized `<section data-lattice-slide>` nodes
 * @returns {string[]}          per-slide narration, same order/length as sections
 */
/**
 * The CODA, spoken. A slide may close with two editorial beats that belong to no component — a
 * trailing `> …` key-insight panel and a trailing below-note — which `lib/core/coda.js` lifts into
 * one `.cell-coda` cell appended at the tail of the section body.
 *
 * THE SPEECH PROJECTION NEVER SAW IT. `stageOf` returns `.cell-stage`, the coda is that cell's
 * SIBLING, and every body walker is stage-scoped — so the slide's closing "so what" was silent in
 * narration while being the most prominent thing on the slide. Nothing documented that as a choice:
 * neither this module nor the speech contract (2026-07-11-manifest-speech-contract.md) mentions the
 * coda at all, and it postdates them. Measured over the committed decks, 52 of 156 carry at least
 * one blockquote (180 in total), so this was not a corner case.
 *
 * Each of the coda's blocks becomes its own PARAGRAPH, which is the point rather than a formatting
 * detail: `normalizeProjected` turns a blank line into a paragraph beat, so the key insight arrives
 * after a breath instead of running on from the last bullet — the deepest pause the ladder has
 * short of a slide boundary, which is what a closing beat should get.
 *
 * A layout that CLAIMS its trailing block (`coda.claims` in the component manifest) keeps it inside
 * the stage, where the body walker already speaks it. The guard against saying it twice asks whether
 * the BODY ALREADY CONTAINS THIS BLOCK, matched block-for-block — not whether the coda sits inside
 * the stage, which is only the same question while the walker happens to be `speakGeneric`.
 */
/**
 * Does `said` already speak `spoken` AS A WHOLE SENTENCE?
 *
 * The unit matters, and getting it wrong drops content in one direction or duplicates it in the
 * other. `said.includes(spoken)` is a SUBSTRING test: a coda whose words also appear inside a longer
 * body sentence was silently dropped — and a punchline restating a phrase from the body is the
 * ordinary shape of a punchline, not a corner case. Reproduced before this existed: a slide whose
 * body read "We must decide now, before the window closes and the option lapses." lost the coda
 * "We must decide now" entirely, while a sibling slide sharing no words narrated its coda normally.
 *
 * Block equality is wrong the other way. `speakGeneric` emits a claimed coda in SENTENCE FLOW with
 * the block before it ("Coverage sits at 2.9x. Retention carries the year."), one paragraph rather
 * than two, so comparing whole blocks misses it and the slide says its coda twice.
 *
 * So: match the TERMINATED form, and only where it begins at a sentence boundary. The terminator is
 * most of the work — "We must decide now." does not occur in "...decide now, before..." — and the
 * boundary check covers the rest, so a coda can never be swallowed by the tail of a longer sentence.
 */
function saysAlready(said, spoken) {
	if (!said || !spoken) return false;
	for (let at = said.indexOf(spoken); at >= 0; at = said.indexOf(spoken, at + 1)) {
		if (at === 0) return true;
		// preceded by a sentence end (optionally a closing quote/paren) plus whitespace
		if (/[.!?;:…][)\]"'\u201d\u2019]?\s$/.test(said.slice(Math.max(0, at - 4), at))) return true;
	}
	return false;
}

function speakCoda(section, body) {
	const coda = section.querySelector(':scope > .cell-coda');
	if (!coda || coda.closest(SPEECH_SKIP_SELECTOR)) return '';
	const said = String(body || '');
	const blocks = [];
	for (const el of coda.children) {
		if (el.closest(SPEECH_SKIP_SELECTOR)) continue; // a chrome node docked inside the coda cell
		// Strip skip-selector DESCENDANTS the way every other walker in this module does —
		// `speechText` reads textContent, so a `.masthead-bay` nested in a coda block would
		// otherwise be narrated. One deck already nests an (empty) one.
		const clone = el.cloneNode(true);
		for (const n of clone.querySelectorAll(SPEECH_SKIP_SELECTOR)) n.remove();
		const text = speechText(clone);
		if (!text) continue;
		const spoken = terminate(text);
		// ALREADY SPOKEN? Skip it — asking the body directly rather than inferring it from DOM
		// position. `stage.contains(coda)` is only the same question while the component's walker is
		// `speakGeneric` (which selects section-wide and so picks up a stage-less slide's coda);
		// `speakStats`, `speakBigNumber` and `speakQuote` do not walk it, so that predicate went
		// silent on those and looked like it was working.
		if (saysAlready(said, spoken)) continue;
		blocks.push(spoken);
	}
	return blocks.join('\n\n');
}

/**
 * EMPHASIS SOURCES — the DOM signals that mean "this matters", and what each is worth.
 *
 * Both are AUTHOR-DECLARED, which is the whole point: the deck already says what is important and
 * the narration threw it away. No inference, no model, no word list — `**bold**` is the author
 * pressing the button, and a coda is the slide's closing "so what" by construction (lib/core/coda.js).
 *
 * Weight 2 is one step, and there is deliberately no 3 yet. A scale nobody can distinguish by ear is
 * a scale that invites arguing about which phrase is a 2 and which a 3; one honest step ships first,
 * and `MAX_EMPHASIS_STEPS` leaves room to add the second when something measurably needs it.
 *
 * THE CODA'S HOLD LANDS IN THE PLAYER, NOT IN THE `.vtt`, and that difference is why this source was
 * briefly deleted. A coda is appended LAST, so its span ends in the slide's final cue, and the hold is
 * spent in the gap AFTER a cue. `CaptionTrack.duration` is the last cue's END, so a `.vtt` derived
 * from it CANNOT REPRESENT silence after the final line — removing this source left
 * `examples/emphasis-narration.vtt` byte-identical, and that was read as "it buys nothing".
 *
 * It buys nothing THERE. The exported webpage player holds `c.g` on every cue INCLUDING the last, on
 * purpose — `lib/export/player-core.mjs` says so itself: "Held even for the last cue, so the slide
 * boundary does not land on the final syllable." Measured on a coda-shaped slide: the final cue takes
 * weight 2, `duration` is identical either way (6080 ms), and the gap the bake emits for that cue
 * goes 165 ms → 415 ms. A quarter-second of real silence after the punchline, in the file an author
 * actually sends someone — the surface that carries a voice.
 *
 * The lesson is about the MEASUREMENT, not the feature: the artifact that was checked is structurally
 * blind to the thing being checked for. A `.vtt` cannot show a trailing pause. Ask the player —
 * `docs/e2e/share-emphasis.spec.ts` now does, on a real downloaded artifact.
 *
 * NOT included, deliberately:
 *  • `mark-*` treatments — they are slide/component-level finishes (mark-check, mark-band, …), not
 *    per-phrase emphasis, so weighting them would hold a beat after most lines on a marked slide.
 *  • `em`/`i` — italic in this house style carries a term of art or a title, not stress.
 *  • a `big-number`'s figure — its value is the li's own text with nested lists stripped
 *    (speakBigNumber), not a wrappable element, so it needs a component-specific rule rather than a
 *    selector. It is the most obviously deserving case and it is the first thing to add next.
 */
const EMPHASIS_SOURCES = [
	// `.lat-label` is the lifted lead a `<strong>` used to be (W3): a kpi value, a decision tag.
	{ selector: 'strong, b, .lat-label', weight: 2 },
	{ selector: '.cell-coda > *', weight: 2 },
];

/** Shortest phrase worth marking. A one- or two-character match ("a", "of") would be both unlikely to
 *  be unique and pointless to hold a beat after; the uniqueness rule below would usually reject it
 *  anyway, and this makes the intent explicit rather than incidental. */
const MIN_EMPHASIS_CHARS = 3;

/**
 * Locate a section's emphasized phrases inside its already-built narration `text`, as Cadenza
 * `EmphasisSpan`s (char offsets, half-open).
 *
 * IT MATCHES BY UNIQUE SUBSTRING, AND THAT IS A DELIBERATE CHOICE OVER THREADING OFFSETS THROUGH THE
 * PROJECTION. The text is assembled by a dozen helpers that reorder as they go — speakStats fronts a
 * kpi's value ahead of its label, speakBigNumber strips nested lists — so carrying an offset from the
 * DOM to the output would mean touching every one of them, and an off-by-one anywhere would put a
 * pause in the wrong place. Searching the finished string instead leaves the text byte-identical
 * (no committed .vtt or golden moves) and confines the whole feature to this function.
 *
 * The price is that a phrase appearing TWICE cannot be located unambiguously — so it is skipped.
 * That asymmetry is the right one: a missed emphasis paces exactly like today, which is the behavior
 * this whole change is trying to improve on and therefore a safe floor. A misplaced one would put a
 * beat in the middle of a sentence, which reads as a defect. Emphasis is best-effort and never wrong.
 *
 * @param {Element} section
 * @param {string} text  the section's narration, as `projectDeckToSpeech` built it
 * @returns {{start:number,end:number,weight:number}[]}
 */
export function emphasisSpansFor(section, text) {
	const source = String(text ?? '');
	if (!section || !source) return [];
	const spans = [];
	const seen = new Set();
	for (const { selector, weight } of EMPHASIS_SOURCES) {
		for (const el of section.querySelectorAll(selector)) {
			// An accessible duplicate (a visually-hidden description, an SVG title) is not on the
			// slide twice for a listener — the same channels the narration itself skips.
			if (el.closest(SPEECH_SKIP_SELECTOR)) continue;
			const phrase = speechText(el);
			if (phrase.length < MIN_EMPHASIS_CHARS) continue;
			const at = source.indexOf(phrase);
			if (at < 0) continue; // the projection dropped or rewrote it — nothing to mark
			if (source.indexOf(phrase, at + 1) >= 0) continue; // ambiguous; see the docblock
			const key = `${at}:${phrase.length}:${weight}`;
			if (seen.has(key)) continue; // nested <strong> inside a coda, counted once
			seen.add(key);
			spans.push({ start: at, end: at + phrase.length, weight });
		}
	}
	return spans;
}

/**
 * WHERE EACH SENTENCE CAME FROM: the heading, paragraph, list item or table row a span of the
 * finished `text` was spoken from, as refs the Guide resolves (`lib/core/scene-resolve.mjs`):
 * `{ start, end, act, unit, id: { i }, label }`, `i` the element's ordinal among its kind on the
 * slide (`ordinalsOf`). engineering/decisions/2026-09-27-guide-storyboards.md §7.
 *
 * IT SEARCHES THE FINISHED TEXT, for the reason `emphasisSpansFor` gives: the text stays
 * byte-identical and no walker is touched. Each element's spoken form is rebuilt with the walker's
 * own helper (`renderListItems`, `tableRowSentences`, `terminate`) and located where a sentence can
 * begin. A form found twice, or overlapping a longer one already placed, is left unbound: an
 * unbound sentence reads its words as before, and a misplaced one would point at the wrong part.
 * A walker that reorders (a KPI says its value before its label) simply binds nothing.
 *
 * @param {Element} section
 * @param {string} text  the section's narration, as `projectDeckToScript` built it
 * @param {object|null} wordMap  the component's state words (`stateWordMapFor`)
 * @returns {{start:number,end:number,act:string,unit:string,id:{i:number},label:string}[]}
 */
export function bindingRefsFor(section, text, wordMap = null) {
	const source = String(text ?? '');
	if (!section || !source) return [];
	// The skip list holds `.masthead-lede` so the BODY walk never re-reads the lede; the lead reads
	// its eyebrow, heading and subtitle once, and those are bound like any other sentence. Anything
	// hidden ABOVE the lede (an `aside`, a header) still skips it.
	const skip = (el) => {
		const hidden = el.closest(SPEECH_SKIP_SELECTOR);
		if (!hidden) return false;
		return !hidden.matches('.masthead-lede') || !!hidden.parentElement?.closest(SPEECH_SKIP_SELECTOR);
	};
	// Each unit's ordinals, from one query apiece (`ordinalsOf`): asking per element was quadratic.
	const ordinals = Object.fromEntries(Object.entries(STRUCTURE_UNITS).map(([unit, spec]) => [unit, ordinalsOf(section, spec)]));
	const candidates = [];
	const add = (unit, el, spoken, act = 'visit') => {
		const phrase = String(spoken ?? '').trim();
		if (phrase.length < MIN_EMPHASIS_CHARS || skip(el)) return;
		const i = ordinals[unit].get(el);
		if (i) candidates.push({ unit, el, phrase, act, i });
	};
	// The first heading that is DRAWN: a chart's hidden screen-reader heading is not the slide's.
	const heading = [...ordinals.heading.keys()][0];
	if (heading) add('heading', heading, terminate(speechText(heading)), 'frame');
	for (const p of section.querySelectorAll(STRUCTURE_UNITS.paragraph.select)) add('paragraph', p, terminate(speechText(p)));
	for (const list of section.querySelectorAll('ul, ol')) {
		if (list.closest('li')) continue; // a nested list is spoken inside its parent item
		const lis = [...list.children].filter((li) => li.tagName === 'LI');
		renderListItems(list, wordMap).forEach((spoken, k) => {
			add('item', lis[k], terminate(spoken));
		});
	}
	for (const table of section.querySelectorAll('table')) {
		for (const { tr, sentence } of tableRowSentences(table, wordMap)) add('row', tr, sentence);
	}
	// Longest first, so a list item inside a paragraph-length read never claims part of a longer span.
	candidates.sort((a, b) => b.phrase.length - a.phrase.length);
	const taken = [];
	const refs = [];
	for (const c of candidates) {
		const at = startsOfSentence(source, c.phrase);
		if (at.length !== 1) continue; // absent, or said twice: ambiguous
		const start = at[0];
		const end = start + c.phrase.length;
		if (taken.some(([s, e]) => start < e && end > s)) continue;
		taken.push([start, end]);
		refs.push({ start, end, act: c.act, unit: c.unit, id: { i: c.i }, label: c.phrase.replace(/[.!?:;,]+$/, '').slice(0, 80) });
	}
	return refs.sort((a, b) => a.start - b.start);
}

/** Every offset where `phrase` occurs in `source` at a point a sentence can begin. */
function startsOfSentence(source, phrase) {
	const out = [];
	for (let at = source.indexOf(phrase); at >= 0; at = source.indexOf(phrase, at + 1)) {
		if (at === 0 || /\s/.test(source[at - 1])) out.push(at);
	}
	return out;
}

/**
 * The WEIGHTED SCRIPT — a section's narration text plus where its emphasis falls.
 *
 * This is the richer form `projectDeckToSpeech` is now a projection of, so the two cannot drift
 * (HARD RULE #1): the text a caller gets from either is the same string, built once, here.
 *
 * @param {Element[]} sections
 * @returns {{text:string, emphasis:{start:number,end:number,weight:number}[], refs:object[]}[]}
 */
export function projectDeckToScript(sections) {
	return sections.map((slide) => {
		// The placeholder reads as the article reads it (`withPlaceholderNotes`), so one deck says one thing.
		const section = withPlaceholderNotes(slide);
		const component = componentOf(section);
		const { text: heading } = headingOf(section, component);
		const eyebrow = eyebrowOf(section);
		const stage = stageOf(section);

		// Lead: eyebrow (context) then heading (frame) — reading order (§13 anchor). The eyebrow and
		// heading are ONE title unit (space-joined, sentence flow); the beat comes AFTER the lead,
		// before the body.
		const lead = [];
		if (eyebrow && eyebrow !== heading) lead.push(terminate(eyebrow));
		if (heading) lead.push(terminate(heading));
		// The subtitle completes the title unit, so it is read right after the heading, before the beat.
		const subtitle = subtitleOf(section);
		if (subtitle && subtitle !== heading && subtitle !== eyebrow) lead.push(terminate(subtitle));

		// The component's COMPONENT-KEYED state word map (F-B), or null (read no
		// state). obligation-matrix's `heat` variant only recolors — its marker
		// MEANINGS are identical to the default — so it uses the same map, no special
		// case.
		const wordMap = stateWordMapFor(component, section);

		// Primitive by class (F-C). A media component SKIPS its visual — heading +
		// eyebrow + any prose caption only, never the SVG.
		let body = '';
		if (component === 'kpi' || component === 'stats') body = speakStats(stage) || speakGeneric(stage, eyebrow, wordMap);
		else if (component === 'big-number') body = speakBigNumber(stage) || speakGeneric(stage, eyebrow, wordMap);
		else if (component === 'quote') body = speakQuote(stage) || speakGeneric(stage, eyebrow, wordMap);
		// `??`, not `||`, and the difference is the whole safety net. team-profile's walker
		// returns null for "there is no roster here, take the generic path" and '' for "I
		// walked the roster and it says nothing". `||` cannot tell those apart, so the
		// second case re-ran generic on the ORIGINAL, un-swapped stage and read back the
		// aria-hidden monogram this walker exists to silence — on the one path that fires
		// precisely when something unexpected turned up. The other walkers on these lines
		// keep `||` because they have no such distinction to make.
		else if (component === 'team-profile') body = speakTeamProfile(stage, eyebrow, wordMap) ?? speakGeneric(stage, eyebrow, wordMap);
		// collage: the prose, then the photos' alt text, because the photos ARE the slide and a listener
		// would otherwise hear a title and a paragraph about pictures they are never told about.
		else if (component === 'collage') body = speakCollage(stage, eyebrow, wordMap);
		else if (MEDIA_COMPONENTS.has(component)) body = speakGeneric(stage, eyebrow, wordMap); // prose caption only; visual skipped
		else body = speakGeneric(stage, eyebrow, wordMap);
		// A picture the LAYOUT placed (an `image` slide's photo panel, a `bleed` background) is a `.lattice-bg` panel, which the
		// walk above never reads, and speaks its record's words too: the title, then the description (decision 13). Never one inside a plugin's
		// drawing (forged words, §4.11).
		const panels = [...section.querySelectorAll('.lattice-bg[data-lattice-media]')]
			.filter((p) => !p.closest('[data-lattice-plugin]'))
			.map(mediaSentences)
			.filter(Boolean);
		if (panels.length) body = [body, panels.join(' ')].filter((t) => t?.trim()).join('\n\n');

		// The lead is one title unit; the body carries its own `\n\n` beats between blocks. Place a
		// paragraph beat between lead and body, then normalize (blocks kept, other whitespace cleaned).
		const leadStr = lead.join(' ');
		// The coda closes the slide, so it is spoken last — after the body, as its own paragraph
		// block(s) so the beat before it is the paragraph tier rather than a sentence pause.
		// `body` is passed so a coda the component's walker ALREADY spoke is not repeated.
		const coda = speakCoda(section, body);
		const text = normalizeProjected([leadStr, body, coda].filter(Boolean).join('\n\n'));
		return { text, emphasis: emphasisSpansFor(section, text), refs: bindingRefsFor(section, text, wordMap) };
	});
}

/**
 * A deck's per-slide narration TEXT. Unchanged in shape and in bytes — it is
 * `projectDeckToScript(...).map(s => s.text)`, so every existing caller (the CLI export, the live
 * Studio, the player bundle) keeps the exact `string[]` it had. A caller that wants the emphasis
 * reaches for `projectDeckToScript` instead.
 *
 * @param {Element[]} sections
 * @returns {string[]}
 */
export function projectDeckToSpeech(sections) {
	return projectDeckToScript(sections).map((s) => s.text);
}

export default { projectDeckToProse, projectDeckToScript, projectDeckToSpeech };
