"use client"

import * as React from "react"
import { flushSync } from "react-dom"
import { type Layout, type LayoutChangedMeta, useGroupRef, usePanelRef } from "react-resizable-panels"
// The storage FORMAT lives in its own dependency-free module because the Studio's pre-paint
// shell has to read it before React exists (#1495). This hook owns the behavior; it does not
// own the shape of the strings.
import { bucketFor, collapseKeyFor, SPLIT_RESIZE_SETTLED } from "./split-storage"
import { useIsomorphicLayoutEffect } from "./use-isomorphic-layout-effect"

// Shared resizable-workspace state for the Playground + Studio, backed by
// react-resizable-panels v4 (2026-07-19 splitter migration). It presents the
// SAME surface the hand-rolled useSplit did — `{ collapsed, dragging, expand,
// collapse, reset }` — so the ~20 consumer call sites keep working; only the
// render (a <ResizablePanelGroup> instead of a CSS grid) changes.
//
// The library owns pointer capture, keyboard/ARIA, and the visible handle. The
// consumer owns the two things no splitter solves — the srcdoc preview-iframe
// pointer shield and the FIT re-fit — via onDragStart/onDragEnd (suspend the FIT
// agent on the first layout change of a drag, re-fit once on release) and
// onCollapse/onExpand/onSettle.
//
// PERSISTENCE is hand-rolled (NOT useDefaultLayout, whose v4.12 save/restore
// paths key storage differently and never round-trip). It saves the FULL group
// layout — EVERY panel's size, so the Studio's Settings/Assistant column widths
// persist alongside the editor|preview ratio — keyed by `configKey` (which panels
// are present), so each Studio configuration (Coach open, Library open, bare
// Write, …) keeps its own remembered widths. Restore has TWO tiers (#1553):
//   · a `client:only` consumer opts into the SEED by passing `clientOnlyPanelIds`, and the
//     saved layout becomes the group's `defaultLayout` — it initializes at the remembered
//     widths and the default share is never laid out at all;
//   · every consumer gets the BACKSTOP — groupRef.setLayout from a LAYOUT effect, so it lands
//     before the browser paints, re-asserted until the group reports it back.
// A hydrated (server-rendered) consumer gets the backstop ONLY. `defaultLayout` reaches the
// panel's inline style during render, and React 19 does not patch inline-style hydration
// mismatches, so seeding one freezes its flex-basis permanently — see `clientOnlyPanelIds`.
// Collapse is sessionStorage (survives reload, not a new tab), restored via
// panelRef.collapse().

export type SplitSide = "a" | "b"

type LayoutMap = Record<string, number>
type LayoutStore = Record<string, LayoutMap>


/**
 * How long the BACKSTOP restore keeps trying, in ms.
 *
 * A deadline rather than a frame count on purpose. Frames are exactly what is scarce here —
 * on the Studio the group settles behind a ~505KB engine fetch — so a budget of "ten frames"
 * can expire in a tenth of a second on an idle page or take most of a second on a busy one:
 * the wrong unit for "has this group settled yet".
 *
 * 3s is a ceiling, not an expectation. The loop stops the moment the group reports the saved
 * layout back (usually the first attempt, and on a fresh load `defaultLayout` has already
 * done the job before this runs at all). It only runs to the end for a group that never
 * measures — mounted under `display:none` for the whole session — at the cost of one
 * canceled frame callback.
 */
const RESTORE_DEADLINE_MS = 3000

/**
 * How many times the backstop re-asserts the saved layout before accepting what it gets.
 *
 * It re-asserts at all because a `setLayout` issued while the library is still initializing is
 * DISCARDED, silently and by design: the group's imperative `setLayout` returns the current
 * layout without emitting while `defaultLayoutDeferred` is set, and the group listener
 * suppresses `onLayoutChanged` in the same state. That is precisely the window a LAYOUT effect
 * lands in — which is the price of running before paint. So the backstop cannot treat "I called
 * setLayout" as done; it re-asserts until the group reports the target back. Removing this and
 * re-running the suite is what proved it load-bearing: the Playground stopped restoring at all
 * (472px dragged, 672px after reload).
 *
 * It stops after a few because the group may legitimately refuse: a saved share below a pane's
 * px minimum is CLAMPED, so the reported layout will never equal the target and re-asserting
 * would just burn frames arguing with the clamp. Eight is far more than the one or two an
 * initializing group needs, and still ends promptly.
 */
const RESTORE_MAX_ATTEMPTS = 8

/** Layouts agree to within half a percent — tolerance for the library's own rounding. */
function layoutsMatch(a: LayoutMap, b: LayoutMap): boolean {
	const ids = Object.keys(b)
	if (ids.length !== Object.keys(a).length) return false
	return ids.every((id) => typeof a[id] === "number" && Math.abs(a[id] - b[id]) < 0.5)
}

/**
 * The saved layout for an EXACT panel set, or undefined if there isn't a complete one.
 *
 * Complete is the operative word: `defaultLayout` is ignored by the library unless it covers
 * every panel in the group, and a partial layout would be worse than none — so a set missing
 * even one id resolves to undefined and the panels' own defaults stand.
 */
function readSavedLayout(storageKey: string, panelIds: readonly string[] | undefined): LayoutMap | undefined {
	if (!panelIds?.length || typeof window === "undefined") return undefined
	const saved = readLayoutStore(storageKey)[bucketFor(panelIds)]
	if (!saved) return undefined
	const out: LayoutMap = {}
	for (const id of panelIds) {
		if (typeof saved[id] !== "number") return undefined
		out[id] = saved[id]
	}
	return out
}

const collapseKey = collapseKeyFor

