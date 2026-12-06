'use strict';
// Strip every `data-debug[="…"]` (incl. the bare-flag `data-debug=""`) plus its
// leading whitespace, so an exported section tag is byte-identical to a deck that
// never set `debug`. The outline CSS + label overlay live only in the previewers,
// so removing the now-inert attribute is all that's needed to keep exports clean.
function stripDebugAttrs(html) {
  // `(?<!\s)` starts each match at the BEGINNING of a whitespace run, so a long run that is
  // not followed by `data-debug` is scanned once rather than once per position, which was
  // quadratic on a deck's own whitespace (#1958, CodeQL js/polynomial-redos).
  return html.replace(/(?<!\s)\s+data-debug(?:="[^"]*")?/g, ''); // regex-ok: recheck cannot model look-behind; (?<!\s) starts a match only at a run's first blank, so each run is tried once
}

module.exports = { stripDebugAttrs };
