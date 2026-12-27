/**
 * The real state of each PR a 🗺️ plan card claims a state for: `open`, `merged` or `closed`, read
 * from GitHub with one `gh api` call per PR. A PR that cannot be read is left out, and the renderer
 * refuses the card (tools/agent-card.js renderPlan), so a claim is never posted unchecked.
 * `exec` is injectable so tests run without a network.
 */
const { spawnSync } = require('node:child_process');
const { describeExit } = require('./spawn-exit');

const ghExec = (args) => spawnSync('gh', args, { encoding: 'utf8', timeout: 20_000 });

/** "https://github.com/Owner/repo" → "Owner/repo". */
const slug = (repo) => String(repo).replace(/^https:\/\/github\.com\//, '');

/**
 * @returns {Record<number, 'open'|'merged'|'closed'|{error: string}>} a PR that could not be read
 *   carries why (gh missing, not found, no auth), and the renderer prints it in the refusal.
 */
function prStates(card, repo, exec = ghExec) {
  const numbers = [...new Set((card?.card === 'plan' && Array.isArray(card.slices) ? card.slices : []).filter((s) => s?.state && s.number).map((s) => s.number))];
  const out = {};
  for (const n of numbers) {
    const r = exec(['api', `repos/${slug(repo)}/pulls/${n}`, '--jq', '[.state, (.merged_at != null)] | @tsv']);
    if (r.status !== 0 || !r.stdout) {
      out[n] = { error: r.error?.code || String(r.stderr || '').trim().split('\n')[0] || `gh ${describeExit(r)}` };
      continue;
    }
    const [state, merged] = r.stdout.trim().split('\t');
    out[n] = merged === 'true' ? 'merged' : state;
  }
  return out;
}

module.exports = { prStates };
