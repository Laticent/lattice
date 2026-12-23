/**
 * chart-form-state.js — whether the chart form kernel is placing the drawing in progress, and its canvas.
 *
 * A file of its own because the phone path (./chart-phone.js, called from chart-family.dispatch.js) sets it and every
 * kind reads it, while the kernel itself (./chart-form.js) carries the text measurer and its glyph table: a kind that
 * only asks whether the kernel is running should not pull in the table. Pure, no requires.
 */

// The canvas's width in drawing units on a phone page: the family's 320, so every kind's own constants (a bar's
// widest column, a marker's radius) keep the meaning they have on a landscape slide.
const FORM_W = 320;

let active = null;

/** Run `fn` with the kernel active on a canvas of `box` drawing units. */
function withForm(box, fn) {
  const prev = active;
  active = { box: { w: box.w, h: box.h } };
  try { return fn(); } finally { active = prev; }
}

/** The canvas a kind on the kernel draws in, in drawing units, or null when the kernel is not running. */
const formBox = () => (active ? { ...active.box } : null);
/** Whether the drawing in progress is placed by the kernel. */
const formActive = () => !!active;

// The body face the chart's text paints in, for the text measurer (./text-measure.js): a row of its width table,
// 'clean' (Outfit) by default, 'inter' (Inter) and 'hand' (Shantell Sans). Chart text reads `--font-body`; the host's
// design voice resolves that token to a family (`ctx.voice.face.body`, lib/palette/voice.js), and `rowOfFamily` picks the
// row measured from that face. Set by shared/chart-phone.js around a phone-page drawing.
let body = 'clean';

/** The width table's row for each face it was measured from (tools/measure-text-advances.js). */
const ROW_OF_FAMILY = Object.freeze({ Outfit: 'clean', Inter: 'inter', 'Shantell Sans': 'hand' });

/**
 * The width-table row for a family. A family the table was not measured from bills as the default face, which is what
 * every face but the measured ones did before; test/unit/plugins/text-measure-faces.test.js fails when a type set
 * names a body face with no row, so a new face is measured rather than guessed.
 */
const rowOfFamily = (family) => ROW_OF_FAMILY[family] || 'clean';

/** Run `fn` with the chart's body face set to `face`. */
function withBodyFace(face, fn) {
  const prev = body;
  body = face;
  try { return fn(); } finally { body = prev; }
}

/** The body face the drawing in progress paints its text in. */
const bodyFace = () => body;

module.exports = { FORM_W, withForm, formBox, formActive, withBodyFace, bodyFace, rowOfFamily, ROW_OF_FAMILY };
