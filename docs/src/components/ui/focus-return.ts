import * as React from "react"

/**
 * Whether handing focus back to `el` can raise a touch screen's software keyboard: `el` is editable
 * text and the pointer is coarse. A dialog or sheet that closes skips the hand-back then, and focus
 * goes to the control that opened it (`focusLauncher`), or stays with the page when that is gone. Opened from Compose, a closing gallery put
 * focus back in the editor after every insert (#3150). A mouse has no keyboard to
 * raise and still gets its caret back, and so does a close made from a hardware keyboard (the last
 * input a key, not a tap). Shared by `PersistentSurface`, and by `SheetContent` and `DialogContent` through
 * `useFocusHandBack`.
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
if (typeof document !== "undefined") {
  document.addEventListener("keydown", (e) => {
    if (e.isComposing) return
    viaKeyboard = true
    lastTapped = null
  }, true)
  document.addEventListener("pointerdown", (e) => {
    viaKeyboard = false
    tappedAt = performance.now()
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
export const FOCUS_RETURN = "feybon:focus-return"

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

/** Where focus goes when a surface closes, read when it opened: the element, the caret in it, the control that opened it. */
export type HandBack = { to: HTMLElement | null; caret: Caret | null; launcher: HTMLElement | null }

// The hand-back of a surface unmounted while open, for the surface that opens in its place in the same commit (a lazy
// panel's loading shell, then the panel). React runs a commit's unmount cleanups before its mount effects, so the
// successor takes it at once; a task later, nobody did, and the watch on the editor ends.
let passed: { back: HandBack; onTaken?: () => void } | null = null
export function passBack(back: HandBack, onTaken?: () => void): void {
  passed?.back.caret?.stop()
  const mine = { back, onTaken }
  passed = mine
  window.setTimeout(() => {
    if (passed !== mine) return
    passed = null
    back.caret?.stop()
  }, 0)
}
/**
 * The hand-back passed on, when focus was lost with the surface that held it: it is on the page, or already in `box`
 * (dev's StrictMode runs this open twice, and the first run focused the box). Focus on any other control keeps its own.
 */
export function takePassedBack(box: HTMLElement): HandBack | null {
  const was = passed
  passed = null
  if (!was) return null
  const active = document.activeElement
  if (!active || active === document.body || box.contains(active)) {
    was.onTaken?.()
    return was.back
  }
  was.back.caret?.stop()
  return null
}

/**
 * FOCUS GOES BACK TO WHAT OPENED A RADIX DIALOG OR SHEET. A Radix modal returns focus only to its own `Trigger`, and most
 * surfaces open from a plain button or from state (a shortcut, a menu row), so closing one dropped focus to <body>: a
 * keyboard or screen-reader user lost their place (the phone drawer, e2e/studio-mount-on-open.spec.ts; Compose in the
 * ui-kit's inbox round 1). Spread the returned handlers on the Radix `Content`, passing the caller's own: what held focus
 * when it opened gets it back on close, caret and all, when it is still in the page AND nothing else took focus
 * meanwhile. A caller that handles the close itself (`preventDefault`) keeps the last word; an opener that is gone falls
 * back to Radix. On a touch screen a text field is not refocused (it would raise the keyboard): the launcher is.
 */
export function useFocusHandBack({
  onOpenAutoFocus,
  onCloseAutoFocus,
}: {
  onOpenAutoFocus?: (e: Event) => void
  onCloseAutoFocus?: (e: Event) => void
}): { onOpenAutoFocus: (e: Event) => void; onCloseAutoFocus: (e: Event) => void } {
  const from = React.useRef<HandBack | null>(null)
  // Unmounted before it gave the focus back: the surface that takes its place does it. If none does, Radix still asks this one.
  React.useEffect(() => () => {
    if (from.current) passBack(from.current, () => { from.current = null })
  }, [])
  return {
    onOpenAutoFocus: (e) => {
      const was = takePassedBack(e.currentTarget as HTMLElement)
      const active = document.activeElement
      // An item of a menu is gone by the close: its menu's button gets focus back instead (`returnTarget`).
      const to = returnTarget(active instanceof HTMLElement && active !== document.body ? active : null)
      from.current?.caret?.stop()
      from.current = was ?? { to, caret: caretWithin(to), launcher: tappedLauncher() }
      onOpenAutoFocus?.(e)
      focusBoxOverField(e)
    },
    onCloseAutoFocus: (e) => {
      onCloseAutoFocus?.(e)
      const was = from.current
      from.current = null
      was?.caret?.stop() // every close ends the watch, whichever branch below runs
      const el = was?.to
      if (e.defaultPrevented || !was || !el?.isConnected) return
      const active = document.activeElement
      // Something else took focus meanwhile: it keeps it.
      if (active && active !== document.body && !(e.currentTarget as Node | null)?.contains(active)) return
      e.preventDefault()
      if (raisesTouchKeyboard(el)) focusLauncher(was.launcher)
      else returnFocus(el, was.caret)
    },
  }
}

/**
 * ON A TOUCH SCREEN A DRAWER, DIALOG OR POPOVER OPENS WITHOUT RAISING THE KEYBOARD (owner, #4421). Radix focuses the first tabbable
 * control on open; when that is a text field, a phone raises its keyboard over a surface the person has not looked at yet,
 * and on the owner's iPhone that focus made the first and second opens behave differently. The Studio's panels focus the
 * sheet itself instead (ui/panel.tsx `skipHeader`: "focusing it would raise a tablet's keyboard on every open"), so
 * this does the same for every kit sheet, dialog and popover: the box takes focus (Radix makes it focusable), a screen reader
 * announces its name, Tab reaches the field, and the keyboard rises on the person's own tap. A mouse, a hardware keyboard
 * (the last input a key), or a caller that already decided (`preventDefault`) keeps Radix's focus on the field.
 */
export function focusBoxOverField(e: Event): void {
  if (e.defaultPrevented || viaKeyboard || finePointer()) return
  const box = e.currentTarget as HTMLElement
  // The first TEXT field, whatever stands before it: Radix skips a link, a hidden input or a disabled control to reach it.
  const field = [...box.querySelectorAll<HTMLElement>("input,textarea,[contenteditable]")].find(isTextField)
  // A search box or combobox is the surface's whole point (the site search, the command menu): typing is why it opened.
  if (!field || field.matches("[role=combobox],[type=search]")) return
  e.preventDefault()
  box.focus({ preventScroll: true })
}

/** For tests: forget the last input. */
export function resetLastInput(): void {
  viaKeyboard = false
  lastTapped = null
  tappedAt = Number.NEGATIVE_INFINITY
}

/** Whether typing goes into `el`: a tap on it raises a phone's keyboard. A radio, a checkbox or a swatch does not. */
export function isTextField(el: HTMLElement): boolean {
  // The nearest `contenteditable` decides: a button in Compose's slide bar (`contenteditable=false`) inside the editor is
  // not text. (`isContentEditable` says the same in a browser; the walk also serves jsdom, which lacks it.)
  const host = el.closest("[contenteditable]")
  if (el.isContentEditable || (host && host.getAttribute("contenteditable") !== "false")) return true
  if (el instanceof HTMLTextAreaElement) return !el.readOnly
  return el instanceof HTMLInputElement && !el.readOnly && !/^(button|checkbox|color|file|hidden|image|radio|range|reset|submit)$/.test(el.type)
}

export function finePointer(): boolean {
  return !!window.matchMedia?.("(hover: hover) and (pointer: fine)").matches
}
