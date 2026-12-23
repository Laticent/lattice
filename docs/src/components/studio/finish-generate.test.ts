import { describe, expect, it } from 'vitest';
import {
	BUILTIN_FINISH_RECIPES,
	coerceRecipe,
	DEFAULT_RECIPE,
	EDGE_TYPES,
	type FinishRecipe,
	generateFinishCss,
	generateSwatch,
	MARK_TYPES,
	mergeFinishOverride,
	recipeSlots,
	safeFinishSlug,
	sanitizeGlyph,
	TEXTURE_TYPES,
	WASH_TYPES,
} from './finish-generate';

// Exercise every layer type so the export-safety assertions cover the full vocab.
const everyRecipe = (): FinishRecipe[] => {
	const out: FinishRecipe[] = [DEFAULT_RECIPE, ...Object.values(BUILTIN_FINISH_RECIPES)];
	for (const w of WASH_TYPES) out.push({ ...DEFAULT_RECIPE, wash: { type: w, intensity: 12 } });
	for (const t of TEXTURE_TYPES) out.push({ ...DEFAULT_RECIPE, texture: { type: t, intensity: 9, scale: 30 } });
	for (const m of MARK_TYPES) out.push({ ...DEFAULT_RECIPE, mark: { type: m, placement: 'top-right' } });
	for (const e of EDGE_TYPES) out.push({ ...DEFAULT_RECIPE, edge: { type: e, intensity: 10 } });
	return out;
};

