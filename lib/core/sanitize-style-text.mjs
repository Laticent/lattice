/**
 * lib/core/sanitize-style-text.mjs — the ES module door to the stylesheet sanitizer (HARD RULE #22).
 *
 * The sanitizer is lib/core/sanitize-style-text.js, which is CommonJS so that it has one load path
 * (its header says why). This door only re-exports it, so the ES modules that import
 * `sanitizeStyleText` by name keep working: a bundler will not resolve a named import off a CommonJS
 * file, and a default import of one is the shape every bundler and Node share.
 */
import styleText from './sanitize-style-text.js';

export const { sanitizeStyleText } = styleText;
export default sanitizeStyleText;
