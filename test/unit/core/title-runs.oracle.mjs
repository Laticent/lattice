/**
 * test/unit/core/title-runs.oracle.mjs — THE ORACLE for lib/core/title-runs.mjs: a title's runs read off Segno's inline
 * pass (`@laticent/segno-languages/markdown`, markdown-it token for token), with the same reading rules as the kernel:
 * bold dropped, em/s/code kept, u/sup/sub/mark from raw HTML, any other tag a space, a link's words, an image's alt text
 * plain, a pipe outside code a space, whitespace collapsed. Tests only: the kernel never imports Segno's InlineParser
 * (engineering/decisions/2026-12-20-title-text-and-runs.md §2).
 */

import { F_EMPTY, I_AUX, I_FLAGS, I_FROM, I_KIND, I_TO, IKIND, InlineParser, ISTRIDE, isEscapable, L_CHILD, LSTRIDE } from '@laticent/segno-languages/markdown';

const parser = new InlineParser({ namedEntity: () => false, strikethrough: true });
const ORDER = ['em', 's', 'code', 'u', 'sup', 'sub', 'mark'];
const TAGS = new Set(['u', 'sup', 'sub', 'mark']);

function walk(tp, out, marks, alt) {
  const { tape, src, length } = tp;
  for (let i = 0; i < length; i++) {
    const a = i * ISTRIDE;
    const k = tape[a + I_KIND];
    const from = tape[a + I_FROM];
    const to = tape[a + I_TO];
    const push = (t, extra) => out.push({ t, m: alt ? [] : extra ? [...marks, extra] : [...marks] });
    if (k === IKIND.text) {
      if (!(tape[a + I_FLAGS] & F_EMPTY)) push(src.slice(from, to));
    } else if (k === IKIND.text_special) {
      // An escape of an escapable character is that character; any other escape keeps its backslash (markdown-it).
      const esc = tape[a + I_AUX] === 0 && to - from === 2 && isEscapable(src.charCodeAt(from + 1));
      push(esc ? src.slice(from + 1, to) : src.slice(from, to));
    }
    else if (k === IKIND.softbreak || k === IKIND.hardbreak) push(' ');
    else if (k === IKIND.code_inline) {
      const n = tape[a + I_AUX];
      push(src.slice(from + n, to - n).replace(/\n/g, ' ').replace(/^ (.+) $/, '$1'), 'code');
    } else if (k === IKIND.em_open) marks.push('em');
    else if (k === IKIND.em_close) marks.splice(marks.lastIndexOf('em'), 1);
    else if (k === IKIND.s_open) marks.push('s');
    else if (k === IKIND.s_close) marks.splice(marks.lastIndexOf('s'), 1);
    else if (k === IKIND.html_inline) {
      const m = /^<(\/?)([a-zA-Z][a-zA-Z0-9-]*)/.exec(src.slice(from, to));
      const tag = m?.[2].toLowerCase();
      if (m && TAGS.has(tag)) {
        if (m[1]) {
          const j = marks.lastIndexOf(tag);
          if (j >= 0) marks.splice(j, 1);
        } else marks.push(tag);
      } else push(' ');
    } else if (k === IKIND.image) {
      const child = tp.children[tp.links[tape[a + I_AUX] * LSTRIDE + L_CHILD]];
      if (child) walk(child, out, [...marks], true);
    }
  }
}

/** Segno's runs for `s`, in the kernel's shape. */
export function segnoRuns(s) {
  const raw = [];
  walk(parser.parse(String(s).replace(/[\uE000\uE001]/g, '')), raw, [], false);
  const out = [];
  let space = true;
  for (const r of raw) {
    const m = ORDER.filter((x) => r.m.includes(x));
    const code = m.includes('code');
    let piece = '';
    for (const c of r.t) {
      if ((c === '|' && !code) || /\s/.test(c)) {
        if (!space) piece += ' ';
        space = true;
      } else {
        piece += c;
        space = false;
      }
    }
    if (!piece) continue;
    const last = out[out.length - 1];
    if (last && last.m.join() === m.join()) last.t += piece;
    else out.push({ t: piece, m });
  }
  if (out.length) {
    const last = out[out.length - 1];
    if (last.t.endsWith(' ')) last.t = last.t.slice(0, -1);
    if (!last.t) out.pop();
  }
  return out.map(({ t, m }) => (m.length ? { t, m } : { t }));
}
