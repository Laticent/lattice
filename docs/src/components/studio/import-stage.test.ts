import { beforeEach, describe, expect, it, vi } from 'vitest';
import { importStage, importStageStart } from './import-stage';

const stages = () => (document.documentElement.dataset.deckImportStages || '').split(' ').filter(Boolean).map((s) => s.split('@')[0]);

describe('import-stage', () => {
	beforeEach(() => {
		delete document.documentElement.dataset.deckImportStages;
	});

	it('records each stage after a start, and a new import starts a new record', () => {
		importStageStart();
		importStage('read');
		importStage('photos');
		expect(stages()).toEqual(['start', 'read', 'photos']);
		importStageStart();
		expect(stages()).toEqual(['start']);
	});

	it('keeps the last sixteen stages, so the newest one is the step it stopped at', () => {
		importStageStart();
		for (let i = 0; i < 30; i++) importStage(`compare:p${i}`);
		const s = stages();
		expect(s).toHaveLength(16);
		expect(s.at(-1)).toBe('compare:p29');
	});

	it('does nothing under a stand-in document with no <html> (a node test of the Studio store)', () => {
		vi.stubGlobal('document', {});
		try {
			expect(() => {
				importStageStart();
				importStage('read');
			}).not.toThrow();
		} finally {
			vi.unstubAllGlobals();
		}
	});
});
