/**
 * lib/authoring/notes-migrate.mjs
 *
 * THE NOTES MIGRATION: every note a deck wrote the old way, rewritten as one of the four notes
 * (engineering/decisions/2026-11-20-four-notes.md), so the deck shows, speaks and exports what it did before:
 *
 *   <!-- say: … -->                          →  <!-- @say{…} -->
 *   <!-- caption: … --> (retired 2026-09-28)  →  <!-- @note{caption: …} -->   (it was the speaker note since)
 *   <!-- describe: … --> (any case)          →  <!-- @alt{…} -->
 *   <!-- reader: … -->                       →  <!-- @handout{…} -->
 *   <!-- note: … --> (the Studio's form)     →  <!-- @note{…} -->
 *   <!-- a plain comment -->                 →  <!-- @note{a plain comment} -->   (it WAS the speaker note)
 *   a record's note=/say=/describe=/reader=  →  the record without it, then the note's own comment
 *   front-matter `say:` map entry N          →  <!-- @say{…} --> at the end of slide N, unless the slide has its own
 *
 * What it never touches: a directive, a record's other fields, a tooling pragma or marker, a comment already written
 * `@name{…}`, and anything in a code fence or an inline code span (a deck documenting the old syntax keeps it).
 *
 * Pure and fs-free (HARD RULE #7), so the linter's fix (`plain-comment-notes`) and the Studio run it as the CLI does.
 * The CLI is lib/cli/migrate-notes.mjs.
 */

import { RETIRED_NOTE_FIELDS, recordParts, recordTailBlocks } from '../core/meta-door.mjs';
import { encodeCommentText } from '../core/meta-internal.mjs';
import retiredDeckKeys from './retired-deck-keys.js';

const { isRetiredDirectiveComment } = retiredDeckKeys;

// NO import of the parser (lib/core/slide-boundaries.mjs), notes-core or note-grammar: the caller passes all three in
// one `kit` (`makeNotesKit` builds it). The lint core loads this file on demand (lint-core `loadFixDriver`), and it
// already holds those modules; a static import here would make the bundler cut them out of the lint core into chunks
// both share, which cost the Studio's `lintCoreGz` budget about what the lazy load saved (measured on PR 3351).

// The old keys, each with its note. `describe:` and `caption:` were read in any case; the rest lowercase only.
const OLD_KEY = /^(say|reader|note)\s*:\s*([\s\S]*)$/;
const OLD_KEY_ANY_CASE = /^(describe|caption)\s*:\s*([\s\S]*)$/i;
// `caption:` was retired on 2026-09-28, after which the engine read it as a plain comment, which was then the speaker
// note. So it migrates to `@note`, what it was: making it `@say` would publish a line the author may have kept private.
const NOTE_FOR_KEY = { say: 'say', caption: 'note', describe: 'alt', reader: 'handout', note: 'note' };

/** Does a converted note read like the author's own rather than a presenter note: a TODO-style tag, or a
 *  commented-out draft (a heading, a list or a fence on a line of its own)? */
