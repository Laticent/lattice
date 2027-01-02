"use client"

import * as React from "react"
import { createPortal } from "react-dom"
import "@/components/ui/tap-wobble"

// Where the last press landed, kept through keys: a click then a quick key is still that click (`withClaimedFocus`).
// The point too: a tap on a modal list's tap-away layer (below) has the layer as its target, gone by the hand-back.
let pressedAt: Node | null = null
let pressedXY: [number, number] = [0, 0]
if (typeof document !== "undefined") {
  document.addEventListener("pointerdown", (e) => {
    pressedAt = e.target as Node
    pressedXY = [e.clientX, e.clientY]
  }, true)
}

/**
 * A dropdown menu's `onCloseAutoFocus`: `handler` (the caller's own) first, then focus goes back to the trigger only while
 * the PERSON has not put it elsewhere. Radix hands focus back when the menu UNMOUNTS, after its exit animation, and a
 * modal menu stops blocking the page as soon as it closes (react-menu: `disableOutsidePointerEvents: context.open`).
 * A Select blocks the page until it unmounts, so it needs no such rule; a Popover adds to this one (popover.tsx). A click in
 * that window (the editor, a field) already moved focus, and the hand-back took it away again, so the next keys went to
 * the trigger (undo-switch-race.spec.ts: Escape on the deck menu, a click in the editor, then Z typed into the deck
 * switcher). A claim is focus outside the popup and off the page, with the last press outside the popup, on or inside
 * what holds focus now: a press on a wide wrapper would "contain" any focus at all. Or what holds focus is what sits
 * under the press's point now: on iOS a tap outside the menu lands on the tap-away layer, which closes the menu and leaves,
 * and Safari then focuses the editor under the finger and raises the keyboard; the hand-back took it away again (the
 * owner's iPhone, #4484). Focus an item's own action moved (a
 * menu item that opens a sheet) is no claim: the sheet returns focus where that hand-back put it. A caller that prevented
 * the default keeps its own choice. `opener`: the popup's own button, where a press is about the popup and claims nothing.
 */
export function withClaimedFocus(handler?: (e: Event) => void, opener?: { readonly current: Element | null }): (e: Event) => void {
  return (e) => {
    handler?.(e)
    const box = e.currentTarget
    const inBox = (n: Node) => box instanceof Node && box.contains(n)
    const at = pressedAt
    const active = document.activeElement
    if (!e.defaultPrevented && at && active && active !== document.body && !inBox(active) && !inBox(at) && !opener?.current?.contains(at)) {
      const under = document.elementFromPoint?.(pressedXY[0], pressedXY[1])
      if (active.contains(at) || (under && active.contains(under))) e.preventDefault()
    }
  }
}

/** The layer is gone by the time the tap's own `click` fires, so that click would land on whatever
 *  sat under it: a button, a tab, another trigger. Under a modal list the tap was never meant to
 *  reach the page, so the one click this gesture produces is dropped, and only that one. A swipe
 *  or long press produces no click at all, so the guard also stands down when the gesture is
 *  cancelled or the next one starts: the next real tap always gets through. */
function swallowNextClick() {
  const drop = (e: MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    done()
  }
  const done = () => {
    window.clearTimeout(timer)
    document.removeEventListener("click", drop, true)
    document.removeEventListener("pointercancel", done, true)
    document.removeEventListener("pointerdown", done, true)
  }
  document.addEventListener("click", drop, true)
  document.addEventListener("pointercancel", done, true)
  // Added while this gesture's own pointerdown is at its target, so only the NEXT one reaches it.
  document.addEventListener("pointerdown", done, true)
  // A tap's click follows within ~300ms. Never hold on longer.
  const timer = window.setTimeout(done, 800)
}

/**
 * A see-through layer under an open modal list (a Select, a DropdownMenu) that closes it on a
 * tap anywhere outside it.
 *
 * WHY. A modal Radix list sets `pointer-events: none` on `<body>` while it is open, so a tap
 * outside it only closes it. Chromium hands that tap to `<html>`, and Radix's outside handler
 * closes the list. WebKit hit-tests nothing and delivers NO event at all, so on iOS Safari and
 * iPadOS a tap on blank space or a label left the list open, and the next tap on another
 * trigger opened a second list over the first. Measured in Playwright WebKit on the phone's
 * Settings sheet: zero pointer, touch or click events reached the document for that tap.
 *
 * This layer is the tap's target. It sits below the list (`--z-tap-away`; the list itself sits above the
 * toaster, see ui/sonner.tsx LAYERING) with its own `pointer-events: auto`, and closes on `pointerdown`, the same moment a
 * mouse closes the list on desktop. A tap on another trigger, a tab or a button therefore only
 * closes the open list, which is how the desktop behaves too.
 */
export function TapAway({ onTap }: { onTap: () => void }) {
  if (typeof document === "undefined") return null
  return createPortal(
    <div
      aria-hidden
      data-slot="tap-away"
      className="pointer-events-auto fixed inset-0 z-(--z-tap-away)"
      onPointerDown={(e) => {
        e.preventDefault()
        swallowNextClick()
        onTap()
      }}
    />,
    document.body
  )
}

/** Open state for a Radix root that may or may not be controlled, so the root can draw a
 *  `TapAway` while it is open without taking control away from a caller that passes `open`. */
export function useOpenState(
  open: boolean | undefined,
  defaultOpen: boolean | undefined,
  onOpenChange: ((open: boolean) => void) | undefined
): [boolean, (open: boolean) => void] {
  const [own, setOwn] = React.useState(defaultOpen ?? false)
  const value = open ?? own
  // The latest state, ahead of the next render. A tap on the layer closes the list, and Radix's
  // own outside-pointerdown handler sees the same press and closes it too, in the same event: the
  // owner hears one change, never a second `false` (a toggling owner would reopen the list).
  const latest = React.useRef(value)
  latest.current = value
  const set = React.useCallback(
    (next: boolean) => {
      if (next === latest.current) return
      latest.current = next
      if (open === undefined) setOwn(next)
      onOpenChange?.(next)
    },
    [open, onOpenChange]
  )
  return [value, set]
}
