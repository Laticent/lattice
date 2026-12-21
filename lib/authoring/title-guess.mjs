/**
 * lib/authoring/title-guess.mjs
 *
 * THE TITLE GUESS for a slide or a pane (engineering/decisions/2026-12-11-lente-deck-state-machine.md §3.4): the eyebrow,
 * else the layout's own label, else the opening words cut to six, and, as the last step, the component and where it sits.
 * Deterministic and model-free, so `lattice lint` prints the same guess the Studio prefills. lib/authoring/slide-titles.js
 * (the `title-missing` rule) re-exports it; the Studio's "Title · not shown" field (docs/src/components/studio/ComposeView.tsx)
 * imports this module directly, so the field no longer loads the 256 KB lint core at the Studio's boot
 * (engineering/decisions/2026-12-19-studio-lighthouse.md, task 4).
 *
 * Pure and fs-free. ESM, so docs/src can import it (docs/src/plugins/vite-cjs-lib-dev.mjs admits only CommonJS leaves).
 */

import paneSpec from '../core/pane-spec.js';
import { atxHeading, blankCommentsAndFences, clean } from '../core/slide-title.mjs';

const { isPillLine, pillText } = paneSpec;

/** A good guess is one to eight words (§3.4); the opening words are cut to six. */
const MAX_WORDS = 8;
const OPENING_WORDS = 6;

const wordsOf = (s) => String(s || '').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));

/** The content lines of `text`: comments and fences blanked, blank lines dropped. */
const contentLines = (text) => blankCommentsAndFences(text).filter((l) => l.trim());

/** A list item's text (`- a`, `1. a`), or null. */
const itemText = (line) => {
  const t = String(line).trimStart();
  let i = 0;
  if (t[0] === '-' || t[0] === '*' || t[0] === '+') i = 1;
  else {
    while (i < 9 && t[i] >= '0' && t[i] <= '9') i++;
    if (i === 0 || (t[i] !== '.' && t[i] !== ')')) return null;
    i++;
  }
  if (t[i] !== ' ' && t[i] !== '\t') return null;
  return t.slice(i).trim();
};

/** The layout's own label (§3.4 order 2): a contact's `name`, a big number's figure and caption, a quote's attribution. */
function layoutLabel(lines, layout) {
  if (layout === 'contact') {
    for (const l of lines) {
      const item = itemText(l)?.trimEnd();
      if (item?.endsWith('`name`') && item.length > 6) return clean(item.slice(0, -6));
    }
  }
  if (layout === 'big-number') {
    const at = lines.findIndex((l) => itemText(l) !== null && !/^\s/.test(l));
    if (at >= 0) {
      const figure = clean(itemText(lines[at]));
      const nested = lines[at + 1] && /^\s+/.test(lines[at + 1]) ? itemText(lines[at + 1]) : null;
      const caption = nested ? clean(nested) : '';
      if (figure && caption && wordsOf(`${figure} ${caption}`).length <= MAX_WORDS) return `${figure} · ${caption}`;
      if (figure) return figure;
    }
  }
  // A quote's attribution, where there is a quotation: a `— Name` line after it, or the pill under a pull quote. A
  // `— ` line with no quotation above it is a slide's closing note, never a name.
  const quoted = lines.findIndex((l) => /^\s*>/.test(l));
  if (quoted < 0) return null;
  for (let n = quoted + 1; n < lines.length; n++) {
    if (/^\s*>/.test(lines[n])) continue;
    const t = lines[n].trim();
    const lead = t.startsWith('—') || t.startsWith('–') ? 1 : t.startsWith('--') ? 2 : 0;
    if (lead && t.slice(lead).trim()) return clean(t.slice(lead));
    if (isPillLine(lines[n])) return clean(pillText(lines[n]));
  }
  return null;
}

/** A table's delimiter row (`|---|:---:|`): only pipes, colons, dashes and spaces, with a dash. */
const isTableRule = (l) => {
  const t = String(l).trim();
  return t.includes('-') && [...t].every((c) => c === '|' || c === ':' || c === '-' || c === ' ' || c === '\t');
};

/** The opening words of the main text (§3.4 order 3): its first line of words (a list's first item, a table's head
 *  row), cut to six with an ellipsis. One line, so two list items never run together into one name. */
function openingWords(lines) {
  for (const l of lines) {
    if (isPillLine(l) || isTableRule(l)) continue;
    const words = clean(itemText(l) ?? atxHeading(l) ?? l.replace(/^\s*(?:>\s*)+/, '')).split(/\s+/).filter(Boolean);
    if (!wordsOf(words.join(' ')).length) continue;
    return words.length > OPENING_WORDS ? `${words.slice(0, OPENING_WORDS).join(' ')}…` : words.join(' ');
  }
  return null;
}

/**
 * The title guess for a slide's or a pane's text, or null when no guess is good. `taken` is the deck's other titles,
 * lower-cased. Deterministic and model-free, so `lattice lint` prints the same guess the Studio prefills.
 * @param {string} text
 * @param {{ layout?: string, taken?: Set<string>, fallback?: string | null }} [o]  `fallback`: the last step, `titleFallback`
 * @returns {string | null}
 */
function titleGuess(text, { layout = '', taken = new Set(), fallback = null } = {}) {
  const lines = contentLines(text);
  const first = lines[0];
  const candidates = [
    first && isPillLine(first) ? clean(pillText(first)) : null,
    layoutLabel(lines, layout),
    openingWords(lines),
  ];
  // The first GOOD candidate: an attribution too long to be a name falls through to the opening words.
  const good = (c) => {
    const n = c ? wordsOf(c).length : 0;
    return n >= 1 && n <= MAX_WORDS && !taken.has(c.toLowerCase());
  };
  // Else the last step (owner, 2026-12-14): the component and where it sits, `Quote · slide 7`, which a slide number keeps
  // unique, so an offer always exists when the caller names one.
  return candidates.find(good) ?? fallback ?? null;
}

/** A component's class word as a reader names it: `big-number` → `Big number`, nothing → `Slide`. */
const componentName = (cls) => {
  const w = String(cls || '').trim().replace(/-/g, ' ');
  return w ? w[0].toUpperCase() + w.slice(1) : 'Slide';
};

/** The fill rule's last step for a slide (`Quote · slide 7`) or one of its panes (`Chart · slide 7, pane 2`). */
const titleFallback = (cls, slide, pane = null) => `${componentName(cls)} · slide ${slide}${pane === null ? '' : `, pane ${pane + 1}`}`;

export { titleFallback, titleGuess };
