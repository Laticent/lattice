import { expect, gotoStudio, setEditorContent, test } from './studio-fixture';

// The Studio's live lint runs the PANE rules (lib/authoring/lint-core.js findPaneIssues). Its
// vocab (studio.astro → buildVocabSets) carries no pane data, so lint-core falls back to the
// table baked from the manifests (lib/authoring/pane-lint.generated.js). Without that fallback
// the rules returned nothing in the editor while `lint:deck` warned — the regression this pins.
// A `code` pane (code does not read side by side) and a 20-item list pane (past its budget) must
// each be underlined at their marker.
//
// The deck is on the current syntax (`<!-- _class: columns -->` + `<!-- _pane: … -->`). It was on
// the old `<!-- pane: … -->` alias until 2026-10-15; `pane-syntax` became a WARNING on 2026-10-05,
// and CodeMirror paints overlapping findings in the most severe class, so the pane-arrange
// suggestion on that marker stopped showing as `.cm-lintRange-info` and this spec went red on main.
//
// Each pane carries a record `title` for the same reason. Since `title-missing` (#4071, lib/authoring/slide-titles.js) a
// pane with no `###` and no record title warns AT ITS MARKER, and that warning painted over the pane=code suggestion
// (red on main from 5d245d5). A titled pane is what the rule asks for, so the deck stays on the case this spec is about.
const PANES_DECK = [
	'---',
	'palette: indaco',
	'---',
	'',
	'## Code never sits beside prose.',
	'',
	'<!-- @meta{layout=columns} -->',
	'<!-- @meta{pane=code, title=The call} -->',
	'',
	'```js',
	'const x = 1;',
	'```',
	'',
	'<!-- @meta{pane=content, title=Why it matters} -->',
	'',
	'A line of prose.',
	'',
	'---',
	'',
	'## Scorecard.',
	'',
	'<!-- @meta{layout=columns} -->',
	'<!-- @meta{pane=list, title=Every point} -->',
	'',
	...Array.from({ length: 20 }, (_, i) => `- Point ${i + 1}`),
	'',
	'<!-- @meta{pane=content, title=What it means} -->',
	'',
	'A line of prose.',
	'',
].join('\n');

test('@smoke the editor says a panes slide will re-orient, and underlines a pane past its budget', async ({ page }) => {
	await gotoStudio(page);
	await setEditorContent(page, PANES_DECK);
	await expect(page.locator('.cm-lintRange-info').filter({ hasText: 'pane=code' }).first()).toBeVisible({ timeout: 15_000 });
	await expect(page.locator('.cm-lintRange-warning').filter({ hasText: 'pane=list' }).first()).toBeVisible();
});
