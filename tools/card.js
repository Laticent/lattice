#!/usr/bin/env node
/**
 * Agent card generator — validate a card's YAML and print the finished card.
 * The author-facing way to build the 🚦 pre-merge, 📋 standup, 🎯 continuation
 * and ❓ decision cards, the 🛰️ fleet board, a desk's 📶 completion meter and the 🗺️ plan:
 * you write the facts, this wraps them to 38 columns,
 * puts the layout and the CAPS in place, and fences the result. Contract:
 * engineering/workflow/post-merge.md §One layout for all four cards.
 *
 * Usage:
 *   npm run card -- card.yml          # print the fenced card
 *   npm run card -- --base main card.yml   # pre-merge: diff the GROWTH section against another ref
 *   npm run card -- --no-growth card.yml   # pre-merge: leave the GROWTH section out (never the FENCE)
 *   npm run card -- --check card.yml  # validate only
 *   npm run card -- --body pr.md card.yml  # pre-merge: read the PR body (its proof plan) from a file, not GitHub
 *   npm run card -- --table fleet.yml # fleet board as one markdown table
 *   cat card.yml | npm run card -- -  # read YAML from stdin
 *   npm run card -- --living 3427 card.yml   # create or edit PR #3427's living record from a card
 *   npm run card -- --living 3427            # the same, generated from handoffs.d/<slug>/HANDOFF.md
 *
 * Signature (engineering/decisions/2026-11-22-two-person-relay.md, D3): with LATTICE_ACTOR set to a
 * key in `.github/actors.json`, the printed card ends with `— <name> · session_<id>`, the line that
 * goes above the usual footers. Unset: the card prints unsigned with a one-line warning on stderr.
 * Set to a key the roster lacks: the card is refused (exit 1) with how to set it. `--check` signs
 * nothing.
 *
 * Living comment (engineering/workflow/relay.md §Relay): `--living <PR>` posts the card as the PR's one
 * `<!-- relay-handoff -->` comment, under a BATON block, editing it in place if it exists. Only the
 * baton holder may (push first). The YAML may carry a `relay:` block (`decisions`, `answers`, `traps`,
 * `unverified`, `caveats`, `claims` lists; engineering/workflow/relay.md §Session rotation) that prints under the card; it is read only with `--living`, and `--check`
 * validates it so the living card can be dry-run first.
 *
 * Exit codes:
 *   0  the card is valid and was printed
 *   1  the card is invalid; every problem is listed on stderr
 *   2  usage error (no file, unreadable file, or YAML that does not parse)
 */

const fs = require('node:fs');
const YAML = require('yaml');
const { renderCard, renderFleetTable } = require('./agent-card');
const { loadDesks, loadProject, loadPlainWords } = require('./fleet-meta');

function usage(message) {
  if (message) console.error(`card: ${message}`);
  console.error('usage: npm run card -- [--check] [--table] <card.yml | ->');
  process.exit(2);
}

