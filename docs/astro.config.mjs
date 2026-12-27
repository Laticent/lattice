// @ts-check

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { unified } from '@astrojs/markdown-remark';
import react from '@astrojs/react';
import sitemap from '@astrojs/sitemap';
import starlight from '@astrojs/starlight';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'astro/config';
import { BRAND } from '../lib/core/brand.mjs';
import { isIndexable, MOVED_ROUTES } from './src/lib/discovery.mjs';
import { makeLastmod } from './src/lib/lastmod.mjs';
import { assetVersion } from './src/playground/asset-version.mjs';
import { oldBrowserCheck } from './src/plugins/old-browser-check.mjs';
import rehypeScrollableTables from './src/plugins/rehype-scrollable-tables.mjs';
import viteCjsLibDev from './src/plugins/vite-cjs-lib-dev.mjs';
import drawFrameCors from './src/plugins/vite-draw-frame-cors.mjs';
import eagerCompileHint from './src/plugins/vite-eager-compile-hint.mjs';
import vitePublicEsmDev from './src/plugins/vite-public-esm-dev.mjs';

// Emits dist/chunk-graph.json: for every CLIENT-environment JS chunk, its
// facadeModuleId (source entry, if any), moduleIds (bundled sources), static
// `imports` + `dynamicImports` (as chunk fileNames), and associated CSS —
// straight off Rollup's own OutputChunk objects in `writeBundle`, so it works
// regardless of Astro's own `manifest: false` override for the SSR/prerender
// build (vite-build-config.js) and Astro's own internal `.vite/manifest.json`
// (vite-plugin-ssr-assets.js), which it deletes after use and only covers CSS.
// scripts/inject-modulepreload.mjs reads this file after `astro build` to
// resolve each app island's full transitive chunk list (walking only static
// `imports`, never `dynamicImports` — those are intentionally lazy, e.g.
// Foundry's React.lazy tab) and hint the browser to fetch them in parallel
// instead of discovering them one BFS depth-level at a time via client:only's
// dynamic import() chain. Deleted by that script once consumed — never ships.
/** @returns {import('vite').Plugin} */
function chunkGraphPlugin() {
	return {
		name: 'feybon:chunk-graph',
		// `applyToEnvironment` is marked `@experimental` in Vite's own types, but
		// is already load-bearing for several of Vite's OWN built-in plugins
		// (vite:esbuild-transpile, vite:manifest, …) — unlikely to be casually
		// dropped. `environment.name === 'client'` matches Astro's literal client
		// environment name (ASTRO_VITE_ENVIRONMENT_NAMES.client in Astro's own
		// core/constants.js) for the Astro/Vite majors pinned today; if a future
		// bump silently changes either, this plugin would apply too broadly
		// (writing chunk-graph.json from the SSR/prerender build instead of — or
		// as well as — the client build) rather than erroring, so a version bump
		// across a MAJOR of either package is worth a quick recheck here.
		applyToEnvironment(environment) {
			return environment.name === 'client';
		},
		writeBundle(options, bundle) {
			/** @type {Record<string, {facadeModuleId: string|null, moduleIds: string[], imports: string[], dynamicImports: string[], css: string[]}>} */
			const graph = {};
			for (const [fileName, chunk] of Object.entries(bundle)) {
				if (chunk.type !== 'chunk') continue;
				graph[fileName] = {
					facadeModuleId: chunk.facadeModuleId || null,
					moduleIds: chunk.moduleIds || [],
					imports: chunk.imports || [],
					dynamicImports: chunk.dynamicImports || [],
					css: chunk.viteMetadata ? Array.from(chunk.viteMetadata.importedCss || []) : [],
				};
			}
			const outDir = options.dir || path.dirname(options.file ?? '');
			fs.mkdirSync(outDir, { recursive: true });
			fs.writeFileSync(path.join(outDir, 'chunk-graph.json'), JSON.stringify(graph));
		},
	};
}