function looksPrivate(text) {
  const t = String(text);
  return /^(?:TODO|FIXME|XXX|HACK|NB)\b/i.test(t) || /^(?:#{1,6} |[-*] |\d+\. |```)/m.test(t);
}

/** The note an OLD comment body was, as `{name, text}`, or null when the old engine did not read it as a note. */
function oldNote(body, { grammar: { noteShape, NOTE_NAMES }, notesCore }) {
  const t = String(body).trim();
  // Anything already written as one of the four notes, or a near miss of one (`@Say{…}`, an unclosed brace), is the new
  // grammar: lint names a near miss, and wrapping it in `@note{…}` would silently make it a speaker note. An `@word{…}`
  // whose word is NO note name (`@john{…}`) cannot be the new grammar: before 2026-11-20 it was a plain speaker note, so
  // it becomes `@note{…}`, as every plain comment does (the red team on PR 3351).
  const shape = t ? noteShape(t) : null;
  if (!t || (shape && !(shape.kind === 'unknown' && !NOTE_NAMES.includes(shape.name.toLowerCase())))) return null;
  const key = OLD_KEY.exec(t) || OLD_KEY_ANY_CASE.exec(t);
  // A `caption:` keeps its whole text, key included, because that is the speaker note the engine showed.
  if (key) return { name: NOTE_FOR_KEY[key[1].toLowerCase()], text: key[1].toLowerCase() === 'caption' ? t : key[2].trim() };
  // Before 2026-11-20 every comment the engine did not consume was the speaker note: exactly the comments
  // `--strip-notes` now treats as private (not a directive, a record, a pragma or a marker).
  // An old `paginate` comment is a setting `pagination-comment-retired` fixes, not a note.
  return notesCore.isPrivateComment(body) && !isRetiredDirectiveComment(body) ? { name: 'note', text: t } : null;
}

/**
 * A record body without its retired note fields, and those notes in order: `{body, notes}`, or null when it holds none.
 * The record keeps every other field as the author wrote it; a record left with nothing is `{}`'s caller's to drop.
 */
function splitRecord(body) {
  const parts = recordParts(body);
  if (!parts) return null;
  const notes = [];
  const items = [];
  for (const it of parts.items) {
    if (it.name !== null && Object.hasOwn(RETIRED_NOTE_FIELDS, it.name)) notes.push({ name: RETIRED_NOTE_FIELDS[it.name], text: String(it.value ?? '').trim() });
    else items.push(it.text);
  }
  const { lines, blocks } = recordTailBlocks(parts.tail);
  const drop = new Set();
  for (const b of blocks) {
    if (!Object.hasOwn(RETIRED_NOTE_FIELDS, b.key)) continue;
    for (let i = b.from; i < b.to; i++) drop.add(i);
    const head = lines[b.from].replace(/^[a-z][a-z0-9-]*[ \t]*:[ \t]?/, '');
    const text = head.trim() === '|' ? lines.slice(b.from + 1, b.to).map((l) => l.replace(/^ {2}/, '')).join('\n').trim() : head.trim();
    notes.push({ name: RETIRED_NOTE_FIELDS[b.key], text });
  }
  if (!notes.length) return null;
  const tail = lines.filter((_, i) => !drop.has(i)).join('\n').trimEnd();
  const empty = !items.length && !tail.trim();
  return { body: empty ? null : `${parts.lead}{${items.join(', ')}}${tail}`, notes };
}

/** A flat `say:` front-matter map, slide number → text (the parser the engine used until 2026-11-20). A `captions:` map
 *  is not moved: the engine has ignored it since 2026-09-28, so moving it would start speaking lines that are silent
 *  today. It stays as written, and lint reports it. */
function sayMap(frontMatter) {
  const lines = frontMatter.split('\n');
  const out = new Map();
  let at = -1;
  for (let i = 0; i < lines.length; i++) if (/^say[ \t]*:[ \t]*$/.test(lines[i])) at = i;
  if (at < 0) return out;
  for (let i = at + 1; i < lines.length && /^[ \t]+\S/.test(lines[i]); i++) {
    const m = /^[ \t]+(\d+)[ \t]*:(.*)$/.exec(lines[i]);
    if (!m) continue;
    let text = m[2].trim();
    if (/^[|>][+-]?\d*$/.test(text) || !text) continue;
    // Unquoted as the engine's reader did (lib/core/resolve-narration.mjs `unquote` until 2026-11-20): a double-quoted
    // value decodes `\"` and `\\`, a single-quoted one is taken as written.
    if (text.length >= 2 && text[0] === '"' && text[text.length - 1] === '"') text = text.slice(1, -1).replace(/\\(["\\])/g, '$1');
    else if (text.length >= 2 && text[0] === "'" && text[text.length - 1] === "'") text = text.slice(1, -1);
    out.set(Number(m[1]), text);
  }
  return out;
}

/** Each slide of `source` with only the last of the `@say` comments in `made`, when it holds more than one. */
function oneSayPerSlide(source, made, kept, kit) {
  const { notesCore } = kit;
  if (made.size < 2) return source;
  const fm = kit.frontMatterBlockOf(source) || '';
  const body = source.slice(fm.length);
  const lines = body.split('\n');
  const { lines: cuts, leadingEmpty } = kit.slideBoundaries(body);
  const bounds = [-1, ...cuts, lines.length];
  const out = [];
  let slide = leadingEmpty ? 0 : 1;
  for (let k = 0; k + 1 < bounds.length; k++) {
    const from = bounds[k] + 1;
    const to = bounds[k + 1];
    let text = lines.slice(from, to).join('\n');
    let says = 0;
    notesCore.rewriteComments(text, (body) => {
      if (made.has(`<!--${body}-->`)) says++;
      return false;
    });
    if (says > 1) {
      let seen = 0;
      text = notesCore.rewriteComments(text, (body) => made.has(`<!--${body}-->`) && ++seen < says);
      kept.push({ slide, why: `${says} say lines; the engine spoke only the last, so the others were removed` });
    }
    out.push(text);
    if (k + 1 < bounds.length - 1) out.push(lines[to]);
    if (!(k === 0 && leadingEmpty)) slide++;
  }
  return fm + out.join('\n');
}

/** The front matter without its top-level `say:` block (a `captions:` block is kept: see `sayMap`). */
function withoutSayMap(frontMatter) {
  const lines = frontMatter.split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    if (/^say[ \t]*:[ \t]*$/.test(lines[i])) {
      while (i + 1 < lines.length && /^[ \t]+\S/.test(lines[i + 1])) i++;
      continue;
    }
    out.push(lines[i]);
  }
  const fm = out.join('\n');
  // A front matter that held only the map is gone with it: an empty `---`/`---` pair reads as two slide breaks.
  return /^\uFEFF?---[ \t]*\n---[ \t]*\n?$/.test(fm) ? '' : fm;
}

/**
 * Rewrite every old-form note in `source` as one of the four notes.
 * @param {string} source  LF source
 * @param {ReturnType<typeof makeNotesKit>} kit  the parser, notes-core and note-grammar (see the note at the imports)
 * @returns {{source: string, converted: number, moved: number, kept: Array<{slide: number, why: string}>, review: string[]}}
 *   `converted`: comments and record fields rewritten; `moved`: front-matter `say:` entries placed on their slide;
 *   `kept`: say lines left out (a map entry, or an earlier say line on a slide that held several), with why;
 *   `review`: the first line of each converted note that reads like a TODO or a commented-out draft.
 */
export function migrateNotesSource(source, kit) {
  if (typeof kit?.slideBoundaries !== 'function' || !kit.notesCore || !kit.grammar) throw new TypeError('migrateNotesSource: pass makeNotesKit(…) as `kit`');
  const { notesCore, grammar: { noteShape, readNote, writeNote } } = kit;
  const src = String(source ?? '');
  let converted = 0;
  // Converted plain comments that read like the author's own (a TODO, a FIXME, a commented-out draft): output-preserving
  // still makes them speaker notes, which is what they were, but each is named so the author can decide (the inversion
  // on PR 3351: a migrated TODO otherwise looks deliberate).
  const review = [];
  // Every `@say` comment this run writes from an old form, so step 1b can tell them from a slide's own new ones.
  const madeSay = new Set();
  const made = new Set();
  const note = (name, text) => {
    const c = writeNote(name, text);
    if (name === 'say') madeSay.add(c);
    made.add(c);
    return c;
  };
  // 1. Comments and records, in place. A record that held notes becomes the record (when anything is left) and then
  //    each note's own comment on the lines after it.
  let out = notesCore.rewriteComments(src, (body) => {
    const rec = splitRecord(body);
    if (rec) {
      converted += rec.notes.length;
      const comments = rec.notes.filter((n) => n.text).map((n) => note(n.name, n.text));
      const lead = rec.body === null ? [] : [`<!--${encodeCommentText(rec.body)}${rec.body.includes('\n') ? '\n' : ' '}-->`];
      return [...lead, ...comments].join('\n') || true;
    }
    const n = oldNote(body, kit);
    if (!n) return false;
    converted++;
    if (n.name === 'note' && (looksPrivate(n.text) || noteShape(n.text))) review.push(n.text.split('\n')[0].slice(0, 80));
    return newNote(n, kit, note);
  });
  const kept = [];
  // 1a. A deck this run migrated that ALSO holds a public note it did not write (`@say{…}`, `@alt{…}`, `@handout{…}`):
  //     before 2026-11-20 that comment was a plain speaker note, so it is now public text the deck did not publish
  //     before. It stays as written (the migration must not rewrite the new grammar, or a second run would change it
  //     again), and each is named for the author (the red team on PR 3351).
  if (converted) {
    notesCore.rewriteComments(out, (body) => {
      const n = readNote(body);
      if (n && n.name !== 'note' && !made.has(`<!--${body}-->`)) review.push(`already @${n.name}, a speaker note before: ${n.text.split('\n')[0].slice(0, 60)}`);
      return false;
    });
  }
  // 1b. ONE say line per slide, as the engine spoke it. Before 2026-11-20 a slide's say lines did not add up: the LAST
  //     one replaced the slide's narration. Several `@say` now join, so a slide that held more than one old say line
  //     keeps only its last, and the run says which slide lost the others.
  out = oneSayPerSlide(out, madeSay, kept, kit);
  // 2. The front-matter `say:` map: each entry onto its slide, unless the slide already speaks a line of its own (which
  //    won before), then the map out of the front matter.
  const map = moveSayMap(out, kit);
  out = map.source;
  kept.push(...map.kept);
  return { source: out, converted, moved: map.moved, kept, review };
}

/** The new comment for an old note `n` (`oldNote`'s answer): written by `write`, or `true` (remove it) when it is empty. */
function newNote(n, kit, write = kit.grammar.writeNote) {
  return n.text ? write(n.name, kit.notesCore.decodeNoteText(n.text)) : true;
}

/**
 * ONE old-form note comment, rewritten as step 1 rewrites it: `comment` is exactly one `<!--…-->`; the answer is its
 * new text (`''` when the old note was empty), or null when it is not an old note. Lint's `note-key-retired` quick fix
 * applies it, so a single finding changes its own comment and nothing else in the deck.
 */
export function migrateNoteComment(comment, kit) {
  const out = kit.notesCore.rewriteComments(String(comment), (body) => {
    const n = oldNote(body, kit);
    return n ? newNote(n, kit) : false;
  });
  return out === comment ? null : out;
}

/**
 * Step 2 on its own: each entry of the front-matter `say:` map onto its slide as `@say`, unless the slide already
 * speaks a line of its own (which won before), then the map out of the front matter. `{source, moved, kept}`; lint's
 * `note-key-retired` quick fix on the map applies it.
 */
export function moveSayMap(source, kit) {
  let out = String(source ?? '');
  const kept = [];
  const { grammar: { writeNote } } = kit;
  const fm = kit.frontMatterBlockOf(out);
  const map = fm ? sayMap(fm) : new Map();
  let moved = 0;
  if (map.size) {
    const body = out.slice(fm.length);
    const lines = body.split('\n');
    const { lines: cuts, leadingEmpty } = kit.slideBoundaries(body);
    const bounds = [-1, ...cuts, lines.length];
    const slides = [];
    for (let k = 0; k + 1 < bounds.length; k++) slides.push([bounds[k] + 1, bounds[k + 1]]);
    if (leadingEmpty) slides.shift();
    const inserts = [];
    for (const [n, text] of map) {
      const range = slides[n - 1];
      if (!range) {
        kept.push({ slide: n, why: `the deck has ${slides.length} slides` });
        continue;
      }
      const slideText = lines.slice(range[0], range[1]).join('\n');
      // A slide that speaks its own line wins over the map: a `@say` note, or an old `say:` comment not yet rewritten
      // (lint's quick fix moves the map before or after that comment's own fix, never with it).
      if (/<!--\s*(?:@say\{|say\s*:)/.test(slideText)) {
        kept.push({ slide: n, why: 'the slide speaks its own line, which won over the map' });
        continue;
      }
      let at = range[1];
      while (at > range[0] && !lines[at - 1].trim()) at--;
      inserts.push([at, writeNote('say', text)]);
      moved++;
    }
    for (const [at, line] of inserts.sort((a, b) => b[0] - a[0])) lines.splice(at, 0, '', line);
    const rest = withoutSayMap(fm);
    out = rest + (rest ? lines.join('\n') : lines.join('\n').replace(/^\n+/, ''));
  }
  return { source: out, moved, kept };
}

/**
 * The reverse of `migrateNotesSource`: the four notes written back in the 1.x forms the engine read before 2026-11-20,
 * so reverting the four notes costs one command per deck (`lattice migrate notes --back`), not a hand edit of every
 * note. `@note{…}` becomes a plain comment (or `note: …` where the old engine would have read the plain form as
 * something else), `@say{…}` a `say:` line, `@alt{…}` a `describe:` line and `@handout{…}` a `reader:` line. The old
 * engine spoke only a slide's LAST `say:` line, where several `@say` notes join, so each slide's `@say` notes become one
 * `say:` line, in place of the first.
 *
 * Output-preserving under the old engine except where 2.0 and 1.x cannot agree, and each of those is named in
 * `review`: a plain comment (1.x showed it as a speaker note), an `@word{…}` that is no note, and a near miss
 * (`@Say{…}`). The revert drill on PR 3351 renders every repo deck both ways and compares (the decision note, §6).
 *
 * @param {string} source  LF source
 * @param {ReturnType<typeof makeNotesKit>} kit
 * @returns {{source: string, converted: number, review: string[]}}
 */
export function unmigrateNotesSource(source, kit) {
  if (typeof kit?.slideBoundaries !== 'function' || !kit.notesCore || !kit.grammar) throw new TypeError('unmigrateNotesSource: pass makeNotesKit(…) as `kit`');
  const { notesCore, grammar: { noteShape, readNote } } = kit;
  const src = String(source ?? '');
  let converted = 0;
  const review = [];
  // One comment in the 1.x form for `key` (null: the speaker note), checked against the forward classifier, which knows
  // how the old engine read every comment. A speaker note is written plain where it reads back as itself; where the old
  // engine would read the plain form as a directive or a record (`color: red is the point`), 1.x has no exact form, so
  // it gets the `Note:` label the Marp bridge uses (`notesToMarp`) and is named for review. The revert drill on PR 3351
  // showed that `note: …` would print its prefix in 1.x, so it is never written.
  const read = (c) => oldNote(c.slice(4, -3), kit);
  const oldComment = (key, text) => {
    if (!key) {
      const plain = `<!-- ${encodeCommentText(text)} -->`;
      const back = read(plain);
      if (back?.name === 'note' && notesCore.decodeNoteText(back.text) === text) return plain;
      review.push(`prints with a "Note:" label in 1.x, which would read it as a directive: ${text.split('\n')[0].slice(0, 60)}`);
      return `<!-- Note: ${encodeCommentText(text)} -->`;
    }
    const keyed = `<!-- ${key}: ${encodeCommentText(text)} -->`;
    const back = read(keyed);
    if (!back || notesCore.decodeNoteText(back.text) !== text) review.push(`does not read back exactly as a ${key}: line: ${text.split('\n')[0].slice(0, 60)}`);
    return keyed;
  };
  const OLD_KEY_FOR = { say: 'say', alt: 'describe', handout: 'reader' };
  const fm = kit.frontMatterBlockOf(src) || '';
  const body = src.slice(fm.length);
  const lines = body.split('\n');
  const { lines: cuts } = kit.slideBoundaries(body);
  const bounds = [-1, ...cuts, lines.length];
  const out = [];
  for (let k = 0; k + 1 < bounds.length; k++) {
    let text = lines.slice(bounds[k] + 1, bounds[k + 1]).join('\n');
    const says = [];
    notesCore.rewriteComments(text, (b) => {
      const n = readNote(b);
      if (n?.name === 'say' && n.text) says.push(n.text);
      return false;
    });
    let sayWritten = false;
    text = notesCore.rewriteComments(text, (b) => {
      const n = readNote(b);
      if (!n) {
        const shape = noteShape(b);
        if (shape) review.push(`not a note in 2.0, a speaker note in 1.x: <!--${b.split('\n')[0].slice(0, 60)}`);
        else if (notesCore.isPrivateComment(b) && !isRetiredDirectiveComment(b)) review.push(`a plain comment, a speaker note in 1.x: <!--${b.split('\n')[0].slice(0, 60)}`);
        return false;
      }
      converted++;
      if (!n.text) return true;
      if (n.name === 'note') return oldComment(null, n.text);
      if (n.name !== 'say') return oldComment(OLD_KEY_FOR[n.name], n.text);
      if (sayWritten) return true;
      sayWritten = true;
      return oldComment('say', says.join(' '));
    });
    out.push(text);
    if (k + 1 < bounds.length - 1) out.push(lines[bounds[k + 1]]);
  }
  return { source: fm + out.join('\n'), converted, review };
}

/**
 * The modules the migration reads, as one argument: the slide-boundary reader (lib/core/slide-boundaries.mjs, its
 * `slideBoundaries` and `frontMatterBlockOf`), notes-core and note-grammar. Each caller passes the copies it already
 * holds (the lint core its own; the CLI and the tests a plain import).
 * @param {{slideBoundaries: Function, frontMatterBlockOf: Function}} boundaries
 * @param {object} notesCore  lib/authoring/notes-core.js
 * @param {object} grammar  lib/core/note-grammar.mjs
 */
export function makeNotesKit(boundaries, notesCore, grammar) {
  return { slideBoundaries: boundaries.slideBoundaries, frontMatterBlockOf: boundaries.frontMatterBlockOf, notesCore, grammar };
}
