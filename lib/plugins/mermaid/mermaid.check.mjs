/**
 * lib/plugins/mermaid/mermaid.check.mjs — the Mermaid plugin's `check` role (spec/LPM.md §4.8; 0.16-draft): Mermaid's own
 * verdict on one diagram, before the deck draws it. The Studio runs it over every ```mermaid fence in a deck, 3 s after
 * the deck settles, and over each draft the chat agent writes, and hands the answer to the model as measured fact
 * (docs/src/components/studio/plugin-checks.ts; engineering/decisions/2026-11-29-studio-reaches-plugins-through-the-contract.md
 * §3.3).
 *
 * THE LIBRARY IS NOT IN THE PAGE. The host hands `ctx.draw`, which sends a job to the preview's sandboxed draw frame (the
 * frame already holds Mermaid for the previews). The drawing is discarded; a refusal from the library is the diagnosis.
 *
 * THE RETURN TYPE IS THE WHOLE CONTRACT. `[]` means "checked, and it parses": a positive claim the prompt repeats to the
 * model as measured fact. `null` means "no answer": no draw frame, or a frame that stopped, timed out or could not load.
 * Collapsing those into `[]` made the app assert a verification it never performed, so a frame that cannot answer
 * gives `null`, never `[]`.
 */
import initDirective from './shared/init-directive.js';
import labelLength from './shared/label-length.js';

// CommonJS files: default import, then destructure (docs/src/plugins/vite-cjs-lib-dev.test.ts).
const { engineInitConfig } = initDirective;
const { overlongLabelText, overlongMessage } = labelLength;

/**
 * The config the check draws under: the engine's, minus the palette (the drawing is thrown away). Mermaid 12 moved its
 * own defaults (elk layout, the `neo` look, a 120-unit node floor), so a bare `{ startOnLoad, securityLevel }` checked a
 * diagram under a layout the preview and the export never draw (the red-team pass on the Mermaid 12 bump).
 */
const CHECK_CONFIG = engineInitConfig({}, { omitPalette: true });

/** A short, stable id for a diagram's text, so an unchanged diagram is the same draw job on the next check (and the host remembers its answer). */
function idFor(code) {
  let h = 2166136261;
  for (let i = 0; i < code.length; i++) h = Math.imul(h ^ code.charCodeAt(i), 16777619) >>> 0;
  return `lattice-mmd-check-${h.toString(36)}`;
}

/** What the frame says when the drawing, not the diagram, is the trouble: that says nothing about the author's text. Anchored at the start: Mermaid's own messages quote the author's text, which can hold these words. */
const NOT_A_VERDICT = /^(?:the drawing is |the frame returned |mermaid resolved without |mermaid did not load|a mermaid draw needs )/i;

/**
 * Mermaid's thrown error, reduced to the part that helps. Its parse errors look like:
 *
 *     Parse error on line 3:
 *     ...ass Order {    +id
 *     ---------------------^
 *     Expecting 'STRUCT_STOP', 'MEMBER', got 'EOF_IN_STRUCT'
 *
 * The WHERE is the first line and the WHAT is the last; the middle two are an ASCII caret diagram that survives no
 * useful reformatting into a prompt. The first line alone is a location with no diagnosis, so keep both ends and drop
 * the caret art.
 * @param {unknown} e
 * @returns {string}
 */
export function parseErrorMessage(e) {
  // UNTRUSTED. Mermaid quotes the offending source back: for a diagram whose type it can't detect, the message is
  // "No diagram type detected ... : " + the whole diagram. The Studio opens shared and AI-generated decks, so every
  // character can be attacker-chosen, and it lands in the SYSTEM turn. JSON-quoting at the callsite covers `"`, `\`
  // and `\n`; it does NOT cover U+2028/U+2029, which `JSON.stringify` leaves raw, `trim` doesn't strip, and
  // `split('\n')` doesn't split on: they broke the bullet onto its own line and let a forged header through (red team).
  // Neutralize the line terminators the JSON layer misses, here, where the untrusted text enters.
  const raw = String(/** @type {{ message?: string }} */ (e)?.message ?? String(e)).replace(/[\u2028\u2029\u0085\r]/g, ' ');
  const lines = raw.split('\n').map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return 'Failed to parse.';
  const detail = lines.find((l) => /^(Expecting|Unrecognized|Syntax error)/i.test(l));
  const head = lines[0];
  return (detail && detail !== head ? `${head} ${detail}` : head).slice(0, 240);
}

/**
 * Mermaid's verdict on one diagram.
 * @param {string} body  the fence's content
 * @param {{ draw: ((job: Record<string, unknown>) => Promise<string>) | null }} ctx  `draw` sends a job to the sandboxed
 *        draw frame under this plugin's kind; null when no frame can answer
 * @returns {Promise<{ id: string, message: string }[] | null>}
 */
export async function check(body, ctx) {
  // The preview refuses an over-long label before Mermaid sees it, because rendering one can hold the frame for many
  // seconds; the check says the same, without drawing.
  const overlong = overlongLabelText(body);
  if (overlong) return [{ id: 'mermaid/label-too-long', message: parseErrorMessage(new Error(overlongMessage(overlong))) }];
  if (!ctx?.draw) return null;
  try {
    await ctx.draw({ definition: body, svgId: idFor(body), config: CHECK_CONFIG, stage: 1200, fonts: [] });
    return [];
  } catch (e) {
    // Only the library's own refusal is a diagnosis. A frame that stopped, timed out or could not open says nothing
    // about the diagram, so there is no answer (`null`) instead of a claim the check did not earn.
    if (!(/** @type {{ drawRefused?: boolean }} */ (e)?.drawRefused) || NOT_A_VERDICT.test(String(/** @type {Error} */ (e).message))) return null;
    return [{ id: 'mermaid/parse', message: parseErrorMessage(e) }];
  }
}
