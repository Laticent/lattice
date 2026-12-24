---
status: proposed
summary: The owner's naming rules and rename decisions for deck front-matter keys, their class tokens and Studio labels before GA. Old names are removed, not aliased; lint flags them and --fix migrates. marks: splits into chart-finish: and color-intensity:; cards: is closed, replaced by align: (decided 2026-11-06, built in #2988). One PR per rename, lowest risk first.
---

# Plain-English key renames before GA (2026-11-21)

**Decided.** The owner answered each naming question in the command-center session
(`session_015KSkL7uv5r7CPSaDnS9F2c`), through its question dialogs between 23:30 and 23:42 UTC, and
said "go renames" at 23:49 UTC on 2026-11-21. Two later answers came the same way at 00:09 UTC on
2026-11-22 (the Q4 key name, Q7 left open, then closed on 2026-12-01), and one, §4 step 1, in both sessions. This note
records those answers so each rename PR can point here instead of at a chat transcript. Nothing in
this note is built yet; each rename ships as its own PR (§4).

## 1. The rules

1. **The thing first, then the attribute.** `card-tag`, not `tag-card`; `heading-rule`, not `rule`.
2. **A Studio label equals its key.** The panel shows the key's display name, Card Lift for
   `card-lift`, never a different word such as "Lift cards". The name lives on the key's own row
   in `lib/core/deck-settings.js` (`label`); a terse key expands there (AI Language for `ai-lang`).
   Revised by the owner on 2026-12-01 (see §D3).
3. **One word means one thing everywhere.** A word that names a key does not also name an
   unrelated value or class somewhere else.
4. **A key with several axes takes one word per axis, in any order.** `cover: light column`, the way
   `image-card:` and `backdrop:` already work (`kind: 'axis'` in `lib/core/deck-settings.js`).
5. **Old names do not stay.** A rename removes the old spelling from the engine. Lint reports the old
   name as an **error**, names the new one, and `lint:deck --fix` rewrites it. The same PR migrates
   every deck in the repo. There is no alias period.

## 2. The decisions

Current names come from `lib/core/deck-settings.js` (`DECK_SETTINGS`) and the class tokens from the
key's resolver in `lib/core/resolve-*.js`. "Repo decks" counts files outside the docs folders whose
front matter sets the key today (measured 2026-11-21 on `038c49f`).

### D1. Six keys gain their subject

| Today | Becomes | Class tokens today → after | Repo decks |
|---|---|---|---|
| `tag:` | `card-tag:` | the `resolve-card-tag.js` tokens follow the key | 0 |
| `lift:` | `card-lift:` | `lifted` / `flat` → `card-lift-on` / `card-lift-off` | 1 |
| `corners:` | `slide-corners:` | the `resolve-corners.js` tokens follow the key | 1 |
| `rule:` | `heading-rule:` | `rule-*`, `with-heading-rule`, `no-heading-rule` → `heading-rule-*` | 1 |
| `headline:` | `headline-align:` | `head-auto|left|center|right` → `headline-align-*` | 1 |
| `stamp:` | `stamp-shape:` | the `resolve-stamp.js` tokens follow the key | 1 |

`flat` also appears in `lib/engine/index.js` and `lib/engine/themes.js`. The `lift:` PR checks each
use and renames only the ones that mean "card lift off".

### D2. Token cleanups (no key changes)

The owner approved "give image-card its own names, delete the old guards names, and tidy two more".
The last two bullets below are those two; the dialog did not name them, so their PRs say what they
change in plain terms.

- **`image-card:` gets its own `image-card-*` tokens.** Today it borrows shared words: `at-*` (the
  tint placement words in `lib/base/treatments.js`), `card-*`, `ink-*`, `compact` (the universal
  density modifier) and `band`. `resolve-image-card.js` explains why it scopes them to `image`
  slides; own tokens remove the need for that scoping trick.
