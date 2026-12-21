/**
 * checkControlLayer — the shared control layer (lib/ui/) is the ONLY place a control's look lives.
 *
 * The owner's question (2026-12-14): "how do we prevent drift if we upgrade radixui?" This gate is
 * half of the answer: no copy of a value the layer owns can exist to drift. The other half is the
 * side-by-side render in docs/e2e/control-parity.spec.ts, which catches what a text scan cannot
 * (a Radix release that renames a data-state attribute the Studio's classes key on).
 *
 * Six surfaces, each read as text, so every function here is pure (text in, problems out):
 *   1. the layer itself (lib/ui/controls.tokens.css, controls.css): no raw color, and the rules reach
 *      the palette only through a --ctl- token;
 *   2. the player's chrome CSS (`playerCss` in lib/export/player-core.mjs): a rule that styles a
 *      control writes no literal for a property the layer owns (an interpolated CONTROL_VALUES
 *      entry or a bare palette var is fine), and every bar/nav <button> carries the layer's hook;
 *   3. the Studio components that draw these controls (ui/button.tsx, dropdown-menu.tsx,
 *      toolbar.tsx): no arbitrary-value class with a literal, and no Tailwind scale class for an
 *      owned value (shadow, ring width, opacity);
 *   4. the kit's Tailwind bridge (docs/src/components/ui/tokens.css, which styles/tailwind.css imports): imports the tokens and maps each
 *      owned theme key to its token, with no literal of its own;
 *   5. lib/ui/README.md's table of the Radix attributes each ui/ component keys on, kept exact;
 *   6. the site's keyboard focus outline (docs/src/styles/native-widgets.css) reads the layer's tokens.
 * Contract: lib/ui/README.md.
 */

/** CSS properties whose value the layer owns, on any rule that styles a control. */
const OWNED_PROPS = new Set([
	'border-radius', 'font', 'font-family', 'font-size', 'font-weight', 'line-height', 'color', 'background',
	'background-color', 'border', 'border-top', 'border-right', 'border-bottom', 'border-left', 'border-color',
	'border-width', 'box-shadow', 'outline', 'outline-color', 'outline-width', 'outline-offset',
]);
/** What an owned property may hold in a player control rule besides a CONTROL_VALUES interpolation. */
const NEUTRAL = new Set(['transparent', 'inherit', 'initial', 'unset', 'revert', 'currentcolor', 'none', 'normal', '0']);

/** The player's control elements, matched anywhere in a selector's LAST compound (so `#lp-prev svg` is not one,
 * but `button#lp-prev` and `.lx-ctl:hover` are). */
