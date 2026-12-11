// Cartiglio styles: the one stylesheet, as a string the host injects once.
//
// Cartiglio paints no color of its own. Every visual property reads a `--cartiglio-*` token, with
// defaults declared once inside `:where()` (no specificity), so a host's value on any ancestor
// wins: Lattice maps them to the deck's theme tokens. The ink pair is absolute on purpose: a mark
// sits on a photograph, not on the page, so its ink follows the picture, never the color scheme.
// A toned callout (`tone: 'cat-3'`) draws in `--cartiglio-tone` over a `--cartiglio-tone-halo`, its badge number in
// `--cartiglio-on-tone`: the host sets the three on each `.cartiglio-tone--<name>` it defines.

export const CARTIGLIO_CSS = `
:where(:root,:host){--cartiglio-ink-light:rgb(255 255 255);--cartiglio-ink-dark:rgb(17 17 17);
--cartiglio-halo-light:rgb(0 0 0/.45);--cartiglio-halo-dark:rgb(255 255 255/.7);
--cartiglio-ink-width:2.5px;--cartiglio-halo-width:6px;--cartiglio-line-width:1.6px;--cartiglio-line-halo-width:4.5px;
--cartiglio-leader:GrayText;--cartiglio-accent:Highlight;--cartiglio-on-accent:HighlightText;
--cartiglio-badge-rim:rgb(255 255 255/.9);--cartiglio-tone:var(--cartiglio-accent);--cartiglio-tone-halo:rgb(255 255 255/.85);--cartiglio-on-tone:var(--cartiglio-on-accent);--cartiglio-dim:rgb(10 14 18/.58);--cartiglio-grid-size:13px;--cartiglio-grid-line-width:1px}
:where(svg.cartiglio){position:absolute;inset:0;overflow:visible;pointer-events:none}
:where(.cartiglio .cartiglio-halo,.cartiglio .cartiglio-ink){fill:none;stroke-linejoin:round;stroke-linecap:round}
:where(.cartiglio .cartiglio-halo){stroke-width:var(--cartiglio-halo-width)}
:where(.cartiglio .cartiglio-ink){stroke-width:var(--cartiglio-ink-width)}
:where(.cartiglio .cartiglio-halo.cartiglio-line){stroke-width:var(--cartiglio-line-halo-width)}
:where(.cartiglio .cartiglio-ink.cartiglio-line){stroke-width:var(--cartiglio-line-width)}
:where(.cartiglio .cartiglio-ink--light){stroke:var(--cartiglio-ink-light)}
:where(.cartiglio .cartiglio-ink--dark){stroke:var(--cartiglio-ink-dark)}
:where(.cartiglio .cartiglio-halo--light){stroke:var(--cartiglio-halo-light)}
:where(.cartiglio .cartiglio-halo--dark){stroke:var(--cartiglio-halo-dark)}
:where(.cartiglio .cartiglio-dot--light){fill:var(--cartiglio-ink-light);stroke:var(--cartiglio-halo-light);stroke-width:2px}
:where(.cartiglio .cartiglio-dot--dark){fill:var(--cartiglio-ink-dark);stroke:var(--cartiglio-halo-dark);stroke-width:2px}
:where(.cartiglio .cartiglio-leader){fill:none;stroke:var(--cartiglio-leader);stroke-width:var(--cartiglio-line-width)}
:where(.cartiglio .cartiglio-leader-end){fill:var(--cartiglio-leader)}
:where(.cartiglio .cartiglio-badge-rim){fill:var(--cartiglio-badge-rim)}
:where(.cartiglio .cartiglio-badge){fill:var(--cartiglio-accent)}
:where(.cartiglio .cartiglio-badge-n){fill:var(--cartiglio-on-accent);font-weight:700;font-family:inherit}
:where(.cartiglio .cartiglio-dim){fill:var(--cartiglio-dim)}
:where(.cartiglio .cartiglio-tone .cartiglio-ink,.cartiglio .cartiglio-tone .cartiglio-leader){stroke:var(--cartiglio-tone)}
:where(.cartiglio .cartiglio-tone .cartiglio-halo){stroke:var(--cartiglio-tone-halo)}
:where(.cartiglio .cartiglio-tone .cartiglio-dot){fill:var(--cartiglio-tone);stroke:var(--cartiglio-tone-halo)}
:where(.cartiglio .cartiglio-tone .cartiglio-leader-end,.cartiglio .cartiglio-tone .cartiglio-badge){fill:var(--cartiglio-tone)}
:where(.cartiglio .cartiglio-tone .cartiglio-badge-n){fill:var(--cartiglio-on-tone)}
:where(.cartiglio .cartiglio-grid-line){stroke-width:var(--cartiglio-grid-line-width);opacity:.85}
:where(.cartiglio .cartiglio-grid-name){fill:var(--cartiglio-ink-light);stroke:var(--cartiglio-halo-light);stroke-width:.22em;paint-order:stroke;font-weight:700;font-size:min(var(--cartiglio-grid-size),var(--cartiglio-grid-cap,999px));font-family:inherit}
`;
