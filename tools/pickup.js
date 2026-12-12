#!/usr/bin/env node
/**
 * `npm run pickup -- <branch>`: what a worker needs to pick a line of work up cold, in one screen.
 * It prints the baton (as `npm run baton -- status` reads it), the PR's living handoff comment (its
 * BATON block, the 🎯 continuation card, and the TRAPS, UNVERIFIED, CAVEATS, CLAIMS, DECISIONS and OWNER
 * ANSWERS lists), whether the branch moved past the comment's `head:`, and the first action. It
 * replaces reading the relay rules to find out where a line stands; the rules themselves stay in
 * engineering/workflow/relay.md §Relay, and the first action names the one to follow (#4058 S2).
 *
 * Usage: npm run pickup -- [branch] [--pr N]     branch defaults to the current one
 * Exit: 0 printed · 3 GitHub could not be read · 64 bad arguments.
 * Read-only: it never takes the baton; `npm run baton -- take` does.
 */
const { execFileSync } = require('node:child_process');
const relay = require('./relay-core');

/** The living comment's lists, by their bold headings (relay-core `buildLivingBody`). */
const LISTS = ['OWNER ANSWERS', 'DECISIONS', 'TRAPS', 'UNVERIFIED', 'CAVEATS', 'CLAIMS'];

/** `{title: [items]}` for each list the body carries. Pure. */
function livingLists(body) {
  const out = {};
  const lines = String(body || '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = /^\*\*([A-Z ]+)\*\*$/.exec(lines[i].trim());
    if (!m || !LISTS.includes(m[1])) continue;
    const items = [];
    for (let j = i + 1; j < lines.length && /^- /.test(lines[j]); j++) items.push(lines[j].slice(2).trim());
    out[m[1]] = items;
  }
  return out;
}

/** The 🎯 continuation card: the first fenced block after the BATON block that starts with 🎯. Pure. */
function continuationCard(body) {
  const blocks = [...String(body || '').matchAll(/```\n([\s\S]*?)\n```/g)].map((m) => m[1]);
  return blocks.find((b) => b.trimStart().startsWith('🎯')) || null;
}

/** The first action, from the baton verdict and the comment. Pure. */
function firstAction({ branch, verdict, exists, open, pr, parsed, comment, moved }) {
  if (!exists) return `a new line of work: branch from main, push, open a draft PR (engineering/workflow/relay.md §Relay rule 6)`;
  if (!open) return `${branch} has no open PR: open a draft before any work (§Relay rule 6)`;
  if (verdict.state === 'held') return `stop: ${verdict.holder || 'another session'} holds the baton. Read the comment above; only its release or the owner's "take over" frees it (§Relay rule 3)`;
  const take = verdict.state === 'free' ? `npm run baton -- take ${branch}, then ` : '';
  if (!comment) return `${take}write the living comment: npm run card -- --living ${pr} <card.yml> (§Relay rule 6)`;
  const tail = moved ? ' The branch moved past the comment\'s head: read the commits since before you trust it.' : '';
  return `${take}${parsed?.next ? `do next: ${parsed.next}` : 'read the 🎯 card for the next step'}.${tail}`;
}

/** Build the printout. Every outside dependency is injected (HARD RULE #32). @returns {string} */
function pickup({ branch, pr = null, api = relay.ghApi, git = null, env = process.env, now = Date.now() }) {
  const read = git || relay.headReader({ verb: 'status', fetch: true, git: false }, relay.readHead, api);
  const baton = relay.readBaton({ branch, pr, me: relay.sessionId(env), fetch: true, api, git: read });
  const { exists, head, open, comment, parsed, verdict } = baton;
  const n = baton.pr;
  const out = [`PICKUP · ${branch}${n ? ` · PR #${n} https://github.com/${relay.REPO}/pull/${n}` : ''}`];
  out.push(`BATON ${verdict.state.toUpperCase()}: ${verdict.reason}`);
  const moved = Boolean(parsed?.head && head?.sha && !head.sha.startsWith(parsed.head));
  if (comment) {
    out.push(`LIVING edited ${relay.ago(now - comment.updatedAt)} ago${comment.url ? ` ${comment.url}` : ''}`);
    const kv = [
      ['holder', parsed?.holder && `${parsed.holder}${parsed.session ? ` · ${parsed.session}` : ''}`],
      ['checkpoint', parsed?.checkpoint],
      ['head', parsed?.head && `${parsed.head}${moved ? ` (the tip is now ${head.sha.slice(0, 7)})` : ''}`],
      ['goal', parsed?.goal],
      ['waits on', parsed?.waitsOn],
      ['unblocks', parsed?.unblocks],
      ['parked', parsed?.gate],
      ['paused', parsed?.pause],
      ['next', parsed?.next],
    ];
    for (const [k, v] of kv) if (v) out.push(`  ${k}: ${v}`);
    const card = continuationCard(comment.body);
    const lists = livingLists(comment.body);
    // An older or hand-written comment: say it could not be read, never that it holds nothing.
    if (!parsed?.head && !card && !Object.keys(lists).length) {
      out.push('  its format is not the BATON block pickup reads: open the comment and read it whole');
    } else {
      if (card) out.push('', card);
      for (const title of LISTS) {
        if (lists[title]?.length) out.push('', `${title} (${lists[title].length})`, ...lists[title].map((t) => `  - ${t}`));
      }
      if (!lists.TRAPS?.length) out.push('', 'TRAPS none recorded');
      if (!lists.UNVERIFIED?.length) out.push('UNVERIFIED none recorded');
    }
  } else if (n) {
    out.push(`LIVING none on PR #${n}`);
  }
  out.push('', `FIRST ${firstAction({ branch, verdict, exists, open, pr: n, parsed, comment, moved })}`);
  return out.join('\n');
}

function currentBranch() {
  try {
    return execFileSync('git', ['symbolic-ref', '--short', '-q', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  let branch = '';
  let pr = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--pr') pr = Number(argv[++i]);
    else if (argv[i].startsWith('--') || branch) {
      console.error(`pickup: unknown argument ${argv[i]}\nusage: npm run pickup -- [branch] [--pr N]`);
      process.exit(64);
    } else branch = argv[i];
  }
  branch = (branch || currentBranch()).replace(/^(refs\/heads\/)?(origin\/)?/, '');
  if (!branch || (pr !== null && !Number.isInteger(pr))) {
    console.error('usage: npm run pickup -- [branch] [--pr N]');
    process.exit(64);
  }
  try {
    console.log(pickup({ branch, pr }));
  } catch (err) {
    console.error(`pickup: ${(err.message || String(err)).split('\n')[0]}`);
    process.exit(err instanceof relay.RelayError ? err.code || 3 : 3);
  }
}

module.exports = { pickup, livingLists, continuationCard, firstAction };
