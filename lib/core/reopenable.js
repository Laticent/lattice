/**
 * A RE-OPENABLE export: the deck's `.feybon` project rides INSIDE an exported PDF or
 * PowerPoint, so the person it was sent to can open it in the Studio and edit it.
 *
 * ONE KERNEL, TWO CALLERS (HARD RULE #1). The Studio's "Re-openable in Feybon" switch
 * (docs/src/components/studio/embedded-source.ts) and the CLI's `--reopenable` flag
 * (feybon.js) both build the payload and place it with the functions below, so
 * a deck exported by either tool imports through the Studio's one reader
 * (deck-import.ts → readFeybonFile). Before this module the payload shape and the part
 * names lived in the Studio alone, and the same deck was re-openable or not depending on
 * which tool exported it (engineering/decisions/2026-10-05-reopenable-exports.md §6).
 *
 * THE ONE RULE (2026-06-16-feybon-export-format.md §3a): carry the source, never scrape the
 * render. The payload is a whole `.feybon` zip, the same bytes "Feybon project" downloads.
 *
 * WHERE IT GOES:
 *   · PDF  — an embedded file named `deck.feybon`, tagged `/AFRelationship /Source`. Every
 *     desktop viewer lists it in its attachments pane, so a reader can see what they got.
 *   · PPTX — a package part at `feybon/deck.feybon`, reached by a package relationship of
 *     our own type. OPC consumers ignore relationship types they do not know.
 *
 * THE LIBRARIES ARE PASSED IN, not required here. The Studio bundles its own pdf-lib and
 * JSZip (docs/node_modules) and the CLI uses the root install. A `require` in this file would
 * resolve the root copy from inside the Studio bundle and ship a second one beside it.
 *
 * This module does not decide WHAT goes in the payload. Comments never ride in a PDF or
 * PPTX (the callers pass an empty list), and the CLI scrubs speaker notes and `say:` lines
 * under `--strip-notes` / `--strip-say` before it calls here.
 *
 * Pure and fs-free. The untrusted READ half (caps, extraction, the photo index) is
 * lib/packages/feybon-read.mjs, which the Studio's import and the CLI's `.feybon` input both
 * call. It sits one layer up because it reads through the package layer's capped zip reader.
 * The manifest check (`parseFeybonManifest`) is here, beside the manifest it checks.
 */

/** The attachment's file name in a PDF, and the payload format either way. */
const EMBED_FILENAME = 'deck.feybon';
const EMBED_MIME = 'application/vnd.feybon+zip';
/** Where the payload lives inside a `.pptx` package. */
const PPTX_EMBED_PART = 'feybon/deck.feybon';
/** Our package-relationship type. A URI is all OPC asks for; nothing fetches it. */
const PPTX_EMBED_REL = 'https://github.com/Laticent/feybon/relationships/deck-source';
const PPTX_MIME = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';

// ── The `.feybon` project zip ────────────────────────────────────────────────

/** The manifest envelope version. Bump on a breaking shape change; the reader refuses newer. */
const FEYBON_VERSION = 1;
const FEYBON_DECK_FILE = 'deck.md';
const FEYBON_MANIFEST_FILE = 'manifest.json';
const FEYBON_PACKAGES_DIR = 'packages/';
/** The index of the photos a `.feybon` carries; the bytes sit beside it as `media/<file>`. The same
 *  names a workspace backup uses, so one reader (`workspace-media.ts` `restoreMedia`) opens both. */
const FEYBON_MEDIA_INDEX = 'media.json';

/**
 * The manifest object for a deck. Pure: `now` (ms epoch) is injected, never read here.
 * @returns {{format: 'feybon', version: number, title: string, engine: 'feybon', generatedAt: number, comments: unknown[]}}
 */
function buildFeybonManifest(title, comments, now = 0) {
  return {
    format: 'feybon',
    version: FEYBON_VERSION,
    title: String(title || 'Untitled deck'),
    engine: 'feybon',
    generatedAt: now,
    comments: Array.isArray(comments) ? comments : [],
  };
}

/** A deck title from an untrusted manifest is clamped, as the `.md` import's titles are: no multi-MB titles in the index. */
const MAX_TITLE_LEN = 120;

/**
 * Parse and check a manifest from untrusted JSON text (a shared file). Throws on a shape that
 * is not a Feybon manifest, or a newer major version this build cannot read. `comments` is
 * returned as it is: the Studio re-checks each through its store's guard. Pure, so it
 * unit-tests without a zip.
 * @param {string} json
 * @returns {{format: 'feybon', version: number, title: string, engine: 'feybon', generatedAt: number, comments: unknown[]}}
 */
