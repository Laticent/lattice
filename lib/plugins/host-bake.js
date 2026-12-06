/**
 * lib/plugins/host-bake.js — the plugin host's NODE half for the CLI export: every plugin that
 * declares a `bake` draws its figures into the deck's Markdown before the engine renders it.
 *
 * A bake exists because the CLI export page runs without the runtime (its overflow watcher
 * would paint into the print — engineering/decisions/2026-09-27-plugin-system.md §4.7), so a
 * plugin a runtime PASS draws in a browser (`render.exec.hydrate: "pass"`, Mermaid) must be
 * drawn here instead; the resolver refuses such a plugin without one.
 *
 * The host decides WHICH bakes run and in what order — every plugin with a bake that this deck
 * LOADS (`admitPlugins`: the default set, the deck's `plugins:` list, the plugins its slide
 * classes require; less `disabled`), in dependency order, and only for a deck that uses it
 * (`usesPlugin`: its `detect`, or one of its fence names; plugin-system §4.8 — the probe decides
 * when an admitted plugin's work runs, never whether the plugin is loaded) — and hands each a frozen `ctx`: the caller's export services (`BAKE_SERVICES`)
 * plus the plugin's `name` and a fresh `state` object the bake may fill for the caller to read
 * back. The plugin decides how.
 *
 * THE MOTION TAGGER. A bake whose figures can animate may publish `ctx.state.motionTagger`: a
 * closure-free function that writes the live runtime's motion roles on one drawn `<svg>`. The
 * player export injects every published tagger into its capture page as text and runs each on the
 * baked copies, so it names no plugin (lattice.js, the player capture).
 *
 * THE RE-BAKE HOOK. A bake whose figures bake a palette in (Mermaid's) may publish
 * `ctx.state.rebake`, and the image-set export's cross-scheme look reads only that — never a
 * plugin's name or its own record:
 *
 *   noun                 how a warning names one figure ('Mermaid diagram')
 *   keptWhy, keptFix, failedWhy   the warnings' plugin-specific words: what fixed a figure's
 *                        colors, what the author can remove, and what failed
 *   figure, indexAttr    the selector of a re-bakeable figure in the rendered page, and the
 *                        attribute carrying its index (stamped by the bake)
 *   bakedBand(idx)       the band ('light' | 'dark' | 'print') the figure was baked in
 *   render(idx, { band, palette })  the figure re-rendered for `band` from `palette`:
 *                        `{ markup, kept }` (its figure element carrying `data-look-idx`; `kept`
 *                        when author colors survive the re-render), `{ kept: true }` (nothing to
 *                        re-render — the author fixed every color), `{ failed: true }`, or null A bake runs synchronously and returns the new
 * source; `render.exec.bake: "subprocess"` says it may block on another process to get there.
 *
 * Fail-soft by default, like every renderer: a bake that throws or returns a non-string leaves the
 * source as it was — the fence then renders as the code block the engine gives it — and the host
 * warns once, naming the plugin. The CLI passes `strict`, and there a failed bake throws, naming
 * the plugin, so the export exits non-zero as it did before phase D: an export that "succeeds"
 * with source where every diagram should be is the worst outcome an export engine has, and a
 * diagram Mermaid rejects is already degraded INSIDE the bake, one diagram at a time (HARD RULE #25
 * inversion lens, phase D).
 */

const { BAKERS } = require('./bake.generated.js');

const { frontMatterFence } = require('../core/front-matter-fence.mjs');
/**
 * THE EXPORT SERVICES a bake may read, and nothing else — every one generic, so the export that
 * supplies them names no plugin (phase D's browser half took `diagramTheme`, Mermaid's theme
 * assembly, out of this list and into Mermaid's bake). `bakeDeck` refuses a service not listed
 * here: a plugin that needs a new one adds a GENERIC service to this list, with its contract.
 *
 *   pkgRoot             the package root (workers and fonts resolve from it)
 *   quiet               no progress output
 *   print               the print band is on (`--print`, or an image set in print mode)
 *   paletteUsesTexture  the deck's palette carries the texture channel
 *   orientation         the deck's orientation name, from its `size:` directive
 *   paneOrientations(source)      each pane's orientation and the source lines it came from, from
 *                                 the engine's own carve, so a figure in a pane lays out for the pane
 *   browser             `{ path, args }` — the Chromium every CLI launch uses, kept offline
 *   readToken(scope, name)        a palette token as a `{ band, hand }` scope resolves it. The export's reader says null
 *                                 when the palette lacks it; the ctx keeps api 1's answer for a plugin that calls it (a
 *                                 warning and `#000000`), and the voice, `ctx.voice(scope)` below, owns the new policy
 *   scopeKey(scope)               names the palette a scope resolves, for memoization
 *   paletteReader(palette, hand)  a token reader (name → value) over any palette, with the
 *                                 sketch hand face's re-points — for a palette the export parsed
 *                                 from another theme file (the image-set look); a miss as `readToken`
 *   fileConfine                   the CLI's local-file confiner (lib/core/file-confine.js): `.roots` are the REAL folders a render
 *                                 may read from, `.allows(fileUrl)` the check; a bake that opens its own browser page applies it
 */
