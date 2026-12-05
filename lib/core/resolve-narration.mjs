/**
 * lib/core/resolve-narration.mjs
 *
 * Deck front-matter → narration reference data, parsed ONCE and shared (HARD RULE #1)
 * by both narration producers: the CLI/export caption sidecar (lattice.js,
 * via dynamic import) and the live Studio Present read-aloud (docs, direct import).
 * One source ⇒ the two producers can never drift (the divergence #904 fixed).
 *
 * The house has no YAML dependency and its other front-matter parsers are FLAT
 * `key: value` readers (lib/engine/directives.js) that cannot see a nested block. This
 * is the dedicated, bespoke parser for the NESTED narration key `terms:` — the same move
 * `resolve-color-mode.js` / `parseFinishOverride` made for their non-flat keys:
 *
 *   terms:
 *     Derby: Darby                              # plain value → what the voice says
 *     ARR: { expansion: annual recurring revenue, definition: "Revenue that recurs." }
 *     EBITDA:                                   # block object (comma-safe definitions)
 *       pronounce: ee bit dah
 *       definition: "Earnings before interest, taxes, depreciation, and amortization."
 *
 * One map of what a term means (`expansion`), how it is said (`pronounce`) and what it is
 * (`definition`) (2026-11-16). The older `acronyms:` and `lexicon:` were retired on 2026-12-04 with no
 * alias: this reader never reads them, and `lint:deck --fix` moves them to `terms:`.
 *
 * A slide's `<!-- @say{…} -->` (highest precedence) is recognized by the producers, not here —
 * this file only owns the front-matter blocks. The front-matter `say:` map was removed on
 * 2026-11-20 (engineering/decisions/2026-11-20-four-notes.md N6); a slide's say line lives on
 * the slide. Pure + dependency-free
 * (bundles to the browser, unit-testable in isolation). Returns plain Maps; cadenza never
 * parses YAML — it receives ready data.
 */

/** Extract the raw front-matter block body (between the leading `---` fences), or ''.
 *  Tolerates trailing spaces/tabs after either fence, matching the lenient parsers the
 *  rest of the app uses (front-matter.ts / directives.js) — else a deck that renders
 *  fine everywhere would have its registry SILENTLY dropped. */
function frontMatterBody(md) {
  if (!md || typeof md !== 'string') return '';
  const m = md.match(/^﻿?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*\r?\n?/);
  return m ? m[1] : '';
}

/**
 * A value with its YAML comment cut off, as YAML reads it: a `#` after whitespace, outside quotes,
 * starts a comment (`Yearn: yurn # the protocol` says "yurn"). A quote opens a string only at the
 * START of a scalar (the value's start, or after `{`, `,` or `:` in a flow map), so the apostrophe in
 * `Derby's place` is a letter, and a `#` with no space before it (`C#`) is part of the word.
 */
function withoutComment(s) {
  let quote = '';
  let prev = ''; // the last non-space character outside a string
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      if (quote === '"' && c === '\\') i++; // `\"` and `\\` inside a double-quoted string are escapes, not its end
      else if (c === quote) quote = '';
      continue;
    }
    if ((c === '"' || c === "'") && (prev === '' || prev === '{' || prev === ',' || prev === ':')) {
      quote = c;
      continue;
    }
    if (c === '#' && (i === 0 || /\s/.test(s[i - 1]))) return s.slice(0, i).trimEnd();
    if (!/\s/.test(c)) prev = c;
  }
  return s;
}

/** Strip one layer of matching straight quotes; trim. A DOUBLE-quoted value also decodes the
 *  escapes the Studio writer emits (`\"`→`"`, `\\`→`\`, via front-matter.ts `quoteIfNeeded`), so a
 *  UI-written value containing a quote/backslash round-trips losslessly; single quotes don't escape. */
