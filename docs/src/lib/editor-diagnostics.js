// Inline validation glue — turn the shared lint-core's findings into CodeMirror
// diagnostics (the wavy underlines + hover tooltips the editor's `linter()` paints).
//
// This is the bridge between the deterministic authoring linter (the SAME pure
// lib/authoring/lint-core.js the Node CLI and the Coach panel run) and the
// editor surface: the Coach renders the findings as a side-panel list; the
// editor renders the SAME findings inline, anchored to the offending line. Both
// are views of one stream — the rule logic lives in lint-core, never here.
//
// Kept dependency-free (it takes a CodeMirror `Text` doc and plain finding
// objects, returns plain diagnostic objects) so it unit-tests without a DOM and
// without the authoring-core bundle.
//
// Its one import is the slide-boundary kernel, which every editor already loads
// (through the deck outline): slide starts come from the same cut as the lint's.
import { chunkBoundaryLines, fmChunks } from '../../../lib/core/slide-boundaries.mjs';

// THE PLUGINS A DECK LEAVES OFF, from a host's admission (`LatticePlayground.pluginAdmission`, the
// plugins a whole deck loads under the host's defaults; null on the shipped default set) and every
// installed plugin's name. Sorted, so a caller can key a cache on it. The one copy: the Studio's
// readers (docs/src/lib/plugin-admission.ts) and the Playground editor's lint both call it.
/**
 * @param {string} deck
 * @param {((deck: string) => string[] | null) | undefined} admission
 * @param {readonly string[]} names
 * @returns {string[]}
 */
export function deckPluginsOffFor(deck, admission, names) {
	const active = typeof admission === 'function' ? admission(deck) : null;
	return active ? names.filter((n) => !active.includes(n)).sort() : [];
}

// 1-based source line where each REAL slide begins, indexed by the HUMAN slide
// number (front matter skipped) — so `starts[slide]` maps a finding to its line,
// matching lint-core / review-core's numbering. `starts[0]` = 1 (deck top) for
// deck-level findings (slide 0). This is the SINGLE copy: the Coach imports
// it from here so the panel's "Reveal" and the editor's underline land on the
// same line. The lines are the kernel's (`chunkBoundaryLines`, the line model of
// `splitTopLevel`, spine slice 3): a deck written with `***`, `--- ` or a fenced
// `---` gets its underlines on the slide the lint numbered (Lente F12). This used
// to cut on `lines[i] === '---'` of its own.
export function chunkStartLines(src) {
	const cuts = chunkBoundaryLines(String(src || ''));
	const fm = fmChunks(String(src || ''));
	// With front matter, the first two cuts are its fences, so slide 1 starts after the closer; without, at line 1.
	const starts = [1, fm ? cuts[1] + 2 : 1];
	for (let k = fm ? 2 : 0; k < cuts.length; k++) starts.push(cuts[k] + 2);
	return starts;
}

/**
 * A message split into prose and inline-code runs, the way CommonMark reads a code span: a run of one or two backticks
 * opens a span that only a run of the SAME length closes (so ``a `b` c`` holds a backtick), and one space just inside
 * each end is dropped. A run of three or more backticks is a fence name (```functionplot), never a span, and a run with
 * no closer stays literal. A span never crosses a line break, so the `Fix:` paragraph stays its own. Pure, for the unit
 * test; `messageNode` builds the DOM from it.
 * @param {string} text
 * @returns {{ code: boolean, text: string }[]}
 */
export function inlineCodeRuns(text) {
	const runs = [];
	const prose = (t) => {
		if (!t) return;
		const last = runs[runs.length - 1];
		if (last && !last.code) last.text += t;
		else runs.push({ code: false, text: t });
	};
	const runAt = (i) => {
		let j = i;
		while (text[j] === '`') j++;
		return j - i;
	};
	let at = 0;
	let i = 0;
	while (i < text.length) {
		if (text[i] !== '`') {
			i++;
			continue;
		}
		const n = runAt(i);
		let close = -1;
		if (n <= 2) {
			for (let j = i + n; j < text.length && text[j] !== '\n'; ) {
				if (text[j] !== '`') {
					j++;
					continue;
				}
				const m = runAt(j);
				if (m === n) {
					close = j;
					break;
				}
				j += m;
			}
		}
		if (close < 0) {
			i += n;
			continue;
		}
		prose(text.slice(at, i));
		let code = text.slice(i + n, close);
		if (code.length > 2 && code.startsWith(' ') && code.endsWith(' ') && code.trim()) code = code.slice(1, -1);
		runs.push({ code: true, text: code });
		i = close + n;
		at = i;
	}
	prose(text.slice(at));
	return runs;
}

