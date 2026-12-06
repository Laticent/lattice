/**
 * Style needs, the Markdown half: a guess at a deck's tokens from its source, kept apart from `style-needs-scan.mjs` so a host
 * can load it lazily (the Playground loads it only for `&predict=source`, an opt-in experiment, and the eager bundle never carries
 * it). The shape matches `scanDocument`, so `neededModules` accepts either. A slide record is read by the door's own reader
 * (lib/core/meta-door.mjs `readRecord`), which only this lazy module carries.
 */

import { STUDIO_ASSETS } from '../plugins/assets.generated.mjs';
import { STUDIO_TYPED } from '../plugins/studio.generated.mjs';
import fenceRefs from './fence-refs.generated.js';
import { readRecord } from './meta-door.mjs';

// What a typed rule's trigger predicts (spec/LPM.md §3.5): the classes its plugin's output carries (its `assets.marks`)
// and, for MathML output, the `<math>` element. From the plugins' tables, so this file names none of them.
const TYPED_HINTS = STUDIO_TYPED.map((r) => ({
  triggers: r.triggers,
  marks: STUDIO_ASSETS.filter((x) => x.plugin === r.plugin).flatMap((x) => x.marks),
  tags: r.output === 'mathml' ? ['math'] : [],
}));

// The fences a browser draws (the registry's table): each marks its block with its own name as a class and draws an <svg>.
const DRAWN_FENCES = new Set(fenceRefs.DRAWN.map((d) => d.fence));

/**
 * A GUESS at the tokens the engine's HTML will carry, read from the Markdown source alone, so a host can ask for the
 * style modules before the first render instead of after it. Line-based, never one regex over the whole text (a
 * pathological source must not cost seconds). It reads what an author writes: `class:` directives, front matter, raw
 * HTML classes, and the element each Markdown construct becomes. It cannot know what the engine's transforms add, so
 * the result is a HINT: a module it misses is found by the scan of the real HTML afterward (a second render), and a
 * module it over-asks for costs bytes only. Pure.
 *
 * @param {string} md
 * @returns {{c:Set<string>, a:Set<string>, t:Set<string>, i:Set<string>, s:string}}
 */
function scanMarkdown(md) {
  const c = new Set();
  const a = new Set();
  const t = new Set(['article', 'section', 'div', 'p', 'span', 'h1', 'h2', 'strong', 'em']);
  const i = new Set();
  const words = (text) => {
    let rest = String(text);
    for (const end of ['-->', '--!>']) {
      const k = rest.indexOf(end);
      if (k >= 0) rest = rest.slice(0, k);
    }
    for (const w of rest.split(/[\s,]+/)) {
      const k = w.replace(/^["']+|["']+$/g, '').toLowerCase();
      if (k && /^[a-z0-9_-]+$/.test(k)) c.add(k);
    }
  };
  const lines = String(md ?? '').split('\n');
  let inFence = false;
  let front = lines[0] && lines[0].trim() === '---';
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n];
    if (line.length > 4000) continue;
    const trim = line.trim();
    if (front) {
      if (n > 0 && trim === '---') front = false;
      else if (n > 0) {
        const m = /^([A-Za-z_-]+)\s*:\s*(.*)$/.exec(trim);
        if (m) {
          const key = m[1].toLowerCase();
          const val = m[2].replace(/^["']|["']$/g, '').toLowerCase();
          if (key === 'class') words(val);
          else if (key === 'finish' && val && val !== 'none') (c.add('finish'), c.add(`finish-${val}`));
          else if ((key === 'mode' || key === 'color-mode') && val === 'dark') c.add('dark');
        }
      }
      continue;
    }
    if (trim.startsWith('```') || trim.startsWith('~~~')) {
      inFence = !inFence;
      if (inFence) {
        const lang = trim.slice(3).trim().split(/\s+/)[0].toLowerCase();
        t.add('pre');
        t.add('code');
        if (lang) c.add(`language-${lang}`);
        if (DRAWN_FENCES.has(lang)) (c.add(lang), t.add('svg'));
      }
      continue;
    }
    if (inFence) continue;
    const dir = /<!--\s*_?class\s*:\s*(.*)$/i.exec(line);
    if (dir) words(dir[1]);
    // A slide record (`<!-- @meta{layout=cards, finish=ledger} -->`): the door's own reader gives the class words the
    // engine applies (`cards finish finish-ledger`). A record that wraps onto later lines does not read from one line, so
    // its values are taken as words, field names riding along: an over-ask costs bytes only, the cheap direction.
    const open = line.indexOf('<!--');
    const rest = open >= 0 ? line.slice(open + 4).trimStart() : '';
    if (rest.startsWith('@meta{') || rest.startsWith('{')) {
      const close = rest.indexOf('-->');
      const rec = close >= 0 ? readRecord(rest.slice(0, close)) : null;
      words(rec?.ok ? (rec.d.class ?? '') : rest.replace(/[{}=]/g, ' '));
    }
    if (line.includes('<') && line.includes('class=')) {
      const m = /class\s*=\s*("([^"]*)"|'([^']*)')/gi;
      for (let r = m.exec(line); r; r = m.exec(line)) words(r[2] ?? r[3] ?? '');
    }
    if (/^#{1,6}\s/.test(trim)) t.add(`h${trim.indexOf(' ')}`);
    else if (/^([-*+]|\d+[.)])\s/.test(trim)) (t.add('ul'), t.add('ol'), t.add('li'));
    else if (/^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?$/.test(trim)) for (const x of ['table', 'thead', 'tbody', 'tr', 'th', 'td']) t.add(x);
    else if (trim.startsWith('>')) (t.add('blockquote'), t.add('p'));
    if (trim.includes('![')) (t.add('img'), t.add('figure'));
    if (trim.includes('](')) t.add('a');
    if (trim.includes('`')) t.add('code');
    for (const h of TYPED_HINTS) {
      if (!h.triggers.some((ch) => trim.includes(ch))) continue;
      for (const m of h.marks) c.add(m);
      for (const tag of h.tags) t.add(tag);
    }
  }
  return { c, a, t, i, s: String(md ?? '').toLowerCase() };
}

export { scanMarkdown };
