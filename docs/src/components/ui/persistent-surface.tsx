"use client"

import { Dialog as DialogPrimitive } from "radix-ui"
import { DismissableLayer } from "radix-ui/internal"
import * as React from "react"
import { createPortal, flushSync } from "react-dom"

import { type Caret, caretWithin, focusLauncher, raisesTouchKeyboard, returnFocus, returnTarget, tappedLauncher } from "@/components/ui/focus-return"
import { useEverTrue } from "@/components/ui/keep-mounted"
import { useSwipeDismiss } from "@/components/ui/swipe-dismiss-hook"
import { cn } from "@/lib/utils"

/**
 * A modal surface that STAYS MOUNTED after its first open — hidden while closed, never torn down.
 *
 * WHY. WebKit never frees a preview document once its frame is destroyed, so a surface full of
 * live slide previews (Add slide's gallery) stranded ~45 MB on every close and reopen on Safari and
 * iPad (`engineering/decisions/2026-09-26-render-drift-and-unclosed-comments.md` §5). Kept mounted,
 * its frames — and their documents — are simply reused on the next open. The frames stay INSIDE the
 * surface's own scroller, so iOS scrolls them natively with their tiles: the design this replaced
 * kept them in a shared layer outside the surface and pinned them to their tiles with CSS anchor
 * positioning, and on a real iPad the previews trailed their cards and snapped back on every fast
 * scroll.
 *
 * WHY NOT A FORCE-MOUNTED RADIX DIALOG. A Radix modal content runs `hideOthers` on mount, so a closed
 * one would hide the whole Studio from assistive tech. A non-modal one still mounts a
 * DismissableLayer, and a closed layer that happens to be the highest one answers Escape for the
 * whole page and calls `preventDefault()` on it — the Studio's deck navigation honors
 * `defaultPrevented`, so a hidden layer would quietly eat keys. So this renders its OWN dialog
 * element and does the modal work itself, only while open:
 *  - `inert` on every other child of `<body>`: keyboard focus and assistive tech stay inside;
 *  - focus moves in on open and returns to where it came from on close (on a touch screen, not into a
 *    text field: that would raise the software keyboard);
 *  - the backdrop closes it on a click;
 *  - the backdrop is a Radix DismissableLayer, mounted ONLY while open. It holds no state, so
 *    mounting it costs nothing, and it puts this surface on top of Radix's layer stack. That stack
 *    is why it is needed: the phone opens Add slide over the Deck sheet, a Radix modal. Outside the
 *    stack, the Deck sheet stayed the highest layer — it took Escape, it read a tap on a tile as a
 *    tap outside itself, and its pointer lock on `<body>` reached this surface (measured on the
 *    phone viewport before the layer was added). As the top layer this surface takes Escape
 *    first — after any menu opened from inside it, which sits higher still — and shields the
 *    layers below from its taps. Outside-pointer dismissal is left to the backdrop's own click.
 * It still sits inside a Radix `Dialog.Root`, which renders no DOM, so the shared `DialogTitle`,
 * `SheetTitle` and `*Close` pieces keep working inside it; the titles take their ids from here.
 */
const IdsCtx = React.createContext<{ titleId: string } | null>(null)

/** Where focus goes when a surface closes, read when it opened: the element, the caret in it, the control that opened it. */
type HandBack = { to: HTMLElement | null; caret: Caret | null; launcher: HTMLElement | null }

/**
 * Give focus back after a close: into `to` with its caret, or, where that can raise a touch keyboard, to the launcher.
 * Only when nothing else claimed focus meanwhile (focus on the page, or still inside `box`). Every close ends the watch
 * on the editor, whichever branch runs.
 */
function handBack({ to, caret, launcher }: HandBack, box: HTMLElement | null): void {
  caret?.stop()
  const active = document.activeElement
  const unclaimed = !active || active === document.body || (box?.contains(active) ?? false)
  // Not into a text field on a touch screen: focusing one can raise the software keyboard, so a
  // gallery opened from Compose put focus back in the editor after every insert (compose-stress
  // e2e on the touch projects, red on main for weeks, fixed in #3150). Focus leaves the
  // box for the page instead, as a tap elsewhere would.
  if (to && raisesTouchKeyboard(to)) {
    if (unclaimed && !focusLauncher(launcher) && box?.contains(active)) (active as HTMLElement).blur()
    return
  }
  if (to?.isConnected && unclaimed) returnFocus(to, caret)
}

