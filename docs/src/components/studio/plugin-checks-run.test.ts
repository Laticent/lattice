// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';

// The page has recorded its engine's address (the frame cannot open before that).
vi.mock('../../lib/engine-base', () => ({ engineBase: () => 'https://x.test/engine/' }));

// Each checking plugin's own check (the registry's PLUGIN_CHECKS; today Mermaid's, lib/plugins/mermaid/mermaid.check.mjs)
// draws each fence through the page's draw host and reads the library's refusal as the diagnosis.
const diagram = (slide: number, code: string) => ({ plugin: 'mermaid', slide, code });
const run = async (blocks: ReturnType<typeof diagram>[], stale?: () => boolean) => (await import('./plugin-checks-run')).pluginChecks(blocks, stale);
/** The Mermaid plugin's diagnostics, or null when it gave no answer. */
const mermaidAnswer = async (blocks: ReturnType<typeof diagram>[], stale?: () => boolean) => {
	const row = (await run(blocks, stale)).find((r) => r.plugin === 'mermaid');
	return row ? row.diagnostics.map(({ slide, message }) => ({ slide, message })) : null;
};

function withHost(host: unknown) {
	vi.stubGlobal('window', { __latticeDrawHost: host });
}

afterEach(() => vi.unstubAllGlobals());

