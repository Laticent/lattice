// Deck front-matter — the leading `---` YAML-ish block that carries deck-level
// directives the engine honors (`size`, `paginate`, `header`, `footer`, `theme`).
// The Inspector writes these into the source so they are REAL: visible in the
// editor, carried into every export, and (for `size`) reflected in the preview.
//
// Deliberately tiny + line-based (not a YAML lib): the directives we set are
// flat `key: value` scalars. Pure — no DOM, no engine.
//
// **Every flat-scalar write goes through `writeFrontMatterLine`** — a line splice
// that reads nothing it did not come to change. The whole-block rebuild that used
// to serve those writes (`setFrontMatter`) is RETIRED, not merely discouraged: it
// was destructive by construction, and a writer that can silently delete a user's
// YAML comments, `_`-prefixed keys and block scalars must not remain reachable.
// See `engineering/decisions/2026-07-29-front-matter-lossless-writers.md`.
// The NESTED-block writers (`lexicon:`, `acronyms:`, `terms:`) went lossless too in #1257: each
// splices only its own block (`writeFrontMatterBlock`), so the re-emitter they used is gone.

// The engine's copy of the package's fence (@laticent/segno-languages/front-matter), byte for byte the same code: every
// page that loads this file already carries that copy, so importing the package would ship the fence twice (#3718's
// route budget, as the CSS reader's hosts hand theirs in: #3596 D3 C, P2).
import { frontMatterFence } from '../../../lib/core/front-matter-fence.mjs';

// The leading block is the ENGINE's block, read by its own fence (@laticent/segno-languages/front-matter, the code
// lib/core/front-matter-fence.mjs carries): `---`, a line end, anything up to the first `\n---`, then that line's end.
// So the Studio reads front matter exactly where the engine does: `--- ` with a trailing blank opens no block in either.
// A leading BOM belongs to the block: the engine drops it before it looks for front matter
// (S0, lib/core/deck-model.mjs), so `\uFEFF---` opens the deck's settings there, and the Studio
// reads the same block (followups.d/3042-p3, now closed). Writers keep the BOM where it was.
//
// `fmExec` returns `[block, inner]` and `open`, where the inner body starts. `block` runs past the closing `---` and any
// fully-blank lines after it, so stripping the block leaves the body flush, WITHOUT eating a content line's own leading
// indentation (each consumed blank line must end in a newline). The writers split the inner body on `\n` alone, so a
// block whose opening or closing line ends in a lone `\r` (classic Mac line ends) is not read as one here: a writer
// would put a key on the wrong line. No Lattice deck is written that way; the engine reads that block.
type FmMatch = [block: string, inner: string] & { open: number };
const FM_TAIL_RE = /^[ \t]*(?:\r?\n(?:[ \t]*\r?\n)*)?/;
const loneCr = (text: string, at: number) => text[at] === '\r' && text[at + 1] !== '\n';
function fmExec(source: string): FmMatch | null {
	const bom = bomOf(source);
	const text = bom ? source.slice(bom.length) : source;
	const f = frontMatterFence(text);
	if (!f || loneCr(text, 3) || loneCr(text, f.yamlTo)) return null;
	const end = f.closeEnd + (FM_TAIL_RE.exec(text.slice(f.closeEnd))?.[0].length ?? 0);
	const m = [bom + text.slice(0, end), text.slice(f.yamlFrom, f.yamlTo)] as FmMatch;
	m.open = bom.length + f.yamlFrom;
	return m;
}
/** A leading byte-order mark, or ''. */
const bomOf = (src: string) => (src.charCodeAt(0) === 0xfeff ? '\uFEFF' : '');

/** The raw leading front-matter block (incl. delimiters + trailing newline), or ''. */
export function frontMatterBlock(source: string): string {
	const m = fmExec(String(source ?? ''));
	return m ? m[0] : '';
}

/** The INNER front-matter body — the lines BETWEEN the `---` delimiters, without them (or '' when the
 *  source has no block). The complement of `stripFrontMatter`: `frontMatterBlock` ≈ `---\n` + inner +
 *  `\n---\n…`. Lente's `upsertLensRegistry` operates on this inner body (it round-trips arbitrary keys),
 *  so the registry writer feeds it the inner text and re-wraps — never the fenced block. */
export function innerFrontMatter(source: string): string {
	const m = fmExec(String(source ?? ''));
	return m ? m[1] : '';
}

/** The source with its leading front-matter block removed. */
export function stripFrontMatter(source: string): string {
	const src = String(source ?? '');
	const m = fmExec(src);
	return m ? src.slice(m[0].length) : src;
}

/**
 * Parse the leading block into its ordered flat [key, value] pairs PLUS any NESTED
 * blocks — a bare `key:` header followed by more-indented `child: value` lines (e.g.
 * `finish-override:`, the deck author's finish tuning). Nested blocks are captured as
 * their raw child lines and re-emitted VERBATIM, so an unrelated edit (setting `size:`,
 * stamping a class) round-trips the block untouched instead of flattening it into stray
 * scalars that would corrupt the source. A bare header with no indented children is
 * just an empty flat scalar. `finish:` etc. stay flat.
 */
