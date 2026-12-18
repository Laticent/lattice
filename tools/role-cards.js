#!/usr/bin/env node
/**
 * Role cards (#4058 S3, cabina-core K4): what a session reads first, built from the core plus the
 * Lattice overlay, with a drift gate.
 *
 *   npm run role-cards              write engineering/roles/<role>.md from its two sources
 *   npm run role-cards -- --check   the drift gate (also run by build:check, `checkRoleCards`): exit 1
 *                                   on a stale card, a broken source, or a cited rule whose text
 *                                   changed since the cards were stamped
 *   npm run role-cards -- --stamp   write the cards and record the text of every rule they cite in
 *                                   engineering/roles/rules.lock.json: run it only after you re-read
 *                                   each changed rule and fixed any row whose meaning it moved
 *
 * The core (tools/cabina/core/roles/<role>.yaml) is the role in words any project and any coding host
 * can use: no commands, no paths, no product names. The overlay (engineering/roles/overlay/<role>.yaml)
 * adds Lattice's commands and the rule each row points to. A row's `do` (or `text`) is the core's words
 * followed by the overlay's, so the overlay can add to a core row but never change or drop one. An
 * overlay row whose id is not in the core is a Lattice-only row and brings its own `when`.
 *
 * Each `rule:` names a doc and a heading (`engineering/hard-rules.md §#31`). The gate hashes that
 * heading's section (to the next heading of the same or a higher level, fenced code skipped, whitespace
 * collapsed, so a reflow is not a change) and compares it with the lock. A changed rule fails until someone re-reads it and stamps.
 * `see:` names a tool or doc to open without binding the row to its text.
 */
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const YAML = require('yaml');

const ROOT = path.join(__dirname, '..');
const CORE_DIR = 'tools/cabina/core/roles';
const OVERLAY_DIR = 'engineering/roles/overlay';
const CARD_DIR = 'engineering/roles';
const LOCK = 'engineering/roles/rules.lock.json';
const ROLES = ['command-center', 'worker'];
const LISTS = { who: 'text', do: 'do', never: 'text' };
const ROW_KEYS = new Set(['id', 'when', 'do', 'text', 'rule', 'see', 'after']);
/** Words that tie a line to one project or host: they belong in the overlay, never the core. */
const NOT_CORE = /\bnpm\b|\bnode\b|tools\/|engineering\/|\.claude\/|\bLattice\b|\bGitHub\b|\bClaude\b|#\d|`/;

const read = (root, f) => fs.readFileSync(path.join(root, f), 'utf8');
const asList = (v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);

/**
 * The section under the first heading that starts with `heading`: to the next heading of the same or a
 * higher level, so a rule's subsections are part of it. A `#` line inside a fenced code block is not a
 * heading. Null when no heading matches. Pure.
 */