/**
 * The persistence bucket for a layout = its panel-id set, sorted + joined. Derived
 * from the ACTUAL panels present (not a hand-maintained configKey), so a saved
 * layout can never be applied to a different panel set — the worst case of a
 * forgotten configKey extension is "no restore", never "wrong widths" (red-team F3
 * / Munger #2). `configKey` remains only the effect's re-run trigger.
 *
 * The derivation itself is `bucketFor` in ./split-storage — shared with the pre-paint
 * seed, which has to compute the same bucket from statically-known ids. This wrapper is
 * the layout-object-shaped call site the hook uses.
 */
function bucketOf(layout: Record<string, unknown>): string {
	return bucketFor(Object.keys(layout))
}

/**
 * Read the full per-config layout store. Sanitize-on-read: anything that isn't a plain object → {}.
 *
 * `Array.isArray` is load-bearing, not defensive noise. `typeof [] === "object"`, so an array
 * value used to pass this guard — and then `writeLayout` would do `store[bucket] = layout` on an
 * array and `JSON.stringify` would drop the non-index property, so the layout round-tripped to
 * `[1,2,3]` and EVERY save silently no-opped for the rest of that browser profile's life, with
 * no error anywhere. Reachable only by a corrupt or hand-edited value, which is exactly the kind
 * of thing that survives forever because nothing complains.
 */
function readLayoutStore(storageKey: string): LayoutStore {
	try {
		const raw = localStorage.getItem(storageKey)
		if (raw == null) return {}
		const parsed: unknown = JSON.parse(raw)
		return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as LayoutStore) : {}
	} catch {
		return {}
	}
}
function writeLayout(storageKey: string, bucket: string, layout: LayoutMap) {
	try {
		const store = readLayoutStore(storageKey)
		store[bucket] = layout
		localStorage.setItem(storageKey, JSON.stringify(store))
	} catch {
		/* private mode — the layout still applies for the session */
	}
}
function clearLayout(storageKey: string, bucket: string) {
	try {
		const store = readLayoutStore(storageKey)
		delete store[bucket]
		localStorage.setItem(storageKey, JSON.stringify(store))
	} catch {
		/* private mode */
	}
}
function readStoredCollapse(storageKey: string): SplitSide | null {
	try {
		const v = sessionStorage.getItem(collapseKey(storageKey))
		return v === "a" || v === "b" ? v : null
	} catch {
		return null
	}
}
function writeStoredCollapse(storageKey: string, side: SplitSide | null) {
	try {
		if (side) sessionStorage.setItem(collapseKey(storageKey), side)
		else sessionStorage.removeItem(collapseKey(storageKey))
	} catch {
		/* storage disabled */
	}
}

export interface UseResizableSplitOptions {
	/** localStorage key for the persisted layouts (per surface). */
	storageKey: string
	/** When false (mobile tabs own layout / Foundry hides the grid) the hook
	 *  keeps its state inert: `collapsible` stays off and nothing collapses. */
	active: boolean
	/** Editor's default share of the pair (%). The ⌘K reset target. */
	defaultRatio: number
	/** A string that CHANGES whenever the set of present panels changes — the
	 *  restore effect's re-run trigger (so a toggled panel gets its remembered
	 *  width back). The storage bucket itself is derived from the real panel ids
	 *  (see bucketOf), so this only needs to change on a config change; it can't
	 *  cause a wrong-config restore even if it under-specifies. */
	configKey: string
	/**
	 * The ideal layout for a panel set that has no SAVED layout — what a first visit, or a
	 * panel toggled into a never-dragged configuration, starts at. Receives the ids the group
	 * has right now and returns each one's percentage plus whether the editor must fold to its
	 * rail to keep every other panel at its minimum. Without it the panels' own `defaultSize`
	 * stand, which is only right when they are all one unit (mixed px + % is normalized by the
	 * library, so a px dock never opens at its px default).
	 */
	freshLayout?: (ids: string[]) => { layout: Record<string, number>; foldEditor: boolean } | undefined
	/**
	 * The person asked to expand a pane that is folded (or collapsed into a group with no room
	 * for it). The library would swap the panes instead, so the consumer makes room — it closes a
	 * dock — and the fold lifts itself on that panel-set change.
	 */
	onFoldedExpand?: (side: SplitSide) => void
	/** The ids of the panels the consumer is about to render, in any order —
	 *  **only from an island that NEVER server-renders** (`client:only`). The name carries the
	 *  constraint because passing it from a hydrated island is silently destructive, and a
	 *  comment nobody reads was not enough (#1553).
	 *
	 *  WHAT IT BUYS. It lets the saved layout be handed to the library as its `defaultLayout`,
	 *  so the group INITIALIZES at the remembered widths instead of laying out at the panels'
	 *  defaults and being corrected afterwards. The hook cannot derive the ids itself: the only
	 *  runtime source of the real ones is `groupRef.getLayout()`, which exists no earlier than
	 *  mount — the whole problem.
	 *
	 *  WHY `client:only` IS LOAD-BEARING, and not a nicety. `defaultLayout` is NOT confined to
	 *  the library's init effect: `getPanelStyles` reads it during RENDER and returns
	 *  `{flexGrow}` from it whenever the group has no live state yet
	 *  (react-resizable-panels.js, `if (n?.[P]) return { flexGrow: n?.[P] }`). On a hydrated
	 *  island the server rendered the panel's `defaultSize` and the client's first render
	 *  produces a different inline style — and React 19 does not patch inline-style hydration
	 *  mismatches ("this won't be patched up"). The DOM keeps the server's value while React's
	 *  prop record believes the client's, so `flex-basis` is frozen for the life of the page and
	 *  the divider stops tracking the pointer. Measured on the Playground: a divider dragged to
	 *  412px reloaded to 653px and thereafter mis-tracked every drag. A hydrated consumer must
	 *  simply not pass this — its restore is the backstop below, which lands on the same pixel a
	 *  few hundred ms later (verified: 412px).
	 *
	 *  Getting the CONTENTS wrong costs a jump, never wrong widths: an id set that doesn't match
	 *  the rendered panels yields no saved layout for that bucket, and the post-mount restore
	 *  re-derives the bucket from the ACTUAL panels and puts it right. Note the library is only
	 *  half a safety net here — its INIT path rejects a `defaultLayout` that doesn't cover every
	 *  panel, but `getPanelStyles` renders any per-panel entry it finds with no completeness
	 *  check, so a PARTIAL layout would be applied to whichever panels it covers. `readSavedLayout`
	 *  is all-or-nothing for that reason; don't relax it. Getting the RENDER MODE wrong is the
	 *  one that does real damage. */
	clientOnlyPanelIds?: readonly string[]
	onCollapse?: (side: SplitSide) => void
	onExpand?: (side: SplitSide) => void
	/** Once per committed resize (drag release or keyboard step). */
	onSettle?: () => void
	/** First layout change of a drag — raise the iframe shield + suspend FIT. */
	onDragStart?: () => void
	/** Drag release — lower the shield + run one authoritative re-fit. */
	onDragEnd?: () => void
}

