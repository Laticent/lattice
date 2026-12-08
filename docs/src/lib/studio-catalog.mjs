// The Studio's component catalog payload — ONE builder, two consumers.
//
// Built at BUILD TIME from the committed machine manifest (`dist/docs/components.json`)
// and trimmed to what the Studio actually needs: the insert palette, the Lattice primer,
// the reader-lens suggester, and the per-slide drawer's validity data.
//
// WHY IT IS A MODULE AND NOT INLINE IN studio.astro (2026-08-17 loading audit §5, §9.3):
// this payload is ~180KB raw / ~35KB gz, and serialized into the island's `props`
// attribute it made up 72% of a 433KB HTML document — parse-blocking work on every
// launch, to serve a gallery the user may never open. It is now emitted ONCE as a
// static asset (`src/pages/studio/component-catalog.json.ts`) and fetched after
// hydration, while `studio.astro` inlines only the NAME list (~1KB), which is the one
// part the editor's lint needs from the first frame.
//
// Resolve from process.cwd() (docs/ at build), NOT import.meta.url — under `astro build`
// the caller's frontmatter is bundled into a chunk whose URL no longer sits at src/pages/,
// so a relative walk misses and the catch silently empties the catalog.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pickGrammarVariants } from './mastro-knowledge.js';

/**
 * The trimmed component catalog, or [] when the manifest cannot be read.
 *
 * `root` is the REPO root. It defaults to the docs-site case (cwd is `docs/`
 * under `astro build`), which is why the default walks one level up. It is a
 * parameter so `tools/build-agent-kit.mjs` can call the SAME builder from the
 * repo root instead of restating this mapping — the published agent kit and the
 * Studio's own primer are then the same bytes by construction (HARD RULE #1).
 */
