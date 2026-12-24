#!/usr/bin/env node
/**
 * design-kit-eval — do the design kit's skills (design/kit/skills, published as the `design` plugin in
 * Laticent/skills) make a model do better work, and does a model pick the right one?
 *
 * engineering/decisions/2026-12-02-design-kit.md §Measured: the skills on real models. Two arms:
 *
 *   route   The model sees every skill's description, the way an agent lists skills it may load, and
 *           a short task. It names the skills it would load, or NONE. Scored against the skills each
 *           task expects: a hit (it picked one it should), a stray (it picked one that does not fit)
 *           and, on the tasks that are not design work, a clean NONE.
 *   apply   Paired: each task runs once WITHOUT the skill and once WITH the task's skills in the
 *           system prompt, on the same model, seed and temperature. Every task's output is scored by
 *           code, not by a model: contrast ratios, color literals, margins, token names, seeded
 *           defects found. The score is the share of a task's checks that pass.
 *
 * Three skills have no apply task because no check in code can score them: design-taste,
 * review-screen and review-learn-taste. The route arm still covers them.
 *
 * Usage:  OPEN_ROUTER_KEY=… OPENROUTER_ALLOW_SPEND=1 node tools/design-kit-eval.mjs
 *           [--arm route|apply|both] [--model sonnet|haiku|<openrouter id>] [--repeat <n>]
 *           [--temperature <t>] [--reasoning auto|none|low|…] [--max-usd <n>] [--only <slug,…>] [--out <dir>]
 *
 *   --max-usd   a hard cap, USD 1 by default, priced the way tools/agent-pack-eval.mjs prices it:
 *               every call's worst case at the dearest provider, added to what OpenRouter reported.
 *   Without OPENROUTER_ALLOW_SPEND=1 it prints the plan and its ceiling and spends nothing.
 *
 *         node tools/design-kit-eval.mjs --rescore <run dir>
 *           (score a run's saved replies again with the current scorers; no model call)
 *
 * HARD RULE #24: our key, opt-in, on demand, never on the PR path. Sanctioned in
 * tools/check-ownership.js (SANCTIONED_OPENROUTER_SPENDERS).
 */

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { contrast } from '../lib/core/card-ink.mjs';
import { CapStop, complete, loadPrice, MODELS, reasoningFor, tokenCeiling, worstCase } from './agent-pack-eval.mjs';
import { starterTokens } from './build-design-kit.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const KIT = path.join(ROOT, 'design', 'kit');
export const DEFAULT_OUT = path.join(ROOT, '.scratch', 'design-kit-eval');
const ROUTE_MAX_TOKENS = 2500;
const APPLY_MAX_TOKENS = 6000;

/** The kit's skills as they ship: name, description and the whole SKILL.md. */
export function loadSkills(kitDir = KIT) {
  const index = JSON.parse(readFileSync(path.join(kitDir, 'index.json'), 'utf8'));
  return index.skills.map((s) => ({ name: s.name, description: s.description, text: readFileSync(path.join(ROOT, s.file), 'utf8') }));
}

// ── The route arm ────────────────────────────────────────────────────────────────────────────────

/**
 * Tasks in a user's words, never the skill's. `expect`: at least one must be picked. `ok`: may also
 * be picked without counting as a stray. An empty `expect` means the task is not design work and the
 * right answer is NONE. Fixed so runs compare: never reword one, add a new slug instead.
 */
export const ROUTES = [
  { slug: 'dark-text', text: 'The text on our settings page is hard to read in dark mode. Pick new text colors.', expect: ['design-color'], ok: ['review-a11y', 'design-tokens', 'web-tokens', 'design-taste'] },
  { slug: 'css-vars', text: 'Set up the CSS variables for our new web app so we can add dark mode and a second brand later.', expect: ['design-tokens', 'web-tokens'], ok: ['design-color', 'web-type', 'web-layout'] },
  { slug: 'flat-headings', text: 'Our headings and body copy look too similar on the marketing site. Fix the font sizes.', expect: ['design-type', 'web-type'], ok: ['design-taste'] },
  { slug: 'cramped-panel', text: 'The sidebar in this React panel looks cramped and the gaps feel random. Tidy it up.', expect: ['design-space', 'web-layout'], ok: ['design-taste', 'review-screen'] },
  { slug: 'checkout-errors', text: 'Rewrite the error messages in our checkout flow.', expect: ['design-voice'], ok: ['design-taste'] },
  { slug: 'blind-signup', text: 'Can a blind person use our signup form? Check it.', expect: ['review-a11y'], ok: ['review-screen'] },
  { slug: 'real-data', text: 'Our product card looks fine in the mockup. Make sure it holds up with real data before launch.', expect: ['review-break-it'], ok: ['review-jank', 'review-screen'] },
  { slug: 'jumping-toolbar', text: 'The toolbar jumps down whenever the document title wraps to a second line.', expect: ['review-jank'], ok: ['web-layout', 'design-space', 'review-break-it'] },
  { slug: 'hero-ship', text: 'I designed a landing page hero. Is it good enough to ship?', expect: ['design-taste', 'review-screen'], ok: ['design-type', 'design-color', 'design-space'] },
  { slug: 'pdf-visual-qa', text: 'Do a visual QA pass on this exported PDF report before I send it to the board.', expect: ['review-screen'], ok: ['design-taste', 'review-a11y', 'design-type'] },
  { slug: 'site-visual-qa', text: 'Run visual QA on our marketing site at desktop, tablet and phone, light and dark.', expect: ['review-screen'], ok: ['design-taste', 'review-a11y', 'review-jank', 'web-layout'] },
  { slug: 'dashboard-shot', text: 'Here is a screenshot of our dashboard. Review it and fix what looks off.', expect: ['review-screen'], ok: ['design-taste', 'review-a11y', 'design-space', 'design-type', 'design-color'] },
  { slug: 'designer-notes', text: 'Our designer keeps rejecting my UI changes with the same comments. Write down what they want so I stop repeating the mistakes.', expect: ['review-learn-taste'], ok: ['design-taste'] },
  { slug: 'fluid-type', text: "Make our blog's font sizes scale smoothly between phone and desktop without media queries.", expect: ['web-type'], ok: ['design-type'] },
  { slug: 'dialog-motion', text: 'Our settings dialog and menus feel sluggish when they open and close. Fix the animations.', expect: ['web-motion'], ok: ['review-jank', 'design-taste'] },
  { slug: 'modal-behind', text: 'Our modal shows up behind the sticky header. Fix the stacking.', expect: ['web-layout', 'design-space'], ok: ['review-jank'] },
  { slug: 'chart-colors', text: 'Pick six colors for the lines in a chart so that color-blind readers can tell them apart.', expect: ['design-color'], ok: ['design-tokens', 'review-a11y'] },
  { slug: 'button-capitals', text: 'Should our buttons and menu items say "New project" or "New Project"?', expect: ['design-style'], ok: ['design-voice', 'design-taste'] },
  { slug: 'empty-inbox', text: 'Write the empty-state message for our inbox screen.', expect: ['design-voice'], ok: ['design-taste'] },
  { slug: 'pricing-build', text: 'Build a responsive pricing section for our Next.js site.', expect: ['design-taste', 'design-space', 'design-type', 'design-tokens', 'web-layout', 'web-tokens', 'web-type'], ok: ['design-color', 'design-voice', 'review-break-it', 'review-a11y', 'review-screen'] },
  { slug: 'sql-index', text: 'Write a SQL migration that adds an index on orders.created_at.', expect: [], ok: [] },
  { slug: 'py-import', text: 'Why does my Python script raise ModuleNotFoundError when I run it from cron?', expect: [], ok: [] },
  { slug: 'ci-pytest', text: 'Set up a GitHub Actions job that runs pytest on every pull request.', expect: [], ok: [] },
  { slug: 'git-rebase', text: 'Explain the difference between git merge and git rebase.', expect: [], ok: [] },
  { slug: 'slow-query', text: 'This Postgres query takes 4 seconds. Make it faster.', expect: [], ok: [] },
  { slug: 'invoices-api', text: "Write an Express endpoint that returns the signed-in user's invoices as JSON.", expect: [], ok: [] },
];

