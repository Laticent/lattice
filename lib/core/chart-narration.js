/**
 * chart-narration — a deliberately narrow set of narrators for slide classes
 * whose real insight is a COMPUTED relationship that exists only in the
 * rendered chart, never in the raw slide Markdown `slideToSpeech` reads.
 *
 * Read-aloud/Present only ever has the slide's raw Markdown (no rendered
 * HTML) at the point narration is built, so each narrator below re-derives the
 * SAME parse its component's transform does, directly off the Markdown list
 * syntax `slideToSpeech` already understands — no HTML walker needed.
 *
 * TWO KINDS OF NARRATOR LIVE HERE, and the second one arrived on 2026-09-21.
 *
 * The PILOTS (funnel, radar, quadrant, state-chart, journey, diagram) each exist
 * because their render computes a fact the Markdown never states — funnel's
 * stage-over-stage conversion is the model — and each earns its place one
 * component at a time. §3.2 of
 * engineering/decisions/2026-07-09-cadenza-narration-quality.md carries the funnel
 * pilot's original reasoning, and §7 records why the rest got nothing.
 *
 * §7's second half is now RETIRED, and it is worth saying why rather than quietly
 * contradicting it. It argued that a component authoring its numbers directly
 * (piechart's typed %, word-cloud's rank) had nothing for a narrator to add. That is
 * true of INSIGHT and false of COVERAGE: measuring the real export across all 71
 * components found those same components speaking 0.09-0.28 of their source
 * characters, because the speech walker skips the picture their numbers live in and
 * nothing replaces it. A typed number nobody hears is not "already narrated".
 * `narrateDataSeries` at the bottom of this file is the floor that answers that —
 * one generic reader for every component whose figure carries its data off the
 * slide — and a pilot remains the upgrade on top of it. The measurement is
 * engineering/decisions/2026-09-20-narration-audit.md Finding 1; the narrator's own
 * docblock carries the rest.
 *
 * So the bar for a PILOT is unchanged: it earns its place when the render computes
 * a fact a listener needs and the raw text doesn't say. The bar for the floor is
 * different and lower on purpose: the numbers reaching the voice at all.
 *
 * Every narrator, when it fires, REPLACES `slideToSpeech` for that slide (see
 * `narrateChart`'s call sites in the export's writeCaptionsSidecar and Present's
 * PresentOverlay.tsx) — so each one narrates the FULL slide (heading + data),
 * not just the computed add-on, exactly like `slideToSpeech` would have. A
 * narrator returns null whenever there's nothing it can add beyond what
 * `slideToSpeech` already says correctly, deferring to it rather than
 * duplicating it questionably.
 *
 * SHARED KERNEL (HARD RULE #1): both narration producers call this ONE kernel, so
 * a given chart slide's Markdown narrates identically wherever it runs — no second
 * copy to drift. (The two surfaces agree on WHICH Markdown is a chart slide whenever
 * each rendered section is its own `---` block — the Studio's slide model and the
 * house authoring convention; the export aligns to the engine's rendered sections,
 * Present to its `---`-based editing model.) Home is `lib/core` (the Lattice shared
 * kernel, bundled to the browser via read-along-core), NOT cadenza — the narrators are
 * Lattice-component-specific and cadenza stays a domain-agnostic, spin-off-able
 * engine. Ported from docs/src/components/studio/chart-narration.ts
 * (2026-07-12, #902 Gap 1 Phase 2). Deps: the shared `slideToSpeech`
 * (lib/core/slide-speech.js) + cadenza's `numberToWords` / `toSpokenText`.
 */

const { numberToWords, toSpokenText } = require('@laticent/cadenza');
const { parseBracketList } = require('@laticent/segno/read');
const { readPoint } = require('./chart-point');
const { labelSetFor, parseInlineSet } = require('./label-set');
const { readMarkedCell, leadingBracketPrefix } = require('./checks-leading');

/**
 * `s` with each markdown link or image replaced by its label: `s.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')` in one pass.
 * That regex is polynomial (recheck): from every `[` with no `)` after its `](`, `[^)]*` read to the end of the text. Here
 * each `]` and `)` is found once and reused by the openers before it (HARD RULE #32, the regex census).
 */
function stripMdLinks(s) {
  let out = '';
  let from = 0;
  let close = -1;
  let paren = -1;
  let i = s.indexOf('[');
  while (i !== -1) {
    // The first `]` after this `[` is the cached one while this `[` stands before it (`[^\]]*` cannot cross a `]`).
    if (close < i) {
      close = s.indexOf(']', i + 1);
      if (close === -1) break; // no later `[` has a `]` after it either
    }
    if (s[close + 1] !== '(') {
      i = s.indexOf('[', i + 1);
      continue;
    }
    if (paren < close + 2) {
      paren = s.indexOf(')', close + 2);
      if (paren === -1) break; // no later link can close either
    }
    const start = i > from && s[i - 1] === '!' ? i - 1 : i;
    out += s.slice(from, start) + s.slice(i + 1, close);
    from = paren + 1;
    i = s.indexOf('[', from);
  }
  return out + s.slice(from);
}

const { parseCell, SHAPES: GRID_SHAPES } = require('./matrix-grid-cells');
const { readAxisMember, readTimeAxisMember } = require('./axis-member');
const AXIS_CATALOG = require('./axis-catalog.generated.js');
const { slideToSpeech, isLiteralSlide, blankHtmlComments, createFenceReader } = require('./slide-speech');
const { chartStatus, spokenStatus } = require('./chart-status');
// hub-spoke's ONE reading of a slide (grammar, channel rule, drawing caps), shared with its
// kernel and the linter, so the voice says exactly the spokes the picture draws (#1, #7).
// The GRAMMAR file, not the whole model: the voice never fits or lints, and this module
// rides the Studio's eager path inside read-along-core.generated.js.
const hubSpokeModel = require('./hub-spoke-grammar');
const { LIST_ITEM, firstListTree, trailingPills } = require('./first-list-tree');
const { readTowerSize, readTowerShare } = require('./tower-size');
const RISK = require('./risk-matrix-model');
const HISTOGRAM = require('./histogram-model');
const EP = require('./ep-curve-model');
const { parseTimePoint, parseSpanToken } = require('./gantt-time');
const { spokenKanbanSize } = require('./kanban-sizes');
const { readGanttPill } = require('./gantt-pill');
const { readCellNote, readDescription } = require('./cell-note');
const { readLegend, gridTarget, calloutsOff, MAX_ANCHORED, CALLOUT_READERS } = require('./legend');
const { readJourneyStep } = require('./journey-step');
// The plugins that read a fence aloud (their `narrate` role, spec/LPM.md §4.9), in dependency order. The first fence of
// the first one present on a slide is its diagram, as the ENGINE parses the deck (lib/core/plugin-fences.mjs), the same
// fences the CLI's bake draws, so the voice reads exactly the diagram the slide shows.
const { fencesOfPlugin } = require('./plugin-fences.mjs');
const { NARRATORS: FENCE_NARRATORS } = require('../plugins/narrate.generated.js');
let fenceNarrators = null;
/** Each narrating plugin with its narrator, built once: the host hands every one the same speech helpers. */
function narrators() {
  fenceNarrators ??= FENCE_NARRATORS.map((n) => ({ plugin: n.plugin, ...n.create({ stripMdLinks, terminate, heading, joinWithAnd, niceCeil, sayValue, numberToWords }) }));
  return fenceNarrators;
}
/** The first narrated fence on a slide: its body and the narrator that reads it, or null. */
function firstNarratedFence(src) {
  for (const n of narrators()) {
    const [first] = fencesOfPlugin(n.plugin, src);
    if (first) return { body: first.body, narrator: n };
  }
  return null;
}

// The slide's own class (its record's `layout` / `class`), read by the engine's comment grammar (lib/core/comment-directive.js)
// asked about the one key, rather than a local pattern: the FIRST spot `_class:` comment in the
// slide, as the pattern this replaced returned, or null. Fence-blind, as it was; the callers blank
// fences first where it matters (`withoutFences`).
const { readSettingEntries, commentBodies } = require('./comment-directive');
const CLASS_ONLY = { known: new Set(['class']) };
function spotClassValue(markdown) {
  // A record's class (since the cut, record note §15 slice E, an old `_class:` comment sets nothing, as in the engine).
  for (const body of commentBodies(markdown)) {
    const d = readSettingEntries(`<!--${body}-->`, CLASS_ONLY).at(-1);
    if (d?.spot) return d.value;
  }
  return null;
}

/**
 * Does the slide's `_class:` directive carry `token` as one of its
 * space-separated words? `_class: funnel` may carry a base modifier (`funnel
 * dark`, `funnel compact`, `funnel accent` — lib/base/base.docs.md; see
 * funnel.gallery.md), so this checks token membership, not the exact string —
 * and, unlike a `\bfunnel\b` regex, correctly does NOT match a hyphenated
 * class like `funnel-detail` (a `\b` word boundary sits on either side of a
 * hyphen too, so it would otherwise false-positive on that substring).
 */
function hasClassToken(markdown, token) {
  const cls = spotClassValue(markdown);
  if (cls === null) return false;
  return cls.split(/\s+/).includes(token);
}

/**
 * Blank out fenced code block bodies. A slide demonstrating a component's
 * syntax as a doc example (inside a fence) must not be mistaken for an actual
 * instance of that component — used before every check below (class,
 * heading, data) so they all agree on what's fenced instead of each tracking
 * it separately.
 *
 * BOTH fence characters, through the shared reader (`createFenceReader`, slide-speech.js) —
 * this used to carry its own backtick-only toggle, so a `~~~` fence's body was not fenced
 * as far as narration was concerned and its source lines narrated.
 *
 * An UNTERMINATED fence (a forgotten closing marker) stays open to the end of the slide, so
 * everything after it is blanked too — a deliberately conservative failure mode, not a bug
 * to route around: the alternative (treating the rest of the slide as un-fenced once the
 * state looks unreliable) would let genuine fenced EXAMPLE content be parsed as if it were
 * real component data, which is worse than under-narrating. A narrator that ends up with too
 * little data to work with simply returns null, and `slideToSpeech` (which shares this
 * reader, and so this behavior) takes over.
 *
 * Line count is preserved — `speakLeftover` filters by ORIGINAL INDEX against a `consumed`
 * Set, so a dropped line would shift every index after it.
 */
/**
 * Blank every fenced block, PRESERVING THE LINE COUNT so `consumed` indices still
 * line up with the author's original text.
 */
function withoutFences(markdown) {
  const out = [];
  const fence = createFenceReader();
  for (const line of String(markdown || '').split('\n')) {
    out.push(fence.read(line) === 'outside' ? line : '');
  }
  return out.join('\n');
}

/**
 * WHICH LINES WERE FENCE DELIMITERS — returned as indices, NOT written into the text.
 *
 * `parseDataRows` needs to know a fenced block is there, because a code block between
 * two rows ends the list the chart is built from (`extractFirstList`) and the rows
 * after it are drawn as plain bullets. Blanking the delimiter along with the body
 * made the whole block look like empty lines, and narration read straight through:
 * measured on the real export, a chart drawing ONE bar while the voice said "two of
 * three cleared the plan line".
 *
 * The first fix wrote a sentinel character into the blanked text. That leaked: two NUL
 * bytes reached `narrateStateChart`'s spoken string, because it builds its own flatten
 * with `slideToSpeech` and never passes through `speakLeftover`, where the sentinel was
 * being stripped. A sentinel in shared text is only ever as safe as the least careful
 * consumer, and there are five. So the boundary is a SET OF LINE NUMBERS handed to the
 * one function that wants it, and no text anywhere carries a marker.
 */
function fenceMarkerLines(markdown) {
  const marks = new Set();
  const fence = createFenceReader();
  String(markdown || '').split('\n').forEach((line, i) => {
    if (fence.read(line) === 'marker') marks.add(i);
  });
  return marks;
}

/**
 * Repeatedly strip trailing backtick-delimited pills off a lead line's text —
 * first a port of the v1 state chart's `stripTrailingPills` (the state chart now
 * reads its states through the flowchart grammar), still used by quadrant's item
 * parser: a quadrant `trail` item (`` `5, 60` `3, 78` `` — before/after
 * coordinates as TWO separate pills) carries more than one trailing pill on one line.
 */
function stripTrailingPills(lead) {
  // ONE right-to-left pass. A trailing pill is the text between the last two backticks, with only whitespace after
  // it, so each step walks back over that whitespace and finds the opening backtick with `lastIndexOf`. This was
  // `/^([\s\S]*?)\s*`([^`]+)`\s*$/` once per pill, which re-read the whole remaining lead each time: pills x line
  // length (443 ms at 1,600 pills). Same result on every input: test/unit/core/chart-narration.test.js compares the
  // two on a seeded sample.
  const text = lead; // not String(lead): a missing lead throws here, as the regex's `.match` did
  const pills = [];
  let end = text.length;
  for (;;) {
    let close = end;
    while (close > 0 && /\s/.test(text[close - 1])) close--;
    if (close < 2 || text[close - 1] !== '`') break; // a pill needs an opener before its closer
    const open = text.lastIndexOf('`', close - 2);
    if (open < 0 || open === close - 2) break; // no opener, or an empty `` pair, which `[^`]+` refused
    pills.unshift(text.slice(open + 1, close - 1).trim());
    end = open;
  }
  return { label: text.slice(0, end).trim(), pills };
}

/** A top-level (unindented) `- Name` bullet — a series/section/group/heading
 *  line, shared across journey/radar/quadrant's two-level list grammar. */
function isTopLevelBullet(raw) {
  return /^-\s+/.test(raw);
}

/** A nested (indented) `-`/`*` bullet — the data line under a top-level one. */
function isNestedBullet(raw) {
  return /^\s+[-*]\s+/.test(raw);
}

/** Add a sentence terminator if `text` doesn't already end with one. */
function terminate(text) {
  const t = text.trim();
  if (!t) return '';
  return /[.!?;:,…]\s*$/.test(t) ? t : `${t}.`;
}

// ── The binding: what each sentence names ─────────────────────────────────────
//
// A narrator builds each sentence FROM the chart's data, the same data the renderer stamps onto
// the SVG as `data-mark` / `data-series` / `data-label`. So the narrator knows which part of the
// picture every sentence is about; the Guide used to throw that away and guess it back from the
// words. A `Said` is a sentence that keeps it: its text, plus the ACT it performs in the scene
// (engineering/decisions/2026-09-27-delivery-styles-and-component-scenes.md §3) and the UNIT it
// names, addressed by the ids the component's `gesture` unit templates read (merged over its archetype).
//
// A `Said` is a String object, so every narrator that joins its parts with `' '` still produces
// the same characters: the spoken text is byte-identical with or without the binding. Anything
// that rebuilds the text (`terminate`, `.trim()`) returns a primitive and drops the binding, so a
// narrator wraps a sentence LAST, after it is terminated.

/** A sentence and what it names. `ref`: `{ act, unit?, id?, value?, label? }`. */
class Said extends String {
  constructor(text, ref) {
    super(text);
    this.ref = ref;
  }
}

/** Bind `text` to what it names; an empty sentence stays an empty primitive. */
function said(text, ref) {
  return text ? new Said(text, ref) : text;
}

/** The binding of the most recent `compose` — read by `narrateChartScript`, reset before each run. */
let lastScript = null;

/**
 * Join a narrator's parts exactly as `parts.join(' ')` does, and record each bound part's
 * character span in that text. The spans are what the caption track's `charOffset` lands in, so
 * a cue finds its binding without reading its words.
 */
function compose(parts) {
  const refs = [];
  let at = 0;
  parts.forEach((p, i) => {
    if (i) at += 1;
    const s = String(p ?? '');
    if (p instanceof Said && s) refs.push({ start: at, end: at + s.length, ...p.ref });
    at += s.length;
  });
  const text = parts.join(' ');
  lastScript = { text, refs };
  return text;
}

/** The slide's heading (any `#`–`######`), spoken-ready with a terminator, or
 *  ''. Accepts every level — `slideToSpeech` itself speaks any heading level,
 *  and journey.manifest.json documents `h1, h2` as its valid heading slot, so
 *  a `##`-only match silently dropped an h1-headed slide's title entirely (an
 *  independent-checker finding: this narrator fully REPLACES slideToSpeech,
 *  so its own heading-recognition contract can't be narrower). */
