// A TAP MAY WOBBLE WHILE A SHEET, A DIALOG, A MENU OR A SELECT IS OPEN.
//
// Each of them locks the page's scroll through react-remove-scroll (Radix ships it). The lock stops every `touchmove` that
// has nothing to scroll under it, and Safari on an iPhone sends no `click` for a tap whose `touchmove` was stopped. So a
// finger that moved a pixel pressed a button and nothing happened: in the iOS Simulator the Library panel's tabs took 0 of 8
// taps, and took them once the move was left alone (PR #4864, run 53118568613). It is not about what lies outside the lock:
// the sheet's own buttons have their moves stopped the same way.
//
// So a move that is still a tap never reaches the lock. Past `TAP_WOBBLE` the lock sees every move and holds the page as
// before. This listener must sit on `document` before the lock's own, which is added when an overlay opens: hence at import,
// by every file that opens one (sheet, dialog, and tap-away for the menus and selects).

/** How far one finger may move and still be tapping, in CSS pixels. iOS starts a scroll at about 10. */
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
    if (e.touches.length !== 1 || Math.hypot(e.touches[0].clientX - x, e.touches[0].clientY - y) > TAP_WOBBLE) from = null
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
