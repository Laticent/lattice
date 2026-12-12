// Write a generated agent index as a one-screen root page plus one file per area.
//
// The three big generated indexes (capabilities, decisions, gotchas) are meant to be grepped,
// but nothing stops an agent from opening one whole, and at 70–206 KB that one read cost
// 18k–57k tokens. Each now keeps its old path as a small root page (what the index is, how to
// look something up, one row per area) and puts the rows in `dist/engineering/<name>/<area>.md`,
// so a whole read costs one area, and `grep -rn <term> dist/engineering/<name>/` finds the row.
// Evidence: engineering/decisions/2026-12-11-split-agent-indexes.md.
//
//   const { writeSplitIndex, areaTable, runs } = require('./lib/split-index');
//   writeSplitIndex(OUT, rootText, [{ slug: 'css', body: '# …' }]);

const fs = require('node:fs');
const path = require('node:path');

// The root page is the one an agent is routed to, so it has to stay one screen. It holds one row
// per page, so it grows with the corpus by about one row per 16 KB of entries; this cap is what
// notices when it needs a bigger page or a shorter preamble.
const ROOT_CAP = 6000;

/** Rough token cost, the same bytes ÷ 4 the context-cost table in development.md uses. */
const tokens = (text) => Math.round(Buffer.byteLength(text, 'utf8') / 4);

/** The area directory a root file owns: `dist/engineering/gotchas.md` → `dist/engineering/gotchas`. */
const areaDir = (out) => out.replace(/\.md$/, '');

/**
 * The root page's area table.
 * @param {string} dirName the area directory's name, relative to the root page (`gotchas`)
 * @param {{ slug: string, title: string, rows: number, body: string }[]} parts
 */
function areaTable(dirName, parts) {
  const lines = ['| Area | File | Rows | ~Tokens |', '|---|---|--:|--:|'];
  for (const p of parts) {
    const file = `${dirName}/${p.slug}.md`;
    lines.push(`| ${p.title} | [${file}](${file}) | ${p.rows} | ${tokens(p.body).toLocaleString('en-US')} |`);
  }
  return lines.join('\n');
}

/**
 * Cut an ordered list of rows into runs of at most `cap` bytes each, filling each run in order before
 * starting the next; only a single row bigger than `cap` makes a run over it. Order is kept, so a
 * reader browsing an A–Z run knows which page holds a name.
 * @param {string[]} rows
 * @param {number} cap
 * @returns {string[][]}
 */
function runs(rows, cap) {
  const out = [];
  let run = [];
  let size = 0;
  for (const r of rows) {
    const n = Buffer.byteLength(r, 'utf8') + 1;
    if (run.length && size + n > cap) {
      out.push(run);
      run = [];
      size = 0;
    }
    run.push(r);
    size += n;
  }
  if (run.length) out.push(run);
  return out;
}

/** Problems with a rendered root page: today, only its size. */
function rootProblems(name, root, cap = ROOT_CAP) {
  const size = Buffer.byteLength(root, 'utf8');
  if (size <= cap) return [];
  return [
    `the ${name} root page is ${size} bytes, over the ${cap}-byte cap: it is the page agents are ` +
      'routed to, so it must stay one screen. Shorten its preamble, merge small areas, or raise the page cap ' +
      'in its generator so fewer pages are listed.',
  ];
}

/**
 * Write the root page and its area files, and delete area files no longer produced, so a
 * renamed or emptied area never leaves a stale copy behind for grep to find.
 * @param {string} out the root page's path (`…/dist/engineering/gotchas.md`)
 * @param {string} root the root page's text
 * @param {{ slug: string, body: string }[]} parts
 */
function writeSplitIndex(out, root, parts) {
  const dir = areaDir(out);
  fs.mkdirSync(dir, { recursive: true });
  const keep = new Set(parts.map((p) => `${p.slug}.md`));
  for (const f of fs.readdirSync(dir)) if (f.endsWith('.md') && !keep.has(f)) fs.rmSync(path.join(dir, f));
  for (const p of parts) fs.writeFileSync(path.join(dir, `${p.slug}.md`), p.body);
  fs.writeFileSync(out, root);
}

module.exports = { writeSplitIndex, areaTable, runs, rootProblems, areaDir, tokens, ROOT_CAP };
