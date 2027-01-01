/**
 * Pure, dependency-free color math — the SINGLE SOURCE of the color
 * primitives shared by the Theme Studio (Workbench Faculty 1) and the WCAG
 * contrast gate. Two families live here:
 *
 *   1. WCAG sRGB luminance + contrast ratio. These are the EXACT functions
 *      the palette contrast gate (test/unit/palette/contrast.test.js) asserts
 *      with — extracted here so the Theme Studio's live contrast meter and the
 *      derivation's contrast-aware repair reuse the gate's own predicate
 *      rather than a drifting copy ("share, never duplicate", per CLAUDE.md).
 *
 *   2. OKLCH ↔ sRGB. Perceptually-uniform lightness/chroma/hue control, so the
 *      derivation can place the categorical cycle on the lightness contract's
 *      pale (L≈87) / deep (L≈32) tiers and rotate hue around the accent. OKLab
 *      is already the mixing space the shipped themes use (`color-mix(in oklab,
 *      …)` in cuoio.css), so this stays in-idiom.
 *
 * No `fs`, no `require` of anything in the repo — it bundles cleanly for the
 * browser, exactly like lib/authoring/lint-core.js.
 *
 * Sibling implementations / consumers:
 *   - test/unit/palette/contrast.test.js  (imports the WCAG trio)
 *   - lib/palette/contrast.js               (the audit / meter)
 *   - lib/palette/derive.js                 (contrast-aware derivation)
 */

// ── Hex ↔ RGB ──────────────────────────────────────────────────────────────

/** Normalize `#abc` / `abc` / `#aabbcc` / `aabbcc` → lowercase `#aabbcc`. */
function normalizeHex(hex) {
  const h = String(hex).trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(h)) {
    return `#${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}`.toLowerCase();
  }
  if (/^[0-9a-f]{6}$/i.test(h)) return `#${h}`.toLowerCase();
  throw new Error(`not a hex color: ${hex}`);
}

/** `#aabbcc` (or 3-digit) → `[r, g, b]` in 0–255. */
function hexToRgb(hex) {
  const h = normalizeHex(hex).slice(1);
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}

/** `[r, g, b]` in 0–255 (rounded, clamped) → `#aabbcc`. Throws on a channel that is not a finite number, rather than
 * writing `#NaNNaNNaN`. */
function rgbToHex(rgb) {
  if (!rgb.every(Number.isFinite)) throw new Error(`not an RGB triple: ${rgb}`);
  const hex = rgb
    .map(v => {
      const n = Math.max(0, Math.min(255, Math.round(v)));
      return n.toString(16).padStart(2, '0');
    })
    .join('');
  return `#${hex}`;
}

// ── WCAG sRGB luminance + contrast (the gate's predicate) ───────────────────

