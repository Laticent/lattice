/**
 * lib/core/deck-settings.js — THE table of deck front-matter keys.
 *
 * One row per key a deck's front matter may carry: what kind of value it takes, where its
 * accepted values come from, which lint rule reports a wrong one, where the Studio shows it,
 * and the one-line description the editor, the reference page and the JSON Schema print.
 *
 * Until 2026-10-16 the same surface was listed in four hand-written places that checked only
 * each other: the Studio's key list (docs/src/lib/front-matter-keys.ts), the
 * reference page's table (docs/src/lib/front-matter-docs.ts), LFM 1.1 §2.3 and
 * lib/base/base.registers.docs.md. None of them was engine-side, so the linter could not
 * tell a typo from a key: `finsh: halo` and `themee: x` linted clean while the deck silently
 * lost its finish and theme. Those two Studio files are now views of this table, the linter
 * reads it (`unknown-key`, and `unknown-<key>` for a value), and `tools/build-front-matter-schema.js`
 * derives a JSON Schema from it. Record: engineering/decisions/2026-10-15-conformance-harness.md
 * §9 phase 1.
 *
 * The rows hold FACTS only. Their words (the description, the Studio location, the per-slide form,
 * the scope, the free-form value text) live beside them in lib/core/deck-settings.prose.js, joined
 * by `withProse`: lint-core needs none of the words, and it ships in a route-budgeted browser chunk.
 *
 * A LEAF, deliberately: no `require`. The docs dev server serves `lib/` CommonJS to the
 * browser only when it requires nothing (docs/src/plugins/vite-cjs-lib-dev.mjs), and the
 * Studio imports this file. So a value list that lives in a resolver is named, not copied:
 * `vocab: 'headingRuleNames'` points at the lint vocab field `lib/authoring/lint.js` `buildVocab`
 * fills from `lib/core/resolve-heading-rule.js` `HEADING_RULE_NAMES`. A list no resolver exports sits here
 * as `values`.
 *
 * Fields:
 *   key       the key, as written before the colon
 *   kind      register (one word from a list) · axis (one word per axis) · flag · text ·
 *             number · path · css · list · map · directive (a Marpit directive applied to
 *             every slide) · marp (Marp metadata Lattice accepts and ignores) · retired
 *             (a dedicated rule reports it)
 *   file      true when the value leads with a file and the words follow (`logo: brand.svg top-left`)
 *   vocab     the lint vocab field holding the accepted values
 *   values    the accepted values, when no resolver exports them
 *   complete  values the editor offers when the reader is looser than a closed list
 *   rule      the lint rule that reports a wrong value (or, for `retired`, the key itself)
 *   caseSensitive  true when the key's reader compares the value exactly (`theme:`, `size:`,
 *             `player-motion:`), so lint must not fold case either
 *   onUnknown what a wrong value does, when it is not "uses the default"
 *   generic   true when that rule is the table-driven one in lint-core
 *             (`findUnknownSettingValues`), false/absent when a dedicated rule owns it
 *   spec      the LFM 1.0 section that specifies the key (4.2, registers and settings)
 *   replacement  for a `retired` row: what replaces it, as the settings registry publishes it (LFM 1.0 §2.1): a key,
 *             two keys separated by a space when one key split in two, or a note (`@say`) when a key became a note
 *   offer     false to keep the key out of autocomplete and the reference page (default true)
 *   docs      for a key the reference page does not list: the doc that describes it
 *   group · default   the reference page's group and default column
 *   label     the key's display name in the Studio (Card Lift for `card-lift`): every settings
 *             row, help mark and `studio:` path reads it through `settingLabel`, never a
 *             hand-typed copy. Every live row carries one; a retired row does not. English
 *             first; a translation would map these. (engineering/decisions/
 *             2026-11-21-plain-english-key-renames.md §D3)
 *   axisLabels  for a key with axes, each axis's display name (backdrop: Strength, Mask)
 *   (info · studio · slide · scope · valuesText live in deck-settings.prose.js)
 *
 * Plugin-declared registers (`icon:`, `avatar:`) are NOT rows: a plugin adds them as data
 * (lib/plugins/registers.generated.js), so `withPluginRegisters` appends them, and a new
 * plugin register enrolls itself.
 */