export function buildStudioCatalog(root = join(process.cwd(), '..')) {
	try {
		const catalog = JSON.parse(readFileSync(join(root, 'dist/docs/components.json'), 'utf8'));
		// Variants whose AUTHORING GRAMMAR differs from the base skeleton (e.g.
		// `list-tabular metric` → ``1. Name `value```) are not in components.json — they are
		// derived from the live manifest by `pickGrammarVariants`. The primer's authoring rules
		// TELL the model to match a variant's own skeleton when one is shown, so shipping the
		// primer without these instructs it to look for content that is never there.
		let variantSkeletonsByName = {};
		// Each variant's OWN documented slide (`variantDocs[v].sample`), and the variants it acts only
		// beside (`variantKinds[v].requires`). The add-slide gallery inserts the sample, never "skeleton
		// + token": `list roman` on the base `-` skeleton is inert and lints (the add-slide census,
		// 2026-12-07), while every documented sample is lint-clean (slot-contract.test.js). Reshape adds
		// a variant's `requires`, so picking `roman` on a list slide writes `principles roman`.
		let variantSamplesByName = {};
		let variantRequiresByName = {};
		try {
			const req = createRequire(import.meta.url);
			const { loadAll } = req(join(root, 'lib/components', 'index.js'));
			for (const m of loadAll()) {
				const picked = pickGrammarVariants(m);
				if (picked?.length) variantSkeletonsByName[m.name] = picked;
				const samples = Object.fromEntries((m.variants || []).flatMap((v) => (m.variantDocs?.[v]?.sample ? [[v, String(m.variantDocs[v].sample)]] : [])));
				if (Object.keys(samples).length) variantSamplesByName[m.name] = samples;
				const requires = Object.fromEntries(Object.entries(m.variantKinds || {}).flatMap(([v, k]) => (k?.kind === 'requires' && k.requires?.length ? [[v, [...k.requires]]] : [])));
				if (Object.keys(requires).length) variantRequiresByName[m.name] = requires;
			}
		} catch {
			variantSkeletonsByName = {};
			variantSamplesByName = {};
			variantRequiresByName = {};
		}
		return (catalog.components || [])
			.map((c) => ({
				name: c.name,
				bucket: c.bucket,
				// The semantic role axes the reader-lens suggester keys off (function/form).
				function: c.function || '',
				form: c.form || '',
				// The add-slide gallery (SlidePicker) filters on these + shows `purpose` in its
				// detail rail; without them the shared search core throws on undefined `tags`.
				substance: c.substance || '',
				tags: Array.isArray(c.tags) ? c.tags : [],
				searchTerms: Array.isArray(c.searchTerms) ? c.searchTerms : [],
				purpose: c.purpose || '',
				description: c.description || '',
				// The add-slide gallery's tile name, where the class reads worse ("Two columns"), and a
				// host's `hosts` (its body is two panes), as components.json carries them.
				...(c.label ? { label: c.label } : {}),
				...(c.hosts ? { hosts: c.hosts } : {}),
				// The layouts the manifest names as near alternatives, each with its "use when" line: Compose's
				// layout menu offers them on a slide (LayoutMenu.tsx), so the reason to switch travels with the choice.
				...(Array.isArray(c.related) && c.related.length
					? { related: c.related.filter((r) => r?.name).map((r) => ({ name: String(r.name), when: String(r.when || '') })) }
					: {}),
				// The Lattice primer (mastro-knowledge.js `layoutBlock`) reads `summary`,
				// `slots`, `capacity` and `variantSkeletons`. `slots` needs reshaping:
				// components.json keys it by slot name, the primer walks an array.
				summary: c.description || '',
				...(c.capacity ? { capacity: c.capacity } : {}),
				slots: Object.entries(c.slots || {}).map(([slotName, v]) => ({
					name: slotName,
					required: !!v.required,
					// Compose's pane gallery reads a slot's selector to tell whether a pane's text
					// already fills it (lib/compose/pane-needs.ts `paneNeedsFrom`).
					...(v.selector ? { selector: String(v.selector) } : {}),
					description: String(v.description || '').slice(0, 240),
				})),
				...(variantSkeletonsByName[c.name] ? { variantSkeletons: variantSkeletonsByName[c.name] } : {}),
				// Prose-density budget (axis/soft/hard). The engine review's density findings key
				// off it via `densityOf`; without it those findings vanish from the assessment.
				...(c.density ? { density: c.density } : {}),
				skeleton: String(c.skeleton || ''),
				// Per-component validity data for the per-slide drawer: which variants / family
				// modifiers / axes this layout accepts, so the drawer only offers controls that
				// resolve at render time (never a disabled graveyard).
				variants: Array.isArray(c.variants) ? c.variants : [],
				...(Array.isArray(c.variantAxes) && c.variantAxes.length ? { variantAxes: c.variantAxes } : {}),
				...(variantSamplesByName[c.name] ? { variantSamples: variantSamplesByName[c.name] } : {}),
				...(variantRequiresByName[c.name] ? { variantRequires: variantRequiresByName[c.name] } : {}),
				effectiveVariants: Array.isArray(c.effectiveVariants) ? c.effectiveVariants : [],
				familyModifiers: Array.isArray(c.familyModifiers) ? c.familyModifiers : [],
				// `_class:` completion data (tools/build-docs-portal.js): the slide parts this
				// layout has, its manifest opt-outs, and how often authors use each modifier on it.
				...(Array.isArray(c.surfaces) ? { surfaces: c.surfaces } : {}),
				...(c.variantSurfaces ? { variantSurfaces: c.variantSurfaces } : {}),
				...(Array.isArray(c.inertSurfaces) ? { inertSurfaces: c.inertSurfaces } : {}),
				excludedModifiers: Array.isArray(c.excludedModifiers) ? c.excludedModifiers : [],
				modifierUsage: c.modifierUsage && typeof c.modifierUsage === 'object' ? c.modifierUsage : {},
				...(Array.isArray(c.focusAxes) && c.focusAxes.length ? { focusAxes: c.focusAxes } : {}),
			}))
			.filter((c) => c.name && c.skeleton);
	} catch {
		return [];
	}
}