- **Delete the `guards-strict` / `guards-loose` tokens** (`lib/core/resolve-guards.js`). The
  `guards:` key itself was already retired (rule `guards-renamed`).
- **`drawing: sketch-headings` (today `mode: sketch-clean`) emits one token**, not the two it stamps
  today (`sketch sketch-clean-body`, `resolve-mode.js` `MODE_REGISTER`). The owner chose A (naming
  session, 2026-11-22 02:12 UTC): the one class is `sketch-headings`, and every `sketch` rule also
  matches it. It ships with Q5.
- **`paginate`'s tokens share one stem.** Today the key is `paginate:` but its per-slide switches
  are `with-pagination` / `no-pagination` (`lib/core/pagination.js`, `lib/core/switches.mjs`). The
  owner chose B (typed "2. B" in the command center, 2026-11-22 02:09 UTC): the key becomes
  `pagination:` and the classes stay. Export to Marp writes Marp's own `paginate:` back out, and folding
  an exported bundle back reads it as `pagination:` again. `paginate:` was in the August v0.9.0
  preview (GitHub only, never on npm; the tag once read v1.0.0, relabeled per
  `2026-10-07-first-npm-release.md` §2), so this rename breaks decks written for that preview too;
  `lint:deck --fix` migrates them. (`paginator` in `lib/core/split-facts.js` is a split strategy, not
  this key, and stays.)

### D3. Every Studio label equals its key

`title`, `lang`, `ai-lang`, `size`, `split`, `inline-code`, `glossary`, `class`, `validate`,
`debug`, `backdrop`, the `image-card` rows, `paginate`, `meta`, `callout`, the motion keys, and
every key renamed here. Terse keys get a tooltip. This PR goes **last**, because the labels follow
the final keys.

**How it shipped (2026-12-01).** The owner revised rule 2 for the Studio while D3 was being built
(Rename Desk session, about 13:40Z, then "go" on the proposal at 13:51Z): the front-matter key stays as
it is (`card-lift`), and the Studio shows a **display name** for it (Card Lift). So the label equals
its key in the sense that it is derived from it, one name per key, never a different word.

**Case, 2026-12-24.** The owner made every label sentence case, so a display name is now Card lift, not Card Lift
(`2026-10-27-slide-structure-strip.md` §5.1). The names below are as they shipped on 2026-12-01.

- **Each label lives on its key's own row** in `lib/core/deck-settings.js`: `label`, plus
  `axisLabels` for a key with axes. So adding, renaming or retiring a key carries its label in the
  same edit, and a label cannot go stale (the owner asked, 2026-12-01; a separate label file was
  tried first and dropped for that reason). `settingLabel(key, axis)` reads the row and throws on a
  gap: there is no title-case fallback. `test/unit/core/deck-settings-labels.test.js` fails both ways,
  on a live key with no label and on a retired row that keeps one. Terse keys expand: `ai-lang` is AI
  Language, `lang` is Language. English first; a translation would map these words.
- **Everything reads it:** the Studio's settings rows (`Field setting="card-lift"`), their help marks,
  and the `studio:` paths in `deck-settings.prose.js` (written as `Look → {label}`, filled by
  `withProse`).
- **One shape for a key with axes.** The key's label shows once and each axis row is named by its
  axis alone, indented under it (Card Tags → Color, Size, Placement, Text). A key with its own value
  keeps that control as the first row (Spectrum, Progress Track, Logo); a key without one gets a plain
  label row (Card Tags, Align, Backdrop, Agenda, Image Card).
- **Old labels stay searchable:** each row's search words keep its old plain-words label, so
  "section rail" still finds Progress Track. Old *key* names (`progress-rail:`) are not added to the
  search words: they live in lint-core's `KEY_RENAMES`, which loads lazily, and the Studio's eager
  bundle should not pull it in for this; lint's `--fix` already rewrites an old key. Live follow tracks a row by its key and axis, not its
  label, so two keys that share an axis name (Edge) never ring each other's row; an axis row's help
  mark names its key too (More about Spectrum Edge), and a key without its own control is a labeled
  group, so a screen reader hears "Card Tags, Color". A settings change names its row by the key's
  display name (Pagination on), so the Live "changed" line and the row a follower sees agree.
