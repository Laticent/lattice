/**
 * Style needs, the scan half — which style modules a document needs, given an index.
 *
 * `tools/style-needs.js` BUILDS the index from module CSS (it needs css-tree, so it stays in Node).
 * This file READS it: `scanDocument` collects the tokens a document carries and `neededModules`
 * answers which modules could change how it looks. Both are pure, fs-free and parser-free, so one
 * copy serves the audit (`tools/style-needs-audit.mjs`, which serializes the functions into a page
 * with `.toString()`, so each must stay self-contained) and the docs Playground's style loader
 * (`docs/src/lib/style-loader.ts`). The contract, the soundness argument and the false-negative
 * budget (zero) are in the header of `tools/style-needs.js`.
 */

/**
 * The tokens a document carries. `root` is any node whose descendants are scanned (a slide
 * container, a docs page). The element itself and its ancestors up to the document are included
 * because a selector may name a wrapper (`.lattice > section`, `body`). `s` is the document's own
 * CSS text (`style` attributes, attribute values that read a custom property, `<style>` elements), for the named-definition and
 * custom-property edges.
 *
 * @param {Element} root
 * @returns {{c:Set<string>, a:Set<string>, t:Set<string>, i:Set<string>, s:string}}
 */
function scanDocument(root) {
  const c = new Set();
  const a = new Set();
  const t = new Set();
  const i = new Set();
  const inline = [];
  const visit = (el) => {
    for (const k of el.classList || []) c.add(k.toLowerCase());
    for (const n of el.getAttributeNames ? el.getAttributeNames() : []) a.add(n.toLowerCase());
    if (el.localName) t.add(el.localName.toLowerCase());
    if (el.id) i.add(el.id.toLowerCase());
    // The document's own CSS text: a `style` attribute, and any attribute that reads a custom property (`fill="var(--x)"`).
    for (const n of el.getAttributeNames ? el.getAttributeNames() : []) {
      const v = el.getAttribute(n);
      if (n === 'style' || v.includes('--')) inline.push(v);
    }
    // The document's own <style> blocks (the engine keeps a deck's `<style>` in the slide HTML, HTML or SVG): they can read a
    // custom property or name a keyframe a module defines.
    if (el.localName === 'style') inline.push(el.textContent || '');
  };
  for (let n = root; n; n = n.parentElement) visit(n);
  for (const el of root.querySelectorAll('*')) visit(el);
  return { c, a, t, i, s: inline.join('\n').toLowerCase() };
}

/**
 * @param {ReturnType<typeof buildIndex>} index
 * @param {{c:Set<string>, a:Set<string>, t:Set<string>, i:Set<string>, s?:string}} tokens  from scanDocument
 * @param {{querySelector:(s:string)=>unknown}} [doc]  verify against this document (see header)
 * @param {{c?:string[], a?:string[], t?:string[], i?:string[], text?:string}} [runtime]  tokens script
 *   may add after the scan, plus any extra document text that can mention a defined name. They count as
 *   present and are never verified.
 * @returns {boolean[]} one flag per index entry: could this module change the document?
 */
function neededModules(index, tokens, doc, runtime) {
  const lower = (xs) => new Set((xs || []).map((x) => x.toLowerCase()));
  const rt = { c: lower(runtime?.c), a: lower(runtime?.a), t: lower(runtime?.t), i: lower(runtime?.i) };
  const has = (kind, x) => tokens[kind].has(x) || rt[kind].has(x);
  const met = (alt) => alt[0].every((x) => has('c', x)) && alt[1].every((x) => has('a', x)) && alt[2].every((x) => has('t', x)) && alt[3].every((x) => has('i', x));
  const isRuntime = (alt) => alt[0].some((x) => rt.c.has(x)) || alt[1].some((x) => rt.a.has(x)) || alt[2].some((x) => rt.t.has(x)) || alt[3].some((x) => rt.i.has(x));
  // With selectors indexed and a document to ask, a met alternative must also really match.
  const verified = (alts, sel, k) => {
    if (!doc || !sel?.[k] || isRuntime(alts[k])) return true;
    return sel[k].some((text) => {
      try {
        return doc.querySelector(text) !== null;
      } catch {
        return true; // a selector this engine cannot parse: keep the module
      }
    });
  };
  const anyMet = (alts, sel) => alts.some((alt, k) => met(alt) && verified(alts, sel, k));
  const need = index.map((m) => m.always || anyMet(m.alts, m.sel));
  // The document's own text can mention a defined name (an inline `animation: spin`) or read a custom property.
  const docText = `${tokens.s || ''}\n${(runtime?.text || '').toLowerCase()}`;
  index.forEach((m, j) => {
    if (!need[j] && m.defines?.some((name) => docText.includes(name))) need[j] = true;
  });
  // A module's custom-property rules (`cond`) count when their selector is met AND a reader is needed: the document's
  // text, or a needed module in `cond.by`. A newly needed module can be the reader another waits on, so iterate.
  const condMet = index.map((m) => (m.cond && anyMet(m.cond.alts, m.cond.sel) ? (m.cond.props.some((p) => docText.includes(p)) ? 2 : 1) : 0));
  const queue = need.flatMap((f, i) => (f ? [i] : []));
  for (;;) {
    // Close over `requires`: a needed module pulls in the modules that define names it mentions.
    while (queue.length) {
      for (const j of index[queue.pop()].requires) {
        if (!need[j]) {
          need[j] = true;
          queue.push(j);
        }
      }
    }
    index.forEach((m, j) => {
      if (!need[j] && condMet[j] && (condMet[j] === 2 || m.cond.by.some((r) => need[r]))) {
        need[j] = true;
        queue.push(j);
      }
    });
    if (!queue.length) break;
  }
  return need;
}

export { neededModules, scanDocument };
