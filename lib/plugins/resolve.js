/**
 * lib/plugins/resolve.js — the plugin resolver: every rule that turns a set of plugin manifests
 * into one ordered, checked registry, and fails BY NAME when it cannot.
 *
 * Pure: no filesystem, no `require` of plugin code. `tools/build-plugin-registry.js` reads the
 * manifests and the export keys of each plugin's role modules and hands both in; the unit tests
 * hand in synthetic plugins to prove each failure arm. So the build and the tests run the same
 * checks, and a check exists once.
 *
 * What it enforces (engineering/decisions/2026-09-27-plugin-system.md §4.2–§4.5):
 *
 *   - the manifest and the modules agree ONE-TO-ONE: every declared syntax token has a rule in
 *     `<name>.syntax.mjs` and a renderer in `<name>.render.js`, and `renderers` holds nothing
 *     the manifest does not declare. (A syntax module exports each rule under its token name, so
 *     the build passes in only the declared ones it found; an undeclared exported function is
 *     never installed, so it cannot lie.) This is what stops a manifest from lying — the failure
 *     mode of every hand-kept roster the plugin system replaces;
 *   - dependencies: a `requires` name that no plugin has is an error; an `optional` one is
 *     simply absent; a cycle through either is an error naming the path;
 *   - syntax: an anchor names a rule the HOST owns (markdown-it's own), never another plugin's;
 *     two plugins claiming one trigger character in one ruler, or one token type, is an error
 *     naming both; an inline trigger markdown-it's `text` rule does not stop at is refused,
 *     because `text` would swallow it mid-word and the rule would never run;
 *   - components that depend on plugins: a component's `plugins.requires` must name a plugin
 *     that exists, and a component whose GALLERY uses a plugin's syntax must declare that plugin.
 *     The dependency points from the component to the plugin — a plugin is a capability that
 *     works on any slide, and never names a component;
 *   - fences: every declared fence has a renderer and no renderer is undeclared; a name or alias
 *     belongs to one plugin and never to a code language (a highlight.js name or alias) — unless the plugin already SHIPPED that claim before the language
 *     took the name, when the plugin keeps it and the resolver warns instead (a highlight.js
 *     upgrade must not break decks authors already wrote); a deprecated alias has a diagnostic
 *     to report it with;
 *   - hydrate, styles and tokens agree with the files: a declared `hydrate` has a self-contained
 *     `<name>.hydrate.js` (no require, no import — it runs serialized on the CLI export page); a
 *     declared `styles` has `<name>.styles.css`, whose `var(--…)` reads are exactly `tokens`;
 *   - a fence rendered `as: "code"` has no renderer and no aliases; a declared `bake` has a
 *     `<name>.bake.js` and says where it runs (`render.exec.bake`); a plugin whose hydrate is a
 *     document PASS (`render.exec.hydrate: "pass"`) exports `createPass` instead of `hydrate`,
 *     may require (the runtime bundles it and nothing serializes it), and must bake, because the
 *     CLI export page carries no runtime;
 *   - diagnostics are namespaced to the plugin that declares them;
 *   - extension points (phase F): a slot's block (its `block`, default the slot name) is read
 *     by one plugin and is an object block the component manifest schema defines, and the slot
 *     claims a bucket no other slot claims, and the plugin ships the `<name>.dispatch.js` that
 *     calls the fillers (and no plugin without a slot ships one); a component
 *     that declares the block outside the slot's bucket is an error naming both. Every component
 *     in the bucket that declares the block FILLS the slot, and filling it is requiring the
 *     plugin: `fills` comes back as component → [plugin], which the build merges into the
 *     component requirements the host reads.
 *
 * The ORDER is topological over `requires` and `optional`, ties broken by name, so the output is
 * a function of the manifests alone. The order decides three things and nothing else: rule
 * installation, CSS order and hydrate order.
 */

const { documentRules, globalSheetRules } = require('./global-styles.js');
// The host's floor for a drawn fence's text, which a plugin's `remoteRefs` may only add to (spec/LPM.md §3.4).
const { BASE_FENCE_FORBIDDEN } = require('../core/web-ref-readers.js');
// The host's output profiles: the kinds a manifest may declare, and the bounds each kind's `limits` may only lower
// (spec/LPM.md §3.6; 2026-11-29-studio-reaches-plugins-through-the-contract.md §4.1).
const { OUTPUT_KINDS, limitsErrors } = require('../core/output-profiles.js');


/**
 * Every library copy a manifest records — a payload's `vendored`, then each `vendor` entry — as
 * `{ key, entry: { from, file, version, sha256 } }`. Kept here rather than required from
 * payload-path.js, which reads the disk, so the resolver stays a pure function of what it is given.
 */
function copiesOf(m) {
  const out = [];
  for (const [key, p] of Object.entries(m.payload || {})) if (p.vendored) out.push({ key, entry: { from: p.from, ...p.vendored } });
  for (const [key, entry] of Object.entries(m.vendor || {})) out.push({ key, entry });
  return out;
}

/** Whether this Lattice runs a plugin's `api` (spec/LPM-1.0.md §4.1): `1`, or a minor it implements. */
const { apiRefusal } = require('../core/plugin-api.mjs');

/**
 * markdown-it's own rule names — the only anchors a plugin rule may name. Read off a stock
 * `commonmark` instance (markdown-it 14); `test/unit/plugins/resolve.test.js` re-derives both
 * lists from the installed markdown-it, so an upgrade that renames a rule goes red there.
 */
const HOST_ANCHORS = Object.freeze({
  inline: Object.freeze(['text', 'linkify', 'newline', 'escape', 'backticks', 'strikethrough',
    'emphasis', 'link', 'image', 'autolink', 'html_inline', 'entity']),
  block: Object.freeze(['table', 'code', 'fence', 'blockquote', 'hr', 'list', 'reference',
    'html_block', 'heading', 'lheading', 'paragraph']),
});

/**
 * The characters markdown-it's inline `text` rule stops at (`isTerminatorChar` in
 * markdown-it/lib/rules_inline/text.mjs). Any other character is consumed as plain text before
 * a plugin's inline rule is ever asked, so an inline trigger outside this set can never fire.
 * The resolve test re-derives the set from markdown-it itself.
 */
const TEXT_TERMINATORS = Object.freeze(new Set(['\n', '!', '#', '$', '%', '&', '*', '+', '-',
  ':', '<', '=', '>', '@', '[', '\\', ']', '^', '_', '`', '{', '}', '~']));

/**
 * @param {Array<{ manifest: object, folder?: string,
 *                 exports?: { rules?: string[], renderers?: string[], detect?: boolean } }>} plugins
 * @param {{ components?: Array<{ name: string, requires?: string[], optional?: string[], uses?: string[] }>,
 *           reservedFences?: Set<string>, shippedFences?: Map<string, string>, hostClasses?: Set<string>,
 *           lintedKeys?: Set<string> }} [context]
 *   `components` — each component's `plugins` block, and `uses`: the plugins whose tokens its
 *   gallery parses into (the build computes that with each plugin's grammar).
 *   `reservedFences` — the names a code language owns. `shippedFences` — fence name or alias →
 *   the plugin that claimed it in the registry already committed; such a claim is grandfathered
 *   against a reserved name (a warning, not an error). `hostClasses` — every slide class a
 *   first-party modifier group owns, so a plugin register cannot stamp one. `lintedKeys` — the
 *   pre-1.0 deck keys the linter still rewrites (the build passes lib/authoring/retired-deck-keys.js): a
 *   plugin register by one of those names would have its author's correct key rewritten.
 *   Each component may also carry `bucket` and `blocks` (the top-level keys of its manifest), which
 *   the extension-point arm reads. `componentBlocks` — the OBJECT-typed block names the component
 *   manifest schema defines; a slot's block must be one of them, or no component could fill it
 *   (and a scalar such as `name` would make every component in the bucket a filler).
 * @returns {{ errors: string[], warnings: string[], order: string[], fills: Record<string, string[]> }}
 *   `order` is every plugin name, dependencies first; it is empty when there are errors. `fills`
 *   is every component that fills a slot, with the plugin(s) that offer it.
 */
