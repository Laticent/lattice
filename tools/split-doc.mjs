#!/usr/bin/env node
/**
 * split-doc.mjs: cut one large doc into per-topic files at its `## ` headings, from a committed
 * map, and rewrite every in-repo `§Section` reference and anchor link that points into it.
 *
 * WHY. A session reads by section, but a 4,000-line doc still costs its reader the whole outline
 * and a hunt (engineering/development.md §Context cost). Splitting by hand is a 30-file edit that
 * conflicts with every open branch touching the doc. A script does not: re-run it on the latest
 * `main` and it produces the same split, so the move lands as one mechanical commit.
 *
 * WHAT IT GUARANTEES. The split changes no meaning:
 *   - every line of the old doc lands in exactly one new file, in its original order, apart from
 *     the references this tool rewrites (`verifySplit` proves it by normalizing those away);
 *   - every `## ` heading is in the map exactly once, so a heading added since the map was written
 *     stops the run instead of vanishing;
 *   - every rewritten reference names a file that holds the heading it cites.
 * A reference it cannot resolve is left pointing at the index (which survives) and is reported.
 *
 * Usage:
 *   node tools/split-doc.mjs --map tools/split-doc-workflow.json            # dry run + verify
 *   node tools/split-doc.mjs --map tools/split-doc-workflow.json --write    # do the split
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Leading emoji and symbols off a heading or a citation: `🚦 Pre-merge card` → `Pre-merge card`. */
const bare = (s) => s.replace(/^[^\p{L}\p{N}`]+/u, '');
/** A heading's short name, as people cite it: the part before " (" or " — ". */
const shortName = (s) => bare(s).split(/ \(| — /)[0].trim();

/** GitHub's heading anchor: lower case, punctuation dropped, spaces to hyphens. */
export function slug(text) {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

/**
 * Pure: the fence state after one line. A fence opens on 3+ backticks or tildes and closes only on
 * the same character, at least as long, with nothing after it (CommonMark), so a ```` block can
 * hold a ``` one. Returns null outside a fence, else the open fence's marker.
 */
export function fenceStep(open, line) {
  const f = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
  if (!f) return open;
  if (!open) return f[1];
  return f[1][0] === open[0] && f[1].length >= open.length && !f[2].trim() ? null : open;
}

/** Pure: each line's heading level (0 for none), skipping fenced code blocks. */
export function headingLevels(lines) {
  let fence = null;
  return lines.map((line) => {
    const before = fence;
    fence = fenceStep(fence, line);
    if (before || fence) return 0;
    const m = /^(#{1,6}) \S/.exec(line);
    return m ? m[1].length : 0;
  });
}

/** Pure: the doc cut at its `## ` headings. The preamble is everything before the first one. */
export function parseSections(text) {
  const lines = text.split('\n');
  const levels = headingLevels(lines);
  const sections = [];
  let preamble = [];
  let cur = null;
  lines.forEach((line, i) => {
    if (levels[i] === 2) {
      cur = { heading: line.slice(3).trim(), start: i, lines: [] };
      sections.push(cur);
    }
    (cur ? cur.lines : preamble).push(line);
  });
  if (!cur) preamble = lines;
  return { preamble, sections };
}

/**
 * Pure: every heading (levels 2-6) of the doc, with the file that will hold it.
 * @param {string} text the doc
 * @param {Map<string,string>} owner `## ` heading → file
 */
export function headingTable(text, owner) {
  const { sections } = parseSections(text);
  const out = [];
  for (const s of sections) {
    const file = owner.get(s.heading);
    const levels = headingLevels(s.lines);
    s.lines.forEach((line, i) => {
      if (levels[i] < 2) return;
      const t = line.replace(/^#+ /, '').trim();
      out.push({ text: t, bare: bare(t), short: shortName(t), slug: slug(t), file, level: levels[i] });
    });
  }
  return out;
}

/**
 * Pure: the heading a citation names. `rest` is the text right after `§` (and an optional space);
 * the citation runs to an unknown end, so a heading matches when `rest` starts with its full
 * text or its short name and the next character ends a word. The longest match wins; two
 * headings that match equally well in different files make it ambiguous (null).
 */
export function resolveCite(rest, table) {
  const r = bare(rest);
  let best = null;
  let tie = false;
  for (const h of table) {
    for (const name of [h.bare, h.short]) {
      if (!name || !r.startsWith(name)) continue;
      const next = r.charAt(name.length);
      if (next && /[\p{L}\p{N}]/u.test(next)) continue;
      const len = name.length + (rest.length - r.length);
      if (!best || len > best.len) {
        best = { h, len };
        tie = false;
      } else if (len === best.len && best.h.file !== h.file) tie = true;
    }
  }
  if (best) return tie ? null : best;
  // A citation may shorten a heading (`§Batch a session's slices`): take the citation to its
  // natural end and match the one heading that starts with it.
  const cite = /^(.+?)(?=[,;:()`"]|\s+(?:and|or|then|\+|—|·)\s|\.(?:\s|$)|\s§|$)/u.exec(r)?.[1].trim();
  if (!cite || cite.length < 4) return null;
  const hits = table.filter((h) => h.bare.startsWith(cite) && !/[\p{L}\p{N}]/u.test(h.bare.charAt(cite.length)));
  if (new Set(hits.map((h) => h.file)).size !== 1) return null;
  return { h: hits[0], len: rest.indexOf(cite) + cite.length };
}

/** A string as a literal inside a RegExp: every metacharacter, backslash included, escaped. */
export const escapeRe = (s) => s.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&');

/** A wrapped line's text with its indent and comment leader (`//`, ` * `, `# `) dropped. */
const joinLine = (l = '') => l.replace(/^\s*(?:\/\/+|\*(?!\*)|#+(?=\s))?\s*/, '');

// A doc path token: `engineering/workflow.md`, `../workflow.md`, `workflow.md`.
const pathRe = (doc) => {
  const base = escapeRe(path.basename(doc));
  return new RegExp(`((?:[\\w.-]+/)*)${base}(?![\\w/-])`, 'g');
};

/**
 * Pure: rewrite one file's references into the split doc.
 * @param {string} text the file
 * @param {object} o
 * @param {string} o.doc the doc's repo path, e.g. `engineering/workflow.md`
 * @param {string} o.dir the split folder's repo path, e.g. `engineering/workflow`
 * @param {object[]} o.table from headingTable
 * @param {string|null} o.self the split file this text is moving into, or null for a file
 *   outside the doc; a bare `§X` in moved text means the doc, so one that now lives in another
 *   file gets that file's path put in front of it
 * @param {boolean} o.bareMeansDoc a bare `§X` outside the doc cites the doc (an index such as
 *   CLAUDE.md that names the doc once in a table header)
 * @returns {{ text: string, rewrites: number, unresolved: string[] }}
 */
export function rewriteRefs(text, { doc, dir, table, self = null, bareMeansDoc = false }) {
  const docBase = path.basename(doc);
  const dirBase = path.basename(dir);
  const fileRe = pathRe(doc);
  const lines = text.split('\n');
  const levels = headingLevels(lines);
  let rewrites = 0;
  const unresolved = [];
  let fence = null;
  const out = lines.map((line, li) => {
    const wasOpen = fence;
    fence = fenceStep(fence, line);
    const inFence = Boolean(wasOpen || fence);
    if (levels[li] > 0 && self) return line; // a heading in moved text keeps its words
    // 1. Anchor links into the doc: (…/workflow.md#anchor).
    let s = line.replace(new RegExp(`\\(((?:[\\w.-]+/)*)${escapeRe(docBase)}#([\\w-]+)\\)`, 'g'), (m, pre, anchor) => {
      const h = table.find((t) => t.slug === anchor);
      if (!h) {
        unresolved.push(`#${anchor}`);
        return m;
      }
      rewrites++;
      return `(${pre}${dirBase}/${h.file}#${anchor})`;
    });
    // 2. `§` citations, each owned by the file token right before it, by the citation it
    //    continues (`§A and §B`), or by nobody (bare).
    const marks = [...s.matchAll(/§ ?/g)];
    if (!marks.length) return s;
    const edits = []; // { at, del, ins }
    let prev = null; // { end, owner: 'doc' | 'other', file }
    // The path prefix the last citation of the doc used: moved text names full paths.
    let lead = self ? `${path.dirname(dir)}/` : '';
    for (const m of marks) {
      const at = m.index;
      const before = s.slice(0, at);
      const tok = /((?:[\w.-]+\/)*[\w.-]+\.md)([`*]*\s?)$/.exec(before);
      let owner = 'other';
      let tokAt = -1;
      let tokPath = '';
      if (tok) {
        tokPath = tok[1];
        tokAt = at - tok[0].length;
        fileRe.lastIndex = 0;
        const fm = fileRe.exec(tokPath);
        owner = fm && fm.index === 0 && fm[0] === tokPath ? 'doc' : 'other';
      } else if (prev && /^[\s,]*(?:and|or|then|\+|·|&)?\s*$/.test(s.slice(prev.end, at))) {
        owner = prev.owner === 'doc' ? 'chain' : 'other';
      } else if (self || bareMeansDoc) owner = 'bare';
      const rest = `${s.slice(at + m[0].length)} ${joinLine(lines[li + 1])}`;
      const hit = owner === 'other' ? null : resolveCite(rest, table);
      if (owner !== 'other' && !hit) {
        if (owner === 'doc') unresolved.push(`§${rest.slice(0, 40)}`);
        prev = null;
        continue;
      }
      if (owner === 'other') {
        prev = { end: at + m[0].length, owner: 'other' };
        continue;
      }
      const target = hit.h.file;
      const end = Math.min(s.length, at + m[0].length + hit.len);
      if (owner === 'doc') {
        const prefix = tokPath.slice(0, tokPath.length - docBase.length);
        edits.push({ at: tokAt, del: tokPath.length, ins: `${prefix}${dirBase}/${target}` });
        rewrites++;
        lead = prefix;
      } else if ((owner === 'chain' && target !== prev.file) || (owner === 'bare' && target !== self)) {
        const code = inFence || (before.split('`').length - 1) % 2 === 1;
        // A chained citation copies its leader's path style; a bare one in moved text names the
        // full path, and one in an index file the short `workflow/x.md` it already uses.
        const p = `${owner === 'chain' || self ? lead : ''}${dirBase}/${target}`;
        edits.push({ at, del: 0, ins: code ? `${p} ` : `\`${p}\` ` });
        rewrites++;
      }
      prev = { end, owner: 'doc', file: target };
    }
    for (const e of edits.sort((a, b) => b.at - a.at)) s = s.slice(0, e.at) + e.ins + s.slice(e.at + e.del);
    return s;
  });
  return { text: out.join('\n'), rewrites, unresolved };
}

/**
 * Pure: a line with every reference into the doc or its split files normalized away, so the old
 * and the new text compare equal exactly when only references changed.
 */
export function normalizeRefs(line, { doc, dir }) {
  const docBase = escapeRe(path.basename(doc));
  const dirBase = path.basename(dir);
  return line
    .replace(new RegExp(`\`?(?:[\\w.-]+/)*(?:${escapeRe(dirBase)}/[\\w-]+\\.md|${docBase})\`? ?(?=§)`, 'g'), '')
    .replace(new RegExp(`(?:[\\w.-]+/)*(?:${escapeRe(dirBase)}/[\\w-]+\\.md|${docBase})(?=#)`, 'g'), 'DOC');
}

/**
 * Pure: plan the split.
 * @param {string} text the doc
 * @param {object} map the committed map
 * @returns {{ files: Map<string,string>, owner: Map<string,string>, table: object[], errors: string[] }}
 */
export function planSplit(text, map) {
  const { preamble, sections } = parseSections(text);
  const errors = [];
  const owner = new Map();
  for (const f of map.files) {
    for (const h of f.sections) {
      if (owner.has(h)) errors.push(`"${h}" is mapped twice`);
      owner.set(h, f.file);
    }
  }
  const present = new Set(sections.map((s) => s.heading));
  for (const s of sections) if (!owner.has(s.heading)) errors.push(`"## ${s.heading}" is in the doc but not in the map`);
  for (const h of owner.keys()) if (!present.has(h)) errors.push(`"${h}" is in the map but not in the doc`);
  const files = new Map();
  if (errors.length) return { files, owner, table: [], errors };
  const table = headingTable(text, owner);
  const ctx = { doc: map.doc, dir: map.dir, table };
  for (const f of map.files) {
    const body = sections
      .filter((s) => owner.get(s.heading) === f.file)
      .flatMap((s) => s.lines)
      .join('\n')
      .replace(/\n+$/, '');
    const { text: moved, unresolved } = rewriteRefs(body, { ...ctx, self: f.file });
    for (const u of unresolved) errors.push(`${f.file}: unresolved ${u}`);
    files.set(f.file, `# ${f.title}\n\n${moved}\n`);
  }
  files.set(path.basename(map.doc), indexText(preamble, map, table));
  return { files, owner, table, errors };
}

/** Pure: the index left at the doc's path: its title, one paragraph, and a table of topics. */
function indexText(preamble, map, table) {
  const title = preamble.find((l) => /^# /.test(l)) ?? `# ${map.doc}`;
  const rows = map.files.map((f) => {
    const names = table.filter((h) => h.file === f.file).map((h) => h.text.replace(/^[^\p{L}\p{N}"'`]+/u, '').split(/ \(| — /)[0].trim());
    return `| ${f.when} | [\`${f.file}\`](${path.basename(map.dir)}/${f.file}) | ${names.join(' · ')} |`;
  });
  return [title, '', map.intro, '', '| When you need… | File | Sections |', '|---|---|---|', ...rows, ''].join('\n');
}

/**
 * Pure: prove the split moved text and nothing else. The new files, with their added title lines
 * dropped and references normalized, put back in the map's section order, must equal the old
 * doc's sections line for line; the old preamble must survive in the index.
 */
export function verifySplit(oldText, files, map) {
  const errors = [];
  const norm = (l) => normalizeRefs(l, map);
  const { preamble, sections } = parseSections(oldText);
  const owner = new Map(map.files.flatMap((f) => f.sections.map((h) => [h, f.file])));
  for (const f of map.files) {
    const want = sections
      .filter((s) => owner.get(s.heading) === f.file)
      .flatMap((s) => s.lines)
      .join('\n')
      .replace(/\n+$/, '')
      .split('\n')
      .map(norm);
    const got = (files.get(f.file) ?? '').replace(/\n$/, '').split('\n');
    if (got[0] !== `# ${f.title}` || got[1] !== '') errors.push(`${f.file}: does not open with its title line`);
    const body = got.slice(2).map(norm);
    const n = Math.max(want.length, body.length);
    for (let i = 0; i < n; i++) {
      if (want[i] !== body[i]) {
        errors.push(`${f.file}:${i + 3}: expected ${JSON.stringify(want[i])}, got ${JSON.stringify(body[i])}`);
        break;
      }
    }
  }
  const index = files.get(path.basename(map.doc)) ?? '';
  for (const l of preamble.filter((x) => x.trim())) if (!index.includes(l)) errors.push(`index lost preamble line ${JSON.stringify(l)}`);
  // Every old line lands exactly once: count the normalized lines across all new files.
  const count = new Map();
  for (const s of sections) for (const l of s.lines) count.set(norm(l), (count.get(norm(l)) ?? 0) + 1);
  const seen = new Map();
  for (const f of map.files) for (const l of (files.get(f.file) ?? '').split('\n').slice(2)) seen.set(norm(l), (seen.get(norm(l)) ?? 0) + 1);
  for (const [l, c] of count) if (l.trim() && seen.get(l) !== c) errors.push(`line appears ${seen.get(l) ?? 0} times, expected ${c}: ${JSON.stringify(l)}`);
  return errors;
}

/** Pure: every `<dir>/<file>.md §X` citation in a text that names a file without heading X. */
export function brokenCites(text, { dir, headingsByFile }) {
  const dirBase = path.basename(dir);
  const broken = [];
  const re = new RegExp(`${escapeRe(dirBase)}/([\\w-]+\\.md)[\`*]*\\s?§ ?`, 'g');
  for (const m of text.matchAll(re)) {
    const heads = headingsByFile.get(m[1]);
    const rest = text
      .slice(m.index + m[0].length, m.index + m[0].length + 300)
      .split('\n')
      .map((l, i) => (i ? joinLine(l) : l))
      .join(' ');
    if (!heads) broken.push(`${m[1]}: no such file`);
    else if (!resolveCite(rest, heads)) broken.push(`${m[1]} §${rest.split('\n')[0].slice(0, 40)}`);
  }
  return broken;
}

/** The repo files to rewrite: tracked text files, minus the map's exclusions. */
function repoFiles(map) {
  const all = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean);
  const skip = map.exclude.map((p) => new RegExp(p));
  return all.filter((f) => /\.(md|mdx|js|mjs|cjs|ts|tsx|astro|json|ya?ml|sh)$/.test(f) && f !== map.doc && !skip.some((re) => re.test(f)));
}

function main(argv) {
  const mapPath = argv[argv.indexOf('--map') + 1];
  if (!argv.includes('--map') || !mapPath) {
    console.error('usage: node tools/split-doc.mjs --map <map.json> [--write]');
    return 2;
  }
  const write = argv.includes('--write');
  const map = JSON.parse(fs.readFileSync(path.join(ROOT, mapPath), 'utf8'));
  const oldText = fs.readFileSync(path.join(ROOT, map.doc), 'utf8');
  const { files, table, errors } = planSplit(oldText, map);
  errors.push(...verifySplit(oldText, files, map));
  const ctx = { doc: map.doc, dir: map.dir, table };
  const changed = new Map();
  const unresolved = [];
  let rewrites = 0;
  for (const f of repoFiles(map)) {
    const before = fs.readFileSync(path.join(ROOT, f), 'utf8');
    let after = before;
    if (before.includes(path.basename(map.doc)) || map.bareRefFiles.includes(f)) {
      const r = rewriteRefs(before, { ...ctx, bareMeansDoc: map.bareRefFiles.includes(f) });
      after = r.text;
      rewrites += r.rewrites;
      for (const u of r.unresolved) unresolved.push(`${f}: ${u}`);
    }
    for (const e of map.codeEdits.filter((c) => c.file === f)) {
      if (!after.includes(e.from)) errors.push(`${f}: code edit not found: ${e.from}`);
      after = after.replace(e.from, e.to);
    }
    if (after !== before) changed.set(f, after);
  }
  // Every rewritten citation, in the new files and the repo, names a file that holds it.
  const headingsByFile = new Map(map.files.map((f) => [f.file, table.filter((h) => h.file === f.file)]));
  for (const [f, t] of [...[...files].map(([n, t]) => [`${map.dir}/${n}`, t]), ...changed]) {
    for (const b of brokenCites(t, { dir: map.dir, headingsByFile })) errors.push(`${f}: broken citation ${b}`);
  }
  const lines = map.files.map((f) => `  ${f.file}: ${(files.get(f.file) ?? '').split('\n').length} lines`);
  console.log(`split-doc: ${map.doc} → ${map.files.length} files + index`);
  console.log(lines.join('\n'));
  console.log(`split-doc: ${rewrites} references rewritten in ${changed.size} files`);
  if (unresolved.length) console.log(`split-doc: ${unresolved.length} references left pointing at the index:\n  ${unresolved.join('\n  ')}`);
  if (errors.length) {
    console.error(`split-doc: ${errors.length} problems; nothing written:\n  ${errors.join('\n  ')}`);
    return 1;
  }
  if (!write) {
    console.log('split-doc: verified (dry run); pass --write to split');
    return 0;
  }
  fs.mkdirSync(path.join(ROOT, map.dir), { recursive: true });
  for (const [name, t] of files) {
    const dest = name === path.basename(map.doc) ? map.doc : `${map.dir}/${name}`;
    fs.writeFileSync(path.join(ROOT, dest), t);
  }
  for (const [f, t] of changed) fs.writeFileSync(path.join(ROOT, f), t);
  console.log('split-doc: written');
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
