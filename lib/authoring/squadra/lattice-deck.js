// `lattice-deck`, Lattice's deck language for Squadra (engineering/decisions/2026-11-13-squadra-replaces-lint-core.md
// §3.1). It extends the reference Markdown language (`@laticent/squadra/markdown`) with what a Lattice deck means, so
// every deck rule reads nodes and no rule re-parses text.
//
// THE MODEL is the engine's: `deckModel` (lib/core/deck-model.mjs), the Segno deck model configured with the
// plugin block rules the engine runs, front matter split by the front-matter island's fence (lib/core/front-matter-
// island.mjs `FRONT_MATTER_FENCE`, the one definition the engine, the splitter and this language share). One parse
// per source text and plugin-rule generation (§3.5): the last model is kept, keyed on both (everything `deckParser`
// depends on), so a plugin switch never reads a stale tree. It is the one module-level memo, and it holds the parse,
// never a lint answer.
//
// THE TREE
//   deck → front-matter, slide, break        the reference language's
//   front-matter → fm-key                    one per key line of the front-matter island (lib/core/front-matter-
//                                            island.mjs `frontMatterIsland`), every indent, in order (on a bundle
//                                            deck, the front matter its settings block folds into, as the engine
//                                            reads it: `settingsFold`); a block
//                                            scalar's body lines are not keys. attrs: name, value (the scalar as
//                                            every register reads it, `frontMatterScalar`), raw (the text after the
//                                            colon), indent, top (column 0), blockScalar, parent (the name of the key
//                                            it nests under, '' at the top) and parentIndex (its index among the
//                                            fm-keys, -1 at the top). parts: name, value (empty for `key:` with
//                                            nothing after it), and body on a block scalar (`style: |`'s CSS)
//   slide → heading, paragraph, list → item, quote, table → row, fence, code-block, html-block, plugin-block
//   comment                                  a comment block. attrs: closed, folded, record, marker, and authoredTo
//                                            when the author's comment runs past the block the engine read
//     → directive                            one per field the directive grammar reads from it
//                                            (lib/core/directive-island.mjs `readIsland`, the engine's reading).
//                                            attrs: key, spot, value, folded, record. parts: key, value, when the
//                                            authored text names them (a record's `layout=` sets `class` and has
//                                            no `class` part); the node's span covers the two, or the comment
//     → comment                              a comment that is neither a directive, a marker nor a record (one of the four notes, or the author's own): its text
//                                            between the delimiters, trimmed. Inert, like fenced code
//   A comment the engine FOLDS into another block (`authoredComments`: a `<!--` line inside an HTML or plugin block,
//   or a comment its list item or quote ends before `-->`) is a `comment` with `attrs.folded`, and so are its
//   directives: the engine applies none of them, and a rule's job is to say so. One inside an HTML or plugin block
//   sits under that block.
//
// FACTS
//   slide.number      a slide node's number as every lint finding counts it: 1-based, front matter excluded, and
//                     the empty chunk before a leading break dropped, as the engine drops it. `locate` reports it.
//   slide.directives  the directives in force on a slide: Map key → directive node, by the engine's rule (a spot
//                     replaces the running global, the last spot wins, `header`/`footer` are spots in either
//                     spelling, `paginate` resolves nothing). The `@meta` records' directives only, as
//                     lib/core/meta-scan.mjs resolves them: an old directive comment is in the tree, so a rule can name
//                     it, but it sets nothing (record note §15, slice E). The deck's front-matter settings are
//                     `deck.settings`.
//   deck.registers    what each register resolves to, as the engine's resolvers read it (`frontMatterValue`: the
//                     last top-level line, else the first indented one, and a preset key's `preset:` fallback): Map
//                     name → value. A rule that asks "what does this deck render with" reads this, not deck.settings.
//   deck.settings     the front matter's top-level keys: Map name → fm-key node, a repeated key's LAST line winning, as
//                     the engine and every register reader take it (#3050, D1). Empty for a deck with no front matter.
//   slide.classes     the slide's `class` in force, split on whitespace.
//
// Pure and fs-free, because the Studio bundles it.

