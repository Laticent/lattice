/**
 * One skill text, served right on every surface (engineering/decisions/2026-12-05-portable-skills.md).
 *
 * design/skills/*.md is the one spine. A skill names an action by its `lattice` CLI command, the
 * spelling every shell surface shares (npm users, the AI kit, the Claude Code plugin). Contributor
 * material, which only works in a clone of this repository, sits between
 *
 *   <!-- repo-only -->   …   <!-- /repo-only -->
 *
 * and each surface gets its own view:
 *
 *   cli     the npm package, the AI kit and the plugin: repo-only blocks stripped.
 *   studio  the Studio chat's read_guide: stripped, plus a "How to act here" table that maps each
 *           `lattice` command to the chat tool that does the same (design/skills/verbs.json).
 *
 * In this repository an agent reads design/skills/*.md as written; its .claude/skills pointer
 * (tools/skill-index.js) says that `lattice` is `node lattice.js` here and points at verbs.json.
 *
 * PURE and fs-free: the Studio imports it through Vite, and tools import it from Node, so every
 * surface makes its view with this one code path (HARD RULE #1).
 */

const OPEN = '<!-- repo-only -->';
const CLOSE = '<!-- /repo-only -->';

/**
 * Throws on an unbalanced or nested marker, so a typo cannot leak a block or swallow a skill, and on a
 * marker that is not alone on its line at column 0: an indented one would leave its indent behind and
 * re-nest the list item after the block.
 */
function checkMarkers(text, where = 'skill') {
  let depth = 0;
  for (const m of String(text).matchAll(/<!-- (\/?)repo-only -->/g)) {
    const src = String(text);
    const start = src.lastIndexOf('\n', m.index - 1) + 1;
    const end = src.indexOf('\n', m.index);
    if (src.slice(start, end === -1 ? undefined : end) !== m[0]) {
      throw new Error(`${where}: a repo-only marker must sit alone on its line at column 0 (line ${src.slice(0, m.index).split('\n').length})`);
    }
    depth += m[1] ? -1 : 1;
    if (depth < 0 || depth > 1) throw new Error(`${where}: repo-only markers are unbalanced or nested near offset ${m.index}`);
  }
  if (depth !== 0) throw new Error(`${where}: a repo-only block is never closed`);
}

/** The text with every repo-only block removed, and the blank lines it leaves folded to one. */
function stripRepoOnly(text, where) {
  const src = String(text);
  checkMarkers(src, where);
  // checkMarkers put every marker alone on its line, so a line walk finds the blocks exactly.
  let inBlock = false;
  const kept = [];
  for (const line of src.split('\n')) {
    if (line === OPEN) inBlock = true;
    else if (line === CLOSE) inBlock = false;
    else if (!inBlock) kept.push(line);
  }
  return kept.join('\n').replace(/\n{3,}/g, '\n\n');
}

/** The verbs a skill uses: each row of the table whose `match` pattern finds its command in the text. */
function verbsUsed(text, verbs) {
  return verbs.filter((v) => {
    if (!v.match) throw new Error(`verbs.json row "${v.cli}" has no match pattern`);
    return new RegExp(v.match).test(String(text));
  });
}

/** A Markdown table cell: backslash first, then pipe. The one escaper the skill indexes share (#15). */
function mdCell(s) {
  return String(s).replace(/\\/g, '\\\\').replace(/\|/g, '\\|');
}
const cell = mdCell;

/** The act table's heading. The Studio's read_guide keeps this section in a long guide's
 *  outline view (docs/src/components/studio/mastro-agent.ts docView), so both read this one string. */
const ACT_HEADING = 'How to act here';

/** The "How to act here" table for a surface, or '' when the skill uses no verb. */
function actTable(text, verbs, surface) {
  const used = verbsUsed(text, verbs);
  if (!used.length) return '';
  if (surface !== 'studio') throw new Error(`no act table for surface ${surface}`);
  const head = [`## ${ACT_HEADING}`, '', 'You are the Studio chat: you cannot run commands. Where this guide says to run a `lattice` command, do this instead.'];
  return [...head, '', '| To | The guide says | In the Studio |', '|---|---|---|', ...used.map((v) => `| ${cell(v.verb)} | \`${cell(v.cli)}\` | ${cell(v.studio)} |`), ''].join('\n');
}

/**
 * The skill as one surface serves it. `verbs` is design/skills/verbs.json's `verbs` array.
 * surface: 'cli' | 'studio'.
 */
function forSurface(text, verbs, surface, where) {
  const body = stripRepoOnly(text, where);
  if (surface === 'cli') return body;
  if (surface === 'studio') {
    const table = actTable(body, verbs, 'studio');
    return table ? `${body.trimEnd()}\n\n${table}` : body;
  }
  throw new Error(`unknown surface ${surface}`);
}

/**
 * Lines outside repo-only blocks that only work in a clone: an npm script, a repo tool, or a path
 * into the repository's source tree. Each finding is { line, text, kind }. The portability gate
 * (test/unit/tools/skill-portability.test.js) fails on any.
 */
const REPO_ONLY = [
  { kind: 'npm-script', re: /\bnpm run\b|(?<![\w-])(?:lint:deck|new:slide)\b/ },
  // A Claude Code harness tool: other agents, and Claude outside this repository's sessions, lack it.
  { kind: 'harness-tool', re: /\bSendUserFile\b/ },
  { kind: 'repo-tool', re: /\bnode (?:tools|test)\// },
  { kind: 'repo-path', re: /(?<![\w./-])(?:lib|tools|test|engineering|examples|spec|docs\/src|palettes)\/[\w.*<>-]/ },
  { kind: 'repo-path', re: /(?<![\w./-])design\/(?!skills\b|kit\b)[\w-]+\.md/ }, // regex-ok: recheck cannot model look-behind; it reads one character back, the look-ahead a fixed word, and [\w-]+ stops at the first `.`, so each start is tried once over one line
  { kind: 'repo-path', re: /(?<![\w./-])(?:dist\/(?:docs|engineering)\/|AGENTS\.md\b)/ },
];
function portabilityFindings(text, where) {
  const src = String(text);
  checkMarkers(src, where);
  const out = [];
  let inBlock = false;
  src.split('\n').forEach((line, i) => {
    // Text before an opening marker, or after a closing one, on the same line still counts.
    const parts = line.split(/(<!-- \/?repo-only -->)/);
    let visible = '';
    for (const p of parts) {
      if (p === OPEN) inBlock = true;
      else if (p === CLOSE) inBlock = false;
      else if (!inBlock) visible += p;
    }
    for (const { kind, re } of REPO_ONLY) {
      if (re.test(visible)) {
        out.push({ line: i + 1, text: line.trim(), kind });
        break;
      }
    }
  });
  return out;
}

// The five skills that build things (a theme, a finish, a component, a chart kind, its gallery)
// still author inside this repository. Plan slice S7 gives them a package path through
// `lattice packages`; until then they are repo-only by design: the portability gate skips them and
// the `lattice` plugin does not ship them.
const EXTENDING = Object.freeze(['theme.md', 'finish.md', 'component.md', 'chart-component.md', 'component-showcase.md']);

module.exports = { ACT_HEADING, EXTENDING, mdCell, OPEN, CLOSE, checkMarkers, stripRepoOnly, verbsUsed, actTable, forSurface, portabilityFindings };
