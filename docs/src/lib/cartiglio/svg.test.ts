import { describe, expect, it } from 'vitest';
import { graphLayoutKernel } from '../trama/index.js';
import { readFor, type Spot } from './address.js';
import { place } from './fit.js';
import { type CalloutInput, type LayoutInput, layout as layoutOf, MARK_STYLES } from './layout.js';
import { CARTIGLIO_CSS } from './styles.js';
import { gridSvg, overlaySvg } from './svg.js';

const box = { x: 100, y: 50, w: 800, h: 400 };
const names = (svg: string) => [...svg.matchAll(/<text[^>]*>([A-H1-8])<\/text>/g)].map((m) => m[1]);
const verticals = (svg: string) => [...svg.matchAll(/M([\d.]+) [\d.]+V/g)].map((m) => Number(m[1]));
// Leaders are routed by Trama's fixed-positions router, as the page's placer routes them.
const router = graphLayoutKernel();
const layout = (input: LayoutInput) => layoutOf({ router, ...input });

describe('gridSvg', () => {
  it('cuts a picture that fills its box into 8 columns and 8 rows, named A–H and 1–8', () => {
    const svg = gridSvg(place({ w: 800, h: 400 }, box, { mode: 'cover' }), { width: 1000, height: 500 });
    expect(names(svg)).toEqual(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', '1', '2', '3', '4', '5', '6', '7', '8']);
    // Seven inner lines each way, every 100px from the box's left edge; the box's own edges are not drawn twice.
    expect([...new Set(verticals(svg))]).toEqual([200, 300, 400, 500, 600, 700, 800]);
  });

  it('follows the crop: a cell the crop hides gets no name, and every line stays inside the box', () => {
    // A square picture in a 2:1 box, cover, centered: the top and bottom quarters are cut away.
    const p = place({ w: 400, h: 400 }, box, { mode: 'cover', focusX: 0.5, focusY: 0.5 });
    const svg = gridSvg(p, { width: 1000, height: 500 });
    const rows = names(svg).filter((n) => /\d/.test(n));
    expect(rows).toEqual(['3', '4', '5', '6']);
    expect(names(svg).filter((n) => /[A-H]/.test(n))).toHaveLength(8);
    expect(svg).toContain(`<clipPath id="cartiglio-grid"><rect x="100" y="50" width="800" height="400"/></clipPath>`);
  });

  it('draws a contained picture where it sits, not over the whole box', () => {
    // A tall picture in a wide box, contain: it is 200 wide, centered at x 400..600.
    const svg = gridSvg(place({ w: 200, h: 400 }, box, { mode: 'contain' }), { width: 1000, height: 500 });
    expect([...new Set(verticals(svg))]).toEqual([425, 450, 475, 500, 525, 550, 575]);
  });

  it('caps a name at 40% of a cell, so a small picture\'s corner names cannot meet', () => {
    const svg = gridSvg(place({ w: 80, h: 80 }, { x: 0, y: 0, w: 80, h: 80 }, { mode: 'cover' }), { width: 80, height: 80 });
    expect(svg).toContain('--cartiglio-grid-cap:4px'); // a 10px cell
    expect(svg).toContain('x="0.6" y="5" dominant-baseline="central">1<'); // row 1's name, 6% in
    const mid = gridSvg(place({ w: 800, h: 400 }, box, { mode: 'cover' }), { width: 1000, height: 500 });
    expect(mid).toContain('--cartiglio-grid-cap:20px'); // a 50px-high cell
    expect(mid).toContain('x="103" y="75" dominant-baseline="central">1<'); // 6% of 50px in
    const big = gridSvg(place({ w: 1600, h: 1600 }, { x: 0, y: 0, w: 1600, h: 1600 }, { mode: 'cover' }), { width: 1600, height: 1600 });
    expect(big).toContain('x="6" y="100" dominant-baseline="central">1<'); // a 200px cell: the inset stops at 6px
  });

  it('names a cut edge row or column in the part still in view, and skips one too thin for a name', () => {
    // Cells 160 wide and 240 tall, the picture pushed up so row 1 is two-thirds in view (the checker's steered slide).
    const p = place({ w: 1280, h: 1920 }, { x: 0, y: 0, w: 1280, h: 1440 }, { mode: 'cover', focusY: 0 });
    const up = { ...p, drawn: { ...p.drawn, y: -80 } }; // row 1 spans -80..160: 160 of 240 in view
    const svg = gridSvg(up, { width: 1280, height: 1440 });
    expect(names(svg).filter((n) => /\d/.test(n))[0]).toBe('1');
    expect(svg).toContain('dominant-baseline="central">1<');
    // Its name sits in the middle of the part in view (0..160), not of the whole row: y = 80.
    expect(svg).toMatch(/x="6" y="80" dominant-baseline="central">1</);
    // A sliver: row 1 only 40px in view, under the 64px a name needs (0.4 of a 160px cell), gets no name.
    const sliver = gridSvg({ ...p, drawn: { ...p.drawn, y: -200 } }, { width: 1280, height: 1440 });
    expect(names(sliver).filter((n) => /\d/.test(n))[0]).toBe('2');
  });

  it('moves the first row\'s digit below the letters when a cut first column brings its letter into the corner', () => {
    // Square 100px cells; column A pushed 50px out of the box, so its letter sits 25px in, over row 1's digit.
    const p = place({ w: 800, h: 800 }, { x: 0, y: 0, w: 800, h: 800 }, { mode: 'cover' });
    const left = { ...p, drawn: { ...p.drawn, x: -50 } };
    const svg = gridSvg(left, { width: 800, height: 800 });
    expect(svg).toMatch(/x="25" y="6" text-anchor="middle" dominant-baseline="hanging">A</);
    // The digit moves to just under the letters' band (6 + 40 + 20 + 1 = 67), still inside row 1 (0..100).
    expect(svg).toMatch(/x="6" y="67" dominant-baseline="central">1</);
    // Uncut, the corner has room for both and nothing moves: row 1's digit stays at its middle, 50.
    expect(gridSvg(p, { width: 800, height: 800 })).toMatch(/x="6" y="50" dominant-baseline="central">1</);
  });

  it('writes only its own marks: no text but the cell names, ids from the prefix', () => {
    const svg = gridSvg(place({ w: 800, h: 400 }, box, { mode: 'cover' }), { width: 1000, height: 500, idPrefix: 'pc2' });
    expect(svg).toContain('id="pc2-grid"');
    expect(svg.replace(/<text[^>]*>[A-H1-8]<\/text>/g, '')).not.toMatch(/<text/);
    expect(svg).toContain('aria-hidden="true"');
  });
});

describe('overlaySvg marks', () => {
	// A picture that fills a 1600x900 box: the ring radius is 3% of 900, 27.
	const full = place({ w: 1600, h: 900 }, { x: 0, y: 0, w: 1600, h: 900 }, { mode: 'cover' });
	const point = { kind: 'point', x: 0.5, y: 0.5 } as const;
	const region = { kind: 'region', x0: 0.25, y0: 0.25, x1: 0.5, y1: 0.5 } as const; // 400..800 x 225..450
	const draw = (spot: Spot, extra: Partial<CalloutInput> = {}) =>
		overlaySvg(
			layout({ placement: full, composition: 'clean', style: 'pin', callouts: [{ id: 'a', n: 1, spot, ink: 'light', label: { w: 100, h: 30 }, ...extra }] }),
			{ width: 1600, height: 900 },
		).replace(/<circle class="cartiglio-number[\s\S]*$/, ''); // the pin's badge is not the mark
	const shapes = (svg: string) => [...svg.matchAll(/<(circle|ellipse|rect|path) class="([^"]+)"/g)].map((m) => `${m[1]}.${m[2].split(' ')[0]}`);

	it('draws a point as a ring with no center dot, by default', () => {
		const svg = draw(point);
		expect(shapes(svg)).toEqual(['circle.cartiglio-edge', 'circle.cartiglio-ink']);
		expect(svg).toContain('cx="800" cy="450" r="27"');
		expect(svg).not.toContain('cartiglio-dot');
	});

	it('draws a span as a frame, its stroke inside the edge, by default', () => {
		const svg = draw(region);
		expect(shapes(svg)).toEqual(['rect.cartiglio-edge', 'rect.cartiglio-ink']);
		expect(svg).toContain('x="401.5" y="226.5" width="397" height="222"');
	});

	it('draws each named mark', () => {
		// box on a point: a square of side 2r around the spot.
		expect(draw(point, { mark: 'box' })).toContain('<rect class="cartiglio-ink cartiglio-ink--light" x="774.5" y="424.5" width="51" height="51"');
		// ring on a span: the ellipse inscribed in it, a hair inside.
		expect(draw(region, { mark: 'ring' })).toContain('<ellipse class="cartiglio-ink cartiglio-ink--light" cx="600" cy="337.5" rx="198.5" ry="111"');
		// brackets: four L-shaped corners, sides open; the arm is 22% of the shorter side (225), 40 at most.
		const b = draw(region, { mark: 'brackets' });
		expect(shapes(b)).toEqual(['path.cartiglio-edge', 'path.cartiglio-ink']);
		expect(b).toContain('d="M401.5 266.5V226.5H441.5M758.5 226.5H798.5V266.5M798.5 408.5V448.5H758.5M441.5 448.5H401.5V408.5"');
		// underline: one stroke just under the region, its width; on a point, 2r wide under the spot.
		expect(draw(region, { mark: 'underline' })).toContain('d="M400 455H800"');
		expect(draw(point, { mark: 'underline' })).toContain('d="M773 482H827"');
		// dot: a small solid dot only, at the spot or the span's center.
		const dot = draw(region, { mark: 'dot' });
		expect(shapes(dot)).toEqual(['circle.cartiglio-dot']);
		expect(dot).toContain('cx="600" cy="337.5" r="8.1"');
	});

	it('fades the mark at its opacity, and leaves full strength ungrouped', () => {
		expect(draw(point, { opacity: 0.4 })).toMatch(/<g opacity="0.4"><circle class="cartiglio-edge[^>]*\/><circle class="cartiglio-ink[^>]*\/><\/g>/);
		expect(draw(point)).not.toContain('opacity');
		// Clamped to 10%: fainter than that stops reading.
		expect(draw(point, { opacity: 0.01 })).toContain('<g opacity="0.1">');
	});

	it('fades a leader and a chip tie with their mark, never the label or the badge', () => {
		const gallery = place({ w: 1440, h: 900 }, { x: 400, y: 200, w: 880, h: 550 }, { mode: 'contain' });
		const lead = layout({
			placement: gallery,
			composition: 'gallery',
			lanes: [{ side: 'right', x: 1300, y: 200, w: 280, h: 550 }],
			callouts: [{ id: 'a', n: 1, spot: { kind: 'point', x: 0.9, y: 0.2 }, ink: 'light', label: { w: 200, h: 40 }, opacity: 0.5 }],
		});
		expect(lead.style).toBe('leader');
		const svg = overlaySvg(lead, { width: 1600, height: 900 });
		expect(svg).toMatch(/<g opacity="0.5"><path class="cartiglio-edge[^"]*cartiglio-line"[\s\S]*?class="cartiglio-leader" d="[^"]*"\/><\/g>/);
		// The line runs into the label's badge: no end cap left hanging beside it.
		expect(svg).not.toContain('cartiglio-leader-end');
		const end = lead.leaders[0].offPicture.at(-1);
		expect(end?.[0]).toBe(lead.labels[0].x);
		const pin = overlaySvg(layout({ placement: gallery, composition: 'clean', callouts: [{ id: 'a', n: 1, spot: point, ink: 'light', label: { w: 9, h: 9 }, opacity: 0.5 }] }), { width: 1600, height: 900 });
		expect(pin).toMatch(/<\/g><circle class="cartiglio-number-rim"/);
	});
});

describe('overlaySvg tones', () => {
	const gallery = place({ w: 1440, h: 900 }, { x: 400, y: 200, w: 880, h: 550 }, { mode: 'contain' });
	const one = (style: 'leader' | 'chip' | 'pin', extra: Partial<CalloutInput>) =>
		overlaySvg(
			layout({
				placement: gallery,
				composition: style === 'chip' ? 'full-bleed' : 'gallery',
				style,
				lanes: [{ side: 'right', x: 1300, y: 200, w: 280, h: 550 }],
				callouts: [{ id: 'a', n: 1, spot: { kind: 'point', x: 0.9, y: 0.3 }, ink: 'light', label: { w: 200, h: 40 }, ...extra }],
			}),
			{ width: 1600, height: 900 },
		);
	const toned = (svg: string, tone: string) => [...svg.matchAll(new RegExp(`<g class="cartiglio-tone cartiglio-tone--${tone}"[^>]*>([\\s\\S]*?)</g>`, 'g'))].map((m) => m[1]);

	it('draws every part of a toned callout in its tone class: the mark, the leader, the chip tie and the badge', () => {
		for (const mark of MARK_STYLES) {
			const lead = toned(one('leader', { tone: 'cat-3', mark }), 'cat-3');
			expect(lead.some((g) => g.includes('cartiglio-leader"')), mark).toBe(true);
			expect(lead.some((g) => /cartiglio-(ink|dot)/.test(g) && !g.includes('cartiglio-leader')), mark).toBe(true);
		}
		expect(toned(one('chip', { tone: 'accent' }), 'accent').some((g) => g.includes('cartiglio-line'))).toBe(true);
		expect(toned(one('pin', { tone: 'cat-12' }), 'cat-12').some((g) => g.includes('cartiglio-number-digit'))).toBe(true);
	});

	it('keeps opacity on a toned mark, and a name that is not a closed word never reaches the markup', () => {
		expect(one('pin', { tone: 'cat-1', opacity: 0.5 })).toContain('<g class="cartiglio-tone cartiglio-tone--cat-1" opacity="0.5">');
		const forged = one('pin', { tone: '"><script>' });
		expect(forged).not.toContain('script');
		expect(forged).not.toContain('cartiglio-tone');
	});

	it('colors a toned part only through tokens the host sets', () => {
		expect(CARTIGLIO_CSS).toContain(':where(.cartiglio .cartiglio-tone .cartiglio-ink,.cartiglio .cartiglio-tone .cartiglio-leader){stroke:var(--cartiglio-tone)}');
		expect(CARTIGLIO_CSS).toContain(':where(.cartiglio .cartiglio-tone .cartiglio-number-digit){fill:var(--cartiglio-on-tone)}');
	});
});

describe('overlaySvg weight and widths', () => {
	const gallery = place({ w: 1440, h: 900 }, { x: 400, y: 200, w: 880, h: 550 }, { mode: 'contain' });
	const lead = (extra: Partial<CalloutInput>) =>
		overlaySvg(
			layout({
				placement: gallery,
				composition: 'gallery',
				lanes: [{ side: 'right', x: 1300, y: 200, w: 280, h: 550 }],
				callouts: [{ id: 'a', n: 1, spot: { kind: 'point', x: 0.9, y: 0.3 }, ink: 'light', label: { w: 200, h: 40 }, ...extra }],
			}),
			{ width: 1600, height: 900 },
		);

	it('draws a weighted callout’s mark and leader at its weight, as one number the stylesheet multiplies by', () => {
		const bold = lead({ weight: 1.4 });
		expect(bold.match(/style="--cartiglio-weight:1.4"/g)).toHaveLength(2);
		expect(lead({})).not.toContain('--cartiglio-weight');
		// A weight off the scale is clamped, and a word never reaches the markup.
		expect(lead({ weight: 9 })).toContain('style="--cartiglio-weight:2"');
		expect(lead({ weight: 'bold' as unknown as number })).not.toContain('--cartiglio-weight');
	});

	it('takes the lighter default widths, every stroke times the weight', () => {
		for (const t of ['--cartiglio-ink-width:1.75px', '--cartiglio-edge-width:3.5px', '--cartiglio-leader-width:1.25px', '--cartiglio-leader-edge-width:3px']) expect(CARTIGLIO_CSS).toContain(t);
		expect(CARTIGLIO_CSS).toContain(':where(.cartiglio .cartiglio-ink){stroke-width:calc(var(--cartiglio-ink-width) * var(--cartiglio-weight))}');
		expect(CARTIGLIO_CSS).toContain(':where(.cartiglio .cartiglio-leader){fill:none;stroke:var(--cartiglio-leader);stroke-width:calc(var(--cartiglio-leader-width) * var(--cartiglio-weight))}');
	});
});

// Fonts are input (owner, 2026-12-12): the host passes its faces as `--cartiglio-font` and `--cartiglio-number-font`,
// and a host with none gets the system sans-serif. FALSIFIABLE: the digit and the grid names inherited the page's font.
describe('fonts are input, with a sensible default', () => {
	it('declares both font tokens with a system default, and the drawing reads them', async () => {
		const { CARTIGLIO_CSS } = await import('./styles.js');
		expect(CARTIGLIO_CSS).toMatch(/--cartiglio-font:system-ui,[^;]*sans-serif;/);
		expect(CARTIGLIO_CSS).toContain('--cartiglio-number-font:var(--cartiglio-font)');
		expect(CARTIGLIO_CSS).toMatch(/cartiglio-number-digit\)\{[^}]*font-family:var\(--cartiglio-number-font\)[^}]*tabular-nums lining-nums/);
		expect(CARTIGLIO_CSS).toMatch(/cartiglio-grid-name\)\{[^}]*font-family:var\(--cartiglio-font\)/);
		expect(CARTIGLIO_CSS).not.toContain('font-family:inherit');
	});
});

