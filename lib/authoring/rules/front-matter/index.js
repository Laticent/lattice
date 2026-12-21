// The front-matter register family (engineering/decisions/2026-11-13-squadra-replaces-lint-core.md §7 step 4, the first
// family): every deck register that takes one value from a closed list, as a `deck/` rule on `lattice-deck`'s `fm-key`
// nodes. One row per rule; ./register-value.js is the reading they share, and its header says what `pick` and `value`
// mean. Each row's message and hint are lint-core's, word for word, because the reference diff compares the message.
//
// The rest of the front-matter rules (the bookends, render targets, the deck `class:`, `fit:`, `chart-finish:`, `backdrop:`,
// the axis registers, setting keys and values, `duplicate-key`, the typography override, `fonts:`/`images:`) read more
// than one value or more than one line, and move in the family's next commit
// (followups.d/3042-p1-squadra-front-matter-register-family.md).
//
// Pure and fs-free: the Studio bundles the ruleset.

const { registerValueRule } = require('./register-value');
// A `finish:` word that names a drawing: the `drawing:` word it moved to (lint-core reads the same table).
const { drawingFromFinish } = require('../../../core/resolve-drawing');

const useOneOf = (names) => `Use one of: ${names.join(', ')}.`;
const setTo = (key) => (names) => `Set front-matter \`${key}:\` to one of: ${names.join(', ')}.`;

const BARE = { pick: 'loose', value: 'bare' };

const ROWS = [
  {
    ...BARE, name: 'unknown-finish', key: 'finish', vocab: 'finishNames',
    message: (v) => `'${v}' isn't a valid \`finish:\` value — the deck ignores it and draws no backdrop.` + (drawingFromFinish(v) ? ` '${v}' moved to \`drawing:\`.` : ''),
    hint: (names, v) => (drawingFromFinish(v) ? `Write \`drawing: ${drawingFromFinish(v)}\` instead.` : useOneOf(names)),
  },
  { ...BARE, name: 'unknown-drawing', key: 'drawing', vocab: 'drawingNames', message: (v) => `'${v}' isn't a valid \`drawing:\` value — the deck ignores it and uses the \`clean\` drawing.`, hint: useOneOf },
  { ...BARE, name: 'unknown-claim', key: 'claim', vocab: 'claimNames', message: (v) => `'${v}' isn't a valid \`claim:\` value — the deck ignores it and uses \`framed\`, the default.`, hint: useOneOf },
  { ...BARE, name: 'unknown-stamp-shape', key: 'stamp-shape', vocab: 'stampShapeNames', renamed: { bar: 'stroke' }, message: (v) => `'${v}' isn't a valid \`stamp-shape:\` value — the deck ignores it and uses the default \`tab\` shape.`, hint: useOneOf },
  { ...BARE, name: 'unknown-status-shape', key: 'status-shape', vocab: 'statusShapeNames', renamed: { rail: 'stripe' }, message: (v) => `'${v}' isn't a valid \`status-shape:\` value — the deck ignores it and uses the default \`stripe\` shape.`, hint: useOneOf },
  { ...BARE, name: 'unknown-heading-rule', key: 'heading-rule', vocab: 'headingRuleNames', message: (v) => `'${v}' isn't a valid \`heading-rule:\` value — the deck ignores it and uses the default heading underline.`, hint: useOneOf },
  { ...BARE, name: 'unknown-eyebrow', key: 'eyebrow', vocab: 'eyebrowNames', renamed: { bar: 'stroke' }, message: (v) => `'${v}' is not a known eyebrow value — the deck would silently render the bare label`, hint: setTo('eyebrow') },
  { ...BARE, name: 'unknown-headline-align', key: 'headline-align', vocab: 'headlineAlignNames', message: (v) => `'${v}' isn't a valid \`headline-align:\` value — the deck ignores it, and each layout keeps its own heading alignment.`, hint: useOneOf },
  // lint-core never attached a suggestion to `slide-corners:` (`slide-corners: round` is two edits from `rounded`, past the bound
  // for a five-letter word, so it would rarely fire); the row keeps it without one rather than invent a fix.
  { ...BARE, name: 'unknown-slide-corners', key: 'slide-corners', vocab: 'slideCornersNames', suggest: false, message: (v) => `'${v}' is not a known corners value — the deck would silently render square`, hint: setTo('slide-corners') },
  { ...BARE, name: 'unknown-card-lift', key: 'card-lift', vocab: 'cardLiftNames', message: (v) => `'${v}' is not a known lift value — the deck would silently render flat`, hint: setTo('card-lift') },
  { ...BARE, name: 'unknown-split', key: 'split', vocab: 'splitNames', message: (v) => `'${v}' isn't a valid \`split:\` value — the deck ignores it and uses \`headings\`, which also starts a slide at each extra \`#\` or \`##\`.`, hint: useOneOf },
  { pick: 'loose', value: 'scalar', name: 'unknown-inline-code', key: 'inline-code', vocab: 'inlineCodeNames', message: (v) => `'${v}' is not a known inline-code value — the deck would keep rendering pills and marks`, hint: setTo('inline-code') },
  {
    pick: 'loose', value: 'venue', name: 'unknown-venue', key: 'venue', vocab: 'venueNames',
    message: (v) => `'${v}' is not a known venue — the deck would silently render at its default size`,
    hint: (names) => `Set front-matter \`venue:\` to one of: ${names.join(', ')} (4–6 people is huddle, 10–30 is conference, 50 or more is hall).`,
  },
  // Only a near miss of a theme (lib/core/settings-block-fold.js `themeLineKind`): a palette name, or a word close to no
  // theme, is the key's old meaning, which `key-renamed` moves to `palette:`, so one line has one fixer.
  { pick: 'top', value: 'scalar', name: 'unknown-theme', key: 'theme', vocab: 'themeNames', leaveTo: 'paletteNames', nearOnly: true, message: (v) => `'${v}' isn't a theme, but it is close to one — the deck ignores it, and no theme is applied.`, hint: useOneOf },
  { pick: 'loose', value: 'scalar', name: 'unknown-pace', key: 'pace', vocab: 'paceNames', message: (v) => `'${v}' isn't a valid \`pace:\` value — the deck ignores it, and playback uses each viewer's own setting.`, hint: useOneOf },
  { pick: 'loose', value: 'scalar', name: 'unknown-delivery', key: 'delivery', vocab: 'deliveryNames', message: (v) => `'${v}' isn't a valid \`delivery:\` value — the deck ignores it and uses \`restrained\`, the default.`, hint: useOneOf },
  { pick: 'top', value: 'scalar', name: 'unknown-color-mode', key: 'color-mode', vocab: 'colorModeNames', message: (v) => `'${v}' isn't a valid \`color-mode:\` value — the deck ignores it and uses the theme's default colors.`, hint: useOneOf },
];

const rules = ROWS.map(registerValueRule);

module.exports = { rules, ROWS };
