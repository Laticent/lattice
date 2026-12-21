studio: +180

The Studio's slide preview now sends a deck that defines a link reference (`[q3]: https://…`) down the whole-deck render,
so a reference link whose definition sits on another slide draws as a link in the preview, as it does in the export: a
new `DECK_DERIVED_FACTS` entry (`single-slide-render` +85 and `fidelity-findings` +47 gzip bytes, as CI measured on
6fd6c3b), plus Compose locking a slide that holds a definition, which the round trip would drop (`deck-source`, a few
bytes more).
