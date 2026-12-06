/**
 * lib/core/meta-comment.mjs
 *
 * THE ONE SPELLING A WRITER EMITS: `<!-- @meta{cards-grid, footer="Q3"} -->` (owner, 2026-11-22: "let's just keep
 * @meta only", amending D5 of engineering/decisions/2026-10-17-meta-record.md). Every Lattice writer that puts slide
 * settings into a deck (the Studio's structured edit, Compose, the component skeletons, the gallery generators, the
 * Studio templates, the AI prompts) builds its comment here, so none of them writes `<!-- _class: … -->` or the bare
 * `<!-- {…} -->` again.
 *
 * A `class` value is written the way `lattice migrate meta` writes it (lib/authoring/meta-migrate.mjs):
 * its FIRST word, when it names a catalog component and no word repeats, becomes the layout, written as the bare word
 * (`@meta{cards-grid, class=dark}`, the short form of `layout=cards-grid`, LFM §2.3), and the rest stays `class=`. Only
 * the first word, because the door composes typed words first: `_class: cards-grid dark` and `@meta{cards-grid, class=dark}` render the
 * same `<section class>` in the same order.
 *
 * Pure, fs-free, ESM; shipped to the browser (the Studio), so it imports only small kernels.
 */

import { LAYOUT_NAMES } from './layout-names.mjs';
import { recordValue } from './meta-internal.mjs';

export { LAYOUT_NAMES };

/** `value` with no comment terminator left in it (`-->`, `--!>`): a run of dashes right before `>` or `!>` becomes one
 * dash. One linear pass, no regex: a long run of dashes costs what its length costs. */
export function noCommentEnd(value) {
  const out = [];
  for (const ch of String(value)) {
    if (ch === '>') {
      const bang = out.at(-1) === '!' ? out.pop() : '';
      let dashes = 0;
      while (out.at(-1) === '-') {
        out.pop();
        dashes++;
      }
      if (dashes) out.push('-');
      if (bang) out.push(bang);
    }
    out.push(ch);
  }
  return out.join('');
}

const kebab = (s) => String(s).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);

/** A value on one line: Segno reads a record value to the line's end, so line breaks fold to single spaces. Linear. */
const oneLine = (v) =>
  noCommentEnd(String(v))
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
    .join(' ');

/**
 * The record items for a class string: `cards-grid dark` → `cards-grid, class=dark`; `dark cards-grid` →
 * `class="dark cards-grid"`.
 * @param {string} value
 * @returns {string[]}
 */
export function classFields(value) {
  const words = String(value ?? '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  if (LAYOUT_NAMES.has(words[0]) && new Set(words).size === words.length) {
    const rest = words.slice(1).join(' ');
    return [words[0], ...(rest ? [`class=${recordValue(rest)}`] : [])];
  }
  return [`class=${recordValue(words.join(' '))}`];
}

/**
 * The record text (`{…}`, no comment) for an ordered set of settings.
 *   · `class` is typed (see the module header);
 *   · a camelCase directive key is kebab-cased (`backgroundColor` → `background-color`);
 *   · `true` writes a bare flag (`build`), `false`/`null`/`undefined`/'' writes nothing;
 *   · `{ carry: true }` adds the `carry` flag (the value runs on to later slides, as a `<!-- key: v -->` comment did).
 * @param {Record<string, string|number|boolean|null|undefined> | Array<[string, any]>} fields
 * @param {{carry?: boolean}} [opts]
 * @returns {string}
 */
export function metaRecord(fields, { carry = false } = {}) {
  const entries = Array.isArray(fields) ? fields : Object.entries(fields ?? {});
  const items = [];
  for (const [key, v] of entries) {
    if (v === false || v == null || v === '') continue;
    const name = kebab(key);
    if (name === 'class') items.push(...classFields(v));
    else if (v === true) items.push(name);
    else items.push(`${name}=${recordValue(oneLine(v))}`);
  }
  if (carry) items.push('carry');
  return `{${items.join(', ')}}`;
}

/**
 * The whole comment: `<!-- @meta{…} -->`, or '' when there is nothing to set.
 * @param {Parameters<typeof metaRecord>[0]} fields
 * @param {{carry?: boolean}} [opts]
 * @returns {string}
 */
export function metaComment(fields, opts) {
  const rec = metaRecord(fields, opts);
  // A value never ends the comment early: `-->` and `--!>` fold to `->` / `-!>` in `oneLine`, as the structured edit does
  // (the door reports an escaped `--\>` as unsafe and drops the field, so escaping is not an option here).
  return rec === '{}' ? '' : `<!-- @meta${rec} -->`;
}

/** Shorthand for the commonest writer: a slide's layout (`metaClass('cards-grid dark')`). */
export const metaClass = (value) => metaComment({ class: value });

export default { classFields, LAYOUT_NAMES, metaClass, metaComment, metaRecord };