// The hand-back of a surface unmounted while open, for the surface that opens in its place in the same commit. React
// runs a commit's unmount cleanups before its mount effects, so the successor takes it at once; a task later, nobody did,
// and the watch on the editor ends.
let passed: HandBack | null = null
function passBack(back: HandBack): void {
  passed?.caret?.stop()
  passed = back
  window.setTimeout(() => {
    if (passed !== back) return
    passed = null
    back.caret?.stop()
  }, 0)
}
/**
 * The hand-back passed on, when focus was lost with the surface that held it: it is on the page, or already in `box`
 * (dev's StrictMode runs this open twice, and the first run focused the box). Focus on any other control keeps its own.
 */
function takePassedBack(box: HTMLElement): HandBack | null {
  const back = passed
  passed = null
  if (!back) return null
  const active = document.activeElement
  if (!active || active === document.body || box.contains(active)) return back
  back.caret?.stop()
  return null
}

/** The ids a Title / Description inside a persistent surface must carry. Null elsewhere. */
export function usePersistentIds() {
  return React.useContext(IdsCtx)
}

/**
 * Make everything outside `keep` inert, except live regions — the toaster among them — which stay
 * reachable so a toast raised while the surface is open is still announced. That is the rule Radix's
 * own `hideOthers` follows for `aria-hidden`. The walk goes down only along the path to a kept node
 * and marks that path's siblings, so an element that merely CONTAINS a live region is not marked
 * whole. A control in a live region other than the toaster (the AI draft's Apply) is marked on its own.
 *
 * It keeps marking while the surface is open: turning a phone mounts controls behind it. A child added to `<body>`
 * itself is a window opened over the surface, a list or a dialog, and is left alone. So is a modal dialog that opens inside
 * the page (Present, when a live session starts it). Returns the undo, for the close.
 *
 * A body child marked `data-modal-exempt` is skipped whole: an overlay that must stay usable ABOVE
 * this surface. Vetrina's stage is the one today. Its narration is a live region, so without the
 * opt-out the walk went down into the stage and marked that region's sibling, the Exit button,
 * inert: a lesson that opened the Share sheet painted an Exit no click could reach, and the click
 * fell through to the share row underneath (measured on the built Studio, 2026-10-06).
 */
function inertOthers(keep: Element): () => void {
  const atOpen = new Set<Element>(document.body.children)
  const dialogsAtOpen = new Set<Element>(document.querySelectorAll(DIALOG))
  const marked = new Set<Element>()
  const mark = (el: Element) => {
    if (el.hasAttribute("inert")) return
    el.setAttribute("inert", "")
    marked.add(el)
  }
  const markAll = () => {
    const live = [...document.querySelectorAll("[aria-live]")].filter((el) => !keep.contains(el))
    const over = [...document.querySelectorAll(DIALOG)].filter((el) => !dialogsAtOpen.has(el) && !keep.contains(el))
    const kept = new Set<Element>([keep, ...live, ...over])
    const onPath = new Set<Element>()
    for (const k of kept) for (let n: Element | null = k; n && n !== document.body; n = n.parentElement) onPath.add(n)
    const walk = (parent: Element) => {
      for (const child of parent.children) {
        if (kept.has(child) || child.hasAttribute("data-modal-exempt") || (parent === document.body && !atOpen.has(child))) continue
        if (onPath.has(child)) walk(child)
        else mark(child)
      }
    }
    walk(document.body)
    for (const el of live) {
      if (el.matches(TOASTER) || el.closest("[data-modal-exempt]") || !inPage(el) || over.some((dialog) => dialog.contains(el))) continue
      for (const control of el.querySelectorAll(CONTROL)) mark(control)
    }
  }
  /** Not in a window opened over the surface since. */
  const inPage = (el: Element) => [...atOpen].some((top) => top !== keep && top.contains(el))
  markAll()
  const watch = new MutationObserver((changes) => {
    // An added element, or one whose own `inert` the page took off.
    if (changes.some(({ type, target, addedNodes }) => (type === "attributes" || addedNodes.length > 0) && target instanceof Element && !target.closest(`[inert], ${TOASTER}`) && inPage(target))) markAll()
  })
  watch.observe(document.body, { childList: true, subtree: true, attributeFilter: ["inert"] })
  return () => {
    watch.disconnect()
    for (const el of marked) el.removeAttribute("inert")
  }
}

