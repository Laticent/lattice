/**
 * lib/core/deck-settings.prose.js — the WORDS for each row of lib/core/deck-settings.js: the
 * one-line description, the Studio location, the per-slide form, where it takes effect and the
 * free-form value text. The editor's key list and hover, the reference page, the JSON Schema and the
 * conformance checklist print these.
 *
 * Split from the table on purpose, and only for weight: lint-core needs the table's keys, kinds and
 * value sources but none of this prose, and lint-core ships in the Studio's lazy lint chunk, whose
 * route budget (docs/route-budget.json, `studio lintCoreGz`) the prose pushed past its ceiling.
 * Each key's FACTS still live in exactly one place, the table; this file holds only its words, and
 * `withProse` joins the two. test/unit/conformance/static.test.js fails on a row without prose,
 * or prose without a row.
 *
 * A leaf, like the table: no `require`. A `studio:` path names its row with `{label}` and
 * `{axes}` tokens, which `withProse` fills from the row's own `label` and `axisLabels`.
 */

/** key → { info, studio?, slide?, scope?, valuesText? } */
const DECK_SETTING_PROSE = Object.freeze({
  lfm: { info: 'The LFM version the deck was written for (LFM 1.0 §2.1). Absent means 1.0. A Lattice refuses a deck of a major version it does not read.', scope: 'every reader', valuesText: 'major.minor, e.g. 1.0' },
  title: { info: 'Deck name — used in the switcher, in Share, and as the export filename. Defaults to the cover heading.', studio: 'General → {label}', scope: 'HTML title, Studio switcher, export filename', valuesText: 'any text' },
  theme: { info: 'Deck theme (palette) — e.g. indaco, cuoio.', studio: 'Look → {label}', valuesText: 'a theme name, e.g. indaco, cuoio' },
  lang: { info: 'Document language — overrides the workspace default (e.g. en-US). Drives <html lang> + read-aloud.', studio: 'General → {label}', scope: 'page language and read-aloud voice', valuesText: 'a language tag, e.g. en-US' },
  'ai-lang': { info: 'AI-output language — what the AI writes in, if it should differ from the document language. Defaults to lang.', studio: 'General → {label}', scope: 'Studio only', valuesText: 'a language tag' },
  size: { info: 'Slide size — hd (16:9), standard, square, 4k, or a portrait format.', studio: 'Look → {label}', valuesText: 'hd (16:9) · 4k · standard (4:3) · square · portrait (4:5) · story · reel (9:16) · mobile' },
  split: { info: 'How the body divides into slides — headings (default) or rule (--- only).', studio: 'General → {label}' },
  profile: { info: 'Genre the Coach judges STYLE against — general (default), teaching, or mission. Never affects the Craft score.', studio: 'Coach → Style judged as', scope: 'Coach only; never the render', valuesText: 'general · teaching · mission' },
  'inline-code': { info: 'Inline code pills and marks — rich (default: `{LABEL}` draws a pill, `[x]` a state disc) / literal (every backtick span stays plain text).', studio: 'General → {label}', slide: '<!-- @meta{class=inline-code-literal} -->' },
  glossary: { info: 'Auto-glossary — append a reference slide built from the terms: definitions. auto / off.', studio: 'General → {label}' },
  class: { info: 'Default class applied to every slide (a modifier — a component name is ignored).', studio: 'General → {label}', slide: '<!-- @meta{class=…} -->', valuesText: 'modifier classes, space-separated' },
  validate: { info: 'Inline validation in the editor — on (default) / off. Travels with the deck.', scope: 'Studio editor only' },
  preset: { info: 'A named look that sets the backdrop, alignment and accent registers at once — classic (default) / editorial / brand / minimal. An explicit key (finish:, heading-rule:, …) overrides it.', studio: 'Look → {label} (also in Basic)', valuesText: 'classic · editorial · brand · minimal — sets finish, headline, spectrum, card-spectrum, trim-spectrum, rule, eyebrow, lift and corners; a key you write wins' },
  'color-mode': { info: 'The mode the deck opens in — light / dark / system / inherited / print.', studio: 'Look → {label}', slide: '<!-- @meta{class=…} -->, one of dark · color-light · color-system · print' },
  drawing: { info: 'How the slides are drawn — clean (default) / sketch (hand-drawn headings, boxes and body) / sketch-headings (hand-drawn headings and boxes, clean body).', studio: 'Look → {label}', slide: '<!-- @meta{class=sketch} -->' },
  finish: { info: 'Finish backdrop — e.g. atrium, halo, gallery.', studio: 'Look → {label}', slide: '<!-- @meta{class=finish-<name>} -->', valuesText: 'none · atrium · meridian · strata · halo · ledger · nimbus · loom · savile · gallery' },
  'finish-override': { info: 'Override the applied finish — a nested map (backdrop: { strength, clearance }, wash, …).', scope: 'Studio only (written by Fabricate)', valuesText: 'a nested map of finish layers' },
  backdrop: { info: 'Restrain any finish — a strength (20 / 40 / 60 / 80 / full) and/or a mask (clear / open / clear-footer / clear-hero / spot-tl … spot-br). e.g. `backdrop: 40 clear`.', studio: 'Look → {label} ({axes})', slide: '<!-- @meta{class=backdrop-<value>} -->', valuesText: 'a strength (20 · 40 · 60 · 80 · full) and/or a mask (clear · open · clear-footer · clear-hero · spot-tl … spot-br), e.g. 40 clear' },
  'card-tag': { info: 'Style every card tag — up to one word per axis: color (color / neutral / bare), size (small / regular / large), placement (corner / foot / notch / band / inline), text (start / center / end). e.g. `card-tag: neutral band center`.', studio: 'Look → {label} ({axes})', slide: '<!-- @meta{class=card-tag-<value>} -->', valuesText: 'up to one word per axis: color (color · neutral · bare), size (small · regular · large), placement (corner · foot · notch · band · inline), text (start · center · end), e.g. neutral band center' },
  'progress-track': { info: 'The section rail — where it sits and how it looks. e.g. `progress-track: edge line`.', studio: 'Chrome → {label} ({axes})', slide: '<!-- @meta{class=progress-track-<value>} -->', valuesText: 'placement (right · center · edge), style (dots · line), show (on · off)' },
  'cover-layout': { info: 'The front and back cover (the title and closing slides), up to one word per axis. Surface: inverse (default: the dark panel) / light (the deck\'s own light canvas, in both color modes). Composition: centered (default: the centered block) / masthead / ledger / column / label / stage / frame / poster. Dividers and topic slides keep their own surfaces. e.g. `cover-layout: light column`.', slide: '<!-- @meta{class=cover-light · cover-inverse · cover-<composition> · cover-centered} -->', scope: 'title and closing slides only', valuesText: 'inverse · light · centered · masthead · ledger · column · label · stage · frame · poster' },
  'image-card': { info: 'Style the text card on every image slide that floats its words over the photo (full-bleed, statement) — up to one word per axis: placement (top-left / top / top-right / center / bottom-left / bottom / bottom-right), backing (solid / soft / sheer / clear, or a level such as 65%), ink (light / dark), size (sm / md / lg), density (regular / compact), shape (float / band). e.g. `image-card: top-right soft sm`, or `image-card: bottom band` for a full-width strip along the bottom edge.', studio: 'Image → {label} ({axes})', slide: '<!-- @meta{class=image-card-<placement> · image-card-<backing> · image-card-<level> · image-card-<ink> · image-card-<size> · image-card-<density> · image-card-<shape>} -->', scope: 'image slides only', valuesText: 'up to one word per axis: placement (top-left · top · top-right · center · bottom-left · bottom · bottom-right), backing (solid · soft · sheer · clear · 5%…95%), ink (light · dark), size (sm · md · lg), density (regular · compact), shape (float · band), e.g. top-right soft sm' },
  agenda: { info: 'How the deck\'s agendas look, and whether an agenda the engine fills from the dividers shows page numbers — up to one word per axis: style (contents / circles / checks), pages (pages / no-pages). e.g. `agenda: circles no-pages`. An agenda you write yourself keeps its own list and page numbers.', studio: 'Look → {label} ({axes})', slide: '<!-- @meta{class=agenda circles · agenda checks · agenda agenda-contents · agenda-no-pages} -->', scope: 'agenda slides only', valuesText: 'up to one word per axis: style (contents · circles · checks), pages (pages · no-pages), e.g. checks no-pages' },
  'card-lift': { info: 'Card lift — the "Struck" shadow on card surfaces. on / off.', studio: 'Look → {label}', slide: '<!-- @meta{class=…} -->, one of card-lift-on · card-lift-off' },
  'chart-finish': { info: 'How every chart spends its color — pigment (the default: full-strength bodies) / etch (a whisper under a doubled edge) / tone (one hue in stepped shades); under tone, ink or accent picks the hue.', studio: 'Look → {label}', slide: '<!-- @meta{class=chart-finish-<value>} -->', scope: 'every chart\'s marks and key', valuesText: 'pigment · etch · tone · ink · accent' },
  'color-intensity': { info: 'How loud every status color is — muted (the default) / vivid — in charts, checklist and verdict discs, kpi pills and policy badges.', slide: '<!-- @meta{class=color-intensity-<value>} -->', scope: 'every status mark on the slide', valuesText: 'muted · vivid' },
  typography: { info: 'The type set — heading and body faces, the eyebrow and the chart text, curated together. classic (default) · editorial (reports) · condensed (launches) · festival (culture). A preset carries one; this key wins.', studio: 'Look → {label}', slide: '<!-- @meta{class=typography-<value>} -->', scope: 'faces, eyebrow and chart text', valuesText: 'classic · editorial · condensed · festival' },
  venue: { info: 'Where the deck is seen — sets the type size for the back row in a room, or for a hand on a phone or tablet. A 16:9 deck: laptop (default) · huddle (4–6 people) · conference (10–30) · hall (50+). A square, portrait or story deck: phone (default) · tablet, or any room. A phone or tablet page hides the running header and footer (chart, code and math slides keep them) unless the deck adds with-header / with-footer.', studio: 'Look → {label}', slide: '<!-- @meta{class=venue-<value>} -->', scope: 'type size, label size and lint budgets', valuesText: 'laptop · huddle · conference · hall · phone · tablet' },
  align: { info: 'Where content sits: top, middle, bottom, spread or fill, and left, center, right or full. Omit it and the layout decides.', studio: 'Look → Frame and fit → {label} ({axes})', slide: '<!-- @meta{class=align-<word>} -->' },
  'slide-corners': { info: 'Slide surface corners — square (default) / rounded.', studio: 'Look → Frame and fit → {label}', slide: '<!-- @meta{class=slide-corners-<value>} -->' },
  claim: { info: 'How much frame the content sits inside — framed (default) / quiet / hero / bleed.', studio: 'Look → Frame and fit → {label}', slide: '<!-- @meta{class=claim-<value>} -->' },
  fit: { info: 'What the engine may do to make a slide fit — pack (default: measure each slide and split one that overflows into as many items a page as fit) / heal (split by a set count, lose no words) / trim (heal, and also cut text that does not fit) / report (change nothing, only flag). Replaces guards:.', studio: 'Look → Frame and fit → {label}', slide: '<!-- @meta{class=fit-<value>} -->' },
  header: { info: 'Running header text on every slide.', studio: 'Chrome → {label}', slide: '<!-- @meta{header="…"} -->', valuesText: 'any text' },
  footer: { info: 'Running footer text on every slide.', studio: 'Chrome → {label}', slide: '<!-- @meta{footer="…"} -->', valuesText: 'any text' },
  pagination: { info: 'Page numbers — on unless false (also no, off, 0). One slide opts out with the no-pagination class, back in with with-pagination.', studio: 'Chrome → {label}', slide: '<!-- @meta{class=no-pagination} -->' },
  meta: { info: 'The masthead bay’s meta line — a date, a document number, a review stage.', studio: 'Chrome → {label}', valuesText: 'any text; | starts a new line' },
  logo: { info: 'Deck logo — the file (a path beside the deck, a full URL, or the built-in lattice), then up to one word per axis, in any order: placement (top-left / top-center / top-right / bottom-left / bottom-center / bottom-right — the header, footer or page number in that band hides), color (auto / accent / ink / muted / canvas / inverse / brand / accent-ink / accent-canvas / ink-canvas), plate (no-plate / plate: a soft plate behind the mark, off unless asked for), size (sm / md / lg), scope (all / title). e.g. `logo: brand.svg bottom-center accent-ink`. `@meta{class=no-logo}` hides it on one slide.', studio: 'Chrome → {label} ({axes})', valuesText: 'a file (path, URL or lattice), then placement, color, plate, size and scope words' },
  spectrum: { info: 'The stripe on the slide edge — one word per axis: style rainbow (default) / solid / duo / mono / off; edge top (default) / left / right / bottom; weight regular (default) / hairline / thick.', studio: 'Accent → {label} ({axes})', slide: '<!-- @meta{class=…} -->, one of spectrum-<edge> · spectrum-<weight> · spectrum-<style> · no-spectrum · with-spectrum' },
  'card-spectrum': { info: 'The stripe on each card — one word per axis: style off (default) / rainbow / solid / duo / mono, never copied from the slide edge; edge left (default) / top / right / bottom; weight regular (default) / hairline / thick.', studio: 'Accent → {label} ({axes})', slide: '<!-- @meta{class=…} -->, one of with-card-spectrum (rainbow) · card-spectrum-<word> · no-card-spectrum' },
  'trim-spectrum': { info: 'The accent on tables, timelines, code strips and --- rules — quiet (default) / rainbow / solid / duo / mono, its own style, never copied from the slide edge.', studio: 'Accent → {label}', slide: '<!-- @meta{class=trim-spectrum-<value>} -->' },
  'heading-rule': { info: 'Heading underline — auto (default) / full / short / accent / none.', studio: 'Accent → {label}', slide: '<!-- @meta{class=heading-rule-<value>} -->' },
  eyebrow: { info: 'The mark on the mono-caps kicker — plain (default) / dot / stroke / arrow / underline.', studio: 'Accent → {label}', slide: '<!-- @meta{class=eyebrow-<value>} -->' },
  'headline-align': { info: 'Framing-text alignment — auto (default) / left / center / right.', studio: 'Accent → {label}', slide: '<!-- @meta{class=headline-align-<value>} -->' },
  'stamp-shape': { info: 'Deck-wide state-badge shape — e.g. tab, notch, seal, pill.', studio: 'Accent → Badges → {label}', slide: '<!-- @meta{class=stamp-shape-<value>} -->' },
  'status-shape': { info: 'Deck-wide status-marker shape — stripe (default) / edge / glow.', studio: 'Accent → Badges → {label}', slide: '<!-- @meta{class=tone-<value>} -->' },
  motion: { info: 'Chart motion on the live surfaces — on / off. Reaches the preview, Present and the exported player (see player-motion); the PDF stays still.', studio: 'Motion → {label}', slide: '<!-- @meta{class=…} -->, one of with-motion · no-motion', scope: 'preview, Present and the exported player' },
  'motion-style': { info: 'How a chart moves — build (default) / together / rise.', studio: 'Motion → {label}', slide: '<!-- @meta{class=motion-<value>} -->' },
  'motion-speed': { info: 'How fast the build runs — auto (default) / slow / normal / fast.', studio: 'Motion → {label}', slide: '<!-- @meta{class=motion-<value>} -->' },
  'player-motion': { info: 'off ships still charts in the exported offline player while motion stays on for presenting. Omit it to follow motion.', studio: 'Motion → {label}', scope: 'exported player only' },
  pace: { info: 'Presentation rhythm — how long a self-presenting deck holds on a new slide before speaking: brisk / natural / deliberate.', studio: 'Speech → {label}', scope: 'self-presenting playback' },
  delivery: { info: 'How much the narrated Guide gestures — restrained (default, boardroom) / expressive (sales, talks, teaching) / somber (bad news; no cursor).', scope: 'the Present Guide while narration plays' },
  'font-embedding': { info: 'How much of each typeface an export carries. This is not CSS: it never changes which font a slide asks for. exact: only the characters the deck shows. used (default for text): the whole face as we ship it, so edited text never hits a missing glyph. full: the whole face. system: embed nothing and let the viewer\'s fonts draw it. A word ending in -emoji sets the emoji font instead (default exact): `font-embedding: used exact-emoji`.', studio: 'Share → each export → Fonts', scope: 'PDF, PowerPoint, LibreOffice and the exported player, Studio and command line alike', valuesText: 'exact / used / full / system, and the same with -emoji' },
  images: { info: 'What exports do to your pictures, in one line of words. optimized (default): large photos shrink to 2560 px and re-encode as JPEG, only when that saves space. original: every file embedded as added, and PowerPoint and LibreOffice slides kept as lossless PNG. A number 1-100 sets the JPEG quality: `images: optimized 90`. The Studio export panel can override it per export.', studio: 'Share → each export → Pictures', scope: 'PDF, PowerPoint, LibreOffice and the exported player, Studio and command line alike', valuesText: 'optimized / original, and/or a quality 1-100' },
  terms: { info: 'The deck’s terms — how each word, name, acronym or symbol is spoken, what it stands for, and its glossary definition. A plain value is what the voice says; "" silences it. Matches plurals, possessives, compounds and other cases of the key.', studio: 'Speech → Terms', scope: 'read-aloud, captions, and glossary: auto', valuesText: 'a nested map: term → spoken form, or { expansion, pronounce, definition }' },
  lexicon: { info: 'Older name for terms: — read as terms with each value as the spoken form. lint:deck moves it.', studio: 'Speech → Terms', scope: 'read-aloud', valuesText: 'a nested map: word → how to say it' },
  acronyms: { info: 'Older name for terms: — read as terms with each value as the expansion. lint:deck moves it.', studio: 'Speech → Terms', scope: 'read-aloud, and glossary: auto', valuesText: 'a nested map: term → expansion, optional definition' },
  say: { info: 'Retired; write each slide’s spoken line on the slide as <!-- @say{…} --> (lattice migrate notes moves the map).' },
  style: { info: 'Raw CSS for this deck (a YAML block scalar).', scope: 'command-line render only; the Studio preview and its exports ignore it', valuesText: 'CSS, as a YAML block (style: |)' },
  color: { info: 'Text color on every slide — any CSS color. Quote a hex value: "#1a1a1a".', slide: '<!-- @meta{color="…"} -->', valuesText: 'a CSS color, quoted: "#1a1a1a"' },
  backgroundColor: { info: 'Slide background color — any CSS color. Quote a hex value: "#ffffff".', slide: '<!-- @meta{background-color="…"} -->', valuesText: 'a CSS color, quoted' },
  backgroundImage: { info: 'Slide background image — a CSS value, e.g. url(./bg.png).', slide: '<!-- @meta{background-image="…"} -->', valuesText: 'a CSS value, e.g. url(./bg.png)' },
  backgroundPosition: { info: 'Where the background image sits — a CSS value, e.g. center.', slide: '<!-- @meta{background-position="…"} -->', valuesText: 'a CSS value' },
  backgroundRepeat: { info: 'Whether the background image tiles — a CSS value, e.g. no-repeat.', slide: '<!-- @meta{background-repeat="…"} -->', valuesText: 'a CSS value' },
  backgroundSize: { info: 'Background image size — a CSS value, e.g. cover.', slide: '<!-- @meta{background-size="…"} -->', valuesText: 'a CSS value' },
  debug: { info: 'Layout debug overlay — off / on-hover / on-always (+ verbose). Preview-only, stripped from every export.', studio: 'General → Developer → {label}', slide: '<!-- @meta{debug="…"} -->', scope: 'previews only; stripped from every export', valuesText: 'off · on-hover · on-always, plus verbose' },
  present: { info: 'Open the exported PDF in presentation mode. On: true / yes / on. Off: false / no / off. CLI and front matter only — the Studio sets it at export.', scope: 'command-line export only; yes/on and no/off also work' },
  read: { info: 'Emit the .html as the reading article — prose instead of the slide stack. On: true / yes / on. Off: false / no / off. CLI and front matter only — the Studio sets it at export.', scope: 'command-line export only; yes/on and no/off also work' },
  fluid: { info: 'Emit the .html as the responsive fluid-box viewer — each slide fills the viewport and reflows to portrait on a phone. On: true / yes / on. Off: false / no / off. PDF/PPTX/PNG are unchanged.', scope: 'command-line export only; yes/on and no/off also work' },
  player: { info: 'Emit the .html as the self-contained offline player (Present · Read Slides · Read Article). On: true / yes / on. Off: false / no / off. Supersedes fluid.', scope: 'command-line export only; yes/on and no/off also work' },
  plugins: { info: 'Plugins the deck needs loaded — a list of plugin names. It only adds: a renderer that loads more by default still does.', valuesText: 'a list of plugin names, e.g. [icons, avatars]' },
  greeting: { info: 'What a narrated deck says first — your own words, true for the stock greeting, or off.', scope: 'narrated playback', valuesText: 'text, true for the stock line, or off' },
  closing: { info: 'What a narrated deck says last — your own words, true for the stock closing, or off.', scope: 'narrated playback', valuesText: 'text, true for the stock line, or off' },
  code: { info: 'Default options for every code block — e.g. numbers, wrap. A fence\'s own record wins.', scope: 'every code fence', valuesText: 'code-record options, e.g. numbers, wrap' },
  build: { info: 'Marpit-style directive applied to every slide when set in front matter; normally a per-slide comment.' },
  focus: { info: 'Marpit-style directive applied to every slide when set in front matter; normally a per-slide comment.' },
  focusStyle: { info: 'Marpit-style directive applied to every slide when set in front matter; normally a per-slide comment.' },
  track: { info: 'Marpit-style directive applied to every slide when set in front matter; normally a per-slide comment.' },
  lenses: { info: 'Reader lenses the deck declares — a nested map.' },
  'lens-default': { info: 'The lens a reader opens in.' },
  'lens-defaults': { info: 'off turns the built-in lenses off.' },
  marp: { info: 'Marp\'s on-switch for its VS Code preview. Lattice accepts and ignores it.' },
  headingDivider: { info: 'Marpit\'s heading divider. Lattice splits at headings with split: instead.' },
  math: { info: 'Marp Core\'s math engine choice. Lattice ignores it.' },
  description: { info: 'Marp CLI metadata. Lattice ignores it.' },
  author: { info: 'Marp CLI metadata. Lattice ignores it.' },
  keywords: { info: 'Marp CLI metadata. Lattice ignores it.' },
  url: { info: 'Marp CLI metadata. Lattice ignores it.' },
  transition: { info: 'Marp\'s slide transition (bespoke HTML). Lattice ignores it.' },
  image: { info: 'Marp CLI metadata. Lattice ignores it.' },
  paginate: { info: 'Renamed to pagination:; the old key does nothing.' },
  cover: { info: 'Renamed to cover-layout:; the old key does nothing.' },
  guards: { info: 'Renamed to fit:.' },
  tag: { info: 'Renamed to card-tag:; the old key does nothing.' },
  lift: { info: 'Renamed to card-lift:; the old key does nothing.' },
  corners: { info: 'Renamed to slide-corners:; the old key does nothing.' },
  rule: { info: 'Renamed to heading-rule:; the old key does nothing.' },
  headline: { info: 'Renamed to headline-align:; the old key does nothing.' },
  stamp: { info: 'Renamed to stamp-shape:; the old key does nothing.' },
  mode: { info: 'Renamed to drawing: (boardroom is now clean, sketch-clean is now sketch-headings); the old key does nothing.' },
  tone: { info: 'Renamed to status-shape: (rail is now stripe); the old key does nothing.' },
  'progress-rail': { info: 'Renamed to progress-track:; the old key does nothing.' },
  marks: { info: 'Split into chart-finish: and color-intensity:; the old key does nothing.' },
  'logo-finish': { info: 'Folded into logo:; write its words after the file.' },
  'logo-style': { info: 'Retired; write brand plate after the file on logo:.' },
  'logo-on': { info: 'Retired; write the `title` word on logo:.' },
  'logo-scale': { info: 'Retired; write sm / md / lg on logo:.' },
  'logo-x': { info: 'Retired; write a placement word on logo:.' },
  'logo-y': { info: 'Retired; write a placement word on logo:.' },
  'spectrum-edge': { info: 'Retired; write the edge word on spectrum: (off is spectrum: off).' },
  'spectrum-card': { info: 'Renamed to card-spectrum: (auto becomes the slide edge style it showed).' },
  'spectrum-card-edge': { info: 'Retired; write the edge word on card-spectrum:.' },
  'spectrum-trim': { info: 'Renamed to trim-spectrum: (off is quiet, restrained is mono, on becomes the slide edge style it showed).' },
  autosplit: { info: 'Retired; fit: decides.' },
  captions: { info: 'Retired; captions are an export setting.' },
  fonts: { info: 'Renamed to font-embedding:; the old key does nothing.' },
  form: { info: 'Retired with the composition model.' },
  'overflow-marker': { info: 'Now an export setting.' },
});