function resolvePlugins(plugins, context = {}) {
  const errors = [];
  const warnings = [];
  const byName = new Map();

  for (const p of plugins) {
    const m = p.manifest || {};
    const name = m.name;
    if (byName.has(name)) {
      errors.push(`plugin "${name}" is declared twice`);
      continue;
    }
    byName.set(name, p);
    if (p.folder !== undefined && p.folder !== name) {
      errors.push(`plugin "${name}" lives in folder "${p.folder}" — the folder must match the manifest's name`);
    }
    const apiWhy = apiRefusal(m.api);
    if (apiWhy) errors.push(`plugin "${name}": ${apiWhy}`);
    if (m.embedded !== undefined && typeof m.embedded !== 'boolean') errors.push(`plugin "${name}" declares embedded as ${JSON.stringify(m.embedded)}; it is true or absent`);
    checkOneToOne(name, m, p.exports || {}, errors);
    checkInlineContract(name, m, p.exports || {}, errors);
    for (const id of Object.keys(m.contributes?.diagnostics || {})) {
      if (!id.startsWith(`${name}/`)) errors.push(`plugin "${name}" declares diagnostic "${id}" outside its own namespace "${name}/"`);
    }
  }

  checkMetaClaims(byName, errors);
  checkDependencies(byName, errors);
  // An embedded plugin loads on every render with no off switch, so what it requires must too: a dependency a host
  // could switch off would take the embedded plugin with it (host-grammar.mjs `activePlugins`).
  for (const [name, p] of byName) {
    if (p.manifest.embedded !== true) continue;
    for (const dep of p.manifest.requires || []) {
      if (byName.get(dep)?.manifest.embedded !== true) errors.push(`plugin "${name}" is embedded but requires "${dep}", which is not; an embedded plugin may require only embedded plugins (list it as optional)`);
    }
  }
  checkCodeRenderer(byName, errors);
  checkSyntaxClaims(byName, errors);
  checkFenceClaims(byName, context.reservedFences || new Set(), context.shippedFences || new Map(), errors, warnings);
  checkPayloadFiles(byName, errors);
  checkInlineClaims(byName, errors);
  checkRegisterClaims(byName, errors, context.hostClasses, context.lintedKeys);
  checkComponentDependencies(byName, context.components || [], errors);
  const fills = checkExtensionPoints(byName, context.components || [], context.componentBlocks, errors);

  const order = errors.length ? [] : topoOrder(byName, errors);
  return { errors, warnings, order: errors.length ? [] : order, fills: errors.length ? {} : fills };
}

/**
 * DRAW: a plugin whose figures a page may draw in a sandboxed draw frame says so in `draw` (the schema describes the fields), and the
 * files agree with it. The host and the frame's kernel name no plugin, so a mismatch here is a figure that cannot draw in the frame
 * and nothing would say why. The frame function's text is hashed into the frame's one script, so it is self-contained like a
 * hydrate function.
 */