describe('overlaySvg dim', () => {
  // The host names what a spotlight dims (lib/transformers/picture-callouts-place.js passes the picture's box unless the
  // author wrote `dim=slide`). FALSIFIABLE: the dim ignored the option and filled the overlay.
  const lit = layout({
    placement: place({ w: 1440, h: 900 }, { x: 0, y: 0, w: 1000, h: 500 }, { mode: 'cover' }),
    composition: 'full-bleed',
    callouts: [{ id: 'a', n: 1, spot: (readFor('C3-D4') as { ok: true; spot: Spot }).spot, ink: 'light', label: { w: 220, h: 44 }, spotlight: true }],
  } as LayoutInput);
  // The mask's white is where the dim shows: the box the host names (with its corner), else the whole overlay. The dim
  // rect itself is the overlay's size, so an opening past the box is black on black and paints nothing outside it.
  const white = (svg: string) => [...(svg.match(/<mask[^>]*>(.*?)<\/mask>/)?.[1] ?? '').matchAll(/<rect([^>]*)fill="white"/g)].map((m) => m[1].trim());
  it('shows only over the box it is given, with its corner', () => {
    const svg = overlaySvg(lit, { width: 1000, height: 500, dim: { x: 100, y: 50, w: 800, h: 400, r: 12 } });
    expect(white(svg)).toEqual(['x="100" y="50" width="800" height="400" rx="12"']);
    expect(svg).toMatch(/<mask[^>]*><rect width="1000" height="500" fill="black"\/>/);
    expect(svg).toMatch(/<rect class="cartiglio-dim" width="1000" height="500" mask=/);
  });
  it('shows over the whole overlay without one, as before', () => {
    const svg = overlaySvg(lit, { width: 1000, height: 500 });
    expect(white(svg)).toEqual(['width="1000" height="500"']);
  });
});
