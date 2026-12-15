/**
 * Studio's buttons say what they do (design/editorial.md §Studio buttons that commit).
 *
 * The rule, in short: a live change closes with Done and has Undo on its toast; a staged form has Cancel and Save (or
 * the action's own verb); only what cannot be undone asks first, in the Studio's own dialog, with a button named for
 * the act. Never OK, Yes or "Sure?". The audit that found the drift is
 * engineering/decisions/2026-12-14-studio-action-semantics.md; this scan keeps the words from coming back.
 *
 * What it reads: every Studio source file (`docs/src/components/studio/**`, tests excluded). What it fails on:
 *   · the browser's own boxes, `window.confirm(`, `window.prompt(` and `window.alert(`, whose buttons read OK and Cancel
 *     and name nothing;
 *   · a button or menu item whose whole visible text is one of the banned words: OK, Yes, Sure?, Confirm, Bring back.
 *
 * It cannot see behavior (whether a tap outside keeps work): each surface's own e2e spec holds that.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..', '..', 'docs', 'src', 'components', 'studio');
const SOURCE = /\.(ts|tsx|js|mjs)$/;
const TEST = /\.(test|spec)\.|[\\/]__tests__[\\/]/;

function files(dir) {
	const out = [];
	for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
		const p = path.join(dir, e.name);
		if (e.isDirectory()) out.push(...files(p));
		else if (SOURCE.test(e.name) && !TEST.test(p)) out.push(p);
	}
	return out;
}

/** Drop comments, so a note that names a banned word (this rule's own explanations) is not a finding. */
function code(text) {
	return text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
}

const BOXES = /\bwindow\.(confirm|prompt|alert)\s*\(/;
const WORDS = ['OK', 'Yes', 'Sure?', 'Confirm', 'Bring back'];
// The whole text of a <button>, <Button> or <DropdownMenuItem>, after any icon: `>…Word</Button>`.
const LABEL = new RegExp(`>\\s*(?:<[A-Z][\\w.]*[^>]*/>\\s*)*(${WORDS.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\s*</(?:button|Button|DropdownMenuItem)>`);

function scan() {
	const found = [];
	for (const f of files(ROOT)) {
		const text = code(fs.readFileSync(f, 'utf8'));
		const at = (i) => `${path.relative(path.join(ROOT, '..', '..', '..', '..'), f)}:${text.slice(0, i).split('\n').length}`;
		// The whole file, not line by line: a label often sits on its own line, with its closing tag on the next.
		for (const m of text.matchAll(new RegExp(BOXES.source, 'g'))) found.push(`${at(m.index)}: window.${m[1]}( — ask in the Studio's own dialog, with a button named for the act`);
		for (const m of text.matchAll(new RegExp(LABEL.source, 'g'))) found.push(`${at(m.index)}: a button reading "${m[1]}" — name it for what it does`);
	}
	return found;
}

test('Studio opens no browser box and no button reads OK, Yes, Sure?, Confirm or Bring back', () => {
	assert.deepEqual(scan(), []);
});

test('the scan sees what it bans (its own failing arm)', () => {
	assert.match('	const ok = window.confirm("End?");', BOXES);
	assert.match('	const t = window.prompt(where);', BOXES);
	assert.match('<Button onClick={go}>OK</Button>', LABEL);
	assert.match('<button type="button"><RotateCcw className="size-3.5" /> Bring back</button>', LABEL);
	assert.match('<DropdownMenuItem>Sure?</DropdownMenuItem>', LABEL);
	assert.match('<button>\n\t\t<RotateCcw className="size-3.5" /> Bring back\n\t</button>', LABEL);
	assert.doesNotMatch('<Button>Okay, end session</Button>', LABEL);
	assert.doesNotMatch(code('// never window.confirm( here'), BOXES);
});
