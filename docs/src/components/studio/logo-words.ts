// The deck `logo:` line (lib/core/resolve-logo.js) as the Inspector reads it: the FILE plus up to
// one word per axis, in any order, written back as the file then the words in axis order, with a
// default word left out and the key removed once there is neither a file nor a word. This MIRRORS
// the kernel, which the docs build cannot import (CJS with its own require); logo-words.test.ts pins
// every word and its order to the engine's register, so the two cannot drift.

import { axisLineValue, parseAxisLine } from './axis-line';

export type LogoAxis = 'placement' | 'color' | 'tile' | 'size' | 'scope';
export type LogoWords = Partial<Record<LogoAxis, string>>;

export const LOGO_AXES: readonly { axis: LogoAxis; names: readonly string[] }[] = [
	{ axis: 'placement', names: ['top-right', 'top-left', 'top-center', 'bottom-left', 'bottom-center', 'bottom-right'] },
	{ axis: 'color', names: ['auto', 'accent', 'ink', 'muted', 'canvas', 'inverse', 'brand', 'accent-ink', 'accent-canvas', 'ink-canvas'] },
	{ axis: 'tile', names: ['tile', 'bare'] },
	{ axis: 'size', names: ['md', 'sm', 'lg'] },
	{ axis: 'scope', names: ['all', 'title'] },
];
const AXES = LOGO_AXES;

export const LOGO_AXIS_ORDER: readonly LogoAxis[] = AXES.map((a) => a.axis);

/** An axis's words, default first. */
export const logoWordsOf = (axis: LogoAxis): string[] => [...(AXES.find((a) => a.axis === axis)?.names ?? [])];

/** The deck's current words, by axis: the first recognized word on each axis, as the kernel reads it. */
export const parseLogoWords = (value: string): LogoWords => parseAxisLine(AXES, value);

/** Words → the line's value, axis order, `''` when nothing is set (the caller then drops the key). */
export const logoWordsValue = (words: LogoWords): string => axisLineValue(AXES, words);

/** The words `tile` and `bare` were `plate` and `no-plate`: still words, so the file beside them reads whole; lint renames them. */
const ALL_WORDS = new Set([...AXES.flatMap((a) => a.names), 'plate', 'no-plate']);

/** A `logo:` value split as the kernel's `splitLogoValue` does: words at the two ends, the file between, as written. */
export const splitLogoLine = (value: string): { file: string; words: string } => {
	const s = value.trim();
	const spans: { text: string; start: number; end: number }[] = [];
	for (const m of s.matchAll(/\S+/g)) spans.push({ text: m[0], start: m.index ?? 0, end: (m.index ?? 0) + m[0].length });
	const isWord = (t: string) => ALL_WORDS.has(t.toLowerCase());
	let lo = 0;
	while (lo < spans.length && isWord(spans[lo].text)) lo++;
	let hi = spans.length;
	while (hi > lo && isWord(spans[hi - 1].text)) hi--;
	const words = [...spans.slice(0, lo), ...spans.slice(hi)].map((t) => t.text.toLowerCase());
	let file = hi > lo ? s.slice(spans[lo].start, spans[hi - 1].end) : '';
	if (file.length > 1 && (file[0] === '"' || file[0] === "'") && file.endsWith(file[0])) file = file.slice(1, -1);
	return { file, words: words.join(' ') };
};

/** The file and the words → the `logo:` value, `''` when there is neither (the caller then drops the key). */
export const logoLineValue = (file: string, words: LogoWords): string => [file.trim(), logoWordsValue(words)].filter(Boolean).join(' ');

/** What a placement word hides — shown under the Position control so a vanished footer is never a surprise. */
export const LOGO_PLACEMENT_HIDES: Record<string, string> = {
	'top-right': 'Hides the running header.',
	'top-left': 'Hides the running header.',
	'top-center': 'Hides the running header.',
	'bottom-left': 'Hides the footer text.',
	'bottom-center': 'Hides the footer text.',
	'bottom-right': 'Hides the page number and the section rail.',
};

const LABELS: Record<string, string> = {
	'top-right': 'Top right', 'top-left': 'Top left', 'top-center': 'Top center',
	'bottom-left': 'Bottom left', 'bottom-center': 'Bottom center', 'bottom-right': 'Bottom right',
	auto: 'Auto', accent: 'Accent', ink: 'Ink', muted: 'Muted', canvas: 'Canvas', inverse: 'Inverse', brand: 'Original colors',
	'accent-ink': 'Accent + ink', 'accent-canvas': 'Accent, soft', 'ink-canvas': 'Ink, soft',
	tile: 'On a tile', bare: 'No tile', md: 'Medium', sm: 'Small', lg: 'Large', all: 'Every slide', title: 'Title slide only',
};
export const logoWordLabel = (word: string): string => LABELS[word] ?? word;

/** Two axes offer their default word as a real choice: naming `top-right` clears the header, and `tile` keeps the tile under a color word. */
export const logoWordOptions = (axis: LogoAxis): string[] => (axis === 'placement' || axis === 'tile' ? logoWordsOf(axis) : logoWordsOf(axis).slice(1));

/** The slide classes that leave a logo without its tile, unless `logo-tile` is there too (`logoOnTile` in the kernel). */
export const untiledLogoClasses = (): string[] => ['bare', ...(AXES.find((a) => a.axis === 'color')?.names.slice(1) ?? [])].map((w) => `logo-${w}`);