const args = process.argv.slice(2);
const check = args.includes('--check');
const noGrowth = args.includes('--no-growth');
let bodyFile = null;
const table = args.includes('--table');
let growthBase = 'origin/main';
let livingPr = null;
// `--changed a,b` gives the branch's changed files instead of reading git and the working tree. Tests only, under
// LATTICE_CARD_TEST=1 ('' is none).
let changedOverride = null;
const files = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--check' || a === '--no-growth' || a === '--table') continue;
  if (a === '--living') {
    livingPr = Number(args[++i]);
    if (!Number.isInteger(livingPr) || livingPr <= 0) usage('--living needs a pull request number, e.g. --living 3427');
    continue;
  }
  if (a === '--changed' || a.startsWith('--changed=')) {
    // Tests only: on a real card it would hide the kinds the plan's interaction claims are held against (#28).
    if (process.env.LATTICE_CARD_TEST !== '1') usage('--changed is for tests (set LATTICE_CARD_TEST=1); a real card reads the changed files from git');
    const value = a === '--changed' ? args[++i] : a.slice('--changed='.length);
    if (value === undefined || value.startsWith('--')) usage('--changed needs a comma-separated list of paths (empty for none), e.g. --changed docs/a.ts,tools/b.js');
    changedOverride = value.split(',').filter(Boolean);
    continue;
  }
  if (a === '--body') {
    bodyFile = args[++i];
    if (!bodyFile || bodyFile.startsWith('--')) usage('--body needs a file holding the PR body, e.g. --body pr-body.md');
    continue;
  }
  if (a === '--base' || a.startsWith('--base=')) {
    const value = a === '--base' ? args[++i] : a.slice('--base='.length);
    if (!value || value.startsWith('--')) usage('--base needs a git ref, e.g. --base origin/main');
    growthBase = value;
    continue;
  }
  files.push(a);
}
// With no card file, the living record is generated from the branch's HANDOFF.md (H5: one source).
if (livingPr && files.length === 0 && !check) process.exit(require('./handoff').run(['record', String(livingPr)]));
// While HANDOFF.md exists it is the one source: a YAML card would overwrite the record lines restore reads.
if (livingPr && !check) {
  const { handoffPath } = require('./handoff');
  let own = null;
  try {
    own = handoffPath(process.cwd());
  } catch {}
  if (own && fs.existsSync(own)) usage(`${require('node:path').relative(process.cwd(), own)} exists, so the living record is generated from it: npm run checkpoint, or npm run card -- --living ${livingPr} with no card file`);
}
if (files.length !== 1) usage('give exactly one card file (or - for stdin)');

let source;
try {
  source = fs.readFileSync(files[0] === '-' ? 0 : files[0], 'utf8');
} catch (err) {
  usage(`cannot read ${files[0]}: ${err.message}`);
}

/**
 * A trailing `#` comment on a value cuts the value there: `state: merged # PR 12`
 * keeps "merged" and drops the rest, and a bare `#2778` does the same. Refuse
 * any trailing comment so the card never prints a sentence with its tail gone.
 * Comments on their own line above a key are fine.
 */
function swallowedReferences(node, path = [], found = []) {
  if (YAML.isScalar(node)) {
    if (node.comment) {
      const where = path.join('.') || '(root)';
      const cutAt = `${node.value} #${node.comment.trim()}`.slice(0, 40);
      found.push(`${where}: "${cutAt}" has a trailing # comment that cuts the value; put the whole value in quotes, or move the comment to its own line`);
    }
  } else if (YAML.isMap(node)) {
    for (const pair of node.items) swallowedReferences(pair.value, [...path, String(pair.key)], found);
  } else if (YAML.isSeq(node)) {
    for (let i = 0; i < node.items.length; i++) swallowedReferences(node.items[i], [...path, i], found);
  }
  return found;
}

let doc;
try {
  doc = YAML.parseDocument(source);
} catch (err) {
  usage(`the YAML does not parse: ${err.message.split('\n')[0]}`);
}
if (doc.errors.length) usage(`the YAML does not parse: ${doc.errors[0].message.split('\n')[0]}`);
const cut = swallowedReferences(doc.contents);
if (cut.length) {
  console.error('card: not valid, fix these and run again:');
  for (const e of cut) console.error(`  - ${e}`);
  process.exit(1);
}
const card = doc.toJS();

// The living comment's extra lists ride in a `relay:` block the card schema does not know.
// The brief's sections 2-5 (workflow/relay.md §Session rotation), in the order the living comment prints them.
const RELAY_LISTS = ['decisions', 'answers', 'traps', 'unverified', 'caveats', 'claims'];
let relayExtra = {};
if (card && Object.hasOwn(card, 'relay')) {
  // --check validates the block too, so the exact living card can be dry-run before it is posted.
  const ok =
    (livingPr || check) &&
    card.relay &&
    typeof card.relay === 'object' &&
    Object.entries(card.relay).every(
      ([k, v]) => RELAY_LISTS.includes(k) && Array.isArray(v) && v.every((t) => typeof t === 'string' && t.trim()),
    );
  if (!ok) {
    console.error('card: not valid, fix these and run again:');
    console.error(`  - relay: is read only with --living (or validated with --check), and holds only ${RELAY_LISTS.join(' / ')} lists of strings`);
    process.exit(1);
  }
  relayExtra = card.relay;
  delete card.relay;
}

