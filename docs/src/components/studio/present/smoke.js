// SMOKED GLASS: the one material every floating Present control sits on (owner's pick, 2026-12-06, of three
// designs: .scratch evidence on PR #3849). Present's immersive layout (full screen, a sideways phone) floats its
// controls over the slide, and a slide can be white or black; one dark, slightly see-through pill in the brand's
// darkest tone reads the same over both, so the controls never change character.
//
//   Material  the brand's dark tone (--bg-inverse, held at or below oklch L 0.25) at 80%, blur 16px, saturate 160%
//   Edge      a 1px inset ring of accent mixed into the ink, at 46%, plus a 1px catch-light on top
//   Shadow    two soft layers of --bg-inverse, no hard drop
//   Radius    full pill; the caption plate 1.1em, so one line reads as a pill and two as a soft slab
//   Motion    enter 250ms, exit 200ms, --ease-out, opacity and scale only; the blur never animates
//
// Expert rules it follows (Emil Kowalski's skills, github.com/emilkowalski/skills, MIT): a floating toolbar is a
// translucent layer with a catch-light edge, never glass stacked on glass (the inner groups go flat on the pill);
// ease-out with the exit faster than the entry; press scale .97; hover only on a fine pointer; 44px targets on a
// coarse one; reduced transparency goes near-solid, more contrast goes solid.
//
// Palette-blind: every color is a token, a color-mix of tokens, or (where the browser has it) a relative oklch of
// one. Measured on the real surface over a white and a black slide, on cuoio, onyx, indaco and concrete in both
// modes: text 6.23:1 or more, the pill's edge 3.45:1 or more against a black slide, the pill itself 8.45:1 or more
// against a white one.
//
// Hooks, never class names: `[data-immersive]` on Present's dialog, `[data-present-chrome="top"]`, and
// `[data-smoke="pill"]` / `[data-smoke="flat"]` on the dock's row and its two groups. On the Stage the same
// material dresses `#fey-chrome .fey-rail` and the caption plate.

const EASE = 'var(--ease-out)';

/** The material's tokens, declared on every surface that wears it. */
const TOKENS = `
--smk-tint: var(--bg-inverse);
--smk-ink: color-mix(in srgb, white 94%, var(--bg-inverse));
--smk-bg: color-mix(in srgb, var(--smk-tint) 80%, transparent);
--smk-ink-2: color-mix(in srgb, var(--smk-ink) 86%, transparent);
--smk-acc: var(--accent);
--smk-on: var(--bg-inverse);
--smk-edge: color-mix(in srgb, color-mix(in oklab, var(--smk-acc) 50%, var(--smk-ink)) 46%, transparent);
--smk-catch: color-mix(in srgb, var(--smk-ink) 24%, transparent);
--smk-hover: color-mix(in srgb, var(--smk-ink) 12%, transparent);
--smk-blur: blur(16px) saturate(160%);
--smk-inset: 16px;
--smk-ctl: 32px;
--smk-shadow: 0 10px 30px -10px color-mix(in srgb, var(--bg-inverse) 60%, transparent), 0 2px 8px -2px color-mix(in srgb, var(--bg-inverse) 35%, transparent);
`;

const SURFACES = '[data-immersive], #fey-chrome, .fey-cc-over';
const TOP = '[data-immersive] [data-present-chrome="top"]';
const PILL = '[data-immersive] [data-smoke="pill"]';
const CHROME = `:is(${TOP}, [data-immersive] [data-present-chrome="dock"])`;

