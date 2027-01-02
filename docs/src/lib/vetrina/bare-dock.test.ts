// An exported page carries `bare-dock.ts` in the place of `dock.ts` (tools/build-guide-player.js). What the stage asks of
// the one it must find in the other, and a Guide must look the same with either.
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import * as bare from './bare-dock';
import * as dock from './dock';

it('the bare dock has everything the stage imports from the real one', () => {
	const stage = readFileSync('src/lib/vetrina/stage.ts', 'utf8');
	const names = /import \{ ([^}]+) \} from '\.\/dock\.js'/.exec(stage)?.[1].split(', ') ?? [];
	expect(names).toContain('buildDock');
	for (const n of names) expect(Object.keys(bare), n).toContain(n);
});

it('a stage without a caption gets the same dock from both', () => {
	const real = dock.buildDock(document, 'none', 'bottom', () => {});
	const stand = bare.buildDock(document, 'none', 'bottom', () => {});
	expect(stand.dock.outerHTML).toBe(real.dock.outerHTML);
	expect(Object.keys(stand).sort()).toEqual(Object.keys(real).sort());
});
