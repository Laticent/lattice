# Fuoco

**One focus for every panel showing a document.**

An editor, an outline, a preview and a minimap are four panels of one document, and each needs
to know where the reader is. Wire them to each other and every new panel multiplies the echo
loops. Fuoco gives them one focus hub instead: panels **report** facts, **ask** for moves, and
**hear** only the changes they care about.

*Fuoco* is Italian for "focus". It knows nothing about what a document is. You hand it an
**outliner** that cuts text into units and parts: slides, chapters, timed cues, functions,
notebook cells. It is framework-free with zero dependencies; React is an optional adapter.

Live demo: `/libraries/fuoco/` on the docs site, with a guide beside it at `/libraries/fuoco/learn/`. Design and
measurements: [`engineering/decisions/2026-10-15-fuoco-focus-sync.md`](https://github.com/Laticent/feybon/blob/main/engineering/decisions/2026-10-15-fuoco-focus-sync.md).

## Install

```sh
npm i @laticent/fuoco
```

React is an optional peer, needed only for `@laticent/fuoco/react`.

## Sixty-second start

```ts
import { byHeadings, createFocusHub, createTextOutliner, revealOffset } from '@laticent/fuoco';

// One hub per document. The outliner says what a unit and a part are: here, `#` and `##`.
const hub = createFocusHub({ outliner: createTextOutliner(byHeadings({ unit: 1, part: 2 })) });

// The editor reports what it knows: its text, and its caret.
editor.onChange((text, span) => hub.update(text, { span, by: 'editor' }));
editor.onCaret((head) => hub.report('editor', { head }));

// …and moves when another panel navigates. It never hears its own moves.
hub.subscribe(
  (f) => f,
  (f) => { if (f.cause === 'nav' || f.cause === 'pick') editor.reveal(revealOffset(hub.outline()!, f)); },
  { ignoreOrigin: 'editor', equals: (a, b) => a.seq === b.seq },
);

// The outline asks for moves, and redraws only when the focused part changes, once a frame.
outline.onPick((unitIndex, part) => hub.go('outline', { unitIndex, part }));
hub.subscribe((f) => f.flat, (flat) => outline.highlight(flat), { lane: 'frame' });
```

In React, a component re-renders only when the value it selects changes:

```tsx
import { useFocus } from '@laticent/fuoco/react';
const flat = useFocus(hub, (f) => f.flat);
```

## The model

A document is text cut into **units**, and each unit into one or more **parts**. Units carry
ids that survive edits: an edit inside a unit keeps its id, and an outliner may carry ids by text
through a structural edit too (Feybon's does, so a slide moved, added before or deleted around
keeps its own, and of two identical slides the one you type in keeps its own). Parts are addressed by their position inside a unit. A **flat**
number counts parts across the whole document, which is what a reader counts.

| Domain | Unit | Part |
|---|---|---|
| A Markdown document | `#` section | `##` heading |
| A slide deck (Feybon) | authored slide | rendered slide (heading split) |
| A transcript | timed cue | — |
| A code file | top-level function or class | method |
| A notebook | cell | output |

An **outliner** turns text into an `Outline` and keeps it current:

```ts
interface Outliner { update(prev: Outline | null, text: string, opts?: { span?: EditSpan }): Outline }
```

It must return `prev` itself when the text is unchanged. Fuoco ships one for plain text,
`createTextOutliner({ units, parts?, dropEmpty? })`, with three splitters:

- `byPattern(/^\[\d\d:\d\d\]/)`: every line the pattern matches opens a unit.
- `byHeadings({ unit: 1, part: 2 })`: Markdown ATX headings, fenced code skipped.
- `byBlankLines()`: paragraphs.

A host with its own parser writes its own outliner. The exported helpers do the bookkeeping:
`carryIds` keeps ids through an edit, `diffSpan` finds the edit when the editor does not say,
`nextUnitId`, `nextRevision` and `partBaseOf` finish the outline. Feybon's slide outliner
is one of these, over a document model of its own (Lente): the ids are the model's, which the hub
holds as opaque keys, and when an edit removes a unit the outline's `land` names the unit a reader
on it goes to. Without `land`, the hub lands on the unit now at the removed one's position.

## The hub

| Call | What it does |
|---|---|
| `update(text, { span?, by?, duringRender?, land? })` | Feed the text. Returns the outline revision; equal text is a no-op. `land` names the unit a reader on a removed unit goes to; it wins over the outline's own `land`. |
| `report(origin, { head, anchor?, line?, rev?, quiet? })` | A panel's caret moved. A report against an older `rev` is dropped. `quiet` marks the caret move a reveal made. |
| `reportUnit(origin, { unitIndex, part?, line?, rev?, quiet? })` | A panel without offsets (a form, a card editor, a scrolled preview) says which unit it is on. `quiet` is for a panel that moved itself to follow the focus (a programmatic scroll and the reflow after it): it never publishes and never cancels a pending move, so a panel that cannot centre the focused unit cannot pull the focus away. |
| `go(origin, target, { after? })` | Navigate to `{ unit }`, `{ unitIndex, part }` or `{ flat }`, optionally a `page`. With `after`, wait for exactly that text. |
| `step(origin, 'next' \| 'prev' \| 'first' \| 'last', { only?, pages? })` | Pages of the rendering first, then parts, then units. `only` (unit ids) limits it to the units a reader lens shows. |
| `pages(origin, { unit, part, count, shown, canSplit? })` | The rendering panel reports how many pages the focused part has. |
| `pick(origin, { unit, start, end, kind })` | A rendered element was picked; its source span becomes the selection. |
| `subscribe(select, listener, { lane?, ignoreOrigin?, equals?, edits? })` | Hear changes to `select(focus)`, on a lane. Returns an unsubscribe. With `edits: true`, also hear an edit that leaves the focus in place (typing inside the focused part), which otherwise refreshes the focus silently: for a panel that draws the text itself, like a preview. |
| `get()` · `outline()` · `stats` · `flush()` · `cancelWaiting()` | Read the focus and outline, count publications, drain lanes (tests), drop a waiting step. |

`Focus.cause` says what moved it: `caret`, `nav`, `page`, `pick`, `edit`, `load` or `report`.
An editor reveals on `nav` and `pick`, and leaves its own caret alone on the rest.

**Lanes.** `sync` delivers at once, for state. `frame` (the default) delivers the latest focus
once per animation frame, for DOM work: a held key that crosses three parts in a frame moves a
panel once. `idle` delivers when the browser is idle, for saving and presence. Pass a
`scheduler` to `createFocusHub` to run the lanes somewhere other than a browser.

## Lines, columns and section names

Offsets are what the hub speaks; editors speak lines. `place.ts` converts, over a line table built once
per outline snapshot (lines split on `\n`; 1-based lines, 0-based columns):

| Call | What it does |
|---|---|
| `lineAt(outline, offset)` · `offsetAt(outline, line, col?)` · `lineEnd(outline, line)` · `lineCount(outline)` | Offset ↔ line and column, clamped into the text. |
| `placeAt(outline, offset)` | `{ offset, line, col, unit, part, flat, kinds }`, or null for an empty outline. |
| `rangeOf(outline, unit, part?)` · `extentOf(outline, from, to)` | A section's `{ from, to, fromLine, toLine }`; `toLine` is the last line that holds text. |
| `focusPlace(hub)` | The focus as a `Place`: the caret when a panel reported one, else the start of the focused part. A function, not a hub method, so a host that never asks for lines does not carry the line table. |

`Outline.kinds` is the host's name for its two levels (`{ unit: 'slide', part: 'page' }`; pass `kinds` to
`createTextOutliner` for `'chapter'` and `'paragraph'`). Without it a place says `unit` and `part`.

