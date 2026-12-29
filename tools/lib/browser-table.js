/**
 * The 🚦 card's browser table (engineering/workflow/pre-merge-card.md §Pre-merge card, "The browser
 * table"; owner, 2026-12-28, via the command center). A card for a change a browser runs carries one row
 * per browser and one column per claim; a change no browser runs says so in one line. Pure and fs-free:
 * `tools/agent-card.js` calls it, and `tools/card.js` decides from the PR's date whether it is required.
 */

/** The four rows, in print order: the YAML key and the label the owner reads. */
const BROWSERS = [
  { key: 'chromium', label: 'Chromium' },
  { key: 'firefox', label: 'Firefox' },
  { key: 'webkit', label: 'WebKit (Linux, Playwright)' },
  { key: 'iphone_simulator', label: 'iPhone Simulator' },
];

/** Cards for PRs opened from this day on must carry the table; earlier PRs get a warning. */
const BROWSERS_REQUIRED_FROM = '2026-12-29T00:00:00Z';

/** Whether a PR opened at `createdAt` must carry the table. No date (a `--body` file) means it must. */
const browsersRequired = (createdAt) => !createdAt || String(createdAt) >= BROWSERS_REQUIRED_FROM;

/** The kinds of work a browser runs (tools/work-kinds.js; Studio Desktop is a webview): their cards cannot say "no browser surface". */
const BROWSER_KINDS = ['studio ui', 'docs site', 'export', 'desktop'];

// Lower case, as the card's YAML writes it: the plain-words check refuses PASS in capitals anyway.
const NONE = /^no browser surface:\s*\S/;
// A link with a space, "|", "(" or ")" would break the Markdown table, so it is refused, not escaped.
const RUN = /^(pass|fail)\s+(https:\/\/[^\s|()<>]+)$/;
const UNVERIFIED = /^unverified:\s*(\S.*)$/;

/** One cell's { result, run?, why? }, or null when it is none of the three shapes. */
function parseCell(text) {
  const t = String(text ?? '').trim();
  const run = RUN.exec(t);
  if (run) return { result: run[1].toLowerCase(), run: run[2] };
  const un = UNVERIFIED.exec(t);
  if (un) return { result: 'unverified', why: un[1].trim() };
  return null;
}

/**
 * Every problem with a card's `browsers` value. `kinds` are the kinds from git, `plan` the PR body's parsed
 * proof plan (or undefined when it was not read), `required` whether a missing table is refused.
 */
function browserErrors(browsers, { kinds = [], plan, required = true } = {}) {
  if (browsers === undefined) {
    return required
      ? ['browsers: add the browser table, one row per claim with a cell for chromium, firefox, webkit and iphone_simulator, or "no browser surface: <why>" when no browser runs the change']
      : [];
  }
  if (typeof browsers === 'string') {
    if (!NONE.test(browsers.trim())) return ['browsers: a one-line value is "no browser surface: <why>"; otherwise give the table'];
    const ran = (kinds || []).filter((k) => BROWSER_KINDS.includes(k));
    if (ran.length) return [`browsers: this branch is ${ran.join(', ')} work, which a browser runs; give the table, not "no browser surface"`];
    return [];
  }
  const errors = [];
  const seen = new Set();
  for (const row of browsers) {
    if (seen.has(row.claim)) errors.push(`browsers: claim ${row.claim} appears twice`);
    seen.add(row.claim);
    if (plan && !plan.claims.some((c) => c.n === row.claim)) {
      errors.push(`browsers: claim ${row.claim} is not in the PR body's proof plan`);
    }
    for (const b of BROWSERS) {
      const cell = parseCell(row[b.key]);
      if (row[b.key] === undefined) errors.push(`browsers: claim ${row.claim} has no ${b.key} cell; give pass or fail with a run link, or "unverified: <why>"`);
      else if (!cell) errors.push(`browsers: claim ${row.claim}, ${b.key}: write "pass <https run link>", "fail <https run link>" (lower case; no space, "|" or parentheses in the link) or "unverified: <why>"`);
    }
  }
  return errors;
}

/** The one line inside the fence: the tally, or the "no browser surface" line as written. */
function browserSummary(browsers) {
  if (typeof browsers === 'string') return browsers.trim();
  const n = { pass: 0, fail: 0, unverified: 0 };
  for (const row of browsers) for (const b of BROWSERS) n[parseCell(row[b.key]).result] += 1;
  return `pass ${n.pass} · fail ${n.fail} · UNVERIFIED ${n.unverified}; the table is under the card`;
}

// Escape the backslash first, so a reason's own "\" cannot undo the "|" escape after it.
const md = (s) => String(s).replace(/\\/g, '\\\\').replace(/\|/g, '\\|');

/** The Markdown table printed under the fence, where its run links can be clicked; '' for a one-line value. */
function browserTable(browsers) {
  if (typeof browsers === 'string') return '';
  const head = `| Browser | ${browsers.map((r) => `Claim ${r.claim}`).join(' | ')} |`;
  const rule = `|---|${browsers.map(() => '---').join('|')}|`;
  const rows = BROWSERS.map((b) => {
    const cells = browsers.map((r) => {
      const c = parseCell(r[b.key]);
      return c.result === 'unverified' ? `UNVERIFIED: ${md(c.why)}` : `[${c.result}](${c.run})`;
    });
    return `| ${b.label} | ${cells.join(' | ')} |`;
  });
  return ['**Browsers**, one column per claim:', '', head, rule, ...rows].join('\n');
}

module.exports = {
  BROWSERS,
  BROWSER_KINDS,
  BROWSERS_REQUIRED_FROM,
  browsersRequired,
  browserErrors,
  browserSummary,
  browserTable,
  parseCell,
};