/**
 * @typedef {object} DeckSetting
 * @property {string} key
 * @property {string} [label]
 * @property {Record<string, string>} [axisLabels]
 * @property {string} kind
 * @property {string} group
 * @property {string} info
 * @property {string} default
 * @property {string} [vocab]
 * @property {ReadonlyArray<string>} [values]
 * @property {ReadonlyArray<string>} [complete]
 * @property {string} [rule]
 * @property {boolean} [generic]
 * @property {boolean} [caseSensitive]
 * @property {string} [onUnknown]
 * @property {string} [spec]
 * @property {boolean} [offer]
 * @property {string} [docs]
 * @property {string} [studio]
 * @property {string} [slide]
 * @property {string} [scope]
 * @property {string} [valuesText]
 * @property {string|null} [plugin]
 */

const { DEFAULT_PALETTE } = require('./default-palette');

/** Every key a deck's front matter may carry, in the Studio's panel order. @type {ReadonlyArray<DeckSetting>} */
const DECK_SETTINGS = Object.freeze([
  { key: 'title', label: 'Title', kind: 'text', group: 'general', default: 'the first heading' },
  { key: 'lfm', label: 'LFM Version', kind: 'text', rule: 'lfm-version', group: 'developer', default: '1.0' },
  { key: 'theme', label: 'Theme', kind: 'register', vocab: 'themeNames', rule: 'unknown-theme', generic: true, caseSensitive: true, onUnknown: 'the command line stops with "palette not found"; other surfaces use the default palette', group: 'look', default: DEFAULT_PALETTE },
  { key: 'lang', label: 'Language', kind: 'text', group: 'general', default: 'en' },
  { key: 'ai-lang', label: 'AI Language', kind: 'text', group: 'general', default: 'follows lang' },
  { key: 'size', label: 'Size', kind: 'register', vocab: 'sizeNames', rule: 'unknown-size', generic: true, caseSensitive: true, group: 'look', default: 'hd' },
  { key: 'split', label: 'Split', kind: 'register', rule: 'unknown-split', spec: '4.2', vocab: 'splitNames', group: 'general', default: 'headings' },
  { key: 'profile', label: 'Profile', kind: 'text', complete: ['general', 'teaching', 'mission'], group: 'developer', default: 'general' },
  { key: 'inline-code', label: 'Inline Code', kind: 'register', rule: 'unknown-inline-code', spec: '4.2', vocab: 'inlineCodeNames', group: 'general', default: 'rich' },
  { key: 'glossary', label: 'Glossary', kind: 'register', values: ['auto', 'off'], rule: 'unknown-glossary', generic: true, group: 'general', default: 'off' },
  { key: 'class', label: 'Class', kind: 'list', group: 'general', default: 'none' },
  { key: 'validate', label: 'Validate', kind: 'flag', complete: ['on', 'off'], group: 'developer', default: 'on' },
  { key: 'preset', label: 'Preset', kind: 'register', rule: 'unknown-preset', spec: '4.2', vocab: 'presetNames', group: 'look', default: 'classic' },
  { key: 'color-mode', label: 'Color Mode', kind: 'register', rule: 'unknown-color-mode', spec: '4.2', vocab: 'colorModeNames', group: 'look', default: 'the theme’s own' },
  { key: 'drawing', label: 'Drawing', kind: 'register', rule: 'unknown-drawing', spec: '4.2', vocab: 'drawingNames', group: 'look', default: 'clean' },
  { key: 'finish', label: 'Finish', kind: 'register', rule: 'unknown-finish', spec: '4.2', vocab: 'finishNames', group: 'look', default: 'none' },
  { key: 'finish-override', label: 'Finish Override', kind: 'map', group: 'look', default: 'none' },
  { key: 'backdrop', label: 'Backdrop', axisLabels: { strength: 'Strength', mask: 'Mask' }, kind: 'axis', rule: 'unknown-backdrop', spec: '4.2', vocab: 'backdropNames', group: 'look', default: 'the finish\'s own' },
  { key: 'card-tag', label: 'Card Tags', axisLabels: { color: 'Color', size: 'Size', placement: 'Placement', align: 'Text' }, kind: 'axis', rule: 'unknown-card-tag', spec: '4.2', vocab: 'cardTagNames', group: 'look', default: 'the component\'s own' },
  { key: 'image-card', label: 'Image Card', axisLabels: { placement: 'Placement', backing: 'Backing', ink: 'Ink', size: 'Size', density: 'Density', shape: 'Shape' }, kind: 'axis', rule: 'unknown-image-card', spec: '4.2', vocab: 'imageCardNames', group: 'look', default: 'bottom-left solid md regular' },
  { key: 'cover-layout', label: 'Cover Layout', axisLabels: { surface: 'Surface', composition: 'Composition' }, kind: 'axis', rule: 'unknown-cover-layout', spec: '4.2', vocab: 'coverLayoutNames', group: 'look', default: 'inverse centered' },
  { key: 'agenda', label: 'Agenda', axisLabels: { style: 'Style', pages: 'Page Numbers' }, kind: 'axis', rule: 'unknown-agenda', spec: '4.2', vocab: 'agendaNames', group: 'look', default: 'contents pages' },
  { key: 'card-lift', label: 'Card Lift', kind: 'register', rule: 'unknown-card-lift', spec: '4.2', vocab: 'cardLiftNames', group: 'look', default: 'off' },
  { key: 'chart-finish', label: 'Chart Finish', kind: 'axis', rule: 'unknown-chart-finish', spec: '4.2', vocab: 'chartFinishNames', group: 'look', default: 'pigment' },
  { key: 'color-intensity', label: 'Color Intensity', kind: 'register', rule: 'unknown-color-intensity', spec: '4.2', vocab: 'colorIntensityNames', group: 'look', default: 'muted' },
  { key: 'venue', label: 'Venue', kind: 'register', rule: 'unknown-venue', spec: '4.2', vocab: 'venueNames', group: 'look', default: 'laptop (16:9), phone (square, tall)' },
  { key: 'typography', label: 'Typography', kind: 'register', rule: 'unknown-typography', generic: true, spec: '4.2', vocab: 'typographyNames', group: 'look', default: 'classic' },
  { key: 'align', label: 'Align', axisLabels: { vertical: 'Vertical', horizontal: 'Horizontal' }, kind: 'axis', rule: 'unknown-align', spec: '4.2', vocab: 'alignNames', group: 'look', default: 'each component decides' },
  { key: 'slide-corners', label: 'Slide Corners', kind: 'register', rule: 'unknown-slide-corners', spec: '4.2', vocab: 'slideCornersNames', group: 'look', default: 'square' },
  { key: 'claim', label: 'Claim', kind: 'register', rule: 'unknown-claim', spec: '4.2', vocab: 'claimNames', group: 'look', default: 'framed' },
  { key: 'fit', label: 'Fit', kind: 'register', rule: 'unknown-fit', spec: '4.2', vocab: 'fitNames', group: 'look', default: 'pack' },
  { key: 'header', label: 'Header', kind: 'text', group: 'chrome', default: 'none' },
  { key: 'footer', label: 'Footer', kind: 'text', group: 'chrome', default: 'none' },
  { key: 'pagination', label: 'Pagination', kind: 'flag', complete: ['true', 'false'], rule: 'pagination-unsupported-value', group: 'chrome', default: 'true' },
  { key: 'meta', label: 'Meta', kind: 'text', group: 'chrome', default: 'none' },
  { key: 'logo', label: 'Logo', axisLabels: { placement: 'Placement', color: 'Color', size: 'Size', scope: 'Show On' }, kind: 'axis', file: true, rule: 'unknown-logo', spec: '4.2', vocab: 'logoNames', group: 'chrome', default: 'none · top-right auto md all' },
  { key: 'logo-finish', kind: 'retired', replacement: 'logo', offer: false, rule: 'key-renamed', group: 'chrome', default: 'none' },
  { key: 'progress-track', label: 'Progress Track', axisLabels: { placement: 'Placement', style: 'Style' }, kind: 'axis', rule: 'unknown-progress-track', spec: '4.2', vocab: 'progressTrackNames', group: 'chrome', default: 'right dots on' },
  { key: 'logo-style', kind: 'retired', replacement: 'logo', offer: false, rule: 'retired-logo-key', group: 'chrome', default: 'none' },
  { key: 'logo-on', kind: 'retired', replacement: 'logo', offer: false, rule: 'retired-logo-key', group: 'chrome', default: 'none' },
  { key: 'logo-scale', kind: 'retired', replacement: 'logo', offer: false, rule: 'retired-logo-key', group: 'chrome', default: 'none' },
  { key: 'logo-x', kind: 'retired', replacement: 'logo', offer: false, rule: 'retired-logo-key', group: 'chrome', default: 'none' },
  { key: 'logo-y', kind: 'retired', replacement: 'logo', offer: false, rule: 'retired-logo-key', group: 'chrome', default: 'none' },
  { key: 'spectrum', label: 'Spectrum', axisLabels: { edge: 'Edge', weight: 'Weight' }, kind: 'axis', rule: 'unknown-spectrum', spec: '4.2', vocab: 'spectrumNames', group: 'accent', default: 'rainbow top regular' },
  { key: 'card-spectrum', label: 'Card Spectrum', axisLabels: { edge: 'Edge', weight: 'Weight' }, kind: 'axis', rule: 'unknown-card-spectrum', spec: '4.2', vocab: 'cardSpectrumNames', group: 'accent', default: 'off left regular' },
  { key: 'trim-spectrum', label: 'Trim Spectrum', kind: 'axis', rule: 'unknown-trim-spectrum', spec: '4.2', vocab: 'trimSpectrumNames', group: 'accent', default: 'quiet' },
  { key: 'spectrum-edge', kind: 'retired', replacement: 'spectrum', offer: false, rule: 'retired-spectrum-key', group: 'accent', default: 'none' },
  { key: 'spectrum-card', kind: 'retired', replacement: 'card-spectrum', offer: false, rule: 'retired-spectrum-key', group: 'accent', default: 'none' },
  { key: 'spectrum-card-edge', kind: 'retired', replacement: 'card-spectrum', offer: false, rule: 'retired-spectrum-key', group: 'accent', default: 'none' },
  { key: 'spectrum-trim', kind: 'retired', replacement: 'trim-spectrum', offer: false, rule: 'retired-spectrum-key', group: 'accent', default: 'none' },
  { key: 'heading-rule', label: 'Heading Rule', kind: 'register', rule: 'unknown-heading-rule', spec: '4.2', vocab: 'headingRuleNames', group: 'accent', default: 'auto' },
  { key: 'eyebrow', label: 'Eyebrow', kind: 'register', rule: 'unknown-eyebrow', spec: '4.2', vocab: 'eyebrowNames', group: 'accent', default: 'plain' },
  { key: 'headline-align', label: 'Headline Align', kind: 'register', rule: 'unknown-headline-align', spec: '4.2', vocab: 'headlineAlignNames', group: 'accent', default: 'auto' },
  { key: 'stamp-shape', label: 'Stamp Shape', kind: 'register', rule: 'unknown-stamp-shape', spec: '4.2', vocab: 'stampShapeNames', group: 'accent', default: 'tab' },
  { key: 'status-shape', label: 'Status Shape', kind: 'register', rule: 'unknown-status-shape', spec: '4.2', vocab: 'statusShapeNames', group: 'accent', default: 'stripe' },
  { key: 'motion', label: 'Motion', kind: 'register', values: ['on', 'off'], rule: 'unknown-motion', generic: true, group: 'motion', default: 'off' },
  { key: 'motion-style', label: 'Motion Style', kind: 'register', values: ['build', 'together', 'rise'], rule: 'unknown-motion-style', generic: true, group: 'motion', default: 'build' },
  { key: 'motion-speed', label: 'Motion Speed', kind: 'register', values: ['auto', 'slow', 'normal', 'fast'], rule: 'unknown-motion-speed', generic: true, group: 'motion', default: 'auto' },
  { key: 'player-motion', label: 'Player Motion', kind: 'register', values: ['off'], rule: 'unknown-player-motion', generic: true, caseSensitive: true, group: 'motion', default: 'follows motion' },
  { key: 'pace', label: 'Pace', kind: 'register', rule: 'unknown-pace', spec: '4.2', vocab: 'paceNames', group: 'speech', default: 'natural' },
  { key: 'delivery', label: 'Delivery', kind: 'register', rule: 'unknown-delivery', spec: '4.2', vocab: 'deliveryNames', group: 'speech', default: 'restrained' },
  { key: 'terms', label: 'Terms', kind: 'map', group: 'speech', default: 'none' },
  { key: 'lexicon', kind: 'retired', replacement: 'terms', offer: false, rule: 'terms-key-renamed', group: 'speech', default: 'none' },
  { key: 'acronyms', kind: 'retired', replacement: 'terms', offer: false, rule: 'terms-key-renamed', group: 'speech', default: 'none' },
  { key: 'say', kind: 'retired', replacement: '@say', offer: false, rule: 'note-key-retired', group: 'speech', default: 'none' },
  { key: 'style', label: 'Style', kind: 'css', group: 'raw', default: 'none' },
  { key: 'color', label: 'Color', kind: 'css', group: 'raw', default: 'the theme’s' },
  { key: 'backgroundColor', label: 'Background Color', kind: 'css', group: 'raw', default: 'the theme’s' },
  { key: 'backgroundImage', label: 'Background Image', kind: 'css', group: 'raw', default: 'none' },
  { key: 'backgroundPosition', label: 'Background Position', kind: 'css', group: 'raw', default: 'center' },
  { key: 'backgroundRepeat', label: 'Background Repeat', kind: 'css', group: 'raw', default: 'no-repeat' },
  { key: 'backgroundSize', label: 'Background Size', kind: 'css', group: 'raw', default: 'cover' },
  { key: 'debug', label: 'Debug', kind: 'list', rule: 'unknown-debug-facet', group: 'developer', default: 'off' },
  { key: 'present', label: 'Present', kind: 'flag', complete: ['true', 'false'], rule: 'bad-render-target-value', group: 'export', default: 'false' },
  { key: 'read', label: 'Read', kind: 'flag', complete: ['true', 'false'], rule: 'bad-render-target-value', group: 'export', default: 'false' },
  { key: 'fluid', label: 'Fluid', kind: 'flag', complete: ['true', 'false'], rule: 'bad-render-target-value', group: 'export', default: 'false' },
  { key: 'font-embedding', label: 'Font Embedding', kind: 'text', complete: ['exact', 'used', 'full', 'system', 'exact-emoji', 'used-emoji', 'full-emoji', 'system-emoji'], rule: 'unknown-font-embedding', group: 'export', default: 'used exact-emoji' },
  { key: 'images', label: 'Images', kind: 'text', complete: ['optimized', 'original'], rule: 'unknown-images', group: 'export', default: 'optimized' },
  { key: 'player', label: 'Player', kind: 'flag', complete: ['true', 'false'], rule: 'bad-render-target-value', group: 'export', default: 'false' },
  // Keys the Studio's key list did not carry. Found by reading every front-matter reader
  // (2026-10-16 inventory); each is read by the engine, a surface or the linter.
  { key: 'plugins', label: 'Plugins', kind: 'list', vocab: 'pluginNames', rule: 'unknown-plugin', spec: '4.2', group: 'general', default: 'the built-in set' },
  { key: 'greeting', label: 'Greeting', kind: 'text', rule: 'unknown-bookend-placeholder', spec: '4.2', group: 'speech', default: 'none', complete: ['true', 'off'] },
  { key: 'closing', label: 'Closing', kind: 'text', rule: 'unknown-bookend-placeholder', spec: '4.2', group: 'speech', default: 'none', complete: ['true', 'off'] },
  { key: 'code', label: 'Code', kind: 'text', group: 'look', default: 'none' },
  { key: 'build', label: 'Build', kind: 'directive', offer: false, group: 'raw', default: 'none', docs: 'lib/base/base.docs.md' },
  { key: 'focus', label: 'Focus', kind: 'directive', offer: false, group: 'raw', default: 'none', docs: 'lib/base/base.docs.md' },
  { key: 'focusStyle', label: 'Focus Style', kind: 'directive', offer: false, group: 'raw', default: 'none', docs: 'lib/base/base.docs.md' },
  { key: 'track', label: 'Track', kind: 'directive', offer: false, group: 'raw', default: 'none', docs: 'lib/components/anchor/topic/topic.docs.md' },
  { key: 'lenses', label: 'Lenses', kind: 'map', offer: false, group: 'developer', default: 'none', docs: 'design/skills/lens.md' },
  { key: 'lens-default', label: 'Lens Default', kind: 'text', offer: false, group: 'developer', default: 'none', docs: 'design/skills/lens.md' },
  { key: 'lens-defaults', label: 'Lens Defaults', kind: 'text', offer: false, group: 'developer', default: 'on', docs: 'design/skills/lens.md' },
  // Marp metadata. A Marp deck carries these; Lattice reads none of them, and a warning on
  // a valid Marp key would teach authors to ignore the warning.
  { key: 'marp', label: 'Marp', kind: 'marp', offer: false, group: 'raw', default: 'none' },
  { key: 'headingDivider', label: 'Heading Divider', kind: 'marp', offer: false, group: 'raw', default: 'none' },
  { key: 'math', label: 'Math', kind: 'marp', offer: false, group: 'raw', default: 'none' },
  { key: 'description', label: 'Description', kind: 'marp', offer: false, group: 'raw', default: 'none' },
  { key: 'author', label: 'Author', kind: 'marp', offer: false, group: 'raw', default: 'none' },
  { key: 'keywords', label: 'Keywords', kind: 'marp', offer: false, group: 'raw', default: 'none' },
  { key: 'url', label: 'URL', kind: 'marp', offer: false, group: 'raw', default: 'none' },
  { key: 'transition', label: 'Transition', kind: 'marp', offer: false, group: 'raw', default: 'none' },
  { key: 'image', label: 'Image', kind: 'marp', offer: false, group: 'raw', default: 'none' },
  // Retired keys. Each has its own rule that names the migration, so `unknown-key` stays
  // quiet about them rather than saying "check the spelling" of a correctly spelled key.
  { key: 'paginate', kind: 'retired', replacement: 'pagination', offer: false, rule: 'key-renamed', group: 'chrome', default: 'none' },
  { key: 'guards', kind: 'retired', replacement: 'fit', offer: false, rule: 'key-renamed', group: 'look', default: 'none' },
  { key: 'tag', kind: 'retired', replacement: 'card-tag', offer: false, rule: 'key-renamed', group: 'look', default: 'none' },
  { key: 'lift', kind: 'retired', replacement: 'card-lift', offer: false, rule: 'key-renamed', group: 'look', default: 'none' },
  { key: 'corners', kind: 'retired', replacement: 'slide-corners', offer: false, rule: 'key-renamed', group: 'look', default: 'none' },
  { key: 'rule', kind: 'retired', replacement: 'heading-rule', offer: false, rule: 'key-renamed', group: 'accent', default: 'none' },
  { key: 'headline', kind: 'retired', replacement: 'headline-align', offer: false, rule: 'key-renamed', group: 'accent', default: 'none' },
  { key: 'stamp', kind: 'retired', replacement: 'stamp-shape', offer: false, rule: 'key-renamed', group: 'accent', default: 'none' },
  { key: 'mode', kind: 'retired', replacement: 'drawing', offer: false, rule: 'key-renamed', group: 'look', default: 'none' },
  { key: 'tone', kind: 'retired', replacement: 'status-shape', offer: false, rule: 'key-renamed', group: 'accent', default: 'none' },
  { key: 'progress-rail', kind: 'retired', replacement: 'progress-track', offer: false, rule: 'key-renamed', group: 'chrome', default: 'none' },
  { key: 'marks', kind: 'retired', replacement: 'chart-finish color-intensity', offer: false, rule: 'marks-split', group: 'look', default: 'none' },
  { key: 'autosplit', kind: 'retired', offer: false, rule: 'autosplit-retired', group: 'look', default: 'none' },
  { key: 'captions', kind: 'retired', replacement: '@say', offer: false, rule: 'note-key-retired', group: 'speech', default: 'none' },
  { key: 'fonts', kind: 'retired', replacement: 'font-embedding', offer: false, rule: 'key-renamed', group: 'export', default: 'none' },
  { key: 'cover', kind: 'retired', replacement: 'cover-layout', offer: false, rule: 'key-renamed', group: 'look', default: 'none' },
  { key: 'form', kind: 'retired', offer: false, rule: 'retired-form-key', group: 'look', default: 'none' },
  { key: 'overflow-marker', kind: 'retired', offer: false, rule: 'stray-overflow-marker', group: 'developer', default: 'none' },
]);

