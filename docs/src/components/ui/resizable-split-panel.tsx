"use client"

import * as React from "react"
import type { PanelProps } from "react-resizable-panels"

import { ResizablePanel } from "./resizable"
import type { ResizableSplit, SplitSide } from "./use-resizable-split"

// App-side, not part of the ui kit: it binds the kit's ResizablePanel to the editor|preview split hook
// (use-resizable-split.ts). It lived in resizable.tsx, which made the kit's primitive import app code.

/**
 * One pane of an editor|preview split (`useResizableSplit`): a ResizablePanel that is `collapsible` only while the split
 * says so. A pane collapses only when asked (the header button, ⌘K, Enter on the divider, a stored collapse, the split's
 * own fold), so a drag or a narrower window clamps it at its minimum. The flags are a store this component alone
 * subscribes to, so a change re-renders the two panes, never the page that holds them.
 */
function ResizableSplitPanel({ split, side, ...props }: Omit<PanelProps, "collapsible" | "panelRef" | "onResize"> & { split: ResizableSplit; side: SplitSide }) {
	const allowed = React.useSyncExternalStore(split.canCollapse.subscribe, () => split.canCollapse.get()[side], () => false)
	return (
		<ResizablePanel
			collapsible={split.ready && allowed}
			panelRef={side === "a" ? split.editorRef : split.previewRef}
			onResize={side === "a" ? split.onEditorResize : split.onPreviewResize}
			{...props}
		/>
	)
}

export { ResizableSplitPanel }
