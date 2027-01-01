// A TAP MAY WOBBLE WHILE A SHEET, A DIALOG, A MENU OR A SELECT IS OPEN.
//
// Each of them locks the page's scroll through react-remove-scroll (Radix ships it). The lock stops every `touchmove` that
// has nothing to scroll under it, inside the overlay too, and Safari on iOS sends no `click` after a stopped one. In the iOS
// Simulator, sideways, four controls of the Library panel, opened from the chat's sheet, took 0 of 8 taps; with the move
// kept from the lock a tap on one of them clicked again (PR #4864, run 53118568613).
//
// So a move that is still a tap never reaches the lock. Past `TAP_WOBBLE` the lock hears every move again. This listener
// must sit on `document` before the lock's own, which is added when an overlay opens: hence at import, by every file that
// opens one (sheet, dialog, and tap-away for the menus and selects).

/** How far one finger may move and still be tapping, in pixels of the screen: on a page pinched to twice its size that is
 *  half as many CSS pixels. Any more, and the browser starts to pan before the lock hears a move, and cannot be stopped.
 *  iOS 26.5's Simulator clicks at 8 and not at 10. Under `TAP_SLOP` (sheet.tsx), which ends a tap on a scrim. */
export const TAP_WOBBLE = 8

/** Wires the rule on `doc` and returns the function that unwires it. */
export function letTapsWobble(doc: Document): () => void {
  let from: [number, number] | null = null
  const start = (e: TouchEvent) => {
    from = e.touches.length === 1 ? [e.touches[0].clientX, e.touches[0].clientY] : null
  }
  const move = (e: TouchEvent) => {
    if (!from || !doc.body.hasAttribute("data-scroll-locked")) return
    const [x, y] = from
    // Once the finger has left the spot it is a drag to its end, even if it comes back.
    if (e.touches.length !== 1 || Math.hypot(e.touches[0].clientX - x, e.touches[0].clientY - y) * (window.visualViewport?.scale ?? 1) > TAP_WOBBLE) from = null
    else e.stopImmediatePropagation()
  }
  doc.addEventListener("touchstart", start, { capture: true, passive: true })
  doc.addEventListener("touchmove", move, { passive: true })
  return () => {
    doc.removeEventListener("touchstart", start, { capture: true })
    doc.removeEventListener("touchmove", move)
  }
}

if (typeof document !== "undefined") letTapsWobble(document)
