/**
 * lib/plugins/host-katex-wall.js — KaTeX behind a WALL, in this process, with no browser (owner decision 14 and the
 * 2026-10-20 speed rule: "spinning up a browser is an absolute no"; engineering/decisions/
 * 2026-10-19-first-party-plugins-in-the-sandbox.md §3).
 *
 * KaTeX runs inside QuickJS, a small JavaScript engine compiled to WebAssembly (`quickjs-emscripten-core` with the
 * release-sync build). The wall is WebAssembly's own: the code inside reaches its linear memory and nothing else.
 * No `require`, no `fs`, no network, no process, no timers: this module hands it KaTeX's source and one string per
 * formula, and reads one string back. Three limits hold a hostile formula to account:
 *
 *   memory   MEMORY_LIMIT, the WebAssembly memory's hard maximum: a formula that grows without end fails inside
 *   stack    STACK_LIMIT (256 KB), QuickJS's own: runaway recursion in running code fails inside as "stack overflow".
 *            Measured, this does not cost a formula: Node's own stack is the tighter bound, and a formula nested about
 *            100 deep (`\frac` in `\frac`…) overflows it at 1 MB as at 256 KB. That overflow, and a deeply nested
 *            source while QuickJS parses it, surface as a RangeError from the WebAssembly, which this module catches
 *            like any other failure: the instance is dropped and the formula shows its source. KaTeX in Node typesets
 *            such a formula; nothing a deck plausibly holds nests that deep.
 *   time     TIME_LIMIT_MS per formula (the host may pass a lower one), by QuickJS's interrupt handler: a formula that never finishes is stopped
 *
 * A formula that hits a limit, or fails inside in any other way, shows its source, as any KaTeX failure always has, and
 * the whole WebAssembly instance is rebuilt before the next one, so nothing a failed formula left behind reaches another.
 *
 * SYNCHRONOUS ON PURPOSE. `createEngine().render()` is synchronous and thousands of callers depend on it, so the
 * wall loads synchronously: `new WebAssembly.Module` and `new WebAssembly.Instance` (Node allows both on the main
 * thread) handed to the emscripten factory through `instantiateWasm`, and the module built without an `await`.
 * Measured on first use: ~30 ms for the WebAssembly, ~95 ms to load KaTeX inside, once per process.
 *
 * THE OUTPUT IS CHECKED, NEVER RE-SPELLED (`checkTypeset`). parse5, the spec-conformant HTML parser a browser's
 * parse agrees with, reads each result; every node must be on the host's profile for the output kind the plugin
 * declared (lib/core/output-profiles.js OUTPUT_PROFILES.mathml): the tags, the attributes each may carry and the style
 * properties KaTeX's own source emits with `trust` off. A result that passes is returned byte for byte, so every
 * export is identical to the old in-process typeset. One that does not (a KaTeX bug, or an element this list never
 * saw) goes through the full slide sanitizer instead (lib/core/sanitize-slide-html.mjs, DOMPurify on jsdom),
 * which loads only then: its ~0.75 s is why it is the fallback and not the rule.
 *
 * The Playground and the Studio never load this file: tools/build-playground.js swaps it for
 * lib/engine/katex-browser-stub.js, so neither the WebAssembly nor parse5 reaches a web bundle.
 */

const fs = require('node:fs');

// THE HOST'S PROFILE FOR TYPESET MATH (lib/core/output-profiles.js `OUTPUT_PROFILES.mathml`): the vocabulary every result
// is checked against and the wall's own ceilings, each with its justification there. The wall reads them; it writes no
// list of its own (the third copy this file used to hold, #3666 S6). A plugin declares its output kind and may only
// lower a bound (`effectiveLimits`); the host passes the result in.
const { OUTPUT_PROFILES, profileTags } = require('../core/output-profiles.js');
const WALLED_KIND = 'mathml';
const CEILINGS = OUTPUT_PROFILES[WALLED_KIND].limits;
const MEMORY_LIMIT = CEILINGS.memoryBytes.max;
const INITIAL_MEMORY = 16 * 1024 * 1024;
const STACK_LIMIT = CEILINGS.stackBytes.max;
const TIME_LIMIT_MS = CEILINGS.timeMs.max;
// The math plugin's own committed copy (its manifest's `vendor.katex`), read by key: the host runs the plugin's
// library behind the wall, never the installed package.
const KATEX_SOURCE = require('../core/payload-path.js').vendorPath('math', 'katex');