const { markdownLanguage } = require('@laticent/squadra/markdown');
const { boundaryRulesGeneration } = require('../../core/boundary-parser.mjs');
const { deckModel } = require('../../core/deck-model.mjs');
const { authoredComments, readIsland } = require('../../core/directive-island.mjs');
const { frontMatterFence } = require('../../core/front-matter-fence.mjs');
const { frontMatterKeys } = require('../../core/front-matter-keys.mjs');
const { frontMatterScalar, frontMatterValue, ownFrontMatterValue, topLevelRegisterValue, PRESET_KEYS } = require('../../core/front-matter-key.js');
const { deckColorModeValue } = require('../../core/resolve-color-mode.js');
const { foldSettingsBlock, settingsBlockAt } = require('../../core/settings-block-fold');
const { SLIDE_ONLY_KEYS } = require('../../core/meta-keys.mjs');

const ID = 'lattice-deck';
const VERSION = '2';

// One model per source text and plugin-rule generation: a parse is shared by every rule and fact of one lint.
let memo = { text: null, gen: -1, model: null };
function modelOf(text) {
  const gen = boundaryRulesGeneration();
  if (memo.text !== text || memo.gen !== gen) memo = { text, gen, model: deckModel(text) };
  return memo.model;
}

const markdown = markdownLanguage({ model: modelOf, id: 'markdown' });

