/**
 * A plugin's DOCUMENT-LEVEL styles: the contract behind `contributes.globalStyles`.
 *
 * A plugin's stylesheet (`<name>.styles.css`) styles its own markup. A rule whose selector names the document itself
 * (`html`, `body`, `:root`, in any form: `body.x`, `html body`, `:is(:root)`, inside `@media`) reaches every page, so a
 * plugin may not hide one there: it declares `contributes.globalStyles` and keeps those rules in `<name>.global.css`,
 * which it owns. tools/build-css.js bundles every declared global sheet into one small module FIRST in
 * dist/lattice.css, so any core rule of the same specificity wins; this file keeps a global rule from winning any other
 * way (bare selectors, no `!important`, counters and the plugin's own custom properties only). A library copy the
 * plugin vendors (KaTeX's `katex.min.css`, hash-pinned, never edited) may carry such a rule too: the global sheet
 * restates it word for word, the build drops the vendored copy, and one it does not restate fails the build, so a
 * library upgrade that adds or changes one is read before it ships. Only a plugin in this repository may hold a global
 * sheet (lib/core/code-shape.mjs `refusePluginCode`). Pure: strings in, strings out.
 */

// A bare document selector, the only kind a global sheet may use.
const BARE_DOCUMENT = /^(?:html|body|:root)$/;
// At-rules whose blocks hold ordinary rules, read through; any other at-rule's block is skipped.
const CONDITIONAL = /^@(?:media|supports|container|layer|scope|document)\b/i;

/**
 * The text with comments and quoted strings blanked to spaces of the same length, so braces, `@` and `;` inside them
 * are not read as structure and every offset still points at the original text.
 */
function blank(css) {
  // One pass, by hand: a regex for "a comment or a quoted string" backtracks on unterminated input.
  let out = '';
  let i = 0;
  while (i < css.length) {
    const ch = css[i];
    if (ch === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      const stop = end === -1 ? css.length : end + 2;
      out += ' '.repeat(stop - i);
      i = stop;
    } else if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < css.length && css[j] !== ch && css[j] !== '\n') j += css[j] === '\\' ? 2 : 1;
      const stop = Math.min(j + 1, css.length);
      out += ch + ' '.repeat(Math.max(0, stop - i - 2)) + (stop - i >= 2 ? css[stop - 1] : '');
      i = stop;
    } else {
      out += ch;
      i++;
    }
  }
  return out;
}

/** `a , b {x : y}` → `a,b{x:y}`: the one spelling two copies of a rule are compared in. Values keep inner spaces. */
function normalizeRule(selector, body) {
  const sel = selector
    .split(',')
    .map((s) => s.trim().replace(/\s+/g, ' '))
    .join(',');
  const decls = body
    .split(';')
    .map((d) => d.trim())
    .filter(Boolean)
    .map((d) => {
      const colon = d.indexOf(':');
      const decl = colon === -1 ? d : `${d.slice(0, colon).trim().toLowerCase()}:${d.slice(colon + 1).trim()}`;
      return decl.replace(/\s+/g, ' ');
    })
    .join(';');
  return `${sel}{${decls}}`;
}

/**
 * Every style rule in a stylesheet, top level or inside a conditional at-rule, with its span in the text.
 * @returns {{ selector: string, body: string, start: number, end: number, nested: boolean }[]}
 */
function styleRules(css) {
  const src = blank(css);
  const out = [];
  const walk = (from, to, nested) => {
    let i = from;
    while (i < to) {
      const open = src.indexOf('{', i);
      const semi = src.indexOf(';', i);
      if (open === -1 || open >= to) return;
      // A statement at-rule (`@import x;`) ends at its semicolon before any block.
      if (semi !== -1 && semi < open && src.slice(i, semi).trim().startsWith('@')) {
        i = semi + 1;
        continue;
      }
      const head = src.slice(i, open).trim();
      // The matching close brace, counting nesting.
      let depth = 1;
      let j = open + 1;
      for (; j < to && depth; j++) {
        if (src[j] === '{') depth++;
        else if (src[j] === '}') depth--;
      }
      // An unclosed block is not a rule: stop, and leave its text for the caller to see.
      if (depth) return;
      const close = j - 1;
      if (head.startsWith('@')) {
        if (CONDITIONAL.test(head)) walk(open + 1, close, true);
      } else if (head) {
        const start = i + src.slice(i, open).indexOf(head);
        out.push({ selector: css.slice(start, start + head.length), body: css.slice(open + 1, close), start, end: close + 1, nested });
      }
      i = close + 1;
    }
  };
  walk(0, src.length, false);
  return out;
}

