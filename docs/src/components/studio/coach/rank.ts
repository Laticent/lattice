// rank.ts — the Coach's finding order, split from coach-core.ts: the shell sorts findings while it renders,
// and importing this from coach-core loaded the whole Coach (and its lint kernel) at startup (#3644).
import type { Finding } from '../architect';

const SEV_ORDER: Record<string, number> = { error: 0, warning: 1, suggestion: 2 };

/** Errors first, then warnings, then suggestions; within one severity, by slide. */
export function rankFindings(findings: Finding[]): Finding[] {
	return findings.slice().sort((a, b) => (SEV_ORDER[a.severity] ?? 3) - (SEV_ORDER[b.severity] ?? 3) || ((a.slide || 0) - (b.slide || 0)));
}
