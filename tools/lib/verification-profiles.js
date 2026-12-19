/**
 * Verification profiles: what a kind of work owes before its first card
 * (engineering/workflow/pre-merge-card.md §Verification profiles). The table in that doc is the one
 * source; this reads it and turns the kinds a diff touches into a pre-filled proof plan. Pure: the
 * caller passes the doc's text and the kinds (tools/work-kinds.js).
 *
 * For several kinds (owner, 2026-12-19): the union of their fixed proofs and probes, the strictest
 * ceiling, and one interaction claim per pair of kinds.
 */

const { cells, SESSION_SURFACES } = require('./proof-plan');

const DOC = 'engineering/workflow/pre-merge-card.md';
const HEADING = /^###\s+verification profiles\b/i;
const LEVELS = ['VERY HIGH', 'HIGH', 'MEDIUM', 'LOW'];
const strictest = (levels) => levels.reduce((a, l) => (LEVELS.indexOf(l) > LEVELS.indexOf(a) ? l : a), 'VERY HIGH');

/** `surface: proof; surface: proof` → [{ surface, proof }]. A `;` splits only before the next `surface:`. */
function proofsOf(text) {
	return text
		.split(/;\s+(?=[a-z][a-z -]*:)/i)
		.map((p) => /^([a-z][a-z -]*):\s*(.+)$/i.exec(p.trim()))
		.filter(Boolean)
		.map(([, surface, proof]) => ({ surface: surface.toLowerCase(), proof }));
}

/** The table under `### Verification profiles`: { [kind]: { data, proofs, ceiling, steps, probes } }. */
function parseProfiles(md) {
	const lines = String(md).split(/\r?\n/);
	const start = lines.findIndex((l) => HEADING.test(l.trim()));
	if (start < 0) throw new Error(`${DOC} has no "### Verification profiles" section`);
	const profiles = {};
	for (let i = start + 1; i < lines.length && !/^#{1,3}\s/.test(lines[i]); i++) {
		const c = cells(lines[i]);
		if (!c || c.length < 6 || /^-+$/.test(c[0]) || c[0] === 'Kind') continue;
		const [kind, data, proofs, ceiling, steps, probes] = c;
		profiles[kind] = { data, proofs: proofsOf(proofs), ceiling: ceiling.toUpperCase(), steps, probes: probes === 'none' ? [] : probes.split(/;\s+/) };
	}
	return profiles;
}

/** The ceiling a row's proofs imply: VERY HIGH unless one needs a device, a person or the post-merge run. */
const impliedCeiling = (proofs) => (proofs.every((p) => SESSION_SURFACES.includes(p.surface)) ? 'VERY HIGH' : 'HIGH');

/** One claim per pair of kinds: the part no single kind's proofs cover. */
function interactions(kinds, profiles) {
	const out = [];
	for (let i = 0; i < kinds.length; i++) {
		for (let j = i + 1; j < kinds.length; j++) {
			const [a, b] = [kinds[i], kinds[j]];
			const surfaces = [...new Set([...profiles[a].proofs, ...profiles[b].proofs].map((p) => p.surface).filter((s) => SESSION_SURFACES.includes(s)))];
			out.push({
				claim: `Interaction: ${a} × ${b}: <what the ${a} change does where ${b} uses it>`,
				surfaces: surfaces.length ? surfaces : ['review'],
				// Its surfaces are all ones a session reaches; the plan's ceiling still takes the strictest kind's.
				ceiling: 'VERY HIGH',
			});
		}
	}
	return out;
}

/**
 * The plan for these kinds: { kinds, ceiling, claims: [{ claim, surfaces, ceiling }], steps, probes }.
 * Fixed proofs repeated across kinds appear once. A kind with no row is an error: the table must cover
 * every kind tools/work-kinds.js can return.
 */
function profilePlan(kinds, profiles) {
	const missing = kinds.filter((k) => !profiles[k]);
	if (missing.length) throw new Error(`${DOC} §Verification profiles has no row for: ${missing.join(', ')}`);
	const claims = [];
	const seen = new Set();
	for (const k of kinds) {
		for (const p of profiles[k].proofs) {
			if (seen.has(`${p.surface}|${p.proof}`)) continue;
			seen.add(`${p.surface}|${p.proof}`);
			const session = SESSION_SURFACES.includes(p.surface);
			claims.push({ claim: `${k}: ${p.proof}`, surfaces: [p.surface], ceiling: session ? 'VERY HIGH' : 'HIGH' });
		}
	}
	claims.push(...interactions(kinds, profiles));
	return {
		kinds,
		ceiling: strictest(kinds.map((k) => profiles[k].ceiling)),
		claims,
		steps: kinds.filter((k) => profiles[k].steps !== 'none').map((k) => ({ kind: k, steps: profiles[k].steps })),
		probes: kinds.flatMap((k) => profiles[k].probes.map((p) => ({ kind: k, probe: p }))),
	};
}

/**
 * A claim as one table cell that proof-plan.js `cells()` reads back unchanged. `cells()` treats `\|` as a
 * pipe and keeps every other backslash as it is, so a pipe becomes `\|` and a backslash needs no escape:
 * `a\|b` is written `a\\|b` and read back as `a\|b`. The round trip is tested.
 */
const escapeCell = (text) => String(text).split('|').join('\\|');

/** The plan as markdown for the PR body: the kinds line, the table, the owner's steps and the probes. */
function formatPlan(plan) {
	const n = plan.kinds.length;
	const out = [
		n > 1
			? `Kinds: ${plan.kinds.join(', ')}. This diff spans ${n} kinds, so the plan takes the union of their proofs, the strictest ceiling (${plan.ceiling}) wins, and each pair of kinds needs an Interaction claim.`
			: `Kind: ${plan.kinds[0]}. Ceiling: ${plan.ceiling}.`,
		'',
		'## Proof plan',
		'',
		'| # | Claim | Surface | Ceiling |',
		'|---|---|---|---|',
		...plan.claims.map((c, i) => `| ${i + 1} | ${escapeCell(c.claim)} | ${c.surfaces.join(', ')} | ${c.ceiling} |`),
		'',
		// A comment, so npm run card still refuses the plan until a checker has really read it.
		'<!-- Add this PR\'s own claims as rows, then the line "Plan reviewed by: checker …" once a low-effort checker read the plan. -->',
	];
	if (plan.steps.length) out.push('', 'Owner steps for the first card:', ...plan.steps.map((s) => `- ${s.kind}: ${s.steps}`));
	if (plan.probes.length) out.push('', 'Probe first (what this kind\'s raise rounds found):', ...plan.probes.map((p) => `- ${p.kind}: ${p.probe}`));
	return out.join('\n');
}

module.exports = { DOC, escapeCell, formatPlan, impliedCeiling, parseProfiles, profilePlan, proofsOf };