/** The lint card's message as text nodes and <code> elements; never innerHTML. */
function messageNode(text, doc) {
	const frag = doc.createDocumentFragment();
	for (const run of inlineCodeRuns(text)) {
		if (!run.code) frag.append(doc.createTextNode(run.text));
		else {
			const code = doc.createElement('code');
			code.textContent = run.text;
			frag.append(code);
		}
	}
	return frag;
}

// Rehydrate the build-time lint vocabulary (serialized as arrays for the JSON
// handoff) into the Sets/shape lint-core's `lintTextWith(source, vocab)` expects.
// The SAME builder feeds the editor's inline linter and the Coach panel, so a
// `_class` is judged known/unknown identically in both places. Pure data; no
// model call validates a name.
/**
 * @typedef {Object} VocabSets
 * @property {Set<string>} names
 * @property {Set<string>} modifiers
 * @property {string[]} [externalPlugins] — zip plugins the host holds; a deck that lists one is not told it is unknown
 * @property {Record<string, { valid: Set<string>; names: string[] }>} [mapRegions]
 * @property {string[]} [finishNames] — the builder forwards EVERY `*Names` register list
 *   (`fitNames`, `alignNames`, …); only the ones a caller reads by name are declared
 * @property {string[]} [drawingNames]
 * @property {string[]} [paletteNames]
 * @property {string[]} [splitNames]
 * @property {Record<string, { axis: string; hard: number }>} [capacity]
 */

// The names of the zip plugins the Studio holds (plugin-library.ts), shared by every vocabulary this builder
// makes, by reference: the editor builds its vocabulary once, and a plugin imported later must still be known.
/** @type {string[]} */
const EXTERNAL_PLUGINS = [];
/** @type {Record<string, string>} plugin name -> the fence it owns */
const EXTERNAL_FENCE_OF = {};
/** @type {Record<string, string[]>} plugin name -> the inline kinds it draws (`@kind{…}`, 2026-10-14-plugin-inline-door.md) */
const EXTERNAL_INLINE_KINDS = {};

// A VERSION of that shared vocabulary, with subscribers. The arrays above are handed out by reference, so a plugin imported
// later is known to the NEXT lint pass, but nothing re-ran one: a deck that named the plugin before it was installed kept
// its `unknown-plugin` warning until the next keystroke (a phone user who never typed kept it for good). A surface that lints
// subscribes (`React.useSyncExternalStore`) and re-lints when the version moves.
let EXTERNAL_PLUGINS_VERSION = 0;
let EXTERNAL_PLUGINS_SIGNATURE = '';
/** @type {Set<() => void>} */
const EXTERNAL_PLUGINS_LISTENERS = new Set();
/** The vocabulary's version: it moves only when what a lint could say about plugins changes. */
export const externalPluginsVersion = () => EXTERNAL_PLUGINS_VERSION;
/** @param {() => void} listener @returns {() => void} unsubscribe */
export function subscribeExternalPlugins(listener) {
	EXTERNAL_PLUGINS_LISTENERS.add(listener);
	return () => { EXTERNAL_PLUGINS_LISTENERS.delete(listener); };
}

/** Every zip plugin's inline kinds, for the editor's `@` menu: `{ name, plugin }`, listed or not (lint says which a deck may call). */
export function externalInlineKinds() {
	return Object.entries(EXTERNAL_INLINE_KINDS).flatMap(([plugin, kinds]) => kinds.map((name) => ({ name, plugin })));
}