export interface ResizableSplit {
	editorRef: React.RefObject<import("react-resizable-panels").PanelImperativeHandle | null>
	previewRef: React.RefObject<import("react-resizable-panels").PanelImperativeHandle | null>
	collapsed: SplitSide | null
	dragging: boolean
	/** True after mount — gate `collapsible` on this so hydration's 0-width measure
	 *  can't auto-collapse a pane. */
	ready: boolean
	/**
	 * Which pane may collapse, as a store the two panes subscribe to (render them with `ResizableSplitPanel`). A pane
	 * collapses only when asked (owner, 2026-12-18, "A: never collapse", event 254d061b): it is collapsible while it is
	 * collapsed, or once `collapse()`, Enter on the divider, a stored collapse or the hook's own fold asked for it. A drag
	 * or a narrower window clamps at the minimum instead.
	 */
	canCollapse: { get: () => Readonly<Record<SplitSide, boolean>>; subscribe: (listener: () => void) => () => void }
	/** Attach to the editor|preview `<ResizableHandle elementRef>`: Enter on it may collapse the editor. */
	handleRef: React.RefObject<HTMLDivElement | null>
	collapse: (side: SplitSide) => void
	expand: (side: SplitSide) => void
	reset: () => void
	/** Spread onto the <ResizablePanelGroup>. */
	groupProps: {
		groupRef: React.RefObject<import("react-resizable-panels").GroupImperativeHandle | null>
		/** The remembered layout, handed to the library as the group's STARTING point. */
		defaultLayout: Layout | undefined
		onLayoutChange: (layout: Layout) => void
		onLayoutChanged: (layout: Layout, meta: LayoutChangedMeta) => void
	}
	/** Attach to the editor / preview Panel `onResize` — drives collapse tracking. */
	onEditorResize: () => void
	onPreviewResize: () => void
}

