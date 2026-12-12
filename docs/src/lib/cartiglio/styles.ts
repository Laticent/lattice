// Cartiglio styles: the one stylesheet, as a string the host injects once.
//
// Cartiglio paints no color of its own. Every visual property reads a `--cartiglio-*` token, with
// defaults declared once inside `:where()` (no specificity), so a host's value on any ancestor
// wins: Lattice maps them to the deck's theme tokens. The ink pair is absolute on purpose: a mark
// sits on a photograph, not on the page, so its ink follows the picture, never the color scheme.
// A toned callout (`tone: 'cat-3'`) draws in `--cartiglio-tone` over a `--cartiglio-tone-edge`, its number's digit in
// `--cartiglio-on-tone`: the host sets the three on each `.cartiglio-tone--<name>` it defines.
//
// THE PARTS, by one name each: the MARK (the shape on the target) and the LEADER (the line to the label) are thin ink
// strokes, each over its EDGE, a wider stroke of the opposite lightness under it; a NUMBER is the numbered circle.
// Every width is a `--cartiglio-*-width` token, and a callout's group may set `--cartiglio-weight` (0.5 to 2, the
// `weight` on a callout) to multiply all of them. Widths are in the overlay's own units, which are the box's pixels;
// a host that scales its slides sets the tokens against the slide (Lattice does, in container units).
//
// FONTS are input too: `--cartiglio-font` (the grid's cell names) and `--cartiglio-number-font` (a number's digit,
// set in tabular lining figures), defaulting to the system sans-serif. A host sets them to its own faces (Lattice
// gives them the deck's chart faces, so a callout reads in the chart's voice).

export const CARTIGLIO_CSS = `
:where(:root,:host){--cartiglio-ink-light:rgb(255 255 255);--cartiglio-ink-dark:rgb(17 17 17);
--cartiglio-edge-light:rgb(0 0 0/.45);--cartiglio-edge-dark:rgb(255 255 255/.7);
--cartiglio-ink-width:1.75px;--cartiglio-edge-width:3.5px;--cartiglio-leader-width:1.25px;--cartiglio-leader-edge-width:3px;--cartiglio-weight:1;
--cartiglio-leader:GrayText;--cartiglio-accent:Highlight;--cartiglio-on-accent:HighlightText;
--cartiglio-number-rim:rgb(255 255 255/.9);--cartiglio-tone:var(--cartiglio-accent);--cartiglio-tone-edge:rgb(255 255 255/.85);--cartiglio-on-tone:var(--cartiglio-on-accent);--cartiglio-dim:rgb(10 14 18/.58);--cartiglio-grid-size:13px;--cartiglio-grid-line-width:1px;
--cartiglio-font:system-ui,-apple-system,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;--cartiglio-number-font:var(--cartiglio-font)}
:where(svg.cartiglio){position:absolute;inset:0;overflow:visible;pointer-events:none}
:where(.cartiglio .cartiglio-edge,.cartiglio .cartiglio-ink){fill:none;stroke-linejoin:round;stroke-linecap:round}
:where(.cartiglio .cartiglio-edge){stroke-width:calc(var(--cartiglio-edge-width) * var(--cartiglio-weight))}
:where(.cartiglio .cartiglio-ink){stroke-width:calc(var(--cartiglio-ink-width) * var(--cartiglio-weight))}
:where(.cartiglio .cartiglio-edge.cartiglio-line){stroke-width:calc(var(--cartiglio-leader-edge-width) * var(--cartiglio-weight))}
:where(.cartiglio .cartiglio-ink.cartiglio-line){stroke-width:calc(var(--cartiglio-leader-width) * var(--cartiglio-weight))}
:where(.cartiglio .cartiglio-ink--light){stroke:var(--cartiglio-ink-light)}
:where(.cartiglio .cartiglio-ink--dark){stroke:var(--cartiglio-ink-dark)}
:where(.cartiglio .cartiglio-edge--light){stroke:var(--cartiglio-edge-light)}
:where(.cartiglio .cartiglio-edge--dark){stroke:var(--cartiglio-edge-dark)}
:where(.cartiglio .cartiglio-dot){stroke-width:calc(var(--cartiglio-edge-width) / 3 * var(--cartiglio-weight))}
:where(.cartiglio .cartiglio-dot--light){fill:var(--cartiglio-ink-light);stroke:var(--cartiglio-edge-light)}
:where(.cartiglio .cartiglio-dot--dark){fill:var(--cartiglio-ink-dark);stroke:var(--cartiglio-edge-dark)}
:where(.cartiglio .cartiglio-leader){fill:none;stroke:var(--cartiglio-leader);stroke-width:calc(var(--cartiglio-leader-width) * var(--cartiglio-weight))}

:where(.cartiglio .cartiglio-number-rim){fill:var(--cartiglio-number-rim)}
:where(.cartiglio .cartiglio-number){fill:var(--cartiglio-accent)}
:where(.cartiglio .cartiglio-number-digit){fill:var(--cartiglio-on-accent);font-weight:700;font-family:var(--cartiglio-number-font);font-variant-numeric:tabular-nums lining-nums}
:where(.cartiglio .cartiglio-dim){fill:var(--cartiglio-dim)}
:where(.cartiglio .cartiglio-tone .cartiglio-ink,.cartiglio .cartiglio-tone .cartiglio-leader){stroke:var(--cartiglio-tone)}
:where(.cartiglio .cartiglio-tone .cartiglio-edge){stroke:var(--cartiglio-tone-edge)}
:where(.cartiglio .cartiglio-tone .cartiglio-dot){fill:var(--cartiglio-tone);stroke:var(--cartiglio-tone-edge)}
:where(.cartiglio .cartiglio-tone .cartiglio-number){fill:var(--cartiglio-tone)}
:where(.cartiglio .cartiglio-tone .cartiglio-number-digit){fill:var(--cartiglio-on-tone)}
:where(.cartiglio .cartiglio-grid-line){stroke-width:var(--cartiglio-grid-line-width);opacity:.85}
:where(.cartiglio .cartiglio-grid-name){fill:var(--cartiglio-ink-light);stroke:var(--cartiglio-edge-light);stroke-width:.22em;paint-order:stroke;font-weight:700;font-size:min(var(--cartiglio-grid-size),var(--cartiglio-grid-cap,999px));font-family:var(--cartiglio-font)}
`;