## Aligning two panels

An editor and a preview show the same sections at different sizes, so a ratio of their scroll positions
drifts and a jump at each section boundary is jarring. `align.ts` is a map between the two scroll positions
that keeps the **sections** level: the first at the top, the last at the bottom, every one between centered in
both. That is one rule: each section's centered scroll position, clamped into the panel's scroll range (the first
and last cannot be centered, so they clamp to the ends). The pairs are anchors, joined by straight lines, so
the map is continuous, monotone and exact at both ends. Text and picture are level section for section, never
line for line.

| Call | What it does |
|---|---|
| `PanelLayout` | One panel: `tops` and `bottoms` of each section in its scroll coordinates, its `viewport` and `content` size. Both panels describe the same sections in the same order. |
| `createScrollMap(a, b)` | `{ toB(scrollA), toA(scrollB) }`. |
| `sectionAt(layout, scroll)` | The section a panel is on: the one centered nearest, the first at the top, the last at the end. |
| `anchorsOf(a, b)` · `centeredAt(layout, i)` · `maxScroll(layout)` | The pairs, a section's centered position, the furthest a panel scrolls. |

A host that scrolls two panes with it also needs an echo guard: setting a pane's scroll makes that pane
scroll, so remember where the move landed and drop the event that arrives there.

## Which section a reader scrolled to