const PLAYER_CONTROL = /\.lx-ctl\b|#lp-(?:bar|play|guide|mode|full|notes-btn|prev|next|top|bottom)\b|\.lp-seg\b|\.lp-nj-l\b|\.lp-nj-mode\b|\[data-lp-btn\b|\[for=lp-nj-/;
/** A bare button or label inside a control row is a control too. */
const ROW = /#lp-(?:bar|nav|read-nav)\b/;
const BARE = /^(?:button|label)(?:[:[.#]|$)/;
/** Bar and nav buttons that must wear the layer (`class="lx-ctl"`). */
const PLAYER_BUTTON = /<button (?:id="lp-(?:play|guide|notes-btn|full|mode|prev|next|top|bottom)"|data-lp-btn="[a-z-]+")[^>]*>/g;

const HEX = /#[0-9a-fA-F]{3,8}\b/;
const RAW_COLOR = /\b(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb)\(/;

const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

/** Innermost `selector{decls}` rules, @media bodies included. */
function rules(css) {
	const out = [];
	const re = /([^{}]+)\{([^{}]*)\}/g;
	for (let m = re.exec(css); m; m = re.exec(css)) {
		const selector = m[1].replace(/^[\s\S]*@media[^{]*$/, '').trim();
		if (selector) out.push({ selector, decls: m[2] });
	}
	return out;
}

function decls(body) {
	return body.split(';').map((d) => {
		const i = d.indexOf(':');
		return i < 0 ? null : { prop: d.slice(0, i).trim().toLowerCase(), value: d.slice(i + 1).trim() };
	}).filter(Boolean);
}

const lastCompound = (sel) => sel.trim().split(/[\s>+~]+/).pop();

/**
 * What an owned property's value writes BESIDES a CONTROL_VALUES interpolation and a neutral keyword: a hex or a
 * raw color, a named color, a palette var, a length, a weight, a font. Any of those is a look decided outside the
 * layer, so the player rule is the place drift would hide. Returns the offending text, or null.
 */
function ownedLiteral(_prop, value) {
	const v = value.replace(/\$\{[^}]*\}|INTERP/g, ' ').replace(/!important/, '').trim();
	const rest = v.split(/[\s,/]+/).filter((t) => t && !NEUTRAL.has(t.toLowerCase()) && !/^solid$/i.test(t));
	return rest.length ? rest.join(' ') : null;
}

/** 1. The layer. */
function layerProblems({ tokensCss, rulesCss }) {
	const problems = [];
	const tokens = stripComments(tokensCss);
	for (const d of decls(tokens.match(/:root\s*\{([\s\S]*?)\}/)?.[1] ?? '')) {
		if (HEX.test(d.value)) problems.push(`lib/ui/controls.tokens.css: ${d.prop} is a hex color; derive it from a palette role (var(--accent) …) so it follows the theme`);
		if (RAW_COLOR.test(d.value) && !/^--ctl-shadow-/.test(d.prop)) problems.push(`lib/ui/controls.tokens.css: ${d.prop} is a raw color; only the neutral --ctl-shadow-* tokens may be`);
	}
	for (const r of rules(stripComments(rulesCss))) {
		for (const d of decls(r.decls)) {
			if (HEX.test(d.value) || RAW_COLOR.test(d.value)) problems.push(`lib/ui/controls.css: \`${r.selector}\` ${d.prop} writes a raw color; use a --ctl- token`);
			const foreign = (d.value.match(/var\(--(?!ctl-)[a-z0-9-]+/g) || []);
			if (foreign.length) problems.push(`lib/ui/controls.css: \`${r.selector}\` ${d.prop} reads ${foreign.map((f) => f.slice(4)).join(', ')} directly; route it through a --ctl- token in controls.tokens.css`);
		}
	}
	return problems;
}

/** 2. The player. `source` is lib/export/player-core.mjs. */
function playerProblems(source) {
	const problems = [];
	const start = source.indexOf('export function playerCss(');
	if (start < 0) return ['lib/export/player-core.mjs: `playerCss` not found; checkControlLayer must learn where the player chrome CSS moved'];
	const end = source.indexOf('\nexport ', start + 1);
	// A simple `${…}` (no nested template) is a value read from elsewhere (CONTROL_VALUES, the canvas),
	// never a literal; replace it so its braces do not read as a rule.
	const css = stripComments(source.slice(start, end < 0 ? undefined : end)).replace(/\$\{[^{}`]*\}/g, 'INTERP');
	for (const r of rules(css)) {
		const controls = r.selector.split(',').filter((s) => PLAYER_CONTROL.test(lastCompound(s)) || (ROW.test(s) && BARE.test(lastCompound(s))));
		if (!controls.length) continue;
		for (const d of decls(r.decls)) {
			if (!OWNED_PROPS.has(d.prop)) continue;
			const why = ownedLiteral(d.prop, d.value);
			if (why) problems.push(`lib/export/player-core.mjs: \`${controls[0].trim()}\` sets ${d.prop}: ${d.value} (\`${why}\` is a look the control layer owns); delete it (the .lx-ctl rule supplies it) or interpolate a CONTROL_VALUES token`);
		}
	}
	for (const m of source.matchAll(PLAYER_BUTTON)) {
		const lineStart = source.lastIndexOf('\n', m.index) + 1;
		if (/^\s*(?:\/\/|\*)/.test(source.slice(lineStart, m.index))) continue; // a comment naming the button
		if (!/\sclass="[^"]*\blx-ctl\b/.test(m[0])) problems.push(`lib/export/player-core.mjs: ${m[0].slice(0, 60)}… carries no class="lx-ctl"; a bar or nav button wears the control layer`);
	}
	if (!/from '\.\.\/ui\/controls\.generated\.mjs'/.test(source)) problems.push('lib/export/player-core.mjs: does not import lib/ui/controls.generated.mjs');
	return problems;
}

/** 3. A Studio ui component's source. */
const STUDIO_LITERAL = /(?:^|[\s"'`:])((?:rounded|text|leading|font|h|w|size|min-w|min-h|max-w|p|px|py|pt|pb|pl|pr|gap|ring|shadow|bg|border|outline|opacity)-\[([^\]]+)\])/g;
// Tailwind's own scale for a value the layer owns: a shadow, a ring width, an opacity, and an opacity mix of a layer
// role (`bg-primary/90`, `ring-ring/50`). Spacing steps (`h-8`, `gap-2`) pass: Tailwind's spacing unit is the layer's
// (`--spacing` in TAILWIND_MAP).
const STUDIO_SCALE = /(?:^|[\s"'`:])((?:shadow-(?:2xs|xs|sm|md|lg|xl|2xl))|(?:ring-\d+)|(?:opacity-\d+)|(?:(?:bg|ring|border|text)-(?:primary|accent|input|ring|background|foreground|border|popover|secondary|muted)\/\d+))(?=[\s"'`]|$)/g;
// Comments are prose, not classes: a `#4109` issue reference is not a hex color, a `was shadow-md` note not a class.
const stripCodeComments = (src) => src.replace(/\{?\/\*[\s\S]*?\*\/\}?/g, ' ').replace(/(^|[^:"'`])\/\/[^\n]*/g, '$1');
function studioProblems(file, raw) {
	const problems = [];
	const source = stripCodeComments(raw);
	for (const m of source.matchAll(STUDIO_LITERAL)) {
		if (/\d(?:px|rem|em|%)|#|rgb|hsl/.test(m[2])) problems.push(`${file}: \`${m[1]}\` writes a literal the control layer owns; use its token, e.g. \`${m[1].split('-[')[0]}-(--ctl-…)\``);
	}
	for (const m of source.matchAll(STUDIO_SCALE)) problems.push(`${file}: \`${m[1]}\` takes Tailwind's own scale for a value the control layer owns; use \`${m[1].replace(/-[^-]+$/, '')}-(--ctl-…)\``);
	if (HEX.test(source.replace(/&#x?[0-9a-f]+;/gi, ''))) problems.push(`${file}: a hex color literal; controls take color from the palette through the layer`);
	return problems;
}

/** The Tailwind theme keys the layer owns, and the token each must read. */
const TAILWIND_MAP = {
	'--spacing': '--ctl-space',
	'--radius': '--ctl-radius',
	'--lx-ui-accent': '--ctl-hover',
	'--color-ring': '--ctl-ring-edge',
	'--radius-sm': '--ctl-radius-sm',
	'--radius-md': '--ctl-radius-md',
	'--radius-lg': '--ctl-radius-lg',
	'--radius-xl': '--ctl-radius-xl',
	'--text-sm': '--ctl-font-size',
	'--text-sm--line-height': '--ctl-line-height',
	'--text-xs': '--ctl-font-size-xs',
	'--text-xs--line-height': '--ctl-line-height-xs',
	'--font-weight-medium': '--ctl-font-weight',
};
/** 4. The kit's Tailwind bridge (docs/src/components/ui/tokens.css). */
function tailwindProblems(css) {
	const problems = [];
	const text = stripComments(css);
	if (!/@import\s+['"][./]*lib\/ui\/controls\.tokens\.css['"]/.test(text)) problems.push('docs/src/components/ui/tokens.css: does not import lib/ui/controls.tokens.css');
	// Every custom-property declaration, by name, from one fixed pattern (no regex built from a key).
	const declared = new Map();
	for (const m of text.matchAll(/(?:^|[\s;{])(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) declared.set(m[1], [...(declared.get(m[1]) || []), m[2].trim()]);
	for (const [key, token] of Object.entries(TAILWIND_MAP)) {
		const seen = declared.get(key) || [];
		if (!seen.length) problems.push(`docs/src/components/ui/tokens.css: ${key} is not mapped; set it to var(${token})`);
		for (const v of seen) if (v !== `var(${token})`) problems.push(`docs/src/components/ui/tokens.css: ${key}: ${v}; the control layer owns it, so it must read var(${token})`);
	}
	return problems;
}

/** What a ui/ component's classes select on: Radix data attributes and `--radix-*` properties. */
const keyedAttrs = (source) => new Set(source.match(/data-\[[a-z-]+(?:=[a-z-]+)?\]|--radix-[a-z-]+/g) || []);

/**
 * 5. lib/ui/README.md's table names every data attribute and `--radix-*` property each ui/ component that
 * imports `radix-ui` keys on, so a Radix bump PR has a true checklist. `files` maps a file name
 * (`dropdown-menu.tsx`) to its source.
 */
function radixDocProblems(readme, files) {
	const problems = [];
	const rows = new Map();
	for (const line of readme.split('\n')) {
		const m = line.match(/^\| `([a-z-]+\.tsx)` \|([^|]*)\|/);
		if (m) rows.set(m[1], new Set(m[2].match(/data-\[[a-z-]+(?:=[a-z-]+)?\]|--radix-[a-z-]+/g) || []));
	}
	for (const [name, source] of Object.entries(files)) {
		if (!/from ["'](?:radix-ui|@radix-ui\/[a-z-]+)["']/.test(source)) continue;
		const used = keyedAttrs(source);
		const listed = rows.get(name) || new Set();
		const missing = [...used].filter((a) => !listed.has(a));
		const stale = [...listed].filter((a) => !used.has(a));
		if (missing.length) problems.push(`lib/ui/README.md: ${name} keys on ${missing.join(', ')}; add ${missing.length === 1 ? 'it' : 'them'} to its row in "Radix data attributes our styles rely on", so a Radix bump PR knows to check ${missing.length === 1 ? 'it' : 'them'}`);
		if (stale.length) problems.push(`lib/ui/README.md: ${name}'s row lists ${stale.join(', ')}, which it no longer uses; remove ${stale.length === 1 ? 'it' : 'them'}`);
	}
	return problems;
}

/** 6. The site's keyboard outline (docs/src/styles/native-widgets.css) reads the layer's focus tokens. */
function siteFocusProblems(css) {
	const text = stripComments(css);
	const rule = text.match(/:where\(a, button[^{]*:focus-visible[^{]*\{([^}]*)\}/);
	if (!rule) return ['docs/src/styles/native-widgets.css: the site-wide :focus-visible outline rule is gone; checkControlLayer must learn where the Studio draws keyboard focus'];
	const problems = [];
	const want = { outline: 'var(--ctl-focus-width) solid var(--ctl-ring-edge)', 'outline-offset': 'var(--ctl-focus-offset)' };
	for (const d of decls(rule[1])) {
		if (d.prop in want && d.value !== want[d.prop]) problems.push(`docs/src/styles/native-widgets.css: the :focus-visible outline sets ${d.prop}: ${d.value}; the control layer owns it, so it must read ${want[d.prop]}`);
	}
	return problems;
}

module.exports = { siteFocusProblems, radixDocProblems, OWNED_PROPS, TAILWIND_MAP, layerProblems, playerProblems, studioProblems, tailwindProblems, ownedLiteral, rules };
