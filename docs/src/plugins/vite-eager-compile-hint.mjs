import { startupFiles } from './chunk-graph.mjs';

/** The hint. Chromium reads it only above a file's first code. */
export const EAGER_COMPILE_HINT = '//# allFunctionsCalledOnLoad';

/** The modules that start the Studio: its island, and the renderer that mounts it. */
export const STUDIO_STARTUP = ['/src/components/studio/StudioIsland.tsx', '/@astrojs/react/dist/client.js'];

/**
 * Asks Chromium to compile an app's startup scripts whole, so its saved compiled code covers them.
 *
 * Chromium compiles a function when it first runs, and saves a script's compiled code soon after the script's top level
 * has run. React calls most of the Studio's functions later than that, so they were missing from the saved copy and were
 * compiled again on every launch. A file that starts with `//# allFunctionsCalledOnLoad` is compiled whole, off the main
 * thread where Chromium can, and saved whole (Chrome 136 and later; V8's "explicit compile hints"). Every other browser
 * reads the line as a comment. The numbers: engineering/decisions/2026-12-27-studio-repeat-launches.md.
 *
 * WHICH SCRIPTS. The file of each of `entries`, and every file it reaches through static imports: what the browser runs at
 * startup. It is read from the built files, not from the source modules: startup can import a barrel of modules whose
 * unused half is built into a panel's file. A file split, moved or renamed needs no edit here. Once the site is written,
 * scripts/inject-modulepreload.mjs reads the same files back, and fails the build when one of them does not open with the hint.
 *
 * WHY THREE HOOKS. Only `renderChunk` sees every file and its imports. `augmentChunkHash` counts the hint toward the file's
 * name, so an immutable URL never changes its bytes. `generateBundle` writes it, last: the minifier would strip it, and
 * Vite puts a table of preloads at the top of some files, while Chromium reads the hint only above the first code.
 *
 * @param {string[]} entries  path suffixes of the modules that start the app. Each must have a file in the client build.
 * @returns {import('vite').Plugin}
 */
export default function eagerCompileHint(entries) {
	/** The startup files by the names they have while rendering. `generateBundle` sees the final names. @type {Set<string>} */
	let startup = new Set();
	/** @param {Array<{ fileName: string, facadeModuleId: string | null, imports: string[] }>} files */
	const reached = (files) => startupFiles(Object.fromEntries(files.map(({ fileName, facadeModuleId, imports }) => [fileName, { facadeModuleId, imports, css: [] }])), entries);
	return {
		name: 'feybon:eager-compile-hint',
		apply: 'build',
		applyToEnvironment: (environment) => environment.name === 'client',
		renderStart() {
			startup = new Set();
		},
		renderChunk(_code, _chunk, _options, meta) {
			if (!startup.size) startup = reached(Object.values(meta.chunks));
			return null;
		},
		augmentChunkHash: (chunk) => (startup.has(chunk.fileName) ? EAGER_COMPILE_HINT : undefined),
		generateBundle: {
			order: 'post',
			handler(_options, bundle) {
				const files = Object.values(bundle).filter((file) => file.type === 'chunk');
				const names = reached(files);
				for (const file of files) if (names.has(file.fileName)) file.code = `${EAGER_COMPILE_HINT}\n${file.code}`;
			},
		},
	};
}