// The pre-merge card's GROWTH section comes from git, never from the YAML (owner's D3, 2026-11-19):
// what this branch adds and removes against the base, by kind. tools/pr-growth.js.
for (const field of ['growth', 'kinds']) {
  if (card && Object.hasOwn(card, field)) {
    console.error('card: not valid, fix these and run again:');
    console.error(`  - ${field}: is read from git by npm run card; remove it from the YAML`);
    process.exit(1);
  }
}
if (card && card.card === 'pre-merge' && !noGrowth && !check) {
  try {
    card.growth = require('./pr-growth').growth({ base: growthBase });
  } catch (err) {
    console.error(`card: could not read growth from git against ${growthBase} (${err.message.split('\n')[0]}); pass --base <ref> or --no-growth`);
    process.exit(1);
  }
}
// The kinds of work the branch touches, from the same diff (tools/work-kinds.js): printed on the card, read
// by /confidence to tag a miss, and held against the plan's interaction claims below.
// --check reads them too, so it refuses what the real run would; there, a git failure is a warning.
if (card && card.card === 'pre-merge') {
  try {
    card.kinds = require('./work-kinds').kindsOf(changedOverride ?? require('./evidence-plan').changedFiles(growthBase));
  } catch (err) {
    console.error(`card: could not read the changed files from git against ${growthBase} (${err.message.split('\n')[0]}); pass --base <ref>`);
    if (!check) process.exit(1);
  }
}

// The FENCE comes from git too (tools/lib/fence.js; engineering/decisions/2026-11-16-blessing-invariants-attribution.md
// §7): a record or measuring tool this branch edits. It is computed even with --no-growth, so it cannot be
// skipped, and a card that touches the fence must carry `fence_ask`, the line the owner answers.
if (card && Object.hasOwn(card, 'fence')) {
  console.error('card: not valid, fix these and run again:');
  console.error('  - fence: is read from git by npm run card; remove it from the YAML');
  process.exit(1);
}
// --check computes it too, so a dry run refuses what the real one would; only there may a git failure skip it.
if (card && card.card === 'pre-merge') {
  try {
    card.fence = require('./lib/fence').fence({ base: growthBase });
  } catch (err) {
    const why = `could not read the fence from git against ${growthBase} (${err.message.split('\n')[0]})`;
    if (!check) {
      console.error(`card: ${why}; pass --base <ref>`);
      process.exit(1);
    }
    console.error(`card: --check: ${why}; the fence was not checked`);
  }
}