function parseFm(source: string): { pairs: [string, string][]; blocks: [string, string[]][]; scalars: Map<string, { head: string; body: string[] }>; indents: string[] } {
	const m = fmExec(String(source ?? ''));
	const scalars = new Map<string, { head: string; body: string[] }>();
	// `indents[i]` is pair i's leading whitespace, so a reader can prefer a column-0 line (Lattice #3050, D1).
	const indents: string[] = [];
	if (!m) return { pairs: [], blocks: [], scalars, indents };
	const pairs: [string, string][] = [];
	const blocks: [string, string[]][] = [];
	const lines = m[1].split(/\r?\n/);
	for (let i = 0; i < lines.length; i++) {
		// A BLOCK SCALAR (`style: |`, `header: >-`) is one flat pair whose value is the indicator,
		// and its indented lines are its BODY — never pairs of their own. Reading them as pairs let a
		// CSS line named like a register (`  card-lift: on`) read as that register, and let a write or a
		// preset Reset of the register rewrite the author's CSS. `frontMatterKeySpan` skips the same
		// lines. The body is kept verbatim so the nested-block writers re-emit it intact.
		const scalar = BLOCK_SCALAR_RE.exec(lines[i]);
		if (scalar) {
			const base = scalar[1].length;
			const body: string[] = [];
			while (i + 1 < lines.length && (!lines[i + 1].trim() || (lines[i + 1].match(/^(\s*)/)?.[1] ?? '').length > base)) body.push(lines[++i]);
			// Trailing blanks belong to the gap after the block, not to the scalar.
			while (body.length && !body[body.length - 1].trim()) body.pop();
			pairs.push([scalar[2], scalar[3].trim()]);
			indents.push(scalar[1]);
			scalars.set(scalar[2], { head: scalar[3].trim(), body });
			continue;
		}
		const head = lines[i].match(/^(\s*)([A-Za-z][\w-]*)[ \t]*:[ \t]*$/); // bare `key:` (or `key :`, the same key, #3050 D1) — no value
		if (head) {
			const base = head[1].length;
			const child: string[] = [];
			while (i + 1 < lines.length) {
				const next = lines[i + 1];
				if (!next.trim()) { i++; continue; } // blank lines don't end the block
				if ((next.match(/^(\s*)/)?.[1] ?? '').length <= base) break; // dedent → block ends
				child.push(next); // captured verbatim (indentation + any inline comment)
				i++;
			}
			if (child.length) { blocks.push([head[2], child]); continue; }
			pairs.push([head[2], '']); // a bare header with no children is an empty scalar
			indents.push(head[1]);
			continue;
		}
		const kv = /^([A-Za-z][\w-]*)\s*:\s*(.*)$/.exec(lines[i].trim());
		if (kv) {
			pairs.push([kv[1], unquote(kv[2])]);
			indents.push(lines[i].match(/^(\s*)/)?.[1] ?? '');
		}
	}
	return { pairs, blocks, scalars, indents };
}

/** A block-scalar header line: `key: |`, `key: >-`, `key: |2+`, optionally with a trailing
 *  comment. Group 1 is the indent, 2 the key, 3 the indicator (plus any comment or trailing
 *  blanks; callers trim it). The tail is an alternation so a long run of spaces cannot
 *  backtrack quadratically; the engine's copy in lib/core/front-matter-key.js says why. */
