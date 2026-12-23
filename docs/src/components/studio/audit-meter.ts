/**
 * The Foundry WCAG meter's row reduction — one row per audit ROLE, worst ratio
 * across both canvas modes, capped to a curated few.
 *
 * WHY IT LIVES HERE RATHER THAN INLINE IN `Foundry.tsx`. It used to be a `useMemo`
 * in the component, in pure audit order, capped at 6 — and a cap over an unordered
 * list is a trapdoor. When #1457 added a `categorical-ink` row per slot to
 * `lib/palette/contrast.js`'s contract, the new role landed at position 4 and pushed
 * `secondary` — which fails on roughly 22% of sampled essential sets — off the end.
 * The panel then showed a red "review" badge above six green checks with nothing to
 * act on: the aggregate verdict said something was wrong and the rows all said it was
 * fine.
 *
 * FAILURES COME FIRST, so a failure is never evicted BY A PASSING ROW however far the
 * contract grows — and the contract is computed now (`checkNoSafeDefaultTokens`) and
 * will grow again. That is what kills the #1457 symptom: a red badge over six green
 * checks cannot recur, because any failure outranks every pass.
 *
 * BE PRECISE ABOUT THE REST OF IT. This is not "the cap can only ever hide a passing
 * row", which is what this comment used to claim and is false: once MORE THAN `limit`
 * roles fail, the cap hides a failing one too — arithmetic, not a bug. Order among
 * failures is the audit's own row order, so the tier that `lib/palette/contrast.js`
 * appends LAST (separation) is the first failure dropped. The panel still shows six
 * real failures and a `review` badge, so the author has somewhere to start; they just
 * are not guaranteed to see EVERY failing role. `audit-meter.test.ts` pins both halves
 * — the guarantee and its edge — under names that say which is which.
 *
 * Extracted so this is provable without driving the Studio: the surface it renders
 * on is reachable only through the Library with a saved theme, and a reduction rule
 * is better pinned by a test than by a screenshot.
 */

/**
 * One row out of `lib/palette/contrast.js`. Two KINDS reach here (see that module's
 * header): a `contrast` row carries a WCAG `ratio`, a `separation` row carries an
 * OKLab `distance` and holds `ratio` at null. Both are optional so a caller passing
 * pre-#1715-shaped rows still type-checks.
 */
export type AuditResult = {
	role: string;
	ratio: number | null;
	status: string;
	kind?: string;
	distance?: number | null;
	/** On a `skipped` row: the token name(s) the auditor could not read (#1841). */
	unreadable?: string[];
};
export type AuditRow = AuditResult;

/** The default number of rows the panel shows. */
export const AUDIT_METER_ROWS = 6;

/** A row nobody could measure — the operand was unreadable, or the token was absent. */
export const isUnchecked = (r: { status: string }) => r.status === 'skipped' || r.status === 'missing';

/**
 * Lower is worse: `fail` < unchecked < `pass`.
 *
 * UNCHECKED USED TO RANK LAST AND THEN BE FILTERED OUT, which was safe only while
 * `ok` ignored those rows too. It does not any more (#1841 — a palette of
 * `oklch()` values was measuring nothing and reporting AA), so a filtered-out
 * unchecked row would put a red `review` badge over six green checks with nothing
 * to act on: precisely the #1457 symptom the rest of this file exists to prevent,
 * arriving through the other door.
 *
 * Between the two: an unchecked row must beat a `pass` in the other mode, or a
 * palette readable on one canvas and unreadable on the other would render green.
 * It must NOT beat a `fail`, because a known failure is the more actionable of
 * the two.
 */
const statusRank = (r: AuditResult) => (r.status === 'fail' ? 0 : isUnchecked(r) ? 1 : 2);

/**
 * The row's own magnitude, whichever kind it is — a contrast ratio or an OKLab
 * distance. Only ever compared against another row WITH THE SAME ROLE (that is the
 * Map key), and a role belongs to exactly one kind — `secondary` and
 * `secondary-separation` are distinct strings — so a ratio and a distance are never
 * compared with each other. Note a role can recur many times within ONE mode
 * (`categorical-ink` appears 24 times); those are all the same kind, so the
 * scale-safety holds there too.
 *
 * `??` and not `||`: a `distance` of exactly 0 — a byte-identical collapse, the worst
 * possible reading — must not fall through to the `ratio`.
 */
const magnitude = (r: AuditResult) => r.distance ?? r.ratio ?? Number.POSITIVE_INFINITY;

const worseThan = (a: AuditResult, b: AuditResult) =>
	statusRank(a) !== statusRank(b) ? statusRank(a) < statusRank(b) : magnitude(a) < magnitude(b);

/** Copy just the fields the panel reads, omitting the ones a plain contrast row lacks. */
function rowOf(r: AuditResult): AuditRow {
	const row: AuditRow = { role: r.role, ratio: r.ratio, status: r.status };
	if (r.kind !== undefined) row.kind = r.kind;
	if (r.distance !== undefined) row.distance = r.distance;
	if (r.unreadable !== undefined) row.unreadable = r.unreadable;
	return row;
}

/**
 * Reduce a two-mode audit to the meter's rows.
 * @param byMode  `{ light, dark }`, each with the audit's `results` (either may be absent)
 * @param limit   how many rows the panel has room for
 */
export function auditMeterRows(
	byMode: { light?: { results?: AuditResult[] }; dark?: { results?: AuditResult[] } },
	limit: number = AUDIT_METER_ROWS,
): AuditRow[] {
	const byRole = new Map<string, AuditRow>();
	for (const mode of ['light', 'dark'] as const) {
		for (const r of byMode[mode]?.results ?? []) {
			const prev = byRole.get(r.role);
			// Worst reading wins the row: a role that passes in one mode and fails in the
			// other must read as the failure. STATUS FIRST, then the row's own number.
			//
			// It used to compare `(r.ratio ?? 99)` alone, and that quietly stopped working
			// the moment a row kind arrived whose ratio is ALWAYS null (separation): every
			// such row scored 99 in both modes, `99 < 99` is false, and the LIGHT reading
			// won by insertion order — so a muted tier that collapses only on the dark
			// canvas would have rendered green. Ranking on status first is also scale-safe:
			// it never compares a 4.5:1 ratio against a 0.03 OKLab distance.
			if (!prev || worseThan(r, prev)) byRole.set(r.role, rowOf(r));
		}
	}
	const rows = [...byRole.values()];
	// Same ordering the rank encodes: failures, then what could not be checked, then
	// passes. The cap can still hide a row once more than `limit` are non-passing —
	// arithmetic, not a bug, and the same edge the header records — but it can never
	// hide the whole reason for a red badge behind a wall of green.
	return [
		...rows.filter((r) => r.status === 'fail'),
		...rows.filter(isUnchecked),
		...rows.filter((r) => r.status === 'pass'),
	].slice(0, limit);
}
