/**
 * SVG: the overlay markup for a layout. Every color is a class the stylesheet colors
 * (`CARTIGLIO_CSS`, or the host's own rules), so the overlay follows the host's theme and its
 * light and dark modes. The labels are the host's: it sets their words as HTML in the rectangles
 * the layout returns, where its own type and wrapping apply.
 */

import type { Placement } from './fit.js';
import type { Layout, Mark, Pt } from './layout.js';
import { toneOf, weightOf } from './layout.js';

export interface SvgOptions {
  /** The overlay's size: the box the layout's coordinates are in, usually the slide or the figure. */
  readonly width: number;
  readonly height: number;
  /** Prefix for ids inside the markup (the spotlight's mask), unique per overlay on a page. */
  readonly idPrefix?: string;
  /** The accessible description is the host's; the overlay itself is decoration. Default true. */
  readonly ariaHidden?: boolean;
  /**
   * What a spotlight dims, in the overlay's coordinates: usually the picture's box, so the host's words around it keep
   * their strength. Left out, the dim covers the whole overlay.
   */
  readonly dim?: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
}

const f = (n: number) => (Math.round(n * 100) / 100).toString();
const path = (pts: readonly Pt[]) => `M${pts.map((p) => `${f(p[0])} ${f(p[1])}`).join('L')}`;

/** A stroke's inset: the ink sits a hair inside the target's edge, so a frame never covers what is outside it. */
const IN = 1.5;

/**
 * Wrap a callout's ink in a group: at its opacity, so edge and ink fade as one layer, and in its tone's class, whose
 * `--cartiglio-tone` the host sets. At full opacity and no tone, no group.
 */
const faded = (opacity: number, markup: string, tone?: string, weight = 1) => {
  const t = toneOf(tone);
  const w = weightOf(weight);
  if (opacity >= 1 && !t && w === 1) return markup;
  const cls = t ? ` class="cartiglio-tone cartiglio-tone--${t}"` : '';
  const op = opacity < 1 ? ` opacity="${f(opacity)}"` : '';
  // A number, clamped: the stylesheet multiplies every stroke width by it.
  const st = w !== 1 ? ` style="--cartiglio-weight:${f(w)}"` : '';
  return `<g${cls}${op}${st}>${markup}</g>`;
};

/** The same geometry twice: the wide edge under, the thin ink over. */
const inked = (ink: string, el: (cls: string) => string) =>
  el(`cartiglio-edge cartiglio-edge--${ink}`) + el(`cartiglio-ink cartiglio-ink--${ink}`);

function markSvg(m: Mark): string {
  switch (m.shape) {
    case 'ring': {
      // A ring on a span is the ellipse inscribed in it, drawn a hair inside, as a frame is. No center dot.
      const inset = m.on === 'region' ? IN : 0;
      const rx = Math.max(0, m.rx - inset);
      const ry = Math.max(0, m.ry - inset);
      const c = `cx="${f(m.cx)}" cy="${f(m.cy)}"`;
      return inked(m.ink, (cls) =>
        Math.abs(rx - ry) < 0.01 ? `<circle class="${cls}" ${c} r="${f(rx)}"/>` : `<ellipse class="${cls}" ${c} rx="${f(rx)}" ry="${f(ry)}"/>`,
      );
    }
    case 'brackets': {
      const x0 = m.x + IN;
      const y0 = m.y + IN;
      const x1 = m.x + m.w - IN;
      const y1 = m.y + m.h - IN;
      const a = Math.min(m.arm, (x1 - x0) / 2, (y1 - y0) / 2);
      const d =
        `M${f(x0)} ${f(y0 + a)}V${f(y0)}H${f(x0 + a)}` +
        `M${f(x1 - a)} ${f(y0)}H${f(x1)}V${f(y0 + a)}` +
        `M${f(x1)} ${f(y1 - a)}V${f(y1)}H${f(x1 - a)}` +
        `M${f(x0 + a)} ${f(y1)}H${f(x0)}V${f(y1 - a)}`;
      return inked(m.ink, (cls) => `<path class="${cls}" d="${d}"/>`);
    }
    case 'underline': {
      const d = `M${f(m.x0)} ${f(m.y)}H${f(m.x1)}`;
      return inked(m.ink, (cls) => `<path class="${cls}" d="${d}"/>`);
    }
    case 'dot':
      return `<circle class="cartiglio-dot cartiglio-dot--${m.ink}" cx="${f(m.cx)}" cy="${f(m.cy)}" r="${f(m.r)}"/>`;
    default: {
      // The stroke sits inside the region so the frame never covers what is outside it.
      const r = `x="${f(m.x + IN)}" y="${f(m.y + IN)}" width="${f(Math.max(0, m.w - 2 * IN))}" height="${f(Math.max(0, m.h - 2 * IN))}" rx="${f(m.radius)}"`;
      return inked(m.ink, (cls) => `<rect class="${cls}" ${r}/>`);
    }
  }
}

