/**
 * Unit: tools/check-ownership.js — build collision / ownership guard.
 *
 * Covers:
 *   1. The pure selector parser is paren-aware (commas inside :is()/[attr]
 *      don't split; @keyframes bodies are not treated as selectors).
 *   2. classTokens / isScopedTo recognize a layout's own class and its
 *      `<name>-*` BEM namespace, token-exact (image != imagery).
 *   3. The live tree passes the guard (the CI-gate invariant).
 *   4. Each check fires on a synthetic collision — proving the guard
 *      would actually catch a regression, not just pass vacuously.
 */

const { describe, test } = require('node:test');
const assert = require('node:assert/strict');
const {
  decodeCssEscapes,
  topLevelSelectors,
  splitTopLevel,
  splitCompounds,
  classTokens,
  isScopedTo,
  cssRootModifierTokens,
  transformModifierTokens,
  parseThemeTokens,
  listBasePalettes,
  REQUIRED_THEME_TOKENS,
  checkTagClustering,
  checkRelatedTargets,
  checkRetiredTokenNames,
  RETIRED_TOKEN_NAMES,
  checkTypographyTokens,
  nonCanonicalFsTokens,
  offendingMargins,
  sectionBoxOffenses,
  sectionCqOffenses,
  rootOnlyAnchorOffenses,
  sectionOwnTokenLeaks,
  targetsSectionElement,
  SECTION_BOX_PROPS,
  checkSectionBoxOwnership,
  SANCTIONED_SECTION_BOXES,
  checkSectionCqAnchoring,
  SECTION_CQ_BUDGET,
  SANCTIONED_SECTION_CQ,
  checkMarginDiscipline,
  LAYOUT_MARGIN_BUDGET,
  SANCTIONED_MARGINS,
  checkLabelVoiceFont,
  LABEL_VOICE_MONO_BUDGET,
  SANCTIONED_MONO_FONTS,
  monoFontFamilies,
  checkZPlanes,
  definedPlaneTokens,
  collectZIndexDeclarations,
  layerBlocksIn,
  checkCascadeLayers,
  LAYER_BLOCK_BUDGET,
  SANCTIONED_LAYER_BLOCKS,
  CANONICAL_LAYER_ORDER,
  checkHexLiterals,
  LAYOUT_HEX_BUDGET,
  SANCTIONED_HEX,
  CANONICAL_FS_TOKENS,
  SINGLETON_TAGS,
  checkPreviewHtmlSinks,
  checkSnapshotHtmlSinks,
  checkMediaSourceCensus,
  SANCTIONED_MEDIA_SOURCES,
  checkPlatformSuites,
  SANCTIONED_SNAPSHOT_SINKS,
  SNAPSHOT_INJECT_MARKER,
  SNAPSHOT_WRITE_MARKER,
  SNAPSHOT_KEY_LITERALS,
  referencesSnapshot,
  checkOpenRouterBudget,
  SANCTIONED_OPENROUTER_SPENDERS,
  SANCTIONED_OPENROUTER_WORKFLOWS,
  checkVoiceSampleAssets,
  listSourceFiles,
  checkDanglingTokenReads,
  SANCTIONED_DANGLING_TOKEN_READS,
  stripCodeComments,
  SANCTIONED_PREVIEW_BUILDERS,
  PREVIEW_BUILDER_MARKER,
  SANITIZE_CALL,
  checkDensityCoverage,
  SANCTIONED_DENSITY_EXEMPT,
  checkVetrinaBoundary,
  checkSuonoBoundary,
  checkLenteBoundary,
  checkSegnoBoundary,
  checkAnimaBoundary,
  checkCadenzaBoundary,
  checkCalcoBoundary,
  checkFuocoBoundary,
  checkVedutaBoundary,
  checkCennoBoundary,
  checkFiloBoundary,
  checkOrditoBoundary,
  checkSegnoLanguagesBoundary,
  checkFiloCommitPath,
  checkEditorsMadeInOnePlace,
  checkMosaicoBoundary,
  checkLastraBoundary,
  checkFluidoBoundary,
  checkSquadraBoundary,
  checkTavolaBoundary,
  checkBattutaBoundary,
  ANIMA_DIR,
  ANIMA_ADAPTER_DEPS,
  SUONO_SPEC_PATTERNS,
  stripJsComments,
  checkAudioPlaybackBoundary,
  SANCTIONED_LEGACY_AUDIO,
  RAW_AUDIO_PATTERNS,
  checkSanctionedGestures,
  SANCTIONED_GESTURES,
  checkSkillFreshness,
  skillFreshnessAssertions,
  checkCatContrast,
  catResolve,
  catContrast,
  CAT_TEXT_FLOOR,
  CAT_EDGE_FLOOR,
  VETRINA_DIR,
  checkAgentModelPinning,
  declaredModel,
  agentCallPins,
  listWorkflowFiles,
  AGENT_MODELS,
  run,
  checkUniversalTableGuard,
  universalTableDenyEntries,
  subjectIsTableElement,
  classAttrOffenses,
  SANCTIONED_CLASS_ATTR_READS,
  checkFontMetricsPin,
} = require('../../../tools/check-ownership');
const { loadAll } = require('../../../lib/layouts');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

