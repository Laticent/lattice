/**
 * lib/plugins/function-plot/function-plot.hydrate.js — the function-plot plugin's BROWSER half:
 * draw one placeholder with the function-plot library.
 *
 * ONE SOURCE FOR EVERY BROWSER SURFACE. The runtime bundle requires this file (the Studio
 * preview, the Playground, `--fluid`); the CLI export page runs it SERIALIZED, because that page
 * runs without the runtime (lib/plugins/hydrate-script.js). So this module is self-contained —
 * no require, no import, no module-level helper — and everything it needs arrives through `ctx`
 * (lib/plugins/host-browser.mjs). `tools/build-plugin-registry.js` refuses a hydrate module that
 * requires or imports anything. There used to be two copies of this function, one in the runtime
 * and one in the emulator, and they had drifted: only the runtime's marked an error settled.
 *
 * `ctx.lib` is `window.functionPlot`; the host loads it before calling (the manifest's
 * `payload`) and settles the placeholder `unavailable`, with its config as text, when it cannot.
 * A config the library rejects is shown as an error on the slide and settled `error`; returning
 * normally settles it `rendered`.
 *
 * THE VIEWBOX. function-plot draws `<svg class="function-plot" width="1152" height="320">` with
 * no viewBox. On the slide that is fine; re-hosted in a reading article (the Studio Read pane,
 * `--read`, the player's Read · Article) the host's figure rule sets `width:100%; height:auto`,
 * which shrinks the box and leaves the drawing full size inside it, clipped — measured in the
 * Studio Read pane at 390px, one corner of the plot showed. A viewBox equal to the SVG's own size
 * maps one user unit to one pixel, so the slide draws exactly as before and every host that sizes
 * the box scales the drawing with it.
 *
 * @param {HTMLElement} el   the placeholder the fence renderer emitted
 * @param {{ lib: Function, decodeConfig: (el: Element) => string, settle: (el: Element, state: string) => void,
 *   voice: { type: { label: { px: number } }, slidePx: number, live: { label: number } } | null }} ctx
 */
