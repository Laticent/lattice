/**
 * Mounts one ui-kit demo on its page of the kit's site (laticent.github.io/kits). tools/build-ui-kit.mjs bundles
 * `<name>.demo.tsx` with this file into `demos/<name>.js`, which only that component's page loads.
 *
 * The page's static HTML holds the stage (`#demo-stage`), the light/dark switch (`[data-demo-mode]`) and the copy
 * button (`[data-demo-copy]`); this file brings them to life. Dark mode is `data-mode="dark"` on <html>, the kit's own
 * contract (SKILL.md, "Set it up" step 5), so a dialog or menu portaled to <body> follows the switch too. The page's
 * inline head script has already set the attribute from a saved choice or the system, before first paint.
 */

import type { ComponentType, ErrorInfo, ReactNode } from "react"
import { Component, StrictMode } from "react"
import { createRoot } from "react-dom/client"

const KEY = "lx-kit-mode"

function wireMode() {
  const button = document.querySelector<HTMLButtonElement>("[data-demo-mode]")
  if (!button) return
  // Hidden in the static page: without this script it would be a switch that does nothing.
  button.hidden = false
  const sync = () => {
    const dark = document.documentElement.dataset.mode === "dark"
    button.setAttribute("aria-pressed", String(dark))
  }
  button.addEventListener("click", () => {
    const next = document.documentElement.dataset.mode === "dark" ? "light" : "dark"
    document.documentElement.dataset.mode = next
    try {
      localStorage.setItem(KEY, next)
    } catch {
      // Storage can be off (private mode); the switch still works for this page.
    }
    sync()
  })
  sync()
}

function wireCopy() {
  const button = document.querySelector<HTMLButtonElement>("[data-demo-copy]")
  const code = document.querySelector("[data-demo-code]")
  const status = document.querySelector("[data-demo-copy-status]")
  if (!button || !code) return
  button.hidden = false
  button.addEventListener("click", async () => {
    let said = "Copied"
    try {
      await navigator.clipboard.writeText(code.textContent ?? "")
    } catch {
      said = "Copy failed: select the code and copy it"
    }
    if (status) status.textContent = said
    button.dataset.copied = "true"
    window.setTimeout(() => {
      delete button.dataset.copied
      if (status) status.textContent = ""
    }, 2000)
  })
}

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
    if (this.state.failed) return <p className="text-sm text-muted-foreground">This demo failed to load. The code beside it still shows how to use the component.</p>
    return this.props.children
  }
}

export function mount(Demo: ComponentType) {
  const stage = document.getElementById("demo-stage")
  if (!stage) return
  wireMode()
  wireCopy()
  stage.textContent = ""
  createRoot(stage).render(
    <StrictMode>
      <DemoBoundary>
        <Demo />
      </DemoBoundary>
    </StrictMode>
  )
}