A panel that scrolls with no caret moving (a reader turning pages in an editor) still has a section it is on. `read.ts`
names it, so the host can say so with `reportUnit` and every other panel follows:

| Call | What it does |
|---|---|
| `readingLine(layout, scroll, offset?)` | The reading line in scroll coordinates: `READ_LINE` (40 px) under the top. Give the panel room past its end so its last section can reach the line. |
| `readingSection(tops, line, current?, hysteresis?)` | The section at the line; `current` keeps the line while it stays within `READ_HYSTERESIS` (16 px) of its extent, so a boundary on the line does not flicker. |
| `readSection(layout, scroll, current?)` | Both at once. |

Report only the READER's scroll, never one the host made to follow the focus: a reveal read back as a request fights the
reader. Feybon's rule for that (`lib/reader-intent.ts`, `lib/reading-follow.ts`) is a wheel, touch, scrollbar press or
paging key on the panel within 1.2 s, ended at once by another panel's navigation.

## The guarantees

| Guarantee | Mechanism |
|---|---|
| A report never cancels a move it does not replace | A report clears a pending `go(…, { after })` or waiting `step` only when it publishes. A report that agrees with the focus is not a new request. |
| A report is judged against the focus the earlier ones left | `report` and `reportUnit` run through the same guarded queue as publications, and each carries the focus sequence it was made against: if a different origin has published since, the hub drops it, the way `rev` drops a stale text report. |
| A panel never hears its own move | Each publication names its `origin`; subscribe with `ignoreOrigin`. A reveal's caret is reported `quiet`, so the hub agrees and publishes nothing. |
| A late answer never moves anyone | A report carries the `rev` it was computed against; an older one is dropped. |
| Nothing re-enters | A publication made during a delivery is queued until the delivery ends. |
| No timers | "Insert a unit, then go to it" waits for that exact text (`go(…, { after })`). |
| A list keyed by id does not remount on typing | Unit ids carry through edits; a duplicate gets a new one. |
| A subscriber runs only when its value changes | `select` + `equals`, checked per publication. |

## Tests

`hub.test.ts` drives a model (an editor, a rail and a preview) through random typing, caret
moves, rail picks, steps, deletions and late reports, and checks after every action that all
three agree. Each property has a **failing arm**, the same property run against a deliberately
broken hub, which must go red. Raise the run count with `FUOCO_RUNS=5000`.
`text-outline.test.ts` covers the splitters, id carrying and the change span.
`deck-outline.test.ts` holds Feybon's incremental outliner to a full build on every committed
deck.

## Boundaries

The core imports nothing outside this folder, and only `react.ts` imports React
(`checkFuocoBoundary` in `tools/check-ownership.js`). `npm run fuoco-lib:build` builds the
package; `npm run check:fuoco` (in `docs/`) typechecks the core on its own.

## License

Apache-2.0. The full text ships as `LICENSE` in the package, and the copyright notice as `NOTICE`.
Which part of Feybon is under which license: [`LICENSING.md`](https://github.com/Laticent/feybon/blob/main/LICENSING.md).