/**
 * Tell the linter which plugins the host holds that are not in the shipped registry, and the fence each owns.
 * @param {Iterable<string>} names
 * @param {Iterable<string>} [fences]  parallel to `names`
 * @param {Iterable<string[]>} [kinds]  parallel to `names`: each plugin's inline kinds
 */
export function setExternalPlugins(names, fences = [], kinds = []) {
	const list = [...names];
	const owned = [...fences];
	const drawn = [...kinds];
	EXTERNAL_PLUGINS.length = 0;
	EXTERNAL_PLUGINS.push(...list);
	for (const k of Object.keys(EXTERNAL_FENCE_OF)) delete EXTERNAL_FENCE_OF[k];
	for (const k of Object.keys(EXTERNAL_INLINE_KINDS)) delete EXTERNAL_INLINE_KINDS[k];
	list.forEach((n, i) => {
		if (owned[i]) EXTERNAL_FENCE_OF[n] = owned[i];
		if (Array.isArray(drawn[i]) && drawn[i].length) EXTERNAL_INLINE_KINDS[n] = [...drawn[i]];
	});
	const signature = JSON.stringify([list, owned, drawn]);
	if (signature === EXTERNAL_PLUGINS_SIGNATURE) return;
	EXTERNAL_PLUGINS_SIGNATURE = signature;
	EXTERNAL_PLUGINS_VERSION++;
	for (const listener of EXTERNAL_PLUGINS_LISTENERS) listener();
}

/** @returns {VocabSets} */
export function buildVocabSets(vocab) {
	const v = vocab || {};
	/** @type {VocabSets} */
	const sets = {
		names: new Set(v.names || []),
		modifiers: new Set(v.modifiers || []),
		externalPlugins: EXTERNAL_PLUGINS,
		externalFenceOf: EXTERNAL_FENCE_OF,
		externalInlineKinds: EXTERNAL_INLINE_KINDS,
	};
	// Map region/group vocabulary — { us, world }, each { valid, names }.
	if (v.mapRegions) {
		sets.mapRegions = {};
		for (const [which, mv] of Object.entries(v.mapRegions)) {
			sets.mapRegions[which] = { valid: new Set(mv.valid || []), names: mv.names || [] };
		}
	}
	// EVERY register value list (`finishNames`, `fitNames`, `alignNames`, the spectrum
	// family, …), by suffix rather than by name: each gates one `findUnknown*` rule in
	// lint-core (`if (vocab.fitNames) …`), so a list this builder drops turns that rule
	// off in the Studio while `lint:deck` still fires it. A hand-kept six of these once
	// left fifteen rules dead in the editor and the Coach while the editor COMPLETED their
	// values. Forwarding by suffix means a new register's list reaches the browser linter
	// the day `buildVocab` exports it.
	for (const [key, list] of Object.entries(v)) {
		if (key.endsWith('Names') && Array.isArray(list)) /** @type {Record<string, unknown>} */ (sets)[key] = list;
	}
	if (v.capacity) sets.capacity = v.capacity; // per-layout content-capacity contract
	// No `sizes` handoff: lint-core imports the engine's size registry directly
	// (lib/core/sizes.js is pure and fs-free), so the browser linter derives the
	// deck's adaptive family from the renderer's own table rather than from a
	// snapshot passed across the boundary.
	if (v.exclusiveAxes) sets.exclusiveAxes = v.exclusiveAxes; // conflicting-variants axes
	// The `align:` axes gate `unknown-align` and the compound `align-bottom-right` class; not a `*Names` list.
	if (v.alignAxes) /** @type {Record<string, unknown>} */ (sets).alignAxes = v.alignAxes;
	if (Array.isArray(v.pluginRegisters)) /** @type {Record<string, unknown>} */ (sets).pluginRegisters = v.pluginRegisters; // `icon:` / `avatar:` words
	// The packed slot contract (lib/authoring/slot-contract.generated.js): without it the
	// `slot-contract`, `variant-inert` and `foreign-variant` rules stay quiet in the browser.
	if (typeof v.slotContract === 'string') /** @type {Record<string, unknown>} */ (sets).slotContract = v.slotContract;
	return sets;
}