export const SMOKE_CSS = `
${SURFACES}{${TOKENS}}
/* Where relative color is available: the smoke held at or below L 0.25 (so a mid-navy dark tone still reads as smoke),
   the ink tinted with the brand's hue, and the site's accent lifted to at least L 0.78 so it reads on smoke (cuoio stays
   gold, indaco blue, an achromatic palette a clean light grey). Computed on <html>, where the palette lives. */
@supports (color: oklch(from red l c h)) {
  ${SURFACES}{--smk-tint: oklch(from var(--bg-inverse) min(l, 0.25) c h); --smk-ink: oklch(from var(--bg-inverse) 0.97 min(c, 0.02) h);}
  html[data-mode]{--smk-acc-up: oklch(from var(--accent) max(l, 0.78) c h);}
  html[data-mode] [data-immersive]{--smk-acc: var(--smk-acc-up);}
  html[data-mode] :is(${TOP}, [data-immersive] [data-present-chrome="dock"]){--accent: var(--smk-acc-up); --on-accent: var(--bg-inverse);}
}
/* The material. */
${TOP}, ${PILL}, [data-immersive] [data-present-chrome="dock"] .fey-rail, #fey-chrome .fey-rail{
  background: var(--smk-bg); -webkit-backdrop-filter: var(--smk-blur); backdrop-filter: var(--smk-blur);
  box-shadow: inset 0 0 0 1px var(--smk-edge), inset 0 1px 0 0 var(--smk-catch), var(--smk-shadow);
  color: var(--smk-ink); border-radius: 999px;
}
/* The top cluster: a centered thin pill, held clear of the slide's top edge. */
${TOP}{inset-inline: 0; top: calc(var(--smk-inset) + env(safe-area-inset-top)); width: max-content; max-width: calc(100% - 24px - env(safe-area-inset-left) - env(safe-area-inset-right)); margin-inline: auto; padding: 4px; gap: 2px; letter-spacing: .01em;}
${TOP} > [data-smoke="lens"]{flex: none;}
/* The divider between what a talk uses and what is set once before it (PresentOverlay's top bar order). */
${TOP} > [data-smoke="sep"]{flex: none; width: 1px; height: 16px; margin-inline: 4px; background: var(--smk-catch);}
/* The dock: the controls row is the pill, its two groups go flat on it (no glass on glass). */
[data-immersive] [data-present-chrome="dock"]{padding-bottom: calc(var(--smk-inset) + env(safe-area-inset-bottom)); padding-top: 0; gap: 0;}
${PILL}{width: max-content; max-width: 100%; padding: 4px; gap: 2px; letter-spacing: .01em; flex-wrap: nowrap;}
[data-immersive] [data-smoke="flat"]{flex-wrap: nowrap;}
/* A PHONE (owner's iPhone, 2026-12-06): nine controls do not fit one pill at 390px, and a pill cannot hold two rows. So
   on a narrow screen the top pill drops what is set once before a talk (Rehearse, Venue, Lens; the docked Present still
   has them) and the dock drops the arrows a swipe and a tap already do. Each pill then stays one row, one height. */
@media (max-width: 640px){${TOP} > [data-smoke="sep"], ${TOP} > [data-smoke="sep"] ~ *{display: none;}}
@media (max-width: 480px){[data-immersive] [data-smoke="pill"] :is(button[aria-label="Previous slide"], button[aria-label="Next slide"]){display: none;}}
[data-immersive] [data-smoke="flat"]{background: transparent; border-color: transparent; box-shadow: none; gap: 2px; padding-block: 0; padding-inline: 2px; opacity: 1;}
[data-immersive] [data-smoke="pill"] .bg-border{background: var(--smk-catch); margin-inline: 4px;}
[data-immersive] [data-smoke="pill"] .font-mono{color: var(--smk-ink); padding-inline: 4px 10px;}
/* THE EDGE LINES (owner, 2026-12-06: controls sit between the top and bottom edge lines). Both pills are built the
   same way: 4px of pill around 32px controls, so each is exactly 40px tall, and each sits exactly --smk-inset (16px)
   from its edge of the screen, plus the safe area. The progress rail is not a third pill stacked under the dock: it is
   a hairline track ON the screen's bottom edge, the way a video player draws its progress, so the bottom inset holds
   only the dock, exactly as the top inset holds only the top pill. The Stage draws its rail the same way. */
${TOP}, ${PILL}{min-height: calc(var(--smk-ctl) + 8px); align-items: center;}
[data-immersive] [data-present-chrome="dock"] .fey-rail{left: calc(50% - 50vw); right: calc(50% - 50vw);}
#fey-chrome .fey-rail{left: 0; right: 0;}
[data-immersive] [data-present-chrome="dock"] .fey-rail, #fey-chrome .fey-rail{position: absolute; bottom: 0; width: auto; margin: 0; padding: 0; gap: 0; border-radius: 0; background: transparent; box-shadow: none; -webkit-backdrop-filter: none; backdrop-filter: none;}
:is([data-immersive] [data-present-chrome="dock"], #fey-chrome) .fey-rail-title{display: none;}
:is([data-immersive] [data-present-chrome="dock"], #fey-chrome) .fey-rail-track, :is([data-immersive] [data-present-chrome="dock"], #fey-chrome) .fey-rail-segs{gap: 2px;}
/* Every control on smoke: a ghost at rest, the accent on a solid chip when on. */
/* ONE CONTROL SIZE: every control 32px tall, 16px icons, 13px labels; an icon-only control is a 32px square. */
${CHROME} button:not(.fey-rail-seg){min-height: var(--smk-ctl); min-width: var(--smk-ctl); padding-block: 0; padding-inline: 10px; font-size: 13px; line-height: 1; align-items: center; justify-content: center; text-align: center; gap: 6px;}
${CHROME} button:not(.fey-rail-seg):has(> svg:only-child){padding-inline: 0; width: var(--smk-ctl); height: var(--smk-ctl);}
${CHROME} button:not(.fey-rail-seg) > svg:not([data-voice-ring]){width: 16px; height: 16px;}
${CHROME} button{border-color: transparent; background-color: transparent; color: var(--smk-ink-2); box-shadow: none; transition: transform 120ms ${EASE}, background-color 150ms ${EASE}, color 150ms ${EASE};}
${CHROME} button:active:not(:disabled):not(.fey-rail-seg){transform: scale(.97);}
${CHROME} :is(button[aria-pressed="true"], button.bg-primary){background-color: var(--smk-acc); color: var(--smk-on);}
${CHROME} button.bg-primary{box-shadow: 0 0 0 1px color-mix(in srgb, var(--smk-ink) 18%, transparent);}
${TOP} > [data-smoke="lens"] :is(button, span){border-color: transparent; background-color: transparent; color: var(--smk-ink);}
${CHROME} button:focus-visible{outline: 2px solid var(--smk-ink); outline-offset: 2px;}
${CHROME} button:disabled{opacity: .38;}
@media (hover: hover) and (pointer: fine){${CHROME} button:not(:disabled):not([aria-pressed="true"]):not(.bg-primary):not(.fey-rail-seg):hover{background-color: var(--smk-hover); color: var(--smk-ink);}}
/* The rail's segments are buttons too, but they are a 4px track with their own hit area (.fey-rail-hit): the 44px
   rule must not reach them, or the rail swells into a tall empty capsule (measured on a phone). Same reach plus a class. */
@media (pointer: coarse){${SURFACES}{--smk-ctl: 44px;}}
/* The rail on smoke, in Present and on the Stage. */
:is([data-immersive] [data-present-chrome="dock"], #fey-chrome) .fey-rail-title{color: var(--smk-ink-2); letter-spacing: .18em;}
/* The track carries the pills' rim: a 3px bar of --smk-bg alone was dark on dark over a dark slide, and the rail
   vanished on the Stage (round-5 screenshots of #3849, the welcome deck's title slide). */
:is([data-immersive] [data-present-chrome="dock"], #fey-chrome) .fey-rail-fill[data-tier="track"]{background: var(--smk-bg) !important; box-shadow: inset 0 0 0 1px var(--smk-edge);}
:is([data-immersive] [data-present-chrome="dock"], #fey-chrome) .fey-rail-seg[aria-current="step"] .fey-rail-fill[data-tier="track"]{background: color-mix(in srgb, var(--smk-tint) 92%, var(--smk-ink)) !important;}
:is([data-immersive] [data-present-chrome="dock"], #fey-chrome) :is(.fey-rail-fill, .fey-rail-run, .fey-rail-head, .fey-rail-seg){height: 3px; border-radius: 0;}
/* The caption plate: the same smoke, the same edge. The band lets the plate's shadow out. */
.fey-cc-over .fey-cc-band, .fey-cc-over .fey-cc{overflow: visible;}
.fey-cc-over .fey-cc-line[data-state="now"]{color: var(--smk-ink); background: var(--smk-bg); box-shadow: inset 0 0 0 1px var(--smk-edge), var(--smk-shadow); border-radius: 1.1em; padding: .18em .6em; font-weight: 600; letter-spacing: .005em;}
.fey-cc-over .fey-cc-line[data-state="now"] .fey-cc-w[data-spoken]{color: var(--smk-ink);}
/* The voice's load ring (PresentOverlay VoiceLoadRing) inside a pill: 3px clear of the button, so it stays inside the
   pill's own 4px, and its track is the pill's catch-light. */
[data-immersive] [data-voice-ring]{inset: -3px; width: calc(100% + 6px); height: calc(100% + 6px);}
[data-immersive] [data-voice-ring] rect:first-child{stroke: var(--smk-catch);}
/* REHEARSE (owner's phone, 2026-12-06). The coaching line was pinned to the slide area's bottom, which in immersive is
   the screen's: it ran under the dock and off the edge. It floats 8px above the dock instead, in the same smoke, so the
   bottom edge still holds only the dock. The pace chip ("On pace") and the live chips ("Following", "Presenting to
   everyone") sit flat in the pill like every other item, in its ink: a pale fill of their own under that pale ink was
   1.05:1. The pace word keeps its color. */
[data-immersive] [data-smoke="coach"]{bottom: calc(var(--smk-inset) + env(safe-area-inset-bottom) + var(--smk-ctl) + 18px);}
[data-immersive] [data-smoke="coach"] > span{background: var(--smk-bg); border-color: transparent; color: var(--smk-ink); box-shadow: inset 0 0 0 1px var(--smk-edge), var(--smk-shadow); -webkit-backdrop-filter: var(--smk-blur); backdrop-filter: var(--smk-blur);}
[data-immersive] [data-smoke="coach"] svg{color: var(--smk-acc);}
[data-immersive] [data-smoke="chip"]{border-color: transparent; background: transparent; min-height: var(--smk-ctl); color: var(--smk-ink);}
[data-immersive] [data-smoke="chip"] .text-muted-foreground{color: var(--smk-ink-2);}
/* The pace word keeps its hue but is lifted to read on smoke, as the accent is (the page's dark green sank into it). */
[data-immersive] [data-pace="on"]{color: color-mix(in srgb, var(--pass) 40%, var(--smk-ink));}
[data-immersive] [data-pace="behind"]{color: color-mix(in srgb, var(--warn) 40%, var(--smk-ink));}
@supports (color: oklch(from red l c h)){
  [data-immersive] [data-pace="on"]{color: oklch(from var(--pass) max(l, 0.8) c h);}
  [data-immersive] [data-pace="behind"]{color: oklch(from var(--warn) max(l, 0.8) c h);}
}
/* The first-run tip in immersive wears it too. */
[data-immersive] [data-smoke="tip"], [data-immersive] [data-smoke="tip"] button{background: var(--smk-bg); border-color: transparent; color: var(--smk-ink-2); -webkit-backdrop-filter: var(--smk-blur); backdrop-filter: var(--smk-blur);}
/* Motion: enter 250ms, exit 200ms, ease-out, opacity and scale only. */
${TOP}, [data-immersive] [data-present-chrome="dock"] > div{transition: opacity 250ms ${EASE}, transform 250ms ${EASE};}
${TOP}{transform-origin: 50% 0;}
[data-immersive] [data-present-chrome="dock"] > div{transform-origin: 50% 100%;}
${TOP}.opacity-0, [data-immersive] [data-present-chrome="dock"] > div.opacity-0{transform: scale(.96); transition-duration: 200ms;}
@media (prefers-reduced-motion: reduce){${TOP}, [data-immersive] [data-present-chrome="dock"] > div, ${CHROME} button{transform: none !important; transition-property: opacity, background-color, color !important;}}
/* Reduced transparency: near-solid, no blur. More contrast: solid, full ink, a strong edge. */
@media (prefers-reduced-transparency: reduce){${SURFACES}{--smk-bg: color-mix(in srgb, var(--smk-tint) 96%, transparent); --smk-blur: none;}}
@media (prefers-contrast: more){${SURFACES}{--smk-bg: var(--smk-tint); --smk-ink-2: var(--smk-ink); --smk-edge: color-mix(in srgb, var(--smk-ink) 70%, transparent); --smk-blur: none;}}
/* ON AND OFF WITHOUT COLOR (WCAG 1.4.1; owner, 2026-12-06). A toggle that is on draws a short bar under its content,
   the way a video player marks captions: present or absent, so it reads with no color at all and in a grayscale
   capture; aria-pressed carries it for a screen reader. Drawn, never a typed glyph (HARD RULE #29). Docked and immersive
   alike. (A dot before every label was tried first and read as clutter beside icon-only controls.) */
[data-present-chrome] button[aria-pressed]{position: relative;}
[data-present-chrome] button[aria-pressed="true"]::after{content: ""; position: absolute; left: 50%; bottom: 3px; width: 14px; height: 2px; margin-left: -7px; border-radius: 2px; background: currentColor; pointer-events: none;}
`;
