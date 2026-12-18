// Fuoco — one focus for every panel of a document. Where the reader is (unit, part, page,
// caret, picked element), and who needs to hear that it moved. See README.md.
//
// The core imports nothing outside this folder. A host plugs in its own document model as an
// OUTLINER: ./text-outline.ts covers plain text and Markdown; a host with its own parser writes its own,
// as Lattice does for slides. The React adapter is `fuoco/react`.

export type { PanelLayout, ScrollMap } from './align.js';
export { anchorsOf, centeredAt, createScrollMap, maxScroll, sectionAt } from './align.js';
export type { Cause, ElementAddr, Focus, FocusHub, FocusHubOptions, HubStats, Lane, Origin, Scheduler, StepAction, StepOptions, SubscribeOptions, Target } from './hub.js';
export { createFocusHub, revealOffset } from './hub.js';
export type { EditSpan, Kinds, Outline, Outliner, PartRef, Unit, UnitId } from './outline.js';
export { carryIds, diffSpan, flatPart, mapOffset, nextRevision, nextUnitId, partAt, partBaseOf, partCount, partEnd, partOfFlat, partStart, partText, spanHolds, unitAt, unitIndexOf, unitText } from './outline.js';
export type { Extent, Place } from './place.js';
export { extentOf, focusPlace, lineAt, lineCount, lineEnd, offsetAt, placeAt, rangeOf } from './place.js';
export { READ_HYSTERESIS, READ_LINE, readingLine, readingSection, readSection } from './read.js';
export type { TextOutlinerOptions } from './text-outline.js';
export { byBlankLines, byHeadings, byPattern, createTextOutliner } from './text-outline.js';
