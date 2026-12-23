/**
 * Whether handing focus back to `el` can raise a touch screen's software keyboard: `el` is editable
 * text and the pointer is coarse. A dialog or sheet that closes skips the hand-back then, and focus
 * goes to the control that opened it (`focusLauncher`), or stays with the page when that is gone. Opened from Compose, a closing gallery put
 * focus back in the editor after every insert (#3150). A mouse has no keyboard to
 * raise and still gets its caret back, and so does a close made from a hardware keyboard (the last
 * input a key, not a tap). Shared by `PersistentSurface` and `SheetContent`.
 */
export function raisesTouchKeyboard(el: HTMLElement): boolean {
  return !viaKeyboard && isTextField(el) && !finePointer()
}

// Was the last input a key? An iPad with a hardware keyboard reports a coarse pointer but raises no software keyboard,
// and its author closing a sheet with Escape expects the caret back (the checker on #3150). A tap clears it.
let viaKeyboard = false
// The control the last tap landed on: the launcher of a sheet opened by a tap.
let lastTapped: HTMLElement | null = null
let tappedAt = Number.NEGATIVE_INFINITY
// Where the last press landed, kept through keys: a click then a quick key is still that click (`focusClaimed`).
let pressedAt: Node | null = null
if (typeof document !== "undefined") {
  document.addEventListener("keydown", (e) => {
    if (e.isComposing) return
    viaKeyboard = true
    lastTapped = null
  }, true)
  document.addEventListener("pointerdown", (e) => {
    viaKeyboard = false
    tappedAt = performance.now()
    pressedAt = e.target instanceof Node ? e.target : null
    const t = e.target instanceof Element ? e.target.closest('button, a[href], [role="button"]') : null
    lastTapped = t instanceof HTMLElement ? t : null
  }, true)
}

/**
 * The control a sheet was opened from, read when it opens: the control the last tap landed on, only when that tap is
 * the one that opened it. A key since the tap (a keyboard open) clears it, and a sheet that opens itself from code
 * well after a tap does not inherit it (the checker on #3150). A lazy sheet that opens more than a second after its
 * tap falls back to the page, the behavior before the launcher was recorded.
 */
export function tappedLauncher(): HTMLElement | null {
  return lastTapped && performance.now() - tappedAt < 1000 ? lastTapped : null
}

/**
 * Where focus goes when `raisesTouchKeyboard` skipped the hand-back: the control that opened the sheet, which raises no
 * keyboard and keeps a screen reader's place (the checker on #3150), when it is still on the page. Returns false when
 * there is none, and the caller leaves focus with the page.
 */
export function focusLauncher(launcher: HTMLElement | null): boolean {
  if (!launcher?.isConnected || isTextField(launcher)) return false
  launcher.focus({ preventScroll: true })
  return document.activeElement === launcher
}

/**
 * Where the caret was, as the selection's two ends, plus a watch on the editor while the sheet is open. `stop()` ends
 * the watch and says whether the editor's content changed meanwhile; every close calls it, so no watch outlives a sheet.
 */
export type Caret = { anchor: Node; anchorOffset: number; focus: Node; focusOffset: number; stop: () => boolean }

/**
 * The caret inside `el` when a sheet opens over it, so the close can give it back: the page's selection, when `el` is
 * editable text (`contenteditable`) and holds both of its ends, else null. An input or a textarea keeps its own
 * selection and needs none.
 *
 * WHY. A sheet that takes focus (the gallery's search field) takes the page's selection with it, so refocusing an
 * editor on close finds no caret inside. The browser then puts one at the start of the text, and ProseMirror puts its
 * own back only when that reset arrives within 200 ms of the focus event (prosemirror-view `DOMObserver.flush`; CodeMirror
 * has the same window). On a loaded machine it arrives later and the author's caret jumps to the first slide
 * (compose-stress.spec.ts, closing the add-slide gallery, red under a 4-worker desktop run).
 *
 * The caret goes back only when the editor's content did not change while the sheet was open (a MutationObserver on its
 * nodes and text, outside its `contenteditable="false"` widgets; attributes are left out, since focus classes change on
 * blur). After a change, an insert, a remote
 * edit or a re-render, the saved ends can be stale or out of range, and the editor's own selection is the better guess:
 * the close then only refocuses, as before (#3636 review: a removed `<br>` left an element offset past its last child,
 * and `setBaseAndExtent` threw).
 */
export function caretWithin(el: HTMLElement | null): Caret | null {
  if (!el?.isContentEditable) return null
  const sel = typeof getSelection === "function" ? getSelection() : null
  if (!sel?.anchorNode || !sel.focusNode || !el.contains(sel.anchorNode) || !el.contains(sel.focusNode)) return null
  let changed = false
  let watching = typeof MutationObserver === "function"
  // Chrome inside the editor (a slide's cap, the format pill: widgets in `contenteditable="false"` islands) redraws when
  // the editor loses focus; only a change to the editable content itself counts.
  const content = (rs: MutationRecord[]) => rs.some((r) => {
    const at = r.target.nodeType === Node.ELEMENT_NODE ? (r.target as Element) : r.target.parentElement
    return !at?.closest('[contenteditable="false"]')
  })
  const watch = watching ? new MutationObserver((rs) => { if (content(rs)) changed = true }) : null
  watch?.observe(el, { childList: true, characterData: true, subtree: true })
  return {
    anchor: sel.anchorNode,
    anchorOffset: sel.anchorOffset,
    focus: sel.focusNode,
    focusOffset: sel.focusOffset,
    stop: () => {
      if (watching && watch) {
        if (content(watch.takeRecords())) changed = true
        watch.disconnect()
        watching = false
      }
      return changed
    },
  }
}