/**
 * The rows plus one per plugin-declared register (`icon:`, `avatar:`), built from the
 * plugin registry's data — `[{ key, plugin, axes: [{ axis, names }] }]`, the shape of
 * lib/plugins/registers.generated.js `PLUGIN_REGISTERS` and of the lint vocab's
 * `pluginRegisters` (`{ key, names, axes: { axis: names } }`); both are accepted.
 *
 * @param {ReadonlyArray<any>} [pluginRegisters]
 * @returns {ReadonlyArray<DeckSetting>}
 */
function withPluginRegisters(pluginRegisters) {
  const own = new Set(DECK_SETTINGS.map((r) => r.key));
  const added = [];
  for (const r of pluginRegisters || []) {
    if (!r || own.has(r.key)) continue;
    own.add(r.key);
    const axes = Array.isArray(r.axes) ? r.axes.map((a) => [a.axis, [...a.names]]) : Object.entries(r.axes || {}).map(([a, n]) => [a, [...n]]);
    const names = axes.flatMap(([, n]) => n);
    const axisText = axes.map(([a, n]) => `${a} (${n.join(' / ')})`).join(', ');
    added.push(Object.freeze({
      key: r.key, kind: 'axis', values: names, rule: `unknown-${r.key}`, spec: '4.2', plugin: r.plugin || null,
      group: 'look', default: axes.map(([, n]) => n[0]).join(' '), slide: `<!-- @meta{class=${r.key}-<value>} -->`,
      valuesText: `up to one word per axis: ${axisText}`,
      info: `The deck's default for inline ${r.key}s — up to one word per axis: ${axisText}.`,
    }));
  }
  return Object.freeze([...DECK_SETTINGS, ...added]);
}