/** Where `needle` sits in `hay` at or after `from`, as a span relative to `hay`, or null. */
function find(hay, needle, from) {
  if (!needle) return null;
  const i = hay.indexOf(needle, from);
  return i < 0 ? null : { from: i, to: i + needle.length };
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Where a field named `key` (or `_key`) is written at or after `from`: at a key boundary (the start, a line start,
 * after whitespace, `{` or `,`) and followed by `:` or `=`, so `class` is never found inside `classic-cards`.
 */
function findKey(hay, key, from) {
  const re = new RegExp(`(^|[\\s{,])(_?${escapeRe(key)})\\s*[:=]|(^|[\\s{,])(_?${escapeRe(key)})\\s*(?=-->|$)`, 'g');
  re.lastIndex = from;
  const m = re.exec(hay);
  if (!m) return null;
  const name = m[2] ?? m[4];
  const at = m.index + (m[1] ?? m[3]).length;
  return { from: at, to: at + name.length };
}

/**
 * The directive and comment nodes of one authored comment, `base` being the source offset of its `<!--`. The parts
 * search walks the comment left to right, so a second field never claims the first one's text.
 */
function commentKids(c, info, base, at) {
  const raw = c.raw;
  const abs = (s) => ({ from: at(base + s.from), to: at(base + s.to, true) });
  if (info.dirs.length) {
    const out = [];
    let cursor = 4;
    for (const d of info.dirs) {
      const key = findKey(raw, d.key, cursor);
      const value = key && d.value ? find(raw, d.value, key.to) : null;
      const parts = {};
      if (key) parts.key = abs(key);
      if (value) parts.value = abs(value);
      if (key) cursor = (value ?? key).to;
      const span = key ? { from: parts.key.from, to: (parts.value ?? parts.key).to } : abs({ from: 0, to: raw.length });
      out.push({ kind: 'directive', ...span, kids: [], attrs: { key: d.key, spot: !!d.spot, value: d.value ?? '', folded: !!c.folded, record: !!info.record }, parts });
    }
    return out;
  }
  if (info.marker || info.record) return [];
  // A comment: the text between the delimiters, trimmed. An unclosed comment runs to its end.
  const end = c.closed && raw.endsWith('-->') ? raw.length - 3 : raw.length;
  let from = 4;
  let to = end;
  while (from < to && /\s/.test(raw[from])) from++;
  while (to > from && /\s/.test(raw[to - 1])) to--;
  return to > from ? [{ kind: 'comment', ...abs({ from, to }), kids: [], attrs: { folded: !!c.folded } }] : [];
}

/** The innermost node under `parent` whose span holds `span` and that can take a comment (a block that folds one). */
function holder(parent, span) {
  for (const k of parent.kids) {
    if (k.from <= span.from && span.to <= k.to && k.kind !== 'comment' && k.kind !== 'paragraph' && k.kind !== 'heading') return holder(k, span);
  }
  return parent;
}

/** Add the directive island to the reference tree: directives, comments and folded comments, and comments inert. */
function addComments(tree) {
  const model = tree.model;
  const base = model.bodyStart;
  const at = tree.at;
  const byFrom = new Map();
  const walk = (n) => {
    for (const k of n.kids) {
      if (k.kind === 'comment') byFrom.set(k.from, k);
      walk(k);
    }
  };
  walk(tree);
  const notes = [];
  for (const c of authoredComments(model)) {
    const lineStart = base + model.lineStart(c.fromLine);
    const open = lineStart + c.indent.length;
    const info = readIsland(c);
    let kids = commentKids(c, info, open, at);
    const attrs = { closed: !!c.closed, folded: !!c.folded, record: !!info.record, ...(info.marker ? { marker: info.marker } : {}) };
    const block = byFrom.get(at(lineStart));
    if (block) {
      // A comment its list item or quote ends before `-->` runs, as the author wrote it, past the block the engine
      // read: into the paragraph after it, outside its container. Its node keeps the block's span, so the tree stays
      // nested; what lies past the block is the engine's text, so a directive there is dropped and a comment is clipped
      // (an inert comment over live text would hide it from every rule). `authoredTo` says where the author's comment ends.
      const authoredTo = at(open + c.raw.length, true);
      if (authoredTo > block.to) {
        attrs.authoredTo = authoredTo;
        kids = kids.filter((k) => k.from < block.to).map((k) => (k.to > block.to ? { ...k, to: block.to } : k)).filter((k) => k.kind === 'comment' || k.to <= block.to);
      }
      for (const k of kids) if (k.kind === 'comment') notes.push({ from: k.from, to: k.to });
      block.kids = kids;
      block.attrs = { ...block.attrs, ...attrs };
      continue;
    }
    for (const k of kids) if (k.kind === 'comment') notes.push({ from: k.from, to: k.to });
    // A comment the engine folds into an HTML or plugin block: a node of its own, under that block.
    const node = { kind: 'comment', from: at(open), to: at(open + c.raw.length, true), kids, attrs: { level: c.level, ...attrs } };
    const slide = tree.slideNodes[slideIndexOf(tree, node.from)];
    if (!slide) continue;
    const parent = holder(slide, node);
    parent.kids = [...parent.kids, node].sort((a, b) => a.from - b.from || b.to - a.to);
  }
  if (notes.length) tree.inertSpans = [...tree.inertSpans, ...notes].sort((a, b) => a.from - b.from);
  return tree;
}

/**
 * A Marp bundle's deck keeps its Lattice settings in a `<script type="application/lattice-settings">` block under the
 * front matter, and the engine reads that block AS front matter (lib/engine/index.js folds every source through
 * lib/core/settings-block-fold.js `foldSettingsBlock`; lint-core does the same). The fold keeps every line on its number:
 * it comments out each front-matter key the block repeats, the old closer and the open tag, and turns `</script>` into
 * the closer. So the front matter the engine reads is the folded text's, and each of its key lines is the same line of
 * the author's text, at the same column (the one rewritten line is a repeated `class:`, whose tokens the fold unions).
 * `fold` returns that text and a map from its offsets back to the model's, or null for a deck with no block.
 */
function settingsFold(text) {
  const block = settingsBlockAt(text);
  if (!block) return null;
  const folded = foldSettingsBlock(text);
  if (folded === text) return null;
  const startsOf = (t) => {
    const out = [0];
    for (let i = t.indexOf('\n'); i !== -1; i = t.indexOf('\n', i + 1)) out.push(i + 1);
    return out;
  };
  const fs = startsOf(folded);
  const ts = startsOf(text);
  const lineLength = (starts, t, n) => (n + 1 < starts.length ? starts[n + 1] - 1 : t.length) - starts[n];
  const toModel = (o) => {
    let lo = 0;
    let hi = fs.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (fs[mid] <= o) lo = mid;
      else hi = mid - 1;
    }
    return ts[lo] + Math.min(o - fs[lo], lineLength(ts, text, lo));
  };
  const blockFrom = ts[block.open];
  const blockTo = ts[block.end] + lineLength(ts, text, block.end);
  return { folded, toModel, blockFrom, blockTo };
}