function clamp(n, lo, hi) {
	return Math.max(lo, Math.min(hi, n));
}

// Map lint-core findings onto a CodeMirror document as Diagnostic objects.
//   doc      — a CodeMirror `Text` (the live document)
//   findings — lint-core findings: { slide, rule, severity, line?, span?, col?, message, fix?, autofixable? }
//   opts.onFix(view, finding) — wired by the editor for autofixable findings; it
//              runs lint-core's applyFix and writes the result back. Omitted
//              (e.g. in tests) → no quick-fix action is attached.
//   opts.onTitle(view, finding, title) — wired by the editor: writes a confirmed title
//              (`title-missing`) into the slide's or pane's record. The card draws a
//              prefilled text field and Done instead of a fix button.
//   opts.onFixRule(view, rule) — wired by the editor: every fix of one rule, as one
//              undoable edit (lint-core `fixAllDetailed` with `only`). Offered on a
//              card whose rule has two or more fixable findings.
//
// Anchoring: a finding carries a 1-based human `slide` and (usually) the offending
// source `line` text. We resolve the slide's line range from `chunkStartLines`,
// then find the line whose text matches `finding.line` within that slide; absent a
// line match (deck-level findings, or a line that has since changed) we fall back
// to the slide's first line. The underline spans the trimmed content (so leading
// indentation isn't underlined), and the tooltip carries the message + fix.
/**
 * @typedef {Object} EditorDiagnostic
 * @property {number} from
 * @property {number} to
 * @property {string} severity
 * @property {string} message
 * @property {string} source
 * @property {Array<{ name: string; apply: (view: unknown, from: number, to: number) => void }>} [actions]
 * @property {(view: { dom: { ownerDocument: Document } }) => Node} [renderMessage] — set when the message has backticks: it draws each pair as <code> (`messageNode`)
 */

/**
 * The `title-missing` card's body: the message, then a text field prefilled with the guess (marked as one) and Done.
 * Done, or Enter, hands the trimmed title to `done`; an empty field does nothing. Built from text nodes only.
 *
 * THE CARD KEEPS WHAT YOU TYPED (design/editorial.md §Studio buttons that commit). A field you type in is an inline
 * field: leaving it keeps, and Escape puts the old text back. So once you have typed, the card closing (the mouse
 * leaves it, or a tap lands elsewhere) hands the title to `keep`, once. Escape puts the guess back and writes nothing.
 * An untouched guess is never written: only Done confirms it (the owner, 2026-12-11).
 * @param {{ message: string, guess?: string | null, pane?: number }} f
 * @param {Document} doc
 * @param {(title: string) => void} done
 * @param {(title: string) => void} [keep] the close path; defaults to `done`
 */
