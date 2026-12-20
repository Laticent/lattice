/**
 * Unit: in dark mode, a theme's `--accent-soft` panel stands off its slide (`--bg`), and the accent
 * still reads on it.
 *
 * Eight themes (ardesia, atelier, brina, burgundy, crepuscolo, laguna, magnolia, mustard) set the dark
 * arm of `--accent-soft` to exactly the dark `--bg`, so every layout that fills a panel with it (the kpi
 * hero, split-panel, cards; 12 components) lost the panel in dark. The owner saw it on the Studio's
 * board-review sample deck (#3893) and chose to fix the eight themes, not the kpi alone.
 *
 * Floors: the panel is at least 1.10:1 off `--bg` (the healthy themes measured 1.14 to 1.50 when this
 * was written), and `--accent` reads at AA (4.5:1) on it, as `design/theming.md` asks of the soft ink.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const THEMES = path.join(__dirname, '../../../palettes');

const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const luminance = (hex) => {
	const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
	const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return (hi + 0.05) / (lo + 0.05);
};

/** The dark arm of `--name: light-dark(L, D)`, resolved through one `var(--x)` to a hex; null when not a pair. */
function darkArm(css, name) {
	const m = css.match(new RegExp(`^\\s+--${name}:\\s+light-dark\\(([^\\n]+?)\\);`, 'm'));
	if (!m) return null;
	const arm = m[1].split(/,(?![^(]*\))/)[1]?.trim();
	if (!arm) return null;
	if (/^#[0-9A-Fa-f]{6}$/.test(arm)) return arm;
	const ref = arm.match(/^var\(--([a-z0-9-]+)\)$/);
	if (!ref) return null;
	const hex = css.match(new RegExp(`--${ref[1]}:\\s*(#[0-9A-Fa-f]{6})`));
	return hex ? hex[1] : null;
}

const themes = fs
	.readdirSync(THEMES, { withFileTypes: true })
	.filter((d) => d.isDirectory() && fs.existsSync(path.join(THEMES, d.name, `${d.name}.css`)))
	.map((d) => ({ name: d.name, css: fs.readFileSync(path.join(THEMES, d.name, `${d.name}.css`), 'utf8') }))
	.map((t) => ({ ...t, bg: darkArm(t.css, 'bg'), soft: darkArm(t.css, 'accent-soft'), accent: darkArm(t.css, 'accent') }))
	.filter((t) => t.bg && t.soft && t.accent);

test('the check reads the themes it is meant to guard', () => {
	// The eight fixed themes, and the healthy ones, all declare the three tokens as hex pairs. A count that
	// drops means the parser stopped seeing a theme and the floors below would pass on fewer.
	assert.ok(themes.length >= 14, `read ${themes.length} themes: ${themes.map((t) => t.name).join(', ')}`);
});

for (const t of themes) {
	test(`${t.name}: the dark --accent-soft panel stands off --bg, and the accent reads on it`, () => {
		const lift = ratio(t.soft, t.bg);
		assert.ok(lift >= 1.1, `dark --accent-soft ${t.soft} is ${lift.toFixed(2)}:1 off --bg ${t.bg}; a panel filled with it vanishes`);
		const ink = ratio(t.accent, t.soft);
		assert.ok(ink >= 4.5, `dark --accent ${t.accent} reads ${ink.toFixed(2)}:1 on --accent-soft ${t.soft}, under AA`);
	});
}
