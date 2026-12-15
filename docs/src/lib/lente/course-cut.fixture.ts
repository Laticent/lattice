// The COURSE host's cutter, shared by the Lente tests that run on a host that is not Lattice (./apply.test.ts,
// ./doc.test.ts, ./materialize.test.ts). Nothing here imports Lattice.
import type { UnitSpan } from './doc.js';

// Lessons are separated by a line `====`; the settings sit between `+++` fences at the top. A line starting `## ` after a
// lesson's first content line starts a new section (a part).
export const SEP = /^====[ \t]*(?:\n|$)/gm;
export const FENCE = /^\+\+\+\n([\s\S]*?)\n\+\+\+\n/;

/** Cut a course into lessons. `modules` marks a lesson whose first line is `MODULE: …` as opening a module (./doc.test.ts);
 *  `keepEmpty` keeps an empty course as one empty lesson, where the other tests read it as none. */
export function cut(text: string, { modules = false, keepEmpty = false } = {}): UnitSpan[] {
	const fm = FENCE.exec(text);
	const body = fm ? fm[0].length : 0;
	const out: UnitSpan[] = [];
	let at = body;
	const push = (a: number, b: number) => {
		const s = text.slice(a, b);
		const lead = s.length - s.trimStart().length;
		if (!keepEmpty && lead === s.length && a === body && b === text.length) return;
		const parts = [lead];
		const re = /^## /gm;
		for (let m = re.exec(s); m; m = re.exec(s)) if (m.index > lead) parts.push(m.index);
		out.push({ from: a, start: a + lead, end: b, parts, ...(modules ? { opens: /^\s*MODULE:/.test(s) } : {}) });
	};
	SEP.lastIndex = body;
	for (let m = SEP.exec(text); m; m = SEP.exec(text)) {
		push(at, m.index);
		at = m.index + m[0].length;
	}
	push(at, text.length);
	return out;
}

/** A course's source side, as a Lente adapter takes it: the cut above, and its `+++` front matter. */
export const courseSource = {
	open: (text: string) => ({ state: null, units: cut(text) }),
	update: (_prev: unknown, text: string) => ({ state: null, kind: 'rebuild' as const, units: cut(text) }),
	frontMatter: (_state: unknown, text: string) => FENCE.exec(text)?.[1] ?? '',
};
