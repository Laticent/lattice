/**
 * THE BROWSER'S VOICE READER: one live section's tokens, read the way a library can take them.
 *
 * The other reader is the CLI's offline one (lattice.js `paletteTokenReader`), which resolves token expressions
 * against the palette text. This one asks the section's own cascade, so a per-slide `_class: dark` is already
 * applied. Both feed ./voice.js `resolveVoice` and Mermaid's theme map, and test/integration/voice-reader-parity
 * runs both on the same rendered palettes.
 *
 * Moved here from lib/plugins/mermaid/mermaid.hydrate.js (`openSectionReader`), where it was Mermaid's own; a plugin
 * no longer reads a token itself (`adapterReadsVoice`, tools/check-ownership.js). Its behavior did not change.
 *
 * THE MISS POLICY: a miss returns the EMPTY STRING, never a black sentinel. That is load-bearing: an unresolved
 * theme on a slow webview must fall through to the pass's retry budget, not paint the deck black. In ./voice.js
 * terms a read here is `resolved` or `pending`, never `missing`: only the offline reader knows a token is absent.
 *
 * Pure apart from the window it is handed; CommonJS, so it bundles into the browser runtime.
 */

/**
 * A computed see-through color, as Mermaid can read it. Chromium serializes the computed value of a
 * `color-mix(…, transparent)` (the containment washes, token system 1.0) as `color(srgb r g b / a)`, a
 * form Mermaid's color parser does not take; the PDF path's offline resolver writes the same color as
 * `rgba(R,G,B,a)` (lib/core/resolve-token-expr.js). This turns the first into the second, alpha to three
 * places as the offline resolver writes it, so both paths hand Mermaid one string.
 *
 * A channel or the alpha may be a number, a percentage, or `none` (which CSS Color 4 reads as 0). An alpha
 * that rounds to 1 at three places (>= 0.9995) is opaque and comes back as `rgb(…)`. An alpha of 0 comes back
 * as `rgba(0, 0, 0, 0)`, the exact string the reader below treats as "the probe resolved nothing", so a fully
 * transparent token falls to its miss policy instead of reaching Mermaid as an invisible color.
 * Anything else passes through unchanged.
 *
 * The HTML player's bake has a second, inline copy of this parse (lib/plugins/chart-family/shared/
 * standalone-svg.js `resolveColor`), because that function is serialized with `toString()` and cannot
 * require anything; test/unit/mermaid/srgb-to-rgba.test.js runs both on the same inputs.
 *
 * @param {string} value a computed color
 * @returns {string}
 */
function srgbToRgba(value) {
  const m = /^color\(srgb\s+([^\s/()]+)\s+([^\s/()]+)\s+([^\s/()]+)(?:\s*\/\s*([^\s/()]+))?\s*\)$/i.exec(String(value).trim());
  if (!m) return value;
  // One component: `none` is 0, `N%` is N/100, else a number. A component that is none of these is not ours.
  const unit = (x) => {
    if (/^none$/i.test(x)) return 0;
    const pct = /^([\d.e+-]+)%$/.exec(x);
    const n = pct ? Number(pct[1]) / 100 : Number(x);
    return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : NaN;
  };
  const parts = [m[1], m[2], m[3]].map(unit);
  const a = m[4] === undefined ? 1 : unit(m[4]);
  if (parts.some(Number.isNaN) || Number.isNaN(a)) return value;
  const ch = parts.map((x) => Math.round(x * 255));
  if (a >= 0.9995) return `rgb(${ch.join(', ')})`;
  if (a <= 0) return 'rgba(0, 0, 0, 0)';
  return `rgba(${ch.join(',')},${a.toFixed(3)})`;
}

/**
 * The hex literal inside `value` that the probe resolved to, as written — so a `light-dark(#C2E6C8, #304936)` token
 * hands Mermaid `#C2E6C8`, the side the CLI's offline reader picks for the same band (lattice.js `resolveTokenExpr`),
 * rather than the probe's `rgb(194, 230, 200)`. The PROBE still decides which side applies, because only the browser
 * knows the section's used scheme; this only restores the spelling. '' when no opaque 3- or 6-digit literal in the
 * value matches (color-mix() and friends keep the probe's answer).
 */