const BLOCK_SCALAR_RE = /^(\s*)([A-Za-z][\w-]*)[ \t]*:[ \t]+([|>](?:[1-9][+-]?|[+-][1-9]?)?(?:[ \t]+#.*|[ \t]*))\r?$/;

function unquote(v: string): string {
	const t = v.trim();
	// A double-quoted value DECODES the escapes `quoteIfNeeded` writes (`\"`→`"`, `\\`→`\`), so the
	// writer↔reader round-trip is lossless for a value containing a quote or backslash (else the
	// backslashes leak and COMPOUND on each edit cycle). Single quotes don't escape in this scheme.
	if (t.length >= 2 && t.startsWith('"') && t.endsWith('"')) return t.slice(1, -1).replace(/\\(["\\])/g, '$1');
	if (t.length >= 2 && t.startsWith("'") && t.endsWith("'")) return t.slice(1, -1);
	return t;
}
function quoteIfNeeded(v: string): string {
	// A NEWLINE IN A VALUE IS A NEW DIRECTIVE, so it can never be written into the block. Front
	// matter is the one region the engine parses LINE BY LINE itself, before markdown-it, so a
	// `\n` inside a quoted value does not stay inside it — it ends the line, and everything after
	// becomes a deck-scope directive applying to every slide. A literal CR was previously inert
	// here (nothing matched the CR line) and LF normalization at the ingest promotes it to a real
	// break, which turns a dormant writer defect into a live one: one value spliced three
	// directives (`paginate`, `footer`, and a truncated `header`) into a deck. Collapse any run of
	// CR/LF to a single space before quoting — a value is a one-line thing by construction, so
	// there is nothing to preserve.
	const flat = v.replace(/[\r\n]+/g, ' ');
	// Escape backslash FIRST, then quote — else a `\` before a `"` would corrupt the quoting
	// (mirrors `setFrontMatterBlock`'s key `esc`; the matching decode lives in `unquote`).
	return /^[\w:.\-/]+$/.test(flat) ? flat : `"${flat.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** Read a single flat directive's value, or undefined if absent. */
export function getFrontMatter(source: string, key: string): string | undefined {
	// The line that counts, as the engine reads it (Lattice #3050, D1): the LAST column-0 pair for the key, and only
	// when the key is nowhere at column 0, the first indented one (this reader's old loose read).
	const { pairs, indents } = parseFm(source);
	let top = -1;
	let first = -1;
	for (let i = 0; i < pairs.length; i++) {
		if (pairs[i][0] !== key) continue;
		if (first < 0) first = i;
		if (!indents[i]) top = i;
	}
	const at = top >= 0 ? top : first;
	return at >= 0 ? pairs[at][1] : undefined;
}

/**
 * A REGISTER's value as the engine reads it: `frontMatterName` in
 * lib/core/front-matter-key.js, mirrored because the docs build cannot import that CJS
 * module (see the note in `@/lib/deck-theme`). `getFrontMatter` keeps a trailing YAML
 * comment (#2087), so `guards: strict  # board pack` read as `strict  # board pack`, while
 * the engine strips the comment and trims. The Inspector showed Keep all text over a deck
 * the engine trims. This applies the engine's rule instead: a whitespace-preceded `#`
 * starts a comment, a quoted span is the whole value, and only a bare name
 * (`[A-Za-z0-9_-]+`) counts. Anything else is `undefined`, which every caller treats as
 * the default, exactly as the engine treats its `null`. Case is kept: a register that
 * compares case-sensitively (`player-motion`) must not be lower-cased here.
 *
 * Kept separate from `getFrontMatter` on purpose: changing that reader changes every
 * control at once, which is #2087's own fix, not this one's.
 */
export function getFrontMatterName(source: string, key: string): string | undefined {
	// The RAW line, not `getFrontMatter`'s value: that one is already unquoted, so
	// `"a # b"` would lose its quotes and then read as `a` plus a comment.
	const span = frontMatterKeySpan(source, key);
	if (!span) return undefined;
	const line = source.slice(span.start, span.end);
	const t = line.slice(line.indexOf(':') + 1).trim();
	const quoted = /^(["'])(.*?)\1/.exec(t);
	const cut = t.search(/[ \t]#/);
	const value = (quoted ? quoted[2] : cut === -1 ? t : t.slice(0, cut)).trim();
	return /^[A-Za-z0-9_-]+$/.test(value) ? value : undefined;
}

/**
 * The character span of ONE flat directive's LINE inside the leading block — enough to
 * rewrite that line and nothing else. Returns the span EXCLUDING any trailing CRLF `\r`
 * (so a splice preserves the file's line endings), plus the line's own indent.
 *
 * This exists because a whole-block rebuild is the wrong tool for a surgical edit: parsing
 * the block and re-emitting it silently drops everything the grammar does not model — YAML
 * comments, `_`-prefixed keys (`_class:`, which the ENGINE accepts and this grammar does
 * not), block scalars (`style: |` and its indented lines), flow sequences — and also
 * reorders the remaining keys, re-quotes their values, and normalizes CRLF to LF. The
 * retired `setFrontMatter` did exactly that; #1254 argued the cost was acceptable for a
 * control that OWNS the block (the Deck-setup toggles) and unacceptable for an edit the user
 * reads as "rename this deck". #1256 retired the first half of that boundary too: the author
 * can hand-write every one of those keys, so no control owns the block.
 *
 * The scan MIRRORS `parseFm` exactly — same key grammar, same nested-block skipping — so
 * the span always lands on the same line `getFrontMatter` read the value from. A drift test
 * pins that agreement; if the two ever diverge, a write would target a different line than
 * the read, which is the worst failure this function could have.
 */
export function frontMatterKeySpan(source: string, key: string): { start: number; end: number; indent: string } | null {
	const src = String(source ?? '');
	const m = fmExec(src);
	if (!m) return null;
	const lines = m[1].split('\n'); // '\r' stays attached to the line, like `parseFm`'s own split
	const bare = (raw: string) => raw.slice(0, raw.length - (raw.endsWith('\r') ? 1 : 0));
	let at = m.open; // offset of the inner body's first line, within `src`
	// The span that counts, as `getFrontMatter` reads it (Lattice #3050, D1): the LAST column-0 line for the key, else
	// the first indented one. A writer edits the line the reader and the engine take, never a dead repeat.
	type Span = { start: number; end: number; indent: string };
	let top: Span | null = null;
	let first: Span | null = null;
	const pick = (span: Span) => {
		if (!first) first = span;
		if (!span.indent) top = span;
	};
	for (let i = 0; i < lines.length; i++) {
		const raw = lines[i];
		const line = bare(raw);
		// A block scalar: the header is the flat pair, its indented lines are its body and are
		// skipped — the same lines `parseFm` skips, so no write can land inside the author's CSS.
		const scalar = BLOCK_SCALAR_RE.exec(line);
		if (scalar) {
			if (scalar[2] === key) pick({ start: at, end: at + line.length, indent: scalar[1] });
			const base = scalar[1].length;
			at += raw.length + 1;
			while (i + 1 < lines.length) {
				const next = bare(lines[i + 1]);
				if (next.trim() && (next.match(/^(\s*)/)?.[1] ?? '').length <= base) break;
				i++;
				at += lines[i].length + 1;
			}
			continue;
		}
		const head = line.match(/^(\s*)([A-Za-z][\w-]*)[ \t]*:[ \t]*$/); // a bare `key:` (or `key :`, as `parseFm` reads it) — no value
		if (head) {
			// Look ahead for indented children WITHOUT consuming: a header that owns them is a
			// nested block (`finish-override:`, `lexicon:`) that `parseFm` never flattens into
			// pairs, so its children can't be the flat key we're looking for either.
			const base = head[1].length;
			let j = i;
			let skipped = 0;
			let child = false;
			while (j + 1 < lines.length) {
				const next = bare(lines[j + 1]);
				if (!next.trim()) { j++; skipped += lines[j].length + 1; continue; } // blanks don't end a block
				if ((next.match(/^(\s*)/)?.[1] ?? '').length <= base) break; // dedent → block ends
				child = true;
				j++;
				skipped += lines[j].length + 1;
			}
			if (child) { at += raw.length + 1 + skipped; i = j; continue; }
			// No children — `parseFm` treats this as an empty scalar pair, so it can match.
			if (head[2] === key) pick({ start: at, end: at + line.length, indent: head[1] });
			at += raw.length + 1;
			continue;
		}
		// `parseFm` matches the TRIMMED line, so an indented `key: value` under a non-bare
		// parent counts as a flat pair. Mirror that rather than "fixing" it here — the writer
		// must target whatever the reader read.
		const kv = /^([A-Za-z][\w-]*)\s*:\s*(.*)$/.exec(line.trim());
		if (kv && kv[1] === key) pick({ start: at, end: at + line.length, indent: line.match(/^(\s*)/)?.[1] ?? '' });
		at += raw.length + 1;
	}
	return top ?? first;
}

/** Serialize a value the way a front-matter line does — exported so a caller that assembles
 *  a line itself quotes the one way this module quotes, instead of growing a second convention. */
export function frontMatterValue(value: string): string {
	return quoteIfNeeded(value);
}

/** Splice one key line out of `src`, its terminator with it; drop the whole block when nothing but blanks would remain. */
function removeKeySpan(src: string, span: { start: number; end: number }): string {
	let end = span.end;
	if (src.startsWith('\r\n', end)) end += 2;
	else if (src.startsWith('\n', end)) end += 1;
	// Decide "is the block now empty?" against the ORIGINAL block's inner body, not by
	// re-parsing the result: `fmExec` does not match a degenerate `---\n---`, so the naive
	// re-parse reports "no block" and leaves the empty delimiters stranded in the source.
	const m = fmExec(src);
	if (m) {
		const innerStart = m.open;
		const innerEnd = innerStart + m[1].length;
		const remaining = src.slice(innerStart, span.start) + src.slice(end, innerEnd);
		// Nothing but blanks left → drop the whole block, so clearing the last directive
		// leaves the deck exactly as clean as it was before the first one was set.
		if (!remaining.trim()) return `${bomOf(src)}${src.slice(m[0].length)}`;
	}
	return `${src.slice(0, span.start)}${src.slice(end)}`;
}

/**
 * Set (or, with `value === null`, remove) ONE flat directive **losslessly**. THE writer for
 * every flat `key: value` directive in the Studio — every Deck-setup control, the class-token
 * helpers below, and the export path's `finish:` strip.
 *
 * The retired `setFrontMatter` re-emitted the entire block instead. That deleted YAML comments
 * and `_`-prefixed keys, flattened `style: |` block scalars to the literal string `"|"`
 * (dropping their body), stringified flow sequences, reordered the survivors, and converted a
 * CRLF block to LF. On a deck whose leading `---` is a slide separator — which `fmExec` cannot
 * distinguish from front matter — it deleted the swallowed slide outright. #1254 tolerated that
 * for keys "the drawer owns"; #1256 established there is no such key, since an author can
 * hand-write any of them, and the damage also rode OUTBOUND through the shared-`.md` export.
 *
 * Three paths, in descending order of how much of the file they touch:
 *   1. the key EXISTS → splice its line, leaving every other byte alone;
 *   2. a block exists WITHOUT the key → insert one line before the closing `---`;
 *   3. no block at all → prepend a new two-line block.
 * Removal splices the line out, every top-level copy of a repeated key (and drops the block
 * entirely when nothing but blanks would remain). No path parses and re-emits what it did not come to change.
 */
export function writeFrontMatterLine(source: string, key: string, value: string | null): string {
	const src = String(source ?? '');
	const span = frontMatterKeySpan(src, key);
	if (value === null) {
		if (!span) return src; // nothing to remove
		// A repeated key goes in EVERY copy the reader would read: removing only the line that counts would let an earlier,
		// dead one count instead, or an indented one the reader falls back to (Lattice #3050, D1). A key nested under a block
		// is never the deck's, so `frontMatterKeySpan` never returns it.
		// Stop once the block is gone: what follows is slide content, and a `---` run there must never be read as it.
		const dropped = (before: string, after: string) => after === bomOf(before) + before.slice(fmExec(before)?.[0].length ?? 0);
		let out = removeKeySpan(src, span);
		let more = !dropped(src, out);
		while (more) {
			const next = frontMatterKeySpan(out, key);
			if (!next) break;
			const after = removeKeySpan(out, next);
			more = !dropped(out, after);
			out = after;
		}
		return out;
	}
	if (span) return `${src.slice(0, span.start)}${span.indent}${key}: ${quoteIfNeeded(value)}${src.slice(span.end)}`;
	const m = fmExec(src);
	if (m) {
		const eol = m[0].includes('\r\n') ? '\r\n' : '\n';
		const at = m.open + m[1].length; // end of the inner body, before the closing `---`
		return `${src.slice(0, at)}${eol}${key}: ${quoteIfNeeded(value)}${src.slice(at)}`;
	}
	const eol = src.includes('\r\n') ? '\r\n' : '\n';
	const bom = bomOf(src);
	return `${bom}---${eol}${key}: ${quoteIfNeeded(value)}${eol}---${eol}${eol}${src.slice(bom.length).replace(/^(?:[ \t]*\r?\n)+/, '')}`;
}

/**
 * The character span of ONE root-level NESTED block — a column-0 bare `key:` header plus every
 * indented line under it — inside the leading front-matter block. The END excludes the last child
 * line's terminator (and its CRLF `\r`), so a splice keeps the file's line endings. The LAST root
 * line of the key wins, as every reader reads a repeated key (#3050, D1) — and when that line carries
 * a value (`terms: {}`), the span is that one line, because it is what the reader reads. Blank lines
 * inside the block belong to it; trailing blank lines after the last child do not. Null when the key
 * has no root line.
 *
 * The block twin of `frontMatterKeySpan`, built for #1257: the nested writers (`lexicon:`,
 * `acronyms:`, `terms:`) used to rebuild the whole front matter through `parseFm`/`emitFm`, which
 * dropped comments, `_class:`, `style: |` bodies and key order. With the span they replace their own
 * lines and leave every other byte alone.
 */
export function frontMatterBlockSpan(source: string, key: string): { start: number; end: number } | null {
	const src = String(source ?? '');
	const m = fmExec(src);
	if (!m) return null;
	const lines = m[1].split('\n');
	const bare = (raw: string) => raw.slice(0, raw.length - (raw.endsWith('\r') ? 1 : 0));
	const offsets: number[] = [];
	let at = m.open;
	for (const raw of lines) {
		offsets.push(at);
		at += raw.length + 1;
	}
	const esc = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	const rootLine = new RegExp(`^${esc}[ \\t]*:`);
	const header = new RegExp(`^${esc}[ \\t]*:[ \\t]*(?:#.*)?$`);
	const startLine = lines.findLastIndex((raw) => rootLine.test(bare(raw)));
	if (startLine < 0) return null;
	if (!header.test(bare(lines[startLine]))) return { start: offsets[startLine], end: offsets[startLine] + bare(lines[startLine]).length };
	let last = startLine;
	for (let i = startLine + 1; i < lines.length; i++) {
		const line = bare(lines[i]);
		if (!line.trim()) continue;
		if (!/^\s/.test(line)) break; // a root sibling ends the block
		last = i;
	}
	return { start: offsets[startLine], end: offsets[last] + bare(lines[last]).length };
}

/**
 * Set (or, with `children === null` or empty, remove) ONE root-level nested block **losslessly**:
 * `key:` plus the given child lines (already indented). Every byte outside the block survives — the
 * same contract `writeFrontMatterLine` keeps for a flat key. The line the reader reads is the one
 * replaced, block or inline-flow line (`acronyms: {}`); with neither, the block is appended before the
 * closing `---` (or a new front matter is prepended). REMOVAL takes every root copy of the key, so an
 * earlier, dead repeat cannot come back to life once the last one is gone. The line ending is kept.
 */
export function writeFrontMatterBlock(source: string, key: string, children: readonly string[] | null): string {
	const src = String(source ?? '');
	const fm = fmExec(src);
	const eol = (fm ? fm[0] : src).includes('\r\n') ? '\r\n' : '\n';
	const text = children?.length ? [`${key}:`, ...children].join(eol) : null;
	if (text === null) {
		let out = src;
		for (let span = frontMatterBlockSpan(out, key); span; span = frontMatterBlockSpan(out, key)) {
			const next = removeKeySpan(out, span);
			if (next === out) break;
			out = next;
			if (!fmExec(out)) break; // the block emptied and went: what follows is slides, never front matter
		}
		return out;
	}
	const span = frontMatterBlockSpan(src, key);
	if (span) return `${src.slice(0, span.start)}${text}${src.slice(span.end)}`;
	if (fm) {
		const end = fm.open + fm[1].length;
		return `${src.slice(0, end)}${eol}${text}${src.slice(end)}`;
	}
	// A new block goes after a leading BOM, as `writeFrontMatterLine` puts it: the BOM stays in front, never in the body.
	const bom = bomOf(src);
	return `${bom}---${eol}${text}${eol}---${eol}${eol}${src.slice(bom.length).replace(/^(?:[ \t]*\r?\n)+/, '')}`;
}

/** A root nested block's text (`key:` and its children, LF line endings), or '' when absent — what
 *  a review card shows as the before/after of a block write, and how it tells a stale one. */
export function frontMatterBlockText(source: string, key: string): string {
	const span = frontMatterBlockSpan(source, key);
	return span ? String(source).slice(span.start, span.end).replace(/\r$/gm, '') : '';
}

/** One `terms:` entry (engineering/decisions/2026-11-16-terms-registry.md §3). With only `pronounce`
 *  it writes the plain form (`Derby: Darby`; `""` silences); otherwise the block-object form. */
export interface TermEntry {
	expansion?: string;
	pronounce?: string;
	definition?: string;
}

// A `terms:` key the reader takes BARE: no space, colon, quote or `#`, and not one of the field names
// (an under-indented field line must never read as a term), and holding a letter or digit, so a
// symbol key reads as one (`"→"`). Anything else is written quoted.
const BARE_TERM_RE = /^[^\s:"'#{}[\],&*!|>%@`-][^\s:]*$/u;
const TERM_FIELDS = new Set(['expansion', 'pronounce', 'definition']);
// The reader takes a quoted key VERBATIM (no escapes), so a term with a `"` is written in single quotes.
const termKey = (term: string) =>
	BARE_TERM_RE.test(term) && /[\p{L}\p{N}]/u.test(term) && !TERM_FIELDS.has(term) ? term : term.includes('"') ? `'${term}'` : `"${term}"`;

/**
 * Set (or, with no entries, remove) the deck's `terms:` block, losslessly. `alsoRemove` names the
 * older keys this write supersedes (`acronyms`, `lexicon`): the Studio's Terms editor shows all three
 * as one list, so saving it writes the one canonical block and removes the aliases it absorbed. An
 * entry with no field is dropped; later duplicates win, in first-seen order.
 */
export function setFrontMatterTerms(source: string, entries: Iterable<[string, TermEntry]>, alsoRemove: readonly string[] = []): string {
	const seen = new Map<string, TermEntry>();
	for (const [raw, e] of entries) {
		const term = String(raw ?? '').trim();
		// A term the reader cannot take back: empty, multi-line, or holding both quote marks.
		if (!term || /[\r\n]/.test(term) || (term.includes('"') && term.includes("'"))) continue;
		const clean: TermEntry = {};
		const expansion = String(e?.expansion ?? '').trim();
		const definition = String(e?.definition ?? '').trim();
		if (expansion) clean.expansion = expansion;
		if (e?.pronounce !== undefined) clean.pronounce = String(e.pronounce).trim();
		if (definition) clean.definition = definition;
		if (clean.expansion || clean.definition || clean.pronounce !== undefined) seen.set(term, clean);
	}
	const child: string[] = [];
	for (const [term, e] of seen) {
		if (e.expansion === undefined && e.definition === undefined) {
			child.push(`  ${termKey(term)}: ${e.pronounce ? quoteIfNeeded(e.pronounce) : '""'}`);
			continue;
		}
		child.push(`  ${termKey(term)}:`);
		if (e.expansion) child.push(`    expansion: ${quoteIfNeeded(e.expansion)}`);
		if (e.pronounce !== undefined) child.push(`    pronounce: ${e.pronounce ? quoteIfNeeded(e.pronounce) : '""'}`);
		if (e.definition) child.push(`    definition: ${quoteIfNeeded(e.definition)}`);
	}
	let out = String(source ?? '');
	for (const key of alsoRemove) out = writeFrontMatterBlock(out, key, null);
	return writeFrontMatterBlock(out, 'terms', child);
}

/**
 * Parse the deck's `finish-override:` block into a PARTIAL recipe — a map of layer →
 * `{ attr: rawStringValue }`, nested one level under each layer key to mirror the recipe
 * shape (`backdrop: { strength: 0.4, clearance: off }`, `wash: { intensity: 5 }`, …).
 * Values stay raw strings; `mergeFinishOverride` deep-merges them onto the finish's
 * recipe and `coerceRecipe` parses/clamps them. Returns {} when the block is absent.
 * Only layer keys that carry indented children become entries — a bare `finish-override:`
 * (or a stray scalar under it) yields nothing.
 */
export function parseFinishOverride(source: string): Record<string, Record<string, string>> {
	// The LAST block, as every reader reads a repeated key (Lattice #3050, D1; `duplicate-key` says so).
	// A last line that carries its value inline (`finish-override: {}`) wins over an earlier block, so it reads empty.
	// So does a last bare header with no indented children (`finish-override:` alone): it reads as null.
	const lines = (fmExec(String(source ?? ''))?.[1] ?? '').split(/\r?\n/);
	const at = lines.findLastIndex((l) => /^finish-override[ \t]*:/.test(l));
	if (at !== -1) {
		const inline = lines[at].slice(lines[at].indexOf(':') + 1).replace(/#.*$/, '').trim() !== '';
		const child = lines.slice(at + 1).find((l) => l.trim());
		if (inline || !child || !/^\s/.test(child)) return {};
	}
	const block = parseFm(source).blocks.filter(([k]) => k === 'finish-override').pop();
	if (!block) return {};
	const out: Record<string, Record<string, string>> = {};
	let cur: Record<string, string> | null = null;
	let layerIndent = -1;
	for (const raw of block[1]) {
		const indent = (raw.match(/^(\s*)/)?.[1] ?? '').length;
		// An INLINE flow map on the layer line — `backdrop: { strength: 0.4, clearance: off }`
		// (valid YAML, and the shorthand the docs show). Parse its comma-separated pairs. NOTE:
		// commas are the flow-map's OWN separators, so a single value can't contain one — a
		// multi-number value like the spotlight triple must be SPACE-separated (`spotlight:
		// 84 30 40`); a comma'd `84, 30, 40` is ambiguous YAML and coerces away (fails safe).
		const inline = raw.match(/^\s*([A-Za-z][\w-]*):\s*\{(.*)\}\s*(?:#.*)?$/);
		if (inline) {
			const m: Record<string, string> = {};
			for (const pair of inline[2].split(',')) {
				const kv2 = pair.match(/^\s*([A-Za-z][\w-]*)\s*:\s*(.*?)\s*$/);
				if (kv2 && kv2[2] !== '') m[kv2[1]] = unquote(kv2[2]);
			}
			if (Object.keys(m).length) out[inline[1]] = m;
			cur = null; // an inline layer closes any open expanded layer
			continue;
		}
		const header = raw.match(/^\s*([A-Za-z][\w-]*):[ \t]*$/); // a layer header (no value)
		if (header) { cur = {}; out[header[1]] = cur; layerIndent = indent; continue; }
		const kv = raw.match(/^\s*([A-Za-z][\w-]*):\s*(.+)$/);
		if (kv && cur && indent > layerIndent) cur[kv[1]] = unquote(kv[2].replace(/\s+#.*$/, ''));
	}
	// Drop any layer header that carried no attrs (an empty `backdrop:` under the override).
	for (const k of Object.keys(out)) if (!Object.keys(out[k]).length) delete out[k];
	return out;
}

/**
 * Add space-separated class tokens to the deck's `class:` directive, deduped and
 * UNION-ed with whatever is already there — never a destructive replace. A deck
 * carrying `class: dark wide` keeps `dark wide`; the new tokens append after, in
 * order, skipping any already present. With no incoming tokens the source is
 * returned untouched. (Used to stamp a saved finish's `finish finish-<slug>` onto
 * the RENDER/ARTIFACT front matter without clobbering an author's own classes.)
 */
export function mergeClassTokens(source: string, tokens: string): string {
	const incoming = String(tokens || '').trim().split(/\s+/).filter(Boolean);
	if (!incoming.length) return source;
	const existing = (getFrontMatter(source, 'class') || '').trim().split(/\s+/).filter(Boolean);
	const seen = new Set(existing);
	const union = [...existing];
	for (const t of incoming) {
		if (!seen.has(t)) { seen.add(t); union.push(t); }
	}
	return writeFrontMatterLine(source, 'class', union.join(' '));
}

/**
 * Remove space-separated class tokens from the deck's `class:` directive — the
 * inverse of `mergeClassTokens`. Any listed token is dropped; the rest keep their
 * order. When the last token goes, the `class:` key is removed entirely — the same
 * `writeFrontMatterLine(..., null)` removal every other deck-scope control uses. With no
 * incoming tokens, or no `class:` present, the source is returned untouched. (Used to un-stamp a deck-wide chrome token — e.g.
 * clearing `no-progress` when the global "Section rail" toggle is switched back on.)
 */
export function removeClassTokens(source: string, tokens: string): string {
	const drop = new Set(String(tokens || '').trim().split(/\s+/).filter(Boolean));
	if (!drop.size) return source;
	const existing = (getFrontMatter(source, 'class') || '').trim().split(/\s+/).filter(Boolean);
	if (!existing.length) return source;
	const kept = existing.filter((t) => !drop.has(t));
	if (kept.length === existing.length) return source; // nothing removed
	return writeFrontMatterLine(source, 'class', kept.length ? kept.join(' ') : null);
}

/**
 * The source rendered for the B&W PAPER canvas — `color-mode: print`, with the legacy
 * `class:` color alias cleared so the two registers cannot disagree.
 *
 * It writes the KEY, not `class: print`, because `color-mode:` supersedes that alias
 * (lib/core/deck-class-register.js): merging `print` into `class:` on a deck that sets
 * `color-mode:` at all is a silent no-op — a light or dark canvas exported under a
 * print label. Mirrors what the CLI's `--print` does (`withPrintColorMode` in
 * lib/core/resolve-color-mode.js) and what the Inspector's own color-mode control
 * already did.
 */
export function withPrintCanvas(source: string): string {
	return writeFrontMatterLine(removeClassTokens(source, 'dark light print'), 'color-mode', 'print');
}

/**
 * Set (or, with empty `entries`, remove) a NESTED child-map block — a bare `key:` header with
 * indented `"child": value` lines. This is the shape the narration keys use (`lexicon:` token →
 * spoken, and `acronyms:` term → spoken); `writeFrontMatterLine` handles only flat scalars and
 * can't express it. Lossless since #1257: it splices only this block's lines, so comments, `_class:`,
 * `style: |`, key order and CRLF all survive (`writeFrontMatterBlock`). The reader is
 * `lexiconMap` / `parseNarrationFrontMatter` (resolve-narration). Entries emit in order; the
 * child KEY is always quoted (a token can be `:` or whitespace-adjacent), the VALUE quoted only
 * when needed — an empty value emits `""`, the explicit "silence this token" form. Drops any prior
 * form of the key (a nested block OR a flat/inline-flow scalar of the same name) before writing.
 */
export function setFrontMatterBlock(source: string, key: string, entries: Iterable<[string, string]>): string {
	// Escape backslash FIRST, then quote — else a `\` before a `"` would break the quoting
	// (CodeQL: incomplete string escaping). Glyph keys never actually carry either, but the
	// escaping must be complete.
	const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
	const child = [...entries].map(([k, v]) => `  "${esc(String(k))}": ${quoteIfNeeded(String(v))}`);
	// Lossless since #1257: only this block's own lines change (`writeFrontMatterBlock`).
	return writeFrontMatterBlock(source, key, child);
}

/** One acronym registry entry: the spoken expansion (required) + an optional glossary definition. */
export interface AcronymEntry {
	expansion: string;
	definition?: string;
}

/** A term is emitted UNQUOTED (parseAcronyms' header grammar is `[A-Za-z0-9][\w.&/-]*`, which does
 *  NOT accept a quoted key — unlike the lexicon, whose glyph keys must be quoted). */
const ACRONYM_TERM_RE = /^[A-Za-z0-9][\w.&/-]*$/;

/**
 * Set (or, with empty `entries`, remove) the `acronyms:` block — term → { expansion, definition? }.
 * Distinct from `setFrontMatterBlock` because an acronym value is a STRUCTURED entry, not a flat
 * scalar: with no definition it emits the string shorthand (`CRO: chief revenue officer`), and with
 * one it emits the block-object form the parser reads comma-safely:
 *
 *   acronyms:
 *     CRO: chief revenue officer
 *     EBITDA:
 *       expansion: ee bit dah
 *       definition: "Earnings before interest, taxes, depreciation, and amortization."
 *
 * The reader is `parseNarrationFrontMatter(...).acronyms` (resolve-narration). Preserves flat
 * directives, any OTHER nested block (incl. `lexicon:`), and the body. An entry with an invalid term
 * or an empty expansion is dropped (the parser would skip it too). Later duplicate terms win.
 */
export function setFrontMatterAcronyms(source: string, entries: Iterable<[string, AcronymEntry]>): string {
	// De-dupe by term (last wins, mirroring the parser), preserving first-seen order.
	const seen = new Map<string, AcronymEntry>();
	for (const [rawTerm, entry] of entries) {
		const term = String(rawTerm ?? '').trim();
		const expansion = String(entry?.expansion ?? '').trim();
		// `expansion`/`definition` are reserved block-object field names — `parseAcronyms` skips them
		// as standalone terms, so emitting one would silently vanish on read. Reject to match the reader.
		if (!ACRONYM_TERM_RE.test(term) || !expansion || term === 'expansion' || term === 'definition') continue;
		seen.set(term, { expansion, definition: String(entry?.definition ?? '').trim() || undefined });
	}
	const child: string[] = [];
	for (const [term, entry] of seen) {
		if (entry.definition) {
			child.push(`  ${term}:`);
			child.push(`    expansion: ${quoteIfNeeded(entry.expansion)}`);
			child.push(`    definition: ${quoteIfNeeded(entry.definition)}`);
		} else {
			child.push(`  ${term}: ${quoteIfNeeded(entry.expansion)}`);
		}
	}
	// Lossless since #1257: only this block's own lines change (`writeFrontMatterBlock`).
	return writeFrontMatterBlock(source, 'acronyms', child);
}
