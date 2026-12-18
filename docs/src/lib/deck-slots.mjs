/**
 * docs/src/lib/deck-slots.mjs
 *
 * THE SLOT EDITOR under Lattice's Lente writer (./lente-write.mjs) and the Studio's one eager editor write
 * (components/studio/deck-ops.ts `replaceSlide`). Its own module so the Studio's startup JavaScript, which needs only
 * `deckEdit`, never pulls in Lente's planner: a bundler places a module shared by an eager and a lazy importer in a chunk
 * the eager one loads, with every export either of them uses.
 *
 * TOUCH ONLY WHAT YOU CHANGE (engineering/decisions/2026-10-27-slide-structure-strip.md §8; moved here from the Studio's
 * deck-ops.ts). The deck is read as SLOTS, one per written slide, from the Doc's own units: each slot keeps its own
 * leading and trailing blank lines, and each separator its own text (`---`, `***`, a trailing space). A primitive
 * changes only the CONTENT of the slots it involves, so every other byte of the deck comes back as it was: the editor
 * sees a small edit rather than a whole replace, a Live peer's typing elsewhere survives the rebase, and an author's
 * `***` stays `***`.
 *
 * A SLOT'S BODY IS ITS CONTENT FROM ITS FIRST LINE'S INDENT. The spine's red team found deck-ops trimmed a replaced
 * slide's leading indent (an indented first line is a code block, so the slide changed meaning) and dropped it on a
 * move. Here the indent travels with the body, and a body an op writes keeps it; only blank lines at either edge and
 * the whitespace after the last character go, because the slot's own `lead` and `trail` own those.
 */

import { frontMatterBlockMatch } from '../../../lib/core/front-matter-block.mjs';

/**
 * @typedef {{ lead: string, body: string, trail: string, touched?: boolean, sealed?: boolean }} Slot
 *   `lead`: the slot's leading LINE BREAKS (whitespace up to the last line end before its content); `body`: from the
 *   first line's indent to the last non-space character; `trail`: everything after. `touched`: an op wrote its body;
 *   `sealed`: an op put it before a separator it did not sit before.
 * @typedef {{ head: string, pre: string, slots: Slot[], seps: string[] }} Deck
 * @typedef {{ from: number, end: number }} Span
 */

/** The canonical slide separator, split three ways for a deck with nothing of its own to copy. */
const MID = { lead: '\n', trail: '\n\n', sep: '---\n' };
/** A trail holding a blank line: the only whitespace that keeps a separator a separator after any content. */
const BLANK = /\n[ \t]*\r?\n/;

/** @param {Slot} s */
const filled = (s) => s.body.trim() !== '';

/**
 * Read `text` as front matter, slots and the separators between them, byte for byte.
 * @param {string} text @param {readonly Span[]} units
 * @returns {Deck}
 */
function read(text, units) {
  const head = frontMatterBlockMatch(text)?.[0] ?? '';
  const pre = text.slice(head.length, units[0]?.from ?? text.length);
  const slots = units.map((u) => {
    const raw = text.slice(u.from, u.end);
    const lead = raw.length - raw.trimStart().length;
    const cut = raw.lastIndexOf('\n', lead - 1) + 1;
    const end = raw.trimEnd().length;
    return { lead: raw.slice(0, cut), body: raw.slice(cut, Math.max(cut, end)), trail: raw.slice(Math.max(cut, end)) };
  });
  const seps = units.slice(1).map((u, k) => text.slice(units[k].end, u.from));
  return { head, pre, slots, seps };
}

/** @param {Deck} d */
function style(d) {
  // From slots with content, whose whitespace is real spacing (a blank slide's slot is not a model).
  const lead = d.slots.find((s, k) => k > 0 && filled(s) && s.lead.includes('\n'))?.lead ?? MID.lead;
  const trail = d.slots.find((s, k) => k < d.seps.length && filled(s) && BLANK.test(s.trail))?.trail ?? MID.trail;
  return { lead, trail, sep: d.seps[0] ?? MID.sep };
}