/** Single sRGB channel (0–255) → linear-light layout (0–1). */
function srgbChannelToLinear(v) {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** WCAG 2.x relative luminance from an `[r, g, b]` (0–255) triple. */
function relativeLuminance(rgb) {
  const [r, g, b] = rgb.map(srgbChannelToLinear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * WCAG contrast ratio between two hex colors, in [1, 21].
 * `(L_lighter + 0.05) / (L_darker + 0.05)`.
 */
function contrastRatio(hexA, hexB) {
  const lA = relativeLuminance(hexToRgb(hexA));
  const lB = relativeLuminance(hexToRgb(hexB));
  const [hi, lo] = lA > lB ? [lA, lB] : [lB, lA];
  return (hi + 0.05) / (lo + 0.05);
}

/** AA for normal text. */
const AA = 4.5;
/** AA for large text (≥18pt, or ≥14pt bold); AAA graphical floor is 3:1 too. */
const AA_LARGE = 3;
/** AAA for normal text. */
const AAA = 7;

// ── sRGB ↔ OKLab ↔ OKLCH (Björn Ottosson) ──────────────────────────────────

function linearToSrgbChannel(c) {
  const v = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
  return v * 255;
}

/** `#aabbcc` → OKLab `{ L, a, b }` (L in 0–1). */
function hexToOklab(hex) {
  const [r8, g8, b8] = hexToRgb(hex);
  const r = srgbChannelToLinear(r8);
  const g = srgbChannelToLinear(g8);
  const b = srgbChannelToLinear(b8);

  const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
  const m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
  const s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;

  const l_ = Math.cbrt(l);
  const m_ = Math.cbrt(m);
  const s_ = Math.cbrt(s);

  return {
    L: 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_,
    a: 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_,
    b: 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_,
  };
}

/** OKLab `{ L, a, b }` → linear-sRGB `[r, g, b]` (0–1), unclamped. */
function oklabToLinearRgb({ L, a, b }) {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;

  const l = l_ ** 3;
  const m = m_ ** 3;
  const s = s_ ** 3;

  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

const TAU = Math.PI * 2;

/** `#aabbcc` → OKLCH `{ L, C, h }` (L 0–1, C ≥ 0, h in degrees 0–360). */
function hexToOklch(hex) {
  const { L, a, b } = hexToOklab(hex);
  const C = Math.hypot(a, b);
  let h = (Math.atan2(b, a) * 360) / TAU;
  if (h < 0) h += 360;
  return { L, C, h };
}

function oklchToOklab({ L, C, h }) {
  const rad = (h / 360) * TAU;
  return { L, a: Math.cos(rad) * C, b: Math.sin(rad) * C };
}

/** True if a linear-RGB triple sits inside the sRGB gamut (small epsilon). */
function inGamut(linear) {
  return linear.every(c => c >= -1e-4 && c <= 1 + 1e-4);
}

/**
 * OKLCH → `#aabbcc`, reducing chroma toward 0 (binary search) until the color
 * fits the sRGB gamut. Lightness and hue are preserved; only chroma gives way —
 * the standard gamut-clip that keeps a color recognizable.
 */
function oklchToHex({ L, C, h }) {
  let lo = 0;
  let hi = C;
  // If even C=0 is out of gamut (L outside [0,1]-ish), the clamp in rgbToHex
  // catches it; we still binary-search chroma for the common case.
  if (inGamut(oklabToLinearRgb(oklchToOklab({ L, C, h })))) {
    hi = C;
    lo = C;
  } else {
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(oklabToLinearRgb(oklchToOklab({ L, C: mid, h })))) lo = mid;
      else hi = mid;
    }
  }
  const linear = oklabToLinearRgb(oklchToOklab({ L, C: lo, h }));
  return rgbToHex(linear.map(linearToSrgbChannel));
}

// ── CSS color syntax → hex (what a contrast check can measure) ──────────────

/** The 148 CSS named colors (CSS Color 4 §6.1), packed as `name:rrggbb` words. `transparent` is not here: it has no
 * opaque color to measure. */
const NAMED_COLORS = new Map(
  [
  'aliceblue:f0f8ff antiquewhite:faebd7 aqua:00ffff aquamarine:7fffd4 azure:f0ffff beige:f5f5dc bisque:ffe4c4',
  'black:000000 blanchedalmond:ffebcd blue:0000ff blueviolet:8a2be2 brown:a52a2a burlywood:deb887',
  'cadetblue:5f9ea0 chartreuse:7fff00 chocolate:d2691e coral:ff7f50 cornflowerblue:6495ed cornsilk:fff8dc',
  'crimson:dc143c cyan:00ffff darkblue:00008b darkcyan:008b8b darkgoldenrod:b8860b darkgray:a9a9a9',
  'darkgreen:006400 darkgrey:a9a9a9 darkkhaki:bdb76b darkmagenta:8b008b darkolivegreen:556b2f darkorange:ff8c00',
  'darkorchid:9932cc darkred:8b0000 darksalmon:e9967a darkseagreen:8fbc8f darkslateblue:483d8b',
  'darkslategray:2f4f4f darkslategrey:2f4f4f darkturquoise:00ced1 darkviolet:9400d3 deeppink:ff1493',
  'deepskyblue:00bfff dimgray:696969 dimgrey:696969 dodgerblue:1e90ff firebrick:b22222 floralwhite:fffaf0',
  'forestgreen:228b22 fuchsia:ff00ff gainsboro:dcdcdc ghostwhite:f8f8ff gold:ffd700 goldenrod:daa520 gray:808080',
  'green:008000 greenyellow:adff2f grey:808080 honeydew:f0fff0 hotpink:ff69b4 indianred:cd5c5c indigo:4b0082',
  'ivory:fffff0 khaki:f0e68c lavender:e6e6fa lavenderblush:fff0f5 lawngreen:7cfc00 lemonchiffon:fffacd',
  'lightblue:add8e6 lightcoral:f08080 lightcyan:e0ffff lightgoldenrodyellow:fafad2 lightgray:d3d3d3',
  'lightgreen:90ee90 lightgrey:d3d3d3 lightpink:ffb6c1 lightsalmon:ffa07a lightseagreen:20b2aa',
  'lightskyblue:87cefa lightslategray:778899 lightslategrey:778899 lightsteelblue:b0c4de lightyellow:ffffe0',
  'lime:00ff00 limegreen:32cd32 linen:faf0e6 magenta:ff00ff maroon:800000 mediumaquamarine:66cdaa',
  'mediumblue:0000cd mediumorchid:ba55d3 mediumpurple:9370db mediumseagreen:3cb371 mediumslateblue:7b68ee',
  'mediumspringgreen:00fa9a mediumturquoise:48d1cc mediumvioletred:c71585 midnightblue:191970 mintcream:f5fffa',
  'mistyrose:ffe4e1 moccasin:ffe4b5 navajowhite:ffdead navy:000080 oldlace:fdf5e6 olive:808000 olivedrab:6b8e23',
  'orange:ffa500 orangered:ff4500 orchid:da70d6 palegoldenrod:eee8aa palegreen:98fb98 paleturquoise:afeeee',
  'palevioletred:db7093 papayawhip:ffefd5 peachpuff:ffdab9 peru:cd853f pink:ffc0cb plum:dda0dd powderblue:b0e0e6',
  'purple:800080 rebeccapurple:663399 red:ff0000 rosybrown:bc8f8f royalblue:4169e1 saddlebrown:8b4513',
  'salmon:fa8072 sandybrown:f4a460 seagreen:2e8b57 seashell:fff5ee sienna:a0522d silver:c0c0c0 skyblue:87ceeb',
  'slateblue:6a5acd slategray:708090 slategrey:708090 snow:fffafa springgreen:00ff7f steelblue:4682b4 tan:d2b48c',
  'teal:008080 thistle:d8bfd8 tomato:ff6347 turquoise:40e0d0 violet:ee82ee wheat:f5deb3 white:ffffff',
  'whitesmoke:f5f5f5 yellow:ffff00 yellowgreen:9acd32',
  ].join(' ').split(' ').map((w) => w.split(':')).map(([k, v]) => [k, `#${v}`]),
);

const NUM = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)(%|deg|grad|rad|turn)?$/;
/** One numeric layout: `{ v, unit }`, or null for anything else (`none`, `calc()`, `var()`). */
function num(text) {
  const m = NUM.exec(text);
  // A finite number only: `1e400` is Infinity, and one Infinity turns the whole color into NaN.
  return m && Number.isFinite(Number(m[1])) ? { v: Number(m[1]), unit: m[2] || '' } : null;
}
const ANGLE = { '': 1, deg: 1, grad: 0.9, rad: 180 / Math.PI, turn: 360 };
/** An alpha that means fully opaque (1, 100%, or more, which CSS clamps); anything else is see-through. */
const opaque = (a) => a && (a.unit === '%' ? a.v >= 100 : a.unit === '' && a.v >= 1);

/**
 * A CSS color value as an opaque `#rrggbb`, or `null` when it is not one this can measure exactly.
 *
 * Reads hex (3, 4, 6 or 8 digits), the named colors, `rgb()`/`rgba()`, `hsl()`/`hsla()` and `oklch()`, in comma or
 * space syntax. Returns null for a see-through color (its composite depends on what is behind it), for an `oklch()`
 * outside the sRGB gamut (a browser gamut-maps it, so a clipped hex would measure a color nobody paints), and for
 * anything else: `color-mix()`, `var()`, `calc()`, `none`, `currentColor`, `transparent`. Pure; no tokenizer, so a
 * caller strips comments first.
 */
function parseCssColor(value) {
  const s = String(value).trim().toLowerCase();
  if (s.startsWith('#')) {
    const h = s.slice(1);
    if (/^[0-9a-f]{3}$/.test(h) || /^[0-9a-f]{6}$/.test(h)) return normalizeHex(h);
    if (/^[0-9a-f]{4}$/.test(h)) return h[3] === 'f' ? normalizeHex(h.slice(0, 3)) : null;
    if (/^[0-9a-f]{8}$/.test(h)) return h.slice(6) === 'ff' ? `#${h.slice(0, 6)}` : null;
    return null;
  }
  if (NAMED_COLORS.has(s)) return NAMED_COLORS.get(s);
  const call = /^(rgba?|hsla?|oklch)\(([^()]*)\)$/.exec(s);
  if (!call) return null;
  const [, fn, body] = call;
  let parts;
  let alpha = null;
  const legacy = body.includes(',');
  if (legacy) {
    parts = body.split(',').map((t) => t.trim());
    if (fn === 'oklch' || parts.length < 3 || parts.length > 4) return null;
    if (parts.length === 4) alpha = parts.pop();
  } else {
    const [main, a, extra] = body.split('/');
    if (extra !== undefined) return null;
    parts = main.trim().split(/\s+/);
    if (parts.length !== 3) return null;
    if (a !== undefined) alpha = a.trim();
  }
  const c = parts.map(num);
  if (c.some((x) => !x)) return null;
  if (alpha !== null && !opaque(num(alpha))) return null;
  const clamp = (v, hi) => Math.max(0, Math.min(hi, v));
  if (fn.startsWith('rgb')) {
    if (c.some((x) => x.unit !== '' && x.unit !== '%')) return null;
    // The comma syntax takes all numbers or all percentages; the space syntax may mix them (CSS Color 4 §5.1).
    if (legacy && new Set(c.map((x) => x.unit)).size > 1) return null;
    return rgbToHex(c.map((x) => clamp(x.unit === '%' ? (x.v * 255) / 100 : x.v, 255)));
  }
  if (fn.startsWith('hsl')) {
    if (!(c[0].unit in ANGLE) || c.slice(1).some((x) => x.unit !== '%' && (legacy || x.unit !== ''))) return null;
    const hue = (((c[0].v * ANGLE[c[0].unit]) % 360) + 360) % 360;
    if (!Number.isFinite(hue)) return null;
    const sat = clamp(c[1].v, 100) / 100;
    const lig = clamp(c[2].v, 100) / 100;
    const f = (n) => {
      const k = (n + hue / 30) % 12;
      return lig - sat * Math.min(lig, 1 - lig) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    };
    return rgbToHex([f(0), f(8), f(4)].map((v) => v * 255));
  }
  // oklch(L C h): L a number in 0-1 or a percentage; C a number, or a percentage of 0.4 (CSS Color 4 §9.2).
  const [l, ch, h] = [c[0], c[1], c[2]];
  if (l.unit !== '' && l.unit !== '%') return null;
  if (ch.unit !== '' && ch.unit !== '%') return null;
  if (!(h.unit in ANGLE)) return null;
  const L = clamp(l.unit === '%' ? l.v / 100 : l.v, 1);
  const C = Math.max(0, ch.unit === '%' ? (ch.v / 100) * 0.4 : ch.v);
  const linear = oklabToLinearRgb(oklchToOklab({ L, C, h: h.v * ANGLE[h.unit] }));
  // A rounded oklch() of a gamut-edge color (oklch(0.628 0.2577 29.23) is #ff0000) lands a hair outside; within half a
  // step of 8-bit sRGB it is that color, and past it a browser would gamut-map it, so it is not measured.
  return linear.every((v) => v >= -2e-3 && v <= 1 + 2e-3) ? rgbToHex(linear.map((v) => linearToSrgbChannel(Math.max(0, Math.min(1, v))))) : null;
}

// ── OKLCH-space manipulations ───────────────────────────────────────────────

/** Return `hex` with its OKLCH lightness replaced by `L` (0–1). */
function withLightness(hex, L) {
  const { C, h } = hexToOklch(hex);
  return oklchToHex({ L, C, h });
}

/** Return `hex` with its OKLCH chroma replaced by `C`. */
function withChroma(hex, C) {
  const { L, h } = hexToOklch(hex);
  return oklchToHex({ L, C, h });
}

/** Return `hex` with its OKLCH hue rotated by `deg` degrees. */
function rotateHue(hex, deg) {
  const { L, C, h } = hexToOklch(hex);
  return oklchToHex({ L, C, h: (((h + deg) % 360) + 360) % 360 });
}

/**
 * Perceptual distance (ΔE) between two hex colors in OKLab — the Euclidean
 * distance of their `{L, a, b}` coordinates. The categorical-distinctness
 * metric the audits use: ≈0.15 is "just about distinct" for adjacent slots
 * (tools/contrast-audit.js, tools/cvd-audit.js).
 */
function oklabDistance(hexA, hexB) {
  const A = hexToOklab(hexA);
  const B = hexToOklab(hexB);
  return Math.hypot(A.L - B.L, A.a - B.a, A.b - B.b);
}

/**
 * Perceptual mix of two hex colors in OKLab. `t` is the weight of `hexB`
 * (0 → hexA, 1 → hexB). Mirrors CSS `color-mix(in oklab, …)`.
 */
function mix(hexA, hexB, t) {
  const A = hexToOklab(hexA);
  const B = hexToOklab(hexB);
  const lin = oklabToLinearRgb({
    L: A.L + (B.L - A.L) * t,
    a: A.a + (B.a - A.a) * t,
    b: A.b + (B.b - A.b) * t,
  });
  return rgbToHex(lin.map(linearToSrgbChannel));
}

// ── Contrast-aware helpers (the derivation's repair primitives) ─────────────

/**
 * Pick whichever of two candidate inks contrasts better with `bg`. Defaults
 * to white vs a near-black espresso, matching the engine's `--on-accent`
 * decision (white on dark accents, dark ink on pale accents).
 */
function pickInk(bg, dark = '#111111', light = '#ffffff') {
  return contrastRatio(bg, dark) >= contrastRatio(bg, light) ? dark : light;
}

/**
 * Adjust `fg`'s OKLCH lightness — monotonically darker OR lighter — until it
 * clears `target` contrast against `bg`, or the lightness rail is exhausted.
 * `direction: 'auto'` picks the side that already has headroom (darken on a
 * light bg, lighten on a dark bg). Returns the repaired hex (best effort).
 */
function ensureContrast(fg, bg, target = AA, direction = 'auto') {
  if (contrastRatio(fg, bg) >= target) return fg;

  const bgL = hexToOklch(bg).L;
  const dir = direction === 'auto' ? (bgL >= 0.5 ? 'darken' : 'lighten') : direction;
  const { C, h } = hexToOklch(fg);

  let best = fg;
  let bestRatio = contrastRatio(fg, bg);
  // March lightness in fine steps toward the high-contrast end.
  for (let i = 1; i <= 100; i++) {
    const L = dir === 'darken' ? Math.max(0, hexToOklch(fg).L - i * 0.01) : Math.min(1, hexToOklch(fg).L + i * 0.01);
    const cand = oklchToHex({ L, C, h });
    const ratio = contrastRatio(cand, bg);
    if (ratio > bestRatio) {
      best = cand;
      bestRatio = ratio;
    }
    if (ratio >= target) return cand;
    if (L === 0 || L === 1) break;
  }
  return best; // couldn't fully reach target; return the best we found
}

module.exports = {
  // hex / rgb
  normalizeHex,
  hexToRgb,
  rgbToHex,
  // WCAG
  srgbChannelToLinear,
  linearToSrgbChannel,
  relativeLuminance,
  contrastRatio,
  AA,
  AA_LARGE,
  AAA,
  // CSS color syntax
  parseCssColor,
  // OKLCH
  hexToOklab,
  oklabToLinearRgb,
  hexToOklch,
  oklchToHex,
  withLightness,
  withChroma,
  rotateHue,
  mix,
  oklabDistance,
  // repair
  pickInk,
  ensureContrast,
};