function heading(markdown) {
  const m = markdown.match(/^#{1,6}\s+(.+)$/m);
  if (!m) return '';
  // A code span's text is literal; outside one, an entity decodes as the slide shows it (`AT&amp;T` is
  // "AT&T"). Split on code spans so `&amp;` written inside one still reads as written.
  return terminate(m[1].split(/(`[^`]*`)/).map((part) => (part.startsWith('`') ? part.slice(1, -1) : part.replace(ENTITY, decodeEntity))).join(''));
}

const { DETAIL_CHARTS, recordChart, recordFields, recordPills, legacySpans, rowSchema } = require('./chart-rows');
const { readChartRows } = require('./chart-row-source');
const { bridgeRecords, lastCodeSpan } = require('./chart-source-bridge');
const { INLINE_CODE_LITERAL, isLiteralFromSource } = require('./resolve-inline-code');

/**
 * The `>` descriptions of the slide `narrateChart` is narrating, from the one row reader
 * (lib/core/chart-rows.js): `{ lineCount, list }`, where `lineCount` is the line count of the
 * slide without them, which is the markdown every narrator is handed.
 * Null outside `narrateChart`, or on a slide with none. Set for the length of one synchronous
 * `narrateChart` call, so the detail walk and the leftover tail can find them without every
 * narrator threading them through.
 */
let rowDescriptions = null;

/**
 * The records a NATIVE chart's narrator reads itself (`rows.native`): a line of the slide being narrated -> the record text
 * claimed on it, set around the narrators like `rowDescriptions`. Null for every other chart, whose records the source bridge
 * rewrites to the old spans.
 * @type {{ chart: string, lines: Map<number, string> }|null}
 */
let recordClaims = null;

/**
 * One row's text split at its claimed record: the label before it and the record's fields (chart-rows.js `recordFields`,
 * the reader the transform uses). The source bridge has already rewritten a record the old spans can spell, so the row ends in
 * those spans (or, for a record they cannot spell, in the record itself): this strips exactly that tail. Null when no record is
 * claimed on `line`, or the row does not end in it (a record on a continuation line, a row the scanner reads the old way), and the
 * caller reads the row's spans as it always did.
 * @param {number} line
 * @param {string} text  the row's lead text
 */
function claimedRecord(line, text) {
  const claim = recordClaims?.lines.get(line);
  if (claim == null) return null;
  const fields = recordFields(recordClaims.chart, claim);
  if (!fields) return null;
  const spans = legacySpans(recordClaims.chart, claim);
  if (!spans) {
    // The old spans cannot spell it: the record is still on the line.
    const span = lastCodeSpan(text);
    return span && span.content === claim ? { lead: text.slice(0, span.start), fields, text: claim } : null;
  }
  // The bridge wrote the spans the old form would have: strip exactly that tail, last span first.
  let lead = text;
  for (let k = spans.length - 1; k >= 0; k--) {
    const m = lead.match(/^([\s\S]*?)\s*`([^`]+)`\s*$/);
    if (!m || m[2].trim() !== spans[k]) return null;
    lead = m[1];
  }
  return { lead, fields, text: claim };
}

/**
 * A claimed record (`claimedRecord`) as the label and trailing pills a data row reads, the reader the transform uses (chart-rows.js
 * `recordPills`): bullet's value and target, or the chart's leading fields in its schema's order. Null for no record, or one the old
 * spans cannot spell (the caller reads the row's spans as it always did).
 * @param {{ lead: string, fields: Record<string, string|string[]>, text: string }|null} record
 * @returns {{ label: string, pills: string[] }|null}
 */
function claimedRow(record) {
  if (!record) return null;
  const chart = recordClaims.chart;
  if (chart === 'bullet') return { label: record.lead.trim(), pills: [record.fields.value, record.fields.target].filter((v) => v != null) };
  // A chart whose row IS a record (scatter's point): the pills ahead of it are prose the author pilled, then the record itself.
  if (rowSchema(chart)?.rows.legacy === 'record') {
    const head = stripTrailingPills(record.lead);
    return { label: head.label, pills: [...head.pills, record.text] };
  }
  const pills = recordPills(chart, record.fields);
  return pills ? { label: record.lead.trim(), pills } : null;
}

/**
 * The slide's lines as `{ i, raw }`, with each row description placed where it sat in the source:
 * one bullet per paragraph at its row's content column, one a level deeper per list item inside
 * it. That is the shape a nested detail bullet has, so a description is said exactly as one is.
 * A description line's `i` counts on past the slide's last line, so a `consumed` set marks it
 * spoken like any other. The lines are recognized as the slide's by their count: every narrator
 * derives its text line for line (`blankHtmlComments`, `withoutFences`), so a text with another
 * count is not the slide, and its lines pass through untouched.
 * @param {string[]} lines
 */
function withDescriptions(lines) {
  const d = rowDescriptions;
  if (!d || lines.length !== d.lineCount) return lines.map((raw, i) => ({ i, raw }));
  const out = [];
  const put = (desc) => {
    const ind = ' '.repeat(desc.content);
    desc.blocks.forEach((b, k) => {
      out.push({ i: desc.first + k, raw: b.kind === 'para' ? `${ind}- ${b.text}` : `${ind}  - ${b.text}` });
    });
  };
  for (let i = 0; i < lines.length; i++) {
    for (const desc of d.list) if (desc.at === i) put(desc);
    out.push({ i, raw: lines[i] });
  }
  for (const desc of d.list) if (desc.at >= lines.length) put(desc);
  return out;
}

/**
 * `firstListTree` over the slide with its row descriptions in place (`withDescriptions`), so a
 * description is a child of its row as a nested detail bullet is. Line numbers, in the nodes and
 * in `consumed`, are the slide's own (a description's count on past its last line).
 */
function listTreeOf(md) {
  const walk = withDescriptions(md.split('\n'));
  if (walk.every((w, k) => w.i === k)) return firstListTree(md);
  const { roots, consumed } = firstListTree(walk.map((w) => w.raw).join('\n'));
  const remap = (nodes) => { for (const n of nodes) { n.line = walk[n.line].i; remap(n.children); } };
  remap(roots);
  return { roots, consumed: new Set([...consumed].map((k) => walk[k].i)) };
}

/** Leading whitespace length — used to distinguish a data line (the first
 *  nested level under a top-level bullet) from a DEEPER per-item detail
 *  sublist (a second nested level), which parses to the same `isNestedBullet`
 *  regex but is NOT itself a data point. Depth-blind parsing was a real bug
 *  (see `parseRadarSeries`/`parseQuadrantGroups`): a detail line that itself
 *  ends in a number got ingested as a phantom axis/item, corrupting the
 *  auto-fit scale with a confidently wrong number — worse than dropping it. */
function leadingSpaces(raw) {
  return raw.length - raw.trimStart().length;
}

/**
 * Classify a nested line's depth against its group's established "data"
 * level, tolerant of realistic indentation variance. An exact-match depth
 * check (the original fix for the detail-sublist bug) turned out to be a bug
 * of its own — CommonMark/markdown-it treats a sibling list item as the SAME
 * nesting level once it's indented enough to belong to the list; it does NOT
 * require exact repetition of a prior sibling's raw character count. A
 * red-team review confirmed real markdown-it renders an ordinary indentation
 * typo (2 spaces vs. 3 on a sibling axis/item/task line) as a plain sibling,
 * while the exact-match check silently excluded it from BOTH the spoken list
 * and the auto-fit scale — reintroducing the "confidently wrong number" bug
 * the depth fix exists to prevent, just via a typo instead of a genuine
 * detail sublist. A genuinely DEEPER "detail" reveal sublist
 * (lib/plugins/chart-family/shared/mark-detail.js) is authored a full
 * extra list-marker's width deeper in every shipping manifest sample (`- `
 * is 2 characters), so the threshold for "detail, not data" is a full +2
 * beyond the shallowest sibling seen so far — not any nonzero difference.
 * `dataIndent` is the running per-group state (start at `null`; the FIRST
 * nested line under a group is always a genuine data line — a detail always
 * follows the data line it belongs to, never precedes it, so seeding from it
 * can't misclassify).
 */
function classifyDepth(indent, dataIndent) {
  if (dataIndent === null || indent < dataIndent) return { isData: true, nextDataIndent: indent };
  return { isData: indent - dataIndent < 2, nextDataIndent: dataIndent };
}

/** A line already accounted for by every narrator's shared grammar: blank,
 *  the `_class:` directive, or the heading itself. */
function isCommonlyConsumed(raw) {
  const line = raw.trim();
  return !line || /^<!--/.test(line) || /^#{1,6}\s/.test(line);
}

/**
 * Speak whatever lines a narrator's own grammar did NOT recognize — an intro
 * paragraph between the heading and the data, a per-item/per-stage detail
 * sublist (funnel/radar/quadrant's shared chart-family "reveal" substrate,
 * `lib/plugins/chart-family/shared/mark-detail.js`), an eyebrow that
 * turned out not to be a parseable scale — via `slideToSpeech`, so a
 * full-replacement narrator never silently drops real authored content just
 * because its own grammar doesn't model it. A red-team/inversion review found
 * this: funnel/radar/quadrant's own default gallery samples all author
 * exactly this kind of content (a per-stage/per-item detail sublist, an
 * interpretive intro sentence), and it was being dropped outright — worse
 * than the pre-narrator baseline, where `slideToSpeech` read everything, just
 * without the computed insight.
 *
 * `consumed` is the exact set of LINE INDICES (into `markdown.split('\n')`)
 * the narrator's own parse already spoke — computed by the parser itself
 * (not re-derived independently here), since only it knows, e.g., which
 * nesting depth was the real data level for THIS slide. Everything else is
 * flattened through the SAME punctuation-aware pipeline `slideToSpeech` uses,
 * then APPENDED — after, not interleaved at its original authored position.
 * That ordering trade-off (a real one, not free) is deliberate: guaranteeing
 * nothing is silently dropped matters more than perfect narration order, and
 * true interleaving would require reconstructing document order across every
 * narrator — a much larger change for a comparatively small listening benefit.
 * The ONE exception every list chart makes is a per-item detail sublist, whose
 * place is known exactly: `speakItemDetail` reads it right after its own item
 * and consumes it, so it never reaches this tail.
 */
function speakLeftover(markdown, consumed) {
  // Blank comments BEFORE the index filter, not after. `consumed` holds indices into
  // the original markdown, so this must not change the line count — and it must run
  // first, because `isCommonlyConsumed` below carries the same `/^<!--/` line-prefix
  // test that leaked a multi-line speaker note into the shipped `.vtt`: it drops the
  // note's OPENING line and leaves the body behind as an orphan no downstream
  // block-aware pass can recognize. Measured leak; see blankHtmlComments.
  const leftover = withDescriptions(blankHtmlComments(markdown).split('\n'))
    .filter(({ i, raw }) => !consumed.has(i) && !isCommonlyConsumed(raw))
    .map(({ raw }) => raw)
    .join('\n');
  // `terminate()` guards the trailing edge specifically: slideToSpeech only
  // auto-punctuates STRUCTURAL lines, so a plain one-line paragraph (a
  // funnel/radar-adjacent tag line with no recognized structural role) comes
  // back with no terminator — and since this result is always APPENDED after
  // a narrator's own already-punctuated sentences, an unterminated tail reads
  // as a fragment trailing off mid-thought (a Munger-inversion finding).
  return terminate(slideToSpeech(leftover, literalOpts()));
}

/**
 * THE DETAIL AN ITEM CARRIES, read right after the item instead of in `speakLeftover`'s tail.
 *
 * A chart's per-item `detail` sublist (`chart-family/shared/mark-detail.js`) is a nested bullet under
 * the item it describes. `speakLeftover` appends every unread line after the whole chart, so a
 * stacked bar read all three years and then "Services priced per seat. Services moved to
 * fixed-fee." with nothing saying which year each belonged to (#2393's follow-up). The heatmap
 * already reads its cell note beside its cell; this is the same rule for every list chart.
 *
 * Returns the line indices that belong to the item on line `anchor`: every NESTED BULLET below it,
 * deeper than it, that the narrator did not consume as data — plus an indented line that directly
 * continues one of those. The walk stops at the first line at or above the item's own indent (the
 * next item, the next row, or the end of the list). A consumed line is skipped rather than ended
 * on, because a `stacked-bar` or `line` category's detail sits BESIDE its data parts. Anything
 * else — a paragraph, a lazy continuation of the item's own line — stays where it was, for
 * `speakLeftover`. The caller adds the returned indices to its `consumed` set so the tail does not
 * read them a second time; a detail is never data, because only lines the parser left unconsumed
 * can come back from here.
 */
function detailLinesUnder(markdown, anchor, consumed) {
  const lines = markdown.split('\n');
  if (anchor == null || !lines[anchor]) return [];
  const base = leadingSpaces(lines[anchor]);
  const out = [];
  let continues = false;
  const walk = withDescriptions(lines);
  for (let k = walk.findIndex((w) => w.i === anchor) + 1; k > 0 && k < walk.length; k++) {
    const { i: j, raw } = walk[k];
    if (!raw.trim()) {
      continues = false;
      continue;
    }
    if (leadingSpaces(raw) <= base) break;
    if (consumed.has(j)) {
      continues = false;
      continue;
    }
    if (isNestedBullet(raw) || continues) {
      out.push(j);
      continues = true;
    } else continues = false;
  }
  return out;
}

/**
 * Speak the detail lines `detailLinesUnder` found, as their own sentences, and mark them
 * consumed. Each detail stays its OWN sentence — never joined onto the item's — because the
 * Present Guide finds a detail's mark by matching the whole sentence against that mark's
 * `<template class="chart-detail">` text (`present-guide.ts` `findDetailTarget`), and a sentence
 * that also carried the item's numbers would no longer match it.
 */
function speakItemDetail(markdown, anchor, consumed) {
  const { lines, text } = itemDetail(markdown, anchor, consumed);
  for (const i of lines) consumed.add(i);
  return text;
}

/** `speakItemDetail` without the side effect: the lines and the spoken text, `consumed` untouched. */
function itemDetail(markdown, anchor, consumed) {
  const idx = detailLinesUnder(markdown, anchor, consumed);
  if (!idx.length) return { lines: [], text: '' };
  const all = new Map(withDescriptions(blankHtmlComments(markdown).split('\n')).map(({ i, raw }) => [i, raw]));
  const picked = idx.map((i) => all.get(i)).filter((raw) => !isCommonlyConsumed(raw));
  if (!picked.length) return { lines: idx, text: '' };
  const cut = Math.min(...picked.map(leadingSpaces));
  return { lines: idx, text: terminate(slideToSpeech(picked.map((l) => speakableSpans(l.slice(cut))).join('\n'), literalOpts())) };
}

/**
 * A detail line's inline LFM spans, as the words the card shows: a pill `{LIVE, tag}` says its
 * text ("LIVE") and not its modifiers, and a spark `~{1 3 2 5}` is a picture, so it says
 * nothing. Before this the narrator read the syntax aloud, braces and all, on the very
 * description the demo deck teaches (the red team on #2690).
 */
function speakableSpans(line) {
  return line
    .replace(/`~\{[^`]*\}`/g, '')
    .replace(/`\{\s*("?)([^,}`"]*)\1[^`]*\}`/g, (_, _q, text) => text.trim());
}

/** "A" | "A and B" | "A, B, and C" — for speaking a list of names. */
function joinWithAnd(items) {
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

/**
 * Round up to a "nice" axis maximum: 1, 2, 2.5, 5 × 10^k — a direct port of
 * the SAME function in radar.transform.js and quadrant.transform.js (kept as
 * a local copy, not an import: those are transform modules with their own
 * copies; a cross-check test pins this copy to their behavior via
 * hand-verified cases rather than a byte-diff).
 */
function niceCeil(v) {
  if (!(v > 0)) return 1;
  const exp = Math.floor(Math.log10(v));
  const base = 10 ** exp;
  const n = v / base;
  let nice;
  if (n <= 1) nice = 1;
  else if (n <= 2) nice = 2;
  else if (n <= 2.5) nice = 2.5;
  else if (n <= 5) nice = 5;
  else nice = 10;
  return nice * base;
}

/** A standalone eyebrow line — one backtick span alone on its line — that
 *  appears BEFORE the slide's heading (radar's `` `Scale · 0–10` ``
 *  convention, or any chart's plain eyebrow). Scoped to before the
 *  heading so a backtick-only line elsewhere in the body (unlikely, but not
 *  impossible in a nested list) can't be mistaken for it. Returns the line
 *  INDEX too, so a firing narrator can mark it consumed and speak it in its
 *  authored (leading) position instead of letting it fall through to
 *  `speakLeftover` and land, unplaced, after all the computed facts — a real
 *  ordering defect a Munger-inversion review found: the eyebrow ended up a
 *  disconnected, unpunctuated fragment trailing after the narration had
 *  already reached a full stop. */
function eyebrowBeforeHeading(markdown) {
  const headingIdx = markdown.search(/^#{1,6}\s/m);
  const head = headingIdx >= 0 ? markdown.slice(0, headingIdx) : markdown;
  const m = head.match(/^`([^`]+)`\s*$/m);
  if (!m) return null;
  const index = markdown.slice(0, m.index).split('\n').length - 1;
  return { text: m[1].trim(), index };
}

// ── funnel ──────────────────────────────────────────────────────────────────
// funnel.transform.js computes each stage's conversion % from the PRIOR
// stage's value at render time and burns it into SVG text — that number
// exists nowhere in the slide's Markdown.

// A top-level (unindented) stage line: `- Label `value``. An INDENTED line
// (leading whitespace before the dash) is a stage's optional detail sublist —
// not itself a stage — so this intentionally matches against the raw line,
// not its trimmed form.
const STAGE_LINE = /^- (.+?)\s*`([^`]+)`\s*$/;

function parseFunnelStages(markdown) {
  const stages = [];
  const consumed = new Set();
  markdown.split('\n').forEach((raw, i) => {
    // A stage written as one record reads through the row schema, the transform's reader; an old-form stage reads its trailing span.
    const claimed = /^- /.test(raw) ? claimedRow(claimedRecord(i, raw.slice(2))) : null;
    const m = claimed ? [raw, claimed.label, claimed.pills[0]] : STAGE_LINE.exec(raw);
    if (!m) return;
    const label = stripMdLinks(stripEmphasis(m[1])).trim(); // link/image label, drop the URL
    if (!label) return;
    // Mirror funnel.transform.js's parseFunnel exactly: the FIRST numeric run
    // in the comma-stripped pill wins (parseFloat, not a full-string strip-
    // then-coerce), defaulting to 0 when nothing numeric is found — never
    // dropping the stage outright. A red-team review confirmed the old
    // strip-to-allowlist-then-Number() approach let a range-style value
    // ("1,200-1,500") survive the strip as "1200-1500" and then fail
    // Number() entirely (NaN), silently dropping the stage — and in a
    // 3-stage deck, dropping a MIDDLE stage this way spliced the chain and
    // spoke a fabricated conversion rate between non-adjacent stages.
    // The renderer's reader, exactly (chart-values.js — funnel.transform.js uses it too).
    const n = parseValue(m[2]);
    const value = Number.isFinite(n) ? n : 0;
    stages.push({ label, value, valueSpoken: sayValue(m[2]), line: i });
    consumed.add(i);
  });
  return { stages, consumed };
}

/**
 * Narrate a `funnel` slide's stages AND the stage-to-stage conversion rate the
 * transform computes at render time — the exact number `slideToSpeech`'s
 * generic Markdown flatten never sees, because it's derived, never authored.
 * Returns null for a non-funnel slide or one with fewer than two stages
 * (mirrors `funnel.transform.js`'s own `stages.length < 2` bailout).
 */
function narrateFunnel(markdown) {
  const md = withoutFences(String(markdown || ''));
  if (!hasClassToken(md, 'funnel')) return null;
  const { stages, consumed } = parseFunnelStages(md);
  if (stages.length < 2) return null;
  const parts = [];
  const h = heading(md);
  if (h) parts.push(said(h, { act: 'verdict' }));
  // THE FRAME — the component's own account of its encoding, declared in its manifest
  // (`projection.frame`) and shared with every other narrator that speaks one. A pilot
  // computes a fact the Markdown never states; it still owes the listener the sentence
  // that says what the fact is ABOUT.
  const frameFunnel = frameFor('funnel');
  if (frameFunnel) parts.push(said(terminate(openSentence(frameFunnel)), { act: 'frame' }));
  stages.forEach((s, i) => {
    let line = `${s.label}: ${s.valueSpoken}`;
    if (i > 0 && stages[i - 1].value > 0) {
      const pct = Math.round((s.value / stages[i - 1].value) * 100);
      line += `, ${numberToWords(pct)} percent of the prior stage`;
    }
    const ref = { act: 'visit', unit: 'stage', id: { mark: i }, value: s.value, label: s.label };
    parts.push(said(`${line}.`, ref));
    // A stage's optional detail sublist (an indented line, not itself a stage —
    // see STAGE_LINE's own comment) is real authored content `slideToSpeech`
    // used to read, said right after its own stage. STAGE_LINE is anchored at
    // column 0, so an indented detail line can never be mistaken for a stage in
    // the first place (unlike radar/quadrant/journey, whose data line IS itself
    // nested, requiring an explicit depth check).
    const detail = speakItemDetail(md, s.line, consumed);
    if (detail) parts.push(said(detail, { ...ref, act: 'note' }));
  });
  // Whatever is still unread — an intro paragraph, a closing note — keeps its old place.
  const extra = speakLeftover(md, consumed);
  if (extra) parts.push(extra);
  return compose(parts);
}

// ── tower ───────────────────────────────────────────────────────────────────
// A reinsurance program, read the way it is built: the retention, then each
// layer upward with its size in words ("forty million dollars excess of fifty
// million dollars") and its reinsurers' shares, and what is still open. Without
// this the generic floor read the pill through the prose normalizer and said the
// market's `xs` as two letters.
//
// It reads what the kernel draws, by the kernel's own rules, so `mark: i` is the
// band the kernel drew at index i: the slide's FIRST list (`firstListTree`, the
// list `spliceFirstList` hands the kernel), its direct children as shares, and
// the size and share pills through lib/core/tower-size.js, the reader
// tower.transform.js uses — a pill the chart drops is a pill this drops.
const TOWER_ROW = /^([\s\S]*?)\s*`([^`]+)`\s*$/;
const TOWER_CAP = 6;

function narrateTower(markdown) {
  const md = withoutFences(String(markdown || ''));
  if (!hasClassToken(md, 'tower')) return null;
  const { roots, consumed } = firstListTree(md);
  const clean = (t) => stripMdLinks(stripEmphasis(t)).trim();
  const layers = [];
  for (const node of roots) {
    const row = TOWER_ROW.exec(node.text);
    const size = row && readTowerSize(row[2]);
    if (!size) continue;
    const byName = new Map();
    for (const child of node.children) {
      const sh = TOWER_ROW.exec(child.text);
      const name = sh && clean(sh[1]);
      const pct = sh && readTowerShare(sh[2]);
      if (name && pct != null) byName.set(name, (byName.get(name) || 0) + pct);
    }
    layers.push({ label: clean(row[1]), pill: row[2].trim(), ...size, shares: [...byName].map(([name, pct]) => ({ name, pct })) });
  }
  if (!layers.length) return null;
  layers.sort((a, b) => a.attach - b.attach || a.top - b.top);
  const parts = [];
  // A plain eyebrow is authored words, spoken first, in its own place.
  const eyebrow = eyebrowBeforeHeading(md);
  if (eyebrow) {
    consumed.add(eyebrow.index);
    parts.push(terminate(eyebrow.text));
  }
  const h = heading(md);
  if (h) parts.push(said(h, { act: 'verdict' }));
  const frame = frameFor('tower');
  if (frame) parts.push(said(terminate(openSentence(frame)), { act: 'frame' }));
  const round1 = (v) => Math.round(v * 10) / 10;
  const pct = (v) => `${numberToWords(round1(v))} percent`;
  // The kernel's fold, exactly: past six reinsurers, the first five keep their
  // names and the rest are said as one `Others` share per layer, because that
  // is the segment the chart draws and names.
  const names = [];
  for (const l of layers) for (const s of l.shares) if (!names.includes(s.name)) names.push(s.name);
  if (names.length > TOWER_CAP) {
    const keep = new Set(names.slice(0, TOWER_CAP - 1));
    for (const l of layers) {
      const others = l.shares.filter((s) => !keep.has(s.name)).reduce((t, s) => t + s.pct, 0);
      l.shares = l.shares.filter((s) => keep.has(s.name));
      if (others > 0) l.shares.push({ name: 'Others', pct: others });
    }
  }
  layers.forEach((l, i) => {
    let line = l.retention
      ? `${l.label}: ${sayValue(l.limitRaw)}, kept by the client`
      : `${l.label}: ${sayValue(l.limitRaw)} excess of ${sayValue(l.attachRaw)}`;
    if (l.shares.length) {
      const placed = l.shares.reduce((t, s) => t + s.pct, 0);
      const bits = l.shares.map((s) => `${s.name} ${pct(s.pct)}`);
      // The kernel's rounding: an open share under a tenth of a point is not one.
      if (round1(100 - placed) > 0) bits.push(`open ${pct(100 - placed)}`);
      if (round1(placed) > 100) bits.push(`over-placed at ${pct(placed)}`);
      line += `; ${bits.join(', ')}`;
    }
    parts.push(said(`${line.replace(/^: /, '')}.`, { act: 'visit', unit: 'layer', id: { mark: i }, value: l.top - l.attach, label: l.label }));
  });
  const extra = speakLeftover(md, consumed);
  if (extra) parts.push(extra);
  return compose(parts);
}

// ── risk-matrix ─────────────────────────────────────────────────────────────
// A risk register, read the way the key lists it: worst first, each risk by its
// number and name, then where it sits in words ("likelihood likely, impact
// critical, rated critical") and where mitigation takes it. The generic floor read
// the point records as bare numbers ("Cyber outage, four, five, two, four"). It
// reads the slide's first list, as the kernel does, through the shared scale in
// lib/core/risk-matrix-model.js, so `mark: i` is the marker the kernel drew at i.
/**
 * A label as the RENDERED slide shows it, read from its Markdown. A kernel reads the rendered HTML
 * through `plainText`, so this is that reading done on the source, for every narrator whose kernel
 * draws a label the author wrote in Markdown (risk-matrix, heatmap). The two must agree byte for byte:
 * the Guide finds a heatmap cell by `data-label`, so a narrator label that differs points at nothing.
 *
 * markdown-it's own rules, not a blanket strip: an image is dropped (no text on the slide), a link keeps
 * its text, a tag and a comment go, an entity decodes (`AT&amp;T` is `AT&T`; `&nbsp;` is a space), a
 * backslash escape keeps its character (`a\*b` is `a*b`), a code span keeps its content as written, and
 * emphasis loses only PAIRED markers. A lone `*` or `~` is text (`5* hotels`, `~approx`), and an
 * underscore inside a word is never emphasis (`snake_case_row`). Measured before: `2*3 grid` was
 * narrated "twenty-three grid" and `AT&amp;T` "AT and amp;T", each next to a cell the Guide could not find.
 */
// markdown-it decodes every HTML5 named entity before a kernel sees the label. The full table is 84 KB
// (30 KB gzipped) in the browser read-along bundle, so this holds the ones a label plausibly carries:
// HTML's five, Latin-1 (currency, accented letters, marks) and the common typographic ones. A rarer named
// entity stays as written here, and a numeric one always decodes.
const NAMED_ENTITIES = (() => {
  const out = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", ndash: '–', mdash: '—', hellip: '…', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', bull: '•', trade: '™', euro: '€', minus: '−', times: '×', divide: '÷', larr: '←', rarr: '→', le: '≤', ge: '≥', ne: '≠', asymp: '≈', infin: '∞', deg: '°', permil: '‰', prime: '′', Prime: '″', thinsp: ' ', ensp: ' ', emsp: ' ' };
  // Latin-1, U+00A0 to U+00FF, in code-point order (HTML's own names).
  const LATIN1 = 'nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml'.split(' ');
  LATIN1.forEach((name, i) => { out[name] = String.fromCodePoint(0xa0 + i); });
  out.nbsp = ' '; // a no-break space reads, and matches, as a space (as `plainText` collapses it)
  return out;
})();
// An HTML entity in authored Markdown, decoded as markdown-it decodes it before the slide shows it.
const ENTITY = /&(#x[0-9a-f]+|#\d+|[a-z]+);/gi;
function decodeEntity(m, e) {
  if (e[0] === '#') {
    const n = e[1] === 'x' || e[1] === 'X' ? Number.parseInt(e.slice(2), 16) : Number(e.slice(1));
    return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
  }
  return Object.hasOwn(NAMED_ENTITIES, e) ? NAMED_ENTITIES[e] : m; // entity names are case-sensitive (`&Eacute;` ≠ `&eacute;`)
}
function renderedText(md) {
  // Comments and tags strip to a fixed point, as `stripTags` (@laticent/ordito) does:
  // one pass can splice a new `<!--` or tag out of what it leaves (`<!<!---->--`), and
  // the entities decode only after it (CodeQL js/incomplete-multi-character-sanitization).
  const untilStable = (str, re) => {
    let out = str;
    let prev;
    do { prev = out; out = out.replace(re, ''); } while (out !== prev);
    return out;
  };
  // A backslash escape and a code span hold their text OUT of every later pass: `\*` is a literal star,
  // and a code span's content is never emphasis. Each is parked in a private-use placeholder.
  const held = [];
  const hold = (t) => `\uE000${held.push(t) - 1}\uE001`;
  const parked = String(md || '')
    .replace(/\\([!-/:-@[-`{-~])/g, (_, c) => hold(c))
    .replace(/`([^`]*)`/g, (_, inner) => hold(inner));
  const noComments = untilStable(parked, /<!--[\s\S]*?-->/g);
  const linked = noComments
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
  // Past 2000 characters the emphasis passes are skipped: each pairs markers with a lazy scan that is
  // quadratic on a long run of unmatched ones, and no label is that long (as `stripEmphasis` does).
  const long = linked.length > 2000;
  const text = untilStable(linked, /<[^>]+>/g)
    .replace(long ? /$^/ : /(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, (m, mark, body, at, all) => (mark === '__' && intraword(all, at, m.length) ? m : body))
    .replace(long ? /$^/ : /\*(?=\S)([\s\S]*?\S)\*/g, '$1')
    .replace(long ? /$^/ : /_([^\s_](?:[^_]*[^\s_])?)_/g, (m, body, at, all) => (intraword(all, at, m.length) ? m : body))
    .replace(long ? /$^/ : /~~(?=\S)([\s\S]*?\S)~~/g, '$1')
    .replace(ENTITY, decodeEntity);
  return text
    .replace(/\uE000(\d+)\uE001/g, (_, i) => held[Number(i)])
    .replace(/\s+/g, ' ')
    .trim();
}
// An underscore run is emphasis only where it does not sit INSIDE a word (CommonMark's flanking rule
// for `_`): a letter or digit on the outer side of either marker makes it literal text.
function intraword(all, at, len) {
  const before = all[at - 1] ?? '';
  const after = all[at + len] ?? '';
  return /[\p{L}\p{N}]/u.test(before) || /[\p{L}\p{N}]/u.test(after);
}
const riskName = renderedText;

function narrateRiskMatrix(markdown) {
  const md = withoutFences(String(markdown || ''));
  if (!hasClassToken(md, 'risk-matrix')) return null;
  const { roots, consumed } = firstListTree(md);
  const lines = md.split('\n');
  const risks = [];
  for (const node of roots) {
    // The item's own line and the lines that CONTINUE its paragraph, stopping at a `>`
    // note: `node.text` joins the note on too, so the row no longer ended in its pills and
    // the risk the kernel draws went unsaid while the next one took its marker. A name
    // that wraps onto a second line (a soft break) is still one name.
    const own = LIST_ITEM.exec(lines[node.line]);
    let text = own ? own[3] : node.text;
    for (let k = node.line + 1; k < lines.length && consumed.has(k); k++) {
      const t = lines[k].trim();
      if (!t || t.startsWith('>') || LIST_ITEM.test(lines[k])) break;
      text += ` ${t}`;
    }
    const { lead, pills } = trailingPills(text);
    const label = riskName(lead);
    const at = RISK.cellOf(pills[0]);
    if (!label || !at) continue;
    risks.push({ label, at, to: RISK.cellOf(pills[1]), score: at.l * at.i, idx: risks.length });
  }
  if (!risks.length) return null;
  const parts = [];
  const eyebrow = eyebrowBeforeHeading(md);
  if (eyebrow) {
    consumed.add(eyebrow.index);
    parts.push(terminate(eyebrow.text));
  }
  const h = heading(md);
  if (h) parts.push(said(h, { act: 'verdict' }));
  const frame = frameFor('risk-matrix');
  if (frame) parts.push(said(terminate(openSentence(frame)), { act: 'frame' }));
  const where = (c) => `likelihood ${RISK.LIKELIHOOD[c.l - 1].toLowerCase()}, impact ${RISK.IMPACT[c.i - 1].toLowerCase()}`;
  const band = (c) => RISK.bandOf(c.l * c.i).label.toLowerCase();
  risks.slice().sort((a, b) => b.score - a.score || a.idx - b.idx).forEach((r) => {
    // The NAME leads the sentence: the Guide lands its pointer on a mark by the sentence
    // that opens with that mark's name (chart-a11y-contract.test.js).
    let line = `${r.label}, risk ${numberToWords(r.idx + 1)}: ${where(r.at)}, rated ${band(r.at)}`;
    if (r.to && (r.to.l !== r.at.l || r.to.i !== r.at.i)) line += `; mitigation takes it to ${where(r.to)}, ${band(r.to)}`;
    parts.push(said(`${line}.`, { act: 'visit', unit: 'risk', id: { mark: r.idx }, value: r.score, label: r.label }));
  });
  const extra = speakLeftover(md, consumed);
  if (extra) parts.push(extra);
  return compose(parts);
}

// ── histogram ───────────────────────────────────────────────────────────────
// One quantity in bands, read in axis order: each band by its name (or its range)
// and its value, through the row model the kernel draws from
// (lib/core/histogram-model.js), so `mark: i` is the band the kernel drew at i.
// The axis line names the quantity and whether the scale is log; both are said once,
// in the frame, because a reader who cannot see the bars still needs to know the
// widths are multiples.
function narrateHistogram(markdown) {
  const md = withoutFences(String(markdown || ''));
  if (!hasClassToken(md, 'histogram')) return null;
  const { roots, consumed } = firstListTree(md);
  const lines = md.split('\n');
  const bands = [];
  for (const node of roots) {
    // The item's own line and its continuation, stopping at a `>` note, as the risk
    // matrix reads it: `node.text` would join the note on and lose the pills.
    const own = LIST_ITEM.exec(lines[node.line]);
    let text = own ? own[3] : node.text;
    for (let k = node.line + 1; k < lines.length && consumed.has(k); k++) {
      const t = lines[k].trim();
      if (!t || t.startsWith('>') || LIST_ITEM.test(lines[k])) break;
      text += ` ${t}`;
    }
    const { lead, pills } = trailingPills(text);
    const row = HISTOGRAM.readRow(pills);
    if (!row) continue;
    const name = riskName(lead);
    bands.push({ ...row, label: name || HISTOGRAM.bandName(row), named: !!name });
  }
  if (!bands.length) return null;
  const parts = [];
  const axis = axisLineAbove(md, { cap: 2, maxParts: 4 });
  if (axis) consumed.add(axis.index);
  const x = axis ? readAxisMember(axis.members[0], { scales: true }) : null;
  const eyebrow = eyebrowBeforeHeading(md);
  if (eyebrow && (!axis || eyebrow.index !== axis.index)) {
    consumed.add(eyebrow.index);
    parts.push(terminate(eyebrow.text));
  }
  const h = heading(md);
  if (h) parts.push(said(h, { act: 'verdict' }));
  // The kernel's rule, shared: log only when asked for AND the drawn domain is above zero.
  const log = HISTOGRAM.isLogDrawn(bands, x);
  // Mid-sentence, a capitalized first word reads lower case (`Annual loss`), and an
  // acronym stays as written (`USD loss`): lower-casing the whole name mangled `TIV`.
  const of = x?.name ? ` of ${x.name.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())}` : '';
  const count = `${numberToWords(bands.length)} ${bands.length === 1 ? 'band' : 'bands'}`;
  parts.push(said(openSentence(`${count}${of}${log ? ', on a log scale' : ''}.`), { act: 'frame' }));
  bands.forEach((b, i) => {
    // The NAME leads the sentence, so the Guide can land on the band (chart-a11y-contract.test.js).
    // A named band also says its range, which only the axis shows.
    const where = b.named ? `, ${HISTOGRAM.bandName(b)}` : '';
    parts.push(said(`${b.label}${where}: ${sayValue(b.valueRaw)}.`, { act: 'visit', unit: 'band', id: { mark: i }, value: b.value, label: b.label }));
  });
  const extra = speakLeftover(md, consumed);
  if (extra) parts.push(extra);
  return compose(parts);
}

// ── ep-curve ────────────────────────────────────────────────────────────────
// The loss at each return period, curve by curve, through the point model the
// kernel draws from (lib/core/ep-curve-model.js) and in the kernel's order: a flat
// list of points is the first curve, named curves follow, at most four. Each curve
// opens with its name and its span, then reads point by point ("1-in-100, $410M"),
// the way `line` reads a series, so `mark: k` is the dot the kernel drew at k.
function narrateEpCurve(markdown) {
  const md = withoutFences(String(markdown || ''));
  if (!hasClassToken(md, 'ep-curve')) return null;
  const { roots, consumed } = firstListTree(md);
  const lastPoint = (text) => {
    const { pills } = trailingPills(text);
    return pills.length ? EP.readEpPoint(pills[pills.length - 1]) : null;
  };
  const lines = md.split('\n');
  // An item's own line and its continuation, stopping at a `>` note, as the histogram
  // reads it: `node.text` joins the note on, and the point before it went unsaid
  // while the next point took its dot.
  const ownText = (node) => {
    const own = LIST_ITEM.exec(lines[node.line]);
    let text = own ? own[3] : node.text;
    for (let k = node.line + 1; k < lines.length && consumed.has(k); k++) {
      const t = lines[k].trim();
      if (!t || t.startsWith('>') || LIST_ITEM.test(lines[k])) break;
      text += ` ${t}`;
    }
    return text;
  };
  const flat = [];
  const named = [];
  for (const node of roots) {
    const own = lastPoint(ownText(node));
    if (own) { flat.push(own); continue; }
    const name = riskName(trailingPills(ownText(node)).lead);
    const points = node.children.map((c) => lastPoint(ownText(c))).filter(Boolean);
    if (name && points.length) named.push({ name, points: EP.orderPoints(points) });
  }
  const series = (flat.length ? [{ name: '', points: EP.orderPoints(flat) }] : []).concat(named).slice(0, 4);
  if (!series.length) return null;
  const parts = [];
  const axis = axisLineAbove(md, { cap: 2, maxParts: 4 });
  if (axis) consumed.add(axis.index);
  const eyebrow = eyebrowBeforeHeading(md);
  if (eyebrow && (!axis || eyebrow.index !== axis.index)) {
    consumed.add(eyebrow.index);
    parts.push(terminate(eyebrow.text));
  }
  const h = heading(md);
  if (h) parts.push(said(h, { act: 'verdict' }));
  const frame = frameFor('ep-curve');
  if (frame) parts.push(said(terminate(openSentence(frame)), { act: 'frame' }));
  let k = 0;
  series.forEach((sr, si) => {
    const first = sr.points[0];
    const last = sr.points[sr.points.length - 1];
    if (sr.name) {
      // The NAME leads, so the Guide can land on the curve (chart-a11y-contract.test.js).
      const span = sr.points.length > 1
        ? `from ${sayValue(first.lossRaw)} at ${EP.rpLabel(first)} to ${sayValue(last.lossRaw)} at ${EP.rpLabel(last)}`
        : `${sayValue(first.lossRaw)} at ${EP.rpLabel(first)}`;
      parts.push(said(`${sr.name}: ${span}.`, { act: 'visit', unit: 'series', id: { series: si }, label: sr.name }));
    }
    for (const p of sr.points) {
      const rp = EP.rpLabel(p);
      parts.push(said(`${rp}, ${sayValue(p.lossRaw)}.`, { act: 'visit', unit: 'point', id: { mark: k }, value: p.loss, label: rp }));
      k++;
    }
  });
  const extra = speakLeftover(md, consumed);
  if (extra) parts.push(extra);
  return compose(parts);
}

// ── journey (weighted variant) ──────────────────────────────────────────────
// Only the `weighted` variant computes a per-task volume % of the slide's
// total (journey.transform.js: `totalVolume` summed across every task in
// every section, `volPct = round(vol/totalVolume*100)`) — burned into a CSS
// custom property for chip width, never spoken. A task with no `+N` token
// defaults to volume 1 (mirrors `t.volume ?? 1`).

/**
 * Parse journey's sections/tasks. Two correctness fixes from adversarial
 * review, both verified against `journey.transform.js`:
 *
 * 1. **Depth.** A task's own grammar has no documented third nesting level,
 *    but `journey.transform.js` defensively tolerates one (and ignores it) —
 *    an author CAN write one. This parser used to treat ANY indented line as
 *    a task regardless of depth, so a prose detail line under a task became
 *    a phantom task with the default volume, diluting every real percentage.
 *    Fixed the same way as radar/quadrant: the first nested line under a
 *    section fixes the "task" indentation for that section; anything deeper
 *    is left unconsumed (picked up by `speakLeftover` instead).
 * 2. **Label truncation.** The label used to be "everything before the FIRST
 *    backtick token," so a task that put a qualifying phrase AFTER its
 *    tokens (`` Escalate `{who=support, mood=2}` to tier 2 ``) silently lost
 *    that phrase. Fixed by stripping every backtick token from the line and
 *    keeping everything else, matching how the real transform strips
 *    `<code>` spans without disturbing surrounding text.
 */
function parseJourneySections(markdown) {
  const sections = [];
  const consumed = new Set();
  let current = null;
  let dataIndent = null;
  markdown.split('\n').forEach((raw, i) => {
    if (isTopLevelBullet(raw)) {
      current = { name: stripEmphasis(raw.replace(/^-\s+/, '')).trim(), tasks: [] };
      sections.push(current);
      consumed.add(i);
      dataIndent = null;
      return;
    }
    if (!current || !isNestedBullet(raw)) return;
    const { isData, nextDataIndent } = classifyDepth(leadingSpaces(raw), dataIndent);
    if (!isData) return; // a full extra level deeper = per-task detail, not a task
    dataIndent = nextDataIndent;
    const content = raw.replace(/^\s+[-*]\s+/, '');
    const tokens = [...content.matchAll(/`([^`]+)`/g)].map((t) => t[1].trim());
    const label = content
      .replace(/`[^`]+`/g, '')
      .replace(/\s+/g, ' ')
      .replace(/[*_~]/g, '')
      .trim();
    if (!label) return;
    // The ACTORS, the MOOD and the VOLUME, through lib/core/journey-step.js — the reader
    // journey.transform.js's parseTask calls — so a near-miss cannot narrate a score the chart
    // does not plot. The mood is clamped to 1–5 as `clampMood` clamps it (`mood=99` plots as 5
    // and is said as five); an unstated volume counts once (`t.volume ?? 1`).
    const step = readJourneyStep(tokens);
    const actors = step.actors;
    const mood = step.mood == null ? null : Math.max(1, Math.min(5, Math.round(step.mood)));
    const volume = step.volume ?? 1;
    current.tasks.push({ label, volume, actors, mood, line: i });
    consumed.add(i);
  });
  return { sections: sections.filter((s) => s.tasks.length > 0), consumed };
}

/**
 * Narrate a `journey weighted` slide's tasks and each one's share of the
 * slide's total volume — computed only under the `weighted` variant
 * (journey.transform.js) and never present in the authored `+N` tokens
 * themselves (those are raw counts, not percentages). Returns null for a
 * non-journey slide, a journey slide without the `weighted` modifier (the
 * other four variants parse `+N` but never render it — antiPatterns says so
 * explicitly), or one with no tasks.
 */
function narrateJourneyWeighted(markdown) {
  const md = withoutFences(String(markdown || ''));
  if (!hasClassToken(md, 'journey') || !hasClassToken(md, 'weighted')) return null;
  const { sections, consumed } = parseJourneySections(md);
  const allTasks = sections.flatMap((s) => s.tasks);
  if (allTasks.length === 0) return null;
  const totalVolume = allTasks.reduce((sum, t) => sum + t.volume, 0);
  if (totalVolume <= 0) return null;
  const parts = [];
  const h = heading(md);
  if (h) parts.push(said(h, { act: 'verdict' }));
  // A sentence per step, not one semicolon chain per stage: each is its own cue and breath.
  for (const [si, s] of sections.entries()) {
    const n = s.tasks.length;
    parts.push(said(terminate(`${s.name}, ${numberToWords(n)} ${n === 1 ? 'step' : 'steps'}`), { act: 'enter', unit: 'section', id: { section: s.name, si }, label: s.name }));
    for (const t of s.tasks) {
      const ref = { act: 'visit', unit: 'task', id: { task: t.label }, value: t.volume, label: t.label };
      parts.push(said(terminate(`${t.label}, ${numberToWords(Math.round((t.volume / totalVolume) * 100))} percent of the traffic`), ref));
      // A per-task detail sublist deeper than the task level, said after its own task.
      const detail = speakItemDetail(md, t.line, consumed);
      if (detail) parts.push(said(detail, { ...ref, act: 'note' }));
    }
  }
  // An intro paragraph is real authored content — speak it too rather than drop it.
  const extra = speakLeftover(md, consumed);
  if (extra) parts.push(extra);
  return compose(parts);
}

// ── radar ────────────────────────────────────────────────────────────────────
// When the eyebrow doesn't declare a scale, radar.transform.js auto-computes
// one from the data (`resolveScale` → `niceCeil(max)`) and burns the ring-tick
// numbers into SVG text — numbers an eyes-free listener has no other way to
// learn (is "Performance 9" out of 10, or out of 100?).

/**
 * Parse radar's series/axes. `radar.manifest.json`'s `detail` slot documents a
 * REAL third nesting level — an optional reveal sublist under an axis (shared
 * `mark-detail.js` substrate). A depth-BLIND parser (any indented line with a
 * trailing number counts as an axis) mistakes a detail line that itself ends
 * in a number — a plausible reference id, date, or supporting metric — for a
 * phantom axis, corrupting BOTH the spoken axis list and the auto-fit scale
 * with a confidently wrong number (found by adversarial review: a detail line
 * `` - Verified in cycle `2024` `` under "Performance `9`" pushed the spoken
 * scale from "zero to ten" to "zero to two thousand five hundred"). Fixed by
 * classifying the axis vs. detail level tolerant of indentation variance (see
 * `classifyDepth`); anything classified as detail is left unconsumed for
 * `speakLeftover` instead of ingested.
 */
function parseRadarSeries(markdown) {
  const series = [];
  const consumed = new Set();
  let current = null;
  let dataIndent = null;
  markdown.split('\n').forEach((raw, i) => {
    if (isTopLevelBullet(raw)) {
      current = { name: stripEmphasis(raw.replace(/^-\s+/, '')).trim(), axes: [] };
      series.push(current);
      consumed.add(i);
      dataIndent = null;
      return;
    }
    if (!current || !isNestedBullet(raw)) return;
    const { isData, nextDataIndent } = classifyDepth(leadingSpaces(raw), dataIndent);
    if (!isData) return; // a full extra level deeper = per-axis detail, not an axis
    dataIndent = nextDataIndent;
    const content = raw.replace(/^\s+[-*]\s+/, '');
    // Mirror radar.transform.js's parseAxisItem exactly: the trailing pill can
    // hold ANY text, parsed via parseFloat (default 0 when it isn't numeric —
    // never excluding the line outright). An anchored bare-number-only regex
    // silently dropped the whole axis line — from BOTH the spoken list and
    // the auto-fit scale — whenever its value pill carried any trailing text
    // (a unit, a typo); a red-team/checker-confirmed instance of the same
    // "confidently wrong number" failure class the depth fix above targets.
    let text = content;
    let value = 0;
    // An axis written as one record reads through the row schema, the transform's reader; an old-form axis reads its trailing pill.
    const claimed = claimedRow(claimedRecord(i, content));
    const pillMatch = claimed ? { 1: claimed.pills[0], index: claimed.label.length } : content.match(/`([^`]*)`\s*$/);
    if (claimed) text = claimed.label;
    if (pillMatch) {
      const n = parseValue(pillMatch[1]); // the renderer's reader (radar.transform.js)
      value = Number.isFinite(n) ? n : 0;
      text = (claimed ? claimed.label : content).slice(0, pillMatch.index);
    }
    const label = stripEmphasis(text).trim();
    if (!label) return;
    current.axes.push({ label, value, line: i });
    consumed.add(i);
  });
  return { series: series.filter((s) => s.name && s.axes.length > 0), consumed };
}

/**
 * The radar's value AXIS — `[{Scale, 0..100}]`, one bracketed list on its own line before the
 * first bullet, the line the transform lifts (radar.transform.js `readRadarAxis`). Read through
 * `readAxisMember`, the transform's own reader, so the voice and the rings agree on the range.
 * Returns { index, range } or null.
 */
function radarAxisLine(markdown) {
  const lines = blankHtmlComments(markdown).split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (/^ {0,3}([-*+]|\d+[.)])\s/.test(lines[i])) return null;
    const m = lines[i].match(/^[ \t]*`([^`\n]+)`[ \t]*$/);
    if (!m) continue;
    const members = parseBracketList(m[1], { maxParts: 3 });
    // One member at most — the render's `axisAcceptor` leaves a longer list on the slide.
    if (members && members.length <= 1) return { index: i, range: readAxisMember(members[0]).range };
  }
  return null;
}

/**
 * A radar slide's axis line and its eyebrow, told apart. The axis line is syntax the transform
 * lifts off the slide, so it is never read as prose; the eyebrow is the first code-only line
 * before the heading that is NOT the axis line — on a slide that keeps one under the axis
 * (`Scale · 0–10, on the criteria we wrote`), it is still the first thing said.
 */
function radarFrame(md) {
  const axis = radarAxisLine(md);
  const headingIdx = md.search(/^#{1,6}\s/m);
  const head = headingIdx >= 0 ? md.slice(0, headingIdx) : md;
  let eyebrow = null;
  for (const m of head.matchAll(/^`([^`]+)`\s*$/gm)) {
    const index = md.slice(0, m.index).split('\n').length - 1;
    if (index === axis?.index) continue;
    eyebrow = { text: m[1].trim(), index };
    break;
  }
  return { axis, eyebrow };
}

/** "Hiring scores four, Retention three, and Bench depth two" — one comma-paced list. */
function scoreList(axes) {
  const bits = axes.map((a, i) => `${a.label}${i === 0 ? ' scores' : ''} ${numberToWords(a.value)}`);
  return bits.length > 2 ? `${bits.slice(0, -1).join(', ')}, and ${bits[bits.length - 1]}` : bits.join(' and ');
}

/**
 * A radar series as the SHAPE of its polygon, not a list of its vertices: where it reaches
 * furthest, what sits between, where it is shortest — each its own sentence opening with the
 * series, which is what the Guide points at. "Meridian is strongest on Performance and Security,
 * at nine. Meridian scores eight on Support and seven on Pricing. Meridian is weakest on
 * Ecosystem, at six." It replaced one semicolon chain per series ("Meridian: Performance, nine;
 * Pricing, seven; …"), which a listener heard as five numbers in one breath with no telling
 * which mattered. Every score is still in the chart's `<desc>` for a screen reader.
 */
//
// Each sentence comes back with the axes it NAMES, so a caller can read an axis's detail right
// after the sentence that says that axis — the profile is ordered by score, not by axis, so
// "after its item" means "after the sentence naming it".
function radarProfile(name, axes) {
  const vals = axes.map((a) => a.value);
  const max = Math.max(...vals);
  const min = Math.min(...vals);
  if (axes.length === 1) return [{ text: terminate(`${name} scores ${numberToWords(max)} on ${axes[0].label}`), axes }];
  if (max === min) return [{ text: terminate(`${name} scores ${numberToWords(max)} on every axis`), axes }];
  const hits = (v) => axes.filter((a) => a.value === v);
  const at = (v) => joinWithAnd(hits(v).map((a) => a.label));
  const out = [{ text: terminate(`${name} is strongest on ${at(max)}, at ${numberToWords(max)}`), axes: hits(max) }];
  const middle = axes.filter((a) => a.value !== max && a.value !== min).sort((a, b) => b.value - a.value);
  // Every middle score is said, grouped by score, three scores to a sentence so no sentence
  // becomes the run-on this replaced.
  const levels = [...new Set(middle.map((a) => a.value))];
  for (let i = 0; i < levels.length; i += 3) {
    const chunk = levels.slice(i, i + 3);
    out.push({
      text: terminate(`${name} ${i ? 'also scores' : 'scores'} ${joinWithAnd(chunk.map((v) => `${numberToWords(v)} on ${at(v)}`))}`),
      axes: axes.filter((a) => chunk.includes(a.value)),
    });
  }
  out.push({ text: terminate(`${name} is weakest on ${at(min)}, at ${numberToWords(min)}`), axes: hits(min) });
  return out;
}

