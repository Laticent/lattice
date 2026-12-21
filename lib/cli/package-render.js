/**
 * What the CLI's render path adds to a deck from the package store
 * (engineering/decisions/2026-09-23-portable-packages.md §6). Pure, so it is testable without
 * a browser; `lattice.js` reads the store and calls it.
 */

const { referencedComponents, embedComponentsInMarkdown, embeddedComponentNames } = require('../layout/bridge.js');

/**
 * Embed the CSS of every installed component the deck uses, the way the Studio's Markdown
 * export does. A component the deck ALREADY embeds keeps the deck's copy: the deck is
 * self-contained on purpose, and the store only fills what it lacks. A shipped name is
 * never looked up in the store (a store folder can't shadow a shipped component).
 *
 * @param {string} source  deck markdown
 * @param {Array<{name: string, css: string}>} installed  installed components
 * @param {Iterable<string>} shippedNames
 * @returns {{ source: string, used: string[] }}
 */
function embedInstalledComponents(source, installed, shippedNames) {
  const shipped = new Set(shippedNames);
  const carried = new Set(embeddedComponentNames(source));
  const byName = new Map(installed.filter((c) => !shipped.has(c.name) && !carried.has(c.name)).map((c) => [c.name, c]));
  const used = byName.size ? referencedComponents(source, byName.keys()) : [];
  if (!used.length) return { source, used };
  return { source: embedComponentsInMarkdown(source, used.map((n) => byName.get(n)), { keepExisting: true }), used };
}

// Every class token a deck's class directives name, unique, in order (front matter first). ONE
// reader, shared with the plugin host, which loads the plugins those classes require
// (lib/core/deck-plugins.mjs).
const { deckClassTokens: classTokens } = require('../core/deck-plugins.mjs');

// The SAVED finishes a deck uses, by name: the front matter's `finish:` name and every `finish-<name>` class a slide carries,
// less the finishes Lattice ships (a saved finish never takes a shipped name). A `.lattice` writer carries each of these
// it finds installed (LATTICE-FILE-1.0 §4: a writer MUST copy each saved package the deck uses). Pure.
function usedFinishNames(source) {
  const { readFrontMatterFinish, FINISH_NAMES, isFinishAxisToken } = require('../core/resolve-finish.js');
  const shipped = new Set(FINISH_NAMES);
  const names = new Set();
  const fm = readFrontMatterFinish(source);
  if (fm) {
    const v = String(fm);
    names.add(v.startsWith('finish-') ? v.slice('finish-'.length) : v);
  }
  // A strength or mask class (`finish-40`, `finish-clear`) restrains a finish; it names none.
  for (const t of classTokens(source)) if (t.startsWith('finish-') && !isFinishAxisToken(t)) names.add(t.slice('finish-'.length));
  for (const n of shipped) names.delete(n);
  names.delete('');
  return names;
}

module.exports = { embedInstalledComponents, classTokens, usedFinishNames };