const BAKE_SERVICES = Object.freeze(['pkgRoot', 'quiet', 'print', 'paletteUsesTexture', 'orientation', 'paneOrientations', 'browser', 'readToken', 'scopeKey', 'paletteReader', 'fileConfine']);
const { PLUGIN_GRAMMAR } = require('./grammar.generated.mjs');

/**
 * What the HOST adds to every bake's ctx beside the export's services (2026-11-01-plugin-contract-hollywood.md §4): the
 * deck's text faces here, and per bake `slideAt` (below), `runPage`, and the design voice: `voice(scope)` for a
 * `{ band, hand, family, venue, scale }` scope and `voiceOver(palette, hand, at)` for a palette in hand (lib/plugins/host-voice.js,
 * #3666 S5). Lazy, so a deck with no bake loads none of it.
 */
/**
 * THE HOST'S LOCKED PAGE for a bake that needs a real browser page (Mermaid measures its labels in the page that draws
 * them): `ctx.runPage(job, { timeout })` runs lib/plugins/host-page-worker.js as a child process, which launches the code
 * sandbox, serves the plugin's committed files on a synthetic origin, and calls the plugin's page role
 * (`<name>.page.js` `draw`). Synchronous, because a bake runs during the export's module evaluation. Returns the child's
 * `status`, `stderr` and `error`, and its result file parsed (`out`, null when it wrote none). The plugin never launches
 * or confines a browser itself (2026-11-01-plugin-contract-hollywood.md §2, the `sandbox` row).
 */
function runPageFor(plugin, pkgRoot) {
  return (job, { timeout } = {}) => {
    const fs = require('node:fs');
    const os = require('node:os');
    const path = require('node:path');
    const { spawnSync } = require('node:child_process');
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), `${plugin}-page-`));
    try {
      const jobFile = path.join(tmpDir, 'job.json');
      const outFile = path.join(tmpDir, 'out.json');
      // Resolved from the package root rather than __dirname, so a bundled emulator finds both files the way it finds the fonts.
      const module_ = path.join(pkgRoot, 'lib', 'plugins', plugin, `${plugin}.page.js`);
      const worker = path.join(pkgRoot, 'lib', 'plugins', 'host-page-worker.js');
      fs.writeFileSync(jobFile, JSON.stringify({ ...job, plugin, module: module_, pkgRoot, outFile }));
      const run = spawnSync(process.execPath, [worker, jobFile], { stdio: ['ignore', 'ignore', 'pipe'], timeout, encoding: 'utf8' });
      let out = null;
      try {
        out = JSON.parse(fs.readFileSync(outFile, 'utf8'));
      } catch (_e) {
        /* the child wrote no result: the caller reads status and stderr */
      }
      return { status: run.status, stderr: String(run.stderr ?? ''), error: run.error || null, out };
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  };
}

let bakeExtras = null;
function hostBakeExtras() {
  if (!bakeExtras) {
    bakeExtras = Object.freeze({
      fonts: Object.freeze({ faces: require('../fonts/text-faces.js').TEXT_FACES }),
    });
  }
  return bakeExtras;
}
const { admitPlugins, usesPlugin } = require('./host-grammar.mjs');

/**
 * @param {string} source  the deck's Markdown
 * @param {object} services  the export's services, spread onto every bake's `ctx`
 *   (lib/plugins/mermaid/mermaid.bake.js lists the ones Mermaid reads)
 * @param {{ disabled?: Iterable<string>, defaults?: Iterable<string>, bakers?: ReadonlyArray<{ name: string, load: () => { bake: Function } }>,
 *           grammar?: ReadonlyArray<object>, warn?: (msg: string) => void, strict?: boolean, authorSource?: string }} [opts]
 *   `bakers` and `grammar` default to the generated registry (tests pass synthetic ones); `authorSource` is the file as the
 *   author wrote it, when `source` is a rewrite of it, so a warning names the author's line numbers
 * @returns {{ source: string, contexts: Map<string, object> }}
 *   `contexts` — each bake that ran, by plugin name, with the `state` it filled
 */
/**
 * `ctx.slideAt(offset)` for one bake: where a character offset of the deck source falls, as the ENGINE reads the deck —
 * its slide's `index` (as `slideIndexAt` counts, before clamping), that slide's own `class` payload, the color `band` the
 * engine gives it, and the diagram `look` and `hand` its finish asks for (lib/core/diagram-look.js reads the deck's
 * `drawing:` register and the legacy `class:`, and the print band and a texture palette take the hand shape away). All of it
 * is the host's knowledge of the deck, so the plugin asks rather than parsing slides
 * (2026-11-01-plugin-contract-hollywood.md §2 `deck-walk`, §4 `bake`).
 */