export function titleFieldNode(f, doc, done, keep = done) {
	const root = doc.createElement('div');
	const text = doc.createElement('div');
	text.append(messageNode(f.message, doc));
	const row = doc.createElement('form');
	row.className = 'cm-titleField';
	row.style.display = 'flex';
	row.style.alignItems = 'center';
	row.style.gap = '0.5em';
	row.style.marginTop = '0.5em';
	row.style.minWidth = '0';
	const input = doc.createElement('input');
	input.type = 'text';
	input.value = f.guess || '';
	input.placeholder = f.pane == null ? "Write the slide's point as a sentence" : 'What this pane holds';
	input.setAttribute('aria-label', f.pane == null ? 'Slide title' : 'Pane heading');
	input.style.flex = '1 1 auto';
	input.style.minWidth = '0';
	input.style.font = 'inherit';
	input.style.padding = '0.2em 0.45em';
	input.style.border = '1px solid var(--border, currentColor)';
	input.style.borderRadius = '4px';
	input.style.background = 'transparent';
	input.style.color = 'inherit';
	const button = doc.createElement('button');
	button.type = 'submit';
	button.className = 'cm-diagnosticAction';
	button.textContent = 'Done';
	button.setAttribute('aria-label', 'Action: Done');
	button.disabled = !input.value.trim();
	// `typed`: the field holds words you typed, not the guess. `closed`: a title went out (Done or a close), so nothing
	// else may write; a second write would title a slide the first already titled.
	let typed = false;
	let closed = false;
	/** @type {MutationObserver | null} */
	let watch = null;
	const leave = () => {
		watch?.disconnect();
		watch = null;
		const title = input.value.trim();
		if (closed || !typed || !title) return;
		closed = true;
		keep(title);
	};
	input.addEventListener('input', () => {
		button.disabled = !input.value.trim();
		typed = true;
		// The card can close with no blur at all (a hover card leaves when the mouse does, taking the focused field with it),
		// so watch for it leaving the page. Started on the first keystroke, never for an untouched card.
		if (!watch && typeof MutationObserver === 'function' && doc.body) {
			watch = new MutationObserver(() => {
				if (!root.isConnected) leave();
			});
			watch.observe(doc.body, { childList: true, subtree: true });
		}
	});
	input.addEventListener('keydown', (e) => {
		if (e.key !== 'Escape' || !typed) return;
		input.value = f.guess || '';
		button.disabled = !input.value.trim();
		typed = false;
	});
	// A tap elsewhere moves focus out of the card: keep. Focus moving to Done stays inside, and Done writes.
	root.addEventListener('focusout', (e) => {
		const to = /** @type {FocusEvent} */ (e).relatedTarget;
		if (to instanceof Node && root.contains(to)) return;
		leave();
	});
	row.addEventListener('submit', (e) => {
		e.preventDefault();
		const title = input.value.trim();
		if (!title || closed) return;
		closed = true;
		watch?.disconnect();
		watch = null;
		done(title);
	});
	row.append(input, button);
	root.append(text, row);
	if (f.guess) {
		const note = doc.createElement('div');
		note.textContent = 'A guess from its own words. Check it, then press Done.';
		note.style.opacity = '0.7';
		note.style.marginTop = '0.35em';
		root.append(note);
	}
	return root;
}