/**
 * Narrate a `radar` slide's series and axis values, prefixed with the scale
 * they're plotted against: the range the axis line pins (`[{Scale, 0..100}]`),
 * or the data's own rounded ceiling. Returns null for a non-radar slide or one
 * with no series data.
 */
function narrateRadar(markdown) {
  const md = withoutFences(String(markdown || ''));
  if (!hasClassToken(md, 'radar')) return null;
  // The `quadrant` variant (radar.manifest.json) is a THREE-level structure —
  // series > sector > axis-value — not the two-level series > axis the parser below
  // assumes, and treating a sector name as a series would silently drop the middle
  // level. It used to bail here, and the bail was silent in the worst way: the walker
  // skips the SVG, so the slide narrated its heading and nothing else. It has its own
  // reader now, which keeps all three levels.
  if (hasClassToken(md, 'quadrant')) return narrateRadarSectors(md);
  // The pinned scale is the lifted axis line, not prose: it is never on the slide, so the
  // scale sentence says it (with the data's own ceiling when nothing pins it), and the line
  // is never read as an eyebrow.
  const { axis, eyebrow } = radarFrame(md);
  const { series, consumed } = parseRadarSeries(md);
  if (series.length === 0) return null;
  if (eyebrow) consumed.add(eyebrow.index);
  if (axis) consumed.add(axis.index);
  let max = 0;
  for (const s of series) for (const a of s.axes) if (a.value > max) max = a.value;
  if (max <= 0) return null;
  const parts = [];
  if (eyebrow) parts.push(terminate(eyebrow.text));
  const h = heading(md);
  if (h) parts.push(said(h, { act: 'verdict' }));
  // THE FRAME — the component's own account of its encoding, declared in its manifest
  // (`projection.frame`) and shared with every other narrator that speaks one. A pilot
  // computes a fact the Markdown never states; it still owes the listener the sentence
  // that says what the fact is ABOUT.
  const frameRadar = frameFor('radar');
  if (frameRadar) parts.push(said(terminate(openSentence(frameRadar)), { act: 'frame' }));
  parts.push(said(`On a scale of ${describeRange(axis?.range || { min: 0, max: niceCeil(max) })}.`, { act: 'frame' }));
  series.forEach((s) => {
    const mean = s.axes.reduce((n, a) => n + a.value, 0) / (s.axes.length || 1);
    radarProfile(s.name, s.axes).forEach((sentence, k) => {
      // A series' first sentence introduces its polygon; the rest read its shape.
      const ref = { act: k ? 'visit' : 'enter', unit: 'series', id: { name: s.name }, value: mean, label: s.name };
      parts.push(said(sentence.text, ref));
      // A per-axis detail sublist deeper than the axis level, said right after the sentence
      // that names its axis, in the axes' authored order.
      for (const a of s.axes) {
        if (!sentence.axes.includes(a)) continue;
        const detail = speakItemDetail(md, a.line, consumed);
        if (detail) parts.push(said(detail, { ...ref, act: 'note' }));
      }
    });
  });
  // An intro paragraph is real authored content — speak it too rather than drop it.
  const extra = speakLeftover(md, consumed);
  if (extra) parts.push(extra);
  return compose(parts);
}

/**
 * The radar `quadrant` variant: series > sector > axis, read with all three levels.
 *
 * "Our capability. People, averaging three: Hiring, four; Retention, three; Bench depth, two.
 * Process, averaging four and a half: …" — the series, then one sentence per SECTOR, which is
 * the unit the chart shades and the one the Present Guide points at (each `.radar-sector`
 * carries its name). The average is the chart's own: `renderQuadrant` draws the LEAD series'
 * per-sector mean as an arc, so it is said for the lead series only, as it is drawn.
 *
 * Parsed as the transform's `parseSeries(li, isQuadrant)` reads it — the second level names a
 * sector, the third carries `axis \`value\``, `parseFloat` of the pill (0 when it is not a
 * number). A sector with no axes is not drawn and is not said.
 */
function narrateRadarSectors(md) {
  // Comments blanked first (line count kept), so an author's `<!-- private -->` note inside an
  // axis's detail is never read aloud now that the detail is (checker).
  const { roots, consumed } = listTreeOf(blankHtmlComments(md));
  const series = roots
    .map((s) => ({
      name: cleanLabel(s.text),
      sectors: s.children
        .map((g) => ({
          name: cleanLabel(g.text),
          axes: g.children.map((a) => {
            const claimed = claimedRow(claimedRecord(a.line, a.text));
            const { lead, pills } = claimed ? { lead: claimed.label, pills: claimed.pills } : trailingPills(a.text);
            const n = Number.parseFloat(pills[pills.length - 1]);
            return { label: cleanLabel(lead), value: Number.isFinite(n) ? n : 0, details: treeTexts(a.children) };
          }).filter((a) => a.label),
        }))
        .filter((g) => g.name && g.axes.length),
    }))
    .filter((s) => s.name && s.sectors.length);
  if (!series.length) return null;
  // ALIGNED AS THE CHART ALIGNS THEM. `parseRadar` takes the axes — and the sectors they sit
  // in — from the FIRST series, and reads every later series onto them by label (case-folded),
  // falling back to position. So a later series is said on the first series' axes, with the
  // value the chart plots there, rather than on whatever structure it happened to author.
  const shape = series[0].sectors;
  // AN AXIS'S DETAIL (the fourth list level — `radar.transform.js` `parseAxisItem`) is kept per
  // series as authored, keyed by axis label, before a later series is re-aligned below: it is read
  // after that series' sector sentence naming the axis, and anything the re-alignment could not
  // place by label is read at the end of its series rather than dropped. `firstListTree` consumes
  // every list line, so before this the detail was not read at all.
  for (const s of series) s.details = s.sectors.flatMap((g) => g.axes).filter((a) => a.details.length).map((a) => ({ key: a.label.toLowerCase(), texts: a.details }));
  for (const s of series.slice(1)) {
    const flat = s.sectors.flatMap((g) => g.axes);
    const byLabel = new Map(flat.map((a) => [a.label.toLowerCase(), a.value]));
    let i = 0;
    s.sectors = shape.map((g) => ({
      name: g.name,
      axes: g.axes.map((a) => {
        const at = i++;
        const v = byLabel.has(a.label.toLowerCase()) ? byLabel.get(a.label.toLowerCase()) : flat[at]?.value ?? 0;
        return { label: a.label, value: v };
      }),
    }));
  }
  // The axis line is syntax, never read aloud; a pinned range is said as the scale (the
  // transform draws the rings on it), and the eyebrow past it is still read first.
  const { axis, eyebrow } = radarFrame(md);
  if (eyebrow) consumed.add(eyebrow.index);
  if (axis) consumed.add(axis.index);
  const parts = [];
  if (eyebrow) parts.push(terminate(eyebrow.text));
  const h = heading(md);
  if (h) parts.push(said(h, { act: 'verdict' }));
  const frame = frameFor('radar');
  if (frame) parts.push(said(terminate(openSentence(frame)), { act: 'frame' }));
  if (axis?.range) parts.push(said(`On a scale of ${describeRange(axis.range)}.`, { act: 'frame' }));
  series.forEach((s, si) => {
    parts.push(said(terminate(s.name), { act: 'enter', unit: 'series', id: { name: s.name }, label: s.name }));
    let last = null;
    for (const g of s.sectors) {
      // Two sentences, both opening with the sector the Guide points at: its average (the lead
      // series only, as the chart draws it), then its scores as one comma-paced list.
      const mean = g.axes.reduce((t, a) => t + a.value, 0) / g.axes.length;
      const ref = { act: 'visit', unit: 'sector', id: { group: g.name }, value: mean, label: g.name };
      last = ref;
      if (si === 0) parts.push(said(terminate(`${g.name} averages ${toSpokenText(String(Math.round(mean * 10) / 10))}`), ref));
      parts.push(said(terminate(`${g.name}: ${scoreList(g.axes)}`), ref));
      for (const a of g.axes) {
        const at = s.details.findIndex((d) => d.key === a.label.toLowerCase());
        if (at >= 0) parts.push(...s.details.splice(at, 1)[0].texts.map((t) => said(terminate(t), { ...ref, act: 'note' })));
      }
    }
    for (const d of s.details) parts.push(...d.texts.map((t) => said(terminate(t), last ? { ...last, act: 'note' } : { act: 'note' })));
  });
  const extra = speakLeftover(md, consumed);
  if (extra) parts.push(extra);
  return compose(parts);
}

// ── quadrant ─────────────────────────────────────────────────────────────────
// Same gap as radar, per axis independently: quadrant.transform.js's
// `resolveScale` honors an eyebrow-declared range per axis and falls back to
// `niceCeil` of that axis's data otherwise — an unlabeled auto-fit axis is
// exactly as unreadable to an eyes-free listener as radar's.

/**
 * One coordinate pill — a point record, `{3, 70}` — read by the reader quadrant.transform.js
 * uses (lib/core/chart-point.js, Segno phase 2), so the narrator and the picture cannot disagree
 * about where an item sits. A pill that is not a point counts as (0, 0), as the chart places it.
 */
function parseCoordPill(pillText) {
  const pt = readPoint(pillText);
  return pt ? { x: pt.x, y: pt.y } : { x: 0, y: 0 };
}

/**
 * Parse quadrant's groups/items. Two things make this trickier than a single
 * anchored regex:
 *
 * 1. An item line can carry MORE THAN ONE trailing pill — the `trail` variant
 *    authors `` `5, 60` `3, 78` `` (before → after coordinates) on one line —
 *    so this uses `stripTrailingPills` to collect every pill, uses the LAST
 *    one as the item's spoken (current) position, and folds every pill's
 *    coordinates into `allX`/`allY` for scale computation, so the auto-fit
 *    axis range reflects the trail's full extent, not just its endpoint.
 *    Deliberately does not narrate the "moved from" position itself — a
 *    real, logged narrowing (the bug this fixed was garbling the label and
 *    dropping data, not "trail motion isn't spoken").
 * 2. `quadrant.manifest.json`'s `detail` slot documents a REAL third nesting
 *    level — an optional reveal sublist under an item. A depth-BLIND parser
 *    (any indented line with a comma-separated pill counts as an item)
 *    mistakes a detail line that itself ends in two comma-separated numbers
 *    — a plausible confidence range or secondary metric — for a phantom
 *    item, corrupting both the item list and the axis-scale computation
 *    (found by adversarial review). Fixed the same way as radar: the first
 *    nested line's indentation, per group, fixes the "item" level; anything
 *    deeper is left unconsumed for `speakLeftover` instead of ingested.
 */
function parseQuadrantGroups(markdown) {
  const groups = [];
  const allX = [];
  const allY = [];
  const consumed = new Set();
  let current = null;
  let dataIndent = null;
  markdown.split('\n').forEach((raw, i) => {
    if (isTopLevelBullet(raw)) {
      current = { name: stripEmphasis(raw.replace(/^-\s+/, '')).trim(), items: [] };
      groups.push(current);
      consumed.add(i);
      dataIndent = null;
      return;
    }
    if (!current || !isNestedBullet(raw)) return;
    const { isData, nextDataIndent } = classifyDepth(leadingSpaces(raw), dataIndent);
    if (!isData) return; // a full extra level deeper = per-item detail, not an item
    dataIndent = nextDataIndent;
    const content = raw.replace(/^\s+[-*]\s+/, '');
    // An item written as one record reads through the row schema, the transform's reader; the pills ahead of it, and an old-form
    // item's, are read as they always were.
    const { label, pills } = claimedRow(claimedRecord(i, content)) || stripTrailingPills(content);
    if (!label) return;
    // Mirror quadrant.transform.js's parseItem: EVERY pill's coordinates feed
    // the auto-fit scale (the `trail` variant's before AND after positions
    // both matter for the axis range); the LAST pill is the item's spoken
    // (current) position. A pill-less or fully unparseable item still counts
    // as (0, 0) — matching production's own permissiveness (`it.label ||
    // (it.x || it.y)`) — never silently dropping a labeled item outright.
    const coords = pills.length ? pills.map(parseCoordPill) : [{ x: 0, y: 0 }];
    for (const c of coords) {
      allX.push(c.x);
      allY.push(c.y);
    }
    const last = coords[coords.length - 1];
    current.items.push({ label, x: last.x, y: last.y, line: i });
    consumed.add(i);
  });
  return { groups: groups.filter((g) => g.name && g.items.length > 0), allX, allY, consumed };
}

/**
 * Resolve one axis's auto-fit scale from its data — a direct port of
 * quadrant.transform.js's `resolveScale` per-axis math, INCLUDING negative
 * values (unlike radar, which always fixes min at 0): `min` is the data's own
 * negative minimum when one exists, `max` is `niceCeil` of the larger of the
 * positive max or the mirrored negative extent.
 */
function resolveAxisScale(values) {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const v of values) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (!Number.isFinite(min)) return { min: 0, max: 1 };
  return {
    min: min < 0 ? min : 0,
    max: niceCeil(Math.max(max, min < 0 ? -min : max)),
  };
}

/** "zero to ten" | "negative twenty to twenty" — spoken form of an axis range. */
function describeRange(scale) {
  const maxWords = numberToWords(scale.max);
  return scale.min === 0 ? `zero to ${maxWords}` : `${numberToWords(scale.min)} to ${maxWords}`;
}

/**
 * The quadrant's AXIS LIST — one bracketed list, code-only on its own line, above
 * the chart's list (engineering/decisions/2026-09-22-chart-axis-grammar.md). The
 * same slot the transform reads, found in source terms: the first such line
 * before the first bullet. Each member reads through `readAxisMember`, the one
 * reading the transform and `lint:deck` also use, so the voice and the picture
 * cannot disagree about a domain.
 */
function quadrantAxisList(markdown) {
  const line = axisLineAbove(markdown);
  return line ? { index: line.index, x: readAxisMember(line.members[0]), y: readAxisMember(line.members[1]) } : null;
}

/**
 * The bracketed AXIS line above a chart's list, in source terms: the first code-only
 * line before the first bullet that parses as a bracketed list of at most `cap`
 * members (the render's `axisAcceptor` leaves a longer list on the slide as text).
 * Comments are blanked with their line count kept, so an axis inside `<!-- -->` is
 * neither spoken nor counted. Shared by every chart whose narrator reads its axis.
 */
function axisLineAbove(markdown, { cap = 2, maxParts = 3 } = {}) {
  const lines = blankHtmlComments(markdown).split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (/^ {0,3}([-*+]|\d+[.)])\s/.test(lines[i])) return null;
    const m = lines[i].match(/^[ \t]*`([^`\n]+)`[ \t]*$/);
    if (!m) continue;
    const members = parseBracketList(m[1], { maxParts });
    if (members && members.length <= cap) return { index: i, members };
  }
  return null;
}

/**
 * "The horizontal axis, Effort, runs zero to ten, with a threshold at five."
 * `threshold` is the one the transform DRAWS — `resolveScale` turns both lines
 * on when either axis names one, putting the other at its midpoint — so the
 * voice states the drawn line rather than only the authored number.
 */
function describeQuadrantAxis(which, member, scale, threshold) {
  const named = member?.name ? `The ${which} axis, ${member.name},` : `The ${which} axis`;
  const cut = threshold != null ? `, with a threshold at ${numberToWords(threshold)}` : '';
  return `${named} runs ${describeRange(scale)}${cut}.`;
}

/**
 * Narrate a `quadrant` slide's groups and items, prefixed with one sentence per
 * axis — its name, its domain and its threshold, from the axis list when the
 * author wrote one and from the data when not. Returns null for a non-quadrant
 * slide or one with no items.
 */
function narrateQuadrant(markdown) {
  const md = withoutFences(String(markdown || ''));
  if (!hasClassToken(md, 'quadrant')) return null;
  // `radar quadrant` (a radar VARIANT — radar.manifest.json) also carries the
  // literal token "quadrant"; that slide's grammar is radar's own three-level
  // structure, not this component's group/item pairs. Bail explicitly rather
  // than rely on the shape happening not to match.
  if (hasClassToken(md, 'radar')) return null;
  const { groups, allX, allY, consumed } = parseQuadrantGroups(md);
  const allItems = groups.flatMap((g) => g.items);
  if (allItems.length === 0) return null;
  // THE AXIS LIST IS DATA, NOT A CAPTION. Read aloud it would be brackets and
  // `0..10`; each axis is spoken as a sentence instead — its name, its domain
  // (authored, else the transform's own data-derived one) and its threshold.
  const axis = quadrantAxisList(md);
  if (axis) consumed.add(axis.index);
  // A plain eyebrow (not the axis list) is authored words, spoken first.
  const eyebrow = eyebrowBeforeHeading(md);
  const plainEyebrow = eyebrow && eyebrow.index !== axis?.index && !parseBracketList(eyebrow.text) ? eyebrow : null;
  if (plainEyebrow) consumed.add(plainEyebrow.index);
  const xScale = axis?.x.range ?? resolveAxisScale(allX);
  const yScale = axis?.y.range ?? resolveAxisScale(allY);
  const parts = [];
  if (plainEyebrow) parts.push(terminate(plainEyebrow.text));
  const h = heading(md);
  if (h) parts.push(said(h, { act: 'verdict' }));
  // THE FRAME — the component's own account of its encoding, declared in its manifest
  // (`projection.frame`) and shared with every other narrator that speaks one. A pilot
  // computes a fact the Markdown never states; it still owes the listener the sentence
  // that says what the fact is ABOUT.
  const frameQuadrant = frameFor('quadrant');
  if (frameQuadrant) parts.push(said(terminate(openSentence(frameQuadrant)), { act: 'frame' }));
  const hasTarget = axis && (axis.x.threshold !== null || axis.y.threshold !== null);
  const mid = (sc) => (sc.min + sc.max) / 2;
  // The line an item is high or low AGAINST is the one the chart draws: only the `threshold`
  // variant moves it to the authored threshold (`renderThreshold`); every other variant splits
  // at the plot's center, threshold or not.
  const drawnAtThreshold = hasTarget && hasClassToken(md, 'threshold');
  const xCut = drawnAtThreshold ? (axis.x.threshold ?? mid(xScale)) : mid(xScale);
  const yCut = drawnAtThreshold ? (axis.y.threshold ?? mid(yScale)) : mid(yScale);
  parts.push(said(describeQuadrantAxis('horizontal', axis?.x, xScale, hasTarget ? xCut : null), { act: 'frame' }));
  parts.push(said(describeQuadrantAxis('vertical', axis?.y, yScale, hasTarget ? yCut : null), { act: 'frame' }));
  // WHERE AN ITEM SITS, IN WORDS, before its coordinates. "Scoring model v2 at three, seventy"
  // was two numbers a listener had to place against two ranges held from sentences earlier; a
  // listener told only the numbers heard the ranges and never the point. The quadrant IS the
  // read, so each item says which side of each line it falls on — the same line the chart draws
  // (the threshold, or the midpoint where there is none) — and then the numbers, named.
  const xName = axis?.x?.name;
  const yName = axis?.y?.name;
  const side = (v, cut) => (v > cut ? 'high' : v < cut ? 'low' : 'midway');
  // The chart draws the groups in authored order as its four cells (`data-cell`); a point is found
  // by its own label, since a variant may number the points in another order than it reads them.
  groups.forEach((g, cell) => {
    if (!g.items.length) return;
    const n = g.items.length;
    // The group's name is the author's; the cell it lands in is drawn by index.
    parts.push(said(terminate(`${g.name}, ${numberToWords(n)} ${n === 1 ? 'item' : 'items'}`), { act: 'enter', unit: 'cell', id: { cell }, value: n }));
    for (const it of g.items) {
      const ref = { act: 'visit', unit: 'point', id: { label: it.label }, label: it.label };
      const sx = side(it.x, xCut);
      const sy = side(it.y, yCut);
      if (axis?.x?.name && axis?.y?.name) {
        const where = sx === sy ? `${sx} on both ${xName} and ${yName}` : `${sx} on ${xName} and ${sy} on ${yName}`;
        parts.push(said(terminate(`${it.label} is ${where}: ${xName} ${numberToWords(it.x)}, ${yName} ${numberToWords(it.y)}`), ref));
      } else {
        // No axis names to say it by, so say it by the picture: up or down, left or right.
        const h = sx === 'high' ? 'to the right' : sx === 'low' ? 'to the left' : 'in the middle';
        parts.push(said(terminate(`${it.label} is ${sy} and ${h}: ${numberToWords(it.x)} across, ${numberToWords(it.y)} up`), ref));
      }
      // A per-item detail sublist deeper than the item level, said right after its own item.
      const detail = speakItemDetail(md, it.line, consumed);
      if (detail) parts.push(said(detail, { ...ref, act: 'note' }));
    }
  });
  // An intro paragraph is real authored content — speak it too rather than drop it.
  const extra = speakLeftover(md, consumed);
  if (extra) parts.push(extra);
  return compose(parts);
}

// ── state-chart ──────────────────────────────────────────────────────────────
// State chart v2 speaks the machine the picture draws, from ONE parse: `parseStateMachine`
// in state-graph-facts.js, the grammar the transform draws with (the flowchart's, with the
// state chart's `start` / `end` words). The start is the state tagged `start`, or the first;
// the ends are the states tagged `end`, or every state with no way out. The narrator's own
// Markdown port of the v1 grammar (`event => N` pills) is gone with that grammar.

/**
 * The machine on a `state-chart` slide, read from its Markdown the way the transform reads
 * the rendered list: `{ states, transitionsFrom, transitions }`, where a state carries
 * `index`, `label`, `isStart`, `isTerminal`, `status` and its hidden detail (`notes`), and a
 * transition `{ from, to, event, target }` by ordinal (`target` is `'self'` on a loop, the
 * shape `narrateStateTransitions` reads). Null when the slide has no list.
 */
function parseStateChart(markdown) {
  // Lazy, as the transform's grammar is: the narrator loads for every deck.
  // eslint-disable-next-line global-require
  const { outlineFromMarkdown } = require('./flowchart-grammar');
  // The transform reads the list AFTER the slide's `##` heading (`transformSection`), so a
  // list above it is prose, not the machine. Read the same list.
  const src = String(markdown || '');
  const h2 = /^##[ \t][^\n]*$/m.exec(src);
  const outline = outlineFromMarkdown(h2 ? src.slice(h2.index + h2[0].length) : src);
  if (!outline.items.length) return null;
  const m = graphFacts.parseStateMachine(outline);
  if (!m.states.length) return null;
  // A composite's note rides on its first state, as the slide's detail does (`shapeNotes`).
  const byState = require('./flowchart-grammar').shapeNotes(m);
  const notesOf = (id) => byState.get(id) || [];
  const states = m.states.map((st) => ({
    index: st.index, label: st.name, isStart: st.isStart, isTerminal: st.isTerminal, status: st.status || null, notes: notesOf(st.id),
  }));
  const transitions = m.transitions.map((t) => ({ from: t.from, to: t.to, event: t.event, target: t.isSelf ? 'self' : t.to }));
  const transitionsFrom = new Set(transitions.map((t) => t.from));
  // `inferRoles` has already stamped the roles; the inference sentence below needs to know
  // which were SAID, so it reads the author's own tags from the lead words.
  const said = { start: m.states.some((st) => st.lead?.includes('start')), end: m.states.some((st) => st.lead?.includes('end')) };
  return { states, transitionsFrom, transitions, said };
}

/**
 * Narrate ONLY the inferred facts about a `state-chart` slide's shape: which
 * state is the (unlabeled) start, and which are the (unlabeled) terminal
 * states — mirroring `state-chart.transform.js`'s own inference exactly (the
 * first authored state when none is tagged `` `start` ``; any state with no
 * outgoing transition when none is tagged `` `end` ``). This does NOT replace
 * `slideToSpeech` for the rest of the machine; it only prefixes what inference
 * would otherwise leave silent. (This used to claim the numbered states and their
 * transitions "read fine as literal text". They do not — `=>` has no spoken form, so
 * the pill reached the voice as glyphs. `narrateStateTransitions` below now reads them
 * by name, and the two claims contradicted each other in one file until this line.) Returns null when every state's role is
 * already explicit — there is nothing inferred to add — or when the slide
 * isn't a state-chart.
 */
function narrateStateChartInference(markdown) {
  const md = withoutFences(String(markdown || ''));
  if (!hasClassToken(md, 'state-chart')) return null;
  const parsed = parseStateChart(md);
  if (!parsed) return null;
  const { states, transitionsFrom } = parsed;
  const anyExplicitStart = parsed.said.start;
  const anyExplicitEnd = parsed.said.end;
  const parts = [];
  if (!anyExplicitStart && states[0]) parts.push(`This flow starts at ${states[0].label}.`);
  if (!anyExplicitEnd) {
    const terminal = states.filter((s) => !transitionsFrom.has(s.index));
    if (terminal.length) parts.push(`It ends at ${joinWithAnd(terminal.map((s) => s.label))}.`);
  }
  return parts.length ? parts.join(' ') : null;
}

/**
 * Narrate a `state-chart` slide fully: the heading, then the inferred
 * start/end facts, then the rest of the slide via `slideToSpeech` (the
 * numbered states and `event => N` transitions already read as reasonable,
 * if plain, prose) — heading-first, matching every other narrator here (a
 * Munger-inversion review flagged the original heading-last order as a real,
 * if minor, inconsistency: an eyes-free listener who's learned "the reader
 * always opens with the slide title" hits a different order specifically on
 * state-chart slides). The heading line is excluded from the `slideToSpeech`
 * pass so it isn't spoken twice. This is the one narrator here that composes
 * WITH `slideToSpeech` rather than replacing it outright — importing it
 * directly (slide-speech.js has no reciprocal dependency on this module, so
 * this stays one-directional) is simpler than threading it through every
 * call site as a parameter. Returns null when there's no inference to add —
 * `narrateChart` then tries the next narrator, and the caller falls through
 * to plain `slideToSpeech`.
 */
/**
 * Narrate the MACHINE — each state and where its events lead — in words rather than in the
 * arrows the author typed.
 *
 * The flatten would hand `-submit-> Submitted` to the voice whole, and an arrow has no
 * spoken form, so the transitions are read here, by name: "From Draft, submit goes to
 * Submitted."
 *
 * Returns '' when the chart has no resolvable transitions, so the caller keeps its old
 * behavior rather than inventing a sentence about a machine with no edges.
 */
function narrateStateTransitions(parsed) {
  const { states, transitions } = parsed;
  if (!transitions?.length) return [];
  const labelOf = (n) => states[Number(n) - 1]?.label || `state ${numberToWords(Number(n))}`;
  // A two-way line is two transitions; say it once from each side, as the picture does.
  const byFrom = new Map();
  for (const t of transitions) {
    if (!byFrom.has(t.from)) byFrom.set(t.from, []);
    byFrom.get(t.from).push(t);
  }
  const parts = [];
  for (const [from, list] of byFrom) {
    const clauses = list.map((t) => {
      // `self` is a loop back to the same state — say so, rather than naming it twice.
      const dest = t.target === 'self' ? 'stays here' : `goes to ${labelOf(t.target)}`;
      // An unlabeled transition still needs a subject: "From Draft, it goes to Done."
      return t.event ? `${t.event} ${dest}` : `it ${dest}`;
    });
    // Bound to the state it leaves from: the Guide points at the state being read from.
    parts.push(said(`From ${labelOf(from)}, ${joinWithAnd(clauses)}.`, { act: 'visit', unit: 'state', id: { state: labelOf(from) }, label: labelOf(from) }));
  }
  return parts;
}

/**
 * THE SHAPE OF THE MACHINE — how big it is, where it decides, and what comes back.
 *
 * THE COMPLAINT: the chart "is not being explained either and we are just reading
 * it." `narrateStateTransitions` below does read every edge, and correctly, but it
 * reads them one source state at a time in AUTHORED order:
 *
 *   "From Draft, submit goes to Submitted. From Submitted, review goes to In
 *    Review. From In Review, approve goes to Approved, reject goes to Draft, and
 *    revise stays here. From Approved, publish goes to Published."
 *
 * Every edge is in there and the TOPOLOGY is not. A listener has to hold four
 * sentences and rebuild the graph; the picture hands a sighted reader the same
 * graph instantly, which is what `state-chart.docs.md` means by "The chart's job
 * is to make the topology obvious in one glance." This sentence is that glance,
 * and it goes BEFORE the edge-by-edge reading so the listener has somewhere to
 * put each edge as it arrives.
 *
 * ── TOPOLOGY, NEVER LAYOUT ────────────────────────────────────────────────────
 *
 * "In Review has two ways out" is a fact about the machine. "The diagram fans out
 * at In Review" is a fact about the DRAWING, and the two come apart: a SKIP edge
 * gives a state two successors while the machine is still a chain, which Trama draws
 * as rows in reading order, and whether it is drawn as rows or ranked also turns on the
 * measured text and the stage, which only the browser has. So every phrase here is a
 * claim about the graph and none is a claim about the picture.
 *
 * A SELF-LOOP IS NOT A WAY OUT, which is why `branchPoints` excludes it and why
 * the loop gets its own clause. `-revise-> In Review` keeps the document where it is;
 * calling it a third exit from In Review would be wrong in the one place a
 * listener is trying to count exits.
 */