function slideAtFor(source, { print, paletteUsesTexture }) {
  const { slideClassSpans, slideClassAt, slideIndexAt } = require('../core/slide-class-spans');
  const { resolveDiagramBand } = require('../core/diagram-band');
  const { resolveDiagramLook, resolveDiagramHandType } = require('../core/diagram-look');
  const { venueClassFromSource, isVenueToken, laptopKeepingToken, LAPTOP_KEEPING_COMPONENTS } = require('../core/resolve-venue');
  const { typeVenue, typeScale, HANDHELD_EXEMPT } = require('../typography/venue-type');
  const { familyFor } = require('../adaptive/families');
  const { sizeFor } = require('../core/sizes');
  const familyOfBox = ({ width, height }) => {
    const w = parseFloat(width);
    const h = parseFloat(height);
    return Number.isFinite(w) && Number.isFinite(h) && h > 0 ? familyFor(w / h) : 'wide';
  };
  let deckFamily = null;
  let deckClass = null;
  const { topLevelFrontMatterValue } = require('../core/front-matter-key');
  let deckVenue = null;
  // The block through its closing `---`, by the front-matter fence (lib/core/front-matter-fence.mjs).
  const island = frontMatterFence(source);
  const frontMatter = island ? source.slice(0, island.closeEnd) : '';
  let spans = null;
  return (offset) => {
    spans ??= slideClassSpans(source).spans;
    const slideClass = slideClassAt(spans, offset);
    const band = resolveDiagramBand({ frontMatter, slideClass, flagPrint: print });
    // WHERE THE TYPE SITS sizes a figure's text with the design voice (lib/plugins/host-voice.js): the deck's shape (its
    // `size:`), its venue classes and its `scale-*`, as the engine stamps them on the section: the slide's own classes,
    // the deck's front-matter `class:`, and the deck's `venue:` unless the slide names its own venue. Two venue classes
    // resolve as the cascade does (lib/typography/venue-type.js `typeVenue`).
    deckVenue ??= venueClassFromSource(source) || '';
    deckFamily ??= familyOfBox(sizeFor(topLevelFrontMatterValue(frontMatter, 'size') || undefined));
    // The deck's front-matter `class:` joins the slide's own classes, as the engine merges them onto the section (a
    // deck-wide `scale-xl` stays on a slide with its own `@meta` class). A slide's own `venue-*` replaces the deck's.
    deckClass ??= String(topLevelFrontMatterValue(frontMatter, 'class') || '').split(/\s+/).filter(Boolean);
    const slideOwn = String(slideClass || '').split(/\s+/).filter(Boolean);
    const ownVenue = slideOwn.some(isVenueToken);
    // The deck class's layout names and handheld exemptions never reach a section, as the engine strips them (a slide's
    // layout is its own), so a deck-wide `class: code` does not hold a diagram slide at laptop.
    const deckKept = deckClass.filter((t) => !HANDHELD_EXEMPT.includes(t) && !LAPTOP_KEEPING_COMPONENTS.includes(t));
    const own = [...new Set([...deckKept.filter((t) => !(ownVenue && isVenueToken(t))), ...slideOwn])];
    // The class list the engine stamps on this section, as far as type goes: the deck's `venue:` when the slide names
    // none, and `keeps-laptop` on a code or math slide (lib/core/resolve-venue.js `laptopKeepingToken`). The venue and
    // `scale-*` the type renders at are then the cascade's (lib/typography/venue-type.js), the handheld default included.
    // The engine checks the slide's OWN class for a venue, or the deck's `class:` when the slide has none of its own.
    const namesVenue = slideOwn.length ? ownVenue : deckClass.some(isVenueToken);
    const tokens = namesVenue || !deckVenue ? own : [...new Set([...own, deckVenue])];
    const keeps = laptopKeepingToken(tokens);
    const typeTokens = keeps ? [...tokens, keeps] : tokens;
    return Object.freeze({
      index: slideIndexAt(spans, offset),
      class: slideClass,
      band,
      family: deckFamily,
      venue: typeVenue(deckFamily, typeTokens),
      scale: typeScale(typeTokens),
      look: resolveDiagramLook({ frontMatter, slideClass, paletteUsesTexture, band }),
      hand: resolveDiagramHandType({ frontMatter, slideClass }),
    });
  };
}

/**
 * The design voice a bake reads (`ctx.voice`, `ctx.voiceOver`), over the export's readers, which report a miss as null.
 * `readToken` and `paletteReader` on the ctx keep the contract a plugin was given before the voice (spec/LPM.md §4.5): a
 * string always, the palette gap warned and painted `#000000`. Only the voice sees the null, and it owns what a miss
 * becomes (`voice/missing-token`), so a bake written against api 1 reads exactly what it did.
 */
