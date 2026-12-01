studio: +140
playground: +220
home: +140
Two #22 fixes in #3729 ship in eager chunks. The Mermaid sample-slide refusal list (lib/core/web-ref-readers.js, in the
remote-ref chunk, eager on playground) now also reads the source with its CSS escapes decoded, a short loop over the
escape reader it already had, because `u\72l(x.png)` fetched past the plain `url()` pattern: about 77 bytes. The CSS
grammar (in the sanitize-slide-html chunk, eager on all three) now reads a digit run with its unit, a non-ASCII name, a
hash and the CDO `<!--` as CSS does, so `1url(#")`, `éurl(#")`, `#url(#")` and `<!--url(/*` no longer hide a later
remote url() from the gates: about 135 bytes.