/** @param {Deck} d */
function write(d) {
  const st = style(d);
  // A deck with no front matter must not START with a separator line: `---` at the top of a file opens front matter,
  // and the deck would vanish into it. A blank first slide with no whitespace of its own keeps one line ahead.
  const first = d.slots[0];
  if (!d.head && !d.pre && first && !filled(first) && !first.lead && d.seps.length) first.lead = '\n';
  // Front matter with no final line end would fuse its closing `---` to the first slide: the break goes in `pre`, after
  // the block, so the settings bytes stay as they were.
  const pre = d.head && !d.head.endsWith('\n') && !d.pre && d.slots.some(filled) ? '\n' : d.pre;
  let out = d.head + pre;
  d.slots.forEach((s, k) => {
    // Content an op wrote into a slot must sit on its own lines and end in a BLANK line before the next separator:
    // `---` straight under a paragraph is a heading underline, which would merge two slides, and a blank slide's slot
    // has no line break at all. Untouched slots are written exactly as read.
    if ((s.touched || s.sealed) && k < d.seps.length && !BLANK.test(s.trail)) s.trail = st.trail;
    // A lead is added only where the content would otherwise share the separator's line: under a separator that already
    // ends its line, the author's spacing stays (an edit to one slide changes no other byte).
    if (s.touched && filled(s) && k > 0 && !s.lead.includes('\n') && !d.seps[k - 1]?.endsWith('\n')) s.lead = st.lead;
    out += s.lead + s.body + s.trail + (k < d.seps.length ? d.seps[k] : '');
  });
  return out;
}

/**
 * A body as a slot holds it: blank lines at either edge, and whitespace after the last character, dropped; the first
 * line's indent kept.
 * @param {string} body
 */
export function bodyOf(body) {
  return String(body ?? '')
    .replace(/^(?:[ \t]*\r?\n)+/, '')
    .trimEnd();
}

/**
 * Put a new slot holding `body` at position `at` (0…n), wiring separators and the deck's edge whitespace.
 * @param {Deck} d @param {number} at @param {string} body
 */
function insertAt(d, at, body) {
  const st = style(d);
  const n = d.slots.length;
  if (!n) {
    d.slots.push({ lead: '', body, trail: '', touched: true });
    return;
  }
  /** @type {Slot} */
  const fresh = { lead: st.lead, body, trail: st.trail, touched: true };
  if (at >= n) {
    // A new LAST slot takes the deck's ending whitespace; the old last becomes a middle slot.
    const last = d.slots[n - 1];
    fresh.trail = last.trail;
    last.trail = st.trail;
    last.sealed = true;
    d.slots.push(fresh);
    d.seps.push(st.sep);
  } else if (at <= 0) {
    // A new FIRST slot takes the deck's opening whitespace; the old first becomes a middle slot.
    const first = d.slots[0];
    fresh.lead = first.lead;
    first.lead = st.lead;
    d.slots.unshift(fresh);
    d.seps.unshift(st.sep);
  } else {
    d.slots.splice(at, 0, fresh);
    d.seps.splice(at, 0, st.sep);
  }
}

/**
 * An edit session over one deck text and its units (Lente's `DocEdit`).
 * @param {{ text: string, units: readonly Span[] }} prev
 * @returns {import('@laticent/lente').DocEdit}
 */
export function deckEdit(prev) {
  const d = read(prev.text, prev.units);
  return {
    insert: (at, body) => insertAt(d, at, bodyOf(body)),
    copy: (from, at) => insertAt(d, at, d.slots[from].body),
    remove(at) {
      const n = d.slots.length;
      if (at === n - 1) {
        // The new last slot takes the deck's ending whitespace.
        d.slots[at - 1].trail = d.slots[at].trail;
        d.seps.pop();
      } else if (at === 0) {
        // The new first slot takes the deck's opening whitespace.
        d.slots[1].lead = d.slots[0].lead;
        d.seps.shift();
      } else d.seps.splice(at, 1);
      d.slots.splice(at, 1);
    },
    move(from, to) {
      // Only the bodies of the slots between `from` and `to` change places; every slot keeps its own whitespace and
      // separator.
      const bodies = d.slots.map((s) => s.body);
      const [b] = bodies.splice(from, 1);
      bodies.splice(to, 0, b);
      d.slots.forEach((s, k) => {
        if (s.body !== bodies[k]) s.touched = true;
        s.body = bodies[k];
      });
    },
    replace(at, body) {
      d.slots[at].body = bodyOf(body);
      d.slots[at].touched = true;
    },
    text: () => write(d),
  };
}

