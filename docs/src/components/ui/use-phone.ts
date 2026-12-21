import * as React from "react"

/** The kit's one breakpoint (SKILL.md, Phones): below 768px is a phone. Tailwind's `md:` starts at 768px. */
export const PHONE_QUERY = "(max-width: 767px)"

function subscribe(onChange: () => void): () => void {
  const mq = window.matchMedia?.(PHONE_QUERY)
  mq?.addEventListener("change", onChange)
  return () => mq?.removeEventListener("change", onChange)
}

const read = () => !!window.matchMedia?.(PHONE_QUERY).matches

/**
 * True below 768px, kept up to date as the window resizes or the phone turns. Every app built with the kit needs this
 * to swap a `dialog` for a bottom `sheet` and a split for a tap-through list; inbox round 1 wrote its own. False on
 * the server, where there is no window to measure.
 */
export function usePhone(): boolean {
  return React.useSyncExternalStore(subscribe, read, () => false)
}
