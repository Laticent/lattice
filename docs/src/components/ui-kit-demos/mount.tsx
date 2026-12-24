/**
 * Mounts a kit page's live parts (laticent.github.io/kits). tools/build-ui-kit-demos.mjs bundles one entry per page: a
 * lesson's demo, its further examples and its playground, or the home page's wall, or the app. The page's static HTML
 * holds one stage per live part, `[data-demo-stage="<key>"]`, and one place for the theme menu.
 *
 * Dark mode is `data-mode="dark"` on <html>, the kit's own contract (SKILL.md, "Set it up" step 5), so a dialog or menu
 * portaled to <body> follows the page's switch (site.js) too.
 */

import type { ComponentType, ErrorInfo, ReactNode } from "react"
import { Component, StrictMode } from "react"
import { flushSync } from "react-dom"
import { createRoot } from "react-dom/client"
import { holdStill, Made } from "./made"
import { PaletteMenu } from "./palette-menu"
import { Play, type PlaySpec } from "./play"

/** A demo that throws says so in its stage, instead of leaving it blank. */
class DemoBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("ui kit demo failed", error, info.componentStack)
  }
  render() {
    if (this.state.failed) return <p className="text-sm text-muted-foreground">This demo failed to load. Its code still shows how to use the component.</p>
    return this.props.children
  }
}

function put(place: Element | null, node: ReactNode) {
  if (!place) return
  place.textContent = ""
  // A command list scrolls its first row into view as it mounts, which would move the page under the reader. Mount at
  // once, then put the page back where it was, which also stops a smooth scroll that has not moved it yet.
  const { scrollX, scrollY } = window
  flushSync(() =>
    createRoot(place).render(
      <StrictMode>
        <DemoBoundary>{node}</DemoBoundary>
      </StrictMode>
    )
  )
  window.scrollTo({ left: scrollX, top: scrollY, behavior: "instant" })
}

const find = (selector: string) => document.querySelector(selector)

export function mount(demos: [key: string, Demo: ComponentType][], { play, made }: { play?: PlaySpec; made?: ComponentType } = {}) {
  // The "What it is made of" frame: this page is a picture of one part, nothing else.
  const picture = find("[data-made]")
  if (picture) {
    holdStill()
    put(picture, <Made Demo={made ?? demos[0][1]} spec={JSON.parse(picture.getAttribute("data-made") as string)} />)
    return
  }
  put(find("[data-theme-menu]"), <PaletteMenu />)
  for (const [key, Demo] of demos) put(find(`[data-demo-stage="${key}"]`), <Demo />)
  const controls = find("[data-play-controls]")
  const code = find("[data-play-code]")
  if (play && controls && code) {
    controls.textContent = ""
    code.textContent = ""
    put(find("[data-play-stage]"), <Play spec={play} controls={controls} code={code} />)
  }
}
