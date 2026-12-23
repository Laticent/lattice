// The exported player's controls move on the house curves (engineering/motion.md §1 and §3). Its control layer holds
// them as literals, because the player ships without the UI kit's stylesheet, so this pins each copy to the kit's
// value: a change to one curve fails here until the other follows (owner sign-off on the player's curves, #4500).

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const ROOT = path.resolve(__dirname, '../../..');
/** Every custom property a stylesheet declares, first declaration wins, read by one fixed pattern (no regex built from a name). */
const decls = (file) => {
	const css = fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
	const out = new Map();
	for (const m of css.matchAll(/(?:^|[\s;{])(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) if (!out.has(m[1])) out.set(m[1], m[2].trim().replace(/\s+/g, ' '));
	return out;
};
const decl = (file, name) => {
	const v = decls(file).get(name);
	assert.ok(v, `${file} declares no ${name}`);
	return v;
};

test('the player control curves equal the UI kit curves they copy', () => {
	const KIT = 'docs/src/components/ui/tokens.css';
	const CTL = 'lib/ui/controls.tokens.css';
	assert.equal(decl(CTL, '--ctl-ease'), decl(KIT, '--ease-out'), 'a control fade enters and leaves: --ctl-ease is --ease-out');
	assert.equal(decl(CTL, '--ctl-ease-move'), decl(KIT, '--ease-in-out'), 'the progress line moves on screen: --ctl-ease-move is --ease-in-out');
});