/** One kind's profile, in the form a node is checked against: `{ tags: { '<ns>:<tag>': Set<attr> }, styles, positions, functions }`. */
const VOCABULARIES = new Map();
function vocabularyOf(kind) {
  if (!VOCABULARIES.has(kind)) {
    const p = Object.hasOwn(OUTPUT_PROFILES, kind) ? OUTPUT_PROFILES[kind] : null;
    VOCABULARIES.set(kind, p ? Object.freeze({
      tags: profileTags(kind),
      styles: new Set(p.styles.props),
      positions: new Set(p.styles.positions),
      functions: new Set(p.styles.functions),
    }) : null);
  }
  return VOCABULARIES.get(kind);
}
const NAMESPACES = {
  'http://www.w3.org/1999/xhtml': 'html',
  'http://www.w3.org/2000/svg': 'svg',
  'http://www.w3.org/1998/Math/MathML': 'mathml',
};
// A style value is words, numbers, units, colors and the profile's functions, nothing else: no `url(`, no `image-set(`,
// no escape (`\`), no at-rule, no comment, no quote.
const STYLE_VALUE_RE = /^[\w\s#%.,+\-*()]*$/;

let parse5;
/**
 * True when every node of `html` is on the profile of output `kind` (default: typeset math). A kind with no profile
 * (`html`, the slide floor) passes nothing here: its output goes through the full slide sanitizer instead (`finish`).
 */
function checkTypeset(html, kind = WALLED_KIND) {
  const vocab = vocabularyOf(kind);
  if (!vocab) return false;
  parse5 ??= require('parse5');
  const stack = [parse5.parseFragment(html)];
  while (stack.length) {
    const node = stack.pop();
    if (node.nodeName === '#text') continue;
    if (node.nodeName !== '#document-fragment') {
      const allowed = node.tagName ? vocab.tags[`${NAMESPACES[node.namespaceURI]}:${node.tagName}`] : undefined;
      if (!allowed) return false;
      for (const a of node.attrs) {
        // The parser files `xmlns` under the XMLNS namespace; it may only name the element's own namespace.
        if (a.name === 'xmlns') {
          if (a.value !== node.namespaceURI) return false;
          continue;
        }
        if (a.namespace || a.prefix || !allowed.has(a.name)) return false;
        if (a.name === 'style' && !styleOk(a.value, vocab)) return false;
      }
    }
    for (const c of node.childNodes ?? []) stack.push(c);
  }
  return true;
}

function styleOk(value, vocab) {
  for (const decl of value.split(';')) {
    if (!decl.trim()) continue;
    const at = decl.indexOf(':');
    if (at < 0) return false;
    const prop = decl.slice(0, at).trim();
    const v = decl.slice(at + 1);
    if (!vocab.styles.has(prop) || !STYLE_VALUE_RE.test(v)) return false;
    // Output positions only within its own boxes: `fixed` or `sticky` would let a result cover the slide.
    if (prop === 'position' && !vocab.positions.has(v.trim())) return false;
    for (const m of v.matchAll(/([a-z-]*)\s*\(/gi)) if (!vocab.functions.has(m[1].toLowerCase())) return false;
  }
  return true;
}

let sanitizer;
/** The full slide sanitizer, loaded only for a result `checkTypeset` refused. */
function sanitizeFully(html) {
  if (!sanitizer) {
    const { JSDOM } = require('jsdom');
    const { createSlideSanitizer } = require('../core/sanitize-slide-html.mjs');
    sanitizer = createSlideSanitizer(require('dompurify'), new JSDOM('').window);
  }
  return sanitizer(html);
}

let quickjs; // the QuickJS WebAssembly module: built once per process
let vm; // the context KaTeX lives in: rebuilt, with its WebAssembly instance, after a formula hits a limit
/** Build the QuickJS module synchronously (see the header). */
function quickjsModule() {
  if (quickjs) return quickjs;
  const factory = require('@jitl/quickjs-wasmfile-release-sync/emscripten-module');
  const { QuickJSFFI } = require('@jitl/quickjs-wasmfile-release-sync/ffi');
  const { QuickJSWASMModule } = require('quickjs-emscripten-core');
  const compiled = new WebAssembly.Module(fs.readFileSync(require.resolve('@jitl/quickjs-wasmfile-release-sync/wasm')));
  const emscripten = {
    // THE MEMORY LIMIT. The build imports its memory, so the instance gets one with a hard maximum: growing past it
    // fails inside, as "out of memory". QuickJS's own `setMemoryLimit` cannot be the limit here: this build has no
    // `malloc_usable_size`, so it counts nothing (measured: 2 GB of strings went through a 64 MB setting).
    wasmMemory: new WebAssembly.Memory({ initial: INITIAL_MEMORY / 65536, maximum: MEMORY_LIMIT / 65536 }),
    instantiateWasm(imports, done) {
      const instance = new WebAssembly.Instance(compiled, imports);
      done(instance, compiled);
      return instance.exports;
    },
  };
  factory(emscripten);
  if (!emscripten.calledRun) throw new Error('the QuickJS WebAssembly did not start synchronously');
  emscripten.type = 'sync';
  quickjs = new QuickJSWASMModule(emscripten, new QuickJSFFI(emscripten));
  return quickjs;
}

/** A fresh context holding KaTeX and one entry point, `__typeset(src, optionsJson)`. */
function katexContext() {
  const runtime = quickjsModule().newRuntime();
  runtime.setMaxStackSize(STACK_LIMIT);
  const ctx = runtime.newContext();
  const loaded = ctx.evalCode(
    `var module = { exports: {} }; var exports = module.exports; var self = globalThis;\n${fs.readFileSync(KATEX_SOURCE, 'utf8')}\n` +
      'var katex = module.exports.default || module.exports;\n' +
      'globalThis.__typeset = function (src, options) { return katex.renderToString(src, JSON.parse(options)); };',
    'katex.min.js',
  );
  if (loaded.error) {
    const why = ctx.dump(loaded.error);
    loaded.error.dispose();
    ctx.dispose();
    runtime.dispose();
    throw new Error(`KaTeX did not load inside the wall: ${why?.message ?? why}`);
  }
  loaded.value.dispose();
  return ctx;
}

function dropContext() {
  // NOT disposed piece by piece: QuickJS asserts when a runtime that hit a limit is freed with live objects, and an
  // emscripten abort leaves the instance unusable. The whole WebAssembly instance is dropped instead, and the next
  // formula builds a fresh one (~125 ms), so nothing a stopped formula left behind can reach another.
  vm = undefined;
  quickjs = undefined;
}


/**
 * Run `call(ctx)` inside the wall under the time limit, and read its result as a string. The limit stays installed
 * until the result is read, and the reads run no code inside: a string by `getString`, an error by its `message`
 * through `getProp` alone. `dump` would run getters and `toJSON` inside the wall with no deadline, which code inside
 * could use to hang this process (the checker, 2026-10-20). ANY failure drops the whole instance, so the next call
 * starts clean: a limit, a throw, or a result that is not a string.
 */
function inside(call, timeMs = TIME_LIMIT_MS) {
  vm ??= katexContext();
  const ctx = vm;
  const deadline = Date.now() + Math.min(TIME_LIMIT_MS, timeMs);
  ctx.runtime.setInterruptHandler(() => Date.now() > deadline);
  try {
    const result = call(ctx);
    if (result.error) {
      let message = 'the formula failed inside the wall';
      try {
        const m = ctx.getProp(result.error, 'message');
        if (ctx.typeof(m) === 'string') message = ctx.getString(m);
        m.dispose();
      } catch {
        /* a message that cannot be read is no message: the generic one stands */
      }
      throw new Error(message);
    }
    if (ctx.typeof(result.value) !== 'string') throw new Error('the wall returned something other than a string');
    const out = ctx.getString(result.value);
    result.value.dispose();
    return out;
  } catch (e) {
    dropContext();
    throw e;
  } finally {
    if (vm === ctx) ctx.runtime.removeInterruptHandler();
  }
}

/**
 * KaTeX's output as it may leave. Its own bytes when `checkTypeset` passes them. Otherwise the full sanitizer's
 * result, but only if THAT passes `checkTypeset` too: the slide sanitizer keeps some styles the strict check refuses
 * (`position:fixed`), so falling back to it alone let a refused result through (red team, 2026-11-01). A result
 * neither form admits FAILS CLOSED: this throws, and math.render.js's own catch shows the source.
 */
function finish(html, kind = WALLED_KIND) {
  // A kind with no profile of its own (`html`) is the slide floor: the full sanitizer's result, never the raw text.
  if (!vocabularyOf(kind)) return sanitizeFully(html);
  if (checkTypeset(html, kind)) return html;
  const sanitized = sanitizeFully(html);
  if (checkTypeset(sanitized, kind)) return sanitized;
  throw new Error('KaTeX output refused by the strict check, before and after the full sanitizer');
}

/**
 * `katex.renderToString`, run inside the wall. Throws when KaTeX throws or a limit stops it, as KaTeX itself does,
 * so math.render.js's own catch shows the source.
 * @param {string} src
 * @param {object} options  KaTeX's options; JSON-serializable. The host's bounds are already in it, last (lib/plugins/host.js `wallFor`).
 * @param {{ kind?: string, timeMs?: number }} [bound]  the output kind the host picked the profile by, and the time bound
 * @returns {string}
 */
function renderToString(src, options, { kind = WALLED_KIND, timeMs = TIME_LIMIT_MS } = {}) {
  const html = inside((ctx) => {
    const fn = ctx.getProp(ctx.global, '__typeset');
    const a = ctx.newString(String(src));
    const b = ctx.newString(JSON.stringify(options ?? {}));
    try {
      return ctx.callFunction(fn, ctx.undefined, a, b);
    } finally {
      fn.dispose();
      a.dispose();
      b.dispose();
    }
  }, timeMs);
  return finish(html, kind);
}

/** TEST SEAM: evaluate `code` in KaTeX's own context, under the same limits. Never called by the engine. */
function _insideWall(code) {
  return inside((ctx) => ctx.evalCode(String(code), 'probe.js'));
}

module.exports = { renderToString, checkTypeset, finish, WALLED_KIND, TIME_LIMIT_MS, MEMORY_LIMIT, _insideWall };