/** A selector list split at its top-level commas (a comma inside `:is(…)` stays). */
function splitList(selector) {
  const out = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i];
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    else if (ch === ',' && depth === 0) {
      out.push(selector.slice(from, i));
      from = i + 1;
    }
  }
  out.push(selector.slice(from));
  return out.map((s) => s.trim());
}

/** One selector's compounds, split at the combinators outside parentheses and brackets. */
function compoundsOf(selector) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i];
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    if (depth === 0 && (ch === ' ' || ch === '\t' || ch === '\n' || ch === '>' || ch === '+' || ch === '~')) {
      if (cur) out.push(cur);
      cur = '';
    } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

/**
 * Does any selector in this list STYLE the document: is its subject (its rightmost compound) `html`, `body` or `:root`,
 * in any form (`body.foo`, `html body`, `:is(:root)`, any case)? A selector that only tests the root as a condition
 * (`section:where(:root.x *)`, whose subject is a section) styles the section, not the page. A universal subject
 * (`*`, `*::before`) styles the document when nothing scopes it: no ancestor, or only document ancestors (`:root *`).
 */
function namesDocument(selector) {
  return splitList(selector).some((s) => {
    const parts = compoundsOf(s);
    const subject = parts[parts.length - 1] || '';
    if (compoundIsDocument(subject)) return true;
    return isUniversal(subject) && parts.slice(0, -1).every((p) => compoundIsDocument(p));
  });
}

/** A compound that is only `*`, perhaps with pseudo-classes or a pseudo-element (`*::before`). */
function isUniversal(compound) {
  return compound.replace(/::?[\w-]+/g, '') === '*';
}

/**
 * Is this compound the document? Its type is `html` or `body`, or it holds `:root`, outside any parentheses; or an
 * `:is(…)` / `:where(…)` / `:matches(…)` in it lists a selector that is (`:is(:root)`). The arguments of `:not(…)` and
 * `:has(…)` say what the element is not, or holds: they never make it the document.
 */
function compoundIsDocument(compound) {
  let outer = '';
  const args = [];
  let depth = 0;
  let from = -1;
  for (let i = 0; i < compound.length; i++) {
    const ch = compound[i];
    if (ch === '(') {
      if (depth === 0) from = i;
      depth++;
    } else if (ch === ')') {
      depth--;
      if (depth === 0) {
        const name = /:([\w-]+)$/.exec(compound.slice(0, from))?.[1]?.toLowerCase();
        args.push({ name, text: compound.slice(from + 1, i) });
      }
    } else if (depth === 0) outer += ch;
  }
  if (/^(?:html|body)(?![\w-])/i.test(outer) || /:root(?![\w-])/i.test(outer)) return true;
  // An `:is()` decides what the element is unless a TYPE in the compound already does: `section:where(:root *)` is a
  // section (whatever its ancestors), while `:is(:root)`, `*:is(html, .x)` and `.x:is(body)` take the answer from it.
  if (/^[a-z][\w-]*/i.test(outer)) return false;
  return args.some((a) => ['is', 'where', 'matches'].includes(a.name) && namesDocument(a.text));
}

/**
 * The rules of a stylesheet whose selector names the document, normalized, with their spans.
 * @param {string} css
 * @returns {{ text: string, start: number, end: number, nested: boolean }[]}
 */