function parseFeybonManifest(json) {
  let m;
  try {
    m = JSON.parse(json);
  } catch {
    throw new Error('Not a Feybon file — the manifest is unreadable.');
  }
  if (!m || typeof m !== 'object' || m.format !== 'feybon') {
    throw new Error('Not a Feybon file — missing the Feybon manifest.');
  }
  if (typeof m.version !== 'number' || !Number.isInteger(m.version) || m.version < 1) {
    throw new Error('Not a Feybon file — the manifest version is invalid.');
  }
  if (m.version > FEYBON_VERSION) {
    throw new Error(`This .feybon file needs a newer Feybon (format v${m.version}).`);
  }
  // Clamp the untrusted title to the index's expectations (length + no newlines).
  const title = typeof m.title === 'string' ? m.title.replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE_LEN) : '';
  return {
    format: 'feybon',
    version: m.version,
    title: title || 'Untitled deck',
    engine: 'feybon',
    generatedAt: typeof m.generatedAt === 'number' ? m.generatedAt : 0,
    comments: Array.isArray(m.comments) ? m.comments : [],
  };
}

/**
 * Assemble a `.feybon` zip: `deck.md` (the source, byte for byte) + `manifest.json` + the user
 * packages the deck uses as `packages/<type>/<name>/<file>` folders
 * (2026-09-23-portable-packages.md §4).
 *
 * `date` stamps every entry. JSZip otherwise stamps the wall clock, so two CLI runs of one deck
 * would differ in the payload's bytes. A zip date cannot be earlier than 1980, so an earlier
 * instant (the CLI's pinned 1970 epoch) is clamped to 1980-01-01.
 *
 * @param {typeof import('jszip')} JSZip
 * @param {{source: string, title: string, comments?: unknown[], now?: number,
 *          packages?: ReadonlyArray<{type: string, name: string, files: Record<string, string|Uint8Array>}>,
 *          media?: {index: string, files: Record<string, Uint8Array>},
 *          date?: Date}} deck
 * @returns {Promise<Uint8Array>}
 *
 * `media` is the photos the deck names: `index` is the text of `media.json` and `files` maps each
 * `media/<file>` path to its bytes. Studio writes it (a photo lives in the author's browser, so a
 * file without it shows the recipient a stand-in); the CLI has no Library and passes none. A photo is
 * already compressed, so its entry is STORED and not deflated a second time.
 */