function ownText(text, heading) {
  const lines = text.split('\n');
  let fenced = false;
  const levels = lines.map((l) => {
    if (/^\s*(```|~~~)/.test(l)) fenced = !fenced;
    const m = !fenced && /^(#{1,6}) (.*)$/.exec(l);
    return m ? { level: m[1].length, text: m[2] } : null;
  });
  const i = levels.findIndex((h) => h?.text.startsWith(heading) && !/[A-Za-z0-9]/.test(h.text.charAt(heading.length)));
  if (i < 0) return null;
  let j = i + 1;
  while (j < lines.length && !(levels[j] && levels[j].level <= levels[i].level)) j++;
  return lines.slice(i, j).join('\n');
}

/**
 * Parse one source. A ` #` inside an unquoted value starts a YAML comment and silently cuts the rule's
 * words short (`the line is `ask #N``), so a comment after a value is refused: quote the value.
 */
function parseSource(text, file, problems) {
  const doc = YAML.parseDocument(text);
  if (doc.errors.length) throw new Error(`${file}: ${doc.errors[0].message}`);
  YAML.visit(doc, {
    Scalar(_, node) {
      if (node.comment) problems.push(`${file}: a value is cut short by "#${node.comment}"; quote the value`);
    },
  });
  return doc.toJS();
}

/** `engineering/x.md §Heading` → { file, heading }. */
function parseRule(cite) {
  const m = /^(\S+) §(.+)$/.exec(cite);
  return m ? { file: m[1], heading: m[2] } : null;
}

const fingerprint = (text) => crypto.createHash('sha256').update(text.replace(/\s+/g, ' ').trim()).digest('hex').slice(0, 16);

const OVERLAY_ONLY = new Set(['rule', 'see', 'after']);

/** The core's rows for one list, checked: no project words, no rules, ids unique. Pure. */
function coreRows(where, list, field, rows, problems) {
  const out = [];
  for (const row of asList(rows)) {
    const at = where('core', list, row);
    for (const k of Object.keys(row)) if (!ROW_KEYS.has(k) || OVERLAY_ONLY.has(k)) problems.push(`${at}: the core takes no \`${k}\` (rules and pointers live in the overlay)`);
    if (!row.id || out.some((r) => r.id === row.id)) problems.push(`${at}: needs a unique \`id\``);
    if (!row[field]) problems.push(`${at}: needs \`${field}\``);
    if (list === 'do' && !row.when) problems.push(`${at}: needs \`when\``);
    for (const k of ['when', field]) if (row[k] && NOT_CORE.test(row[k])) problems.push(`${at}: its \`${k}\` names a command, path, product or host; move that to the overlay`);
    out.push({ id: row.id, when: row.when, body: [row[field]], rule: [], see: [], core: true });
  }
  return out;
}

/** An overlay row on a core row adds words, rules and pointers, never a trigger or a place. Mutates `base`. */
function extendCoreRow(at, field, base, row, problems) {
  if (row.when || row.after) problems.push(`${at}: a core row's \`when\` and place are the core's; the overlay only adds \`${field}\`, \`rule\` and \`see\``);
  if (row[field]) base.body.push(row[field]);
  base.rule.push(...asList(row.rule));
  base.see.push(...asList(row.see));
}

/** Add one overlay row to `rows`: words appended to its core row, or a Lattice-only row placed `after` one. Pure on its inputs. */
function overlayRow(where, list, field, rows, row, problems) {
  const at = where('overlay', list, row);
  for (const k of Object.keys(row)) if (!ROW_KEYS.has(k)) problems.push(`${at}: unknown key \`${k}\``);
  const base = rows.find((r) => r.id === row.id);
  if (base?.core) return extendCoreRow(at, field, base, row, problems);
  if (!row.id || base) problems.push(`${at}: needs a unique \`id\``);
  if (base) return;
  if (!row[field] || (list === 'do' && !row.when)) problems.push(`${at}: an overlay-only row needs ${list === 'do' ? '`when` and ' : ''}\`${field}\``);
  const i = row.after ? rows.findIndex((r) => r.id === row.after) : rows.length - 1;
  if (row.after && i < 0) problems.push(`${at}: \`after: ${row.after}\` names no row`);
  rows.splice(i + 1, 0, { id: row.id, when: row.when, body: [row[field]], rule: asList(row.rule), see: asList(row.see), core: false });
}

/** Every combined row points to a rule it can name, and to no section by `see`. Pure. */
function rowProblems(role, list, rows) {
  const out = [];
  for (const r of rows) {
    const at = `card ${role} ${list}[${r.id}]`;
    if (!r.rule.length) out.push(`${at}: cites no \`rule\`; every row points to the rule that binds it`);
    for (const x of r.see) if (/§/.test(x)) out.push(`${at}: see "${x}" names a section; a section the row relies on is a \`rule\`, so the gate locks it`);
    for (const c of r.rule) if (!parseRule(c)) out.push(`${at}: rule "${c}" is not \`<path> §<heading>\``);
  }
  return out;
}

/** Combine one role's core and overlay into card rows. Pure. @returns {{card: object, problems: string[]}} */
function combine(role, core, overlay) {
  const problems = [];
  const where = (src, list, row) => `${src} ${role} ${list}[${row?.id ?? '?'}]`;
  if (core?.role !== role) problems.push(`core ${role}: \`role:\` must be "${role}"`);
  if (overlay?.role !== role) problems.push(`overlay ${role}: \`role:\` must be "${role}"`);
  if (core?.intro && NOT_CORE.test(core.intro)) problems.push(`core ${role} intro: names a command, path, product or host; move it to the overlay`);
  const card = { role, title: core?.title || role, intro: [core?.intro, overlay?.intro].filter(Boolean).join(' ') };
  for (const [list, field] of Object.entries(LISTS)) {
    const rows = coreRows(where, list, field, core?.[list], problems);
    for (const row of asList(overlay?.[list])) overlayRow(where, list, field, rows, row, problems);
    problems.push(...rowProblems(role, list, rows));
    card[list] = rows;
  }
  return { card, problems };
}

const cite = (c) => {
  const p = parseRule(c);
  return p ? `\`${p.file}\` §${p.heading}` : c;
};
const pointers = (r) => [...r.rule.map(cite), ...r.see.map((x) => `see ${x}`)].join('; ');
/** One table cell: one line, a backslash and a `|` escaped so neither breaks the row. */
const cell = (s) => String(s).replace(/\s*\n\s*/g, ' ').replace(/[\\|]/g, '\\$&').trim();

/** The card's markdown. Pure. */
function render(card) {
  const src = `\`${CORE_DIR}/${card.role}.yaml\` (the core) and \`${OVERLAY_DIR}/${card.role}.yaml\` (the Lattice overlay)`;
  const out = [
    `# Role card — ${card.title}`,
    '',
    `<!-- Generated by \`npm run role-cards\` from ${src}. Edit those, never this file. \`npm run role-cards -- --check\` (in build:check) fails on a stale card or a rule that changed since \`--stamp\`. -->`,
    '',
    card.intro,
    '',
    '## Who you are',
    '',
    ...card.who.map((r) => `- ${cell(r.body.join(' '))} (${pointers(r)})`),
    '',
    '## What you do',
    '',
    '| When… | Do | Full rule |',
    '|---|---|---|',
    ...card.do.map((r) => `| ${cell(r.when)} | ${cell(r.body.join(' '))} | ${cell(pointers(r))} |`),
    '',
    '## What you never do',
    '',
    ...card.never.map((r) => `- ${cell(r.body.join(' '))} (${pointers(r)})`),
    '',
  ];
  return out.join('\n');
}

/** Every role's card, its markdown, and each cited rule's fingerprint. Reads the tree under `root`. */
function build(root = ROOT) {
  const problems = [];
  const cards = {};
  const rules = {}; // cite -> { hash, by: [role list[id]] }
  for (const role of ROLES) {
    let core;
    let overlay;
    try {
      core = parseSource(read(root, `${CORE_DIR}/${role}.yaml`), `${CORE_DIR}/${role}.yaml`, problems);
      overlay = parseSource(read(root, `${OVERLAY_DIR}/${role}.yaml`), `${OVERLAY_DIR}/${role}.yaml`, problems);
    } catch (e) {
      problems.push(`role ${role}: ${e.message}`);
      continue;
    }
    const { card, problems: p } = combine(role, core, overlay);
    problems.push(...p);
    cards[role] = render(card);
    for (const list of Object.keys(LISTS)) {
      for (const r of card[list]) {
        for (const c of r.rule) {
          const at = parseRule(c);
          if (!at) continue;
          if (!rules[c]) {
            const file = path.join(root, at.file);
            const own = fs.existsSync(file) ? ownText(fs.readFileSync(file, 'utf8'), at.heading) : null;
            if (own === null) problems.push(`card ${role} ${list}[${r.id}]: rule "${c}" names no heading in ${at.file}`);
            else if (!own.split('\n').slice(1).join('').trim()) problems.push(`card ${role} ${list}[${r.id}]: rule "${c}" is a heading with no text of its own; cite the heading that holds the rule`);
            rules[c] = { hash: own === null ? null : fingerprint(own), by: [] };
          }
          rules[c].by.push(`${role} ${list}[${r.id}]`);
        }
      }
    }
  }
  return { cards, rules, problems };
}

/** The drift gate. Reads the tree under `root`. @returns {string[]} problems, empty when the cards hold. */
function roleCardProblems(root = ROOT) {
  const { cards, rules, problems } = build(root);
  for (const [role, text] of Object.entries(cards)) {
    const f = `${CARD_DIR}/${role}.md`;
    const on = fs.existsSync(path.join(root, f)) ? read(root, f) : null;
    if (on !== text) problems.push(`${f}: ${on === null ? 'missing' : 'stale or hand-edited'}; run \`npm run role-cards\``);
  }
  let lock = {};
  try {
    lock = JSON.parse(read(root, LOCK));
  } catch {
    problems.push(`${LOCK}: missing or not JSON; re-read every rule the cards cite, then \`npm run role-cards -- --stamp\``);
  }
  for (const [c, { hash, by }] of Object.entries(rules)) {
    if (hash === null) continue;
    if (!(c in lock)) problems.push(`rule "${c}" is not stamped (cited by ${by.join(', ')}): read it, then \`npm run role-cards -- --stamp\``);
    else if (lock[c] !== hash) problems.push(`rule "${c}" changed since the cards were stamped (cited by ${by.join(', ')}): re-read it, fix each row whose meaning moved in its core or overlay, then \`npm run role-cards -- --stamp\``);
  }
  for (const c of Object.keys(lock)) if (!(c in rules)) problems.push(`${LOCK}: "${c}" is cited by no card; \`npm run role-cards -- --stamp\` drops it`);
  return problems;
}

function write(root, { stamp }) {
  const { cards, rules, problems } = build(root);
  const fatal = problems.filter((p) => !/^rule "/.test(p));
  if (fatal.length) return { ok: false, problems: fatal };
  for (const [role, text] of Object.entries(cards)) fs.writeFileSync(path.join(root, `${CARD_DIR}/${role}.md`), text);
  if (stamp) {
    const lock = Object.fromEntries(Object.entries(rules).sort(([a], [b]) => a.localeCompare(b)).map(([c, r]) => [c, r.hash]));
    fs.writeFileSync(path.join(root, LOCK), `${JSON.stringify(lock, null, 2)}\n`);
  }
  return { ok: true, problems: [] };
}

function main(argv, root = ROOT) {
  if (argv.includes('--check')) {
    const problems = roleCardProblems(root);
    for (const p of problems) console.error(`role-cards: ${p}`);
    if (!problems.length) console.log(`role-cards: ${ROLES.length} cards current; every cited rule matches its stamp`);
    return problems.length ? 1 : 0;
  }
  const r = write(root, { stamp: argv.includes('--stamp') });
  for (const p of r.problems) console.error(`role-cards: ${p}`);
  if (r.ok) console.log(`role-cards: wrote ${ROLES.map((x) => `${CARD_DIR}/${x}.md`).join(', ')}${argv.includes('--stamp') ? ` and ${LOCK}` : ''}`);
  return r.ok ? 0 : 1;
}

module.exports = { ROLES, ownText, fingerprint, combine, render, build, roleCardProblems, main };

if (require.main === module) process.exit(main(process.argv.slice(2)));
