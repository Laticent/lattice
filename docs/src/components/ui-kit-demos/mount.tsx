/**
 * Mounts a ui-kit page's demo and examples (laticent.github.io/kits). tools/build-ui-kit.mjs bundles
 * `<name>.demo.tsx`, that component's further examples and this file into `demos/<name>.js`, which only that
 * component's page loads. The page's static HTML holds one stage per example, `[data-demo-stage="<key>"]`.
 *
 * Dark mode is `data-mode="dark"` on <html>, the kit's own contract (SKILL.md, "Set it up" step 5), so a dialog or menu
 * portaled to <body> follows the page's switch (site.js) too.
 */

import type { ComponentType, ErrorInfo, ReactNode } from "react"
import { Component, StrictMode } from "react"
import { createRoot } from "react-dom/client"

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

export function mount(demos: [key: string, Demo: ComponentType][]) {
  for (const [key, Demo] of demos) {
    const stage = document.querySelector<HTMLElement>(`[data-demo-stage="${key}"]`)
    if (!stage) continue
    stage.textContent = ""
    createRoot(stage).render(
      <StrictMode>
        <DemoBoundary>
          <Demo />
        </DemoBoundary>
      </StrictMode>
    )
  }
}
