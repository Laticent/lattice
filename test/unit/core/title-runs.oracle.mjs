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

/** The marks an open or close tag pushes or pops (u, sup, sub, mark); any other tag reads as a space. */
function htmlToken(ctx, raw) {
  const m = /^<(\/?)([a-zA-Z][a-zA-Z0-9-]*)/.exec(raw);
  const tag = m?.[2].toLowerCase();
  if (!m || !TAGS.has(tag)) return ctx.push(' ');
  if (!m[1]) return ctx.marks.push(tag);
  const j = ctx.marks.lastIndexOf(tag);
  if (j >= 0) ctx.marks.splice(j, 1);
}

/** What each inline token kind does to the runs being read: push text, or open or close a mark. */
const ON = {
  [IKIND.text]: (ctx, a) => !(ctx.tape[a + I_FLAGS] & F_EMPTY) && ctx.push(ctx.slice(a)),
  // An escape of an escapable character is that character; any other escape keeps its backslash (markdown-it).
  [IKIND.text_special]: (ctx, a) => {
    const { from, to } = ctx.range(a);
    const esc = ctx.tape[a + I_AUX] === 0 && to - from === 2 && isEscapable(ctx.src.charCodeAt(from + 1));
    ctx.push(esc ? ctx.src.slice(from + 1, to) : ctx.src.slice(from, to));
  },
  [IKIND.softbreak]: (ctx) => ctx.push(' '),
  [IKIND.hardbreak]: (ctx) => ctx.push(' '),
  [IKIND.code_inline]: (ctx, a) => {
    const n = ctx.tape[a + I_AUX];
    const { from, to } = ctx.range(a);
    ctx.push(ctx.src.slice(from + n, to - n).replace(/\n/g, ' ').replace(/^ (.+) $/, '$1'), 'code');
  },
  [IKIND.em_open]: (ctx) => ctx.marks.push('em'),
  [IKIND.em_close]: (ctx) => ctx.marks.splice(ctx.marks.lastIndexOf('em'), 1),
  [IKIND.s_open]: (ctx) => ctx.marks.push('s'),
  [IKIND.s_close]: (ctx) => ctx.marks.splice(ctx.marks.lastIndexOf('s'), 1),
  [IKIND.html_inline]: (ctx, a) => htmlToken(ctx, ctx.slice(a)),
  [IKIND.image]: (ctx, a) => {
    const child = ctx.tp.children[ctx.tp.links[ctx.tape[a + I_AUX] * LSTRIDE + L_CHILD]];
    if (child) walk(child, ctx.out, [...ctx.marks], true);
  },
};

function walk(tp, out, marks, alt) {
  const ctx = {
    tp,
    tape: tp.tape,
    src: tp.src,
    out,
    marks,
    range: (a) => ({ from: tp.tape[a + I_FROM], to: tp.tape[a + I_TO] }),
    slice: (a) => tp.src.slice(tp.tape[a + I_FROM], tp.tape[a + I_TO]),
    push: (t, extra) => out.push({ t, m: alt ? [] : extra ? [...marks, extra] : [...marks] }),
  };
  for (let i = 0; i < tp.length; i++) ON[tp.tape[i * ISTRIDE + I_KIND]]?.(ctx, i * ISTRIDE);
}

/** Segno's runs for `s`, in the kernel's shape. */
export function segnoRuns(s) {
  const raw = [];
  // markdown-it normalizes line endings before it parses; Segno's inline pass reads what it is given.
  walk(parser.parse(String(s).replace(/[\uE000\uE001]/g, '').replace(/\r\n?/g, '\n')), raw, [], false);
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

/** Whether Segno pairs a strong (`bold`) or a strikethrough (`strike`) anywhere in `s`, an image's alt text included:
 *  the oracle for `titleForms(s).bold` and `.strike`, which the `title-marks` lint reads. */
export function segnoPairs(s) {
  const seen = { bold: false, strike: false };
  const scan = (tp) => {
    for (let i = 0; i < tp.length; i++) {
      const a = i * ISTRIDE;
      const kind = tp.tape[a + I_KIND];
      if (kind === IKIND.strong_open) seen.bold = true;
      if (kind === IKIND.s_open) seen.strike = true;
      if (kind === IKIND.image) {
        const child = tp.children[tp.links[tp.tape[a + I_AUX] * LSTRIDE + L_CHILD]];
        if (child) scan(child);
      }
    }
  };
  scan(parser.parse(String(s).replace(/[\uE000\uE001]/g, '').replace(/\r\n?/g, '\n')));
  return seen;
}