/** @returns {EditorDiagnostic[]} */
export function findingsToDiagnostics(doc, findings, opts = {}) {
	const onFix = opts.onFix;
	const onFixRule = opts.onFixRule;
	// How many findings of each rule carry a LINE fix: a card whose rule has two or more also offers "Fix all N in this
	// deck", every one as one undoable edit. A whole-deck rewrite (`rewrite`: the notes or meta migration) is left out:
	// its one Quick fix already fixes the deck.
	/** @type {Map<string, number>} */
	const perRule = new Map();
	if (onFixRule) for (const f of findings || []) if (f?.autofixable && !f.rewrite) perRule.set(f.rule, (perRule.get(f.rule) || 0) + 1);
	const starts = chunkStartLines(doc.toString());
	const total = doc.lines;
	/** @type {EditorDiagnostic[]} */
	const out = [];
	for (const f of findings || []) {
		if (!f) continue;
		const slide = f.slide || 0;
		const startLine = clamp(starts[slide] || 1, 1, total);
		const nextStart = starts[slide + 1] || total + 1;
		let lineNo = startLine;
		// A finding on the second slide of a heading-split chunk says where that slide starts
		// (`chunkLine`), so the search starts there and cannot land on the same text above it.
		const searchFrom = clamp(startLine + (f.chunkLine || 0), startLine, Math.max(startLine, nextStart - 1));
		if (f.line) {
			const raw = String(f.line);
			const needle = raw.trim();
			// Three tiers, strongest first.
			//   VERBATIM — the finding quoted the line with its own indentation, so an
			//     indented line can be told from a top-level one that trims to the same
			//     characters. `nested-render-target-key` reports `  fluid: true` on a deck
			//     that also carries a top-level `fluid: true`; on the trimmed match alone the
			//     squiggle landed on the innocent top-level line, saying it was indented.
			//     Most rules trim their `line`, so for them this tier simply never hits.
			//   EXACT — the trimmed match, anywhere in the slide.
			//   LOOSE — a substring, so a superset line like `- foobar` doesn't win over the
			//     exact `- foo` later in the slide.
			let verbatim = 0;
			let exact = 0;
			let loose = 0;
			for (let n = searchFrom; n < nextStart && n <= total; n++) {
				const text = doc.line(n).text;
				if (text === raw) {
					verbatim = n;
					break;
				}
				if (!exact && text.trim() === needle) exact = n;
				if (!loose && needle && text.includes(needle)) loose = n;
			}
			if (verbatim || exact || loose) lineNo = verbatim || exact || loose;
		}
		lineNo = clamp(lineNo, 1, total);
		const line = doc.line(lineNo);
		const trimmed = line.text.trim();
		const lead = trimmed ? line.text.length - line.text.trimStart().length : 0;
		let from = line.from + lead;
		let to = line.to;
		// A finding may name the exact SPAN it is about (`pill-shape-crowded` names the one
		// pill), so the squiggle sits under that text rather than the whole line: on a
		// sentence carrying three pills, a line-wide underline says "something here" and
		// leaves the author to guess which. Falls back to the line when the span is absent
		// or not on the matched line, so a stale or approximate span never misplaces it.
		if (f.span) {
			const span = String(f.span);
			// The finding's own column wins when the span really is there, so two identical
			// pills on one line get one underline EACH instead of two stacked on the first.
			const at =
				Number.isInteger(f.col) && line.text.slice(f.col, f.col + span.length) === span
					? f.col
					: line.text.indexOf(span);
			if (at >= 0) {
				from = line.from + at;
				to = from + span.length;
			}
		}
		if (to <= from) to = Math.min(doc.length, from + 1); // a visible range on a blank/short line
		const severity = f.severity === 'error' ? 'error' : f.severity === 'warning' ? 'warning' : 'info';
		const canApply = !!(f.autofixable && onFix);
		// PROSE OR A BUTTON, NOT BOTH. The `fix` string is guidance for a human to follow
		// by hand; when the kernel can apply the fix itself, printing "Fix: set it to one
		// of: …" underneath a button that already does it reads as the tool knowing the
		// answer and making you type it anyway, which is half of what #1658 reports.
		const message = f.fix && !canApply ? `${f.message}\n\nFix: ${f.fix}` : f.message;
		const d = { from, to, severity, message, source: f.rule };
		// Lint messages mark code with backticks (`@say{…}`); the card would print them raw. Draw each pair as <code>,
		// from text nodes only, so a message can never become markup (HARD RULE #22).
		if (message.includes('`')) d.renderMessage = (view) => messageNode(message, view.dom.ownerDocument);
		// A TITLE IS CONFIRMED, NEVER FIXED (`title-missing`, lib/authoring/slide-titles.js): a text field prefilled with the
		// rule's guess and a Done button in place of a fix button. An untouched guess is written only by Done (the owner,
		// 2026-12-11); a title you typed is also kept when the card closes, but only onto the text the card was drawn for,
		// since the finding names its slide by number and an edit since may have moved it.
		if (f.input === 'title' && opts.onTitle) {
			const onTitle = opts.onTitle;
			d.renderMessage = (view) => {
				const drawnOn = view.state.doc;
				return titleFieldNode(
					f,
					view.dom.ownerDocument,
					(title) => onTitle(view, f, title),
					(title) => {
						if (view.state.doc === drawnOn) onTitle(view, f, title);
					},
				);
			};
		}
		if (canApply) {
			// Name the button after what pressing it DOES. "Quick fix" on every finding
			// tells you a fix exists; `Fix: use “kpi”` tells you what you are about to get,
			// which is what makes it safe to press without reading the message first.
			const name = f.didYouMean ? `Fix: use “${f.didYouMean}”` : 'Quick fix';
			d.actions = [{ name, apply: (view) => onFix(view, f) }];
			const n = f.rewrite ? 0 : perRule.get(f.rule) || 0;
			if (n > 1) d.actions.push({ name: `Fix all ${n} in this deck`, apply: (view) => onFixRule(view, f.rule) });
		}
		out.push(d);
	}
	// CodeMirror requires diagnostics ordered by position.
	out.sort((a, b) => a.from - b.from || a.to - b.to);
	return out;
}