/** The overlay for a layout, as one `<svg>` element's markup. */
export function overlaySvg(layout: Layout, options: SvgOptions): string {
  const { width, height } = options;
  const parts: string[] = [];

  // One dim, with a lit opening per spotlit callout.
  //  - Over a box the host names (`dim`, the picture): ONE even-odd path, the box with each opening cut out. The PDF
  //    composer draws a plain path as vector; it leaves a masked shape in its captured photo, under the picture, so a
  //    masked picture-sized dim never showed in a PDF. Two openings that overlap re-dim their shared part.
  //  - Over the whole overlay: the mask, as before (a slide-sized vector path ran over the plain labels in the composed PDF;
  //    followups.d/4053-p3-pdf-slide-dim-skips-photo.md).
  if (layout.spotlights.length) {
    if (options.dim) {
      const { x, y, w, h } = options.dim;
      const cuts = layout.spotlights
        .map((s) => {
          if (s.shape === 'ring') {
            const r = s.w / 2;
            const cx = s.x + r;
            const cy = s.y + s.h / 2;
            return `M${f(cx - r)} ${f(cy)}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0Z`;
          }
          const r = Math.min(s.radius, s.w / 2, s.h / 2);
          return `M${f(s.x + r)} ${f(s.y)}H${f(s.x + s.w - r)}a${f(r)} ${f(r)} 0 0 1 ${f(r)} ${f(r)}V${f(s.y + s.h - r)}a${f(r)} ${f(r)} 0 0 1 ${f(-r)} ${f(r)}H${f(s.x + r)}a${f(r)} ${f(r)} 0 0 1 ${f(-r)} ${f(-r)}V${f(s.y + r)}a${f(r)} ${f(r)} 0 0 1 ${f(r)} ${f(-r)}Z`;
        })
        .join('');
      parts.push(`<path class="cartiglio-dim" fill-rule="evenodd" d="M${f(x)} ${f(y)}H${f(x + w)}V${f(y + h)}H${f(x)}Z${cuts}"/>`);
    } else {
      const id = `${options.idPrefix ?? 'cartiglio'}-spot`;
      const hole = layout.spotlights
        .map((s) =>
          s.shape === 'ring'
            ? `<circle cx="${f(s.x + s.w / 2)}" cy="${f(s.y + s.h / 2)}" r="${f(s.w / 2)}" fill="black"/>`
            : `<rect x="${f(s.x)}" y="${f(s.y)}" width="${f(s.w)}" height="${f(s.h)}" rx="${f(s.radius)}" fill="black"/>`,
        )
        .join('');
      parts.push(
        `<defs><mask id="${id}"><rect width="${f(width)}" height="${f(height)}" fill="white"/>${hole}</mask></defs>`,
        `<rect class="cartiglio-dim" width="${f(width)}" height="${f(height)}" mask="url(#${id})"/>`,
      );
    }
  }

  const heavy = new Map(layout.marks.map((m) => [m.id, m.weight ?? 1]));
  for (const l of layout.leaders) {
    let line = '';
    if (l.onPicture.length) {
      const d = path(l.onPicture);
      line += `<path class="cartiglio-edge cartiglio-edge--${l.ink} cartiglio-line" d="${d}"/>`;
      line += `<path class="cartiglio-ink cartiglio-ink--${l.ink} cartiglio-line" d="${d}"/>`;
    }
    line += `<path class="cartiglio-leader" d="${path(l.offPicture)}"/>`;
    parts.push(faded(l.opacity ?? 1, line, l.tone, heavy.get(l.id)));
  }

  for (const c of layout.chips) {
    // A chip set inside its own region has no tie to draw.
    if (c.tie[0][0] === c.tie[1][0] && c.tie[0][1] === c.tie[1][1]) continue;
    const d = path(c.tie);
    parts.push(
      faded(
        c.opacity ?? 1,
        `<path class="cartiglio-edge cartiglio-edge--${c.ink} cartiglio-line" d="${d}"/>` +
          `<path class="cartiglio-ink cartiglio-ink--${c.ink} cartiglio-line" d="${d}"/>`,
        c.tone,
        heavy.get(c.id),
      ),
    );
  }

  for (const m of layout.marks) parts.push(faded(m.opacity ?? 1, markSvg(m), m.tone, m.weight));

  for (const b of layout.badges) {
    const c = `cx="${f(b.x)}" cy="${f(b.y)}"`;
    parts.push(
      faded(
        1,
        `<circle class="cartiglio-number-rim" ${c} r="${f(b.r + 1.5)}"/>` +
          `<circle class="cartiglio-number" ${c} r="${f(b.r)}"/>` +
          `<text class="cartiglio-number-digit" x="${f(b.x)}" y="${f(b.y)}" font-size="${f(b.r * 1.15)}" text-anchor="middle" dominant-baseline="central">${b.n | 0}</text>`,
        b.tone,
      ),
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
    `<path class="cartiglio-edge cartiglio-edge--light cartiglio-line" d="${d}"/>` +
    `<path class="cartiglio-ink cartiglio-ink--light cartiglio-grid-line" d="${d}"/>` +
    names.join('') +
    `</g></svg>`
  );
}