const BY_KEY = new Map(DECK_SETTINGS.map((r) => [r.key, r]));

/** The row for `key`, or null. @returns {DeckSetting|null} */
function deckSetting(key) {
  return BY_KEY.get(key) || null;
}

/** True when `key` is a known front-matter key (a plugin register counts when its list is passed). @param {string} key @param {ReadonlyArray<any>} [pluginRegisters] */
function isDeckSettingKey(key, pluginRegisters) {
  if (BY_KEY.has(key)) return true;
  return (pluginRegisters || []).some((r) => r && r.key === key);
}

/**
 * The accepted values of a row: its own `values`, or the named lint vocab field. Null when the
 * key takes free text, or when the vocab does not carry the field (a reduced vocab, as in a test).
 * @param {DeckSetting|null} row
 * @param {Record<string, unknown>|null|undefined} vocab
 * @returns {ReadonlyArray<string>|null}
 */
function settingValues(row, vocab) {
  if (!row) return null;
  if (Array.isArray(row.values)) return row.values;
  if (row.vocab && vocab && Array.isArray(vocab[row.vocab])) return /** @type {string[]} */ (vocab[row.vocab]);
  return null;
}

/**
 * The display name of a key, or of one of its axes ("Card Tags", or "Color" for its color axis),
 * read from the key's own row. Throws on a key or axis with no label: a missing label is a row to
 * fix, not a word to guess, so there is no title-case fallback.
 *
 * @param {string} key
 * @param {string} [axis]
 * @returns {string}
 */
function settingLabel(key, axis) {
  const row = DECK_SETTINGS.find((r) => r.key === key && r.kind !== 'retired');
  if (!row?.label) throw new Error(`deck-settings: no label for the key "${key}"`);
  if (axis === undefined) return row.label;
  const word = row.axisLabels?.[axis];
  if (!word) throw new Error(`deck-settings: no label for the "${axis}" axis of "${key}"`);
  return word;
}

/**
 * A prefixed front-matter key (`acme.tally`) belongs to the plugin it names (spec/EXTENDING-1.0.md §4): lowercase, one
 * dot, a name on each side. The settings registry's `patternProperties` and lint's `unknown-key` read this one string.
 */
const PREFIXED_KEY = '^[a-z][a-z0-9-]*\\.[a-z][a-z0-9-]*$';

module.exports = { DECK_SETTINGS, withPluginRegisters, deckSetting, isDeckSettingKey, settingValues, settingLabel, PREFIXED_KEY };
