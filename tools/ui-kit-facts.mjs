// ui-kit-facts.mjs — the mechanical facts of one ui kit file, read from its source.
//
// The ui kit (docs/src/components/ui, published as Laticent/kits `ui/`) gives every kit file a
// `<name>.manifest.json`. Its prose (purpose, keyboard contract, states) is written by hand; the facts
// below are read from the code, so the manifest test (test/unit/ui-kit/manifests.test.js) can hold each manifest to its
// source. The S3 kit build reads the same facts. Pure: a source string in, plain data out.

/** Strip block and line comments, so a token or import named in a comment does not count. Strings that
 *  contain `//` (a URL) are kept: a line comment starts only after whitespace or at a line's start. */
export function stripComments(src) {
	return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:"'`\w])\/\/.*$/gm, '$1');
}

/** Every module specifier the file imports from: static imports, `export … from`, and a dynamic or type-only
 *  `import('./x')`. A file loaded on demand still has to be copied, or the app fails to type-check (ui-kit inbox
 *  motion test, 2026-12-23: swipe-dismiss-hook and touch-overlay left theirs out). */
function specifiers(code) {
	const out = new Set();
	for (const m of code.matchAll(/\b(?:import|export)\b[^;'"`]*?\bfrom\s*["']([^"']+)["']/g)) out.add(m[1]);
	for (const m of code.matchAll(/\bimport\s*["']([^"']+)["']/g)) out.add(m[1]);
	for (const m of code.matchAll(/\bimport\s*\(\s*["']([^"']+)["']\s*\)/g)) out.add(m[1]);
	return out;
}

/** The npm package a bare specifier names: `radix-ui`, `@scope/pkg`, `react-dom/client` → `react-dom`. */
function packageOf(spec) {
	const parts = spec.split('/');
	return spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0];
}

/** Names the file exports as values or types, sorted. */
function exportsOf(code) {
	const names = new Set();
	for (const m of code.matchAll(/\bexport\s+(?:default\s+)?(?:async\s+)?(?:function|const|let|class|type|interface)\s+([A-Za-z_$][\w$]*)/g)) names.add(m[1]);
	for (const m of code.matchAll(/\bexport\s+(?:type\s+)?\{([^}]*)\}/g)) {
		for (const part of m[1].split(',')) {
			const name = part.trim().split(/\s+as\s+/).pop()?.replace(/^type\s+/, '').trim();
			if (name) names.add(name);
		}
	}
	return [...names].sort();
}

/** CSS custom properties the file names (reads or sets): `var(--x)`, Tailwind's `(--x)` and `[--x]` forms. Tailwind's own
 *  `--tw-*` and Radix's `--radix-*` (Radix sets those itself) are not tokens a host has to supply. */
function cssVarsOf(code) {
	const out = new Set();
	for (const m of code.matchAll(/(?<![\w-])--([a-z][a-z0-9-]*)/g)) {
		const name = `--${m[1]}`;
		if (name.startsWith('--tw-') || name.startsWith('--radix-')) continue;
		out.add(name);
	}
	return [...out].sort();
}

/** A string as a literal inside a RegExp: every metacharacter escaped, the backslash first among them. */
const escapeRegExp = (s) => s.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&');

/** Bridge colors the file's Tailwind classes use (`bg-primary`, `text-muted-foreground/80`, `ring-ring`),
 *  given the bridge's color names (components/ui/tokens.css `@theme inline` `--color-*`). */
function themeColorsOf(code, bridge) {
	const names = [...bridge].sort((a, b) => b.length - a.length);
	const alt = names.map(escapeRegExp).join('|');
	const re = new RegExp(`(?<![\\w-])(?:bg|text|border(?:-[trblxyse])?|ring|ring-offset|inset-ring|inset-shadow|outline|fill|stroke|divide|placeholder|from|via|to|shadow|accent|caret|decoration)-(${alt})(?![\\w-])`, 'g');
	const out = new Set();
	for (const m of code.matchAll(re)) out.add(m[1]);
	return [...out].sort();
}

/** The bridge's color names, read from components/ui/tokens.css: every `--color-<name>:` in its `@theme inline` block. */
export function bridgeColors(tailwindCss) {
	const block = /@theme\s+inline\s*\{([\s\S]*?)\n\}/.exec(tailwindCss);
	if (!block) throw new Error('components/ui/tokens.css: no @theme inline block');
	return new Set([...block[1].matchAll(/--color-([a-z0-9-]+)\s*:/g)].map((m) => m[1]));
}

/**
 * The facts of one kit file.
 * @param {string} src the file's source
 * @param {Set<string>} bridge the bridge's color names
 */
export function factsOf(src, bridge) {
	const code = stripComments(src);
	const npm = new Set();
	const ui = new Set();
	const lib = new Set();
	for (const spec of specifiers(code)) {
		if (spec.startsWith('@/components/ui/')) ui.add(spec.slice('@/components/ui/'.length));
		else if (spec.startsWith('./')) ui.add(spec.slice(2).replace(/\.(tsx?|mjs)$/, ''));
		else if (spec.startsWith('@/lib/')) lib.add(spec.slice('@/lib/'.length));
		else if (!spec.startsWith('.') && !spec.startsWith('@/')) npm.add(packageOf(spec));
		else lib.add(spec);
	}
	return {
		exports: exportsOf(code),
		npm: [...npm].sort(),
		ui: [...ui].sort(),
		lib: [...lib].sort(),
		cssVars: cssVarsOf(code),
		themeColors: themeColorsOf(code, bridge),
	};
}
