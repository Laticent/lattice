- **Breaking:** value words that meant two things now mean one. `lint:deck --fix` rewrites an old deck, and the slides render the same.
- Deck settings: `typography: ledger` is `editorial` and `typography: poster` is `condensed`; `agenda: ledger` is
  `contents`; `card-tag: plain` is `neutral`; `cover-layout: plain` is `centered`; on `image:` and `video:`, `unframed`
  is `bare` and `unfinished` is `none`; on `spectrum:` and `card-spectrum:`, `band` is `thick`. Each old word is a
  `key-renamed` error with the fix.
- Slide classes: `typography-ledger`, `typography-poster`, `agenda-ledger`, `card-tag-plain`, `cover-plain`,
  `table-plain`, `spectrum-band` and `card-spectrum-band` are `typography-editorial`, `typography-condensed`,
  `agenda-contents`, `card-tag-neutral`, `cover-centered`, `no-table-stripes`, `spectrum-thick` and `card-spectrum-thick`.
- Variants: `kpi spotlight` is `kpi lead`; `image spotlight` and `scene spotlight` are `full-bleed`; `inventory editorial`
  is `inventory magazine`; `word-cloud spectrum` is `word-cloud gradient`. The title and closing `spectrum` stays. Each old
  class is an `unknown-class` error with the fix.
- The `editorial` and `brand` presets carry the `editorial` and `condensed` type sets.
