// Presentation grouping for the component reference. The engine's disk buckets
// (lib/layouts/<bucket>/<name>/) group by Function — what a slide DOES for
// the audience — which scatters look-alikes (every split-* lands in a different
// bucket; "charts" is only the narrow chart/ bucket). For BROWSING, a
// shape/material taxonomy reads more intuitively. This is a presentation lens
// only: it never moves files or changes URLs.
//
// Used at build time (Astro frontmatter) to SSR the default grouping, and the
// same orders are shipped to the client (component-browser.js) so the "Group
// by" switch can re-group without a round trip.

// Ordered families. Each component appears in at most one. Keep split-* whole and
// let "Charts & diagrams" be the broad data-viz family.
//
// COVERAGE IS NOT GATED, and the comment here used to say otherwise — it claimed
// "every one of the 52 components is covered (see test below in the page build)".
// Both halves were wrong: the count had drifted (the list carries more than that
// now), and no test enforces coverage. Stated plainly instead of restating a number
// that rots: if you add a component and want it browsable by SHAPE, add it here.
//
// What has changed is the cost of forgetting. `familyOf()` now falls back to the
// component's engine BUCKET before 'other', so an uncurated component lands in a
// plausible family instead of one nobody named — a dropped chart reaches the picker
// with no edit to this file. That is a floor, not a substitute for curation: the
// bucket lens is coarser than the shape lens, which is why this list exists.
export const FAMILY_DEFS = [
	{ key: 'titles', label: 'Titles & breaks', members: ['title', 'divider', 'closing', 'topic'] },
	{ key: 'statements', label: 'Statements', members: ['big-number', 'content', 'quote'] },
	{ key: 'numbers', label: 'Numbers & KPIs', members: ['kpi', 'stats'] },
	{ key: 'lists', label: 'Lists & inventories', members: ['list', 'list-tabular', 'checklist', 'agenda', 'actors', 'glossary', 'list-steps', 'logo-wall', 'q-and-a'] },
	{ key: 'cards', label: 'Cards', members: ['cards-grid', 'cards-stack'] },
	{ key: 'compare', label: 'Compare', members: ['compare-prose', 'table', 'decision', 'matrix-2x2', 'redline', 'verdict-grid', 'pricing'] },
	{ key: 'timelines', label: 'Timelines & roadmaps', members: ['timeline-list', 'roadmap'] },
	{ key: 'charts', label: 'Charts & diagrams', members: ['bar', 'bullet', 'line', 'scatter', 'slope', 'stacked-bar', 'waterfall', 'tower', 'risk-matrix', 'histogram', 'ep-curve', 'journey', 'gantt', 'kanban', 'piechart', 'progress', 'quadrant', 'radar', 'state-chart', 'flowchart', 'word-cloud', 'diagram', 'funnel', 'heatmap', 'map', 'hub-spoke'] },
	// `columns` and `rows` are the pane HOSTS (bucket `arrangement`); they file here, beside the other
	// split slides, where a side-by-side slide is looked for (owner ruling, 2026-09-29).
	{ key: 'splits', label: 'Split layouts', members: ['split-panel', 'split-compare', 'columns', 'rows'] },
	{ key: 'code', label: 'Code', members: ['code', 'compare-code'] },
	// Math is its OWN family, not a lodger in "Code & math". It is a distinct
	// substance — `substance: prose` with a typeset equation as the argument, against
	// code's `snippet` — it is its own engine bucket, its own URL space
	// (/layouts/math/math) and its own gallery, and it is the only component whose
	// body is rendered by a third-party typesetter (KaTeX; MathJax on the Marp
	// surface). Sharing a heading with code made it the smaller half of someone
	// else's family on the one surface where a reader browses by shape.
	{ key: 'math', label: 'Math', members: ['math'] },
	{ key: 'legal', label: 'Legal', members: ['authority-chain', 'citation-card', 'obligation-matrix', 'regulatory-update', 'statute-stack'] },
	{ key: 'images', label: 'Images', members: ['image'] },
];

const NAME_TO_FAMILY = new Map();
for (const def of FAMILY_DEFS) for (const n of def.members) NAME_TO_FAMILY.set(n, def.key);

// The engine bucket each family absorbs when a component is not named above. This is
// the SAFETY NET, not the taxonomy: FAMILY_DEFS stays hand-curated because it encodes
// editorial judgment no manifest field carries (math is its own family rather than a
// lodger in "Code & math"; split-* is kept whole). What it must not do is drop a
// NEW component into a bucket nobody named — a dropped chart used to land in 'other'
// and vanish from the docs picker, one of the six rosters a folder-drop silently
// missed. See engineering/decisions/2026-09-13-projected-rosters.md.
export const BUCKET_FALLBACK_KEYS = [
	['chart', 'charts'],
	['diagram', 'charts'],
	['imagery', 'images'],
	['math', 'math'],
	['code', 'code'],
	['legal', 'legal'],
	['comparison', 'compare'],
	['anchor', 'titles'],
];
const BUCKET_FALLBACK = new Map(BUCKET_FALLBACK_KEYS);

