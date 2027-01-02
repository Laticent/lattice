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

/** An `env()` has no value of its own in script, so a box that wears it is measured and taken away again. */
function measure(): SideInsets {
  const probe = document.createElement("div")
  probe.style.cssText = "position:fixed;visibility:hidden;padding:0 env(safe-area-inset-right,0px) 0 env(safe-area-inset-left,0px)"
  document.body.appendChild(probe)
  const { paddingLeft, paddingRight } = getComputedStyle(probe)
  probe.remove()
  return { left: Number.parseFloat(paddingLeft) || 0, right: Number.parseFloat(paddingRight) || 0 }
}

function refresh() {
  const next = measure()
  if (insets && next.left === insets.left && next.right === insets.right) return
  insets = next
  for (const tell of readers) tell()
}

/** The strips now. Measured once, then again only when the window changes size, as it does when the phone turns. */
export function sideInsets(): SideInsets {
  if (!insets) {
    insets = measure()
    window.addEventListener("resize", refresh)
  }
  return insets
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

/** For tests: measure again at the next read. */
export function resetSideInsets(): void {
  insets = null
  window.removeEventListener("resize", refresh)
}
