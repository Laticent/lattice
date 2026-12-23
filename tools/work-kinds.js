/**
 * tools/work-kinds.js — the kind of work a change is, read from the files it touches.
 *
 * One source for the path rules (HARD RULE #15): `npm run evidence` (tools/evidence-plan.js) names the
 * kinds a diff touches and pre-fills its proof plan from the profiles table, and the dataset's
 * `profile.mjs` (engineering/decisions/2026-12-19-verification-profiles/) sorts 1,114 carded PRs by
 * the same rules. The profiles themselves live in engineering/workflow/pre-merge-card.md §Verification
 * profiles; this file says only which kind a path belongs to.
 *
 * Order matters: most user-visible risk first. Each file has one kind, the first that matches it, so
 * `docs/src/components/studio/` is Studio UI, never also the docs site. `primaryKind` is the first kind
 * any file has, which is what the dataset was sorted by. `kindsOf` is every kind the files have, for a
 * change that spans several. `tests only` and `docs only` are fallbacks: a test or a doc that rides
 * with real work belongs to that work, so they count only when nothing else matched.
 */

/** @type {Array<[string, (f: string) => boolean]>} */
const KINDS = [
	['export', (f) => /^lib\/export\//.test(f) && !/\.generated\./.test(f)],
	['slide layout', (f) => /^lib\/(layouts|layout|forms)\//.test(f) || (/^lib\/base\/.*\.css$/.test(f) && !/base\.tokens\.css$/.test(f)) || f === 'lattice.css'],
	['theme token', (f) => /^palettes\//.test(f) || /^lib\/(tokens|theme)\//.test(f) || /^lib\/base\/base\.tokens\.css$/.test(f)],
	['finish', (f) => /^lib\/finishes\//.test(f)],
	['chart / diagram', (f) => /^lib\/plugins\//.test(f)],
	['engine', (f) => /^lib\/(engine|core|runtime|integrations|transformers|typography|motion|adaptive)\//.test(f) || f === 'lattice.js'],
	['desktop', (f) => /^desktop\//.test(f)],
	['studio ui', (f) => /^docs\/src\/(components\/(studio|playground|ui|catalog|craft|map-rail|model|proto)|lib|playground|styles)\//.test(f)],
	['docs site', (f) => /^docs\/src\/(pages|content|components)\//.test(f)],  // rename-vocabulary: keep (docs/src/components/ is the site's React UI)
	['lint / authoring', (f) => /^lib\/authoring\//.test(f)],
	['ci', (f) => /^\.github\//.test(f)],
	['workflow tooling', (f) => /^(tools|\.claude)\//.test(f) || /^engineering\/(workflow|operating-mode|hard-rules|roles|fleet)/.test(f) || f === 'CLAUDE.md'],
	['tests only', (f) => /^(test|docs\/e2e)\//.test(f)],
	['docs only', (f) => /\.md$/.test(f)],
];

const FALLBACKS = new Set(['tests only', 'docs only']);
const OTHER = 'other';

/** One file's kind: the first rule it matches, or null. */
const kindOfFile = (f) => (KINDS.find(([, m]) => m(f)) || [null])[0];

/** The first kind any of the files matches: the dataset's one kind per PR. */
function primaryKind(files) {
	return (KINDS.find(([, m]) => files.some(m)) || [OTHER])[0];
}

/** Every kind the files have, in KINDS order; a fallback kind only when no real kind matched. */
function kindsOf(files) {
	const own = new Set(files.map(kindOfFile));
	const hit = KINDS.map(([k]) => k).filter((k) => own.has(k));
	const real = hit.filter((k) => !FALLBACKS.has(k));
	if (real.length) return real;
	return hit.length ? [hit[0]] : [OTHER];
}

module.exports = { KINDS, OTHER, kindOfFile, kindsOf, primaryKind };
