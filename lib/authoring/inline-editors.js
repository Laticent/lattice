/**
 * INLINE EDITORS — the kernels a point-and-click editor needs, in one door for the browser bundle.
 *
 * The Studio's Compose editor (docs/src/components/studio/PillEditor.tsx, SparkPanel.tsx, AvatarPanel.tsx,
 * IconPanel.tsx, and PluginKindPanel.tsx for a check) draws each pill, spark, avatar, icon and check and opens an
 * editor on it. Everything it knows about one comes from here,
 * which is the engine's own kernel, not a copy (HARD RULES #1, #7; Segno decision 20): the reader
 * that decides whether a span is a pill, the writer that changes one word of it, the vocabulary,
 * and the function that draws the same DOM the slide gets.
 *
 * Packaged by tools/build-authoring-core.js into docs/src/playground/authoring-core.generated.js.
 * Design: engineering/decisions/2026-10-13-compose-inline-notation-editors.md.
 */

const pills = require('../plugins/pills/pills.inline.js');
const { ctxFor } = require('../core/plugin-ctx.js');
const { INLINE } = require('../plugins/inline.generated.js');

/** A kind's DOM path, as the host's dispatcher draws it (the plugin is built with its ctx there). */
const rowElement = (kind) => {
  const row = INLINE.find((k) => k.name === kind);
  return (doc, text) => (row ? row.element(doc, text, null) : null);
};
const PILL_CTX = ctxFor('pills');
// From its own leaf, never lint-core.js: the Studio loads these kernels at boot as `esm/inline-editors.js`
// (tools/build-playground.js), and reaching the lint core would pull its 256 KB in with them.
const { pillIsCrowded } = require('./pill-fit.js');
const sparks = require('../plugins/sparks/sparks.inline.js');
const avatars = require('../plugins/avatars/avatars.inline.js');
const icons = require('../plugins/icons/icons.inline.js');
const checks = require('../plugins/checks/checks.inline.js').create(ctxFor('checks'));
const { compileSlot } = require('@laticent/segno/read');
// The writers live HERE, not in the plugins' own kernels: the engine bundle carries those, and the editor's writer (lib/core/segno-edit.js)
// is the Studio's alone. Putting it in avatars.inline.js put 0.5 KB too many into the engine's route budget.
const { editRecord } = require('../core/segno-edit.js');

let avatarSlot = null;
let iconSlot = null;
const avatarSlotOf = () => (avatarSlot ??= compileSlot(avatars.SPEC, 'avatars.avatar'));
const iconSlotOf = () => (iconSlot ??= compileSlot(icons.SPEC, 'icons.icon'));
let checkSlot = null;
const checkSlotOf = () => (checkSlot ??= compileSlot(checks.SPEC, 'checks.inline.check'));
// The check's full form arrives as the author wrote it, `@check{…}`; its slot reads the record after the name.
const CHECK_LEAD = '@check';
// The video plugin's record, `@video{…}` or its sigil `>{…}`. Its slot is data built from the shared media words
// (lib/core/media-display.js), so the generic panel draws its controls; the writer is `editRecord`, as for a check.
const videos = require('../plugins/video/video.inline.js');
const VIDEO_CTX = ctxFor('video');
/** Why the slide will not draw this record (the plugin's own diagnosis: an address no provider owns, two finishes), or null. */
const videoProblem = (text) => videos.diagnose(text, VIDEO_CTX) ?? null;
const VIDEO_SPEC = videos.specFor(require('../core/media-display.js'));
let videoSlot = null;
const videoSlotOf = () => (videoSlot ??= compileSlot(VIDEO_SPEC, 'video.inline.video'));
/** The span's spelling and its record `{…}`, or null when neither `@video{` nor `>{` opens it. */
const videoRecord = (text) => {
  if (typeof text !== 'string') return null;
  const lead = text.startsWith('@video{') ? '@video' : text.startsWith('>{') ? '>' : null;
  return lead ? { lead, rec: text.slice(lead.length) } : null;
};
/** Why the record's display words disagree (two finishes, two tones), or null. The address is not judged here. */
const videoDisplayProblem = (text) => {
  const v = videoRecord(text);
  const r = v ? videoSlotOf().read(v.rec) : null;
  return r?.ok ? (VIDEO_CTX.media.readRecordDisplay(r.value).problem ?? null) : null;
};
const plainValues = (v) => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x && typeof x === 'object' && 'value' in x ? x.value : x]));
const checkRecord = (text) => (typeof text === 'string' && text.startsWith(`${CHECK_LEAD}{`) ? text.slice(CHECK_LEAD.length) : null);