function narrateMachineShape(parsed) {
  const f = graphFacts.summarizeGraph(parsed);
  if (f.stateCount < 2) return '';
  // A LIST OF STATES WITH NO TRANSITIONS IS NOT A MACHINE. With no edges every
  // state is inferred terminal, INCLUDING the first, so the endpoint clause read
  // "A three-state machine from Draft to Draft, Filed, and Closed" — and the shape
  // clause called it a chain. Bail, and `narrateStateChartInference` speaks its
  // older sentence instead, which is what this slide got before this pass.
  // A LIST OF STATES WITH NO REAL PATH IS NOT A MACHINE. With no edges every state
  // is inferred terminal, INCLUDING the first, so the endpoint clause read "A
  // three-state machine from Draft to Draft, Filed, and Closed". Bailing on
  // `!edgeCount` closed that — and left it one SELF-LOOP away, because a machine
  // whose only edge is `{hold, to=self}` has `edgeCount === 1` and still no path:
  // "A two-state machine from Draft to Filed; Draft loops on itself; Draft has no
  // way out but to stay; nothing leads to Filed" asserts a route its own next two
  // clauses deny. So the test is whether any edge actually GOES anywhere.
  if (!f.edges.some((e) => !e.isSelf)) return '';
  const shapeClauses = [];
  const hazardClauses = [];

  // SIZE and ENDPOINTS. Named whether or not the author tagged them: the picture
  // draws the start disc and terminal ring either way, so a listener is owed the
  // same. (`narrateStateChartInference` speaks only the INFERRED case, which is
  // why every shipped sample — all of which tag both — got nothing from it.)
  // "A five-state machine", not "a five states machine". The count is an
  // ATTRIBUTIVE modifier here, so the noun it modifies stays singular — and this
  // is spoken aloud, where the slip is louder than it looks on the page.
  const size = `${numberToWords(f.stateCount)}-state`;
  const from = f.start ? ` from ${f.start.label}` : '';
  // `reachableTerminals`, NOT `terminals`. "from X to Y" asserts a ROUTE, and a
  // terminal the machine cannot get to is not the end of one. Reading the whole
  // terminal set made the narrator contradict itself inside two sentences — "A
  // three-state machine from Draft to Draft and Filed. … Nothing leads to Filed."
  // Both halves were true (Filed has no way out; nothing points at it) and together
  // they claimed a route and denied it. The hazard clause below still names Filed,
  // which is the one of the two a listener can act on.
  const ends = f.reachableTerminals;
  const to = ends.length ? ` to ${joinWithAnd(ends.map((s) => s.label))}` : '';
  shapeClauses.push(`A ${size} machine${from}${to}`);

  // WHERE IT DECIDES. One branch point is the common case and reads best named;
  // several read best counted, because a listener cannot hold a list of forks.
  if (f.branchPoints.length === 1) {
    const b = f.branchPoints[0];
    shapeClauses.push(`${b.state.label} is where it decides, with ${numberToWords(b.ways)} ways out`);
  } else if (f.branchPoints.length > 1) {
    shapeClauses.push(
      `it decides in ${numberToWords(f.branchPoints.length)} places — ${joinWithAnd(f.branchPoints.map((b) => b.state.label))}`,
    );
  } else if (f.isChain) {
    // Saying "it is a straight chain" is worth a clause: it tells a listener that
    // the edge list about to arrive has no forks in it, which is exactly the thing
    // they would otherwise be listening out for.
    shapeClauses.push('it runs as a straight chain with no forks');
  }

  // WHAT COMES BACK. Back edges and self-loops are drawn differently (the router
  // dashes a back edge) and are the difference between a process that progresses
  // and one that can circulate.
  const loops = [];
  if (f.backEdges.length) {
    const n = f.backEdges.length;
    loops.push(`${numberToWords(n)} ${n === 1 ? 'transition steps' : 'transitions step'} back`);
  }
  if (f.selfLoops.length) {
    // BY INDEX, not by position — and no test can tell the difference today, which
    // is why this comment exists instead of one. Both parsers number states
    // contiguously from 1, so positional lookup happens to agree; it would silently
    // mislabel the looping state the moment either stops, and a confidently wrong
    // NAME is the failure class this whole pass is about. Everything else in
    // `summarizeGraph` already resolves through a map, so this is the odd one out
    // rather than a new convention.
    const byIdx = new Map(parsed.states.map((st) => [st.index, st.label]));
    const where = [...new Set(f.selfLoops.map((e) => byIdx.get(e.from)).filter(Boolean))];
    if (where.length) {
      loops.push(`${joinWithAnd(where)} ${where.length === 1 ? 'loops' : 'loop'} on itself`);
    }
  }
  if (loops.length) shapeClauses.push(joinWithAnd(loops));

  // THE HAZARDS NOTHING ELSE NAMES. A trap is a state the machine can enter and
  // never leave — the transform counts its self-loop as an outgoing transition,
  // so it is never inferred terminal and no surface says a word about it. An
  // unreachable state is a real authoring defect a renumbered list leaves behind.
  // Both are things a sighted reader can see and a listener could not.
  if (f.traps.length) {
    hazardClauses.push(`${joinWithAnd(f.traps.map((s) => s.label))} ${f.traps.length === 1 ? 'has' : 'have'} no way out but to stay`);
  }
  // A STATE IN BOTH SETS GETS ONE CLAUSE, NOT TWO. "Nothing leads to Parked; nothing
  // leads out of Parked" is two true sentences that read as a stutter; the picture
  // shows one fact, a box with no arrows on either side.
  // BY INDEX, NOT BY LABEL. Two states may share a label — `summarizeGraph` keys
  // everything else on `index` — and matching on the label put a state that HAS an
  // outgoing arrow into the "nothing leads out of" set, so the voice denied an edge
  // it read out three clauses later and the other state's own clause was dropped.
  // That is the self-contradiction the unreachable/cutOff split exists to remove,
  // re-introduced by the clause that combined them.
  const deadEndIndices = new Set(f.deadEnds.map((s) => s.index));
  const strandedBoth = f.unreachable.filter((s) => deadEndIndices.has(s.index));
  const strandedIn = f.unreachable.filter((s) => !deadEndIndices.has(s.index));
  if (strandedBoth.length) {
    hazardClauses.push(`nothing leads to or out of ${joinWithAnd(strandedBoth.map((s) => s.label))}`);
  }
  if (strandedIn.length) {
    hazardClauses.push(`nothing leads to ${joinWithAnd(strandedIn.map((s) => s.label))}`);
  }
  // A DIFFERENT SENTENCE FOR A DIFFERENT FACT. An island — states pointing at each
  // other but cut off from the start — has edges leading to it, so "nothing leads to
  // Alpha" is refuted by the very arrow this narrator reads out three clauses later.
  // The machine still cannot get there, which is the fact worth having.
  if (f.cutOff.length) {
    hazardClauses.push(
      `the machine never reaches ${joinWithAnd(f.cutOff.map((s) => s.label))}`,
    );
  }
  // "NOTHING LEADS OUT OF X", NOT "X STOPS WITHOUT BEING MARKED AN ENDING". Found by
  // looking at the rendered deck rather than the caption track: the slide states a
  // state's ending-ness TWICE by two different rules, and they disagree. The node
  // styling follows `inferRoles` — one `end` tag suppresses inference for every other
  // state — while the runtime edge router converges `isTerminal || !hasOut` into the
  // single final marker, tagged or not. So the picture draws Parked into the finish
  // node and the old sentence said it was not marked as an ending. The half that is
  // true of both rules is that nothing leads out of it; the shape sentence already
  // names the real endpoint, so the contrast lands without the contradicted clause.
  // The two-rule disagreement is the transform's and pre-existing — filed as #2290.
  const strandedBothIndices = new Set(strandedBoth.map((s) => s.index));
  const strandedOut = f.deadEnds.filter((s) => !strandedBothIndices.has(s.index));
  if (strandedOut.length) {
    hazardClauses.push(`nothing leads out of ${joinWithAnd(strandedOut.map((s) => s.label))}`);
  }

  // SENTENCES, NOT ONE SEMICOLON CHAIN. Every clause used to join with "; " into a
  // single sentence, and the segmenter makes one cue per sentence — so the hazards
  // machine produced a THIRTEEN-SECOND, 39-word cue: one breath, six clauses, and as
  // a TTS clip one long utterance a listener cannot re-scrub. Measured off the
  // emitted .vtt, which is where this kind of defect is visible without an ear.
  //
  // The grouping is deliberate rather than one-clause-per-sentence: size and
  // endpoints belong together ("a four-state machine from Running to Done"), and the
  // hazards belong together because they are a list of the same kind of thing. What
  // must not share a sentence is a clause a listener has to hold while the next one
  // arrives.
  // ONE SENTENCE PER SHAPE FACT, and the HAZARDS together because they are a list of
  // the same kind of thing.
  //
  // Grouping the shape facts into one sentence was the first fix and it was not
  // enough: measured across the shipped galleries, a machine with FOUR branch points
  // still produced an 11.1-second, 29-word cue — "it decides in four places — Draft,
  // Submitted, In Review, and Approved" is a long clause on its own, and bolting the
  // size and the loops onto it made a cue nobody can hold. Splitting per fact reads
  // fine even on the simplest chain ("A three-state machine from Source to Tested.
  // It runs as a straight chain with no forks.") because each sentence is a complete
  // thought rather than a fragment.
  const groups = [...shapeClauses, hazardClauses.join('; ')];
  return groups.filter(Boolean).map((g) => terminate(openSentence(g))).join(' ');
}

function narrateStateChart(markdown) {
  const inferred = narrateStateChartInference(markdown);
  // Fence-strip BEFORE reading the heading / building the rest, as every other narrator
  // does: a fenced doc-example above the real chart must not be read as the title.
  const md = withoutFences(String(markdown || ''));
  if (!hasClassToken(md, 'state-chart')) return null;
  const parsed = parseStateChart(md);
  if (!parsed) return null;
  const machine = narrateStateTransitions(parsed);
  // Nothing inferred, no readable machine and no state with a status or hidden detail means
  // this narrator has nothing the flatten does not already say: fall through, as before.
  if (!inferred && !machine.length && !parsed.states.some((st) => st.status || st.notes.length)) return null;
  const h = heading(md);
  const eyebrow = eyebrowBeforeHeading(md);
  // THE LIST IS SPOKEN, NEVER FLATTENED. The transitions are read by name above and the
  // shape sentence names start and end, so re-reading the list as typed ("Draft start. -submit->
  // Submitted.") would repeat the machine with its arrows read as glyphs. What a state line
  // says that nothing else does is its STATUS and its hidden DETAIL (a blockquote the slide
  // never shows, narrated and folded into the notes): "In Review is at risk. Two reviewers
  // must sign off." A state nothing leads out of opens no "From …" sentence, so it is said as
  // an end state, which is what lets the Present Guide land on it.
  const stateLines = parsed.states.map((st) => {
    const status = st.status ? spokenStatus(st.status) : '';
    const ends = !parsed.transitionsFrom.has(st.index);
    const isStatus = status ? ` is ${status}` : '';
    const notes = st.notes.map((n) => terminate(n)).join(' ');
    let line = '';
    if (ends) line = `${st.label}${isStatus ? `${isStatus}, an end state` : ' is an end state'}.`;
    else if (isStatus) line = `${st.label}${isStatus}.`;
    else if (notes) line = `${st.label}.`;
    return [line, notes].filter(Boolean).join(' ');
  }).filter(Boolean);
  // The rest of the slide (its subtitle, its caption) reads through the flatten, without the
  // heading, the eyebrow and the list, each of which is spoken above.
  const srcLines = md.split('\n');
  // The machine's list is the first one AFTER the `##` heading, as `parseStateChart` reads it;
  // a list above the heading is prose and flattens like any other.
  const h2Line = srcLines.findIndex((l) => /^##[ \t]/.test(l));
  const listAt = srcLines.findIndex((l, i) => i > h2Line && /^ {0,3}(?:[-*+]|\d{1,9}[.)])\s+\S/.test(l));
  let listEnd = listAt;
  if (listAt >= 0) {
    for (let i = listAt; i < srcLines.length; i++) {
      const l = srcLines[i];
      if (l.trim() === '') continue;
      if (/^\s/.test(l) || /^ {0,3}(?:[-*+]|\d{1,9}[.)])\s+\S/.test(l)) { listEnd = i; continue; }
      break;
    }
  }
  const rest = slideToSpeech(srcLines.filter((raw, i) => {
    if (listAt >= 0 && i >= listAt && i <= listEnd) return false;
    if (/^#{1,6}\s/.test(raw.trim())) return false; // spoken as the lead
    if (eyebrow && i === eyebrow.index) return false; // spoken first, not twice
    return true;
  }).join('\n'), literalOpts());
  // SHAPE BEFORE EDGES: the glance goes first, so a listener has somewhere to put each
  // transition as it arrives. `inferred` only for a machine the shape sentence bails on.
  const shape = narrateMachineShape(parsed);
  const roles = shape ? '' : inferred;
  return compose([eyebrow ? terminate(eyebrow.text) : '', h ? said(h, { act: 'verdict' }) : '', shape ? said(shape, { act: 'frame' }) : '', roles, ...machine, stateLines.join(' '), rest].filter(Boolean));
}


/**
 * Narrate a `diagram` slide's Mermaid fence — eyebrow + heading, then the per-type reading from
 * `narrateMermaidFence` (flowchart topology, sequence script, …). Returns null for a non-diagram
 * slide, a missing fence, or a type/parse the dispatcher can't read — every null defers to the
 * projection's heading+caption (no regression).
 *
 * Fence handling (§8.3): the reading is parsed from the RAW fence, through the same reader the
 * Mermaid bake (`mermaid.bake.js`) substitutes with: the ENGINE's parse (lib/core/plugin-fences.mjs, the bake's
 * `ctx.fences()`) — so narrator ⇔ render is one shared module rather than two readers, which is what makes the
 * claim checkable instead of a comment asking to be trusted. The heading/eyebrow/leftover pass runs on
 * `withoutFences(markdown)` — the fence BLANKED — so no Mermaid source line can leak to the
 * voice AND a fenced doc-example `##` can never be mistaken for the slide's real heading.
 */
function narrateDiagram(markdown) {
  const src = String(markdown || '');
  if (!hasClassToken(src, 'diagram')) return null;
  const fence = firstNarratedFence(src);
  if (fence === null) return null;
  // The plugin's reading (frame + body), or null (bail). The plugin bakes `terminate` into each frame, so a title
  // ending in "?"/"." doesn't double.
  const reading = fence.narrator.narrate(fence.body);
  if (!reading) return null;
  const blanked = withoutFences(src); // fence blanked → no source leak, no fenced-heading confusion
  const consumed = new Set();
  const parts = [];
  const eyebrow = eyebrowBeforeHeading(blanked);
  if (eyebrow) {
    parts.push(terminate(eyebrow.text));
    consumed.add(eyebrow.index);
  }
  const h = heading(blanked);
  if (h) parts.push(said(h, { act: 'verdict' }));
  parts.push(said(reading, { act: 'frame' }));
  // Any authored prose outside the fence (an intro sentence, a `> note`) — spoken from
  // the BLANKED source so the Mermaid body can't leak (headings are skipped by
  // isCommonlyConsumed; the eyebrow index is marked consumed above).
  const extra = speakLeftover(blanked, consumed);
  if (extra) parts.push(extra);
  return compose(parts);
}


// ── the generic data-series narrator ────────────────────────────────────────
//
// The narrators above are PILOTS: each one exists because its render computes a fact
// the Markdown never states, and each covers one component. This one is the opposite
// shape and it is deliberate. It computes nothing. It reads the numbers the author
// already typed, for every component whose picture carries them off the slide — and
// that is a different argument for existing, worth stating rather than assuming the
// file's opening policy covers it.
//
// THE MEASUREMENT THAT MOTIVATES IT (engineering/decisions/2026-09-20-narration-audit.md,
// Finding 1). Spoken characters as a fraction of source characters, across every
// component, through the real export: a component that keeps its substance in HTML lands
// at 0.80-1.07 and one that keeps it in an `<svg>` at 0.09-0.28. The dividing line is not
// the bucket — it is WHERE the substance lives. A bar chart says "Revenue · FY26. Growth
// is concentrated in two regions." and stops; the four regions and their four values never
// reach the voice at all. So the win here is not an insight the slide hides, it is the
// numbers being SPOKEN AT ALL rather than skipped with the picture, and a hand-written
// narrator (funnel's model) remains the upgrade on top.
//
// The audit's own table has a MIDDLE tier too, 0.32-0.79, so "nothing in between" is not
// the claim — and `scatter`, a roster member this narrator covers, sat in it at 0.35. The
// split is clean at the EXTREMES, which is what makes the signal usable, not total.
//
// WHAT IT WILL NOT DO. It never states a relationship the slide does not. A two-pill row
// on `bullet` is an actual and a target, and the gap between them is the story — but
// nothing in the Markdown says which pill is which, so this narrator reads them in order
// and leaves naming them to a future `narrateBullet`. Inventing "sixteen percent below
// plan" from pill order is exactly the defect class the audit is about.

/**
 * The roster: every component whose substance is DATA and whose figure is a
 * self-contained picture, so the speech walker's media branch skips it and nothing
 * replaces it. DERIVED from each manifest's own declared `projection` block via the
 * generated catalog — not a hand-kept list, which is the failure
 * `2026-09-13-projected-rosters.md` records nine times over (four separate literals
 * held the same twelve names and not one went red when a chart was missing from it).
 * A new SVG chart is covered the day its manifest declares itself, with no edit here.
 *
 * `figure: "flow"` is deliberately OUT. Those components (gantt, kanban, progress,
 * timeline-list, roadmap) render HTML, so their data is in the DOM and reachable; that four
 * of them still score low is a different root cause in the walker, not a missing narrator.
 * `roadmap` is the fifth and it scores 0.95 — re-measured on this branch with
 * `tools/measure-narration-coverage.mjs`, not quoted from the audit, whose table predates
 * it — which is what proves the figure kind alone does not predict coverage.
 * `require()` of an .mjs is the same bridge `lib/export/image-set.js` already uses.
 */
const { PROJECTION } = require('./projection-catalog.generated.mjs');
// The chart's own derivations, shared with the transforms that draw it — see each
// kernel's docblock for why the voice and the picture must not compute separately.
const bulletFacts = require('./bullet-facts');
const cloudFacts = require('./word-cloud-facts');
const graphFacts = require('./state-graph-facts');
const { isValuePill, isValueSlot, normalizeSeparators, parseValue } = require('./chart-values');
const { spokenValue } = require('./chart-values-speech');

const { frontMatterMatch } = require('./front-matter-fence.mjs');
/**
 * Speak an authored chart pill by its VALUE rather than by its spelling, so the same
 * quantity reads the same way however the author typed it — `900k` and `0.9M` are
 * both "nine hundred thousand". The rule, its narrow scope and the hundred-fold
 * error it fixes on a European-spreadsheet paste are in `chart-values.js`.
 *
 * Bound here rather than threaded through every call site: `spokenValue` takes
 * `toSpokenText` as a parameter because `lib/core/chart-values.js` is the shared
 * value parser and has no business importing the speech library.
 */
const sayValue = (raw) => spokenValue(raw, toSpokenText);
const PICTURE_DATA_LAYOUTS = Object.freeze(
  Object.entries(PROJECTION)
    .filter(([, p]) => p.data === true && (p.figure === 'svg' || p.figure === 'spatial'))
    .map(([name]) => name)
    .sort(),
);

/**
 * Which roster member does this slide's `_class:` name, if any — as its COMPONENT, not as a
 * modifier that happens to share the name.
 *
 * FIRST TOKEN ONLY, and that is the fix for a measured defect rather than a style choice.
 * Membership matching (`hasClassToken`, which the pilots above use) fires on any position, and
 * three roster names are also modifiers of a DIFFERENT component: `journey heatmap`,
 * `radar quadrant` and `list principles bullet` all appear in shipped decks. On
 * `list … bullet` the floor replaced the walker and de-interleaved a card list's titles from
 * their bodies; on `journey heatmap` it read a traffic-volume token as a data value. The
 * component a slide IS comes first in the directive and its modifiers follow, so reading only
 * the first token cannot confuse the two. (`2026-09-13-a-component-splits-its-variants-did-not.md`
 * records the `list`/`bullet` collision as a live defect independently.)
 *
 * The cost is a FALSE NEGATIVE on a deck that writes a base modifier ahead of its component
 * (`light bar`), where the floor stands down and `slideToSpeech` reads the slide as it does
 * today. That is the safe direction, and it is the whole reason this narrator may bail freely:
 * a miss costs coverage, a false positive costs a sentence that misstates the slide. Measured
 * across every `_class:` directive in the shipped decks and galleries: no roster name is ever
 * the component anywhere but first.
 */
function pictureDataClass(markdown) {
  const cls = spotClassValue(markdown);
  if (cls === null) return null;
  const first = cls.trim().split(/\s+/)[0];
  return PICTURE_DATA_LAYOUTS.includes(first) ? first : null;
}

/**
 * The component's own one-clause account of what its encoding means, as declared in
 * its manifest's `projection.frame`. Lowercase and un-terminated by contract (the
 * manifest validator enforces both), so a caller composes and capitalizes it.
 */
function frameFor(name) {
  return PROJECTION[name]?.frame || null;
}

/**
 * A name as the RENDERED slide shows it, with its emphasis markers gone and its words kept. The rendered text is
 * what a binding resolves against, so a `snake_case` name must come out as `snake_case`: stripping every `_` turned
 * a card "Retire `csv_v1` export" into "Retire csvv1 export", which names no drawn card. An inline code span keeps its
 * content as written; outside one, `*`, `~` and backtick markers go, and `_` goes only as an emphasis delimiter
 * (CommonMark: it opens at a word start and closes at a word end, so `snake_case` is a name and `_stress_` is not).
 */
function stripEmphasis(text) {
  // Code spans leave the string first (a placeholder holds each one), so emphasis that WRAPS a code span still pairs up, and
  // return after the pass. A line past 2000 characters skips the `_` pass: its lazy scan is quadratic, and no name is that long.
  const code = [];
  const held = String(text || '').replace(/`([^`]*)`/g, (_, inner) => `\uE000${code.push(inner) - 1}\uE001`);
  const stripped = held.length > 2000
    ? held
    : held.replace(/(^|[^\p{L}\p{N}_])(_{1,3})(?=\S)([\s\S]*?\S)\2(?![\p{L}\p{N}_])/gu, '$1$3');
  return stripped.replace(/[*~`]/g, '').replace(/\uE000(\d+)\uE001/g, (_, i) => code[Number(i)]);
}

/** Strip the markdown a label may carry — emphasis, code spans, a link's target. */
function cleanLabel(text) {
  // An entity decodes, as the slide shows it: a heading `AT&amp;T lags.` was spoken "AT and amp;T".
  return stripMdLinks(stripEmphasis(text)).replace(ENTITY, decodeEntity).trim();
}

/**
 * EVERY eyebrow line before the heading — a line that is nothing but backtick pills — with
 * its line index and its pills. A slide may author more than one: a caption AND an axis
 * legend, which is exactly what `examples/proposal-charts-expansion.md` writes.
 *
 * ONE LINE AT A TIME, and that structure is the fix. This started as a single regex matched
 * against the whole pre-heading block, with `\s*` between the pills; `\s` matches a NEWLINE,
 * so on that deck one match spanned both eyebrow lines and the blank line between them, folded
 * a caption into the axis legend, and marked only the first of the two lines consumed. Measured
 * on the real `--captions` export: the words "Tooling spend review" are on the rendered slide
 * and absent from every emitted `.vtt`. A full-replacement narrator deleting authored words is
 * the regression `speakLeftover` exists to prevent, arriving through a different door.
 *
 * Because the loop now tests ONE LINE at a time, the `[ \t]` character class can no longer be
 * what saves it — relaxing it back to `\s` is a mutation the tests cannot detect, and that is
 * correct rather than a gap: the per-line iteration is the guarantee and the class is
 * belt-and-braces. Do not "simplify" the loop back into a single multi-line match.
 */
