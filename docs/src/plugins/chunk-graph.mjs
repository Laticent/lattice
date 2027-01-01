// Walking a client build's files by what they import. Two readers, so the Studio's startup files are one set: the preload
// links (scripts/inject-modulepreload.mjs) and the compile hint (vite-eager-compile-hint.mjs). `graph` maps a file name to
// `{ facadeModuleId, imports, dynamicImports, css }`, as astro.config.mjs's `chunkGraphPlugin` writes it.

/** True if a chunk's facadeModuleId ends with `sourceSuffix` (normalized for Windows paths). */
function chunkMatchesSuffix(chunk, sourceSuffix) {
	return Boolean(chunk.facadeModuleId?.replace(/\\/g, '/').endsWith(sourceSuffix));
}

/** Find the chunk fileName whose facadeModuleId ends with `sourceSuffix`. */
export function findEntryChunk(graph, sourceSuffix) {
	for (const [fileName, chunk] of Object.entries(graph)) {
		if (chunkMatchesSuffix(chunk, sourceSuffix)) return fileName;
	}
	return null;
}

/** BFS over a single chunk's STATIC `imports`, merging into the given sets (mutates them). */
function walkStaticClosure(graph, startFileName, jsChunks, cssFiles) {
	const queue = [startFileName];
	const seen = new Set([...jsChunks, startFileName]);
	jsChunks.add(startFileName);
	while (queue.length > 0) {
		const fileName = queue.shift();
		const chunk = graph[fileName];
		// A fileName can be added to jsChunks (below/by a caller) before we get
		// here to look it up — if `graph` never had a matching entry (shouldn't
		// happen: it's built from the same Rollup bundle these references come
		// from), degrade gracefully rather than mirroring findEntryChunk's throw:
		// aborting the WHOLE island's optimization over one stray reference is
		// worse than a slightly-incomplete preload set. processEntry's own
		// integrity check still catches it if that fileName ends up injected
		// as an href with no file on disk.
		if (!chunk) continue;
		for (const css of chunk.css) cssFiles.add(css);
		for (const dep of chunk.imports) {
			if (seen.has(dep)) continue;
			seen.add(dep);
			jsChunks.add(dep);
			queue.push(dep);
		}
	}
}

/**
 * Resolves an entry's transitive STATIC-import closure — INCLUDING the entry
 * itself: it's the one chunk the astro-island's runtime discovers only via
 * the opaque `component-url` attribute (a dynamic import() from inline
 * hydration bootstrap code Vite can't see either), so without it the single
 * highest-value hint — start fetching the entry the instant <head> parses,
 * instead of waiting for the custom element's connectedCallback to even run
 * — would be missing.
 *
 * `eagerDynamicImportSuffixes` (optional): dynamic-import targets, reached
 * from ANY chunk in the static closure, whose facadeModuleId matches one of
 * these suffixes are ALSO walked (their own static closure merged in) —
 * despite being reached via `import()` — because they're known to load
 * automatically in practice, not gated by user action (see ENTRIES' comment
 * for the concrete case). Every other dynamicImport is left alone, so
 * genuinely-conditional code (a lazy tab) stays lazy.
 */
export function resolveTransitiveDeps(graph, entryFileName, eagerDynamicImportSuffixes = []) {
	const jsChunks = new Set();
	const cssFiles = new Set();
	walkStaticClosure(graph, entryFileName, jsChunks, cssFiles);

	if (eagerDynamicImportSuffixes.length > 0) {
		// Fixed-point loop: an eager chunk's own static closure could itself
		// dynamic-import another eager-allowlisted chunk. jsChunks.size only
		// ever grows here (walkStaticClosure is additive), so this terminates.
		let grew = true;
		while (grew) {
			grew = false;
			for (const fileName of [...jsChunks]) {
				const chunk = graph[fileName];
				if (!chunk) continue;
				for (const dynDep of chunk.dynamicImports) {
					if (jsChunks.has(dynDep)) continue;
					const dynChunk = graph[dynDep];
					if (!dynChunk) continue;
					if (eagerDynamicImportSuffixes.some((suffix) => chunkMatchesSuffix(dynChunk, suffix))) {
						walkStaticClosure(graph, dynDep, jsChunks, cssFiles);
						grew = true;
					}
				}
			}
		}
	}

	return { jsChunks: [...jsChunks], cssFiles: [...cssFiles] };
}

/** Every file that starting the modules in `entrySuffixes` loads: each one's own file and all it imports statically. Throws when one has no file. */
export function startupFiles(graph, entrySuffixes) {
	return new Set(
		entrySuffixes.flatMap((suffix) => {
			const entry = findEntryChunk(graph, suffix);
			if (!entry) throw new Error(`no file in the client build starts from ${suffix}. Did it move?`);
			return resolveTransitiveDeps(graph, entry).jsChunks;
		}),
	);
}