// The proof plan comes from the PR body (tools/lib/proof-plan.js; workflow/pre-merge-card.md §Proof plan
// first): written before the code, it says what each claim must be proven on, and the card's `plan:` rows
// answer it claim by claim. `--body <file>` reads the body from a file instead of GitHub.
if (card && Object.hasOwn(card, 'proof_plan')) {
  console.error('card: not valid, fix these and run again:');
  console.error('  - proof_plan: is read from the PR body by npm run card; remove it from the YAML');
  process.exit(1);
}
if (card?.card === 'pre-merge' && Number.isInteger(card.pr)) {
  const pp = require('./lib/proof-plan');
  let pr;
  if (bodyFile) {
    try {
      pr = { body: fs.readFileSync(bodyFile, 'utf8') };
    } catch (err) {
      usage(`cannot read ${bodyFile}: ${err.message}`);
    }
  } else {
    pr = pp.readPrBody(loadProject().repo, card.pr);
  }
  // Like the fence: only --check may go on without it, and it says the plan was not checked.
  if (pr.error && !check) {
    console.error(`card: could not read PR #${card.pr}'s body from GitHub (${pr.error}); pass --body <file>`);
    process.exit(1);
  }
  const plan = pr.error ? null : pp.parsePlan(pr.body);
  if (pr.error) console.error(`card: --check: could not read PR #${card.pr}'s body (${pr.error}); the proof plan was not checked (pass --body <file>)`);
  else if (plan || pp.planRequired(pr.createdAt)) card.proof_plan = plan;
  else console.error(`card: warning: PR #${card.pr} was opened before ${pp.PLAN_REQUIRED_FROM.slice(0, 10)} and has no proof plan; the plan was not checked`);
  // A diff that spans kinds owes an interaction claim per pair; a PR opened before the rule gets a warning.
  const missing = pp.interactionErrors(plan, card.kinds);
  // A --body file carries no date, so the rule holds; without --body the PR's own date decides.
  const unknownDate = bodyFile ? ' (--body has no PR date, so the rule holds; drop --body to read the date from GitHub)' : '';
  if (missing.length && pp.interactionRequired(pr.createdAt)) plan.errors.push(...missing.map((e) => e + unknownDate));
  else for (const e of missing) console.error(`card: warning: ${e} (PR opened before ${pp.INTERACTION_REQUIRED_FROM.slice(0, 10)}, so not refused)`);
}

// The desk registry names every `desk:` item on a fleet board (engineering/fleet/desks.json).
// The project's own values (engineering/fleet/project.json): where PR links point, and the
// budget metrics a 🗺️ plan may name. The plain-words list (engineering/fleet/plain-words.json)
// the 🚦 and ❓ cards are held to. The renderer holds none of them.
// Only the 🚦 and ❓ cards read the list, so a broken list file never blocks a standup or a board.
let plainWords;
if (!table && ['pre-merge', 'decision'].includes(card?.card)) {
  try {
    plainWords = loadPlainWords();
  } catch (err) {
    console.error(`card: ${err.message}`);
    process.exit(2);
  }
}
const opts = { desks: loadDesks(), ...loadProject(), plainWords };
// A 🗺️ plan's claimed PR states are checked against GitHub here, so the renderer stays fs- and network-free.
if (card?.card === 'plan') opts.prStates = require('./lib/pr-states').prStates(card, opts.repo);
const result = table ? renderFleetTable(card, opts) : renderCard(card, opts);
if (!result.ok) {
  console.error('card: not valid, fix these and run again:');
  for (const e of result.errors) console.error(`  - ${e}`);
  process.exit(1);
}
if (check) {
  console.log(`card: OK (${card.card}, ${result.lines.length} lines)`);
  process.exit(0);
}
const relay = require('./relay-core');
let actor;
try {
  actor = relay.resolveActor(process.env, relay.loadRoster());
} catch (err) {
  console.error(`card: cannot read the actor roster: ${err.message}`);
  process.exit(1);
}
if (actor.status === 'invalid') {
  console.error(`card: not signed: ${actor.message}`);
  process.exit(1);
}
const sign = actor.status === 'ok' ? relay.signature(actor.name, relay.sessionId(process.env)) : null;
if (actor.status === 'unset') console.error(`card: warning: ${actor.message}`);
if (livingPr) {
  try {
    const { url, created } = relay.postLiving({
      pr: livingPr,
      card,
      extra: relayExtra,
      cardText: result.text,
      signatureLine: sign,
      holderName: actor.status === 'ok' ? actor.name : null,
      env: process.env,
    });
    console.log(`card: living comment ${created ? 'created' : 'updated'}: ${url}`);
  } catch (err) {
    console.error(`card: --living ${livingPr}: ${err.message}`);
    process.exit(err instanceof relay.RelayError ? err.code : 3);
  }
} else {
  console.log(sign ? `${result.text}\n\n${sign}` : result.text);
}
