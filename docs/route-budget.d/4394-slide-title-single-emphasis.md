studio: +393

`slide-title` (+393 gzip bytes) reads a title's single-underscore emphasis the way CommonMark does, so `# _Why_ now`
reads "Why now" in the Studio's section names, motion sheet, change card and outline. `lib/core/slide-title.mjs`
`clean()` gains a code-span scan that keeps a span's marks (`holdCodeSpans`), and the flanking-rule pass that drops a
`_` pair but keeps `snake_case_name` (`dropSingleUnderscores`). The old one-line regexes could not tell those cases
apart. No other route grew. Measured by CI's route budget on `bb6d05d1` against main `4e7c1775`.