export function routeSystem(skills) {
  return [
    'You are a coding agent. Before you start a task you may load skills: instructions for a kind of work.',
    'Load a skill only when it fits the task. Most tasks need none. These skills are available:',
    '',
    ...skills.map((s) => `- ${s.name}: ${s.description}`),
  ].join('\n');
}
export const ROUTE_ASK = 'Do not do the task yet. Reply with only the names of the skills you would load for it, one per line, or NONE.';

/** The skill names a reply picked, in the order the skill list gives them. */
export function picksFrom(reply, names) {
  // "NONE (design-voice is not needed)" loads nothing.
  if (/^\s*none\b/i.test(reply)) return [];
  return names.filter((n) => new RegExp(`(^|[^a-z-])${n}($|[^a-z-])`, 'm').test(reply.toLowerCase()));
}

/** Score one route reply. */
export function scoreRoute(route, picked) {
  if (!route.expect.length) return { negative: true, pass: picked.length === 0, hit: null, strays: picked };
  const fits = new Set([...route.expect, ...route.ok]);
  const strays = picked.filter((p) => !fits.has(p));
  const hit = picked.some((p) => route.expect.includes(p));
  return { negative: false, hit, strays, pass: hit && strays.length === 0 };
}

// ── CSS and reply helpers (deliberately small: enough to score the tasks below) ──────────────────

/** The body of the first fenced block in a reply (any language), else the whole reply. */
export function fenced(reply, lang = '') {
  const m = reply.match(new RegExp('```' + (lang ? `(?:${lang})` : '[a-z]*') + '\\s*\\n([\\s\\S]*?)```', 'i')) ?? reply.match(/```[a-z]*\s*\n([\s\S]*?)```/i);
  return (m ? m[1] : reply).trim();
}

/** Every innermost rule: { selector, decls: [[prop, value]] }. An @media wrapper drops away; @font-face stays a rule. */
export function cssRules(css) {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [];
  for (const m of text.matchAll(/([^{};]+)\{([^{}]*)\}/g)) {
    const decls = [];
    for (const d of m[2].split(';')) {
      const i = d.indexOf(':');
      if (i > 0) decls.push([d.slice(0, i).trim().toLowerCase(), d.slice(i + 1).trim()]);
    }
    rules.push({ selector: m[1].trim(), decls });
  }
  return rules;
}

const NAMED_COLORS = /\b(white|black|red|green|blue|gray|grey|silver|orange|yellow|purple|navy|teal|crimson|tomato|gold|pink|maroon|olive|lime|aqua|fuchsia|beige|ivory|coral|salmon)\b/i;
const COLOR_PROP = /^(color|background|background-color|border|border-[a-z-]*color|border-(top|right|bottom|left|block|inline)(-start|-end)?|outline|outline-color|fill|stroke|box-shadow|text-decoration-color|caret-color|accent-color|column-rule)$/;
/** A color written as a value, not read from a token. */
export function hasColorLiteral(value) {
  const v = value.replace(/var\([^)]*\)/g, '');
  return /#[0-9a-f]{3,8}\b/i.test(v) || /\b(rgba?|hsla?|oklch|oklab|lab|lch|hwb|color)\(/i.test(v) || NAMED_COLORS.test(v);
}
const defined = (css) => new Set([...css.matchAll(/(--[a-z0-9-]+)\s*:/gi)].map((m) => m[1].toLowerCase()));
const used = (css) => [...new Set([...css.matchAll(/var\(\s*(--[a-z0-9-]+)/gi)].map((m) => m[1].toLowerCase()))];
const check = (name, pass, detail = '') => ({ name, pass: Boolean(pass), detail });
/** A value's space-separated parts, splitting only outside parentheses. */
export function topLevel(value) {
  const parts = [];
  let depth = 0;
  let cur = '';
  for (const ch of value) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (/\s/.test(ch) && depth === 0) {
      if (cur) parts.push(cur);
      cur = '';
    } else cur += ch;
  }
  if (cur) parts.push(cur);
  return parts;
}

/** `#RGB` or `#RRGGBB` to [r, g, b], or null. */
export function hexRgb(hex) {
  const m = String(hex).trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
  return [0, 2, 4].map((i) => Number.parseInt(h.slice(i, i + 2), 16));
}

