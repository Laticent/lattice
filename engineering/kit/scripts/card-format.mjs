/**
 * The 🚦 pre-merge card's one format: the layout every writer uses and the full reader every tool uses,
 * on top of card-read.mjs (the part the merge gate inlines). No line is wider than WIDTH display
 * columns (an emoji counts as two); labels are indented 2 spaces, values 4.
 *
 * PURE: no file, process or network access.
 */
import { CARD_TITLE, cardField } from './card-read.mjs';

export { CARD_TITLE, cardField, isCardFor, newestCardOf } from './card-read.mjs';

/** The confidence levels, strongest first. */
export const LEVELS = ['VERY HIGH', 'HIGH', 'MEDIUM', 'LOW'];

/** The card's heading line. */
export const cardHeading = (pr, title) => `${CARD_TITLE}${pr}${title ? ` ${title}` : ''}`;

/** The line under the heading: the words the card asks for. */
export const CARD_REPLY = 'reply: merge | hold';

/** The widest line a card may have, in display columns. */
export const WIDTH = 38;

const WIDE =
  /[ᄀ-ᅟ⺀-〾ぁ-㏿㐀-䶿一-鿿ꀀ-꓏가-힣豈-﫿︰-﹯＀-｠￠-￦]/u;

/** Display columns of a string: emoji take two, a variation selector none. */
export function displayWidth(text) {
  let n = 0;
  for (const ch of text) {
    if (ch === '️') continue;
    n += WIDE.test(ch) || /\p{Extended_Pictographic}/u.test(ch) ? 2 : 1;
  }
  return n;
}

/** Split `word` so the head fits in `room` columns, preferring a / - _ . boundary. */
function breakWord(word, room) {
  let cut = 0;
  let used = 0;
  for (const ch of word) {
    const w = displayWidth(ch);
    if (used + w > room) break;
    used += w;
    cut += ch.length;
  }
  const head = word.slice(0, cut);
  const boundary = head.search(/[/\-_.][^/\-_.]*$/);
  if (boundary > 0) cut = boundary + 1;
  if (cut === 0) cut = Math.max(1, [...word][0].length);
  return [word.slice(0, cut), word.slice(cut)];
}

/**
 * Greedy word wrap to WIDTH. A word wider than a whole line (a path, a branch name) is broken at the
 * last / - _ . that fits, so nothing overflows the card. Returns the lines, indent included.
 */
export function wrap(text, firstIndent, restIndent) {
  const lines = [];
  let line = firstIndent;
  let empty = true;
  for (let word of String(text).trim().split(/\s+/)) {
    for (;;) {
      const candidate = empty ? line + word : `${line} ${word}`;
      if (displayWidth(candidate) <= WIDTH) {
        line = candidate;
        empty = false;
        break;
      }
      if (!empty && displayWidth(restIndent + word) <= WIDTH) {
        lines.push(line);
        line = restIndent + word;
        break;
      }
      // The word needs more than one line: fill what is left, carry the rest.
      const base = empty ? line : `${line} `;
      const room = WIDTH - displayWidth(base);
      if (!empty && room < 8) {
        lines.push(line);
        line = restIndent;
        empty = true;
        continue;
      }
      const [head, rest] = breakWord(word, room);
      lines.push(base + head);
      line = restIndent;
      empty = true;
      word = rest;
      if (!rest) break;
    }
  }
  if (!empty || !lines.length) lines.push(line);
  return lines;
}

/** The confidence value: the level, and what limits it below VERY HIGH. */
export const confidenceValue = (level, limitedBy) => {
  const top = String(level).toUpperCase();
  return top === 'VERY HIGH' || !limitedBy ? top : `${top} · limited by: ${limitedBy}`;
};

/**
 * A card laid out from sections: [{ name, fields: [[label, value], …] }]. Returns the lines (no
 * fence) and every line that breaks the format. A value may wrap to any number of lines here; a
 * writer with stricter limits checks its own.
 */
export function layoutCard({ pr, title, sections }) {
  const errors = [];
  const heading = cardHeading(pr, title);
  if (displayWidth(heading) > WIDTH) errors.push(`the heading is ${displayWidth(heading)} columns (max ${WIDTH}); shorten the title`);
  const lines = [heading, CARD_REPLY];
  for (const s of sections) {
    lines.push('', s.name.toUpperCase());
    for (const [label, value] of s.fields) {
      lines.push(`  ${label}`);
      lines.push(...wrap(String(value ?? '').trim() || 'none', '    ', '    '));
    }
  }
  return { lines, errors };
}

/**
 * A card read from a comment body: level, what limits it, pick, graded by, raise it, and whether it
 * names `head` (its first 7 characters). Null for an empty body.
 */
export function readCard(body, head) {
  if (!body) return null;
  const conf = cardField(body, 'confidence');
  const level = LEVELS.find((l) => conf.toUpperCase().startsWith(l)) || null;
  const limited = /limited by:\s*(.+)$/i.exec(conf);
  const short = String(head || '').slice(0, 7);
  return {
    level,
    limitedBy: limited ? limited[1].trim() : '',
    pick: cardField(body, 'pick').split(':')[0].trim().toUpperCase(),
    gradedBy: cardField(body, 'graded by'),
    raiseIt: cardField(body, 'raise it'),
    current: Boolean(head) && body.includes(short),
  };
}