function checkDraw(name, m, exp, errors) {
  const draw = m.draw;
  if (!draw) {
    if (exp.hasDrawFrame || exp.hasDrawHost || exp.hasDrawShim) errors.push(`plugin "${name}" ships a draw file (${name}.draw-frame.js, .draw-host.mjs or .draw-shim.mjs) but its manifest declares no draw`);
    return;
  }
  const exec = m.render?.exec?.hydrate;
  if (exec !== 'browser' && exec !== 'pass') errors.push(`plugin "${name}" declares draw but has no browser half (render.exec.hydrate "browser" or "pass"), so there is nothing to send to a frame`);
  if (!m.payload || !Object.keys(m.payload).length) errors.push(`plugin "${name}" declares draw but no payload: the frame runs the payload library`);
  if (!exp.hasDrawFrame) errors.push(`plugin "${name}" declares draw but has no ${name}.draw-frame.js exporting draw(job, env)`);
  if (exp.drawFrameSource && /\brequire\s*\(|^\s*import\b|\bimport\s*\(/m.test(stripComments(exp.drawFrameSource))) {
    errors.push(`plugin "${name}"'s ${name}.draw-frame.js requires or imports a module; its text is hashed into the frame's one script, so everything it needs must come through env`);
  }
  if (exp.drawFrameModuleScope) {
    errors.push(`plugin "${name}"'s ${name}.draw-frame.js has code outside draw() (${JSON.stringify(exp.drawFrameModuleScope.slice(0, 60))}); the frame receives only the function's own text, so move it inside`);
  }
  const frame = draw.frame || {};
  if (frame.library === 'esm' && !(m.vendor?.esm && m.vendor?.['esm-chunks'])) errors.push(`plugin "${name}" draws from a module graph (draw.frame.library "esm") but its vendor has no esm and esm-chunks copy`);
  if (frame.library !== 'esm' && frame.preload) errors.push(`plugin "${name}" gives draw.frame.preload but its library is not a module graph`);
  if (frame.usesHydrate && exec !== 'browser') errors.push(`plugin "${name}" says its frame uses its hydrate function (draw.frame.usesHydrate) but its hydrate is not a browser hydrate function`);
  if (draw.host === true && !exp.hasDrawHost) errors.push(`plugin "${name}" declares draw.host but has no ${name}.draw-host.mjs exporting prepare(job, env) or finish(raw, env)`);
  if (draw.host !== true && exp.hasDrawHost) errors.push(`plugin "${name}" ships ${name}.draw-host.mjs but its manifest does not declare draw.host`);
  if (draw.shim === true && !exp.hasDrawShim) errors.push(`plugin "${name}" declares draw.shim but has no ${name}.draw-shim.mjs exporting createShim(host, doc, css)`);
  if (draw.shim !== true && exp.hasDrawShim) errors.push(`plugin "${name}" ships ${name}.draw-shim.mjs but its manifest does not declare draw.shim`);
  if (exec === 'pass' && draw.shim !== true) errors.push(`plugin "${name}" is drawn by a runtime pass that calls the library's global itself, so draw needs shim: a stand-in for that global`);
  if (exec === 'browser' && draw.shim === true) errors.push(`plugin "${name}" has a hydrate function that receives ctx.draw, so draw.shim is not used; drop it`);
}

/** One plugin, at most, renders the fences no plugin claims (`contributes.codeRenderer`). */
function checkCodeRenderer(byName, errors) {
  const owners = [...byName.values()].filter((p) => p.manifest.contributes?.codeRenderer === true).map((p) => p.manifest.name);
  if (owners.length > 1) errors.push(`plugins ${owners.map((n) => `"${n}"`).join(' and ')} all declare codeRenderer; one plugin renders the fences no plugin claims`);
}

function checkOneToOne(name, m, exp, errors) {
  const declared = Object.keys(m.contributes?.syntax || {});
  const compare = (what, exported) => {
    const have = new Set(exported || []);
    for (const t of declared) if (!have.has(t)) errors.push(`plugin "${name}" declares syntax "${t}" but its ${what} exports none`);
    for (const t of have) if (!declared.includes(t)) errors.push(`plugin "${name}" exports ${what} "${t}" that its manifest does not declare`);
  };
  if (declared.length || exp.rules?.length) compare('syntax rule', exp.rules);
  if (declared.length || exp.renderers?.length) compare('renderer', exp.renderers);
  if (declared.length && !exp.detect) errors.push(`plugin "${name}" contributes syntax but its syntax module exports no detect(source)`);

  // FENCES: every declared fence has a renderer in `<name>.render.js`'s `fences`, and `fences`
  // holds nothing undeclared — an exported fence renderer is installed by name, so an undeclared
  // one would be a fence no manifest admits to.
  // A fence rendered `as: "code"` is the one exception: the engine's code renderer draws it (the
  // plugin draws it later, by `bake` or the runtime), so it has no renderer, and an alias would
  // be a second language class the plugin's other halves never look for.
  const codeFences = Object.entries(m.contributes?.fences || {}).filter(([, d]) => d.as === 'code').map(([f]) => f);
  for (const f of codeFences) {
    if ((m.contributes.fences[f].aliases || []).length) errors.push(`plugin "${name}" gives code fence "${f}" aliases; a fence rendered as code takes none`);
  }
  const fences = Object.keys(m.contributes?.fences || {}).filter((f) => !codeFences.includes(f));
  const haveFences = new Set(exp.fences || []);
  for (const f of codeFences) if (haveFences.has(f)) errors.push(`plugin "${name}" exports a renderer for fence "${f}", which its manifest renders as code`);
  for (const f of codeFences) haveFences.delete(f);
  for (const f of fences) if (!haveFences.has(f)) errors.push(`plugin "${name}" declares fence "${f}" but its render module's \`fences\` has no renderer for it`);
  for (const f of haveFences) if (!fences.includes(f)) errors.push(`plugin "${name}" exports a renderer for fence "${f}" that its manifest does not declare`);

  // HYDRATE: declared ⇔ `<name>.hydrate.js` exports `hydrate`. The module is ALSO run serialized
  // on the CLI export page (lib/plugins/hydrate-script.js), so it may not require or import.
  const wantsHydrate = Boolean(m.contributes?.hydrate);
  // `render.exec.hydrate: "pass"`: the browser half is a document PASS — `createPass(ctx)`, which
  // the runtime bundles and drives (lib/plugins/mermaid/mermaid.hydrate.js). It is never
  // serialized, so it may require the kernels it shares with its bake; and the CLI export page,
  // which carries no runtime, needs that `bake` to draw it at all.
  const isPass = m.render?.exec?.hydrate === 'pass';
  if (isPass && !wantsHydrate) errors.push(`plugin "${name}" says its hydrate is a pass (render.exec.hydrate "pass") but declares no hydrate`);
  if (isPass && m.contributes?.bake !== true) errors.push(`plugin "${name}" is drawn by a runtime pass but declares no bake; the CLI export page carries no runtime, so nothing would draw it there`);
  if (isPass && wantsHydrate && !exp.hasPass) errors.push(`plugin "${name}" declares a hydrate pass but has no ${name}.hydrate.js exporting createPass(ctx)`);
  if (isPass && exp.hasHydrate) errors.push(`plugin "${name}"'s ${name}.hydrate.js exports hydrate(el, ctx), but its manifest says its hydrate is a pass; export createPass(ctx) or drop "pass"`);
  if (!isPass && exp.hasPass) errors.push(`plugin "${name}"'s ${name}.hydrate.js exports createPass(ctx), but its manifest does not say its hydrate is a pass (render.exec.hydrate "pass")`);
  if (!isPass && wantsHydrate && !exp.hasHydrate) errors.push(`plugin "${name}" declares hydrate but has no ${name}.hydrate.js exporting hydrate(el, ctx)`);
  if (!wantsHydrate && (exp.hasHydrate || exp.hasPass)) errors.push(`plugin "${name}" ships ${name}.hydrate.js but its manifest declares no hydrate`);
  if (!isPass && exp.hydrateSource && /\brequire\s*\(|^\s*import\b|\bimport\s*\(/m.test(stripComments(exp.hydrateSource))) {
    errors.push(`plugin "${name}"'s ${name}.hydrate.js requires or imports a module; it runs serialized on the CLI export page, so everything it needs must come through ctx`);
  }
  if (exp.hydrateModuleScope) {
    errors.push(`plugin "${name}"'s ${name}.hydrate.js has code outside hydrate() (${JSON.stringify(exp.hydrateModuleScope.slice(0, 60))}); the CLI export page receives only the function's own text, so move it inside`);
  }
  if (m.payload && !wantsHydrate) errors.push(`plugin "${name}" declares a payload but no hydrate to use it`);
  if (Object.keys(m.payload || {}).length > 1) errors.push(`plugin "${name}" declares more than one payload file; the host loads one per plugin in api 1`);

  // HIGHLIGHT: declared ⇔ `<name>.highlight.js` exports `highlight(hljs)`, and the plugin has a code
  // fence to register it under — the grammar colors the source of a fence the engine renders as
  // code, so a plugin with none would install a language nothing ever names.
  const wantsHighlight = m.contributes?.highlight === true;
  if (wantsHighlight && !exp.hasHighlight) errors.push(`plugin "${name}" declares highlight but has no ${name}.highlight.js exporting highlight(hljs)`);
  if (!wantsHighlight && exp.hasHighlight) errors.push(`plugin "${name}" ships ${name}.highlight.js but its manifest declares no highlight`);
  if (wantsHighlight && !codeFences.length) errors.push(`plugin "${name}" declares highlight but no fence rendered as code (\`as: "code"\`) to register it under`);

  // CHECK: declared ⇔ `<name>.check.mjs` exports `check(body, ctx)`, and the plugin has a fence to check — the
  // Studio hands it each of the plugin's fences in a deck (spec/LPM.md §4.8, 0.16-draft).
  const wantsCheck = m.contributes?.check === true;
  if (wantsCheck && exp.hasCheck !== true) errors.push(`plugin "${name}" declares check but has no ${name}.check.mjs exporting check(body, ctx)`);
  if (!wantsCheck && exp.hasCheck) errors.push(`plugin "${name}" ships ${name}.check.mjs but its manifest declares no check`);
  if (wantsCheck && !Object.keys(m.contributes?.fences || {}).length) errors.push(`plugin "${name}" declares check but no fence for it to check`);

  // NARRATE: declared ⇔ `<name>.narrate.js` exports `createNarrator(say)`, and the plugin has a fence to read aloud
  // (spec/LPM.md §4.10).
  const wantsNarrate = m.contributes?.narrate === true;
  if (wantsNarrate && exp.hasNarrate !== true) errors.push(`plugin "${name}" declares narrate but has no ${name}.narrate.js exporting createNarrator(say)`);
  if (!wantsNarrate && exp.hasNarrate) errors.push(`plugin "${name}" ships ${name}.narrate.js but its manifest declares no narrate`);
  if (wantsNarrate && !Object.keys(m.contributes?.fences || {}).length) errors.push(`plugin "${name}" declares narrate but no fence for it to read`);

  // EDITOR GRAMMAR: a fence declares `editor.grammar` ⇔ `<name>.editor.mjs` exports a grammar for it (alias, keywords,
  // a stream parser), and the module brings none for a fence that does not declare one (spec/LPM.md §4.11).
  const grammarFences = Object.entries(m.contributes?.fences || {}).filter(([, d]) => d?.editor?.grammar === true).map(([f]) => f);
  const brought = Array.isArray(exp.editorGrammars) ? exp.editorGrammars : [];
  if (exp.editorGrammars === 'invalid') errors.push(`plugin "${name}" ships ${name}.editor.mjs but it exports no editor.grammars`);
  for (const f of grammarFences) if (!brought.includes(f)) errors.push(`plugin "${name}" declares an editor grammar for fence "${f}" but ${name}.editor.mjs brings none (alias, keywords, parser)`);
  for (const f of brought) if (!grammarFences.includes(f)) errors.push(`plugin "${name}" brings an editor grammar for "${f}" in ${name}.editor.mjs but no fence of that name declares editor.grammar`);

  // REMOTE REFS (spec/LPM.md §3.4): what a runtime-drawn plugin ADDS to the host's floor for its fence text
  // (lib/core/web-ref-readers.js `BASE_FENCE_FORBIDDEN`, which always runs and which a manifest can only narrow). The
  // host validates every pattern here, before the build writes it into a literal (lib/core/fence-refs.generated.js).
  if (m.remoteRefs) {
    if (m.render?.exec?.hydrate !== 'pass') errors.push(`plugin "${name}" declares remoteRefs but its fences are not drawn from their text by a runtime pass (render.exec.hydrate "pass"), so no reader would apply them`);
    if (!Object.keys(m.contributes?.fences || {}).length) errors.push(`plugin "${name}" declares remoteRefs but no fence for them to read`);
    for (const f of m.remoteRefs.forbidden || []) errors.push(...remoteRefPatternErrors(name, f));
  }

  // FIGURE: declared ⇔ `<name>.figure.mjs` exports `figure` ({ openTag, finishRoot }), and the plugin's figures leave a
  // file baked (`render.surfaces.pdf` or `.player` is `figure-baked`): the Studio's export rebuilds the live figure into
  // that shape (spec/LPM.md §4.9, 0.16-draft).
  const wantsFigure = m.contributes?.figure === true;
  if (wantsFigure && exp.hasFigure !== true) errors.push(`plugin "${name}" declares figure but has no ${name}.figure.mjs exporting figure { openTag, finishRoot }`);
  if (!wantsFigure && exp.hasFigure) errors.push(`plugin "${name}" ships ${name}.figure.mjs but its manifest declares no figure`);
  if (wantsFigure && m.render?.surfaces?.pdf !== 'figure-baked' && m.render?.surfaces?.player !== 'figure-baked') errors.push(`plugin "${name}" declares figure but no surface where its figures leave a file baked (render.surfaces.pdf or .player: "figure-baked")`);

  // CODE RENDERER: declared ⇔ `<name>.render.js` exports `codeRenderer` ({ highlighter, render }).
  // The role is the renderer for every fence no plugin claims; at most one plugin fills it
  // (checkCodeRenderer below), so which plugin colors a deck's code is never a question of order.
  const wantsCodeRenderer = m.contributes?.codeRenderer === true;
  if (wantsCodeRenderer && !exp.hasCodeRenderer) errors.push(`plugin "${name}" declares codeRenderer but its render module exports no codeRenderer with render() and highlighter.highlight()`);
  if (!wantsCodeRenderer && exp.hasCodeRenderer) errors.push(`plugin "${name}" exports a codeRenderer that its manifest does not declare`);

  // BAKE: declared ⇔ `<name>.bake.js` exports `bake`, and says where it runs. Node-side only:
  // lib/plugins/host-bake.js loads it on the CLI, and no browser bundle ever does.
  const wantsBake = m.contributes?.bake === true;
  checkDraw(name, m, exp, errors);
  if (wantsBake && !exp.hasBake) errors.push(`plugin "${name}" declares bake but has no ${name}.bake.js exporting bake(source, ctx)`);
  if (!wantsBake && exp.hasBake) errors.push(`plugin "${name}" ships ${name}.bake.js but its manifest declares no bake`);
  if (wantsBake && !m.render?.exec?.bake) errors.push(`plugin "${name}" declares bake but not where it runs (render.exec.bake)`);
  if (!wantsBake && m.render?.exec?.bake) errors.push(`plugin "${name}" says where its bake runs but declares no bake`);

  // SOURCE HOOK: declared ⇔ `<name>.source.mjs` exports `compileSource`, and only on an EMBEDDED plugin. The hook runs
  // on every deck before admission decides which plugins it loads, so a plugin a host could switch off would run
  // anyway; and a plugin that arrives as data never declares one (lib/core/code-shape.mjs keeps it off the list a zip
  // plugin may carry). Contract: engineering/decisions/2026-10-17-meta-record.md §5.0.
  const wantsSource = m.contributes?.source === true;
  if (wantsSource && !exp.hasSource) errors.push(`plugin "${name}" declares source but has no ${name}.source.mjs exporting compileSource(source)`);
  if (!wantsSource && exp.hasSource) errors.push(`plugin "${name}" ships ${name}.source.mjs but its manifest declares no source`);
  if (wantsSource && m.embedded !== true) errors.push(`plugin "${name}" declares a source hook but is not embedded; a source hook runs on every deck, so only an embedded plugin may declare one`);

  // DISPATCH: a plugin that offers an extension point keeps the module that calls its fillers in
  // its own folder — `<name>.dispatch.js` (the chart family's kind table and `run`) — and only such
  // a plugin ships one. The build wires it into lib/plugins/dispatch.generated.js, the table by plugin
  // name the host's frame reads (lib/transformers/chart-frame.js), as §4.3 of the plugin-system note
  // keeps section transforms (spec/LPM.md §4.7). What it rules out is the dispatch living in a
  // component folder, the arrangement phase F retired. In-tree only (kinds.js `code`).
  const offersSlot = Object.keys(m.contributes?.extensionPoints || {}).length > 0;
  if (offersSlot && !exp.hasDispatch) errors.push(`plugin "${name}" offers an extension point but has no ${name}.dispatch.js holding the code that calls its fillers`);
  if (!offersSlot && exp.hasDispatch) errors.push(`plugin "${name}" ships ${name}.dispatch.js but offers no extension point`);

  // VENDORED LIBRARIES: every copy the plugin owns (a payload's `vendored`, and each `vendor`
  // entry) must be on disk, byte for byte the one its manifest records — a file's SHA-256, a
  // directory's tree hash (lib/core/payload-path.js). The copy is what every surface ships, so an
  // edit to it, or a refresh that forgot the record, fails here rather than shipping unannounced.
  const copies = copiesOf(m);
  for (const { entry } of copies) {
    if (!exp.vendored) break;
    const got = exp.vendored[entry.file];
    if (!got) errors.push(`plugin "${name}" vendors ${entry.file}, which is missing — run npm run vendor:plugins`);
    else if (got !== entry.sha256) errors.push(`plugin "${name}"'s ${entry.file} does not match its manifest's sha256 — refresh it with npm run vendor:plugins, which rewrites both, rather than editing either by hand`);
  }
  // And vendor/ holds ONLY those copies. The source gates (tools/check-ownership.js
  // isVendoredLibraryDir, biome, knip, c8) skip the folder because a third-party build is not our
  // source; a file no manifest names and hashes would ride that skip past every one of them.
  const copyFiles = copies.map(({ entry }) => entry.file);
  for (const f of exp.vendorFiles || []) {
    if (!copyFiles.some((d) => (d.endsWith('/') ? f.startsWith(d) : f === d))) errors.push(`plugin "${name}" has ${f}, which no copy in its manifest vendors — vendor/ holds only declared, hashed library copies (the source gates skip it), so move our own code out of it`);
  }

  // STYLES and TOKENS: `styles: true` ⇔ `<name>.styles.css`, and `tokens` is exactly the set of
  // `var(--…)` reads in it — so the manifest's token list is a checked fact, not a promise.
  const wantsStyles = m.contributes?.styles === true;
  if (wantsStyles && !exp.hasStyles) errors.push(`plugin "${name}" declares styles but has no ${name}.styles.css`);
  if (!wantsStyles && exp.hasStyles) errors.push(`plugin "${name}" ships ${name}.styles.css but its manifest does not declare styles`);
  if (exp.hasStyles) {
    const read = new Set([...stripComments(exp.stylesSource || '').matchAll(/var\(\s*(--[a-z][a-z0-9-]*)/g)].map((x) => x[1]));
    const listed = new Set(m.tokens || []);
    for (const t of read) if (!listed.has(t)) errors.push(`plugin "${name}"'s stylesheet reads ${t}, which its manifest's \`tokens\` does not list`);
    for (const t of listed) if (!read.has(t)) errors.push(`plugin "${name}" lists token ${t}, which its stylesheet never reads`);
  } else if ((m.tokens || []).length) {
    errors.push(`plugin "${name}" lists tokens but ships no stylesheet`);
  }

  // GLOBAL STYLES: `globalStyles: true` ⇔ `<name>.global.css`, which holds only document-level rules (`html`, `body`,
  // `:root`); the plugin's own stylesheet may hold none. A rule that reaches every page is declared, owned and read.
  const wantsGlobal = m.contributes?.globalStyles === true;
  if (wantsGlobal && !exp.hasGlobalStyles) errors.push(`plugin "${name}" declares globalStyles but has no ${name}.global.css`);
  if (!wantsGlobal && exp.hasGlobalStyles) errors.push(`plugin "${name}" ships ${name}.global.css but its manifest does not declare globalStyles`);
  if (exp.hasGlobalStyles) {
    try {
      globalSheetRules(exp.globalSource || '', `plugin "${name}"'s ${name}.global.css`, name);
    } catch (e) {
      errors.push(e.message);
    }
  }
  if (exp.hasStyles) {
    for (const r of documentRules(exp.stylesSource || '')) errors.push(`plugin "${name}"'s ${name}.styles.css holds a document-level rule (${r.text}): move it to ${name}.global.css and declare contributes.globalStyles`);
  }

  // INLINE, SERVICES, DATA: each declared ⇔ its role module exports it, key for key. An inline
  // kind is a usage the payload waits on, so a plugin with one needs `detect(source)` too.
  const kinds = Object.keys(m.contributes?.inline || {});
  const haveKinds = new Set(exp.inline || []);
  for (const k of kinds) if (!haveKinds.has(k)) errors.push(`plugin "${name}" declares inline kind "${k}" but its ${name}.inline.js exports none`);
  for (const k of haveKinds) if (!kinds.includes(k)) errors.push(`plugin "${name}" exports inline kind "${k}" that its manifest does not declare`);
  for (const k of kinds) {
    for (const fn of ['resolve', 'html', 'element', 'diagnose']) {
      if (haveKinds.has(k) && !(exp.inlineFns?.[k] || []).includes(fn)) errors.push(`plugin "${name}"'s inline kind "${k}" exports no ${fn}()`);
    }
  }
  if (kinds.length && !exp.detect) errors.push(`plugin "${name}" contributes an inline kind but its syntax module exports no detect(source)`);
  const services = m.contributes?.services || [];
  const haveServices = new Set(exp.services || []);
  for (const sv of services) if (!haveServices.has(sv)) errors.push(`plugin "${name}" declares service "${sv}" but its ${name}.services.js exports none`);
  for (const sv of haveServices) if (!services.includes(sv)) errors.push(`plugin "${name}" exports service "${sv}" that its manifest does not declare`);
  const lintRules = m.contributes?.lint || [];
  if (lintRules.length && !exp.hasLint) errors.push(`plugin "${name}" declares lint rules but has no ${name}.lint.js exporting lint`);
  if (!lintRules.length && exp.hasLint) errors.push(`plugin "${name}" ships ${name}.lint.js but its manifest declares no lint rules`);
  const wantsData = m.contributes?.data === true;
  if (wantsData && !exp.hasData) errors.push(`plugin "${name}" declares data but has no ${name}.data.generated.js`);
  if (!wantsData && exp.hasData) errors.push(`plugin "${name}" ships ${name}.data.generated.js but its manifest does not declare data`);

  for (const [token, rule] of Object.entries(m.contributes?.syntax || {})) {
    const [side, anchor] = Object.entries(rule.anchor || {})[0] || [];
    if (!HOST_ANCHORS[rule.kind]?.includes(anchor)) {
      errors.push(`plugin "${name}" anchors syntax "${token}" ${side} "${anchor}", which is not a host ${rule.kind} rule (${(HOST_ANCHORS[rule.kind] || []).join(', ')})`);
    }
    if (rule.opaque && rule.kind !== 'block') errors.push(`plugin "${name}" marks inline syntax "${token}" opaque; only a block can be`);
    if (rule.kind === 'block') {
      // Required, not defaulted: a forward-scanning rule nobody declared is exactly what lets an
      // incremental re-parse answer wrongly without any test noticing (fuoco decision note §10).
      if (rule.scansAhead === undefined) errors.push(`plugin "${name}" block syntax "${token}" must declare scansAhead: false, or a pattern for the lines it reads ahead for`);
      else if (typeof rule.scansAhead === 'string') {
        try { new RegExp(rule.scansAhead, 'm'); } catch (err) { errors.push(`plugin "${name}" block syntax "${token}" scansAhead is not a valid pattern: ${err.message}`); }
      } else if (rule.scansAhead !== false) errors.push(`plugin "${name}" block syntax "${token}" scansAhead must be false or a pattern string`);
    } else if (rule.scansAhead !== undefined) errors.push(`plugin "${name}" declares scansAhead on inline syntax "${token}"; only a block rule parses lines`);
    if (rule.kind === 'inline') {
      for (const ch of rule.triggers || []) {
        if (!TEXT_TERMINATORS.has(ch)) {
          errors.push(`plugin "${name}" triggers inline syntax "${token}" on ${JSON.stringify(ch)}, which markdown-it's text rule consumes before any plugin rule runs; pick one of ${[...TEXT_TERMINATORS].join(' ')}`);
        }
      }
    }
  }
}

/**
 * THE INLINE CONTRACT (spec/LPM.md §3.5, §3.6; 2026-11-29-studio-reaches-plugins-through-the-contract.md §4, §4.1): what a
 * plugin whose syntax an author TYPES in prose (math's `$…$`, a pill's `` `{…}` ``) owes the host.
 *
 *   - its output kind is one the host has a profile for, and its `limits` only lower that kind's ceilings;
 *   - `editor` needs `atomic` (an editor that draws the span as one node must also keep find and replace out of it),
 *     and is for an inline rule (a block is already its own region in the editor);
 *   - `marker` needs the `plainText` service, the only way the host reads a marked span's words;
 *   - every plugin with inline syntax or an inline kind ships a `hostile:` group in its fixtures, which the conformance
 *     harness holds to the host's inert-output checks (`exp.hostileCases`, counted by the build).
 */
function checkInlineContract(name, m, exp, errors) {
  const kind = m.render?.output ?? 'html';
  if (!OUTPUT_KINDS.includes(kind)) errors.push(`plugin "${name}" declares render.output "${kind}", which is not an output kind the host has a profile for (${OUTPUT_KINDS.join(', ')}); a new kind is a host change, never a manifest string`);
  else for (const e of limitsErrors(kind, m.limits)) errors.push(`plugin "${name}" ${e}`);
  const services = new Set(m.contributes?.services || []);
  const marked = [];
  for (const [token, rule] of Object.entries(m.contributes?.syntax || {})) {
    if (rule.editor && rule.atomic !== true) errors.push(`plugin "${name}" gives syntax "${token}" an editor node but does not mark it atomic, so find and replace could edit inside the node`);
    if (rule.editor && rule.kind !== 'inline') errors.push(`plugin "${name}" gives block syntax "${token}" an editor node; only an inline rule has one`);
    if (rule.marker) marked.push(`syntax "${token}"`);
  }
  for (const [fence, decl] of Object.entries(m.contributes?.fences || {})) if (decl.marker) marked.push(`fence "${fence}"`);
  if (marked.length && !services.has('plainText')) errors.push(`plugin "${name}" marks its ${marked.join(', ')} output but offers no plainText service, so the host could not read the marked span's words`);
  const typed = Object.values(m.contributes?.syntax || {}).some((r) => r.kind === 'inline') || Object.keys(m.contributes?.inline || {}).length > 0;
  if (typed && exp.hostileCases !== undefined && exp.hostileCases < 1) errors.push(`plugin "${name}" brings inline syntax but its ${name}.fixtures.md has no "hostile:" cases; every inline plugin proves its output stays inert under a script breakout and an attribute breakout`);
}

function checkDependencies(byName, errors) {
  for (const [name, p] of byName) {
    const m = p.manifest;
    for (const dep of [...(m.requires || []), ...(m.optional || [])]) {
      if (dep === name) errors.push(`plugin "${name}" depends on itself`);
    }
    for (const dep of m.requires || []) {
      if (!byName.has(dep)) errors.push(`plugin "${name}" requires "${dep}", which is not installed`);
    }
    for (const dep of m.requires || []) {
      if ((m.optional || []).includes(dep)) errors.push(`plugin "${name}" lists "${dep}" as both required and optional`);
    }
  }
}

function checkSyntaxClaims(byName, errors) {
  const tokenOwner = new Map();
  const triggerOwner = new Map(); // `${kind}:${char}` → plugin
  for (const [name, p] of byName) {
    for (const [token, rule] of Object.entries(p.manifest.contributes?.syntax || {})) {
      const prev = tokenOwner.get(token);
      if (prev && prev !== name) errors.push(`plugins "${prev}" and "${name}" both emit token "${token}"`);
      tokenOwner.set(token, name);
      for (const ch of rule.triggers || []) {
        const key = `${rule.kind}:${ch}`;
        const owner = triggerOwner.get(key);
        if (owner && owner !== name) errors.push(`plugins "${owner}" and "${name}" both claim the ${rule.kind} trigger ${JSON.stringify(ch)}`);
        triggerOwner.set(key, name);
      }
    }
  }
}

/**
 * One fence table: a name or alias belongs to one plugin, and never to a code language — a
 * plugin that claimed `json` would take over every JSON code block in every deck.
 *
 * The exception is time. The reserved set is read from the INSTALLED highlight.js, so a release
 * that adds a language named like a shipped fence (`math`, say) would otherwise fail every build
 * on a Dependabot bump, with no way out but renaming a fence authors already write. A claim the
 * committed registry already records for the SAME plugin (`shipped`) is grandfathered: the plugin
 * keeps the name — the host's fence table routes it before any code renderer — and the build
 * warns. A new claim, or a shipped name moving to another plugin, still fails.
 */
function checkFenceClaims(byName, reserved, shipped, errors, warnings) {
  const owner = new Map();
  for (const [name, p] of byName) {
    for (const [fence, decl] of Object.entries(p.manifest.contributes?.fences || {})) {
      for (const claim of [fence, ...(decl.aliases || []).map((a) => a.name)]) {
        if (reserved.has(claim)) {
          if (shipped.get(claim) === name) {
            warnings.push(`plugin "${name}" keeps fence "${claim}", which a code language now also names; the plugin shipped it first, so ${claim} code blocks render as the plugin's`);
          } else {
            errors.push(`plugin "${name}" claims fence "${claim}", which a code language already owns; pick another name`);
          }
        }
        const prev = owner.get(claim);
        if (prev) errors.push(`plugins "${prev}" and "${name}" both claim fence "${claim}"`);
        owner.set(claim, name);
      }
    }
    for (const a of Object.values(p.manifest.contributes?.fences || {}).flatMap((d) => d.aliases || [])) {
      if (a.deprecated && !Object.hasOwn(p.manifest.contributes?.diagnostics || {}, `${name}/deprecated-alias`)) {
        errors.push(`plugin "${name}" has a deprecated fence alias "${a.name}" but declares no "${name}/deprecated-alias" diagnostic to report it with`);
      }
    }
  }
}

/**
 * The files the runtime's host stages BESIDE itself, flat, by file name — so a payload's file name
 * must not be another plugin's, nor one the host already serves. Two libraries both called
 * `index.js` would overwrite each other in docs/scripts/sync-playground-assets.mjs and share one
 * load state in the host, with no error anywhere (HARD RULE #25 inversion lens).
 */
const HOST_ASSET_FILES = Object.freeze(['lattice-runtime.js', 'lattice-dagre.js', 'lattice-playground.js', 'lattice-katex.js']);
/** A payload may not take a data plugin's on-demand file name either (tools/build-plugin-data-bundles.js). */
const DATA_FILE_PATTERN = /^lattice-plugin-[a-z][a-z0-9-]*\.js$/;

function checkPayloadFiles(byName, errors) {
  const owner = new Map();
  for (const [name, p] of byName) {
    for (const payload of Object.values(p.manifest.payload || {})) {
      const file = String(payload.from || '').split('/').pop();
      if (DATA_FILE_PATTERN.test(file)) errors.push(`plugin "${name}"'s payload file "${file}" is named like a data plugin's on-demand file`);
      if (HOST_ASSET_FILES.includes(file)) errors.push(`plugin "${name}"'s payload file "${file}" is a file the runtime host already serves beside itself`);
      const prev = owner.get(file);
      if (prev && prev !== name) errors.push(`plugins "${prev}" and "${name}" both load a payload file named "${file}"; the host stages payloads flat by file name`);
      owner.set(file, name);
    }
  }
}

/**
 * The tag characters a record may open with (Segno's TAGS, docs/src/lib/segno/notation-grammar.ts),
 * and the ones the host's own rows already claim: none, since a mark takes no tag. (`~` was the host's spark until the
 * sparks plugin took it, 2026-10-16; now that plugin's manifest claims it.) A pill takes none either, and is the one
 * `untagged` kind: the pills plugin's, which is embedded (2026-10-17-pills-plugin.md § 4.2).
 * Copied rather than imported so this file stays dependency-free;
 * test/unit/plugins/contribution-points.test.js holds the copy to Segno's own list, and
 * test/unit/core/inline-code-table.test.js holds HOST_INLINE to the dispatcher's own rows.
 */
const INLINE_TAGS = Object.freeze(['~', '^', '!', '>']);
// The host draws no inline kind of its own since the checks plugin took the check shortcut (2026-10-18-checks.md §18).
const HOST_INLINE = Object.freeze({ kinds: Object.freeze([]), sigils: Object.freeze({}) });
/** Kind names the host reserves for its EMBEDDED plugins: only an embedded plugin may declare one, so a third plugin can
 *  never draw `@pill{…}` or a check however the registry is assembled. */
const EMBEDDED_KINDS = Object.freeze(['pill', 'state', 'check']);
/** Characters a SHORTCUT may never open with: a record's `{`, the named form's `@`, the record tags, the escape `\`
 *  (a shortcut row is asked before it, so `\[x]` would stop escaping) and the code fence's own backtick. A shortcut
 *  opens with ASCII punctuation and nothing else: the dispatcher keys its rows by an ASCII lead and refuses any other
 *  at load, which would take every render path down rather than report this plugin. */
const SHORTCUT_FORBIDDEN = Object.freeze(['{', '@', '\\', '`', ...INLINE_TAGS]);
const SHORTCUT_CHAR = /^[!-/:-@[-`{-~]$/;

/** One dispatch table: an inline kind's name and its sigil each belong to one row. */
function checkInlineClaims(byName, errors) {
  let untaggedOwner = null;
  const shortcutOwner = new Map();
  const kindOwner = new Map(HOST_INLINE.kinds.map((k) => [k, 'the host']));
  const sigilOwner = new Map(Object.entries(HOST_INLINE.sigils).map(([s, k]) => [s, `the host's ${k}`]));
  for (const [name, p] of byName) {
    for (const [kind, decl] of Object.entries(p.manifest.contributes?.inline || {})) {
      if (EMBEDDED_KINDS.includes(kind) && p.manifest.embedded !== true) {
        errors.push(`plugin "${name}" declares inline kind "${kind}", which the host already owns`);
        continue;
      }
      const prevKind = kindOwner.get(kind);
      if (prevKind) errors.push(`plugin "${name}" declares inline kind "${kind}", which ${prevKind === 'the host' ? 'the host' : `plugin "${prevKind}"`} already owns`);
      kindOwner.set(kind, name);
      if (decl.untagged) {
        // The bare record `{…}` is one spelling; only the embedded plugin that draws it may claim it, and only once.
        if (p.manifest.embedded !== true) errors.push(`plugin "${name}"'s inline kind "${kind}" is untagged, and only an embedded plugin may claim the bare record \`{…}\``);
        else if (decl.sigil !== undefined || decl.shortcut !== undefined) errors.push(`plugin "${name}"'s inline kind "${kind}" is untagged and also declares ${decl.sigil !== undefined ? `the sigil ${JSON.stringify(decl.sigil)}` : `the shortcut ${JSON.stringify(decl.shortcut)}`}`);
        else if (untaggedOwner) errors.push(`plugin "${name}"'s inline kind "${kind}" is untagged, and plugin "${untaggedOwner}" already claims the bare record`);
        else untaggedOwner = name;
        continue;
      }
      if (decl.shortcut !== undefined) {
        // A short fixed spelling that is not a record (`[x]`): one character opens it, and one kind owns that character.
        if (p.manifest.embedded !== true) errors.push(`plugin "${name}"'s inline kind "${kind}" is a shortcut, and only an embedded plugin may declare one`);
        else if (decl.sigil !== undefined || decl.untagged || decl.named) errors.push(`plugin "${name}"'s inline kind "${kind}" is a shortcut and also declares a sigil, untagged or named`);
        else if (typeof decl.shortcut !== 'string' || !SHORTCUT_CHAR.test(decl.shortcut) || SHORTCUT_FORBIDDEN.includes(decl.shortcut)) errors.push(`plugin "${name}"'s inline kind "${kind}" opens its shortcut with ${JSON.stringify(decl.shortcut)}, which is not one free ASCII punctuation character (never ${SHORTCUT_FORBIDDEN.join(' ')})`);
        else if (shortcutOwner.has(decl.shortcut)) errors.push(`plugin "${name}"'s inline kind "${kind}" claims the shortcut ${JSON.stringify(decl.shortcut)}, which ${shortcutOwner.get(decl.shortcut)} already claims`);
        else shortcutOwner.set(decl.shortcut, `"${name}" (${kind})`);
        continue;
      }
      if (decl.named) {
        if (decl.sigil !== undefined) errors.push(`plugin "${name}"'s inline kind "${kind}" is named-only and also declares the sigil ${JSON.stringify(decl.sigil)}`);
        continue;
      }
      if (!INLINE_TAGS.includes(decl.sigil)) errors.push(`plugin "${name}"'s inline kind "${kind}" opens with ${JSON.stringify(decl.sigil)}, which is not a Segno tag character (${INLINE_TAGS.join(' ')})`);
      const prev = sigilOwner.get(decl.sigil);
      if (prev) errors.push(`plugin "${name}"'s inline kind "${kind}" claims the sigil ${JSON.stringify(decl.sigil)}, which ${prev.startsWith('the host') ? prev : `plugin ${prev}`} already claims`);
      sigilOwner.set(decl.sigil, `"${name}" (${kind})`);
    }
  }
}

/**
 * The register keys the host already owns: every first-party front-matter register whose words
 * become `<prefix>-<word>` slide classes. A plugin register under one of these names would stamp
 * classes the host's own register also stamps.
 */
const HOST_REGISTERS = Object.freeze(['card-tag', 'finish', 'drawing', 'split', 'stamp-shape', 'status-shape', 'spectrum', 'heading-rule',
  'eyebrow', 'headline-align', 'card-lift', 'slide-corners', 'cover-layout', 'cards', 'venue', 'chart-finish', 'color-intensity', 'inline-code', 'plugins',
  // Front-matter keys the host reads that are not axis registers, and Marp's own: a plugin register
  // named like one would shadow it in the author's front matter.
  // (`palette`, `class`, `size`, `header`, `footer`, `pagination`, `logo` and every other slide-metadata field are
  // the `meta` plugin's: `checkMetaClaims` refuses a register named like one, from the manifest.)
  'fit', 'color-mode', 'theme', 'claim', 'motion',
  // A retired key the linter rewrites (`backdrop:` folds into `finish:`): a plugin register under it would be moved away.
  'backdrop',
  'card-spectrum', 'trim-spectrum', 'pace', 'delivery', 'glossary', 'lang', 'title']);

/**
 * One register per key, within one register a word names one axis, and no `<key>-<word>` class is
 * one the host already stamps. `hostClasses` (from the build: every first-party modifier token) is
 * what catches a key the HOST_REGISTERS list has not heard of — the list rots, the classes do not.
 */
function checkRegisterClaims(byName, errors, hostClasses = new Set(), lintedKeys = new Set()) {
  const owner = new Map(HOST_REGISTERS.map((r) => [r, 'the host']));
  for (const [name, p] of byName) {
    for (const [key, decl] of Object.entries(p.manifest.contributes?.registers || {})) {
      const prev = owner.get(key);
      if (prev) errors.push(`plugin "${name}" declares register "${key}", which ${prev === 'the host' ? 'the host' : `plugin "${prev}"`} already owns`);
      if (lintedKeys.has(key)) errors.push(`plugin "${name}" declares register "${key}", a pre-1.0 deck key the linter rewrites`);
      owner.set(key, name);
      const wordAxis = new Map();
      for (const [axis, words] of Object.entries(decl.axes || {})) {
        for (const w of words) {
          if (hostClasses.has(`${key}-${w}`)) errors.push(`plugin "${name}"'s register "${key}" would stamp "${key}-${w}", a class the host already owns`);
          const had = wordAxis.get(w);
          if (had) errors.push(`plugin "${name}"'s register "${key}" lists "${w}" on both "${had}" and "${axis}"`);
          wordAxis.set(w, axis);
        }
      }
    }
  }
}

/**
 * The `meta` data provider (record note §5.0): at most one plugin contributes it in api 1, it must be embedded, and no
 * plugin register may take a name a metadata field already owns — a register `footer` would put
 * two meanings on one key of the same comment.
 */
/** Record field names no manifest field lists: the typed class fields, the note channel, the flags (record note §4.2). */
const RECORD_ONLY_NAMES = Object.freeze(['layout', 'variant', 'universal', 'modifiers', 'note', 'carry']);

function checkMetaClaims(byName, errors) {
  const providers = [...byName].filter(([, p]) => p.manifest.contributes?.meta);
  if (providers.length > 1) errors.push(`plugins ${providers.map(([n]) => `"${n}"`).join(' and ')} both contribute meta; api 1 allows one provider`);
  // The meta vocabulary is how a deck is read, so its provider loads on every render with no off switch: that is what `embedded` means.
  for (const [name, p] of providers) {
    if (p.manifest.embedded !== true) errors.push(`plugin "${name}" contributes meta, so it must be embedded (\`"embedded": true\`): without it a deck cannot be read`);
  }
  // The names a slide record reads (record note §5.7: "plugin keys cannot collide with core fields"): every meta field
  // and comment key, the typed class fields, the note channels and the bare flags. Read from the generated `meta`
  // vocabulary too (lib/plugins/meta.generated.mjs), so a harness that resolves a subset without `meta` is still guarded
  // (the P2 follow-up of step 1).
  const { META_COMMENTS, META_FIELDS } = require('./meta.generated.mjs');
  const fields = new Set(providers.flatMap(([, p]) => Object.keys(p.manifest.contributes.meta.fields)));
  const recordNames = new Set([
    ...providers.flatMap(([, p]) => [...Object.keys(p.manifest.contributes.meta.fields), ...Object.keys(p.manifest.contributes.meta.comments || {})]),
    ...Object.keys(META_FIELDS),
    ...Object.keys(META_COMMENTS),
    ...RECORD_ONLY_NAMES,
  ]);
  for (const [name, p] of providers) {
    for (const key of Object.keys(p.manifest.contributes.meta.comments || {})) {
      if (fields.has(key)) errors.push(`plugin "${name}" declares "${key}" as both a meta field and a meta comment key`);
    }
  }
  for (const [name, p] of byName) {
    for (const key of Object.keys(p.manifest.contributes?.registers || {})) {
      if (recordNames.has(key) || recordNames.has(key.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase()))) errors.push(`plugin "${name}" declares register "${key}", which is a slide-metadata field`);
    }
  }
}

/** Block and line comments out, so a word in prose cannot satisfy or trip a source check. */
function stripComments(src) {
  return String(src).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function checkComponentDependencies(byName, components, errors) {
  for (const c of components) {
    for (const dep of c.requires || []) {
      if (!byName.has(dep)) errors.push(`component "${c.name}" requires plugin "${dep}", which is not installed`);
    }
    const declared = new Set([...(c.requires || []), ...(c.optional || [])]);
    for (const used of c.uses || []) {
      if (!declared.has(used)) {
        errors.push(`component "${c.name}"'s gallery uses the "${used}" plugin, but its manifest does not declare it — add "plugins": { "requires": ["${used}"] } (or "optional")`);
      }
    }
  }
}

/**
 * EXTENSION POINTS — a slot a plugin offers and components fill (plugin-system §5, phase F: the
 * chart family's `kernel`). The slot's name is the manifest block a filler declares, so the
 * declaration a chart already carries is the fill; the slot adds only WHO may fill it (`bucket`)
 * and what the plugin calls (`role`, `entry`), which the chart registry generator reads.
 * `componentBlocks` is undefined in a synthetic test that does not exercise the schema arm.
 */
function checkExtensionPoints(byName, components, componentBlocks, errors) {
  const blocks = new Map(); // block → { plugin, slot, bucket }
  const buckets = new Map(); // bucket → `plugin.slot`
  for (const [name, p] of byName) {
    for (const [slot, point] of Object.entries(p.manifest.contributes?.extensionPoints || {})) {
      // The BLOCK a filler declares: the slot's name unless it names one. Slot names are the
      // plugin's own; a block is one global word in every component manifest, so it has one reader.
      const block = point.block || slot;
      const prev = blocks.get(block);
      if (prev) {
        errors.push(`plugins "${prev.plugin}" and "${name}" both offer an extension point filled by the \`${block}\` block`);
        continue;
      }
      if (componentBlocks && !componentBlocks.has(block)) {
        errors.push(`plugin "${name}"'s extension point "${slot}" is filled by the \`${block}\` block, which is not an object block the component manifest schema defines — no component could fill it`);
      }
      const other = buckets.get(point.bucket);
      if (other) errors.push(`extension points "${other}" and "${name}.${slot}" both claim the "${point.bucket}" bucket`);
      buckets.set(point.bucket, `${name}.${slot}`);
      blocks.set(block, { plugin: name, slot, bucket: point.bucket });
    }
  }
  const fills = {};
  for (const c of components) {
    for (const b of c.blocks || []) {
      const slot = blocks.get(b);
      if (!slot) continue;
      if (c.bucket !== slot.bucket) {
        errors.push(`component "${c.name}" declares a \`${b}\` block, but the "${slot.plugin}" plugin's extension point "${slot.slot}" is filled from the "${slot.bucket}" bucket and this component is in "${c.bucket}" — the block would be read by nothing`);
        continue;
      }
      (fills[c.name] ??= []).push(slot.plugin);
    }
  }
  return fills;
}

/** Kahn's algorithm over requires + optional (present ones), ready set kept sorted by name. */
function topoOrder(byName, errors) {
  const deps = new Map();
  for (const [name, p] of byName) {
    deps.set(name, new Set([...(p.manifest.requires || []), ...(p.manifest.optional || [])].filter((d) => byName.has(d))));
  }
  const order = [];
  const done = new Set();
  while (order.length < byName.size) {
    const ready = [...deps.keys()].filter((n) => !done.has(n) && [...deps.get(n)].every((d) => done.has(d))).sort();
    if (!ready.length) {
      const stuck = [...deps.keys()].filter((n) => !done.has(n)).sort();
      errors.push(`plugin dependency cycle among: ${describeCycle(stuck, deps)}`);
      return [];
    }
    order.push(ready[0]);
    done.add(ready[0]);
  }
  return order;
}

function describeCycle(stuck, deps) {
  // Walk from the first stuck plugin until a name repeats; that loop is the cycle.
  const seen = [];
  let at = stuck[0];
  while (!seen.includes(at)) {
    seen.push(at);
    at = [...deps.get(at)].filter((d) => stuck.includes(d)).sort()[0];
  }
  return [...seen.slice(seen.indexOf(at)), at].join(' → ');
}

/**
 * Why a `remoteRefs.forbidden` row cannot be written into the host's scan, or []. A pattern's shape is checked before it
 * is ever compiled. A pattern must compile and read back
 * exactly as written (it is written into a regex literal as is, so a `/` or a line break would end it), carry no flag
 * but `i` (a global or sticky flag makes `.test()` stateful: it would skip every other match), and repeat no group
 * and hold no back-reference (where catastrophic backtracking lives, such as `(a+)+$` or `(a|a)*`; the regex census
 * then decides the literal too, HARD RULE #32). A `before` must name a floor row.
 * @param {string} name  the plugin
 * @param {{ what: string, pattern: string, flags: string, before?: string }} f
 * @returns {string[]}
 */
function remoteRefPatternErrors(name, f) {
  const at = `plugin "${name}"'s remoteRefs row ${JSON.stringify(f.what)}`;
  const out = [];
  if (!/^i?$/.test(String(f.flags))) out.push(`${at} carries the flags ${JSON.stringify(f.flags)}; only \`i\` is allowed (a global or sticky flag makes the scan skip matches)`);
  // The shape is read as text first, so a pattern that could backtrack catastrophically is never compiled at all.
  if (catastrophic(String(f.pattern))) {
    out.push(`${at} repeats a group or uses a back-reference, the shapes that can backtrack catastrophically (${JSON.stringify(f.pattern)}); rewrite it without repeating a group`);
  } else {
    let re = null;
    try {
      re = new RegExp(f.pattern, /^i?$/.test(String(f.flags)) ? f.flags : '');
    } catch (e) {
      out.push(`${at} does not compile: ${e.message}`);
    }
    if (re && re.source !== f.pattern) out.push(`${at} does not read back as written; spell it as a regex literal's source`);
  }
  if (f.before !== undefined && !BASE_FENCE_FORBIDDEN.some(([what]) => what === f.before)) out.push(`${at} is named before ${JSON.stringify(f.before)}, which is not a row of the host's floor`);
  return out;
}

/**
 * Does this regex source REPEAT A GROUP (a `*`, `+`, `?` or `{…}` right after a `)`) or hold a back-reference? Those are
 * where catastrophic backtracking lives: a repeated group whose body can match the same text two ways (`(a+)+`,
 * `(a|a)*`, `(a*){25}`, `(\w|\d)*`) is exponential, and no cheap reading tells the safe ones apart, so a row may not
 * repeat a group at all; no shipped row needs to. Reads the source token by token, escapes and character classes
 * skipped, so a `)` in `[)]` or `\)` does not count. The regex census, which must decide every literal the build
 * writes, is the wall for the slow patterns that remain (polynomial ones such as `\s*\s*x`; HARD RULE #32).
 * @param {string} src
 */
function catastrophic(src) {
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '\\') {
      if (/[1-9k]/.test(src[i + 1] || '')) return true;
      i++;
      continue;
    }
    if (c === '[') {
      for (i++; i < src.length && src[i] !== ']'; i++) if (src[i] === '\\') i++;
      continue;
    }
    if (c === ')' && /^[*+?{]/.test(src[i + 1] || '')) return true;
  }
  return false;
}


module.exports = { resolvePlugins, HOST_ANCHORS, TEXT_TERMINATORS, HOST_ASSET_FILES, INLINE_TAGS, HOST_INLINE, HOST_REGISTERS, remoteRefPatternErrors };