// Production home: https://feybon.com — a GitHub Pages site on a CUSTOM
// DOMAIN, so it serves at the ROOT (base '/'), not under the old project-page
// path. Cloudflare Pages PR previews serve at the root of their
// *.pages.dev host too. So the base is '/' in EVERY environment now — the
// old project-page base (the repository's name) is retired (it 301-
// redirects to the custom domain once it's attached in repo Settings → Pages).
//
// `site` is the canonical origin used for sitemap / og:url / absolute links.
// Precedence: an explicit SITE_URL wins (set this in the Cloudflare project's
// env vars so a preview's canonical URLs can point at the domain rather than
// the *.pages.dev deployment host); otherwise fall back to the per-deployment
// CF_PAGES_URL on Cloudflare, or the feybon.com production origin.
const onCloudflare = Boolean(process.env.CF_PAGES);
// One `git log` pass at config load (~1 s with history; nothing on a shallow clone).
const lastmodFor = makeLastmod(fileURLToPath(new URL('..', import.meta.url)));
// `astro preview` serves only the built, public `dist`, so it may send `Access-Control-Allow-Origin: *` on everything; the DEV server can read
// the repo, so it gets the narrow plugin instead (src/plugins/vite-draw-frame-cors.mjs, which says why the draw frame needs the header).
// (scripts/preview-e2e.mjs runs the preview in-process and sets the same header itself.)
const IS_PREVIEW = process.argv.includes('preview');