function unquote(s, { comments = true } = {}) {
  const t = (comments ? withoutComment(String(s ?? '')) : String(s ?? '')).trim();
  if (t.length >= 2 && t[0] === '"' && t.at(-1) === '"') return t.slice(1, -1).replace(/\\(["\\])/g, '$1');
  if (t.length >= 2 && t[0] === "'" && t.at(-1) === "'") return t.slice(1, -1);
  return t;
}

/**
 * The child lines of a top-level `key:` block — every subsequent line indented deeper
 * than the key line, stopping at the first line dedented back to the root. Returns []
 * when the key is absent or has no indented body.
 *
 * The header is matched ONLY at the front-matter ROOT indent (column 0). A same-named
 * key NESTED under another block — e.g. a `terms:` sub-key under `lenses:` — is
 * indented, so it must NOT open a block of its own; otherwise its children would be
 * double-parsed (once as the parent's body, again as this key's block). Front-matter
 * registry keys are always top-level, so a root-only match loses nothing real.
 */
function blockLines(body, key) {
  const lines = body.split(/\r?\n/);
  const out = [];
  // The LAST root header of the key is the block (#3050, D1): a repeated key reads as its last line
  // everywhere, as js-yaml reads a repeated map key; `lint:deck` warns on the earlier ones
  // (`duplicate-key`). `key :` is the same key.
  // The LAST root line of the key, block header or not: when that line is a flow form (`terms: {…}`),
  // which this reader does not parse, the earlier block is dead and the read is empty, as it would be for
  // that line alone.
  const start = lines.findLastIndex((line) => {
    const m = line.match(/^([A-Za-z][\w-]*)[ \t]*:/); // root indent only — no leading space
    return m && m[1] === key;
  });
  if (start < 0 || !/:[ \t]*$/.test(withoutComment(lines[start]))) return out; // `terms: # note` is still a block header
  for (const line of lines.slice(start + 1)) {
    if (line.trim() === '') continue; // blank lines don't end a block
    if (line.trim().startsWith('#')) continue; // nor do comment lines, at any indent: YAML ignores them
    const indent = line.match(/^(\s*)/)[1].length;
    if (indent === 0) break; // dedent back to a root sibling → block over
    out.push({ indent, text: line.trim(), raw: line });
  }
  return out;
}

/** Split a flow-object body `a: x, b: "y, z"` on top-level commas (quote-aware). */
function splitFlowPairs(inner) {
  const parts = [];
  let buf = '';
  let quote = '';
  let depth = 0; // a nested `{…}` (a term's own fields inside `terms: {…}`) is one pair
  for (const ch of inner) {
    if (quote) {
      buf += ch;
      if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      buf += ch;
    } else if (ch === ',' && depth === 0) {
      parts.push(buf);
      buf = '';
    } else {
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
      buf += ch;
    }
  }
  if (buf.trim()) parts.push(buf);
  return parts;
}

/** Parse `expansion: … , definition: …` (inline flow OR block child lines) → object. */
function parseEntryFields(pairs, unknown) {
  const obj = {};
  for (const p of pairs) {
    const kv = p.match(/^\s*([A-Za-z][\w-]*)\s*:\s*([\s\S]*)$/);
    if (!kv) {
      if (unknown && withoutComment(p).trim()) unknown.push(p.trim());
      continue;
    }
    const k = kv[1].toLowerCase();
    if (k === 'expansion' || k === 'definition' || k === 'pronounce') obj[k] = unquote(kv[2]);
    else if (unknown) unknown.push(kv[1]);
  }
  return obj;
}

// A `terms:` key, as YAML reads a map key: a quoted string (a glyph, anything), or a PLAIN run that may
// hold spaces (`Oct. Tenth`) up to the colon that ends it. The colon must be followed by a space or the
// line's end. A key with a colon in it (`16:9`) must be quoted, as YAML needs it: unquoted, the reader
// cannot read it and `terms-entry-ignored` says so. A plain
// key never opens with a quote, a bracket or a `#` (a comment); a `- ` list item is turned away before
// this pattern runs. Group 4 (the value) is undefined when the line ends at the colon.
const TERM_KEY = /^(?:"([^"]+)"[ \t]*|'([^']+)'[ \t]*|([^\s"'{}[\]#,][^:]*)):(?:[ \t]([\s\S]*))?$/u;
const ENTRY_FIELDS = new Set(['expansion', 'pronounce', 'definition']);

/**
 * Parse the `terms:` block → Map<term, { expansion?, pronounce?, definition? }>
 * (engineering/decisions/2026-11-16-terms-registry.md §3). A PLAIN value is what the voice says, so it
 * lands in `pronounce`; an empty plain value (`"🎯": ""`) is kept and silences the token. The object
 * form (flow `{…}` or indented child lines) carries any of the three fields. The whole block may also be
 * one flow map (`terms: { Yearn: yurn }`). Later duplicate keys win.
 *
 * Every line the reader does NOT turn into an entry is pushed to `issues` (when given) with the reason,
 * so `lint:deck` reports exactly what this reader skipped rather than re-deriving it (HARD RULE #7).
 */
function parseTerms(body, issues) {
  const out = new Map();
  const note = (raw, problem, detail) => issues?.push({ raw: String(raw).trim(), problem, ...(detail ? { detail } : {}) });
  const entry = (raw, term, rest, childLines) => {
    let fields;
    const unknown = [];
    const value = withoutComment(rest).trim();
    if (value.startsWith('{')) fields = parseEntryFields(splitFlowPairs(value.replace(/^\{/, '').replace(/\}\s*$/, '')), unknown);
    else if (value) fields = { pronounce: unquote(value) }; // `""` / `''` unquote to '' — the silence form
    else fields = parseEntryFields(childLines ?? [], unknown);
    for (const u of unknown) note(raw, 'unknown-field', u);
    if (fields.expansion || fields.definition || fields.pronounce !== undefined) out.set(term, fields);
    else if (!unknown.length) note(raw, 'empty');
  };
  // `terms: { … }` on the header line itself.
  const rootLines = body.split(/\r?\n/);
  const root = rootLines.findLast((l) => /^terms[ \t]*:/.test(l));
  const inline = root ? withoutComment(root.replace(/^terms[ \t]*:/, '')).trim() : '';
  if (inline) {
    if (!inline.startsWith('{')) { note(root, 'not-a-map'); return out; }
    for (const pair of splitFlowPairs(inline.replace(/^\{/, '').replace(/\}\s*$/, ''))) {
      if (!pair.trim()) continue;
      const head = pair.trim().match(TERM_KEY);
      if (!head) { note(pair, 'unreadable'); continue; }
      entry(pair, head[1] ?? head[2] ?? head[3].trim(), head[4] ?? '');
    }
    return out;
  }
  const lines = blockLines(body, 'terms');
  if (!lines.length) return out;
  const entryIndent = Math.min(...lines.map((l) => l.indent));
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.text.startsWith('#')) { i++; continue; } // a comment line
    if (line.indent !== entryIndent) { note(line.text, 'stray'); i++; continue; }
    const listItem = line.text === '-' || line.text.startsWith('- ');
    const head = listItem ? null : line.text.match(TERM_KEY);
    if (!head) {
      note(line.text, listItem ? 'list-item' : 'unreadable');
      i++;
      while (i < lines.length && lines[i].indent > entryIndent) i++; // its children go with it
      continue;
    }
    const term = head[1] ?? head[2] ?? head[3].trim();
    const rest = head[4] ?? '';
    i++;
    const child = [];
    if (!withoutComment(rest).trim()) {
      while (i < lines.length && lines[i].indent > entryIndent) {
        if (!lines[i].text.startsWith('#')) child.push(lines[i].text);
        i++;
      }
    }
    // A child line under-indented to the entry level would read as a term named `pronounce` etc. A
    // QUOTED key is deliberate (the Studio writes a field-named term that way), so only a bare one skips.
    if (head[3] !== undefined && ENTRY_FIELDS.has(term)) { note(line.text, 'field-as-term'); continue; }
    entry(line.text, term, rest, child);
  }
  return out;
}

