/**
 * The UI motion contract's gate (engineering/motion.md §5). PURE: no fs. `check-ownership.js`
 * (`checkChromeMotion`) lists the files and reads them; this module finds the hits.
 *
 * It scans Studio and docs-site CHROME: the sheets, panels, dialogs, menus, toasts and hints that
 * move. Deck and slide motion (lib/anima, Vetrina tours, the generated player) has its own contract
 * and is skipped by `inScope`.
 *
 * A RATCHET (owner's decision, 2026-12-19): `MOTION_BUDGET` holds each file's hits on the day the
 * gate landed. A file may hold at most its count, a file not listed holds none, and a file below its
 * count fails until the count is lowered, so it only falls.
 */

/** Files this gate reads, relative to the repo root. */
function inScope(rel) {
  if (!/^(?:docs\/src|lib\/ui)\//.test(rel)) return false;
  if (!/\.(?:tsx?|jsx?|mjs|css|astro)$/.test(rel)) return false;
  if (/\.(?:test|spec)\.|\.generated\.|\/node_modules\/|\/dist\//.test(rel)) return false;
  // Deck and slide motion: its own contract (engineering/decisions/2026-09-02-frame-model-for-motion.md).
  if (/^docs\/src\/lib\/(?:anima|vetrina)\//.test(rel)) return false;
  // Throwaway prototypes, never shipped as chrome.
  if (/^docs\/src\/pages\/proto\//.test(rel)) return false;
  return true;
}

/** Where a `cubic-bezier(` literal may live: the token files. */
function isTokenFile(rel) {
  return /\.tokens\.css$/.test(rel) || rel === 'docs/src/styles/tailwind.css';
}

/** Blank out comments, keeping line numbers. `//` counts only at a line start or after whitespace, so a URL survives. */
function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[\s;{}])\/\/[^\n]*/g, (m, lead) => lead + ' '.repeat(m.length - lead.length));
}

const LAYOUT = '(?:width|height|max-height|min-height|max-width|min-width|top|left|right|bottom|inset|margin|padding)';
const RULES = [
  { id: 'cubic-bezier', re: /cubic-bezier\(/g, why: 'a hand-written curve: use var(--ease-out), var(--ease-in-out) or var(--ease-drawer)', tokensExempt: true },
  { id: 'ease-in', re: /(?<![\w-])ease-in(?![\w-])/g, why: 'ease-in makes UI feel slow to respond: enter and exit with --ease-out' },
  { id: 'layout-transition', re: new RegExp(`transition-\\[[^\\]]*(?<![\\w-])${LAYOUT}(?![\\w-])[^\\]]*\\]`, 'g'), why: 'animates a layout property: animate transform and opacity only' },
  { id: 'layout-transition', re: new RegExp(`transition(?:-property)?\\s*:[^;"'\`}]*(?<![\\w-])(?:${LAYOUT}|all)(?![\\w-])`, 'g'), why: 'animates a layout property: animate transform and opacity only' },
  // A transition set from code, in an inline style object (`style={{ transition: active ? 'none' : 'width 240ms' }}`,
  // `transitionProperty: 'height'`, a quoted or vendor key), a style assignment (`el.style.transition = 'left .3s'`,
  // `el.style['transition'] = …`) or `setProperty`: the CSS rule above stops at the value's opening quote, so these read
  // the quoted value itself, across a line break only where the next line continues the value (`?`, `:` or a quote), so
  // a type member without a semicolon does not run into the next one. The run up to it skips whole quoted strings, so a closing quote is
  // never read as an opening one, and is bounded, so a pathological line cannot stall the build.
  { id: 'layout-transition', re: new RegExp(`(?:(?<![\\w-])['"]?(?:Webkit|Moz|ms)?[tT]ransition(?:Property)?['"]?\\s*:|\\.style(?:\\.|\\[\\s*['"\`])[tT]ransition(?:Property)?(?:['"\`]\\s*\\])?\\s*=)(?:[^;{}\\n,'"\`]|\\n\\s*(?=[?:'"\`])|'[^'\\n]*'|"[^"\\n]*"){0,160}?['"\`][^'"\`\\n;{}]*(?<![\\w-])(?:${LAYOUT}|all)(?![\\w-])`, 'g'), why: 'animates a layout property: animate transform and opacity only' },
  { id: 'layout-transition', re: new RegExp(`setProperty\\(\\s*['"\`]transition(?:-property)?['"\`]\\s*,\\s*['"\`][^'"\`\\n]*(?<![\\w-])(?:${LAYOUT}|all)(?![\\w-])`, 'g'), why: 'animates a layout property: animate transform and opacity only' },
  { id: 'transition-all', re: /(?<![\w-])transition-all(?![\w-])/g, why: 'transition-all animates layout properties too: name the properties (transform, opacity, colors)' },
  { id: 'scale-zero', re: /scale\(\s*0\s*\)|scale3d\(\s*0\s*,|(?<![\w-])(?:zoom-in-0|zoom-out-0|scale-0)(?![\w-])/g, why: 'nothing real appears from nothing: start at scale(0.95) with opacity 0' },
];

/** A quoted string: a class list in JSX, `cn(…)`, an `.astro` `class="…"`, or a template literal. */
const STRING = /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`/g;
/** A Tailwind `duration-*` class; group 1 is its variant prefix (`data-[state=open]:`), empty for none. */
const DURATION_CLASS = /(?<![\w-])((?:[^\s"'`]*:)?)duration-(?:\d|\[|\()/g;
/** A Tailwind `transition` class (`transition`, `transition-opacity`, `transition-[…]`, `transition-none`); group 1 is its prefix. */
const TRANSITION_CLASS = /(?<![\w-])((?:[^\s"'`]*:)?)transition(?:-[^\s"'`]+)?(?![\w-])/g;

/** A duration is covered when the same string has a transition class with no prefix or the duration's own prefix:
 *  `hover:transition-colors duration-150` is not, since off hover the duration runs over `transition: all`. */
function bareDuration(str) {
  const covered = new Set([...str.matchAll(TRANSITION_CLASS)].map((m) => m[1]));
  return [...str.matchAll(DURATION_CLASS)].some((m) => !covered.has('') && !covered.has(m[1]));
}

/**
 * Every hit in one file: `{ id, line, why }`. A file with a Radix enter/exit animation and no
 * reduced-motion variant is one `no-reduced-motion` hit. A class string with a `duration-*` and no
 * `transition*` class is one `bare-duration` hit: Tailwind's `duration-*` sets `transition-duration`,
 * and over `transition-property`'s initial value, `all`, that animates every layout change (#4363).
 */
function motionHits(rel, raw) {
  const src = stripComments(raw);
  const hits = [];
  const lineOf = (i) => src.slice(0, i).split('\n').length;
  for (const r of RULES) {
    if (r.tokensExempt && isTokenFile(rel)) continue;
    for (const m of src.matchAll(r.re)) hits.push({ id: r.id, line: lineOf(m.index), why: r.why });
  }
  for (const m of src.matchAll(STRING)) {
    if (bareDuration(m[0])) {
      hits.push({ id: 'bare-duration', line: lineOf(m.index), why: 'a duration-* with no transition-* class runs over transition: all: name the properties (transition-opacity, transition-[translate,opacity])' });
    }
  }
  if (/\banimate-(?:in|out)\b/.test(src) && !/\bmotion-(?:reduce|safe):|prefers-reduced-motion|\blx-(?:menu|dialog|tip)-motion\b/.test(src)) {
    hits.push({ id: 'no-reduced-motion', line: lineOf(src.search(/\banimate-(?:in|out)\b/)), why: 'enter/exit motion with no reduced-motion variant: keep the fade, drop the slide and zoom' });
  }
  return hits;
}

/**
 * The ratchet: hits per file on 2026-12-19, when the gate landed, plus the `bare-duration` hits
 * on 2026-12-20, when that rule landed (owner's decision, command center event 5a7da1b4). Only falls. Lower a count (delete
 * the entry at 0) when a change removes hits; never raise one.
 */
const MOTION_BUDGET = {
  'docs/src/components/studio/Joystick.tsx': 2,
  'docs/src/components/studio/OnDeviceTier.tsx': 2,
  'docs/src/components/studio/PhotoFormatDialog.tsx': 1,
  'docs/src/components/studio/MastroChat.tsx': 1,
  'docs/src/components/studio/PresentOverlay.tsx': 2,
  'docs/src/components/studio/PrintOptionsPanel.tsx': 1,
  'docs/src/components/studio/TtsSettings.tsx': 1,
  'docs/src/components/studio/collapsible-card.tsx': 1,
  'docs/src/components/studio/present/smoke.js': 1,
  'docs/src/components/studio/present/stage-chrome.js': 3,
  'docs/src/components/ui/button.tsx': 1,
  'docs/src/components/ui/dialog.tsx': 1,
  'docs/src/components/ui/persistent-surface.tsx': 1,
  'docs/src/components/ui/tabs.tsx': 1,
  'lib/ui/controls.css': 1,
};

/** Compare every scanned file's hits with its budget. `files` is `{ rel: source }`. Returns problem strings. */
function motionProblems(files, budget = MOTION_BUDGET) {
  const problems = [];
  const seen = new Set();
  for (const [rel, src] of Object.entries(files)) {
    if (!inScope(rel)) continue;
    const hits = motionHits(rel, src);
    const allowed = budget[rel] ?? 0;
    if (rel in budget) seen.add(rel);
    if (hits.length > allowed) {
      const list = hits.slice(0, 6).map((h) => `:${h.line} ${h.id} (${h.why})`).join('; ');
      problems.push(`${rel} has ${hits.length} motion hits, budget ${allowed}: ${list}${hits.length > 6 ? '; …' : ''}`);
    } else if (hits.length < allowed) {
      problems.push(`${rel} fell to ${hits.length} motion hits, below its budget of ${allowed}: lower MOTION_BUDGET in tools/check-chrome-motion.js (delete it at 0) so it cannot creep back`);
    }
  }
  for (const rel of Object.keys(budget)) {
    if (!seen.has(rel)) problems.push(`MOTION_BUDGET lists ${rel}, which is gone or out of scope: delete the entry`);
  }
  return problems;
}

module.exports = { inScope, isTokenFile, stripComments, motionHits, motionProblems, MOTION_BUDGET, RULES };