function voiceServices(services, warn, warned) {
  const { bakeVoice } = require('./host-voice.js');
  const opts = (at) => ({ family: at?.family || 'wide', venue: at?.venue || 'laptop', scale: at?.scale || '', warn, warned });
  const legacy = (value, name) => {
    if (value != null) return value;
    warn(`  ⚠ Palette missing CSS variable: --${name}`);
    return '#000000';
  };
  return {
    ...(services.readToken ? { readToken: (scope, name) => legacy(services.readToken(scope, name), name) } : {}),
    ...(services.paletteReader ? { paletteReader: (palette, hand) => { const read = services.paletteReader(palette, hand); return (name) => legacy(read(name), name); } } : {}),
    voice: (scope) => bakeVoice((name) => (services.readToken ? services.readToken(scope, name) : null), opts(scope)),
    voiceOver: (palette, hand, at) => bakeVoice(services.paletteReader(palette, hand), opts(at)),
  };
}

function bakeDeck(source, services, { disabled = [], defaults, bakers = BAKERS, grammar = PLUGIN_GRAMMAR, warn = (m) => console.warn(m), strict = false, authorSource } = {}) {
  const unknown = Object.keys(services).filter((k) => !BAKE_SERVICES.includes(k));
  if (unknown.length) throw new Error(`bakeDeck: ${unknown.join(', ')} ${unknown.length === 1 ? 'is not a bake service' : 'are not bake services'}; a bake reads only the generic services in BAKE_SERVICES (lib/plugins/host-bake.js)`);
  const admission = admitPlugins(source, { disabled: [...disabled], ...(defaults === undefined ? {} : { defaults }), grammar });
  const active = new Map(admission.active.map((g) => [g.name, g]));
  const contexts = new Map();
  // One warning per missing token for the whole export, whichever plugin's voice met it first.
  const warned = new Set();
  let out = source;
  for (const baker of bakers) {
    const g = active.get(baker.name);
    if (!g || !usesPlugin(g, out)) continue;
    // `fences()`: the plugin's fences as the ENGINE parses this source (lib/core/plugin-fences.mjs), so a bake never
    // scans Markdown (engineering/decisions/2026-11-06-plugin-patterns.md §4). Over `out` as it stands for this bake.
    const source = out;
    const { pluginFences, foldedFenceLines } = require('../core/plugin-fences.mjs');
    const fences = () => pluginFences(source, g);
    // A fence the engine folds into an HTML block is text in the preview and, since D2 slice 3, in the export too; it used
    // to draw in the export, so a deck exported only from the CLI would change without a word. Say so, once per plugin,
    // with the lines of the AUTHOR's file (`authorSource`: the CLI rewrites the front matter for --print and --size).
    const folded = foldedFenceLines(authorSource ?? source, g);
    if (folded.length) {
      const one = folded.length === 1;
      const fix = folded.every((f) => f.blankLineHelps)
        ? `Leave a blank line after the HTML tag above to draw ${one ? 'it' : 'them'}.`
        : `Move ${one ? 'it' : 'them'} out of the HTML block to draw ${one ? 'it' : 'them'} (after a <div>-style tag, a blank line is enough).`;
      warn(`  ⚠ plugin "${baker.name}": ${one ? 'the fence on line' : 'the fences on lines'} ${folded.map((f) => f.line).join(', ')} ${one ? 'sits' : 'sit'} inside an HTML block, which the engine reads as HTML, so ${one ? 'it exports' : 'they export'} as text, as the preview shows ${one ? 'it' : 'them'}. ${fix}`);
    }
    const ctx = Object.freeze({ ...services, ...hostBakeExtras(), ...voiceServices(services, warn, warned), slideAt: slideAtFor(out, services), fences, runPage: runPageFor(baker.name, services.pkgRoot), name: baker.name, state: {} });
    let next;
    try {
      next = baker.load().bake(out, ctx);
    } catch (e) {
      if (strict) throw new Error(`plugin "${baker.name}": its bake failed: ${e?.message ?? e}`, { cause: e });
      warn(`  ⚠ plugin "${baker.name}": its bake failed (${String(e?.message ?? e).split('\n')[0]}); its figures export as source.`);
      continue;
    }
    if (typeof next !== 'string') {
      if (strict) throw new Error(`plugin "${baker.name}": its bake returned no text`);
      warn(`  ⚠ plugin "${baker.name}": its bake returned no text; its figures export as source.`);
      continue;
    }
    out = next;
    contexts.set(baker.name, ctx);
  }
  return { source: out, contexts };
}

module.exports = { bakeDeck, BAKE_SERVICES };