- **Out of scope:** the Inline validation row is a workspace preference of the editor, not the deck's
  `validate:` key, so it keeps its own name; the Content tab's switches are `class:` words, not keys; the Slide panel's rows
  set slide modifiers; the object editors (Avatar, Icon, Image, Print) name a layout's fields. The
  title-case helpers in the Studio (`cap`, `titleCase`) name values (a stamp shape, a finish), not
  keys, so they stay. The playground's deck panel reads the same names.
- **A control's spoken name contains its row's name** (WCAG 2.5.3, Label in Name), so a voice user
  who says "click Pagination" reaches it: Pagination's switch is "Pagination", Progress Track's selects
  are "Choose progress track placement" and "style", Logo's are "Choose logo placement" and "show on".
  The command center relayed this ask on 2026-12-01 and it shipped in the same PR.

### Q1. `progress-rail:` → `progress-track:`; `tone: rail` → `stripe`

Two renames that share one reason (a "rail" is the progress track, so the word leaves the status
styles): the key `progress-rail:` becomes `progress-track:`, and the `tone:` (now `status-shape:`,
Q3) value `rail` becomes `stripe`. `progress-rail:` has no `rail` value of its own (its styles are
`dots` and `bar`, `lib/core/resolve-progress-rail.js`). It is the most-used key in this sweep:
17 repo decks.

### Q2. `bar` splits by meaning

- `progress-track: bar` → `line`.
- `eyebrow: bar` and `stamp-shape: bar` → `stroke`.

### Q3. `tone:` → `status-shape:`

It sets how the pass / warn / fail colors draw, and it pairs with `stamp-shape:`. Values after Q1:
`stripe`, `edge`, `glow`.

### Q4. `marks:` splits in two