function eyebrowLines(markdown, axisDecl) {
  const headingIdx = markdown.search(/^#{1,6}\s/m);
  const lines = markdown.split('\n');
  const limit = headingIdx >= 0 ? markdown.slice(0, headingIdx).split('\n').length - 1 : lines.length;
  const out = [];
  for (let i = 0; i < limit; i++) {
    // Pills separated by spaces/tabs only — never a newline, which is what let one match
    // swallow two lines.
    if (!/^(?:`[^`]+`[ \t]*)+$/.test(lines[i].trim())) continue;
    const texts = [...lines[i].matchAll(/`([^`]+)`/g)].map((m) => m[1].trim());
    // A BRACKETED AXIS LIST CARRIES ITS NAMES IN ONE SPAN. `scatter` used to
    // author `` `Annual cost` `Teams adopting` `` — two spans, two texts — and
    // the legend test below counts texts against a row's pills. The one list
    // that replaced it is ONE span, so without this it reads as a caption and
    // gets SPOKEN, which is the duplication this whole path exists to avoid:
    // a listener heard "[Annual cost, Teams adopting]." read aloud, brackets
    // and all, and then heard the values unbound.
    //
    // Only the NAME of each member is taken. A member may also carry a range
    // and a threshold (`{Effort, 0..10, 5}`), and neither is a thing to say
    // when binding a value to the axis it sits on.
    // ONLY A COMPONENT THAT OWNS AN AXIS EXPANDS ONE. `axisSet` in the manifest
    // says so, via the generated catalog, and the gate is not decoration: an
    // earlier cut expanded EVERY one-span bracketed eyebrow, so on a component
    // with no axis construct — `bullet` — a caption `[Confidential, internal]`
    // was SPOKEN as axis names bound to the values while the slide rendered it
    // as a caption. The render path decides by POSITION and this path had no
    // position rule at all, so the two could disagree about the same span.
    //
    // A bracketed list can also hold MORE names than the component has axes.
    // Then it is NOT the axis — the render leaves it on the slide as text
    // (lift-bracket-span.js `axisAcceptor`), because reading two of three
    // members and dropping the third is a silent deletion. So it is spoken as
    // the caption it renders as, not truncated into axis names.
    if (texts.length === 1 && axisDecl) {
      const members = parseBracketList(texts[0]);
      if (members && members.length <= axisDecl.members.length) {
        out.push({ index: i, texts: members.map((mm) => mm[0] || '') });
        continue;
      }
    }
    out.push({ index: i, texts });
  }
  return out;
}

/**
 * A general two-level data list: top-level `- Label` rows, each optionally carrying
 * trailing pills, each optionally holding a nested level of `  - Label `pill`` items.
 * One parser covers all three shapes the roster authors use — nested (`line`,
 * `stacked-bar`, `slope`), flat one-pill (`bar`, `map`, `piechart`, `waterfall`,
 * `word-cloud`) and flat two-pill (`scatter`, `bullet`) — because the difference
 * between them is what the rows CONTAIN, not how they are walked.
 *
 * A FOURTH parser, and that is deliberate. `parseFunnelStages`, `parseRadarSeries`,
 * `parseQuadrantGroups` and `parseJourneySections` share this walk, but each is a
 * deliberate MIRROR of one transform's exact parse ("Mirror radar.transform.js's
 * parseAxisItem exactly", and the same for quadrant) down to quirks this one does not
 * reproduce: radar matches only the last pill and accepts an EMPTY one, quadrant feeds
 * every pill to an axis-scale computation. Folding them into this is a real
 * consolidation and a real regression risk on five shipped narrators; it is a
 * follow-up, not a rider. What IS shared is the substrate underneath — `stripTrailingPills`,
 * `classifyDepth`, `isTopLevelBullet`, `isNestedBullet`, `leadingSpaces` — so the
 * duplication is the ~15-line walk, not the judgment.
 *
 * `classifyDepth` earns its keep here for the same reason it does there: a per-row
 * detail sublist is a full marker-width deeper, and ingesting one as data is how a
 * `- Renewal lands in March` line becomes a phantom data point.
 */
/**
 * A row's pills with a POINT record (`{$4.2M, 62%, size=140}`, scatter's one pill since Segno
 * phase 2) opened into the coordinate texts the author typed — `$4.2M`, `62%`, `140` — the
 * value pills this narrator has always bound legends and values to. The same reader the
 * scatter draws with (lib/core/chart-point.js), so the two cannot disagree.
 */
function pointParts(pills, pointOnly = false) {
  const out = [];
  for (const p of pills) {
    const pt = p && p[0] === '{' ? readPoint(p) : null;
    if (pt) out.push(pt.xRaw, pt.yRaw, ...(pt.sizeRaw ? [pt.sizeRaw] : []));
    // A scatter draws a row only from its point record (scatter.transform.js `readPoint`), so a
    // loose value pill there is no coordinate: said, it would narrate a point the chart omits.
    else if (!pointOnly) out.push(p);
  }
  return out;
}

function parseDataRows(markdown, fenceLines) {
  const fences = fenceLines || new Set();
  const pointOnly = pictureDataClass(markdown) === 'scatter';
  const rows = [];
  let current = null;
  let dataIndent = null;
  // SLIDE-LEVEL, for what cannot be pinned on a row: a sibling bullet before the
  // first row has no row to flag, and the tally is a whole-chart claim anyway.
  let slideAmbiguous = false;
  // Did a blank line intervene since the last content line? A lazy continuation
  // joins the paragraph above it; a line after a blank starts a new block.
  let sawBlank = false;
  // THE OPEN ITEMS THIS LINE SITS INSIDE, innermost last — a STACK, because one
  // slot cannot hold nesting. Each entry is the line's own content column plus the
  // child this parser kept for it (`child` is null for a line it dropped, which is
  // what stops a comparison reaching past a prose line).
  //
  // It was a single slot until an exact-oracle run found the shape that needs the
  // stack: `- Row2 \`80%\` \`1\`` / `  - \`Floor\` \`5\`` / `    - note` /
  // `    - \`Target\` \`4.2M\``. The `note` line overwrote `Floor`'s enclosure, so
  // when `Target` came back OUT to `note`'s level the parser had nothing left to
  // compare against, dropped to "not nested in anything", and absorbed a GRANDCHILD
  // as the row's own target — the chart reads the target off Row2's own pills. A
  // stack pops back to `Floor` and the line is seen for what it is: a third level,
  // which this narrator refuses.
  let enclStack = [];
  // HAVE WE WALKED OFF THE END OF THE LIST THE PICTURE IS BUILT FROM?
  //
  // Every chart transform in the family reads ONE list — `extractFirstList`
  // (`@laticent/ordito`) hands `bullet.transform.js` the first `<ul>` and
  // nothing else — so a slide carrying a SECOND top-level list draws the first and
  // leaves the rest as plain bullets. This scanner had no notion of that boundary
  // and read straight through it, which is the whole-chart version of the defect
  // every other rule here guards a single row against:
  //
  //     - Uptime  `99.9%` `99.5%`
  //     - Latency `180ms` `200ms`
  //
  //     Measured at quarter end.
  //
  //     - Churn   `2%` `3%`
  //
  // The blank plus the column-0 paragraph ends the list, so `Churn` starts a second
  // one. Verified on the real `--captions` export: the chart's `<desc>` scores two
  // rows, `Churn` renders as a plain bullet, and the voice said "One of THREE cleared
  // the plan line" and gave Churn a plan-line reading. Nothing in the eight rounds
  // before this could see it, because every check compared row-for-row and this
  // defect is a row the comparison never had.
  //
  // THE RULE IS THE REFUSAL, NOT A MODEL OF WHERE A LIST ENDS. Deciding that
  // correctly needs the CommonMark block rules this file has already been wrong
  // about five times over (#2295). So: once a row has been seen, the first column-0
  // line that is not another row of the same marker ENDS the scan, and every line
  // after it stays unconsumed for `speakLeftover` to read verbatim.
  //
  // That is quieter than markdown-it in two shapes it does not have to be — a lazy
  // continuation (no blank before it) keeps one list open, and so does a column-0
  // line that only interrupts a paragraph — and quieter is the direction this whole
  // parser fails in. It costs nothing on the shipped tree: of 16 bullet chunks, the
  // 2 carrying a second list are docs prose that never narrates.
  let stopped = false;
  // A LIST THE CHART DRAWS AND THIS PARSER CANNOT READ, sitting ABOVE the rows.
  //
  // `extractFirstList` takes the first `<ul>` OR `<ol>`, and `isTopLevelBullet`
  // matches only `-`. So an ordered list or a `*`/`+` list above the data is what the
  // picture is built from, and the `-` rows below it are plain bullets. Narration read
  // the rows and none of the list — measured on the real export: a chart scoring
  // `Alpha` at 125% while the voice said "none cleared its target" and gave plan-line
  // readings to two rows with no bars.
  //
  // The boundary rule below only closes the TRAILING edge, because it needs a row
  // before it can fire. This is the leading edge, and the answer is the same refusal:
  // if the first list is not one this parser reads, it reads nothing.
  let foreignListFirst = false;
  // DID STOPPING ACTUALLY COST A ROW? Stopping is about where the list ends; this is
  // about whether anything the chart might draw was left behind. A slide that ends
  // with a trailing HTML comment or a closing note stops the scan and loses NOTHING,
  // and treating that as an incomplete parse silenced the tally on our own demo deck
  // — six slides, all of them correct before. So the caller is told a row was lost
  // only when a top-level row really does follow the boundary.
  let lostRows = false;
  markdown.split('\n').forEach((raw, i) => {
    if (stopped) {
      // ANY MARKER AT INDENT 0-3, not just a column-0 `-`. `isTopLevelBullet` matches
      // `/^-\s+/`, and markdown-it makes a marker indented one to three spaces a
      // SIBLING ITEM of the same list — drawn and scored by the chart, invisible here.
      // Keyed on `isTopLevelBullet` alone, ` - Gamma \`2\` \`4\`` after a boundary
      // reported no loss and the tally spoke over the prefix: "all two cleared their
      // target" over a five-row chart, on the real export.
      // …BUT A THEMATIC BREAK IS NOT A ROW. `* * *`, `- - -` and `+ + +` all open with
      // a marker and a space, and markdown-it renders them as `<hr>` — the chart's list
      // is COMPLETE and nothing was lost. Counting one as a lost row put this flag back
      // in the hole it was written to close: its own docblock above says a slide ending
      // in a closing note "loses NOTHING, and treating that as an incomplete parse
      // silenced the tally on our own demo deck". Measured on the real export, a deck
      // ending `* * *` went from "all two cleared their target" over a 2-of-2 chart to
      // no tally at all.
      const rule = /^ {0,3}([-*_])(?:[^\S\n]*\1){2,}[^\S\n]*$/.test(raw);
      if (!rule && /^ {0,3}(?:[-*+]|\d+[.)])[^\S\n]/.test(raw)) lostRows = true;
      return;
    }
    // INDENT 0-3, not column 0. CommonMark starts a top-level list at any indent up
    // to three, and `extractFirstList` hands the chart whichever list comes first —
    // so ` 1. Alpha` above the rows is still the list the picture is built from. The
    // first cut of this rule anchored at column 0 and a one-space indent walked
    // straight past it: measured on the real export, "none cleared its target" over a
    // chart whose first row cleared at 125%.
    // A `-` AT INDENT 1-3 COUNTS TOO, and leaving it out left the root only two-thirds
    // closed. `isTopLevelBullet` is `/^-\s+/` — column 0 — so a `-` indented one space
    // is a top-level item to markdown-it and invisible to this scanner. When such a list
    // comes FIRST it is the one `extractFirstList` hands the chart, and narration skipped
    // it and read the SECOND list instead: measured on the real export, a chart drawing
    // one bar while the voice gave plan-line readings to two rows it renders as plain
    // bullets. At column 0 a `-` is our own row, which is why the dash needs 1-3.
    if (!current && !foreignListFirst && /^(?: {0,3}(?:[*+]|\d+[.)])| {1,3}-)[^\S\n]+\S/.test(raw)) foreignListFirst = true;
    // Set BEFORE this line is classified, not after: the line that ends the list is
    // still processed, so a lazy continuation still marks the row it folds into
    // ambiguous. Only the lines AFTER it are dropped.
    if (current && (fences.has(i) || (raw.trim() && !/^[ \t]/.test(raw) && !isTopLevelBullet(raw)))) stopped = true;
    if (isTopLevelBullet(raw)) {
      const body = raw.replace(/^-\s+/, '');
      // A row written as one record reads through the row schema (chart-rows.js `recordFields`), the reader the bullet transform
      // uses; an old-form row reads its trailing spans.
      const record = claimedRecord(i, body);
      const { label, pills: authored } = claimedRow(record) || stripTrailingPills(body);
      const pills = pointParts(authored, pointOnly);
      current = { label: cleanLabel(label), pills, nested: [], items: [], index: i, record: record ? record.fields : null };
      rows.push(current);
      dataIndent = null;
      // THE ROW LINE IS SUBJECT TO THE SAME MARKER RULE AS ITS CHILDREN, and the
      // first cut checked only the children because this branch returns before the
      // whitelist below. `-     Uptime \`5\` \`4\`` makes the row's own content an
      // indented CODE BLOCK — the chart prints the backticks literally and scores
      // nothing — while narration read two pills off it and said "one of two
      // cleared".
      const rowMarker = raw.match(/^[^\S\n]*[-*+]([^\S\n]*)/);
      // TWO CLAIMS, TWO THRESHOLDS, and collapsing them is what made the previous two
      // rounds wrong in opposite directions.
      //
      // ANY gap over one space moves the row's CONTENT COLUMN, so where its children
      // attach becomes unreadable: `-    row3 \`99.9%\`` over `  - Plan \`99.9%\``
      // renders the child as a SIBLING ROW, not a child. That is
      // `structurallyAmbiguous` — refuse the children.
      //
      // Only past FOUR does the row's own content become an indented CODE BLOCK, and
      // only then are its OWN pills unreadable. Verified against the render at every
      // gap from 1 to 6: the chart scores 1-4 normally and prints literal backticks
      // at 5+. Refusing the row's pills at a gap of 2 deleted the author's target on
      // an ordinary scored row — verbatim the defect that same commit claimed to fix.
      //
      // BOTH THRESHOLDS NOW LAND ON ONE FLAG, and the second one is gone rather than
      // kept for documentation. The round that split them keyed the row's own pills
      // on a separate `rowLineAmbiguous`; the round after it made the whole row
      // refuse on `structurallyAmbiguous`, which made the finer flag inert — written
      // in four places, read in none. A flag with no reader still describes itself in
      // the present tense to whoever comes next.
      if (rowMarker && rowMarker[1].length > 1) current.structurallyAmbiguous = true;
      // A TAB AFTER THE MARKER makes the content column uncomputable here — markdown-it
      // expands it to the next four-column stop and `rowMarker[0].length` counts
      // characters, so the baseline every child is measured against would be wrong.
      if (rowMarker?.[1].includes('\t')) current.structurallyAmbiguous = true;
      sawBlank = false;
      // The ROW opens an item too, so a line deeper than ITS content column is
      // inside it. Without this the first nested line under a row had nothing to
      // measure against, which is how the four-column code rule was missed.
      // `colTrusted` — was this content column computed from SPACES ONLY? Narration
      // counts characters; markdown-it expands a tab to the next four-column stop. So
      // for `-\tMethodology` the two disagree (2 against 4), and the "is this prose
      // inside the item" test the narrowed stop below depends on is unanswerable.
      enclStack = [{
        contentCol: rowMarker ? rowMarker[0].length : 2,
        child: null,
        colTrusted: !rowMarker?.[0].includes('\t'),
      }];
      return;
    }
    // A NESTED-LOOKING BULLET BEFORE ANY ROW is a sibling to markdown-it and a full
    // row on the slide; there is no row to flag, so the SLIDE is flagged. Measured:
    // ` - Phantom \`1\` \`2\`` above two real rows renders three scored rows and
    // narrated "one of two cleared".
    if (!current) {
      if (raw.trim() && isNestedBullet(raw)) slideAmbiguous = true;
      return;
    }

    // WHAT SITS INSIDE A NESTED ITEM'S `<li>` — the one thing the transform's
    // structural test turns on, and the one thing a line scanner has to get exactly
    // right rather than approximately.
    //
    // markdown-it closes a list item when a line's indent drops BELOW that item's
    // CONTENT COLUMN — its marker indent plus its marker width — and keeps the line
    // inside it otherwise. So `- Target \`4\`` at indent 2 has its content at column
    // 4, and a following `    - note` (4) is inside it while `  - Floor \`1\`` (2) and
    // `   - Floor \`1\`` (3) are not. Inside means the code span is no longer last in
    // the item, and `parseBullet` files the whole thing as mark DETAIL rather than
    // reading a target off it — so `parseBulletRow` must refuse exactly those.
    //
    // A BARE `>` AGAINST THE PREVIOUS KEPT CHILD'S MARKER INDENT IS NOT THAT RULE,
    // and the first cut of this used one. It made three shapes narrate a tally the
    // chart contradicts, each verified against the render's own `<desc>`: a prose
    // child between the structural line and a deeper line (the deeper line is inside
    // the PROSE item, which this parser never kept, so the comparison reached past it
    // to the structural one); a one-space over-indented sibling; and three-space
    // child indentation, which this repo's own decks use. A checker found all three
    // and the new fuzz could not, because its generator only ever emits two-space
    // children.
    //
    // EVERY LINE, NOT EVERY BULLET. A lazy continuation and an ordered sublist sit
    // inside the item too, and neither is a nested bullet — so the check runs before
    // the bullet filter, which is where the previous cut also let them through.
    // AND WHERE THAT CANNOT BE RESOLVED FROM LINES, THE ROW SAYS SO AND THE CALLER
    // SAYS LESS. This is the sixth round of the same defect, and the first four
    // answers were all the same answer: model one more of markdown-it's list rules.
    // Each one fixed the shapes it was shown and broke adjacent ones, because
    // CommonMark list nesting is not a small rule set — tab stops, marker width, the
    // content-column cap at five spaces, the four-column indented-code rule, lazy
    // continuation, a one-space indent that is a SIBLING and not a child. A line
    // scanner cannot carry all of it, and every round that pretended otherwise
    // shipped a tally the picture contradicts.
    //
    // So this is a WHITELIST, not another rule. A nested line's structure is read
    // only in the shape we can prove: spaces only, a single space after the marker,
    // and an indent that is exactly a parent content column. Anything else — a tab,
    // a wide marker gap, a one-space indent, an indent that matches no parent — marks
    // the ROW ambiguous, and `narrateBullet` then neither absorbs its structural
    // children nor speaks a tally. The lines are still read, by `speakLeftover`,
    // exactly as the base flattener reads them.
    //
    // It fails toward SILENCE, which is the one direction that is safe against a
    // shape nobody has thought of yet. `parseBulletRow`'s own docblock already said
    // "a narrator that cannot parse every drawn row says less rather than something
    // wrong"; this is that sentence, enforced.
    if (raw.trim()) {
      const indentRaw = raw.match(/^[^\S\n]*/)[0];
      const blankBefore = sawBlank;
      sawBlank = false;
      const indentNow = indentRaw.length;
      // POP BACK OUT of every item this line has left. What remains on top is the
      // item it is actually inside.
      while (enclStack.length && indentNow < enclStack[enclStack.length - 1].contentCol) enclStack.pop();
      const enclosing = enclStack[enclStack.length - 1] || null;
      const marker = raw.match(/^[^\S\n]*(?:[-*+]|\d+[.)])([^\S\n]*)/);
      // A TAB is unreadable by construction: markdown-it expands it to the next
      // four-column stop and every length here counts characters.
      if (indentRaw.includes('\t')) current.structurallyAmbiguous = true;
      // A MARKER GAP OVER ONE SPACE moves the content column, and past five it is
      // capped and past four the content becomes an indented CODE BLOCK.
      else if (marker && marker[1].length > 1) current.structurallyAmbiguous = true;
      // An indent of 1 is a SIBLING to markdown-it, not a child, whatever it looks
      // like; and `isNestedBullet` accepts any leading whitespace, so it arrives here.
      else if (isNestedBullet(raw) && indentNow < 2) current.structurallyAmbiguous = true;
      // FOUR COLUMNS PAST THE ENCLOSING CONTENT COLUMN IS AN INDENTED CODE BLOCK,
      // not markup — the item's text stops being text. The commit that added this
      // whitelist named this rule as a reason a line scanner cannot do the job and
      // then did not implement it, and the docblock's "an indent that matches no
      // parent" promised a clause the code did not have. `- Uptime \`5\`` over a
      // six-space `- Target \`4\`` renders Uptime as a BARE BAR; narration read the
      // target and said "one of two cleared" over a chart scoring one row.
      else if (enclosing && indentNow - enclosing.contentCol >= 4) current.structurallyAmbiguous = true;

      // AND WHATEVER MARKDOWN-IT FOLDS INTO THE ROW'S OWN LEAD MAKES THE ROW'S OWN
      // PILLS UNREADABLE TOO. This is the axis the previous round got wrong: it
      // narrowed on "are the children prose", and prose is not inert. A lazy
      // continuation, an indented code chunk, a blockquote or a heading inside the
      // item all join the row's `<li>` lead — the pills stop being TRAILING,
      // `stripTrailingPills` returns none, and `parseBullet` drops the row from
      // `drawable` entirely. The chart then draws no bar and no plan line while the
      // voice was speaking both.
      //
      // So the test is not "is this child prose" but "can this line reach the row's
      // own paragraph": any ambiguous line that is not a clean nested BULLET, plus
      // any bullet far enough in to be code.
      // A NON-BULLET LINE MUST NOT HAND THE NEXT LINE AN UNREACHABLE BASELINE. Setting
      // `contentCol` to Infinity made both the enclosure test and the four-column rule
      // false on the following line, so a `- Target \`4\`` six spaces under a lazy
      // continuation slipped past the rule entirely and invented a plan line.
      if (!isNestedBullet(raw) && enclosing && indentNow - enclosing.contentCol >= 4) {
        current.structurallyAmbiguous = true;
      }
      // A LAZY CONTINUATION FOLDS AT ANY DEPTH, which is why the depth test above is
      // not enough on its own. CommonMark lets a paragraph continuation line sit at
      // ANY indent — `- row1 \`4\` \`99.9%\`` followed by `  continuation` joins the
      // row's own paragraph, the pills stop being TRAILING, `stripTrailingPills`
      // returns none and `parseBullet` drops the row from `drawable` entirely. The
      // chart draws no bar and no plan line; the voice was speaking both.
      //
      // Only when NO blank line intervened: a blank ends the paragraph, and what
      // follows is a new block rather than a continuation of the row's lead.
      if (!isNestedBullet(raw) && !blankBefore) {
        current.structurallyAmbiguous = true;
      }
      // A BLANK LINE FOLLOWED BY INDENTED PROSE is where a line scanner runs out of
      // rope. The blank makes the list LOOSE, and what the indented block after it
      // belongs to — the item, the list, or neither — depends on CommonMark rules
      // about paragraph and block continuation that cannot be decided from indents
      // alone. The exact oracle found the last five disagreements here: narration
      // absorbed an `Actual` or a `Band` across a blank that the transform did not.
      //
      // AND IT CAN END THE LIST ENTIRELY, which is worse than misreading one row.
      // `-  Row2` puts its content at column 3, so a following `  after a blank` at
      // column 2 is inside NEITHER the item nor the list: markdown-it closes the
      // `<ul>`, emits a `<p>`, and opens a SECOND list that the transform never
      // draws. Narration then read that second list's rows as bars. So this refuses
      // the row AND stops the scan — see `stopped` above for why the boundary is a
      // refusal rather than a model of where a list ends.
      //
      // A NESTED BULLET after a blank is NOT this shape: it is a child or a sibling,
      // the list goes loose and continues either way, and refusing it cost an
      // ordinary loose list its whole reading — measured against the transform, the
      // previous commit read `- Uptime` / blank / `  - Target` exactly right and this
      // rule silenced it. The five disagreements this rule exists for were all prose.
      if (blankBefore && indentNow > 0 && !isNestedBullet(raw)) {
        current.structurallyAmbiguous = true;
        // STOPPING IS FOR PROSE OUTSIDE EVERY OPEN ITEM, not for prose inside one.
        // The pop above has already left the innermost item this line is inside, so
        // an empty stack means it is inside NONE — which is when markdown-it closes
        // the list. An ordinary `- Methodology` with a two-space paragraph under it
        // keeps its item and its list, and stopping there truncated the row set and
        // made the tally speak over a prefix: five rows drawn, "all two cleared".
        // AND ONLY WHERE THE CONTENT COLUMN IS TRUSTWORTHY. The narrowing asks whether
        // this line is inside an open item, which is a question about content columns —
        // so where a tab made one uncomputable the answer is unavailable and the scan
        // stops, as it did before the narrowing. Round eleven narrowed without this
        // condition and re-opened a shape round ten had closed: `-\tMethodology` with a
        // two-space paragraph under it read two rows the chart draws as plain bullets
        // and tallied over them.
        if (!enclStack.length || !enclStack[enclStack.length - 1].colTrusted) stopped = true;
      }

      if (enclosing) {
        if (enclosing.child) {
          enclosing.child.hasDeeper = true;
          // AND A LINE CARRYING PILLS INSIDE A KEPT CHILD IS A THIRD LEVEL — row,
          // child, grandchild — which is not this narrator's shape. `threeLevel`
          // only ever saw it through the bare-line content column, which pill-LESS lines seed,
          // so `- row3 \`80%\`` over `- \`Floor\` \`2\`` over `- Target \`2\`` had no
          // bare line anywhere and the grandchild was absorbed as the ROW's target.
          // A deeper PROSE line stays what it has always been: mark detail.
          if (/`[^`]+`/.test(raw)) current.threeLevel = true;
        }
      }
      // Whatever this line is, it becomes the thing the NEXT line might sit inside,
      // so it goes on TOP of the items already open rather than replacing them. A
      // non-bullet line opens no item, so its content column is unreachable and the
      // next line pops straight back past it.
      enclStack.push({
        contentCol: marker ? marker[0].length : Number.POSITIVE_INFINITY,
        child: null,
        colTrusted: !(marker?.[0] || '').includes('\t') && !indentRaw.includes('\t'),
      });
      if (!isNestedBullet(raw)) return;
    } else {
      // A blank line does not close a list item — the list just goes loose — so the
      // enclosure survives it. Returning here also keeps a blank out of the
      // classification below, which it was never fed anyway.
      sawBlank = true;
      return;
    }

    const { isData, nextDataIndent } = classifyDepth(leadingSpaces(raw), dataIndent);
    if (!isData) return; // a full marker-width deeper = a detail reveal, not data
    const nestedBody = raw.replace(/^\s+[-*]\s+/, '');
    const { label, pills: authored } = claimedRow(claimedRecord(i, nestedBody)) || stripTrailingPills(nestedBody);
    const pills = pointParts(authored, pointOnly);
    const indent = leadingSpaces(raw);
    // A nested line with NO pill is authored prose under its row — leave it for
    // `speakLeftover` rather than reading a value-less item. It also must not seed
    // `dataIndent`, or a detail line would fix the data level and the real items below
    // it would read as details. Remember how deep it was: if a line with PILLS turns up
    // deeper than it, the pill-less line was an intermediate GROUPING level, not prose.
    // A KEY WRITTEN AS A CODE SPAN IS STILL A KEY, and `stripTrailingPills` peels it
    // off with the value, leaving an empty label and two pills. `- \`Target\` \`80%\``
    // is the shape; the transform reads it without blinking, because `plainText`
    // strips the tags and the key comes out "Target". Treating it as prose — which is
    // what a bare `!label` test does — was measured wrong on a third of fuzzed decks
    // carrying a tally: the chart drew a plan tick and a cleared bar while narration
    // saw a bare bar and told the tally nobody cleared. It is kept as a nested line so
    // `parseBulletRow` can read it, and filtered back out of `items` below, where an
    // empty label would be SPOKEN as one.
    const keyInPills = !label && pills.length > 1;
    if (!pills.length || (!label && !keyInPills)) {
      // ITS CONTENT COLUMN, not its indent — see the three-level test below.
      const bareMarker = raw.match(/^[^\S\n]*(?:[-*+]|\d+[.)])[^\S\n]*/);
      const bareContentCol = bareMarker ? bareMarker[0].length : indent;
      current.bareNestedContentCol = Math.min(current.bareNestedContentCol ?? bareContentCol, bareContentCol);
      return;
    }
    // A CODE-SPANNED KEY IS KEPT FOR `parseBulletRow` AND IS INVISIBLE TO EVERY
    // OTHER SIGNAL THIS FUNCTION COMPUTES. It is a structural key, not a data item
    // and not a grouping level, so it must not seed `dataIndent`, must not mark the
    // row three-level, must not reach `items`, and — the one a checker caught —
    // must not satisfy `nestedIsData` below.
    //
    // `nestedIsData` is a WHOLE-SLIDE flag: one row with no pills of its own but a
    // pill-carrying child flips EVERY row's children into data. Letting a code-key
    // line satisfy it put mark DETAIL into the voice as a reading, on narrators that
    // have nothing to do with `bullet` — measured on a real `scatter` render whose
    // `<desc>` plots two points and files `Reviewed \`2024\`` as detail, while the
    // voice said "Alpha, ten, twenty: Reviewed, two thousand twenty-four". That is
    // the phantom-data-point class `classifyDepth`'s own docblock says was closed.
    //
    // Everything below the push therefore stays exactly as it was before this line
    // existed, including seeding `bareNestedContentCol` — which keeps the three-level
    // bail firing on the shapes it fired on before.
    const child = { label: cleanLabel(label), pills, index: i, indent, hasDeeper: false, keyInPills };
    // The line just pushed is what the NEXT line may sit inside, so the entry opened
    // for THIS line — the stack top — is bound to it now. A nested line this parser
    // DROPPED leaves `child` null, which is what stops the check reaching past it.
    const own = enclStack[enclStack.length - 1];
    if (own) own.child = child;
    current.nested.push(child);
    // THE THREE-LEVEL TEST RUNS FIRST, and the round that added the `keyInPills`
    // early return below put it second. A code-spanned key therefore never marked a
    // row three-level, so a structural child at depth THREE was absorbed as the row's
    // target: `- Row2 \`80%\`` over `- \`Target\` \`5\`` / `- note` / `- \`Target\` \`4\``
    // narrated "against a four target" over a chart that scores the row at all.
    //
    // AGAINST THE PROSE LINE'S CONTENT COLUMN, NOT ITS INDENT, and that distinction
    // is the difference between this test and a bail on ordinary markdown. A pilled
    // line merely DEEPER than a prose line is not inside it — `  - a plain note`
    // (content column 4) over `   - \`Target\` \`4\`` (indent 3) makes the two
    // SIBLINGS, a perfectly readable two-level shape the chart scores. Comparing
    // indents marked it three-level and `parseDataRows` returned no rows at all, so
    // the whole explain layer vanished and `slideToSpeech` read the raw bullets —
    // a content regression on three-space child indentation, which this repo uses.
    if (current.bareNestedContentCol != null && indent >= current.bareNestedContentCol) current.threeLevel = true;
    if (keyInPills) return;
    dataIndent = nextDataIndent;
  });

  // A THREE-LEVEL STRUCTURE IS NOT THIS NARRATOR'S SHAPE, and flattening one silently drops
  // the middle grouping. `radar`'s `quadrant` variant is exactly that — group > sub-group >
  // axis — and `narrateRadar` refuses it for the same reason, in its own words: "treating a
  // sub-group name as if it were a series would silently drop the middle grouping level. Bail
  // rather than misnarrate." Measured before this guard: `radar quadrant` read as
  // "G: Axis, nine. H: Axis, seven. Sub. Sub." — every sub-group name torn off its data.
  // `dropped: rows` rather than omitting the key: every caller destructures this
  // return, and a bail that leaves `dropped` undefined hands the next one a crash
  // instead of an empty list. Today `narrateBullet` returns null before it reads the
  // field, so this is a shape guarantee rather than a live fix.
  if (foreignListFirst) return { rows: [], consumed: new Set(), dropped: rows, slideAmbiguous, truncated: true };
  if (rows.some((r) => r.threeLevel)) return { rows: [], consumed: new Set(), dropped: rows, slideAmbiguous, truncated: lostRows };

  // WHICH LEVEL HOLDS THE VALUES is a property of the SLIDE, not of a line, and getting
  // it from the line alone is wrong in both directions. `classifyDepth` alone says the
  // first nested line under a row is always data — true for `line` and `stacked-bar`,
  // where a row is a period and its children are the series, and false for `bar`, where
  // a row already carries its value and its child is a mark-detail reveal. Measured: it
  // read `- North America ``4.2`` / `  - Verified in cycle ``2024``` as a nested data
  // point worth two thousand twenty-four, the confidently-wrong-number failure class
  // `classifyDepth` was itself written to stop.
  //
  // The signal that settles it: a row with NO pills of its own but with pill-carrying
  // children can only be a GROUP, so its children are the data. If no row is shaped that
  // way, every value is already on the row line and the nested level is detail. `slope`
  // is why the test is "some row" rather than "every row" — it puts an optional status
  // pill on some group lines and not others.
  // `!n.keyInPills` — a code-spanned structural key is not a pill-carrying CHILD for
  // this test. See the note at the push site: one of them under one pill-less row
  // flipped the whole slide's detail into data.
  const nestedIsData = rows.some((r) => r.pills.length === 0 && r.nested.some((n) => !n.keyInPills));
  // A code-spanned KEY line rides in `nested` for `parseBulletRow` and must never
  // become a data ITEM, which is read out by name. Filtered rather than consumed, so
  // `speakLeftover` still reads it on a slide whose narrator does not absorb it.
  if (nestedIsData) for (const row of rows) row.items = row.nested.filter((n) => !n.keyInPills);

  // FILTER FIRST, CONSUME SECOND. A row is only consumed if this narrator is going to SPEAK
  // it — marking a line consumed and then dropping it from `rows` deletes the author's words
  // outright, because `speakLeftover` skips exactly the lines `consumed` names. The shape that
  // does it: a row whose whole label sits inside the code span (`- ``residency`` ``1```), which
  // `stripTrailingPills` peels down to an empty label. It stays unconsumed now, so the
  // flattener reads it as it does today.
  const kept = rows.filter((r) => r.label && (r.pills.length || r.items.length));
  const consumed = new Set();
  for (const row of kept) {
    consumed.add(row.index);
    for (const it of row.items) consumed.add(it.index);
  }
  // A SCATTER DROPS a row with no point record from the slide entirely — the list becomes the
  // chart and the row is not in it (scatter.transform.js) — so the voice drops it too, rather
  // than reading it as leftover prose about something the audience cannot see.
  if (pictureDataClass(markdown) === 'scatter') for (const row of rows) if (!row.pills.length) consumed.add(row.index);
  // WHAT WAS DROPPED, reported rather than discarded. A caller that states a COUNT
  // needs to know whether a row it cannot see would be scored by the chart: the
  // transform resolves a label the filter above could not (`plainText` pulls it out
  // of the code span), so `- \`residency\` \`1\` \`2\`` is a fully scored row on the
  // slide and absent here. Without this, `narrateBullet` had to fall back to
  // comparing row COUNTS, which cannot tell that row apart from a trailing prose
  // bullet the chart draws and scores nothing for.
  // TRUNCATED SAYS THE ROW SET IS A PREFIX, and a caller making a WHOLE-CHART claim
  // has to know. `dropped` cannot carry it: the row that stops the scan is usually a
  // bare prose bullet with no pills, so the `kept` filter puts it in `dropped` with
  // nothing to distinguish it, and the rows AFTER it are in neither list. A tally
  // computed from `rows` then looks complete and is not — measured on the real
  // export: a chart scoring four rows, two cleared, narrated "all two cleared their
  // target", which is the exact defect class the boundary rule was added to close.
  return { rows: kept, consumed, dropped: rows.filter((r) => !kept.includes(r)), slideAmbiguous, truncated: lostRows };
}

/**
 * A markdown table read as a data grid: the header row names the columns, each body
 * row's first cell names the row. `heatmap` is the one roster member shaped this way,
 * and its transform eats the table into an `<svg>`, so nothing else reads it.
 * Returns null unless there is a delimiter row (`| --- | --: |`) under a header — the
 * one thing that distinguishes a table from a line that happens to contain pipes.
 */
function parseDataTable(markdown) {
  const lines = markdown.split('\n');
  // An authored cell may carry a trailing annotation (`` `note=rollout paused` ``, read by
  // lib/core/cell-note.js as `heatmap.transform.js`'s `readCell` reads it), which the chart draws
  // as a NOTE beside the value rather than as part of it. Split the two so the value does not
  // read "sixty-two note equals rollout paused" — and keep every note, as the chart does, because
  // it is on the slide and dropping it is the same defect one door over.
  const splitCell = (c, header = false) => {
    let value = String(c);
    const notes = [];
    let bare = 0; // `{>}` spans: what heads the description column
    for (const m of String(c).matchAll(/`([^`]*)`/g)) {
      // A header cell takes only the `{> …}` description (a column's note); `note=` there was never an annotation.
      const note = header && !m[1].trim().startsWith('{') ? null : readCellNote(m[1]);
      if (!note) {
        if (header && readDescription(m[1]) === '') { bare++; value = value.replace(m[0], ' '); }
        continue;
      }
      notes.push(renderedText(note));
      value = value.replace(m[0], ' ');
    }
    // Every label reads as the RENDERED cell does (`renderedText`), because the chart draws the rendered
    // cell and the Guide finds it by that text.
    value = renderedText(value);
    // `raw` is the whole cell's text, braces and all: a row's label, and the `{>}` column's plain text, are read as written.
    const raw = renderedText(String(c));
    if (header && !value && !(bare === 1 && !notes.length)) {
      // A description with no column name before it: the cell's own text is the name, as the chart reads it.
      return { value: raw, raw, note: '', describes: false };
    }
    return { value, raw, note: notes.join(' '), describes: !value && bare === 1 && !notes.length };
  };
  const cells = (line, header = false) =>
    line
      .trim()
      .replace(/^\|/, '')
      .replace(/(?<!\\)\|$/, '')
      .split(/(?<!\\)\|/) // an escaped `\|` is part of the cell (GFM unescapes it, as does the chart)
      .map((c) => splitCell(c.replace(/\\\|/g, '|'), header));
  for (let i = 0; i < lines.length - 1; i++) {
    if (!/\|/.test(lines[i]) || !/^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(lines[i + 1])) continue;
    if (!/-/.test(lines[i + 1])) continue;
    const head = cells(lines[i], true).slice(1);
    // The `{>}` column holds one plain-text description per row and is no data column (as heatmap.transform.js
    // takes it out before its column cap).
    const descAt = head.findIndex((c) => c.describes);
    const dataAt = head.map((_c, k) => k).filter((k) => !head[k].describes); // every `{>}` column is out; the first holds the row notes
    const columns = dataAt.map((k) => head[k].value);
    const colNotes = dataAt.map((k) => head[k].note);
    if (!columns.length) return null; // a one-column table names no columns to read against
    const consumed = new Set([i, i + 1]);
    const rows = [];
    for (let j = i + 2; j < lines.length; j++) {
      if (!/\|/.test(lines[j])) break;
      const row = cells(lines[j]);
      if (!row.length) break;
      consumed.add(j);
      // THE GRID THE CHART DRAWS IS THE ONE markdown-it BUILDS, and it reconciles a ragged row
      // against the header: a cell PAST the header count is DROPPED, and a short row is PADDED
      // with an empty cell. `heatmap.transform.js` parses that rendered table, so narrating the
      // raw row instead makes the voice and the picture disagree — measured, an extra cell had
      // the narrator announce "column 3, three" for a value the chart never drew, and a short
      // row fell silent about a cell the chart paints as unmeasured. Reconcile the same way.
      const body = row.slice(1, 1 + head.length);
      while (body.length < head.length) body.push({ value: '', note: '' });
      const values = dataAt.map((k) => body[k]);
      rows.push({ label: row[0].raw, values, note: descAt >= 0 ? body[descAt].raw : '' });
    }
    if (!rows.length) return null;
    return { columns, colNotes, rows, consumed };
  }
  return null;
}

/**
 * Speak a row's pills. With axis NAMES from the eyebrow, each value is bound to the
 * axis it belongs to, so a listener can tell which number is which; without them the
 * values read in authored order and nothing claims what they mean.
 */
function spokenPills(pills, names) {
  if (names && names.length === pills.length) {
    // An unnamed axis (a `[, Reach]` placeholder) binds its value with no name —
    // never a dangling ", " in front of it.
    return { text: pills.map((p, i) => (names[i] ? `${names[i]}, ${sayValue(p)}` : sayValue(p))).join('; '), named: true };
  }
  return { text: pills.map((p) => sayValue(p)).join(', '), named: false };
}

// ── THE VERDICT BEFORE THE NUMBER ────────────────────────────────────────────
//
// A listener asked, of the first reading of line, slope and heatmap: why is this being said?
// Each read every value in authored order, a row at a time, joined by semicolons into one
// sentence — "Mar 2026: M0, one hundred; M1, seventy-one; M2, fifty-nine; M3, fifty-five." One
// sentence is one caption cue and one breath, so a row was eight seconds of numbers with no
// pause and nothing saying what they added up to.
//
// Two rules, the same two `narrateMachineShape` learned first:
//   · ONE THOUGHT PER SENTENCE, so the reader breathes between them and each is its own cue;
//   · the RELATION before the number — rose, fell, highest, lowest — because that is what a
//     sighted reader takes from the shape in the first half-second.
// Every sentence still OPENS with the mark it is about, which is what the Present Guide
// matches to point at it.

/** The numeric run of an authored value, with what surrounds it — `$4.2M` → { pre: '$', n: 4.2, post: 'M' }. */
function valueParts(raw) {
  // The chart's own separator rule first, so the change said is the change drawn: `1.234,5` is
  // 1234.5 and `1,25M` is 1.25M here as on the slide.
  const s = normalizeSeparators(String(raw ?? '').trim());
  const m = s.match(/^([^\d\-−+.]*)([-−+]?\d[\d,]*(?:\.\d+)?)(.*)$/);
  if (!m) return null;
  const n = Number.parseFloat(m[2].replace(/,/g, '').replace('−', '-'));
  if (!Number.isFinite(n)) return null;
  const decimals = (m[2].split('.')[1] || '').length;
  return { pre: m[1], n, post: m[3].trim(), decimals };
}

/**
 * How far `from` moved to reach `to`, said in the values' own unit: "seven points" between two
 * percentages (a difference of percentages is not itself a percentage), "one point one million
 * dollars" between two `$…M` values, a bare number otherwise. Null when the two are not written
 * in the same unit — then only the direction is said, never a number the chart does not show.
 */
function spokenChange(from, to) {
  const a = valueParts(from);
  const b = valueParts(to);
  if (!a || !b || a.pre !== b.pre || a.post !== b.post) return null;
  const decimals = Math.max(a.decimals, b.decimals);
  const diff = Math.abs(b.n - a.n).toFixed(decimals);
  if (Number(diff) === 0) return null;
  if (a.post === '%') return `${sayValue(diff)} ${Number(diff) === 1 ? 'point' : 'points'}`;
  return sayValue(`${a.pre}${diff}${a.post ? (/^[a-z%]/i.test(a.post) && a.post.length <= 2 ? a.post : ` ${a.post}`) : ''}`);
}

/**
 * "rose seven points, from forty-eight to fifty-five" | "fell …" | "held at forty-eight".
 * `qualifier` sits after the size of the move ("fell zero point six overall, from …").
 */
function spokenMove(from, to, qualifier = '') {
  const a = parseValue(from);
  const b = parseValue(to);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  const q = qualifier ? ` ${qualifier}` : '';
  if (a === b) return `held at ${sayValue(from)}${q}`;
  const change = spokenChange(from, to);
  return `${b > a ? 'rose' : 'fell'}${change ? ` ${change}` : ''}${q}, from ${sayValue(from)} to ${sayValue(to)}`;
}

/**
 * `line`: a series at a time, the way the picture is drawn — the series' overall move, then
 * each point ("Q2 2025, four point four."), because each point is a dot on the slide and the
 * Guide points at it. A series of more than `LINE_EVERY_POINT` points says its start, its high,
 * its low and its end instead. That is a LISTENING limit, not a drawing one — the chart still
 * draws dots at twelve points when they fit — because twenty sentences of numbers per series is
 * the run-on this replaces, spread thinner.
 *
 * Rows are the categories and each row's items the series (`- Q1 2025` › `- Enterprise \`4.1\``),
 * as `cartesian.parseSeries` reads them; a flat one-series line has no items, only pills.
 *
 * A CATEGORY'S DETAIL (`detailOf(row)`, a pill-less bullet under the category) belongs to the
 * category's band, not to any one series, but this reading goes a series at a time. So it is read
 * ONCE, right after the FIRST spoken point IN THAT CATEGORY, whichever series speaks it: "Feb
 * 2026, three point two. The processor outage cost two weeks." Reading it in every series would
 * say it twice; saving it for the last series would put it a whole series away from the first
 * time the listener hears the category. A category no series speaks a point for — a gap in every
 * series, or one the summary reading of a long line skips — is read after the chart with its name
 * first ("Feb 2026. The launch email went out late."): attached to a neighbor's point, it was heard
 * as a remark about that neighbor (checker, measured).
 */
const LINE_EVERY_POINT = 8;
function lineSentences(rows, detailOf = () => '') {
  // AS `cartesian.readLeadValue` READS A LINE: the LAST pill is the value, and any pill before it
  // is part of the name (`- A \`est\` \`4\`` draws a series called "A est"). Reading the first
  // pill as the value dropped such a point and misstated the series' overall move.
  const lead = (x) => ({ name: [x.label, ...x.pills.slice(0, -1)].join(' ').trim(), raw: x.pills[x.pills.length - 1] });
  const flat = rows.every((r) => !r.items.length);
  const names = [];
  if (!flat) for (const r of rows) for (const it of r.items) if (!names.includes(lead(it).name)) names.push(lead(it).name);
  const seriesOf = (name) =>
    rows
      .map((r, row) => {
        const hit = flat ? lead(r) : r.items.map(lead).find((it) => it.name === name);
        const cat = flat ? lead(r).name : r.label;
        return hit && isValuePill(hit.raw) ? { cat, raw: hit.raw, n: parseValue(hit.raw), row } : null;
      })
      .filter(Boolean);
  const out = [];
  const spokenRows = new Set();
  // A spoken point carries its OWN category's detail, the first time any series speaks it.
  const readPoints = (spoken, series, sentence, act = () => 'visit') => {
    for (const p of spoken) {
      const ref = { act: act(p), unit: 'point', id: { series, cat: p.cat }, value: p.n, label: p.cat };
      out.push(said(sentence(p), ref));
      if (spokenRows.has(p.row)) continue;
      spokenRows.add(p.row);
      const text = detailOf(rows[p.row]);
      if (text) out.push(said(text, { ...ref, act: 'note' }));
    }
  };
  (flat ? [''] : names).forEach((name, series) => {
    const pts = seriesOf(name);
    if (!pts.length) return;
    const move = pts.length > 1 ? spokenMove(pts[0].raw, pts[pts.length - 1].raw, 'overall') : null;
    const who = name || 'The line';
    const delta = pts.length > 1 ? Math.abs(pts[pts.length - 1].n - pts[0].n) : 0;
    out.push(said(terminate(move ? `${who} ${move}` : `${who} is ${sayValue(pts[0].raw)}`), { act: 'enter', unit: 'series', id: { series }, value: delta, label: name || undefined }));
    if (pts.length <= LINE_EVERY_POINT) {
      readPoints(pts, series, (p) => terminate(`${p.cat}, ${sayValue(p.raw)}`));
      return;
    }
    const hi = pts.reduce((b, p) => (p.n > b.n ? p : b));
    const lo = pts.reduce((b, p) => (p.n < b.n ? p : b));
    const flatLine = hi.n === lo.n;
    const keys = [...new Set(flatLine ? [pts[0], pts[pts.length - 1]] : [pts[0], hi, lo, pts[pts.length - 1]])].sort((x, y) => pts.indexOf(x) - pts.indexOf(y));
    readPoints(
      keys,
      series,
      (p) => {
        const role = flatLine ? '' : p === hi ? ', the high' : p === lo ? ', the low' : '';
        return terminate(`${p.cat}, ${sayValue(p.raw)}${role}`);
      },
      (p) => (!flatLine && (p === hi || p === lo) ? 'peak' : 'visit'),
    );
  });
  // A category no series spoke a point for: its note, with the category named first.
  for (let k = 0; k < rows.length; k++) {
    if (spokenRows.has(k)) continue;
    spokenRows.add(k);
    const text = detailOf(rows[k]);
    const cat = flat ? lead(rows[k]).name : rows[k].label;
    const ref = { act: 'note', unit: 'category', id: { cat }, label: cat };
    if (text) out.push(said(terminate(cat), ref), said(text, ref));
  }
  return out;
}

/**
 * `slope` and `slope dumbbell`: one entity per sentence, the move said as a verb. "Northwind,
 * failing, fell seven points, from thirty-one percent to twenty-four percent." The two column
 * names are said ONCE, before the entities, instead of inside every sentence — they are the
 * same two words on every line of the picture. Null when a row is not exactly two numbers,
 * which leaves the generic reading in place rather than inventing a direction.
 */
function slopeSentences(rows, dumbbell, detailOf = () => '') {
  const cols = rows[0]?.items.map((it) => it.label) ?? [];
  if (cols.length !== 2) return null;
  const out = [];
  out.push(
    said(
      terminate(
        dumbbell
          ? `Each row runs from ${cols[0]}, the hollow dot, to ${cols[1]}, the solid dot`
          : `Each line runs from ${cols[0]}, on the left, to ${cols[1]}, on the right`,
      ),
      { act: 'frame' },
    ),
  );
  for (const [i, r] of rows.entries()) {
    if (r.items.length !== 2) return null;
    const move = spokenMove(r.items[0].pills[0], r.items[1].pills[0]);
    if (!move) return null;
    const status = r.pills.map((p) => (chartStatus(p) ? spokenStatus(p) : '')).filter(Boolean);
    // "marked", because the pill is a flag the author set on the line, not a thing it did.
    const delta = Math.abs(parseValue(r.items[1].pills[0]) - parseValue(r.items[0].pills[0]));
    const ref = { act: 'compare', unit: 'entity', id: { mark: i }, value: Number.isFinite(delta) ? delta : undefined, label: r.label };
    out.push(said(terminate(`${r.label}${status.length ? `, marked ${joinWithAnd(status)},` : ''} ${move}`), ref));
    // The row's detail — "Hired two senior engineers early" — right after its own row.
    const detail = detailOf(r);
    if (detail) out.push(said(detail, { ...ref, act: 'note' }));
  }
  return out;
}

/**
 * A heatmap's authored callouts (the legend plugin's anchored labels), read after the rows: "Callout
 * at Feb 2026, M2: Onboarding change." and then its detail, as a note. Every entry binds to the cell
 * it names (legend note § 7 rule 1): the `cell` unit, since an anchored callout is about one cell. The `@callout{…}` line is consumed either way, so its source is
 * never read aloud; a label whose `for=` names no cell is not drawn, so it is not said either.
 */
function gridCalloutSentences(md, table, consumed) {
  const out = [];
  const rowLabels = table.rows.map((r) => r.label);
  const lines = md.split('\n');
  // A paragraph OF ITS OWN, as the chart lifts it (lift-label-set.js `liftLegends`): a legend line that
  // markdown merges with the line before or after is not lifted and shows as code, so it is not a
  // callout here either. Saying a callout the slide does not draw is the defect this guards.
  const alone = (i) => !lines[i - 1]?.trim() && !lines[i + 1]?.trim();
  // The legend switched off: the chart draws no callout, so none is said. The line is still consumed,
  // so its source is never read aloud either. One reading with the render and the linter
  // (lib/core/legend.js `calloutsOff`): the slide's class words, the deck's `callout:` (or `legend:`) register and the
  // host's switch. A producer hands the deck in (`narrateChartScript(md, deck)`), because it splits
  // the front matter off every slide; a slide that still carries its own front matter is read too.
  const ownFm = frontMatterMatch(md)?.[1] || '';
  const off = calloutsOff({
    tokens: (spotClassValue(md) || '').split(/\s+/),
    frontMatter: narrationDeck?.frontMatter || ownFm,
    pluginsOff: narrationDeck?.pluginsOff || null,
  });
  // The first MAX_ANCHORED callouts that name a cell, as the chart draws them (lib/core/legend.js).
  let callouts = 0;
  lines.forEach((line, i) => {
    const m = /^\s*`(@(?:legend|callout)\{[^`]*\})`\s*$/.exec(line);
    if (!m || !alone(i)) return;
    const read = readLegend(m[1]);
    if (!read.ok) return;
    consumed.add(i);
    if (read.legend.layout !== 'anchored' || off) return;
    for (const e of read.legend.entries) {
      // The narrator's labels are markdown-stripped (`cleanLabel`), so the target is asked both as
      // written and stripped the same way: the renderer matches `Jan_2026` as written, the table here
      // has `Jan2026`. A `row=`/`col=` pair is stripped part by part.
      const stripped = e.for && typeof e.for === 'object'
        ? { row: e.for.row === undefined ? undefined : cleanLabel(String(e.for.row)), col: e.for.col === undefined ? undefined : cleanLabel(String(e.for.col)) }
        : cleanLabel(String(e.for));
      const at = e.for === undefined ? -1 : Math.max(gridTarget(e.for, rowLabels, table.columns), gridTarget(stripped, rowLabels, table.columns));
      if (at < 0) continue;
      if (++callouts > MAX_ANCHORED) continue;
      const row = rowLabels[Math.floor(at / table.columns.length)];
      const col = table.columns[at % table.columns.length];
      // Bound to the CELL it names (the manifest's `cell` unit), so the Guide lights the cell as the callout is said.
      const ref = { act: 'visit', unit: 'cell', id: { row, col }, label: `${row} · ${col}` };
      out.push(said(terminate(`Callout at ${row}, ${col}: ${cleanLabel(e.text)}`), ref));
      if (e.detail) out.push(said(terminate(cleanLabel(e.detail)), { ...ref, act: 'note' }));
    }
  });
  return out;
}

/**
 * `heatmap`: one row per sentence, by where it peaks and where it bottoms out. "Jan 2026 is
 * highest at M0, one hundred, and lowest at M3, forty-four." Every cell is still reachable —
 * the hidden data table (`cartesian.buildSrDataTable`) holds the full grid for a screen reader —
 * but a voice reading all of them is the eight-second breathless row this replaced. A missing
 * cell and a cell note are each their own sentence after the row, because both are on the slide.
 */
function heatmapSentences(table) {
  // The columns once, by name, so every one is heard even where no row peaks or bottoms out in it.
  const out = [said(terminate(`Each row runs across ${joinWithAnd(table.columns.filter(Boolean))}`), { act: 'frame' })];
  // A column's description, in a header cell, comes right after the columns it describes; a row's (the `{>}` column) after the row.
  for (const [i, note] of (table.colNotes || []).entries()) {
    if (note) out.push(said(terminate(`Column ${table.columns[i]}: ${note}`), { act: 'note', unit: 'column', id: { col: table.columns[i] }, label: table.columns[i] }));
  }
  // A PEAK EVERY ROW SHARES is said once. Rendered with the Studio's voice, "Jan 2026 is highest at
  // M0, one hundred, and lowest at M3, forty-four." took 7.4 seconds a row, and on a retention grid
  // its first half is the same on every row (each cohort starts at one hundred in M0). Saying that
  // once leaves each row a short sentence about what differs: where it bottoms out.
  const rowCells = table.rows.map((row) =>
    row.values.map((v, i) => ({ col: table.columns[i], raw: v.value, n: parseValue(v.value) })).filter((c) => c.raw && Number.isFinite(c.n)),
  );
  const peakOf = (cells) => {
    const max = Math.max(...cells.map((c) => c.n));
    const hits = cells.filter((c) => c.n === max);
    return hits.length === 1 ? hits[0] : null;
  };
  const peaks = rowCells.filter((c) => c.length > 1).map(peakOf);
  const shared = peaks.length > 1 && peaks.every((p) => p && p.col === peaks[0].col && p.n === peaks[0].n) ? peaks[0] : null;
  if (shared) out.push(said(terminate(`Every row is highest at ${shared.col}, at ${sayValue(shared.raw)}`), { act: 'peak', unit: 'column', id: { col: shared.col }, label: shared.col }));
  // A row's own description, then each cell's: both are on the slide whether or not the row has a value to speak.
  const notesOf = (row, rowRef) => {
    if (row.note) out.push(said(terminate(`Row ${row.label}: ${row.note}`), { ...rowRef, act: 'note' }));
    for (const [i, v] of row.values.entries()) {
      if (v.note)
        out.push(
          // An unmeasured crossing draws a cell with no label of its own, so its note binds to its row; a measured one binds to its cell.
          said(terminate(`${row.label} at ${table.columns[i]}${v.value ? `, ${sayValue(v.value)}` : ''}: ${v.note}`),
            v.value && Number.isFinite(parseValue(v.value))
              ? { act: 'note', unit: 'cell', id: { row: row.label, col: table.columns[i] }, label: `${row.label} · ${table.columns[i]}` }
              : { ...rowRef, act: 'note' }),
        );
    }
  };
  for (const row of table.rows) {
    const cells = row.values
      .map((v, i) => ({ col: table.columns[i], raw: v.value, n: parseValue(v.value), note: v.note }))
      .filter((c) => c.raw && Number.isFinite(c.n));
    const rowRef = { act: 'visit', unit: 'row', id: { row: row.label }, label: row.label };
    if (!cells.length) {
      out.push(said(terminate(`${row.label} has no data`), rowRef));
      notesOf(row, rowRef); // a description on an unmeasured crossing is on the slide, so it is said
      continue;
    }
    const max = Math.max(...cells.map((c) => c.n));
    const min = Math.min(...cells.map((c) => c.n));
    const at = (v) => {
      const hits = cells.filter((c) => c.n === v);
      return `${joinWithAnd(hits.map((c) => c.col))}, ${sayValue(hits[0].raw)}`;
    };
    // A row's extreme names one cell; a tie names the row, which holds every tied cell.
    const cellRef = (v) => {
      const hits = cells.filter((c) => c.n === v);
      return hits.length === 1
        ? { act: 'peak', unit: 'cell', id: { row: row.label, col: hits[0].col }, value: v, label: `${row.label} · ${hits[0].col}` }
        : { ...rowRef, act: 'peak' };
    };
    if (cells.length === 1) out.push(said(terminate(`${row.label} is ${sayValue(cells[0].raw)} at ${cells[0].col}`), { ...cellRef(cells[0].n), act: 'visit' }));
    else if (max === min) out.push(said(terminate(`${row.label} is ${sayValue(cells[0].raw)} throughout`), rowRef));
    else if (shared) out.push(said(terminate(`${row.label} is lowest at ${at(min)}`), cellRef(min)));
    else out.push(said(terminate(`${row.label} is highest at ${at(max)}`), cellRef(max)), said(terminate(`${row.label} is lowest at ${at(min)}`), cellRef(min)));
    const missing = row.values.map((v, i) => (!v.value || !Number.isFinite(parseValue(v.value)) ? table.columns[i] : null)).filter(Boolean);
    if (missing.length) out.push(said(terminate(`${row.label} has no data for ${joinWithAnd(missing)}`), rowRef));
    notesOf(row, rowRef);
  }
  return out;
}

/**
 * Read a picture-bound chart's data aloud. Runs LAST in `NARRATORS`, so every
 * hand-written narrator above wins on its own component and this one is the floor
 * beneath them. Returns null whenever it finds nothing to add, which leaves
 * `slideToSpeech` exactly as it is today — so a bail is always safe.
 */
function narrateDataSeries(markdown) {
  const md = withoutFences(String(markdown || ''));
  if (!pictureDataClass(md)) return null;

  const table = parseDataTable(md);
  const { rows, consumed: rowLines } = table ? { rows: [], consumed: new Set() } : parseDataRows(md, fenceMarkerLines(markdown));
  // Two is the floor for a list, matching `narrateFunnel`: one row is not a series, and bailing
  // costs nothing because `slideToSpeech` still reads the slide.
  if (!table && rows.length < 2) return null;

  // A MAP REGION AUTHORED BY ITS CODE is spelled, letter by letter. `map.docs.md` sanctions postal
  // and ISO codes, and a code is not an abbreviation of a phrase: `GA` is Georgia on `map us` and
  // Gabon on the world map, but the read-aloud lexicon expands a bare `GA` to "general
  // availability" (the house reading everywhere else). Spelled, it reads "G A" as it did before
  // that entry, and the lexicon never sees the token.
  if (pictureDataClass(md) === 'map') {
    for (const r of rows) if (/^[A-Z]{2,3}$/.test(r.label)) r.label = r.label.split('').join(' ');
  }

  // WHICH EYEBROW IS AN AXIS LEGEND is decided AFTER the rows are parsed, because it depends on
  // them. A legend is a line of two or more pills whose count matches EVERY row's — that is
  // `scatter`'s `` `Annual cost` `Teams adopting` `` against two-pill rows. Two is the floor
  // because a ONE-pill eyebrow is a caption, and pairing it with a one-pill row would narrate
  // "North America: Revenue · FY26, four point two million dollars."
  //
  // Every OTHER eyebrow line is a caption and is SPOKEN, in its authored leading position. A
  // legend is not spoken as a sentence, because its words reach the listener bound to their
  // values below and saying them twice is the duplication `narrateRadar` learned to drop.
  // Deciding first and consuming unconditionally is what deleted a shipped deck's caption: the
  // legend was recognized, never bound, and its line was marked consumed anyway.
  const eyebrows = eyebrowLines(md, AXIS_CATALOG[pictureDataClass(md)] || null);
  const binds = (e) => e.texts.length >= 2 && rows.length > 0 && rows.every((r) => (r.items.length ? r.items : [r]).every((x) => x.pills.length === e.texts.length));
  const legend = [...eyebrows].reverse().find(binds) || null;

  const parts = [];
  const consumed = new Set();
  for (const e of eyebrows) {
    consumed.add(e.index);
    if (e !== legend) parts.push(terminate(e.texts.filter(Boolean).join(', ')));
  }
  const h = heading(md);
  if (h) parts.push(said(h, { act: 'verdict' }));

  // THE FRAME — what the encoding means, before any number.
  //
  // This narrator computes nothing and that has not changed; the frame is not a
  // derived fact, it is the component saying what its own picture does. It comes
  // from the manifest's `projection.frame` (via the generated catalog), so a chart
  // added later is covered the day its manifest lands and nothing here is a
  // hand-kept table — the failure `2026-09-13-projected-rosters.md` records.
  //
  // WHY IT IS WORTH A SENTENCE ON EVERY CHART. The data-series reading is a list of
  // labelled numbers, and a listener who cannot see the picture has no idea what the
  // numbers MEASURE: "North America, four point two million dollars" never says the
  // bars are magnitudes from a zero baseline, and "Q1 2025: Enterprise, four point
  // one" never says the bar is a total split into parts. A sighted reader gets that
  // from the shape of the chart in the first half-second.
  const cls = pictureDataClass(md);
  // A dumbbell's frame is its own sentence below: the manifest's ("so a crossing is a change in
  // rank") is the slope picture's, and a dumbbell draws no lines that could cross.
  const dumbbell = cls === 'slope' && hasClassToken(md, 'dumbbell');
  const declared = dumbbell ? null : frameFor(cls);
  if (declared) parts.push(said(terminate(openSentence(declared)), { act: 'frame' }));

  // THE DETAIL EACH ROW CARRIES — a nested bullet the parser did not read as data (a pill-less
  // line, or a line whose pill is not a value on a chart whose rows carry their own). Found once,
  // against the parse's own consumed lines, and read right after its row by whichever reading
  // below speaks the slide; see `detailLinesUnder`. Pure here, because a shaped reading can bail
  // part-way and hand the rows to the generic one.
  const details = new Map();
  for (const row of rows) {
    const d = itemDetail(md, row.index, rowLines);
    if (d.lines.length) details.set(row, d);
  }
  const detailOf = (row) => details.get(row)?.text || '';

  // THE READINGS THAT SAY WHAT THE NUMBERS DO (see "The verdict before the number" above). Each
  // returns null when the rows are not the shape it reads, and the generic reading below stands.
  const shaped =
    table && cls === 'heatmap'
      ? heatmapSentences(table)
      : !table && cls === 'line'
        ? lineSentences(rows, detailOf)
        : !table && cls === 'slope'
          ? slopeSentences(rows, dumbbell, detailOf)
          : null;
  if (shaped?.length) {
    for (const idx of table ? table.consumed : rowLines) consumed.add(idx);
    parts.push(...shaped);
    if (table && cls === 'heatmap') parts.push(...gridCalloutSentences(md, table, consumed));
  } else if (table) {
    for (const idx of table.consumed) consumed.add(idx);
    for (const row of table.rows) {
      const spoken = row.values
        .map((v, i) => `${table.columns[i]}, ${v.value ? sayValue(v.value) : 'no data'}${v.note ? ` (${v.note})` : ''}`)
        .join('; ');
      parts.push(terminate(`${row.label}: ${spoken}`));
    }
  } else {
    for (const idx of rowLines) consumed.add(idx);
    for (const [i, row] of rows.entries()) {
      // A comma binds one value to its row ("North America, four point two million
      // dollars"); a colon opens a LIST, so it is what separates a row from several
      // named values ("Atlas: Annual cost, …; Teams adopting, …"). Reading the second
      // shape with a comma runs three clauses together with no hierarchy at all.
      const own = row.pills.length ? spokenPills(row.pills, legend?.texts) : null;
      const head = own ? `${row.label}${own.named ? ':' : ','} ${own.text}` : row.label;
      // A row with its own value is one mark (a bar, a wedge, a step, a region, a point); a row of
      // items is a category whose items are its marks (a stacked bar's segments).
      const total = row.items.length ? row.items.reduce((n, it) => n + (parseValue(it.pills[it.pills.length - 1]) || 0), 0) : parseValue(row.pills[0]);
      const ref = row.items.length
        ? { act: 'visit', unit: 'category', id: { cat: row.label }, value: total, label: row.label }
        : { act: 'visit', unit: 'mark', id: { mark: i }, value: Number.isFinite(total) ? total : undefined, label: row.label };
      // A row whose one value is MALFORMED (`--5`) draws no mark, so its sentence binds to nothing.
      const drawn = row.items.length || !row.pills.length || isValuePill(row.pills[0]) || !isValueSlot(row.pills[0]);
      if (!row.items.length) parts.push(said(terminate(head), drawn ? ref : undefined));
      else {
        const items = row.items.map((it) => `${it.label}, ${spokenPills(it.pills, legend?.texts).text}`).join('; ');
        parts.push(said(terminate(`${head}: ${items}`), ref));
      }
      const detail = detailOf(row);
      if (detail) parts.push(said(detail, drawn ? { ...ref, act: 'note' } : undefined));
    }
  }
  // Every reading that speaks rows has now read each row's detail after it (the heatmap has no
  // rows and so no details), so the tail below must not read them a second time.
  for (const d of details.values()) for (const i of d.lines) consumed.add(i);

  // Anything the grammar did not recognize is still the author's: an intro paragraph, a
  // per-row detail sublist, a caption after the data. A full-replacement narrator that
  // drops it reads WORSE than the flatten it replaced — the regression `speakLeftover`
  // exists to prevent.
  const extra = speakLeftover(md, consumed);
  if (extra) parts.push(extra);
  return compose(parts);
}


// ── bullet ───────────────────────────────────────────────────────────────────
//
// THE COMPLAINT THIS ANSWERS, in the words it arrived in: the chart "is just read
// without semantic understanding and explanation of what the first and second
// number represents." Measured on the shipped gallery, that was exact —
//
//   "New ARR, four point two million, five million. Expansion ARR, three point
//    six million, three million. Gross renewal, two point eight million, two
//    point six million. …"
//
// — two numbers per row, in authored order, with nothing saying that the first is
// where we landed and the second is where we planned to be. A listener got the
// inputs to a judgment and had to make it themselves, ten numbers deep, from
// memory.
//
// WHY THE FLOOR WAS RIGHT TO REFUSE AND THIS IS RIGHT TO ACT. `narrateDataSeries`
// declines to name the pills, and its comment gives the reason: "nothing in the
// Markdown says which pill is which". That was wrong, and it is worth saying
// plainly rather than quietly deleting. The ORDER is the declared contract —
// `bullet.docs.md`'s `rows` slot: "two trailing inline-code pills — the measure
// first, the target second"; its Common Mistakes: "Pills read measure first,
// target second — the order you would say it out loud ('4.2 against 5.0').
// Reversing them is a silent break, not a tolerated variation" — and
// `bullet.transform.js` draws the bar off `values[0]` and the tick off
// `values[1]`. A narrator reading them in that order is reading the grammar, not
// guessing at it. What WOULD have been a guess is the floor applying the same
// reading to every two-pill component, which is what its comment was protecting
// against; `scatter`'s two pills are an x and a y and mean nothing of the kind.
//
// WHAT IT ADDS BEYOND THE TWO NUMBERS comes from `lib/core/bullet-facts.js`, the
// same kernel the SVG `<desc>` uses, so the voice and the screen reader cannot
// disagree: attainment measured FROM THE FLOOR, the at-or-above verdict, and the
// zone the measure landed in — which nothing computed before, on either surface.
//
// WHAT IT WILL NOT ADD. No causal reading and no recommendation. "The quarter
// turns on ARR alone" is an interpretation, and the slide's heading is where it
// belongs: the `title` slot instructs the author to "name the verdict ('Three of
// five are behind plan'), not the chart type". Narration owes the frame, the
// shape and the relation; the author owns the verdict.

/** `Target`/`Plan`/`Goal` … — the same four keywords `bullet.transform.js` recognizes, verbatim. */
const BULLET_KEY_TARGET = /^(?:target|plan|goal)$/i;
const BULLET_KEY_BAND = /^(?:band|range)$/i;
const BULLET_KEY_ACTUAL = /^(?:actual|measure)$/i;
const BULLET_KEY_FLOOR = /^(?:floor|base)$/i;

/**
 * A bullet row from its Markdown, in the shape `lib/core/bullet-facts.js` reads.
 *
 * MIRRORS `parseBullet`'s grammar, including the two rules that are easy to miss
 * and that both exist because of a shipped defect:
 *
 *  · THE FIRST TWO *VALUE* PILLS, not the first two pills. A status pill
 *    (`- New ARR ``4.2M`` ``5.0M`` ``at-risk``` — the idiom `progress` and `slope`
 *    both use) is not a number, and taking it as one pushed the measure into the
 *    target slot on the picture. `isValuePill` is the shared test, now reachable
 *    from `lib/core` (`chart-values.js`).
 *  · A NESTED VALUE IS STRUCTURAL ONLY WHEN IT IS NAMED. A bullet whose pill is a
 *    number under an unrecognized name — `- Organic ``60%``` — is context, not a
 *    phantom band. The transform says so and the docs say so; a narrator that
 *    took it as a band would describe a zone the chart never drew.
 */
function parseBulletRow(row) {
  const values = row.pills.filter((v) => isValueSlot(v));
  const words = row.pills.filter((v) => !isValueSlot(v));
  let measureRaw = values[0] ?? null;
  let targetRaw = values[1] ?? null;
  // The record's own band and floor (a keyword row below still overrides them, as it overrides the row's own pills).
  let floorRaw = row.record?.floor ?? null;
  const bandRaw = row.record?.band ? [...row.record.band] : [];
  const structural = new Set();
  for (const child of row.nested) {
    // THE TRANSFORM'S RULE, TRANSCRIBED RATHER THAN APPROXIMATED. `parseBullet`
    // flattens the child's `<li>` and matches `^(everything) <code>(value)</code>$`:
    // the code span must be the LAST THING IN THE ITEM, and the key is EVERYTHING
    // BEFORE IT with its own tags stripped by `plainText`. Two clauses mirror that.
    //
    // "TRANSCRIBED" IS A CLAIM ABOUT WHAT WAS MEASURED, NOT A PROOF. Every shape a
    // checker and a 400-deck fuzz have thrown at it now agrees with the render's own
    // `<desc>`, including the five that did not on the first cut. What cannot be
    // claimed from here is exhaustiveness: this reads LINES and `parseBullet` reads
    // markdown-it's TREE, so a construct neither of us thought to try can still come
    // apart. The block this replaced said "a close match, not an exact one" and was
    // right to; the difference now is that the known gaps are closed and pinned in
    // `test/unit/core/bullet-narration-parity.test.js` rather than listed here.
    //
    // FIRST, THE VALUE IS THE LAST PILL AND THE KEY SWALLOWS THE REST. So
    // `- Band \`99.5%\` \`99.7%\`` keys as "Band 99.5%", matches no keyword, and
    // becomes mark DETAIL — the chart derives its zones and shows that line in the
    // reveal. And `- \`Target\` \`80%\``, a key written as a code span, keys as
    // "Target" and DOES set the target, which is what the chart draws.
    //
    // That second shape is why this is a rule rather than a pill count. The previous
    // version demanded exactly one pill, which got `Band 99.5%` right by accident and
    // got the code-spanned key wrong: it saw two pills and skipped the row, so a chart
    // drawing a tick and a cleared bar narrated as a bare bar and fed "none cleared
    // its target" to the tally. A checker fuzzed it at 34% of decks carrying a tally.
    //
    // SECOND, NOTHING MAY SIT INSIDE THE ITEM AFTER THE VALUE. `hasDeeper` is set in
    // `parseDataRows`, where the indents are still in hand: a deeper line is nested
    // INSIDE this `<li>` by markdown-it, the code span stops being last, and the
    // transform files the whole item as detail. Reading a target off it drew a plan
    // line into the voice that the picture does not have.
    // AN AMBIGUOUS ROW READS NO STRUCTURE AT ALL. See the whitelist in
    // `parseDataRows`: where the line scanner cannot resolve markdown-it's nesting,
    // absorbing a key/value here is a guess, and a guess reached the voice as a plan
    // line the picture does not draw in six consecutive rounds. Unabsorbed means
    // `speakLeftover` reads the line, exactly as the base flattener does.
    if (row.structurallyAmbiguous || child.hasDeeper) continue;  // see the note above
    const raw = child.pills[child.pills.length - 1];
    if (raw == null || !isValuePill(raw)) continue;
    const key = [child.label, ...child.pills.slice(0, -1)].filter(Boolean).join(' ').trim();
    if (BULLET_KEY_TARGET.test(key)) targetRaw = raw;
    else if (BULLET_KEY_BAND.test(key)) bandRaw.push(raw);
    else if (BULLET_KEY_ACTUAL.test(key)) measureRaw = raw;
    else if (BULLET_KEY_FLOOR.test(key)) floorRaw = raw;
    else continue;
    // Only a line this narrator has ABSORBED is consumed. A `- Organic ``60%```
    // falls through to `speakLeftover` and is still read, as it is today.
    structural.add(child.index);
  }
  // AN AMBIGUOUS ROW IS NOT NARRATED AT ALL, and its line is left UNCONSUMED so the
  // base flattener reads it verbatim. That is the whole rule now, and it replaces a
  // three-way narrowing that two review rounds could not get right.
  //
  // WHY NOTHING SMALLER WORKS. An exact oracle — narration's four fields against
  // `parseBullet`'s, on the same slide — put most comparable decks in disagreement
  // under the previous narrowing, and EVERY disagreement was the MEASURE. A child
  // `Actual` overrides the row's own first pill; a malformed row line voids it
  // entirely. So "keep the row's own pills, refuse the children" is not a safe
  // narrowing: the measure is exactly as derived as the target.
  //
  // The counts that first made this case are deliberately not quoted. They were
  // measured against a generator that shipped in the same commit as the fix, so
  // nothing in the tree reproduces them — two independent reconstructions came back
  // with different totals and the same conclusion. The shape of the finding is the
  // durable part; `test/unit/core/bullet-structure-parity.test.js` is the number
  // that can be re-run.
  //
  // AND NOTHING LARGER IS NEEDED. Leaving the row unconsumed means `speakLeftover`
  // reads the authored line, pills and all — so the listener loses the SENTENCE, not
  // the numbers. That is what the previous rounds kept getting wrong in one
  // direction or the other: refusing too little invented a plan line, refusing too
  // much deleted a number the slide prints.
  if (row.structurallyAmbiguous) return null;

  // (retained below for reference: the narrowing this replaced)
  // AN AMBIGUOUS ROW REFUSES WHAT ITS CHILDREN COULD HAVE CHANGED, and no more.
  //
  // A child can carry a `Target` or `Floor` that decides whether the chart scores
  // the row AT ALL — `- Row0 \`2\` \`2\`` over `- Target \`4\`` / `- Floor \`80%\``
  // renders UNSCORED, because the child's floor lands above the child's target. So
  // where any nested line carries a VALUE, the whole relationship goes: keeping the
  // row's own second pill there said "exactly at plan" over a bar with no plan line.
  //
  // BUT WHERE THE CHILDREN ARE PURE PROSE, THEY CAN OVERRIDE NOTHING, and refusing
  // the row's own pills DELETED A NUMBER THE SLIDE PRINTS. `- Uptime \`5\` \`4\`` with
  // a tab-indented `- a plain note` narrated "Uptime, five." while the chart drew the
  // 4 as its plan line — the author's target reached no surface at all, which is the
  // content-deletion class `speakLeftover` exists to prevent and which this guard
  // re-opened from the other side. Measured at 81 rows across 72 generated decks.
  //
  // The tally stays suppressed either way: it is a whole-chart claim and the row
  // count itself may be wrong (a one-space child is a SIBLING row to markdown-it).

  const floor = floorRaw == null ? 0 : parseValue(floorRaw);
  return {
    // A non-value pill goes back onto the NAME, where the author put it — the
    // transform does the same, and dropping it would lose an `at-risk` marker the
    // slide prints.
    label: [row.label, ...words].filter(Boolean).join(' '),
    measureRaw, targetRaw, floorRaw,
    measure: measureRaw == null ? NaN : parseValue(measureRaw),
    target: targetRaw == null ? NaN : parseValue(targetRaw),
    floor: Number.isFinite(floor) ? floor : 0,
    bands: bandRaw.map(parseValue).filter(Number.isFinite).sort((a, b) => a - b),
    structural,
  };
}

