/**
 * The 🚦 pre-merge card's one format: the reader the merge gate needs, and the base of card-format.mjs
 * (the full reader and the layout). The merge gate inlines only this file.
 *
 * The format: inside a code fence, the heading line `🚦 Pre-merge — #<pr> <title>`, then `reply: merge
 * | hold`, then sections. A section is an upper-case name. Under it, each field is its label on its
 * own line, indented 2 spaces, with the value on the lines below, indented 4 or more spaces. The
 * confidence value reads `<LEVEL>` or `<LEVEL> · limited by: <why>`; a ceiling below VERY HIGH is three
 * fields, `ceiling why`, `ceiling takes` and `ceiling who`.
 *
 * PURE: no file, process or network access. Only the caller decides which comments to read.
 */

/** The start of a card's heading line, up to the PR number. */
export const CARD_TITLE = '🚦 Pre-merge — #';

/** Whether a comment body is the 🚦 card for #pr. */
export const isCardFor = (body, pr) => new RegExp(`${CARD_TITLE}${pr}\\b`).test(body || '');

/** The living relay comment's marker: a comment that STARTS with it is the session's handoff record. */
const LIVING = '<!-- relay-handoff -->';

/**
 * The newest 🚦 card for #pr among comments in posting order, or undefined. The living relay comment
 * quotes a 🚦 heading and is edited at every checkpoint, so it is never a card.
 */
export function newestCardOf(comments, pr) {
  const cards = (comments || []).filter((c) => !String(c.body || '').startsWith(LIVING) && isCardFor(c.body, pr));
  return cards[cards.length - 1];
}

/** The value lines under a card label such as `confidence` or `graded by`, joined; '' when absent. */
export function cardField(body, name) {
  const lines = String(body).split('\n');
  const i = lines.findIndex((l) => l.trim().toLowerCase() === name);
  if (i < 0) return '';
  const out = [];
  for (const l of lines.slice(i + 1)) {
    if (!/^\s{4,}\S/.test(l)) break;
    out.push(l.trim());
  }
  return out.join(' ');
}
