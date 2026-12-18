/**
 * Census: every unit a component declares for the Guide (`guideUnits`) resolves on a surface the
 * component owns, and every declared part renders with text in at least one of those units.
 *
 * WHY. The Guide reads these selectors on a live slide (present-guide.ts, `declareUnits`). A
 * selector that rots does not throw there: the cue quietly falls back to inferring the block by
 * distance, which is the defect units exist to retire (a kpi box cutting its label, an eyebrow ring
 * cutting "Part"; engineering/decisions/2026-12-18-guide-addressing.md §2). So the rot has to fail
 * here, against the component's own sample, stress slide and gallery, at both orientations.
 *
 * WHAT THIS CANNOT SEE. jsdom has no layout, so this proves the declaration matches the DOM, not
 * that a ring around the parts looks right. The geometry is proved in Chromium by
 * test/integration/export/guide-proportion.test.js, which fails a ring that cuts a declared unit and
 * fails when no mark encloses one whole.
 */

const fs = require('node:fs');
const path = require('node:path');
const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const { loadAll } = require('../../../lib/components');
const { ownSections } = require('../../helpers/owned-surfaces');

const ROOT = path.join(__dirname, '..', '..', '..');
const CATALOG = path.join(ROOT, 'docs/src/components/studio/guide-handles.generated.ts');

/** The generated `GUIDE_UNITS` rows, parsed out of the TypeScript module the Guide imports. */
function catalogUnits() {
	const src = fs.readFileSync(CATALOG, 'utf8');
	const at = src.indexOf('export const GUIDE_UNITS');
	const open = src.indexOf('= [', at) + 2;
	const close = src.indexOf('\n];', open) + 1;
	assert.ok(at !== -1 && open > 1 && close > open, `${path.relative(ROOT, CATALOG)} is not the shape this test parses`);
	return JSON.parse(src.slice(open, close + 1));
}

const declaring = loadAll().filter((m) => Array.isArray(m.guideUnits));

describe('guide units — every declaration resolves against real rendered DOM', () => {
	test('the three units the owner flagged are declared: kpi, agenda, divider', () => {
		assert.deepEqual(declaring.map((m) => m.name).sort(), ['agenda', 'divider', 'kpi']);
	});

	test('the generated catalog carries exactly what the manifests declare, scoped per alternative', () => {
		const expected = declaring.flatMap((m) => m.guideUnits.map((u) => `${m.name}|${u.unit}|${JSON.stringify(u.parts ?? null)}`));
		const rows = catalogUnits();
		assert.deepEqual(
			rows.map((r) => `${r.component}|${r.unit}|${JSON.stringify(r.parts ?? null)}`).sort(),
			expected.sort(),
			'guide-handles.generated.ts is stale: run `node tools/build-guide-handles.js`',
		);
		for (const r of rows) {
			for (const alt of r.at.split(/,\s*(?![^()]*\))/)) assert.ok(alt.startsWith(`section.${r.component} `), `${r.component}: "${alt}" is not scoped to its section`);
		}
	});

	for (const m of declaring) {
		test(`${m.name}: every declared unit and part resolves on a surface it owns`, () => {
			const sections = ownSections(m);
			assert.ok(sections.length, `${m.name} renders no section of its own to check against`);
			for (const u of m.guideUnits) {
				const units = sections.flatMap((sec) => [...sec.parentElement.querySelectorAll(scoped(m.name, u.at))].filter((el) => sec.contains(el)));
				assert.ok(units.length > 0, `${m.name}: \`guideUnits\` declares a ${u.unit} at "${u.at}" and no surface this component ships renders one`);
				// NEVER A UNIT INSIDE A UNIT: a selector that starts matching nested items would make a kpi's
				// label its own stat, and the ring on the number would stop at the number again.
				const nested = units.filter((el) => el.parentElement?.closest(scoped(m.name, u.at)));
				assert.equal(nested.length, 0, `${m.name}: "${u.at}" matches ${nested.length} element(s) inside another unit`);
				// A LIST UNIT ON EVERY LIST SLIDE: each section whose stage holds a list renders one unit
				// per top-level item, so a variant that drops `.cell-stage` cannot quietly fall back.
				if (u.unit === 'stat' || u.unit === 'item') {
					for (const sec of sections) {
						const items = sec.querySelectorAll(':scope > .cell-stage > :is(ol, ul) > li').length;
						const own = units.filter((el) => sec.contains(el)).length;
						assert.equal(own, items, `${m.name}: a slide has ${items} top-level item(s) and ${own} declared ${u.unit}(s)`);
					}
				}
				for (const [name, sel] of Object.entries(u.parts ?? {})) {
					const hits = units.filter((unit) => [...unit.querySelectorAll(sel)].some((p) => (p.textContent ?? '').trim()));
					assert.ok(hits.length > 0, `${m.name}: the ${u.unit}'s part "${name}" ("${sel}") renders with text in no unit`);
				}
			}
		});
	}
});

/** `at` scoped to the component's section, each comma alternative on its own (the generator's rule). */
function scoped(name, at) {
	return at
		.split(/,\s*(?![^()]*\))/)
		.map((s) => `section.${name} ${s.trim()}`)
		.join(', ');
}