/**
 * Rows with their prose joined in. A row that already carries `info` (a plugin register, whose
 * words `withPluginRegisters` writes from its axes) keeps it.
 *
 * @template T
 * @param {ReadonlyArray<T & { key: string }>} rows
 * @returns {ReadonlyArray<T & { info: string, studio?: string, slide?: string, scope?: string, valuesText?: string }>}
 */
function withProse(rows) {
  return Object.freeze(
    rows.map((r) => {
      const prose = DECK_SETTING_PROSE[r.key] || {};
      const studio = prose.studio && studioPath(r, prose.studio);
      return Object.freeze({ ...prose, ...(studio ? { studio } : {}), ...r });
    }),
  );
}

/**
 * A `studio:` path with its `{label}` (the row's display name) and `{axes}` (its axis names,
 * joined with ` · `) filled from the row itself, so the path names a row the way the Studio
 * draws it and is never typed twice. A path with no token is returned as written; a token on a
 * row with no label throws, so a gap fails the build instead of printing a brace.
 *
 * @param {{ key: string, label?: string, axisLabels?: Record<string, string> }} row
 * @param {string} path
 * @returns {string}
 */
function studioPath(row, path) {
  return path
    .replaceAll('{label}', () => {
      if (!row.label) throw new Error(`deck-settings.prose: the studio path of "${row.key}" names {label}, and the row has none`);
      return row.label;
    })
    .replaceAll('{axes}', () => Object.values(row.axisLabels || {}).join(' · '));
}

module.exports = { DECK_SETTING_PROSE, withProse, studioPath };
