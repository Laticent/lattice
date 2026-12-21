/**
 * lint-subject-decks — the decks whose lint warning IS their subject, and the one rule each is
 * exempt from.
 *
 * A demo deck that shows what a chart does with a mistyped value has to carry the mistyped value,
 * so the rule that names it fires by design. Coaching the deck to fix it would delete what it
 * demonstrates. Each entry exempts ONE deck from ONE rule; every other rule still applies.
 *
 * Read, never repeated (HARD RULE #1), by every consumer that would otherwise fail on it:
 *   - tools/lint-deck.js (`--strict`, so `lint:deck:all` in CI and the pre-commit hook)
 *   - test/unit/components/lint-deck.test.js (the lint-clean corpus test, which also fails on a
 *     stale entry: a sanctioned rule that no longer fires on its deck)
 *   - tools/score-variance.js (the craft-variance corpus, which assumes lint-clean decks)
 *
 * The typed-glyph decks have their own list, SANCTIONED_GLYPH_DECKS in tools/check-ownership.js,
 * because the ownership gate also counts their glyphs against a budget.
 */
const SANCTIONED_SUBJECT_DECKS = Object.freeze([
  {
    file: 'examples/state-chart-stress.md',
    rule: 'uncovered-glyph',
    why: 'its CJK state labels test how a state chart sizes and centers wide text; Lattice ships no CJK font by the owner\'s call (2026-11-29), so the warning that they draw in the host\'s font is true and the labels are the point',
  },
  {
    file: 'examples/chart-malformed-numbers.md',
    rule: 'chart-value-malformed',
    why: 'the demo deck for followups.d/2609-p2: it shows a chart drawing no value for `--5`, `(840` and `1,2,3`, so the warning is the point',
  },
  {
    file: 'examples/web-images.md',
    rule: 'web-image',
    why: 'the demo deck for web images: it shows the placeholder an image from another site becomes, so every slide that carries one is the point (security spine S1)',
  },
  {
    file: 'examples/link-safety.md',
    rule: 'link-text-address',
    why: 'the demo deck for deck links (owner decision 2026-12-18): its last slide shows a link whose text names one address and goes to another, so the warning that says so is the point',
  },
  {
    file: 'examples/link-safety.md',
    rule: 'link-refused',
    why: 'the demo deck for deck links (owner decision 2026-12-18): its "Plain text, on purpose" slide shows the addresses a deck may not link to, so the warning that names them is the point',
  },
  {
    file: 'examples/chart-theme-gallery/README.md',
    rule: 'link-refused',
    why: 'a README read on GitHub, not a deck: its relative links open the gallery PDFs beside it there, which is right for a README; as a deck those links would draw as plain text, and the warning says so',
  },
  {
    file: 'examples/styles-device-check.md',
    rule: 'web-image',
    why: 'its "A blocked web image" slide checks the placeholder on each device, so the web image is the point (security spine S1)',
  },
  {
    file: 'examples/plugin-sandbox-tour.md',
    rule: 'web-image',
    why: 'its "clickable task" slides show Mermaid `click` links to a web page; the renderer counts a diagram address as a web reference, so the warning that says so is the point (security spine S2)',
  },
  {
    file: 'examples/slide-titles.md',
    rule: 'title-missing',
    why: 'the demo deck for slide and pane titles (engineering/decisions/2026-12-11-lente-deck-state-machine.md §3.4): its untitled big number, quote and pane show the warning, its guess and the Studio\'s title field with Done, so the warning is the point',
  },
  {
    file: 'examples/title-runs.md',
    rule: 'title-marks',
    why: 'the demo deck for a title\'s runs (engineering/decisions/2026-12-20-title-text-and-runs.md): its "launch moves" slide shows that a strikethrough carries over to the Studio\'s lists of titles, so the struck word is the point',
  },
  // `empty-section` (two dividers in a row) became a warning on 2026-11-08
  // (engineering/decisions/2026-11-08-anchor-chrome.md). These decks stack dividers on purpose:
  {
    file: 'lib/components/anchor/divider/divider.gallery.md',
    rule: 'empty-section',
    why: 'the divider\'s own specimen gallery: it shows each variant back to back, so consecutive dividers are the point',
  },
  {
    file: 'examples/divider-numbered.md',
    rule: 'empty-section',
    why: 'it shows a dark and a light numbered divider in a row continuing one count, so the two dividers side by side are the point',
  },
  {
    file: 'examples/deck-logo-canvas.md',
    rule: 'empty-section',
    why: 'it shows the logo on a dark divider and on a `divider light` side by side, one canvas each, so the pair is the point',
  },
  {
    file: 'test/integration/baseline-decks/gallery.md',
    rule: 'empty-section',
    why: 'a long-running baseline gallery (HARD RULE #8): its divider specimens sit together and its PDF page count is a baseline, so restructuring it is a separate graduation commit, not this rule\'s',
  },
  {
    file: 'lib/components/legal/legal.gallery.md',
    rule: 'empty-section',
    why: 'a component specimen gallery: its `divider light` is the gallery\'s lede, not a section, and the gallery has no section rail to mislead',
  },
]);

/** Is this finding on `rel` (a repo-relative path) one its deck is sanctioned to carry? */
function isSubjectFinding(rel, rule) {
  return SANCTIONED_SUBJECT_DECKS.some((d) => d.file === rel && d.rule === rule);
}

module.exports = { SANCTIONED_SUBJECT_DECKS, isSubjectFinding };