/**
 * Words a heading uses when it is REPORTING attainment rather than just counting
 * rows. Deliberately a small, closed set — a heading that names a number and none
 * of these is describing the chart, not grading it.
 */
const CLEARING_VERB =
  /\b(?:clear(?:ed|s)?|beat|beats|exceed(?:ed|s)?|surpass(?:ed|es)?|miss(?:ed|es)?|pass(?:ed|es)?|on plan|off plan|over plan|under plan|at plan|over target|under target|against plan|against target|on track|behind plan|ahead of plan)\b/;

/**
 * Does the HEADING already state the tally, so saying it again would be an echo?
 *
 * Deliberately narrow: true only when the heading carries BOTH numbers — the
 * cleared count and the scored count — as a digit or an English word. The shipped
 * gallery's "Two of five KPIs cleared the plan line" trips it; "Are we on plan."
 * does not, and neither does a heading that happens to mention one number.
 *
 * It is a heuristic, and it is tuned to fail toward REPEATING rather than toward
 * deleting: a false negative costs one short clause a listener has already heard,
 * while a false positive removes the slide's only summary fact and leaves no sign
 * it is gone. That is the opposite of what this docblock said for one revision,
 * and the inverted reading is what let "Three pilots, five weeks in." suppress a
 * real verdict. It still has to be narrow, because the alternative is a narrator
 * that recites the slide's own headline back at it on every deck whose author
 * followed the `title` slot's instruction to put the verdict there.
 */
function headingStatesTally(h, cleared, scored) {
  if (!h) return false;
  const text = ` ${String(h).toLowerCase()} `;
  const mentions = (n) => {
    const word = numberToWords(n);
    return new RegExp(`(?:^|[^\\w])(?:${n}|${word})(?:[^\\w]|$)`).test(text);
  };
  if (!mentions(cleared) || !mentions(scored)) return false;
  // "N OF M" IS A TALLY WHATEVER VERB FOLLOWS IT. "Two of five exceeded plan"
  // states it; so do "two of five passed their target" and "two of five came in
  // over target". Demanding a verb from the list below made 7 of 12 realistic
  // verdict headings say the tally twice — the heading put the two numbers in the
  // tally's own shape, and that IS the tally.
  const word = (n) => numberToWords(n);
  const tallyShape = new RegExp(
    `(?:^|[^\\w])(?:${cleared}|${word(cleared)})\\s+of\\s+(?:${scored}|${word(scored)})(?:[^\\w]|$)`,
  );
  if (tallyShape.test(text)) return true;
  // TWO NUMBERS IN ANY OTHER ARRANGEMENT ARE NOT. Accepting them was the opposite
  // regression and it cost more: "Three pilots, five weeks in." carries a 3 and a 5
  // and reports nothing, and a chart where three of five cleared lost the one
  // summary fact it had. Same with the all-clear case, where both probes read the
  // SAME token and "Three regions, one plan" was indistinguishable from "All three
  // cleared their target". So a verb decides everywhere except the tally shape, and
  // the list is deliberately tight: bare `short`, `hit`, `above` and `behind` were
  // in it once and matched "short-form", "hit products" and "three months behind
  // us".
  //
  // WHICH DIRECTION IS SAFE, restated, because the docblock above had it backwards
  // and that is how this got here. A false positive DELETES the tally — the
  // listener never learns it. A false negative repeats a heading the listener just
  // heard. The second is cheap; the first is a missing fact, and silence gives no
  // sign anything is missing.
  return CLEARING_VERB.test(text);
}

/**
 * The indefinite article a spoken number takes. "a eighty percent target" is what
 * a listener actually hears when the article is hard-coded, and the numbers that
 * need `an` are a short, closed list — every one built on eight, plus eleven and
 * eighteen. Driven off the SPOKEN string rather than the digits, because that is
 * what reaches the voice.
 */
function articleFor(spoken) {
  return /^(?:eight|eleven|eighteen)/i.test(String(spoken).trim()) ? 'an' : 'a';
}

/** Capitalize a sentence this narrator BUILDS. `numberToWords` yields lowercase, so a
 *  clause opening on a count arrived as "five rows, each showing …" mid-track. */
