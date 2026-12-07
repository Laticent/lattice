// @vitest-environment node
// EVERY ADD-SLIDE TILE AUTHORS A SLIDE THE LINTER PASSES, AND EVERY RESHAPE KEEPS IT THAT WAY (the add-slide census, 2026-12-07).
//
// The owner picked "list · roman" in the add-slide gallery and got `<!-- @meta{list, class=roman} -->` over a `-` list:
// `roman` is inert without `principles`, and a `-` list under `principles` draws dots. The gallery built each look as
// "base skeleton + token", and 17 of 262 variant tiles linted the moment they landed (qr with no payload, hub-spoke flows
// with no values, `math theorem` with no blockquote, …). A tile now inserts the variant's own documented sample
// (`lookSample`), and Reshape adds what a look requires (`variantKinds`). This file holds both, over the catalog the
// Studio actually ships (`buildStudioCatalog`), linted by the real linter with the real vocabulary.
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildStudioCatalog } from '../../lib/studio-catalog.mjs';
import { applyVariant, lookSample, type VariantAxis } from './slide-variants';

const ROOT = join(__dirname, '../../../..');
const req = createRequire(import.meta.url);
const { lintText, buildVocab } = req(join(ROOT, 'lib/authoring/lint.js'));
const vocab = buildVocab();
const FM = '---\ntheme: cuoio\n---\n\n';
type Finding = { rule: string; severity: string; classToken?: string; message: string };
const problems = (md: string): string[] =>
	(lintText(FM + md, { vocab }) as Finding[]).filter((f) => f.severity === 'error' || f.severity === 'warning').map((f) => `${f.rule}: ${f.message}`);

type Entry = { name: string; skeleton: string; variants: string[]; variantAxes?: VariantAxis[]; variantSamples?: Record<string, string>; variantRequires?: Record<string, string[]> };
const CATALOG = buildStudioCatalog(ROOT) as Entry[];

describe('the add-slide gallery', () => {
	it('ships a documented sample for every declared variant', () => {
		expect(CATALOG.length).toBeGreaterThan(50);
		const missing = CATALOG.flatMap((c) => c.variants.filter((v) => !c.variantSamples?.[v]).map((v) => `${c.name} ${v}`));
		expect(missing).toEqual([]);
	});

	it('inserts a slide the linter passes, for every component and every look', () => {
		// A failing arm first: the old "skeleton + token" build of `list roman` lints, so this test can fail.
		const list = CATALOG.find((c) => c.name === 'list');
		expect(list).toBeTruthy();
		expect(problems(lookSample({ skeleton: list!.skeleton }, 'roman')).some((p) => p.startsWith('variant-inert'))).toBe(true);
		const bad: Record<string, string[]> = {};
		for (const c of CATALOG) {
			const base = problems(c.skeleton);
			for (const token of c.variants) {
				const extra = problems(lookSample(c, token)).filter((p) => !base.includes(p));
				if (extra.length) bad[`${c.name} ${token}`] = extra;
			}
		}
		expect(bad).toEqual({});
	});

	it('writes `principles roman` over a `1.` list for list · roman', () => {
		const list = CATALOG.find((c) => c.name === 'list')!;
		const md = lookSample(list, 'roman');
		expect(md).toMatch(/@meta\{list, class=principles roman\}/);
		expect(md).toMatch(/^1\. /m);
	});
});

describe('Reshape', () => {
	it('brings what a look requires, so `roman` on a list slide writes `principles roman`', () => {
		const list = CATALOG.find((c) => c.name === 'list')!;
		const reshape = (chunk: string, token: string) => applyVariant(chunk, token, {}, list.variants, list.variantAxes ?? [], list.variantRequires ?? {});
		expect(list.variantRequires?.roman).toEqual(['principles']);
		const out = reshape(list.skeleton, 'roman');
		expect(out).toMatch(/class=principles roman/);
		// `takeaway` is the other register on the same exclusive axis: `principles` replaces it.
		const fromTakeaway = reshape(list.skeleton.replace('@meta{list}', '@meta{list, class=takeaway}'), 'roman');
		expect(fromTakeaway).toMatch(/class=principles roman/);
		// Taking the requirement away takes the look that needs it: `takeaway` replaces `principles`, so `roman` goes too.
		expect(reshape(out, 'takeaway')).toMatch(/@meta\{list, class=takeaway\}/);
		// Default clears both.
		expect(reshape(out, '')).toMatch(/@meta\{list\}/);
		// The counter axis is pick-one: `lettered` swaps for `roman`, and the register stays.
		expect(reshape(out, 'lettered')).toMatch(/class=principles lettered\}/);
	});

	it('never leaves a required look inert, for every component that declares one, from any look to any look', () => {
		const bad: string[] = [];
		for (const c of CATALOG) {
			if (!c.variantRequires) continue;
			const re = (chunk: string, t: string) => applyVariant(chunk, t, {}, c.variants, c.variantAxes ?? [], c.variantRequires ?? {});
			// Each required look on, then every look (and Default) picked after it.
			for (const token of Object.keys(c.variantRequires)) {
				const on = re(c.skeleton, token);
				for (const next of [token, '', ...c.variants]) {
					const out = next === token ? on : re(on, next);
					if (problems(out).some((p) => p.startsWith('variant-inert'))) bad.push(`${c.name} ${token} → ${next || 'Default'}`);
				}
			}
		}
		expect(bad).toEqual([]);
	});
});
