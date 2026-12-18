---
origin: 4180
priority: P2
recorded: 2026-12-14
area: engine
severity: medium
deferred: off-path — touches every print path, not only the handout; its own PR after #4180 (2026-12-14)
swimlane: engineering/decisions/2026-12-14-printed-handout.md
source: https://github.com/Laticent/lattice/pull/4180
---

# Stop the browser and the PDF libraries adding their own page info and metadata

```text
  P2 · [no ticket] keep every word Lattice prints; let no browser, printer or library add any
       why       — the owner (2026-12-14): "i love the information we have on the page today. i dont
                   want a browser or printer adding garbage." "Print deck" prints HTML through the
                   browser dialog with @page{margin:9mm} (lib/core/print-sheet.mjs:115), so Chromium
                   (web, Desktop on Windows/WebView2) can stamp date, blob: URL, title and "1/12" there.
                   pdf-lib writes Producer/Creator "pdf-lib (https://github.com/Hopding/pdf-lib)" and
                   jsPDF writes Producer "jsPDF 4.2.1" (both measured). Built PDFs get no headers.
       how       — @page{margin:0} with the 9mm safe area as padding inside the sheet; set Producer and
                   Creator ourselves on every pdf-lib and jsPDF document; keep Lattice's own fields.
       done when — the Chromium print dialog shows no header/footer on a real print of the demo deck;
                   WebKit (macOS, Linux desktop) checked on the real surface or marked UNVERIFIED; no
                   library string in any exported PDF. Export bytes change: dark and light renders to
                   the owner for sign-off first.
```
