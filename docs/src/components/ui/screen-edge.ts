import * as React from "react"

/**
 * THE STRIP A PHONE HELD SIDEWAYS KEEPS FOR ITS CAMERA (62 px at each side of an iPhone), as numbers, for what script
 * places: popovers, menus, selects and tooltips. A surface CSS places reads `env(safe-area-inset-*)` itself (ui/sheet.tsx
 * CUTOUT ROOM, ui/dialog.tsx). Both are 0 on a desktop and on an upright phone.
 */
export type SideInsets = { left: number; right: number }

const NONE: SideInsets = { left: 0, right: 0 }
let insets: SideInsets | null = null
const readers = new Set<() => void>()

/**
 * A box as wide as the left strip and as tall as the right one. An `env()` has no value of its own in script, and no event
 * says that it changed: a page can hear `resize` before the strips of a turned phone arrive, and a menu placed in between
 * stayed under the camera. This box changes size with them, so it is watched.
 */
let probe: HTMLElement | null = null
let watching: ResizeObserver | null = null

function refresh() {
  const box = probe && getComputedStyle(probe)
  const next = { left: Number.parseFloat(box?.width ?? "") || 0, right: Number.parseFloat(box?.height ?? "") || 0 }
  if (insets && next.left === insets.left && next.right === insets.right) return
  insets = next
  for (const tell of readers) tell()
}

/** The strips now. The first call starts the watch, on `<html>`, so a page change that swaps `<body>` keeps it. */
export function sideInsets(): SideInsets {
  if (!probe) {
    probe = document.createElement("div")
    probe.style.cssText = "position:fixed;top:0;left:0;visibility:hidden;pointer-events:none;width:env(safe-area-inset-left,0px);height:env(safe-area-inset-right,0px)"
    document.documentElement.appendChild(probe)
    refresh()
    if (typeof ResizeObserver === "function") {
      watching = new ResizeObserver(refresh)
      watching.observe(probe)
    }
  }
  return insets ?? NONE
}

function subscribe(tell: () => void) {
  readers.add(tell)
  return () => void readers.delete(tell)
}

type Sides = Partial<Record<"top" | "right" | "bottom" | "left", number>>

/**
 * Radix's `collisionPadding` with the strips added: at each side the larger of the caller's own padding and the strip.
 * With no strip it is the caller's own value, untouched.
 */
export function useEdgePadding(own: number | Sides | undefined): number | Sides | undefined {
  const { left, right } = React.useSyncExternalStore(subscribe, sideInsets, () => NONE)
  if (!left && !right) return own
  const sides = typeof own === "number" ? { top: own, right: own, bottom: own, left: own } : { ...own }
  return { ...sides, left: Math.max(sides.left ?? 0, left), right: Math.max(sides.right ?? 0, right) }
}

/** For tests: take the watch away, and measure again at the next read. */
export function resetSideInsets(): void {
  watching?.disconnect()
  probe?.remove()
  watching = probe = insets = null
}