/**
 * Family key for a component. Prefers the curated FAMILY_DEFS membership; falls back
 * to the component's engine bucket so a component nobody has curated yet is still
 * browsable, and only then to 'other'.
 * @param {string} name
 * @param {string} [bucket]  the manifest's bucket (or function), when the caller has it
 */
export function familyOf(name, bucket) {
	return NAME_TO_FAMILY.get(name) || (bucket ? BUCKET_FALLBACK.get(bucket) : undefined) || 'other';
}

// Purpose lens (the 7 audience purposes, then `arrangement`) + Content lens orders,
// mirrored to the client. Labels are Title Case. `arrangement` is the pane hosts'
// purpose (`columns`, `rows`): they do nothing by themselves — their panes do the
// work — so they get a group of their own (owner ruling, 2026-09-29).
const PURPOSE_ORDER = ['anchor', 'statement', 'inventory', 'comparison', 'progression', 'evidence', 'imagery', 'arrangement'];
const CONTENT_ORDER = ['prose', 'structure', 'series', 'graph', 'mixed'];
const tc = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
/** A manifest's lead line: its untitled first `whenToUse` entry (lib/layouts `layoutLead`), or ''. */
const leadOf = (m) => {
	const first = Array.isArray(m.whenToUse) ? m.whenToUse[0] : null;
	return first && first.title === undefined ? first.body || '' : '';
};

/**
 * Build the flat catalog the nav + index browse from.
 * @param {object[]} manifests  loadAll() output
 * @param {(m:object)=>string} bucketOf  manifestBucket
 */
export function buildCatalog(manifests, bucketOf) {
	const labelOf = new Map(FAMILY_DEFS.map((d) => [d.key, d.label]));
	return manifests
		.map((m) => {
			const family = familyOf(m.name, bucketOf(m));
			return {
				name: m.name,
				bucket: bucketOf(m),
				purpose: m.purpose,
				content: m.content,
				frame: m.frame,
				family,
				familyLabel: labelOf.get(family) || 'Other',
				description: m.description || '',
				// Carried for the intent ranker (intent-search.ts), not for browse: the
				// manifest's "use this when…" lead line is the second-strongest match signal
				// after `description`, and nothing else on the client has it.
				lead: leadOf(m),
				tags: Array.isArray(m.tags) ? m.tags : [],
				// The everyday words an author types (2026-11-23-search-by-meaning.md); the shared search core indexes them.
				searchTerms: Array.isArray(m.searchTerms) ? m.searchTerms : [],
			};
		})
		.sort((a, b) => a.name.localeCompare(b.name));
}

/** The lens definitions shipped to the client (id, label, ordered keys). */
export function buildLenses() {
	return [
		{ id: 'family', label: 'Family', field: 'family', order: FAMILY_DEFS.map((d) => ({ key: d.key, label: d.label })) },
		{ id: 'purpose', label: 'Purpose', field: 'purpose', order: PURPOSE_ORDER.map((k) => ({ key: k, label: tc(k) })) },
		{ id: 'content', label: 'Content', field: 'content', order: CONTENT_ORDER.map((k) => ({ key: k, label: tc(k) })) },
		{ id: 'az', label: 'A–Z', field: null, order: null },
	];
}

/**
 * Group a catalog (already filtered/ordered) by a lens. Shared by SSR and the
 * client so both produce identical structure.
 * @returns {{key:string,label:string,items:object[]}[]}
 */
export function groupCatalog(items, lensId) {
	const lens = buildLenses().find((l) => l.id === lensId) || buildLenses()[0];
	if (lens.id === 'az') {
		const groups = new Map();
		for (const it of items) {
			const letter = (it.name[0] || '#').toUpperCase();
			if (!groups.has(letter)) groups.set(letter, []);
			groups.get(letter).push(it);
		}
		return [...groups.keys()]
			.sort()
			.map((letter) => ({ key: letter, label: letter, items: groups.get(letter) }));
	}
	const out = [];
	for (const { key, label } of lens.order) {
		const members = items.filter((it) => it[lens.field] === key);
		if (members.length) out.push({ key, label, items: members });
	}
	// Anything the lens order didn't account for (defensive).
	const seen = new Set(lens.order.map((o) => o.key));
	const rest = items.filter((it) => !seen.has(it[lens.field]));
	if (rest.length) out.push({ key: 'other', label: 'Other', items: rest });
	return out;
}
