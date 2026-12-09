/**
 * SVG: the overlay markup for a layout. Every color is a class the stylesheet colors
 * (`CARTIGLIO_CSS`, or the host's own rules), so the overlay follows the host's theme and its
 * light and dark modes. The labels are the host's: it sets their words as HTML in the rectangles
 * the layout returns, where its own type and wrapping apply.
 */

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