- `chart-finish: pigment | etch | tone` — the finish axis.
- `tone` keeps its color-source word: `marks: tone ink` becomes `chart-finish: tone ink` (D11, owner
  chose A in the themes desk's session, relayed by the command center on 2026-11-23).
- A separate intensity key, `muted | vivid`. It sets how loud the pass / warn / fail status colors
  are across the deck, under any chart finish (`lib/core/resolve-marks.js`), so it is a status key,
  not only a chart key. **It is `color-intensity: muted | vivid`** (owner, 2026-11-22 00:09 UTC),
  over the other two options the dialog offered, `chart-intensity` ("suggests charts only") and
  `status-intensity` ("undersells the charts"). In the dialog's words, it "says what it changes
  (how strong colors are) for charts and status marks alike".

**This reverses an earlier rename.** `chart-finish:` is a retired key today: `deck-settings.js` lists
it as `kind: 'retired'` with rule `marks-renamed`, which tells authors to write `marks:`. The rule
is info-level and says the old key "still works", so decks that still write `chart-finish:` render
today. The Q4 PR
deletes that retired row and rule, makes `chart-finish:` live again with the narrower meaning (finish
only), and adds the new rule that migrates `marks:`. A deck that wrote `chart-finish: <intensity>`
before the earlier rename gets a lint error that names `color-intensity:`.

#### Q4 implementation map (scoped 2026-11-24 on `e15585e`)

**Classes follow the keys** (owner, 2026-11-24 01:15 UTC, relayed by the command center: "A: rename the classes too").
The rendered pixels do not change, but the class names inside exported HTML do, so the PR stops at the merge gate
for the owner's export sign-off on a demo deck rendered dark and light (CLAUDE.md, QUALITY BAR, export changes).

| Today | After |
|---|---|
| `marks: pigment\|etch\|tone` | `chart-finish: pigment\|etch\|tone` |
| `marks: … muted\|vivid` | `color-intensity: muted\|vivid` |
| `marks: tone ink\|accent` | `chart-finish: tone ink\|accent` (D11) |
| classes `marks-pigment` `marks-etch` `marks-tone` | `chart-finish-pigment` `chart-finish-etch` `chart-finish-tone` |
| classes `marks-ink` `marks-accent` | `chart-finish-ink` `chart-finish-accent` |
| classes `marks-muted` `marks-vivid` | `color-intensity-muted` `color-intensity-vivid` |
| key `chart-finish:` (retired, honored alias of `marks:`, rule `marks-renamed`) | live again, finish words only |
| per-slide `chart-finish-<word>` (honored aliases, `RENAMED_CLASSES` in lint-core) | the real class names; `chart-finish-muted` / `-vivid` move to `color-intensity-*` |

Where the work is (`git grep -lE "marks-(pigment|etch|tone|muted|vivid|ink|accent)"`, 30 files, plus about 17 that read
the key):

- **Engine.** `lib/core/resolve-marks.js` (rename it `resolve-chart-finish.js`, and add a `color-intensity` reader or
  one resolver for both), `lib/core/surface-registers.js`, `lib/core/front-matter-key.js`,
  `lib/integrations/markdown-it/plugins.js`, `lib/runtime/index.js`, `lib/export/player-core.mjs`,
  `lib/transformers/prose-projection.mjs`, `lib/layouts/index.js`.
- **CSS.** `tools/build-marks-css.js` (generates the finish rules from each chart manifest's `kernel.marks`; rename the
  generator and its output classes), `tools/build-css.js` (its ordering comment), `lib/base/base.tokens.css`
  (§ STATUS reads the intensity class).
- **Settings and lint.** `lib/core/deck-settings.js`: retire `marks`, make `chart-finish` live with finish words, add
  `color-intensity`. In `lib/authoring/lint-core.js`, `marks:` cannot be a plain `KEY_RENAMES` row because it splits
  in two. Add a small `marks:` rule beside the table: it writes `chart-finish:` with the finish and source words and
  `color-intensity:` with the intensity word. A deck that still writes `chart-finish: <intensity>` (the pre-#2887
  spelling) gets an error naming `color-intensity:`. Delete the `marks-renamed` rule and the honored
  `chart-finish-*` entries in `RENAMED_CLASSES`. Old per-slide `marks-*` classes become errors with fixes. Watch the
  studio `lintCoreGz` ceiling (168.7 of 168.9 KB after #3506): free bytes first.
- **Studio.** `docs/src/components/studio/marks-catalog.ts`, `marks-value.ts`, `theme-register.ts`, `slide-provenance.ts`,
  `SlideContext.tsx`, `docs/src/lib/marks-words.ts`, `docs/src/playground/snapshot-cache.js`. D3 relabels later; here
  only the key and classes they write.
- **Decks and docs.** `examples/marks-tone-source.md` (the only deck setting `marks:`), `lib/base/base.registers.docs.md`,
  `lib/base/base.modifiers.docs.md`, `engineering/chart-styling.md`, and the LFM 1.1 draft row for `marks:`.
- **Tests.** About 20 files, including `test/unit/parsing/resolve-marks.test.js`,
  `test/unit/components/marks-css.test.js`, `marks-finish-contrast.test.js`,
  `test/integration/parity/runtime-marks.test.js` and `test/unit/shard-weights.json` (its file names).
- **Themes.** None on `main` yet (#3470). If they land first, migrate `lib/presets/*/*.preset.json`.

**Built 2026-11-27 (PR #3510).** One reader joins the two keys into the value the stampers already took
(`chartFinishFromFrontMatter`), so every render path changed in one place. Each key gives only its own axes: an
intensity word under `chart-finish:` sets nothing and is a `marks-split` error, like the old key itself. `marks:` is a
`kind: 'retired'` row pointing at `marks-split`, whose `--fix` writes one line per new key and leaves out an axis the
deck already sets with a new key. The old classes are `RENAMED_CLASSES` errors with a fix. The alias table
`PRESET_KEY_ALIASES` went with the honored `chart-finish:` spelling, since nothing else used it. File names kept:
`examples/marks.md` and `examples/marks-tone-source.md`, so their nightly goldens stay keyed.

Verification this rename owes:
- the adversarial trio, because it revives a retired key with a new meaning (HARD RULE #25);
- an identity render, old source on `main` against new source on the branch, which must be pixel-identical (the
  HTML differs only in class names);
- the dark and light demo for the export sign-off;
- `lintCoreGz` under its ceiling.

### Q5. `mode:` → `drawing:`

Values: `boardroom` → `clean`, `sketch` stays, `sketch-clean` → `sketch-headings`. 8 repo decks set
`mode:` today.

### Q6. `logo-finish:` folds into `logo:`

`logo:` takes the file plus the axis words, in any order (rule 4): `logo: brand.svg top-left sm`.
The `logo-finish:` key goes away. 4 repo decks set it today.

### Q7. `cards:` — CLOSED: replaced by `align:`

`cards:` set what a card or tile row does with spare height, like flexbox `align-content`. The owner
was not sure of any name offered (`card-row-fill`, `card-row-align`, then `card-rows`,
`spare-height` and `row-align`, then `card-placement` and `card-spacing`): "this requires more
thought", then "we need to think more" (2026-11-22 00:09 UTC).

**Closed 2026-12-01** (owner, in the command center `session_01DPMMjJGtpsTwocwzBwapvt`: "close the cards question", event
`347fd4f6-7401-48e4-bb7b-50d346213b3e`). No rename is needed: one `align:` key now places content on
both axes and replaces the `cards:` register outright
(`engineering/decisions/2026-11-06-unified-align.md`, built in #2988). The key's words move to
`align:` (`cards: spread` → `align: spread`), the old classes map to `align-*` classes
(`cards-stretch` → `align-fill`, `cards-spread` → `align-spread`, `cards-center` → `align-middle`,
`cards-top` → `align-top`), and lint answers a `cards:` key with "Use `align:`"
(`lib/authoring/lint-core.js`).

### Q8. Repeated value words wait

Value words reused across keys (`ledger`, `classic`, `poster`, `plain`, `tone`, …) wait for a later
sweep. These PRs do not change them, which is why `tone` survives as a `chart-finish:` value after Q3
retires it as a key.

## 3. Out of scope here

- **`cover:` → `cover-layout:`** (D10, owner chose A in the themes desk's session, relayed on 2026-11-23).
  The themes desk ships it in its own cover PR, so it leaves this sweep.
- **The `spectrum*` keys** are settled and being renamed by the Themes Wave 1 session
  (`session_015KSkL4sc6jW8B6fZsc5HR9`). These PRs do not touch them. Where a rename here edits the
  same files (`deck-settings.js`, `lint-core.js`, the base docs), this session tells that one first.
- **Value words (Q8)** shipped later: §5. The `cards:` name (Q7) is closed: `align:` replaced the key.

## 4. How each rename ships

One PR per rename, in the order the owner set on 2026-11-23 (relayed by the command center and the
release desk): D2 (#3415), then `pagination:` with the rename table, then Q4 (it must land before the
release, so it goes early), then D1's six keys in ONE PR (the owner's call), then Q1, Q5 (with
sketch-headings), Q3, Q2, Q6, and D3 last. The release waits for all of them.

Each PR:

1. Renames the key or token in the engine and removes the old spelling (rule 5). It also renames
   the internal names that carry the old word (a resolver file such as `resolve-lift.js`, a vocab
   field such as `liftNames`, a constant such as `MODE_REGISTER`), so the code reads the way
   authors write (rule 3). The owner agreed twice on 2026-11-22: "i'm aligned" in the naming session
   (about 00:10 UTC), then "yes, rename internals too" in the command center (00:27 UTC).
2. Adds a ROW to `KEY_RENAMES` in `lib/authoring/lint-core.js` (HARD RULE #7), not a rule: the one
   `key-renamed` rule reads the table, so the old key is an error that names the new one, with a
   `--fix` rewrite (the owner chose one table over a rule per key, 2026-11-23). A rename the table
   cannot express (Q4's split) adds what it needs beside it. The `deck-settings.js` row for the old key becomes
   `kind: 'retired'` pointing at that rule, the pattern `guards-renamed` and `fonts-renamed` use.
3. Runs `lint:deck --fix` over every repo deck.
4. Updates `lib/base/*.docs.md` and the generated docs (`npm run build`).
5. Adds a `changelog.d/` fragment led by `**Breaking:**` (HARD RULE #10).
6. Migrates `lib/presets/*/*.preset.json` (#3470), or a theme silently stops setting the renamed
   key; #3470 adds a test that fails on a retired key.
7. Ships a demo deck where a rendered surface changes (HARD RULE #9). A pure rename whose rendered
   slides match byte for byte owes the identity evidence instead (`npm run identity:check`).
7. Goes to the owner with a checker-graded 🚦 card. This session never merges.

## 5. Value words (2026-12-02)

Rule 3 applied to VALUES: a word two settings or class families used with different meanings. The command center
listed the candidates from an inventory of 140 shared value words; the value-word session re-ran it, an adversarial trio
(red-team, inversion, checker) tested every name, and the owner approved the final table ("go value words", command
center event `65f0c73a-42f3-421c-a1fb-b07c91cad218`, 2026-12-02).

| Where | Old | New | Why the new word |
|---|---|---|---|
| `typography:` | `ledger` | `editorial` | `report` already means "flag only" on `fit:`; the `editorial` theme carries this set, as `classic` does |
| `typography:` | `poster` | `condensed` | Says what changes (Barlow Condensed); `poster` is also a `cover-layout:` word |
| `agenda:` style | `ledger` | `contents` | `rows` is a layout; `circles` numbers its stops too, so `numbered` would not tell them apart |
| `card-tag:` color | `plain` | `neutral` | |
| `cover-layout:` | `plain` | `centered` | |
| class | `table-plain` | `no-table-stripes` | Matches `no-table-reflow` |
| `image:` / `video:` frame | `unframed` | `bare` | One register cannot take `none` on two axes (the factory gives a word to its first axis); `bare` is the icon, spark and avatar frame word |
| `image:` / `video:` finish | `unfinished` | `none` | Matches `finish: none` |
| `spectrum:` / `card-spectrum:` weight | `band` | `thick` | |
| `image` / `scene` variant | `spotlight` | `full-bleed` | On a portrait deck tall photos take it, so `panorama` misdescribes it; `bleed` is a universal class |
| `kpi` variant | `spotlight` | `lead` | `hero` is a `claim:` word; team-profile `lead` already means "the first item takes the big cell" |
| `inventory` variant | `editorial` | `magazine` | Frees `editorial` for the theme and its type set |
| `word-cloud` variant | `spectrum` | `gradient` | `spectrum:` is a key; the title and closing `spectrum` (the cover stripe) stays |

Kept on purpose: `eyebrow: plain` (once the two others move, it is the only `plain`, and `eyebrow: none` would still print
the label), and `framed`, `corners`, `natural`, `stage`, `canvas`, `edge` and `clean`, each clear in its own setting.

**How it shipped** (the owner's method, 2026-12-02): a test deck using every old word, rendered light and dark first;
one anchored find-and-replace sweep (each pattern tied to its context, never the bare word); the Studio reads the new
words from the engine's own lists; the deck re-rendered and compared pixel for pixel (identical); lint and `--fix` in the
same commit. Lint: value-only `KEY_RENAMES` rows for the front matter, `RENAMED_CLASSES` rows for the classes, and
`RENAMED_VARIANTS` in `lib/authoring/lint-core.js` for a variant renamed per layout (`spotlight` goes two ways).
Demo deck: `examples/value-word-renames.md`.

