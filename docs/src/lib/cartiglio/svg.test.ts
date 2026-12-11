import { describe, expect, it } from 'vitest';
import { place } from './fit.js';
import { gridSvg } from './svg.js';

const box = { x: 100, y: 50, w: 800, h: 400 };
const names = (svg: string) => [...svg.matchAll(/<text[^>]*>([A-H1-8])<\/text>/g)].map((m) => m[1]);
const verticals = (svg: string) => [...svg.matchAll(/M([\d.]+) [\d.]+V/g)].map((m) => Number(m[1]));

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