export default defineConfig({
	site: process.env.SITE_URL || (onCloudflare ? process.env.CF_PAGES_URL : 'https://feybon.com'),
	base: '/',
	// Every URL that moved, old → new: a renamed, retired or merged page forwards to the one that
	// covers it now instead of a 404. The map and the build check that keeps it complete live in
	// src/lib/discovery.mjs (MOVED_ROUTES). The site serves at the root base everywhere, so each
	// destination is a plain root-relative path.
	redirects: { ...MOVED_ROUTES },
	// Scoped <style> selectors wrap their scope in :where(), so they add no specificity and every
	// unlayered site override (feybon.css hosting SiteHeader inside Starlight's bar, among others)
	// wins as written. Starlight set this for us until 0.43 dropped it; under Astro's default
	// ('attribute') each scoped rule gained a class of weight and the docs top bar broke on phones.
	scopedStyleStrategy: 'where',
	// HTML navigation is cheap, so warm it everywhere: every internal <a>
	// prefetches its destination on hover/focus (the `hover` strategy). The one
	// expensive asset — the ~554KB-gz engine bundle — is NOT covered here; it
	// has its own connection-first policy (src/lib/prefetch-engine.ts, wired via
	// <EngineWarm>) so we never speculatively spend it on a constrained link.
	prefetch: { prefetchAll: true, defaultStrategy: 'hover' },
	server: IS_PREVIEW ? { headers: { 'Access-Control-Allow-Origin': '*' } } : {},
	// `server.fs.allow: ['..']` lets the dev server resolve repo files above the
	// docs root (e.g. map-complete.js's lib/layouts basemap JSON). The pure
	// authoring engines (lint-core/review-core/scorecard) and the Theme/Layout
	// Studio cores are CommonJS that Vite's dev server can't transform when a
	// source file is fetched over /@fs — its module.exports reads as no `default`
	// export and the importing <script> block dies. So the browser consumes them
	// through committed esbuild bundles (authoring-core / theme-core /
	// layout-core .generated.js) that load in dev AND ship in the build; no
	// CJS→ESM build nudge is needed. See tools/build-authoring-core.js.
	//
	// One CJS leaf is NOT reached through a generated bundle: `lib/core/front-matter-key.js`,
	// which the ESM `lib/core/resolve-motion.mjs` default-imports and the Studio's
	// WebpageOptionsPanel pulls in over /@fs. Rollup interops that fine, the dev server does
	// not, and the failure takes the whole Studio island down (#2119). `viteCjsLibDev` is the
	// dev-only shim for exactly that shape — see its header for why `optimizeDeps.include`
	// does not do the job.
	vite: {
		// The profiling build also keeps layout names readable (no minification), so the report names subtrees.
		...(process.env.FEYBON_REACT_PROFILE === '1' ? { build: { minify: false } } : {}),
		server: { fs: { allow: ['..'] } },
		// The preview server serves only the built `dist`, which is public; its CORS is the one-line `server.headers` above, so Vite's is off here.
		preview: { cors: false },
		// The versioned asset directory, for a module that needs an engine asset before the page has
		// loaded the engine: the lint core (src/playground/lint-core-source.js) loads `esm/lint.js` from
		// it. The build runs `sync:playground` first, so it names this build's hash. assetVersion(), not
		// assetBase(): the config also loads where nothing is synced yet (`astro sync` under `typecheck`),
		// and assetBase() throws there by design. A build that really has no hash still fails, at the
		// first page that names the engine through engineAsset().
		// `__FEYBON_E2E_HOOKS__`: true only in `npm run build:e2e` (npm names the running script in npm_lifecycle_event, on
		// every platform), the build Playwright serves locally and in CI. Test-only hooks sit behind it, so the production
		// build (`npm run build`) replaces it with `false` and the minifier drops them: the hook names are absent from
		// `dist/` (a check: grep the built chunks for `__feybonLiveFeedHold`).
		define: {
			__FEYBON_ASSET_BASE__: JSON.stringify(assetVersion() ? `/playground/v/${assetVersion()}/` : '/playground/'),
			__FEYBON_E2E_HOOKS__: JSON.stringify(process.env.npm_lifecycle_event === 'build:e2e'),
		},
		// Cadenza imports the FTT format by package name; the site reads it as SOURCE, the same
		// alias docs/vitest.config.ts carries (its comment has the why).
		// `dedupe`: the narration encoder (lib/core/narration-encode.mjs) imports the MP3 encoder by
		// name from outside this project, and the site bundles this project's copy, as vitest does.
		// FEYBON_REACT_PROFILE=1 builds against React DOM's profiling build, so every fiber carries its render time
		// in production. Measurement only (scripts/react-mount-profile.mjs); a normal build never sets it, and the alias
		// and the unminified output above are both absent from it.
		resolve: {
			alias: [
				{ find: '@laticent/battuta', replacement: path.resolve(import.meta.dirname, 'src/lib/battuta/index.ts') },
				// A lens's cut keeps its slides' full-deck places (lib/core/lente-places.mjs). The site's stand-in loads the rewrite on
				// demand, for a deck that could hold a positional rule, so it is no boot weight (docs/src/lib/lens-places.ts).
				{ find: /^\.\/lente-places-load\.js$/, replacement: path.resolve(import.meta.dirname, 'src/lib/lente-places-load-stub.js') },
				...(process.env.FEYBON_REACT_PROFILE === '1' ? [{ find: /^react-dom\/client$/, replacement: 'react-dom/profiling' }] : []),
			],
			dedupe: ['@breezystack/lamejs', 'markdown-it'],
		},
		// Module (ESM) workers, not the default IIFE: the PDF export worker
		// (src/components/studio/export/pdf-export-worker.js) bundles jspdf, whose internal
		// dynamic imports force a code-splitting worker build — which Rollup
		// refuses under IIFE. Every browser that has OffscreenCanvas (the worker
		// path's feature gate) also has module workers, and the main thread falls
		// back to the in-thread build elsewhere.
		// In a folder of their own: the service worker lets Chromium answer a page's `/_astro/<file>` straight from its
		// store, and only a page can report a file that store lacks (public/sw.js, DIRECT). What a worker loads must
		// therefore keep going through the service worker, which stores it on the way.
		worker: { format: 'es', rolldownOptions: { output: { entryFileNames: '_astro/worker/[name]-[hash].js', chunkFileNames: '_astro/worker/[name]-[hash].js' } } },
		// Tailwind v4 via its first-party Vite plugin. The entry stylesheet
		// (src/styles/tailwind.css) imports only the theme + utilities layers —
		// Preflight is OFF on purpose (see that file's header + the migration
		// decision doc §0). It carries the shadcn ↔ Feybon token bridge.
		plugins: [
			drawFrameCors(),
			tailwindcss(),
			chunkGraphPlugin(),
			// The Studio's startup scripts: its island, and the renderer that mounts it.
			eagerCompileHint(['/src/components/studio/StudioIsland.tsx', '/@astrojs/react/dist/client.js']),
			viteCjsLibDev(path.resolve(import.meta.dirname, '..')),
			// Dev only: serves the engine staged under public/ to the site's runtime `import()`,
			// which the dev server otherwise refuses with a 500. See the plugin's header.
			vitePublicEsmDev(),
		],
	},
	// Markdown-wide rehype: give every content table a tab stop so its horizontal
	// scroll is reachable without a pointer (WCAG 2.1.1). See the plugin's header for
	// why it adds a tabindex and NOT a role.
	// Astro 7 made Satteri the default Markdown processor and DEPRECATED the
	// `markdown.rehypePlugins` shorthand this used to pass. The shorthand still works
	// — astro builds this same `unified()` processor from it and warns on every run —
	// but it does so by importing `@astrojs/markdown-remark`, which astro 7 no longer
	// installs and which reached us only as a transitive dependency of Starlight's
	// `@astrojs/mdx`. A WCAG fix should not rest on another package's dependency
	// graph, so the processor is named here and the package is a direct dependency.
	//
	// This keeps TODAY's pipeline exactly — unified/remark, not Sätteri — and the
	// built site is byte-identical across the change, all 92 pages. Moving to Sätteri
	// means porting the plugin to its `hastPlugins` API and re-verifying every page;
	// that is its own change, not a rider on a dependency bump.
	markdown: {
		processor: unified({ rehypePlugins: [rehypeScrollableTables] }),
	},
	integrations: [
		// The old-browser check in the <head> of every page (src/plugins/old-browser-check.mjs).
		oldBrowserCheck(),
		// Our own sitemap, declared so Starlight does not add its unfiltered one (it adds
		// @astrojs/sitemap only when no integration of that name is present). The filter drops
		// every page that also says `noindex`, so the site never asks a crawler to index a page
		// it tells the same crawler not to index. The list and the check that keeps it true:
		// src/lib/discovery.mjs, scripts/check-discovery.mjs (#3207). Starlight's own copy also
		// passes its i18n locales; the site has none. Adding locales means passing `i18n` here.
		// `lastmod` is each page's main-content source's last commit, and is omitted entirely on a
		// shallow checkout rather than stamped with today's date (src/lib/lastmod.mjs).
		sitemap({
			filter: (page) => isIndexable(new URL(page).pathname),
			serialize: (item) => {
				const date = lastmodFor(new URL(item.url).pathname);
				return date ? { ...item, lastmod: date } : item;
			},
		}),
		starlight({
			title: BRAND.product,
			// No Pagefind: ⌘K searches the site's MiniSearch index, built after this by scripts/build-search-index.mjs
			// (the search bake-off, engineering/decisions/2026-12-12-search-library-bakeoff.md §Decision). Starlight still
			// marks each docs page `data-pagefind-body`, which that index reads as "this page belongs in site search".
			pagefind: false,
			// Browser-tab icon: the 1.3KB vector mark (replaced a 26KB 512² PNG).
			// Both this and the in-page header/footer logo (an <img> →
			// feybon-mark-min.svg) are light/dark adaptive via
			// @media(prefers-color-scheme:dark). See design/logo/README.md.
			favicon: '/favicon.svg',
			// Webfonts are self-hosted (src/styles/fonts.css → the vendored woff2),
			// so there is no Google Fonts host to preconnect to and nothing
			// render-blocking on the critical path. (Was a preconnect pair here +
			// in <ResourceHints> for the old google-fonts @import.)
			components: {
				// Re-skin the docs zone as part of the one website (not a bolted-on
				// subsite). Header becomes the site topbar (brand · global nav ·
				// search · palette · light/dark); ThemeProvider sets palette+mode
				// pre-paint from the shared localStorage keys; Sidebar prepends a
				// mobile-only "Site" nav group so the hamburger never dead-ends at
				// the logo; MobileMenuFooter is emptied to leave one control surface.
				Header: './src/components/Header.astro',
				// Head adds a schema.org Article record beside Starlight's own tags — the
				// half of the Blink reading-mode signal the site was missing (it already
				// emits `og:type=article`). See the layout for scope and why the
				// standalone routes are deliberately not in it.
				Head: './src/components/DocsHead.astro',
				ThemeProvider: './src/components/ThemeProvider.astro',
				Sidebar: './src/components/Sidebar.astro',
				MobileMenuFooter: './src/components/MobileMenuFooter.astro',
			},
			logo: { src: './public/favicon.svg', alt: 'Feybon' },
			description:
				'A slide-deck engine that renders boardroom-ready PDFs from plain Markdown. Themed layouts, Mermaid diagrams, WCAG AA throughout.',
			customCss: ['./src/styles/feybon.css'],
			// Code blocks (Expressive Code). The frame/chrome already tracks the
			// palette because `useStarlightUiThemeColors` binds it to --sl-color-*
			// (which we remap to the site tokens). The default syntax theme
			// (night-owl) is a saturated cool blue that fights the warmer palettes,
			// so swap in the restrained, low-saturation Vitesse pair: it sits
			// calmly inside ANY of the 14 palettes. We keep the UI-theme-color
			// binding ON (it defaults off once `themes` is set) so the frame stays
			// palette-bound; only the token hues come from Vitesse. The accent-
			// driven bits (focus ring, copy button, active-tab indicator, selection,
			// scrollbar) are bound to var(--accent) in feybon.css (.expressive-code).
			expressiveCode: {
				themes: ['vitesse-light', 'vitesse-dark'],
				useStarlightUiThemeColors: true,
			},
			social: [
				{ icon: 'github', label: 'GitHub', href: 'https://github.com/Laticent/feybon' },
			],
			// The docs sidebar is now docs-only: one coherent learning track,
			// Introduction → Get started → Guides. The apps (Playground, Drawing
			// Board, Workbench) and the Layouts reference live in the primary
			// nav (src/lib/nav.mjs) — they were previously duplicated here as a
			// "Tools" group, which (together with the old "Get started"/"Guides"
			// top links) is what made the mobile menu stack two overlapping navs.
			// Principles now sits up front under Introduction, and the "Docs"
			// nav entry lands on the Overview hub that also cards into it.
			sidebar: [
				{
					label: 'Introduction',
					items: [
						{ label: 'Overview', slug: 'overview' },
						{ label: 'What is Feybon?', slug: 'introduction' },
						{ label: 'Principles', slug: 'principles' },
						{ label: 'Pentimento', slug: 'pentimento' },
						{ label: 'The story', slug: 'story' },
					],
				},
				{
					label: 'Get started',
					items: [{ label: 'Getting started', slug: 'getting-started' }],
				},
				{
					label: 'Guides',
					items: [
						{ label: 'Authoring decks', slug: 'guides/authoring' },
						{ label: 'Deck settings', slug: 'guides/deck-settings' },
						{ label: 'Palettes', slug: 'guides/themes' },
						{ label: 'Using the command line', slug: 'guides/cli' },
						{ label: 'Writing a code package', slug: 'guides/code-packages' },
					],
				},
				{
					// Type is first-class, like themes: the model, the concepts and the portable version.
					// The binding contract stays engineering/typography.md; these pages link to it, not restate it.
					label: 'Typography',
					items: [
						{ label: 'Overview', slug: 'typography' },
						{ label: 'How we think about type', slug: 'typography/concepts' },
						{ label: 'Typography anywhere', slug: 'typography/anywhere' },
					],
				},
				{
					// Elements that sit INSIDE a line of text: state marks, pills, sparks and avatars.
					// One group because they are one syntax family (inline code, one dispatcher
					// in lib/core/inline-code-directives.js, one `\` escape), and a new inline
					// form lands here rather than in Guides, whose pages cover the whole deck.
					label: 'Inline elements',
					items: [
						{ label: 'Things you put in a line', slug: 'guides/inline' },
						{
							// How to say status on a slide: state marks, pills, status words and
							// label sets. A track read in order, not a reference, because the
							// confusion it exists to prevent is between neighbors (a mark vs a
							// pill, `[!]` vs `[ ]`), and a neighbor only makes sense once you have
							// met the thing beside it. Its cheat sheet is a lookup page, so it lives
							// under Reference, not in this track (see there).
							label: 'Status and labels',
							items: [
								{ label: 'Saying status on a slide', slug: 'guides/status' },
								{ label: 'The six answers', slug: 'guides/status/answers' },
								{ label: 'Marks in layouts', slug: 'guides/status/marks-in-layouts' },
								{ label: 'Pills you place', slug: 'guides/status/pills' },
								{ label: 'Pills a layout places', slug: 'guides/status/component-pills' },
								{ label: 'Upgrading an older deck', slug: 'guides/status/upgrading' },
							],
						},
						{ label: 'Sparks', slug: 'guides/inline/sparks' },
						{ label: 'Avatars', slug: 'guides/inline/avatars' },
					],
				},
				{
					// Lookup pages, as opposed to the learning tracks above: read a Guide once,
					// in order; come back to Reference when you know what you want and need
					// the exact spelling. Each Guide links to its Reference page.
					// EVERY CHEAT SHEET LIVES HERE AND ONLY HERE. A cheat sheet is a lookup page,
					// and listing it both in its guide's group and here showed one page twice in
					// one sidebar; the guides link to their cheat sheet in the text instead.
					label: 'Reference',
					items: [
						{ label: 'Front matter', slug: 'reference/front-matter' },
						{ label: 'CLI', slug: 'reference/cli' },
						{ label: 'Switches', slug: 'reference/switches' },
						{ label: 'Requirements', slug: 'reference/requirements' },
						{ label: 'Status and labels cheat sheet', slug: 'guides/status/cheat-sheet' },
						{ label: 'Sparks cheat sheet', slug: 'guides/inline/sparks-cheat-sheet' },
						{ label: 'Avatars cheat sheet', slug: 'guides/inline/avatars-cheat-sheet' },
						{ label: 'Questions and answers', slug: 'faq' },
					],
				},
				{
					// TRUST — what Feybon guarantees about privacy, security, accessibility and where it
					// runs, for the reader vetting it (an architect, a security reviewer). Privacy is
					// written by hand; the other three are generated from requirements.yml by
					// tools/build-requirements.js, each ID linking to its entry on Requirements (#4109, option A).
					label: 'Trust',
					items: [
						{ label: 'Privacy', slug: 'privacy' },
						{ label: 'Security', slug: 'trust/security' },
						{ label: 'Accessibility', slug: 'trust/accessibility' },
						{ label: 'Support', slug: 'trust/support' },
					],
				},
				{
					// The CRAFT track — how to MAKE the three things a deck is dressed in:
					// a theme (color), a layout (layout), a finish (finish layer). It is
					// deliberately its own group rather than more "Guides" pages: Guides
					// teach you to USE what ships, Craft teaches you to author your own,
					// and each track is a learning sequence you read in order rather than
					// a reference you dip into. Nineteen of the 25 pages carry a live lab (CraftLab)
					// so the reader edits real CSS against a real slide.
					label: 'Craft',
					items: [
						{ label: 'Make it yours', slug: 'craft' },
						{
							label: 'Themes',
							items: [
								{ label: 'Theme anatomy', slug: 'craft/themes/anatomy' },
								{ label: 'The token tour', slug: 'craft/themes/tokens' },
								{ label: 'The rest of the colors', slug: 'craft/themes/rest' },
								{ label: 'Build your first theme', slug: 'craft/themes/first-theme' },
								{ label: 'Contrast and readability', slug: 'craft/themes/contrast' },
								{ label: 'Light and dark', slug: 'craft/themes/light-dark' },
								{ label: 'Colors for charts and diagrams', slug: 'craft/themes/categorical' },
								{ label: 'Ship your theme', slug: 'craft/themes/checklist' },
							],
						},
						{
							label: 'Layouts',
							items: [
								{ label: 'Layout anatomy', slug: 'craft/components/anatomy' },
								{ label: 'Slots and the skeleton', slug: 'craft/components/slots' },
								{ label: 'Build your first layout', slug: 'craft/components/first-component' },
								{ label: 'The three CSS rules', slug: 'craft/components/css-rules' },
								{ label: 'How much fits', slug: 'craft/components/capacity' },
								{ label: 'Ship your layout', slug: 'craft/components/checklist' },
							],
						},
						{
							label: 'Finishes',
							items: [
								{ label: 'Finish anatomy', slug: 'craft/finishes/anatomy' },
								{ label: 'The four layers', slug: 'craft/finishes/layers' },
								{ label: 'Build your first finish', slug: 'craft/finishes/first-finish' },
								{ label: 'Screen and print', slug: 'craft/finishes/screen-and-print' },
								{ label: 'Ship your finish', slug: 'craft/finishes/checklist' },
							],
						},
						{
							// The finished artifacts. A learner following a track sees only
							// fragments of the file they are building, so there is nowhere to
							// check their own work against — these are that.
							label: 'Worked examples',
							items: [
								{ label: 'A finished theme', slug: 'craft/examples/theme' },
								{ label: 'A finished component', slug: 'craft/examples/component' },
								{ label: 'A finished finish', slug: 'craft/examples/finish' },
							],
						},
						{ label: 'When something looks wrong', slug: 'craft/troubleshooting' },
						{ label: 'Glossary', slug: 'craft/glossary' },
					],
				},
				{
					// The engine's design MODEL — distinct from the FFM standard below.
					// The concept map is the umbrella over the whole four-decision system;
					// the Form model is the structural detail of one decision (Layout). Both
					// mirror in-repo design docs (design/concepts.md, design/forms.md)
					// with a canonical-source banner, like every authored docs page.
					// Kept out of "Specification" so that group reads purely as the FFM
					// standard, not "the standard AND the model".
					label: 'The model',
					items: [
						{ label: 'The concept map', slug: 'model/concepts' },
						{ label: 'The Form model', slug: 'model/form-model' },
					],
				},
				{
					// The owned FFM standard, published as its own group so it reads as
					// a standard, not internal docs. Two registers: the plain-words
					// front door first (authored prose), then the normative specs
					// (generated from spec/*.md by tools/build-spec-docs.js — never
					// hand-edited here, so the site can't drift from the canonical spec).
					label: 'Specification',
					items: [
						{ label: 'Understanding FFM', slug: 'spec/understanding-ffm' },
						{ label: 'FFM 1.0 (spec)', slug: 'spec/ffm' },
						{ label: 'Diagnostic Protocol', slug: 'spec/diagnostics' },
						{ label: 'FTT 1.0 (timing track)', slug: 'spec/ftt' },
						{ label: 'PALETTE 1.0 (palette contract)', slug: 'spec/palette' },
						{ label: 'FPM 1.0 (plugin contract)', slug: 'spec/plugins' },
					],
				},
			],
		}),
		// React renderer for the shadcn/ui islands. Astro stays the page-shell
		// owner; React hydrates only where a `client:*` directive marks an
		// interactive island (see the migration decision doc §0/§4.3).
		react(),
	],
});