/**
 * Add the front-matter island to the reference tree: an `fm-key` per key line, under the `front-matter` node. The
 * island reads the model's S0 text, the same text the model split, so its block is the node's; on a deck with a
 * settings block, it reads the folded front matter the engine reads (`settingsFold`), each key at its own line.
 */
function addFrontMatter(tree) {
  const fmNode = tree.kids.find((k) => k.kind === 'front-matter');
  if (!fmNode) return tree;
  const text = tree.model.text;
  const head = text.slice(0, tree.model.bodyStart);
  if (!frontMatterFence(head)) return tree;
  const fold = settingsFold(text);
  const source = fold ? fold.folded : head;
  const fence = frontMatterFence(source);
  if (!fence) return tree;
  const yaml = source.slice(fence.yamlFrom, fence.yamlTo);
  const island = { ...fence, yaml, keys: frontMatterKeys(yaml, fence.yamlFrom) };
  const toModel = fold ? fold.toModel : (o) => o;
  const at = (o, end) => tree.at(toModel(o), end);
  const span = (from, to) => ({ from: at(from), to: to > from ? at(to, true) : at(from) });
  if (fold) tree.settingsBlock = { from: tree.at(fold.blockFrom), to: tree.at(fold.blockTo, true) };
  // The YAML's lines in S0 offsets (the model's text has only `\n`), for a block scalar's body span.
  const starts = [island.yamlFrom];
  for (let i = island.yaml.indexOf('\n'); i !== -1; i = island.yaml.indexOf('\n', i + 1)) starts.push(island.yamlFrom + i + 1);
  const lineEnd = (n) => (n + 1 < starts.length ? starts[n + 1] - 1 : island.yamlTo);
  const blank = (n) => !island.yaml.slice(starts[n] - island.yamlFrom, lineEnd(n) - island.yamlFrom).trim();
  // The key each nests under: the nearest earlier key indented less, kept with a stack of the open keys.
  const open = [];
  const parents = island.keys.map((k, i) => {
    while (open.length && island.keys[open[open.length - 1]].indent.length >= k.indent.length) open.pop();
    const parent = open.length ? open[open.length - 1] : -1;
    open.push(i);
    return parent;
  });
  fmNode.kids = island.keys.map((k, i) => {
    const parts = { name: span(k.nameFrom, k.nameTo), value: span(k.valueFrom, k.valueTo) };
    if (k.blockScalar) {
      // The body runs from the line after the header to its last non-blank line: a trailing blank belongs to no key.
      let last = k.bodyEnd - 1;
      while (last > k.line && blank(last)) last--;
      parts.body = last > k.line ? span(starts[k.line + 1], lineEnd(last)) : span(k.to, k.to);
    }
    const parentIndex = parents[i];
    const parent = parentIndex >= 0 ? island.keys[parentIndex].name : '';
    return {
      kind: 'fm-key',
      from: at(k.from),
      to: at(k.to, true),
      kids: [],
      parts,
      attrs: { name: k.name, value: frontMatterScalar(k.raw), raw: k.raw, indent: k.indent, top: !k.indent, blockScalar: k.blockScalar, parent, parentIndex },
    };
  });
  fmNode.attrs = { ...fmNode.attrs, yaml: island.yaml };
  return tree;
}

/**
 * The value each register resolves to, as the engine's resolvers read it (lib/core/front-matter-key.js
 * `frontMatterValue`): the last top-level line, else the first indented one, and for a preset-family key that is absent
 * or empty, the deck's `preset:`. Map name → value, for every key named in the front matter and every preset key.
 */
