import { useSyncExternalStore } from "react"

/** True while the media query matches. The kit has no breakpoint hook, so this is hand-made. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mql = window.matchMedia(query)
      mql.addEventListener("change", onChange)
      return () => mql.removeEventListener("change", onChange)
    },
    () => window.matchMedia(query).matches,
    () => false,
  )
}

/** Phones: below 768px, the breakpoint SKILL.md uses throughout. */
export const usePhone = () => useMediaQuery("(max-width: 767.98px)")