function openSentence(text) {
  const t = String(text || '');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** `4.2M` against `5.0M` — the row read as a relationship, not as two numbers. */
function speakBulletRow(r) {
  const at = bulletFacts.attainment(r);
  const measure = r.measureRaw ? sayValue(r.measureRaw) : null;
  if (!at) {
    // One pill, or a target the chart draws no tick for. The row really is just a
    // bar, so it is read as one rather than dressed up with a relationship the
    // slide does not show.
    return measure ? `${r.label}, ${measure}` : r.label;
  }
  const target = sayValue(r.targetRaw);
  // SPOKEN, not the glyph. `%` has no spoken form, and a narrator that hands one to
  // the voice is the exact defect class the 2026-09-20 audit measured.
  const pct = toSpokenText(`${at.pct}%`);
  // The scale's origin is stated only when the author moved it, because that is
  // when the percentage stops meaning what a listener assumes. `Floor` exists
  // precisely for a near-100% KPI where a raw ratio flatters a real miss.
  const base = r.floorRaw ? `, on a scale starting at ${sayValue(r.floorRaw)}` : '';
  const against = `${r.label}, ${measure} against ${articleFor(target)} ${target} target${base}`;
  if (at.under) return `${against} — below the bottom of its own scale`;

  // WHEN THE ATTAINMENT IS THE MEASURE AGAIN, SAY THE VERDICT INSTEAD. A row on a
  // 100% target has an attainment identical to its own value, so the percentage
  // clause read the same number back twice: "one hundred twenty-eight percent
  // against a one hundred percent target — one hundred twenty-eight percent of
  // plan." That is the whole `own-axis` gallery, and every OKR deck shaped like
  // it. Compared as SPOKEN STRINGS rather than as numbers, because it is the
  // repetition in the ear that is the defect — `100` and `100.0` are one number
  // and two different things to hear.
  const echoes = pct === measure;

  // THE BAND CLAUSE IS BUILT BEFORE ANY BRANCH RETURNS, and that is a fix rather
  // than a tidy-up. It used to sit below the `at.cleared` block, so a row that
  // CLEARED its target never reached it — and this narrator ABSORBS the author's
  // `Band` lines so they are not read back as prose. Absorbed and never voiced is
  // deleted: on `- Uptime \`99.9%\`` over `- Target \`99.5%\`` and two `Band` lines,
  // the two bands reached no surface at all, which the base flattener had read.
  //
  // SHORT. The zone name is the qualitative half a sighted reader gets free from
  // the shaded band the bar tip stopped inside — but ONLY the two bands that sit
  // wholly below the tick.
  //
  // The top derived band runs from 85% of target upward, so it holds both "just
  // short" and "past plan", and naming it on a short row produced a sentence that
  // argued with itself: "ninety-six percent of plan, at or past plan". A band name
  // is only safe where the band cannot straddle the thing it is being compared
  // against, which is why index 2 is deliberately unnamed and the percentage
  // carries that case alone.
  // WHERE IN THE RANGE IT LANDED. A DERIVED range has names for its lower two bands
  // (the top one straddles the tick, so it is never named — see `bullet-facts.js`).
  // An AUTHORED range has no names, and saying nothing about it lost the author's
  // `Band` values entirely: this narrator absorbs those lines so they are not read
  // back as prose, and then never voiced them, so they reached no surface at all.
  // A position is not a grade and does not pretend to be one, but it is the fact the
  // shaded band gives a sighted reader for free.
  const zone = bulletFacts.zoneOf(r);
  const grade = zone?.name
    ? (zone.index < 2 ? `, ${zone.name}` : '')
    : zone && zone.count > 1
      ? `, in band ${numberToWords(zone.index + 1)} of ${numberToWords(zone.count)}`
      : '';

  // THE SPOKEN PERCENTAGE MUST NOT ARGUE WITH THE VERDICT. `attainment` rounds to a
  // whole percent — the arithmetic the chart's own `<desc>` uses — and rounding
  // collapses a near miss into "one hundred percent of plan" on a row that missed:
  // 99.1 against a 99.5 target is 99.6%, and a listener hears a row at plan. The
  // `<desc>` gets away with it because it prints "below plan" beside the number;
  // the voice said "one hundred percent of plan, in band two of three" and named no
  // verdict at all. Where the rounding and the verdict disagree, the verdict wins
  // and "just" carries what the number would have: the gap is under half a percent
  // by construction.
  if (at.cleared) {
    if (!at.over) return `${against} — exactly at plan${grade}`;
    if (echoes) return `${against} — above plan${grade}`;
    if (at.pct <= 100) return `${against} — just above plan${grade}`;
    return `${against} — ${pct} of plan${grade}`;
  }
  // The echo branch already carries "short of plan", so appending the band name
  // stuttered on a shipped gallery row: "zero percent against a twelve percent
  // target — short of plan, well short of plan". The band name is the better of
  // the two, so it REPLACES the bare verdict rather than following it.
  if (echoes) return `${against} — ${grade ? grade.replace(/^, /, '') : 'short of plan'}`;
  if (at.pct >= 100) return `${against} — just short of plan${grade}`;
  return `${against} — ${pct} of plan${grade}`;
}

/**
 * Explain a `bullet` slide: what the two numbers are, how many cleared, and where
 * each one landed against its own plan.
 *
 * KNOWN LIMIT, asserted rather than left to be found. The numbers spoken are the
 * author's RAW pills; the picture prints values normalized to one magnitude per
 * chart, so a row typed `900k` beside a `1.2M` row prints `0.9M` and is spoken
 * "nine hundred thousand". The value is never wrong, only differently scaled from
 * the label beside it. Matching the print would mean reproducing `fmtFor`'s
 * precision escalation and its whole-chart affix negotiation, which is entangled
 * with the axis and is not worth a second implementation; `toSpokenText` on what
 * the author typed is the honest floor. Flagged in the PR rather than hidden.
 */
function narrateBullet(markdown) {
  const md = withoutFences(String(markdown || ''));
  // FIRST TOKEN ONLY, for the reason `pictureDataClass` documents: `list principles
  // bullet` is a shipped deck, and membership matching would hijack it.
  if (pictureDataClass(md) !== 'bullet') return null;

  const { rows: raw, dropped, slideAmbiguous, truncated } = parseDataRows(md, fenceMarkerLines(markdown));
  if (raw.length < 2) return null; // one KPI is not this chart; `slideToSpeech` still reads it

  // `parseBulletRow` returns null for a row whose structure it refused. Those rows
  // are dropped from everything the narrator says AND from `consumed`, so the base
  // flattener reads their authored line — numbers included — exactly as it always
  // has. See the note at the refusal.
  const parsed = raw.map(parseBulletRow);
  const rows = parsed.filter(Boolean);
  const tally = bulletFacts.summarizeRows(rows);
  // Nothing to explain: no row has both a measure and a target, so there is no
  // relationship to state and the floor's plain reading is already right.
  if (!tally.scored) return null;

  // CONSUME ONLY WHAT THIS NARRATOR SPEAKS — its own row lines, plus the nested
  // lines it actually absorbed. NOT `parseDataRows`'s `consumed` set, and that
  // distinction is a measured regression rather than a style preference.
  //
  // `parseDataRows` sets `nestedIsData` when SOME row has no pills of its own but
  // does have pill-carrying children, and then copies EVERY row's children into
  // `items` and consumes all of them — correct for the floor, which speaks `items`,
  // and wrong here, because these pilots never read `items` at all. The bare-label
  // row is the DOCUMENTED nested form (`- Uptime` / `  - Actual …` / `  - Target …`),
  // so one row written that way silently deleted every authored nested line on the
  // whole slide. Measured by an independent checker over 400 generated bullet decks:
  // 299 of them lost at least one authored line the base flattener had spoken.
  //
  // This is the regression `speakLeftover` exists to prevent, arriving through the
  // SEED SET rather than through the filter.
  const consumed = new Set();
  for (let i = 0; i < raw.length; i++) if (parsed[i] != null) consumed.add(raw[i].index);
  for (const r of rows) for (const idx of r.structural) consumed.add(idx);

  const parts = [];
  const eyebrows = eyebrowLines(md, AXIS_CATALOG[pictureDataClass(md)] || null);
  for (const e of eyebrows) {
    consumed.add(e.index);
    parts.push(terminate(e.texts.filter(Boolean).join(', ')));
  }
  const h = heading(md);
  if (h) parts.push(said(h, { act: 'verdict' }));

  // THE FRAME — what the encoding means, said once, before any number. This is the
  // sentence whose absence the complaint was about.
  //
  // It carries NO COUNT, deliberately. An earlier draft opened "Seven rows, each
  // showing …" directly after a heading reading "Stress test — seven rows, one
  // runaway, one at zero", which is the narrator reciting the slide back at it.
  // The frame says what the encoding MEANS; the count belongs to the shape clause
  // below, where it is doing work.
  // GUARDED. `frameFor` returns null for an unframed component, and an unguarded
  // interpolation speaks the literal word "null" — which today's roster gate would
  // catch, but only for a component inside `PICTURE_DATA_LAYOUTS`. A future pilot on
  // a `flow` component sits outside that filter and would ship it with every gate
  // green.
  const bulletFrame = frameFor('bullet');
  if (bulletFrame) parts.push(said(terminate(openSentence(bulletFrame)), { act: 'frame' }));

  // THE SHAPE — the tally a sighted reader gets by sweeping the column of ticks,
  // unless the author already put it in the heading.
  //
  // AND ONLY WHEN NO ROW THE CHART WOULD SCORE IS MISSING FROM THIS PARSE. The
  // dangerous shape is a row `parseDataRows` drops whose label the TRANSFORM can
  // still resolve — `- \`residency\` \`1\` \`2\`` peels to an empty label here and
  // comes out as a fully scored row on the slide. "One of two cleared the plan line"
  // over a chart scoring three is the confidently-wrong-number class this work
  // exists to remove. Better to say nothing: the per-row readings below are all
  // still true, and `speakLeftover` reads the row the parser could not.
  //
  // THE TEST IS THE DROPPED ROWS, NOT THE ROW COUNT. `tally.total === drawnRowCount(md)`
  // was the first cut and it over-suppressed: a deck ending in one prose bullet —
  // "A closing note with no numbers", which the chart draws as a nameplate with no
  // bar, no tick and no verdict in its own `<desc>` — raised the drawn count by one
  // and deleted the tally from a slide where it was correct. A dropped row only
  // threatens the count if it carries a VALUE, so that is what is asked.
  const n = numberToWords(tally.scored);
  // AND NO TALLY WHERE ANY ROW'S STRUCTURE WAS UNREADABLE. A row whose nested lines
  // the scanner could not resolve may be scored by the chart and unscored here, or
  // the reverse — the count is a guess either way, and a guessed count is the whole
  // defect class this work exists to remove.
  // `raw`, NOT `rows`. `parseBulletRow` returns a NEW object and does not carry the
  // flag over, so reading it off the mapped rows was always false — the guard was
  // written, shipped, and inert, and the fuzz still showed 45 of 317 diverging until
  // this line was corrected. A guard nobody can see fail is the same defect as a
  // measurement nobody can re-derive.
  // AND NOT WHEN THE SCAN STOPPED EARLY. `truncated` is the third way this parse can
  // be incomplete, and the only one the other two cannot see: the rows past the
  // boundary are in neither `rows` nor `dropped`, so every signal here reads clean
  // over a prefix. The rows it did read are still spoken — the tally is the only
  // claim about the SET, so it is the only thing that has to go.
  // A DROPPED ROW'S AMBIGUITY IS DELIBERATELY *NOT* A WHOLE-CHART VETO, and trying it
  // was measured wrong. The row that trips a structural rule is often a bare prose
  // bullet, and the blank-then-prose rule flags one whenever a paragraph sits under
  // it — including the ordinary `- Methodology` / blank / two-space paragraph that
  // markdown-it keeps in ONE list and the chart scores completely. Vetoing on it
  // silenced a correct "two of four cleared the plan line" over a four-row chart.
  //
  // What the veto needs is not "was any row unreadable" but "might a row be MISSING",
  // and `truncated` is that question asked directly. The tab case that motivated this
  // is covered there instead: an untrustworthy content column stops the scan, which
  // sets `truncated`.
  const wholeChart = !dropped.some((r) => r.pills.some(isValuePill))
    && !slideAmbiguous
    && !truncated
    && !raw.some((r) => r.structurallyAmbiguous);
  if (wholeChart && !headingStatesTally(h, tally.cleared, tally.scored)) {
    const c = numberToWords(tally.cleared);
    parts.push(said(terminate(openSentence(
      tally.cleared === 0 ? 'none cleared its target'
        : tally.cleared === tally.scored ? `all ${n} cleared their target`
        : `${c} of ${n} cleared the plan line`,
    )), { act: 'verdict' }));
  }

  // Each row is one measure bar, numbered in reading order as the chart numbers them.
  // A row whose actual is malformed (`(5`) draws no bar, so its sentence binds to nothing.
  for (const [i, r] of rows.entries()) {
    const drawn = !(r.measureRaw != null && !isValuePill(r.measureRaw) && isValueSlot(r.measureRaw));
    parts.push(said(terminate(speakBulletRow(r)), drawn ? { act: 'compare', unit: 'measure', id: { mark: i }, label: r.label } : undefined));
  }

  const extra = speakLeftover(md, consumed);
  if (extra) parts.push(extra);
  return compose(parts);
}


// ── word-cloud ───────────────────────────────────────────────────────────────
//
// THE COMPLAINT: the cloud "has specific semantic meaning and how it should be
// read needs refinement … we are just reading it instead of explaining it and
// touching on key highlight". Measured on the shipped gallery, the floor produced
// nine flat sentences of rendering inputs — "time-to-value, five. security, four.
// onboarding, four. pricing, three. …" — and on the twenty-term stress slide,
// twenty numbers read aloud in a row.
//
// THE COMPONENT'S OWN DOCS SAY WHY THAT IS WRONG, and they are unusually direct
// about it. `word-cloud.docs.md`: "Word size encodes frequency or weight; not a
// precise data viz." · "the eye reads 'biggest' and 'second biggest' before any
// precise ratio. Reach for word-cloud when the RANK matters more than the COUNT."
// · "the silhouette and the biggest words are the read." · and under When NOT to
// use: "If the audience needs to know that 'manifest' is 1.6x 'function', the
// spiral packing actively misleads."
//
// So reciting every count was not merely dull — it read the component as the
// precise data viz its own docs say it is not, and it did that at exactly the
// sizes the component is designed for (the docs call eight to twenty items the
// working range, so a cloud is almost always past any enumeration cap).
//
// WHAT THIS SPEAKS, AND WHAT IT DELIBERATELY DOES NOT. Rank facts only: which term
// is biggest and by how much, the tiers under it, the quiet tail.
//
// NO COUNT OF TERMS, which the first cut opened on. A word cloud is the one chart
// whose picture can hold FEWER things than its source lists — the packer seats
// words on a spiral and drops what will not fit — and narration reads markdown,
// before any render. See the census note in `narrateWordCloud`.
//
// NO SHARE OF TOTAL, and the reason is a trap worth recording. "The top three
// carry half of everything said" is the line a presenter reaches for, and it is
// only true when the weights are COUNTS. The docs allow "a frequency count, a 1-5
// rating, a percentage" in the same slot, and summing ratings is meaningless — a
// narrator that divided by the total would state a proportion the slide does not
// show, on a deck it cannot tell apart from one where it would be fine. Every
// fact below survives any weighting. (`lib/core/word-cloud-facts.js` still
// computes `headShare`; a caller that KNOWS its weights are counts may use it.)

/**
 * Past this many terms, name the head and COUNT the rest rather than reading a
 * wall of words nobody can hold. The shared §5 firehose threshold
 * (`2026-07-14-mermaid-multitype-narration.md`), and note that the summary NAMES
 * the remainder as a count, so nothing is silently truncated (§7).
 *
 * A cloud sits past this more often than not — by design, since the docs call
 * eight to twenty the working range. That is the point rather than a mis-set
 * cap: the summary IS the right reading of this component, and the enumeration
 * is the special case for a small cloud.
 */
const CLOUD_ENUMERATE_CAP = 8;

/** `security and onboarding at four each` — one tier, read the way a person says a tie. */
function speakTier(tier) {
  const at = sayValue(String(tier.weight));
  const each = tier.words.length > 1 ? ' each' : '';
  return `${joinWithAnd(tier.words)} at ${at}${each}`;
}

/**
 * Explain a `word-cloud` slide: the encoding, the leader, the tiers under it, and
 * the tail — in rank language, because rank is what the picture encodes.
 */
function narrateWordCloud(markdown) {
  const md = withoutFences(String(markdown || ''));
  if (pictureDataClass(md) !== 'word-cloud') return null;

  const { rows, truncated } = parseDataRows(md, fenceMarkerLines(markdown));
  if (rows.length < 2) return null;
  // EVERY SENTENCE THIS NARRATOR SPEAKS IS A CLAIM ABOUT THE WHOLE SET — which term
  // is biggest, how far clear of the next, what the tail is — so a prefix does not
  // make it quieter, it makes it WRONG. Measured on the real render: a cloud whose
  // largest term sat past an interrupting line was announced as "alpha is the
  // biggest at nine" while the canvas drew delta at twenty in the accent color.
  // There is no partial reading worth having here; bail and let the flattener read
  // the list, which is what this narrator did for every slide before this work.
  if (truncated) return null;
  const items = rows.map((r) => ({ text: r.label, weight: parseValue(r.pills[0]) }));
  const f = cloudFacts.summarizeCloud(items);
  if (f.count < 2) return null; // nothing ranked — leave the slide to the flatten

  const parts = [];
  // CONSUME ONLY WHAT THIS NARRATOR SPEAKS — its own row lines, plus the nested
  // lines it actually absorbed. NOT `parseDataRows`'s `consumed` set, and that
  // distinction is a measured regression rather than a style preference.
  //
  // `parseDataRows` sets `nestedIsData` when SOME row has no pills of its own but
  // does have pill-carrying children, and then copies EVERY row's children into
  // `items` and consumes all of them — correct for the floor, which speaks `items`,
  // and wrong here, because these pilots never read `items` at all. The bare-label
  // row is the DOCUMENTED nested form (`- Uptime` / `  - Actual …` / `  - Target …`),
  // so one row written that way silently deleted every authored nested line on the
  // whole slide. Measured by an independent checker over 400 generated bullet decks:
  // 299 of them lost at least one authored line the base flattener had spoken.
  //
  // This is the regression `speakLeftover` exists to prevent, arriving through the
  // SEED SET rather than through the filter.
  const consumed = new Set(rows.map((r) => r.index));
  for (const e of eyebrowLines(md, AXIS_CATALOG[pictureDataClass(md)] || null)) {
    consumed.add(e.index);
    parts.push(terminate(e.texts.filter(Boolean).join(', ')));
  }
  const h = heading(md);
  if (h) parts.push(said(h, { act: 'verdict' }));

  // THE FRAME, AND NO CENSUS WITH IT. "Sized by how often each came up" is what the
  // slide itself claims — the key in the right rail reads `size = frequency` and the
  // SVG `<desc>` opens "Sized by frequency" — so the voice and the picture say the
  // same thing. A weight that is really a rating is the author's to label; narration
  // follows the slide rather than second-guessing it.
  //
  // THIS SENTENCE USED TO OPEN ON A COUNT — "Thirteen terms, sized by …" — AND THE
  // COUNT IS THE ONE FACT ABOUT THIS COMPONENT NARRATION CANNOT GET RIGHT.
  //
  // Narration runs on MARKDOWN, before any render: every caller in the tree hands
  // `narrateChart` a slide's source, and there is no path that hands it the drawn
  // artifact. The word cloud is the one chart whose picture holds fewer things than
  // its source lists. `packCloud` seats words on a spiral and RETURNS ONLY THE ONES
  // THAT FIT; `packPortraitLadder` then keeps the rung that seats the most, and its
  // own docblock is blunt that a word it cannot seat is "dropped, and dropped harder
  // than anything else in the family" — the name never reaches `data-label`, a
  // speaker note, or the `<desc>`. So the count in the source and the count on the
  // canvas come apart, and `data-count` is the truth.
  //
  // MEASURED ON THE SHIPPED CORPUS, not argued, and the script is committed as
  // `tools/measure-word-cloud-drop.mjs` so the NAME is re-derivable and not just the
  // count: 2 of 34 slides draw fewer words than they list — both of them
  // `examples/seq-ramp-canvas-aware.md`, which lists thirteen terms and draws twelve
  // (`leverage` is the one the packer cannot seat). Those two slides narrated
  // "Thirteen terms" over a picture showing twelve, in a shipped example deck.
  //
  // The fix is not a better count. There ISN'T a better count: the drop depends on
  // glyph widths, the spiral, the canvas box and the rung the ladder settles on, none
  // of which exist until the transform runs. So the census goes, and the SCALE a
  // listener actually needs survives in the sentences that follow — which are claims
  // about the RANKING narration read, not about the canvas. Under the cap the tiers
  // name every term; past it, "eighteen more follow, down to watermark at five" gives
  // the size and says plainly that it is summarizing.
  //
  // AND REMOVING THE CENSUS DID NOT REMOVE THE EXPOSURE — saying it had would be the
  // same mistake in a smaller costume. The clauses below name the leader, the runner-up
  // and the smallest term, and under the cap they name every term, so a word the packer
  // cannot seat can still be SPOKEN over a picture that does not draw it. There is no
  // fix from this side: the drop does not exist until the transform runs. What there is
  // is a measurement — `tools/measure-word-cloud-drop.mjs` reports it as a second
  // number, 0 of 34 slides today, and on the two that lose a word `leverage` sits past
  // the cap and is neither the leader nor the tail. A measurement, not a property.
  //
  // The under-counts this line was fixed for twice (a non-finite weight sized to the
  // middle of the scale rather than dropped; a bullet whose whole label sits in a code
  // span) are not thereby un-fixed — the guards moved to the property that was worth
  // having all along, which is that every such word is NAMED. See the CHECKER 6 and
  // CHECKER2 arms in `test/unit/core/chart-narration-explain.test.js`.
  const frame = frameFor('word-cloud');
  if (frame) parts.push(said(terminate(openSentence(frame)), { act: 'frame' }));

  // THE SHAPE — the biggest word and how clear of the next it is, which is the
  // read the docs say the eye takes first.
  //
  // `spoken` tracks which tiers this clause has already named, so the enumeration
  // below starts where it left off. Without it every cloud said the runner-up
  // twice — "Component is the biggest at five, one clear of manifest at four. Then
  // manifest at four; …" — and past the cap the head clause re-listed the very
  // words the shape clause had just read out.
  let spoken = 0;
  if (f.soleLeader && f.secondTier) {
    parts.push(said(terminate(openSentence(
      `${f.leader} is the biggest at ${sayValue(String(f.leaderWeight))}, ` +
      `${sayValue(String(f.leadMargin))} clear of ${speakTier(f.secondTier)}`,
    )), { act: 'peak', unit: 'word', id: { word: f.leader }, value: f.leaderWeight, label: f.leader }));
    spoken = 2;
  } else if (f.soleLeader) {
    parts.push(said(terminate(openSentence(
      `${f.leader} is the biggest at ${sayValue(String(f.leaderWeight))}`,
    )), { act: 'peak', unit: 'word', id: { word: f.leader }, value: f.leaderWeight, label: f.leader }));
    spoken = 1;
  } else if (f.topTier) {
    // A TIE AT THE TOP IS NOT A LEADER. The picture shows equals; naming one of
    // them would pick arbitrarily, and `focal`'s whole claim is that ONE term
    // dominates — a tied cloud is telling the author something.
    //
    // THE WORDS OPEN THE SENTENCE. "Two terms tie at the top: component and manifest …" put
    // the count first, so the sentence was about no word and the Present Guide, which points
    // at the mark whose name LEADS a cue, had nothing to land on. Naming them first says the
    // same thing and gives the pointer the first of the tied words.
    parts.push(said(terminate(openSentence(
      `${joinWithAnd(f.topTier.words)} tie at the top, at ${sayValue(String(f.topTier.weight))} each`,
    )), { act: 'peak', unit: 'word', id: { word: f.topTier.words[0] }, value: f.topTier.weight, label: f.topTier.words[0] }));
    spoken = 1;
  }
  const rest = f.tiers.slice(spoken);
  if (f.count <= CLOUD_ENUMERATE_CAP) {
    // A SMALL CLOUD, read tier by tier — the tie grouping is the whole gain over
    // the flat list ("security and onboarding at four each", not two sentences).
    if (rest.length) parts.push(terminate(openSentence(`then ${rest.map(speakTier).join('; ')}`)));
  } else if (rest.length) {
    // PAST THE CAP, the remainder is NAMED AS A REMAINDER rather than dropped, so
    // nothing is silently truncated (§7), and the tail's weight is said, because
    // "the rest are mentioned once" is a real fact about the silhouette the eye
    // reads straight off the picture.
    //
    // NOT "eighteen more follow", AND THAT IS THE SAME FIX AS THE CENSUS ABOVE.
    // `f.count` counts the words the SOURCE lists; the canvas may hold fewer, and on
    // `examples/seq-ramp-canvas-aware.md` it does. Removing the opening census and
    // keeping a second count of the same list would have been the worse of both
    // worlds — one checkable-and-wrong number deleted, its twin left in place four
    // sentences later, and the rule for which counts are allowed impossible to state.
    // §5's summarize rule lists `count` among the faithful facts, and `faithful` is
    // the operative word: a count is faithful where the summary's source IS the
    // picture, and for this one component it is not.
    const tailTier = rest[rest.length - 1];
    const tail = tailTier ? `, down to ${speakTier(tailTier)}` : '';
    parts.push(terminate(openSentence(`the rest follow${tail}`)));
  }

  // A weight the packer could not read is sized to the MIDDLE of the scale rather
  // than erroring — the docs call that silence "the actual hazard". Narration does
  // not price such a word, but it does not drop it either.
  if (f.unweighted.length) {
    parts.push(terminate(openSentence(
      `${joinWithAnd(f.unweighted)} ${f.unweighted.length === 1 ? 'carries' : 'carry'} no readable weight`,
    )));
  }

  const extra = speakLeftover(md, consumed);
  if (extra) parts.push(extra);
  return compose(parts);
}

/** One entry per narrator; the next component is a small addition here. */
// ── The FLOW charts: progress · timeline-list · kanban · gantt ───────────────
//
// THE DEFECT THESE ANSWER, measured on the real export (`--captions`) on 2026-09-24:
// all four narrated their HEADING and nothing else. "Progress bars race toward their
// targets." — then silence over five bars, five percents and five statuses. The same
// was true in live Present once its projection loaded, because it is the same walker.
//
// The roster comment above says `figure: "flow"` was left out on purpose because a flow
// chart's data "is in the DOM and reachable", and that the low scores were "a different
// root cause in the walker". The root cause is real and it is this: `speakGeneric`
// collects `p, ul, ol, dl, blockquote, table, …` and three of these components render
// nothing BUT `<div>`s, while `gantt` renders an `<svg>` the walker skips on purpose.
// So the walker had nothing to read, and teaching it to read `div` soup would read
// every layout wrapper on every slide. A narrator per component is the family's own
// answer to "the data is not in a block the walker reads", and it is what every SVG
// chart already has.
//
// EACH ONE READS THE SAME TOKENS ITS TRANSFORM DOES, and the rules are the transform's,
// not a paraphrase: the status fold is `chart-status.js` (the module the kernels import),
// kanban's size codes are `kanban-sizes.js` (the table the transform reads), gantt's time
// tokens are `gantt-time.js` (the parser the transform calls), and gantt's classification
// order mirrors `buildGanttChart`'s loop line for line. `test/unit/components/chart-a11y-contract.test.js`
// renders every gallery slide and holds the narration to the `data-label`s the transform
// stamped — each must be said, and must lead a sentence — so a drift between the voice and
// the picture goes red rather than out; `test/unit/core/flow-chart-narration.test.js` pins
// what each narrator says, token by token.
//
// EVERY SENTENCE LEADS WITH THE NAME OF THE THING IT IS ABOUT, because that is how the
// Present Guide finds it: its mark tier requires the element's `data-label` to lead the
// cue as whole words (docs/src/components/studio/present-guide.ts `findMarkTarget`), and
// each transform now stamps that label on the row, card, column or milestone it draws.

/** The first token of the slide's `_class:` — the component, never a modifier. */
function slideComponent(md) {
  const cls = spotClassValue(md);
  return cls !== null ? cls.trim().split(/\s+/)[0] : null;
}

// `firstListTree` and `trailingPills` live in `./first-list-tree` (imported above), shared
// with hub-spoke's linter so both read a slide's list one way (HARD RULE #1).

/** Every node's text under `nodes`, depth first, flattened for speech the way every other detail
 *  is (`slideToSpeech`: markup and emphasis off) — a detail sublist read as sentences. */
function treeTexts(nodes) {
  const out = [];
  for (const n of nodes || []) {
    const t = cleanLabel(slideToSpeech(n.text, literalOpts()).replace(/[.!?]+$/, ''));
    if (t) out.push(t);
    out.push(...treeTexts(n.children));
  }
  return out;
}

/**
 * Split what a flow narrator did not speak into the prose that sits BEFORE its list (a
 * subtitle or lede — said after the heading, where the slide shows it) and whatever
 * comes after (said last). `speakLeftover` appends everything at the end, which is the
 * right trade-off for a narrator that cannot know where a line sat; this one knows
 * exactly where its list starts, so the subtitle keeps its authored place.
 */
function leftoverAround(md, consumed, firstListLine) {
  const lines = md.split('\n');
  const before = new Set(consumed);
  const after = new Set(consumed);
  for (let i = 0; i < lines.length; i++) {
    if (firstListLine != null && i >= firstListLine) before.add(i);
    else after.add(i);
  }
  return { lead: speakLeftover(md, before), tail: speakLeftover(md, after) };
}

/** Assemble a flow narration: eyebrow, heading, lede, frame, body, tail. */
function composeFlow(md, { eyebrow = [], consumed, firstLine, frameName, body }) {
  const eyebrowIdx = new Set(eyebrow.map((e) => e.index));
  const all = new Set([...consumed, ...eyebrowIdx]);
  const { lead, tail } = leftoverAround(md, all, firstLine);
  const parts = [];
  for (const e of eyebrow) if (e.spoken) parts.push(terminate(e.spoken));
  const h = heading(md);
  if (h) parts.push(said(h, { act: 'verdict' }));
  if (lead) parts.push(lead);
  const declared = frameFor(frameName);
  if (declared) parts.push(said(terminate(openSentence(declared)), { act: 'frame' }));
  // A bound body sentence keeps its binding through the terminator.
  parts.push(...body.map((b) => (b instanceof Said ? said(terminate(String(b)), b.ref) : terminate(b))).filter(Boolean));
  if (tail) parts.push(tail);
  return compose(parts);
}

/** Every pill-only line before the heading, spoken as the caption it renders as. */
function plainEyebrows(md) {
  return eyebrowLines(md, null).map((e) => ({ index: e.index, spoken: e.texts.filter(Boolean).join(', ') }));
}

// ── progress ─────────────────────────────────────────────────────────────────
//
// `- Signal Intake `92%` `on-track`` → "Signal Intake, ninety-two percent, on track."
// Percent first, status second — the transform's order, which its docs call a genuine
// break when reversed. A nested bullet is the row's note, said right after its row.
function narrateProgress(markdown) {
  const md = withoutFences(String(markdown || ''));
  if (slideComponent(md) !== 'progress') return null;
  const { roots, consumed } = listTreeOf(md);
  if (!roots.length) return null;
  const body = [];
  for (const row of roots) {
    // A row written as one record reads through the row schema, the transform's reader; an old-form row reads its trailing spans.
    const record = claimedRecord(row.line, row.text);
    const { lead, pills } = record ? { lead: record.lead, pills: [record.fields.value, record.fields.status].filter(Boolean) } : trailingPills(row.text);
    const label = cleanLabel(lead);
    const pct = pills[0] ? sayValue(pills[0]) : '';
    const status = pills[1] ? spokenStatus(pills[1]) : '';
    const ref = { act: 'visit', unit: 'row', id: { row: label }, value: pills[0] ? parseValue(pills[0]) : undefined, label };
    body.push(said([label, pct, status].filter(Boolean).join(', '), ref));
    // The row's note: the record's own, then every nested item, which the transform paints together in one note.
    if (record?.fields.note) body.push(said(record.fields.note.replace(/\s+/g, ' ').trim(), { ...ref, act: 'note' })); // plain text, said as written
    for (const n of row.children) body.push(said(cleanLabel(n.text), { ...ref, act: 'note' }));
  }
  return composeFlow(md, { eyebrow: plainEyebrows(md), consumed, firstLine: roots[0].line, frameName: 'progress', body });
}

// ── timeline-list ────────────────────────────────────────────────────────────
//
// `1. `Q2` The second, marked `decision`` + `- A tag names…` →
// "Q2: The second, marked, a decision point. A tag names the milestone's kind."
// The date LEADS, as it does on the spine; it is the event's anchor and its name.
function narrateTimelineList(markdown) {
  const md = withoutFences(String(markdown || ''));
  if (slideComponent(md) !== 'timeline-list') return null;
  const { roots, consumed } = listTreeOf(md);
  if (!roots.length) return null;
  const body = [];
  for (const [index, ev] of roots.entries()) {
    let text = ev.text;
    const lead = text.match(/^`([^`]+)`\s*/);
    const date = lead ? lead[1].trim() : '';
    if (lead) text = text.slice(lead[0].length);
    const { lead: titleRaw, pills } = trailingPills(text);
    const title = cleanLabel(titleRaw);
    const status = pills[0] ? spokenStatus(pills[0]) : '';
    const spoken = [title, status].filter(Boolean).join(', ');
    // The event is addressed by its place in the list: the rendered item's `data-label` holds its
    // date pill, which two events can share.
    const ref = { act: 'visit', unit: 'event', id: { nth: index + 1 }, label: title || date };
    body.push(said(date ? (spoken ? `${date}: ${spoken}` : date) : spoken, ref));
    for (const b of ev.children) body.push(said(cleanLabel(b.text), { ...ref, act: 'note' }));
  }
  return composeFlow(md, { eyebrow: plainEyebrows(md), consumed, firstLine: roots[0].line, frameName: 'timeline-list', body });
}

// ── kanban ───────────────────────────────────────────────────────────────────
//
// A column sentence, then one sentence per card: "In progress, two cards. The active
// limit, size medium, platform, at risk." The column sentence is what makes the board
// legible by ear — a sighted reader counts a lane's cards at a glance, a listener
// cannot until told. The size codes are `lib/core/kanban-sizes.js`, the table the transform
// reads, and a code that is not a size stays in the title, as it does on the card.

function narrateKanban(markdown) {
  const md = withoutFences(String(markdown || ''));
  if (slideComponent(md) !== 'kanban') return null;
  const { roots, consumed } = listTreeOf(md);
  if (!roots.length) return null;
  const body = [];
  for (const col of roots) {
    const name = cleanLabel(col.text);
    const n = col.children.length;
    body.push(said(`${name}, ${n ? `${numberToWords(n)} ${n === 1 ? 'card' : 'cards'}` : 'no cards'}`, { act: 'enter', unit: 'column', id: { column: name }, value: n, label: name }));
    for (const card of col.children) {
      let title = card.text;
      let size = '';
      const sm = title.match(/^([\s\S]*?)\s*`([^`]+)`\s*$/);
      if (sm && spokenKanbanSize(sm[2])) {
        size = spokenKanbanSize(sm[2]);
        title = sm[1];
      }
      const bits = [cleanLabel(title)];
      if (size) bits.push(`size ${size}`);
      const meta = card.children[0];
      if (meta) {
        const mm = meta.text.match(/^([\s\S]*?)\s*`([^`]+)`\s*$/);
        if (mm && chartStatus(mm[2])) {
          if (cleanLabel(mm[1])) bits.push(cleanLabel(mm[1]));
          bits.push(spokenStatus(mm[2]));
        } else if (cleanLabel(meta.text)) bits.push(cleanLabel(meta.text));
      }
      const ref = { act: 'visit', unit: 'card', id: { card: cleanLabel(title) }, label: cleanLabel(title) };
      body.push(said(bits.join(', '), ref));
      if (card.children[1]) body.push(said(cleanLabel(card.children[1].text), { ...ref, act: 'note' }));
    }
  }
  return composeFlow(md, { eyebrow: plainEyebrows(md), consumed, firstLine: roots[0].line, frameName: 'kanban', body });
}

// ── gantt ────────────────────────────────────────────────────────────────────
//
// "The plan runs from 2026 Q1 to 2026 Q4, and today is Q3." — then a sentence per lane
// and per task: "Framework, three tasks. Signal taxonomy, Q1 to Q2, done. Scoring model
// v2, Q2 to Q3, live, after Signal taxonomy." A milestone is said as one: "GA, a
// milestone at Q4, after Org-wide rollout." A task's detail bullet (the reveal
// popover's text) is said after its task, as the speaker note carries it.
//
// The classification is `buildGanttChart`'s pass-1 loop: `after=` is a dependency,
// `milestone` a flag, a CHART_STATUS word the status, and a token with `..` or a parseable time
// point the span — through `lib/core/gantt-time.js`, the parser the transform itself calls. A
// span whose ends do not parse is drawn as a full-width "unscheduled" placeholder, so it is
// said as one.
const saySpan = (tok) => tok.split('..').map((p) => p.trim()).join(' to ');

function ganttWindow(md) {
  // The bracketed axis — `[{Timeline, 2026 Q1..2026 Q4, Q3}]` — is ONE span on its own
  // line before the heading; the transform lifts it the same way.
  const headingIdx = md.search(/^#{1,6}\s/m);
  const pre = headingIdx >= 0 ? md.slice(0, headingIdx) : '';
  const lines = md.split('\n');
  for (let i = 0; i < pre.split('\n').length; i++) {
    const t = lines[i].trim();
    const m = t.match(/^`?(\[\{[\s\S]*\}\])`?$/);
    if (!m) continue;
    const members = parseBracketList(m[1], { maxParts: 3 });
    if (!members?.length) continue;
    const { window, today } = readTimeAxisMember(members[0]);
    return { index: i, window, today };
  }
  // The retired eyebrow form (`` `Q1..Q4` `today Q3` ``) names no window any more: the chart
  // draws none from it, so the narrator says none (Segno phase 2, row 11).
  return null;
}

function narrateGantt(markdown) {
  const md = withoutFences(String(markdown || ''));
  if (slideComponent(md) !== 'gantt') return null;
  const { roots, consumed } = listTreeOf(md);
  if (!roots.length) return null;
  const win = ganttWindow(md);
  const eyebrow = plainEyebrows(md).filter((e) => !win || e.index !== win.index);
  if (win) {
    // Two sentences, not one: spoken, "from two thousand twenty-six first quarter to two thousand
    // twenty-six fourth quarter, and today is third quarter" ran eight seconds on the Studio's
    // voice (measured with Kokoro, af_heart), the longest cue on the slide.
    const clauses = [];
    if (win.window) clauses.push(`The plan runs from ${saySpan(win.window)}.`);
    if (win.today) clauses.push(`Today is ${win.today}.`);
    eyebrow.push({ index: win.index, spoken: clauses.join(' ') });
  }
  const body = [];
  let mark = 0;
  for (const lane of roots) {
    const name = cleanLabel(lane.text);
    const n = lane.children.length;
    body.push(said(n ? `${name}, ${numberToWords(n)} ${n === 1 ? 'task' : 'tasks'}` : name, { act: 'enter', unit: 'lane', id: { lane: name }, value: n, label: name }));
    for (const task of lane.children) {
      const { lead, pills } = trailingPills(task.text);
      let span = '';
      let status = '';
      let milestone = false;
      const after = [];
      for (const p of pills) {
        // The transform's reader, lib/core/gantt-pill.js — one answer for both.
        const pill = readGanttPill(p);
        if (!pill) continue;
        if (pill.kind === 'after') { after.push(...pill.deps); continue; }
        if (pill.kind === 'milestone') { milestone = true; continue; }
        if (pill.kind === 'status') { status = pill.status; continue; }
        if (pill.text.includes('..') || parseTimePoint(pill.text)) span = pill.text;
      }
      // VALID as the transform decides it: every end of the span parses.
      const sp = parseSpanToken(span);
      const ends = sp.pointRaw != null ? [sp.pointRaw] : [sp.startRaw, sp.endRaw];
      if (span && !ends.every((e) => parseTimePoint(e))) span = '';
      const isPoint = span && !span.includes('..');
      const bits = [cleanLabel(lead)];
      // A diamond is drawn for a `milestone` flag OR any single point — the
      // transform's `isMilestone` — so both are said as one.
      if (span && (milestone || isPoint)) bits.push(isPoint ? `a milestone at ${span}` : `a milestone over ${saySpan(span)}`);
      else if (span) bits.push(isPoint ? `at ${span}` : saySpan(span));
      else bits.push('not yet scheduled');
      if (status) bits.push(spokenStatus(status));
      for (const a of after) if (a) bits.push(`after ${a}`);
      // The chart numbers its bars and diamonds across every lane (`data-mark`) in this order.
      const ref = { act: 'visit', unit: 'task', id: { mark: mark++ }, label: cleanLabel(lead) };
      body.push(said(bits.join(', '), ref));
      // Detail bullets, one level deeper: the popover text, said after its task.
      for (const d of task.children) body.push(said(cleanLabel(d.text), { ...ref, act: 'note' }));
    }
  }
  return composeFlow(md, { eyebrow, consumed, firstLine: roots[0].line, frameName: 'gantt', body });
}

// ── keyed words ─────────────────────────────────────────────────────────────
//
// A component's key words — journey's mood poles, matrix-grid's cell shapes, roadmap's statuses —
// are the manifest's defaults (`labelSet`) with the author's renames merged over them, BY KEY, as
// the transform merges them for the legend it draws. The author writes the renames as one inline
// label set on its own line (`` `[{1, Friction}, {5, Flow}]` ``); that line is consumed here, so
// it is not also read aloud as brackets.
function keyedWords(md, cls, consumed) {
  const set = labelSetFor(cls);
  const words = new Map((set?.members || []).map((m) => [String(m.key).trim(), m.label]));
  md.split('\n').forEach((line, i) => {
    const m = line.match(/^[ \t]*`([^`\n]+)`[ \t]*$/);
    const authored = m ? parseInlineSet(m[1]) : null;
    // Known keys merge and unknown ones drop, as the transform merges them into its legend; a
    // line naming no key this component has is not its key, and is left to be read.
    const known = (authored || []).filter((a) => words.has(a.key));
    if (!known.length) return;
    for (const a of known) words.set(a.key, a.label);
    consumed.add(i);
  });
  return words;
}

/** A markdown table as authored text: the header cells, the body rows, and the lines it spans. */
function authoredTable(md) {
  const lines = md.split('\n');
  const cells = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
  for (let i = 0; i < lines.length - 1; i++) {
    if (!/\|/.test(lines[i]) || !/^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(lines[i + 1]) || !/-/.test(lines[i + 1])) continue;
    const header = cells(lines[i]);
    const span = new Set([i, i + 1]);
    const rows = [];
    let j = i + 2;
    for (; j < lines.length && /\|/.test(lines[j]); j++) {
      span.add(j);
      const r = cells(lines[j]).slice(0, header.length);
      while (r.length < header.length) r.push('');
      rows.push(r);
    }
    return { header, rows, span, first: i, last: j - 1 };
  }
  return null;
}

/** `[x] Senior` → { marker: 'x', text: 'Senior' }; a cell with no marker has marker null. */
function markedCell(raw) {
  const m = readMarkedCell(raw);
  return m ? { marker: m.marker, text: cleanLabel(m.rest) } : { marker: null, text: cleanLabel(raw) };
}

// ── journey ──────────────────────────────────────────────────────────────────
//
// "Evaluate: Read case study, prospect, five out of five; Book demo, prospect, four out of five;
// …" was a listener's complaint in full: fast, and no telling what "prospect" or "five out of
// five" meant. Now the scale is said once with its words ("from one, pain, to five, delight"), a
// stage says how many steps it holds, each step is its own sentence naming who does it, and the
// reading ends on the low and high points — the emotional contour the chart exists to show.
function narrateJourneyMood(markdown) {
  const md = withoutFences(String(markdown || ''));
  if (!hasClassToken(md, 'journey') || hasClassToken(md, 'weighted')) return null;
  const { sections, consumed } = parseJourneySections(md);
  const allTasks = sections.flatMap((s) => s.tasks);
  if (allTasks.length === 0) return null;
  // Nothing to add over the generic read when not one task carries a mood or an actor.
  if (!allTasks.some((t) => t.mood !== null || t.actors.length)) return null;
  const words = keyedWords(md, 'journey', consumed);
  const low = words.get('1') || 'worst';
  const high = words.get('5') || 'best';
  const eyebrow = eyebrowBeforeHeading(md);
  const body = [];
  if (allTasks.some((t) => t.mood !== null)) body.push(said(`Each step is scored for how it feels, from one, ${low.toLowerCase()}, to five, ${high.toLowerCase()}`, { act: 'frame' }));
  for (const [si, s] of sections.entries()) {
    const n = s.tasks.length;
    body.push(said(`${s.name}, ${numberToWords(n)} ${n === 1 ? 'step' : 'steps'}`, { act: 'enter', unit: 'section', id: { section: s.name, si }, label: s.name }));
    for (const t of s.tasks) {
      // A role in lower case ("prospect") takes an article; a name ("Ada") does not.
      const by = t.actors.length ? `, by ${/^[a-z]/.test(t.actors[0]) ? 'the ' : ''}${joinWithAnd(t.actors)},` : '';
      const ref = { act: 'visit', unit: 'task', id: { task: t.label }, value: t.mood ?? undefined, label: t.label };
      // "out of five" every time, not a bare number: the scale sentence is several cues back.
      body.push(said(t.mood !== null ? `${t.label}${by} scores ${numberToWords(t.mood)} out of five` : `${t.label}${by.replace(/,$/, '')}`, ref));
      // A per-task detail sublist, said right after its own task rather than in the tail.
      const detail = speakItemDetail(md, t.line, consumed);
      if (detail) body.push(said(detail, { ...ref, act: 'note' }));
    }
  }
  const scored = allTasks.filter((t) => t.mood !== null);
  if (scored.length > 1) {
    const moods = scored.map((t) => t.mood);
    const max = Math.max(...moods);
    const min = Math.min(...moods);
    if (max !== min) {
      const point = (v, what) => {
        const at = scored.filter((t) => t.mood === v).map((t) => t.label);
        // A tie names several tasks; the binding points at the first, where the eye starts.
        return said(`The ${what} ${at.length > 1 ? 'points are' : 'point is'} ${joinWithAnd(at)}, at ${numberToWords(v)} out of five`, { act: 'peak', unit: 'task', id: { task: at[0] }, value: v, label: at[0] });
      };
      body.push(point(min, 'low'), point(max, 'high'));
    }
  }
  const firstLine = md.split('\n').findIndex((l) => isTopLevelBullet(l));
  return composeFlow(md, {
    eyebrow: eyebrow ? [{ index: eyebrow.index, spoken: eyebrow.text }] : [],
    consumed,
    firstLine: firstLine >= 0 ? firstLine : null,
    frameName: 'journey',
    body,
  });
}

// ── matrix-grid ──────────────────────────────────────────────────────────────
//
// The table walker read it cell by cell — "Create — Self: not applicable; Team: reachable; Org:
// reachable; Field: Distinguished." — six rows of it, with the key's two words read again at the
// end, alone. A listener heard a grid of placeholders and could not tell why. What the chart
// SAYS is one position per row and where it can reach, so that is what is read, from the bottom
// row up (the ladder climbs): "Junior sits at Remember and Self. Junior: Team is reachable."
function narrateMatrixGrid(markdown) {
  const md = withoutFences(String(markdown || ''));
  if (slideComponent(md) !== 'matrix-grid') return null;
  const table = authoredTable(md);
  if (!table || table.rows.length < 1 || table.header.length < 2) return null;
  const consumed = new Set(table.span);
  const words = keyedWords(md, 'matrix-grid', consumed);
  const reach = words.get('[-]') || 'reachable';
  const none = words.get('[ ]') || 'not applicable';
  // The axis names: one bracketed list ABOVE the table (a list below it is the key, above).
  let axes = null;
  md.split('\n').forEach((line, i) => {
    if (axes || i >= table.first) return;
    const m = line.match(/^[ \t]*`([^`\n]+)`[ \t]*$/);
    const list = m ? parseBracketList(m[1]) : null;
    if (list && list.length === 2 && !parseInlineSet(m[1])) {
      axes = { cols: cleanLabel(list[0]), rows: cleanLabel(list[1]) };
      consumed.add(i);
    }
  });
  const cols = table.header.slice(1).map(cleanLabel);
  const rowNames = table.rows.map((r) => cleanLabel(r[0]));
  const body = [];
  const bottom = rowNames[rowNames.length - 1];
  const top = rowNames[0];
  body.push(said(axes ? `${axes.cols} runs across, from ${cols[0]} to ${cols[cols.length - 1]}` : `The columns run from ${cols[0]} to ${cols[cols.length - 1]}`, { act: 'frame' }));
  body.push(said(axes ? `${axes.rows} runs up, from ${bottom} to ${top}` : `The rows run up, from ${bottom} to ${top}`, { act: 'frame' }));
  let anyNone = false;
  // matrix-grid's OWN markers — `[x]`, `[-]`, `[ ]` (`matrix-grid-cells.js` parseCell). Any other
  // cell, `[!] Blocked` included, is drawn as the literal text it is, so it is said as text.
  // A cell's words without the one-character bracket it may lead with (`[!] Blocked`).
  const unbracket = (t) => { const b = leadingBracketPrefix(t); return b ? t.slice(b.length) : t; };
  // A cell is read as the renderer reads it (`parseCell`), so narration says a marker exactly
  // where one is drawn. Only a filled cell keeps its words; text after `[-]` or `[ ]` is not drawn.
  const GRID_MARK = Object.fromEntries(Object.entries(GRID_SHAPES).map(([mark, shape]) => [shape, mark]));
  const gridCell = (raw) => {
    const c = parseCell(raw);
    return c ? { marker: GRID_MARK[c.shape], text: cleanLabel(c.label) } : { marker: null, text: cleanLabel(raw) };
  };
  // The grid renders as the authored table, so a row is its `tr` and a cell its `td`, counted
  // 1-based as `:nth-child` counts them (the first `td` is the row's name).
  for (const [ri, r] of [...table.rows.entries()].reverse()) {
    const name = cleanLabel(r[0]);
    const rowRef = { act: 'visit', unit: 'row', id: { tr: ri + 1 }, label: name };
    const cellRef = (i, act = 'visit') => ({ act, unit: 'cell', id: { tr: ri + 1, td: i + 2 }, label: unbracket(cells[i].text) || undefined });
    const cells = r.slice(1).map(gridCell);
    const placed = cells.map((c, i) => (c.marker === 'x' ? i : -1)).filter((i) => i >= 0);
    const reachable = cells.map((c, i) => (c.marker === '-' ? cols[i] : null)).filter(Boolean);
    if (cells.some((c) => c.marker === ' ')) anyNone = true;
    const first = placed.length ? cells[placed[0]] : null;
    const who = first?.text || name;
    // One position per row is the documented read; a second `[x]` is drawn, so it is said.
    for (const i of placed) body.push(said(cells[i].text ? `${cells[i].text} sits at ${name} and ${cols[i]}` : `${name} sits at ${cols[i]}`, cellRef(i)));
    if (!placed.length) body.push(said(`${name} has no position`, rowRef));
    if (reachable.length) body.push(said(`${who}: ${joinWithAnd(reachable)} ${reachable.length > 1 ? 'are' : 'is'} ${reach}`, { ...rowRef, act: 'note' }));
    // Said without a bracketed marker it may lead with: `[!]` is drawn, but it is not a word.
    for (const [i, c] of cells.entries()) {
      const words = unbracket(c.text);
      if (!c.marker && words) body.push(said(`${name} at ${cols[i]}: ${words}`, cellRef(i, 'note')));
    }
  }
  if (anyNone) body.push(`The other cells are ${none}`);
  return composeFlow(md, { eyebrow: [], consumed, firstLine: table.first, frameName: 'matrix-grid', body });
}

// ── roadmap horizons ─────────────────────────────────────────────────────────
//
// The card walker read the horizon head as its three spans run together ("Phase 01 Horizon 1
// Now."), then "Signal Intake, Shipped: Connector v1." per row, then the key's four words alone
// at the end. Now a horizon is announced by its name and its time, and each bet is a sentence
// that opens with the bet and says its status as a verb: "Connector v1 has shipped, in Signal
// Intake." The generated "Phase 01" eyebrow is dropped — it numbers what "Horizon 1" already
// numbers. The key is not read: every status it names has already been said where it applies.
const HORIZON_STATUS_VERB = {
  Shipped: 'has shipped', 'In flight': 'is in flight', Missed: 'was missed', Uncertain: 'is uncertain', Planned: 'is planned', 'Out of scope': 'is out of scope',
};
function narrateRoadmapHorizons(markdown) {
  const md = withoutFences(String(markdown || ''));
  if (slideComponent(md) !== 'roadmap' || !hasClassToken(md, 'horizons')) return null;
  const table = authoredTable(md);
  if (!table || table.header.length < 2 || !table.rows.length) return null;
  const consumed = new Set(table.span);
  const words = keyedWords(md, 'roadmap', consumed);
  const defaults = new Map((labelSetFor('roadmap')?.members || []).map((m) => [String(m.key).trim(), m.label]));
  const status = (marker) => {
    const key = `[${marker}]`;
    const word = words.get(key);
    // The default word has a verb; a renamed one is said as the author wrote it.
    return word === defaults.get(key) && HORIZON_STATUS_VERB[word] ? HORIZON_STATUS_VERB[word] : `is ${String(word || '').toLowerCase()}`;
  };
  const body = [];
  table.header.slice(1).forEach((raw, c) => {
    const { lead, pills } = trailingPills(raw);
    const title = cleanLabel(lead);
    // A horizon is its card, found by its position (1-based, as `:nth-child` counts).
    // A header pill is the plugin's `{Now}`: it says its text, not its braces (speakableSpans).
    body.push(said(pills.length ? `${title}: ${cleanLabel(speakableSpans(pills.map((x) => `\`${x}\``).join(' ')))}` : title, { act: 'enter', unit: 'horizon', id: { horizon: title }, label: title }));
    for (const r of table.rows) {
      const cell = markedCell(r[c + 1] || '');
      if (!cell.text) continue;
      const stream = cleanLabel(r[0]);
      const ref = { act: 'visit', unit: 'bet', id: { bet: cell.text }, label: cell.text };
      body.push(said(cell.marker ? `${cell.text} ${status(cell.marker)}, in ${stream}` : `${cell.text}, in ${stream}`, ref));
    }
  });
  const eyebrow = eyebrowBeforeHeading(md);
  return composeFlow(md, {
    eyebrow: eyebrow ? [{ index: eyebrow.index, spoken: eyebrow.text }] : [],
    consumed,
    firstLine: table.first,
    frameName: null,
    body,
  });
}

// ── hub-spoke ────────────────────────────────────────────────────────────────
//
// "Program office connects to six spokes. Customer onboarding. Core platform migration,
// at risk. …" — the hub first, then one sentence per DRAWN spoke, each opening with the
// spoke's name so the Guide can point at the disc. A spoke says its value, its status,
// its group and its direction (a per-spoke `flow:` pill, or the slide's `flow-*` class);
// a flat spoke's detail bullets follow it, and a tiered branch is followed by its leaves.
// Past the drawing cap (12 spokes, 6 branches, 18 leaves) nothing is said, because
// nothing is drawn: the model slices before it is read, for the voice as for the kernel.
const HUB_SPOKE_FLOW = { out: 'flowing out', in: 'flowing in', both: 'flowing both ways' };
const HUB_SPOKE_CLASS_FLOW = { out: 'Flow runs out from the hub', in: 'Flow runs in to the hub', both: 'Flow runs both ways' };

function narrateHubSpoke(markdown) {
  const md = withoutFences(String(markdown || ''));
  if (slideComponent(md) !== 'hub-spoke') return null;
  const tokens = (spotClassValue(md) ?? '').split(/\s+/).filter(Boolean);
  // The model's own reading of the list — the same one the linter makes — so a name
  // the voice says is the name the linter quotes and the kernel stamps as data-label.
  const { tree, roots, consumed } = hubSpokeModel.readListTree(md);
  if (!roots.length) return null;
  const model = hubSpokeModel.buildModel(tree, tokens);
  if (!model?.spokes.length) return null;
  const { hub, mods } = model;
  const tiered = mods.tiered;
  const C = hubSpokeModel.channelOf(model);
  const n = model.spokes.length;
  const noun = tiered ? (n === 1 ? 'branch' : 'branches') : (n === 1 ? 'spoke' : 'spokes');
  const body = [];
  body.push(`${hub.label}${hub.value ? `, ${sayValue(hub.value)},` : ''} connects to ${numberToWords(n)} ${noun}`);
  if (mods.flow) body.push(HUB_SPOKE_CLASS_FLOW[mods.flow]);
  if (C.channel === 'size') body.push('Each disc\'s area shows its value');
  if (C.channel === 'flow') body.push(`Each connector's weight shows its value, in ${numberToWords(hubSpokeModel.FLOW_STEPS)} steps`);
  const words = (s, withClass) => {
    const dir = withClass ? hubSpokeModel.directionOf(s, mods) : s.dir;
    return [
      s.label,
      s.value ? sayValue(s.value) : '',
      s.status ? spokenStatus(s.status) : '',
      s.group && !tiered ? `in ${s.group}` : '',
      dir ? HUB_SPOKE_FLOW[dir] : '',
    ].filter(Boolean).join(', ');
  };
  model.spokes.forEach((s, i) => {
    const node = tree[0].children[i];
    if (tiered) {
      const k = s.leaves.length;
      body.push(`${words(s, true)}${k ? `, with ${numberToWords(k)} ${k === 1 ? 'leaf' : 'leaves'}` : ''}`);
      s.leaves.forEach((l, j) => {
        body.push(words(l, false));
        for (const d of node.children[j].raw.children) body.push(cleanLabel(d.text));
      });
    } else {
      body.push(words(s, true));
      for (const d of node.raw.children) body.push(cleanLabel(d.text));
    }
  });
  return composeFlow(md, { eyebrow: plainEyebrows(md), consumed, firstLine: roots[0].line, frameName: 'hub-spoke', body });
}

const NARRATORS = [
  narrateFunnel,
  narrateTower,
  narrateRiskMatrix,
  narrateHistogram,
  narrateEpCurve,
  narrateJourneyWeighted,
  narrateJourneyMood,
  narrateRadar,
  narrateQuadrant,
  narrateStateChart,
  narrateDiagram,
  narrateBullet,
  narrateWordCloud,
  narrateProgress,
  narrateTimelineList,
  narrateKanban,
  narrateGantt,
  narrateMatrixGrid,
  narrateRoadmapHorizons,
  narrateHubSpoke,
  // LAST, and the order is load-bearing: `narrateChart` is first-match-wins, so the
  // generic floor must never shadow a hand-written narrator for its own component.
  narrateDataSeries,
];

/**
 * What the deck says that one slide's Markdown cannot: its front matter and the plugins its host left
 * off. Set for the length of one `narrateChart` call (as `rowDescriptions` is), read by a narrator that
 * needs a deck-wide switch (the legend's, `gridCalloutSentences`). Null when the caller passes none.
 * @type {{frontMatter?: string, pluginsOff?: Iterable<string>} | null}
 */
let narrationDeck = null;
/** The slide being narrated reads inline code as written: true or false inside `narrateChart`, null outside it. */
let narrationLiteral = null;
const LITERAL_YES = Object.freeze({ literal: true });
const LITERAL_NO = Object.freeze({ literal: false });
// Inside `narrateChart` the slide's answer is passed down either way, so a fragment never re-decides it; a narrator
// called on its own leaves `slideToSpeech` to read the text's own register.
function literalOpts() {
  return narrationLiteral === null ? undefined : narrationLiteral ? LITERAL_YES : LITERAL_NO;
}

/**
 * Try each chart narrator in turn; the first that recognizes the slide wins.
 * @param {string} source  one slide's Markdown
 * @param {{frontMatter?: string, pluginsOff?: Iterable<string>}} [deck]  the deck's front matter (no
 *        fences) and the plugins the host left off, for a switch that lives there rather than on the slide
 */
function narrateChart(source, deck = null) {
  const outerDeck = narrationDeck;
  const outerLiteral = narrationLiteral;
  narrationDeck = deck;
  // Is the inline-code grammar off on this slide? The engine's rule, read from source (slide-speech.js `isLiteralSlide`):
  // a record the narrators read as prose, or a row record, is then the characters the slide shows.
  narrationLiteral = isLiteralSlide(withoutFences(source), deck?.frontMatter);
  try {
    return narrateChartSlide(source);
  } finally {
    narrationDeck = outerDeck;
    narrationLiteral = outerLiteral;
  }
}

/**
 * The `@callout{…}` lines of a chart that names its marks by label, blanked in place (the line count
 * holds, `consumed` indices stay true) and read: the first six anchored entries, in the order the chart
 * draws them. A paragraph of its own only, as the chart lifts it; callouts switched off say nothing,
 * by the one reading the render and the linter share (`calloutsOff`).
 */
function liftCalloutLines(md, tokens) {
  const lines = md.split('\n');
  const alone = (i) => !lines[i - 1]?.trim() && !lines[i + 1]?.trim();
  const ownFm = frontMatterMatch(md)?.[1] || '';
  const off = calloutsOff({ tokens, frontMatter: narrationDeck?.frontMatter || ownFm, pluginsOff: narrationDeck?.pluginsOff || null });
  const entries = [];
  const out = lines.map((line, i) => {
    const m = /^\s*`(@(?:legend|callout)\{[^`]*\})`\s*$/.exec(line);
    if (!m || !alone(i)) return line;
    const read = readLegend(m[1]);
    if (!read.ok) return line;
    if (read.legend.layout === 'anchored' && !off) entries.push(...read.legend.entries.filter((e) => e.for !== undefined));
    return '';
  });
  return { markdown: out.join('\n'), entries };
}

/**
 * The chart's narration with its callouts after it: "Callout at Q2: Pricing change." and then the
 * detail, each bound to the mark it names. A callout is tied to the mark the narrator already bound
 * by that mark's label (or its index), so the Guide lights the mark as the callout is said; one that
 * names no bound mark is not said, because the chart does not draw it either.
 */
function withCallouts(text, entries) {
  const refs = lastScript && lastScript.text === text ? lastScript.refs : [];
  const norm = (s) => cleanLabel(String(s)).toLowerCase().replace(/\s+/g, ' ').trim();
  const bound = (target) => refs.find((r) => r.unit && r.label !== undefined && (norm(r.label) === norm(target)
    || (/^\d+$/.test(String(target).trim()) && r.id && r.id.mark === Number(target))));
  const parts = [];
  let said_ = 0;
  for (const e of entries) {
    const hit = typeof e.for === 'object' ? null : bound(e.for);
    if (!hit) continue;
    if (++said_ > MAX_ANCHORED) break;
    const ref = { act: 'visit', unit: hit.unit, id: hit.id, label: hit.label };
    parts.push(said(terminate(`Callout at ${hit.label}: ${cleanLabel(e.text)}`), ref));
    if (e.detail) parts.push(said(terminate(cleanLabel(e.detail)), { ...ref, act: 'note' }));
  }
  if (!parts.length) return text;
  const added = compose(parts);
  const base = text.length + 1;
  lastScript = { text: `${text} ${added}`, refs: [...refs, ...lastScript.refs.map((r) => ({ ...r, start: r.start + base, end: r.end + base }))] };
  return lastScript.text;
}

function narrateChartSlide(source) {
  // A row's `>` description is detail, said after its row exactly as a nested detail bullet is.
  // The one row reader (lib/core/chart-rows.js) lifts the descriptions out of the slide, so no
  // row scanner reads one as a row or as trailing prose (bullet's lost the row it sat under), and
  // hands them back by row; `withDescriptions` places each where it sat, for the detail walk and
  // the leftover tail. A description under a row that draws no mark is dropped, as the engine
  // drops it: read as detail, a radar series' quote would be narrated as an axis scoring zero.
  const cls = pictureDataClass(source);
  let markdown = source;
  let descriptions = null;
  const tokens = (spotClassValue(source) || '').trim().split(/\s+/);
  if (cls && DETAIL_CHARTS.includes(cls)) {
    const read = readChartRows(source, cls, tokens);
    markdown = read.markdown;
    descriptions = read.descriptions.filter((d) => !d.markless);
  }
  // A data row written as one `{…}` record reads as the spans each narrator reads (the source twin of
  // the render's bridge, lib/core/chart-rows.js). It rewrites inside a line, so the line count below holds.
  // A slide in literal mode draws no record (the pill pass skips it), so the narrator leaves its spans as written: the slide's
  // own class, or a deck-wide `inline-code: literal` register in the front matter the narrator is handed with the deck.
  // A native chart's record is left in place (its narrator reads it), so it is claimed AFTER the callout lines are lifted out, on the
  // text the narrators read, and the claims name its lines.
  const literal = narrationLiteral === null ? tokens.includes(INLINE_CODE_LITERAL) || isLiteralFromSource(source) : narrationLiteral;
  // Every chart with a row schema is native: its records are claimed (and the spellable ones rewritten) BEFORE the callout lines are
  // lifted, as the bridge always ran, because the lift blanks a line and can join two lists. It keeps the line count, so the claims'
  // line numbers hold.
  const claimed = !literal ? bridgeRecords(markdown, tokens) : null;
  if (claimed) markdown = claimed.markdown;
  // A callout on a chart that names its marks by label (`bar`, `line`, …): the chart draws it, so the
  // narrator must not read its source aloud, and says it after the chart instead.
  const calloutCls = tokens.find((t) => CALLOUT_READERS.includes(t) && t !== 'heatmap');
  const callouts = calloutCls ? liftCalloutLines(markdown, tokens) : null;
  if (callouts) markdown = callouts.markdown;
  const outer = rowDescriptions;
  const outerClaims = recordClaims;
  recordClaims = claimed?.claims.size ? { chart: recordChart(tokens), lines: claimed.claims } : null;
  if (descriptions?.length) {
    const lineCount = markdown.split('\n').length;
    let next = lineCount;
    const list = descriptions.map((d) => { const first = next; next += d.blocks.length; return { ...d, first }; });
    rowDescriptions = { lineCount, list };
  } else rowDescriptions = null;
  try {
    for (const narrate of NARRATORS) {
      const result = narrate(markdown);
      if (result) return callouts?.entries.length ? withCallouts(result, callouts.entries) : result;
    }
    return null;
  } finally {
    rowDescriptions = outer;
    recordClaims = outerClaims;
  }
}

/**
 * The chart's narration WITH its binding: `{ text, refs }`, where each ref is
 * `{ start, end, act, unit?, id?, value?, label? }` over `text`. `text` is exactly
 * `narrateChart(markdown)`. A narrator that binds nothing yet returns `refs: []`, and the Guide
 * falls back to reading the words for that slide. Null when no narrator recognizes the slide.
 */
function narrateChartScript(markdown, deck = null) {
  lastScript = null;
  const text = narrateChart(markdown, deck);
  if (!text) return null;
  return { text, refs: lastScript && lastScript.text === text ? lastScript.refs : [] };
}

module.exports = {
  /**
   * TEST-ONLY, and named so nobody reaches for it by accident.
   *
   * `test/unit/core/bullet-structure-parity.test.js` compares what narration reads
   * off a row — measure, target, floor, bands — against what `parseBullet` reads off
   * the SAME slide's rendered HTML, field by field. That is the tightest oracle
   * available: the transform IS the authority on what the picture shows, and every
   * other check in this area has gone through the `<desc>`, which is a lossy
   * projection of it. Four consecutive review rounds found defects that a `<desc>`
   * comparison could not see.
   *
   * Exported rather than re-derived in the test on purpose: a test that reimplements
   * the thing it is checking proves only that the code agrees with itself, which is
   * the defect class this whole swimlane is about.
   */
  __parseBulletRowsForTest: (markdown) => {
    const md = withoutFences(String(markdown || ''));
    const { rows } = parseDataRows(md, fenceMarkerLines(markdown));
    // `null` for a row whose structure was refused — the test treats that as "read
    // nothing", which is the outcome the refusal is FOR, and distinguishes it from
    // reading a field wrongly.
    return rows.map(parseBulletRow).map((r) => r ?? { measureRaw: null, targetRaw: null, floorRaw: null, bands: [], refused: true });
  },

  /** TEST-ONLY: the trailing-pill reader, for its differential and work tests. */
  __stripTrailingPillsForTest: stripTrailingPills,
  // TEST-ONLY: the two linear readers, held to the regexes they replaced by a seeded differential fuzz.
  __stripMdLinksForTest: stripMdLinks,
  // TEST-ONLY: each narrating plugin's narrator, as the host builds it (its per-type readers live in the plugin).
  __narratorsForTest: narrators,

  narrateFunnel,
  narrateJourneyWeighted,
  narrateJourneyMood,
  narrateRadar,
  narrateQuadrant,
  narrateStateChartInference,
  narrateStateChart,
  narrateDiagram,
  narrateBullet,
  narrateWordCloud,
  narrateProgress,
  narrateTimelineList,
  narrateKanban,
  narrateGantt,
  narrateMatrixGrid,
  narrateRoadmapHorizons,
  narrateHubSpoke,
  narrateDataSeries,
  narrateChart,
  narrateChartScript,
};
