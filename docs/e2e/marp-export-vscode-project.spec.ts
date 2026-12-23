import fs from 'node:fs';
import { expect, gotoStudio, setEditorContent, shareExport, test } from './studio-fixture';

// THE STUDIO'S EXPORT TO MARP IS A READY VS CODE PROJECT, on the real Studio (HARD RULE #23).
//
// The bundle's README walks a newcomer through VS Code and marp-cli, and two of its steps
// lean on files only this export writes: `.vscode/extensions.json`, which makes VS Code
// offer Marp for VS Code when the folder opens, and `.vscode/tasks.json`, which puts the
// exports under Terminal → Run Task…. The CLI producer (tools/export-marp.js) is pinned by
// the unit tier; this is the in-browser producer (deck-export.js exportMarp), which writes
// the same files through its own zip and could drop one without the unit tier noticing.

const DECK = `---
palette: indaco
---

# Quarterly review

---

## Next steps
`;

test('a Studio Marp export opens as a VS Code project, with tasks and a step-by-step README', async ({ page }) => {
	test.slow();
	await gotoStudio(page);
	await setEditorContent(page, DECK);
	await page.getByRole('button', { name: 'Share', exact: true }).click();
	const [file] = await Promise.all([page.waitForEvent('download'), shareExport(page, 'marp')]);
	const path = await file.path();
	const out = process.env.LATTICE_EVIDENCE_DIR;
	if (out) fs.copyFileSync(path, `${out}/${file.suggestedFilename()}`);

	const { default: JSZip } = await import('jszip');
	const zip = await JSZip.loadAsync(fs.readFileSync(path));
	const names = Object.keys(zip.files);
	const read = async (suffix: string) => {
		const entry = names.find((n) => n.endsWith(suffix));
		expect(entry, `the bundle carries ${suffix} (had: ${names.filter((n) => !n.includes('fonts/')).join(', ')})`).toBeTruthy();
		return (await zip.file(entry ?? '')?.async('string')) ?? '';
	};

	expect(JSON.parse(await read('/.vscode/extensions.json'))).toEqual({ recommendations: ['marp-team.marp-vscode'] });
	expect(JSON.parse(await read('/.vscode/settings.json'))['markdown.marp.html']).toBe('all');

	const { scripts } = JSON.parse(await read('/package.json'));
	expect(Object.keys(scripts).sort()).toEqual(['html', 'pdf', 'pptx']);
	const { tasks } = JSON.parse(await read('/.vscode/tasks.json'));
	for (const task of tasks) {
		expect(task.type, `${task.label} uses VS Code's npm task type`).toBe('npm');
		if (task.script !== 'install') expect(scripts[task.script], `${task.label} runs a script package.json defines`).toBeTruthy();
	}

	const deck = names.find((n) => /^[^/]+\/[^/]+\.md$/.test(n) && !/README|AGENTS/.test(n)) ?? '';
	const deckFile = deck.split('/').pop() ?? '';
	const readme = await read('/README.md');
	expect(readme, 'the README walks VS Code step by step').toContain('## Quick start: VS Code');
	expect(readme).toContain('## Quick start: command line');
	expect(readme, 'and names the deck this bundle actually carries').toContain(`Click \`${deckFile}\` in the Explorer`);
	expect(readme).toContain('**The name decides the format**');

	// #3598 (owner D3): Lattice's own terms travel with the engine code, byte for byte. The Studio
	// fetches each file by name from its staged export/ folder, so a missing stage drops one silently.
	for (const f of ['LICENSE', 'LICENSE-EXCEPTIONS']) {
		expect(await read(`/${f}`), `${f} in the Studio's bundle matches the repo's`).toBe(fs.readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8'));
	}
	expect(readme).toContain('`LICENSE`, `LICENSE-EXCEPTIONS`');
});

// THE ENGINE STYLESHEET COMES FROM THE PAIR THE BUILD PREPARED (#3596 D5, lib/export/marp-bundle.js MARP_SHEET). The
// production Studio fetches dist/lattice-marp-min.css and its facts from export/, checks both sheets' SHA-256 with
// crypto.subtle, and copies them; a mismatch would work the sheet out again in the page. Either way the bundle must carry
// the same bytes and fonts the CLI ships.
test('a Studio Marp export carries the build-prepared engine stylesheet and its fonts @webkit-tablet @gecko', async ({ page }) => {
	test.slow();
	const asked: string[] = [];
	page.on('response', (r) => {
		if (/\/export\/lattice-marp-min\.(css|json)$/.test(r.url())) asked.push(`${r.url().split('/').pop()} ${r.status()}`);
	});
	await gotoStudio(page);
	await setEditorContent(page, DECK);
	await page.getByRole('button', { name: 'Share', exact: true }).click();
	const [file] = await Promise.all([page.waitForEvent('download'), shareExport(page, 'marp')]);
	const { default: JSZip } = await import('jszip');
	const zip = await JSZip.loadAsync(fs.readFileSync(await file.path()));
	const names = Object.keys(zip.files);
	const sheet = names.find((n) => /^[^/]+\/lattice\.css$/.test(n)) ?? '';
	const prepared = fs.readFileSync(new URL('../../dist/lattice-marp-min.css', import.meta.url), 'utf8');
	const facts = JSON.parse(fs.readFileSync(new URL('../../dist/lattice-marp-min.json', import.meta.url), 'utf8'));
	expect(asked.sort(), 'the Studio fetched the staged pair').toEqual(['lattice-marp-min.css 200', 'lattice-marp-min.json 200']);
	expect(await zip.file(sheet)?.async('string'), 'lattice.css is the build-prepared sheet, byte for byte').toBe(prepared);
	const fonts = names.filter((n) => /\/fonts\/[^/]+$/.test(n)).map((n) => n.split('/').pop()).sort();
	expect(fonts, 'the fonts are the ones the prepared sheet asks for').toEqual(facts.fonts.map((f: { to: string }) => f.to.split('/').pop()).sort());
});

// A DECK THAT NAMES NO THEME EXPORTS IN THE DEFAULT PALETTE (#1895). The CLI and the Studio fell back to different
// palettes; lib/core/default-palette.js declares the engine's default. The Studio hands the export its own palette,
// which starts from site-chrome's DEFAULT_PALETTE, so this real-Studio run fails if that drifts from the engine's.
test('a Studio Marp export of a deck with no theme bundles the default palette', async ({ page }) => {
	test.slow();
	const { DEFAULT_PALETTE } = (await import('../../lib/core/default-palette.js')).default;
	await gotoStudio(page);
	await setEditorContent(page, '# Quarterly review\n\n---\n\n## Next steps\n');
	await page.getByRole('button', { name: 'Share', exact: true }).click();
	const [file] = await Promise.all([page.waitForEvent('download'), shareExport(page, 'marp')]);
	const path = await file.path();
	const out = process.env.LATTICE_EVIDENCE_DIR;
	if (out) fs.copyFileSync(path, `${out}/no-theme-${file.suggestedFilename()}`);
	const { default: JSZip } = await import('jszip');
	const names = Object.keys((await JSZip.loadAsync(fs.readFileSync(path))).files);
	const themes = names.filter((n) => /\/themes\/[^/]+\.css$/.test(n)).map((n) => n.split('/').pop());
	expect(themes, `the bundle's themes (had: ${themes.join(', ')})`).toContain(`${DEFAULT_PALETTE}.css`);
	expect(themes).not.toContain('indaco.css');
});
