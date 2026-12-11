/**
 * SVG: the overlay markup for a layout. Every color is a class the stylesheet colors
 * (`CARTIGLIO_CSS`, or the host's own rules), so the overlay follows the host's theme and its
 * light and dark modes. The labels are the host's: it sets their words as HTML in the rectangles
 * the layout returns, where its own type and wrapping apply.
 */

import type { Placement } from './fit.js';
import type { Layout, Mark, Pt } from './layout.js';

export interface SvgOptions {
  /** The overlay's size: the box the layout's coordinates are in, usually the slide or the figure. */
  readonly width: number;
  readonly height: number;
  /** Prefix for ids inside the markup (the spotlight's mask), unique per overlay on a page. */
  readonly idPrefix?: string;
  /** The accessible description is the host's; the overlay itself is decoration. Default true. */
  readonly ariaHidden?: boolean;
}

const f = (n: number) => (Math.round(n * 100) / 100).toString();
const path = (pts: readonly Pt[]) => `M${pts.map((p) => `${f(p[0])} ${f(p[1])}`).join('L')}`;

function markSvg(m: Mark): string {
  const ink = `cartiglio-ink cartiglio-ink--${m.ink}`;
  const halo = `cartiglio-halo cartiglio-halo--${m.ink}`;
  if (m.shape === 'ring') {
    const c = `cx="${f(m.cx)}" cy="${f(m.cy)}"`;
    return (
      `<circle class="${halo}" ${c} r="${f(m.r)}"/>` +
      `<circle class="${ink}" ${c} r="${f(m.r)}"/>` +
      `<circle class="cartiglio-dot cartiglio-dot--${m.ink}" ${c} r="${f(Math.max(3, m.r * 0.2))}"/>`
    );
  }
  // The stroke sits inside the region so the ring never covers what is outside it.
  const r = `x="${f(m.x + 1.5)}" y="${f(m.y + 1.5)}" width="${f(Math.max(0, m.w - 3))}" height="${f(Math.max(0, m.h - 3))}" rx="${f(m.radius)}"`;
  return `<rect class="${halo}" ${r}/><rect class="${ink}" ${r}/>`;
}

/** The overlay for a layout, as one `<svg>` element's markup. */
export function overlaySvg(layout: Layout, options: SvgOptions): string {
  const { width, height } = options;
  const id = `${options.idPrefix ?? 'cartiglio'}-spot`;
  const parts: string[] = [];

  const s = layout.spotlight;
  if (s) {
    const hole =
      s.shape === 'ring'
        ? `<circle cx="${f(s.x + s.w / 2)}" cy="${f(s.y + s.h / 2)}" r="${f(s.w / 2)}" fill="black"/>`
        : `<rect x="${f(s.x)}" y="${f(s.y)}" width="${f(s.w)}" height="${f(s.h)}" rx="${f(s.radius)}" fill="black"/>`;
    parts.push(
      `<defs><mask id="${id}"><rect width="${f(width)}" height="${f(height)}" fill="white"/>${hole}</mask></defs>`,
      `<rect class="cartiglio-dim" width="${f(width)}" height="${f(height)}" mask="url(#${id})"/>`,
    );
  }

  for (const l of layout.leaders) {
    if (l.onPicture.length) {
      const d = path(l.onPicture);
      parts.push(`<path class="cartiglio-halo cartiglio-halo--${l.ink} cartiglio-line" d="${d}"/>`);
      parts.push(`<path class="cartiglio-ink cartiglio-ink--${l.ink} cartiglio-line" d="${d}"/>`);
    }
    parts.push(`<path class="cartiglio-leader" d="${path(l.offPicture)}"/>`);
    const end = l.offPicture[l.offPicture.length - 1];
    parts.push(`<circle class="cartiglio-leader-end" cx="${f(end[0])}" cy="${f(end[1])}" r="3"/>`);
  }

  for (const c of layout.chips) {
    const d = path(c.tie);
    parts.push(`<path class="cartiglio-halo cartiglio-halo--${c.ink} cartiglio-line" d="${d}"/>`);
    parts.push(`<path class="cartiglio-ink cartiglio-ink--${c.ink} cartiglio-line" d="${d}"/>`);
  }

  for (const m of layout.marks) parts.push(markSvg(m));

  for (const b of layout.badges) {
    const c = `cx="${f(b.x)}" cy="${f(b.y)}"`;
    parts.push(
      `<circle class="cartiglio-badge-rim" ${c} r="${f(b.r + 2.5)}"/>`,
      `<circle class="cartiglio-badge" ${c} r="${f(b.r)}"/>`,
      `<text class="cartiglio-badge-n" x="${f(b.x)}" y="${f(b.y)}" font-size="${f(b.r * 1.15)}" text-anchor="middle" dominant-baseline="central">${b.n | 0}</text>`,
    );
  }

  const hidden = options.ariaHidden === false ? '' : ' aria-hidden="true"';
  return (
    `<svg class="cartiglio" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${f(width)} ${f(height)}" ` +
    `width="${f(width)}" height="${f(height)}"${hidden} focusable="false">${parts.join('')}</svg>`
  );
}

