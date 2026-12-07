// On-demand engine styles for the Playground (E3 of engineering/decisions/2026-10-18-on-demand-styles.md).
//
// `dist/lattice-min.css` is 936 KiB (117 KB gzipped) and a deck uses a median 21% of it. `dist/styles-min/`
// cuts it into 187 ordered modules, and `lib/core/style-needs-scan.mjs` says which of them a rendered
// document needs. This loader is the browser half: it fetches the index and the always-needed modules
// first, scans the HTML the engine rendered, fetches the modules that HTML needs, and hands the host
// the CSS to register as the `lattice` theme. It is a style sink (HARD RULE #22): every module is
// passed through `sanitizeStyleText` as it arrives, and the registered text reaches the frame only
// through `docStyleText`, which sanitizes the composed sheet again.
//
// THE UNION ONLY GROWS. Each scan adds modules; none is dropped within a session. Deleting a component
// from the source then re-adding it never reloads anything, and the host recomposes the sheet only when a scan
// brings in a module the base does not have yet (`ensureFor` answers `grew`), which is one recompose (`restyle()`)
// in the cold case and almost never after that.
//
// HINTS ONLY WARM. `warm(markdown)` reads the class words of each one-line `@meta{…}` record and starts fetching the modules
// those classes name, in parallel with the engine bundle. It never adds anything to the registered
// set: the rendered HTML decides that. (Markdown alone misses modules on 6 of 9 decks; the note, §4.)
//
// Pane decks (`<lat-pane>`) are styled by selectors the engine rewrites per deck, so the raw module
// selectors cannot be asked about that document: the scan falls back to the token filter for them.

import { CLASS_VOCAB } from '../../../lib/core/meta-keys.mjs';
import { sanitizeStyleText } from '../../../lib/core/sanitize-style-text.mjs';
import { neededModules, scanDocument } from '../../../lib/core/style-needs-scan.mjs';

type Alt = [string[], string[], string[], string[]];
type IndexEntry = {
	id: string;
	always: boolean;
	alts: Alt[];
	requires: number[];
	defines?: string[];
	sel?: (string[] | null)[];
	/** Custom-property rules: needed when one of `alts` is met AND a reader is (a module in `by`, or the document text naming one of `props`). */
	cond?: { alts: Alt[]; sel?: (string[] | null)[]; props: string[]; by: number[] };
};
type Needs = {
	version: number;
	/** The floor modules as ONE file (`/*@lat-module N*\/` before each), built at sync time. Optional. */
	floorFile?: string;
	/** `bundle?m=` : an endpoint that returns the listed module indexes as one such file. Needs a function or origin to compose it. Optional. */
	bundleBase?: string;
	verified: boolean;
	/** Module indexes to load at start besides the always-needed ones: the modules most decks end up needing, so they load in parallel with the engine instead of after the first render (tools/style-needs-common.js). Optional. */
	floor?: number[];
	runtime: { c: string[]; a: string[] };
	modules: { id: string; file: string; bytes: number }[];
	index: IndexEntry[];
};

/** What the host puts around the slides that the engine's HTML does not carry. */
export type ScanShell = {
	/** The opening of the document, through `<body>` (the `<html>` attributes the host sets). */
	open: string;
	/** Markup the host writes before the slides inside `<body>` (the texture `<defs>`). */
	prefix: string;
	/** Classes and attributes the host's own scripts add later (the fit agent, the click agent). */
	runtime: { c?: string[]; a?: string[]; t?: string[]; i?: string[] };
};

export type StyleLoaderStats = {
	indexBytes: number;
	modulesLoaded: number;
	modulesTotal: number;
	bytesLoaded: number;
	bytesTotal: number;
	scans: number;
	lastScanMs: number;
};

/**
 * How the loader asks for modules. `modules`: one request per module (what shipped first). `floor`: the start-up set as
 * one prebuilt static file, later modules one request each (needs no server logic). `bundle`: the start-up set as one file
 * AND every later batch of modules as one request to a composing endpoint (needs a function or origin that can concatenate).
 */
export type FetchMode = 'modules' | 'floor' | 'bundle';

const MODULE_MARK = /\/\*@lat-module (\d+)\*\/\n/;

/** Split a bundle body into `[module index, css]` pairs. */
function splitBundle(text: string): [number, string][] {
	const parts = text.split(MODULE_MARK);
	const out: [number, string][] = [];
	for (let k = 1; k + 1 < parts.length; k += 2) out.push([Number(parts[k]), parts[k + 1]]);
	return out;
}

