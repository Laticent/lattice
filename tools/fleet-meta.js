/**
 * Fleet metadata: the desk registry (engineering/fleet/desks.json).
 *
 * One file names every desk: its lane, emoji, title, kind and skill. A desk's
 * session tag is `desk:<lane>` and a session it starts also carries
 * `origin:desk-<lane>`, so neither is stored: both come from the lane. The card
 * renderer (`npm run card`), /fleet and the desk skills read this registry, and
 * test/unit/tools/fleet-meta.test.js keeps it in sync with .claude/skills/desk-*,
 * the §Desks table in engineering/workflow.md and the /fleet argument list.
 * Contract: engineering/workflow.md §Desks.
 */

const fs = require('node:fs');
const path = require('node:path');

const REGISTRY_PATH = path.join(__dirname, '..', 'engineering', 'fleet', 'desks.json');
const LANE = /^[a-z][a-z0-9-]*$/;
const KINDS = ['standing', 'line'];

/**
 * Check a parsed registry and return its desks with `tag` and `origin` filled in.
 * PURE. Throws with every problem listed, so a bad registry never renders a card.
 */
function validateRegistry(json) {
  const problems = [];
  const desks = Array.isArray(json?.desks) ? json.desks : [];
  if (!desks.length) problems.push('desks.json: "desks" must be a non-empty list');
  const seen = { lane: new Map(), emoji: new Map(), title: new Map(), skill: new Map() };
  desks.forEach((d, i) => {
    const at = `desks[${i}]${d?.lane ? ` (${d.lane})` : ''}`;
    if (!LANE.test(d?.lane || '')) problems.push(`${at}: lane must be lower-case kebab-case`);
    if (typeof d?.emoji !== 'string' || !d.emoji.trim() || /\s/.test(d.emoji)) problems.push(`${at}: emoji must be one glyph with no spaces`);
    if (typeof d?.title !== 'string' || !d.title.trim()) problems.push(`${at}: title is required`);
    if (!KINDS.includes(d?.kind)) problems.push(`${at}: kind must be ${KINDS.join(' or ')}`);
    if (d?.kind === 'standing' && d.skill !== `desk-${d.lane}`) problems.push(`${at}: a standing desk runs the skill desk-${d.lane}`);
    if (d?.kind === 'line' && d.skill !== null) problems.push(`${at}: a line desk has no skill (null)`);
    for (const key of Object.keys(seen)) {
      const v = d?.[key];
      if (v === null || v === undefined) continue;
      if (seen[key].has(v)) problems.push(`${at}: ${key} "${v}" is already used by ${seen[key].get(v)}`);
      else seen[key].set(v, d.lane);
    }
    const extra = Object.keys(d || {}).filter((k) => !['lane', 'emoji', 'title', 'kind', 'skill'].includes(k));
    if (extra.length) problems.push(`${at}: unknown field(s) ${extra.join(', ')}`);
  });
  if (problems.length) throw new Error(`engineering/fleet/desks.json is invalid:\n  ${problems.join('\n  ')}`);
  return desks.map((d) => ({ ...d, tag: `desk:${d.lane}`, origin: `origin:desk-${d.lane}` }));
}

let cached;
/** The registry's desks, read once. */
function loadDesks() {
  if (!cached) cached = validateRegistry(JSON.parse(fs.readFileSync(REGISTRY_PATH, 'utf8')));
  return cached;
}

/** The desk for a lane, or undefined. */
const deskByLane = (lane) => loadDesks().find((d) => d.lane === lane);

/** How a desk is named on every card and board: `🚢 Release desk`. */
const deskName = (d) => `${d.emoji} ${d.title} desk`;

module.exports = { REGISTRY_PATH, validateRegistry, loadDesks, deskByLane, deskName };
