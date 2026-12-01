studio: +80
playground: +80
home: +80
The Mermaid sample-slide refusal list (lib/core/web-ref-readers.js) now also reads the source with its CSS escapes
decoded, a short loop over the escape reader it already had, because `u\72l(x.png)` fetched past the plain `url()`
pattern (#3729, a #22 hole). The remote-ref chunk is eager on these three routes, so the loop is too.
