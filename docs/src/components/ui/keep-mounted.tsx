"use client"

import * as React from "react"

import { type Caret, caretWithin, returnFocus } from "@/components/ui/focus-return"

/**
 * Helpers for a surface that STAYS MOUNTED once it has been shown, and is only hidden after that:
 * `PersistentSurface`, the Studio's settings dock, Present's slide overview and the Share sheet's
 * Print drawer. They exist for one reason — WebKit never frees a preview document whose frame is
 * destroyed, so a surface of live slide previews that unmounts on close strands its documents on
 * every reopen
 * (`engineering/decisions/2026-09-26-render-drift-and-unclosed-comments.md` §5).
 */

/** True from the first render where `on` is true, for the rest of the component's life. */
export function useEverTrue(on: boolean): boolean {
  const [ever, setEver] = React.useState(on)
  if (on && !ever) setEver(true)
  return ever || on
}

/**
 * A counter that goes up each time `on` turns true. Key a kept surface's CONTENT on it, and every
 * show starts that content fresh — open sections, local toggles, a half-typed field — exactly as the
 * remount on main did, while whatever sits OUTSIDE the key (a `PreviewPool` and its frames) lives on.
 */
export function useShowCount(on: boolean): number {
  const [count, setCount] = React.useState(on ? 1 : 0)
  const [was, setWas] = React.useState(on)
  if (was !== on) {
    setWas(on)
    if (on) setCount((c) => c + 1)
  }
  return count
}

/**
 * Renders `children`, but skips every re-render while `active` stays false. A kept surface is
 * built from its parent's state, so without this every keystroke in the editor re-rendered a
 * hidden gallery nobody could see (Add slide measured 1.10 s of script for 49 characters against
 * 0.69 s on main). It catches up in the render that turns it active.
 */
export const Frozen = React.memo(
  function Frozen({ children }: { active: boolean; children: React.ReactNode }) {
    return <>{children}</>
  },
  (prev, next) => !prev.active && !next.active
)

/**
 * Scrolls `target` to the top when it mounts. Key it on a show counter and render it INSIDE the
 * kept content, not beside it: it then runs in the render where that content is visible again. A
 * reset run from the parent can land while the content is still `display: none` — the settings dock
 * becomes visible one render after it opens — and scrolling a box with no layout does nothing.
 */
export function ScrollTopOnMount({ target }: { target: React.RefObject<HTMLElement | null> }) {
  React.useLayoutEffect(() => {
    if (target.current) target.current.scrollTop = 0
  }, [target])
  return null
}

/**
 * ONE ELEMENT THAT MOVES BETWEEN LAYOUTS, where a layout change would otherwise tear it down and build it again. Portal
 * the content into the node this returns, once, and put a `MovableSlot` where each layout wants it.
 */
export function useMovableNode(): HTMLElement {
  const [node] = React.useState(() => Object.assign(document.createElement("div"), { className: "contents" }))
  return node
}

type Held = { focus: HTMLElement | null; caret: Caret | null; scrolls: Array<[Element, number, number]> }
const held = new WeakMap<HTMLElement, Held>()

/**
 * Where `node` sits in this layout. Moving an element takes its focus and scroll away. When one slot replaces another in the same
 * commit, both go back at once, before the browser can deliver the next key, so typing goes on through the move.
 */
export function MovableSlot({ node }: { node: HTMLElement }) {
  const ref = React.useRef<HTMLDivElement>(null)
  React.useLayoutEffect(() => {
    ref.current?.append(node)
    const was = held.get(node)
    held.delete(node)
    for (const [el, top, left] of was?.scrolls ?? []) el.scrollTo({ top, left, behavior: "instant" })
    if (was?.focus) returnFocus(was.focus, was.caret)
    // React runs this cleanup before it takes the old slot off the page, so focus and scroll can still be read.
    return () => {
      const at = document.activeElement
      const focus = at instanceof HTMLElement && node.contains(at) ? at : null
      const scrolls = [...node.querySelectorAll("*")].filter((el) => el.scrollTop || el.scrollLeft)
      held.set(node, { focus, caret: caretWithin(focus), scrolls: scrolls.map((el) => [el, el.scrollTop, el.scrollLeft]) })
      // No other slot took it over: there is nothing to give back later.
      queueMicrotask(() => {
        held.get(node)?.caret?.stop()
        held.delete(node)
      })
    }
  }, [node])
  return <div ref={ref} className="contents" />
}