/**
 * The event a closing sheet dispatches on the editor it hands focus back to, before anything else. An editor that can
 * restore its own selection (Compose's ProseMirror view: `view.focus()` focuses and writes the selection in one task)
 * calls `preventDefault()` and does so; otherwise the saved caret below is used. It must not bubble: a field nested in an
 * editor (a note's textarea) gets its own hand-back, which the editor's listener must not take.
 */
export const FOCUS_RETURN = "lattice:focus-return"

/** Whether `offset` is a valid position in `n`: a character index in text, a child index in an element. */
const fits = (n: Node, offset: number) => offset <= (n.nodeType === Node.TEXT_NODE ? (n as Text).length : n.childNodes.length)

/**
 * Give focus back to `el`, with the caret `caretWithin` took when the sheet opened, in the same task. The
 * `selectionchange` that follows then reads the author's caret, not the browser's reset, however late it is handled.
 * Direction is kept (anchor and focus, not start and end). When the editor changed while the sheet was open, the
 * caret is not put back (see `caretWithin`). An editor that claims FOCUS_RETURN restores its own selection instead.
 */
export function returnFocus(el: HTMLElement, caret: Caret | null): void {
  const changed = caret?.stop() ?? true
  // An editor that can put back its own selection claims the hand-back (FOCUS_RETURN): it knows where its caret is,
  // an insert made while the sheet was open included, and writes it in the same task, so no browser reset can win.
  if (!el.dispatchEvent(new Event(FOCUS_RETURN, { cancelable: true }))) return
  el.focus({ preventScroll: true })
  if (!caret || changed || document.activeElement !== el) return
  const { anchor, anchorOffset, focus, focusOffset } = caret
  const there = (n: Node, offset: number) => n.isConnected && el.contains(n) && fits(n, offset)
  if (!there(anchor, anchorOffset) || !there(focus, focusOffset)) return
  try {
    getSelection()?.setBaseAndExtent(anchor, anchorOffset, focus, focusOffset)
  } catch {
    // Belt and braces: a position the checks above missed leaves the editor focused, as a plain refocus would.
  }
}

/**
 * Whether the PERSON put focus somewhere else since `box` (a closing popup) held it: focus is outside `box` and off the
 * page itself, and the last press landed outside `box`, on or inside what holds focus now (an editor line, a field).
 * Focus an item's own action moved (a menu item that opens a dialog) is not a claim: that hand-back is what the dialog
 * returns focus to when it closes, so it still runs (the deck menu's Deleted: focus back on the deck switcher).
 */
export function focusClaimed(box: EventTarget | null): boolean {
  const active = typeof document === "undefined" ? null : document.activeElement
  if (!active || active === document.body || !pressedAt?.isConnected) return false
  const inBox = (n: Node) => box instanceof Node && box.contains(n)
  // Only what holds focus may contain the press: a press on a wide wrapper would "contain" any focus at all.
  return !inBox(active) && !inBox(pressedAt) && active.contains(pressedAt)
}

/**
 * A popup's `onCloseAutoFocus`: focus goes back to the trigger only while nobody claimed it. Radix hands focus back when
 * the popup UNMOUNTS, after its exit animation. A click in that window (the editor, a field) already moved focus, and the
 * hand-back took it away again, so the next keys went to the trigger (undo-switch-race.spec.ts: Escape on the deck menu,
 * a click in the editor, then Z typed into the deck switcher). A close with focus still in the popup or on the page, or
 * moved by an item's own action, hands back as before (`focusClaimed`). Runs after the caller's own handler, and does
 * nothing once that prevented the default.
 */
export function keepClaimedFocus(e: Event): void {
  if (!e.defaultPrevented && focusClaimed(e.currentTarget)) e.preventDefault()
}

/**
 * Where a surface opened from `el` gives focus back when it closes: `el`, unless `el` is an item of a menu, which closes
 * as the surface opens and is gone by the time the surface closes. Then it is the menu's button, the one Radix names in
 * the menu's `aria-labelledby` (walked up through a submenu's own item). Without it, a surface that opened before the
 * menu finished fading out kept the vanished item, and its close left focus on the page body (the deck menu's Deleted,
 * under load: 2 in 4 on main).
 */
export function returnTarget(el: HTMLElement | null): HTMLElement | null {
  let at = el
  for (let hops = 0; at && hops < 4; hops++) {
    const by = at.closest('[role="menu"]')?.getAttribute("aria-labelledby")
    if (!by) return at
    const button = document.getElementById(by)
    if (!(button instanceof HTMLElement)) return el
    at = button
  }
  return at
}

/** For tests: forget the last input. */
export function resetLastInput(): void {
  viaKeyboard = false
  lastTapped = null
  tappedAt = Number.NEGATIVE_INFINITY
  pressedAt = null
}

function isTextField(el: HTMLElement): boolean {
  // The nearest `contenteditable` decides: a button in Compose's slide bar (`contenteditable=false`) inside the editor is
  // not text. (`isContentEditable` says the same in a browser; the walk also serves jsdom, which lacks it.)
  const host = el.closest("[contenteditable]")
  if (el.isContentEditable || (host && host.getAttribute("contenteditable") !== "false")) return true
  if (el instanceof HTMLTextAreaElement) return !el.readOnly
  return el instanceof HTMLInputElement && !el.readOnly && !/^(button|checkbox|color|file|hidden|image|radio|range|reset|submit)$/.test(el.type)
}

function finePointer(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(hover: hover) and (pointer: fine)").matches
}
