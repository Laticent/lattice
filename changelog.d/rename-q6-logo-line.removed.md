- **Breaking:** `logo-finish:` folds into `logo:`. The logo line now takes the file and its words, in any order: `logo: brand.svg bottom-center accent-ink lg`. `lint:deck --fix` rewrites an old deck.
- The engine no longer reads `logo-finish:`. A deck that still writes it shows the logo at its defaults (top right,
  watermark, medium, every slide) until `lint:deck --fix` moves the words. The lint is an error, `key-renamed`: alone,
  its words move onto a new `logo:` line (a comma, a flow list or `=` reads as the old key read it, never as a file);
  beside a `logo:` line, its words join the file, a word already there keeps its axis, and the old line goes.
- The words sit at the two ends of the line and the file is everything between, kept as written, so a path, a URL,
  `lattice`, a `data:` URI or a name with a word inside it (`Acme Brand Mark.svg`) reads whole. A file whose name
  starts or ends with a logo word (`Brand Mark.svg`) loses that part, and quoting does not help, so rename it; the new
  `unknown-logo` warning flags a capitalized one, and a short last part that looks like a misspelled word. It
  replaces `unknown-logo-finish`.
- The retired `logo-style:`, `logo-on:`, `logo-x:`, `logo-y:` and `logo-scale:` keys now fold into the `logo:` line.
- The Studio's Chrome → Logo controls write their words on the `logo:` line, after the file, and the Logo field edits
  the file without dropping them. An exported bundle that drops a local logo file keeps the words.
- The slide classes do not change (`logo-bottom-center`, `logo-lg`, ...), so the rendered pixels do not either.
