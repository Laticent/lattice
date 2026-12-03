# Workflow — the two-renderer rule

## Two-renderer rule

**New authoring transforms ship against the owned `lib/engine`** (the
`lattice` CLI/emulator **and** the docs playground) — that's the canonical,
required path. Do not close a feature branch until the engine carries the
transform and the integration tier — including the per-component
semantic-invariant suite — passes.

A `lattice-runtime.js` DOM mirror (the vscode Marp preview **and** the
published-HTML runtime) is **opt-in, not mandatory**. Add one only when an
author genuinely needs the transform to look right mid-draft in the vscode
Marp preview — which runs raw marp-core, not the owned engine, so it never
sees anything `lib/engine` does at render time (`engineering/gotchas.md`
"VS Code / marp-vscode") — or when the published-HTML runtime path needs it.
Every mirror added under this rule (from 2026-07-09 forward) carries a
comment naming its sunset condition (e.g. "drop once Studio live-preview
covers this"). When you DO add or touch a mirror, route the shared logic
through `lib/integrations/markdown-it/plugins.js` + `lib/transformers/*`
kernels so the two paths can't silently drift — don't hand-roll a second copy
of the same behavior. **If you skip a mirror and know the transform won't
render correctly in the VS Code preview as a result**, log it in
`engineering/gotchas.md`'s "Known preview gaps" register — nothing automated
catches this, so that one line is the only thing standing between "opt-in"
and "silently rotting."

This demotes what used to be "every transform MUST land in both kernels,
forever, no removal path" — that mandatory-dual-path policy was the one
*regenerative* source of Marp-legacy coupling this codebase carried: it
manufactured a new duplicate-path cost on every future component regardless
of whether any author actually needed the mirror. See
`engineering/decisions/2026-07-09-marp-legacy-audit.md` §5 for the full
reasoning. Existing mirrors already in `lattice-runtime.js` are **not**
ripped out by this change — they stay until a case-by-case call to sunset
each one, tracked in that doc's backlog (§6).

The owned engine is canonical (the marp-parity gate was retired in P4; Marp
is no longer a render path). The one remaining Marp surface is **Export to
Marp** (`lib/export/marp-bundle.js`) — a one-way bundle for recipients, NOT a
Lattice render path, so it isn't a third renderer to keep in parity.

**A floor this rule never touches:** manually wiring `dist/lattice-runtime.js`
+ `dist/lattice.css` + a registered theme + correct front matter into VS
Code's Marp extension (or any Marp tool) — the README.md "Embed in a
browser" recipe — stays a supported path regardless of which transforms get
a runtime mirror going forward. Opt-in only governs whether *new* authoring
transforms chase mirror parity by default; it never means pulling the
runtime/CSS bundles out of `dist/` or breaking that manual recipe.

**Know what a mirror buys, and where.** A `lattice-runtime.js` mirror makes a
transform work wherever the runtime actually EXECUTES: the exported HTML, and
marp-cli's `npm run pdf` / `npm run html` (it drives a real headless browser).
Whether it also helps the marp-vscode PREVIEW pane is unsettled — that webview
is believed to block script execution (`engineering/gotchas.md` § "Does the
marp-vscode webview execute `<script>`?"), but the claim has never been tested here and a field report
contradicts it. Don't plan a mirror around the preview either way.
Two further requirements are easy to miss and were silently unmet until
#1256: raw HTML must be enabled (for marp-cli, the bundle's `marp.config.cjs`
allowlist or the kit's `html: true`; `markdown.marp.html: "all"` for the
extension) or the runtime `<script>` tags
are ESCAPED into visible text, and a rule whose selector LEADS with
`:is(section…)` is dead in any Marp render — see the same doc's two entries.