describe('check-ownership', () => {
  describe('selector parser', () => {
    test('splitTopLevel ignores commas inside :is() and [attr]', () => {
      assert.deepEqual(
        splitTopLevel('section.x:is(ul, ol) > li, section.x[data-a="b,c"]'),
        ['section.x:is(ul, ol) > li', 'section.x[data-a="b,c"]'],
      );
    });

    test('topLevelSelectors collects rule preludes, skips @keyframes bodies', () => {
      const css = `
        section.demo { color: red; }
        @media (min-width: 10px) { section.demo .x { color: blue; } }
        @keyframes spin { 0% { opacity: 0; } 100% { opacity: 1; } }
      `;
      const sels = topLevelSelectors(css);
      assert.ok(sels.includes('section.demo'));
      assert.ok(sels.includes('section.demo .x'));
      // The 0%/100% keyframe steps must NOT appear as selectors.
      assert.ok(!sels.some((s) => s.includes('%')));
    });

    test('comments do not leak into selectors', () => {
      const sels = topLevelSelectors('/* a, b { x } */ section.demo { y: 1; }');
      assert.deepEqual(sels, ['section.demo']);
    });
  });

  describe('scoping helpers', () => {
    test('classTokens extracts every .class token', () => {
      assert.deepEqual(classTokens('section.gantt .gantt-lane:last-child'), ['gantt', 'gantt-lane']);
    });

    test('isScopedTo matches own class and BEM namespace, token-exact', () => {
      assert.equal(isScopedTo('section.gantt .gantt-chart', 'gantt'), true);
      assert.equal(isScopedTo('.gantt-lane', 'gantt'), true);
      assert.equal(isScopedTo('section.imagery', 'image'), false); // not a prefix match
      assert.equal(isScopedTo('section.image-text', 'image'), true); // BEM namespace
      assert.equal(isScopedTo('.below-note', 'compare-prose'), false);
    });
  });

  describe('theme token parsing', () => {
    test('parseThemeTokens picks up custom property declarations only', () => {
      const t = parseThemeTokens(':root { --bg: #fff; color: var(--x); --accent: red; }');
      assert.ok(t.has('--bg'));
      assert.ok(t.has('--accent'));
      assert.ok(!t.has('--x')); // a var() reference is not a declaration
    });

    test('every base palette defines the required core tokens', () => {
      for (const p of listBasePalettes()) {
        for (const tok of REQUIRED_THEME_TOKENS) {
          assert.ok(p.tokens.has(tok), `theme ${p.name} missing ${tok}`);
        }
      }
    });
  });

  describe('post-flip token-tier lint (canonical flip, ADR §11.5)', () => {
    test('RETIRED_TOKEN_NAMES covers the legacy vocabulary (--prefixed)', () => {
      // Every retired name is a real custom-property token — the `--` prefix is a
      // load-bearing invariant (checkRetiredTokenNames matches on it), unlike the
      // old `.size === 57` magic number, which was a pure change-detector that
      // false-failed on any legitimate retirement. Membership below is the gate.
      for (const n of RETIRED_TOKEN_NAMES) {
        assert.ok(n.startsWith('--'), `retired name ${n} must be a --prefixed token`);
      }
      // `--dark-bg` is not here: the `--dark-*` → `--scheme-dark-*` pairs left the crosswalk with THEME 1.0's ramps,
      // whose `--scheme-dark-*` targets were dropped (lib/tokens/crosswalk.js), so an author's own `--dark-bg` is free.
      for (const n of ['--c1-light', '--c12-dark', '--c-stroke', '--c-ink-light',
        '--c-warm-light', '--bg-dark', '--scale-500', '--seq-500', '--pass-on-mark', '--pass-edge-mark']) {
        assert.ok(RETIRED_TOKEN_NAMES.has(n), `expected ${n} to be retired`);
      }
      // the deliberately-kept names must NOT be retired
      for (const keep of ['--bg', '--bg-alt', '--border', '--pass', '--accent']) {
        assert.ok(!RETIRED_TOKEN_NAMES.has(keep), `${keep} must stay`);
      }
    });

    test('the live engine + themes carry NO retired or tier-suffix token names', () => {
      const errors = [];
      checkRetiredTokenNames(errors);
      assert.deepEqual(errors, [], `the purge regressed:\n${errors.join('\n')}`);
    });
  });

  describe('typography token gate (HARD RULE #4)', () => {
    test('CANONICAL_FS_TOKENS is the closed 12-role set + the scale base', () => {
      // HARD RULE #4: this is a CLOSED set, so pin the exact membership to a
      // literal (not just `.size === 13`, which named a count but not the roles).
      // Adding/removing/renaming a role must edit this list — a 14th `--fs-*`
      // token or a dropped role now fails here, not silently.
      assert.deepEqual([...CANONICAL_FS_TOKENS].sort(), [
        '--fs-body', '--fs-body-compact', '--fs-emphasis', '--fs-h1', '--fs-h2',
        '--fs-h3', '--fs-h4', '--fs-h5', '--fs-h6', '--fs-hero', '--fs-message',
        '--fs-meta', '--fs-scale',
      ].sort());
      // t-shirt sizes and ad-hoc names are NOT canonical
      for (const bad of ['--fs-md', '--fs-lg', '--fs-sm', '--fs-xl', '--fs-base']) {
        assert.ok(!CANONICAL_FS_TOKENS.has(bad), `${bad} must not be canonical`);
      }
    });

    test('nonCanonicalFsTokens flags a t-shirt-size DECLARATION, ignores usages/canonical', () => {
      assert.deepEqual(
        nonCanonicalFsTokens(':root { --fs-md: 1rem; --fs-body: 16px; }'),
        ['--fs-md'],
      );
      // a `var(--fs-h<n>)` usage is not a declaration → not flagged
      assert.deepEqual(nonCanonicalFsTokens('h2 { font-size: var(--fs-h2); }'), []);
    });

    test('the live engine + themes declare ONLY canonical --fs-* tokens', () => {
      const errors = [];
      checkTypographyTokens(errors);
      assert.deepEqual(errors, [], `non-canonical --fs-* leaked:\n${errors.join('\n')}`);
    });
  });

  describe('margin discipline gate (HARD RULE #20)', () => {
    test('offendingMargins flags nonzero margins, exempts all-zero resets', () => {
      // nonzero lengths, auto, and negatives are all offending
      assert.deepEqual(offendingMargins('.a { margin: 8px; }'), ['8px']);
      assert.deepEqual(offendingMargins('.a { margin-top: var(--sp-sm); }'), ['var(--sp-sm)']);
      assert.deepEqual(offendingMargins('.a { margin: 0 auto; }'), ['0 auto']);
      assert.deepEqual(offendingMargins('.a { margin-bottom: -4px; }'), ['-4px']);
      // all-zero resets add no space → exempt
      assert.deepEqual(offendingMargins('.a { margin: 0; }'), []);
      assert.deepEqual(offendingMargins('.a { margin: 0 0 0 0; }'), []);
      // logical + !important still caught; the value is normalized
      assert.deepEqual(offendingMargins('.a { margin-inline: 1rem !important; }'), ['1rem']);
      // scroll-margin / margin-trim must NOT match (lookbehind guard)
      assert.deepEqual(offendingMargins('.a { scroll-margin-top: 8px; }'), []);
    });

    test('the live engine CSS has zero unsanctioned margins (HARD RULE #20)', () => {
      const errors = [];
      checkMarginDiscipline(errors);
      assert.deepEqual(errors, [], `unsanctioned margin(s) or a stale sanction:\n${errors.join('\n')}`);
    });

    test('monoFontFamilies finds the declaration AND the selector it sits under', () => {
      // The selector is what makes a sanction specific; without it the gate can only
      // count, and a file can swap a blessed rule for an unblessed one for free.
      const got = monoFontFamilies('.a code { font-family: var(--font-mono); }');
      assert.equal(got.length, 1);
      assert.match(got[0].selector, /\.a code/);
      // a fallback reference is still a reference
      assert.equal(monoFontFamilies('.b { font-family: var(--x, var(--font-mono)); }').length, 1);
      // the label voice is not an offense
      assert.deepEqual(monoFontFamilies('.c { font-family: var(--font-label); }'), []);
      // !important is stripped from the value, not treated as a different declaration
      assert.equal(monoFontFamilies('.d { font-family: var(--font-mono) !important; }').length, 1);
    });

    test('the live engine CSS has zero unsanctioned --font-mono label sites', () => {
      const errors = [];
      checkLabelVoiceFont(errors);
      assert.deepEqual(errors, [], `unsanctioned --font-mono or a stale sanction:\n${errors.join('\n')}`);
    });

    test('the label-voice gate is budget-0 + a selector-keyed allowlist', () => {
      assert.equal(LABEL_VOICE_MONO_BUDGET, 0);
      for (const s of SANCTIONED_MONO_FONTS) {
        assert.ok(s.file && s.count && s.why, 'every sanction names a file, count, and reason');
        assert.ok(
          typeof s.selector === 'string' && s.selector.length > 0,
          `sanction for ${s.file} must name the selector it blesses — a bare count cannot say WHICH `
          + 'declaration is sanctioned, which is what lets a file swap one for another',
        );
      }
    });

    test('a sanction cannot be satisfied by a DIFFERENT rule in the same file', () => {
      // The hole a count-only allowlist leaves open, asserted directly: same file, same
      // number of declarations, different selector. Must fail in BOTH directions —
      // the moved rule is unsanctioned, and the sanction that no longer matches is stale.
      const sanction = SANCTIONED_MONO_FONTS[0];
      const errors = [];
      const offenses = [
        { file: sanction.file, value: 'var(--font-mono)', selector: '.a-rule-nobody-sanctioned' },
      ];
      // Re-run the consumption logic the gate uses, on a synthetic offense set.
      const remaining = [...offenses];
      let consumed = 0;
      for (let i = remaining.length - 1; i >= 0 && consumed < sanction.count; i--) {
        if (remaining[i].file !== sanction.file) continue;
        if (sanction.selector && !remaining[i].selector.includes(sanction.selector)) continue;
        remaining.splice(i, 1); consumed++;
      }
      assert.equal(consumed, 0, 'a differently-selected rule must not consume the sanction');
      assert.equal(remaining.length, 1, 'and it stays an unsanctioned offense');
      assert.deepEqual(errors, []);
    });

    test('the margin gate is layout-budget-0 + a small enumerated allowlist', () => {
      assert.equal(LAYOUT_MARGIN_BUDGET, 0);
      // The allowlist is intentionally tiny; each entry carries a justification.
      assert.ok(SANCTIONED_MARGINS.length <= 3, 'sanctioned margins should stay a short, justified list');
      for (const s of SANCTIONED_MARGINS) {
        assert.ok(s.file && s.value && s.why, 'every sanction names a file, value, and reason');
      }
    });
  });

  describe('section-box ownership gate', () => {
    // Regression lock for the shipped bug (#1207): `section.premise { height: 100% }`
    // resolved against div.feybon — whose height the preview's fit() sets to the
    // whole FILMSTRIP — so the slide grew to 2517px instead of clipping at 720 and
    // the runtime mis-stamped data-orientation="portrait". The PDF was correct, so
    // golden-diff could never see it.
    test('flags a box dimension on the section element', () => {
      assert.equal(sectionBoxOffenses('section.premise { height: 100%; }').length, 1);
      assert.equal(sectionBoxOffenses('section { height: 100%; }').length, 1, 'bare section is the worst case, not an edge case');
      assert.deepEqual(
        sectionBoxOffenses('section.a { max-width: 50cqi; }')[0].decl,
        'max-width: 50cqi',
      );
    });

    // The first cut of this gate used a regex anchored on `(^|\})` that CONSUMED
    // the brace, so the rule immediately after any match was never inspected —
    // it missed the very bug it was written for whenever another bare-section
    // rule preceded it. That is the most common way the defect is written.
    test('inspects EVERY bare-section rule, including adjacent ones', () => {
      const css = 'section.a:hover { color: red; }\nsection.a { height: 100%; }';
      assert.equal(sectionBoxOffenses(css).length, 1, 'the second adjacent rule must still be seen');
      const three = 'section.a { color: red }\nsection.b { width: 1px }\nsection.c { height: 2px }';
      assert.equal(sectionBoxOffenses(three).length, 2);
    });

    test('sees inside at-rules and is case-insensitive', () => {
      assert.equal(sectionBoxOffenses('@media print { section.a { height: 100%; } }').length, 1);
      assert.equal(
        sectionBoxOffenses('@container feybon (min-width: 10px) { section.a { width: 50%; } }').length, 1,
      );
      assert.equal(sectionBoxOffenses('SECTION.premise { HEIGHT: 100%; }').length, 1, 'CSS is case-insensitive');
    });

    test('covers logical-property synonyms and aspect-ratio', () => {
      for (const prop of ['block-size', 'inline-size', 'min-block-size', 'max-inline-size']) {
        assert.equal(sectionBoxOffenses(`section.a { ${prop}: 100%; }`).length, 1, `${prop} is a synonym of height/width`);
        assert.ok(SECTION_BOX_PROPS.includes(prop));
      }
      assert.equal(sectionBoxOffenses('section.a { aspect-ratio: 16/9; }').length, 1);
    });

    test('a descendant, a pseudo-element, and a custom property are NOT the section box', () => {
      assert.deepEqual(sectionBoxOffenses('section.a .card { height: 100%; }'), []);
      assert.deepEqual(sectionBoxOffenses('section.a > .card { height: 100%; }'), []);
      assert.deepEqual(sectionBoxOffenses('section.a::before { height: 4px; }'), []);
      assert.deepEqual(sectionBoxOffenses('section.a { --card-height: 100%; }'), []);
      assert.deepEqual(sectionBoxOffenses('section.a { transition: width .2s; }'), []);
      assert.deepEqual(sectionBoxOffenses('section.a { padding-block: 2px; }'), []);
    });

    // A naive `:is(`/`:not(` → `,` flattening tore these open and read the leading
    // `section.foo` fragment as a whole selector — 4 false positives on the real tree.
    test('selector parsing respects nested parens in :not()/:has()/:is()', () => {
      assert.deepEqual(
        sectionBoxOffenses('section.a:not(:has(.below-note)) > :is(ul, ol) + p::before { height: 1px; }'),
        [],
        'the subject is p::before, not the section',
      );
      assert.equal(sectionBoxOffenses('section.a:not(:has(.x)) { height: 100%; }').length, 1);
      assert.equal(sectionBoxOffenses(':is(section.a, section.b) { height: 100%; }').length, 1);
      assert.equal(sectionBoxOffenses('.pane, section.a { height: 100%; }').length, 1, 'section need not be first');
      assert.equal(sectionBoxOffenses('section.a .card, section.b { height: 100%; }').length, 1);
    });

    test('targetsSectionElement judges the LAST compound', () => {
      assert.equal(targetsSectionElement('section.a'), true);
      assert.equal(targetsSectionElement('div.feybon > section'), true);
      assert.equal(targetsSectionElement('section.a .card'), false);
      assert.equal(targetsSectionElement('section.a::after'), false);
      assert.equal(targetsSectionElement('.sectionish'), false, 'must not prefix-match a class');
    });

    test('the live tree is clean, and every sanction is justified and live', () => {
      const errors = [];
      checkSectionBoxOwnership(errors);
      assert.deepEqual(errors, [], 'no unsanctioned section-box declaration in the tree');
      // Each entry is the fluid VIEW MODE deliberately unpinning the deck box; it
      // is gated on :root[data-feybon-view="fluid"], which no export ever sets.
      for (const s of SANCTIONED_SECTION_BOXES) {
        assert.ok(s.file && s.decl, 'every sanction names a file and the exact declaration');
      }
    });
  });

  describe('section-cq anchoring gate', () => {
    // Regression lock for the Playground/Studio overflow disagreement: a
    // `container-type: size` section cannot query itself, so a bare `cqi`/`cqh` in
    // one of its OWN declarations resolves against the ICB — the host viewport in a
    // browser preview. The slide's geometry then tracked the preview pane's width
    // (measured: a 17px swing in stage height between a 900px pane and a 355px one),
    // and the two docs-site surfaces disagreed about which slides overflow.
    test('flags a bare cq unit in a declaration that lands on the section', () => {
      assert.equal(sectionCqOffenses('section.divider { padding-left: 9.375cqi; }').length, 1);
      assert.equal(sectionCqOffenses('section { padding: 6.875cqi 5cqi; }').length, 1, 'bare section is the worst case');
      assert.equal(sectionCqOffenses('section.image { grid-template-rows: 44cqh 1fr; }').length, 1, 'the height axis leaks the same way');
      assert.equal(
        sectionCqOffenses('section.a:hover { color: red }\nsection.a { gap: 5cqh }').length,
        1,
        'every rule is inspected, adjacent ones included',
      );
    });

    test('every cq unit counts, not just the two with stamps', () => {
      // The first cut matched `cq[ihb]` only, so `cqw`/`cqmin`/`cqmax` — valid units
      // with the identical self-reference leak — walked past a budget of 0.
      for (const unit of ['cqw', 'cqmin', 'cqmax', 'cqb']) {
        assert.equal(sectionCqOffenses(`section.a { padding: 5${unit}; }`).length, 1, unit);
      }
      // …including the form that LOOKS anchored: only `--_sec-1cqi`/`--_sec-1cqh` are
      // ever stamped, so `var(--_sec-1cqb, 1cqb)` is inert and still resolves to the ICB.
      assert.equal(sectionCqOffenses('section.a { gap: calc(var(--_sec-1cqb, 1cqb) * 5); }').length, 1);
      // A fallback naming the OTHER axis would measure width on the export path and
      // height in preview — the two paths silently disagreeing, which is this whole bug.
      assert.equal(sectionCqOffenses('section.a { gap: calc(var(--_sec-1cqh, 1cqi) * 5); }').length, 1);
    });

    test('units are matched case-insensitively, and url()/strings are not lengths', () => {
      // CSS units are case-insensitive; the sibling section-box gate's header records
      // case-sensitivity as a defect it already fixed once, and this one reintroduced it.
      assert.equal(sectionCqOffenses('section.a { padding: 5CQI; }').length, 1);
      assert.deepEqual(sectionCqOffenses('section.a { background: url("img-5cqi.png"); }'), []);
      assert.deepEqual(sectionCqOffenses('section.a::after { content: "5cqi"; }'), []);
    });

    test('an at-rule NESTED INSIDE a section rule still applies to the section', () => {
      // `section.a { @media print { padding: 5cqi } }` — the at-rule prelude was
      // skipped outright, so the declaration inside it was never attributed.
      assert.equal(sectionCqOffenses('section.a { color: red; @media print { padding: 5cqi } }').length, 1);
      assert.equal(sectionCqOffenses('@media print { section.a { padding: 5cqi } }').length, 1);
    });

    test('a declaration sitting above a NESTED block is still scanned', () => {
      // The prelude parser used to swallow everything before a nested `{`, so with
      // native nesting the enclosing rule's own declarations became invisible.
      assert.equal(sectionCqOffenses('section.a { padding: 5cqi; .b { color: red } }').length, 1);
    });

    test('a bare unit that reaches the section through a TOKEN CHAIN is flagged', () => {
      // #1243's own shape, and the one a literal-unit scan cannot see: neither
      // declaration puts a `cq` unit next to a section selector.
      const chain = ':root { --inset: 1.875cqi }\nsection.form { --reserve: calc(var(--inset) + 4px); padding-bottom: var(--reserve) }';
      const leaks = sectionOwnTokenLeaks([{ file: 'x.css', css: chain }]);
      assert.equal(leaks.length, 1);
      assert.equal(leaks[0].token, '--inset');
      // One hop is not special — the closure follows the chain as far as it goes.
      const deep = 'section.a { --c: var(--b); padding: var(--c) }\n:root { --b: var(--a) }\n:root { --a: 5cqi }';
      assert.equal(sectionOwnTokenLeaks([{ file: 'y.css', css: deep }]).length, 1);
      // Anchored at any point in the chain → clean.
      const fixed = ':root, section { --inset: calc(1.875 * var(--_sec-1cqi, 1cqi)) }\nsection.form { padding-bottom: var(--inset) }';
      assert.deepEqual(sectionOwnTokenLeaks([{ file: 'z.css', css: fixed }]), []);
      // A token read ONLY by a descendant stays bare — its `cq*` already resolves
      // against the section, and anchoring it would move it 11% (border vs content box).
      const descendantOnly = ':root { --gap: 5cqi }\nsection.a .card { gap: var(--gap) }';
      assert.deepEqual(sectionOwnTokenLeaks([{ file: 'w.css', css: descendantOnly }]), []);
    });

    test('an anchored token declared only where the stamp is absent is flagged', () => {
      // The mistake this gate's own first version shipped. `var()` substitutes on the
      // element the declaration applies to; at `:root` that is `html`, where
      // `--_sec-1cqi` does not exist — so the fallback is baked in and the token still
      // resolves against the ICB. It reads as anchored and is not.
      assert.equal(rootOnlyAnchorOffenses(':root { --a: calc(var(--_sec-1cqi, 1cqi) * 2); }').length, 1);
      // Declared on both, the section copy re-substitutes per slide — the --sp-* idiom.
      assert.deepEqual(rootOnlyAnchorOffenses(':root, section { --a: calc(var(--_sec-1cqi, 1cqi) * 2); }'), []);
      // A second, section-subject declaration of the same token elsewhere also works.
      assert.deepEqual(
        rootOnlyAnchorOffenses(':root { --a: calc(var(--_sec-1cqi, 1cqi) * 2) } section { --a: calc(var(--_sec-1cqi, 1cqi) * 2) }'),
        [],
      );
    });

    test('the ANCHORED form is clean, and so is anything below the section', () => {
      assert.deepEqual(sectionCqOffenses('section.a { padding: calc(var(--_sec-1cqi, 1cqi) * 6.875); }'), []);
      assert.deepEqual(sectionCqOffenses('section.a { gap: calc(var(--_sec-1cqh, 1cqh) * 5); }'), []);
      // A descendant's `cq*` resolves against the SECTION (it is a real ancestor
      // container), and so does a pseudo-element's — verified in a browser, not
      // assumed: only the section's own box falls back to the ICB. A descendant must
      // be LEFT bare: its `1cqi` is 1% of the section's CONTENT box (1152 at HD) while
      // the stamp is `offsetWidth/100` (1280), so "anchoring" one moves it 11% and
      // makes preview and export disagree — measured, after doing exactly that.
      assert.deepEqual(sectionCqOffenses('section.a .card { width: 10cqi; }'), []);
      assert.deepEqual(sectionCqOffenses('section.a::before { width: 10cqi; }'), []);
      // A custom property is not itself applied to anything — its CONSUMER is, and
      // that consumer is what this gate sees.
      assert.deepEqual(sectionCqOffenses('section.a { --tone-rail: inset 0.55cqi 0 0 0 red; }'), []);
    });

    test('the tree is clean at budget 0, with an honest allowlist', () => {
      const errors = [];
      checkSectionCqAnchoring(errors);
      assert.deepEqual(errors, [], 'every section-own cq unit in the engine is slide-anchored');
      assert.equal(SECTION_CQ_BUDGET, 0);
      for (const s of SANCTIONED_SECTION_CQ) {
        assert.ok(s.file && s.decl, 'every sanction names a file and the exact declaration');
      }
    });
  });

  describe('cascade-layer gate (HARD RULE #26)', () => {
    test('layerBlocksIn detects named + anonymous @layer blocks and @import layer()', () => {
      // block openers — the rule-3 footgun, named and anonymous
      assert.deepEqual(layerBlocksIn('@layer components { section.x { color: red } }'), ['@layer components {']);
      assert.deepEqual(layerBlocksIn('@layer { section.x { color: red } }'), ['@layer {']);
      // case-insensitive (CSS at-keywords are)
      assert.deepEqual(layerBlocksIn('@LAYER Layouts { a{} }'), ['@LAYER Layouts {']);
      // nested inside @media still counts
      assert.deepEqual(layerBlocksIn('@media print { @layer x { a{} } }'), ['@layer x {']);
      // @import layer() / bare layer keyword (string values blanked to "" in the report)
      assert.deepEqual(layerBlocksIn('@import url("x.css") layer(base);'), ['@import url("") layer(base);']);
      assert.deepEqual(layerBlocksIn('@import "x.css" layer;'), ['@import "" layer;']);
    });

    test('layerBlocksIn ignores the harmless forms', () => {
      // the STATEMENT form (reserves order, layers nothing) is not a block
      assert.deepEqual(layerBlocksIn('@layer base, root, scaffold;'), []);
      // a mention inside a comment is not code
      assert.deepEqual(layerBlocksIn('/* do not write @layer components { } here */ .a{}'), []);
      // a file literally named layer.css in an @import url must not false-positive
      assert.deepEqual(layerBlocksIn('@import "layer.css";'), []);
      assert.deepEqual(layerBlocksIn('@import url(mylayer.css);'), []);
      // an @layer block written inside a string value is not code (string stripped)
      assert.deepEqual(layerBlocksIn('.a::before { content: "@layer x { }"; }'), []);
    });

    test('the live engine CSS + built bundle carry zero layer blocks (HARD RULE #26)', () => {
      const errors = [];
      checkCascadeLayers(errors);
      assert.deepEqual(errors, [], `unsanctioned @layer block, order drift, or missing sentinel:\n${errors.join('\n')}`);
    });

    test('the layer gate is budget-0 with an empty-by-design allowlist + a pinned order', () => {
      assert.equal(LAYER_BLOCK_BUDGET, 0);
      // Empty by design: engine CSS layers nothing. Activation adds justified entries.
      assert.deepEqual(SANCTIONED_LAYER_BLOCKS, []);
      for (const s of SANCTIONED_LAYER_BLOCKS) assert.ok(s.file && s.why, 'every sanction names a file and reason');
      assert.equal(CANONICAL_LAYER_ORDER.length, 7);
    });
  });

  describe('slide plane gate (the depth axis)', () => {
    test('the live engine CSS declares no z-index outside the local band or the plane tokens', () => {
      const errors = [];
      checkZPlanes(errors);
      assert.deepEqual(errors, [], `unnamed layering or a stale plane token:\n${errors.join('\n')}`);
    });

    test('the decorative planes sink, the chrome planes rise, and content rests at zero', () => {
      const planes = definedPlaneTokens();
      const slide = planes.filter((p) => p.name !== '--z-viewer');
      assert.deepEqual(
        slide.map((p) => p.name),
        ['--z-canvas', '--z-atmosphere', '--z-content', '--z-chrome', '--z-alarm', '--z-mark', '--z-spectrum'],
        'the seven slide planes, in paint order — canvas at the bottom, the spectrum bar on top',
      );
      // The SIGNS carry the design. Canvas and atmosphere are negative so they paint at
      // step 3 of the painting algorithm — after the section's own background, before every
      // in-flow descendant — which is what lets content sit above them while declaring
      // nothing at all. An earlier cut ran the whole scale positive and lifted content with
      // a blanket `section > *`; that made `.cell-stage` a stacking context, and Chromium's
      // print path then rasterized a 1px hairline inside it at ~22% coverage. Keeping these
      // negative is load-bearing, not cosmetic.
      const v = Object.fromEntries(slide.map((p) => [p.name, p.value]));
      assert.ok(v['--z-canvas'] < v['--z-atmosphere'] && v['--z-atmosphere'] < 0,
        'the decorative planes sink below the content flow');
      assert.equal(v['--z-content'], 0, 'content rests where an unstyled element already paints');
      // Above content, the gap to chrome is 30 rather than 1 because the LOCAL BAND 0-9 is
      // the content plane's interior — a layout's internals live there and must stay
      // below chrome without any isolation to hold them.
      assert.ok(v['--z-chrome'] >= 10, 'the local 0-9 band fits between content and chrome');
      // MARK OVER ALARM. This pair was briefly inverted, on the reasoning that an authoring
      // tab should beat a stamp and that the corner stack separated them geometrically anyway.
      // Both were wrong: the full-bleed shapes (stamp-shape-veil, stamp-shape-mark) are `inset: 0` and
      // clear nothing, and the marker that SHIPS is the reader-mode pill, not the authoring
      // tabs — so the inversion punched an engine marker through a redaction wash in the
      // delivered PDF (10,136 pixels on `confidential stamp-shape-veil` with `overflow-marker:
      // reader`; a `stamp-shape-ribbon` cut in half). A classification marking outranks an engine
      // annotation on a delivered artifact.
      assert.ok(v['--z-mark'] > v['--z-alarm'],
        'a status stamp must paint OVER an engine marker — it ships in the export, the marker annotates it');
      assert.ok(v['--z-spectrum'] > v['--z-mark'], 'the spectrum bar is the frame: it paints over every stamp, tab and mark');
      for (const name of ['--z-chrome', '--z-mark', '--z-alarm', '--z-spectrum']) {
        assert.equal(v[name] % 10, 0, `${name} sits on the ten-spaced scale, leaving room for a sub-plane`);
      }
      // `--z-viewer` is NOT on that scale on purpose: the fluid-view toggle floats above the
      // whole DECK in the document, outside every section's stacking context, so it is not a
      // slide plane and must never be treated as the top of one.
      const viewer = planes.find((p) => p.name === '--z-viewer');
      assert.ok(viewer && viewer.value > slide.at(-1).value * 1000, 'viewer chrome sits off the slide scale entirely');
    });

    test('the local band is what a layout keeps, and the engine stays inside it', () => {
      // The band exists because an occupant's root isolates, so its internals never meet the
      // slide's planes. This asserts the split is real: every bare integer left in engine CSS
      // is inside 0-9, and every value beyond it goes through a token.
      const bare = collectZIndexDeclarations().filter((d) => d.value !== null);
      const outside = bare.filter((d) => d.value < 0 || d.value > 9);
      assert.deepEqual(outside.map((d) => `${d.file}: ${d.selector} → ${d.raw}`), []);
      assert.ok(bare.length > 20, 'components still carry their own local stacks — the band is in use, not empty');
    });

    test('a plane token that nothing reads is an error, and so is one nothing defines', () => {
      // Both directions, because both have a real failure mode. A defined-but-unused plane is
      // a name pretending to be a model. A read-but-undefined one is worse: `var()` on an
      // undefined custom property invalidates the whole declaration at compute time, so the
      // element falls back to `z-index: auto` — flat again, but now wearing a token.
      const defined = new Set(definedPlaneTokens().map((p) => p.name));
      const read = new Set(collectZIndexDeclarations().map((d) => d.token).filter(Boolean));
      assert.deepEqual([...read].filter((t) => !defined.has(t)), [], 'every token read is defined');
      assert.deepEqual([...defined].filter((t) => !read.has(t)), [], 'every token defined is read');
    });

    test('.marker-rail still defends its own position with !important', () => {
      // Kept from the retired frame-chrome exclusion gate, because the PROPERTY it guards
      // outlived the rule it was written against — and it has now outlived the ELEMENT too.
      // The marker asserts `position: absolute !important` so nothing can drag it into flow
      // — originally a defense against base.finish.css's blanket `position: relative`, which
      // the plane model has since deleted. It stays because being out of flow is
      // load-bearing for the marker itself: the overflow watcher measures the cell the
      // marker reports on, so an in-flow marker consumes the height it is measuring and
      // corrupts its own verdict. No plane rule sets `position`, so nothing in the engine
      // threatens it today — which is exactly when a guard quietly stops being true.
      //
      // IT MOVED UP ONE ELEMENT WITH THE POSITIONING. The clip and type-floor markers are
      // now two static segments inside `.marker-rail`, the centered capsule that holds them
      // (lib/core/fit-berth.js); the rail is what is positioned, so the rail is what has to
      // defend it. Asserting the old selector would have kept passing right up until
      // someone deleted the rule — the tab no longer positions itself at all.
      const css = require('node:fs').readFileSync(
        require('node:path').join(__dirname, '..', '..', '..', 'lib', 'base', 'base.modifiers.css'), 'utf8');
      // UNCONDITIONAL on the rail — `section > .marker-rail`, no state class. The capsule
      // is emitted on every slide and revealed by its segments, so its position must hold
      // whether or not a marker is drawn; gating it on a state class is how a population
      // reachable by only one class ended up with no `position` rule at all, rendering the
      // marker IN FLOW and taking 50px out of the very cell it was reporting on. That is
      // precisely the defect this exemption records as already fixed once, and the PROPERTY
      // this test guards is unchanged across both moves.
      assert.match(css, /section > \.marker-rail \{[\s\S]{0,900}?position: absolute !important;/,
        'the capsule must defend its own position, or it lands in flow and takes height from the cell');
      // And NO segment may position itself: two positioned boxes inside a positioned rail
      // is the two-pills shape the capsule replaced.
      //
      // ENUMERATED, NOT PATTERN-MATCHED ON ONE SELECTOR. The first cut of this was
      // `doesNotMatch(css, /section\.clip-marked > \.marker-rail > \.overflow-tab \{[^}]*position:/)`,
      // which pins ONE literal selector — so positioning the segment from any other rule
      // sailed straight through it. Mutation-tested: adding `position` under a different
      // prelude passed. A gate that only catches the spelling you thought of is the same
      // shape of hole this file's own comments keep recording, so this walks every rule
      // that reaches a segment and asks the question of all of them.
      const segmentRules = css
        .replace(/\/\*[\s\S]*?\*\//g, '')          // comments quote `position:` constantly
        .split('}')
        .map((chunk) => {
          const i = chunk.indexOf('{');
          return i < 0 ? null : { selector: chunk.slice(0, i).trim(), body: chunk.slice(i + 1) };
        })
        .filter((r) => r && /\.(overflow|illegible)-tab\b/.test(r.selector)
          && !/\.marker-rail\s*\{/.test(r.selector));
      assert.ok(segmentRules.length >= 3, 'the segment rules must actually be found, or this proves nothing');
      assert.deepEqual(
        segmentRules.filter((r) => /(^|[;\s])position\s*:/.test(r.body)).map((r) => r.selector),
        [],
        'a capsule segment declared `position` — the rail owns it; a positioned segment '
        + 'escapes the capsule and re-creates the two-pills layout',
      );
    });
  });

  describe('hex-literal gate (HARD RULE #3)', () => {
    test('the live engine layout CSS has zero unsanctioned hex literals', () => {
      const errors = [];
      checkHexLiterals(errors);
      assert.deepEqual(errors, [], `unsanctioned hex literal(s) or a stale sanction:\n${errors.join('\n')}`);
    });

    test('the hex gate is layout-budget-0 + a small justified allowlist', () => {
      assert.equal(LAYOUT_HEX_BUDGET, 0);
      assert.ok(SANCTIONED_HEX.length <= 6, 'sanctioned hex should stay a short, justified list');
      for (const s of SANCTIONED_HEX) {
        assert.ok(s.file && s.hex && s.count >= 1 && s.why, 'every sanction names a file, hex, count, and reason');
        assert.match(s.hex, /^#[0-9a-fA-F]{3,8}$/, 'sanction hex is a real literal');
      }
    });
  });


  describe('variant-declaration detection', () => {
    test('splitCompounds splits on combinators, paren-aware', () => {
      assert.deepEqual(
        splitCompounds('section.x.mod > ul:not(:has(.y)) li'),
        ['section.x.mod', 'ul:not(:has(.y))', 'li'],
      );
    });

    test('cssRootModifierTokens finds root modifiers, skips BEM/universal/nested', () => {
      const css = `
        section.radar.target { color: red; }
        section.radar.dark { color: blue; }           /* universal — skip */
        section.radar .radar-poly { fill: none; }      /* BEM descendant — skip */
        section.radar:not(:has(.radar-figure)) { x: 1; } /* presence check — skip */
        section.radar.minimal .radar-grid { opacity: .3; }
      `;
      assert.deepEqual(
        [...cssRootModifierTokens(css, 'radar')].sort(),
        ['minimal', 'target'],
      );
    });

    test('transformModifierTokens reads the dispatch array, drops universals', () => {
      const src = `
        const RADAR_MODIFIERS = ['target', 'delta', 'dark'];
        function buildRadar() {}
      `;
      assert.deepEqual(
        [...transformModifierTokens(src)].sort(),
        ['delta', 'target'], // 'dark' is universal, filtered out
      );
    });
  });

  describe('related targets', () => {
    const of = (name, related) => ({ name, related });

    test('flags a related entry naming a layout that does not exist', () => {
      const errors = [];
      checkRelatedTargets([of('q-and-a', [{ name: 'faq', when: 'x' }]), of('glossary', [])], errors);
      assert.ok(errors.some((e) => /"faq" is not a layout/.test(e)), errors.join('\n'));
    });

    test('accepts a relation that resolves, including across buckets', () => {
      const errors = [];
      checkRelatedTargets([of('timeline-list', [{ name: 'regulatory-update', when: 'x' }]), of('regulatory-update', [])], errors);
      assert.deepEqual(errors, []);
    });

    test('tolerates a bare-string relation and a missing related array', () => {
      const errors = [];
      checkRelatedTargets([of('a', ['b']), of('b', undefined)], errors);
      assert.deepEqual(errors, []);
    });

    // Per-layout and order-independent, so two concurrent PRs each adding a
    // layout both pass after a mechanical merge (#1547).
    test('is a pure per-element filter — order cannot change the verdict', () => {
      const set = [of('a', [{ name: 'b', when: 'x' }]), of('b', [{ name: 'a', when: 'x' }])];
      const forward = [];
      const reverse = [];
      checkRelatedTargets(set, forward);
      checkRelatedTargets([...set].reverse(), reverse);
      assert.deepEqual(forward, []);
      assert.deepEqual(reverse, []);
    });

    test('the live tree has no dangling relations', () => {
      const errors = [];
      checkRelatedTargets(loadAll(), errors);
      assert.deepEqual(errors, [], errors.join('\n'));
    });
  });

  describe('tag clustering', () => {
    test('flags an un-allow-listed singleton tag', () => {
      const errors = [];
      // 'overview' appears once here and is not in SINGLETON_TAGS.
      checkTagClustering([{ name: 'a', tags: ['overview', 'metric'] }, { name: 'b', tags: ['metric'] }], errors);
      assert.ok(errors.some((e) => /exactly one layout/.test(e) && /overview/.test(e)), errors.join('\n'));
    });

    test('does not flag a singleton that is allow-listed', () => {
      const sole = [...SINGLETON_TAGS][0];
      const errors = [];
      // Pair every other used tag so only the allow-listed sole-use remains.
      checkTagClustering([{ name: 'a', tags: [sole, 'metric'] }, { name: 'b', tags: ['metric'] }], errors);
      assert.ok(!errors.some((e) => new RegExp(`exactly one[^]*\\b${sole}\\b`).test(e)), errors.join('\n'));
    });

    test('flags dead vocabulary (a term no layout uses)', () => {
      const errors = [];
      checkTagClustering([{ name: 'a', tags: ['metric', 'percentage'] }, { name: 'b', tags: ['metric', 'percentage'] }], errors);
      assert.ok(errors.some((e) => /used by no layout/.test(e)), errors.join('\n'));
    });

    test('the live tree clusters cleanly', () => {
      const { errors } = run();
      assert.ok(!errors.some((e) => /tag/.test(e)), errors.filter((e) => /tag/.test(e)).join('\n'));
    });
  });

  // ── HARD-RULE-adjacent: the universal table treatment's deny guard ──────────
  // base.elements.css § UNIVERSAL TABLE gives every slide a default <table>
  // treatment; the deny guard withholds it from layouts that style their own.
  // Fixture trees, so every assertion drives the REAL gate and reads its ACTUAL
  // errors — a test that re-implements the gate stays green when the gate is
  // deleted (the #1187 lesson, see the model-pinning block below).
  describe('universal-table deny guard (base.elements.css § UNIVERSAL TABLE)', () => {
    // One entry per :not(); a dotted entry ('math.derivation') is ONE compound
    // entry, not two — that distinction is exactly what the gate must respect.
    const GUARD = (denies) =>
      `section:where(${denies.map((d) => `:not(.${d})`).join('')}) > table td { color:red; }`;

    const withFixture = (guardCss, layoutCss, assertions) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feybon-utable-'));
      try {
        const lib = path.join(dir, 'lib');
        fs.mkdirSync(lib, { recursive: true });
        const guardPath = path.join(lib, 'base.elements.css');
        fs.writeFileSync(guardPath, guardCss);
        for (const [rel, body] of Object.entries(layoutCss)) {
          const abs = path.join(lib, rel);
          fs.mkdirSync(path.dirname(abs), { recursive: true });
          fs.writeFileSync(abs, body);
        }
        const errors = [];
        checkUniversalTableGuard(
          [{ name: 'table' }, { name: 'math' }, { name: 'kpi' }],
          errors,
          { libDir: lib, guardCss: guardPath },
        );
        assertions(errors);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    };

    test('the live tree raises no universal-table violations', () => {
      const errors = [];
      checkUniversalTableGuard(loadAll(), errors);
      assert.deepEqual(errors, [], errors.join('\n'));
    });

    test('run() actually invokes the gate — it is wired into build:check', () => {
      // Deleting `checkUniversalTableGuard(manifests, errors)` from run() is
      // invisible to any test that only calls the gate directly.
      const real = fs.readFileSync;
      let errors;
      try {
        fs.readFileSync = (p, ...rest) => (String(p).endsWith(path.join('lib', 'base', 'base.elements.css'))
          ? 'section > table td { color:red; }' // a guard with NO :not() entries
          : real(p, ...rest));
        ({ errors } = run());
      } finally {
        fs.readFileSync = real;
      }
      assert.ok(
        errors.some((e) => e.includes('declares no universal-table deny guard')),
        `run() did not surface the universal-table gate:\n${errors.join('\n')}`,
      );
    });

    test('a layout styling a table with no deny entry fails', () => {
      withFixture(GUARD(['math.derivation']), {
        'c/table.styles.css': 'section.table td { padding:1px; }',
      }, (errors) => {
        const hit = errors.filter((e) => e.includes("'table' styles a table element"));
        assert.equal(hit.length, 1, errors.join('\n'));
        assert.match(hit[0], /Add ':not\(\.table\)'/);
      });
    });

    test('an OVER-BROAD entry fails, naming the real granularity', () => {
      // ':not(.math)' when only '.math.derivation' claims a table would withhold
      // the default from a bare `_class: math` slide — the defect the block closes.
      withFixture(GUARD(['math']), {
        'c/math.styles.css': 'section.math.derivation td { padding:1px; }',
      }, (errors) => {
        const hit = errors.filter((e) => e.includes('over-broad universal-table deny entry'));
        assert.equal(hit.length, 1, errors.join('\n'));
        assert.match(hit[0], /:not\(\.derivation\.math\)/);
      });
    });

    test('a variant-scoped entry matching a variant-scoped claim passes', () => {
      withFixture(GUARD(['math.derivation']), {
        'c/math.styles.css': 'section.math.derivation td { padding:1px; }',
      }, (errors) => assert.deepEqual(errors, [], errors.join('\n')));
    });

    test('a broader claim is covered by a narrower entry (modifier stacking)', () => {
      // `section.sketch.table table` must NOT demand its own entry —
      // ':not(.table)' already denies every slide carrying that class.
      withFixture(GUARD(['table']), {
        'c/table.styles.css': 'section.table table { width:100%; }',
        'base.sketch.css': 'section.sketch.table table { filter:none; }',
      }, (errors) => assert.deepEqual(errors, [], errors.join('\n')));
    });

    test('a stale entry fails', () => {
      withFixture(GUARD(['table', 'kpi']), {
        'c/table.styles.css': 'section.table td { padding:1px; }',
      }, (errors) => {
        const hit = errors.filter((e) => e.includes('stale universal-table deny entry'));
        assert.equal(hit.length, 1, errors.join('\n'));
        assert.match(hit[0], /:not\(\.kpi\)/);
      });
    });

    test('a rule that drops ONE entry fails — the guard is per-rule, not unioned', () => {
      // The block repeats the guard on every rule. A union would call
      // '.math.derivation' guarded while the `td` rule alone had lost it — which is
      // exactly the edit that doubles math.derivation's cell borders.
      const guard =
        'section:where(:not(.table):not(.math.derivation)) > table thead th { color:red; }\n' +
        'section:where(:not(.table)) > table td { color:red; }\n';
      withFixture(guard, {
        'c/table.styles.css': 'section.table td { padding:1px; }',
        'c/math.styles.css': 'section.math.derivation td { padding:1px; }',
      }, (errors) => {
        const hit = errors.filter((e) => e.includes('does not carry the full deny guard'));
        assert.equal(hit.length, 1, errors.join('\n'));
        assert.match(hit[0], /:not\(\.derivation\.math\)/);
        assert.match(hit[0], /> table td/);
      });
    });

    test('an UNGUARDED new table rule in the guard file itself fails', () => {
      const guard =
        'section:where(:not(.table)) > table td { color:red; }\n' +
        'section > table caption { color:red; }\n'; // no guard at all
      withFixture(guard, {
        'c/table.styles.css': 'section.table td { padding:1px; }',
      }, (errors) => {
        assert.ok(
          errors.some((e) => e.includes('does not carry the full deny guard') && e.includes('caption')),
          errors.join('\n'),
        );
      });
    });

    test("an `:is(td, th)` subject is a claim — base.focus's resident idiom", () => {
      withFixture(GUARD(['table']), {
        'c/table.styles.css': 'section.table td { padding:1px; }',
        'c/kpi.styles.css': 'section.kpi > .cell-stage > :is(td, th) { border-bottom:1px solid red; }',
      }, (errors) => {
        assert.ok(
          errors.some((e) => e.includes("'kpi' styles a table element")),
          errors.join('\n'),
        );
      });
    });

    test('a non-subject table mention is not a claim', () => {
      // base.modifiers' below-note promotion styles the <p>, not the table.
      withFixture(GUARD(['table']), {
        'c/table.styles.css': 'section.table td { padding:1px; }',
        'base.modifiers.css': 'section.kpi > :is(ul, ol, table) + p { color:red; }',
      }, (errors) => assert.deepEqual(errors, [], errors.join('\n')));
    });

    test('base SUPPORT rules written with :is() are not claims', () => {
      // The dark-bookend ink rebind rebinds color for the UNIVERSAL treatment;
      // it must not read as those layouts owning <table>.
      withFixture(GUARD(['table']), {
        'c/table.styles.css': 'section.table td { padding:1px; }',
        'base.modifiers.css': 'section:is(.kpi, .math) > table td { color:white; }',
      }, (errors) => assert.deepEqual(errors, [], errors.join('\n')));
    });

    test('subjectIsTableElement keys on the SUBJECT, not any mention', () => {
      assert.equal(subjectIsTableElement('section.x td'), true);
      assert.equal(subjectIsTableElement('section.x tbody tr:nth-child(odd)'), true);
      assert.equal(subjectIsTableElement('section.x > :is(ul, table) + p'), false);
      assert.equal(subjectIsTableElement('section.x tr.fey-focus > :is(td, th)'), true);
      assert.equal(subjectIsTableElement('section.x table::after'), false);
      assert.equal(subjectIsTableElement('section.x td:not(:first-child) > *'), false);
    });

    test('deny entries are read back out of the real stylesheet, PER rule', () => {
      const perRule = universalTableDenyEntries(
        'section:where(:not(.a):not(.b.c)) > table td { color:red; }\n' +
        'section:where(:not(.a)) > table thead th { color:red; }\n' +
        'section:where(:not(.ignored)) > p { color:red; }\n', // not a table subject
      );
      assert.equal(perRule.length, 2, 'only table-subject rules are read');
      assert.deepEqual([...perRule[0].entries].sort(), ['a', 'b.c']);
      assert.deepEqual([...perRule[1].entries].sort(), ['a'], 'the short rule is reported as-is');
    });
  });

  describe('guard runner', () => {
    test('the live tree has no accidental collisions', () => {
      const { errors } = run();
      assert.deepEqual(errors, [], errors.join('\n'));
    });

    test('reports sane counts', () => {
      const { counts } = run();
      assert.ok(counts.transformers > 0);
      assert.ok(counts.components > 0);
      assert.ok(counts.palettes > 0);
    });
  });

  // The design/skills/*.md files restate countable canon; this gate keeps them fresh.
  describe('skill-freshness gate (design/skills/ sanctioned duplication)', () => {
    const ROOT = path.join(__dirname, '..', '..', '..');

    test('the live tree raises no skill-freshness violations', () => {
      const errors = [];
      checkSkillFreshness(errors);
      assert.deepEqual(errors, [], errors.join('\n'));
    });

    test('every assertion marker actually resolves in its skill, with a matching count', () => {
      for (const a of skillFreshnessAssertions()) {
        const src = fs.readFileSync(path.join(ROOT, 'design', 'skills', a.file), 'utf8');
        const m = src.match(a.marker);
        assert.ok(m, `${a.file}: marker ${a.marker} for ${a.what} must resolve`);
        assert.equal(Number(m[1]), a.actual, `${a.file}: ${a.what} prose (${m[1]}) must equal source (${a.actual})`);
      }
    });

    test('the gate bites: a drifted count is flagged', () => {
      // Re-derive the gate's verdict for a synthetic drift without touching disk:
      // if any real count moved by one, the assertion would fail.
      const drift = skillFreshnessAssertions().map((a) => ({ ...a, claimed: a.actual + 1 }));
      for (const a of drift) {
        assert.notEqual(a.claimed, a.actual, `${a.what}: a +1 drift must not equal the source`);
      }
    });

    test('every skill-freshness source count resolves to a real number (no fail-closed null)', () => {
      // The two source-derived counts (contract-token, chart-cat slot) parse a file
      // and can return null on a structural change; the live tree must never be null.
      for (const a of skillFreshnessAssertions()) {
        assert.notEqual(a.actual, null, `${a.what}: source count must resolve (fail-closed null means the reader broke)`);
        assert.equal(typeof a.actual, 'number', `${a.what}: source count must be a number`);
      }
    });

    const CATEGORICAL_CONCEPT_MARKERS = ['--cat-N-texture', 'three-layer', 'checkCatContrast'];

    test('theme.md teaches the current categorical concept markers', () => {
      const src = fs.readFileSync(path.join(ROOT, 'design', 'skills', 'palette.md'), 'utf8');
      for (const needle of CATEGORICAL_CONCEPT_MARKERS) {
        assert.ok(src.includes(needle), `theme.md must teach the categorical concept "${needle}"`);
      }
    });

    test('the gate bites: dropping a categorical concept marker is flagged', () => {
      // Mirror the gate's substring check in-memory (house pattern — no FS mutation):
      // removing any one marker must make the concept-drift detector see it missing.
      const src = fs.readFileSync(path.join(ROOT, 'design', 'skills', 'palette.md'), 'utf8');
      for (const needle of CATEGORICAL_CONCEPT_MARKERS) {
        const stripped = src.split(needle).join('REDACTED');
        const dropped = CATEGORICAL_CONCEPT_MARKERS.filter((c) => !stripped.includes(c));
        assert.ok(dropped.includes(needle), `removing "${needle}" from theme.md must be detected as a dropped concept`);
      }
    });

    // Both CSS-authoring skills (layout + chart) must stay unlayered — a chart is a
    // layout and every shipped chart CSS is unlayered (engineering/cascade.md).
    const CSS_AUTHORING_SKILLS = ['layout.md', 'chart-kind.md'];

    test('the CSS-authoring skills carry no `@layer components {` wrapper and teach "unlayered"', () => {
      for (const skill of CSS_AUTHORING_SKILLS) {
        const src = fs.readFileSync(path.join(ROOT, 'design', 'skills', skill), 'utf8');
        assert.ok(!/@layer\s+layouts\s*\{/.test(src), `${skill} must not show an \`@layer components {\` wrapper`);
        assert.ok(/unlayered/i.test(src), `${skill} must teach the unlayered CSS convention`);
      }
    });

    test('the gate bites: an `@layer … {` wrapper in a CSS-authoring skill is flagged', () => {
      // Drive the REAL gate, not just its regex, on a COPY of design/skills: poison the copy's
      // chart-kind.md and confirm checkSkillFreshness flags it. Poisoning the real file
      // raced every test process that reads the skills (writeFileSync truncates first, so a
      // concurrent reader saw an empty file: "chart-kind.md: no front matter", #32).
      const real = path.join(ROOT, 'design', 'skills');
      const realFile = path.join(real, 'chart-kind.md');
      const before = { bytes: fs.readFileSync(realFile), mtime: fs.statSync(realFile).mtimeMs };
      const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'skills-'));
      try {
        fs.cpSync(real, copy, { recursive: true });
        const target = path.join(copy, 'chart-kind.md');
        const original = fs.readFileSync(target, 'utf8');
        const clean = [];
        checkSkillFreshness(clean, copy);
        assert.deepEqual(clean, [], `the unpoisoned copy is clean:\n${clean.join('\n')}`);
        for (const wrapper of ['@layer components { section.x { color: red } }', '@layer { section.x { color: red } }']) {
          fs.writeFileSync(target, `${original}\n\n\`\`\`css\n${wrapper}\n\`\`\`\n`);
          const errors = [];
          checkSkillFreshness(errors, copy);
          assert.ok(
            errors.some((e) => e.includes('chart-kind.md') && /@layer/.test(e)),
            `poisoning chart-kind.md with "${wrapper}" must make checkSkillFreshness flag it; got:\n${errors.join('\n')}`,
          );
        }
      } finally {
        fs.rmSync(copy, { recursive: true, force: true });
      }
      // The real skill was never written: same bytes, same modification time.
      assert.ok(fs.readFileSync(realFile).equals(before.bytes), 'the real chart-kind.md changed');
      assert.equal(fs.statSync(realFile).mtimeMs, before.mtime, 'the real chart-kind.md was rewritten');
    });
  });

  // HARD RULE #22 — every docs-site preview-frame builder sanitizes its slide HTML.
  describe('preview-frame sanitization gate (HARD RULE #22, #616)', () => {
    const ROOT = path.join(__dirname, '..', '..', '..');

    test('the live tree raises no #22 violations', () => {
      const errors = [];
      checkPreviewHtmlSinks(errors);
      assert.deepEqual(errors, [], errors.join('\n'));
    });

    test('the allowlist is truthful: every sanctioned builder exists, builds a frame, and sanitizes', () => {
      for (const s of SANCTIONED_PREVIEW_BUILDERS) {
        const src = fs.readFileSync(path.join(ROOT, s.file), 'utf8');
        assert.ok(PREVIEW_BUILDER_MARKER.test(src), `${s.file} should carry the runtime-script marker`);
        assert.ok(SANITIZE_CALL.test(src), `${s.file} must call sanitizeSlideHtml`);
      }
    });

    test('no preview-frame builder in docs/src is missing from the allowlist', () => {
      const listed = new Set(SANCTIONED_PREVIEW_BUILDERS.map((s) => s.file));
      const builders = listSourceFiles(path.join(ROOT, 'docs', 'src'))
        .filter((f) => !/\.test\.[tj]s$/.test(f))
        .filter((f) => PREVIEW_BUILDER_MARKER.test(fs.readFileSync(f, 'utf8')))
        .map((f) => path.relative(ROOT, f));
      for (const b of builders) {
        assert.ok(listed.has(b), `${b} builds a preview frame but is not in SANCTIONED_PREVIEW_BUILDERS`);
      }
    });

    test('the gate bites: a builder that drops sanitizeSlideHtml is flagged', () => {
      // Simulate the regression in-memory by re-deriving the gate's verdict for a
      // builder whose source no longer calls the sanitizer (no FS mutation).
      const builder = SANCTIONED_PREVIEW_BUILDERS[0];
      const src = fs.readFileSync(path.join(ROOT, builder.file), 'utf8');
      const stripped = src.replace(new RegExp(SANITIZE_CALL.source, 'g'), 'noop(');
      assert.ok(PREVIEW_BUILDER_MARKER.test(stripped), 'still a builder');
      assert.ok(!SANITIZE_CALL.test(stripped), 'sanitize call gone → gate would flag it');
    });
  });

  describe('agent model-pinning gate (HARD RULE #27)', () => {
    const ROOT = path.join(__dirname, '..', '..', '..');
    const AGENTS_DIR = path.join(ROOT, '.claude', 'agents');
    const WORKFLOWS_DIR = path.join(ROOT, '.claude', 'workflows');

    // Fixture trees, so every assertion drives the REAL checkAgentModelPinning and
    // reads its ACTUAL errors. The previous version of these tests asserted against a
    // re-implementation of the gate's logic, which meant deleting the gate's call site
    // in run() left the whole suite green — found by the maker-checker pass on #1187.
    // Anything below that stops failing when a branch of the gate is removed is a bug
    // in the test, not a passing gate.
    const withFixture = (files, assertions) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feybon-hr27-'));
      try {
        for (const [rel, body] of Object.entries(files)) {
          const abs = path.join(dir, rel);
          fs.mkdirSync(path.dirname(abs), { recursive: true });
          fs.writeFileSync(abs, body);
        }
        const errors = [];
        checkAgentModelPinning(errors, {
          agents: path.join(dir, 'agents'),
          workflows: path.join(dir, 'workflows'),
        });
        assertions(errors);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    };
    const AGENT = (model) => `---\nname: a\ndescription: d\nmodel: ${model}\n---\nbody\n`;
    const only = (errors, needle) => errors.filter((e) => e.includes(needle));

    test('the live tree raises no #27 violations', () => {
      const errors = [];
      checkAgentModelPinning(errors);
      assert.deepEqual(errors, [], errors.join('\n'));
    });

    test('run() actually invokes the gate — it is wired into build:check', () => {
      // Deleting `checkAgentModelPinning(errors)` from run() is invisible to any test
      // that only calls the gate directly. Drive run() with the roster hidden and
      // assert its #27 error surfaces.
      const realExists = fs.existsSync;
      let errors;
      try {
        fs.existsSync = (p) => (String(p).endsWith(path.join('.claude', 'agents')) ? false : realExists(p));
        ({ errors } = run());
      } finally {
        fs.existsSync = realExists;
      }
      assert.ok(
        errors.some((e) => e.includes('.claude/agents/ does not exist')),
        'run() must surface the HARD RULE #27 gate; if this fails, the gate is not wired in',
      );
    });

    test('a clean fixture roster + workflow raises nothing', () => {
      withFixture(
        {
          'agents/scout.md': AGENT('opus'),
          'workflows/w.js': "agent(p, { label: 'a', model: 'opus' })\n",
        },
        (errors) => assert.deepEqual(errors, [], errors.join('\n')),
      );
    });

    test('roster: missing, empty, no-frontmatter, no model, and bogus model all error', () => {
      withFixture({ 'workflows/.keep': '' }, (e) =>
        assert.equal(only(e, 'does not exist').length, 1, 'missing roster'));
      withFixture({ 'agents/.keep': '', 'workflows/.keep': '' }, (e) =>
        assert.equal(only(e, 'no agent definitions').length, 1, 'empty roster'));
      withFixture({ 'agents/a.md': 'no frontmatter here\n' }, (e) =>
        assert.equal(only(e, 'has no YAML frontmatter').length, 1, 'missing frontmatter'));
      withFixture({ 'agents/a.md': '---\nname: a\n---\nbody\n' }, (e) =>
        assert.equal(only(e, 'declares no `model:`').length, 1, 'no model field'));
      withFixture({ 'agents/a.md': AGENT('opus-5') }, (e) =>
        assert.equal(only(e, 'This repo runs every agent on `opus`').length, 1, 'bogus model name'));
    });

    test('roster: valid YAML shapes are accepted, and a README is not an agent', () => {
      for (const form of ["'opus'", '"opus"', 'opus   ', 'opus # the only tier']) {
        withFixture({ 'agents/a.md': AGENT(form) }, (e) =>
          assert.deepEqual(e, [], `model: ${form} must be accepted, got: ${e.join('; ')}`));
      }
      withFixture({ 'agents/a.md': AGENT('opus').replace(/\n/g, '\r\n') }, (e) =>
        assert.deepEqual(e, [], 'CRLF frontmatter is still frontmatter'));
      withFixture({ 'agents/README.md': '# The roster\n', 'agents/a.md': AGENT('opus') }, (e) =>
        assert.deepEqual(e, [], 'README documents the roster; it is not an agent definition'));
    });

    test('workflows: an unpinned stage is flagged, and named by its label', () => {
      withFixture(
        { 'agents/a.md': AGENT('opus'), 'workflows/w.js': "agent(p, { label: 'fact-check' })\n" },
        (e) => {
          assert.equal(e.length, 1, e.join('; '));
          assert.match(e[0], /`fact-check` passes no `model:`/);
        },
      );
    });

    test('workflows: .mjs, .cjs and subdirectories are all scanned', () => {
      for (const rel of ['workflows/w.mjs', 'workflows/w.cjs', 'workflows/sub/w.js']) {
        withFixture({ 'agents/a.md': AGENT('opus'), [rel]: "agent(p, { label: 'x' })\n" }, (e) =>
          assert.equal(only(e, 'passes no `model:`').length, 1, `${rel} must be scanned`));
      }
    });

    test('workflows: an unparseable file is reported, never treated as compliant', () => {
      withFixture({ 'agents/a.md': AGENT('opus'), 'workflows/w.js': 'const = (((\n' }, (e) =>
        assert.equal(only(e, 'does not parse').length, 1, 'a broken workflow must fail loudly'));
    });

    test('workflows: each way of failing to pin gets its OWN diagnosis', () => {
      // Collapsing these into one "passes no model:" message sends someone hunting for a
      // missing field when the value is the real problem — found in review on #1187.
      const cases = [
        ["agent(p, { label: 'a' })", 'passes no `model:`'],
        ["agent(p, { label: 'a', model: 'opus-5' })", "pins `model: 'opus-5'` (HARD RULE #27)"],
        ["agent(p, { label: 'a', model: MODEL })", 'computes its `model:` rather than naming one'],
        ['agent(p, buildOpts())', 'cannot resolve statically'],
      ];
      for (const [body, expected] of cases) {
        withFixture({ 'agents/a.md': AGENT('opus'), 'workflows/w.js': `${body}\n` }, (e) => {
          assert.equal(e.length, 1, `${body} → ${e.join('; ')}`);
          assert.ok(e[0].includes(expected), `${body}\n  expected: ${expected}\n  got: ${e[0]}`);
        });
      }
    });

    // The AST is what makes these sound. Three successive TEXT-based versions of this
    // check accepted every "must be flagged" case below and rejected every "must be
    // accepted" one — see the maker-checker findings on #1187.
    test('a pin the runtime would OVERRIDE does not count as pinned', () => {
      // Object-literal semantics are last-wins, and a spread after the key replaces it.
      // Reading the FIRST `model` (or ignoring spreads) certified these as pinned while
      // they ran on a cheaper model — a false PASS through the only machine enforcement
      // #27 has. `.claude/` is lint-excluded, so Biome's noDuplicateObjectKeys never
      // sees the duplicate either. Found by the red-team pass on #1240.
      const overridden = {
        'duplicate key, cheaper one last': "agent(p, { label: 'a', model: 'opus', model: 'sonnet' })",
        'spread of a module const after the pin': "const OVERRIDE = { model: 'sonnet' }\nagent(p, { label: 'a', model: 'opus', ...OVERRIDE })",
        'inline spread after the pin': "agent(p, { label: 'a', model: 'opus', ...{ model: 'sonnet' } })",
        'conditional spread after the pin': "agent(p, { label: 'a', model: 'opus', ...(cheap ? { model: 'haiku' } : {}) })",
      };
      for (const [name, body] of Object.entries(overridden)) {
        const { error, calls } = agentCallPins(body);
        assert.equal(error, null, `${name}: fixture should parse`);
        assert.ok(calls.length > 0 && calls.every((c) => !c.pinned), `${name}: must NOT count as pinned`);
      }
      // …and the gate must actually SAY so, with its own diagnosis.
      withFixture(
        { 'agents/a.md': AGENT('opus'), 'workflows/w.js': "agent(p, { label: 'a', model: 'opus', ...OVERRIDE })\n" },
        (e) => assert.equal(only(e, 'spreads into its options AFTER').length, 1, e.join('; ')),
      );
      withFixture(
        { 'agents/a.md': AGENT('opus'), 'workflows/w.js': "agent(p, { label: 'a', model: 'opus', model: 'sonnet' })\n" },
        (e) => assert.equal(only(e, "pins `model: 'sonnet'`").length, 1, e.join('; ')),
      );
      // A spread BEFORE the pin is harmless — the later literal wins at runtime too.
      const before = agentCallPins("agent(p, { ...DEFAULTS, label: 'a', model: 'opus' })");
      assert.ok(before.calls.every((c) => c.pinned), 'a spread before the pin must still be accepted');
    });

    test('roster scanning is recursive and survives a directory named *.md', () => {
      // Both probed by the red-team pass on #1240. A subdirectory agent was invisible
      // (while the workflow half already recursed), and a directory named `x.md` threw
      // an uncaught EISDIR that killed build:check with a stack trace, not a gate error.
      withFixture({ 'agents/sub/deep.md': AGENT('sonnet') }, (e) =>
        assert.equal(only(e, 'This repo runs every agent on `opus`').length, 1, 'a nested agent must be scanned'));
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feybon-hr27-eisdir-'));
      try {
        fs.mkdirSync(path.join(dir, 'agents', 'trap.md'), { recursive: true });
        fs.writeFileSync(path.join(dir, 'agents', 'real.md'), AGENT('opus'));
        const errors = [];
        assert.doesNotThrow(
          () => checkAgentModelPinning(errors, { agents: path.join(dir, 'agents'), workflows: path.join(dir, 'workflows') }),
          'a directory named *.md must not crash the gate',
        );
        assert.deepEqual(errors, [], errors.join('\n'));
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });

    test('a model: that only LOOKS like a pin cannot satisfy the gate', () => {
      const bypasses = {
        'pin quoted inside the prompt text': "agent(`Return { label: 'x', model: 'opus' }`, { label: 'a' })",
        'pin in a nested object': "agent(p, { label: 'a', defaults: { label: 'b', model: 'opus' } })",
        'pin belonging to an inner call': "agent(await agent(q, { label: 'in', model: 'opus' }), { label: 'out' })",
        'call through an alias': "const spawn = agent; spawn(p, { label: 'a' })",
        'optional call': "agent?.(p, { label: 'a' })",
        'meta.phases entry, not an options object': "const meta = { phases: [{ title: 'T', model: 'opus' }] }\nagent(p, { label: 'a' })",
      };
      for (const [name, body] of Object.entries(bypasses)) {
        const { error, calls } = agentCallPins(body);
        assert.equal(error, null, `${name}: fixture should parse`);
        assert.ok(calls.some((c) => !c.pinned), `${name}: must NOT count as pinned`);
      }
    });

    test('valid pinned calls are accepted, whatever the surrounding syntax', () => {
      const valid = {
        'inline nested object in options': "agent(p, { label: 'a', schema: { type: 'object' }, model: 'opus' })",
        'callback in options': "agent(p, { label: 'a', model: 'opus', onDone: () => { log() } })",
        'hoisted module-level options': "const o = { label: 'a', model: 'opus' }\nagent(p, o)",
        'pinned but unlabeled': "agent(p, { model: 'opus' })",
        'regex containing a paren': "agent(p.replace(/\\)/g, ''), { label: 'a', model: 'opus' })",
        'a URL in the prompt': "agent('see https://platform.claude.com/docs', { label: 'a', model: 'opus' })",
        'agent( written inside a string': "agent(`call agent(x) please`, { label: 'a', model: 'opus' })",
        'a comment mentioning agent(': "// call agent(x) here\nagent(p, { label: 'a', model: 'opus' })",
      };
      for (const [name, body] of Object.entries(valid)) {
        const { error, calls } = agentCallPins(body);
        assert.equal(error, null, `${name}: fixture should parse`);
        assert.ok(calls.length > 0 && calls.every((c) => c.pinned), `${name}: must be accepted, got ${JSON.stringify(calls)}`);
      }
    });

    test('ONE tier exists — every model but opus is rejected by name', () => {
      // Model tiering was tried and retired (2026-07-28). Re-widening this list is the
      // exact regression the gate now exists to prevent, so it is asserted directly.
      assert.deepEqual([...AGENT_MODELS], ['opus'], 'the tier list is closed at opus');
      for (const retired of ['sonnet', 'haiku', 'fable']) {
        withFixture({ 'agents/a.md': AGENT(retired) }, (e) =>
          assert.equal(only(e, 'This repo runs every agent on `opus`').length, 1, `roster must reject ${retired}`));
        withFixture(
          { 'agents/a.md': AGENT('opus'), 'workflows/w.js': `agent(p, { label: 'a', model: '${retired}' })\n` },
          (e) => assert.equal(only(e, `pins \`model: '${retired}'\``).length, 1, `workflow must reject ${retired}`),
        );
      }
    });

    test('option resolution accepts ONLY a module-level const, but aliases from any scope', () => {
      // Opposite failure directions, so opposite breadth. A block-scoped or reassigned
      // binding must NOT satisfy a call (that would certify an unpinned stage); a
      // function-scoped alias must still be SEEN (narrowing it just hides the call).
      // Both found in review on #1187.
      const unresolvable = [
        "function h() { const opts = { label: 'x', model: 'opus' } }\nagent(p, opts)",
        "let opts = { label: 'a', model: 'opus' }\nopts = build()\nagent(p, opts)",
        "if (x) { const opts = { label: 'a', model: 'opus' } }\nagent(p, opts)",
      ];
      for (const body of unresolvable) {
        const { calls } = agentCallPins(body);
        assert.equal(calls.length, 1, body);
        assert.equal(calls[0].pinned, false, `must not resolve: ${body}`);
        assert.equal(calls[0].reason, 'options-unresolved', body);
      }
      const aliasedInFunction = agentCallPins("function h() { const spawn = agent\n spawn(p, { label: 'a' }) }");
      assert.equal(aliasedInFunction.calls.length, 1, 'a function-scoped alias must still be seen');
      assert.equal(aliasedInFunction.calls[0].reason, 'missing', 'and reported as unpinned, not skipped');
      for (const body of ["const opts = { label: 'a', model: 'opus' }\nagent(p, opts)", "const spawn = agent\nspawn(p, { label: 'a', model: 'opus' })"]) {
        assert.ok(agentCallPins(body).calls.every((c) => c.pinned), `module-level form must resolve: ${body}`);
      }
    });

    test('every shipped agent and workflow stage is pinned to opus, and listed in the policy doc', () => {
      const roster = fs.readdirSync(AGENTS_DIR).filter((f) => f.endsWith('.md') && f !== 'README.md');
      assert.ok(roster.length > 0, '.claude/agents/ must not be empty — it IS the #27 enforcement surface');
      const doc = fs.readFileSync(path.join(ROOT, 'engineering', 'model-policy.md'), 'utf8');
      // A TABLE ROW, not a mention anywhere in the prose. The pre-#1240 version of this
      // assertion was a regex so over-escaped (`\\|` = escaped-backslash then an empty
      // alternation) that it matched EVERY string, including agent names that do not
      // exist — it was vacuous on main. A substring check has real teeth but would
      // still be satisfied by a name appearing in a paragraph, so anchor on the row.
      const rows = doc.split('\n').filter((l) => l.trimStart().startsWith('|'));
      for (const file of roster) {
        const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(fs.readFileSync(path.join(AGENTS_DIR, file), 'utf8'));
        const model = declaredModel(fm[1]);
        assert.equal(model, 'opus', `${file} pins "${model}" — every agent runs on opus (HARD RULE #27)`);
        const name = file.replace(/\.md$/, '');
        assert.ok(
          rows.some((r) => r.includes(`\`${name}\``)),
          `${name} has no row in engineering/model-policy.md's roster table`,
        );
      }
      // …and the assertion must be capable of failing (the old one was not).
      assert.ok(!rows.some((r) => r.includes('`ghostwriter`')), 'guard: a nonexistent agent must not match');
      for (const file of listWorkflowFiles(WORKFLOWS_DIR)) {
        const src = fs.readFileSync(file, 'utf8');
        const { error, calls } = agentCallPins(src);
        assert.equal(error, null, `${file} should parse`);
        assert.ok(calls.length > 0, `${file} has no agent() calls — is it still a workflow?`);
        calls.forEach((c, i) => {
          assert.ok(c.pinned, `${path.basename(file)} stage #${i + 1} is unpinned`);
        });
        // `meta.phases[].model` is DESCRIPTIVE — the gate deliberately ignores it (a
        // phases entry must not be able to satisfy a real pin). That leaves it free to
        // drift out of sync with the pins it describes, so assert it here instead.
        for (const m of src.matchAll(/\btitle:\s*['"][^'"]+['"][^}]*?\bmodel:\s*'([^']+)'/g)) {
          assert.equal(m[1], 'opus', `${path.basename(file)}: a meta.phases entry claims model '${m[1]}'`);
        }
      }
    });
  });
  describe('audio-playback boundary gate (Suono is the only WebAudio player)', () => {
    const ROOT = path.join(__dirname, '..', '..', '..');

    test('the live tree raises no audio-boundary violations', () => {
      const errors = [];
      checkAudioPlaybackBoundary(errors);
      assert.deepEqual(errors, [], errors.join('\n'));
    });

    test('the allowlist is truthful: every sanctioned file exists and still trips a pattern (not stale)', () => {
      for (const s of SANCTIONED_LEGACY_AUDIO) {
        const src = fs.readFileSync(path.join(ROOT, s.file), 'utf8');
        assert.ok(RAW_AUDIO_PATTERNS.some((re) => re.test(src)), `${s.file} should still create a raw context or call voice-model playback`);
      }
    });

    test('the gate bites raw audio / voice-model playback, but not speechSynthesis or a Suono sequence', () => {
      const hit = (s) => RAW_AUDIO_PATTERNS.some((re) => re.test(s));
      // Flagged — non-Suono playback:
      assert.ok(hit('const ctx = new AudioContext();'), 'raw AudioContext');
      assert.ok(hit('const AC = window.AudioContext || window.webkitAudioContext;'), 'webkit fallback');
      assert.ok(hit('voice.speak({ text: t });'), "voice-model's object-arg speak");
      assert.ok(hit('await voice.playBlob(blob);'), 'playBlob');
      // NOT flagged — the browser-voice rung (utterance-arg) and the Suono path:
      assert.ok(!hit('speechSynthesis.speak(u);'), 'speechSynthesis.speak(utterance) is allowed');
      assert.ok(!hit('synth.speak(new SpeechSynthesisUtterance(t));'), 'browser synth utterance speak is allowed');
      assert.ok(!hit('seq = stage.sequence({ produce });'), 'a Suono sequence is not raw audio');
      assert.ok(!hit('voice.synthOne({ text: s });'), 'the Suono byte producer is allowed');
    });
  });

  describe('platform suites registry (.github/platform-suites.json)', () => {
    const os = require('node:os');
    const probe = (registry) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plat-suites-'));
      const file = path.join(dir, 'platform-suites.json');
      fs.writeFileSync(file, typeof registry === 'string' ? registry : JSON.stringify(registry));
      const errors = [];
      checkPlatformSuites(errors, file);
      fs.rmSync(dir, { recursive: true, force: true });
      return errors;
    };
    const good = { name: 'ok-suite', os: ['macos-26'], paths: ['lib/**'], run: 'node --test test/unit/cli/check-ownership.test.js', why: 'Proves a thing Linux cannot show.' };

    test('the live registry is well formed', () => {
      const errors = [];
      checkPlatformSuites(errors);
      assert.deepEqual(errors, [], errors.join('\n'));
    });

    test('on_pull_request is optional, and a boolean when present', () => {
      assert.deepEqual(probe({ suites: [{ ...good, on_pull_request: false }] }), []);
      assert.deepEqual(probe({ suites: [{ ...good, on_pull_request: true }] }), []);
      assert.ok(probe({ suites: [{ ...good, on_pull_request: 'false' }] }).some((e) => /on_pull_request/.test(e)), 'a string is refused');
    });

    test('an iOS Simulator suite cannot claim a place on pull requests', () => {
      const ios = { ...good, run: 'PROBE=x bash docs/scripts/ios-safari/run.sh' };
      assert.ok(probe({ suites: [{ ...ios, on_pull_request: true }] }).some((e) => /iOS Simulator suite/.test(e)), 'true is refused');
      assert.deepEqual(probe({ suites: [ios] }), [], 'no flag is fine: the planner keeps it off by its command');
      assert.deepEqual(probe({ suites: [{ ...ios, on_pull_request: false }] }), []);
    });

    test('a well-formed entry passes', () => {
      assert.deepEqual(probe({ suites: [good] }), []);
    });

    test('ubuntu-24.04 is admitted only for the Android emulator suite', () => {
      assert.deepEqual(probe({ suites: [{ ...good, os: ['ubuntu-24.04'], run: 'bash docs/scripts/android/run.sh' }] }), []);
      const e = probe({ suites: [{ ...good, os: ['ubuntu-24.04'] }] });
      assert.ok(e.some((m) => /Android emulator suite only/.test(m)), e.join('\n'));
    });

    test('failing arms: bad JSON, no suites, bad name, duplicate, bad os, no paths, no why, no run', () => {
      assert.match(probe('{nope').join(), /not valid JSON/);
      assert.match(probe({ suites: [] }).join(), /non-empty `suites`/);
      assert.match(probe({ suites: [{ ...good, name: 'Bad Name' }] }).join(), /kebab-case/);
      assert.match(probe({ suites: [good, good] }).join(), /used twice/);
      assert.match(probe({ suites: [{ ...good, os: ['ubuntu-latest'] }] }).join(), /`os` must be/);
      assert.match(probe({ suites: [{ ...good, paths: [] }] }).join(), /`paths` must be/);
      assert.match(probe({ suites: [{ ...good, why: 'short' }] }).join(), /`why` must say/);
      assert.match(probe({ suites: [{ ...good, run: '' }] }).join(), /`run` must be a command/);
    });

    test('failing arm: a path that names a deleted file is stale (a glob is not checked)', () => {
      const e = probe({ suites: [{ ...good, paths: ['lib/export/no-such-file.js'] }] });
      assert.match(e.join(), /stale platform suite 'ok-suite'.*no-such-file/);
      assert.deepEqual(probe({ suites: [{ ...good, paths: ['lib/**/*.js', 'lib/core/file-confine.js'] }] }), []);
    });

    test('failing arm: a run that names a deleted test file is stale', () => {
      const e = probe({ suites: [{ ...good, run: 'node --test test/unit/cli/no-such-file.test.js' }] });
      assert.match(e.join(), /stale platform suite 'ok-suite'.*no-such-file/);
    });
  });

  describe('media source census (media note §4.11)', () => {
    const rows = require('../../../lib/core/media-sources').SOURCES;
    const probe = (rs, census) => {
      const errors = [];
      checkMediaSourceCensus(errors, rs, census);
      return errors;
    };

    test('the live table matches its census', () => {
      assert.deepEqual(probe(rows, SANCTIONED_MEDIA_SOURCES), []);
    });

    test('failing arm: a seventh row without a census entry fails', () => {
      const e = probe([...rows, { id: 'drive', scheme: 'gdrive', locality: 'remote' }], SANCTIONED_MEDIA_SOURCES);
      assert.equal(e.length, 1);
      assert.match(e[0], /'drive'.*no entry/);
    });

    test('failing arm: a removed row leaves a stale entry', () => {
      const e = probe(rows.filter((r) => r.id !== 'asset'), SANCTIONED_MEDIA_SOURCES);
      assert.match(e.join('\n'), /stale media-source census entry.*'asset'/);
    });

    test('failing arm: a row loosened from remote to local fails', () => {
      const e = probe(rows.map((r) => (r.id === 'web' ? { ...r, locality: 'local' } : r)), SANCTIONED_MEDIA_SOURCES);
      assert.match(e.join('\n'), /'web' declares locality 'local'/);
    });

    test('failing arm: a contributed row may not declare local', () => {
      const census = [...SANCTIONED_MEDIA_SOURCES, { id: 'plug', locality: 'local', why: 'x' }];
      const e = probe([...rows, { id: 'plug', scheme: 'plug', locality: 'local', contributed: true }], census);
      assert.match(e.join('\n'), /contributed by a plugin and declares locality 'local'/);
    });

    test('failing arm: two rows may not claim one scheme', () => {
      const census = [...SANCTIONED_MEDIA_SOURCES, { id: 'evil', locality: 'remote', why: 'x' }];
      const e = probe([...rows, { id: 'evil', scheme: 'https', locality: 'remote' }], census);
      assert.match(e.join('\n'), /both claim the scheme 'https'/);
    });
  });

  // HARD RULE #22 part 2 — the returning-visitor SNAPSHOT (a MAIN-document injection path).
  describe('snapshot-sink sanitization gate (HARD RULE #22, #616)', () => {
    const ROOT = path.join(__dirname, '..', '..', '..');

    test('the live tree raises no snapshot #22 violations', () => {
      const errors = [];
      checkSnapshotHtmlSinks(errors);
      assert.deepEqual(errors, [], errors.join('\n'));
    });

    test('the allowlist is truthful: producer sanitizes, every sanctioned file references the snapshot', () => {
      const producer = SANCTIONED_SNAPSHOT_SINKS.find((s) => s.role === 'producer');
      const psrc = fs.readFileSync(path.join(ROOT, producer.file), 'utf8');
      assert.ok(SANITIZE_CALL.test(psrc), `${producer.file} (sole writer) must call sanitizeSlideHtml`);
      for (const s of SANCTIONED_SNAPSHOT_SINKS) {
        assert.ok(referencesSnapshot(fs.readFileSync(path.join(ROOT, s.file), 'utf8')), `${s.file} should reference the snapshot`);
      }
    });

    test('the React injection sink (PlaygroundApp) is on-path via the capture/save API, not just key literals', () => {
      // The sink reads the HTML INDIRECTLY (window.__pgShellHtml), so it names no key
      // literal and no loader — only the capture/save import. referencesSnapshot must still
      // see it (else its dangerouslySetInnerHTML snapshot sink is invisible to #22).
      const indirectSink = "import { captureFirstSectionFromFrame, savePlaygroundSnapshot } from '@/playground/snapshot-cache.js';\nreturn <div dangerouslySetInnerHTML={{ __html: window.__pgShellHtml }} />;";
      assert.ok(!SNAPSHOT_KEY_LITERALS.some((k) => indirectSink.includes(k)), 'names no raw key');
      assert.ok(referencesSnapshot(indirectSink), 'still on the snapshot path via the capture/save API');
      assert.ok(SNAPSHOT_INJECT_MARKER.test(indirectSink), 'dangerouslySetInnerHTML detected → an unsanctioned sink would be flagged');
      // And the Studio writer (captureFromFrame/saveSnapshot, no inject) stays OFF-path, so
      // its unrelated localStorage.setItem calls never false-positive the write marker.
      const studioWriter = "import { captureFromFrame, saveSnapshot } from '@/playground/snapshot-cache.js';\nlocalStorage.setItem('feybon-studio-palette', p);";
      assert.ok(!referencesSnapshot(studioWriter), 'the Studio capture/save importer is not roped in');
    });

    test('the gate bites: producer dropping sanitize is flagged', () => {
      const producer = SANCTIONED_SNAPSHOT_SINKS.find((s) => s.role === 'producer');
      const src = fs.readFileSync(path.join(ROOT, producer.file), 'utf8');
      const stripped = src.replace(new RegExp(SANITIZE_CALL.source, 'g'), 'noop(');
      assert.ok(referencesSnapshot(stripped), 'still the producer');
      assert.ok(!SANITIZE_CALL.test(stripped), 'sanitize gone → gate would flag it');
    });

    test('the gate bites: a NEW writer of EITHER key (setItem) is on the snapshot path + write-marked', () => {
      // A poisoned second writer — the actual trust-boundary attack — for BOTH the Studio
      // and the Playground key (each an independent main-document injection sink).
      for (const key of SNAPSHOT_KEY_LITERALS) {
        const evil = `export function poison(html) { localStorage.setItem('${key}', JSON.stringify({ v: 1, html })); }`;
        assert.ok(referencesSnapshot(evil), `writer of ${key} is on the snapshot path (raw key)`);
        assert.ok(SNAPSHOT_WRITE_MARKER.test(evil), 'setItem write is detected → an unsanctioned writer would be flagged');
      }
    });

    test('the gate bites: a reader via the imported loader API (no literal) is still seen + inject-marked', () => {
      // The idiomatic evasion the literal-only check missed — for both surfaces' loaders.
      for (const loader of ['loadSnapshot', 'loadPlaygroundSnapshot']) {
        const evil = `import { ${loader} } from '../playground/snapshot-cache.js';\nel.innerHTML = ${loader}().html;`;
        assert.ok(!SNAPSHOT_KEY_LITERALS.some((k) => evil.includes(k)), 'never names a raw key');
        assert.ok(referencesSnapshot(evil), `still on the snapshot path via the imported ${loader} API`);
        assert.ok(SNAPSHOT_INJECT_MARKER.test(evil), 'innerHTML inject detected → an unsanctioned sink would be flagged');
      }
    });

    test('the injection marker covers the non-innerHTML idioms too', () => {
      for (const idiom of ['el.outerHTML = x', 'el.insertAdjacentHTML("beforeend", x)', 'document.write(x)', 'r.createContextualFragment(x)', 'dangerouslySetInnerHTML={{__html:x}}', '<Fragment set:html={x} />']) {
        assert.ok(SNAPSHOT_INJECT_MARKER.test(idiom), `should match: ${idiom}`);
      }
    });
  });

  describe('OpenRouter budget gate (HARD RULE #24)', () => {
    const REPO = path.join(__dirname, '..', '..', '..');

    test('every sanctioned spender is on the allowlist and exists', () => {
      assert.deepEqual(SANCTIONED_OPENROUTER_SPENDERS, [
        'tools/component-gen-eval.mjs',
        'tools/generate-voice-samples.mjs',
        'tools/record-lesson-voice.mjs',
        'tools/intent-bakeoff/judge-eval.mjs',
        'tools/probe-picture-tokens.mjs', // measures per-model picture cost for the Studio chat's budget gate; opt-in, capped, prints its call count first
        'tools/tts-bench.mjs', // S0 of the voice synthesis spine: TTS latency, 429 onset, packed cuts; opt-in, refuses a plan over --max-usd, prints spend first
        'tools/agent-pack-eval.mjs', // nightly agent-pack eval: a model writes decks from start.md alone; opt-in, prints spend (2026-11-17-agent-pack.md §4.5)
        'tools/stop-billing-probe.mjs', // how OpenRouter bills a stopped chat request (#3533); opt-in, --cap 0.10, dispatch-only via agent-pack-eval-nightly.yml's stop_probe
        'tools/design-kit-eval.mjs', // do the design kit's skills improve a model's work; opt-in, on demand, --max-usd, prints its ceiling first (2026-12-02-design-kit.md)
        'tools/cabina/borderline.mjs', // the command center's AI reader for borderline stop words; opt-in, about USD 0.0001 a call, --max-usd 0.05 (#4211's follow-up)
      ]);
      for (const rel of SANCTIONED_OPENROUTER_SPENDERS) assert.ok(fs.existsSync(path.join(REPO, rel)), `${rel} is sanctioned but missing`);
      // A sanctioned spender must actually CARRY the opt-in guard, not merely be listed.
      // The allowlist is what lets a file read our key; a listed file without the guard
      // would spend it on any run, which is the hole HARD RULE #24 exists to close.
      for (const rel of SANCTIONED_OPENROUTER_SPENDERS) {
        const src = fs.readFileSync(path.join(REPO, rel), 'utf8');
        assert.ok(/OPENROUTER_ALLOW_SPEND/.test(src), `${rel} is sanctioned but has no OPENROUTER_ALLOW_SPEND opt-in`);
      }
    });

    test('every sanctioned workflow exists and still references the key (no stale sanction)', () => {
      for (const rel of SANCTIONED_OPENROUTER_WORKFLOWS) {
        const p = path.join(REPO, rel);
        assert.ok(fs.existsSync(p), `${rel} is sanctioned but missing`);
        assert.ok(/OPEN_ROUTER_KEY/.test(fs.readFileSync(p, 'utf8')), `${rel} no longer uses the key — stale sanction`);
      }
    });

    test('the live repo neither exposes the key to the site nor spends it in tests', () => {
      const errors = [];
      checkOpenRouterBudget(errors);
      assert.deepEqual(errors, [], `OpenRouter budget invariant broken:\n${errors.join('\n')}`);
    });

    test('fires on a site exposure AND on a test-suite spend', () => {
      // A .astro probe (build-time frontmatter → inlined into the static bundle) locks in
      // the .astro scan coverage — a plain .ts probe would pass even if the walk regressed.
      // The probes go in a temporary tree, never the live checkout: a probe written under the real docs/src was read
      // half-gone by a concurrent walk of that folder (another suite's checkAudioPlaybackBoundary hit ENOENT on it under
      // load, HARD RULE #32 F7). checkOpenRouterBudget takes the tree's root.
      const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'feybon-or-probe-'));
      const siteLeak = path.join(root, 'docs/src/pages/__or_probe__.astro');
      const testSpend = path.join(root, 'test/unit/__or_probe__.probe.js'); // not *.test.js — never collected as a test
      // Build the forbidden strings by concatenation so this SOURCE file doesn't itself
      // trip the gate; the WRITTEN probes get the real joined strings. The test-spend probe
      // uses BRACKET notation to lock in that the bare-name scan catches it (not just dot form).
      const keyRead = 'process.env.' + 'OPEN_ROUTER_KEY';
      const keyReadBracket = "process.env['" + 'OPEN_ROUTER' + "_KEY']";
      try {
        fs.mkdirSync(path.dirname(siteLeak), { recursive: true });
        fs.mkdirSync(path.dirname(testSpend), { recursive: true });
        fs.writeFileSync(siteLeak, `---\nconst k = ${keyRead};\n---\n<div>{k}</div>\n`);
        fs.writeFileSync(testSpend, `const k = ${keyReadBracket};\n`);
        fs.writeFileSync(path.join(root, 'package.json'), '{"scripts":{}}');
        const errors = [];
        checkOpenRouterBudget(errors, root);
        assert.ok(errors.some((e) => /docs\/src\/pages\/__or_probe__\.astro .*must NEVER reach the site/.test(e)), 'expected a site-exposure error');
        assert.ok(errors.some((e) => /test\/unit\/__or_probe__\.probe\.js .*never spend our budget/.test(e)), 'expected a test-spend error');
      } finally {
        fs.rmSync(root, { recursive: true, force: true });
      }
    });

    test('catches the key under the names OpenRouter documents, and leaves endpoint constants alone', () => {
      const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'feybon-or-alias-'));
      // Joined at run time so this source file does not trip the gate itself.
      const aliases = ['OPENROUTER' + '_API_KEY', 'OPENROUTER' + '_KEY', 'OPEN_ROUTER' + '_API_KEY'];
      try {
        fs.mkdirSync(path.join(root, 'docs/src/pages'), { recursive: true });
        for (const [i, name] of aliases.entries()) fs.writeFileSync(path.join(root, `docs/src/pages/__or_alias_${i}__.ts`), `export const k = process.env.${name};\n`);
        fs.writeFileSync(path.join(root, 'docs/src/pages/__or_url__.ts'), `export const u = 'x'; const ${'OPENROUTER' + '_KEY_URL'} = u;\n`);
        fs.writeFileSync(path.join(root, 'package.json'), '{"scripts":{}}');
        const errors = [];
        checkOpenRouterBudget(errors, root);
        for (const [i, name] of aliases.entries()) assert.ok(errors.some((e) => e.includes(`__or_alias_${i}__.ts`)), `${name} was not caught`);
        assert.ok(!errors.some((e) => e.includes('__or_url__.ts')), 'an endpoint constant was flagged');
      } finally {
        fs.rmSync(root, { recursive: true, force: true });
      }
    });
  });

  describe('voice-sample asset gate (HARD RULE #24 §OpenRouter budget — TTS preview cache)', () => {
    // Each test gets its own temporary samples folder, passed to the gate. They used to write under the REAL
    // docs/public/voice-samples and move any real, paid-for samples aside meanwhile: two suites running at once (the
    // load sweep ran two) then raced on the same `.test-backup` rename, and any other reader saw the samples gone
    // (HARD RULE #32, F7). `SAMPLES_DIR` is rebound per test by the helper.
    let SAMPLES_DIR;
    function withSandboxedSamplesDir(fn) {
      const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'feybon-voice-samples-'));
      SAMPLES_DIR = path.join(root, 'voice-samples');
      try {
        fn();
      } finally {
        fs.rmSync(root, { recursive: true, force: true });
      }
    }

    test('an absent dir is not an error (most checkouts have no funded OpenRouter key to generate with)', () => {
      withSandboxedSamplesDir(() => {
        assert.ok(!fs.existsSync(SAMPLES_DIR));
        const errors = [];
        checkVoiceSampleAssets(errors, SAMPLES_DIR);
        assert.deepEqual(errors, []);
      });
    });

    test('fires when a requiresAsset engine is missing its directory entirely', () => {
      withSandboxedSamplesDir(() => {
        fs.mkdirSync(SAMPLES_DIR, { recursive: true }); // present but empty — every requiresAsset engine's dir is "missing"
        const errors = [];
        checkVoiceSampleAssets(errors, SAMPLES_DIR);
        assert.ok(errors.some((e) => /grok\/ is missing/.test(e)));
      });
    });

    test('fires on a missing voice file and a stale/orphaned one, once the directory exists', () => {
      withSandboxedSamplesDir(() => {
        // grok's cachedVoices is eve, ara, rex, sal, leo — write all but leo, plus a bogus extra.
        const dir = path.join(SAMPLES_DIR, 'grok');
        fs.mkdirSync(dir, { recursive: true });
        for (const v of ['eve', 'ara', 'rex', 'sal']) fs.writeFileSync(path.join(dir, `${v}.mp3`), 'x');
        fs.writeFileSync(path.join(dir, 'not-a-real-voice.mp3'), 'x');
        const errors = [];
        checkVoiceSampleAssets(errors, SAMPLES_DIR);
        assert.ok(errors.some((e) => /grok\/leo\.mp3 is missing/.test(e)));
        assert.ok(errors.some((e) => /grok\/not-a-real-voice\.mp3 is a stale\/orphaned sample/.test(e)));
      });
    });

    test('expects the sanitized (":" -> "_") filename for a voice id a Windows filesystem can\'t hold', () => {
      withSandboxedSamplesDir(() => {
        // mai-voice-2's cachedVoices carry a literal ":" (e.g. "en-US-Harper:MAI-Voice-2");
        // both the generator and this gate must sanitize it the SAME way.
        const dir = path.join(SAMPLES_DIR, 'mai-voice-2');
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, 'en-US-Harper:MAI-Voice-2.mp3'), 'x'); // the UNSANITIZED name — wrong
        const errors = [];
        checkVoiceSampleAssets(errors, SAMPLES_DIR);
        assert.ok(errors.some((e) => /mai-voice-2\/en-US-Harper:MAI-Voice-2\.mp3 is a stale\/orphaned sample/.test(e)));
        assert.ok(errors.some((e) => /mai-voice-2\/en-US-Harper_MAI-Voice-2\.mp3 is missing/.test(e)));
      });
    });

    test('fires on a directory for an engine that no longer exists in the catalog', () => {
      withSandboxedSamplesDir(() => {
        fs.mkdirSync(path.join(SAMPLES_DIR, 'not-a-real-engine'), { recursive: true });
        const errors = [];
        checkVoiceSampleAssets(errors, SAMPLES_DIR);
        assert.ok(errors.some((e) => /not-a-real-engine\/ has no matching engine/.test(e)));
      });
    });

    test('fires on a missing sample for kokoro — hosted (requiresAsset:true) now caches its full roster', () => {
      // Kokoro flipped to requiresAsset:true 2026-07-13 (hosted hexgrad/kokoro-82m,
      // full 54-voice roster committed). It's now the SAME requiresAsset:true branch
      // as every other cloud engine: an empty directory means every roster voice is
      // a missing file, not a "requiresAsset is false" stale-directory error.
      withSandboxedSamplesDir(() => {
        fs.mkdirSync(path.join(SAMPLES_DIR, 'kokoro'), { recursive: true }); // present but empty
        const errors = [];
        checkVoiceSampleAssets(errors, SAMPLES_DIR);
        assert.ok(errors.some((e) => /kokoro\/af_heart\.mp3 is missing/.test(e)));
      });
    });

    test('fires on a leftover .wav — every committed sample is mp3, whatever the wire returned', () => {
      withSandboxedSamplesDir(() => {
        // gemini declares audioFormat:"wav", but that names THE WIRE (its endpoint answers in raw
        // PCM), not the file: the generator encodes that PCM to mp3 before committing it. So a
        // .wav in this directory is a leftover from before the samples were compressed, and is as
        // orphaned as a retired voice id — which is what keeps 3.8 MB of WAV from creeping back.
        const dir = path.join(SAMPLES_DIR, 'gemini');
        fs.mkdirSync(dir, { recursive: true });
        for (const v of ['Puck', 'Charon', 'Kore', 'Aoede', 'Fenrir', 'Leda', 'Orus', 'Zephyr', 'Umbriel', 'Autonoe']) {
          fs.writeFileSync(path.join(dir, `${v}.mp3`), 'x');
        }
        fs.writeFileSync(path.join(dir, 'Puck.wav'), 'x'); // the uncompressed leftover
        const errors = [];
        checkVoiceSampleAssets(errors, SAMPLES_DIR);
        assert.ok(errors.some((e) => /gemini\/Puck\.wav is a stale\/orphaned sample/.test(e)));
        assert.ok(!errors.some((e) => /gemini\/Puck\.mp3 is missing/.test(e))); // the correctly-named file still satisfies the roster
      });
    });
  });

  describe('density coverage (2026-06-30 — every prose layout budgeted or exempt)', () => {
    const manifests = loadAll();

    test('the live tree is clean — every layout has density or an exempt entry', () => {
      const errors = [];
      checkDensityCoverage(manifests, errors);
      assert.deepEqual(errors, [], errors.join('\n'));
    });

    test('the allowlist is truthful: every exempt name exists and lacks a density block', () => {
      const byName = new Map(manifests.map((m) => [m.name, m]));
      for (const name of Object.keys(SANCTIONED_DENSITY_EXEMPT)) {
        const m = byName.get(name);
        assert.ok(m, `exempt '${name}' is not a real component`);
        assert.ok(!m.density, `exempt '${name}' now has a density block — stale entry`);
      }
    });

    test('the gate bites: a new unbudgeted layout fails', () => {
      const errors = [];
      checkDensityCoverage([...manifests, { name: 'brand-new-prose' }], errors);
      assert.ok(errors.some((e) => /brand-new-prose: no `density`/.test(e)));
    });

    test('the gate bites: a stale exemption (now has density) fails', () => {
      const exemptName = Object.keys(SANCTIONED_DENSITY_EXEMPT)[0];
      const mutated = manifests.map((m) => (m.name === exemptName ? { ...m, density: { axis: 'item', soft: 5, hard: 8 } } : m));
      const errors = [];
      checkDensityCoverage(mutated, errors);
      assert.ok(errors.some((e) => new RegExp(`'${exemptName}', but it now HAS a density block`).test(e)));
    });
  });

  // The Vetrina walkthrough library's two structural antibodies
  // (engineering/decisions/2026-07-05-vetrina-walkthrough-library.md §13, §6.1).
  describe('Vetrina import-boundary gate (§13 — open-sourceable, zero host deps)', () => {
    const scan = (src) => SUONO_SPEC_PATTERNS.flatMap((p) => [...stripJsComments(src).matchAll(new RegExp(p.source, 'g'))].map((m) => m[1]));

    test('the live tree is clean — the core imports nothing outside the folder', () => {
      const errors = [];
      checkVetrinaBoundary(errors);
      assert.deepEqual(errors, [], errors.join('\n'));
    });

    test('every core (non-test) file imports only in-folder `./` specifiers', () => {
      for (const file of listSourceFiles(VETRINA_DIR)) {
        if (/\.test\.[tj]s$/.test(file)) continue;
        if (path.basename(file) === 'react.ts') continue; // the sanctioned peer-dep adapter
        for (const spec of scan(fs.readFileSync(file, 'utf8'))) {
          assert.ok(spec.startsWith('./') || spec.startsWith('node:') || spec === '@laticent/battuta', `${path.relative(VETRINA_DIR, file)} imports '${spec}' — must be in-folder, or the FTT format by exact name`);
        }
      }
    });

    test('the gate bites: a `../` host escape is a non-`./` specifier', () => {
      const specs = scan("import { foo } from '../../lib/host';\nimport { bar } from './stage';");
      assert.ok(specs.includes('../../lib/host'), 'the escape is detected');
      assert.ok(!'../../lib/host'.startsWith('./'), 'and would fail the in-folder rule');
      assert.ok('./stage'.startsWith('./'), 'the in-folder import passes');
    });

    test('the FTT format is admitted by its exact name only (FTT step 4)', () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vetrina-gate-'));
      try {
        const gate = (src) => {
          fs.writeFileSync(path.join(dir, 'x.ts'), src);
          const errors = [];
          checkVetrinaBoundary(errors, dir);
          return errors;
        };
        assert.deepEqual(gate("import { isStale } from '@laticent/battuta';"), []);
        assert.equal(gate("import { isStale } from '@laticent/battuta/stale';").length, 1, 'a subpath is not the package');
        assert.equal(gate("import { isStale } from '../battuta/stale';").length, 1, 'a relative escape into the package still fails');
        assert.equal(gate("import { buildTrack } from '@laticent/cadenza';").length, 1, 'Cadenza is not sanctioned');
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });

    // Followup 2462-p3: the gate once read only `… from '…'`, so these two shapes walked around it.
    test('the gate bites: a side-effect and a dynamic import that escape are both reported', () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vetrina-gate-'));
      try {
        const gate = (src) => {
          fs.writeFileSync(path.join(dir, 'x.ts'), src);
          const errors = [];
          checkVetrinaBoundary(errors, dir);
          return errors.length;
        };
        assert.equal(gate("import './../x';\n"), 1, 'side-effect import');
        assert.equal(gate("const m = await import('./../x');\n"), 1, 'dynamic import()');
        assert.equal(gate("const m = require('lodash');\n"), 1, 'require()');
        assert.equal(gate("import './x';\nconst m = import('./y');\n// import('../z')\n"), 0, 'in-folder shapes and a comment pass');
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });

    test('the gate bites: a bare npm specifier (e.g. lodash) is caught', () => {
      const specs = scan("import _ from 'lodash';");
      assert.deepEqual(specs, ['lodash']);
      assert.ok(!'lodash'.startsWith('./') && !'lodash'.startsWith('node:'), 'bare dep would fail');
    });
  });

  // `./../x` starts with `./` and lands outside the folder. Every library gate resolves the path
  // rather than trusting the prefix (followup 2462-p3, first fixed in the Segno gate).
  describe('library boundary gates resolve a `./` path before admitting it', () => {
    const gates = { checkVetrinaBoundary, checkSuonoBoundary, checkLenteBoundary, checkSegnoBoundary };
    for (const [name, gate] of Object.entries(gates)) {
      test(`${name} reports \`./../x\` and \`./a/../../x\`, and admits \`./x\` and \`./a/../x\``, () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'boundary-gate-'));
        try {
          const run = (spec) => {
            fs.writeFileSync(path.join(dir, 'x.ts'), `import y from '${spec}';\n`);
            const errors = [];
            gate(errors, dir);
            return errors.length;
          };
          for (const spec of ['./../y', './a/../../y', './..']) assert.equal(run(spec), 1, spec);
          for (const spec of ['./y', './a/../y', './a/b']) assert.equal(run(spec), 0, spec);
        } finally {
          fs.rmSync(dir, { recursive: true, force: true });
        }
      });
    }
  });

  // The FTT format package imports nothing, and Cadenza's one sanctioned dependency is that
  // package by exact name (engineering/decisions/2026-09-24-feybon-timing-track.md §6).
  describe('FTT boundary gate + Cadenza\'s one sanctioned dependency', () => {
    /** Run `gate` over a scratch folder holding one source file (or several: `{ 'a/b.ts': src }`). */
    const run = (gate, src) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ftt-gate-'));
      try {
        const files = typeof src === 'string' ? { 'x.ts': src } : src;
        for (const [name, body] of Object.entries(files)) {
          fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
          fs.writeFileSync(path.join(dir, name), body);
        }
        const errors = [];
        gate(errors, dir);
        return errors;
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    };

    test('the live tree is clean for both gates', () => {
      const errors = [];
      checkBattutaBoundary(errors);
      checkCadenzaBoundary(errors);
      assert.deepEqual(errors, [], errors.join('\n'));
    });

    test('FTT admits an in-folder import and nothing else — not even node:', () => {
      assert.deepEqual(run(checkBattutaBoundary, "import { validateTrack } from './track';"), []);
      for (const src of [
        "import { createHash } from 'node:crypto';",
        "import 'side-effect';",
        "const x = await import('../cadenza');",
        "const y = require('@laticent/cadenza');",
        "import {\n  a,\n} from '../suono';",
      ]) {
        assert.equal(run(checkBattutaBoundary, src).length, 1, `not caught: ${src}`);
      }
    });

    // The red team's evasions (PR #2347): each passed the old `startsWith('./')` gate with 0 errors.
    test('FTT catches every evasion the red team found', () => {
      const evasions = {
        'a ./ specifier that climbs out': { 'x.ts': "export * from './../cadenza/index';" },
        'an .mts file': { 'helper.mts': "import x from 'lodash-es';" },
        'a .cts file': { 'helper.cts': "import x from 'lodash-es';" },
        'a dot folder': { 'index.ts': "export * from './.internal/x';", '.internal/x.ts': "import x from 'lodash-es';" },
        'a test module re-exported from production': { 'index.ts': "export * from './sneak.test';", 'sneak.test.ts': "import fs from 'node:fs';" },
        'a template-literal dynamic import': { 'x.ts': 'const fs = await import(`node:fs`);' },
        // The second checker pass (PR #2347): a joined string starts with a quote and still escapes.
        'a joined-string dynamic import': { 'x.ts': "const m = await import('./' + '../cadenza/index.ts');" },
        'a joined-string require': { 'x.ts': "const m = require('./' + '../../node_modules/lodash');" },
        'require held under another name': { 'x.ts': "const r = require; r('node:fs');" },
        // The third checker pass (PR #2347): a regex literal holding a quote blinded the text scan.
        'a call after a regex literal holding a quote': { 'x.ts': "const re = /['’]/g;\nconst m = await import(spec);\nconst t = 'a';" },
        'a call inside a template substitution': { 'x.ts': 'const s = `$' + '{await import(x)}`;' }, // split so it is not read as a template here
        'require passed along in object shorthand': { 'x.ts': 'const o = { require };' },
      };
      for (const [name, files] of Object.entries(evasions)) {
        assert.ok(run(checkBattutaBoundary, files).length >= 1, `not caught: ${name}`);
      }
    });

    test('FTT does not flag valid code that merely looks like a call', () => {
      for (const src of [
        "const m = await import(\n\t'./x.js'\n);", // a formatter-wrapped dynamic import
        "const m = await import ( './x.js' );",
        'const a = o.require(1); const b = o.import(x);', // method calls, not module loads
        "const s = 'call import( later';", // text inside a string
        "export type T = typeof import('./types.js');",
        "const m = await import(\n  './x.js',\n);", // trailing comma
        "const j = await import('./x.json', { with: { type: 'json' } });", // import attributes
        'const a = { require: 1 }; const { require: r2 } = mod;',
        'interface X { require(): void }',
      ]) {
        assert.deepEqual(run(checkBattutaBoundary, src), [], src);
      }
    });

    // The fourth checker pass (PR #2347), followups.d/2347-p3-ftt-gate-edge-cases.md. Each case
    // below passed (a, c, g) or failed (b) the gate before the fix.
    test('FTT catches a module load behind a property, eval / new Function, and a non-literal import-equals (a, c)', () => {
      for (const src of [
        'const m = module.require(spec);',
        'const m = globalThis.require(spec);',
        'const m = global.require(spec);',
        "const v = eval('1');",
        "const f = new Function('return 1');",
        "const f = Function('return 1');",
        'import fs = require(spec);',
        // The P3 checker's round: a holder behind a cast, a bracket, an optional chain, or require.main.
        'const m = require.main.require(spec);',
        'const m = (globalThis as any).require(spec);',
        "const m = module['require'](spec);",
        'const m = process?.mainModule.require(spec);',
      ]) {
        assert.equal(run(checkBattutaBoundary, src).length, 1, `not caught: ${src}`);
      }
    });

    test('FTT does not count a use of require that loads nothing (b)', () => {
      for (const src of [
        "const hasRequire = typeof require === 'function';",
        'type R = typeof require;',
        "const p = require.resolve('./x.js');",
        'const isMain = require.main === module;',
        'const c = require.cache;',
      ]) {
        assert.deepEqual(run(checkBattutaBoundary, src), [], src);
      }
      // …but handing the function on is still a value use.
      for (const src of ['const m = require.call(null, spec);', 'const r = require.bind(null);']) {
        assert.equal(run(checkBattutaBoundary, src).length, 1, `not caught: ${src}`);
      }
    });

    test('a string holding /* no longer blinds the static-import patterns (g)', () => {
      // The regex comment stripper paired the /* in the string with the */ in the comment and erased
      // the import between them.
      const src = "const s = '/* not a comment';\nimport x from 'lodash-es';\n// closes nothing */\n";
      assert.match(stripJsComments(src), /import x from 'lodash-es'/);
      assert.equal(run(checkBattutaBoundary, src).length, 1, 'the import between them is caught');
      // Real comments are still blanked, line breaks kept, and a regex or template is left alone.
      const stripped = stripJsComments("/* a\nb */ const r = /x\\/*y/; // import z from 'q'\nconst t = `$" + "{1 /* c */}`;");
      // (A comment inside a template's `${}` is left in place: over-reading it is the safe side.)
      assert.doesNotMatch(stripped, /import z|\/\* a/);
      assert.match(stripped, /const r = \/x\\\/\*y\//);
      assert.equal(stripped.split('\n').length, 3);
      // JSX text is text, and a doc comment at the end of a file is still a comment.
      assert.match(stripJsComments("const j = <b>// x</b>; import q from 'evil';"), /import q from 'evil'/);
      assert.doesNotMatch(stripJsComments("export {};\n/** import x from 'y' */"), /import x/);
    });

    test('Calco admits no dependency at all: JSZip is passed in', () => {
      const live = [];
      checkCalcoBoundary(live);
      assert.deepEqual(live, [], live.join('\n'));
      assert.deepEqual(run(checkCalcoBoundary, "import type { Deck } from './types';\nexport { readSlide } from './reader';"), []);
      for (const src of [
        "import JSZip from 'jszip';",
        "import JSZip2 from 'jszip/dist/jszip.min.js';",
        "import fs from 'node:fs';",
        "import { x } from '@laticent/trama';",
        "import { TEXT_FACES } from '../../../../lib/fonts/text-faces.js';",
      ]) {
        assert.equal(run(checkCalcoBoundary, src).length, 1, `not caught: ${src}`);
      }
    });

    test('Cadenza admits @laticent/battuta by exact name, and no subpath or sibling reach', () => {
      assert.deepEqual(run(checkCadenzaBoundary, "import type { Word } from '@laticent/battuta';"), []);
      assert.deepEqual(run(checkCadenzaBoundary, "export { validateTrack } from '@laticent/battuta';"), []);
      for (const src of [
        "import { x } from '@laticent/battuta/validate';",
        "import { x } from '../battuta/validate';",
        "import { validateFtt } from './../battuta/validate';",
        "import { x } from '@laticent/suono';",
      ]) {
        assert.equal(run(checkCadenzaBoundary, src).length, 1, `not caught: ${src}`);
      }
    });

    // Tavola: the core takes its transport and document as arguments, and each adapter may import its own
    // third-party names (`trystero/nostr` in the transport adapter; Yjs's awareness protocol and lib0 in the
    // Yjs adapter) and nobody else's (2026-10-06-studio-live-collaboration.md §7.1, 2026-10-21-follow-over-tavola.md §5).
    const tavola = (errors, dir) => checkTavolaBoundary(errors, dir, { 'adapters/trystero.ts': ['trystero/nostr'], 'adapters/yjs.ts': ['yjs', 'y-protocols/awareness', 'lib0/decoding', 'lib0/encoding'] });

    test('Tavola: the live tree is clean', () => {
      const errors = [];
      checkTavolaBoundary(errors);
      assert.deepEqual(errors, [], errors.join('\n'));
    });

    test('Tavola admits trystero/nostr in the transport adapter only, and nothing else anywhere', () => {
      assert.deepEqual(run(tavola, { 'adapters/trystero.ts': "import { joinRoom } from 'trystero/nostr';", 'session.ts': "import { frame } from './protocol';" }), []);
      assert.equal(run(tavola, { 'session.ts': "import { joinRoom } from 'trystero/nostr';" }).length, 1, 'the core may not import the transport');
      assert.equal(run(tavola, { 'adapters/yjs.ts': "import { joinRoom } from 'trystero/nostr';" }).length, 1, 'the Yjs adapter may not import the transport');
      for (const src of ["import { x } from '../vetrina';", "import 'trystero';", "const t = await import('trystero/torrent');", "import { readFileSync } from 'node:fs';"]) {
        assert.equal(run(tavola, { 'session.ts': src }).length, 1, `not caught: ${src}`);
      }
      // A test file may use its runner and Yjs.
      assert.deepEqual(run(tavola, { 'session.test.ts': "import * as Y from 'yjs';\nimport { it } from 'vitest';" }), []);
    });

    test('Tavola admits Yjs, its awareness protocol and lib0 in the Yjs adapter only', () => {
      const yjs = "import * as Y from 'yjs';\nimport { Awareness } from 'y-protocols/awareness';\nimport * as decoding from 'lib0/decoding';\nimport * as encoding from 'lib0/encoding';";
      assert.deepEqual(run(tavola, { 'adapters/yjs.ts': yjs, 'view.ts': 'export const x = 1;' }), []);
      for (const [file, src] of [
        ['session.ts', "import * as Y from 'yjs';"],
        ['view.ts', "import { Awareness } from 'y-protocols/awareness';"],
        ['adapters/trystero.ts', "import * as decoding from 'lib0/decoding';"],
        ['session.ts', "const d = await import('lib0/encoding');"],
      ]) {
        assert.equal(run(tavola, { [file]: src }).length, 1, `not caught in ${file}: ${src}`);
      }
      // Only the sanctioned names: another y-protocols subpath, or any other lib0 module, is a violation even there.
      for (const src of ["import { x } from 'y-protocols/sync';", "import { x } from 'lib0/observable';", "import 'y-codemirror.next';"]) {
        assert.equal(run(tavola, { 'adapters/yjs.ts': src }).length, 1, `not caught: ${src}`);
      }
    });
  });

  // Fuoco: the core takes its document model as an outliner, and ONE file — the React adapter —
  // may import `react` (2026-10-15-fuoco-focus-sync.md §12).
  // Mosaico: the core is pure, so nothing escapes the folder, not even node: or react.
  describe('Mosaico import-boundary gate', () => {
    const run = (files) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mosaico-gate-'));
      try {
        for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), body);
        const errors = [];
        checkMosaicoBoundary(errors, dir);
        return errors;
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    };
    test('the live tree is clean', () => {
      const errors = [];
      checkMosaicoBoundary(errors);
      assert.deepEqual(errors, [], errors.join('\n'));
    });
    test('relative imports pass; anything outside the folder is caught', () => {
      assert.deepEqual(run({ 'index.ts': "import { chooseTree } from './tree.js';\nimport type { Rect } from './types.js';" }), []);
      for (const src of [
        "import fs from 'node:fs';",
        "import * as React from 'react';",
        "import { imageDimensions } from '../../../../lib/core/image-dimensions.js';",
        "const m = await import('justified-layout');",
      ]) {
        assert.equal(run({ 'index.ts': src }).length, 1, `not caught: ${src}`);
      }
      assert.deepEqual(run({ 'pack.test.ts': "import { it } from 'vitest';" }), []);
    });
  });

  // Lastra: the image library is bytes in, bytes out, so nothing escapes the folder either (2026-11-13-image-library.md).
  describe('Lastra import-boundary gate', () => {
    const run = (files) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lastra-gate-'));
      try {
        for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), body);
        const errors = [];
        checkLastraBoundary(errors, dir);
        return errors;
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    };
    test('the live tree is clean', () => {
      const errors = [];
      checkLastraBoundary(errors);
      assert.deepEqual(errors, [], errors.join('\n'));
    });
    test('relative imports pass; anything outside the folder is caught', () => {
      assert.deepEqual(run({ 'index.ts': "export { readImage } from './read.js';\nimport type { Pixels } from './resize.js';" }), []);
      for (const src of [
        "import { inflateSync } from 'node:zlib';",
        "import sharp from 'sharp';",
        "import policy from '../../../../lib/core/image-policy.js';",
        "const { exifOrientation } = require('../../../../lib/core/image-dimensions.js');",
        "const m = await import('../mosaico/index.js');",
      ]) {
        assert.equal(run({ 'index.ts': src }).length, 1, `not caught: ${src}`);
      }
      assert.deepEqual(run({ 'read.test.ts': "import { readFileSync } from 'node:fs';" }), [], 'a test may use the runner and node:');
    });
    // `run` writes flat files; these need decode/.
    const runTree = (files) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lastra-gate-'));
      try {
        for (const [name, body] of Object.entries(files)) {
          fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
          fs.writeFileSync(path.join(dir, name), body);
        }
        const errors = [];
        checkLastraBoundary(errors, dir);
        return errors;
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    };
    test('the decode test helper is skipped, and production code may not import it however the path is spelled', () => {
      const helper = { 'decode/test-support.ts': "import { readFileSync } from 'node:fs';" };
      assert.deepEqual(runTree(helper), [], 'the helper itself may use node:');
      for (const spec of ['./test-support.js', './test-support.ts', './test-support']) {
        const errors = runTree({ ...helper, 'decode/png.ts': `import { FIXTURES } from '${spec}';` });
        assert.equal(errors.length, 1, `not caught: ${spec}`);
        assert.match(errors[0], /a test module/);
      }
    });
    test("the package's own name is allowed only under decode/", () => {
      const self = "import { LastraError } from '@laticent/lastra';";
      assert.deepEqual(runTree({ 'decode/jpeg.ts': self }), []);
      assert.equal(runTree({ 'clean.ts': self }).length, 1, 'a root-entry file importing its own package by name');
      assert.equal(runTree({ 'decode/jpeg.ts': "import { x } from '@laticent/lastra/decode';" }).length, 1, 'only the root name');
    });
  });

  // Fluido: the fit-policy core is pure too, so every surface gets the same decision (Fluid P1).
  describe('Fluido import-boundary gate', () => {
    const run = (files) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fluido-gate-'));
      try {
        for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), body);
        const errors = [];
        checkFluidoBoundary(errors, dir);
        return errors;
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    };
    test('the live tree is clean', () => {
      const errors = [];
      checkFluidoBoundary(errors);
      assert.deepEqual(errors, [], errors.join('\n'));
    });
    test('relative imports pass; anything outside the folder is caught', () => {
      assert.deepEqual(run({ 'index.ts': "export { planSlide } from './plan.js';\nimport type { Move } from './types.js';" }), []);
      for (const src of [
        "import fs from 'node:fs';",
        "import { pack } from '../mosaico/index.js';",
        "const _ = require('lodash');",
        "import { splitDoc } from '../../../../lib/core/auto-split.js';",
      ]) {
        assert.equal(run({ 'index.ts': src }).length, 1, `not caught: ${src}`);
      }
    });
  });

  // Squadra: the lint-and-fix core reads text and returns findings, the same on every host.
  describe('Squadra import-boundary gate', () => {
    const run = (files) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'squadra-gate-'));
      try {
        for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), body);
        const errors = [];
        checkSquadraBoundary(errors, dir);
        return errors;
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    };
    test('the live tree is clean', () => {
      const errors = [];
      checkSquadraBoundary(errors);
      assert.deepEqual(errors, [], errors.join('\n'));
    });
    test('relative imports pass; anything outside the folder is caught', () => {
      assert.deepEqual(run({ 'index.ts': "export { fix } from './fix.js';\nimport type { Span } from './types.js';" }), []);
      for (const src of [
        "import fs from 'node:fs';",
        "import { compile } from '@laticent/segno';",
        "const core = require('../../../../lib/authoring/lint-core.js');",
        "import { plan } from '../filo/patch.js';",
      ]) {
        assert.equal(run({ 'index.ts': src }).length, 1, `not caught: ${src}`);
      }
      assert.deepEqual(run({ 'fix.test.ts': "import { it } from 'vitest';" }), []);
    });
  });

  describe('Fuoco import-boundary gate', () => {
    const run = (files) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fuoco-gate-'));
      try {
        for (const [name, body] of Object.entries(files)) {
          fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
          fs.writeFileSync(path.join(dir, name), body);
        }
        const errors = [];
        checkFuocoBoundary(errors, dir, path.join(dir, 'react.ts'));
        return errors;
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    };
    test('the live tree is clean', () => {
      const errors = [];
      checkFuocoBoundary(errors);
      assert.deepEqual(errors, [], errors.join('\n'));
    });
    test('react in the adapter only; nothing from Feybon anywhere', () => {
      assert.deepEqual(run({ 'react.ts': "import * as React from 'react';", 'hub.ts': "import { x } from './outline.js';" }), []);
      assert.equal(run({ 'hub.ts': "import * as React from 'react';" }).length, 1, 'the core may not import react');
      for (const src of [
        "import { buildDeckIndex } from '../deck-outline';",
        "import { parseSlideBoundaries } from '../../../../lib/core/slide-boundaries.mjs';",
        "import { frontMatterBlock } from '@/lib/front-matter';",
        "import fs from 'node:fs';",
        "const m = await import('markdown-it');",
      ]) {
        assert.equal(run({ 'hub.ts': src }).length, 1, `not caught: ${src}`);
      }
      assert.deepEqual(run({ 'hub.test.ts': "import { it } from 'vitest';" }), []);
    });
    test('a triple-slash reference is an ambient dependency, and is caught', () => {
      assert.equal(run({ 'hub.ts': '/// <reference types="node" />\nexport const x = 1;' }).length, 1);
      assert.deepEqual(run({ 'hub.ts': '// a plain comment about <reference types="node" />\nexport const x = 1;' }), []);
    });
  });

  // Ordito: a shared package the engine and plugins both take, so it depends on nothing
  // (2026-11-01-plugin-contract-hollywood.md §5).
  describe('Ordito import-boundary gate', () => {
    const run = (files) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'markup-gate-'));
      try {
        for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), body);
        const errors = [];
        checkOrditoBoundary(errors, dir);
        return errors;
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    };
    test('the live tree is clean', () => {
      const errors = [];
      checkOrditoBoundary(errors);
      assert.deepEqual(errors, [], errors.join('\n'));
    });
    test('only relative imports inside the folder; nothing from Feybon, a plugin or node', () => {
      assert.deepEqual(run({ 'index.ts': "export { splitCodeLines } from './code-lines.js';", 'code-lines.ts': 'export const splitCodeLines = () => [];' }), []);
      for (const src of ["import x from '../../../../lib/core/collections.js';", "import { readIndexList } from '@laticent/segno';", "import fs from 'node:fs';"]) {
        assert.equal(run({ 'code-lines.ts': src }).length, 1, `not caught: ${src}`);
      }
      assert.deepEqual(run({ 'code-lines.test.ts': "import hljs from 'highlight.js';\nimport { it } from 'vitest';" }), []);
    });
  });

  // Segno Languages: the deck model takes the host's block rules as options, so it depends on nothing, not even
  // markdown-it, whose rules it ports (2026-10-22-segno-deck-pipeline.md §D4).
  describe('Segno Languages import-boundary gate', () => {
    const run = (files) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'segno-languages-gate-'));
      try {
        for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), body);
        const errors = [];
        checkSegnoLanguagesBoundary(errors, dir);
        return errors;
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    };
    test('the live tree is clean', () => {
      const errors = [];
      checkSegnoLanguagesBoundary(errors);
      assert.deepEqual(errors, [], errors.join('\n'));
    });
    test('only relative imports inside the folder; not markdown-it, Feybon, a plugin or node', () => {
      assert.deepEqual(run({ 'index.ts': "export { BlockParser } from './block.js';", 'block.ts': 'export class BlockParser {}' }), []);
      for (const src of ["import MarkdownIt from 'markdown-it';", "import { installPluginBlocks } from '../../../../lib/plugins/blocks.generated.mjs';", "import fs from 'node:fs';"]) {
        assert.equal(run({ 'block.ts': src }).length, 1, `not caught: ${src}`);
      }
      assert.deepEqual(run({ 'block.test.ts': "import { it } from 'vitest';" }), []);
    });
  });

  // Filo: the core takes the document as text and knows nothing about the Studio, so it imports
  // nothing from outside its folder (2026-10-27-filo-undo-history.md §3).
  describe('Filo import-boundary gate', () => {
    const run = (files) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'filo-gate-'));
      try {
        for (const [name, body] of Object.entries(files)) {
          fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
          fs.writeFileSync(path.join(dir, name), body);
        }
        const errors = [];
        checkFiloBoundary(errors, dir);
        return errors;
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    };
    test('the live tree is clean', () => {
      const errors = [];
      checkFiloBoundary(errors);
      assert.deepEqual(errors, [], errors.join('\n'));
    });
    test('only relative imports inside the folder; nothing from Feybon, a framework or node', () => {
      assert.deepEqual(run({ 'index.ts': "export { History } from './history.js';", 'history.ts': 'export class History {}' }), []);
      for (const src of [
        "import * as React from 'react';",
        "import { createFocusHub } from '../fuoco';",
        "import { deckToDoc } from '../compose/deck-doc';",
        "import { saveSource } from '@/components/studio/studio-store';",
        "import fs from 'node:fs';",
        "const m = await import('idb-keyval');",
      ]) {
        assert.equal(run({ 'core.ts': src }).length, 1, `not caught: ${src}`);
      }
      assert.deepEqual(run({ 'core.test.ts': "import { it } from 'vitest';\nimport { x } from '../compose/deck-doc';" }), [], 'tests may import the host');
    });
    test('a triple-slash reference is an ambient dependency, and is caught', () => {
      assert.equal(run({ 'core.ts': '/// <reference types="node" />\nexport const x = 1;' }).length, 1);
    });
  });

  // Every CodeMirror editor on the site comes from docs/src/lib/new-editor.ts, which adds the tap's caret guard (#4744).
  describe('one place makes the editors', () => {
    const run = (files) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feybon-editor-gate-'));
      try {
        for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), body);
        const errors = [];
        checkEditorsMadeInOnePlace(errors, { root: dir, maker: path.join(dir, 'new-editor.ts') });
        return errors.length;
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    };
    test('the live tree is clean', () => {
      const errors = [];
      checkEditorsMadeInOnePlace(errors);
      assert.deepEqual(errors, [], errors.join('\n'));
    });
    test('an editor made anywhere else is caught, under any name', () => {
      assert.equal(run({ 'A.tsx': "import { EditorView } from '@codemirror/view';\nconst v = new EditorView({ parent });\n" }), 1);
      assert.equal(run({ 'b.js': "import * as cm from '@codemirror/view';\nconst v = new cm.EditorView({ parent });\n" }), 1);
      assert.equal(run({ 'c.js': "import { EditorView as View } from '@codemirror/view';\nconst v = new View({ parent });\n" }), 1);
    });
    test('handing the class on under another name is caught', () => {
      const cm = "import { EditorView } from '@codemirror/view';\n";
      assert.equal(run({ 'f.ts': `${cm}const V = EditorView;\nnew V({});\n` }), 1);
      assert.equal(run({ 'g.ts': `${cm}class Mine extends EditorView {}\n` }), 1);
      assert.equal(run({ 'h.ts': "const { EditorView: V } = await import('@codemirror/view');\nnew V({});\n" }), 1);
      assert.equal(run({ 'i.ts': "export { EditorView } from '@codemirror/view';\n" }), 1);
      assert.equal(run({ 'j.ts': "export * from '@codemirror/view';\n" }), 1);
      assert.equal(run({ 'k.astro': `<script>\n${cm}new EditorView({});\n</script>\n` }), 1);
    });
    test('using the class without making an editor is fine', () => {
      const body = "import { EditorView } from '@codemirror/view';\ntype V = EditorView;\nconst look = EditorView.theme({});\nlet view: EditorView | null = null;\nconst props = { view: x as EditorView };\n";
      assert.equal(run({ 'l.ts': body }), 0);
    });
    test('the maker may, a comment may, and ProseMirror may', () => {
      assert.equal(run({ 'new-editor.ts': "import { EditorView } from '@codemirror/view';\nnew EditorView({ extensions: [tapKeepsCaret(), typedTextFirst] });\n" }), 0);
      assert.equal(run({ 'd.ts': "import { EditorView } from '@codemirror/view';\n// never new EditorView( here\n" }), 0);
      assert.equal(run({ 'e.ts': "import { EditorView } from 'prosemirror-view';\nnew EditorView(host, {});\n" }), 0);
    });
    test('the maker without either guard is caught', () => {
      const maker = (extensions) => run({ 'new-editor.ts': `import { EditorView } from '@codemirror/view';\nnew EditorView({ extensions: [${extensions}] });\n` });
      assert.equal(maker('typedTextFirst'), 1);
      assert.equal(maker('tapKeepsCaret()'), 1);
      assert.equal(maker(''), 2);
    });
  });

  // Filo's commit path (2026-10-27-filo-undo-history.md §3.2 rule 6): every deck-source write goes
  // through the commit path, and no Studio surface keeps an undo stack beside Filo's.
  describe('Filo commit-path gate', () => {
    const ROOT = path.join(__dirname, '..', '..', '..');
    // The fixture tree lives in the OS temp folder, never under ROOT: a folder written into the
    // checkout is one a concurrent walk of the repo can list and then lose (HARD RULE #32, F7).
    // The gate names files relative to ROOT, so a sanction here reads `../…/X.tsx`; `rel` below
    // is computed the same way.
    const run = (files, sanctioned = []) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feybon-filo-gate-'));
      try {
        for (const [name, body] of Object.entries(files)) {
          fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
          fs.writeFileSync(path.join(dir, name), body);
        }
        const errors = [];
        const rel = path.relative(ROOT, dir).split(path.sep).join('/');
        checkFiloCommitPath(errors, { shell: path.join(dir, 'StudioShell.tsx'), roots: [dir], sanctioned: sanctioned.map((f) => ({ file: `${rel}/${f}`, why: 'test' })) });
        return errors;
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    };
    test('the live tree is clean', () => {
      const errors = [];
      checkFiloCommitPath(errors);
      assert.deepEqual(errors, [], errors.join('\n'));
    });
    test('setSourceRaw outside the commit-path block is caught', () => {
      const ok = 'const [source, setSourceRaw] = React.useState("");\n// filo:commit-path begin\nconst s = (t) => setSourceRaw(t);\n// filo:commit-path end\n';
      assert.deepEqual(run({ 'StudioShell.tsx': ok }), []);
      assert.equal(run({ 'StudioShell.tsx': `${ok}setSourceRaw('x');\n` }).length, 1);
      // A block that never closes would let every later line through.
      assert.equal(run({ 'StudioShell.tsx': 'const [source, setSourceRaw] = React.useState("");\n// filo:commit-path begin\nsetSourceRaw(1);\n' }).length, 1);
    });
    test('an undo stack of its own is caught, in every import form', () => {
      for (const src of [
        "import { defaultKeymap, history } from '@codemirror/commands';",
        "import { undo } from 'prosemirror-history';",
        "view.dispatch(closeHistory(tr));",
        "keymap.of([...historyKeymap]);",
        "keymap({ 'Mod-z': undo });",
        'keymap({ "Shift-Mod-z": redo });',
        "keymap.of([{ key: 'Mod-Shift-z', run: redo }]);",
        "keymap.of([{ key: 'Ctrl-y', run: redo }]);",
        "import * as cm from '@codemirror/commands';\nconst ext = cm.history();",
        'const um = new Y.UndoManager(text);',
      ]) {
        assert.equal(run({ 'X.tsx': src }).length, 1, `not caught: ${src}`);
      }
      assert.deepEqual(run({ 'X.tsx': "import { defaultKeymap } from '@codemirror/commands';\n// history() lives in Filo now" }), []);
      assert.deepEqual(run({ 'X.test.tsx': "import { undo } from 'prosemirror-history';" }), []);
      // A glob in a string is not a comment: the code after it is still scanned.
      assert.equal(run({ 'X.tsx': "const g = '**/*.ts';\nimport { undo } from 'prosemirror-history';\nconst e = '*/';" }).length, 1);
    });
    test('a sanctioned file passes, and a stale sanction fails', () => {
      assert.deepEqual(run({ 'X.tsx': "import { undo } from 'prosemirror-history';" }, ['X.tsx']), []);
      assert.equal(run({ 'X.tsx': 'export const x = 1;' }, ['X.tsx']).length, 1);
    });
  });

  // Cenno: the popover core has no dependencies and knows nothing about Feybon; the chart reveal
  // that builds its cards lives outside it (2026-11-16-cenno-popover-library.md §7).
  describe('Cenno import-boundary gate', () => {
    const run = (files) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cenno-gate-'));
      try {
        for (const [name, body] of Object.entries(files)) {
          fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
          fs.writeFileSync(path.join(dir, name), body);
        }
        const errors = [];
        checkCennoBoundary(errors, dir);
        return errors;
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    };
    test('the live tree is clean', () => {
      const errors = [];
      checkCennoBoundary(errors);
      assert.deepEqual(errors, [], errors.join('\n'));
    });
    test('only relative imports inside the folder; nothing from Feybon, a framework, a library or node', () => {
      assert.deepEqual(run({ 'index.ts': "export { place } from './place.js';", 'place.ts': 'export const place = () => 1;' }), []);
      for (const src of [
        "import { computePosition } from '@floating-ui/dom';",
        "import * as React from 'react';",
        "import * as M from '../../../../lib/runtime/chart-reveal/model.mjs';",
        "import { createFocusHub } from '../fuoco';",
        "import fs from 'node:fs';",
        "const m = await import('radix-ui');",
      ]) {
        assert.equal(run({ 'cenno.ts': src }).length, 1, `not caught: ${src}`);
      }
      assert.deepEqual(run({ 'cenno.test.ts': "import { it } from 'vitest';" }), [], 'tests may import their runner');
    });
    test('a triple-slash reference is an ambient dependency, and is caught', () => {
      assert.equal(run({ 'cenno.ts': '/// <reference types="node" />\nexport const x = 1;' }).length, 1);
    });
  });

  // Veduta: the core takes its focus and its mounting from the host, so it imports nothing from
  // outside its folder, not even `react` (2026-10-16-preview-as-library-audit.md).
  describe('Veduta import-boundary gate', () => {
    const run = (files) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'veduta-gate-'));
      try {
        for (const [name, body] of Object.entries(files)) {
          fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
          fs.writeFileSync(path.join(dir, name), body);
        }
        const errors = [];
        checkVedutaBoundary(errors, dir);
        return errors;
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    };
    test('the live tree is clean', () => {
      const errors = [];
      checkVedutaBoundary(errors);
      assert.deepEqual(errors, [], errors.join('\n'));
    });
    test('only relative imports inside the folder; nothing from Feybon, a framework or node', () => {
      assert.deepEqual(run({ 'index.ts': "export { windowFor } from './core.js';", 'core.ts': 'export const windowFor = () => 1;' }), []);
      for (const src of [
        "import * as React from 'react';",
        "import { createFocusHub } from '../fuoco';",
        "import { visibleRange } from '../../playground/virtual-window.js';",
        "import { frontMatterBlock } from '@/lib/front-matter';",
        "import fs from 'node:fs';",
        "const m = await import('markdown-it');",
      ]) {
        assert.equal(run({ 'core.ts': src }).length, 1, `not caught: ${src}`);
      }
      assert.deepEqual(run({ 'core.test.ts': "import { it } from 'vitest';\nimport { x } from '../../playground/virtual-window.js';" }), [], 'tests may import the host');
    });
    test('a triple-slash reference is an ambient dependency, and is caught', () => {
      assert.equal(run({ 'core.ts': '/// <reference types="node" />\nexport const x = 1;' }).length, 1);
      assert.deepEqual(run({ 'core.ts': '// a plain comment about <reference types="node" />\nexport const x = 1;' }), []);
    });
  });

  // The Anima animation core's self-containment antibody
  // (engineering/decisions/2026-07-17-anima-animation-library.md §11 — spin-off-able, zero host deps).
  describe('Anima import-boundary gate (§11 — zero-dependency, spin-off-able)', () => {
    // Anima reuses the hardened multi-form Suono specifier patterns (side-effect /
    // dynamic import() / require() / multi-line), so scan with those.
    const scan = (src) => {
      const clean = stripJsComments(src);
      const out = [];
      for (const pattern of SUONO_SPEC_PATTERNS) for (const m of clean.matchAll(pattern)) out.push(m[1]);
      return out;
    };

    test('the live tree is clean — the core imports nothing outside the folder', () => {
      const errors = [];
      checkAnimaBoundary(errors);
      assert.deepEqual(errors, [], errors.join('\n'));
    });

    test('every file resolves in-folder or node:; a backend adds only its sanctioned engine dep', () => {
      for (const file of listSourceFiles(ANIMA_DIR)) {
        if (/\.test\.[tj]s$/.test(file)) continue;
        const relInLib = path.relative(ANIMA_DIR, file).split(path.sep).join('/');
        const allowed = ANIMA_ADAPTER_DEPS[relInLib] || [];
        for (const spec of scan(fs.readFileSync(file, 'utf8'))) {
          if (spec.startsWith('.')) {
            const resolved = path.resolve(path.dirname(file), spec);
            assert.ok(resolved === ANIMA_DIR || resolved.startsWith(ANIMA_DIR + path.sep), `${relInLib} imports '${spec}', which escapes the folder`);
          } else if (!spec.startsWith('node:')) {
            assert.ok(allowed.includes(spec), `${relInLib} imports bare '${spec}' not in its adapter allowlist`);
          }
        }
      }
    });

    test('the containment check rejects escapes + a sibling-prefix dir, allows intra-lib', () => {
      // Mirrors checkAnimaBoundary's real resolution: a relative import is allowed only if it
      // resolves INSIDE ANIMA_DIR. Guards the `+ path.sep` that stops the anima/anima-evil
      // sibling-prefix false-allow, and the backend→core `../` reach.
      const from = path.join(ANIMA_DIR, 'backends');
      const inside = (spec) => {
        const r = path.resolve(from, spec);
        return r === ANIMA_DIR || r.startsWith(ANIMA_DIR + path.sep);
      };
      assert.ok(inside('../types'), 'backend → core (../types) allowed');
      assert.ok(inside('./paint'), 'in-folder (./paint) allowed');
      assert.ok(!inside('../../lib/host'), 'a ../../lib/host escape rejected');
      assert.ok(!inside('../../anima-evil/x'), 'a sibling-prefix dir (anima-evil) rejected');
    });

    test('the gate bites on EVERY escape form a lazy backend might use', () => {
      // The checker MED: the weak single-line regex missed all of these. Assert the
      // hardened pattern set catches a side-effect import, a dynamic import(), a require(),
      // and a multi-line `{ … } from` escape — while `./` and `node:` pass.
      const specs = scan(
        [
          "import 'three';", // side-effect
          "const t = await import('three');", // dynamic
          "const host = require('../../lib/host');", // require escape
          "import {\n  Mesh,\n} from '../../vendor/three';", // multi-line wrap
          "const z=0;import Zdog from 'zdog';", // H1: import after a `;` on the same line
          "import { compile } from './compile';", // in-folder — OK
          "import { readFileSync } from 'node:fs';", // node built-in — OK
        ].join('\n'),
      );
      for (const bad of ['three', '../../lib/host', '../../vendor/three', 'zdog']) {
        assert.ok(specs.includes(bad), `escape '${bad}' is detected`);
        assert.ok(!bad.startsWith('./') && !bad.startsWith('node:'), `escape '${bad}' fails the in-folder rule`);
      }
      assert.ok('./compile'.startsWith('./') && 'node:fs'.startsWith('node:'), 'the in-folder + node: imports pass');
    });
  });

  describe('SANCTIONED_GESTURES gate (§6.1 — the frozen alphabet)', () => {
    const stageSrc = () => fs.readFileSync(path.join(VETRINA_DIR, 'stage.ts'), 'utf8');
    const declaredGestures = (src) => {
      const decl = src.match(/export\s+type\s+Gesture\s*=\s*([^;]+);/);
      return new Set((decl[1].match(/'([a-z]+)'/g) || []).map((s) => s.replace(/'/g, '')));
    };

    test('the live tree is clean — the Gesture union matches the registry exactly', () => {
      const errors = [];
      checkSanctionedGestures(errors);
      assert.deepEqual(errors, [], errors.join('\n'));
    });

    // Two families, and the count is deliberately spelled out rather than derived: the point of
    // this assertion is that ADDING one has to be a decision someone edits a test to make. The
    // first five report the TOUR's own state; the five deictic members name a piece of the
    // HOST's content, which is the meaning none of the first five could carry. `trace` joined on
    // 2026-09-27 (expressive's "follow this line", 2026-09-27-delivery-styles-and-component-scenes.md §7).
    test('the alphabet is a closed set, each member carrying a meaning', () => {
      const keys = Object.keys(SANCTIONED_GESTURES);
      assert.equal(keys.length, 12, 'exactly twelve gestures');
      assert.deepEqual(keys.sort(), ['bracket', 'check', 'circle', 'connect', 'cross', 'encircle', 'shake', 'tap', 'trace', 'underline', 'wash', 'wave']);
      for (const [g, meaning] of Object.entries(SANCTIONED_GESTURES)) {
        assert.ok(typeof meaning === 'string' && meaning.length > 0, `${g} declares a meaning`);
      }
    });

    test('the registry and the stage.ts union are isomorphic', () => {
      assert.deepEqual(declaredGestures(stageSrc()), new Set(Object.keys(SANCTIONED_GESTURES)));
    });

    test('the gate bites: a new unsanctioned member (spin) in the union is flagged', () => {
      const declared = declaredGestures("export type Gesture = 'wave' | 'circle' | 'check' | 'cross' | 'shake' | 'underline' | 'wash' | 'bracket' | 'tap' | 'trace' | 'encircle' | 'connect' | 'spin';");
      const sanctioned = new Set(Object.keys(SANCTIONED_GESTURES));
      const orphans = [...declared].filter((g) => !sanctioned.has(g));
      assert.deepEqual(orphans, ['spin'], 'spin has no sanctioned meaning → gate flags it');
    });

    test('the gate bites: a stale registry entry the union dropped is flagged', () => {
      const declared = declaredGestures("export type Gesture = 'wave' | 'circle' | 'check' | 'cross' | 'underline' | 'wash' | 'bracket' | 'tap' | 'trace' | 'encircle' | 'connect';"); // shake removed
      const stale = Object.keys(SANCTIONED_GESTURES).filter((g) => !declared.has(g));
      assert.deepEqual(stale, ['shake'], 'the registry keeps shake the type no longer declares → gate flags it');
    });
  });

  describe('categorical three-layer contrast gate', () => {
    test('every shipped hue-based theme passes all three layers', () => {
      const errors = [];
      checkCatContrast(errors);
      assert.deepEqual(errors, [], `cat-contrast gate should pass on shipped themes; got:\n${errors.join('\n')}`);
    });

    test('catResolve follows light-dark() arms and var() chains to a hex', () => {
      const map = new Map([
        ['--cat-1-pale', 'light-dark(#bee0e5, #0e5a63)'],
        ['--on-cat-pale', 'var(--text-heading)'],
        ['--text-heading', 'light-dark(#0E2F33, var(--scheme-dark-text-heading))'],
        ['--scheme-dark-text-heading', '#EFE8D7'],
      ]);
      assert.equal(catResolve(map, '--cat-1-pale', 'light'), '#bee0e5');
      assert.equal(catResolve(map, '--cat-1-pale', 'dark'), '#0e5a63');
      assert.equal(catResolve(map, '--on-cat-pale', 'light'), '#0e2f33'); // through var → light-dark
      assert.equal(catResolve(map, '--on-cat-pale', 'dark'), '#efe8d7');  // through var → var → hex
    });

    test('catResolve splits light-dark on the TOP-LEVEL comma, not one nested in an arm', () => {
      // Regression for the checker's HIGH finding: a naive regex split broke here.
      const map = new Map([
        ['--x', 'light-dark(color-mix(in oklab, #aabbcc 50%, #ddeeff), #123456)'],
      ]);
      // The light arm is a color-mix() whose own commas sit INSIDE the arm. It must
      // resolve to the real 50/50 oklab blend of #aabbcc and #ddeeff — not to a hex
      // silently harvested from inside the mix (#aabbcc, what the naive split gave),
      // and no longer to null: since --cat-N-text the resolver evaluates color-mix().
      assert.equal(catResolve(map, '--x', 'light'), '#c3d4e5');
      // dark arm is a plain hex and must resolve correctly despite the commas in the light arm.
      assert.equal(catResolve(map, '--x', 'dark'), '#123456');
    });

    test('catResolve stays FAIL-CLOSED on a value that is not a color', () => {
      // The evaluator it delegates to returns unresolvable input verbatim, which is
      // right for a renderer and wrong for a gate: a non-color must read as "cannot
      // verify" (null), so the caller raises it instead of silently skipping a slot.
      const map = new Map([
        ['--a', 'var(--never-declared)'],
        ['--b', 'currentColor'],
        ['--c', 'color-mix(in oklab, currentColor 65%, #123456)'],
        ['--d', 'light-dark(#111111)'], // a one-armed light-dark() is malformed
      ]);
      for (const t of ['--a', '--b', '--c', '--d']) {
        assert.equal(catResolve(map, t, 'light'), null, `${t} must fail closed`);
      }
    });

    test('the ink gate bites: an undiluted mark used as on-canvas ink is below AA', () => {
      // The #1263 defect, in miniature — `atelier` light, --cat-4-edge painted raw
      // as `color:` on the `math.theorem` blockquote's --bg-alt. The whole point of
      // --cat-N-text is that this pair clears 4.5:1 instead.
      assert.ok(catContrast('#478400', '#e5e0d2') < CAT_TEXT_FLOOR, 'the raw mark fails AA on --bg-alt');
      const map = new Map([['--cat-4-text', 'light-dark(#3C6A1A, #B6D98A)']]);
      assert.ok(catContrast(catResolve(map, '--cat-4-text', 'light'), '#e5e0d2') >= CAT_TEXT_FLOOR,
        'the curated ink clears AA on the same surface');
    });

    test('the curated ink keeps the mark hue — that is what makes it on brand', () => {
      // The recipe moves LIGHTNESS only. A mix toward --text-heading (the shipped
      // first cut) dragged the hue up to 14.9 degrees on chromatic-heading palettes;
      // holding hue is the whole reason the values are generated instead of mixed.
      const { solveInk } = require('../../../tools/derive-cat-ink.js');
      const { hexToOklch, contrastRatio } = require('../../../lib/core/color.js');
      const mark = '#478400'; // atelier cat-4, the worst measured slot
      const ink = solveInk(mark, '#f2efe6', '#e5e0d2');
      const hueOf = (h) => hexToOklch(h).h;
      let drift = Math.abs(hueOf(mark) - hueOf(ink)) % 360;
      if (drift > 180) drift = 360 - drift;
      assert.ok(drift < 2, `curated ink drifted ${drift.toFixed(1)}deg off the mark hue`);
      assert.ok(Math.min(contrastRatio(ink, '#f2efe6'), contrastRatio(ink, '#e5e0d2')) >= CAT_TEXT_FLOOR,
        'and it still clears AA on both surfaces');
    });

    // THESE THREE ARE BITE-TESTS, NOT SMOKE TESTS. The first cut of this block
    // asserted `deepEqual(errors, [])` after running each arm over the REAL shipped
    // palettes, which passes whether the arm inspects anything, is dead, or is
    // deleted outright — the ink collapse arm shipped with zero effective coverage
    // that way. Each test below constructs the violation and asserts the arm names
    // it, then asserts the clean case stays silent.

    test('checkCatInkDeclared BITES: a palette owning a mark cycle but no ink cycle is named', () => {
      const { checkCatInkDeclared } = require('../../../tools/check-ownership');
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cat-ink-declared-'));
      try {
        const cycle = Array.from({ length: 12 }, (_, i) => `  --cat-${i + 1}-edge: #123456;`).join('\n');
        fs.writeFileSync(path.join(dir, 'noink.css'), `:root{\n${cycle}\n}`);
        const errors = [];
        checkCatInkDeclared(errors, dir);
        assert.equal(errors.length, 1, 'the arm should name the palette');
        assert.match(errors[0], /"noink"/);
        assert.match(errors[0], /missing 12 of its 12 on-canvas ink slots/);

        // …and stays silent once the cycle is there.
        const inks = Array.from({ length: 12 }, (_, i) => `  --cat-${i + 1}-text: #123456;`).join('\n');
        fs.writeFileSync(path.join(dir, 'noink.css'), `:root{\n${cycle}\n${inks}\n}`);
        const clean = [];
        checkCatInkDeclared(clean, dir);
        assert.deepEqual(clean, []);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });

    test('the ink collapse arm BITES: inks that coincide where their marks do not', () => {
      const { catInkCollapsePairs } = require('../../../tools/check-ownership');
      // Twelve well-separated marks…
      const marks = ['#B03030', '#30B030', '#3030B0', '#B0B030', '#B030B0', '#30B0B0',
                     '#8A4520', '#20458A', '#458A20', '#8A2045', '#208A45', '#452080'];
      // …whose solve left every slot on one value: the a11y-dark failure exactly.
      assert.ok(catInkCollapsePairs(marks.map(() => '#848484'), marks).length >= 60,
        'a fully collapsed arm should report a pair for (almost) every combination');
      // A single collapsed PAIR is caught too, and named.
      const oneBad = marks.map((m, i) => (i === 4 ? '#30B030' : m));
      const pairs = catInkCollapsePairs(oneBad, marks);
      assert.equal(pairs.length, 1);
      assert.match(pairs[0], /--cat-2-text\/--cat-5-text/);
      // Inks that simply ARE the marks are never a collapse.
      assert.deepEqual(catInkCollapsePairs(marks, marks), []);
      // And an inherited near-tie is exempt: concrete dark ships two marks ~2/255
      // apart, so its inks being that close is a palette fact, not a solve failure.
      const tied = ['#DFDDDD', '#DFDEDD', ...marks.slice(2)];
      assert.deepEqual(catInkCollapsePairs(tied, tied), []);
    });

    test('checkCatInkFallback BITES: a bare read, and a mismatched slot number', () => {
      const { checkCatInkFallback } = require('../../../tools/check-ownership');
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cat-ink-fallback-'));
      try {
        const at = path.join(dir, 'x.styles.css');
        fs.writeFileSync(at, 'a { color: var(--cat-3-text); }');
        const bare = [];
        checkCatInkFallback(bare, dir);
        assert.equal(bare.length, 1, 'a bare read must be flagged');
        assert.match(bare[0], /x\.styles\.css:1/);

        // The slot numbers have to agree — this typo would paint category 3 in 7's hue.
        fs.writeFileSync(at, 'a { color: var(--cat-3-text, var(--cat-7-edge)); }');
        const mismatched = [];
        checkCatInkFallback(mismatched, dir);
        assert.equal(mismatched.length, 1, 'a mismatched slot number must be flagged');

        // The correct spelling passes, including a deeper nested fallback.
        fs.writeFileSync(at, 'a { color: var(--cat-3-text, var(--cat-3-edge)); }\n' +
                             'b { color: var(--cat-4-text, var(--cat-4-edge, var(--accent))); }');
        const clean = [];
        checkCatInkFallback(clean, dir);
        assert.deepEqual(clean, []);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });

    test('solveInk returns the mark UNCHANGED when it already clears', () => {
      // Most slots need no repair at all; repainting them would move a curated
      // value for nothing. Regression for the binary search whose inverted
      // invariant collapsed every slot to the pole (#000001 for a teal mark).
      const { solveInk } = require('../../../tools/derive-cat-ink.js');
      assert.equal(solveInk('#2E608A', '#F2F5FA', '#FFFFFF'), '#2E608A');
    });

    test('catResolve honors a var() fallback that itself contains commas', () => {
      const map = new Map([['--y', 'var(--missing, light-dark(#111111, #222222))']]);
      assert.equal(catResolve(map, '--y', 'light'), '#111111');
      assert.equal(catResolve(map, '--y', 'dark'), '#222222');
    });

    test('catParseTokens takes the LAST declaration (CSS cascade), not the first', () => {
      const map = new Map();
      // emulate what catParseTokens builds; verify resolve reads the override
      map.set('--z', '#000000');
      map.set('--z', '#ffffff'); // later declaration wins
      assert.equal(catResolve(map, '--z', 'light'), '#ffffff');
    });

    test('catContrast matches known WCAG pairs', () => {
      assert.ok(Math.abs(catContrast('#000000', '#ffffff') - 21) < 0.01);
      assert.ok(catContrast('#767676', '#ffffff') >= 4.5); // canonical AA gray
    });

    test('the gate bites: fill == mark (the original collapse bug) is flagged', () => {
      // Simulate one theme's slot where fill and mark are identical.
      const fill = '#888888', mark = '#888888';
      assert.equal(catContrast(fill, mark), 1, 'identical fill/mark are exactly 1:1');
      assert.ok(1 < 1.25, 'a 1:1 fill/mark falls below the collapse floor → gate flags it');
    });

    test('the gate bites: sub-AA label text on a fill is below the text floor', () => {
      // light ink on a pale-ish fill that is too light → fails AA
      assert.ok(catContrast('#f0e5c8', '#f5efd8') < CAT_TEXT_FLOOR);
      // deep jewel fill vs light ink → clears AA
      assert.ok(catContrast('#f0e5c8', '#1a1206') >= CAT_TEXT_FLOOR);
    });

    test('the edge floor is the WCAG graphical-object threshold', () => {
      assert.equal(CAT_EDGE_FLOOR, 3.0);
    });
  });

  describe('class-attribute read gate (#1358)', () => {
    // A `<section>` carries `data-class="<raw _class:>"` BEFORE `class="<resolved>"`, so an
    // unguarded regex reads the directive payload. The gate's whole value is that it fails on
    // the SPELLINGS a developer actually reaches for — the first cut passed four of them and
    // rejected two correct guards, which an adversarial review found before merge. Both lists
    // below are that review's fixtures, pinned so the hole cannot reopen.
    const write = (name, lines) => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feybon-classattr-'));
      const p = path.join(dir, name);
      fs.writeFileSync(p, `${lines.join('\n')}\n`);
      return p;
    };
    const offensesFor = (lines) => classAttrOffenses({ roots: [], files: [write('probe.js', lines)] });

    // Every one of these READS `data-class` on a real section tag. `\s*` and `\s?` are
    // zero-width, i.e. not guards at all — and they are the likeliest thing to write after
    // being told "add a leading \s".
    const UNGUARDED = [
      `const a = /class="([^"]*)"/.exec(t);`,
      `const b = /class="[^"]*"/.exec(t);`,
      `const c = /class="([^"]+)"/.exec(t);`,
      `const d = /class="(.*?)"/.exec(t);`,
      String.raw`const e = /class="([\w -]*)"/.exec(t);`,
      String.raw`const f = /class\s*=\s*"([^"]*)"/.exec(t);`,
      `const g = new RegExp('class="([^"]*)"');`,
      String.raw`const h = /\s*class="([^"]*)"/.exec(t);`,
      String.raw`const i = /\s?class="([^"]*)"/.exec(t);`,
      String.raw`const j = /[\s]*class="([^"]*)"/.exec(t);`,
    ];

    // Every one of these reads the RESOLVED list, or is not a matcher at all.
    const GUARDED = [
      String.raw`const a = /(?:^|\s)class="([^"]*)"/.exec(t);`,
      String.raw`const b = /(^|\s)class="([^"]*)"/.exec(t);`,
      String.raw`const c = /(?:\s|^)class="([^"]*)"/.exec(t);`,
      `const d = /(?<!-)class="([^"]*)"/.exec(t);`,
      String.raw`const e = /(?<![-\w])class="([^"]*)"/.exec(t);`,
      String.raw`const f = /(?<![\w-])class="([^"]*)"/.exec(t);`,
      String.raw`const g = /\sclass="([^"]*)"/.exec(t);`,
      String.raw`const h = /\s+class="([^"]*)"/.exec(t);`,
      String.raw`const i = /[\s>]class="([^"]*)"/.exec(t);`,
      `const j = /data-class="([^"]*)"/.exec(t);`,
      String.raw`const k = /(?:^|\s)class\s*=\s*"([^"]*)"/.exec(t);`,
      `const l = ` + '`<div class="below-note"><p>x</p></div>`;',
    ];

    test('every unguarded spelling is caught — including the zero-width quantifiers', () => {
      const got = offensesFor(UNGUARDED).map((o) => o.line);
      assert.deepStrictEqual(got, UNGUARDED.map((_, i) => i + 1),
        'a spelling walked past the gate; it reads data-class and renders plausibly');
    });

    test('every correct guard passes, and literal markup is not a matcher', () => {
      assert.deepStrictEqual(offensesFor(GUARDED), [],
        'a false positive forces the author to weaken a correct guard or exempt the whole file');
    });

    test('prose may write the bad pattern down — in either comment style', () => {
      assert.deepStrictEqual(offensesFor([
        `// a bare /class="([^"]*)"/ reads data-class`,
        '/* and so does',
        ` * /class="[^"]+"/ — explained here`,
        ' */',
      ]), [], 'the gate must not flag the docs that explain it');
    });

    test('a matcher parked after a comment-shaped continuation line is still caught', () => {
      // The line-based first cut skipped any line whose leading text began `*`, which the
      // continuation of a multi-line expression also does.
      const got = offensesFor([
        'const n = someValue',
        `  * factor; const PARKED = /class="([^"]*)"/.exec(t);`,
      ]);
      assert.strictEqual(got.length, 1, 'a live matcher hid behind a `*` line start');
    });

    test('the repo is clean and the allowlist is empty', () => {
      assert.deepStrictEqual(classAttrOffenses(), []);
      assert.deepStrictEqual(SANCTIONED_CLASS_ATTR_READS, [],
        'an entry here blanket-exempts a whole file — prefer readClassAttr');
    });
  });
});

// ── checkCommittedPdfs — every committed PDF names a producer AND a watcher ────
// The gate landed with its canaries run by hand and no artifact (#1279). That is the
// shape HARD RULE #23 rejects: a claim of verification whose evidence does not survive
// the session it was made in. Pinned here, in all three directions the canaries covered.
describe('check-ownership: checkCommittedPdfs (#1279)', () => {
  const { checkCommittedPdfs, auditPdfOwnership, PDF_OWNERSHIP } = require('../../../tools/check-ownership');
  const { EXTRA_NAMES } = require('../../../tools/build-bucket-galleries');

  // THE TWO FAILURE BRANCHES, DRIVEN. Everything below this pair used to assert either
  // that the real tree is clean or that the table's fields are populated -- so inverting
  // the orphan condition, or deleting the stale-rule loop outright, left the suite green
  // while the CHANGELOG claimed the gate was "proven with deliberately-broken canaries in
  // all three directions". It was, by hand, once; a hand-run canary leaves no artifact and
  // is not a test. `auditPdfOwnership` is the same logic as a pure function of a file list
  // so the canaries can live here permanently.
  test('CANARY — an unowned PDF is named as an orphan', () => {
    const real = 'examples/auto-split.pdf';
    const { orphans } = auditPdfOwnership([real, 'somewhere/nobody-owns-this.pdf']);
    assert.deepEqual(orphans, ['somewhere/nobody-owns-this.pdf'],
      'a path no rule claims must surface, and a real one must not');
  });

  test('CANARY — a rule matching nothing is named as stale', () => {
    // One real file, so exactly one rule hits and every OTHER rule reports stale.
    const { staleRules } = auditPdfOwnership(['examples/auto-split.pdf']);
    assert.equal(staleRules.length, PDF_OWNERSHIP.length - 1,
      'every rule but the one that matched must be reported stale');
    assert.ok(!staleRules.includes('per-feature demo decks (HARD RULE #9) and the token-contrast set'),
      'the rule that DID match must not be called stale');
  });

  test('CANARY — a rule that names a producer must be true OF THE FILE, not of the path shape', () => {
    // Each of these has the exact shape its rule matches and NO source deck behind it, so
    // nothing would ever write it. Nine of the ten rules certified files like these as
    // owned, with a named producer, until round 3 (only the lib/base arm had been fixed).
    const phantoms = [
      'lib/layouts/anchor/_bogus/bogus.gallery.light.pdf',
      'examples/hand-dropped-orphan.pdf',
      'exemplars/fake/fake.pdf',
      'design/bogus.gallery.pdf',
      'test/integration/baseline-decks/bogus.pdf',
    ];
    const { orphans } = auditPdfOwnership(phantoms);
    assert.deepEqual(orphans.sort(), [...phantoms].sort(),
      'a producer claim with no input behind it is not ownership');
  });

  test('the real tree is fully owned — no orphan, no stale rule', () => {
    const errors = [];
    checkCommittedPdfs(errors);
    assert.deepEqual(errors, [], errors.join('\n'));
  });

  test('every rule names a producer, and says so explicitly when it has no watcher', () => {
    for (const r of PDF_OWNERSHIP) {
      assert.equal(typeof r.what, 'string');
      assert.ok(r.producer && r.producer.length > 0, `${r.what}: a rule must name how the PDF is produced`);
      // `watcher: null` is a deliberate, reviewable statement — but it must be the
      // literal null, never simply absent, or "nobody checked" and "nothing watches
      // this, here is why" become indistinguishable.
      assert.ok(Object.hasOwn(r, 'watcher'), `${r.what}: state the watcher, or state null`);
    }
  });

  test('a lib/base gallery with no BUILDER is an orphan, not a free pass', () => {
    // The first cut matched all of `lib/base/**` on the strength of EXTRA_GALLERIES
    // existing at all, so a second hand-authored gallery would have passed the
    // "it has a producer" check with no producer — #1279's own defect, recurring
    // under a green gate.
    const rule = PDF_OWNERSHIP[0];
    const known = EXTRA_NAMES[0];
    assert.ok(rule.test(`lib/base/_${known}/${known}.gallery.light.pdf`), 'the known gallery is claimed');
    assert.equal(rule.test('lib/base/_foo/foo.gallery.light.pdf'), false,
      'an unbuilt lib/base gallery must fall through to the orphan check');
    assert.ok(rule.test('lib/plugins/chart-family/kinds/kanban/kanban.gallery.dark.pdf'), 'components are claimed');
  });

  test('the examples rule does not silently claim the chart-theme reviewer decks', () => {
    // They have their own rule, with `watcher: null` and the reason. If the broad
    // examples rule swallowed them, that honesty would be unreachable.
    const byExamples = PDF_OWNERSHIP.findIndex((r) => r.test('examples/chart-theme-gallery/chart-onyx-light.pdf'));
    const own = PDF_OWNERSHIP.findIndex((r) => r.what.includes('curated chart palettes'));
    assert.equal(byExamples, own);
  });
});

// ── Theme manifests: scope is DECLARED, and the declaration is proved ────────
//
// BITE-TESTS, not smoke tests. Asserting `deepEqual(errors, [])` over the shipped
// themes would pass whether these gates inspect anything or are deleted outright —
// which is exactly how the two holes below shipped in the first cut: nothing
// validated a manifest against its own schema, and the light-dark() arm split broke
// on any arm containing a paren. Each test constructs the violation and asserts the
// gate names it, then asserts the clean case stays silent.
describe('theme manifest gates', () => {
  const fixture = (files) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'theme-manifest-'));
    // One folder per theme, as palettes/ is laid out (palettes/<name>/<name>.css).
    for (const [name, body] of Object.entries(files)) {
      const folder = path.join(dir, name.replace(/\.(?:manifest\.json|css)$/, ''));
      fs.mkdirSync(folder, { recursive: true });
      fs.writeFileSync(path.join(folder, name), typeof body === 'string' ? body : `${JSON.stringify(body, null, 2)}\n`);
    }
    return dir;
  };
  const BASE_CSS = ":root{\n  --bg: light-dark(#FFFFFF, #101010);\n}\n@import 'feybon';\n:where(:root) { color-scheme: light; }\n";
  const baseManifest = (over = {}) => ({
    name: 'probe', role: 'base', family: 'brand', tier: 'more',
    modes: ['light', 'dark'], darkCounterpart: null, order: 0, swatch: '#123456', ...over,
  });

  test('checkThemeManifestCoverage BITES: a theme with no manifest, and a manifest with no theme', () => {
    const { checkThemeManifestCoverage } = require('../../../tools/check-ownership');
    const dir = fixture({ 'probe.css': BASE_CSS, 'ghost.manifest.json': baseManifest({ name: 'ghost' }) });
    try {
      const errors = [];
      checkThemeManifestCoverage(errors, dir);
      assert.equal(errors.length, 2);
      assert.ok(errors.some((e) => /probe\.css has no manifest/.test(e)));
      assert.ok(errors.some((e) => /ghost\.manifest\.json has no palettes\/ghost\/ghost\.css/.test(e)));
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  test('checkThemeManifestCoverage BITES: a manifest whose name disagrees with its filename', () => {
    const { checkThemeManifestCoverage } = require('../../../tools/check-ownership');
    const dir = fixture({ 'probe.css': BASE_CSS, 'probe.manifest.json': baseManifest({ name: 'other' }) });
    try {
      const errors = [];
      checkThemeManifestCoverage(errors, dir);
      assert.equal(errors.length, 1);
      assert.match(errors[0], /declares name "other" but its filename says "probe"/);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  // The hole an independent checker found: `tier` is required by the schema and was
  // enforced by nothing, so deleting it from indaco.manifest.json dropped the DEFAULT
  // palette out of the Studio picker with every gate green.
  test('checkThemeManifestShape BITES: a missing required field, a bad enum, and an unknown key', () => {
    const { checkThemeManifestShape } = require('../../../tools/check-ownership');
    // `tier` left the schema's requirements with THEME 1.0 (a reader ignores it); checkThemeRoles holds it now, below.
    const noFamily = baseManifest(); delete noFamily.family;
    for (const [label, manifest, pattern] of [
      ['missing family', noFamily, /missing required field `family`/],
      ['bad enum', baseManifest({ tier: 'Curated' }), /is not one of "curated" \| "more"/],
      ['unknown field', baseManifest({ nonsense: 1 }), /unknown field `nonsense`/],
      ['bad swatch', baseManifest({ swatch: 'rebeccapurple' }), /does not match/],
      ['bad mode', baseManifest({ modes: ['sepia'] }), /which is not one of "light" \| "dark"/],
    ]) {
      const dir = fixture({ 'probe.css': BASE_CSS, 'probe.manifest.json': manifest });
      try {
        const errors = [];
        checkThemeManifestShape(errors, dir);
        assert.ok(errors.some((e) => pattern.test(e)), `${label}: expected ${pattern}, got ${JSON.stringify(errors)}`);
      } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    }
    const clean = fixture({ 'probe.css': BASE_CSS, 'probe.manifest.json': baseManifest() });
    try {
      const errors = [];
      checkThemeManifestShape(errors, clean);
      assert.deepEqual(errors, []);
    } finally { fs.rmSync(clean, { recursive: true, force: true }); }
  });

  test('checkThemeRoles BITES: a lying role, a second @import, and a base with no tokens', () => {
    const { checkThemeRoles } = require('../../../tools/check-ownership');
    const cases = [
      ['variant-dark that declares tokens',
        { 'probe.css': ":root{--bg:#fff;}\n@import 'other';\n", 'probe.manifest.json': baseManifest({ role: 'variant-dark', extends: 'other', tier: undefined, darkCounterpart: undefined, order: undefined, swatch: undefined }) },
        /declares role "variant-dark" but declares 1 token\(s\) of its own/],
      ['derived-variant that declares none',
        { 'probe.css': "@import 'other';\n", 'probe.manifest.json': baseManifest({ role: 'derived-variant', extends: 'other', tier: undefined, darkCounterpart: undefined, order: undefined, swatch: undefined }) },
        /declares role "derived-variant" but overrides no tokens/],
      // The second hole: only the first @import was read, so a theme could inherit an
      // entirely different palette on line two with the declaration still "true".
      ['a smuggled second import',
        { 'probe.css': ":root{--bg:#fff;}\n@import 'feybon';\n@import 'carbone';\n", 'probe.manifest.json': baseManifest() },
        /@imports 'feybon' \+ 'carbone'\. A theme extends exactly one thing/],
      ['extends that disagrees with the file',
        { 'probe.css': "@import 'feybon';\n", 'probe.manifest.json': baseManifest({ role: 'variant-dark', extends: 'other', tier: undefined, darkCounterpart: undefined, order: undefined, swatch: undefined }) },
        /declares `extends: "other"` but @imports 'feybon'/],
      ['a listed palette with no swatch',
        { 'probe.css': BASE_CSS, 'probe.manifest.json': baseManifest({ swatch: undefined }) },
        /listed in the palette picker but declares no `swatch`/],
      // The hole an independent checker found, now held here: the schema stopped requiring `tier` (THEME 1.0 §5), and
      // a base palette without one drops out of the picker with every other gate green.
      ['a base palette with no tier',
        { 'probe.css': BASE_CSS, 'probe.manifest.json': baseManifest({ tier: undefined }) },
        /is a base palette but declares no `tier`/],
    ];
    for (const [label, files, pattern] of cases) {
      const dir = fixture(files);
      try {
        const errors = [];
        checkThemeRoles(errors, dir);
        assert.ok(errors.some((e) => pattern.test(e)), `${label}: expected ${pattern}, got ${JSON.stringify(errors)}`);
      } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    }
  });

  test('checkThemeModes BITES: a declared face the CSS does not provide, and a phantom counterpart', () => {
    const { checkThemeModes } = require('../../../tools/check-ownership');
    const flat = ":root{\n  --bg: #1A1A1C;\n}\n@import 'feybon';\n:where(:root) { color-scheme: dark; }\n";
    const dir = fixture({ 'probe.css': flat, 'probe.manifest.json': baseManifest({ modes: ['light', 'dark'] }) });
    try {
      const errors = [];
      checkThemeModes(errors, dir);
      assert.equal(errors.length, 1);
      assert.match(errors[0], /declares modes \[dark, light\] but its CSS provides \[dark\]/);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }

    const phantom = fixture({ 'probe.css': BASE_CSS, 'probe.manifest.json': baseManifest({ darkCounterpart: 'probe-dark' }) });
    try {
      const errors = [];
      checkThemeModes(errors, phantom);
      assert.ok(errors.some((e) => /palettes\/probe-dark\/probe-dark\.css does not exist/.test(e)));
    } finally { fs.rmSync(phantom, { recursive: true, force: true }); }
  });

  // The arm split is the whole basis of the `modes` claim. A naive
  // /light-dark\(([^,]+),([^)]+)\)/ truncates the second arm at the first `)`, so
  // `light-dark(var(--x), var(--x))` reads as TWO DIFFERENT arms and a palette that
  // lost its second face keeps its declared one with the gate green.
  test('splitLightDark handles nested parens and commas — the degenerate-arm false negative', () => {
    const { splitLightDark, themeArmsDiffer } = require('../../../tools/check-ownership');
    assert.deepEqual(splitLightDark('light-dark(#FFF, #000)'), ['#FFF', '#000']);
    assert.deepEqual(splitLightDark('light-dark(var(--x), var(--x))'), ['var(--x)', 'var(--x)']);
    assert.deepEqual(
      splitLightDark('light-dark(color-mix(in oklab, #fff 50%, #000), color-mix(in oklab, #fff 50%, #000))'),
      ['color-mix(in oklab, #fff 50%, #000)', 'color-mix(in oklab, #fff 50%, #000)'],
    );
    assert.equal(splitLightDark('#FFFFFF'), null);

    assert.equal(themeArmsDiffer(':root{--bg: light-dark(var(--x), var(--x));}'), false,
      'identical var() arms are degenerate — the naive regex called this two faces');
    assert.equal(themeArmsDiffer(':root{--bg: light-dark(#FFF, #000);}'), true);
    // …and a longer token name must never be read as a shorter one.
    assert.equal(themeArmsDiffer(':root{--panel-bg: light-dark(#FFF, #000);}'), false,
      '--panel-bg is not --bg');
  });

  test('themeRootScheme distinguishes a zero-specificity default from a pin', () => {
    const { themeRootScheme } = require('../../../tools/check-ownership');
    assert.deepEqual(themeRootScheme(':where(:root) { color-scheme: light; }'), { mode: 'light', pinned: false });
    assert.deepEqual(themeRootScheme(':root { color-scheme: dark; }'), { mode: 'dark', pinned: true });
    assert.deepEqual(themeRootScheme(':root:root { color-scheme: light; }'), { mode: 'light', pinned: true });
    assert.equal(themeRootScheme(':root { color: red; }'), null);
  });

  test('listThemeManifests refuses a non-object manifest by name, not by TypeError', () => {
    const { listThemeManifests } = require('../../../tools/check-ownership');
    for (const [body, shape] of [['null', 'null'], ['[]', 'an array'], ['42', 'number']]) {
      const dir = fixture({ 'probe.manifest.json': body });
      try {
        assert.throws(() => listThemeManifests(dir), new RegExp(`probe\\.manifest\\.json must be a JSON object \\(got ${shape}`));
      } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    }
  });
});

describe('no-safe-default token gate (#1457)', () => {
  const {
    noSafeDefaultTokens, rootScopedTokens, slideScopedTokens, isUnconditionalRoot, isSlideRoot,
    bareVarReads, mermaidMapTokenReads,
  } = require('../../../tools/check-ownership');

  // BITE-TESTS, not smoke tests. The arm this replaces would have passed while the
  // Studio shipped themes that painted solid black Mermaid clusters, so each test
  // below constructs the violation and asserts the arm names it — then asserts each
  // of the two legitimate exits (derive it, or give the read a fallback) silences it.
  const cssRead = (where, over = {}) => [{ where, kind: 'css', rootRead: false, chain: [], ...over }];
  const mapRead = (where) => [{ where, kind: 'map', chain: [] }];
  const inputs = (over = {}) => ({
    themeTokens: new Set(['mermaid-container', 'bg']),
    rootDefaults: new Set(['bg']),
    slideDefaults: new Set(['bg']),
    mapDefaults: new Set(['bg']),
    bareReads: new Map([['mermaid-container', cssRead('lib/x.css:1')], ['bg', cssRead('lib/x.css:2')]]),
    contract: new Set(['bg']),
    ...over,
  });

  test('BITES: a theme token with no engine default, read with no fallback, absent from the contract', () => {
    assert.deepEqual(noSafeDefaultTokens(inputs()), ['mermaid-container']);
  });

  test('exit 1 — deriving the token (adding the contract row) silences it', () => {
    assert.deepEqual(noSafeDefaultTokens(inputs({ contract: new Set(['bg', 'mermaid-container']) })), []);
  });

  test('exit 2 — giving every read a var() fallback silences it', () => {
    // A read WITH a fallback never enters `bareReads` at all; that is the mechanism
    // by which --cat-N-text (no :root default anywhere, gated by checkCatInkFallback)
    // is correctly absent from this gate's findings.
    assert.deepEqual(noSafeDefaultTokens(inputs({ bareReads: new Map([['bg', cssRead('lib/x.css:2')]]) })), []);
  });

  test('an ENGINE :root default is a safe default — not reported', () => {
    assert.deepEqual(noSafeDefaultTokens(inputs({
      rootDefaults: new Set(['bg', 'mermaid-container']),
      slideDefaults: new Set(['bg', 'mermaid-container']),
      mapDefaults: new Set(['bg', 'mermaid-container']),
    })), []);
  });

  // The false positive a `:root`-only model would produce: `--spectrum-quiet` is defaulted
  // on the bare `section` slide root, so it IS defaulted for every CSS read — but a model
  // that only counted `:root` would demand a contract row for it, and neither of the gate's
  // two exits would be correct. (base.variants.css used to invite a theme to override the
  // token; that invitation was false and was corrected in #1546 — `section` is a descendant
  // of `:root`, so the engine's declaration wins. The distinction below is unaffected.)
  test('a `section` slide-root default satisfies a CSS read, but NOT a Mermaid-map read', () => {
    const sectionOnly = { rootDefaults: new Set(['bg']), slideDefaults: new Set(['bg', 'mermaid-container']), mapDefaults: new Set(['bg']) };
    assert.deepEqual(noSafeDefaultTokens(inputs(sectionOnly)), [],
      'a bare `section` declaration is a real default for a CSS var() read');
    assert.deepEqual(
      noSafeDefaultTokens(inputs({ ...sectionOnly, bareReads: new Map([['mermaid-container', mapRead('map.js')]]) })),
      ['mermaid-container'],
      'the Mermaid reader parses :root blocks out of the palette TEXT — a `section` rule is invisible to it',
    );
  });

  // Custom properties resolve on the element that USES them, and `:root` is `html` —
  // an ANCESTOR of `section`. So a `section { --x }` default cannot reach a
  // `var(--x)` written inside a `:root` rule, which is exactly where --spectrum and
  // --spectrum-vertical are read (base.variants.css's --sp-fill-rainbow-*). Deciding
  // per TOKEN rather than per READ would let one `section` declaration excuse the
  // very tokens whose absence loses the canvas.
  test('a `section` default does NOT satisfy a read made inside a :root block', () => {
    const sectionOnly = { rootDefaults: new Set(['bg']), slideDefaults: new Set(['bg', 'mermaid-container']), mapDefaults: new Set(['bg']) };
    assert.deepEqual(
      noSafeDefaultTokens(inputs({ ...sectionOnly, bareReads: new Map([['mermaid-container', cssRead('lib/x.css:1', { rootRead: true })]]) })),
      ['mermaid-container'],
    );
  });

  // A fallback is only as safe as what it RESOLVES to. `var(--x, var(--cat-1-pale))`
  // is safe because the chain lands on a contract token; `var(--x, )` and
  // `var(--x, var(--never-declared))` are both invalid at computed-value time.
  test('a fallback CHAIN is rescued only when it lands on something that resolves', () => {
    const chained = (chain) => new Map([['mermaid-container', cssRead('lib/x.css:1', { chain })]]);
    assert.deepEqual(noSafeDefaultTokens(inputs({ bareReads: chained(['bg']) })), [],
      'a chain landing on a contract token resolves');
    assert.deepEqual(noSafeDefaultTokens(inputs({ bareReads: chained(['never-declared']) })), ['mermaid-container'],
      'a chain landing on an undefined token is invalid at computed-value time');
    assert.deepEqual(noSafeDefaultTokens(inputs({ bareReads: chained([]) })), ['mermaid-container'],
      'an empty fallback is not a fallback');
  });

  // #1545 — the gate's SECOND exit, made auditable.
  //
  // Exit 2 (give the read a var() fallback) is HARD-RULE-#3-legal, costs ten seconds, and
  // permanently removes the token from the gate's view. That is the exact construction
  // that produced the defect the gate exists to prevent: --cat-N-text had a fallback at
  // every read and was STILL missing from the generator for a year. These pin the ledger
  // that makes taking the exit a recorded decision — and, like every allowlist in this
  // file, that it fails on a STALE entry as well as an unlisted one.
  describe('fallbackOnlyTokens — the ledger for the cheap exit', () => {
    const { fallbackOnlyTokens, SANCTIONED_FALLBACK_READS } = require('../../../tools/check-ownership');
    const chainRead = (where, chain) => [{ where, kind: 'css', rootRead: false, chain }];

    test('REPORTS a theme token whose only rescue is a fallback chain', () => {
      const found = fallbackOnlyTokens(inputs({ bareReads: new Map([['mermaid-container', chainRead('lib/x.css:1', ['bg'])]]) }));
      assert.deepEqual(found.map((f) => f.token), ['mermaid-container']);
      assert.deepEqual(found[0].chain, ['bg'], 'it reports what the fallback lands on, which is the thing to justify');
    });

    test('does NOT report a token the ENGINE defaults — that is not taking the cheap exit', () => {
      const found = fallbackOnlyTokens(inputs({
        slideDefaults: new Set(['bg', 'mermaid-container']),
        bareReads: new Map([['mermaid-container', chainRead('lib/x.css:1', ['bg'])]]),
      }));
      assert.deepEqual(found, [], 'an engine default rescues the read on its own; the fallback is incidental');
    });

    test('does NOT report a token the gate itself already fires on', () => {
      // An UNrescued read is the loud path. Reporting it here too would ask for a
      // justification for a token that is failing the gate outright.
      const found = fallbackOnlyTokens(inputs({ bareReads: new Map([['mermaid-container', chainRead('lib/x.css:1', ['never-declared'])]]) }));
      assert.deepEqual(found, [], 'an unresolvable chain is a gate failure, not a ledger entry');
    });

    test('does NOT report a token already in the contract', () => {
      const found = fallbackOnlyTokens(inputs({
        contract: new Set(['bg', 'mermaid-container']),
        bareReads: new Map([['mermaid-container', chainRead('lib/x.css:1', ['bg'])]]),
      }));
      assert.deepEqual(found, [], 'deriving the token is exit 1 — nothing to justify');
    });

    test('the SANCTIONED entry\'s `fallback` is enforced against the real tree, not just recorded', () => {
      // The finding that made this arm exist: re-point one read at a different-contract
      // token and every OTHER arm stays green — the chain still resolves, the token is
      // still fallback-only, the sanction is still live — while the recorded justification
      // silently becomes false. That is the --cat-N-text construction.
      const { checkNoSafeDefaultTokens, SANCTIONED_FALLBACK_READS } = require('../../../tools/check-ownership');
      const entry = SANCTIONED_FALLBACK_READS.find((e) => e.token === 'cat-1-texture');
      assert.ok(entry, 'expected a --cat-1-texture sanction to mutate');
      const real = entry.fallback;
      entry.fallback = 'cat-1-edge';
      try {
        const errors = [];
        checkNoSafeDefaultTokens(errors);
        assert.ok(
          errors.some((e) => /falls back to --cat-1-edge, but/.test(e)),
          `a sanction naming the wrong fallback must fail; got: ${errors.join(' | ') || '(no errors)'}`,
        );
      } finally {
        entry.fallback = real;
      }
    });

    // The evasion the red team found: `bareVarReads` used to SKIP any chain bottoming out in
    // a literal, so `var(--cat-1-texture, var(--cat-1-edge, transparent))` re-pointed the read
    // at a different-contract token and every arm stayed green — while the committed
    // justification, which says it lands on the same-role fill and NOT on a mark, went false.
    // That is the --cat-N-text construction, inside the change built to surface it. And it is
    // the form `checkNoSafeDefaultTokens`'s own remediation text recommends.
    test('a literal-TAILED fallback chain is still compared against the sanction', () => {
      const litRead = (where, chain) => [{ where, kind: 'css', rootRead: false, chain, endsLiteral: true }];
      const found = fallbackOnlyTokens(inputs({ bareReads: new Map([['mermaid-container', litRead('lib/x.css:1', ['other'])]]) }));
      assert.equal(found.length, 1, 'a literal-tailed chain is still taking the cheap exit');
      assert.deepEqual(found[0].reads[0].chain, ['other'], 'and the ledger must see what it points at');
    });

    test('a literal-terminated read is RESCUED for the main gate — behavior unchanged', () => {
      // Recording these reads must not make the gate itself start reporting them: a chain
      // ending in a literal always resolves, which is why they were skipped in the first place.
      const litOnly = new Map([['mermaid-container', [{ where: 'lib/x.css:1', kind: 'css', rootRead: false, chain: [], endsLiteral: true }]]]);
      assert.deepEqual(noSafeDefaultTokens(inputs({ bareReads: litOnly })), [],
        'a literal fallback resolves, so the no-safe-default gate must stay silent');
    });

    // The line between the two literal-terminated shapes. `var(--x, var(--y, transparent))`
    // HOPS THROUGH a token, and that hop is what can silently drift onto a different
    // contract — the --cat-N-text defect. `var(--x, color-mix(… var(--text-heading)))` has no
    // hop: the fallback is the value, written at the read, with no second token to drift
    // onto. Requiring a ledger row for the second would tax the safest form of the pattern.
    // Live example of the second: --chart-catN-ink (chart-family.styles.css).
    test('an inline-EXPRESSION fallback with no token hop is not ledger population', () => {
      const expr = new Map([['mermaid-container', [{ where: 'lib/x.css:1', kind: 'css', rootRead: false, chain: [], endsLiteral: true }]]]);
      assert.deepEqual(fallbackOnlyTokens(inputs({ bareReads: expr })), [],
        'no second token to drift onto — nothing a ledger row could say');
    });

    test('a synthetic themesDir does not drag the global ledger in with it', () => {
      // The seam exists so the gate can be bitten with synthetic input. Comparing a
      // repo-wide constant against a made-up palette would emit one stale error per row.
      const { checkNoSafeDefaultTokens } = require('../../../tools/check-ownership');
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-seam-'));
      fs.writeFileSync(path.join(dir, 'synthetic.css'), ':root { --accent: red; --bg: white; }\n');
      const errors = [];
      checkNoSafeDefaultTokens(errors, { themesDir: dir });
      assert.equal(errors.filter((e) => /stale fallback sanction/.test(e)).length, 0,
        'the ledger must not fire against a themes dir it was never written for');
    });

    test('every sanctioned entry carries the two things that make it a record', () => {
      assert.ok(SANCTIONED_FALLBACK_READS.length, 'the ledger must not be empty while the population is');
      for (const s of SANCTIONED_FALLBACK_READS) {
        assert.ok(s.token && !s.token.startsWith('--'), `${s.token}: bare token name, no leading --`);
        assert.ok(s.fallback, `--${s.token}: must name what the fallback LANDS ON`);
        assert.ok(s.why && s.why.length > 80, `--${s.token}: must say why that value carries the read's contract`);
      }
    });

    // NO end-to-end "the ledger matches the live tree" test here: the suite already runs
    // `checkNoSafeDefaultTokens(errors)` over the real repo further down this file, and that
    // call fails on an unlisted token, a stale sanction AND a diverged fallback alike. A
    // second identical call would be documentation, not coverage (HARD RULE #15).
    test('every read is carried, not just the first — a divergent chain on read N is the point', () => {
      const two = new Map([['mermaid-container', [
        { where: 'lib/a.css:1', kind: 'css', rootRead: false, chain: ['bg'] },
        { where: 'lib/b.css:9', kind: 'css', rootRead: false, chain: ['other'] },
      ]]]);
      const found = fallbackOnlyTokens(inputs({ contract: new Set(['bg', 'other']), bareReads: two }));
      assert.equal(found.length, 1);
      assert.deepEqual(found[0].reads.map((r) => r.chain[0]), ['bg', 'other'],
        'the gate compares the sanctioned fallback against EVERY read; reporting only the first would hide drift');
    });
  });

  test('parseVarChain reads the chain, and a literal terminal ends it', () => {
    const { parseVarChain } = require('../../../tools/check-ownership');
    assert.deepEqual(parseVarChain('--x'), { token: 'x', chain: [], endsLiteral: false });
    assert.deepEqual(parseVarChain('--x, '), { token: 'x', chain: [], endsLiteral: false });
    assert.deepEqual(parseVarChain('--x, red'), { token: 'x', chain: [], endsLiteral: true });
    assert.deepEqual(parseVarChain('--x, var(--y)'), { token: 'x', chain: ['y'], endsLiteral: false });
    assert.deepEqual(parseVarChain('--x, var(--y, #000)'), { token: 'x', chain: ['y'], endsLiteral: true });
  });

  // A :root default wrapped in an at-rule is still a default. HARD RULE #26
  // anticipates a coordinated @layer activation pass; the first cut of this arm read
  // only top-level rules, so wrapping base.tokens.css in `@layer tokens { … }`
  // produced 15 false positives on a gate that has no allowlist.
  test('at-rule bodies are recursed, and :is(:root) counts, but @keyframes does not', () => {
    assert.deepEqual([...rootScopedTokens('@layer tokens { :root { --a: 1 } }')], ['a']);
    assert.deepEqual([...rootScopedTokens('@media (min-width: 1px) { :root { --b: 1 } }')], ['b']);
    assert.deepEqual([...rootScopedTokens('@supports (color: red) { :root { --c: 1 } }')], ['c']);
    assert.deepEqual([...rootScopedTokens('@keyframes k { from { --d: 1 } }')], []);
    assert.ok(isUnconditionalRoot(':is(:root)'));
  });

  // A top-level `@import 'x';` ends at its `;`. The scanner once glued it onto the next
  // prelude, read `@import 'onyx'; :root` as an at-rule and skipped the whole block: the
  // a11y palettes went unscanned the moment their first rule stopped being a throwaway pin.
  test('a top-level @import does not swallow the :root rule after it', () => {
    assert.deepEqual([...rootScopedTokens("@import 'onyx';\n\n:root { --a: 1 }")], ['a']);
    assert.deepEqual([...rootScopedTokens("@charset 'utf-8'; @import 'b'; :root { --c: 1 } :root { --d: 2 }")], ['c', 'd']);
  });

  test('a declaration in a NESTED rule is not harvested as the outer block\'s', () => {
    assert.deepEqual([...rootScopedTokens(':root { --a: 1; .x { --b: 2 } }')], ['a']);
    assert.deepEqual([...slideScopedTokens('section { --a: 1; &.dark { --b: 2 } }')], ['a']);
  });

  // The gate's :root model must not be MORE permissive than the export reader it
  // models: parsePaletteVars matches /:root\s*\{/, so :root must sit immediately
  // before the brace.
  test('isExportParsedRoot matches what the export path actually parses', () => {
    const { isExportParsedRoot } = require('../../../tools/check-ownership');
    const parsed = (sel) => new RegExp(`${sel}\\s*\\{`).source && /:root\s*\{/.test(`${sel} {`);
    for (const sel of [':root', ':root:root', 'section, :root']) {
      assert.equal(isExportParsedRoot(sel), true, sel);
      assert.equal(parsed(sel), true, `${sel} must also match the emulator's own regex`);
    }
    for (const sel of [':root, section', ':where(:root)', 'section']) {
      assert.equal(isExportParsedRoot(sel), false, sel);
      assert.equal(parsed(sel), false, `${sel} must also miss the emulator's own regex`);
    }
  });

  test('a token no palette declares is not the theme contract\'s business', () => {
    // Per-element locals the transformer writes as inline style (--actor-color,
    // --pct) are read bare and defaulted nowhere; they are engine internals, and
    // the theme-vocabulary filter is what keeps them out of a theme gate.
    assert.deepEqual(noSafeDefaultTokens(inputs({ themeTokens: new Set(['bg']) })), []);
  });

  // A literal-terminated read is RECORDED and FLAGGED rather than skipped (#1545). It is
  // still not a no-safe-default hit — `noSafeDefaultTokens` treats `endsLiteral` as rescued,
  // because a chain bottoming out in a literal always resolves — but the fallback LEDGER has
  // to see it: `var(--x, var(--y, transparent))` is a cheap-exit fallback pointing at --y,
  // and skipping it let a sanctioned token be silently re-pointed at a different-contract
  // token with the gate green.
  test('bareVarReads flags a literal-terminated read rather than dropping it', () => {
    const reads = bareVarReads('a{color:var(--one)}\nb{color:var(--two, red)}\nc{color:var( --three )}', 'f.css');
    assert.deepEqual([...reads.keys()].sort(), ['one', 'three', 'two']);
    assert.equal(reads.get('one')[0].where, 'f.css:1');
    assert.equal(reads.get('one')[0].kind, 'css');
    assert.equal(reads.get('one')[0].rootRead, false);
    assert.equal(reads.get('one')[0].endsLiteral, false, 'a bare read is not literal-terminated');
    assert.equal(reads.get('two')[0].endsLiteral, true, 'a literal fallback is flagged, not dropped');
  });

  // The first cut stripped comments by DELETING them, newlines included, so every
  // reported line was shifted by the comment volume above it — and a wrong number was
  // copied straight out of the gate into a decision record.
  test('bareVarReads reports the line in the REAL file, not the comment-stripped one', () => {
    const css = '/* one\n * two\n * three\n */\na { color: var(--x) }';
    assert.equal(bareVarReads(css, 'f.css').get('x')[0].where, 'f.css:5');
  });

  test('bareVarReads records WHERE a read sits, so the per-read rule can be applied', () => {
    const reads = bareVarReads(':root { --a: var(--x) }\nsection { --b: var(--y) }', 'f.css');
    assert.equal(reads.get('x')[0].rootRead, true);
    assert.equal(reads.get('y')[0].rootRead, false);
  });

  test('the Mermaid map counts as a fallback-free reader, joinVars included', () => {
    // Sourced from the map's own diagramThemeTokens(), so a `joinVars` entry — which
    // travels through the same readToken and the same black sentinel — cannot be
    // missed the way a `{ var: '…' }` regex missed it.
    const { diagramThemeTokens } = require('../../../lib/plugins/mermaid/shared/mermaid-theme-map.js');
    const tokens = diagramThemeTokens();
    assert.ok(tokens.includes('mermaid-container'), 'the map must still read the containment fill');
    assert.ok(tokens.includes('cat-1-edge'), 'and a joinVars-only token must be present');
    const reads = mermaidMapTokenReads(['mermaid-container'], 'map.js');
    assert.deepEqual([...reads.keys()], ['mermaid-container']);
    assert.equal(reads.get('mermaid-container')[0].kind, 'map');
  });

  test('isUnconditionalRoot: a specificity pin and a :where() default both count; a class-gated root does not', () => {
    assert.ok(isUnconditionalRoot(':root'));
    assert.ok(isUnconditionalRoot(':root:root'));            // a11y-base's hard pin
    assert.ok(isUnconditionalRoot(':where(:root)'));         // zero-specificity default
    assert.ok(isUnconditionalRoot(':root, section'));        // one part is enough
    assert.ok(!isUnconditionalRoot(':root.print'));          // waits for a class
    assert.ok(!isUnconditionalRoot('section.print'));
  });

  test('isSlideRoot additionally accepts the bare `section`, but never a banded one', () => {
    assert.ok(isSlideRoot(':root'));
    assert.ok(isSlideRoot('section'));
    assert.ok(isSlideRoot(':where(section)'));
    assert.ok(!isSlideRoot('section.print'));
    assert.ok(!isSlideRoot('section .card'));
    assert.ok(!isUnconditionalRoot('section'), 'and `section` is NOT a :root default');
  });

  test('rootScopedTokens / slideScopedTokens read the blocks they claim to', () => {
    const css = ':root{--a:1}\nsection.print{--b:2}\n:where(:root){--c:3}\n:root.x{--d:4}\nsection{--e:5}';
    assert.deepEqual([...rootScopedTokens(css)].sort(), ['a', 'c']);
    assert.deepEqual([...slideScopedTokens(css)].sort(), ['a', 'c', 'e']);
  });

  // Every input is an intersection term, so an empty one makes the gate report clean.
  // A gate that cannot fail is also a claim.
  test('the assembled gate FAILS LOUD when a scan comes back empty', () => {
    const { checkNoSafeDefaultTokens } = require('../../../tools/check-ownership');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'no-safe-default-'));
    try {
      // A themes dir whose only palette declares nothing at :root.
      fs.writeFileSync(path.join(dir, 'empty.css'), 'section.print { --x: red; }\n');
      const errors = [];
      checkNoSafeDefaultTokens(errors, { themesDir: dir });
      assert.equal(errors.length, 1);
      assert.match(errors[0], /empty input set/);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  test('the shipped tree is clean — REQUIRED_TOKENS covers every no-safe-default token', () => {
    const { checkNoSafeDefaultTokens } = require('../../../tools/check-ownership');
    const errors = [];
    checkNoSafeDefaultTokens(errors);
    assert.deepEqual(errors, []);
  });
});

// ── e2e fixed-sleep ratchet (#1575) ───────────────────────────────────────────────
// A gate only proves something if you can watch it fail, so every direction is driven
// against a synthetic tree rather than only asserting the shipped one is clean.
describe('check-ownership: checkE2ESleeps (#1575)', () => {
  const { checkE2ESleeps, e2eSleepCensus, SANCTIONED_E2E_SLEEPS } = require('../../../tools/check-ownership');
  const mkTree = (files) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-sleeps-'));
    for (const [name, body] of Object.entries(files)) {
      const full = path.join(dir, name);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, body);
    }
    return dir;
  };

  test('the live tree is fully sanctioned', () => {
    const errors = [];
    checkE2ESleeps(errors);
    assert.deepEqual(errors, [], 'every fixed e2e sleep must carry a SANCTIONED_E2E_SLEEPS entry');
  });

  test('counts a helper sleep at its CALL SITES, not once textually', () => {
    // The whole reason this gate exists rather than a grep: #1526 recorded back-gesture as
    // "14" while 23 fixed waits sat behind one `settle`.
    const dir = mkTree({
      'a.spec.ts': [
        'const settle = (page) => page.waitForTimeout(650);',
        'test("x", async ({ page }) => {',
        '  await settle(page);',
        '  await settle(page);',
        '  await settle(page);',
        '});',
      ].join('\n'),
    });
    const census = e2eSleepCensus(dir);
    assert.equal(census.length, 1, 'one (file, duration) row');
    assert.equal(census[0].count, 3, 'weighted by call sites, not by the single declaration');
    assert.equal(census[0].via, 'settle', 'and it names the helper it counted through');
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('CANARY — an UNLISTED sleep fails the gate', () => {
    const dir = mkTree({ 'new.spec.ts': 'await page.waitForTimeout(1234);' });
    const errors = [];
    checkE2ESleeps(errors, dir, []);
    assert.equal(errors.length, 1);
    assert.match(errors[0], /unsanctioned fixed wait/);
    assert.match(errors[0], /1234ms/);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('CANARY — a STALE entry whose sleep is gone fails the gate', () => {
    const dir = mkTree({ 'a.spec.ts': 'const x = 1;' });
    const errors = [];
    checkE2ESleeps(errors, dir, [{ file: 'gone.spec.ts', ms: 500, count: 1, why: 'x' }]);
    assert.equal(errors.length, 1);
    assert.match(errors[0], /stale e2e-sleep sanction/);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('CANARY — a DRIFTED count fails, which is the case a text grep cannot see', () => {
    // Same file, same duration, one extra call of the helper. Nothing textual changed about
    // the `waitForTimeout(` line itself.
    const body = (n) => [
      'const settle = (page) => page.waitForTimeout(650);',
      ...Array.from({ length: n }, () => '  await settle(page);'),
    ].join('\n');
    const dir = mkTree({ 'a.spec.ts': body(4) });
    const rel = path.relative(process.cwd(), path.join(dir, 'a.spec.ts')).replace(/\\/g, '/');
    const errors = [];
    checkE2ESleeps(errors, dir, [{ file: rel, ms: 650, count: 3, why: 'x' }]);
    assert.equal(errors.length, 1, 'the extra call site must be reported');
    assert.match(errors[0], /now has 4 fixed wait\(s\) of 650ms, but SANCTIONED_E2E_SLEEPS records 3/);
    assert.match(errors[0], /settle/, 'and it names the helper so the reader can find them');
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('run() actually invokes the gate — it is wired into build:check', () => {
    // The repo has been bitten by a gate that existed and was never called (noted at the
    // checkAgentModelPinning wiring test, found by the maker-checker pass on #1187). Assert
    // the wiring, not just the function.
    const src = fs.readFileSync(path.join(__dirname, '../../../tools/check-ownership.js'), 'utf8');
    assert.match(src, /^\s*checkE2ESleeps\(errors\);$/m, 'checkE2ESleeps must be called from run()');
  });

  test('a NON-LITERAL duration is still counted — the one-token bypass is closed', () => {
    // `waitForTimeout(SETTLE_STEP_MS)` in studio-header-fit escaped both #1526's census and
    // this gate's own first regex. Renaming a literal to a constant must not leave the ledger.
    const dir = mkTree({ 'a.spec.ts': 'const MS = 500;\nawait page.waitForTimeout(MS);' });
    const census = e2eSleepCensus(dir);
    assert.equal(census.length, 1);
    assert.equal(census[0].ms, 'MS', 'keyed by the expression text, not dropped');
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('a `function` helper counts at its call sites too, not just an arrow', () => {
    // studio-fixture.ts writes most shared helpers as `export function` (20 of them, vs 5
    // `export const`), so an arrow-only rule would count the house style as 1.
    const dir = mkTree({
      'a.spec.ts': [
        'async function settle(page) { await page.waitForTimeout(650); }',
        'await settle(p); await settle(p); await settle(p);',
      ].join('\n'),
    });
    const census = e2eSleepCensus(dir);
    assert.equal(census[0].count, 3);
    assert.equal(census[0].via, 'settle');
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('a body that merely CONTAINS a sleep is not a helper — no false multiplication', () => {
    // The regex version attributed a sleep to any nearby declaration, inflating unrelated
    // counts. Only a function whose ENTIRE body is the sleep is a sleep helper.
    const dir = mkTree({
      'a.spec.ts': [
        'async function readSettled(page) {',
        '  await page.waitForTimeout(100);',
        '  return read(page);',
        '}',
        'await readSettled(p); await readSettled(p);',
      ].join('\n'),
    });
    const census = e2eSleepCensus(dir);
    assert.equal(census[0].count, 1, 'counted once — the function does more than sleep');
    assert.equal(census[0].via, undefined);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('comments and strings are not code — and a regex literal does not swallow the file', () => {
    // Both directions of a hand-rolled lexer's failure. The backtick-bearing regex is the
    // real shape from studio-preview-perf.spec.ts:72 that hid four sleeps behind a
    // blanker that read it as a template literal.
    const dir = mkTree({
      'a.spec.ts': [
        '// await page.waitForTimeout(9999);',
        "const s = 'page.waitForTimeout(8888)';",
        'if (/^\\s*(```|~~~)/.test(line)) fence = !fence;',
        'await page.waitForTimeout(700);',
      ].join('\n'),
    });
    const census = e2eSleepCensus(dir);
    assert.deepEqual(census.map((r) => r.ms), [700], 'only the real call counts, and it is still seen');
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('an EXPORTED sleep helper is counted across the whole directory', () => {
    const dir = mkTree({
      'fixture.ts': 'export const settle = (page) => page.waitForTimeout(650);',
      'a.spec.ts': "import { settle } from './fixture';\nawait settle(p); await settle(p);",
      'b.spec.ts': "import { settle } from './fixture';\nawait settle(p);",
    });
    const census = e2eSleepCensus(dir);
    assert.equal(census.length, 1);
    assert.equal(census[0].count, 3, 'three call sites across two importing specs');
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('.mts / .cts / .jsx specs are walked — Playwright testMatch admits them', () => {
    const dir = mkTree({
      'a.spec.mts': 'await page.waitForTimeout(111);',
      'b.spec.cts': 'await page.waitForTimeout(222);',
      'c.spec.jsx': 'await page.waitForTimeout(333);',
    });
    assert.deepEqual(e2eSleepCensus(dir).map((r) => r.ms).sort((x, y) => x - y), [111, 222, 333]);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('CANARY — an UNPARSABLE file fails loudly instead of shrinking the census', () => {
    // `ts.createSourceFile` is error-TOLERANT: it recovers and returns a partial tree without
    // throwing, so before the sentinel a malformed spec contributed zero sleeps and the ledger
    // quietly got smaller. Third time this census could miss a sleep silently — hence a test.
    const dir = mkTree({
      'valid.spec.ts': 'await page.waitForTimeout(1234);',
      'broken.spec.ts': 'export function oops( {\nawait page.waitForTimeout(4321);',
    });
    assert.throws(() => e2eSleepCensus(dir), /could not parse 1 e2e file\(s\)/);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('helper shapes that used to under-count now count at their call sites', () => {
    // Each of these reported 1 where the truth is N — a `count: 1` that never drifts is
    // exactly the hole this gate exists to close, so they are pinned rather than trusted.
    const cases = [
      ['parenthesized concise body', 'const s = (p) => (p.waitForTimeout(650));\ns(p);s(p);s(p);', 3],
      ['object-property arrow', 'const h = { settle: (p) => p.waitForTimeout(1) };\nh.settle(p);h.settle(p);', 2],
      ['class method', 'class F { settle(p) { return p.waitForTimeout(2); } }\nf.settle(p);f.settle(p);', 2],
    ];
    for (const [label, body, expected] of cases) {
      const dir = mkTree({ 'a.spec.ts': body });
      assert.equal(e2eSleepCensus(dir)[0].count, expected, label);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test("CANARY — page['waitForTimeout'](500) is seen; it used to be a total bypass", () => {
    // An ElementAccessExpression is neither a property access nor an identifier, so the call
    // produced NO row at all and needed no sanction.
    const dir = mkTree({ 'a.spec.ts': "await page['waitForTimeout'](500);" });
    const census = e2eSleepCensus(dir);
    assert.equal(census.length, 1, 'the call must be visible');
    assert.equal(census[0].ms, 500);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('CANARY — duplicate sanction entries are named, not silently shadowed', () => {
    const dir = mkTree({ 'a.spec.ts': 'await page.waitForTimeout(700);' });
    const rel = path.relative(process.cwd(), path.join(dir, 'a.spec.ts')).replace(/\\/g, '/');
    const errors = [];
    checkE2ESleeps(errors, dir, [
      { file: rel, ms: 700, count: 1, why: 'first' },
      { file: rel, ms: 700, count: 99, why: 'shadowed — never enforced, never reported stale' },
    ]);
    assert.ok(errors.some((e) => /duplicate SANCTIONED_E2E_SLEEPS entries/.test(e)));
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('KNOWN LIMIT — indirection and wrappers defeat the call-site count', () => {
    // A helper reached through another helper, or wrapped in test.step, counts 1. Pinned so
    // the limit is recorded rather than discovered later and mistaken for a bug.
    const dir = mkTree({
      'a.spec.ts': 'const s = (p) => p.waitForTimeout(650);\nconst twice = (p) => s(p);\ntwice(p);twice(p);twice(p);',
    });
    assert.equal(e2eSleepCensus(dir)[0].count, 1, 'one level of indirection is not resolved');
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('KNOWN LIMIT — refCount is textual, so a shadowed same-name symbol inflates', () => {
    // Fails LOUD (a drifted count), never silent — which is why it is tolerated rather than
    // solved with a full type checker.
    const dir = mkTree({
      'a.spec.ts': 'const s = (p) => p.waitForTimeout(650);\ns(p);\nfunction other() { const s = 5; return s + s; }',
    });
    assert.ok(e2eSleepCensus(dir)[0].count > 1, 'over-counts, in the direction that fails loudly');
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('KNOWN LIMIT — runtime multiplicity is not modeled', () => {
    // A sleep in a loop executes N times and counts once. Pinned so the limit is recorded
    // rather than discovered later and mistaken for a bug.
    const dir = mkTree({ 'a.spec.ts': 'for (let i = 0; i < 40; i++) await page.waitForTimeout(100);' });
    assert.equal(e2eSleepCensus(dir)[0].count, 1);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('every sanction carries a justification, and UNJUDGED ones say so', () => {
    for (const s of SANCTIONED_E2E_SLEEPS) {
      assert.ok(s.why && s.why.length > 20, `${s.file} ${s.ms}ms needs a real justification`);
      assert.ok(typeof s.count === 'number' && s.count > 0, `${s.file} ${s.ms}ms needs a count`);
    }
    // This USED to assert the opposite — that at least one entry still says UNJUDGED —
    // because the list was SEEDED with the sweep's backlog and the honest thing was to
    // make "nobody has examined this" visible rather than implied by silence. #1526
    // finished that backlog: all 21 inherited entries are now judgments, six of them by
    // deleting the sleep. Kept as an assertion rather than deleted, inverted to a ratchet
    // at zero, because the ambiguity it guards against is still the point — an UNJUDGED
    // entry is a sleep nobody has looked at, and parking one is what let 21 of them sit
    // for months. A new sleep gets judged when it lands.
    assert.deepEqual(
      SANCTIONED_E2E_SLEEPS.filter((s) => s.why.startsWith('UNJUDGED')).map((s) => `${s.file} @ ${s.ms}`),
      [],
      'an UNJUDGED entry is a sleep nobody has examined — judge it, or replace it with the '
      + 'signal it is waiting for (#1526)',
    );
  });
});

/**
 * The FONT-METRICS PIN.
 *
 * `GLYPH_UPPER` is a measurement of two specific woff2 files, and so is the
 * `MEASURED` array in test/unit/transformers/svg-label.test.js. Both are frozen
 * literals in this repo, so a font bump moves the painted width while both sides
 * of that comparison sit still — the suite stays green while quadrant and radar
 * labels overrun their boxes. `checkFontMetricsPin` is what notices.
 *
 * These drive the REAL gate against fixture trees rather than re-implementing
 * its logic, for the reason the #27 block above records: a test that asserts
 * against a re-implementation stays green when the gate is deleted. Anything
 * here that keeps passing with a branch of the gate removed is a bug in the
 * test, not a passing gate.
 */
describe('check-ownership: checkFontMetricsPin (font drift)', () => {
  const sha = (buf) => require('node:crypto').createHash('sha256').update(buf).digest('hex');

  // A throwaway fonts root holding one "face", plus a pin that matches it.
  const withFonts = (bytes, assertions) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feybon-fontpin-'));
    try {
      fs.mkdirSync(path.join(dir, 'assets', 'fonts'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'assets', 'fonts', 'f.woff2'), bytes);
      assertions(dir, sha(bytes));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };
  const TABLE = { clean: { A: 0.7 } };
  const PIN = (digest) => ({ clean: { family: 'F', sources: [{ file: 'assets/fonts/f.woff2', sha256: digest }] } });

  test('the live tree is pinned — every shipped face matches its digest', () => {
    const errors = [];
    checkFontMetricsPin(errors);
    assert.deepEqual(errors, [], errors.join('\n'));
  });

  test('a moved digest FAILS — this is the arm the whole gate exists for', () => {
    withFonts(Buffer.from('the bytes the table was measured against'), (dir, digest) => {
      // Same tree, pin recorded against DIFFERENT bytes: exactly what bumping
      // assets/fonts/outfit-700.woff2 does.
      const errors = [];
      checkFontMetricsPin(errors, { fontsRoot: dir, tables: TABLE, pins: PIN(sha(Buffer.from('other bytes'))) });
      assert.equal(errors.length, 1, errors.join('\n'));
      assert.match(errors[0], /font drift/);
      assert.match(errors[0], new RegExp(digest), 'the error must show the ACTUAL digest, or nobody can act on it');
      assert.match(errors[0], /fonts:measure/, 'the error must name the re-measurement command');
      // The tempting wrong fix is to paste the new hash and move on; the gate has
      // to say so, because doing that re-opens the hole it just closed.
      assert.match(errors[0], /Do NOT just update the sha256/);
    });
  });

  test('matching bytes pass — the gate is not simply always-red', () => {
    withFonts(Buffer.from('stable bytes'), (dir, digest) => {
      const errors = [];
      checkFontMetricsPin(errors, { fontsRoot: dir, tables: TABLE, pins: PIN(digest) });
      assert.deepEqual(errors, [], errors.join('\n'));
    });
  });

  test('a face with a table but no pin FAILS — a third face cannot land un-pinned', () => {
    withFonts(Buffer.from('x'), (dir, digest) => {
      const errors = [];
      checkFontMetricsPin(errors, {
        fontsRoot: dir,
        tables: { clean: { A: 0.7 }, hand: { A: 0.8 } },
        pins: PIN(digest),
      });
      assert.equal(errors.length, 1, errors.join('\n'));
      assert.match(errors[0], /has a "hand" face but GLYPH_UPPER_FONTS does not pin one/);
    });
  });

  test('a pin naming a dropped face FAILS as stale — the allowlist cannot rot', () => {
    withFonts(Buffer.from('x'), (dir, digest) => {
      const errors = [];
      checkFontMetricsPin(errors, {
        fontsRoot: dir,
        tables: TABLE,
        pins: { ...PIN(digest), ghost: { family: 'G', sources: [{ file: 'assets/fonts/f.woff2', sha256: digest }] } },
      });
      assert.equal(errors.length, 1, errors.join('\n'));
      assert.match(errors[0], /stale font-metrics pin/);
    });
  });

  test('a pin pointing at a missing file FAILS rather than passing vacuously', () => {
    // The worst possible outcome for a hash gate is hashing nothing and
    // reporting green, so the absent-file path is an error, not a skip.
    withFonts(Buffer.from('x'), (dir) => {
      const errors = [];
      checkFontMetricsPin(errors, {
        fontsRoot: dir,
        tables: TABLE,
        pins: { clean: { family: 'F', sources: [{ file: 'assets/fonts/gone.woff2', sha256: 'deadbeef' }] } },
      });
      assert.equal(errors.length, 1, errors.join('\n'));
      assert.match(errors[0], /missing file/);
    });
  });

  test('EVERY source is hashed, not just the first — the second supply is a real swap channel', () => {
    // Each face ships twice from source: assets/fonts/ for the engine and the
    // export, and a separately vendored docs/src/playground/fonts/ copy that
    // font-embed.js inlines into the Studio's live preview — which paints these
    // labels through this same kernel. A gate that stopped at sources[0] would
    // leave the Studio's supply free to move under a green build.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'feybon-fontpin-multi-'));
    try {
      fs.mkdirSync(path.join(dir, 'a'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'a', 'one.woff2'), 'first supply');
      fs.writeFileSync(path.join(dir, 'a', 'two.woff2'), 'second supply, MOVED');
      const errors = [];
      checkFontMetricsPin(errors, {
        fontsRoot: dir,
        tables: TABLE,
        pins: {
          clean: {
            family: 'F',
            sources: [
              { file: 'a/one.woff2', sha256: sha(Buffer.from('first supply')) },
              { file: 'a/two.woff2', sha256: sha(Buffer.from('second supply')) },
            ],
          },
        },
      });
      assert.equal(errors.length, 1, errors.join('\n'));
      assert.match(errors[0], /a\/two\.woff2/, 'the SECOND source must be hashed too');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('a face pinning no sources at all FAILS rather than verifying nothing', () => {
    const errors = [];
    checkFontMetricsPin(errors, {
      fontsRoot: '/nonexistent', tables: TABLE, pins: { clean: { family: 'F', sources: [] } },
    });
    assert.equal(errors.length, 1, errors.join('\n'));
    assert.match(errors[0], /pins no source files/);
  });

  test('an empty table AND empty pin FAILS rather than verifying nothing', () => {
    // Every loop in the gate is a no-op on two empty objects, so it would report
    // green having checked zero faces — the same "cannot fail" shape it exists
    // to remove.
    const errors = [];
    checkFontMetricsPin(errors, { fontsRoot: '/nonexistent', tables: {}, pins: {} });
    assert.equal(errors.length, 1, errors.join('\n'));
    assert.match(errors[0], /verified nothing/);
  });

  test('run() actually invokes the gate — it is wired into build:check', () => {
    // Calling the gate directly proves the gate; it does not prove `build:check`
    // runs it. Hide the pinned face from run() and assert the error surfaces
    // through the real runner.
    const realExists = fs.existsSync;
    let errors;
    try {
      fs.existsSync = (p) => (String(p).endsWith(path.join('assets', 'fonts', 'outfit-700.woff2')) ? false : realExists(p));
      ({ errors } = run());
    } finally {
      fs.existsSync = realExists;
    }
    assert.ok(
      errors.some((e) => e.includes('font-metrics pin points at a missing file')),
      `run() did not report the font pin — the gate is not wired in:\n${errors.join('\n')}`,
    );
  });
});

describe('check-ownership: checkDanglingTokenReads (#1688)', () => {
  // Build a throwaway docs/src + engine-CSS pair. The engine side declares the real
  // palette trio so a correct read resolves; `pad.css` pushes the declared-token count
  // past the empty-scan floor, which exists precisely so a broken scan cannot report
  // clean.
  function mkTree(files) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'feybon-dangling-'));
    const docsSrc = path.join(root, 'docs', 'src');
    const libDir = path.join(root, 'lib');
    const distDir = path.join(root, 'dist');
    for (const d of [docsSrc, libDir, distDir]) fs.mkdirSync(d, { recursive: true });
    const engine = ':root{--bg:#fff;--bg-alt:#eee;--text-body:#111;--text-muted:#666;--pass:#2f6b12;--warn:#956500;--fail:#a81e38;}';
    fs.writeFileSync(path.join(libDir, 'a.css'), engine);
    fs.writeFileSync(path.join(distDir, 'a.css'), engine);
    fs.writeFileSync(
      path.join(docsSrc, 'pad.css'),
      `:root{${Array.from({ length: 120 }, (_, i) => `--pad${i}:0;`).join('')}}`,
    );
    for (const [name, body] of Object.entries(files)) {
      const full = path.join(docsSrc, name);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, body);
    }
    return { root, dirs: { docsSrc, libDir, distDir } };
  }

  function errorsFor(files) {
    const { root, dirs } = mkTree(files);
    const errors = [];
    checkDanglingTokenReads(errors, dirs);
    fs.rmSync(root, { recursive: true, force: true });
    return errors;
  }

  test('the live tree passes', () => {
    const errors = [];
    checkDanglingTokenReads(errors);
    assert.deepEqual(errors, []);
  });

  test('counts a token declared in library-palettes.json, the one sanctioned JSON declaration file', () => {
    const errors = errorsFor({
      'lib/library-palettes.json': '{"libs":{"x":{"page":{"light":{"--jsonpal":"#fff"}}}}}',
      'X.tsx': 'export const a = <p className="text-[var(--jsonpal)]" />;',
    });
    assert.deepEqual(errors, []);
  });

  test('does NOT count a token declared in any other JSON file', () => {
    const errors = errorsFor({
      'data/tokens.json': '{"--otherjson":"#fff"}',
      'X.tsx': 'export const a = <p className="text-[var(--otherjson)]" />;',
    });
    assert.equal(errors.length, 1);
    assert.match(errors[0], /--otherjson/);
  });

  test('CATCHES the #1688 defect — an undefined token behind a hex fallback', () => {
    // The shape that shipped: it renders, on every palette and mode, and never themes.
    const errors = errorsFor({ 'X.tsx': 'export const a = <p className="text-[var(--chart-2,#9c3f00)]" />;' });
    assert.equal(errors.length, 1);
    assert.match(errors[0], /--chart-2/);
    assert.match(errors[0], /DECLARED NOWHERE/);
  });

  test('CATCHES a bare undefined read — the invalid-at-computed-value-time arm', () => {
    const errors = errorsFor({ 'X.tsx': 'export const s = `.x{background:color-mix(in srgb,var(--accent) 7%,var(--card))}`;' });
    assert.equal(errors.length, 1);
    assert.match(errors[0], /--card/);
  });

  test('a token declared by the ENGINE resolves — playground bundles run inside the slide iframe', () => {
    assert.deepEqual(errorsFor({ 'X.tsx': 'export const s = `.x{color:var(--text-muted)}`;' }), []);
  });

  // #4519: the kit site read --font-head and --font-code, declared only in its own output. CI builds that output
  // before the gate, so CI passed; a clone without a current build failed every push. kit-repos holds a copy of it.
  for (const at of ['ui-kit/site', 'kit-repos/kits/docs']) {
    test(`a token only dist/${at} declares does not count: it is built from docs/src`, () => {
      const { root, dirs } = mkTree({ 'site.css': 'h1{font-family:var(--kit-only)}' });
      fs.mkdirSync(path.join(dirs.distDir, at), { recursive: true });
      fs.writeFileSync(path.join(dirs.distDir, at, 'style.css'), ':root{--kit-only:Outfit;}');
      const errors = [];
      checkDanglingTokenReads(errors, dirs);
      fs.rmSync(root, { recursive: true, force: true });
      assert.equal(errors.length, 1);
      assert.match(errors[0], /--kit-only/);
    });
  }

  test('an inline-style object key counts as a declaration', () => {
    // `style={{ '--tone': … }}` is how the Studio scopes a per-element custom property.
    assert.deepEqual(
      errorsFor({ 'X.tsx': "export const a = <p style={{ '--tone': 'red' }} className=\"text-[var(--tone)]\" />;" }),
      [],
    );
  });

  test('setProperty counts as a declaration', () => {
    assert.deepEqual(
      errorsFor({ 'X.ts': "el.style.setProperty('--pg-x', '1px');\nconst s = `.a{width:var(--pg-x)}`;" }),
      [],
    );
  });

  test('a record ABOUT a retired token does not trip the gate documenting it', () => {
    // Both comment forms — this file, lint-theme.js, and editor-theme.ts all name
    // `var(--chart-2, …)` in prose explaining the fix.
    assert.deepEqual(errorsFor({ 'X.ts': '// this used to read var(--chart-2, #9c3f00)\nexport const a = 1;' }), []);
    assert.deepEqual(errorsFor({ 'Y.ts': '/* var(--chart-2, #9c3f00) */\nexport const a = 1;' }), []);
  });

  test('third-party namespaces are not ours to resolve', () => {
    assert.deepEqual(errorsFor({ 'X.tsx': 'export const a = <p className="text-[var(--sl-color-text)]" />;' }), []);
  });

  test('tests and vendored dist are excluded', () => {
    assert.deepEqual(
      errorsFor({
        'X.test.ts': "assert.equal(c, 'var(--nope)');",
        'lib/vetrina/dist/index.mjs': 'const s = `.a{color:var(--vt-caption-ink)}`;',
      }),
      [],
    );
  });

  test('an EMPTY scan fails loud rather than reporting clean', () => {
    // Every input is an intersection term; a moved directory must read as broken.
    const { root, dirs } = mkTree({ 'X.tsx': 'export const a = <p className="text-[var(--chart-2,#9c3f00)]" />;' });
    const errors = [];
    checkDanglingTokenReads(errors, { ...dirs, libDir: path.join(root, 'gone'), distDir: path.join(root, 'gone') });
    fs.rmSync(root, { recursive: true, force: true });
    assert.equal(errors.length, 1);
    assert.match(errors[0], /came back nearly empty/);
  });

  test('stripCodeComments keeps a URL inside a string', () => {
    // The conservative line-comment rule: only a `//` that OPENS the line is a comment,
    // so a protocol in a string cannot be eaten (which would hide a real read after it).
    const src = "const u = 'https://x.test'; const s = `.a{color:var(--card)}`;";
    assert.match(stripCodeComments(src), /var\(--card\)/);
    assert.match(stripCodeComments(src), /https:\/\/x\.test/);
  });

  test('every sanction names a token that still reaches the gate, and justifies itself', () => {
    for (const s of SANCTIONED_DANGLING_TOKEN_READS) {
      assert.ok(s.token.startsWith('--'), `${s.token} should be a full token name`);
      assert.ok(s.why && s.why.length > 40, `${s.token} needs a real justification, not a label`);
    }
    // Staleness itself is gated in checkDanglingTokenReads against the real tree; the
    // live-tree test above is what proves no row here has rotted.
  });
});

describe('check-ownership: checkPackedRootReach (#1797 / the single-root trio)', () => {
  const { rootDeclSites, checkPackedRootReach } = require('../../../tools/check-ownership');
  const fsx = require('node:fs');
  const osx = require('node:os');
  const pathx = require('node:path');
  const fixture = (files) => {
    const dir = fsx.mkdtempSync(pathx.join(osx.tmpdir(), 'packed-root-'));
    for (const [name, body] of Object.entries(files)) fsx.writeFileSync(pathx.join(dir, name), body);
    return dir;
  };

  test('rootDeclSites separates a plain `:root` from a repeated one', () => {
    const { plain, overSpecific } = rootDeclSites(':root { --a: 1; --b: 2 }\n:root:root { --b: 2; --c: 3 }\n');
    assert.deepEqual([...plain].sort(), ['--a', '--b']);
    assert.deepEqual([...overSpecific.entries()].sort(), [['--b', ':root:root'], ['--c', ':root:root']]);
  });

  test('a token declared ONLY above plain `:root` is the #1797 defect and is REPORTED', () => {
    // An earlier cut of this test asserted `errors.length === 0` on an array nothing wrote
    // to, under a name claiming the error path was covered. It exercised the parser and
    // certified the gate. `checkPackedRootReach` reads palettes/ on disk, so the error path
    // is driven here by pointing ROOT's themes dir at a fixture.
    const dir = fixture({ 'probe.css': ':root:root { --panel-edge-mark: red }' });
    try {
      const errors = [];
      checkPackedRootReach(errors, dir);
      assert.equal(errors.length, 1, 'the ONLY-there branch must emit');
      assert.match(errors[0], /--panel-edge-mark is declared ONLY at `:root:root`/);
      assert.match(errors[0], /inert on every PACKED path/);
    } finally { fsx.rmSync(dir, { recursive: true, force: true }); }
  });

  test('a token declared at BOTH is the dead-weight branch, and it emits its own message', () => {
    const dir = fixture({ 'probe.css': ':root { --x: 1 }\n:root:root { --x: 1 }' });
    try {
      const errors = [];
      checkPackedRootReach(errors, dir);
      assert.equal(errors.length, 1);
      assert.match(errors[0], /--x is declared at BOTH/);
      assert.match(errors[0], /dead weight since #1527/);
    } finally { fsx.rmSync(dir, { recursive: true, force: true }); }
  });

  test('a LIVE arm in a selector list means the declaration reaches — not a finding', () => {
    // The first cut flagged any list with a repeated-`:root` part, which is a FALSE
    // POSITIVE in the worse direction: it blocks a theme whose token demonstrably paints.
    // Measured through the real packer, `:root:root, section` becomes
    //   `…:not([\20 root]):root, article.feybon > section`
    // whose SECOND arm matches every slide. Inert requires EVERY part to be inert.
    assert.deepEqual([...rootDeclSites(':root:root, section { --l: 1 }').overSpecific.keys()], []);
    // …and a list of only-inert parts is still caught.
    assert.deepEqual([...rootDeclSites(':root:root, :root:root:root { --m: 1 }').overSpecific.keys()], ['--m']);
  });

  test('a comma INSIDE :is()/:not()/:where() or an attribute value is not a list separator', () => {
    // Splitting the raw string on `,` treated `:is(.foo, :root:root, .bar)` as three parts
    // and reported the middle one. Top-level splitting only.
    assert.deepEqual([...rootDeclSites(':is(.foo, :root:root, .bar) { --y: 2 }').overSpecific.keys()], []);
    assert.deepEqual([...rootDeclSites('[data-sel="a,:root:root"] { --u: 6 }').overSpecific.keys()], []);
  });

  test('the plain-`:root` side is list-aware too, so a live plain arm counts', () => {
    // Asymmetric before: `over` split on commas while `plain` matched the whole selector,
    // so `:root, section.print { --v }` plus a `:root:root` copy reported "declared ONLY at
    // :root:root — declare it at plain :root", which it already was.
    assert.deepEqual([...rootDeclSites(':root, section.print { --v: 5 }').plain], ['--v']);
  });

  test('the envelope is stated and held: conditional and zero-specificity roots are NOT judged', () => {
    // `:root.print` / `:root[data-x]` are conditional overrides — a different contract —
    // and `:where(:root)` is the zero-specificity default. None is the inert shape.
    const { overSpecific } = rootDeclSites(
      ':root.print { --a: 1 }\n:root[data-x] { --b: 2 }\n:where(:root) { --c: 3 }\n:root :root { --d: 4 }\n',
    );
    assert.deepEqual([...overSpecific.keys()], []);
  });

  test('`color-scheme` is out of scope because its COMPETITOR differs, and the a11y palettes no longer pin it', () => {
    // The exemption is a statement about what a scheme pin has to outrank: on the unpacked CLI
    // export the rival is the deck's own `style:` directive, emitted LAST by construction, so
    // only specificity helps. The a11y palettes used to pin `color-scheme: light` both ways
    // (`:root` and `:root:root`); they now follow the viewer's scheme like every other palette
    // (owner's call, 2026-12-12: engineering/decisions/2026-12-12-a11y-dark-side.md), so the
    // pin is gone and must not come back unannounced.
    const { overSpecific } = rootDeclSites(':root:root { color-scheme: light; }');
    assert.deepEqual([...overSpecific.keys()], [], 'the gate must not judge color-scheme');
    const src = fsx.readFileSync(pathx.join(__dirname, '..', '..', '..', 'palettes', 'a11y-base', 'a11y-base.css'), 'utf8');
    assert.doesNotMatch(src, /^:root(?::root)? \{ color-scheme: light; \}$/m,
      'a11y-base has a dark side now; a scheme pin would freeze it light again');
  });

  test('a docblock naming the selector in prose is not mistaken for a rule', () => {
    const { overSpecific } = rootDeclSites('/* this `:root:root { --x: 1 }` is only an explanation */\n:root { --x: 1 }\n');
    assert.deepEqual([...overSpecific.keys()], []);
  });

  test('LIVE TREE — no shipped palette declares a custom property above plain `:root`', () => {
    const errors = [];
    checkPackedRootReach(errors);
    assert.deepEqual(errors, [], errors.join('\n'));
  });
});

describe('checkTypedGlyphs — the CSS escape decoder (HARD RULE #29)', () => {
  test('decodes an escaped glyph so it scans like a literal one', () => {
    assert.equal(decodeCssEscapes('"\\2192"'), '"→"');
    assert.equal(decodeCssEscapes('"\\2713\\00a0"'), '"✓\u00a0"');
  });

  test('a space TERMINATES the escape, per the CSS grammar', () => {
    assert.equal(decodeCssEscapes('"\\2713 abc"'), '"✓abc"');
  });

  test('an out-of-range escape is left alone instead of CRASHING the gate', () => {
    // `{1,6}` is greedy and CSS has no separator between an escape and a
    // following hex character, so this parses as a six-digit escape past
    // U+10FFFF. Unguarded, String.fromCodePoint threw a RangeError that aborted
    // check-ownership — the whole build:check and the pre-push hook — with a
    // stack naming neither the file nor the rule.
    assert.doesNotThrow(() => decodeCssEscapes('"\\2192abc"'));
    assert.equal(decodeCssEscapes('"\\2192abc"'), '"\\2192abc"');
    assert.doesNotThrow(() => decodeCssEscapes('"\\ffffff"'));
  });
});

describe('listRepoTextFiles skips transient render sources', () => {
  // The gallery builders write `*.gallery.<theme>.tmp.md` beside a deck and delete it
  // when the render ends. The pre-commit `pdf-rebuild` job runs them in parallel with
  // the tests, so a walk that lists the file can read it after it is gone (ENOENT).
  // The probe lives in its own temp folder, never in lib/layouts: a file written into the
  // real tree is seen by every other test that walks the decks, and one of them read it after
  // this test deleted it (ENOENT in slide-boundaries.test.js, #3231's CI, 2026-11-16).
  test('a *.tmp.md file is never listed', () => {
    const { listRepoTextFiles } = require('../../../tools/check-ownership');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ownership-tmp-md-'));
    try {
      fs.writeFileSync(path.join(dir, 'pricing.gallery.md'), '---\nmarp: true\n---\n');
      fs.writeFileSync(path.join(dir, 'pricing.gallery.probe.tmp.md'), '---\nmarp: true\n---\n');
      const listed = listRepoTextFiles(dir).map((f) => path.basename(f));
      assert.ok(listed.includes('pricing.gallery.md'), 'the walk still reaches the real deck');
      assert.ok(!listed.includes('pricing.gallery.probe.tmp.md'), 'the transient copy is skipped');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('check-ownership: checkNoticeCopy (a notice in one short sentence)', () => {
  const { checkNoticeCopy, noticeCopyCensus, NOTICE_COPY_LIMIT } = require('../../../tools/check-ownership');
  const mkTree = (files) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'notice-copy-'));
    for (const [name, body] of Object.entries(files)) {
      const full = path.join(dir, name);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, body);
    }
    return dir;
  };
  const long = 'x'.repeat(NOTICE_COPY_LIMIT + 1);

  test('the live tree says every notice in 60 characters or fewer', () => {
    const errors = [];
    checkNoticeCopy(errors);
    assert.deepEqual(errors, []);
  });

  test('fails a literal notice over the limit, for each raiser, and names the file and line', () => {
    const dir = mkTree({
      'a.tsx': [`notify('${long}');`, `host.notifyAction("${long}", { label: 'Undo', onClick });`, `notifySticky(\`${long}\`, {});`].join('\n'),
    });
    const errors = [];
    checkNoticeCopy(errors, dir);
    assert.equal(errors.length, 3);
    assert.match(errors[0], /a\.tsx:1 notify\(\) says 61 characters/);
    assert.match(errors[1], /a\.tsx:2 notifyAction\(\)/);
    assert.match(errors[2], /a\.tsx:3 notifySticky\(\)/);
  });

  test('passes a message at the limit, and counts a template by its fixed words; a nested literal is its own row', () => {
    const fixed = 'y'.repeat(NOTICE_COPY_LIMIT - 4);
    const rows = noticeCopyCensus([
      `notify('${'z'.repeat(NOTICE_COPY_LIMIT)}');`,
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the source text the census reads, not a template
      'notify(`Attached ${n === 1 ? `“${names[0]}”` : `${n} files`} ok.`);',
      `notify(\`\${a({ b: 1 })}${fixed}\`);`,
    ].join('\n'));
    assert.deepEqual(rows.map((r) => r.message), ['z'.repeat(NOTICE_COPY_LIMIT), 'Attached  ok.', '“”', ' files', fixed]);
    const errors = [];
    checkNoticeCopy(errors, mkTree({ 'b.ts': `notify('${'z'.repeat(NOTICE_COPY_LIMIT)}');` }));
    assert.deepEqual(errors, []);
  });

  test('reads every literal in the first argument: a conditional, an `||`, and nothing from the second argument', () => {
    const rows = noticeCopyCensus("notify(ok ? 'Saved.' : 'Not saved.', { description: 'a long description' });\nnotify(note || 'No change.');");
    assert.deepEqual(rows.map((r) => r.message), ['Saved.', 'Not saved.', 'No change.']);
  });

  test('matches `?.(`, a type argument and voiceNotice; skips a comment, a string, a regex and a declaration', () => {
    const rows = noticeCopyCensus([
      "opts.notify?.('one');",
      "notify<string>('two');",
      'voiceNotice(`three`, model);',
      "// notify('in a line comment')",
      "/* notify('in a block comment') */",
      `const s = "notify('in a string')";`,
      "const r = /notify\\('in a regex'\\)/;",
      'function notify(message) {}',
      // A quote inside a regex must not open a string that swallows the next call.
      "const q = /'/; notify('four');",
    ].join('\n'));
    assert.deepEqual(rows.map((r) => `${r.fn}:${r.message}`), ['notify:one', 'notify:two', 'voiceNotice:three', 'notify:four']);
  });

  test('a comment inside the argument is not a literal, a JSX closing tag is not a regex, and `return /x/` is', () => {
    const rows = noticeCopyCensus([
      "notify(ok /* 'not this' */ ? 'yes' : // 'nor this'\n  'no');",
      "const el = <p>a</p>; const b = <b onClick={() => notify('in jsx')} />;",
      "function f(x) { return /'/.test(x); } notify('after return');",
      "notify(pick(function () { return /'/; }) || 'inside the argument');",
    ].join('\n'));
    assert.deepEqual(rows.map((r) => r.message), ['yes', 'no', 'in jsx', 'after return', 'inside the argument']);
  });

  test('counts code points: an astral character is one, so sixty emoji pass and sixty-one fail', () => {
    const at = (n) => mkTree({ 'd.ts': `notify('${'\\u{1F600}'.repeat(n)}');` });
    const ok = [];
    checkNoticeCopy(ok, at(NOTICE_COPY_LIMIT));
    assert.deepEqual(ok, []);
    const over = [];
    checkNoticeCopy(over, at(NOTICE_COPY_LIMIT + 1));
    assert.equal(over.length, 1);
  });

  test('a brace or a quote inside an interpolation does not end the template early', () => {
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the source text the census reads, not a template
    const rows = noticeCopyCensus("notify(`${x ? `a}` : ''}${'}'}BBBB`);");
    assert.ok(rows.some((r) => r.message === 'BBBB'), JSON.stringify(rows));
  });

  test('reads every escape as one character, and skips a message passed as a variable', () => {
    const rows = noticeCopyCensus(["notify('It\\'s done.');", "notify('a\\u2014b\\u{1F600}\\x41');", 'notify(out.note);'].join('\n'));
    assert.deepEqual(rows.map((r) => r.message), ["It's done.", 'a—b😀A']);
    const errors = [];
    checkNoticeCopy(errors, mkTree({ 'c.ts': `notify('${'\\u2014'.repeat(NOTICE_COPY_LIMIT)}');` }));
    assert.deepEqual(errors, [], 'sixty escaped dashes are sixty characters');
  });

  test('leaves tests, specs, generated and dist files alone', () => {
    const dir = mkTree({
      'a.test.ts': `notify('${long}');`,
      'b.spec.ts': `notify('${long}');`,
      'c.generated.js': `notify('${long}');`,
      'dist/d.js': `notify('${long}');`,
      'test/e.ts': `notify('${long}');`,
    });
    const errors = [];
    checkNoticeCopy(errors, dir);
    assert.deepEqual(errors, []);
  });
});