export function createStyleLoader(stylesBase: string, opts: { indexName?: string; shell?: ScanShell | (() => ScanShell | undefined); wholeAbove?: number; fetchMode?: FetchMode; predict?: 'source' | number[] } = {}) {
	const indexName = opts.indexName || 'needs.json';
	const fetchMode: FetchMode = opts.fetchMode || 'modules';
	// Past this share of the sheet's bytes, modules cost more than the one file: each is a request, and
	// small files gzip worse (the 120-slide gallery needs 75% of the sheet and measured 130 KB on the wire
	// in 105 requests, against 116 KB in one). The loader then says so and the host loads the whole sheet.
	const wholeAbove = opts.wholeAbove ?? 0.55;
	let needs: Needs | null = null;
	let indexPromise: Promise<Needs> | null = null;
	const texts = new Map<number, Promise<string>>();
	/** The same text, once it has arrived (the synchronous `css()` reads this). */
	const resolved = new Map<number, string>();
	/** Modules whose text has arrived AND that the host has been told about. */
	const included: boolean[] = [];
	let signature = '0';
	let indexBytes = 0;
	let scans = 0;
	let lastScanMs = 0;
	/** The slides the last COMPLETED scan read; a scan that threw leaves it unset so the next render retries. */
	let lastScanned = '';
	let lastSheetLength = -1;
	/** The Markdown the first render will draw, set by `hint` before `ready` runs; read once, to guess the modules it needs. */
	let hintSource: string | null = null;

	/** The modules the Markdown seems to need: its tokens against the index. */
	async function guessFromSource(n: Needs, markdown: string): Promise<number[]> {
		// Loaded on demand: the guess is an opt-in experiment, and the eager bundle must not carry it (the route budget).
		const { scanMarkdown } = await import('../../../lib/core/style-markdown-scan.mjs');
		const tokens = scanMarkdown(markdown);
		const flags = neededModules(n.index, tokens, undefined, { c: n.runtime.c, a: n.runtime.a, t: [], i: [], text: markdown }) as boolean[];
		return flags.flatMap((f, i) => (f ? [i] : []));
	}

	function loadIndex(): Promise<Needs> {
		if (!indexPromise) {
			indexPromise = fetch(stylesBase + indexName)
				.then((r) => {
					if (!r.ok) throw new Error('style index (' + r.status + ')');
					return r.text();
				})
				.then((text) => {
					indexBytes = text.length;
					const n = JSON.parse(text) as Needs;
					if (n.version !== 1 || n.modules.length !== n.index.length) throw new Error('style index: unknown shape');
					needs = n;
					return n;
				})
				.catch((e) => {
					indexPromise = null; // a transient failure must not poison later renders
					throw e;
				});
		}
		return indexPromise;
	}

	function moduleText(n: Needs, i: number): Promise<string> {
		let p = texts.get(i);
		if (!p && n.modules[i].bytes === 0) {
			// A module that minifies to nothing (an empty `_theme` stub, a component with no rules): no request.
			resolved.set(i, '');
			p = Promise.resolve('');
			texts.set(i, p);
		}
		if (!p) {
			p = fetch(stylesBase + n.modules[i].file)
				.then((r) => {
					if (!r.ok) throw new Error('style module ' + n.modules[i].id + ' (' + r.status + ')');
					return r.text();
				})
				// HARD RULE #22: CSS text becomes markup if it carries a `</style`. Neutralized per module,
				// on arrival, so nothing downstream ever holds an unguarded copy.
				.then((t) => {
					const safe = sanitizeStyleText(t);
					resolved.set(i, safe);
					return safe;
				})
				.catch((e) => {
					texts.delete(i);
					throw e;
				});
			texts.set(i, p);
		}
		return p;
	}

	function markIncluded(n: Needs, add: number[]) {
		for (const i of add) included[i] = true;
		signature = n.index.reduce((h, _m, i) => (included[i] ? (Math.imul(h ^ (i + 1), 16777619) >>> 0) : h), 2166136261).toString(36);
	}

	/** One request for several modules: the body is split, each part sanitized, and each module's promise settles from it. */
	function fetchBundle(n: Needs, ids: number[]): void {
		const url = stylesBase + (n.bundleBase || 'bundle?m=') + ids.join(',');
		const body = fetch(url).then((r) => {
			if (!r.ok) throw new Error('style bundle (' + r.status + ')');
			return r.text();
		});
		for (const i of ids) {
			const p = body
				.then((text) => {
					const hit = splitBundle(text).find(([k]) => k === i);
					if (!hit) throw new Error('style bundle lacks module ' + n.modules[i].id);
					const safe = sanitizeStyleText(hit[1]); // HARD RULE #22, per module, on arrival
					resolved.set(i, safe);
					return safe;
				})
				.catch((e) => {
					texts.delete(i);
					throw e;
				});
			texts.set(i, p);
		}
	}

	function include(n: Needs, wanted: number[]): Promise<boolean> {
		const add = wanted.filter((i) => !included[i]);
		if (!add.length) return Promise.resolve(false);
		// Several modules the loader does not have yet, and an endpoint to compose them: ONE request.
		const fresh = add.filter((i) => !texts.has(i) && n.modules[i].bytes > 0);
		if (fetchMode === 'bundle' && n.bundleBase && fresh.length > 1) fetchBundle(n, fresh);
		return Promise.all(add.map((i) => moduleText(n, i))).then(() => {
			markIncluded(n, add);
			return true;
		});
	}

	/** Fetch the index and the floor: the always-needed modules plus the ones most decks need. Idempotent. */
	async function ready(): Promise<void> {
		const n = await loadIndex();
		// The floor is closed over `requires`, like a scan: a floor module that mentions a keyframe,
		// face or property another module defines needs that module too.
		const want = new Set<number>(n.floor || []);
		n.index.forEach((m, i) => {
			if (m.always) want.add(i);
		});
		// A guess at what the first render will need, so those modules join the start-up set and the first render is the only
		// one: `predict: 'source'` reads the Markdown (`scanMarkdown`), a list of indexes is taken as given (an experiment's
		// oracle). A miss costs nothing but the scan-and-render-again the loader does anyway; a deck whose guess is most of the
		// sheet is left to that scan, like `ensureFor`'s whole-sheet line.
		if (opts.predict) {
			const guess = Array.isArray(opts.predict) ? opts.predict : hintSource == null ? [] : await guessFromSource(n, hintSource);
			const total = n.modules.reduce((a, m) => a + m.bytes, 0);
			const held = n.modules.reduce((a, m, i) => a + (want.has(i) || guess.includes(i) ? m.bytes : 0), 0);
			if (total > 0 && held / total <= wholeAbove) for (const i of guess) want.add(i);
		}
		for (const i of want) for (const j of n.index[i].requires) want.add(j);
		const ids = [...want].sort((a, b) => a - b);
		// What the prebuilt floor file holds: the floor alone, never a guessed module.
		const floorOnly = new Set<number>(n.floor || []);
		n.index.forEach((m, i) => {
			if (m.always) floorOnly.add(i);
		});
		for (const i of floorOnly) for (const j of n.index[i].requires) floorOnly.add(j);
		const floorIds = [...floorOnly].sort((a, b) => a - b);
		// The whole floor as one prebuilt file (`floor` and `bundle` modes). A missing or failed file falls through to
		// one request per module, so the floor never depends on it.
		if (fetchMode !== 'modules' && n.floorFile && !floorIds.every((i) => texts.has(i))) {
			const body = fetch(stylesBase + n.floorFile).then((r) => {
				if (!r.ok) throw new Error('style floor (' + r.status + ')');
				return r.text();
			});
			for (const i of floorIds) {
				const p = body
					.then((text) => {
						const hit = splitBundle(text).find(([k]) => k === i);
						if (!hit) throw new Error('style floor lacks module ' + n.modules[i].id);
						const safe = sanitizeStyleText(hit[1]);
						resolved.set(i, safe);
						return safe;
					})
					.catch((e) => {
						texts.delete(i);
						throw e;
					});
				p.catch(() => {}); // a failed floor file is retried per module below
				texts.set(i, p);
			}
			const ok = await body.then(
				() => true,
				() => false,
			);
			if (!ok) for (const i of floorIds) texts.delete(i);
		}
		await include(n, ids);
	}

	/**
	 * Scan `html` (the slides the engine rendered) and load every module it needs that the base does
	 * not have. Resolves 'grew' when the base changed, so the host must register it and take a fresh sheet (the engine's `restyle()`);
	 * 'whole' when the slides need so much of the sheet that the host should load all of it instead
	 * (nothing was fetched for them); 'same' when there is nothing new.
	 */
	async function ensureFor(html: string, sheetText = ''): Promise<'same' | 'grew' | 'whole'> {
		// The same slides and sheet again (a second pass): nothing new to find.
		if (html === lastScanned && sheetText.length === lastSheetLength) return 'same';
		const n = await loadIndex();
		const t0 = performance.now();
		const shell = typeof opts.shell === 'function' ? opts.shell() : opts.shell;
		const doc = new DOMParser().parseFromString((shell ? shell.open + shell.prefix : '<!doctype html><html><body>') + html + '</body></html>', 'text/html');
		const tokens = scanDocument(doc.documentElement);
		const verifiable = n.verified && !tokens.t.has('lat-pane');
		const runtime = {
			c: [...n.runtime.c, ...(shell?.runtime.c || [])],
			a: [...n.runtime.a, ...(shell?.runtime.a || [])],
			t: shell?.runtime.t || [],
			i: shell?.runtime.i || [],
		};
		// `sheetText` is the composed sheet the engine returned for these slides: the palette and the deck's own
		// CSS can MENTION a font family, keyframe or property that a lattice.css module defines (a palette that
		// sets `--font-body` to a face only lattice.css declares), and no module's text says so. Found on
		// accent-on-accent.md in WebKit: with the face missing, the text wrapped to fewer lines.
		const flags = neededModules(n.index, tokens, verifiable ? doc : undefined, { ...runtime, text: sheetText }) as boolean[];
		scans++;
		lastScanMs = performance.now() - t0;
		const total = n.modules.reduce((a, m) => a + m.bytes, 0);
		const wanted = n.modules.reduce((a, m, i) => a + (flags[i] || included[i] ? m.bytes : 0), 0);
		if (total > 0 && wanted / total > wholeAbove) return 'whole';
		const grew = await include(
			n,
			flags.flatMap((f, i) => (f ? [i] : [])),
		);
		lastScanned = html;
		lastSheetLength = sheetText.length;
		return grew ? 'grew' : 'same';
	}

	/**
	 * Start fetching the modules a Markdown source's class words name. Cache only: nothing becomes part
	 * of the base until a scan of the rendered HTML asks for it. Never throws.
	 */
	function warm(markdown: string): void {
		if (fetchMode === 'bundle') return; // a prefetched single module would never be part of a later bundle request
		// The record reader loads LAZILY: it holds the engine's whole door (about 20KB gzip), and a static import put it on
		// the playground's eager path for a prefetch hint (route budget, slice E). The hint waits for the index anyway.
		void Promise.all([loadIndex(), import('../../../lib/core/comment-directive.mjs')])
			.then(([n, { readSettingEntries }]) => {
				const words = new Set<string>();
				// Line by line, never one regex over the whole text: a directive followed by tens of
				// thousands of spaces cost seconds with the single pattern (red team, 2026-10-19).
				// Since the cut only an `@meta{…}` record sets a class (record note §15), read through the engine's own grammar;
				// an old `_class:` comment sets nothing, so it warms nothing.
				for (const line of markdown.split('\n')) {
					if (line.length > 2000) continue;
					const at = line.indexOf('<!--');
					if (at < 0 || !line.includes('@meta{', at)) continue;
					// A comment ends at `-->` or `--!>`; the words after either are not class names. Cut with indexOf, not a regex.
					let body = line.slice(at + 4);
					for (const end of ['-->', '--!>']) {
						const k = body.indexOf(end);
						if (k >= 0) body = body.slice(0, k);
					}
					for (const e of readSettingEntries(`<!--${body}-->`, CLASS_VOCAB)) for (const w of e.value.split(/\s+/)) if (w) words.add(w.toLowerCase());
				}
				const named = n.index.flatMap((m, i) => (!m.always && !included[i] && m.alts.some((alt) => alt[0].length > 0 && alt[0].every((c) => words.has(c))) ? [i] : []));
				// A deck whose words name most of the sheet will be loaded whole (`ensureFor` says so):
				// prefetching its modules one by one would be fetched twice.
				const total = n.modules.reduce((a, m) => a + m.bytes, 0);
				const held = n.modules.reduce((a, m, i) => a + (included[i] || named.includes(i) ? m.bytes : 0), 0);
				// Prefetch is a guess, and a wrong guess is bytes nobody uses: stop well short of the whole-sheet line.
				if (total > 0 && held / total > wholeAbove * 0.7) return;
				for (const i of named) void moduleText(n, i).catch(() => {});
			})
			.catch(() => {});
	}

	/** The registered base: the included modules, in `lattice.css` order, font URLs still package-relative. */
	function css(): string {
		if (!needs) return '';
		let out = '';
		for (let i = 0; i < needs.modules.length; i++) if (included[i]) out += resolved.get(i) || '';
		return out;
	}

	return {
		ready,
		ensureFor,
		warm,
		/** Tell the loader what the first render will draw, before the first `ready()`; ignored later and when `predict` is off. */
		hint(markdown: string): void {
			if (hintSource == null) hintSource = markdown;
		},
		css,
		/** Changes whenever the included set does; fold it into the host's render signature. */
		signature: () => signature,
		stats(): StyleLoaderStats {
			const bytes = (pred: (i: number) => boolean) => (needs ? needs.modules.reduce((a, m, i) => a + (pred(i) ? m.bytes : 0), 0) : 0);
			return {
				indexBytes,
				modulesLoaded: included.filter(Boolean).length,
				modulesTotal: needs?.modules.length ?? 0,
				bytesLoaded: bytes((i) => !!included[i]),
				bytesTotal: bytes(() => true),
				scans,
				lastScanMs,
			};
		},
	};
}

export type StyleLoader = ReturnType<typeof createStyleLoader>;