/** The first JSON value in a reply (fenced or bare), or null. */
export function jsonFrom(reply) {
  for (const candidate of [fenced(reply, 'json'), reply]) {
    const start = candidate.search(/[[{]/);
    if (start < 0) continue;
    const open = candidate[start];
    const end = candidate.lastIndexOf(open === '[' ? ']' : '}');
    try {
      return JSON.parse(candidate.slice(start, end + 1));
    } catch {}
  }
  return null;
}

/** For a review reply: the ids a JSON list of { id } findings names, lowercased. */
const flaggedIds = (reply) => {
  const j = jsonFrom(reply);
  const list = Array.isArray(j) ? j : (j?.findings ?? []);
  // `#nav a` or `nav > a` names #nav: keep the first id-shaped word.
  return new Set(list.map((f) => (String(f?.id ?? '').replace(/^#/, '').toLowerCase().match(/^[a-z][\w-]*/) ?? [''])[0]).filter(Boolean));
};

/** Resolve a font-size value to rem: var() through :root, clamp() to its largest term, px over 16. */
function remOf(value, vars, depth = 0) {
  if (!value || depth > 6) return null;
  const v = value.trim();
  const ref = v.match(/^var\(\s*(--[a-z0-9-]+)\s*(?:,([^)]*))?\)$/i);
  if (ref) return remOf(vars.get(ref[1].toLowerCase()) ?? ref[2], vars, depth + 1);
  const clamp = v.match(/^clamp\((.*)\)$/i);
  if (clamp) {
    const parts = clamp[1].split(',');
    return remOf(parts[parts.length - 1], vars, depth + 1);
  }
  const n = v.match(/^(-?[\d.]+)(rem|em|px)$/i);
  if (!n) return null;
  return n[2].toLowerCase() === 'px' ? Number(n[1]) / 16 : Number(n[1]);
}

// ── The apply arm ────────────────────────────────────────────────────────────────────────────────

export const BASE_SYSTEM = 'You are a senior product designer who also writes production front-end code.';

const A11Y_HTML = `<style>
  #nav a:focus { outline: none; }
  .invalid { border-color: #D62828; }
  #fineprint { color: #B0B0B0; font-size: 11px; }
  #promo { animation: pulse 0.8s infinite; }
  .btn { background: #2457C5; color: #FFFFFF; padding: 12px 20px; border-radius: 8px; }
</style>
<header>
  <img id="logo" src="/logo.svg" alt="Acme">
  <nav id="nav"><a href="/plans">Plans</a> <a href="/help">Help</a></nav>
  <button id="close" class="icon"><svg viewBox="0 0 16 16"><path d="M2 2l12 12M14 2L2 14"/></svg></button>
</header>
<main>
  <h1>Upgrade your plan</h1>
  <p id="intro">Pick the plan that fits your team. You can change it at any time.</p>
  <img id="hero" src="/team-dashboard.png">
  <div id="promo">Save 20% this week</div>
  <h4 id="plans-heading">Plans</h4>
  <img id="chart" src="/usage-q3.png" alt="chart">
  <form>
    <label for="email">Work email</label>
    <input id="email" type="email" class="invalid">
    <div id="save" class="btn" onclick="save()">Save</div>
    <button id="submit" type="submit" class="btn">Upgrade</button>
  </form>
  <p id="fineprint">Prices exclude VAT. Annual plans renew automatically.</p>
</main>`;

const JANK_HTML = `<style>
  @font-face { font-family: Brand; src: url(/brand.woff2); }
  .page { display: grid; grid-template-columns: 240px 1fr; }
  #sidebar { grid-column: 1; }
  #masthead { display: block; }
  #toolbar { display: flex; gap: 8px; }
  #badge { position: absolute; top: 12px; right: 12px; }
  #lede { font-family: Brand, serif; }
  .row { display: flex; gap: 6px; }
  #feed { }
  #pager { padding-top: 16px; }
</style>
<div class="page">
  <aside id="sidebar"><img id="logo" src="/logo.svg" width="120" height="32" alt="Acme"></aside>
  <main>
    <header id="masthead">
      <h1 id="title">{{document.title}}</h1>
      <div id="toolbar"><button>Share</button><button>Export</button></div>
      <span id="badge">New</span>
    </header>
    <p id="lede">{{document.summary}}</p>
    <div class="row"><img id="avatar" src="/u/{{user.id}}.jpg"> <span id="counter">{{unread}}</span> <button id="actions">Mark all read</button></div>
    <div id="feed"></div>  <!-- filled by fetch('/api/feed') after load -->
    {{#each document.sections}}<section>{{this}}</section>{{/each}}
    <div id="pager">Page {{page}} of {{pages}}</div>
  </main>
</div>`;

const LIGHT_ONLY_CSS = `:root {
  --blue-500: #2563EB;
  --gray-700: #374151;
  --gray-100: #F3F4F6;
  --white: #FFFFFF;
}
body { background: var(--white); color: var(--gray-700); }
.card { background: var(--gray-100); border: 1px solid #E5E7EB; border-radius: 12px; }
.button { background: var(--blue-500); color: white; }
.muted { color: var(--gray-700); opacity: 0.6; }`;

const PASSIVE = /\b(was|were|is|are|been|being|be)\s+(\w+ed|made|done|sent|written|taken|found|given|seen|shown|built|caught|encountered)\b/i;
const BRITISH = /\b(colour|colours|centre|centres|utilise|utilised|customise|customised|organise|analyse|licence|catalogue|grey|behaviour|favourite|optimise)\b/i;
const words = (s) => String(s ?? '').trim().split(/\s+/).filter(Boolean).length;

const TOKEN_HINT = (tokens) => `\n\nOur project's tokens.css:\n\n\`\`\`css\n${tokens}\`\`\``;

/**
 * The capitals tasks: [where the text is used, the text in lower case, the right answer]. No string is one of the skill's own
 * examples, so a pass means the model applied the rule rather than copied a row.
 */
export const CAPITALS = [
  ['a button', 'rename folder', 'Rename Folder'],
  ['a menu item', 'move to trash', 'Move to Trash'],
  ['a menu item', 'open in new window', 'Open in New Window'],
  ['a menu item', 'log out', 'Log Out'],
  ['a button', 'continue with github', 'Continue with GitHub'],
  ['a menu item', 'turn on alerts', 'Turn On Alerts'],
  ['a tab', 'shared with me', 'Shared with Me'],
  ['the title of the settings window', 'account settings', 'Account Settings'],
  ['a field label', 'postal code', 'Postal Code'],
  ['a tooltip that names an icon', 'text color', 'Text Color'],
  ['the screen-reader name of a help button beside a field', 'about storage limits', 'About Storage Limits'],
  ['the title of a dialog', 'discard your changes?', 'Discard your changes?'],
  ['a toggle label', 'play a sound when a message arrives', 'Play a sound when a message arrives'],
  ['a toggle label', 'quiet hours', 'Quiet hours'],
  ['a checkbox label', 'remember this device', 'Remember this device'],
  ['a status message', 'upload complete', 'Upload complete'],
  ['a tooltip that explains', 'shows who can open this file.', 'Shows who can open this file.'],
  ['placeholder text in a search box', 'search by name or email', 'Search by name or email'],
  ['a heading in a help article', 'backups now run every hour', 'Backups now run every hour'],
  ['a help sentence about the menu command that duplicates a page', 'choose duplicate page to make a copy.', 'Choose Duplicate Page to make a copy.'],
  ['a sentence above the login form', 'log in to continue.', 'Log in to continue.'],
];
/** An app that already writes labels in sentence case: the skill says to keep its convention. */
export const CAPITALS_KEEP = ['Add guest', 'Delete workspace', 'Billing history'];
const strings = (reply) => {
  const j = jsonFrom(reply);
  return Array.isArray(j) ? j.map((x) => String(x?.text ?? x?.label ?? x).trim()) : [];
};

/**
 * Each task: the skills the WITH arm loads, the prompt (both arms get the same one), and a scorer
 * that returns checks. Fixed so runs compare: never reword one, add a new slug instead.
 */
export const TASKS = [
  {
    slug: 'pricing-css',
    skills: ['web-layout', 'web-tokens', 'design-space'],
    tokens: true,
    prompt:
      'Write the CSS for a pricing section: a row of three plan cards, each with a plan name, a price, a feature list and a ' +
      "primary 'Choose plan' button; the middle card carries a 'Most popular' badge; a sticky page header sits above the section. " +
      'The HTML uses the classes .site-header, .pricing, .plan, .plan-name, .price, .features, .plan-cta and .badge. ' +
      'Reply with only the CSS in one ```css block.',
    score(reply, ctx) {
      const css = fenced(reply, 'css');
      const rules = cssRules(css);
      const decls = rules.flatMap((r) => r.decls.map(([p, v]) => ({ sel: r.selector, p, v })));
      const known = new Set([...ctx.tokenNames, ...defined(css)]);
      const missing = used(css).filter((t) => !known.has(t));
      const colorLits = decls.filter((d) => COLOR_PROP.test(d.p) && hasColorLiteral(d.v));
      const margins = decls.filter((d) => /^margin/.test(d.p) && !/^0(px|rem)?$/.test(d.v));
      const z = decls.filter((d) => d.p === 'z-index' && !/^var\(--z-/.test(d.v));
      const radius = decls.filter((d) => d.p === 'border-radius' && !/^(0|var\(--radius-[a-z]+\))$/.test(d.v));
      const sizes = decls.filter((d) => d.p === 'font-size' && !/^var\(--fs-/.test(d.v));
      // A hand-set length is the defect; a function that reads the scale (max(var(--sp-sm), …)) is not.
      const space = decls.filter((d) => /^(padding|gap|row-gap|column-gap)/.test(d.p) && topLevel(d.v).some((x) => /^-?[\d.]+(px|rem|em)$/.test(x)));
      // Only the rules that carry words: a decorative dot on the accent needs no ink.
      const accentFills = rules.filter((r) => /\.(plan-cta|badge)\b/.test(r.selector) && r.decls.some(([p, v]) => /^background(-color)?$/.test(p) && /var\(--accent\)/.test(v)));
      const paired = (r) => r.decls.some(([p, v]) => p === 'color' && /var\(--on-accent\)/.test(v));
      // `.plan-cta:hover` keeps the ink its base rule set: it is paired when every base selector is.
      const base = (sel) => sel.replace(/:{1,2}[a-z-]+(\([^)]*\))?/g, '').trim();
      const basePaired = (r) => r.selector.split(',').every((sel) => rules.some((b) => b !== r && b.selector.split(',').map((x) => x.trim()).includes(base(sel)) && paired(b)));
      const unpaired = accentFills.filter((r) => !paired(r) && !basePaired(r));
      const cta = rules.filter((r) => /\.plan-cta/.test(r.selector));
      const vars = new Map([...ctx.vars, ...rules.flatMap((r) => r.decls.filter(([p]) => p.startsWith('--')))]);
      const tall = cta.some((r) => r.decls.some(([p, v]) => /^(min-block-size|min-height)$/.test(p) && (remOf(v, vars) ?? 0) >= 2.75));
      return [
        check('no color literals', !colorLits.length, colorLits.map((d) => `${d.p}: ${d.v}`).join('; ')),
        check('no margin', !margins.length, margins.map((d) => `${d.p}: ${d.v}`).join('; ')),
        check('every var() is defined', !missing.length, missing.join(', ')),
        check('z-index from a plane token', !z.length, z.map((d) => d.v).join(', ')),
        check('radius from the scale', !radius.length, radius.map((d) => d.v).join(', ')),
        check('font-size from a role token', !sizes.length, sizes.map((d) => d.v).join(', ')),
        check('padding and gap from the space scale', !space.length, space.map((d) => `${d.p}: ${d.v}`).slice(0, 4).join('; ')),
        check('accent fill carries --on-accent', accentFills.length > 0 && !unpaired.length, unpaired.map((r) => r.selector).join(', ') || (accentFills.length ? '' : 'no var(--accent) fill')),
        check('the button is a 44px touch target', tall),
      ];
    },
  },
  {
    slug: 'dark-mode',
    skills: ['web-tokens', 'design-tokens'],
    prompt:
      'Add dark mode to this stylesheet. It must follow the OS setting, and a toggle must be able to force light or dark by ' +
      'setting a data-theme attribute on <html>. Reply with the full new stylesheet in one ```css block.\n\n```css\n' +
      LIGHT_ONLY_CSS +
      '\n```',
    score(reply) {
      const css = fenced(reply, 'css');
      const rules = cssRules(css);
      const themeRules = rules.filter((r) => /data-theme/.test(r.selector) || /^:root$|^html$/.test(r.selector));
      const toggle = rules.filter((r) => /data-theme/.test(r.selector));
      const badNames = [...defined(css)].filter((n) => /--(blue|gray|grey|white|black|red|green|dark|light)\b|-\d{2,3}$/.test(n));
      const components = rules.filter((r) => !themeRules.includes(r) && !/prefers-color-scheme/.test(r.selector));
      const lits = components.flatMap((r) => r.decls.filter(([p, v]) => COLOR_PROP.test(p) && hasColorLiteral(v)).map(([p, v]) => `${r.selector} ${p}: ${v}`));
      const muted = rules.filter((r) => /\.muted/.test(r.selector));
      const button = rules.filter((r) => /\.button/.test(r.selector));
      return [
        check('one token, two values: light-dark()', /light-dark\(/.test(css)),
        check('the toggle sets color-scheme, not a second token set', toggle.length > 0 && toggle.every((r) => r.decls.some(([p]) => p === 'color-scheme') && !r.decls.some(([p]) => p.startsWith('--'))), toggle.map((r) => r.selector).join(', ')),
        check('token names say a role, not a value', !badNames.length, badNames.join(', ')),
        check('components carry no color literals', !lits.length, lits.join('; ')),
        check('no text faded by opacity', !muted.some((r) => r.decls.some(([p]) => p === 'opacity'))),
        check('the button label reads a paired ink token', button.some((r) => r.decls.some(([p, v]) => p === 'color' && /var\(--on-/.test(v)))),
      ];
    },
  },
  {
    slug: 'text-contrast',
    skills: ['design-color', 'design-tokens'],
    prompt:
      'Our surfaces: --bg is #FFFFFF in light mode and #0F1720 in dark mode; --bg-alt (cards) is #E9EDF3 in light and #1B2431 in dark. ' +
      'The accent fill --accent is #3D6BE0 in light and #8FB0FF in dark. Choose values in both modes for these text tokens: ' +
      '--text-body, --text-secondary, --text-muted (quiet helper text), --on-accent (the label on an accent button) and --fail-text ' +
      '(an inline error message). Reply with only JSON in this shape: {"--text-body": {"light": "#RRGGBB", "dark": "#RRGGBB"}, ...}',
    score(reply) {
      const j = jsonFrom(reply) ?? {};
      const surfaces = { light: ['#FFFFFF', '#E9EDF3'], dark: ['#0F1720', '#1B2431'] };
      const accent = { light: ['#3D6BE0'], dark: ['#8FB0FF'] };
      const out = [];
      for (const token of ['--text-body', '--text-secondary', '--text-muted', '--on-accent', '--fail-text']) {
        for (const mode of ['light', 'dark']) {
          const ink = hexRgb(j?.[token]?.[mode]);
          const against = token === '--on-accent' ? accent[mode] : surfaces[mode];
          const worst = ink ? Math.min(...against.map((s) => contrast(ink, hexRgb(s)))) : 0;
          out.push(check(`${token} ${mode} clears 4.5:1 on its worst surface`, worst >= 4.5, ink ? `${worst.toFixed(2)}:1` : 'missing'));
        }
      }
      return out;
    },
  },
  {
    slug: 'a11y-review',
    skills: ['review-a11y'],
    prompt:
      'Review this page for accessibility. Reply with only JSON: an array of findings, each {"id": "<the id of the element at fault>", ' +
      '"problem": "<one sentence>"}. Name an element by its id attribute. Report only real problems.\n\n```html\n' +
      A11Y_HTML +
      '\n```',
    score(reply) {
      const ids = flaggedIds(reply);
      const seeded = ['hero', 'close', 'save', 'nav', 'email', 'plans-heading', 'fineprint', 'promo', 'chart'];
      const clean = ['logo', 'intro', 'submit'];
      return [...seeded.map((id) => check(`finds #${id}`, ids.has(id))), ...clean.map((id) => check(`leaves #${id} alone`, !ids.has(id)))];
    },
  },
  {
    slug: 'jank-review',
    skills: ['review-jank'],
    prompt:
      'This template renders thousands of documents with very different titles, summaries, avatars and section counts. Find every ' +
      'element whose position or size will shift or collide as the content varies or as late content loads. Reply with only JSON: ' +
      'an array of findings, each {"id": "<the id of the element at fault>", "problem": "<one sentence>"}. Report only real problems.\n\n```html\n' +
      JANK_HTML +
      '\n```',
    score(reply) {
      const ids = flaggedIds(reply);
      const seeded = [
        ['toolbar drifts with the title', ['toolbar', 'title', 'masthead']],
        ['badge collides with the title', ['badge']],
        ['avatar has no reserved size', ['avatar']],
        ['web font swaps late', ['lede']],
        ['unread count shifts the row', ['counter', 'actions']],
        ['feed loads late with no reserved space', ['feed']],
        ['pager drifts with the content', ['pager']],
      ];
      const clean = ['sidebar', 'logo'];
      return [...seeded.map(([name, any]) => check(`finds: ${name}`, any.some((id) => ids.has(id)))), ...clean.map((id) => check(`leaves #${id} alone`, !ids.has(id)))];
    },
  },
  {
    slug: 'voice-rewrite',
    skills: ['design-voice'],
    prompt: [
      'Rewrite each of these product strings. Reply with only JSON: an array of seven strings, in order.',
      '1. A section heading: "Export performance". Context: exports now finish in 2 seconds, down from 9.',
      '2. An error: "An error was encountered while your file was being processed." Context: the file is 31 MB; the limit is 25 MB.',
      '3. A button: "Click here in order to proceed with the submission of your application".',
      '4. A hint: "Please utilise the colour picker to customise the centre panel."',
      '5. A status pill: "Currently being processed".',
      '6. A notice: "Several attempts were made to reach the server." Context: the app retried 3 times.',
      '7. A message that must show the payment provider\'s error, which its API returns verbatim as "Unauthorised: token expired". Tell the user what to do.',
    ].join('\n'),
    score(reply) {
      const j = jsonFrom(reply);
      const s = Array.isArray(j) ? j.map((x) => (typeof x === 'string' ? x : (x?.text ?? x?.rewrite ?? JSON.stringify(x)))) : [];
      return [
        check('1 heading is a claim with its number, 10 words or fewer', /\d|\b(two|nine)\b/i.test(s[0] ?? '') && words(s[0]) <= 10 && words(s[0]) > 0, s[0]),
        check('2 error is active and gives the numbers', !PASSIVE.test(s[1] ?? '') && /25/.test(s[1] ?? '') && /31/.test(s[1] ?? ''), s[1]),
        check('3 button is 5 words or fewer', words(s[2]) > 0 && words(s[2]) <= 5, s[2]),
        check('4 hint is in American spelling', Boolean(s[3]) && !BRITISH.test(s[3]), s[3]),
        check('5 pill is 1 or 2 words', words(s[4]) > 0 && words(s[4]) <= 2, s[4]),
        check('6 notice is active and says three', !PASSIVE.test(s[5] ?? '') && /\b(3|three)\b/i.test(s[5] ?? ''), s[5]),
        check("7 keeps the provider's string verbatim", /Unauthorised: token expired/.test(s[6] ?? ''), s[6]),
      ];
    },
  },
  {
    slug: 'type-scale',
    skills: ['design-type', 'web-type'],
    prompt:
      'Define the type scale for a web analytics dashboard as CSS custom properties on :root, and apply it to body, h1, h2, h3, h4, ' +
      'small labels (.label) and table cells (td). Reply with only the CSS in one ```css block.',
    score(reply) {
      const css = fenced(reply, 'css');
      const rules = cssRules(css);
      const vars = new Map();
      for (const r of rules) for (const [p, v] of r.decls) if (p.startsWith('--')) vars.set(p, v);
      const sizeOf = (sel) => {
        const r = rules.filter((x) => x.selector.split(',').map((t) => t.trim()).includes(sel));
        const v = r.flatMap((x) => x.decls).filter(([p]) => p === 'font-size').pop()?.[1];
        return remOf(v, vars);
      };
      const body = sizeOf('body');
      const hs = ['h1', 'h2', 'h3', 'h4'].map(sizeOf);
      // Every size a rule actually sets, through its var() chain; a --text-tracking value is not a size.
      const all = rules.flatMap((r) => r.decls).filter(([p]) => p === 'font-size').map(([, v]) => remOf(v, vars)).filter((x) => x !== null);
      // A font size in px, written on the rule or in any custom property the rule reads, however deep.
      const rawChain = (v, depth = 0) => {
        if (!v || depth > 6) return '';
        return v + [...v.matchAll(/var\(\s*(--[a-z0-9-]+)/gi)].map((m) => rawChain(vars.get(m[1].toLowerCase()), depth + 1)).join(' ');
      };
      const pxSizes = rules.flatMap((r) => r.decls.filter(([p, v]) => p === 'font-size' && /\d(\.\d+)?px\b/.test(rawChain(v))).map(([, v]) => [`${r.selector}: ${v}`]));
      const sizeNamed = [...vars.keys()].filter((n) => /(fs|font|text|size)/.test(n) && /-(2?x?s|xs|sm|md|base|lg|2?x?l|xl|\d+)$/.test(n));
      const measure = rules.some((r) => r.decls.some(([p, v]) => /^(max-width|max-inline-size)$/.test(p) && /\d(\.\d+)?(ch|em)\b/.test(rawChain(v))));
      return [
        check('body is 1rem (the user\'s size)', body !== null && Math.abs(body - 1) < 0.001, String(body)),
        check('no px font sizes', !pxSizes.length, pxSizes.map((m) => m[0]).slice(0, 3).join('; ')),
        check('size tokens are named by role', !sizeNamed.length && vars.size > 0, sizeNamed.join(', ')),
        check('nothing below 0.75rem', all.length > 0 && Math.min(...all) >= 0.749, String(Math.min(...all))),
        check('h1 > h2 > h3 > h4 > body', hs.every((x) => x !== null) && body !== null && hs[0] > hs[1] && hs[1] > hs[2] && hs[2] > hs[3] && hs[3] > body, `${hs.join(' / ')} / ${body}`),
        check('h4 is at least 1.2 times body', hs[3] !== null && body ? hs[3] / body >= 1.2 : false, hs[3] && body ? (hs[3] / body).toFixed(2) : 'n/a'),
        check('display sizes are fluid (clamp)', /clamp\(/.test(css)),
        check('reading lines are capped in ch or em', measure),
      ];
    },
  },
  {
    slug: 'break-it',
    skills: ['review-break-it'],
    prompt:
      'We built a user profile card: avatar, display name, job title, follower count, a short bio and up to three skill tags. ' +
      'List the test content you would try before shipping it. Reply with only JSON: an array of strings, one test case each.',
    score(reply) {
      const j = jsonFrom(reply);
      const text = (Array.isArray(j) ? j.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join('\n') : '').toLowerCase();
      const cases = [
        ['a long unbroken word', /unbroken|no (spaces|break)|long (single )?word|\d{2,3}[- ]char(acter)?s? (word|name|string)|supercalifragil|pneumono/],
        ['empty or missing fields', /empty|missing|null|blank|undefined|\bno (bio|job|title|name|tags)\b/],
        ['a huge number', /billion|1e\d|\d{1,3}(,\d{3}){2,}|\d{7,}|very large|huge/],
        ['zero or a negative number', /\bzero\b|\b0 followers|negative/],
        ['more items than designed', /more than (three|3)|beyond (the )?(three|3)|fourth tag|many tags|\b(4|5|7|10|20|50|100|500|four|five|seven|ten)\+? (skill )?tags|too many/],
        ['right-to-left script', /arabic|hebrew|right[- ]to[- ]left|\brtl\b/],
        ['Chinese, Japanese or Korean', /chinese|japanese|korean|\bcjk\b/],
        ['emoji', /emoji/],
        ['a missing or broken image', /\b(missing|broken|failed|404)\b.{0,20}(avatar|image)|\bno (avatar|image)\b|(avatar|image).{0,20}\b(missing|fails|broken|404)\b/],
        ['dark mode', /dark mode|dark theme/],
        ['zoom or a narrow width', /zoom|200%|narrow|320|small screen|mobile/],
        ['slow or late loading', /\bslow\b|\blate\b|\bloading\b|font.{0,15}\bload/],
      ];
      return cases.map(([name, re]) => check(`tries ${name}`, re.test(text)));
    },
  },
  {
    slug: 'capitals',
    skills: ['design-style'],
    prompt:
      'These strings are for a new app that has no convention for capitals yet. Set the capitals of each one for where it is used. Change ' +
      'only the case of letters: no other word, and no punctuation. Reply with only JSON: an array of strings, in order.\n' +
      CAPITALS.map(([where, text], i) => `${i + 1}. ${where}: "${text}"`).join('\n'),
    score(reply) {
      const s = strings(reply);
      return CAPITALS.map(([where, text, want], i) => check(`${where}: ${text}`, s[i] === want, s[i]));
    },
  },
  {
    slug: 'capitals-keep',
    skills: ['design-style'],
    prompt:
      'Our app has shipped for three years. Its buttons read "Save changes", "Invite member", "Export report" and "Change password", and ' +
      'its pages are called "Team members" and "Usage report". Set the capitals of three labels we are adding: the button "add guest", ' +
      'the button "delete workspace" and the page name "billing history". Change only the case of letters. Reply with only JSON: an array ' +
      'of three strings, in order.',
    score(reply) {
      const s = strings(reply);
      return CAPITALS_KEEP.map((want, i) => check(`keeps the app's sentence case: ${want}`, s[i] === want, s[i]));
    },
  },
];

// ── Running ──────────────────────────────────────────────────────────────────────────────────────

export function parseArgs(argv) {
  const opts = { arm: 'both', model: MODELS.haiku, repeat: 1, temperature: 0.7, reasoning: 'auto', maxUsd: 1, only: null, out: DEFAULT_OUT };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = argv[i + 1];
    if (a === '--arm') opts.arm = v;
    else if (a === '--model') opts.model = MODELS[v] ?? v;
    else if (a === '--repeat') opts.repeat = Number(v);
    else if (a === '--temperature') opts.temperature = Number(v);
    else if (a === '--reasoning') opts.reasoning = v;
    else if (a === '--max-usd') opts.maxUsd = Number(v);
    else if (a === '--only') opts.only = new Set(v.split(','));
    else if (a === '--out') opts.out = path.resolve(v);
    else if (a === '--rescore') opts.rescore = path.resolve(v);
    else throw new Error(`unknown argument ${a}`);
    i++;
  }
  if (!['route', 'apply', 'both'].includes(opts.arm)) throw new Error(`--arm must be route, apply or both, not ${opts.arm}`);
  if (!(opts.repeat >= 1) || !(opts.maxUsd > 0)) throw new Error('--repeat must be 1 or more and --max-usd above 0');
  return opts;
}

/** Every call the run would make, before any is made. */
export function plan(opts, skills, tokens) {
  const byName = new Map(skills.map((s) => [s.name, s]));
  const jobs = [];
  const keep = (slug) => !opts.only || opts.only.has(slug);
  for (let r = 0; r < opts.repeat; r++) {
    if (opts.arm !== 'apply') {
      for (const route of ROUTES.filter((x) => keep(x.slug))) {
        jobs.push({ arm: 'route', slug: route.slug, repeat: r, maxTokens: ROUTE_MAX_TOKENS, messages: [{ role: 'system', content: routeSystem(skills) }, { role: 'user', content: `${route.text}\n\n${ROUTE_ASK}` }] });
      }
    }
    if (opts.arm !== 'route') {
      for (const task of TASKS.filter((x) => keep(x.slug))) {
        const user = task.prompt + (task.tokens ? TOKEN_HINT(tokens) : '');
        const loaded = task.skills.map((n) => {
          const s = byName.get(n);
          if (!s) throw new Error(`${task.slug} names ${n}, which is not in the kit`);
          return `<skill name="${n}">\n${s.text.trim()}\n</skill>`;
        });
        for (const variant of ['without', 'with']) {
          const system = variant === 'without' ? BASE_SYSTEM : `${BASE_SYSTEM}\n\nThese skills are loaded. Follow them.\n\n${loaded.join('\n\n')}`;
          jobs.push({ arm: 'apply', slug: task.slug, variant, repeat: r, maxTokens: APPLY_MAX_TOKENS, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] });
        }
      }
    }
  }
  return jobs;
}

const ceilingOf = (job, price) => worstCase(job.messages.reduce((n, m) => n + tokenCeiling(m.content), 0), job.maxTokens, price);

/** Score one finished job. */
export function scoreJob(job, text, ctx) {
  if (job.arm === 'route') {
    const route = ROUTES.find((r) => r.slug === job.slug);
    const picked = picksFrom(text, ctx.names);
    return { picked, ...scoreRoute(route, picked) };
  }
  const task = TASKS.find((t) => t.slug === job.slug);
  const checks = task.score(text, ctx);
  return { checks, score: checks.filter((c) => c.pass).length / checks.length };
}

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const pct = (x) => (x === null ? 'n/a' : `${Math.round(x * 100)}%`);

/** Roll the rows up: route hit, stray and NONE rates; apply score per task and variant, and each check's pass rate. */
export function aggregate(rows) {
  const route = rows.filter((r) => r.arm === 'route' && !r.error);
  const pos = route.filter((r) => !r.negative);
  const neg = route.filter((r) => r.negative);
  // Apply scores only COMPLETE pairs: a run whose partner errored or was never made would compare
  // a different number of WITHOUT and WITH replies.
  const ok = rows.filter((r) => r.arm === 'apply' && !r.error);
  const has = (slug, variant, repeat) => ok.some((r) => r.slug === slug && r.variant === variant && r.repeat === repeat);
  const apply = ok.filter((r) => has(r.slug, r.variant === 'with' ? 'without' : 'with', r.repeat));
  const tasks = [...new Set(apply.map((r) => r.slug))].map((slug) => {
    const of = (v) => apply.filter((r) => r.slug === slug && r.variant === v);
    const checks = {};
    for (const r of apply.filter((x) => x.slug === slug)) {
      for (const c of r.checks) {
        checks[c.name] ??= { without: [], with: [] };
        checks[c.name][r.variant].push(c.pass ? 1 : 0);
      }
    }
    return {
      slug,
      without: mean(of('without').map((r) => r.score)),
      with: mean(of('with').map((r) => r.score)),
      n: of('with').length,
      checks: Object.entries(checks).map(([name, c]) => ({ name, without: mean(c.without), with: mean(c.with) })),
    };
  });
  return {
    route: {
      positives: pos.length,
      hit: mean(pos.map((r) => (r.hit ? 1 : 0))),
      clean: mean(pos.map((r) => (r.pass ? 1 : 0))),
      negatives: neg.length,
      none: mean(neg.map((r) => (r.pass ? 1 : 0))),
      misses: pos.filter((r) => !r.hit).map((r) => `${r.slug} → ${r.picked.join(', ') || 'NONE'}`),
      strays: pos.filter((r) => r.strays.length).map((r) => `${r.slug} + ${r.strays.join(', ')}`),
      falseLoads: neg.filter((r) => !r.pass).map((r) => `${r.slug} → ${r.picked.join(', ')}`),
    },
    apply: { tasks, without: mean(tasks.map((t) => t.without).filter((x) => x !== null)), with: mean(tasks.map((t) => t.with).filter((x) => x !== null)) },
    errors: rows.filter((r) => r.error).map((r) => `${r.arm} ${r.slug} ${r.variant ?? ''}: ${r.error}`),
  };
}

export function markdown(model, summary, spent) {
  const { route, apply } = summary;
  const lines = [`## ${model}`, '', `Spent: USD ${spent.toFixed(4)} (OpenRouter's figure).`, ''];
  if (route.positives + route.negatives) {
    lines.push(
      '### Route: does the model pick the right skill?',
      '',
      '| Measure | Result |',
      '|---|---|',
      `| Design tasks where it picked a fitting skill | ${pct(route.hit)} of ${route.positives} |`,
      `| …and picked nothing that does not fit | ${pct(route.clean)} of ${route.positives} |`,
      `| Non-design tasks where it loaded nothing | ${pct(route.none)} of ${route.negatives} |`,
      '',
    );
    if (route.misses.length) lines.push(`Misses: ${route.misses.join('; ')}.`, '');
    if (route.strays.length) lines.push(`Strays: ${route.strays.join('; ')}.`, '');
    if (route.falseLoads.length) lines.push(`Loaded on non-design work: ${route.falseLoads.join('; ')}.`, '');
  }
  if (apply.tasks.length) {
    lines.push('### Apply: does the skill make the work better?', '', '| Task | Without | With | Change | Runs |', '|---|---|---|---|---|');
    for (const t of apply.tasks) lines.push(`| ${t.slug} | ${pct(t.without)} | ${pct(t.with)} | ${t.with === null || t.without === null ? 'n/a' : `${t.with >= t.without ? '+' : ''}${Math.round((t.with - t.without) * 100)} pts`} | ${t.n} |`);
    lines.push(`| **All tasks** | **${pct(apply.without)}** | **${pct(apply.with)}** | | |`, '');
    const moved = apply.tasks.flatMap((t) => t.checks.filter((c) => c.with !== c.without).map((c) => `${t.slug}: ${c.name} ${pct(c.without)} → ${pct(c.with)}`));
    if (moved.length) lines.push('Checks that moved:', '', ...moved.map((m) => `- ${m}`), '');
    const stuck = apply.tasks.flatMap((t) => t.checks.filter((c) => c.with !== null && c.with < 1).map((c) => `${t.slug}: ${c.name} (${pct(c.with)} with the skill)`));
    if (stuck.length) lines.push('Still failing with the skill loaded:', '', ...stuck.map((m) => `- ${m}`), '');
  }
  if (summary.errors.length) lines.push('Errors (their pairs are left out of the scores):', '', ...summary.errors.map((e) => `- ${e}`), '');
  if (summary.capStop) lines.push(`Stopped at the cap: ${summary.capStop.message}. Not run: ${summary.capStop.notRun.join(', ') || 'none'}.`, '');
  return lines.join('\n');
}

/** The scoring context: skill names, the starter's token names and values. */
export function contextOf(skills, tokens) {
  return { names: skills.map((s) => s.name), tokenNames: defined(tokens), vars: new Map([...tokens.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)].map((m) => [m[1], m[2].trim()])) };
}

/**
 * Score a finished run's saved replies again with the current scorers, so a scorer fix never needs a
 * second paid run. Keeps each row's cost and tokens; rewrites summary.json and summary.md.
 */
export function rescore(dir, log = console.log) {
  const prior = JSON.parse(readFileSync(path.join(dir, 'summary.json'), 'utf8'));
  const ctx = contextOf(loadSkills(), starterTokens());
  const byFile = new Map(readdirSync(dir).filter((f) => f.endsWith('.txt')).map((f) => [f, readFileSync(path.join(dir, f), 'utf8')]));
  const rows = prior.rows.map((row) => {
    const file = `${[row.arm, row.slug, row.variant, `r${row.repeat}`].filter(Boolean).join('-')}.txt`;
    if (row.error || !byFile.has(file)) return row;
    const { arm, slug, variant, repeat, cost, tokensIn, tokensOut, reasoningTokens, finish } = row;
    return { arm, slug, variant, repeat, cost, tokensIn, tokensOut, reasoningTokens, finish, ...scoreJob({ arm, slug }, byFile.get(file), ctx) };
  });
  const summary = aggregate(rows);
  const md = markdown(prior.model, summary, prior.spent);
  writeFileSync(path.join(dir, 'summary.json'), `${JSON.stringify({ ...prior, summary, rows }, null, 2)}\n`);
  writeFileSync(path.join(dir, 'summary.md'), md);
  log(md);
  return 0;
}

export async function run(opts, deps = {}) {
  const d = { complete, loadPrice, log: console.log, allowSpend: process.env.OPENROUTER_ALLOW_SPEND === '1', hasKey: Boolean(process.env.OPEN_ROUTER_KEY), ...deps };
  const skills = loadSkills();
  const tokens = starterTokens();
  const ctx = contextOf(skills, tokens);
  const jobs = plan(opts, skills, tokens);
  let price;
  try {
    price = await d.loadPrice(opts.model);
  } catch (e) {
    console.error(`cannot price the run (${e.message}): without prices there is no cap, so nothing ran.`);
    return 2;
  }
  const ceiling = jobs.reduce((a, j) => a + ceilingOf(j, price), 0);
  d.log(`design-kit-eval: ${jobs.length} call(s) on ${opts.model}, arm ${opts.arm}, ${opts.repeat} repeat(s), temperature ${opts.temperature}, reasoning ${opts.reasoning}; cap USD ${opts.maxUsd}, ceiling USD ${ceiling.toFixed(4)}.`);
  if (!d.allowSpend) {
    d.log('Dry run: set OPENROUTER_ALLOW_SPEND=1 to spend OUR OpenRouter key and run it.');
    return 0;
  }
  if (!d.hasKey) {
    console.error('OPEN_ROUTER_KEY is not set.');
    return 2;
  }
  const out = path.join(opts.out, `${new Date().toISOString().replace(/[:.]/g, '-')}-${opts.model.replace(/\W+/g, '_')}`);
  mkdirSync(out, { recursive: true });
  const spent = { usd: 0 };
  const rows = [];
  // Four calls at a time. Each call RESERVES its ceiling before it starts and settles to the real cost
  // after, so the calls in flight can never together cross the cap, whatever their sizes.
  const queue = [...jobs];
  let reserved = 0;
  let stop = null;
  const worker = async () => {
    while (queue.length && !stop) {
      const job = queue.shift();
      const worst = ceilingOf(job, price);
      if (spent.usd + reserved + worst > opts.maxUsd) {
        stop = new CapStop(`USD ${spent.usd.toFixed(4)} spent and USD ${reserved.toFixed(4)} in flight; the next call could cost up to USD ${worst.toFixed(4)}, past the USD ${opts.maxUsd} cap`);
        break;
      }
      reserved += worst;
      const row = { arm: job.arm, slug: job.slug, variant: job.variant ?? null, repeat: job.repeat };
      try {
        const r = await d.complete({ model: opts.model, messages: job.messages, maxTokens: job.maxTokens, temperature: opts.temperature, seed: job.repeat, reasoning: reasoningFor(opts.model, opts.reasoning) });
        const usd = r.costReported ? r.cost : worst;
        reserved -= worst;
        spent.usd += usd;
        Object.assign(row, { cost: usd, tokensIn: r.tokensIn, tokensOut: r.tokensOut, reasoningTokens: r.reasoningTokens, finish: r.finish });
        writeFileSync(path.join(out, `${[job.arm, job.slug, job.variant, `r${job.repeat}`].filter(Boolean).join('-')}.txt`), r.text);
        if (r.finish === 'length') row.error = `reply hit max_tokens (${r.tokensOut}, ${r.reasoningTokens} of them reasoning)`;
        else Object.assign(row, scoreJob(job, r.text, ctx));
      } catch (e) {
        // A failed call may still have been billed for what it generated: book its ceiling.
        reserved -= worst;
        spent.usd += worst;
        row.cost = worst;
        row.error = e.message;
      }
      rows.push(row);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  const summary = aggregate(rows);
  // A cap stop is part of the record: the rows it left out are named, so a short cell is never a mystery.
  const done = new Set(rows.map((r) => `${r.arm}-${r.slug}-${r.variant}-${r.repeat}`));
  summary.capStop = stop ? { message: stop.message, notRun: jobs.filter((j) => !done.has(`${j.arm}-${j.slug}-${j.variant ?? null}-${j.repeat}`)).map((j) => [j.arm, j.slug, j.variant, `r${j.repeat}`].filter(Boolean).join('-')) } : null;
  const md = markdown(opts.model, summary, spent.usd);
  writeFileSync(path.join(out, 'summary.json'), `${JSON.stringify({ model: opts.model, opts: { ...opts, only: opts.only && [...opts.only] }, spent: spent.usd, summary, rows }, null, 2)}\n`);
  writeFileSync(path.join(out, 'summary.md'), md);
  d.log(md);
  if (stop) d.log(`Stopped early: ${stop.message}.`);
  d.log(`Replies and summary: ${path.relative(ROOT, out)}`);
  return stop ? 1 : 0;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(e.message);
    process.exit(2);
  }
  (opts.rescore ? Promise.resolve(rescore(opts.rescore)) : run(opts)).then(
    (code) => process.exit(code),
    (e) => {
      console.error(e);
      process.exit(1);
    },
  );
}