function documentRules(css) {
  return styleRules(css)
    .filter((r) => namesDocument(blank(r.selector)))
    .map((r) => ({ text: normalizeRule(r.selector, r.body), start: r.start, end: r.end, nested: r.nested }));
}

/**
 * The properties a global sheet may set: none that can move layout, paint the page or restyle the deck. CSS counters
 * (KaTeX numbers its equations with two) and the plugin's own custom properties (`--<plugin>-*`), which only the
 * plugin's own rules read. Box, position, display, overflow, font, transform, color and background are refused.
 */
const ALLOWED_PROPERTIES = Object.freeze(['counter-reset', 'counter-increment']);

/**
 * Every rule of a global sheet, normalized; throws on anything the contract refuses: an at-rule, a selector that is not
 * a bare `html`, `body` or `:root`, a declaration with no colon, `!important`, a property off the allowlist, or text
 * that is not a rule at all.
 * @param {string} css
 * @param {string} where  the file, for the message
 * @param {string} [plugin]  the plugin's name: its custom properties must start `--<plugin>-`
 */
function globalSheetRules(css, where = 'global sheet', plugin = null) {
  const src = blank(css);
  const at = /@[\w-]+/.exec(src);
  if (at) throw new Error(`${where}: "${at[0]}" is an at-rule; a global sheet holds only flat html, body and :root rules`);
  const rules = styleRules(css);
  // Whatever no rule covers must be whitespace: a stray brace or an unclosed rule is not silently dropped.
  let rest = src;
  for (const r of rules) rest = rest.slice(0, r.start) + ' '.repeat(r.end - r.start) + rest.slice(r.end);
  if (rest.trim()) throw new Error(`${where}: "${rest.trim().slice(0, 40)}" is not a rule; a global sheet holds only flat html, body and :root rules`);
  return rules.map((r) => {
    if (!r.selector.split(',').every((s) => BARE_DOCUMENT.test(s.trim()))) {
      throw new Error(`${where}: "${r.selector.trim()}" is not a bare document selector; a global sheet holds only html, body and :root rules`);
    }
    for (const decl of r.body.split(';').map((d) => d.trim()).filter(Boolean)) {
      const colon = decl.indexOf(':');
      if (colon < 1) throw new Error(`${where}: "${decl}" is not a declaration`);
      const prop = decl.slice(0, colon).trim().toLowerCase();
      if (/!\s*important/i.test(decl)) throw new Error(`${where}: "${decl}" is !important; a global rule must lose to any core rule`);
      const own = plugin && prop.startsWith(`--${plugin}-`);
      if (!ALLOWED_PROPERTIES.includes(prop) && !own) {
        throw new Error(`${where}: "${prop}" is not allowed in a global sheet (only ${ALLOWED_PROPERTIES.join(', ')} and the plugin's own --${plugin ?? '<plugin>'}-* properties): it could move or repaint every page`);
      }
    }
    return normalizeRule(r.selector, r.body);
  });
}

/**
 * A vendored stylesheet with the document-level rules its plugin's global sheet restates taken out.
 * Throws when the vendored sheet keeps one that `declared` does not restate (a nested one is never restated).
 * @param {string} css  the vendored sheet
 * @param {string[]} declared  normalized rules from the plugin's global sheet (`globalSheetRules`)
 * @param {string} where  the plugin and file, for the message
 */
function liftDeclared(css, declared, where) {
  const found = documentRules(css);
  const missing = found.filter((r) => r.nested || !declared.includes(r.text));
  if (missing.length) {
    throw new Error(`${where} carries a document-level rule its plugin's global sheet does not declare: ${missing.map((r) => r.text).join(' ')} — restate it in <name>.global.css (contributes.globalStyles) after reading what it does`);
  }
  let out = css;
  for (const r of [...found].sort((a, b) => b.start - a.start)) out = out.slice(0, r.start) + out.slice(r.end);
  return out;
}

module.exports = { ALLOWED_PROPERTIES, documentRules, globalSheetRules, liftDeclared, namesDocument, normalizeRule };