export function useResizableSplit(options: UseResizableSplitOptions): ResizableSplit {
	const { storageKey, active, configKey, clientOnlyPanelIds } = options
	const activeRef = React.useRef(active)
	activeRef.current = active
	const optsRef = React.useRef(options)
	optsRef.current = options

	// THE SEED: the remembered layout, read from storage during RENDER and handed to the
	// library as the group's `defaultLayout`, so it initializes at the user's widths and the
	// default share is never laid out at all.
	//
	// It is opt-in per consumer, and only a `client:only` consumer may opt in — `defaultLayout`
	// reaches the panel's inline style during RENDER, so on a hydrated island it becomes a
	// style mismatch React 19 refuses to patch, freezing the pane's flex-basis for the life of
	// the page. The full account, with the measurement, is on `clientOnlyPanelIds` above; the
	// option is named for the constraint because this failure is silent and permanent.
	//
	// Keyed on the panel ids rather than `configKey`: those ids ARE the storage bucket, so a
	// consumer that renders a different set gets a different (or no) seed, never another
	// config's widths.
	const panelIdsKey = clientOnlyPanelIds ? bucketFor(clientOnlyPanelIds) : ""
	// biome-ignore lint/correctness/useExhaustiveDependencies: `panelIdsKey` IS `clientOnlyPanelIds`, flattened to a primitive so a fresh array literal each render doesn't re-read storage.
	const defaultLayout = React.useMemo(() => readSavedLayout(storageKey, clientOnlyPanelIds), [storageKey, panelIdsKey])

	const groupRef = useGroupRef()
	const editorRef = usePanelRef()
	const previewRef = usePanelRef()
	const panelRefOf = React.useCallback((side: SplitSide) => (side === "a" ? editorRef : previewRef), [editorRef, previewRef])

	const [collapsed, setCollapsed] = React.useState<SplitSide | null>(null)
	const [dragging, setDragging] = React.useState(false)
	const draggingRef = React.useRef(false)
	const setDrag = React.useCallback((on: boolean) => {
		if (draggingRef.current === on) return
		draggingRef.current = on
		setDragging(on)
		if (on) optsRef.current.onDragStart?.()
		else optsRef.current.onDragEnd?.()
	}, [])

	// Gate `collapsible` on a post-mount flag: a collapsible panel snaps collapsed
	// when the group measures 0 width during hydration. Off on the server + first
	// client render (hydration parity), on after mount when width is real.
	const [ready, setReady] = React.useState(false)
	React.useEffect(() => setReady(true), [])

	// Collapse tracking state — declared here so the restore effect below can read
	// it (skip a width-restore while a pane is collapsed, so setLayout doesn't pop
	// the pane back open). Updated by pollCollapse (onResize).
	const collapsedRef = React.useRef({ a: false, b: false })
	// Panel sets the person dragged while a side was collapsed. Such a drag is not saved (a collapse would poison the
	// remembered widths), so the settled-resize sync would otherwise treat the set as never dragged and reset it.
	const unsavedDragRef = React.useRef(new Set<string>())
	// True during the brief window after a config change (a panel toggled) while
	// the library re-lays-out. Adding/removing a panel makes the library expand a
	// collapsed pane; we re-collapse it and, during this window, treat pollCollapse's
	// transient expand/collapse as noise (no persist, no callbacks).
	const configChangingRef = React.useRef(false)
	// True from the moment the stored-collapse restore effect re-collapses a pane until the
	// library's onResize has reported it. A SEPARATE flag from `configChangingRef` on purpose:
	// `tryRestore`'s `releaseConfigChanging` clears that one two frames after its own setLayout,
	// which can land before this effect's double-rAF collapse does, and the poll then read the
	// restore as the person's own collapse (a reload re-showed "Editor collapsed.").
	const restoringCollapseRef = React.useRef(false)
	// Which run of the restore effect owns `restoringCollapseRef`. A re-run inside the settle window
	// must not have its flag cleared by the previous run's pending settle frames.
	const restoreGenRef = React.useRef(0)

	// The pending-restore latch. `pending` is raised when a restore is WANTED (mount, or a
	// config change) and lowered the moment the group can answer — layout applied, or
	// answered "nothing saved for this panel set". `frame` is the queued retry and `deadline`
	// bounds it. Holding the want as a flag, rather than as a chain of frames, is what lets
	// whichever signal arrives first satisfy it: the layout effect, the group's own
	// `onLayoutChanged`, or a frame.
	const restoreRef = React.useRef({ pending: false, frame: 0, deadline: 0, attempts: 0 })
	// True while the editor is collapsed by `freshLayout` (a display adaptation to a narrow
	// group), not by the person: it is never persisted, and it unfolds when the room returns.
	const autoFoldRef = React.useRef(false)

	// A PANE COLLAPSES ONLY WHEN SOMEONE ASKS (owner, 2026-12-18, "A: never collapse", event 254d061b). The library
	// collapses a `collapsible` pane whenever a size under its minimum passes half way to the rail: a drag flicked past
	// it, and a narrower window shrank a pane through it (the Devices Desk, real Windows Firefox: editor 300 → 169 → 0 on a
	// window 1424 → 804, still collapsed back at 1424). So a pane is collapsible only while it IS collapsed (its rail can
	// still be dragged open, and a restore keeps it) or once a collapse has been asked for: `collapse()` (the header
	// buttons, ⌘K), Enter on the divider, the stored collapse coming back, and this hook's own fold when the panes cannot
	// fit. Everywhere else the library clamps at the minimum.
	//
	// The flags live in a small store that only the two panes subscribe to (`ResizableSplitPanel`), so a change re-renders
	// two panes, never the page. `flushSync` applies an ask before the collapse it permits, from an event or a frame; from
	// inside a layout effect it cannot, and the restore's own retry collapses on its next attempt.
	const handleRef = React.useRef<HTMLDivElement | null>(null)
	const canCollapse = React.useMemo(() => {
		let value: Readonly<Record<SplitSide, boolean>> = { a: false, b: false }
		const listeners = new Set<() => void>()
		return {
			get: () => value,
			set: (side: SplitSide, on: boolean) => {
				if (value[side] === on) return
				value = { ...value, [side]: on }
				for (const l of listeners) l()
			},
			subscribe: (l: () => void) => {
				listeners.add(l)
				return () => {
					listeners.delete(l)
				}
			},
		}
	}, [])
	/**
	 * Set whether `side` may collapse. `sync` applies it to the panel now (from an event handler, a frame or an observer
	 * callback, never from inside a React render or effect). A flag change re-registers the panel, and the library then
	 * lays the group out again from a layout it stored earlier, which can be stale: a docked Chat at 320px came back at
	 * 280 (dock-sizing e2e). So a sync change puts the group's layout back as it was, in the same task, before any paint.
	 * An async change (from the restore, inside a layout effect) is followed by that restore's own setLayout.
	 */
	const setCollapsible = React.useCallback(
		(side: SplitSide, on: boolean, sync: boolean) => {
			if (canCollapse.get()[side] === on) return
			if (!sync) {
				canCollapse.set(side, on)
				return
			}
			const g = groupRef.current
			const before = g?.getLayout() as LayoutMap | undefined
			flushSync(() => canCollapse.set(side, on))
			if (g && before && Object.keys(before).length && !layoutsMatch(g.getLayout() as LayoutMap, before)) g.setLayout(before)
		},
		[canCollapse, groupRef],
	)
	const allowCollapse = React.useCallback((side: SplitSide, sync: boolean) => setCollapsible(side, true, sync), [setCollapsible])
	// Enter on the divider collapses or restores the editor (the library's keyboard path, which reads `collapsible`).
	React.useEffect(() => {
		if (!active) return
		const key = (e: KeyboardEvent) => {
			if (e.key === "Enter" && handleRef.current && e.target === handleRef.current) allowCollapse("a", true)
		}
		window.addEventListener("keydown", key, true)
		return () => window.removeEventListener("keydown", key, true)
	}, [active, allowCollapse])

	const releaseConfigChanging = React.useCallback(
		() =>
			requestAnimationFrame(() =>
				requestAnimationFrame(() => {
					configChangingRef.current = false
				}),
			),
		[],
	)

	/**
	 * Assert the saved layout onto the panel set the group ACTUALLY has right now, and report
	 * whether the restore is DONE (it lowers `pending` itself when it is).
	 *
	 * "Done" is deliberately not "I called setLayout" — see RESTORE_MAX_ATTEMPTS: a setLayout
	 * during the library's init window is discarded without a word, and a layout effect runs
	 * inside that window. So the end condition is the group reporting the target BACK.
	 *
	 * UNSETTLED (`false`) covers two states: the group has no layout yet — nothing to key a
	 * bucket off, and `setLayout({})` would throw — or it has one that is not yet the target.
	 */
	const tryRestore = React.useCallback((): boolean => {
		const state = restoreRef.current
		const done = () => {
			state.pending = false
			return true
		}
		const g = groupRef.current
		if (!g) return false
		// Don't disturb a collapsed pane: we never save a layout while collapsed, so the saved
		// one has the pane EXPANDED — setLayout would pop it open (collapse restore is its own
		// effect below). Asked of the PANELS, not of `collapsedRef`: that ref is updated by
		// pollCollapse ← the panel's onResize ← the group's ResizeObserver, whereas this can run
		// synchronously from `onLayoutChanged`, so the ref is structurally one observer tick
		// stale at exactly this call site. The handles answer for now.
		if (editorRef.current?.isCollapsed() || previewRef.current?.isCollapsed()) {
			if (!autoFoldRef.current) return done()
			// We folded the editor ourselves: put it back once the panel set has room again.
			const fresh = optsRef.current.freshLayout?.(Object.keys(g.getLayout()))
			if (!fresh || fresh.foldEditor) return done()
			autoFoldRef.current = false
			configChangingRef.current = true
			editorRef.current?.expand()
			releaseConfigChanging()
			return false
		}
		const current = g.getLayout() as LayoutMap
		const ids = Object.keys(current)
		// `{}` until the library has measured the group, and setLayout({}) would THROW.
		// UNSETTLED, not "nothing to do" — treating it as the latter is what dropped the
		// Playground's saved split on every load.
		if (ids.length === 0) return false
		// Bucket by the ACTUAL present ids (see bucketOf), so a saved layout is only ever
		// applied to the exact panel set it was saved for.
		const saved = readLayoutStore(storageKey)[bucketOf(current)]
		// A saved layout cannot outrank the group's width: when the panels it holds leave the pair
		// no room, the fold applies whatever was saved (the saved widths stay saved).
		const expectedIds = optsRef.current.clientOnlyPanelIds
		if (saved && (!expectedIds || bucketFor(expectedIds) === bucketOf(current))) {
			const foldNow = optsRef.current.freshLayout?.(ids)
			if (foldNow?.foldEditor) {
				if (state.attempts++ >= RESTORE_MAX_ATTEMPTS) return done()
				configChangingRef.current = true
				g.setLayout(foldNow.layout)
				autoFoldRef.current = true
				allowCollapse("a", false)
				if (!editorRef.current?.isCollapsed()) editorRef.current?.collapse()
				releaseConfigChanging()
				return editorRef.current?.isCollapsed() ? done() : false
			}
		}
		if (!saved) {
			// The group registers a toggled-in panel a beat after this runs. Laying out the panel
			// set it HAD would call the toggle settled and leave the new dock at the library's
			// own default, so wait until the group holds the set the consumer is rendering.
			const expected = optsRef.current.clientOnlyPanelIds
			if (expected && bucketFor(expected) !== bucketOf(current)) return false
			const fresh = optsRef.current.freshLayout?.(ids)
			if (!fresh) return done()
			if (!fresh.foldEditor && layoutsMatch(current, fresh.layout)) return done()
			if (state.attempts++ >= RESTORE_MAX_ATTEMPTS) return done()
			configChangingRef.current = true
			g.setLayout(fresh.layout)
			if (fresh.foldEditor) {
				autoFoldRef.current = true
				allowCollapse("a", false)
				if (!editorRef.current?.isCollapsed()) editorRef.current?.collapse()
				releaseConfigChanging()
				// Done only once the editor is really collapsed: a setLayout during the library's
				// init window is dropped, so ask again until it reports back (bounded above).
				return editorRef.current?.isCollapsed() ? done() : false
			}
			releaseConfigChanging()
			return false
		}
		const target: LayoutMap = {}
		for (const id of ids) {
			if (typeof saved[id] !== "number") return done() // incomplete → leave the layout alone
			target[id] = saved[id]
		}
		// Already there — on a seeded (`clientOnlyPanelIds`) consumer this is the normal path,
		// and the whole backstop is a no-op on the first call.
		if (layoutsMatch(current, target)) return done()
		if (state.attempts++ >= RESTORE_MAX_ATTEMPTS) return done()
		g.setLayout(target)
		return false
	}, [groupRef, editorRef, previewRef, storageKey, releaseConfigChanging, allowCollapse])

	// THE BACKSTOP behind the `defaultLayout` seed above — a LAYOUT effect, deliberately not
	// `useEffect` + a double rAF.
	//
	// It covers the two cases the seed cannot: a CONFIG CHANGE (a panel toggled mid-session,
	// long after the group initialized) and a consumer that passes no `panelIds`. On an
	// ordinary load it finds the layout already correct and does nothing.
	//
	// WHAT THE RAF FORM COST (#1523), and why this is a layout effect. The old restore waited
	// for `ready` (a post-mount state flip) and then two animation frames — and frames queue
	// behind whatever else the page is doing, which on the Studio is fetching the ~505KB
	// engine. Measured on the built site at 1440x900 with a dragged split (editor 25% /
	// preview 75%): the app mounted at the hardcoded 46/54 default at t=1467ms, the pre-paint
	// instant shell — which had drawn the divider at the REMEMBERED 360.75px since t=320ms —
	// was dismissed at t=2896ms, and the saved layout only landed at t=3317ms. A returning
	// visitor watched the divider sit 302px wrong for ~400ms of naked app, after the
	// placeholder had had it right all along: right, then wrong, then right.
	//
	// It also gave up permanently the first time `getLayout()` came back `{}`, which on the
	// Playground it always did — so a dragged Playground split was persisted on every drag and
	// silently dropped on every load. Here `{}` keeps the restore PENDING, retried from the
	// group's own layout callbacks and, failing those, from frames until RESTORE_DEADLINE_MS.
	//
	// Programmatic setLayout fires onLayoutChanged with isUserInteraction=false, so nothing
	// this does is ever re-saved.
	//
	// `configKey` is deliberately a RE-RUN TRIGGER, not a value this effect reads — see
	// the header note, "`configKey` remains only the effect's re-run trigger". Dropping it
	// is behavior loss: the effect must fire again when a panel is toggled, which is
	// exactly when the library expands a collapsed pane and this puts it back.
	// biome-ignore lint/correctness/useExhaustiveDependencies: re-run trigger, see above.
	useIsomorphicLayoutEffect(() => {
		if (!active) {
			restoreRef.current.pending = false
			return
		}
		const state = restoreRef.current
		state.pending = true
		state.attempts = 0
		state.deadline = performance.now() + RESTORE_DEADLINE_MS
		const attempt = () => {
			state.frame = 0
			if (!state.pending) return
			if (!tryRestore()) {
				// Not settled — the group is unmeasured, or it has not yet reported the
				// asserted layout back. Keep asking until the deadline; the group's own layout
				// callbacks race us to it and usually win, which is the point of holding the
				// want as a flag rather than owning the timing here.
				if (performance.now() < state.deadline) state.frame = requestAnimationFrame(attempt)
				else state.pending = false
			}
		}
		attempt()
		// Drop the pending restore and any queued frame, so a stale config's layout can
		// never apply after `configKey` has moved on.
		return () => {
			state.pending = false
			if (state.frame) cancelAnimationFrame(state.frame)
			state.frame = 0
		}
	}, [active, configKey, tryRestore])

	// Restore / re-apply the collapsed side after the group lays out — on mount AND
	// on every config change (a panel toggle makes the library expand a collapsed
	// pane; we put it back). `configChangingRef` suppresses the transient so
	// pollCollapse doesn't clear the persisted collapse or fire spurious callbacks.
	// `configKey` is deliberately a RE-RUN TRIGGER, not a value this effect reads — see
	// the header note, "`configKey` remains only the effect's re-run trigger". Dropping it
	// is behavior loss: the effect must fire again when a panel is toggled, which is
	// exactly when the library expands a collapsed pane and this puts it back.
	// biome-ignore lint/correctness/useExhaustiveDependencies: re-run trigger, see above.
	React.useEffect(() => {
		if (!ready || !active) return
		const side = readStoredCollapse(storageKey)
		if (!side) return
		configChangingRef.current = true
		const gen = ++restoreGenRef.current
		restoringCollapseRef.current = true
		let inner = 0
		let collapsedHere = false
		const outer = requestAnimationFrame(() => {
			inner = requestAnimationFrame(() => {
				allowCollapse(side, true)
				if (!panelRefOf(side).current?.isCollapsed()) panelRefOf(side).current?.collapse()
				collapsedHere = true
				configChangingRef.current = false
				// Hold the restore flag two more frames so the library's onResize for this collapse is
				// read as the restore, not as the person's collapse.
				requestAnimationFrame(() => {
					requestAnimationFrame(() => {
						if (restoreGenRef.current === gen) restoringCollapseRef.current = false
					})
				})
			})
		})
		return () => {
			cancelAnimationFrame(outer)
			if (inner) cancelAnimationFrame(inner)
			// Once the collapse has run, its settle frames finish clearing the flag (only if this run
			// still owns it); before that, nothing else would.
			if (!collapsedHere && restoreGenRef.current === gen) restoringCollapseRef.current = false
			configChangingRef.current = false
		}
	}, [ready, active, configKey, storageKey, panelRefOf])

	// A WINDOW resize can leave the panel set it already has too wide for the group (or give the
	// room back), and neither is a config change. Re-ask the same fold question on a settled
	// resize; it only folds or unfolds — it never re-applies widths, so a dragged layout stays.
	React.useEffect(() => {
		if (!ready || !active || !optsRef.current.freshLayout) return
		let timer = 0
		const sync = () => {
			const g = groupRef.current
			const editor = editorRef.current
			if (!g || !editor) return
			const layout = g.getLayout() as LayoutMap
			const ids = Object.keys(layout)
			const expected = optsRef.current.clientOnlyPanelIds
			if (!ids.length || (expected && bucketFor(expected) !== bucketOf(layout))) return
			const fresh = optsRef.current.freshLayout?.(ids)
			if (!fresh) return
			if (fresh.foldEditor && !editor.isCollapsed() && !previewRef.current?.isCollapsed()) {
				configChangingRef.current = true
				autoFoldRef.current = true
				// collapse() alone is a no-op on a group the library has already squeezed; lay the
				// folded widths out first, as the toggle path does.
				g.setLayout(fresh.layout)
				allowCollapse("a", true)
				if (!editor.isCollapsed()) editor.collapse()
				releaseConfigChanging()
			} else if (!fresh.foldEditor && autoFoldRef.current && editor.isCollapsed()) {
				autoFoldRef.current = false
				configChangingRef.current = true
				editor.expand()
				releaseConfigChanging()
				// The library scales the unfolded panels in percentages, which drifts the docks off
				// the contract; a set the person never dragged goes back to its ideal widths.
				if (!readLayoutStore(storageKey)[bucketOf(layout)]) {
					requestAnimationFrame(() =>
						requestAnimationFrame(() => {
							const now = groupRef.current?.getLayout() as LayoutMap | undefined
							const again = now ? optsRef.current.freshLayout?.(Object.keys(now)) : undefined
							if (again && !again.foldEditor && !editor.isCollapsed()) groupRef.current?.setLayout(again.layout)
						}),
					)
				}
			} else if (!fresh.foldEditor && !editor.isCollapsed() && !previewRef.current?.isCollapsed()) {
				// Nothing folds, but the widths can still have drifted. The library sizes panels in
				// percentages and clamps them at their px floors, so a dock pushed to its 280 floor in a
				// narrow window keeps that larger share when the window grows back: 371px at 1440, not
				// 320 (#3222 follow-up p1). Put the widths back to what they should be for this window:
				// the person's own saved layout for this panel set if they dragged one (the library
				// clamps it to the floors again), else the ideal layout. Never while a side is collapsed:
				// that collapse is its own state and both layouts would open it.
				// Never under a hand on a divider, and never over a drag that could not be saved (one made
				// while a side was collapsed): that set's widths are the person's, so they stay as they are.
				const bucket = bucketOf(layout)
				if (draggingRef.current || unsavedDragRef.current.has(bucket)) return
				const saved = readLayoutStore(storageKey)[bucket]
				// Built from the group's own ids, as `tryRestore` builds its target: the library reads a layout by
				// position, so a stored entry with an extra or reordered key would throw "Invalid N panel layout".
				let target: LayoutMap = fresh.layout
				if (saved && ids.every((id) => typeof saved[id] === "number")) {
					target = {}
					for (const id of ids) target[id] = saved[id]
				}
				if (!layoutsMatch(layout, target)) {
					configChangingRef.current = true
					g.setLayout(target)
					releaseConfigChanging()
				}
			}
		}
		const onResize = () => {
			window.clearTimeout(timer)
			timer = window.setTimeout(() => {
				sync()
				// The signal a test waits on instead of the debounce's 150 ms (HARD RULE #32): the sync has run.
				window.dispatchEvent(new Event(SPLIT_RESIZE_SETTLED))
			}, 150)
		}
		window.addEventListener("resize", onResize)
		return () => {
			window.clearTimeout(timer)
			window.removeEventListener("resize", onResize)
		}
	}, [ready, active, groupRef, editorRef, previewRef, releaseConfigChanging, storageKey, allowCollapse])

	// Track collapse via the panel's authoritative isCollapsed() (the library has
	// no onCollapse event; onResize is our poll). Per-side prev guards the edge so
	// the callbacks + collapse persistence fire once per transition, not per frame.
	/** Panes that opened under a drag: they stop being collapsible once it ends (`pollCollapse`). */
	const closeAfterDragRef = React.useRef(new Set<SplitSide>())
	/** The drag that opened them is over: they stop being collapsible (from an event or a frame, never a render). */
	const closeOpenedPanes = React.useCallback(() => {
		if (!closeAfterDragRef.current.size) return
		const sides = [...closeAfterDragRef.current]
		closeAfterDragRef.current.clear()
		for (const side of sides) if (!panelRefOf(side).current?.isCollapsed()) setCollapsible(side, false, true)
	}, [panelRefOf, setCollapsible])
	// A drag can also end with no `onLayoutChanged`: the library ignores `pointercancel` (the browser taking a touch
	// gesture) and stays "dragging" until a hover move, which a finger never makes, so the pane it opened stayed collapsible
	// and the next touch flick collapsed it (the checker on 874b17e). A cancel closes them a frame on; any new press closes
	// them at once, in the window's capture phase, before the library's own pointerdown reads the panes.
	React.useEffect(() => {
		if (!active) return
		const cancel = () => {
			if (closeAfterDragRef.current.size) requestAnimationFrame(closeOpenedPanes)
		}
		window.addEventListener("pointercancel", cancel, true)
		window.addEventListener("pointerdown", closeOpenedPanes, true)
		return () => {
			window.removeEventListener("pointercancel", cancel, true)
			window.removeEventListener("pointerdown", closeOpenedPanes, true)
		}
	}, [active, closeOpenedPanes])
	const pollCollapse = React.useCallback(
		(side: SplitSide) => {
			// Off (a phone lays the two panes over each other): what the library makes of a group too narrow for it is nobody's choice.
			if (!activeRef.current) return
			const now = panelRefOf(side).current?.isCollapsed() ?? false
			// A collapsed pane stays collapsible (its rail drags open, a restore keeps it); one that opened is not again
			// until someone asks. Called from the panel's resize observer, so the change can apply at once, EXCEPT under a
			// drag: the flag change re-registers the group, and the library's drag then holds a group it no longer finds,
			// so the rail drag froze where the pane opened, at its minimum, unsaved (the checker on 9487d73). A pane that
			// opened under a drag stays collapsible until the drag ends (`onLayoutChanged`): the drag ends where the person
			// leaves it, collapsed again only if they dragged it back to the rail it started on.
			if (!now && draggingRef.current) closeAfterDragRef.current.add(side)
			else {
				closeAfterDragRef.current.delete(side)
				setCollapsible(side, now, true)
			}
			if (now === collapsedRef.current[side]) return
			collapsedRef.current[side] = now
			// Reflect the live state in the UI always…
			if (now) setCollapsed(side)
			else setCollapsed((c) => (c === side ? null : c))
			// The library itself collapses the editor when a toggled-in panel leaves it no room,
			// before `tryRestore` can say so. Ask the same question it would: is the fold what the
			// ideal layout wants for a panel set the person never dragged?
			if (now && side === "a" && !autoFoldRef.current) {
				const layout = groupRef.current?.getLayout() as LayoutMap | undefined
				const ids = layout ? Object.keys(layout) : []
				if (ids.length && optsRef.current.freshLayout?.(ids)?.foldEditor) autoFoldRef.current = true
			}
			if (!now && side === "a") autoFoldRef.current = false
			// …but during a config-change re-layout, the expand/collapse is the library
			// churning, not the user — don't persist it or fire callbacks.
			if (configChangingRef.current || restoringCollapseRef.current) return
			// A fold we made ourselves is not the person's collapse: no toast, nothing remembered.
			if (now && autoFoldRef.current) return
			if (now) {
				writeStoredCollapse(storageKey, side)
				optsRef.current.onCollapse?.(side)
			} else {
				writeStoredCollapse(storageKey, null)
				optsRef.current.onExpand?.(side)
			}
		},
		[panelRefOf, groupRef, storageKey, setCollapsible],
	)
	const onEditorResize = React.useCallback(() => pollCollapse("a"), [pollCollapse])
	const onPreviewResize = React.useCallback(() => pollCollapse("b"), [pollCollapse])

	const collapse = React.useCallback(
		(side: SplitSide) => {
			allowCollapse(side, true)
			const panel = panelRefOf(side).current
			panel?.collapse()
			// Asked from inside a React effect, the permission reaches the panel only after this render: collapse then.
			if (panel && !panel.isCollapsed()) requestAnimationFrame(() => panelRefOf(side).current?.collapse())
		},
		[panelRefOf, allowCollapse],
	)
	const expand = React.useCallback(
		(side: SplitSide) => {
			if (side === "a" && editorRef.current?.isCollapsed() && optsRef.current.onFoldedExpand) {
				// Folded by us, or collapsed by the person into a group with no room for it: either
				// way the library would swap the panes, so make room instead.
				const layout = groupRef.current?.getLayout() as LayoutMap | undefined
				const ids = layout ? Object.keys(layout) : []
				const byFold = autoFoldRef.current
				if (byFold || (ids.length && optsRef.current.freshLayout?.(ids)?.foldEditor)) {
					optsRef.current.onFoldedExpand(side)
					// Our own fold lifts itself once the dock is gone; a collapse the person made does
					// not, so open the editor once the room exists.
					if (!byFold)
						window.setTimeout(() => {
							if (editorRef.current?.isCollapsed()) editorRef.current.expand()
						}, 300)
					return
				}
			}
			panelRefOf(side).current?.expand()
		},
		[panelRefOf, editorRef, groupRef],
	)
	// Reset (⌘K "Reset split"): expand any collapsed pane, clear this config's saved
	// layout + collapse, and restore the DEFAULT editor share of the PAIR — keeping
	// any docked Studio side panels where they are until the next settled window resize,
	// which lays an unsaved set out at its ideal widths (as a reload already did).
	const reset = React.useCallback(() => {
		if (collapsedRef.current.a) editorRef.current?.expand()
		if (collapsedRef.current.b) previewRef.current?.expand()
		writeStoredCollapse(storageKey, null)
		const g = groupRef.current
		if (g) {
			clearLayout(storageKey, bucketOf(g.getLayout()))
			unsavedDragRef.current.delete(bucketOf(g.getLayout()))
		}
		// resize() is GROUP-relative, but the default ratio is a share of the
		// editor|preview PAIR — so scale it by the pair's current share of the group
		// (side panels keep their width). Deferred a frame so any expand() above has
		// committed before we read the sizes.
		requestAnimationFrame(() => {
			const e = editorRef.current?.getSize().asPercentage ?? 0
			const p = previewRef.current?.getSize().asPercentage ?? 0
			const pair = e + p || 100
			// A bare number is PIXELS to the library; a "%" string is a percentage.
			editorRef.current?.resize(`${(optsRef.current.defaultRatio / 100) * pair}%`)
		})
	}, [storageKey, editorRef, previewRef, groupRef])


	const onLayoutChange = React.useCallback(() => {
		if (active) setDrag(true)
	}, [active, setDrag])
	const onLayoutChanged = React.useCallback(
		(layout: Layout, meta: LayoutChangedMeta) => {
			setDrag(false)
			// The drag is over: a pane it opened stops being collapsible now, a frame on, once the library has finished.
			if (closeAfterDragRef.current.size) requestAnimationFrame(closeOpenedPanes)
			// The group has just told us it HAS a layout — which is exactly what a pending
			// restore was waiting to hear, and it usually arrives before the backstop frame.
			// A user interaction while a restore is still pending abandons it instead: the
			// hand on the divider outranks the remembered position, and re-applying it under
			// the drag would fight the person doing it.
			if (restoreRef.current.pending) {
				if (meta.isUserInteraction) restoreRef.current.pending = false
				else tryRestore()
			}
			if (!meta.isUserInteraction) return
			// Persist the full layout for the ACTUAL present panel set UNLESS a pane is
			// collapsed — a collapse is its own (sessionStorage) state, and its
			// collapsedSize would poison the remembered widths.
			const bucket = bucketOf(layout as LayoutMap)
			if (!collapsedRef.current.a && !collapsedRef.current.b) {
				writeLayout(storageKey, bucket, layout as LayoutMap)
				unsavedDragRef.current.delete(bucket)
			} else {
				// Not saved, but still the person's: the settled-resize sync must not lay it back out.
				unsavedDragRef.current.add(bucket)
			}
			optsRef.current.onSettle?.()
		},
		[setDrag, storageKey, tryRestore, closeOpenedPanes],
	)

	return {
		editorRef,
		previewRef,
		collapsed: active ? collapsed : null,
		dragging,
		ready: ready && active,
		canCollapse,
		handleRef,
		collapse,
		expand,
		reset,
		groupProps: { groupRef, defaultLayout, onLayoutChange, onLayoutChanged },
		onEditorResize,
		onPreviewResize,
	}
}