export interface GridSvgOptions {
  /** The overlay's size, as for `overlaySvg`. */
  readonly width: number;
  readonly height: number;
  /** Prefix for the clip path's id, unique per overlay on a page. */
  readonly idPrefix?: string;
}

const COLUMN_NAMES = 'ABCDEFGH';

/**
 * The author grid over a placed picture: the 8×8 cells `for=` names (`A1`…`H8`), drawn on the picture as
 * the crop shows it, so the cell an author reads is the cell the address means. Lines are clipped to the
 * box; a column or row whose middle the crop hides gets no name. Marks only: letters and digits from a
 * fixed set, never the host's words.
 */
export function gridSvg(p: Placement, options: GridSvgOptions): string {
  const { box, drawn } = p;
  const id = `${options.idPrefix ?? 'cartiglio'}-grid`;
  const step = { x: drawn.w / 8, y: drawn.h / 8 };
  const lines: string[] = [];
  for (let i = 1; i < 8; i++) {
    const x = drawn.x + i * step.x;
    const y = drawn.y + i * step.y;
    if (x > box.x && x < box.x + box.w) lines.push(`M${f(x)} ${f(box.y)}V${f(box.y + box.h)}`);
    if (y > box.y && y < box.y + box.h) lines.push(`M${f(box.x)} ${f(y)}H${f(box.x + box.w)}`);
  }
  const d = lines.join('');
  const names: string[] = [];
  // A name is at most 40% of a cell (the font cap below), sits a little in from the edge, and goes in the middle of the
  // part of its column or row the crop leaves in view, so a cut edge cell keeps its name while it has room for one.
  const cell = Math.min(step.x, step.y);
  const cap = cell * 0.4;
  const inset = Math.min(6, cell * 0.06);
  const span = (from: number, size: number, lo: number, hi: number) => [Math.max(from, lo), Math.min(from + size, hi)];
  const cols: { x: number; name: string }[] = [];
  const rows: { y: number; top: number; bottom: number; name: string }[] = [];
  for (let i = 0; i < 8; i++) {
    const [x0, x1] = span(drawn.x + i * step.x, step.x, box.x, box.x + box.w);
    if (x1 - x0 >= cap) cols.push({ x: (x0 + x1) / 2, name: COLUMN_NAMES[i] });
    const [y0, y1] = span(drawn.y + i * step.y, step.y, box.y, box.y + box.h);
    if (y1 - y0 >= cap) rows.push({ y: (y0 + y1) / 2, top: y0, bottom: y1, name: String(i + 1) });
  }
  // The one place two names can meet is the top-left corner: the first column's letter (about 0.7 of the cap wide,
  // centered) over the first row's digit (about 0.6 wide, from the inset). When they would, the digit moves down its
  // row, below the letters, or goes unnamed if the row cannot hold it there.
  const band = box.y + inset + cap;
  const letterLeft = cols.length ? cols[0].x - cap * 0.35 : Infinity;
  const digitRight = box.x + inset + cap * 0.6;
  for (const r of rows) {
    if (letterLeft > digitRight || r.y - cap / 2 >= band) continue;
    const below = band + cap / 2 + 1;
    r.y = below + cap / 2 <= r.bottom ? below : Number.NaN;
  }
  for (const c of cols) {
    names.push(`<text class="cartiglio-grid-name" x="${f(c.x)}" y="${f(box.y + inset)}" text-anchor="middle" dominant-baseline="hanging">${c.name}</text>`);
  }
  for (const r of rows) {
    if (Number.isNaN(r.y)) continue;
    names.push(`<text class="cartiglio-grid-name" x="${f(box.x + inset)}" y="${f(r.y)}" dominant-baseline="central">${r.name}</text>`);
  }
  return (
    `<svg class="cartiglio cartiglio-grid" xmlns="http://www.w3.org/2000/svg" width="${f(options.width)}" height="${f(options.height)}" viewBox="0 0 ${f(options.width)} ${f(options.height)}" style="--cartiglio-grid-cap:${f(cell * 0.4)}px" aria-hidden="true">` +
    `<defs><clipPath id="${id}"><rect x="${f(box.x)}" y="${f(box.y)}" width="${f(box.w)}" height="${f(box.h)}"/></clipPath></defs>` +
    `<g clip-path="url(#${id})">` +
    `<path class="cartiglio-halo cartiglio-halo--light cartiglio-line" d="${d}"/>` +
    `<path class="cartiglio-ink cartiglio-ink--light cartiglio-grid-line" d="${d}"/>` +
    names.join('') +
    `</g></svg>`
  );
}
