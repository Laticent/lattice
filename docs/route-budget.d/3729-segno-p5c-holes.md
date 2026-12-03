studio: +350
playground: +430
home: +350
Ten #22 fixes in #3729 ship in eager chunks, each under its route's ceiling. The CSS grammar (sanitize-slide-html chunk)
now reads a digit run with its unit, a non-ASCII name, a hash and the CDO `<!--` as CSS does, so `1url(#")`, `éurl(#")`,
`#url(#")` and `<!--url(/*` no longer hide a later remote url() from the gates: about 135 bytes. The gates and the
diagram sanitizer refuse a malformed unquoted url() (`url(#")")` kept a later remote url() live in Chromium past every
reader here), and the engine keeps its stripped base sheet so a re-registered theme does not strip it on every Studio
render (video-overlay chunk, which carries the shared core readers): about 210 bytes. The Mermaid sample-slide refusal
list reads CSS escapes (`u\72l(x.png)` fetched past it; remote-ref chunk, playground only): about 77 bytes.