const TOP_LEVEL_REGISTERS = new Set(['palette', 'color-mode', 'backdrop']);
const registersMemo = new WeakMap();
function registers(tree) {
  let out = registersMemo.get(tree);
  if (out) return out;
  out = new Map();
  const fmNode = tree.kids.find((k) => k.kind === 'front-matter');
  const yaml = fmNode?.attrs?.yaml ?? '';
  const names = new Set([...(fmNode?.kids ?? []).map((k) => k.attrs.name), ...PRESET_KEYS]);
  for (const name of names) {
    // The three keys the engine reads at column 0 resolve as the engine resolves them, preset and the
    // legacy color pin included; a nested line still reads as it always did when nothing top-level answers.
    const value = TOP_LEVEL_REGISTERS.has(name)
      ? ((name === 'color-mode' ? deckColorModeValue(yaml) : topLevelRegisterValue(yaml, name)) ?? ownFrontMatterValue(yaml, name))
      : frontMatterValue(yaml, name);
    if (value !== null) out.set(name, value);
  }
  registersMemo.set(tree, out);
  return out;
}

/** The front matter's top-level keys, a repeated key's last line winning. */
const settingsMemo = new WeakMap();
function settings(tree) {
  let out = settingsMemo.get(tree);
  if (out) return out;
  out = new Map();
  const fmNode = tree.kids.find((k) => k.kind === 'front-matter');
  for (const k of fmNode?.kids ?? []) if (k.kind === 'fm-key' && k.attrs.top) out.set(k.attrs.name, k);
  settingsMemo.set(tree, out);
  return out;
}

function slideIndexOf(tree, offset) {
  const s = tree.slideNodes;
  let lo = 0;
  let hi = s.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (s[mid].from <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** A slide node's number as lint findings count it, from its index among the authored chunks. */
function numberOf(tree, index) {
  return index + 1 - (tree.model.leadingEmpty && tree.slideNodes.length > 1 ? 1 : 0);
}

const resolvedMemo = new WeakMap();
/**
 * The directives in force on every slide, by the engine's rule (lib/core/meta-scan.mjs `resolveSlides`). Only a
 * record's fields count: since the cut the engine blanks every old directive comment before it parses.
 */
function resolved(tree) {
  let out = resolvedMemo.get(tree);
  if (out) return out;
  out = [];
  const globals = new Map();
  for (const slide of tree.slideNodes) {
    const spots = new Map();
    const visit = (n) => {
      for (const k of n.kids) {
        if (k.kind === 'directive' && k.attrs.record && !k.attrs.folded && k.attrs.key !== 'paginate' && k.attrs.key !== 'pagination') (k.attrs.spot || SLIDE_ONLY_KEYS.has(k.attrs.key) ? spots : globals).set(k.attrs.key, k);
        visit(k);
      }
    };
    visit(slide);
    const now = new Map(globals);
    for (const [k, v] of spots) now.set(k, v);
    out.push(now);
  }
  resolvedMemo.set(tree, out);
  return out;
}

const KINDS = [...markdown.kinds, 'directive', 'comment', 'fm-key'];

const latticeDeck = {
  ...markdown,
  id: ID,
  version: VERSION,
  kinds: KINDS,
  extends: markdown,
  parse(source) {
    const out = markdown.parse(source);
    return { tree: addFrontMatter(addComments(out.tree)), errors: out.errors };
  },
  facts: {
    'deck.settings': (tree) => settings(tree),
    'deck.registers': (tree) => registers(tree),
    'slide.number': (tree, _source, node) => (node?.kind === 'slide' ? numberOf(tree, node.attrs.index) : 0),
    'slide.directives': (tree, _source, node) => (node?.kind === 'slide' ? resolved(tree)[node.attrs.index] : new Map()),
    'slide.classes': (tree, _source, node) => {
      if (node?.kind !== 'slide') return [];
      const d = resolved(tree)[node.attrs.index].get('class');
      return d ? d.attrs.value.split(/\s+/).filter(Boolean) : [];
    },
  },
  locate(tree, span) {
    if (tree.header && span.from < tree.header.to) return { slide: 0 };
    // A settings block is front matter to the engine (`settingsFold`), so a finding on one of its keys is too.
    if (tree.settingsBlock && span.from >= tree.settingsBlock.from && span.from < tree.settingsBlock.to) return { slide: 0 };
    if (!tree.slideNodes.length) return { slide: 0 };
    return { slide: numberOf(tree, slideIndexOf(tree, span.from)) };
  },
};

module.exports = { latticeDeck, LANGUAGE: ID };