/**
 * What the `terms:` reader SKIPPED, line by line, and why — the source `lint:deck` reports from, so the
 * warning and the reader can never disagree. Each issue is `{ raw, problem, detail? }`: `problem` is one
 * of `unknown-field` (detail: the field name), `empty`, `list-item`, `unreadable`, `stray`,
 * `field-as-term` or `not-a-map`.
 */
export function termsIssues(md) {
  const issues = [];
  parseTerms(frontMatterBody(md), issues);
  return issues;
}

/**
 * The deck's TERM registry: Map<term, { expansion?, pronounce?, definition? }>, read from `terms:`.
 */
export function termEntries(md) {
  return parseTerms(frontMatterBody(md));
}

/**
 * What the voice says for each term: `pronounce`, else `expansion` (an empty `pronounce` silences).
 * The ONE map every narration producer hands Cadenza as `terms` (HARD RULE #1).
 */
export function termsSpokenMap(md) {
  const out = new Map();
  for (const [term, entry] of termEntries(md)) {
    const spoken = entry.pronounce ?? entry.expansion;
    if (spoken !== undefined) out.set(term, spoken);
  }
  return out;
}

/**
 * The deck's narration language — the value of the Marp `lang:` front-matter directive
 * (lib/engine/directives.js recognizes it; it also sets the document language for a11y),
 * lowercased, or null when absent. The locale GUARD (#919): both narration producers pass this
 * to Cadenza's `buildTrack`, which bypasses the English lexicon + number/period expansion for
 * a non-English deck (see `isEnglishLang` in cadenza's normalize) so narration doesn't inject
 * English words into a non-English deck's captions. Extracted here (once, HARD RULE #1) so the
 * export sidecar and Present read the SAME key identically. A flat scalar read — matches the
 * house "no multi-line front-matter values" rule the flat readers assume.
 */
export function frontMatterLang(md) {
  const body = frontMatterBody(md);
  const m = [...body.matchAll(/^lang[ \t]*:[ \t]*(.+?)[ \t]*$/gm)].pop(); // the last repeat wins (#3050, D1)
  const v = m ? unquote(m[1]) : '';
  return v ? v.toLowerCase() : null;
}

export default { termEntries, termsSpokenMap, termsIssues, frontMatterLang };