function writtenSide(value, probed) {
  for (const hex of String(value).match(/#(?:[0-9a-f]{6}|[0-9a-f]{3})\b/gi) || []) {
    const h = hex.length === 4 ? hex.slice(1).replace(/./g, (d) => d + d) : hex.slice(1);
    const rgb = `rgb(${parseInt(h.slice(0, 2), 16)}, ${parseInt(h.slice(2, 4), 16)}, ${parseInt(h.slice(4, 6), 16)})`;
    if (rgb === probed) return hex;
  }
  return '';
}

/**
 * Open a reader over one section. `read(name)` resolves a COLOR token to a flat value Mermaid accepts; `raw(name)`
 * returns a non-color token (a font stack) as written; `token(name, kind)` picks between them, the shape
 * ./voice.js `resolveVoice` calls. Close it when the walk is done: it holds a probe element in the section.
 * @param {Window} win
 * @param {Element|null} scopeEl  the section; with none, the first section (it reads empty and hits the retry budget)
 */
function openVoiceReader(win, scopeEl) {
  const document = win?.document;
  if (!document) return { read: () => '', raw: () => '', token: () => '', close() {} };
  // Marp scopes CSS custom properties to <section> elements, not :root. Reading from
  // document.documentElement always returns empty strings for theme tokens, so a
  // caller with no section to hand falls back to it only to stay defined — it reads
  // empty and hits the retry budget.
  const el = scopeEl || document.querySelector('section') || document.documentElement;
  const s = win.getComputedStyle(el);
  const raw = (name) => s.getPropertyValue('--' + name).trim();

  // Color resolver. CSS custom properties returned via getPropertyValue come back
  // as the raw token stream — so a token defined as `light-dark(#FAF7F2, #15110D)`
  // reads as that literal string, which Mermaid's color parser rejects with
  // "Unsupported color format". Setting a real `color` property to `var(--name)` on a
  // probe element forces the browser to resolve light-dark() / color-mix() / etc. to
  // a flat rgb() value, which Mermaid accepts. The probe inherits color-scheme from
  // `el`, so per-section dark contexts resolve to the dark side automatically. Falls
  // back to raw string access for non-color tokens.
  let probe = null;
  const read = (name) => {
    // A LITERAL HEX COMES BACK AS WRITTEN, which is what the CLI's offline reader returns for it
    // (lattice.js `readPaletteToken`). Probing turned `#C2E6C8` into `rgb(194, 230, 200)`, and
    // Mermaid writes a theme color into the drawing as it was handed over, so the same wedge
    // carried `fill="#C2E6C8"` from the CLI and `fill="rgb(194, 230, 200)"` from the Studio
    // (decisions/2026-10-16-player-as-library-audit.md §11.9). The computed value of a custom
    // property already has its `var()` references substituted, so a token that points at another
    // literal resolves here too. Anything else (light-dark(), color-mix()) still needs the probe.
    const literal = raw(name);
    if (/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(literal)) return literal;
    if (!probe) {
      probe = document.createElement('span');
      probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;';
      el.appendChild(probe);
    }
    probe.style.color = '';
    probe.style.color = `var(--${name})`;
    // A wash computes to `color(srgb … / a)`, which Mermaid rejects; hand it the offline path's rgba().
    const c = srgbToRgba(win.getComputedStyle(probe).color);
    if (c && c !== 'rgba(0, 0, 0, 0)') return writtenSide(literal, c) || c;
    // Probe didn't resolve — either the var is undefined or the value uses a function
    // the browser doesn't support (e.g. light-dark() on older Chromium builds). Parse
    // light-dark() manually so Mermaid never sees the raw token string.
    const rawValue = raw(name);
    const ld = /^light-dark\(\s*([^,]+?)\s*,\s*(.+?)\s*\)$/i.exec(rawValue);
    if (ld) {
      const isDark = (win.getComputedStyle(el).colorScheme || '').includes('dark');
      return isDark ? ld[2].trim() : ld[1].trim();
    }
    // A MISS RETURNS THE EMPTY STRING, never a black sentinel (see the header).
    return rawValue;
  };

  return {
    read,
    raw,
    token: (name, kind) => (kind === 'text' ? raw(name) : read(name)),
    close() {
      if (probe?.parentNode) probe.parentNode.removeChild(probe);
      probe = null;
    },
  };
}

module.exports = { openVoiceReader, srgbToRgba, writtenSide };