/** Sonner's own mark on its live region (ui/sonner.tsx): a notice's button is for use over a surface. */
const TOASTER = "[data-react-aria-top-layer]"
const DIALOG = '[role="dialog"][aria-modal="true"]'
const CONTROL = 'a[href], button, input, select, textarea, [contenteditable="true"], [tabindex]'

export function PersistentSurface({
  open,
  onOpenChange,
  className,
  overlayClassName,
  onInteractOutside,
  swipe = false,
  sheetDim = false,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The dialog box itself — position, size, animation. `data-state` is `open` or `closed`; a
   *  `data-[state=closed]` exit animation plays before the box is hidden. */
  className?: string
  overlayClassName?: string
  /** Called on a backdrop click, before the close — `PanelSheet`'s "take me to what I can see". */
  onInteractOutside?: () => void
  /** A phone bottom sheet: it closes on a swipe down from its header (ui/swipe-dismiss.ts, motion.md rule 10). */
  swipe?: boolean
  /** The dimming's timing (engineering/motion.md rule 9). Off, a dialog's: it fades in with its box (250 ms) and
   *  leaves in 300 ms, after the 200 ms box. On, a sheet's: in 150 ms, out in 400 ms after the 300 ms sheet, as
   *  `lx-scrim` does for the plain sheets. */
  sheetDim?: boolean
  children: React.ReactNode
}) {
  const ever = useEverTrue(open)
  const titleId = React.useId()
  const ids = React.useMemo(() => ({ titleId }), [titleId])
  const rootRef = React.useRef<HTMLDivElement>(null)
  const boxRef = React.useRef<HTMLDivElement>(null)
  // The box element as state, so the swipe hook binds once the box is in the page.
  const [boxNode, setBoxNode] = React.useState<HTMLDivElement | null>(null)
  const setBox = React.useCallback((el: HTMLDivElement | null) => {
    ;(boxRef as React.MutableRefObject<HTMLDivElement | null>).current = el
    setBoxNode(el)
  }, [])
  // `swipe` alone, not `&& open`: a close re-ran the effect and its cleanup wiped the release in flight. The hook
  // starts a drag only on an open box.
  useSwipeDismiss(boxNode, swipe, () => onOpenChange(false))
  const returnTo = React.useRef<HTMLElement | null>(null)
  const caret = React.useRef<Caret | null>(null)
  const launcher = React.useRef<HTMLElement | null>(null)
  const isOpen = React.useRef(open)
  React.useEffect(() => {
    isOpen.current = open
  }, [open])
  // UNMOUNTED BEFORE ITS CLOSE COULD HAND FOCUS BACK. A lazy panel's shell is a surface of its own, and the real panel
  // replaces it (`PanelLoader`): while open once its code arrives, or as its close ends when it was closed mid-load. On a
  // cold open of the gallery from Compose (the first open, before the idle warm-up has fetched its code) the caret never came back
  // (compose-stress.spec.ts, red on the production build). Open, the hand-back passes to the surface opening in its
  // place, in this same commit; closing, it runs now. Unmounted any other way (a route went), the watch on the editor ends.
  React.useEffect(() => () => {
    const back = { to: returnTo.current, caret: caret.current, launcher: launcher.current }
    returnTo.current = caret.current = launcher.current = null
    if (!back.to) return void back.caret?.stop()
    if (!isOpen.current) return handBack(back, null)
    passBack(back)
  }, [])
  const layerRef = React.useRef<HTMLDivElement>(null)
  // COVERED: a menu or select opened from inside the box is a Radix layer ABOVE this one, and it
  // locks out everything beneath it, as a Radix modal does, so a tap outside it only closes it.
  // Radix carries that lock by setting `pointer-events: none` on each lower layer's own element,
  // and this box is not one (it lives beside the backdrop layer, not inside it). Pinned to `auto`,
  // the box took a tap on a SECOND trigger while the first select was open: the tap opened the
  // second, which then sat on top, so the first never saw an outside tap it was allowed to act on,
  // and the phone's Settings sheet stacked one open list on another. The box now follows the
  // backdrop layer's own lock, which Radix keeps current as layers open and close.
  const [covered, setCovered] = React.useState(false)
  // CLOSING: from the close until the exit animation ends, the box stays drawn and stays a
  // dialog, as a Radix dialog does until its Presence unmounts it. Hiding at once dropped main's
  // fade-and-zoom out, and it let a test's "wait until the dialog is gone" pass before the insert
  // it had just made reached the editor.
  const [closing, setClosing] = React.useState(false)
  // THE DIMMING LEAVES LAST (motion.md rule 9). It outlives the box: it stays drawn until its own fade ends, not
  // until the box's does, so the box's flushSync hide below does not cut it off mid-fade. A reopen drops it at once.
  const [scrimLeaving, setScrimLeaving] = React.useState(false)
  const [lastOpen, setLastOpen] = React.useState(open)
  if (lastOpen !== open) {
    setLastOpen(open)
    setClosing(!open)
    setScrimLeaving(!open)
  }
  React.useEffect(() => {
    if (!closing) return
    // No exit animation to wait for (reduced motion, a class without one): don't strand it drawn.
    const t = window.setTimeout(() => setClosing(false), 400)
    return () => window.clearTimeout(t)
  }, [closing])
  React.useEffect(() => {
    if (!scrimLeaving) return
    // Its fade's own end clears it; this is the backstop for a fade that never runs.
    const t = window.setTimeout(() => setScrimLeaving(false), 500)
    return () => window.clearTimeout(t)
  }, [scrimLeaving])

  React.useEffect(() => {
    if (!open) return
    const root = rootRef.current
    const box = boxRef.current
    if (!root || !box) return
    caret.current?.stop()
    const passed = takePassedBack(box)
    if (passed) {
      returnTo.current = passed.to
      caret.current = passed.caret
      launcher.current = passed.launcher
    } else {
      returnTo.current = returnTarget(document.activeElement instanceof HTMLElement ? document.activeElement : null)
      caret.current = caretWithin(returnTo.current)
      launcher.current = tappedLauncher()
    }
    // SEEN AGAIN, if a Radix modal hid it. A Radix modal opened after this surface first mounted —
    // the phone's drawer, which is how Add slide is reached there — runs `hideOthers` and marks
    // every child of <body> `aria-hidden`, this root included, because a closed surface is still in
    // the page. Its snapshot is not revisited, so on the second open the gallery was on screen and
    // absent to VoiceOver: `getByRole('dialog', { name: 'Add a slide' })` found nothing (measured by
    // the inversion review). Lift the mark while open and put it back on close, so the modal's own
    // bookkeeping still balances when it closes.
    const hiddenBy = root.getAttribute("aria-hidden")
    if (hiddenBy !== null) root.removeAttribute("aria-hidden")
    const release = inertOthers(root)
    // Into the dialog, unless the caller already put focus somewhere inside it.
    if (!box.contains(document.activeElement)) box.focus({ preventScroll: true })
    return () => {
      release()
      if (hiddenBy !== null && root.isConnected) root.setAttribute("aria-hidden", hiddenBy)
    }
  }, [open])

  React.useEffect(() => {
    const layer = layerRef.current
    if (!open || !layer) return
    const read = () => setCovered(layer.style.pointerEvents === "none")
    read()
    const watch = new MutationObserver(read)
    watch.observe(layer, { attributes: true, attributeFilter: ["style"] })
    return () => {
      watch.disconnect()
      setCovered(false)
    }
  }, [open])

  const drawn = open || closing
  // FOCUS GOES BACK once the box is hidden, as Radix does when its Presence unmounts — and only
  // if nothing else took it meanwhile. An insert moves the caret into the new slide a frame after
  // the close; returning focus to the launcher as the close STARTED pulled it back to the old
  // slide, and Compose's view of the deck fell behind the insert (three Compose e2e tests).
  React.useEffect(() => {
    if (drawn) return
    const back = { to: returnTo.current, caret: caret.current, launcher: launcher.current }
    returnTo.current = caret.current = launcher.current = null
    handBack(back, boxRef.current)
  }, [drawn])

  if (!ever || typeof document === "undefined") return null
  const state = open ? "open" : "closed"
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange} modal={false}>
      {createPortal(
        <div ref={rootRef} data-slot="persistent-surface" className="contents">
          {open && (
            <DismissableLayer.Root
              ref={layerRef}
              aria-hidden
              data-state={state}
              disableOutsidePointerEvents
              onEscapeKeyDown={() => onOpenChange(false)}
              // Taps inside the box, and in anything opened from it, are not "outside"; the
              // backdrop's click below is the one outside dismissal.
              onPointerDownOutside={(e) => e.preventDefault()}
              onFocusOutside={(e) => e.preventDefault()}
              onClick={() => {
                onInteractOutside?.()
                onOpenChange(false)
              }}
              className={cn(
                "fixed inset-0 z-50 bg-black/50 lx-dialog-motion animate-in fade-in-0",
                sheetDim && "animation-duration-150",
                overlayClassName
              )}
            />
          )}
          {scrimLeaving && (
            <div
              aria-hidden
              data-state="closed"
              onAnimationEnd={(e) => {
                if (e.target === e.currentTarget) setScrimLeaving(false)
              }}
              className={cn(
                "pointer-events-none fixed inset-0 z-50 bg-black/50 lx-dialog-motion animate-out fade-out-0 [animation-fill-mode:forwards]",
                sheetDim ? "animation-duration-400" : "animation-duration-300",
                overlayClassName
              )}
            />
          )}
          <div
            ref={setBox}
            // A dialog only while open. Closed, it is a hidden subtree that merely keeps its frames
            // alive — nothing should find it as a dialog, including a `[role=dialog]` selector.
            data-slot="persistent-surface-box"
            {...(drawn
              ? // Named, not described: VoiceOver repeated a dialog's description after every control (ui/sheet.tsx).
                // And no `aria-modal`: Safari then hides everything outside the box from VoiceOver, the notices with it, so an
                // Undo raised over the panel could not be reached. `inertOthers` keeps the page behind out and spares them.
                { role: "dialog", "aria-labelledby": titleId }
              : {})}
            tabIndex={-1}
            data-state={state}
            data-hidden={drawn ? undefined : ""}
            // THE LAST FRAME HOLDS until the box is hidden, as Radix's Presence does it. When an exit
            // animation ends, CSS drops its end state, so for the frame or three before the hide
            // landed, the dialog snapped back to full size and opacity and the sheet back to its open
            // position — a flash like a TV switching off (reported on an iPad; measured on both
            // engines). `forwards` keeps the end state, and flushSync hides the box in the same frame.
            onAnimationEnd={(e) => {
              if (!open && e.target === e.currentTarget) flushSync(() => setClosing(false))
            }}
            // `auto`: the layer above sets `pointer-events: none` on <body> while open, as every
            // Radix modal does, and this box is not inside the layer's own element. `none` while a
            // layer opened from inside it is on top (COVERED, above).
            style={open ? { pointerEvents: covered ? "none" : "auto" } : undefined}
            className={cn("lx-ui outline-none data-[hidden]:hidden data-[state=closed]:[animation-fill-mode:forwards]", className)}
          >
            <IdsCtx.Provider value={ids}>{children}</IdsCtx.Provider>
          </div>
        </div>,
        document.body
      )}
    </DialogPrimitive.Root>
  )
}