/** The parameters the author wrote on a span (not the ones a default or the name picked), or null when it is not read by `kind`. */
function writtenOf(kind, slot, text) {
  if (!kind.read(text)) return null;
  const r = slot().read(text);
  return r.ok ? r.value : null;
}

// An installed plugin's inline kind declares its fields as a slot spec (data, `contributes.inline.<kind>.slot`). The host
// compiles it here, once per spec object, so a kind it cannot run still reads and writes like a shipped one.
const slotCache = new WeakMap();
function slotFor(spec, name) {
  if (!spec || typeof spec !== 'object') return null;
  if (!slotCache.has(spec)) {
    let slot = null;
    try {
      slot = compileSlot(spec, name);
    } catch {
      slot = null;
    }
    slotCache.set(spec, slot);
  }
  return slotCache.get(spec);
}
const { isLiteralFromSource, INLINE_CODE_LITERAL } = require('../core/resolve-inline-code.js');
const codeRecord = require('../plugins/code/shared/record.js');
const { topLevelFrontMatterValue } = require('../core/front-matter-key.js');
const { ownsRecordSpan } = require('../core/chart-rows.js');

module.exports = {
  pill: {
    /** The span's fields, or null when it is not a pill the engine draws. */
    read: (text) => pills.resolve(text, PILL_CTX),
    /** The span with one word changed, or null (never a guess). See `editPill`. */
    edit: (text, edit) => pills.editPill(text, edit, PILL_CTX),
    /** The same DOM the slide gets. */
    element: rowElement('pill'),
    SHAPES: pills.SHAPES,
    COLORS: pills.COLORS,
    SIZES: pills.SIZES,
    /** Is this a circle or diamond whose label is too long for it? The linter's `pill-shape-crowded`. */
    crowded: pillIsCrowded,
  },
  spark: {
    /** The span's fields and its data, or null when it is not a spark the engine draws. */
    read: sparks.read,
    /** The span with the changed words replaced, or null (never a guess). See `editSpark`. */
    edit: sparks.editSpark,
    /** The same DOM the slide gets. */
    element: sparks.sparkElement,
    TYPES: sparks.TYPES,
    SERIES_TYPES: sparks.SERIES_TYPES,
    SIZES: sparks.SIZES,
    COLORS: sparks.COLORS,
    MARKERS: sparks.MARKERS,
    MAX_POINTS: sparks.MAX_POINTS,
  },
  avatar: {
    /** The span's resolved fields (every trait, written or picked by the name) and `written`: only what the author wrote. Null when it is not an avatar. */
    read: (text) => {
      const f = avatars.read(text);
      return f ? { ...f, written: writtenOf(avatars, avatarSlotOf, text) } : null;
    },
    /** The span with the changed words replaced, or null (never a guess). The writer is `editRecord` (lib/core/segno-edit.js) over the avatar slot. */
    edit: (text, changes) => (avatars.read(text) ? editRecord(text, avatarSlotOf(), avatars.SPEC, changes) : null),
    /** The same DOM the slide gets, or null until the plugin's drawings are loaded. */
    element: rowElement('avatar'),
    /** The slot's schema: each trait's words, the tile colors, sizes, shapes and frames. The panel is drawn from it. */
    SPEC: avatars.SPEC,
    TRAIT_ORDER: avatars.TRAIT_ORDER,
  },
  icon: {
    /** The span's fields and `written` (only what the author wrote), or null when it is not an icon. */
    read: (text) => {
      const f = icons.read(text);
      return f ? { ...f, written: writtenOf(icons, iconSlotOf, text) } : null;
    },
    /** The span with the changed words replaced, or null (never a guess). The writer is `editRecord` over the icon slot. */
    edit: (text, changes) => (icons.read(text) ? editRecord(text, iconSlotOf(), icons.SPEC, changes) : null),
    /** The same DOM the slide gets, or null until the plugin's drawings are loaded. */
    element: rowElement('icon'),
    SPEC: icons.SPEC,
    /** The canonical name of a name or alias, or null. */
    canonical: icons.canonical,
  },
  check: {
    /** The full form's answer and label, and `written` (only what the author wrote), or null when `@check{…}` does not read. */
    read: (text) => {
      const rec = checkRecord(text);
      const c = rec ? checks.read(rec) : null;
      if (!c || c === true) return null;
      const r = checkSlotOf().read(rec);
      return { ...c, written: r.ok ? r.value : {} };
    },
    /** The span with the answer or the label changed, or null (never a guess). The writer is `editRecord` over the check slot. */
    edit: (text, changes) => {
      const rec = checkRecord(text);
      if (!rec || !checks.read(rec)) return null;
      const out = editRecord(rec, checkSlotOf(), checks.SPEC, changes);
      return out ? `${CHECK_LEAD}${out}` : null;
    },
    /** The same DOM the slide gets: the disc alone, or the pill holding it. */
    element: (doc, text) => {
      const rec = checkRecord(text);
      return rec ? checks.checkElement(doc, rec) : null;
    },
    /** The slot's schema: the six answers (with their spoken aliases) and `label`. The panel is drawn from it. */
    SPEC: checks.SPEC,
  },
  video: {
    /** The words the author wrote on a `@video{…}` or `>{…}` span, by parameter, or null when the record does not read. */
    read: (text) => {
      const v = videoRecord(text);
      const r = v ? videoSlotOf().read(v.rec) : null;
      return r?.ok ? { written: plainValues(r.value) } : null;
    },
    /** The span with the changed words replaced, added or removed, in the author's spelling, or null (never a guess). */
    edit: (text, changes) => {
      const v = videoRecord(text);
      if (!v || !videoSlotOf().read(v.rec).ok) return null;
      const out = editRecord(v.rec, videoSlotOf(), VIDEO_SPEC, changes);
      if (!out) return null;
      const next = `${v.lead}${out}`;
      // The slot reads each word alone; the plugin also checks the display words agree (one finish, one tone). A write
      // that would make them disagree is refused, never written. A new address is written even when no provider owns it:
      // the panel says why the slide will not draw it, and the author can fix it there.
      return videoDisplayProblem(next) && !videoDisplayProblem(text) ? null : next;
    },
    /** Why the slide will not draw this record, in the plugin's words, or null when it draws. */
    problem: videoProblem,
    /**
     * The figure the slide draws for this record, as the plugin's own markup (`figureHtml`), or null when it does not draw.
     * `resolve` turns the author's `poster=` into a URL the caller can show; without one the poster is the stand-in, as on a
     * slide whose poster does not resolve. The caller sanitizes it before it reaches a document (HARD RULE #22).
     */
    figureHtml: (text, resolve) => {
      const v = videoRecord(text);
      const f = v ? videos.read(v.rec, 0, false, VIDEO_CTX) : null;
      return f ? videos.figureHtml(f, typeof resolve === 'function' ? { resolve } : {}, VIDEO_CTX) : null;
    },
    /** The slot's schema: the address, title, description and poster, then the shared media words. The panel is drawn from it. */
    SPEC: VIDEO_SPEC,
  },
  /**
   * A fence's `@code{…}` record (the code plugin's reader, lib/plugins/code/shared/record.js), for the
   * Compose code-block options (docs/src/components/studio/code-record-editor.tsx). Its writer,
   * record-edit.js, is the panel's own load (esm/code-record.js), so this bundle does not carry it.
   */
  code: {
    /** A record's fields, with what it could not read. Never throws. */
    read: (text) => codeRecord.readBody(codeRecord.recordBody(text) ?? '{}'),
    /** The deck's `code:` default, from the front matter body. */
    deckDefaults: (frontMatter) => codeRecord.deckDefaultsFromValue(topLevelFrontMatterValue(frontMatter, 'code')),
    INDENTS: codeRecord.INDENTS,
  },
  /**
   * A record read and written through a slot spec the caller holds: an installed plugin's inline kind. `text` is the
   * record, `{…}`, without the `@kind` lead. Both return null for a spec that does not compile or a record that does not read.
   */
  record: {
    /** The words the author wrote, by parameter, as plain values. */
    read: (spec, name, text) => {
      const slot = slotFor(spec, name);
      const r = slot ? slot.read(text) : null;
      return r?.ok ? plainValues(r.value) : null;
    },
    /** The record with the changed words replaced, added or removed, or null (never a guess). See `editRecord`. */
    edit: (spec, name, text, changes) => {
      const slot = slotFor(spec, name);
      return slot ? editRecord(text, slot, spec, changes) : null;
    },
  },
  /** Does this deck's front matter turn the inline grammar off (`inline-code: literal`)? */
  isLiteralFromSource,
  /** The class a slide carries when it does (`<!-- _class: inline-code-literal -->`). */
  INLINE_CODE_LITERAL,
  /** Is this span a chart row's data record, which the chart reads and the pill pass leaves alone? */
  ownsChartRecord: ownsRecordSpan,
};
