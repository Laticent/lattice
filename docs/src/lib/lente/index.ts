// Lente — the public surface. Framework-free, zero-dependency, no DOM: give it deck slides + a lens
// registry, get back the ordered slide subset a reader chose — but ONLY a subset a human approved.
// The read path (project) is a different module from the suggester (suggest) and cannot import it, so
// no machine proposal can reach a reader unvetted. See the design ADR:
// engineering/decisions/2026-07-13-lente-reader-lenses.md
//
// (lente, Italian: lens — matching vetrina "shop window", cadenza, suono.)


// The Doc — one open document, immutable per revision, advanced by `type` (engineering/decisions/
// 2026-12-11-lente-deck-state-machine.md §2.2, §8.1). A host plugs in a `DocAdapter`; Lattice's is lib/core/lente-host.mjs.
export type { Address, ApplyOptions, DocEdit, DocWriter, Identity, Op, OpCode, OpReceipt, Refusal } from './apply.js';
// Approval v2 and select over a Doc (2026-12-11 note §3.2, §4): membership, the v2 hash, eligibility, the migration rule.
export { APPROVAL_V2, approvalHashV2, approvedUnderOldRule, docLensEligibility, docReaderLenses, lensMembers, resolvedLayout, usesV2Fields } from './approve.js';
export type { LensView } from './builder.js';
// Fluent READ-PATH front door — sugar over ./project (collect (slides, registry, lensId) once, pick
// a terminal). Read-only by construction: no `.approve()`/`.suggest()`, never imports the suggester.
export { lens } from './builder.js';
// Compose — slides a lens makes from two panes, named by derived address (note §3.4).
export type { ComposedSlide, ComposePins, ComposePlan } from './compose.js';
export { ADDRESS_SEP, addressOf, addressParts, composedContent, composePlan, emitCompose, followCompose, parseCompose, pinCompose } from './compose.js';
// The Doc — one open document, immutable per revision, advanced by `type` here and by `applyOps` from
// `@laticent/lente/apply` (engineering/decisions/2026-12-11-lente-deck-state-machine.md §2.2, §8.1). A host plugs in a
// `DocAdapter`; Lattice's is lib/core/lente-host.mjs.
export type { Applied, Change, CutComposed, DeckSource, Doc, DocAdapter, DocCut, DocGroup, DocRules, DocUnit, EditSpan, LensId, Outline, OutlineGroup, OutlineUnit, Page, PageRef, PagesOptions, SlideId, SourceUpdate, UnitOutline, UnitReader, UnitSpan } from './doc.js';
export { openDoc, pages, rendered } from './doc.js';
// Content-hash primitive (exposed for host-side approval flows + tests).
export { sha256Hex } from './hash.js';
// Materialize — one lens out as its own deck, withheld rather than hidden (2026-12-11 note §5.2).
export type { HandedLens, Materialized, MaterializeReason } from './materialize.js';
export { handOver, lensKeep, materialize, previewLens } from './materialize.js';
// Read path — pure, deterministic, never reaches the suggester.
export { approvalHash, deeperLens, ladderRungs, lensEligibility, lensEscapees, lensIndices, lensKind, lensPairs, lensSlides, readerLenses } from './project.js';
// Registry — parse / emit / upsert the front-matter `lenses:` block (Lente is its sole writer).
export { emitRegistry, emitRegistryDelta, isPristineInherited, lensRegistryUnchanged, parseLensRegistry, upsertLensRegistry } from './registry.js';
// Suggest path — a SEPARATE module; pure, no AI, proposes membership, writes nothing.
export { catalogFromComponents, type SlideClassReader, suggestMembership } from './suggest.js';
// Tags — the per-slide membership carrier.
export { applyTag, commentLensCarrier, type LensTagCarrier, parseSlideTags, parseTagsWith, setLensTagCarrier, taggedLensIds } from './tags.js';
export type {
	ComponentCatalog,
	ComponentInfo,
	Diagnostic,
	DiagnosticLevel,
	LensBase,
	LensDef,
	LensKind,
	LensLayout,
	LensProjection,
	LensRegistry,
	LensSelect,
	LensSlide,
	SlideTags,
	Suggestion,
	WorkspaceLensConfig,
} from './types.js';
export { AUTHOR_LENS_ID, BUILT_IN_LENS_IDS, CHAT_LENS_ID, FULL_LENS_ID, isAuthorSideLens, isBuiltInLens } from './types.js';
// Validators + the base-flip rewriter.
export { rebaseLensTags, unknownLensTokens, validateLadder, validateRegistry } from './validate.js';
