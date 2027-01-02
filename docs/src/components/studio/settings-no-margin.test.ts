import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Settings spaces everything with `gap` (components/ui/stack.tsx) and padding, never a margin
// (owner, 2026-12-12: "we banned margins"). Heading margins vanish in the Studio — pages/studio.astro resets h1-h3
// to `margin: 0` outside any layer and there is no global Preflight — so a margin here is a gap
// that will silently collapse on some surface. This pins every Settings file to zero margin
// utilities, `m-0` aside (it removes a margin, it does not space anything).
const FILES = ['WorkspaceSheet.tsx', 'ApiKeyPanel.tsx', 'BackupRestore.tsx', 'AiModelSections.tsx', 'settings-map.ts'];
const MARGIN = /(?:^|[\s"'`(])-?m[tbylrxse]?-(?:0\.[0-9]+|[1-9][0-9.]*|px|auto|\[[^\]]*\])(?=[\s"'`)]|$)/;

function offenders(text: string): string[] {
	return text
		.split('\n')
		.map((line, i) => [i + 1, line] as const)
		.filter(([, line]) => !/^\s*(\/\/|\*|\/\*|\{\/\*)/.test(line))
		.filter(([, line]) => MARGIN.test(line))
		.map(([n, line]) => `${n}: ${line.trim().slice(0, 100)}`);
}

describe('Settings has no margins', () => {
	for (const f of FILES) {
		it(f, () => {
			expect(offenders(readFileSync(join(__dirname, f), 'utf8'))).toEqual([]);
		});
	}
	it('the Settings part of panel-shells.tsx', () => {
		const all = readFileSync(join(__dirname, 'panel-shells.tsx'), 'utf8');
		const start = all.indexOf('// ── Settings');
		const end = all.indexOf('\n// ── ', start + 10);
		expect(start).toBeGreaterThan(-1);
		expect(offenders(all.slice(start, end === -1 ? undefined : end))).toEqual([]);
	});
	it('catches a margin when one is there (the gate can fail)', () => {
		expect(offenders('<p className="mt-2 text-xs">x</p>')).toHaveLength(1);
		expect(offenders('<div className="flex gap-2 ml-auto">')).toHaveLength(1);
		expect(offenders('<fieldset className="m-0 grid">')).toHaveLength(0);
	});
});