function hydrate(el, ctx) {
  try {
    const cfg = JSON.parse(ctx.decodeConfig(el));
    // A FORMULA IS MATH, OR IT IS REFUSED. A formula is held to a math-only grammar before the library sees the config: numbers, operators, the plot's variables, its own numeric
    // `scope` names and the evaluators' math names, at any depth of `data` (`fn`, `r`, `x`, `y`); no `=` that assigns,
    // no `;`, no `.` outside a number, no brackets, braces, quotes or `$`. Every formula the docs, examples and
    // galleries write passes. A refused formula shows on the slide as an error, like a config the library rejects.
    assertMathOnly(cfg);
    const rect = el.getBoundingClientRect();
    // THE PLOT IS DRAWN SMALLER AND SCALED UP WHEN ITS LABELS ARE LARGE FOR ITS WIDTH. The
    // library lays out at a fixed 40px left margin and picks its tick count from the drawing's
    // width, while the tick text takes the slide's label role. On a 16:9 slide that is 672px
    // of plot to 15px labels; on a square phone slide it is 564px to 36px, so the y labels
    // overran the margin (clipped to `).8`) and the x labels ran together. Here the drawing
    // size divides by `k`, the factor by which the labels are larger for the plot's width than
    // on a 16:9 slide, and the viewBox below scales it back to the box: margin, tick spacing and
    // labels grow together. `--fp-scale` tells the stylesheet to set the labels and strokes at
    // 1/k in drawing units, so they show at their usual size.
    // THE LABEL SIZE IS THE VOICE'S (`ctx.voice`, #3666 S5): `live.label`, the px the slide's own
    // `--fs-meta` computes to on this page, measured by the host. It is the size the stylesheet paints
    // the ticks at, so k is computed from the size that shows. (A table-derived size missed the deck
    // shape's handheld scale and `scale-*`, and shrank a square slide's ticks: the red team, #3829.)
    // `PLOT_WIDTHS_PER_LABEL`: a 16:9 slide's plot is 45 label sizes wide (672 / 15), the
    // proportion the library's fixed margin and tick count were tuned at.
    // Only on a slide: the draw frame's own call has no section, and the parent already scaled.
    const PLOT_WIDTHS_PER_LABEL = 45;
    let k = 1;
    let labelPx = 0;
    const voice = ctx.voice;
    if (voice && el.closest?.('section') && !cfg.width && !cfg.height && el.offsetWidth > 0) {
      labelPx = (voice.live && voice.live.label) || voice.type.label.px * voice.slidePx;
      if (labelPx > 0) k = Math.max(1, (labelPx * PLOT_WIDTHS_PER_LABEL) / el.offsetWidth);
    }
    if (k > 1.05) el.style.setProperty('--fp-scale', k.toFixed(3));
    else {
      k = 1;
      el.style.removeProperty('--fp-scale');
    }
    // DRAWN BY A DRAW FRAME. A page whose host offers `ctx.drawInto` (the Studio and the Playground previews,
    // lib/plugins/host-browser.mjs) never loads the library: the figure's config and size go out, and the
    // drawing, already sanitized by the host, comes back. The frame runs THIS function with a `ctx` of its own and the
    // same seed key, so the drawing is the one every other surface makes (lib/packages/draw-frame-core.mjs).
    if (typeof ctx.drawInto === 'function') {
      const plots = el.ownerDocument ? [...el.ownerDocument.querySelectorAll('[data-lattice-hydrate="function-plot"]')] : [];
      return ctx
        .drawInto(el, {
          kind: 'function-plot',
          configB64: el.getAttribute('data-lattice-config') || '',
          configText: ctx.decodeConfig(el),
          width: Math.round(Number(cfg.width)) || Math.round(rect.width / k) || 480,
          height: Math.round(Number(cfg.height)) || Math.round(rect.height / k) || 320,
          index: plots.indexOf(el),
        })
        .catch((e) => {
          const why = e && e.message ? e.message : String(e);
          el.textContent = /^functionplot error: /.test(why) ? why : `functionplot error: ${why}`;
          el.classList.add('functionplot-error');
          ctx.settle(el, 'error');
        });
    }
    cfg.target = el;
    cfg.width = cfg.width || Math.round(rect.width / k) || 480;
    cfg.height = cfg.height || Math.round(rect.height / k) || 320;
    // No hover tip: in a PDF or a baked page it only adds DOM mass.
    if (!cfg.tip) cfg.tip = { renderer: () => {} };
    // DETERMINISTIC IDS. The library names each plot's clip path and markers from Math.random()
    // and takes no id option, so every export baked new random ids and two runs of the same deck,
    // or the same deck from the CLI and the Studio, never gave the same file
    // (decisions/2026-10-16-player-as-library-audit.md §11.9). For the draw only, Math.random is
    // a small seeded generator keyed on the plot's config and its place among this page's plots,
    // which is the same in every host; a second identical plot still gets its own ids.
    const doc = el.ownerDocument;
    const plots = doc ? [...doc.querySelectorAll('[data-lattice-hydrate="function-plot"]')] : [];
    let seed = 2166136261;
    for (const ch of `${el.getAttribute('data-lattice-config') || ''}#${plots.indexOf(el)}`) seed = Math.imul(seed ^ ch.charCodeAt(0), 16777619) >>> 0;
    const random = Math.random;
    Math.random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    try {
      const chart = ctx.lib(cfg);
      // FEWER TICKS AT THE LARGER LABEL. d3 asks for about ten ticks whatever the width, which
      // at 1/k drawing size runs the labels together. A scaled plot asks for one tick per
      // three label heights across and two up, and redraws (d3 rounds to nice steps).
      if (k > 1 && chart && chart.meta && chart.meta.xAxis && chart.meta.yAxis && typeof chart.draw === 'function') {
        const label = labelPx / k;
        chart.meta.xAxis.ticks(Math.max(2, Math.round(chart.meta.width / (label * 3))));
        chart.meta.yAxis.ticks(Math.max(2, Math.round(chart.meta.height / (label * 2))));
        chart.draw();
      }
    } finally {
      Math.random = random;
    }
    const svg = el.querySelector('svg.function-plot');
    if (svg && !svg.hasAttribute('viewBox')) {
      const w = parseFloat(svg.getAttribute('width'));
      const h = parseFloat(svg.getAttribute('height'));
      if (w > 0 && h > 0) svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    }
  } catch (e) {
    el.textContent = `functionplot error: ${e.message}`;
    el.classList.add('functionplot-error');
    ctx.settle(el, 'error');
  }

  // Nested, not module-level: this function runs serialized on the CLI's export page (see the header).
  function assertMathOnly(config) {
    // The plot's variables, and every name the two evaluators define: `Math` (built-in-math-eval's namespace is
    // `Object.create(Math)`) plus each adapter's own (interval-arithmetic-eval, built-in-math-eval).
    const NAMES = new Set(
      (
        'x y t theta r n ' +
        'abs acos acosh asin asinh atan atan2 atanh cbrt ceil cos cosh exp expm1 floor fround hypot log log10 log1p log2 ' +
        'max min pow round sign sin sinh sqrt tan tanh trunc E LN10 LN2 LOG10E LOG2E PI SQRT1_2 SQRT2 ' +
        'ln fmod mod nthRoot factorial'
      ).split(' '),
    );
    // A built-in property name is never a variable a deck may define.
    const inherited = (name) => name === '__proto__' || name in Object.prototype || name in Function.prototype;
    const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
    const FORMULA_KEYS = new Set(['fn', 'r', 'x', 'y']);
    const scopeNames = new Set();
    const walk = (node, visit) => {
      if (Array.isArray(node)) for (const item of node) walk(item, visit);
      else if (node && typeof node === 'object') {
        for (const key of Object.keys(node)) {
          visit(key, node[key], node);
          walk(node[key], visit);
        }
      }
    };
    walk(config.data, (key, value) => {
      if (key !== 'scope' || !value || typeof value !== 'object' || Array.isArray(value)) return;
      for (const name of Object.keys(value)) {
        if (!IDENT.test(name) || inherited(name)) throw new Error(`the scope name "${name}" is not a variable name`);
        if (typeof value[name] !== 'number') throw new Error(`the scope value of "${name}" is not a number`);
        scopeNames.add(name);
      }
    });
    walk(config.data, (key, value) => {
      if (!FORMULA_KEYS.has(key) || typeof value !== 'string') return;
      // One pass, as the evaluator's lexer reads it: a name (letters, digits, `_`, `$`, not starting with a digit) or a
      // number, each taken whole, so `log1p`, `SQRT1_2` and a scope name like `k1` are names, and the `.` in 1.5 and the
      // `e` in 2e3 belong to their numbers. What is left is operators, parentheses and commas.
      const names = [];
      const rest = value.replace(/([A-Za-z_$][A-Za-z0-9_$]*)|(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi, (_m, name) => {
        if (name) names.push(name);
        return ' 0 ';
      });
      if (/[.;[\]{}'"`$\\]/.test(rest) || /(^|[^=!<>])=(?!=)/.test(rest)) throw new Error(`the formula "${value}" is not math`);
      for (const name of names) {
        if (!(NAMES.has(name) || scopeNames.has(name)) || inherited(name)) throw new Error(`the formula "${value}" uses "${name}", which is not a math function or variable`);
      }
    });
  }
}

module.exports = { hydrate };
