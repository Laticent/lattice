import * as React from "react"

/** True on Apple platforms, where the shortcut modifier is ⌘ rather than Ctrl. */
export function isApple(): boolean {
  if (typeof navigator === "undefined") return false
  const platform = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? navigator.platform ?? ""
  return /mac|iphone|ipad|ipod/i.test(platform)
}

/** Whether `el` takes typed text, where a bare-key shortcut would steal a keystroke. */
function typing(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  if (el.isContentEditable) return true
  return el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || (el instanceof HTMLInputElement && !/^(button|checkbox|radio|range|reset|submit|color|file|image)$/.test(el.type))
}

/**
 * Whether `e` is the shortcut `combo`: one key after optional modifiers, joined by `+` (`"mod+k"`, `"shift+?"`,
 * `"/"`). `mod` is ⌘ on Apple platforms and Ctrl elsewhere. Modifiers not named must be up.
 */
export function matchesShortcut(e: KeyboardEvent, combo: string, apple = isApple()): boolean {
  const parts = combo.toLowerCase().split("+")
  const key = parts.pop() ?? ""
  const want = new Set(parts)
  const mod = want.has("mod")
  const meta = want.has("meta") || (mod && apple)
  const ctrl = want.has("ctrl") || (mod && !apple)
  // A symbol such as "?" already says whether Shift was down (its key IS the shifted character), so Shift is checked only
  // for letters, digits and named keys ("enter", "arrowup").
  const shiftMatters = key.length !== 1 || /[a-z0-9]/.test(key)
  const shiftOk = !shiftMatters || e.shiftKey === want.has("shift")
  return e.key.toLowerCase() === key && e.metaKey === meta && e.ctrlKey === ctrl && e.altKey === want.has("alt") && shiftOk
}

/**
 * Runs `handler` when `combo` is pressed anywhere in the page (a `keydown` on `window`), and stops the browser's own
 * use of it. A shortcut with a modifier (`"mod+k"`, the command palette) fires even in a text field; a bare key
 * (`"/"`) does not, so typing is never stolen. Inbox round 1 wrote its own ⌘K listener; every app needs one.
 */
export function useShortcut(combo: string, handler: (e: KeyboardEvent) => void, { enabled = true }: { enabled?: boolean } = {}): void {
  const latest = React.useRef(handler)
  latest.current = handler
  React.useEffect(() => {
    if (!enabled) return
    const bare = !/(^|\+)(mod|meta|ctrl|alt)\+/i.test(combo)
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || !matchesShortcut(e, combo)) return
      if (bare && typing(e.target)) return
      e.preventDefault()
      latest.current(e)
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [combo, enabled])
}