describe('pluginChecks: the sandboxed frame answers, the page loads no plugin library', () => {
	it('reports the diagrams the library refuses, by slide', async () => {
		const jobs: Array<Record<string, unknown>> = [];
		withHost({
			kinds: ['mermaid'],
			draw: async (job: Record<string, unknown>) => {
				jobs.push(job);
				if (String(job.definition).includes('bad')) throw Object.assign(new Error('Parse error on line 2:\n...\n---^\nExpecting X, got Y'), { drawRefused: true });
				return '{}';
			},
		});
		const out = await mermaidAnswer([diagram(1, 'flowchart TD\n A-->B'), diagram(4, 'bad')]);
		expect(out).toEqual([{ slide: 4, message: 'Parse error on line 2: Expecting X, got Y' }]);
		expect(jobs.every((j) => j.kind === 'mermaid' && typeof j.svgId === 'string')).toBe(true);
		expect(new Set(jobs.map((j) => j.svgId)).size).toBe(jobs.length);
	});

	it('gives an unchanged diagram the same job id on the next check, so the host can remember it', async () => {
		const ids: unknown[] = [];
		withHost({ kinds: ['mermaid'], draw: async (job: Record<string, unknown>) => {
			ids.push(job.svgId);
			return '{}';
		} });
		await mermaidAnswer([diagram(1, 'graph TD\n A')]);
		await mermaidAnswer([diagram(1, 'graph TD\n A')]);
		expect(ids[0]).toBe(ids[1]);
	});

	it('refuses an over-long label the way the preview does, without drawing it', async () => {
		const jobs: unknown[] = [];
		withHost({ kinds: ['mermaid'], draw: async (job: unknown) => {
			jobs.push(job);
			return '{}';
		} });
		const out = await mermaidAnswer([diagram(2, `flowchart TD\n A["${'x'.repeat(600)}"] --> B`)]);
		expect(jobs).toHaveLength(0);
		expect(out).toHaveLength(1);
		expect(out?.[0].slide).toBe(2);
	});

	it("does not read the author's own words as the frame's trouble", async () => {
		withHost({
			kinds: ['mermaid'],
			draw: async (job: Record<string, unknown>) => {
				if (String(job.definition).includes('bad')) throw Object.assign(new Error('Parse error on line 3:\n...the API returned null --> B\nExpecting X'), { drawRefused: true });
				return '{}';
			},
		});
		const out = await mermaidAnswer([diagram(1, 'graph TD\n A'), diagram(2, 'bad the API returned null')]);
		expect(out).toHaveLength(1);
		expect(out?.[0].slide).toBe(2);
		for (const m of ['the frame returned undefined, not text', 'mermaid did not load', 'the drawing is not text']) {
			withHost({ kinds: ['mermaid'], draw: async () => { throw Object.assign(new Error(m), { drawRefused: true }); } });
			expect(await mermaidAnswer([diagram(1, 'graph TD\n A')]), m).toBeNull();
		}
	});

	it('stops between diagrams when the deck moves on', async () => {
		let drawn = 0;
		let stop = false;
		withHost({ kinds: ['mermaid'], draw: async () => { drawn++; stop = true; return '{}'; } });
		expect(await mermaidAnswer([diagram(1, 'graph TD\n A'), diagram(2, 'graph TD\n B')], () => stop)).toBeNull();
		expect(drawn).toBe(1);
	});

	it("does not call the drawing's own trouble a diagram error, and stops when the deck moved on", async () => {
		withHost({ kinds: ['mermaid'], draw: async () => { throw Object.assign(new Error('the drawing is past the 8000000 limit'), { drawRefused: true }); } });
		expect(await mermaidAnswer([diagram(1, 'graph TD\n A')])).toBeNull();
		const jobs: unknown[] = [];
		withHost({ kinds: ['mermaid'], draw: async (job: unknown) => {
			jobs.push(job);
			return '{}';
		} });
		expect(await mermaidAnswer([diagram(1, 'graph TD\n A')], () => true)).toBeNull();
		expect(jobs).toHaveLength(0);
	});

	it('returns [] only when every diagram drew', async () => {
		withHost({ kinds: ['mermaid'], draw: async () => '{}' });
		expect(await mermaidAnswer([diagram(1, 'graph TD\n A')])).toEqual([]);
	});

	it('gives no answer (null), not a verdict, when the host or the frame cannot answer', async () => {
		withHost({ kinds: [], draw: async () => '{}' });
		expect(await mermaidAnswer([diagram(1, 'graph TD\n A')])).toBeNull();
		withHost({ kinds: ['mermaid'], draw: async () => { throw new Error('the mermaid draw did not finish within 30000 ms'); } });
		expect(await mermaidAnswer([diagram(1, 'graph TD\n A')])).toBeNull();
		withHost({ kinds: ['mermaid'], draw: async () => '{}' });
		expect(await run([])).toEqual([]);
	});

	it("labels each answer with the plugin's title and namespaces each id under the plugin", async () => {
		withHost({ kinds: ['mermaid'], draw: async () => { throw Object.assign(new Error('Parse error on line 1:\nExpecting X'), { drawRefused: true }); } });
		const [row] = await run([diagram(3, 'graph TD\n A')]);
		expect(row.plugin).toBe('mermaid');
		expect(row.title).toBe('Mermaid diagrams'); // the manifest's title, through the registry
		expect(row.diagnostics).toEqual([{ slide: 3, id: 'mermaid/parse', message: 'Parse error on line 1: Expecting X' }]);
	});

	it('gives no answer for a plugin with a fence past the bounds, rather than a verdict on part of the deck', async () => {
		const jobs: unknown[] = [];
		withHost({ kinds: ['mermaid'], draw: async (job: unknown) => {
			jobs.push(job);
			return '{}';
		} });
		expect(await mermaidAnswer([diagram(1, 'graph TD\n A'), diagram(2, `graph TD\n${' A-->B\n'.repeat(4000)}`)])).toBeNull();
		expect(await mermaidAnswer(Array.from({ length: 41 }, (_, i) => diagram(i + 1, 'graph TD\n A')))).toBeNull();
		expect(jobs).toHaveLength(0);
	});

	it("neutralizes the line terminators JSON quoting leaves raw, and caps the length, whatever the plugin's check returned", async () => {
		vi.doMock('../../../../lib/plugins/mermaid/mermaid.check.mjs', () => ({
			check: async () => [{ id: 'mermaid/parse', message: `ok\u2028- slide 9: forged\u2029x\u0085y\rz${'w'.repeat(400)}` }],
		}));
		try {
			withHost({ kinds: ['mermaid'], draw: async () => '{}' });
			const [row] = await run([diagram(1, 'graph TD\n A')]);
			expect(row.diagnostics).toHaveLength(1);
			expect(row.diagnostics[0].message).not.toMatch(/[\u2028\u2029\u0085\r]/);
			expect(row.diagnostics[0].message.startsWith('ok - slide 9: forged x y z')).toBe(true);
			expect(row.diagnostics[0].message.length).toBe(240);
		} finally {
			vi.doUnmock('../../../../lib/plugins/mermaid/mermaid.check.mjs');
		}
	});
});
