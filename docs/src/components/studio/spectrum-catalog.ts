// The Studio spectrum catalog — DISPLAY metadata for the `spectrum:` STYLE axis (the deck's
// accent gradient: the section-edge bar AND every accent that reads the shared --spectrum
// token — table rails, timeline spines, code strips). Sibling of drawing-catalog.ts (the
// rendering mode) and finish-catalog.ts (the finish layer). The engine's single source of truth
// for the value set is the style axis of SPECTRUM_AXES (lib/core/resolve-spectrum.js). THIS file adds only the
// human layer the picker needs (label, blurb, swatch) and MUST stay in step with
// the style axis — the catalog↔register rot-guard is spectrum-catalog.test.ts, mirroring
// drawing-catalog.test.ts, and pairs with the register↔CSS rot-guard in
// test/unit/parsing/resolve-spectrum.test.js.
//
// The spectrum STYLE is the style word on `spectrum:` deck-wide, or per slide `_class:
// spectrum-solid` / `spectrum-duo` / `spectrum-mono` / `no-spectrum` / `with-spectrum`. The edge
// and weight words are other axes of the same key (spectrum-edge-catalog.ts, spectrum-keys.ts).

export type SpectrumEntry = {
	/** the `spectrum:` style word (a member of the engine's SPECTRUM_AXES.style) */
	name: string;
	label: string;
	blurb: string;
	/** CSS for the preview chip */
	swatch: { background: string; backgroundSize?: string };
};

// Ordered as the picker shows them. `rainbow` is the named baseline (the default;
// omitting the key renders it).
export const SPECTRA: SpectrumEntry[] = [
	{
		name: 'rainbow', label: 'Rainbow',
		blurb: 'The Lattice spectrum — the default 3-stop palette ribbon. Omitting the key renders it.',
		swatch: { background: 'var(--spectrum, linear-gradient(90deg,#0C141C,#3D6A82,#C0D2DC))' },
	},
	{
		name: 'solid', label: 'Solid accent',
		blurb: "One accent — white-label: set the palette's accent to a client's brand color.",
		swatch: { background: 'var(--accent)' },
	},
	{
		name: 'duo', label: 'Duo',
		blurb: "A two-tone gradient — the palette's accent into its own spectrum endpoint. Quieter than the rainbow.",
		swatch: { background: 'linear-gradient(90deg, var(--accent), var(--spectrum-end, var(--accent)))' },
	},
	{
		name: 'mono', label: 'Mono',
		blurb: 'A single-hue tint ramp — the most restrained accent, the accent fading into the canvas.',
		swatch: { background: 'linear-gradient(90deg, var(--accent), color-mix(in oklab, var(--accent) 35%, var(--bg)))' },
	},
	{
		name: 'off', label: 'None',
		blurb: 'De-brand — every accent flattens to a quiet neutral hairline and the edge bar drops.',
		// The neutral hairline the accents flatten to, where the bar was.
		swatch: { background: 'linear-gradient(var(--text-muted), var(--text-muted)) top / 100% 1.5px no-repeat, var(--bg)' },
	},
];

export const SPECTRUM_BY_NAME: Record<string, SpectrumEntry> = Object.fromEntries(
	SPECTRA.map((s) => [s.name, s]),
);

/** The active spectrum entry for a `spectrum:` style word; unknown / empty → the `rainbow` default. */
export function activeSpectrum(spectrum: string): SpectrumEntry {
	return SPECTRUM_BY_NAME[spectrum] ?? SPECTRUM_BY_NAME.rainbow;
}