describe('finish-generate', () => {
	it('emits a rich screen rule + a @media print + .lattice-exporting opaque override', () => {
		const css = generateFinishCss('my-finish', DEFAULT_RECIPE);
		// The RICH (screen default) rule comes first and drives the engine compositor.
		expect(css.startsWith('section.finish.finish-my-finish,\nsection.finish.finish-my-finish :is(.panel-left, .panel-right, .compare-left) {')).toBe(true);
		// All four engine layer slots are declared (self-defining — never inherits).
		expect(css).toContain('--fin-wash:');
		expect(css).toContain('--fin-texture:');
		expect(css).toContain('--fin-mark:');
		expect(css).toContain('--fin-edge:');
		// BOTH export guards are present, each re-pointing the full-bleed slots. The
		// export-class guard matches the section itself (the html-to-image raster clones the
		// section only); an ancestor-led arm would pack to a section inside a section.
		expect(css).toContain('@media print {');
		expect(css).not.toContain(':where(.lattice-exporting)');
		expect(css).toContain('section.finish.finish-my-finish.lattice-exporting,');
		expect(css).toContain('section.finish.finish-my-finish.lattice-exporting :is(.panel-left, .panel-right, .compare-left) {');
	});

	// Split the generated CSS into the SCREEN block (the leading `section…{…}` rule,
	// before the first `@media`) and the EXPORT blocks (`@media print` + the
	// `.lattice-exporting` rule). The export blocks are the FLIP only: each re-points a slot to
	// the `-opaque` mirror the screen rule declares (the EXPORT_FACES table, followup 2400-p2).
	// So the export FACE, what bakes into a PDF/PPTX, is those mirrors, read back here under the
	// slot names they replace.
	const screenBlock = (css: string): string => css.slice(0, css.indexOf('@media print'));
	const exportBlocks = (css: string): string => css.slice(css.indexOf('@media print'));
	const exportFace = (css: string): string =>
		[...screenBlock(css).matchAll(/(--fin-[a-z-]+)-opaque:([^;]*);/g)].map((m) => `${m[1]}:${m[2]};`).join('\n');
	// A CSS mask PROPERTY (`mask:`, `mask-image:`, `-webkit-mask-*:`), which PDFKit drops. The
	// `--fin-mask` custom property is a background layer, not a mask, so it is allowed.
	const MASK_PROPERTY = /(^|[\s;{])(-webkit-)?mask(-[a-z]+)?\s*:/i;
	// Pull one slot's value out of a rule (e.g. `--fin-wash`). The slot value runs to
	// the terminating `;` (color-mix has no `;` inside it).
	const slotValue = (css: string, slot: string): string => new RegExp(`--${slot}:([^;]*)`).exec(css)?.[1] ?? '';

	it('the EXPORT face is export-safe for EVERY layer type: no full-bleed transparent fade, no mask/url/hex/margin', () => {
		for (const r of everyRecipe()) {
			const css = generateFinishCss('x', r);
			const exp = exportFace(css);
			// The export blocks restate no value: every declaration is a flip onto a mirror.
			for (const d of exportBlocks(css).matchAll(/(--fin-[a-z-]+):\s*([^;]*);/g)) {
				expect(d[2], `${d[1]} in an export block must flip to its mirror`).toBe(`var(${d[1]}-opaque, none)`);
			}
			// OPAQUE-TO-OPAQUE — the load-bearing PDF rule (base.finish.css header). In the
			// EXPORT blocks the FULL-BLEED slots (wash z1, edge z4) must fade opaque→opaque:
			// NO `transparent` (a 0-alpha area fade grays into a muddy cloud in PDF export).
			expect(slotValue(exp, 'fin-wash'), `transparent in the EXPORT full-bleed WASH: ${exp}`).not.toMatch(/transparent/);
			expect(slotValue(exp, 'fin-edge'), `transparent in the EXPORT full-bleed EDGE: ${exp}`).not.toMatch(/transparent/);
			// The TEXTURE also flips to opaque on export (it's face-variant — the rich face
			// mixes the line/dot into `transparent`). In the export block, every color-mix in
			// the texture must mix into var(--fin-canvas, var(--bg)), never into `transparent`; the ONLY allowed
			// `transparent` is the hard 1px stripe/dot GAP, never a `transparent <pct>%` fade.
			const expTex = slotValue(exp, 'fin-texture');
			expect(expTex, `EXPORT texture must mix the pattern into var(--fin-canvas, var(--bg)), not transparent: ${expTex}`).not.toMatch(/transparent\)/);
			expect(expTex, `EXPORT texture must not area-fade to transparent: ${expTex}`).not.toMatch(/transparent\s+\d+%/);
			// No mask/url/hex/margin in EITHER face (whole CSS).
			expect(css, 'mask drops in PDFKit').not.toMatch(MASK_PROPERTY);
			expect(css, 'url() adds exfil surface').not.toMatch(/url\(/i);
			expect(css, 'hex literal violates HARD RULE #3').not.toMatch(/#[0-9a-f]{3,8}\b/i);
			expect(css, 'margin violates HARD RULE #20').not.toMatch(/(^|[\s;{])margin\b/i);
			// Palette-blind — color comes only through var()/color-mix.
			expect(css).toMatch(/var\(--accent\)|var\(--fin-canvas, var\(--bg\)\)|var\(--text-heading/);
		}
	});

	it('a Foundry TEXTURE finish flips its texture to opaque on export (matching the built-in finishes)', () => {
		// A grid texture, no wash/edge — the rich screen face mixes the lines into
		// `transparent`; the export face (both @media print and .lattice-exporting) must
		// mix them into var(--fin-canvas, var(--bg)) instead, so the pattern bakes opaque-clean.
		const css = generateFinishCss('grid-only', {
			wash: { type: 'none', intensity: 10 },
			texture: { type: 'grid', intensity: 9, scale: 30 },
			mark: { type: 'none', placement: 'center' },
			edge: { type: 'none', intensity: 6 },
		});
		const exp = exportFace(css);
		// The export face (the texture's mirror) mixes its color into var(--fin-canvas, var(--bg)),
		// and both export blocks flip the texture onto it.
		expect(exp).toContain('--fin-texture:');
		expect(exportBlocks(css).match(/--fin-texture: var\(--fin-texture-opaque, none\)/g)).toHaveLength(2);
		expect(slotValue(exp, 'fin-texture')).toContain('var(--fin-canvas, var(--bg))');
		expect(slotValue(exp, 'fin-texture'), 'export texture line color must be opaque, not alpha').not.toMatch(/transparent\)/);
		// The screen (rich) texture, by contrast, DOES mix into transparent.
		expect(slotValue(screenBlock(css), 'fin-texture')).toMatch(/transparent\)/);
	});

	it('the SCREEN face may use alpha fades (rich look) but still NO mask/url/hex/margin', () => {
		for (const r of everyRecipe()) {
			const css = generateFinishCss('x', r);
			const screen = screenBlock(css);
			// Screen is allowed alpha (fade-to-transparent / color-mix into transparent) —
			// it's composited by the browser, never baked into a PDF. No assertion against
			// `transparent` here (that's the whole point of the rich variant).
			// But the screen face is still exfil/palette safe.
			expect(screen, 'mask drops in PDFKit').not.toMatch(MASK_PROPERTY);
			expect(screen, 'url() adds exfil surface').not.toMatch(/url\(/i);
			expect(screen, 'hex literal violates HARD RULE #3').not.toMatch(/#[0-9a-f]{3,8}\b/i);
			expect(screen, 'margin violates HARD RULE #20').not.toMatch(/(^|[\s;{])margin\b/i);
			expect(screen).toMatch(/var\(--accent\)|var\(--fin-canvas, var\(--bg\)\)|var\(--text-heading/);
		}
	});

	it('re-sanitizes the slug (defense in depth — a crafted name cannot escape the selector)', () => {
		const css = generateFinishCss('evil } body { color: red ', DEFAULT_RECIPE);
		expect(css.startsWith('section.finish.finish-evil-body-color-red,\nsection.finish.finish-evil-body-color-red :is(.panel-left, .panel-right, .compare-left) {')).toBe(true);
		expect(css).not.toContain('body {');
		expect(safeFinishSlug('  ')).toBe('custom');
		expect(safeFinishSlug('A B/C')).toBe('a-b-c');
	});

	it('intensity + scale flow into the output as numbers', () => {
		const css = generateFinishCss('a', { wash: { type: 'corner-glow', intensity: 14 }, texture: { type: 'grid', intensity: 9, scale: 32 }, mark: { type: 'none', placement: 'center' }, edge: { type: 'none', intensity: 6 } });
		// The EXPORT (opaque) wash carries the literal intensity (no rich lift).
		expect(exportFace(css)).toContain('var(--field-accent, var(--accent)) 14%');
		// The SCREEN (rich) wash lifts the accent a touch (alpha falloff): 14 → 17.
		expect(screenBlock(css)).toContain('var(--field-accent, var(--accent)) 17%');
		// Scale flows through (face-invariant) on the screen texture.
		expect(css).toContain('32px');
	});

	it('coerceRecipe clamps an out-of-vocab / out-of-range AI reply to the closed set', () => {
		const r = coerceRecipe({ wash: { type: 'rainbow', intensity: 999 }, texture: { type: 'grid', intensity: -5, scale: 5 }, mark: { type: 'skull', placement: 'nowhere' }, edge: {} });
		expect(WASH_TYPES).toContain(r.wash.type);
		expect(r.wash.type).toBe('none'); // unknown → none
		expect(r.wash.intensity).toBeLessThanOrEqual(20);
		expect(r.texture.intensity).toBeGreaterThanOrEqual(3);
		expect(r.texture.scale).toBeGreaterThanOrEqual(12);
		expect(MARK_TYPES).toContain(r.mark.type);
		expect(r.mark.type).toBe('none');
		expect(EDGE_TYPES).toContain(r.edge.type);
	});

	it('coerceRecipe never throws on garbage input', () => {
		expect(() => coerceRecipe(null)).not.toThrow();
		expect(() => coerceRecipe('nonsense')).not.toThrow();
		expect(() => coerceRecipe(42)).not.toThrow();
	});

	it('reads the layer under its old name once, as restraint: a saved finish and a finish-override written before the rename', () => {
		const old = 'backdrop'; // rename-vocabulary: keep, the old name
		expect(coerceRecipe({ [old]: { strength: 0.6, clearance: 'on' } }).restraint).toEqual({ strength: 0.6, clearance: true });
		expect(old in coerceRecipe({ [old]: { strength: 0.6 } })).toBe(false);
		const merged = mergeFinishOverride(coerceRecipe({ restraint: { clearance: true } }), { [old]: { strength: '0.3' } });
		expect(merged.restraint).toEqual({ strength: 0.3, clearance: true });
	});

	it('coerceRecipe carries a BAKED restraint (strength/clearance), dropping defaults', () => {
		// a real baked restraint round-trips (clamped)
		expect(coerceRecipe({ restraint: { strength: 0.6, clearance: 'on' } }).restraint).toEqual({ strength: 0.6, clearance: true });
		expect(coerceRecipe({ restraint: { strength: 1.8 } }).restraint).toBeUndefined(); // clamps to 1 = full = default → dropped
		expect(coerceRecipe({ restraint: { strength: 1, clearance: false } }).restraint).toBeUndefined(); // all-default → no key
		// a plain finish (no restraint) carries no restraint key
		expect('restraint' in coerceRecipe({ wash: { type: 'grid' } })).toBe(false);
		// clearance alone (no strength) is kept
		expect(coerceRecipe({ restraint: { clearance: true } }).restraint).toEqual({ clearance: true });
	});

	it('coerces a SPOTLIGHT window from the triple string OR an object; clamps; drops garbage', () => {
		// the front-matter TRIPLE grammar `x y radius`
		expect(coerceRecipe({ restraint: { spotlight: '84 30 40' } }).restraint).toEqual({ spotlight: { x: 84, y: 30, radius: 40 } });
		// comma-separated is fine too; radius clamps into range
		expect(coerceRecipe({ restraint: { spotlight: '50, 50, 200' } }).restraint).toEqual({ spotlight: { x: 50, y: 50, radius: 70 } });
		// object form (the stored recipe)
		expect(coerceRecipe({ restraint: { spotlight: { x: 70, y: 36, radius: 38 } } }).restraint).toEqual({ spotlight: { x: 70, y: 36, radius: 38 } });
		// a crafted / short / non-numeric value is dropped entirely (HARD RULE #22)
		expect(coerceRecipe({ restraint: { spotlight: '40 30 20; }' } }).restraint).toBeUndefined();
		expect(coerceRecipe({ restraint: { spotlight: '50 50' } }).restraint).toBeUndefined();
		expect(coerceRecipe({ restraint: { spotlight: '' } }).restraint).toBeUndefined();
	});

	it('BAKES the restraint layer into the generated CSS as deck-overridable --fin-* tokens', () => {
		// The baked paint-layer tokens (`--fin-backdrop-*` before the finish rename; rename-vocabulary: keep); `--fin-canvas` and the rest are not these.
		const BAKED_FINISH_LAYER = /--fin-(?:strength|mask|mask-opaque|veil-weight|clear-scrim|dim-scrim)\b/;
		const css = generateFinishCss('x', coerceRecipe({ restraint: { strength: 0.5, clearance: true } }));
		expect(css).toMatch(/--fin-strength:\s*0\.50/); // baked strength
		// clearance switches on the shared content-box layer (base.finish.css), not the old ellipse
		expect(css).toMatch(/--fin-clear-scrim:\s*var\(--finish-clear-fill\)/);
		expect(css).not.toMatch(/--finish-clear-mask/);
		// only the baked axes appear
		const strengthOnly = generateFinishCss('x', coerceRecipe({ restraint: { strength: 0.5 } }));
		expect(strengthOnly).toMatch(/--fin-strength/);
		expect(screenBlock(strengthOnly)).not.toMatch(/--fin-mask/);
		// a baked mask switches strength to the veil (poppler wedge); strength alone stays opacity
		expect(css).toMatch(/--fin-veil-weight:\s*1/);
		expect(css).toMatch(/--fin-dim-scrim:\s*var\(--finish-veil-fill\)/);
		expect(strengthOnly).not.toMatch(/--fin-veil-weight/);
		const spotOnly = generateFinishCss('x', coerceRecipe({ restraint: { spotlight: { x: 50, y: 50, radius: 30 } } }));
		expect(spotOnly).toMatch(/--fin-veil-weight:\s*1/);
		// a plain finish (no baked restraint) bakes none (its print flip still names the mask slot;
		// with no mirror declared it resolves to `none`)
		expect(screenBlock(generateFinishCss('x', coerceRecipe({ wash: { type: 'grid' } })))).not.toMatch(BAKED_FINISH_LAYER);
		// full strength (=1) is the default → not baked
		expect(screenBlock(generateFinishCss('x', coerceRecipe({ restraint: { strength: 1 } })))).not.toMatch(BAKED_FINISH_LAYER);
	});

	it('re-points a baked SPOTLIGHT mask to its opaque mirror for print only; the Studio raster keeps the feather', () => {
		// PDF-safety: the finish's own `section.finish.finish-<slug>` (0,2,1) rich setter would
		// beat base.finish.css's (0,1,1) `section.finish` flip, so the feathered mask would gray
		// in the vector PDF. generateFinishCss emits the flip at its OWN specificity, from the
		// EXPORT_FACES table the engine's flip is written from, so it names the mask slot for every
		// finish. A finish with no spotlight declares no mirror, so the flip resolves to `none`,
		// as the engine flip did for it before. A baked CLEARANCE is a separate layer
		// (`--fin-clear-scrim`) whose export face lives in base.finish.css.
		const css = generateFinishCss('x', coerceRecipe({ restraint: { spotlight: { x: 50, y: 50, radius: 30 } } }));
		const print = css.slice(css.indexOf('@media print'), css.indexOf(':where('));
		expect(print).toMatch(/--fin-mask:\s*var\(--fin-mask-opaque,\s*none\)/); // @media print
		// The Studio raster (html-to-image) draws the feathered radial cleanly; the hard mirror
		// printed a solid-edged window in every Studio download (backdrop-register.md §4.8).
		const exporting = css.slice(css.indexOf(':where('));
		expect(exporting).not.toMatch(/--fin-mask/); // .lattice-exporting
		// a clearance or a plain finish bakes no mask and no mirror
		expect(screenBlock(generateFinishCss('x', coerceRecipe({ restraint: { clearance: true } })))).not.toMatch(/--fin-mask/);
		expect(screenBlock(generateFinishCss('x', coerceRecipe({ wash: { type: 'grid' } })))).not.toMatch(/--fin-mask/);
	});

	it('BAKES a spotlight window mask (rich feather + opaque hard mirror), taking precedence over clearance', () => {
		const css = generateFinishCss('x', coerceRecipe({ restraint: { clearance: true, spotlight: { x: 70, y: 35, radius: 38 } } }));
		// the reveal window is emitted with clamped coords, NOT the clearance shared shape
		expect(css).toMatch(/--fin-mask:\s*radial-gradient\(ellipse 38% 38% at 70% 35%, transparent 42%, var\(--fin-canvas, var\(--bg\)\) 96%\)/);
		expect(css).toMatch(/--fin-mask-opaque:\s*radial-gradient\(ellipse 38% 38% at 70% 35%, transparent 70%, var\(--fin-canvas, var\(--bg\)\) 70%\)/);
		expect(css).not.toMatch(/--finish-clear-mask/); // spotlight won — clearance shape not used
		// only the print rule flips the spotlight mask to its hard mirror; the Studio raster keeps the feather
		expect((css.match(/--fin-mask:\s*var\(--fin-mask-opaque, none\)/g) || []).length).toBe(1);
	});

	it('mergeFinishOverride swaps a baked clearance for a deck spotlight (triple string)', () => {
		const base = coerceRecipe({ restraint: { clearance: true } });
		const merged = mergeFinishOverride(base, { restraint: { spotlight: '20 80 30' } });
		expect(merged.restraint?.spotlight).toEqual({ x: 20, y: 80, radius: 30 });
		// spotlight wins in the regenerated CSS
		expect(generateFinishCss('x', merged)).toMatch(/ellipse 30% 30% at 20% 80%/);
	});

	it('mergeFinishOverride deep-merges a finish-override partial over the recipe', () => {
		const base = coerceRecipe({ restraint: { strength: 0.5, clearance: true }, wash: { type: 'grid', intensity: 8 } });
		// override ONE restraint axis — the other baked axis (clearance) survives the merge
		const dimmed = mergeFinishOverride(base, { restraint: { strength: '0.3' } });
		expect(dimmed.restraint).toEqual({ strength: 0.3, clearance: true });
		expect(dimmed.wash.intensity).toBe(8); // untouched layer preserved
		// override RESETS an axis to its default → the axis turns back off (dropped)
		const noClear = mergeFinishOverride(base, { restraint: { clearance: 'off' } });
		expect(noClear.restraint).toEqual({ strength: 0.5 });
		const full = mergeFinishOverride(base, { restraint: { strength: '1' } });
		expect(full.restraint).toEqual({ clearance: true }); // strength 1 = default → dropped
		// a NON-restraint layer overrides too (the whole recipe is overridable)
		expect(mergeFinishOverride(base, { wash: { intensity: '3' } }).wash.intensity).toBe(3);
		// an empty override is a no-op
		expect(mergeFinishOverride(base, {})).toEqual(base);
		// regenerating with the merged recipe reflects the override in the baked tokens
		expect(screenBlock(generateFinishCss('x', mergeFinishOverride(base, { restraint: { clearance: 'off' } })))).not.toMatch(/--fin-(mask|clear-scrim)/);
	});

	it('generateSwatch returns a usable background string for every built-in finish', () => {
		for (const r of Object.values(BUILTIN_FINISH_RECIPES)) {
			const sw = generateSwatch(r);
			expect(typeof sw.background).toBe('string');
			expect(sw.background.length).toBeGreaterThan(0);
		}
	});

	describe('mark glyph — author-personalized, never a baked placeholder (#5b)', () => {
		it('sanitizeGlyph strips string-escape + tag chars and clamps length', () => {
			expect(sanitizeGlyph('AB')).toBe('AB');
			expect(sanitizeGlyph('toolong')).toBe('too'); // ~3 chars
			expect(sanitizeGlyph('"; } body {')).toBe('bod'); // quotes/braces/semicolon/spaces gone
			expect(sanitizeGlyph('a"b')).toBe('ab'); // quote removed
			expect(sanitizeGlyph('<svg>')).toBe('svg'); // angle brackets gone
			expect(sanitizeGlyph('')).toBe(''); // empty → empty (NO baked placeholder)
			expect(sanitizeGlyph('   ')).toBe(''); // whitespace-only → empty
			expect(sanitizeGlyph(42)).toBe(''); // non-string → empty
		});

		it('a monogram emits the author glyph (sanitized), or NOTHING when empty (no baked "L")', () => {
			const withGlyph = generateFinishCss('x', { ...DEFAULT_RECIPE, mark: { type: 'monogram', placement: 'center', glyph: 'AB' } });
			expect(withGlyph).toContain('--fin-mark-text:"AB"');
			const noGlyph = generateFinishCss('x', { ...DEFAULT_RECIPE, mark: { type: 'monogram', placement: 'center' } });
			// Empty glyph → empty content, so NOTHING renders. Never the old "L" placeholder.
			expect(noGlyph).toContain('--fin-mark-text:""');
			expect(noGlyph).not.toContain('--fin-mark-text:"L"');
		});

		it('a numeral emits the author glyph, or NOTHING when empty (no baked "03") — and cannot break the rule', () => {
			const numeral = generateFinishCss('x', { ...DEFAULT_RECIPE, mark: { type: 'numeral', placement: 'bottom-right', glyph: '7' } });
			expect(numeral).toContain('--fin-mark-text:"7"');
			// Empty glyph → empty content, so NOTHING renders. Never the old "03" placeholder.
			const noGlyph = generateFinishCss('x', { ...DEFAULT_RECIPE, mark: { type: 'numeral', placement: 'bottom-right' } });
			expect(noGlyph).toContain('--fin-mark-text:""');
			expect(noGlyph).not.toContain('--fin-mark-text:"03"');
			// A crafted glyph cannot close the content string or inject a declaration.
			const evil = generateFinishCss('x', { ...DEFAULT_RECIPE, mark: { type: 'numeral', placement: 'bottom-right', glyph: '";color:red;"' } });
			expect(evil).not.toContain('color:red');
			expect(evil).not.toMatch(/--fin-mark-text:"[^"]*"[^;]*"/); // no extra quote escapes the value
		});

		it('coerceRecipe keeps a string glyph and drops a non-string one', () => {
			expect(coerceRecipe({ mark: { type: 'monogram', glyph: 'AB' } }).mark.glyph).toBe('AB');
			expect(coerceRecipe({ mark: { type: 'monogram', glyph: 42 } }).mark.glyph).toBeUndefined();
		});
	});

	describe('transform axes — marks freely sized/moved/tilted, washes with a movable hotspot', () => {
		const slotValue = (css: string, slot: string): string => new RegExp(`--${slot}:([^;]*)`).exec(css)?.[1] ?? '';
		const markRecipe = (over: Partial<FinishRecipe['mark']>): FinishRecipe => ({ ...DEFAULT_RECIPE, mark: { type: 'numeral', placement: 'center', glyph: '7', ...over } });

		it('mark SCALE drives the glyph font-size (100% → 30cqi base; clamps to range)', () => {
			expect(slotValue(generateFinishCss('x', markRecipe({ scale: 100 })), 'fin-mark-fs')).toBe('30cqi');
			expect(slotValue(generateFinishCss('x', markRecipe({ scale: 200 })), 'fin-mark-fs')).toBe('60cqi');
			expect(slotValue(generateFinishCss('x', markRecipe({ scale: 50 })), 'fin-mark-fs')).toBe('15cqi');
			// Out-of-range is clamped by coerceRecipe (min 30 → 9cqi, max 200 → 60cqi).
			expect(slotValue(generateFinishCss('x', markRecipe({ scale: 9999 })), 'fin-mark-fs')).toBe('60cqi');
			expect(slotValue(generateFinishCss('x', markRecipe({ scale: 1 })), 'fin-mark-fs')).toBe('9cqi');
		});

		it('mark X/Y move the centered glyph via translate; angle rotates it', () => {
			const t = slotValue(generateFinishCss('x', markRecipe({ x: 88, y: 84, angle: 12 })), 'fin-mark-transform');
			// translate is (x-50, y-50)% of the slide; rotate by angle.
			expect(t).toBe('translate(38%, 34%) rotate(12deg)');
			// Centered + center-aligned so the translate resolves about the slide center.
			const css = generateFinishCss('x', markRecipe({ x: 50, y: 50, angle: 0 }));
			expect(css).toContain('--fin-mark-align:center');
			expect(css).toContain('--fin-mark-justify:center');
			expect(slotValue(css, 'fin-mark-transform')).toBe('translate(0%, 0%) rotate(0deg)');
		});

		it('the mark transform is face-INVARIANT (identical glyph placement in screen + export)', () => {
			const css = generateFinishCss('x', markRecipe({ x: 70, y: 30, scale: 120 }));
			// The transform/fs slots are emitted once (rich rule) and never overridden by the
			// export blocks — a glyph must sit in the same spot/size in the baked PDF.
			const occurrences = css.split('--fin-mark-transform:').length - 1;
			expect(occurrences).toBe(1);
		});

		it('a single-source WASH reads its movable hotspot from x/y and scales reach by spread', () => {
			const css = generateFinishCss('x', { ...DEFAULT_RECIPE, wash: { type: 'spotlight', intensity: 8, x: 20, y: 70, spread: 150 } });
			const wash = slotValue(css, 'fin-wash');
			expect(wash).toContain('at 20% 70%');
			// spread 150% scales the spotlight's 80%/70% reach up.
			expect(wash).toContain('120% 105%');
		});

		it('a directional/multi-source wash (duotone) ignores the hotspot (no `at x% y%`)', () => {
			const wash = slotValue(generateFinishCss('x', { ...DEFAULT_RECIPE, wash: { type: 'duotone', intensity: 8, x: 20, y: 70 } }), 'fin-wash');
			expect(wash).not.toContain('at 20% 70%');
		});

		it('coerceRecipe fills the transform axes from the coarse fields and clamps them', () => {
			// Absent axes → derived: placement keyword → glyph x/y; wash type → hotspot; defaults.
			const r = coerceRecipe({ mark: { type: 'numeral', placement: 'top-left' }, wash: { type: 'corner-glow', intensity: 10 } });
			expect(r.mark.x).toBe(12); // top-left home
			expect(r.mark.y).toBe(16);
			expect(r.mark.scale).toBe(100);
			expect(r.mark.angle).toBe(0);
			expect(r.wash.x).toBe(100); // corner-glow natural hotspot
			expect(r.wash.y).toBe(0);
			expect(r.wash.spread).toBe(100);
			// Present-but-out-of-range → clamped, not dropped.
			const c = coerceRecipe({ mark: { type: 'numeral', x: 999, y: -5, scale: 9999, angle: 999 } });
			expect(c.mark.x).toBe(100);
			expect(c.mark.y).toBe(0);
			expect(c.mark.scale).toBe(200);
			expect(c.mark.angle).toBe(30);
		});
	});
});

// A generated finish's CSS is consumed in TWO places: inside a `<section>` (where the
// engine declares `--fin-canvas`), and on plain chrome `<div>`s — the Library's saved-
// finish preview strip and the Inspector's finish dropdown swatches. `--fin-canvas` is
// declared on `section` only, so an unresolved `var()` there makes the whole gradient
// invalid at computed-value time and `background-image` falls to `none`: a blank swatch.
//
// The fallback costs nothing inside a section (the token is defined, the fallback is
// never taken) and is what keeps the chrome case rendering. Found by the independent
// checker, which probed the real Studio document and measured `none`.
describe('generated finish CSS resolves OUTSIDE a section too (#1656)', () => {
	it('every --fin-canvas reference carries the --bg fallback', () => {
		const css = generateFinishCss('x', coerceRecipe({ wash: { type: 'glow' }, texture: { type: 'grid' }, restraint: { clearance: true } }));
		const bare = css.match(/var\(--fin-canvas\)/g) || [];
		expect(bare, `a bare var(--fin-canvas) renders nothing on a chrome swatch: ${bare.length} found`).toHaveLength(0);
		expect(css).toContain('var(--fin-canvas, var(--bg))');
	});

	it('every built-in finish swatch carries it as well — these are the strings the chrome mounts', () => {
		for (const [name, recipe] of Object.entries(BUILTIN_FINISH_RECIPES)) {
			const sw = generateSwatch(recipe);
			expect(sw.background, `${name} swatch must not reference a bare var(--fin-canvas)`).not.toMatch(/var\(--fin-canvas\)(?!\s*,)/);
		}
	});
});

// THE BOTTOM-LAYER RULE (base.finish.css): on the export face only the bottom full-bleed
// layer may end on the SOLID canvas. The mesh's top three blooms, the vignette and the fold
// all used to, so a Studio-made mesh or vignette finish printed as a blank slide — the same
// defect the shipped `halo` and `nimbus` had (2026-09-23-portable-packages.md §1).
describe('finish-generate — only the bottom layer ends on the solid canvas (export face)', () => {
	const SOLID_END = /var\(--fin-canvas, var\(--bg\)\) \d+%\)/g;
	const CLEAR = 'rgb(from var(--fin-canvas, var(--bg)) r g b / 0)';
	const slot = (r: FinishRecipe, name: string) => recipeSlots(r, 'opaque').find((d) => d.startsWith(`${name}:`)) ?? '';

	it('the mesh ends its three upper blooms clear and only the last one solid', () => {
		const wash = slot({ ...DEFAULT_RECIPE, wash: { ...DEFAULT_RECIPE.wash, type: 'mesh' } }, '--fin-wash');
		const blooms = wash.slice('--fin-wash:'.length).split(/,\s*(?=radial-gradient)/);
		expect(blooms).toHaveLength(4);
		for (const b of blooms.slice(0, 3)) {
			expect(b).toContain(CLEAR);
			expect(b.match(SOLID_END)).toBeNull();
		}
		expect(blooms[3].match(SOLID_END)).toHaveLength(1);
	});

	it('the vignette ends clear, because it paints over the whole finish layer', () => {
		const edge = slot({ ...DEFAULT_RECIPE, edge: { type: 'vignette', intensity: 8 } }, '--fin-edge');
		expect(edge).toContain(CLEAR);
		expect(edge.match(SOLID_END)).toBeNull();
	});

	it('the fold keeps its solid end — it is a corner patch, not a full-bleed layer', () => {
		const edge = slot({ ...DEFAULT_RECIPE, edge: { type: 'fold', intensity: 8 } }, '--fin-edge');
		expect(edge.match(SOLID_END)).toHaveLength(1);
	});

	it('the screen face is unchanged — it still fades to transparent', () => {
		const rich = recipeSlots({ ...DEFAULT_RECIPE, wash: { ...DEFAULT_RECIPE.wash, type: 'mesh' }, edge: { type: 'vignette', intensity: 8 } }, 'rich').join(';');
		expect(rich).not.toContain('rgb(from');
	});
});

// The built-in finishes' recipes come from their packages (lib/finishes/<name>/<name>.recipe.json).
// Coercion may fill in defaults a file leaves out, but it must not change anything the file
// STATES: a value it would clamp or reject is one the Studio silently rewrites on first touch.
describe('finish-generate — the packaged built-in finish recipes', () => {
	it.each(Object.entries(BUILTIN_FINISH_RECIPES))('%s survives coerceRecipe with every stated value intact', (_name, recipe) => {
		expect(coerceRecipe(recipe)).toMatchObject(recipe);
	});
	it('covers every shipped finish', () => {
		expect(Object.keys(BUILTIN_FINISH_RECIPES)).toEqual(['atrium', 'meridian', 'strata', 'halo', 'ledger', 'nimbus', 'loom', 'savile', 'gallery']);
	});
	it('places halo’s spotlight in the center and loom’s glow top-left, as the shipped CSS does', () => {
		expect([BUILTIN_FINISH_RECIPES.halo.wash.x, BUILTIN_FINISH_RECIPES.halo.wash.y]).toEqual([50, 42]);
		expect([BUILTIN_FINISH_RECIPES.loom.wash.x, BUILTIN_FINISH_RECIPES.loom.wash.y]).toEqual([0, 0]);
	});
});

describe('finish-generate — the -opaque mirrors the engine export flip lands on (backdrop-register.md §4.9)', () => {
	// The Studio scopes the engine stylesheet under `article.lattice >`, so the engine's export
	// flip (`--fin-texture: var(--fin-texture-opaque, none)`, and its wash/mark/edge siblings)
	// out-specifies a saved finish's own export rule. The finish must therefore declare its opaque
	// face under the `-opaque` names in its RICH rule, as a built-in finish does, or every layer
	// falls to `none` in the Studio's image, PDF and PPTX exports.
	const richRule = (css: string) => css.slice(0, css.indexOf('}') + 1);
	const slot = (rule: string, name: string) => rule.match(new RegExp(`${name}:([^;]*);`))?.[1]?.trim();
	it('the rich rule carries all four mirrors, equal to the opaque face', () => {
		const recipe = coerceRecipe({ wash: { type: 'corner-glow' }, texture: { type: 'grid' }, mark: { type: 'bar' }, edge: { type: 'margin-rule' } });
		const rich = richRule(generateFinishCss('probe', recipe));
		const opaque = recipeSlots(recipe, 'opaque');
		for (const name of ['--fin-wash', '--fin-texture', '--fin-mark', '--fin-edge']) {
			const want = opaque.find((d) => d.startsWith(`${name}:`))?.slice(name.length + 1).trim();
			expect(want, `${name} has an opaque face`).toBeTruthy();
			expect(slot(rich, `${name}-opaque`), `${name}-opaque in the rich rule`).toBe(want);
		}
	});
	it('an absent layer mirrors as none, so the flip never inherits a stale value', () => {
		const rich = richRule(generateFinishCss('bare', coerceRecipe({ texture: { type: 'grid' } })));
		expect(slot(rich, '--fin-wash-opaque')).toBe('none');
		expect(slot(rich, '--fin-mark-opaque')).toBe('none');
		expect(slot(rich, '--fin-edge-opaque')).toBe('none');
	});
});