async function buildFeybonZip(JSZip, { source, title, comments = [], now = 0, packages = [], media, date }) {
  const zip = new JSZip();
  const opts = date ? { date: new Date(Math.max(date.getTime(), DOS_EPOCH_MS)) } : {};
  zip.file(FEYBON_DECK_FILE, source, opts);
  zip.file(FEYBON_MANIFEST_FILE, `${JSON.stringify(buildFeybonManifest(title, comments, now), null, 2)}\n`, opts);
  for (const p of packages) {
    // Sorted: a package read from disk lists its files in directory order, which differs between
    // filesystems, and the payload's bytes must not.
    for (const [f, data] of Object.entries(p.files).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) zip.file(`${FEYBON_PACKAGES_DIR}${p.type}/${p.name}/${f}`, data, { ...opts, createFolders: false });
  }
  if (media) {
    zip.file(FEYBON_MEDIA_INDEX, media.index, opts);
    for (const [f, data] of Object.entries(media.files).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) zip.file(f, data, { ...opts, compression: 'STORE', createFolders: false });
  }
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

/** 1980-01-01T00:00:00Z, the earliest instant a zip's DOS date field can hold. */
const DOS_EPOCH_MS = Date.UTC(1980, 0, 1);

// ── PDF ───────────────────────────────────────────────────────────────────────

/**
 * Attach the `.feybon` payload to a finished PDF. Metadata the export already wrote (title,
 * producer, keywords) is left as it was. `beforeSave(doc)` runs on the loaded document just
 * before it is written: the CLI pins its dates there (lib/core/pdf-timestamps.js), because a
 * date inside an object stream is invisible to the byte pin.
 *
 * @param {typeof import('pdf-lib')} pdfLib
 * @param {Uint8Array} pdf
 * @param {Uint8Array} feybon
 * @param {{beforeSave?: (doc: import('pdf-lib').PDFDocument) => void}} [opts]
 * @returns {Promise<Uint8Array>}
 */
async function embedInPdfBytes(pdfLib, pdf, feybon, { beforeSave } = {}) {
  const doc = await pdfLib.PDFDocument.load(pdf, { updateMetadata: false });
  await doc.attach(feybon, EMBED_FILENAME, {
    mimeType: EMBED_MIME,
    description: 'Feybon deck source — open this PDF in Feybon Studio to edit the deck',
    afRelationship: pdfLib.AFRelationship.Source,
  });
  if (beforeSave) beforeSave(doc);
  return doc.save({ useObjectStreams: true });
}

// ── PPTX ──────────────────────────────────────────────────────────────────────

/**
 * Add the payload part, its content type and the package relationship to a `.pptx`. Every
 * other part keeps its bytes: the repack STOREs every part, so only
 * `[Content_Types].xml` and `_rels/.rels` change and one part is added. Idempotent: a second
 * call adds no second content type or relationship.
 *
 * @param {typeof import('jszip')} JSZip
 * @param {Uint8Array} pptx
 * @param {Uint8Array} feybon
 * @param {{date?: Date}} [opts]  stamps the added part (see `buildFeybonZip`).
 * @returns {Promise<Uint8Array>}
 */
async function embedInPptxBytes(JSZip, pptx, feybon, { date } = {}) {
  const zip = await JSZip.loadAsync(pptx);
  // STORE: the payload is a zip already, so deflating it again buys nothing. No folder entry:
  // OPC packages hold parts, not directories, and a strict reader flags a `feybon/` entry
  // (JSZip adds one by default).
  const stamp = date ? { date: new Date(Math.max(date.getTime(), DOS_EPOCH_MS)) } : {};
  zip.file(PPTX_EMBED_PART, feybon, { compression: 'STORE', createFolders: false, ...stamp });
  const typesEntry = zip.file('[Content_Types].xml');
  const relsEntry = zip.file('_rels/.rels');
  const types = typesEntry && (await typesEntry.async('string'));
  const rels = relsEntry && (await relsEntry.async('string'));
  if (!types || !rels) throw new Error('The PowerPoint file is missing its package parts.');
  // Each edit must LAND: a writer that closes the root differently (a prefix, a space) would
  // leave the part with no content type, and PowerPoint offers to "repair" that. Failing the
  // export loudly beats shipping a file that opens with a warning.
  const edit = (xml, close, add) => {
    const at = xml.lastIndexOf(close);
    if (at < 0) throw new Error('The PowerPoint file has a package layout this version cannot extend.');
    return xml.slice(0, at) + add + xml.slice(at);
  };
  // An edited part keeps the date the exporter gave it, so `date` is the only clock here.
  const keep = (entry) => ({ date: entry.date });
  if (!/Extension="feybon"/i.test(types)) {
    zip.file('[Content_Types].xml', edit(types, '</Types>', `<Default Extension="feybon" ContentType="${EMBED_MIME}"/>`), keep(typesEntry));
  }
  // An earlier version wrote this relationship under the repository's earlier name. Drop every deck-source
  // relationship whose type is not exactly ours, whatever its host, so a re-embedded file carries exactly one.
  // A scan by indexOf, not a global regex: a pattern over every `<Relationship` start backtracks polynomially.
  const foreign = (type) => type !== PPTX_EMBED_REL && type.endsWith('/relationships/deck-source');
  const dropForeign = (xml) => {
    let out = '';
    let i = 0;
    for (;;) {
      const at = xml.indexOf('<Relationship', i);
      const end = at < 0 ? -1 : xml.indexOf('>', at);
      if (end < 0) return out + xml.slice(i);
      let stop = end + 1;
      if (xml[end - 1] !== '/' && xml.startsWith('</Relationship>', stop)) stop += '</Relationship>'.length;
      const type = /\bType="([^"]*)"/.exec(xml.slice(at, end))?.[1] ?? '';
      out += xml.slice(i, at) + (foreign(type) ? '' : xml.slice(at, stop));
      i = stop;
    }
  };
  let next = dropForeign(rels);
  // Compare each relationship's Type EXACTLY, as a Set of whole values. A substring test would
  // also match the URI inside some other attribute or a longer type, and skip the one we need.
  const attrs = (name) => new Set([...next.matchAll(new RegExp(`\\b${name}="([^"]*)"`, 'g'))].map((m) => m[1]));
  if (!attrs('Type').has(PPTX_EMBED_REL)) {
    const ids = attrs('Id');
    let n = 1;
    while (ids.has(`rIdFeybon${n}`)) n++;
    next = edit(next, '</Relationships>', `<Relationship Id="rIdFeybon${n}" Type="${PPTX_EMBED_REL}" Target="${PPTX_EMBED_PART}"/>`);
  }
  if (next !== rels) zip.file('_rels/.rels', next, keep(relsEntry));
  // STORE (DEFLATE here recompressed all ~66 parts of a 10-slide deck, measured in #2532).
  // Calco deflates the XML before this runs, so a re-openable .pptx stores that XML again:
  // a few hundred KB, for the speed above.
  return zip.generateAsync({ type: 'uint8array', compression: 'STORE', mimeType: PPTX_MIME });
}

module.exports = {
  EMBED_FILENAME,
  EMBED_MIME,
  PPTX_EMBED_PART,
  PPTX_EMBED_REL,
  PPTX_MIME,
  FEYBON_VERSION,
  FEYBON_DECK_FILE,
  FEYBON_MANIFEST_FILE,
  FEYBON_PACKAGES_DIR,
  FEYBON_MEDIA_INDEX,
  buildFeybonManifest,
  parseFeybonManifest,
  buildFeybonZip,
  embedInPdfBytes,
  embedInPptxBytes,
};
