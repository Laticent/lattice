// The exported player's controls move on the house curves (engineering/motion.md §1 and §3). Its control layer holds
// them as literals, because the player ships without the UI kit's stylesheet, so this pins each copy to the kit's
// value: a change to one curve fails here until the other follows (owner sign-off on the player's curves, #4500).

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const ROOT = path.resolve(__dirname, '../../..');
const decl = (file, name) => {
	const css = fs.readFileSync(path.join(ROOT, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
	const m = css.match(new RegExp(`(?:^|[\\s;{])${name.replace(/-/g, '\\-')}\\s*:\\s*([^;]+);`));
	assert.ok(m, `${file} declares no ${name}`);
	return m[1].trim().replace(/\s+/g, ' ');
};

test('the player control curves equal the UI kit curves they copy', () => {
	const KIT = 'docs/src/components/ui/tokens.css';
	const CTL = 'lib/ui/controls.tokens.css';
	assert.equal(decl(CTL, '--ctl-ease'), decl(KIT, '--ease-out'), 'a control fade enters and leaves: --ctl-ease is --ease-out');
	assert.equal(decl(CTL, '--ctl-ease-move'), decl(KIT, '--ease-in-out'), 'the progress line moves on screen: --ctl-ease-move is --ease-in-out');
});
